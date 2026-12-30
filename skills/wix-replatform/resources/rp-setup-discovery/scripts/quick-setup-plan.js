#!/usr/bin/env node
'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { featureApp } = require('../../../lib/frontend-feature-apps.js');
const { readSourceFeatures } = require('./source-features.js');

async function readJson(file) { return JSON.parse(await fs.readFile(file, 'utf8')); }
async function writeJson(file, value) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8'); }
function envValue(text, key) { const match = text.match(new RegExp(`^${key}=(.*)$`, 'm')); return match ? match[1].trim() : null; }
async function siteStrategy(projectDir) { try { return envValue(await fs.readFile(path.join(projectDir, 'config', 'wix.env'), 'utf8'), 'WIX_SITE_STRATEGY'); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } }
// The target site type, from decisions.json in either shape (`"studio2"` or `{ "value": "studio2" }`).
async function targetSiteType(projectDir) {
  let decisions;
  try { decisions = await readJson(path.join(projectDir, 'orchestration', 'decisions.json')); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const entry = decisions && decisions.targetSiteType;
  return entry && typeof entry === 'object' ? entry.value || null : entry || null;
}
function requirementsFor(plan, muteInEffect, siteType, sourceFeatures = []) {
  const capabilities = new Set(plan.requiredWixCapabilities || []);
  const hasPosts = (plan.entities || []).some((entity) => entity.id === 'post');
  const result = [];
  if (muteInEffect) result.push({ id: 'mute-site-notifications', order: 10, severity: 'blocker', automation: 'automatable', expected: 'site notifications are muted', verification: 'getSiteMuteState returns muted=true' });
  if (capabilities.has('stores')) result.push({ id: 'wix-stores', order: 20, severity: 'blocker', automation: 'automatable', expected: 'Wix Stores is installed', verification: 'app installation state is enabled' });
  if (capabilities.has('blog')) result.push({ id: 'wix-blog', order: 40, severity: 'blocker', automation: 'automatable', expected: 'Wix Blog is installed', verification: 'app installation state is enabled' });
  // A Studio 2 copy follows the source: each feature the source home page shows that a Wix app does gets
  // that app before the copy's export. No feature found, no app.
  if (siteType === 'studio2') {
    for (const { feature } of sourceFeatures) {
      const row = featureApp(feature);
      if (row) result.push({ id: row.quickId, order: 45, severity: 'blocker', automation: 'automatable', expected: `${row.name} is installed (the source shows a ${row.feature})`, verification: 'app installation state is enabled' });
    }
  }
  if (hasPosts) result.push({ id: 'blog-fallback-author', order: 50, severity: 'blocker', automation: 'automatable', expected: 'dedicated fallback Blog member exists and WIX_BLOG_FALLBACK_MEMBER_ID is persisted', verification: 'member lookup and config key status' });
  return result;
}
async function main() {
  if (['--help', '-h'].includes(process.argv[2])) { console.log('Usage: quick-setup-plan.js <projectDir>'); return; }
  const projectDir = process.argv[2] && path.resolve(process.argv[2]);
  if (!projectDir) throw new Error('Usage: quick-setup-plan.js <projectDir>');
  const plan = await readJson(path.join(projectDir, 'quick-mode', 'plan.json'));
  if (plan.managementImportMode !== 'quick' || !plan.adapter || !Array.isArray(plan.entities)) throw new Error('quick-mode/plan.json is not a valid quick plan');
  const strategy = await siteStrategy(projectDir);
  if (!strategy) throw new Error('WIX_SITE_STRATEGY is required before quick setup discovery');
  // The same mute reading as the router. An unanswered existing site stops here.
  const mute = await require('../../../lib/notification-mute.js').readNotificationMute(projectDir);
  if (mute.errors.length) throw new Error(`notification mute config is invalid: ${mute.errors.map((error) => error.code).join(', ')}`);
  if (mute.needsAnswer) throw new Error('the operator has not answered whether to mute this existing site\'s notifications (decision notificationMute); ask at intake before setup discovery');
  // Apps belong to the site: a Studio 2 branch (--branches) needs the same feature apps as a Studio 2 site.
  const branches = await require('../../../lib/site-branches.js').readBranches(projectDir);
  const anyStudio2 = Boolean(branches && Array.isArray(branches.branches) && branches.branches.some((entry) => entry.type === 'studio2'));
  const siteType = anyStudio2 ? 'studio2' : await targetSiteType(projectDir);
  // Only a Studio 2 copy reads the source's features; its record is setup/source-features.json.
  const sourceFeatures = siteType === 'studio2' ? (await readSourceFeatures(projectDir, { source: plan.sourceUrl || null, sourceIsBase: true })).features : [];
  const requirements = requirementsFor(plan, mute.inEffect === true, siteType, sourceFeatures);
  const generatedAt = new Date().toISOString();
  const common = { schemaVersion: 1, generatedAt, managementImportMode: 'quick', adapter: plan.adapter, sourcePlan: 'quick-mode/plan.json', siteStrategy: strategy, requirements };
  await writeJson(path.join(projectDir, 'setup', 'setup-plan.json'), { ...common, steps: requirements.map((requirement) => ({ ...requirement, action: requirement.id })) });
  await writeJson(path.join(projectDir, 'setup', 'setup-requirements.json'), common);
  // setup-blockers.json is no longer seeded here: execute-setup.js is the sole writer of
  // real blocker content (empty on full success, populated on a genuine failure), so a
  // permanent blockers:[] stub written before setup ever runs would otherwise let a stale
  // "no blockers" file survive a later failure. Its absence before setup runs is itself the
  // correct "setup hasn't run yet" signal.
  await writeJson(path.join(projectDir, 'setup', 'llm-handoff.json'), { schemaVersion: 1, generatedAt, needsLlm: false, reason: 'Quick setup requirements are derived from the adapter contract.' });
  // The site locale entity runs after notification safety and before every other setup write.
  const regional = await require('../../../lib/site-regional.js').emitRegionalSetup(projectDir, { order: 15 });
  if (regional.emitted) {
    const index = requirements.findIndex((item) => item.id === 'mute-site-notifications');
    requirements.splice(index < 0 ? 0 : index + 1, 0, { id: 'import-site-locale', expected: 'the site locale is verified, applied, or explicitly kept by the owner' });
  }
  await fs.mkdir(path.join(projectDir, 'setup', 'review'), { recursive: true });
  await fs.writeFile(path.join(projectDir, 'setup', 'review', 'setup-summary.md'), `# Quick setup summary\n\n${requirements.map((item) => `- ${item.id}: ${item.expected}`).join('\n')}\n`, 'utf8');
  console.log(JSON.stringify({ ok: true, requirements: requirements.map((item) => item.id) }));
}
main().catch((error) => { console.error(error.message); process.exit(1); });
