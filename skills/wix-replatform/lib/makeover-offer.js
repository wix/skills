'use strict';

// What follows an import that put products on the Wix site: ask whether the user wants a new design for the store
// (the `store-makeover` skill), start it because the user already asked for it, build or update the branch they asked for
// from the finished design, or nothing. Read-only.
const fs = require('node:fs/promises');
const path = require('node:path');
const { getDecisionValue, getCompletionDeliveryMode } = require('./orchestration-decisions.js');
const { loadCollisions } = require('./catalog-baseline.js');
const { designStatus, readBranches } = require('./site-branches.js');
const { loadMigrationCompletionInputs, validateMigrationCompletion } = require('./migration-completion.js');

const QUESTION = 'Your products are on Wix. Want a new design for the store? It takes about 25 minutes.';
const ASK_ONLY_IF = 'You have a tool that makes images. Without one a makeover cannot run here: do not ask, and do not mention a makeover.';
// The skills folder this skill is installed in: the makeover's two skills sit next to it, or are not installed.
const SKILLS_DIR = path.resolve(__dirname, '..', '..');
const QUICK_ENDED = new Set(['completed', 'completed_with_issues']);

const json = async (file) => { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return null; } };
const exists = (file) => fs.access(file).then(() => true, () => false);
const quoted = (text) => `'${String(text).replace(/'/g, `'\\''`)}'`;

// Products known to be on the site, from either kind of completion report. A skipped product counts only with a record
// that names the site's own product: one that was there before the import, or one matched to it by address and name.
function productsOnSite(report, projectDir, existingSite) {
  if (!report) return 0;
  if (Array.isArray(report.entityCompleteness)) {
    return report.entityCompleteness.filter((row) => /^(stores\/)?products?$/.test(row?.entity || ''))
      .reduce((n, row) => n + (Number(row.imported) || 0) + (Number(row.alreadyPresentByCrosswalk) || 0), 0);
  }
  const kept = existingSite ? loadCollisions(projectDir).filter((row) => row.entity === 'stores/product' && row.targetId) : [];
  const listed = [report.writtenUnverified?.product, report.skippedFoundOnSite].filter(Array.isArray).reduce((n, rows) => n + rows.length, 0);
  return (Number(report.imported?.product) || 0) + listed + new Set(kept.map((row) => row.targetId)).size;
}

// The import ended: quick-run says so itself, or recorded it; any other run needs its valid completion receipt.
async function ended(projectDir, decisions, quickStatus) {
  if (quickStatus) return QUICK_ENDED.has(quickStatus);
  if (getDecisionValue(decisions, 'managementImportMode') === 'quick'
    && QUICK_ENDED.has((await json(path.join(projectDir, 'execution', 'quick-run-steps.json')))?.status)) return true;
  const inputs = await loadMigrationCompletionInputs(projectDir).catch(() => null);
  return !!inputs && validateMigrationCompletion(inputs.completion, { ...inputs, deliveryMode: getCompletionDeliveryMode(decisions) }).ok;
}

async function siteOf(projectDir) {
  const receipt = await json(path.join(projectDir, 'orchestration', 'destination.json'));
  if (receipt?.metaSiteId) return receipt.metaSiteId;
  const env = await fs.readFile(path.join(projectDir, 'config', 'wix.env'), 'utf8').catch(() => '');
  return /^\s*(?:export\s+)?WIX_SITE_ID=["']?([\w-]+)/m.exec(env)?.[1] || null;
}

// What the makeover's own branch needs: `build`, `update` (the design changed after it was built), or null. Only a Studio 2
// site takes one.
async function branchNeeds(projectDir, design) {
  const receipt = await json(path.join(projectDir, 'orchestration', 'destination.json'));
  if (receipt?.status !== 'verified' || receipt.requestedSiteType !== 'studio2' || !await exists(path.join(design, 'index.html'))) return null;
  const entry = (await readBranches(projectDir))?.branches?.find((item) => item.design?.dir === design);
  const state = entry ? (await designStatus(projectDir, entry)).state : 'not_built';
  return { not_built: 'build', changed: 'update' }[state] || null;
}

async function makeoverOffer(dir, { quickStatus, skillsDir = SKILLS_DIR } = {}) {
  const projectDir = path.resolve(dir);
  const none = (reason, more = {}) => ({ next: 'none', reason, ...more });
  const run = path.join(skillsDir, 'store-makeover', 'scripts', 'run.js');
  if (!await exists(run) || !await exists(path.join(skillsDir, 'product-media', 'SKILL.md'))) return none('not_installed');
  const decisions = (await json(path.join(projectDir, 'orchestration', 'decisions.json'))) || {};
  if (!await ended(projectDir, decisions, quickStatus)) return none('not_finished');
  const products = productsOnSite(await json(path.join(projectDir, 'execution', 'completion-report.json')), projectDir, getDecisionValue(decisions, 'targetSiteStrategy') === 'existing_site');
  const site = await siteOf(projectDir);
  if (!products || !site) return none('no_products');
  // A makeover, or a change to one, that stopped halfway goes on: `start` continues it. One that ended is only named.
  const report = path.join(projectDir, 'makeover', 'report', 'report.html');
  const made = (await json(path.join(projectDir, 'makeover', 'run.json')))?.status, open = made === 'running';
  const choice = decisions.makeover?.value;
  const design = path.join(projectDir, 'makeover', '5-site', 'prototype');
  const branch = made === 'done' && choice === 'branch' ? await branchNeeds(projectDir, design) : null;
  if (branch) return { next: 'branch', reason: null, choice, branch, site, design, report };
  if (!open && (made === 'done' || await exists(report))) return none('already_made', { report });
  if (choice === 'no' && !open) return none('declined');
  const store = getDecisionValue(decisions, 'sourceUrl');
  if (!/^https?:\/\//i.test(store || '')) return none('no_store_address', { site, products });
  // The makeover shares this project's folder, wherever the agent runs the command from.
  const start = `REPLATFORM_MIGRATIONS_DIR=${quoted(path.dirname(projectDir))} node ${quoted(run)} start ${quoted(store)} --site ${site} --project ${quoted(path.basename(projectDir))}`;
  const next = open || ['yes', 'branch'].includes(choice) ? 'start' : 'ask';
  return { next, reason: null, choice: choice || null, store, site, products, ...(next === 'ask' ? { askOnlyIf: ASK_ONLY_IF } : {}), question: QUESTION, start };
}

module.exports = { makeoverOffer, QUESTION };
