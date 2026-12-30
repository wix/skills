#!/usr/bin/env node
'use strict';

// The Shopify session check. Run from rp-source-shopify:
//
//   node scripts/shopify-session-check.js --project <migrations-root>/<project> [--install] [--connect]
//   node scripts/shopify-session-check.js --project <dir> --confirm-staff-removal owner-removed-account
//   node scripts/shopify-session-check.js --project <dir> --repair-staff-access
//
// The store is SHOPIFY_SHOP_DOMAIN in config/source.shopify.env. Before the check (and so before the
// first --connect link), the storefront's public /meta.json names the store's permanent
// *.myshopify.com domain: from SHOPIFY_STORE_URL (else the run's recorded sourceUrl), or from SHOPIFY_SHOP_DOMAIN when that
// holds a custom domain. A conflicting connection stops the check before the env file changes.
//
//   (no flag)   Node.js >= 22.12, the adapter's CLI 4.8.3, the connection, the scope readback and
//               the API-version canary; writes data/shopify-discovery/session-receipt.json.
//   --install   the operator consents to installing (or reinstalling) the adapter's own CLI 4.8.3
//               into ~/.replatform/tools; nothing is installed without it.
//   --connect   starts the browser approval (`store auth` with the derived scope list) through the
//               adapter's CLI with self-update off, then runs the check. Never type a bare
//               `shopify store auth`: that process would run without CI and could upgrade a
//               machine-wide Shopify CLI.
//
// Exit codes: 0 the check passed and the connection is confirmed as a dedicated migration staff
// account; 3 the first-connection question is pending (answer it, then run again); 2 stopped (the
// printed code says why; also every refused confirmation or repair); 1 usage error.

const fs = require('node:fs');
const path = require('node:path');
const { readEnvFile, upsertEnvFile } = require('../../../lib/config-env.js');
const { SHOPIFY_SOURCE_ENV } = require('../../../lib/source-access.js');
const { getDecisionValue } = require('../../../lib/orchestration-decisions.js');
const { ShopifyCliError } = require('../lib/shopify-cli.js');
const session = require('../lib/shopify-session.js');

const USAGE = 'Usage: shopify-session-check.js --project <migrations-root>/<project> [--install] [--connect] | --confirm-staff-removal owner-removed-account | --repair-staff-access\n';

function parseArgs(argv) {
  const args = { project: null, install: false, connect: false, confirm: null, repair: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--project') { args.project = argv[i + 1]; i += 1; }
    else if (arg === '--install') args.install = true;
    else if (arg === '--connect') args.connect = true;
    else if (arg === '--confirm-staff-removal') { args.confirm = argv[i + 1] || ''; i += 1; }
    else if (arg === '--repair-staff-access') args.repair = true;
    else throw new Error(`unknown argument ${arg}`);
  }
  if ((args.confirm !== null) + args.repair > 1) throw new Error('--confirm-staff-removal and --repair-staff-access are separate commands');
  return args;
}

async function readSourceEnv(projectDir) {
  try {
    return await readEnvFile(path.join(projectDir, SHOPIFY_SOURCE_ENV));
  } catch (error) {
    if (error.code === 'ENOENT') throw new session.ShopifySessionStop('shopify_shop_domain_missing', `${SHOPIFY_SOURCE_ENV} is missing; record SHOPIFY_SHOP_DOMAIN=<shop>.myshopify.com there.`);
    throw error;
  }
}

async function configuredDomain(projectDir) {
  const values = await readSourceEnv(projectDir);
  if (!values.SHOPIFY_SHOP_DOMAIN) throw new session.ShopifySessionStop('shopify_shop_domain_missing', `SHOPIFY_SHOP_DOMAIN is missing from ${SHOPIFY_SOURCE_ENV}.`);
  return session.normalizeDomain(values.SHOPIFY_SHOP_DOMAIN);
}

