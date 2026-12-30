#!/usr/bin/env node
'use strict';

// Quick-mode capture of a product CSV, from any platform's export or made by hand. The file is read
// with fixed code (`lib/read.js`), turned into the shared quick source shape, and written by the
// shared quick writer, exactly as a public store's products are. No question is asked: a file whose
// columns cannot be placed stops at preflight and says which map to write.
//
// The file states no store settings. A `Currency` column is used when the file has one; any setting
// the file does not state stays the site's own (the contract's `unstatedRegional: "site"`).
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');

const capabilities = require('../../../lib/execution-capability');
const sourceRegional = require('../../../lib/source-regional');
const wixAuth = require('../../../lib/wix-auth');
const catalogBaseline = require('../../../lib/catalog-baseline');
const weight = require('../lib/weight.js');
const sourceCoverage = require('../../../lib/source-coverage.js');
const siteRegional = require('../../../lib/site-regional');
const recovery = require('../../rp-quick-runtime/lib/limit-recovery.js');
const importProgress = require('../../rp-quick-runtime/lib/import-progress.js');
const quickHandoff = require('../../rp-quick-runtime/lib/quick-handoff.js');
const quickProducts = require('../../rp-quick-runtime/lib/quick-products.js');
const quickParallel = require('../../rp-quick-runtime/lib/quick-parallel.js');
const productBatch = require('../../rp-target-wix/lib/product-batch.js');
const deferredTags = require('../../rp-quick-runtime/lib/deferred-tags.js');
const shape = require('../../rp-quick-runtime/lib/source-shape.js');
const csv = require('../lib/read.js');
const report = require('../lib/report.js');
const links = require('../lib/link.js');
const { deriveStatus } = require('../../rp-quick-woocommerce/scripts/quick-mode.js');

const ADAPTER_DIR = path.resolve(__dirname, '..');
const CONTRACT_PATH = path.join(ADAPTER_DIR, 'quick-mode.json');
const CONTRACT = require(CONTRACT_PATH);
const ENTITY_IDS = CONTRACT.entities.map((entity) => entity.id);
// The agent's column map, when the file's columns are not all known (one map, or { maps: [...] }).
const COLUMN_MAP_FILE = path.join('quick-mode', 'csv-column-map.json');
// What the read found beyond the records: rows set aside, columns not imported, categories merged.
const READ_FILE = path.join('quick-mode', 'csv-read.json');

const fingerprint = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const readJson = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
async function readJsonIfPresent(file) { try { return await readJson(file); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } }
async function writeJson(file, value) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8'); }
async function writeNdjson(file, rows) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : ''), 'utf8'); }
async function readLines(file) { try { return (await fs.readFile(file, 'utf8')).split(/\r?\n/).filter(Boolean).map(JSON.parse); } catch (error) { if (error.code === 'ENOENT') return []; throw error; } }

