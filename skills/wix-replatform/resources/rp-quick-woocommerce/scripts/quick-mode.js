#!/usr/bin/env node
'use strict';

// Public-only, read-only WooCommerce quick-mode capture. This deliberately contains no
// credentials, browser automation, or fallback endpoint guessing.
const capabilities = require('../../../lib/execution-capability');
const siteRegional = require('../../../lib/site-regional');
const wixAuth = require('../../../lib/wix-auth');
const { sourceUrl: publicSourceUrl, fetchPublicSource } = require('../../../lib/public-source-fetch.js');
const { BROWSER_USER_AGENT } = require('../../rp-quick-runtime/lib/public-read.js');
const catalogBaseline = require('../../../lib/catalog-baseline');
const { decodeHtmlEntities } = require('../../../lib/link-census.js');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const ADAPTER_DIR = path.resolve(__dirname, '..');
const CONTRACT_PATH = path.join(ADAPTER_DIR, 'quick-mode.json');
const sourceCoverage = require(path.join(ADAPTER_DIR, '..', '..', 'lib', 'source-coverage.js'));
const sourceRegional = require(path.join(ADAPTER_DIR, '..', '..', 'lib', 'source-regional.js'));
const { buildQuickWooCommerceRegional } = require(path.join(ADAPTER_DIR, '..', 'rp-source-wordpress', 'lib', 'regional-capture.js'));
const recovery = require(path.join(ADAPTER_DIR, '..', 'rp-quick-runtime', 'lib', 'limit-recovery.js'));
const importProgress = require(path.join(ADAPTER_DIR, '..', 'rp-quick-runtime', 'lib', 'import-progress.js'));
const quickHandoff = require(path.join(ADAPTER_DIR, '..', 'rp-quick-runtime', 'lib', 'quick-handoff.js'));
// On the public Store API this is a no-op — `src` there is already the original — so
// the URLs produced here do not change. It is called anyway because naming an image field
// directly is how a whole catalog once shipped as thumbnails: the same idiom got copied onto the
// authenticated wc/v3 payload, where `src` can be the smallest crop.
const { resolveImageUrls } = require(path.join(ADAPTER_DIR, '..', 'rp-source-wordpress', 'lib', 'wp-image-url.js'));
const { wordpressComSite, wpRestUrl } = require(path.join(ADAPTER_DIR, '..', 'rp-source-wordpress', 'lib', 'wp-http.js'));
const { buildProduct, composeProductDescription, toWixSlug } = require(path.join(ADAPTER_DIR, '..', 'rp-target-wix', 'lib', 'wix-build.js'));
const inventory = require(path.join(ADAPTER_DIR, '..', 'rp-target-wix', 'lib', 'stores-inventory.js'));
const quickProducts = require(path.join(ADAPTER_DIR, '..', 'rp-quick-runtime', 'lib', 'quick-products.js'));
const quickParallel = require(path.join(ADAPTER_DIR, '..', 'rp-quick-runtime', 'lib', 'quick-parallel.js'));
const productBatch = require(path.join(ADAPTER_DIR, '..', 'rp-target-wix', 'lib', 'product-batch.js'));
const { readOptions, stockKeys, notImported } = require(path.join(ADAPTER_DIR, 'lib', 'options.js'));
const deferredTags = require(path.join(ADAPTER_DIR, '..', 'rp-quick-runtime', 'lib', 'deferred-tags.js'));

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}
async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}
// A dry run never touches the live audit log.
async function appendAudit(projectDir, entry, dryRun = false) {
  if (dryRun) return;
  const file = path.join(projectDir, 'logs', 'quick-mode-audit.ndjson');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.appendFile(file, `${JSON.stringify({ timestamp: new Date().toISOString(), ...entry })}\n`, 'utf8');
}
// The store's base address, with no trailing slash. A WordPress page names its REST root in a
// `Link: <…/wp-json/>` header (the WordPress REST API link relation); the base is that root without `wp-json/`,
// so a store under a sub-path (a multisite sub-site such as /toyotaofmanhattan/) keeps its path.
// The header is read from the page the address finally lands on (after an http -> https or canonical-host
// redirect), and must name that page's own origin. Without that header (or on any read failure) the base is the
// final page's origin. Only preflight finds the base; plan and extract reuse what it recorded (projectContext).
async function storeBase(value) {
  const url = publicSourceUrl(value);
  let final = url;
  try {
    const response = await fetchPublicSource(url, { accept: 'text/html', headers: { 'User-Agent': BROWSER_USER_AGENT }, beforeRedirect: (next) => { final = next; } });
    const match = /<([^>]+)>\s*;\s*rel="?https:\/\/api\.w\.org\/"?/i.exec(response.headers.get('link') || '');
    const api = match ? new URL(match[1], final) : null;
    if (api && api.origin === final.origin && api.pathname.endsWith('/wp-json/')) return `${api.origin}${api.pathname.slice(0, -'/wp-json/'.length)}`;
  } catch { /* fall back to the origin */ }
  return final.origin;
}
// A route (`/wp-json/…`) under the store's base, not the host's root.
function storeUrl(baseUrl, route) {
  return new URL(route.replace(/^\/+/, ''), `${baseUrl}/`);
}
function fingerprint(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
// Preflight finds the store's base (`discover`) and records it with the address it came from; plan and extract
// reuse that record, so every phase reads the same store. A record for another address, or none (one written before
// the base was recorded), is made again by running preflight, which must pass.
async function projectContext(projectDir, adapter = WOOCOMMERCE, { discover = false } = {}) {
  const decisions = await readJson(path.join(projectDir, 'orchestration', 'decisions.json'));
  const sourceUrl = decisions.sourceUrl && decisions.sourceUrl.value;
  const sourcePlatform = decisions.sourcePlatform && decisions.sourcePlatform.value;
  if (!sourceUrl) throw new Error('quick mode requires orchestration.decisions.sourceUrl');
  if (sourcePlatform !== adapter.platform) throw new Error(`quick ${adapter.label} adapter requires sourcePlatform=${adapter.platform} (got ${sourcePlatform || 'missing'})`);
  if (discover) return { sourceUrl: await storeBase(sourceUrl), requestedSourceUrl: sourceUrl, decisions };
  let recorded = null;
  try { recorded = await readJson(path.join(projectDir, 'quick-mode', 'preflight.json')); } catch { /* none */ }
  if (!recorded || recorded.requestedSourceUrl !== sourceUrl || typeof recorded.sourceUrl !== 'string') {
    recorded = await preflight(projectDir, adapter);
    if (recorded.status !== 'passed') throw new Error(`quick mode preflight for ${sourceUrl} did not pass (${recorded.reason || 'see quick-mode/preflight.json'})`);
  }
  return { sourceUrl: recorded.sourceUrl, requestedSourceUrl: sourceUrl, decisions };
}
async function fetchCollection(baseUrl, route) {
  const records = [];
  const pages = [];
  for (let page = 1; ; page += 1) {
    // A `*.wordpress.com` site's `/wp-json/` routes are read from WordPress.com's public API; any other store's under its base.
    const url = wordpressComSite(baseUrl) && route.startsWith('/wp-json/') ? wpRestUrl(baseUrl, route.slice('/wp-json'.length)) : storeUrl(baseUrl, route);
    url.searchParams.set('page', String(page));
    url.searchParams.set('per_page', '100');
    const response = await fetchPublicSource(url, { headers: { 'User-Agent': BROWSER_USER_AGENT } });
    const text = await response.text();
    let body;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (!response.ok || !Array.isArray(body)) {
      return { ok: false, status: response.status, url: url.toString(), bodyType: Array.isArray(body) ? 'array' : typeof body, records, pages };
    }
    records.push(...body);
    pages.push({ page, count: body.length, url: url.toString() });
    const totalPages = Number(response.headers.get('x-wp-totalpages'));
    if (Number.isFinite(totalPages) ? page >= totalPages : body.length < 100) break;
  }
  return { ok: true, records, pages };
}
async function preflight(projectDir, adapter = WOOCOMMERCE) {
  const CONTRACT = adapter.contract;
  const { sourceUrl, requestedSourceUrl } = await projectContext(projectDir, adapter, { discover: true });
  // An adapter's own source check runs first; when it blocks, no entity route is read.
  const gate = adapter.gate ? await adapter.gate(sourceUrl) : null;
  const checks = gate ? [gate] : [];
  if (!gate || gate.ok) {
    for (const entity of CONTRACT.entities) {
      const result = await fetchCollection(sourceUrl, entity.route);
      checks.push({ entity: entity.id, route: entity.route, ok: result.ok, status: result.status || 200, url: result.url || result.pages[0]?.url || null, responseShape: result.ok ? 'array' : result.bodyType });
    }
  }
  const out = { schemaVersion: 1, generatedAt: new Date().toISOString(), adapter: { id: CONTRACT.id, version: CONTRACT.version, fingerprint: fingerprint(CONTRACT) }, sourceUrl, requestedSourceUrl, status: checks.every((check) => check.ok) ? 'passed' : 'blocked', ...(gate && !gate.ok ? { reason: gate.message } : {}), checks };
  await writeJson(path.join(projectDir, 'quick-mode', 'preflight.json'), out);
  return out;
}
// Two bounded public GETs -- the first Store API product and the storefront home page -- for the
// store's currency and language. A read that fails is an explicit unknown in the file, never a
// plan failure.
async function readPublic(url, accept, parse) {
  try {
    const response = await fetchPublicSource(url, { accept, headers: { 'User-Agent': BROWSER_USER_AGENT } });
    return response.ok ? parse(await response.text()) : null;
  } catch { return null; }
}
async function captureRegional(projectDir, sourceUrl, generatedAt) {
  const products = await readPublic(storeUrl(sourceUrl, '/wp-json/wc/store/v1/products?per_page=1'), 'application/json', (body) => { const parsed = JSON.parse(body); return Array.isArray(parsed) ? parsed : null; });
  const page = await readPublic(storeUrl(sourceUrl, '/'), 'text/html', (html) => ({ html }));
  return sourceRegional.writeSourceRegional(projectDir, buildQuickWooCommerceRegional({ products, page, generatedAt }));
}
// The adapter every command runs, WooCommerce unless a caller passes another. The WordPress (no store)
// adapter runs these same commands with its own contract (blog entities only), a store gate before its
// preflight, and a regional read with no store in it.
const WOOCOMMERCE = Object.freeze({ platform: 'woocommerce', label: 'WooCommerce', contractPath: CONTRACT_PATH, contract: require(CONTRACT_PATH), captureRegional });
async function plan(projectDir, adapter = WOOCOMMERCE) {
  const CONTRACT = adapter.contract;
  const { sourceUrl } = await projectContext(projectDir, adapter);
  const preflightResult = await readJson(path.join(projectDir, 'quick-mode', 'preflight.json'));
  if (preflightResult.status !== 'passed') throw new Error('quick mode preflight must pass before planning');
  const stamp = { id: CONTRACT.id, version: CONTRACT.version, fingerprint: fingerprint(CONTRACT) };
  const generatedAt = new Date().toISOString();
  // Every excluded[] capability becomes a declared-exclusion coverage row, checked by the same
  // reconcile rule as a full run before the plan is written.
  const coverage = await sourceCoverage.writeQuickPlanCoverage(projectDir, CONTRACT, { rawText: await fs.readFile(adapter.contractPath, 'utf8'), generatedAt });
  await adapter.captureRegional(projectDir, sourceUrl, generatedAt);
  const planResult = { schemaVersion: 1, generatedAt, managementImportMode: 'quick', adapter: stamp, sourceUrl, entities: CONTRACT.entities, requiredWixCapabilities: CONTRACT.requiredWixCapabilities, excluded: CONTRACT.excluded, excludedCapabilities: CONTRACT.excludedCapabilities, sourceAuth: 'none', sourceCoverageContract: coverage.sourceCoverageContract };
  await writeJson(path.join(projectDir, 'quick-mode', 'plan.json'), planResult);
  await writeJson(path.join(projectDir, 'execution', 'execution-manifest.json'), { schemaVersion: 1, generatedAt: planResult.generatedAt, managementImportMode: 'quick', adapter: stamp, extractCommand: `rp-${CONTRACT.id} extract`, importCommand: `rp-${CONTRACT.id} import`, entities: CONTRACT.entities.map((entity) => entity.id) });
  return planResult;
}
async function extract(projectDir, adapter = WOOCOMMERCE) {
  const CONTRACT = adapter.contract;
  const { sourceUrl } = await projectContext(projectDir, adapter);
  const planResult = await readJson(path.join(projectDir, 'quick-mode', 'plan.json'));
  if (planResult.adapter.fingerprint !== fingerprint(CONTRACT)) throw new Error('quick adapter contract changed; re-run preflight and plan');
  const entities = {};
  const extracted = {};
  for (const entity of CONTRACT.entities) {
    const result = await fetchCollection(sourceUrl, entity.route);
    if (!result.ok) throw new Error(`${entity.id} extraction failed: ${result.status} ${result.url}`);
    const records = filterRecords(adapter, entity.id, result.records);
    extracted[entity.id] = records;
    const { filled, skipped } = adapter === WOOCOMMERCE && entity.id === 'product' ? await fillHiddenCategories(sourceUrl, records, extracted.product_category || [], { readsFile: path.join(projectDir, CATEGORY_READS_FILE) }) : { filled: 0, skipped: 0 };
    const file = path.join(projectDir, 'data', 'source-extract', `${entity.id}.ndjson`);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, records.map((record) => JSON.stringify(record)).join('\n') + (records.length ? '\n' : ''), 'utf8');
    entities[entity.id] = { file: path.relative(projectDir, file), route: entity.route, recordCount: records.length, ...(adapter.includeRecord ? { excludedRecordCount: result.records.length - records.length } : {}), ...(filled ? { categoriesFromWordPressApi: filled } : {}), ...(skipped ? { categoryReadsSkipped: skipped } : {}), pages: result.pages };
  }
  const variations = adapter === WOOCOMMERCE ? await extractVariations(projectDir, sourceUrl, extracted.product || []) : null;
  const manifest = { schemaVersion: 1, generatedAt: new Date().toISOString(), managementImportMode: 'quick', adapter: planResult.adapter, sourceUrl, entities, ...(variations ? { variations } : {}) };
  await writeJson(path.join(projectDir, 'data', 'source-extract', 'manifest.json'), manifest);
  await fs.rm(path.join(projectDir, CATEGORY_READS_FILE), { force: true });
  return manifest;
}
// Each choice's own price, SKU and stock: one more public read of the products route, only when a product has
// options. A read that fails never stops the import: those products are then written without options and reported.
const VARIATIONS_FILE = path.join('data', 'source-extract', 'product_variation.ndjson');
async function extractVariations(projectDir, sourceUrl, products) {
  const file = path.join(projectDir, VARIATIONS_FILE);
  await fs.rm(file, { force: true });
  if (!products.some((product) => product && (product.variations || []).length)) return null;
  const route = '/wp-json/wc/store/v1/products?type=variation';
  let result;
  try { result = await fetchCollection(sourceUrl, route); } catch (error) { result = { ok: false, records: [], pages: [], error: error.message }; }
  await fs.writeFile(file, result.records.map((record) => `${JSON.stringify(record)}\n`).join(''), 'utf8');
  return { file: VARIATIONS_FILE, route, complete: result.ok, recordCount: result.records.length, pages: result.pages, ...(result.ok ? {} : { error: result.error || `${result.status} ${result.url}` }) };
}
// Some stores hide a category from the Store API: its products come back without it (`categories: []`, or only
// their other categories), while the category's own `count` still includes them and WordPress's REST API
// (`/wp-json/wp/v2/product/<id>`, public for a published product) still lists it in `product_cat`. When a category
// without sub-categories has products but the Store API lists none in it, every product's `product_cat` is read and the missing
// categories are added, as the Store API's { id, name, slug } of the categories already read. One bounded GET per
// product, only then, CATEGORY_READ_CONCURRENCY at a time. Each read is saved to `readsFile` as it lands, so an
// extract stopped at quick-run's time budget resumes on the next run without reading those products again (the file
// goes once the manifest is written). `budgetMs` stops starting reads (tests); a read that fails or is not started
// leaves that product as it was. Returns how many products got a category, and how many were not read (skipped,
// recorded in the manifest).
const CATEGORY_READ_CONCURRENCY = 8;
const CATEGORY_READS_FILE = path.join('data', 'source-extract', 'product-categories-read.ndjson');
async function readSaved(file) {
  const saved = new Map();
  if (!file) return saved;
  let text = '';
  try { text = await fs.readFile(file, 'utf8'); } catch { return saved; }
  for (const line of text.split('\n')) { try { const row = JSON.parse(line); saved.set(String(row.id), row.productCat); } catch { /* a line cut short */ } }
  return saved;
}
async function fillHiddenCategories(sourceUrl, products, categories, { budgetMs = Infinity, now = Date.now, readsFile = null } = {}) {
  const byId = new Map(categories.map((category) => [String(category.id), category]));
  const listed = new Map();
  for (const product of products) for (const category of (product && product.categories) || []) listed.set(String(category.id), (listed.get(String(category.id)) || 0) + 1);
  // Hidden: a category with no sub-categories (a parent's count includes its children's products) that has products
  // but none of them listed in it by the Store API.
  const parents = new Set(categories.map((category) => String(category.parent || 0)));
  const hidden = (category) => !parents.has(String(category.id)) && Number(category.count) > 0 && !listed.get(String(category.id));
  if (!categories.some(hidden)) return { filled: 0, skipped: 0 };
  const queue = products.filter((product) => product && product.id != null);
  const deadline = now() + budgetMs;
  const saved = await readSaved(readsFile);
  if (readsFile) await fs.mkdir(path.dirname(readsFile), { recursive: true });
  let filled = 0;
  let next = 0;
  const readOne = async (product) => {
    let ids = saved.get(String(product.id));
    if (!Array.isArray(ids)) {
      const post = await readPublic(storeUrl(sourceUrl, `/wp-json/wp/v2/product/${encodeURIComponent(product.id)}`), 'application/json', (body) => JSON.parse(body));
      ids = post && String(post.id) === String(product.id) && Array.isArray(post.product_cat) ? post.product_cat : [];
      if (readsFile && post) await fs.appendFile(readsFile, `${JSON.stringify({ id: product.id, productCat: ids })}\n`, 'utf8');
    }
    const have = new Set(((product.categories) || []).map((category) => String(category.id)));
    const added = ids.filter((id) => !have.has(String(id)) && byId.has(String(id))).map((id) => {
      const { name, slug, link } = byId.get(String(id));
      return { id: byId.get(String(id)).id, name, slug, ...(link ? { link } : {}) };
    });
    if (!added.length) return;
    product.categories = [...((product.categories) || []), ...added];
    filled += 1;
  };
  const worker = async () => {
    while (next < queue.length && now() < deadline) await readOne(queue[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(CATEGORY_READ_CONCURRENCY, queue.length) }, worker));
  return { filled, skipped: queue.length - next };
}
function filterRecords(adapter, entity, records) {
  return adapter.includeRecord ? records.filter((row) => adapter.includeRecord(entity, row)) : records;
}
function nonEmpty(value) { const text = value == null ? '' : String(value).trim(); return text || undefined; }
function text(value) { return decodeHtmlEntities(String(value || '').replace(/<[^>]*>/g, '')).trim(); }
// WordPress stores a non-Latin slug percent-encoded (e.g. "%d7%a9%d7%9e%d7%9c%d7%95%d7%aa" for "שמלות").
// Each run of escapes is decoded on its own, so a stray "%" elsewhere keeps the rest readable, before the Wix
// slug rules run, which keep letters in any script. A slug with no letter or digit once decoded (emoji only)
// keeps the old Latin-only form of the raw value, so it still has a slug.
function slug(value) {
  const raw = nonEmpty(value); if (!raw) return undefined;
  const decoded = raw.replace(/(?:%[0-9a-f]{2})+/gi, (run) => { try { return decodeURIComponent(run); } catch { return run; } });
  try { return toWixSlug(decoded); } catch { return raw.toLowerCase().replace(/[_\s]+/g, '-').replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || undefined; }
}
// The store says how many decimals its prices have. Zero is a real answer: `180` is then 180, not 1.80.
function price(value, minor) { const n = Number(value); const decimals = Number(minor ?? 2); return Number.isFinite(n) ? (n / (10 ** decimals)).toFixed(decimals) : '0.00'; }
// The Wix slug a product lands on. Two source products that share a slug each get their source id appended.
function productSlug(row, slugCounts) {
  const base = slug(row.slug);
  if (!base) throw new Error('missing product slug');
  return slugCounts.get(base) > 1 ? `${base}-${row.id}` : base;
}
// What the shopper pays, with the regular price struck through when it is higher.
function wixPrice(prices) {
  const actual = price(prices?.price, prices?.currency_minor_unit); const regular = price(prices?.regular_price, prices?.currency_minor_unit);
  return { actualPrice: { amount: actual }, ...(Number(regular) > Number(actual) ? { compareAtPrice: { amount: regular } } : {}) };
}
// WooCommerce gives a product or a choice with no price as price 0 that cannot be bought. Wix would sell it for
// free, so the product is written hidden and named, as the other quick adapters do. A price of 0 the store does sell at stays.
const unpriced = (record) => record.is_purchasable === false && Number(record.prices?.price) === 0;
function unpricedNames(row, variationsById) {
  // A shared attribute's value is its slug; the merchant knows the choice by its name.
  const choiceName = ({ name, value }) => text((((row.attributes || []).find((one) => one.name === name) || {}).terms || []).find((term) => term.slug === value)?.name || value) || 'any';
  const choices = (row.variations || []).filter(({ id }) => { const record = variationsById.get(String(id)); return record && unpriced(record); })
    .map((variation) => (variation.attributes || []).map(choiceName).join(' / ') || String(variation.id));
  return choices.length || !unpriced(row) ? choices : ['product'];
}
// The options and variants of a product whose options were read, each variant with its own price, SKU and stock.
function withOptions(row, { optionNames, choiceOrder, variants }) {
  const canonical = variants.map(({ record, choices }) => ({ choices, inStock: record.is_in_stock !== false, inventoryTracked: false, price: wixPrice(record.prices).actualPrice.amount, ...(text(record.sku) ? { sku: recovery.truncate(text(record.sku), recovery.STORES_SKU_MAX, `${row.id}:${record.sku}`) } : {}) }));
  const built = buildProduct({ sourceId: row.id, name: text(row.name) || String(row.id), slug: String(row.id), optionNames, variants: canonical });
  // The shared builder rounds money to two decimals; the store's own decimals are kept, as for a product without options.
  built.variantsInfo.variants.forEach((variant, index) => { variant.price = wixPrice(variants[index].record.prices); });
  for (const option of built.options) {
    const order = choiceOrder.get(option.name);
    option.choicesSettings.choices.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  }
  return { options: built.options, variantsInfo: built.variantsInfo, canonical: canonical.map(({ choices, inStock }) => ({ choices, inStock })) };
}
// A source product as a Wix product: its price and its stock (in stock unless the store says it is not), per choice
// when the product has options. Options that cannot be carried over leave the product with one variant, and reported.
function buildProductPayload(row, { productTagIds, slugCounts, variationsById = new Map() }) {
  const productSlugValue = productSlug(row, slugCounts);
  const read = readOptions(row, variationsById);
  const optioned = read && !read.reason ? withOptions(row, read) : null;
  const normalized = recovery.normalizeProduct({ sourceId: row.id, sku: optioned ? '' : nonEmpty(row.sku) || '', tagIds: (row.tags || []).map((tag) => productTagIds.get(String(tag.id))).filter(Boolean) });
  // The short and long descriptions are sent joined, so the joined text is what must fit Wix's limits.
  const fullDescription = composeProductDescription({ description: row.description, shortDescription: row.short_description });
  const description = fullDescription && recovery.trimDescription(fullDescription);
  if (description !== fullDescription) normalized.recoveries.push({ code: 'stores_product_description_length', field: 'description', action: 'trimmed', originalLength: fullDescription.length });
  if (read && read.reason) normalized.recoveries.push(notImported(text(row.name), read.reason));
  const noPrice = unpricedNames(row, variationsById);
  if (noPrice.length) normalized.recoveries.push({ code: 'zero_price_hidden', field: 'price', name: text(row.name), choices: noPrice, reason: `No price for ${noPrice.join(', ')}`, action: 'In Business Manager, price each listed choice and show the product or keep it hidden before launch' });
  const inStock = row.is_in_stock !== false;
  const images = resolveImageUrls(row.images).map(({ url, altText, displayName }) => ({ url, ...(altText ? { altText } : {}), ...(displayName ? { displayName } : {}) }));
  const payload = { name: text(row.name), slug: productSlugValue, description, productType: 'PHYSICAL', visible: !noPrice.length, tags: { publicTags: { tagIds: normalized.tagIds } },
    ...(images.length ? { media: { itemsInfo: { items: images } } } : {}),
    ...(optioned ? { options: optioned.options, variantsInfo: optioned.variantsInfo }
      : { variantsInfo: { variants: [{ visible: true, ...(normalized.sku ? { sku: normalized.sku } : {}), inventoryItem: inventory.stockPayload({ inStock }), price: wixPrice(row.prices) }] } }) };
  return { payload, canonical: { slug: productSlugValue, variants: optioned ? optioned.canonical : [{ choices: [], inStock }] }, recoveries: normalized.recoveries, name: text(row.name) };
}
async function readLines(filePath) { const raw = await fs.readFile(filePath, 'utf8'); return raw.split(/\r?\n/).filter(Boolean).map(JSON.parse); }
async function loadWixEnv(projectDir) {
  const values = {};
  try {
    for (const line of (await fs.readFile(path.join(projectDir, 'config', 'wix.env'), 'utf8')).split(/\r?\n/)) {
      const m = line.trim().match(/^([A-Z0-9_]+)=(.*)$/); if (m) values[m[1]] = m[2].replace(/^['"]|['"]$/g, '').trim();
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  return { ...values, ...process.env };
}
async function loadCrosswalk(projectDir) {
  try { return await readJson(path.join(projectDir, 'state', 'crosswalk', 'quick-mode.json')); }
  catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
}
// A token from config/wix.env renews itself for this site; a process-env override is used as given.
function wixCredentials(projectDir, env, dryRun) { return dryRun || process.env.WIX_AUTH_TOKEN ? { authToken: env.WIX_AUTH_TOKEN } : { tokenSource: wixAuth.createWixTokenSource({ projectDir, siteId: env.WIX_SITE_ID }) }; }
async function ensureFallbackAuthor(projectDir, adapter = WOOCOMMERCE) {
  const env = await loadWixEnv(projectDir);
  if (env.WIX_BLOG_FALLBACK_MEMBER_ID) return { status: 'already_configured', memberId: env.WIX_BLOG_FALLBACK_MEMBER_ID };
  if (!env.WIX_AUTH_TOKEN || !env.WIX_SITE_ID) throw new Error('WIX_AUTH_TOKEN and WIX_SITE_ID are required to provision the Blog fallback author');
  const writers = require(path.join(ADAPTER_DIR, '..', 'rp-target-wix', 'lib', 'wix-writers.js'));
  const dryRun = writers.createDryRunConfig(env, process.argv.slice(2)).dryRun;
  if (dryRun) return { status: 'planned_dry_run', memberId: null };
  const quickRun = capabilities.startQuickRun({ projectDir, adapterId: adapter.contract.id, siteId: env.WIX_SITE_ID, dryRun: false });
  const wix = writers.createWixClient({ capability: capabilities.bindQuickSetup(quickRun, 'blog-fallback-author'), ...wixCredentials(projectDir, env, false) });
  const projectId = path.basename(projectDir).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'migration';
  const email = `replatform+${projectId}@wix.com`;
  const listed = await writers.listMembers(wix, { limit: 100 });
  let member = (listed.members || []).find((item) => String(item.loginEmail || '').toLowerCase() === email);
  if (!member) member = await writers.ensureBlogFallbackAuthor(wix, { email, name: 'Imported content', slug: `imported-content-${projectId}` });
  if (!member || !member.id) throw new Error('fallback Blog author was not created');
  const configPath = path.join(projectDir, 'config', 'wix.env');
  let raw = ''; try { raw = await fs.readFile(configPath, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, `${raw.replace(/\n?WIX_BLOG_FALLBACK_MEMBER_ID=.*(?:\n|$)/g, '\n').replace(/\s*$/, '\n')}WIX_BLOG_FALLBACK_MEMBER_ID=${member.id}\n`, 'utf8');
  return { status: 'provisioned', memberId: member.id };
}
// The whole public extract decides emptiness: posts and taxonomies count too.
function deriveStatus(summary, manifest) {
  if (summary.dryRun) return 'simulated';
  if (Object.values(manifest.entities || {}).length && Object.values(manifest.entities).every(entity => entity.recordCount === 0)) return 'no-data';
  if (summary.status === 'partial' || summary.inventory?.status === 'partial'
    || Object.keys(summary.regionalRefused || {}).length
    || Object.values(summary.skipped || {}).some(rows => rows.length)
    || summary.writtenUnverified?.product?.length) return 'partial';
  return 'complete';
}

async function importData(projectDir, adapter = WOOCOMMERCE) {
  const CONTRACT = adapter.contract;
  const planResult = await readJson(path.join(projectDir, 'quick-mode', 'plan.json'));
  const manifest = await readJson(path.join(projectDir, 'data', 'source-extract', 'manifest.json'));
  importProgress.assertQuickImportAdapter({ plan: planResult, manifest, current: { id: CONTRACT.id, version: CONTRACT.version, fingerprint: fingerprint(CONTRACT) } });
  // Fail closed before any write: a stamped plan with a missing or unreconciled coverage file
  // must not produce a completion summary.
  await sourceCoverage.quickSummaryCoverage(projectDir);
  const env = await loadWixEnv(projectDir);
  if (!env.WIX_AUTH_TOKEN || !env.WIX_SITE_ID) throw new Error('WIX_AUTH_TOKEN and WIX_SITE_ID are required for quick import');
  const writers = require(path.join(ADAPTER_DIR, '..', 'rp-target-wix', 'lib', 'wix-writers.js'));
  const dryRun = writers.createDryRunConfig(env, process.argv.slice(2)).dryRun;
  const quickRun = capabilities.startQuickRun({ projectDir, adapterId: CONTRACT.id, siteId: env.WIX_SITE_ID, dryRun });
  // The site's currency (and time zone) is checked before an entity that writes money or wall-clock
  // records gets its write capability. A refused entity gets no client and writes nothing; whatever
  // depends on it is skipped too, and every other entity still imports.
  const regionalRefused = {};
  const clientFor = async (id) => {
    const entity = CONTRACT.entities.find((row) => row.id === id);
    if (!entity) return null; // not in this adapter's contract (the WordPress one has no store entities)
    const upstream = entity.dependsOn.find((dependency) => regionalRefused[dependency]);
    if (upstream) { regionalRefused[id] = 'DEPENDENCY_REFUSED'; return null; }
    // Every other entity builds on the regional setup step: a held entity writes nothing (files only; no site read).
    const dependency = siteRegional.regionalDependency({ projectDir, siteId: env.WIX_SITE_ID, entityRefs: [entity.target, ...(entity.auxiliaryTargets || [])] });
    if (!dependency.ok) { regionalRefused[id] = dependency.code; return null; }
    return writers.createWixClient({ capability: capabilities.bindQuickEntity(quickRun, id), ...wixCredentials(projectDir, env, dryRun) });
  };
  const sourceDir = path.join(projectDir, 'data', 'source-extract');
  const crosswalk = await loadCrosswalk(projectDir);
  // Durable pre-write evidence, before the first destination create. Some
  // crosswalk checkpoints are deferred (blog tags, products), so the crosswalk cannot serve.
  if (!dryRun) await importProgress.writeQuickImportStartedMarker(projectDir, planResult.adapter);
  const seen = (entity, sourceId) => crosswalk[entity] && crosswalk[entity][String(sourceId)];
  const remember = (entity, sourceId, targetId) => { if (!dryRun) { crosswalk[entity] ||= {}; crosswalk[entity][String(sourceId)] = targetId; } };
  // Written to a temporary file and renamed into place: a crash leaves the old crosswalk or the new one.
  const checkpointCrosswalk = async () => { if (!dryRun) await recovery.writeFileAtomic(path.join(projectDir, 'state', 'crosswalk', 'quick-mode.json'), `${JSON.stringify(crosswalk, null, 2)}\n`); };
  const summary = { schemaVersion: 1, generatedAt: new Date().toISOString(), managementImportMode: 'quick', adapter: planResult.adapter, dryRun, imported: {}, recovered: 0, recoveryCounts: {}, excluded: CONTRACT.excluded, regionalRefused };
  const categoryIds = new Map(); const productTagIds = new Map(); const blogCategoryIds = new Map(); const blogTagIds = new Map();
  // A source record whose slug matches an item that was on the store before this import is held,
  // not adopted and not created; the completion report turns these into operator actions.
  const holdCollision = (entity, sourceEntity, sourceId, target) => {
    if (!dryRun) catalogBaseline.recordCollision(projectDir, { entity, sourceKey: String(sourceId), targetId: target.id, slug: target.slug ?? null });
    summary.skipped ||= {}; summary.skipped[sourceEntity] ||= [];
    summary.skipped[sourceEntity].push({ sourceId: String(sourceId), reason: catalogBaseline.collisionError(entity, target.id).message });
  };
  // Samples Wix seeded after setup are deleted under setup's own operation before any category is matched.
  let sweepWix = null;
  const sweepClient = () => (sweepWix ||= writers.createWixClient({ capability: capabilities.bindQuickSetup(quickRun, 'clear-install-seeded-catalog'), ...wixCredentials(projectDir, env, dryRun) }));
  if (!dryRun && (CONTRACT.setupOperations || []).includes('clear-install-seeded-catalog')) await quickProducts.sweepLateSamples({ projectDir, wix: sweepClient(), writers, crosswalk, summary });
  let wix = await clientFor('product_category');
  if (wix) {
    // Categories that were on the store before this import are never adopted by slug.
    const baselineCategoryIds = catalogBaseline.protectedIds(projectDir).categories;
    const destinationCategories = await writers.queryAllStoresCategories(wix);
    const heldCategories = new Map(destinationCategories.filter((item) => baselineCategoryIds.has(item.id)).map((item) => [slug(item.slug), item]));
    const existingCategories = new Map(destinationCategories.filter((item) => !baselineCategoryIds.has(item.id)).map((item) => [slug(item.slug), item]));
    // Each row is decided first, in source order; the creates run through the shared pool (one at a time for store categories),
    // and their results are applied in source order. A refused create stops the import, as before,
    // after the categories that did land are saved.
    const decided = [];
    for (const row of await readLines(path.join(sourceDir, 'product_category.ndjson'))) {
      if (seen('product_category', row.id) && baselineCategoryIds.has(seen('product_category', row.id))) { holdCollision('stores/category', 'product_category', row.id, { id: seen('product_category', row.id) }); continue; }
      if (seen('product_category', row.id)) { decided.push({ row, targetId: seen('product_category', row.id), known: true }); continue; }
      const sourceSlug = slug(row.slug); const existing = existingCategories.get(sourceSlug);
      if (!existing && heldCategories.has(sourceSlug)) { holdCollision('stores/category', 'product_category', row.id, heldCategories.get(sourceSlug)); continue; }
      decided.push(existing ? { row, targetId: existing.id } : { row, sourceSlug, create: true });
    }
    const creates = decided.filter((item) => item.create);
    // Each created category is saved to the crosswalk as soon as Wix returns it, so a run that
    // stops part way keeps every category it made.
    const outcomes = await quickParallel.inParallel(creates, async (item) => {
      const created = await quickParallel.createStoresCategoryOnce(wix, writers, { name: text(item.row.name), slug: item.sourceSlug, description: nonEmpty(text(item.row.description).slice(0, 600)), treeReference: writers.STORES_TREE_REFERENCE }, { retry: (fn) => productBatch.withTransientRetry(fn) });
      remember('product_category', item.row.id, created.id); await checkpointCrosswalk();
      return created;
    }, { stopOnError: true, workers: quickParallel.CATEGORY_WORKERS });
    creates.forEach((item, index) => { const outcome = outcomes[index]; if (!outcome) item.notStarted = true; else if (outcome.error) item.error = outcome.error; else item.targetId = outcome.value.id; });
    for (const item of decided) {
      if (item.notStarted || item.error) continue;
      categoryIds.set(String(item.row.id), item.targetId);
      if (item.known) continue;
      remember('product_category', item.row.id, item.targetId); if (!dryRun) catalogBaseline.clearCollision(projectDir, 'stores/category', item.row.id);
    }
    await checkpointCrosswalk();
    const failed = quickParallel.interruptionOf(outcomes) || (outcomes.find((outcome) => outcome && outcome.error) || {}).error;
    if (failed) throw failed;
    summary.imported.product_category = categoryIds.size;
    capabilities.finishQuickEntity(quickRun, 'product_category');
  }
  wix = await clientFor('product_tag');
  if (wix) {
    // Product tags are not created on Wix in quick mode: they are saved per product for
    // the standard import, and products are sent without tags. No Wix request is made here.
    const tagNames = new Map((await readLines(path.join(sourceDir, 'product_tag.ndjson'))).map((row) => [String(row.id), text(row.name)]));
    const productRows = await readLines(path.join(sourceDir, 'product.ndjson'));
    const saved = await deferredTags.saveDeferredProductTags(projectDir, { adapter: planResult.adapter, dryRun, products: productRows.map((row) => ({ sourceId: row.id, tags: (row.tags || []).map((tag) => text(tag.name) || tagNames.get(String(tag.id)) || '') })) });
    summary.imported.product_tag = 0;
    summary.deferred = { ...(summary.deferred || {}), product_tag: saved };
    capabilities.finishQuickEntity(quickRun, 'product_tag');
  }
  wix = await clientFor('blog_category');
  if (wix) {
    const existingBlogCategories = new Map(((await wix.send(writers.buildQueryBlogCategoriesRequest())).categories || []).map((item) => [slug(item.slug), item]));
    for (const row of await readLines(path.join(sourceDir, 'blog_category.ndjson'))) { if (seen('blog_category', row.id)) { blogCategoryIds.set(String(row.id), seen('blog_category', row.id)); continue; } const existing = existingBlogCategories.get(slug(row.slug)); const limited = recovery.normalizeBlogCategory({ description: text(row.description) });
      const created = existing || await writers.createBlogCategory(wix, { label: text(row.name), slug: slug(row.slug), description: nonEmpty(limited.description) }); blogCategoryIds.set(String(row.id), created.id); remember('blog_category', row.id, created.id);
      if (!existing && limited.recoveries.length) { if (!dryRun) await recovery.appendRecoveries(projectDir, planResult.adapter, row.id, limited.recoveries); recovery.recordRecoveredRecord(summary, limited.recoveries); }
      await checkpointCrosswalk(); }
    summary.imported.blog_category = blogCategoryIds.size;
    capabilities.finishQuickEntity(quickRun, 'blog_category');
  }
  wix = await clientFor('blog_tag');
  if (wix) {
    for (const row of await readLines(path.join(sourceDir, 'blog_tag.ndjson'))) { if (seen('blog_tag', row.id)) { blogTagIds.set(String(row.id), seen('blog_tag', row.id)); continue; } const created = await writers.createBlogTag(wix, { label: text(row.name) }); blogTagIds.set(String(row.id), created.id); remember('blog_tag', row.id, created.id); }
    summary.imported.blog_tag = blogTagIds.size;
    capabilities.finishQuickEntity(quickRun, 'blog_tag');
  }
  wix = await clientFor('post');
  if (wix) {
    const fallbackMemberId = env.WIX_BLOG_FALLBACK_MEMBER_ID;
    if (!fallbackMemberId) throw new Error('setup must provision WIX_BLOG_FALLBACK_MEMBER_ID before importing blog posts');
    let posts = 0;
    // Up to eight posts are in progress at once. Each post keeps its own order --
    // convert, create the draft, publish -- and its audit rows; crosswalk saves are serialized.
    // A failed post stops new posts from starting and, once the ones in flight finish, the import.
    const saveCrosswalk = quickParallel.serialized(checkpointCrosswalk);
    // A post is saved to the crosswalk (as post_draft) as soon as its draft exists, so a run that
    // stops between the create and the publish never makes the post again: the next run publishes
    // that draft, or only records it when it is already live. A draft that is gone is made again.
    // A published post's draft stays readable with status PUBLISHED (Get Draft Post), even while the
    // live read still 404s: that post is already published and is never published again.
    const readOrNull = async (url) => { try { return (await wix.send(writers.buildBlogBuildReadRequest(url))) || {}; } catch (error) { if (error && error.status === 404) return null; throw error; } };
    const writePost = async (row) => {
      if (seen('post', row.id)) { posts += 1; return; }
      const limited = recovery.normalizeBlogPost({ excerpt: text(row.excerpt?.rendered), categoryIds: (row.categories || []).map((id) => blogCategoryIds.get(String(id))).filter(Boolean), tagIds: (row.tags || []).map((id) => blogTagIds.get(String(id))).filter(Boolean) });
      let draftId = seen('post_draft', row.id); let live = false;
      if (draftId) {
        live = Boolean(await readOrNull(`https://www.wixapis.com/blog/v3/posts/${encodeURIComponent(draftId)}`));
        if (!live) {
          const draft = await readOrNull(`https://www.wixapis.com/blog/v3/draft-posts/${encodeURIComponent(draftId)}`);
          if (!draft) draftId = null;
          else live = (draft.draftPost || draft).status === 'PUBLISHED';
        }
      }
      if (!draftId) {
        await appendAudit(projectDir, { phase: 'post', sourceId: String(row.id), state: 'creating_draft' }, dryRun);
        const draft = await writers.createDraftPost(wix, { title: text(row.title?.rendered), memberId: fallbackMemberId, richContent: await writers.convertHtmlToRichContent(wix, row.content?.rendered || '<p></p>'), excerpt: limited.excerpt, slug: slug(row.slug), categoryIds: limited.categoryIds, tagIds: limited.tagIds, firstPublishedDate: Number.isNaN(new Date(row.date).valueOf()) ? undefined : new Date(row.date).toISOString() });
        draftId = draft.id; remember('post_draft', row.id, draftId); await saveCrosswalk();
      }
      if (!live) {
        await appendAudit(projectDir, { phase: 'post', sourceId: String(row.id), state: 'publishing_draft', targetId: draftId }, dryRun);
        if (!dryRun) await writers.publishDraftPost(wix, draftId, { memberId: fallbackMemberId });
      }
      remember('post', row.id, draftId); posts += 1;
      if (limited.recoveries.length) { if (!dryRun) await recovery.appendRecoveries(projectDir, planResult.adapter, row.id, limited.recoveries); recovery.recordRecoveredRecord(summary, limited.recoveries); }
      await saveCrosswalk(); await appendAudit(projectDir, { phase: 'post', sourceId: String(row.id), state: 'completed', targetId: draftId }, dryRun);
    };
    const postOutcomes = await quickParallel.inParallel(filterRecords(adapter, 'post', await readLines(path.join(sourceDir, 'post.ndjson'))), writePost, { stopOnError: true });
    const postFailed = quickParallel.interruptionOf(postOutcomes) || (postOutcomes.find((outcome) => outcome && outcome.error) || {}).error;
    if (postFailed) { await saveCrosswalk(); throw postFailed; }
    summary.imported.post = posts;
    capabilities.finishQuickEntity(quickRun, 'post');
  }
  wix = await clientFor('product');
  if (wix) {
    const productRows = await readLines(path.join(sourceDir, 'product.ndjson'));
    let variationRows = [];
    try { variationRows = await readLines(path.join(projectDir, VARIATIONS_FILE)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const variationsById = new Map(variationRows.map((record) => [String(record.id), record]));
    const slugCounts = new Map();
    for (const row of productRows) { const key = slug(row.slug); slugCounts.set(key, (slugCounts.get(key) || 0) + 1); }
    // Everything from the catalog read to the summary is the shared quick product writer.
    await quickProducts.importQuickProducts({
      wix, writers, projectDir, siteId: env.WIX_SITE_ID, dryRun, adapter: planResult.adapter,
      crosswalk, remember, seen, checkpoint: checkpointCrosswalk, rows: productRows, summary,
      slugOf: (row) => productSlug(row, slugCounts),
      nameOf: (row) => text(row.name),
      // Samples Wix seeds after setup are deleted under setup's own operation, not the product entity's.
      sweepClient,
      build: (row) => buildProductPayload(row, { productTagIds, slugCounts, variationsById }),
      stockKeys: (row) => stockKeys(row, variationsById),
      verify: (row, built, fullTarget, targetId) => quickProducts.productReceipt(writers, { sourceKey: String(row.id), canonical: built.canonical, payload: built.payload, fullTarget, targetId, siteId: env.WIX_SITE_ID, operation: 'quick-woocommerce-product' }),
      links: productRows.flatMap((row) => (row.categories || []).map((category) => ({ sourceProductId: String(row.id), categoryId: categoryIds.get(String(category.id)), edgeId: `${category.id}:${row.id}`, categoryName: category.name ?? null }))),
      linkEntity: 'product_category_link',
    });
    if (!dryRun) summary.onSite = quickHandoff.onSiteProducts(productRows, (row) => seen('product', row.id) || seen('product_candidate', row.id), (row) => text(row.name));
    capabilities.finishQuickEntity(quickRun, 'product');
  }
  if (!dryRun) await checkpointCrosswalk();
  // A refusal means the run did not import everything: it is never reported completed (as in Shopify's quick mode).
  Object.assign(summary, await sourceCoverage.quickSummaryCoverage(projectDir));
  summary.status = deriveStatus(summary, manifest);
  quickProducts.attachProductActions(summary); catalogBaseline.quickReport(projectDir, summary);
  if (!dryRun) quickHandoff.stampLastWrite(summary);
  await recovery.writeFinalReport(projectDir, summary, { dryRun });
  await writeJson(path.join(projectDir, 'execution', dryRun ? 'dry-run-completion-report.json' : 'completion-report.json'), summary);
  await quickHandoff.finish(projectDir, summary, { dryRun });
  return summary;
}
async function main(adapter = WOOCOMMERCE) {
  const [command, projectDirArg] = process.argv.slice(2);
  if (!command || !projectDirArg || !['preflight', 'plan', 'setup-author', 'extract', 'import'].includes(command)) throw new Error('Usage: quick-mode.js <preflight|plan|setup-author|extract|import> <projectDir>');
  const result = await ({ preflight, plan, 'setup-author': ensureFallbackAuthor, extract, import: importData })[command](path.resolve(projectDirArg), adapter);
  process.stdout.write(`${JSON.stringify({ ok: true, command, status: result.status || 'completed', ...(result.handoffWarning ? { warning: result.handoffWarning } : {}) })}\n`);
}
function cli(adapter = WOOCOMMERCE) { main(adapter).catch(async (error) => { process.stderr.write(`${error.message}\n`); process.exit(await wixAuth.stopExitCode(error, process.argv[3] && path.resolve(process.argv[3]))); }); }
if (require.main === module) cli();

// `ensureFallbackAuthor` is exported because every quick platform with a blog provisions the same
// Wix Blog fallback author; one implementation does it for all of them.
module.exports = { deriveStatus, main, cli, importData, buildProductPayload, productSlug, preflight, plan, extract, readPublic, storeUrl, fillHiddenCategories, ensureFallbackAuthor };
