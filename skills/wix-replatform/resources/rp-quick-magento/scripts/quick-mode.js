#!/usr/bin/env node
'use strict';

// Public-only, read-only Magento / Adobe Commerce quick-mode capture: the store's categories and
// products, over the storefront's own public `/graphql`. No credentials, no browser automation, no
// guessed route, and no fallback that reads markup: a store that does not publish `/graphql` stops
// at preflight and keeps the standard path.
//
// ⚠️ The `Store` header is never assumed. See `lib/read.js`.
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');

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
const magento = require('../lib/read.js');
const { deriveStatus } = require('../../rp-quick-woocommerce/scripts/quick-mode.js');

const ADAPTER_DIR = path.resolve(__dirname, '..');
const CONTRACT_PATH = path.join(ADAPTER_DIR, 'quick-mode.json');
const CONTRACT = require(CONTRACT_PATH);
const ENTITY_IDS = CONTRACT.entities.map((entity) => entity.id);

const fingerprint = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const readJson = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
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
// The source address and, when the operator named one, the store view this run must be served.
// `storefrontSelector` is a store view the submitted address selects -- a path (`/de/`) or Magento's
// `___store` query parameter -- while /graphql at the origin answers as the host's default view, so it
// is a storefront this reader cannot prove it is reading. The address as submitted is the recorded
// decision; the env file holds the origin.
async function sourceOf(projectDir) {
  const env = { ...(await loadEnv(projectDir, 'source.magento.env')), ...process.env };
  const value = env.MAGENTO_SITE_URL;
  if (!value) throw new Error('MAGENTO_SITE_URL is required (config/source.magento.env)');
  let submitted = null;
  try { const decisions = await readJson(path.join(projectDir, 'orchestration', 'decisions.json')); submitted = decisions.sourceUrl && decisions.sourceUrl.value; } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const selectorOf = (address) => {
    try {
      const url = new URL(String(address));
      const pathname = url.pathname.replace(/\/+$/, '');
      if (pathname) return pathname;
      return url.searchParams.has('___store') ? `?___store=${url.searchParams.get('___store')}` : null;
    } catch { return null; }
  };
  const storefrontSelector = selectorOf(value) || (submitted ? selectorOf(submitted) : null);
  return { sourceUrl: publicRead.publicOrigin(value), storeView: env.MAGENTO_STORE_VIEW || null, storefrontSelector };
}

