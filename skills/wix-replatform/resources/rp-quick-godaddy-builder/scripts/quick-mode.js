#!/usr/bin/env node
'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');

const { readEnvFile } = require('../../../lib/config-env');
const capabilities = require('../../../lib/execution-capability');
const sourceRegional = require('../../../lib/source-regional');
const wixAuth = require('../../../lib/wix-auth');
const catalogBaseline = require('../../../lib/catalog-baseline');
const sourceCoverage = require('../../../lib/source-coverage.js');
const siteRegional = require('../../../lib/site-regional');
const publicRead = require('../../rp-quick-runtime/lib/public-read.js');
const recovery = require('../../rp-quick-runtime/lib/limit-recovery.js');
const importProgress = require('../../rp-quick-runtime/lib/import-progress.js');
const quickHandoff = require('../../rp-quick-runtime/lib/quick-handoff.js');
const quickProducts = require('../../rp-quick-runtime/lib/quick-products.js');
const quickParallel = require('../../rp-quick-runtime/lib/quick-parallel.js');
const productBatch = require('../../rp-target-wix/lib/product-batch.js');
const deferredTags = require('../../rp-quick-runtime/lib/deferred-tags.js');
const shape = require('../../rp-quick-runtime/lib/source-shape.js');
const pageReader = require('../../rp-quick-runtime/lib/page-reader.js');
const { fit } = require('../../rp-quick-duda/lib/categories');
const { inventoryForVariant } = require('../../rp-target-wix/lib/stores-inventory');
const store = require('../lib/read.js');
const { deriveStatus } = require('../../rp-quick-woocommerce/scripts/quick-mode.js');

const ADAPTER_DIR = path.resolve(__dirname, '..');
const CONTRACT_PATH = path.join(ADAPTER_DIR, 'quick-mode.json');
const CONTRACT = require(CONTRACT_PATH);
const ENTITY_IDS = CONTRACT.entities.map((entity) => entity.id);

const fingerprint = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const readJson = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
async function writeJson(file, value) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8'); }
async function writeNdjson(file, rows) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : ''), 'utf8'); }
async function readLines(file) {
  return (await fs.readFile(file, 'utf8')).split(/\r?\n/).filter(Boolean).map(JSON.parse);
}

async function loadEnv(projectDir, name) {
  try { return await readEnvFile(path.join(projectDir, 'config', name)); }
  catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
}

async function sourceOf(projectDir) {
  const env = { ...(await loadEnv(projectDir, 'source.godaddy-builder.env')), ...process.env };
  return { sourceUrl: publicRead.publicOrigin(env.GODADDY_SITE_URL) };
}

async function preflight(projectDir, { readerOptions = {} } = {}) {
  const { sourceUrl } = await sourceOf(projectDir);
  const out = { schemaVersion: 1, generatedAt: new Date().toISOString(), sourceUrl,
    adapter: { id: CONTRACT.id, version: CONTRACT.version, fingerprint: fingerprint(CONTRACT) } };
  try {
    Object.assign(out, await store.probe(sourceUrl, readerOptions), { status: 'passed' });
  } catch (error) {
    Object.assign(out, { status: 'blocked', reason: error.code || 'SOURCE_UNREADABLE',
      message: error.fields ? error.message : 'Cannot read the public storefront. Use the standard import.', ...error.fields });
  }
  out.checks = [{ entity: 'product', ok: out.status === 'passed' }];
  await writeJson(path.join(projectDir, 'quick-mode', 'preflight.json'), out);
  return out;
}

