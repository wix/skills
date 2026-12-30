#!/usr/bin/env node
'use strict';

// Public-only Shopify quick-mode capture. It intentionally has no credential, browser, or
// endpoint-fallback path. All product-specific writes go through rp-target-wix.
const capabilities = require('../../../lib/execution-capability');
const siteRegional = require('../../../lib/site-regional');
const wixAuth = require('../../../lib/wix-auth');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const ADAPTER_DIR = path.resolve(__dirname, '..');
const CONTRACT_PATH = path.join(ADAPTER_DIR, 'quick-mode.json');
const CONTRACT = require(CONTRACT_PATH);
const sourceCoverage = require(path.join(ADAPTER_DIR, '..', '..', 'lib', 'source-coverage.js'));
const sourceRegional = require(path.join(ADAPTER_DIR, '..', '..', 'lib', 'source-regional.js'));
const { buildProduct, toWixSlug } = require(path.join(ADAPTER_DIR, '..', 'rp-target-wix', 'lib', 'wix-build.js'));
const recovery = require(path.join(ADAPTER_DIR, '..', 'rp-quick-runtime', 'lib', 'limit-recovery.js'));
const importProgress = require(path.join(ADAPTER_DIR, '..', 'rp-quick-runtime', 'lib', 'import-progress.js'));
const quickHandoff = require(path.join(ADAPTER_DIR, '..', 'rp-quick-runtime', 'lib', 'quick-handoff.js'));
const quickProducts = require(path.join(ADAPTER_DIR, '..', 'rp-quick-runtime', 'lib', 'quick-products.js'));
const deferredTags = require(path.join(ADAPTER_DIR, '..', 'rp-quick-runtime', 'lib', 'deferred-tags.js'));
const productBatch = require(path.join(ADAPTER_DIR, '..', 'rp-target-wix', 'lib', 'product-batch.js'));
const quickParallel = require(path.join(ADAPTER_DIR, '..', 'rp-quick-runtime', 'lib', 'quick-parallel.js'));
const { fetchPublicSource } = require('../../../lib/public-source-fetch.js');