async function loadEnv(projectDir, name) {
  const values = {};
  try {
    for (const line of (await fs.readFile(path.join(projectDir, 'config', name), 'utf8')).split(/\r?\n/)) {
      const matched = line.trim().match(/^([A-Z0-9_]+)=(.*)$/);
      if (matched) values[matched[1]] = matched[2].replace(/^['"]|['"]$/g, '').trim();
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  return values;
}

// The files, as the one command wrote them to config/source.csv.env (a JSON list of absolute paths).
async function sourceFiles(projectDir) {
  const value = { ...(await loadEnv(projectDir, 'source.csv.env')), ...process.env }[CONTRACT.sourceUrlKey];
  if (!value) throw new Error(`${CONTRACT.sourceUrlKey} is required (config/source.csv.env)`);
  let files;
  try { files = JSON.parse(value); } catch { files = [value]; }
  return [].concat(files).map((file) => path.resolve(projectDir, String(file)));
}

async function readSource(projectDir) {
  const files = await sourceFiles(projectDir);
  const parsed = csv.readFiles(await Promise.all(files.map(async (file) => ({ name: path.basename(file), buffer: await fs.readFile(file) }))));
  const saved = await readJsonIfPresent(path.join(projectDir, COLUMN_MAP_FILE));
  return {
    files: files.map((file, index) => ({ path: file, sha256: parsed[index].sha256, rows: parsed[index].records.length })),
    catalog: csv.readCatalog(parsed, { saved }),
  };
}

// --- preflight ----------------------------------------------------------------------------------
// The whole file is read here, so a file that cannot be imported stops before a site is created.
async function preflight(projectDir) {
  const generatedAt = new Date().toISOString();
  const adapter = { id: CONTRACT.id, version: CONTRACT.version, fingerprint: fingerprint(CONTRACT) };
  const done = async (fields) => { const out = { schemaVersion: 1, generatedAt, adapter, ...fields }; await writeJson(path.join(projectDir, 'quick-mode', 'preflight.json'), out); return out; };
  let source;
  try { source = await readSource(projectDir); } catch (error) {
    return done({ status: 'blocked', reason: 'csv-unreadable', message: `the CSV could not be read: ${error.message}`, checks: [{ entity: 'product', ok: false, status: 'unreadable' }] });
  }
  const { files, catalog } = source;
  if (catalog.unmapped) {
    const { unmapped } = catalog.unmapped;
    return done({
      files, status: 'blocked', reason: 'csv-columns-unmapped', agentStep: true, columnMap: COLUMN_MAP_FILE, unmapped: catalog.unmapped,
      message: `the file's ${unmapped.join(' and ')} column is not known. Do not ask the merchant: write ${COLUMN_MAP_FILE} from the headers and samples under "unmapped" in quick-mode/preflight.json (resources/rp-quick-csv/SKILL.md), then run the same command again${catalog.unmapped.errors && catalog.unmapped.errors.length ? `. The saved map was not used: ${catalog.unmapped.errors.join('; ')}` : ''}`,
      checks: [{ entity: 'product', ok: false, status: 'columns-unmapped' }],
    });
  }
  if (catalog.noProducts || (!catalog.products.length && !catalog.setAside.length)) {
    return done({ files, status: 'blocked', reason: 'csv-no-product-file', message: `${(catalog.noProducts && catalog.noProducts.message) || 'no row of the files is a product'}; quick mode imports products only, so this file takes the standard import`, checks: [{ entity: 'product', ok: false, status: 'no-products' }] });
  }
  if (!catalog.products.length) {
    return done({ files, status: 'blocked', reason: 'csv-no-importable-rows', setAside: catalog.setAside.slice(0, 50), message: `none of the ${catalog.setAside.length} product row(s) can be imported (${[...new Set(catalog.setAside.map((row) => row.reason))].join(', ')}); fix them in the file and run the command again`, checks: [{ entity: 'product', ok: false, status: 'no-importable-rows' }] });
  }
  const { currencies } = catalog;
  if (catalog.unreadableCurrencies && catalog.unreadableCurrencies.length) {
    const rows = catalog.unreadableCurrencies;
    return done({ files, status: 'blocked', reason: 'csv-currency-unreadable', unreadableCurrencies: rows.slice(0, 50), message: `${rows.length} row(s) state a currency that is not a three-letter code (first: line ${rows[0].line}, "${rows[0].value}"); write the code (EUR, USD, ...) in the file and run the command again`, checks: [{ entity: 'currency', ok: false, status: 'unreadable' }] });
  }
  if (currencies.length > 1) {
    return done({ files, status: 'blocked', reason: 'csv-currencies-mixed', message: `the file prices products in ${currencies.join(' and ')}; a site has one currency and quick mode never converts prices`, checks: [{ entity: 'currency', ok: false, status: 'mixed' }] });
  }
  return done({
    files, status: 'passed', maps: catalog.maps, ...(currencies.length ? { currency: currencies[0] } : {}),
    checks: [
      { entity: 'product', ok: true, records: catalog.products.length },
      { entity: 'product_category', ok: true, records: catalog.categories.length },
    ],
  });
}

// --- plan ---------------------------------------------------------------------------------------
// The file's currency when it has a currency column; every other setting is one the file does not
// state, and the site keeps its own (time zone included: recorded as unresolved, confirmed at cutover).
async function captureRegional(projectDir, generatedAt, currency) {
  const evidence = 'a product CSV states no store settings; the site keeps its own';
  const gap = { reason: 'not-exposed', evidence };
  return sourceRegional.writeSourceRegional(projectDir, sourceRegional.buildSourceRegional({
    adapter: CONTRACT.id, generatedAt,
    currency: currency ? { value: currency, evidence: 'the Currency column of the product file' } : gap,
    timeZone: { ...gap, inference: { basis: 'unresolved' } },
    primaryLanguage: gap,
  }));
}

async function plan(projectDir) {
  const preflightResult = await readJson(path.join(projectDir, 'quick-mode', 'preflight.json'));
  if (preflightResult.status !== 'passed') throw new Error('quick mode preflight must pass before planning');
  const stamp = { id: CONTRACT.id, version: CONTRACT.version, fingerprint: fingerprint(CONTRACT) };
  const generatedAt = new Date().toISOString();
  const coverage = await sourceCoverage.writeQuickPlanCoverage(projectDir, CONTRACT, { rawText: await fs.readFile(CONTRACT_PATH, 'utf8'), generatedAt });
  await captureRegional(projectDir, generatedAt, preflightResult.currency || null);
  const planResult = {
    schemaVersion: 1, generatedAt, managementImportMode: 'quick', adapter: stamp,
    files: preflightResult.files || [], ...(preflightResult.currency ? { currency: preflightResult.currency } : {}),
    entities: CONTRACT.entities, requiredWixCapabilities: CONTRACT.requiredWixCapabilities,
    excluded: CONTRACT.excluded, excludedCapabilities: CONTRACT.excludedCapabilities,
    sourceAuth: 'none', sourceCoverageContract: coverage.sourceCoverageContract,
  };
  await writeJson(path.join(projectDir, 'quick-mode', 'plan.json'), planResult);
  await writeJson(path.join(projectDir, 'execution', 'execution-manifest.json'), {
    schemaVersion: 1, generatedAt, managementImportMode: 'quick', adapter: stamp,
    extractCommand: `rp-${CONTRACT.id} extract`, importCommand: `rp-${CONTRACT.id} import`, entities: ENTITY_IDS,
  });
  return planResult;
}

// --- extract ------------------------------------------------------------------------------------
// The file read again (it is local and fast), held to the plan: a file changed since the plan is a
// different import, so it stops rather than import something nobody planned.
async function extract(projectDir) {
  const planResult = await readJson(path.join(projectDir, 'quick-mode', 'plan.json'));
  if (planResult.adapter.fingerprint !== fingerprint(CONTRACT)) throw new Error('quick adapter contract changed; re-run preflight and plan');
  const { files, catalog } = await readSource(projectDir);
  const planned = new Map((planResult.files || []).map((entry) => [entry.path, entry.sha256]));
  if (files.length !== planned.size || files.some((entry) => planned.get(entry.path) !== entry.sha256)) {
    throw new Error('a CSV file changed after this import was planned; nothing was imported. Import the changed file as a new project (into the same site: set WIX_SITE_ID in its config/wix.env)');
  }
  // A product carries its own categories, so its links are written with it (as quick Squarespace does).
  const rows = { product_category: catalog.categories, product: catalog.products };
  const entities = {};
  for (const entity of CONTRACT.entities) {
    const file = path.join(projectDir, 'data', 'source-extract', `${entity.id}.ndjson`);
    await writeNdjson(file, rows[entity.id]);
    entities[entity.id] = { file: path.relative(projectDir, file), route: entity.route, recordCount: rows[entity.id].length };
  }
  await writeJson(path.join(projectDir, READ_FILE), { schemaVersion: 1, files, maps: catalog.maps, setAside: catalog.setAside, notCarried: catalog.notCarried, mergedCategories: catalog.merged });
  const manifest = {
    schemaVersion: 1, generatedAt: new Date().toISOString(), managementImportMode: 'quick', adapter: planResult.adapter,
    files, entities, ...(planResult.currency ? { currency: planResult.currency } : {}),
  };
  await writeJson(path.join(projectDir, 'data', 'source-extract', 'manifest.json'), manifest);
  return manifest;
}

// --- import -------------------------------------------------------------------------------------
// The shared quick writer, as every public reader uses it. Only the CSV's own report rows are added.
async function importData(projectDir) {
  const planResult = await readJson(path.join(projectDir, 'quick-mode', 'plan.json'));
  const manifest = await readJson(path.join(projectDir, 'data', 'source-extract', 'manifest.json'));
  importProgress.assertQuickImportAdapter({ plan: planResult, manifest, current: { id: CONTRACT.id, version: CONTRACT.version, fingerprint: fingerprint(CONTRACT) } });
  await sourceCoverage.quickSummaryCoverage(projectDir);
  const env = { ...(await loadEnv(projectDir, 'wix.env')), ...process.env };
  if (!env.WIX_AUTH_TOKEN || !env.WIX_SITE_ID) throw new Error('WIX_AUTH_TOKEN and WIX_SITE_ID are required for quick import');
  const writers = require('../../rp-target-wix/lib/wix-writers.js');
  const dryRun = writers.createDryRunConfig(env, process.argv.slice(2)).dryRun;
  const quickRun = capabilities.startQuickRun({ projectDir, adapterId: CONTRACT.id, siteId: env.WIX_SITE_ID, dryRun });
  const credentials = () => (dryRun || process.env.WIX_AUTH_TOKEN ? { authToken: env.WIX_AUTH_TOKEN } : { tokenSource: wixAuth.createWixTokenSource({ projectDir, siteId: env.WIX_SITE_ID }) });
  const regionalRefused = {};
  const clientFor = async (id) => {
    const entity = CONTRACT.entities.find((row) => row.id === id);
    if (entity.dependsOn.some((dependency) => regionalRefused[dependency])) { regionalRefused[id] = 'DEPENDENCY_REFUSED'; return null; }
    const dependency = siteRegional.regionalDependency({ projectDir, siteId: env.WIX_SITE_ID, entityRefs: [entity.target] });
    if (!dependency.ok) { regionalRefused[id] = dependency.code; return null; }
    return writers.createWixClient({ capability: capabilities.bindQuickEntity(quickRun, id), ...credentials() });
  };
  const sourceDir = path.join(projectDir, 'data', 'source-extract');
  const crosswalkPath = path.join(projectDir, CONTRACT.crosswalk);
  let crosswalk = {};
  try { crosswalk = await readJson(crosswalkPath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const seen = (entity, sourceId) => crosswalk[entity] && crosswalk[entity][String(sourceId)];
  const remember = (entity, sourceId, targetId) => { if (!dryRun) { crosswalk[entity] ||= {}; crosswalk[entity][String(sourceId)] = targetId; } };
  const checkpoint = async () => { if (!dryRun) await recovery.writeFileAtomic(crosswalkPath, `${JSON.stringify(crosswalk, null, 2)}\n`); };
  const summary = { schemaVersion: 1, generatedAt: new Date().toISOString(), managementImportMode: 'quick', adapter: planResult.adapter, dryRun, imported: {}, recovered: 0, recoveryCounts: {}, excluded: CONTRACT.excluded, regionalRefused };
  if (!dryRun) await importProgress.writeQuickImportStartedMarker(projectDir, planResult.adapter);
  let sweepWix = null;
  const sweepClient = () => (sweepWix ||= writers.createWixClient({ capability: capabilities.bindQuickSetup(quickRun, 'clear-install-seeded-catalog'), ...credentials() }));
  if (!dryRun) await quickProducts.sweepLateSamples({ projectDir, wix: sweepClient(), writers, crosswalk, summary });

  const categoryIds = new Map();
  const holdCollision = (sourceId, target) => {
    if (!dryRun) catalogBaseline.recordCollision(projectDir, { entity: 'stores/category', sourceKey: String(sourceId), targetId: target.id, slug: target.slug ?? null });
    summary.skipped ||= {}; summary.skipped.product_category ||= [];
    summary.skipped.product_category.push({ sourceId: String(sourceId), reason: catalogBaseline.collisionError('stores/category', target.id).message });
  };
  let wix = await clientFor('product_category');
  if (wix) {
    // A category this import made earlier (same slug, not on the store before it) is used again. A
    // category that was on the store before this import (an existing site) is never adopted or
    // duplicated: the file's category is held and reported, as every quick platform does.
    const baseline = catalogBaseline.protectedIds(projectDir).categories;
    const destination = await writers.queryAllStoresCategories(wix);
    const existing = new Map(destination.filter((item) => !baseline.has(item.id)).map((item) => [shape.slug(item.slug), item]));
    const held = new Map(destination.filter((item) => baseline.has(item.id)).map((item) => [shape.slug(item.slug), item]));
    for (const row of await readLines(path.join(sourceDir, 'product_category.ndjson'))) {
      const known = seen('product_category', row.id);
      if (known && baseline.has(known)) { holdCollision(row.id, { id: known }); continue; }
      if (known) { categoryIds.set(String(row.id), known); continue; }
      const input = shape.categoryInput(row);
      const match = existing.get(input.slug);
      if (!match && held.has(input.slug)) { holdCollision(row.id, held.get(input.slug)); continue; }
      const created = match || await quickParallel.createStoresCategoryOnce(wix, writers, { ...input, treeReference: writers.STORES_TREE_REFERENCE }, { retry: (fn) => productBatch.withTransientRetry(fn) });
      categoryIds.set(String(row.id), created.id); remember('product_category', row.id, created.id);
      if (!dryRun) catalogBaseline.clearCollision(projectDir, 'stores/category', row.id);
      await checkpoint();
    }
    summary.imported.product_category = categoryIds.size;
    capabilities.finishQuickEntity(quickRun, 'product_category');
  }
  wix = await clientFor('product');
  if (wix) {
    const rows = await readLines(path.join(sourceDir, 'product.ndjson'));
    const slugCounts = shape.countSlugs(rows);
    // Tags are saved for a later full import, as every quick platform does, never created now.
    const saved = await deferredTags.saveDeferredProductTags(projectDir, { adapter: planResult.adapter, dryRun, products: rows.map((row) => ({ sourceId: row.id, tags: (row.tags || []).map((tag) => shape.text(tag.name)) })) });
    summary.deferred = { ...(summary.deferred || {}), product_tag: saved };
    // A weight in a unit the file states is written in the store's unit (lib/weight.js). A dry run
    // that cannot read the store leaves the numbers as written.
    let weightUnit = null;
    if (weight.hasStatedUnit(rows)) {
      try { weightUnit = await weight.siteWeightUnit(wix, writers); } catch (error) { if (!dryRun) throw error; }
    }
    const inUnit = (row) => (weightUnit ? weight.inSiteUnit(row, weightUnit.unit).row : row);
    if (weightUnit) summary.weightUnit = { ...weightUnit, converted: rows.reduce((sum, row) => sum + weight.inSiteUnit(row, weightUnit.unit).converted, 0) };
    await quickProducts.importQuickProducts({
      wix, writers, projectDir, siteId: env.WIX_SITE_ID, dryRun, adapter: planResult.adapter,
      crosswalk, remember, seen, checkpoint, rows, summary,
      sweepClient,
      slugOf: (row) => shape.uniqueSlug(row, slugCounts),
      nameOf: (row) => shape.text(row.name),
      build: (row) => shape.productPayload(inUnit(row), { slugCounts }),
      verify: (row, built, fullTarget, targetId) => quickProducts.productReceipt(writers, { sourceKey: String(row.id), canonical: built.canonical, payload: built.payload, fullTarget, targetId, siteId: env.WIX_SITE_ID, operation: 'quick-csv-product' }),
      links: rows.flatMap((row) => (row.categories || []).map((category) => ({ sourceProductId: String(row.id), categoryId: categoryIds.get(String(category.id)), edgeId: `${category.id}:${row.id}`, categoryName: category.name ?? String(category.id) }))),
      linkEntity: 'product_category_link',
    });
    // A unit taken from the country is checked once the store has products: if Wix chose the other
    // unit, the converted weights are wrong and are listed for the operator.
    if (!dryRun && weightUnit && weightUnit.basis === 'country' && summary.weightUnit.converted) {
      const stored = await weight.siteWeightUnit(wix, writers);
      if (stored.basis === 'store' && stored.unit !== weightUnit.unit) summary.weightUnit.storeUnit = stored.unit;
    }
    if (!dryRun) summary.onSite = quickHandoff.onSiteProducts(rows, (row) => seen('product', row.id) || seen('product_candidate', row.id), (row) => shape.text(row.name));
    capabilities.finishQuickEntity(quickRun, 'product');
  }
  await checkpoint();
  summary.status = deriveStatus(summary, manifest);
  Object.assign(summary, await sourceCoverage.quickSummaryCoverage(projectDir));
  quickProducts.attachProductActions(summary);
  report.attachCsvActions(summary, await readJsonIfPresent(path.join(projectDir, READ_FILE)), await readLines(path.join(sourceDir, 'product.ndjson')));
  catalogBaseline.quickReport(projectDir, summary);
  if (!dryRun) quickHandoff.stampLastWrite(summary);
  await recovery.writeFinalReport(projectDir, summary, { dryRun });
  await writeJson(path.join(projectDir, 'execution', dryRun ? 'dry-run-completion-report.json' : 'completion-report.json'), summary);
  await quickHandoff.finish(projectDir, summary, { dryRun });
  return summary;
}

// `fetch-link <projectDir> <link>`: downloads a public CSV link once into the project (lib/link.js).
// Answers { ok, command, status: 'saved', path } or, for a refused link, { ok: false, status: 'refused',
// reason, message } with exit code 12; nothing is written to Wix either way. `options` is for tests.
async function fetchLinkAnswer(projectDir, link, options = {}) {
  try {
    const saved = await links.fetchLink(projectDir, link, options);
    return { code: 0, answer: { ok: true, command: 'fetch-link', status: 'saved', path: saved.path, reused: Boolean(saved.reused) } };
  } catch (error) {
    if (!(error instanceof links.LinkRefusal)) throw error;
    return { code: 12, answer: { ok: false, command: 'fetch-link', status: 'refused', reason: error.reason, message: error.message } };
  }
}

async function main() {
  const [command, projectDirArg] = process.argv.slice(2);
  if (command === 'fetch-link') {
    if (!projectDirArg || !process.argv[4]) throw new Error('Usage: quick-mode.js fetch-link <projectDir> <link>');
    const { code, answer } = await fetchLinkAnswer(path.resolve(projectDirArg), process.argv[4]);
    process.stdout.write(`${JSON.stringify(answer)}\n`);
    process.exitCode = code;
    return;
  }
  const commands = { preflight, plan, extract, import: importData };
  if (!command || !projectDirArg || !commands[command]) throw new Error('Usage: quick-mode.js <preflight|plan|extract|import> <projectDir>, or fetch-link <projectDir> <link>');
  const result = await commands[command](path.resolve(projectDirArg));
  process.stdout.write(`${JSON.stringify({ ok: true, command, status: result.status || 'completed' })}\n`);
}
if (require.main === module) main().catch(async (error) => { process.stderr.write(`${error.message}\n`); process.exit(await wixAuth.stopExitCode(error, process.argv[3] && path.resolve(process.argv[3]))); });

module.exports = { main, preflight, plan, extract, importData, captureRegional, fetchLinkAnswer, CONTRACT };