async function plan(projectDir) {
  const { sourceUrl } = await sourceOf(projectDir);
  const preflightResult = await readJson(path.join(projectDir, 'quick-mode', 'preflight.json'));
  if (preflightResult.status !== 'passed') throw new Error('quick mode preflight must pass before planning');
  const stamp = { id: CONTRACT.id, version: CONTRACT.version, fingerprint: fingerprint(CONTRACT) };
  const generatedAt = new Date().toISOString();
  const coverage = await sourceCoverage.writeQuickPlanCoverage(projectDir, CONTRACT, { rawText: await fs.readFile(CONTRACT_PATH, 'utf8'), generatedAt });
  if (preflightResult.sourceUrl !== sourceUrl) throw new Error('Source changed. Repeat preflight.');
  const identity = preflightResult.identity;
  const regional = identity.regional;
  await sourceRegional.writeSourceRegional(projectDir, sourceRegional.buildSourceRegional({ adapter: CONTRACT.id, generatedAt, ...regional }));
  const planResult = {
    schemaVersion: 1, generatedAt, managementImportMode: 'quick', adapter: stamp, sourceUrl, identity,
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
async function extract(projectDir, { readerOptions = {} } = {}) {
  const { sourceUrl } = await sourceOf(projectDir);
  const planResult = await readJson(path.join(projectDir, 'quick-mode', 'plan.json'));
  if (planResult.adapter.fingerprint !== fingerprint(CONTRACT)) throw new Error('quick adapter contract changed; re-run preflight and plan');
  if (planResult.sourceUrl !== sourceUrl) throw new Error('Source changed. Repeat preflight and plan.');
  const file = path.join(projectDir, 'quick-mode', 'preflight.json');
  const saved = await readJson(file);
  const { records, categories, losses, skipped } = await store.readCatalog({
    sourceUrl, identity: planResult.identity, count: saved.status === 'passed' &&
      saved.sourceUrl === sourceUrl && saved.identity?.accountId === planResult.identity.accountId ? saved.count : null,
    options: readerOptions,
  }).catch(async error => {
    if (CONTRACT.extractRefusals[error.code]?.extract) {
      error.message = 'Requires Import Operator. Quick mode stopped reading the GoDaddy store at ' +
        sourceUrl + ' (' + error.code + '); nothing was imported. Run the same command again. If it stops again, ' +
        "run the standard import into the same Wix site, named in this result's destination.";
      if (error.code === 'CATALOG_CHANGED_DURING_READ') {
        await writeJson(file, { ...saved, ...extractRefusal(error) });
      }
    }
    throw error;
  });
  const edges = records.flatMap((record) => (record.categories || []).map((category) => ({
    id: `${category.id}:${record.id}`, productId: String(record.id), categoryId: String(category.id),
    ...(category.name ? { categoryName: category.name } : {}),
  })));
  const files = { product_category: categories, product: records, product_category_link: edges };
  const entities = {};
  for (const entity of CONTRACT.entities) {
    const rows = files[entity.id] || [];
    const file = path.join(projectDir, 'data', 'source-extract', `${entity.id}.ndjson`);
    await writeNdjson(file, rows);
    entities[entity.id] = { file: path.relative(projectDir, file), route: entity.route, recordCount: rows.length };
  }
  const manifest = {
    schemaVersion: 1, generatedAt: new Date().toISOString(), managementImportMode: 'quick',
    adapter: planResult.adapter, sourceUrl, entities,
    losses, skipped,
  };
  await writeJson(path.join(projectDir, 'data', 'source-extract', 'manifest.json'), manifest);
  return manifest;
}

// --- import -------------------------------------------------------------------------------------
function productPayload(row, slugCounts) {
  const built = shape.productPayload(row, { slugCounts });
  row.variants.forEach((variant, i) => {
    if (variant.quantity == null || variant.inStock == null) return;
    const canonical = built.canonical.variants[i];
    canonical.inventoryTracked = true;
    canonical.inventoryQuantity = variant.quantity;
    built.payload.variantsInfo.variants[i].inventoryItem = inventoryForVariant(canonical);
  });
  // Record stock alongside the other merchant actions once the Wix ID is known.
  row.losses.push(...built.recoveries.filter(loss => loss.code === 'stock-assumed-in-stock').map(loss => ({
    ...loss, reason: 'Stock not stated', action: 'Confirm or set stock in Business Manager before launch.',
  })));
  built.recoveries = built.recoveries.filter(loss => loss.code !== 'stock-assumed-in-stock');
  return built;
}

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
  pageReader.reportSkipped(summary, manifest);
  if (!dryRun) await importProgress.writeQuickImportStartedMarker(projectDir, planResult.adapter);
  let sweepWix = null;
  const sweepClient = () => (sweepWix ||= writers.createWixClient({ capability: capabilities.bindQuickSetup(quickRun, 'clear-install-seeded-catalog'), ...credentials() }));
  if (!dryRun) await quickProducts.sweepLateSamples({ projectDir, wix: sweepClient(), writers, crosswalk, summary });

  const categoryIds = new Map();
  let products;
  let edges = await readLines(path.join(sourceDir, 'product_category_link.ndjson'));
  let wix = await clientFor('product_category');
  if (wix) {
    const baseline = catalogBaseline.protectedIds(projectDir).categories;
    const destination = await writers.queryAllStoresCategories(wix);
    const existing = new Map(destination.filter((item) => !baseline.has(item.id)).map((item) => [shape.slug(item.slug), item]));
    const rows = await readLines(path.join(sourceDir, 'product_category.ndjson'));
    const known = row => seen('product_category', row.id) || existing.get(row.slug)?.id;
    const fitted = fit(rows, edges, destination, known);
    edges = fitted.edges;
    const held = new Set(destination.filter(c => baseline.has(c.id)).map(c => c.slug));
    if (fitted.categories.some(c => held.has(c.slug) || baseline.has(known(c)))) throw new Error('Protected destination category collision. Use the standard import.');
    for (const row of fitted.categories) {
      const input = shape.categoryInput(row);
      if (row.parentId) input.parentCategory = { id: categoryIds.get(row.parentId) };
      const targetId = known(row);
      const match = targetId && { id: targetId };
      const created = match || await quickParallel.createStoresCategoryOnce(wix, writers, { ...input, treeReference: writers.STORES_TREE_REFERENCE }, { retry: (fn) => productBatch.withTransientRetry(fn) });
      categoryIds.set(String(row.id), created.id); remember('product_category', row.id, created.id);
      if (!dryRun) catalogBaseline.clearCollision(projectDir, 'stores/category', row.id);
      await checkpoint();
    }
    for (const loss of fitted.losses) {
      const entry = { ...loss, targetId: categoryIds.get(loss.targetId) };
      if (!dryRun) await recovery.appendRecoveries(projectDir, planResult.adapter, loss.sourceId, [entry]);
      recovery.recordRecoveredRecord(summary, [entry]);
    }
    // Keep the original extract for recovery. Reconcile against the distinct, surviving
    // categories and links, never count a merged category as a separate Wix record.
    if (!dryRun && fitted.categories.length !== rows.length) {
      const membership = new Map();
      for (const edge of edges) {
        if (!membership.has(edge.productId)) membership.set(edge.productId, []);
        membership.get(edge.productId).push({ id: edge.categoryId });
      }
      products = await readLines(path.join(sourceDir, 'product.ndjson'));
      for (const row of products) row.categories = membership.get(row.id) || [];
      const files = { product_category: fitted.categories, product_category_link: edges, product: products };
      for (const [id, records] of Object.entries(files)) {
        const file = path.join('data', 'source-extract', 'fitted', id + '.ndjson');
        await writeNdjson(path.join(projectDir, file), records);
        Object.assign(manifest.entities[id], { file, recordCount: records.length });
      }
      await recovery.writeFileAtomic(path.join(sourceDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
    }
    summary.imported.product_category = categoryIds.size;
    capabilities.finishQuickEntity(quickRun, 'product_category');
  }
  let linkWix = null;
  wix = await clientFor('product');
  if (wix) {
    const rows = products ??= await readLines(path.join(sourceDir, 'product.ndjson'));
    const slugCounts = shape.countSlugs(rows);
    const saved = await deferredTags.saveDeferredProductTags(projectDir, { adapter: planResult.adapter, dryRun, products: rows.map((row) => ({ sourceId: row.id, tags: (row.tags || []).map((tag) => shape.text(tag.name)) })) });
    summary.deferred = { ...(summary.deferred || {}), product_tag: saved };
    await quickProducts.importQuickProducts({
      wix, writers, projectDir, siteId: env.WIX_SITE_ID, dryRun, adapter: planResult.adapter,
      crosswalk, remember, seen, checkpoint, rows, summary,
      sweepClient,
      slugOf: (row) => shape.uniqueSlug(row, slugCounts),
      nameOf: (row) => shape.text(row.name),
      build: (row) => productPayload(row, slugCounts),
      verify: (row, built, fullTarget, targetId) => quickProducts.productReceipt(writers, { sourceKey: String(row.id), canonical: built.canonical, payload: built.payload, fullTarget, targetId, siteId: env.WIX_SITE_ID, operation: 'quick-godaddy-builder-product' }),
      links: edges.map((edge) => ({
        sourceProductId: String(edge.productId), categoryId: categoryIds.get(String(edge.categoryId)),
        edgeId: String(edge.id), categoryName: edge.categoryName ?? String(edge.categoryId),
      })),
      linkEntity: 'product_category_link', linkImported: 'product_category_link',
      linkClient: async () => { capabilities.finishQuickEntity(quickRun, 'product'); linkWix = await clientFor('product_category_link'); return linkWix; },
    });
    if (!dryRun) summary.onSite = quickHandoff.onSiteProducts(rows, (row) => seen('product', row.id) || seen('product_candidate', row.id), (row) => shape.text(row.name));
    // `linkClient` already finished the product entity when it bound the link client; finishing it
    // twice is an error, so it is finished here only when no link was ever sent.
    if (!linkWix) capabilities.finishQuickEntity(quickRun, 'product');
  } else await clientFor('product_category_link');
  if (linkWix) capabilities.finishQuickEntity(quickRun, 'product_category_link');
  // Target IDs are known only after the product and membership writes.
  const losses = [...manifest.losses];
  for (const row of products || []) {
    const targetId = seen('product', row.id) || seen('product_candidate', row.id);
    if (!dryRun && !targetId) continue;
    for (const loss of row.losses) losses.push({ ...loss, name: row.name, sourceUrl: row.sourceUrl, sourceId: row.id, targetId });
  }
  const key = row => JSON.stringify([row.code, row.sourceId, row.variantId]);
  const recorded = new Set();
  if (!dryRun && losses.length) {
    try {
      for (const row of await readLines(path.join(projectDir, 'execution', 'quick-limit-recoveries.ndjson'))) recorded.add(key(row));
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  for (const loss of losses) {
    if (loss.scope === 'category') loss.targetId = categoryIds.get(loss.sourceId);
    if (!dryRun && !recorded.has(key(loss))) await recovery.appendRecoveries(projectDir, planResult.adapter, loss.sourceId, [loss]);
    recovery.recordRecoveredRecord(summary, [loss]);
  }
  await checkpoint();
  summary.status = !dryRun && manifest.skipped.product.length ? 'partial' : deriveStatus(summary, manifest);
  Object.assign(summary, await sourceCoverage.quickSummaryCoverage(projectDir));
  quickProducts.attachProductActions(summary); catalogBaseline.quickReport(projectDir, summary);
  if (!dryRun) quickHandoff.stampLastWrite(summary);
  await recovery.writeFinalReport(projectDir, summary, { dryRun });
  await writeJson(path.join(projectDir, 'execution', dryRun ? 'dry-run-completion-report.json' : 'completion-report.json'), summary);
  await quickHandoff.finish(projectDir, summary, { dryRun });
  return summary;
}

function extractRefusal(error) {
  if (!CONTRACT.extractRefusals[error.code]?.extract) return null;
  return { status: 'blocked', reason: error.code, message: error.message, ...error.fields };
}

async function main() {
  const [command, projectDirArg] = process.argv.slice(2);
  const commands = { preflight, plan, extract, import: importData };
  if (!command || !projectDirArg || !commands[command]) throw new Error('Usage: quick-mode.js <preflight|plan|extract|import> <projectDir>');
  const result = await commands[command](path.resolve(projectDirArg));
  process.stdout.write(`${JSON.stringify({ ok: true, command, status: result.status || 'completed' })}\n`);
}
if (require.main === module) main().catch(async (error) => {
  const blocked = extractRefusal(error);
  if (blocked) {
    process.stdout.write(JSON.stringify(blocked) + '\n');
    process.exitCode = 1;
    return;
  }
  process.stderr.write(`${error.message}\n`); process.exitCode = await wixAuth.stopExitCode(error, process.argv[3] && path.resolve(process.argv[3]));
});

module.exports = { main, preflight, plan, extract, importData, extractRefusal, CONTRACT };