const verificationState = require('../../../lib/write-verification-state');
const catalogBaseline = require('../../../lib/catalog-baseline');
const PRODUCT_LIMIT = 250;
// Requests stay serial and paced; a full catalog is a handful of pages, so a short delay is
// enough. Retries back off exponentially (or by retry-after) up to the cap below.
const SOURCE_REQUEST_DELAY_MS = 300;
// One first call plus at most six retries per request; every wait and every call is capped.
const SOURCE_MAX_RETRIES = 6;
const SOURCE_MAX_BACKOFF_MS = 30000;
const SOURCE_CALL_TIMEOUT_MS = 30000;
const hash = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const readJson = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
async function writeJson(file, value) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`); }
async function writeNdjson(file, rows) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : '')); }
async function readNdjson(file) { const raw = await fs.readFile(file, 'utf8'); return raw.split(/\r?\n/).filter(Boolean).map(JSON.parse); }
function sourceOrigin(value) { const url = new URL(value); if (!['https:', 'http:'].includes(url.protocol)) throw new Error('sourceUrl must use http or https'); return url.origin; }
function text(value) { return String(value == null ? '' : value).trim(); }
function validPrice(value) { const amount = Number(value); return Number.isFinite(amount) && amount >= 0; }
function file(projectDir, name) { return path.join(projectDir, 'data', 'source-extract', `${name}.ndjson`); }
const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function context(projectDir) {
  const decisions = await readJson(path.join(projectDir, 'orchestration', 'decisions.json'));
  const sourceUrl = decisions.sourceUrl && decisions.sourceUrl.value;
  const platform = decisions.sourcePlatform && decisions.sourcePlatform.value;
  if (!sourceUrl) throw new Error('quick mode requires orchestration.decisions.sourceUrl');
  if (platform !== 'shopify') throw new Error(`quick Shopify adapter requires sourcePlatform=shopify (got ${platform || 'missing'})`);
  return { sourceUrl: sourceOrigin(sourceUrl) };
}

// Tokenless Storefront GraphQL. A single paginated product query carries each product's
// variants, images, and collection memberships, so membership costs no per-collection
// requests. Records are normalized to the storefront-JSON row shape the import consumes.
const STOREFRONT_API_VERSION = CONTRACT.storefrontApiVersion;
const PRODUCT_CONNECTION = 'variants(first: 100) { pageInfo { hasNextPage endCursor } nodes { id title sku availableForSale price { amount } compareAtPrice { amount } selectedOptions { name value } } }';
const IMAGE_CONNECTION = 'images(first: 20) { pageInfo { hasNextPage endCursor } nodes { url altText } }';
const MEMBERSHIP_CONNECTION = 'collections(first: 50) { pageInfo { hasNextPage endCursor } nodes { id } }';
const PRODUCTS_QUERY = `query QuickProducts($first: Int!, $after: String) { products(first: $first, after: $after) { pageInfo { hasNextPage endCursor } nodes { id handle title vendor productType tags descriptionHtml publishedAt options { name optionValues { name } } ${IMAGE_CONNECTION} ${MEMBERSHIP_CONNECTION} ${PRODUCT_CONNECTION} } } }`;
const COLLECTIONS_QUERY = 'query QuickCollections($first: Int!, $after: String) { collections(first: $first, after: $after) { pageInfo { hasNextPage endCursor } nodes { id handle title descriptionHtml updatedAt } } }';
// The storefront's own currency, language and country (the store's default market). It carries no time zone.
const LOCALIZATION_QUERY = 'query QuickLocalization { localization { country { isoCode currency { isoCode } } language { isoCode } } }';
// A product whose nested list exceeds the first page is completed through its own cursor.
const NESTED_QUERIES = {
  variants: 'query QuickVariants($id: ID!, $after: String) { product(id: $id) { variants(first: 250, after: $after) { pageInfo { hasNextPage endCursor } nodes { id title sku availableForSale price { amount } compareAtPrice { amount } selectedOptions { name value } } } } }',
  images: 'query QuickImages($id: ID!, $after: String) { product(id: $id) { images(first: 250, after: $after) { pageInfo { hasNextPage endCursor } nodes { url altText } } } }',
  collections: 'query QuickMemberships($id: ID!, $after: String) { product(id: $id) { collections(first: 250, after: $after) { pageInfo { hasNextPage endCursor } nodes { id } } } }',
};
const RETRYABLE_GRAPHQL_CODES = new Set(['THROTTLED', 'INTERNAL_SERVER_ERROR']);
// Everything time- or network-dependent goes through `io` so tests can drive the retry contract
// with a fake clock and a scripted fetch instead of real waits.
const defaultIo = { fetch: (...args) => fetch(...args), fetchPublicSource, sleep, now: () => Date.now(), timeoutMs: SOURCE_CALL_TIMEOUT_MS };

function storefrontEndpoint(origin) { return new URL(`/api/${STOREFRONT_API_VERSION}/graphql.json`, `${origin}/`).toString(); }
function legacyId(gid) { const match = /\/(\d+)$/.exec(text(gid)); return match ? match[1] : text(gid); }
function amount(money) { return money && money.amount != null ? String(money.amount) : null; }
// Wait before retry n (1..6): a server-requested wait (delta-seconds or HTTP-date) is honoured but
// clamped to [0, 30 s]; otherwise min(30 s, 1 s * 2^n). An unparseable header falls back to the latter.
function retryWaitMs(retry, retryAfterHeader, nowMs) {
  const exponential = Math.min(SOURCE_MAX_BACKOFF_MS, 1000 * 2 ** retry);
  const raw = retryAfterHeader == null ? '' : String(retryAfterHeader).trim();
  if (!raw) return exponential;
  let requested = null;
  if (/^\d+(\.\d+)?$/.test(raw)) requested = Number(raw) * 1000;
  else { const date = Date.parse(raw); if (Number.isFinite(date)) requested = date - nowMs; }
  return requested === null ? exponential : Math.min(SOURCE_MAX_BACKOFF_MS, Math.max(0, requested));
}
// Transient throttles, 5xx responses, dropped connections and hung calls are retried; anything else is data.
async function storefrontQuery(endpoint, query, variables, io = defaultIo) {
  let last = null;
  for (let attempt = 0; attempt <= SOURCE_MAX_RETRIES; attempt += 1) {
    if (attempt) await io.sleep(retryWaitMs(attempt, last.retryAfter, io.now()));
    let response;
    try { response = await io.fetch(endpoint, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(io.timeoutMs) }); } catch (error) { last = { ok: false, status: 0, responseShape: error && error.name === 'TimeoutError' ? 'timeout' : 'network_error', errorCodes: [], error: error && error.message, retryAfter: null, attempts: attempt + 1 }; continue; }
    let bodyText = ''; try { bodyText = await response.text(); } catch (error) { last = { ok: false, status: 0, responseShape: error && error.name === 'TimeoutError' ? 'timeout' : 'network_error', errorCodes: [], error: error && error.message, retryAfter: null, attempts: attempt + 1 }; continue; }
    let body = null; try { body = bodyText ? JSON.parse(bodyText) : null; } catch { /* shape checked below */ }
    const errorCodes = (body && Array.isArray(body.errors) ? body.errors : []).map((error) => error && error.extensions && error.extensions.code).filter(Boolean);
    const clean = response.ok && body && body.data && !errorCodes.length && !(body.errors || []).length;
    last = { ok: Boolean(clean), status: response.status, body, errorCodes, responseShape: body && body.data ? 'object.data' : typeof body, retryAfter: response.headers.get('retry-after'), attempts: attempt + 1 };
    if (last.ok) return last;
    const retryable = response.status === 429 || response.status >= 500 || errorCodes.some((code) => RETRYABLE_GRAPHQL_CODES.has(code));
    if (!retryable) break;
  }
  return { ...last, ok: false };
}
function blockedFetch(endpoint, key, page, result, records, pages) { return { ok: false, status: result.status, url: endpoint, responseShape: result.ok ? 'missing_connection' : result.responseShape, errorCodes: result.errorCodes || [], attempts: result.attempts, connection: key, page, records, pages }; }
async function fetchConnection(endpoint, query, key, first, io, variables = {}) {
  const records = []; const pages = []; let after = null;
  for (let page = 1; ; page += 1) {
    const result = await storefrontQuery(endpoint, query, { ...variables, first, after }, io);
    const connection = result.ok ? result.body.data[key] : null;
    if (!connection || !Array.isArray(connection.nodes)) return blockedFetch(endpoint, key, page, result, records, pages);
    records.push(...connection.nodes); pages.push({ page, count: connection.nodes.length, cost: result.body.extensions && result.body.extensions.cost ? result.body.extensions.cost.requestedQueryCost : null });
    if (!connection.pageInfo || !connection.pageInfo.hasNextPage) break;
    after = connection.pageInfo.endCursor;
    if (page >= 10000) return { ok: false, status: 508, url: endpoint, responseShape: 'pagination_limit', errorCodes: [], attempts: 0, connection: key, page, records, pages };
    await io.sleep(SOURCE_REQUEST_DELAY_MS);
  }
  return { ok: true, url: endpoint, records, pages };
}
async function completeNested(endpoint, node, field, io) {
  const first = node[field];
  if (!first || !first.pageInfo || !first.pageInfo.hasNextPage) return { ok: true, nodes: first ? first.nodes : [] };
  const nodes = [...first.nodes]; let after = first.pageInfo.endCursor;
  while (after) {
    await io.sleep(SOURCE_REQUEST_DELAY_MS);
    const result = await storefrontQuery(endpoint, NESTED_QUERIES[field], { id: node.id, after }, io);
    const connection = result.ok && result.body.data.product ? result.body.data.product[field] : null;
    if (!connection) return { ok: false, status: result.status, responseShape: result.ok ? 'missing_connection' : result.responseShape, errorCodes: result.errorCodes || [], attempts: result.attempts };
    nodes.push(...connection.nodes); after = connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null;
  }
  return { ok: true, nodes };
}
function toProductRow(node, variants, images) {
  const options = (node.options || []).map((option, index) => ({ name: option.name, position: index + 1, values: (option.optionValues || []).map((value) => value.name) }));
  return {
    id: legacyId(node.id), handle: node.handle, title: node.title, body_html: node.descriptionHtml || '', vendor: node.vendor, product_type: node.productType,
    tags: node.tags || [], published_at: node.publishedAt || null,
    images: images.map((image) => ({ src: image.url, alt: image.altText || null })),
    options,
    variants: variants.map((variant) => {
      const row = { id: legacyId(variant.id), title: variant.title, sku: variant.sku, price: amount(variant.price), compare_at_price: amount(variant.compareAtPrice), available: variant.availableForSale };
      options.forEach((option, index) => { const selected = (variant.selectedOptions || []).find((entry) => entry.name === option.name); row[`option${index + 1}`] = selected ? selected.value : null; });
      return row;
    }),
  };
}
// Best effort: a failed or empty read leaves the regional values unknown, it never blocks the capture.
async function readLocalization(endpoint, io) {
  const result = await storefrontQuery(endpoint, LOCALIZATION_QUERY, {}, io);
  const localization = result.ok ? result.body.data.localization : null;
  if (!localization) return { ok: false, errorCodes: result.errorCodes || [] };
  const country = localization.country || {};
  return { ok: true, countryCode: text(country.isoCode) || null, currencyCode: text(country.currency && country.currency.isoCode) || null, languageCode: text(localization.language && localization.language.isoCode) || null };
}
// Best effort, one call: the shop's public `/meta.json` names where the store is (country, city), which
// the storefront API does not. It carries no time zone. Anything but a clean JSON answer leaves it unknown.
async function readStoreLocation(origin, io) {
  try {
    // Unlike the Storefront GraphQL endpoint, this address comes from a page-controlled origin
    // and may redirect. Resolve and pin every hop, reject private answers, and cap the decoded
    // body before parsing it. Tests inject this guarded boundary, never a raw fetch fallback.
    const guardedFetch = io.fetchPublicSource || fetchPublicSource;
    const response = await guardedFetch(new URL('/meta.json', origin).toString(), {
      method: 'GET', accept: 'application/json', timeoutMs: io.timeoutMs, maxResponseBytes: 1024 * 1024,
    });
    const body = response.status === 200 ? JSON.parse(await response.text()) : null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, status: response.status };
    return { ok: true, countryCode: text(body.country) || null, province: text(body.province) || null, city: text(body.city) || null };
  } catch (error) {
    return { ok: false, status: 0, error: error && error.message };
  }
}
async function captureSource(origin, io = defaultIo) {
  const endpoint = storefrontEndpoint(origin);
  const productNodes = await fetchConnection(endpoint, PRODUCTS_QUERY, 'products', PRODUCT_LIMIT, io);
  const memberships = []; const membershipChecks = [];
  const products = { ...productNodes, records: [] };
  // A blocked product read ends the capture: nothing downstream can be trusted, and the retry budget is spent.
  if (!productNodes.ok) return { products, collections: { ok: false, status: 0, url: endpoint, responseShape: 'not_attempted', errorCodes: [], attempts: 0, records: [], pages: [] }, memberships, membershipChecks };
  const collectionNodes = await fetchConnection(endpoint, COLLECTIONS_QUERY, 'collections', PRODUCT_LIMIT, io);
  const localization = await readLocalization(endpoint, io);
  const location = await readStoreLocation(origin, io);
  for (const node of productNodes.records) {
    const [variants, images, collections] = [await completeNested(endpoint, node, 'variants', io), await completeNested(endpoint, node, 'images', io), await completeNested(endpoint, node, 'collections', io)];
    const incomplete = [['variants', variants], ['images', images], ['collections', collections]].filter(([, result]) => !result.ok);
    if (incomplete.length) { const [field, result] = incomplete[0]; membershipChecks.push({ productId: legacyId(node.id), ok: false, status: result.status, responseShape: `incomplete_${incomplete.map(([name]) => name).join('_')}`, errorCodes: result.errorCodes || [], attempts: result.attempts, connection: field }); continue; }
    products.records.push(toProductRow(node, variants.nodes, images.nodes));
    for (const collection of collections.nodes) memberships.push({ collectionId: legacyId(collection.id), productId: legacyId(node.id) });
  }
  const collections = { ...collectionNodes, records: collectionNodes.records.map((node) => ({ id: legacyId(node.id), handle: node.handle, title: node.title, body_html: node.descriptionHtml || '', updated_at: node.updatedAt || null })) };
  return { products, collections, memberships, membershipChecks, localization, location };
}
// A blocked read is recorded with everything an operator needs: the connection, the page, the
// last status, the GraphQL error codes and how many calls were made.
function blockedDetail(source) { return { errorCodes: source.errorCodes || [], attempts: source.attempts == null ? 0 : source.attempts, connection: source.connection || null, page: source.page == null ? null : source.page }; }
async function preflight(projectDir, io = defaultIo) {
  const { sourceUrl } = await context(projectDir); const data = await captureSource(sourceUrl, io);
  const readCheck = (entity, source, shape) => ({ entity, ok: source.ok, status: source.status == null ? 200 : source.status, url: source.url || null, responseShape: source.ok ? shape : source.responseShape, ...(source.ok ? {} : blockedDetail(source)), pages: source.pages.length, records: source.records.length });
  const checks = [
    readCheck('product', data.products, 'data.products.nodes[]'),
    readCheck('collection', data.collections, 'data.collections.nodes[]'),
    { entity: 'collection_product', ok: data.products.ok && data.membershipChecks.every((check) => check.ok), status: data.products.status == null ? 200 : data.products.status, url: data.products.url || null, responseShape: 'data.products.nodes[].collections', records: data.memberships.length },
    ...data.membershipChecks.filter((check) => !check.ok).map((check) => ({ entity: 'product', ...check })),
  ];
  const adapter = { id: CONTRACT.id, version: CONTRACT.version, fingerprint: hash(CONTRACT) };
  const out = { schemaVersion: 1, generatedAt: new Date().toISOString(), adapter, sourceUrl, status: checks.every((check) => check.ok) ? 'passed' : 'blocked', checks };
  await writeJson(path.join(projectDir, 'quick-mode', 'preflight.json'), out);
  if (out.status === 'passed') await writeJson(path.join(projectDir, 'quick-mode', 'preflight-capture.json'), { schemaVersion: 1, generatedAt: out.generatedAt, adapter, sourceUrl, data });
  return out;
}
// The storefront's language code is an enum (`HE`, `PT_BR`); the regional library decides whether it is valid.
function storefrontLanguage(code) {
  if (!code) return undefined;
  const [language, region] = code.toLowerCase().split('_');
  return { value: language, locale: region ? `${language}-${region.toUpperCase()}` : undefined, evidence: 'storefront localization.language.isoCode' };
}
// Writes discovery/source-locale.json from the capture `preflight` stored.
async function writeQuickRegional(projectDir, generatedAt) {
  const capture = await readJsonIfPresent(path.join(projectDir, 'quick-mode', 'preflight-capture.json'));
  const read = capture && capture.data ? capture.data.localization : null;
  const location = capture && capture.data && capture.data.location && capture.data.location.ok ? capture.data.location : null;
  const gap = (evidence) => ({ reason: read && read.ok === false ? 'unreadable' : 'not-exposed', evidence });
  const file = sourceRegional.buildSourceRegional({
    adapter: 'quick-shopify',
    generatedAt,
    currency: read && read.currencyCode ? { value: read.currencyCode, evidence: 'storefront localization.country.currency.isoCode' } : gap('storefront localization'),
    // The storefront API has no time zone, and its localization country is the storefront's market, not where the store is.
    // The store's own country and city come from /meta.json: a one-zone country, or the zone named after the
    // city, is recorded and confirmed at cutover; anything else keeps the site's own zone, also confirmed at cutover.
    timeZone: sourceRegional.inferTimeZone({ country: location ? location.countryCode : null, city: location ? location.city : null, gmtOffset: null, evidence: location ? `/meta.json country=${location.countryCode || '-'} city=${location.city || '-'}` : 'storefront localization (the storefront API has no time zone; its country is the market, not the store location); /meta.json not read' }),
    primaryLanguage: (read && storefrontLanguage(read.languageCode)) || gap('storefront localization'),
    country: read && read.countryCode ? { value: read.countryCode, evidence: 'storefront localization.country.isoCode' } : gap('storefront localization'),
  });
  await sourceRegional.writeSourceRegional(projectDir, file);
}
async function plan(projectDir) {
  const { sourceUrl } = await context(projectDir); const preflightResult = await readJson(path.join(projectDir, 'quick-mode', 'preflight.json'));
  if (preflightResult.status !== 'passed') throw new Error('quick mode preflight must pass before planning');
  const adapter = { id: CONTRACT.id, version: CONTRACT.version, fingerprint: hash(CONTRACT) };
  const generatedAt = new Date().toISOString();
  // Every excluded[] capability becomes a declared-exclusion coverage row, checked by the same
  // reconcile rule as a full run before the plan is written.
  const coverage = await sourceCoverage.writeQuickPlanCoverage(projectDir, CONTRACT, { rawText: await fs.readFile(CONTRACT_PATH, 'utf8'), generatedAt });
  await writeQuickRegional(projectDir, generatedAt);
  const out = { schemaVersion: 1, generatedAt, managementImportMode: 'quick', adapter, sourceUrl, entities: CONTRACT.entities, requiredWixCapabilities: CONTRACT.requiredWixCapabilities, excluded: CONTRACT.excluded, excludedCapabilities: CONTRACT.excludedCapabilities, sourceAuth: 'none', sourceCoverageContract: coverage.sourceCoverageContract };
  await writeJson(path.join(projectDir, 'quick-mode', 'plan.json'), out);
  await fs.writeFile(path.join(projectDir, 'quick-mode', 'plan.md'), `# Shopify quick-mode plan\n\nAdapter: ${adapter.id} ${adapter.version}\n\nImported: collections, products, variants, media, and collection membership.\n\nProduct tags: read and saved in quick-mode/deferred-product-tags.json, not created on Wix; a standard import adds them.\n\nExcluded: ${CONTRACT.excluded.join(', ')}.\n`);
  await writeJson(path.join(projectDir, 'execution', 'execution-manifest.json'), { schemaVersion: 1, generatedAt: out.generatedAt, managementImportMode: 'quick', adapter, extractCommand: 'rp-quick-shopify extract', importCommand: 'rp-quick-shopify import', entities: CONTRACT.entities.map((entity) => entity.id) });
  return out;
}
async function extract(projectDir, io = defaultIo) {
  const { sourceUrl } = await context(projectDir); const planResult = await readJson(path.join(projectDir, 'quick-mode', 'plan.json'));
  if (planResult.adapter.fingerprint !== hash(CONTRACT)) throw new Error('quick adapter contract changed; re-run preflight and plan');
  let data;
  try {
    const capture = await readJson(path.join(projectDir, 'quick-mode', 'preflight-capture.json'));
    if (capture.adapter?.fingerprint === planResult.adapter.fingerprint && capture.sourceUrl === sourceUrl) data = capture.data;
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!data) data = await captureSource(sourceUrl, io);
  if (!data.products.ok || !data.collections.ok || !data.membershipChecks.every((check) => check.ok)) throw new Error('source changed after preflight; re-run preflight before extracting');
  await writeNdjson(file(projectDir, 'product'), data.products.records);
  const knownProductIds = new Set(data.products.records.map((row) => String(row.id)));
  const edges = data.memberships.filter((edge) => knownProductIds.has(edge.productId));
  // Only collections that contain an extracted product become categories: Wix Stores caps a
  // site at 1,000 categories, and an empty source collection would spend a slot on nothing.
  const populated = new Set(edges.map((edge) => edge.collectionId));
  const collections = data.collections.records.filter((row) => populated.has(String(row.id)));
  await writeNdjson(file(projectDir, 'collection'), collections);
  await writeNdjson(file(projectDir, 'collection_product'), edges);
  const entities = {
    product: { file: 'data/source-extract/product.ndjson', recordCount: data.products.records.length, pages: data.products.pages },
    collection: { file: 'data/source-extract/collection.ndjson', recordCount: collections.length, sourceCount: data.collections.records.length, excludedEmptyCount: data.collections.records.length - collections.length, excluded: data.collections.records.filter((row) => !populated.has(String(row.id))).map((row) => ({ sourceId: String(row.id), handle: row.handle, title: row.title })), pages: data.collections.pages },
    collection_product: { file: 'data/source-extract/collection_product.ndjson', recordCount: edges.length, sourceOnlyCount: data.memberships.length - edges.length },
  };
  const manifest = { schemaVersion: 1, generatedAt: new Date().toISOString(), managementImportMode: 'quick', adapter: planResult.adapter, sourceUrl, entities };
  await writeJson(path.join(projectDir, 'data', 'source-extract', 'manifest.json'), manifest); return manifest;
}
async function loadWixEnv(projectDir) { const values = {}; try { for (const line of (await fs.readFile(path.join(projectDir, 'config', 'wix.env'), 'utf8')).split(/\r?\n/)) { const match = line.trim().match(/^([A-Z0-9_]+)=(.*)$/); if (match) values[match[1]] = match[2].replace(/^['"]|['"]$/g, '').trim(); } } catch (error) { if (error.code !== 'ENOENT') throw error; } return { ...values, ...process.env }; }
// A token from config/wix.env renews itself for this site; a process-env override is used as given.
function wixCredentials(projectDir, env, dryRun) { return dryRun || process.env.WIX_AUTH_TOKEN ? { authToken: env.WIX_AUTH_TOKEN } : { tokenSource: wixAuth.createWixTokenSource({ projectDir, siteId: env.WIX_SITE_ID }) }; }
async function loadCrosswalk(projectDir) { try { return await readJson(path.join(projectDir, 'state', 'crosswalk', 'quick-shopify.json')); } catch (error) { if (error.code === 'ENOENT') return {}; throw error; } }
const { trimDescription } = recovery;
function isDefaultTitleOption(option, variants) {
  if (option.name.toLowerCase() !== 'title') return false;
  const listed = Array.isArray(option.values) && option.values.length ? option.values : variants.map((variant) => variant[`option${option.slot}`]);
  const values = listed.map(text).filter(Boolean);
  return values.every((value) => value.toLowerCase() === 'default title');
}
function canonicalProduct(row) {
  if (!text(row.id) || !text(row.title) || !text(row.handle)) throw new Error('missing product id, title, or handle');
  // Each option keeps its source slot (`option1`..`option3`). Only Shopify's placeholder for a product without
  // options is dropped: an option "Title" whose every value is "Default Title". A real option named "Title" stays.
  const options = (row.options || []).map((option, index) => ({ name: text(option.name), slot: index + 1, values: option.values }))
    .filter((option) => option.name && !isDefaultTitleOption(option, row.variants || []));
  const names = options.map((option) => option.name);
  if (names.length > 3) throw new Error('more than three options');
  const stockAssumed = [];
  const variants = (row.variants || []).map((variant) => {
    if (!text(variant.id) || !validPrice(variant.price)) throw new Error('invalid variant id or price');
    // A variant is in stock unless the source says it is sold out. Unstated availability is imported in stock
    // and listed (`stock-assumed-in-stock`) so the merchant can check it; an explicit `false` stays out of stock.
    const stated = typeof variant.available === 'boolean';
    if (!stated) stockAssumed.push(String(variant.id));
    const available = stated ? variant.available : true;
    const choices = options.map((option) => ({ optionName: option.name, choiceName: text(variant[`option${option.slot}`]) })).filter((choice) => choice.choiceName);
    if (choices.length !== names.length) throw new Error('variant option values do not match product options');
    return { sku: text(variant.sku) || undefined, price: variant.price, compareAtPrice: validPrice(variant.compare_at_price) ? variant.compare_at_price : undefined, visible: available !== false, inStock: available, inventoryTracked: false, choices };
  });
  if (!variants.length) throw new Error('product has no variants');
  return { name: text(row.title), slug: toWixSlug(row.handle), description: trimDescription(text(row.body_html)) || undefined, visible: Boolean(row.published_at), optionNames: names, variants, stockAssumed, images: (row.images || []).map((image) => ({ url: image.src, altText: image.alt || undefined })).filter((image) => text(image.url)) };
}
// Correlate by option/choice names resolved through target IDs, never response position or SKU.
const { resolveInventoryRows } = require('../../rp-target-wix/lib/variant-correlation');

// A product read right after its create can 404 for a moment; only that 404 is retried (shared with every product writer).
async function readCreatedProduct(writers, wix, id, delays = productBatch.READ_AFTER_CREATE_DELAYS_MS) {
  return productBatch.readWithRetry((target) => writers.getStoresProductForVerification(wix, target), id, delays);
}

const MEMBERSHIP_CATEGORIES_PER_CALL = productBatch.CATEGORIES_PER_CALL;
const { membershipOutcomes } = productBatch;
// Source collection memberships as category links: one link per collection and product.
// The collection title travels as categoryName so a refused link's handoff row names the category.
function membershipLinks(edges, categoryIds, categoryNames = new Map()) {
  return edges.map((edge) => ({ sourceProductId: String(edge.productId), categoryId: categoryIds.get(String(edge.collectionId)), edgeId: `${edge.collectionId}:${edge.productId}`, categoryName: categoryNames.get(String(edge.collectionId)) ?? null }));
}
// Product-to-collection links, grouped by the product's Wix id (see product-batch groupLinks).
function groupMembershipEdges(edges, { categoryIds, productTarget, seen }) {
  return productBatch.groupLinks(membershipLinks(edges, categoryIds), { productTarget, seen });
}
// Category capacity. Pure: callers decide where the answer is written.
// `existingCount` already includes the undeletable All Products category.
function categoryCapacity({ existingCount, rows, seen, existingSlugs }) {
  const toCreate = recovery.countCategoriesToCreate({ rows, seen, existingSlugs, slugOf: toWixSlug });
  return { toCreate, existingCount, max: recovery.STORES_CATEGORIES_MAX, exceeds: existingCount + toCreate > recovery.STORES_CATEGORIES_MAX };
}
// Live: the queried count, plus the built-in All Products category when the query did not return it
// under its canonical slug. If it comes back under another slug this refuses one slot early.
function liveExistingCount(existingCategories) { return existingCategories.size + (existingCategories.has('all-products') ? 0 : 1); }
function assertCategoryCapacity({ existingCount, rows, seen, existingSlugs }) {
  const capacity = categoryCapacity({ existingCount, rows, seen, existingSlugs });
  if (capacity.exceeds) throw new Error(`Wix Stores category limit: site has ${existingCount} categories and this import must create ${capacity.toCreate} more (max ${capacity.max} per site)`);
  return capacity.toCreate;
}

// The payload and read-back comparison the import and the re-check share, so a re-check applies
// exactly the same rules the import did.
function buildProductPayload(row, tagIds) {
  const canonical = canonicalProduct(row);
  const payload = buildProduct(canonical);
  const normalized = recovery.normalizeProduct({ sourceId: row.id, sku: payload.variantsInfo.variants[0]?.sku || '', tagIds: (row.tags || []).map((name) => tagIds.get(text(name).toLowerCase())).filter(Boolean) });
  payload.variantsInfo.variants.forEach((variant) => { if (variant.sku) variant.sku = recovery.truncate(variant.sku, recovery.STORES_SKU_MAX, `${row.id}:${variant.sku}`); });
  payload.tags = { publicTags: { tagIds: normalized.tagIds } };
  for (const variantId of canonical.stockAssumed) normalized.recoveries.push({ code: 'stock-assumed-in-stock', field: 'variants.inStock', action: 'defaulted_in_stock', variantId });
  // Each variant's stock travels with the create (`inventoryItem`); the run's stock check confirms it.
  if (trimDescription(text(row.body_html)) !== text(row.body_html)) normalized.recoveries.push({ code: 'stores_product_description_length', field: 'description', action: 'trimmed', originalLength: text(row.body_html).length });
  return { canonical, payload, normalized };
}
function verifyWrittenProduct(writers, { row, canonical, payload, fullTarget, targetId, siteId }) {
  return quickProducts.productReceipt(writers, { sourceKey: String(row.id), canonical, payload, fullTarget, targetId, siteId, operation: 'quick-shopify-product' });
}
const { failedFieldsOf } = quickProducts;
function deriveStatus(summary) {
  if (summary.dryRun) return 'simulated';
  if (summary.inventory && summary.inventory.status === 'no-data') return 'no-data';
  return summary.inventory && summary.inventory.complete && Object.values(summary.skipped || {}).every((rows) => !rows.length) ? 'complete' : 'partial';
}

// ---- Re-check of written-unverified products ----
const QM_DIR = 'quick-mode';
const REVERIFY_REQUEST = `${QM_DIR}/reverify-request.json`;
const REVERIFY_RECEIPT = `${QM_DIR}/reverification.json`;
const REVERIFY_STAGED = `${QM_DIR}/reverification-staged.json`;
const COMPLETION_REPORT = 'execution/completion-report.json';
async function readJsonIfPresent(file) { try { return await readJson(file); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } }
async function writeJsonAtomic(file, value) { await recovery.writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`); }
async function removeIfPresent(file) { try { await fs.rm(file); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
// A staged result whose request has no matching receipt is unfinished publication.
async function pendingReverification(projectDir) {
  const request = await readJsonIfPresent(path.join(projectDir, REVERIFY_REQUEST));
  if (!request) return { request: null, receipt: null, staged: null, done: false };
  const receipt = await readJsonIfPresent(path.join(projectDir, REVERIFY_RECEIPT));
  const staged = await readJsonIfPresent(path.join(projectDir, REVERIFY_STAGED));
  return { request, receipt, staged, done: Boolean(receipt && receipt.requestId === request.requestId) };
}
async function requestReverify(projectDir) {
  const completion = await readJsonIfPresent(path.join(projectDir, COMPLETION_REPORT));
  if (!completion) throw new Error('no live completion report: nothing to re-check');
  const pending = await pendingReverification(projectDir);
  if (pending.request && !pending.done && pending.staged && pending.staged.requestId === pending.request.requestId) throw new Error('a re-check result is staged but not yet published: route the project first so it can finish');
  if (!((completion.writtenUnverified && completion.writtenUnverified.product) || []).length) throw new Error('the completion report lists no written-unverified products: nothing to re-check');
  await removeIfPresent(path.join(projectDir, REVERIFY_STAGED));
  const request = { schemaVersion: 1, requestId: crypto.randomUUID(), requestedAt: new Date().toISOString() };
  await writeJsonAtomic(path.join(projectDir, REVERIFY_REQUEST), request);
  return { status: 'requested', requestId: request.requestId };
}
// Pure replay of the staged result. Every step SETS values (never removes items), so running it
// again after a crash at any boundary converges on the same bytes. The receipt is last.
async function finalizeReverification(projectDir, staged, hooks = {}) {
  if (!staged.verificationProduct) throw new Error('staged re-check result omitted product verification evidence');
  const report = path.join(projectDir, COMPLETION_REPORT);
  const completion = await readJson(report);
  completion.writtenUnverified = { ...(completion.writtenUnverified || {}), product: staged.writtenUnverified };
  completion.skipped = { ...(completion.skipped || {}), product: staged.skippedProduct };
  completion.imported = { ...(completion.imported || {}), product: staged.importedProduct };
  completion.verification = { ...(completion.verification || {}), product: staged.verificationProduct };
  completion.status = staged.status;
  quickProducts.attachProductActions(completion); catalogBaseline.quickReport(projectDir, completion);
  await writeJsonAtomic(report, completion);
  if (hooks.afterCompletionReport) await hooks.afterCompletionReport();
  await recovery.writeFinalReport(projectDir, completion, { dryRun: false });
  if (hooks.afterFinalReport) await hooks.afterFinalReport();
  // The re-check can change the final status, so the handoff is rewritten from it (best effort).
  await quickHandoff.finish(projectDir, completion);
  await writeJsonAtomic(path.join(projectDir, REVERIFY_RECEIPT), { schemaVersion: 1, requestId: staged.requestId, completedAt: staged.completedAt, checked: staged.checked, cleared: staged.cleared, remaining: staged.remaining, errors: staged.errors });
  if (hooks.afterReceipt) await hooks.afterReceipt();
  await removeIfPresent(path.join(projectDir, REVERIFY_STAGED));
  return completion;
}
const httpStatusOf = (error) => { const match = /\b([1-5]\d\d)\b/.exec(error && error.message || ''); return match ? Number(match[1]) : 'error'; };
async function reverify(projectDir, { wix: injectedWix, writers: injectedWriters, hooks = {} } = {}) {
  const writers = injectedWriters || require(path.join(ADAPTER_DIR, '..', 'rp-target-wix', 'lib', 'wix-writers.js'));
  const env = await loadWixEnv(projectDir);
  if (writers.createDryRunConfig(env, process.argv.slice(2)).dryRun) throw new Error('reverify refuses a dry run: it re-checks the live import');
  const pending = await pendingReverification(projectDir);
  if (!pending.request) throw new Error('no re-check requested: run request-reverify first');
  if (pending.done) { await removeIfPresent(path.join(projectDir, REVERIFY_STAGED)); return { status: 'already_done', requestId: pending.request.requestId }; }
  // A staged result for this request is the whole answer: publish it, read nothing from Wix.
  if (pending.staged && pending.staged.requestId === pending.request.requestId) { await finalizeReverification(projectDir, pending.staged, hooks); return { status: 'finalized', requestId: pending.request.requestId }; }
  if (!env.WIX_AUTH_TOKEN || !env.WIX_SITE_ID) throw new Error('WIX_AUTH_TOKEN and WIX_SITE_ID are required for a re-check');
  const completion = await readJson(path.join(projectDir, COMPLETION_REPORT));
  const listed = (completion.writtenUnverified && completion.writtenUnverified.product) || [];
  if (!listed.length) throw new Error('the completion report lists no written-unverified products: nothing to re-check');
  const wix = injectedWix || writers.createWixClient({ dryRun: false, siteId: env.WIX_SITE_ID, projectDir, ...wixCredentials(projectDir, env, false) });
  // The import sends products without tags (they are deferred), so the re-check builds the same
  // tagless payload; tag ids an older run saved in the crosswalk are not expected on the product.
  const tagIds = new Map();
  const rows = new Map((await readNdjson(file(projectDir, 'product'))).map((row) => [String(row.id), row]));
  const refreshedVerification = new Map(((completion.verification && completion.verification.product && completion.verification.product.rows) || []).map((row) => [String(row.sourceKey), row]));
  const cleared = [], remaining = [], errors = [], kept = [];
  for (const entry of listed) {
    const sourceId = String(entry.sourceId);
    try {
      const row = rows.get(sourceId);
      if (!row) throw new Error('source product is no longer in the extract');
      const { canonical, payload } = buildProductPayload(row, tagIds);
      // The post-create 404 retry is deliberately not shared here: an operator-requested
      // re-check performs exactly one read per listed product.
      const fullTarget = await writers.getStoresProductForVerification(wix, entry.targetId);
      const { receipt } = verifyWrittenProduct(writers, { row, canonical, payload, fullTarget, targetId: entry.targetId, siteId: env.WIX_SITE_ID });
      refreshedVerification.set(sourceId, { sourceKey: sourceId, targetId: entry.targetId, receipt });
      if (receipt.verified) cleared.push(sourceId);
      else { remaining.push(sourceId); kept.push({ ...entry, failedFields: failedFieldsOf(receipt) }); }
    } catch (error) { if (wixAuth.isRunInterruption(error)) throw error;
      remaining.push(sourceId); kept.push(entry); errors.push({ sourceId, status: httpStatusOf(error) });
      if (!refreshedVerification.has(sourceId)) refreshedVerification.set(sourceId, { sourceKey: sourceId, targetId: entry.targetId, outcome: 'needs_verification' });
    }
  }
  const skippedProduct = ((completion.skipped && completion.skipped.product) || []).filter((row) => !cleared.includes(String(row.sourceId)));
  const verificationProduct = verificationState.report([...refreshedVerification.values()], env.WIX_SITE_ID);
  const next = { ...completion, writtenUnverified: { ...(completion.writtenUnverified || {}), product: kept }, skipped: { ...(completion.skipped || {}), product: skippedProduct }, verification: { ...(completion.verification || {}), product: verificationProduct } };
  const staged = { schemaVersion: 1, requestId: pending.request.requestId, completedAt: new Date().toISOString(), checked: listed.map((entry) => String(entry.sourceId)), cleared, remaining, errors, writtenUnverified: kept, skippedProduct, importedProduct: ((completion.imported && completion.imported.product) || 0) + cleared.length, verificationProduct, status: deriveStatus(next) };
  if (hooks.beforeStaged) await hooks.beforeStaged();
  await writeJsonAtomic(path.join(projectDir, REVERIFY_STAGED), staged);
  if (hooks.afterStaged) await hooks.afterStaged();
  await finalizeReverification(projectDir, staged, hooks);
  return { status: 'rechecked', requestId: staged.requestId, cleared, remaining, errors };
}

async function importData(projectDir) {
  const planResult = await readJson(path.join(projectDir, 'quick-mode', 'plan.json')); const manifest = await readJson(path.join(projectDir, 'data', 'source-extract', 'manifest.json'));
  importProgress.assertQuickImportAdapter({ plan: planResult, manifest, current: { id: CONTRACT.id, version: CONTRACT.version, fingerprint: hash(CONTRACT) } });
  // Fail closed before any write: a stamped plan with a missing or unreconciled coverage file
  // must not produce a completion summary.
  await sourceCoverage.quickSummaryCoverage(projectDir);
  const productRows = await readNdjson(file(projectDir, 'product'));
  if (productRows.length !== manifest.entities?.product?.recordCount) throw new Error('Product extraction count differs from its manifest');
  const env = await loadWixEnv(projectDir); if (!env.WIX_AUTH_TOKEN || !env.WIX_SITE_ID) throw new Error('WIX_AUTH_TOKEN and WIX_SITE_ID are required for quick import');
  const writers = require(path.join(ADAPTER_DIR, '..', 'rp-target-wix', 'lib', 'wix-writers.js')); const dryRun = writers.createDryRunConfig(env, process.argv.slice(2)).dryRun;
  const quickRun = capabilities.startQuickRun({ projectDir, adapterId: 'quick-shopify', siteId: env.WIX_SITE_ID, dryRun });
  // The site's currency is checked before an entity that writes money-bearing records gets its write
  // capability. A refused entity gets no client and writes nothing; whatever depends on it is skipped
  // too. The gate records its own row.
  const regionalRefused = {};
  const clientFor = async (id) => {
    const entity = CONTRACT.entities.find((row) => row.id === id);
    const upstream = entity.dependsOn.find((dependency) => regionalRefused[dependency]);
    if (upstream) { regionalRefused[id] = 'DEPENDENCY_REFUSED'; return null; }
    // Every other entity builds on the regional setup step: a held entity writes nothing (files only; no site read).
    const dependency = siteRegional.regionalDependency({ projectDir, siteId: env.WIX_SITE_ID, entityRefs: [entity.target, ...(entity.auxiliaryTargets || [])] });
    if (!dependency.ok) { regionalRefused[id] = dependency.code; return null; }
    return writers.createWixClient({ capability: capabilities.bindQuickEntity(quickRun, id), ...wixCredentials(projectDir, env, dryRun) });
  };
  const crosswalk = await loadCrosswalk(projectDir);
  const remember = (entity, sourceId, targetId) => { if (!dryRun) { crosswalk[entity] ||= {}; crosswalk[entity][String(sourceId)] = targetId; } }; const seen = (entity, id) => crosswalk[entity]?.[String(id)];
  // Written to a temporary file and renamed into place: a crash leaves the old crosswalk or the new one.
  const checkpoint = async () => { if (!dryRun) await writeJsonAtomic(path.join(projectDir, 'state', 'crosswalk', 'quick-shopify.json'), crosswalk); };
  const excludedCollections = manifest.entities?.collection?.excluded || [];
  const summary = { schemaVersion: 1, generatedAt: new Date().toISOString(), managementImportMode: 'quick', adapter: planResult.adapter, dryRun, imported: {}, skipped: { product: [] }, recovered: 0, recoveryCounts: {}, excluded: CONTRACT.excluded, excludedCollections, regionalRefused };
  const categoryIds = new Map(); const categoryNames = new Map();
  // The late-sample sweep deletes destination records, so it is the first live mutation even when
  // no source entity can write. Publish the durable start marker before opening that crash window.
  let startedMarker = false;
  const markStarted = async () => { if (!dryRun && !startedMarker) { startedMarker = true; await importProgress.writeQuickImportStartedMarker(projectDir, planResult.adapter); } };
  await markStarted();
  // Samples Wix seeded after setup are deleted under setup's own operation before any category is matched.
  let sweepWix = null;
  const sweepClient = () => (sweepWix ||= writers.createWixClient({ capability: capabilities.bindQuickSetup(quickRun, 'clear-install-seeded-catalog'), ...wixCredentials(projectDir, env, dryRun) }));
  if (!dryRun) await quickProducts.sweepLateSamples({ projectDir, wix: sweepClient(), writers, crosswalk, summary });
  let wix = await clientFor('collection');
  if (wix) {
    const collectionRows = await readNdjson(file(projectDir, 'collection'));
    // Category capacity: decided before the first write. A dry run cannot see the
    // destination, so it applies the same rule with the built-in category as the floor.
    // Categories that were on the store before this import still take a slot, but are
    // never adopted for a source collection: a slug match on one is held as a collision.
    const destinationCategories = dryRun ? [] : await writers.queryAllStoresCategories(wix);
    const baselineCategoryIds = catalogBaseline.protectedIds(projectDir).categories;
    const allCategorySlugs = new Map(destinationCategories.map((category) => [category.slug, category]));
    const existingCategories = new Map(destinationCategories.filter((category) => !baselineCategoryIds.has(category.id)).map((category) => [category.slug, category]));
    const existingCount = dryRun ? 1 : liveExistingCount(allCategorySlugs);
    const capacity = categoryCapacity({ existingCount, rows: collectionRows, seen: dryRun ? () => false : (id) => seen('collection', id), existingSlugs: allCategorySlugs });
    const capacityRecord = { schemaVersion: 1, status: capacity.exceeds ? 'blocked' : dryRun ? 'passed_at_floor' : 'passed', existingCount, toCreate: capacity.toCreate, max: capacity.max, populatedSourceCount: collectionRows.length, ...(dryRun ? { existingCountBasis: 'built_in_floor', destinationHeadroom: 'unknown' } : { builtInCountedSeparately: !allCategorySlugs.has('all-products') }) };
    await writeJson(path.join(projectDir, dryRun ? 'execution/dry-run-category-capacity.json' : 'quick-mode/category-capacity.json'), capacityRecord);
    if (capacity.exceeds) {
      if (!dryRun) throw new Error(`Wix Stores category limit: site has ${existingCount} categories and this import must create ${capacity.toCreate} more (max ${capacity.max} per site); free categories on the destination or stop`);
      Object.assign(summary, { status: 'blocked', reason: 'category_capacity', categoryCapacity: capacityRecord }); Object.assign(summary, await sourceCoverage.quickSummaryCoverage(projectDir));
      await recovery.writeFinalReport(projectDir, summary, { dryRun: true }); await writeJson(path.join(projectDir, 'execution', 'dry-run-completion-report.json'), summary); return summary;
    }
    await markStarted();
    // Each row is decided first, in source order; the creates run through the shared pool (one at a time for store categories),
    // and their results are applied in source order, so the crosswalk is the same as one at a time.
    const skipCollection = (row, error) => { summary.skipped.collection ||= []; summary.skipped.collection.push({ sourceId: String(row.id), reason: error.message }); };
    // A row that cannot be decided (for example a handle with no usable slug) is skipped on its own,
    // as before; it never stops the other collections.
    const decided = collectionRows.map((row) => {
      try {
        const key = toWixSlug(row.handle); const savedCategory = seen('collection', row.id);
        const held = savedCategory ? (baselineCategoryIds.has(savedCategory) && { id: savedCategory }) : !existingCategories.has(key) && allCategorySlugs.get(key);
        if (held) { catalogBaseline.recordCollision(projectDir, { entity: 'stores/category', sourceKey: String(row.id), targetId: held.id, slug: key }); return { row, error: catalogBaseline.collisionError('stores/category', held.id) }; }
        const reuse = savedCategory || existingCategories.get(key)?.id;
        return reuse ? { row, targetId: reuse } : { row, key, create: true };
      } catch (error) { if (wixAuth.isRunInterruption(error)) throw error; return { row, error }; }
    });
    const creates = decided.filter((item) => item.create);
    // Each created category is saved to the crosswalk as soon as Wix returns it, so a run that
    // stops part way keeps every category it made.
    const outcomes = await quickParallel.inParallel(creates, async (item) => {
      const created = await quickParallel.createStoresCategoryOnce(wix, writers, { name: text(item.row.title), slug: item.key, description: text(item.row.body_html).slice(0, 600) || undefined, treeReference: writers.STORES_TREE_REFERENCE }, { retry: (fn) => productBatch.withTransientRetry(fn) });
      remember('collection', item.row.id, created.id); await checkpoint();
      return created;
    }, { workers: quickParallel.CATEGORY_WORKERS });
    creates.forEach((item, index) => { const outcome = outcomes[index]; if (!outcome) item.notStarted = true; else if (outcome.error) item.error = outcome.error; else item.targetId = outcome.value.id; });
    for (const item of decided) {
      if (item.notStarted || (item.error && wixAuth.isRunInterruption(item.error))) continue;
      if (item.error) { skipCollection(item.row, item.error); continue; }
      categoryIds.set(String(item.row.id), item.targetId); categoryNames.set(String(item.row.id), text(item.row.title) || null); remember('collection', item.row.id, item.targetId);
      if (!dryRun) catalogBaseline.clearCollision(projectDir, 'stores/category', item.row.id);
    }
    await checkpoint();
    const interrupted = quickParallel.interruptionOf(outcomes); if (interrupted) throw interrupted;
    summary.imported.collection = categoryIds.size;
    capabilities.finishQuickEntity(quickRun, 'collection');
  }
  wix = await clientFor('product');
  let linkWix = null;
  if (wix) {
    await markStarted();
    // Product tags are not created on Wix in quick mode: they are saved per product for
    // the standard import, and products are sent without tags.
    const tagIds = new Map();
    summary.deferred = { ...(summary.deferred || {}), product_tag: await deferredTags.saveDeferredProductTags(projectDir, { adapter: planResult.adapter, dryRun, products: productRows.map((row) => ({ sourceId: row.id, tags: row.tags || [] })) }) };
    // Everything from the catalog read to the summary is the shared quick product writer.
    await quickProducts.importQuickProducts({
      wix, writers, projectDir, siteId: env.WIX_SITE_ID, dryRun, adapter: planResult.adapter,
      crosswalk, remember, seen, checkpoint, rows: productRows, summary,
      slugOf: (row) => toWixSlug(row.handle),
      nameOf: (row) => text(row.title),
      // Samples Wix seeds after setup are deleted under setup's own operation, not the product entity's.
      sweepClient,
      build: (row) => { const { canonical, payload, normalized } = buildProductPayload(row, tagIds); return { canonical, payload, recoveries: normalized.recoveries, name: canonical.name }; },
      verify: (row, built, fullTarget, targetId) => verifyWrittenProduct(writers, { row, canonical: built.canonical, payload: built.payload, fullTarget, targetId, siteId: env.WIX_SITE_ID }),
      stockKeys: (row) => (row.variants?.length ? row.variants.map((variant) => String(variant.id)) : [null]),
      links: membershipLinks(await readNdjson(file(projectDir, 'collection_product')), categoryIds, categoryNames), linkEntity: 'collection_product', linkImported: 'collection_product',
      // Links are their own entity: the product entity finishes first, then the link client is bound.
      linkClient: async () => { capabilities.finishQuickEntity(quickRun, 'product'); linkWix = await clientFor('collection_product'); return linkWix; },
    });
  } else await clientFor('collection_product');
  if (linkWix) capabilities.finishQuickEntity(quickRun, 'collection_product');
  // A refusal means the run did not import everything: it is never reported complete.
  summary.status ||= deriveStatus(summary);
  if (!dryRun && Object.keys(regionalRefused).length) summary.status = 'partial';
  if (!dryRun) await checkpoint(); Object.assign(summary, await sourceCoverage.quickSummaryCoverage(projectDir)); quickProducts.attachProductActions(summary); catalogBaseline.quickReport(projectDir, summary);
  if (!dryRun) { summary.onSite = quickHandoff.onSiteProducts(productRows, (row) => seen('product', row.id) || seen('product_candidate', row.id), (row) => text(row.title)); quickHandoff.stampLastWrite(summary); }
  await recovery.writeFinalReport(projectDir, summary, { dryRun }); await writeJson(path.join(projectDir, 'execution', dryRun ? 'dry-run-completion-report.json' : 'completion-report.json'), summary);
  await quickHandoff.finish(projectDir, summary, { dryRun });
  return summary;
}
async function main() { const [command, projectDirArg] = process.argv.slice(2); if (!command || !projectDirArg || !['preflight', 'plan', 'extract', 'import', 'request-reverify', 'reverify'].includes(command)) throw new Error('Usage: quick-mode.js <preflight|plan|extract|import|request-reverify|reverify> <projectDir>'); const fn = { preflight, plan, extract, import: importData, 'request-reverify': requestReverify, reverify }[command]; const result = await fn(path.resolve(projectDirArg)); process.stdout.write(`${JSON.stringify({ ok: true, command, status: result.status || 'completed', ...(result.handoffWarning ? { warning: result.handoffWarning } : {}) })}\n`); }
if (require.main === module) main().catch(async (error) => { process.stderr.write(`${error.message}\n`); process.exit(await wixAuth.stopExitCode(error, process.argv[3] && path.resolve(process.argv[3]))); });

module.exports = { membershipOutcomes, groupMembershipEdges, MEMBERSHIP_CATEGORIES_PER_CALL, canonicalProduct, resolveInventoryRows, assertCategoryCapacity, categoryCapacity, readCreatedProduct, importData, storefrontQuery, retryWaitMs, captureSource, preflight, extract, plan, requestReverify, reverify, finalizeReverification, deriveStatus };