// --- preflight ----------------------------------------------------------------------------------
// Every route this adapter will use, answered on this site before anything is planned or written.
async function preflight(projectDir, { readerOptions = {} } = {}) {
  const { sourceUrl, storeView, storefrontSelector } = await sourceOf(projectDir);
  const reader = magento.createMagentoReader(sourceUrl, { storeView, ...readerOptions });
  const checks = [];
  const note = (entity, route, ok, extra = {}) => checks.push({ entity, route, ok, ...extra });
  let config = null;
  // Refused before any request: nothing on the public API ties a selected storefront to the view
  // /graphql answers as, and importing the default view under that address would publish another catalog.
  if (storefrontSelector) {
    note('store_view', 'submitted address', false, {
      code: 'SOURCE_STORE_VIEW_UNPROVEN', storefrontSelector,
      message: `the address selects the storefront "${storefrontSelector}"; quick mode cannot prove which store view that is, so it imports nothing. Use the standard import`,
    });
  } else try {
    config = await reader.storeConfig();
    note('graphql', `POST ${magento.GRAPHQL_PATH}`, true, { status: 200 });
    note('store_view', 'storeConfig.store_code', true, { served: reader.storeViewServed(), ...(storeView ? { asked: storeView } : { asked: null, message: 'no view was asked for; the view this storefront served is the one imported' }) });
    const currency = config.base_currency_code ? String(config.base_currency_code).toUpperCase() : null;
    // One page of each list, so a store that publishes the endpoint but no catalog is found now.
    const products = await reader.query(magento.PRODUCT_QUERY, { pageSize: 1, currentPage: 1 }, 'products currentPage 1');
    // Prices are in the currency the view serves, which a store can set apart from its own; one
    // currency is the run's, and amounts are never converted.
    const first = ((products.products && products.products.items) || [])[0];
    const priced = first ? magento.currencyOf(first.price_range) : null;
    const currencyOk = Boolean(currency && /^[A-Z]{3}$/.test(currency)) && !(priced && priced !== currency);
    note('currency', 'storeConfig.base_currency_code', currencyOk, {
      ...(currency ? { currency } : { message: 'the store states no currency; quick mode never guesses one' }),
      ...(currency && priced && priced !== currency ? { code: 'SOURCE_CURRENCY_MISMATCH', pricedIn: priced, message: `this store's currency is ${currency}, but its products are priced in ${priced}; quick mode never converts prices` } : {}),
    });
    // Admitted on a product actually returned, never on the stated count: a store can state a total
    // and hand back an empty page.
    const productCount = Number(products.products && products.products.total_count) || 0;
    note('product', 'products(filter:{})', Boolean(first), {
      statedTotal: productCount,
      ...(first ? {} : { message: 'this store publishes /graphql but returned no product; quick mode imports a store' }),
    });
    const categories = await reader.query(magento.CATEGORY_QUERY, { pageSize: 1, currentPage: 1 }, 'categories currentPage 1');
    note('product_category', 'categories(filters:{})', true, { statedTotal: Number(categories.categories && categories.categories.total_count) || 0 });
  } catch (error) {
    // A blocked, disallowed, refused or mis-served source is recorded with its reason and never
    // retried or worked around.
    note(error.code === 'ROBOTS_DISALLOWED' ? 'robots' : error.code === 'SOURCE_STORE_VIEW_MISMATCH' ? 'store_view' : 'graphql', error.url || `POST ${magento.GRAPHQL_PATH}`, false, {
      message: error.message, ...(error.code ? { code: error.code } : {}),
    });
  }
  const out = {
    schemaVersion: 1, generatedAt: new Date().toISOString(),
    adapter: { id: CONTRACT.id, version: CONTRACT.version, fingerprint: fingerprint(CONTRACT) },
    sourceUrl, status: checks.length && checks.every((check) => check.ok) ? 'passed' : 'blocked', checks,
    ...(reader.storeViewServed() ? { storeView: reader.storeViewServed() } : {}),
    notes: [
      'Magento is read only where /graphql answers; no markup fallback is built, so a store that disables it keeps the standard path',
      'the Store header is derived from the storefront, never assumed: sending a view name a site does not have can be answered with a different catalog',
    ],
  };
  await writeJson(path.join(projectDir, 'quick-mode', 'preflight.json'), out);
  return out;
}

// --- plan ---------------------------------------------------------------------------------------
// The store states its own currency, locale and time zone in `storeConfig`. A value it does not
// state stays unknown and the review says so; nothing here is inferred from a domain.
async function captureRegional(projectDir, sourceUrl, generatedAt, readerOptions = {}, storeView = null, expectedCurrency = null) {
  const reader = magento.createMagentoReader(sourceUrl, { storeView, ...readerOptions });
  let config = {};
  try { config = await reader.storeConfig(); } catch { /* an unreadable storeConfig is an unknown, never a plan failure */ }
  const evidence = 'Magento storeConfig';
  const currency = config.base_currency_code ? String(config.base_currency_code).toUpperCase() : null;
  // The site is given the currency extract will hold every product to, or the plan stops: a store that
  // states another currency now than at preflight would publish its prices under the wrong one.
  if (expectedCurrency && currency && currency !== expectedCurrency) {
    const error = new Error(`this store's currency was ${expectedCurrency} at preflight and is ${currency} now; quick mode never converts prices. Run preflight again, or use the standard import`);
    error.code = 'SOURCE_CURRENCY_MISMATCH';
    throw error;
  }
  const locale = config.locale ? String(config.locale) : null;
  return sourceRegional.writeSourceRegional(projectDir, sourceRegional.buildSourceRegional({
    adapter: CONTRACT.id, generatedAt,
    currency: currency ? { value: currency, evidence: `${evidence}.base_currency_code` } : { reason: 'not-exposed', evidence },
    timeZone: config.timezone ? { value: String(config.timezone), evidence: `${evidence}.timezone` } : { reason: 'not-exposed', evidence },
    primaryLanguage: locale ? { value: locale.slice(0, 2), locale: locale.replace('_', '-'), evidence: `${evidence}.locale` } : { reason: 'not-exposed', evidence },
  }));
}

const currencyOf = (preflightResult) => ((preflightResult.checks || []).find((check) => check.entity === 'currency' && check.ok) || {}).currency || null;

