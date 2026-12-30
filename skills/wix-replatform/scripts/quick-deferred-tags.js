#!/usr/bin/env node
'use strict';

// Adds the product tags a quick pass saved
// (quick-mode/deferred-product-tags.json) to the products it made. Run on a standard continuation
// after the standard import tasks have finished (so a tag the standard import made is reused), or
// on its own for a merchant who stays on quick mode and wants the tags in the dashboard.
//
//   node scripts/quick-deferred-tags.js --project-dir <project> [--dry-run]   (DRY_RUN in config/wix.env also counts)
//
// It runs as the quick follow-up `apply-deferred-product-tags`: the client may create product tags
// and set the public tags of products in the quick crosswalk, nothing else. A rerun sends nothing for
// products that already have their tags. Writes quick-mode/deferred-product-tags-applied.json; tags
// left out because the site holds no more go to execution/quick-limit-recoveries.ndjson, as the
// quick adapters did before.

const fs = require('node:fs/promises');
const path = require('node:path');
const capabilities = require('../lib/execution-capability');
const wixAuth = require('../lib/wix-auth');
const { readEnvFile, resolveDryRun } = require('../lib/config-env');
const writers = require('../resources/rp-target-wix/lib/wix-writers');
const deferredTags = require('../resources/rp-quick-runtime/lib/deferred-tags');
const recovery = require('../resources/rp-quick-runtime/lib/limit-recovery');

const quickPlatforms = require('../lib/quick-platforms.js');

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--project-dir') out.projectDir = argv[++i];
    else if (argv[i] === '--dry-run' || argv[i] === '--no-dry-run') continue; // read by resolveDryRun
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  if (!out.projectDir) throw new Error('Usage: quick-deferred-tags.js --project-dir <project> [--dry-run]');
  return out;
}
async function readJson(file) { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } }

async function run({ projectDir, dryRun, env = null, clientOptions = {} }) {
  // As every generated entrypoint: DRY_RUN in config/wix.env (or the process) counts, not only --dry-run.
  if (dryRun === undefined) dryRun = await resolveDryRun(projectDir, { argv: [] });
  const saved = await readJson(path.join(projectDir, deferredTags.DEFERRED_TAGS_FILE));
  if (!saved) return { status: 'nothing_saved' };
  // The quick adapters save their plan's adapter record ({ id, version, fingerprint }).
  const adapterId = typeof saved.adapter === 'string' ? saved.adapter : saved.adapter && saved.adapter.id;
  const adapter = quickPlatforms.byAdapterId(adapterId);
  if (!adapter) throw new Error(`deferred tags were saved by an unknown adapter: ${adapterId}`);
  const crosswalk = (await readJson(path.join(projectDir, adapter.crosswalk))) || {};
  const wixEnv = env || await readEnvFile(path.join(projectDir, 'config', 'wix.env')).catch((error) => { if (error.code === 'ENOENT') return {}; throw error; });
  if (!wixEnv.WIX_SITE_ID) throw new Error('WIX_SITE_ID is required in config/wix.env');
  if (dryRun) {
    const ids = crosswalk.product || {};
    const products = (saved.products || []).filter((row) => ids[String(row.sourceId)]);
    return { status: 'planned_dry_run', tags: saved.tags.length, products: products.length, notInQuickCrosswalk: (saved.products || []).length - products.length };
  }
  const quickRun = capabilities.startQuickRun({ projectDir, adapterId, siteId: wixEnv.WIX_SITE_ID, dryRun: false });
  // As the quick adapters: a process-env token is used as given; otherwise the site's token renews itself.
  const credentials = clientOptions.authToken ? {} : process.env.WIX_AUTH_TOKEN ? { authToken: process.env.WIX_AUTH_TOKEN } : { tokenSource: wixAuth.createWixTokenSource({ projectDir, siteId: wixEnv.WIX_SITE_ID }) };
  const wix = writers.createWixClient({ capability: capabilities.bindQuickSetup(quickRun, writers.DEFERRED_TAGS_OPERATION), ...credentials, ...clientOptions });
  return deferredTags.applyDeferredProductTags({ projectDir, wix, writers, crosswalk, isInterruption: wixAuth.isRunInterruption,
    recordLimit: (names) => recovery.appendRecoveries(projectDir, adapterId, 'deferred-product-tags', names.map((name) => ({ code: 'stores_product_tag_site_limit', field: 'product_tag', action: 'omitted', outcome: 'skipped', name }))) });
}

let projectDirForExit = null;
async function main() {
  const options = args(process.argv.slice(2));
  projectDirForExit = path.resolve(options.projectDir);
  const projectDir = path.resolve(options.projectDir);
  const result = await run({ projectDir, dryRun: await resolveDryRun(projectDir) });
  process.stdout.write(`${JSON.stringify({ ok: true, ...result, rows: undefined })}\n`);
}
if (require.main === module) main().catch(async (error) => { process.stderr.write(`${error.message}\n`); process.exit(await wixAuth.stopExitCode(error, projectDirForExit)); });

module.exports = { run };