// The run's recorded source address (orchestration/decisions.json `sourceUrl`), for a private-data
// run whose env file holds only SHOPIFY_SHOP_DOMAIN.
function recordedSourceUrl(projectDir) {
  try {
    const decisions = JSON.parse(fs.readFileSync(path.join(projectDir, 'orchestration', 'decisions.json'), 'utf8'));
    const value = getDecisionValue(decisions, 'sourceUrl');
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

// The domain the check and the --connect link use is the store's permanent
// *.myshopify.com domain as the storefront itself names it, never one derived from a custom domain.
// A storefront that does not answer leaves the configured value to the usual validation.
async function permanentDomain(projectDir, { fetch: fetchImpl } = {}) {
  const values = await readSourceEnv(projectDir);
  const configured = String(values.SHOPIFY_SHOP_DOMAIN || '').trim().toLowerCase();
  const storeUrl = String(values.SHOPIFY_STORE_URL || recordedSourceUrl(projectDir) || '').trim();
  // A configured *.myshopify.com domain would only name itself, so it is read only when it holds a custom domain.
  const sources = [...new Set([storeUrl, configured && !session.STORE_PATTERN.test(configured) ? configured : ''].filter(Boolean))];
  for (const source of sources) {
    const resolved = await session.resolvePermanentDomain(source, fetchImpl ? { fetch: fetchImpl } : {});
    if (!resolved) continue;
    if (resolved === configured) return { domain: resolved };
    const shopDomainSource = `${source} /meta.json`;
    const connectionEvidence = await session.conflictingConnections(projectDir, configured, resolved);
    if (connectionEvidence.length) {
      throw new session.ShopifySessionStop('shopify_store_conflict',
        `If the connected store is correct, set SHOPIFY_STORE_URL to its own address and run the check again. ` +
        `If ${resolved} is correct, migrate it in a new project. Keep this project for the connected store's staff removal action until the owner's confirmation is recorded.`,
        { configuredShopDomain: configured || null, resolvedShopDomain: resolved, shopDomainSource, connectionEvidence });
    }
    await upsertEnvFile(path.join(projectDir, SHOPIFY_SOURCE_ENV), { SHOPIFY_SHOP_DOMAIN: resolved });
    return { domain: resolved, correction: { shopDomainCorrectedFrom: configured || null, shopDomainSource } };
  }
  return { domain: await configuredDomain(projectDir) };
}

function print(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

async function main(argv = process.argv.slice(2), options = {}) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`${error.message}\n${USAGE}`);
    return 1;
  }
  if (args.help) { process.stdout.write(USAGE); return 0; }
  if (!args.project) { process.stderr.write(USAGE); return 1; }
  const projectDir = path.resolve(args.project);
  const { fetch: fetchImpl, ...checkOptions } = options;
  let correction;
  try {
    // Confirmation and repair act on the records already kept for the configured store.
    const resolution = args.confirm !== null || args.repair ? { domain: await configuredDomain(projectDir) } : await permanentDomain(projectDir, { fetch: fetchImpl });
    const { domain } = resolution;
    if (args.confirm !== null) {
      const entry = session.confirmStaffRemoval(projectDir, domain, args.confirm);
      print({ ok: true, status: 'staff_removal_confirmed', shopDomain: entry.shopDomain, confirmedAt: entry.confirmedAt });
      return 0;
    }
    if (args.repair) {
      const result = await session.repairStaffAccess(projectDir, domain);
      print({ ok: true, status: result.changed ? 'staff_record_rebuilt' : 'staff_record_unchanged', ...(result.setAside ? { setAside: path.relative(projectDir, result.setAside) } : {}) });
      return 0;
    }
    correction = resolution.correction;
    const result = await session.runSessionCheck({ projectDir, store: domain, install: args.install, connect: args.connect, ...checkOptions });
    const confirmed = result.firstConnection.answer === 'dedicated-account';
    print({
      ok: true,
      status: confirmed ? 'passed' : 'awaiting_user_action',
      receipt: 'data/shopify-discovery/session-receipt.json',
      shopDomain: result.receipt.shopDomain,
      ...correction,
      grantedScopes: result.receipt.grantedScopes,
      ...(confirmed ? {} : { requestId: result.firstConnection.requestId, message: 'Discovery does not start until the first-connection question is answered dedicated-account.' }),
    });
    return confirmed ? 0 : 3;
  } catch (error) {
    if (error instanceof session.ShopifySessionStop || error instanceof ShopifyCliError) {
      print({
        ok: false, status: 'stopped', code: error.code, message: error.message,
        ...correction,
        ...(error.code === 'shopify_store_conflict' ? error.details : {}),
        ...(error.details?.missingScopes ? { missingScopes: error.details.missingScopes } : {}),
      });
      return 2;
    }
    throw error;
  }
}

if (require.main === module) {
  main().then((code) => { process.exitCode = code; }).catch((error) => {
    process.stderr.write(`${error.stack || error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { main, parseArgs };