async function plan(projectDir, { readerOptions = {} } = {}) {
  const { sourceUrl, storeView } = await sourceOf(projectDir);
  const preflightResult = await readJson(path.join(projectDir, 'quick-mode', 'preflight.json'));
  if (preflightResult.status !== 'passed') throw new Error('quick mode preflight must pass before planning');
  const stamp = { id: CONTRACT.id, version: CONTRACT.version, fingerprint: fingerprint(CONTRACT) };
  const generatedAt = new Date().toISOString();
  const coverage = await sourceCoverage.writeQuickPlanCoverage(projectDir, CONTRACT, { rawText: await fs.readFile(CONTRACT_PATH, 'utf8'), generatedAt });
  await captureRegional(projectDir, sourceUrl, generatedAt, readerOptions, storeView || preflightResult.storeView || null, currencyOf(preflightResult));
  const planResult = {
    schemaVersion: 1, generatedAt, managementImportMode: 'quick', adapter: stamp, sourceUrl,
    // The view this import is of, recorded so the merchant and every later step can name it.
    ...(preflightResult.storeView ? { storeView: preflightResult.storeView } : {}),
    // The run's one currency, as preflight checked it; extract holds every product to it.
    ...(currencyOf(preflightResult) ? { currency: currencyOf(preflightResult) } : {}),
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
// The whole catalog into the shared source shape: one request per 50 categories and one per 20
// products, paced by the shared reader. Each product page is saved as it is read, so an extract
// stopped at a time limit resumes from the next page instead of reading the catalog again.
async function extract(projectDir, { readerOptions = {} } = {}) {
  const { sourceUrl } = await sourceOf(projectDir);
  const planResult = await readJson(path.join(projectDir, 'quick-mode', 'plan.json'));
  if (planResult.adapter.fingerprint !== fingerprint(CONTRACT)) throw new Error('quick adapter contract changed; re-run preflight and plan');
  const reader = magento.createMagentoReader(sourceUrl, { storeView: planResult.storeView || null, ...readerOptions });
  const { categories, statedTotal: statedCategories } = await reader.readCategories();
  const categoryIds = new Set(categories.map((category) => category.id));
  const pages = await pageReader.pageCheckpoint(projectDir, { adapterId: CONTRACT.id, sourceUrl, fingerprint: planResult.adapter.fingerprint });
  const { records, notes, statedTotal, currency } = await reader.readProducts({ done: pages.done, onPage: pages.save, expectedCurrency: planResult.currency || null });
  // A product states its categories; a membership naming a category this read did not list (a view
  // difference, a category deleted mid-read) is dropped rather than invented as a new category.
  for (const record of records) record.categories = (record.categories || []).filter((entry) => categoryIds.has(String(entry.id)));
  // Membership is its own entity, so it is its own extract file and its own count in the manifest:
  // an edge per product-category pair the catalog states, deduplicated.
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
    ...(planResult.storeView ? { storeView: planResult.storeView } : {}),
    // `total_count` is a live figure -- it moved by 384 between two reads of one store minutes apart
    // -- so it is recorded as what the store said when paging started, never compared against as a
    // completeness gate.
    statedTotals: { product: statedTotal, product_category: statedCategories },
    ...(currency ? { currency } : {}),
    ...(notes.length ? { skipped: { product: notes } } : {}),
    requests: reader.reader.stats().requests,
  };
  await writeJson(path.join(projectDir, 'data', 'source-extract', 'manifest.json'), manifest);
  await pages.clear();
  return manifest;
}

// --- import -------------------------------------------------------------------------------------
// Everything below the source shape is the shared quick-mode writer, unchanged.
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
  const summary = { schemaVersion: 1, generatedAt: new Date().toISOString(), managementImportMode: 'quick', adapter: planResult.adapter, dryRun, imported: {}, recovered: 0, recoveryCounts: {}, excluded: CONTRACT.excluded, regionalRefused, ...(planResult.storeView ? { storeView: planResult.storeView } : {}) };
  pageReader.reportSkipped(summary, manifest);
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
    const baseline = catalogBaseline.protectedIds(projectDir).categories;
    const destination = await writers.queryAllStoresCategories(wix);
    const existing = new Map(destination.filter((item) => !baseline.has(item.id)).map((item) => [shape.slug(item.slug), item]));
    // A category that was on the store before this import (an existing site) is never adopted or
    // duplicated: the source category is held and reported, as the WooCommerce adapter does.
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
  let linkWix = null;
  wix = await clientFor('product');
  if (wix) {
    const rows = await readLines(path.join(sourceDir, 'product.ndjson'));
    const slugCounts = shape.countSlugs(rows);
    // Magento core has no product tags; the deferred-tags step runs for every quick platform and
    // saves what the source stated, which here is nothing.
    const saved = await deferredTags.saveDeferredProductTags(projectDir, { adapter: planResult.adapter, dryRun, products: rows.map((row) => ({ sourceId: row.id, tags: (row.tags || []).map((tag) => shape.text(tag.name)) })) });
    summary.deferred = { ...(summary.deferred || {}), product_tag: saved };
    await quickProducts.importQuickProducts({
      wix, writers, projectDir, siteId: env.WIX_SITE_ID, dryRun, adapter: planResult.adapter,
      crosswalk, remember, seen, checkpoint, rows, summary,
      sweepClient,
      slugOf: (row) => shape.uniqueSlug(row, slugCounts),
      nameOf: (row) => shape.text(row.name),
      build: (row) => shape.productPayload(row, { slugCounts }),
      verify: (row, built, fullTarget, targetId) => quickProducts.productReceipt(writers, { sourceKey: String(row.id), canonical: built.canonical, payload: built.payload, fullTarget, targetId, siteId: env.WIX_SITE_ID, operation: 'quick-magento-product' }),
      links: (await readLines(path.join(sourceDir, 'product_category_link.ndjson'))).map((edge) => ({
        sourceProductId: String(edge.productId), categoryId: categoryIds.get(String(edge.categoryId)),
        edgeId: String(edge.id), categoryName: edge.categoryName ?? String(edge.categoryId),
      })),
      linkEntity: 'product_category_link', linkImported: 'product_category_link',
      // LIVE-FOUND: category membership is its OWN entity, written by its own client. Sent through
      // the product client instead, every link on a live store was refused with
      // CAPABILITY_ENTITY_MISMATCH -- 5262 of them -- because that write is granted only to a task
      // whose entityRefs carry `stores/category-membership`. The product entity finishes first, then
      // the link client is bound, exactly as quick Shopify does it.
      linkClient: async () => { capabilities.finishQuickEntity(quickRun, 'product'); linkWix = await clientFor('product_category_link'); return linkWix; },
    });
    if (!dryRun) summary.onSite = quickHandoff.onSiteProducts(rows, (row) => seen('product', row.id) || seen('product_candidate', row.id), (row) => shape.text(row.name));
    // `linkClient` already finished the product entity when it bound the link client; finishing it
    // twice is an error, so it is finished here only when no link was ever sent.
    if (!linkWix) capabilities.finishQuickEntity(quickRun, 'product');
  } else await clientFor('product_category_link');
  if (linkWix) capabilities.finishQuickEntity(quickRun, 'product_category_link');
  await checkpoint();
  summary.status = deriveStatus(summary, manifest);
  Object.assign(summary, await sourceCoverage.quickSummaryCoverage(projectDir));
  quickProducts.attachProductActions(summary); catalogBaseline.quickReport(projectDir, summary);
  if (!dryRun) quickHandoff.stampLastWrite(summary);
  await recovery.writeFinalReport(projectDir, summary, { dryRun });
  await writeJson(path.join(projectDir, 'execution', dryRun ? 'dry-run-completion-report.json' : 'completion-report.json'), summary);
  await quickHandoff.finish(projectDir, summary, { dryRun });
  return summary;
}

async function main() {
  const [command, projectDirArg] = process.argv.slice(2);
  const commands = { preflight, plan, extract, import: importData };
  if (!command || !projectDirArg || !commands[command]) throw new Error('Usage: quick-mode.js <preflight|plan|extract|import> <projectDir>');
  const result = await commands[command](path.resolve(projectDirArg));
  process.stdout.write(`${JSON.stringify({ ok: true, command, status: result.status || 'completed' })}\n`);
}
if (require.main === module) main().catch(async (error) => { process.stderr.write(`${error.message}\n`); process.exit(await wixAuth.stopExitCode(error, process.argv[3] && path.resolve(process.argv[3]))); });

module.exports = { main, preflight, plan, extract, importData, captureRegional, CONTRACT };
