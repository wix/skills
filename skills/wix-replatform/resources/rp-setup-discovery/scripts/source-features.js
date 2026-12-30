#!/usr/bin/env node
'use strict';

// Reads the source home page once and records which features of the feature table it shows:
// setup installs a feature's Wix app only when the source shows it. Writes setup/source-features.json:
// { schemaVersion, sourceUrl, readAt, checked: [feature], features: [{ feature, evidence }] }, plus `error` when the page could
// not be read (then `features` is empty and setup goes on; the copy's check still catches a feature).
//
//   node source-features.js <projectDir> [--source <url>]
const fs = require('node:fs/promises');
const path = require('node:path');
const { detectFeatures, FEATURE_APPS } = require('../../../lib/frontend-feature-apps.js');
const { fetchPublicDocument } = require('../../../lib/document-url-guard.js');

const RECORD = path.join('setup', 'source-features.json');
const MAX_BYTES = 3 * 1000 * 1000;

async function readJsonOrNull(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
const valueOf = (entry) => (entry && typeof entry === 'object' ? entry.value : entry) || null;

// The source URL: the flag, else the run's decision, else the standard discovery's schema.
async function sourceUrlFor(projectDir, flag) {
  if (flag) return flag;
  const decisions = await readJsonOrNull(path.join(projectDir, 'orchestration', 'decisions.json'));
  const decided = valueOf(decisions && decisions.sourceUrl);
  if (decided) return decided;
  const schema = await readJsonOrNull(path.join(projectDir, 'source-schema.json'));
  return (schema && schema.sourceUrl) || null;
}

// The source's home page, as an origin only: a login, path, query or fragment in the given URL is never fetched
// or recorded (the record is a project file). `isBase` says the URL is the store's own base (the quick plan's
// sourceUrl, which keeps a sub-path such as /shop1): its path is kept, so a sub-site is not read at the host's root.
function homeUrl(sourceUrl, isBase = false) {
  try {
    const url = new URL(sourceUrl);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    return isBase ? `${url.origin}${url.pathname.replace(/\/*$/, '/')}` : `${url.origin}/`;
  } catch { return null; }
}

// The table's features, in order: a record read against another table (one without a later row) is read again.
const checkedFeatures = () => FEATURE_APPS.map((row) => row.feature);
const sameList = (a, b) => Array.isArray(a) && a.length === b.length && a.every((x, i) => x === b[i]);

// Reads (or, for the same source home and the same table, reuses) the record. `fetchDocument` is injectable for tests.
async function readSourceFeatures(projectDir, { source = null, sourceIsBase = false, fetchDocument = fetchPublicDocument, now = () => new Date() } = {}) {
  const sourceUrl = homeUrl(await sourceUrlFor(projectDir, source), Boolean(source) && sourceIsBase);
  const file = path.join(projectDir, RECORD);
  const prior = await readJsonOrNull(file);
  const checked = checkedFeatures();
  if (prior && sourceUrl && prior.sourceUrl === sourceUrl && !prior.error && Array.isArray(prior.features) && sameList(prior.checked, checked)) return prior;
  const record = { schemaVersion: 1, sourceUrl, readAt: now().toISOString(), checked, features: [] };
  if (!sourceUrl) record.error = 'no source URL (pass --source, or record decision sourceUrl)';
  else {
    const page = await fetchDocument(sourceUrl, { maxBytes: MAX_BYTES });
    if (page && page.ok) record.features = detectFeatures(Buffer.from(page.bytes).toString('utf8'));
    else record.error = `the source home page could not be read: ${(page && page.reason) || 'unknown'}`;
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  return record;
}

async function main() {
  const args = process.argv.slice(2);
  if (!args[0] || ['--help', '-h'].includes(args[0])) { console.log('Usage: source-features.js <projectDir> [--source <url>]'); return; }
  const at = args.indexOf('--source');
  const record = await readSourceFeatures(path.resolve(args[0]), { source: at >= 0 ? args[at + 1] : null });
  console.log(JSON.stringify(record));
}

if (require.main === module) main().catch((error) => { console.error(error.stack || error.message); process.exit(1); });

module.exports = { readSourceFeatures, RECORD };
