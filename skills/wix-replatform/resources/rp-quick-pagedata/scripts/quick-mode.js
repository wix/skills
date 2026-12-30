#!/usr/bin/env node
'use strict';

// Public-only, read-only quick-mode capture of a store on a platform quick mode has no reader for,
// from the data its own pages publish: the product pages its sitemap lists (their schema.org JSON-LD)
// and the blog feed its home page advertises. No credentials, no browser, no layout or CSS selector.
// Everything below the shared source shape is the shared quick writer, unchanged.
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
const pagedata = require('../lib/read.js');
const productPage = require('../lib/product-page.js');
const sourcePlatforms = require('../../../source-platforms');
// The quick adapters share one status rule and one Blog fallback author, implemented once.
const { deriveStatus } = require('../../rp-quick-woocommerce/scripts/quick-mode.js');

const ADAPTER_DIR = path.resolve(__dirname, '..');
const CONTRACT_PATH = path.join(ADAPTER_DIR, 'quick-mode.json');
const CONTRACT = require(CONTRACT_PATH);
const ENTITY_IDS = CONTRACT.entities.map((entity) => entity.id);
// The trial: the first TRIAL_PAGES candidates in sitemap order, and at least
// TRIAL_SHARE of them must give a name, a price and a currency. Starting values.
const TRIAL_PAGES = 10;
const TRIAL_SHARE = 0.8;
const CATALOG_ACTION = "The product list comes from the store's sitemap, which may not hold every product, and the blog feed may hold only recent posts. Compare with your old store and add what is missing.";
const STOP_CODES = ['SOURCE_BLOCKED', 'SOURCE_RATE_LIMITED'];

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
// The store's address, and the product page the store check confirmed it by, when recorded
// (`PAGEDATA_PRODUCT_URL`): its leading path segment finds the product pages in a store whose
// sitemaps are not named for products.
async function sourceOf(projectDir) {
  const env = { ...(await loadEnv(projectDir, 'source.pagedata.env')), ...process.env };
  if (!env.PAGEDATA_SITE_URL) throw new Error('PAGEDATA_SITE_URL is required (config/source.pagedata.env)');
  const sourceUrl = publicRead.publicOrigin(env.PAGEDATA_SITE_URL);
  return { sourceUrl, productUrl: env.PAGEDATA_PRODUCT_URL || null };
}

// The blog feed, or null when the home page advertises none. A feed it advertises that cannot be read
// is NOT "no blog": it comes back with its address and reason, extract lists it under `skipped.post`
// with the merchant's action, and the run is partial. A block still stops the run.
async function readFeed(reader) {
  try { return { feed: await reader.feed() }; } catch (error) {
    if (error && STOP_CODES.includes(error.code)) throw error;
    return { feed: null, error: error && error.message ? error.message : String(error), feedUrl: error && error.feedUrl ? error.feedUrl : null };
  }
}
const FEED_ACTION = 'Your blog feed could not be read, so no posts were imported. Add your posts in Wix Blog from your old site.';

// Page data never runs on a site that shows any sign of a platform with its own reader.
// Every request the probe sends (the shared source-platforms list, its one read-only POST query
// included) goes, through the public reader so robots.txt and pacing apply, to the same `classify`.
// A `supported` or `hint` answer naming another platform, or a refused page, stops the run; a
// platform we name but do not import does not. A request robots.txt refuses is listed as `unchecked`
// in the check, never counted as a negative silently. Returns `{ sign, unchecked }`.
// The one path a POST may go to: the probe's read-only Storefront query. Preflight's reader declares
// it, so the platform check and the trial share one reader, one robots.txt read and one pace.
const PLATFORM_POST_PATH = (sourceUrl) => {
  const post = sourcePlatforms.probes(new URL(sourceUrl).origin).find((probe) => (probe.method || 'GET').toUpperCase() === 'POST');
  return post ? new URL(post.url).pathname : null;
};
function readerSign(verdict) {
  if (!verdict || (!['godaddy-builder', 'weebly-square-online'].includes(verdict.platform) && !['supported', 'hint'].includes(verdict.result)) || !verdict.platform || verdict.platform === 'pagedata') return null;
  return { platform: verdict.platform, signals: verdict.signals, message: `the site shows signs of ${verdict.platform}, which has its own reader; page data never runs there` };
}

// A block on a later request still stops the requests at once, but the answers already read are
// classified first: a store whose own pages name a platform with its own reader is refused under that
// platform's name, as the probe names it, not as an unreadable store.
// One exception: a platform read in a browser yields to page data once the store check confirms it, so it is
// returned as `named` and refused only when that check finds none.
const isRendered = (id) => Boolean(sourcePlatforms.platforms.find((entry) => entry.id === id)?.rendered);
async function platformCheck(sourceUrl, reader) {
  const answers = {}; const unchecked = []; let stopped = null;
  for (const probe of sourcePlatforms.probes(new URL(sourceUrl).origin)) {
    const method = (probe.method || 'GET').toUpperCase();
    try {
      const response = await reader.request(probe.url, { method, ...(probe.headers ? { headers: probe.headers } : {}), ...(probe.body !== undefined ? { body: probe.body } : {}) });
      answers[probe.id] = { status: response.status, headers: response.headers, body: response.text };
    } catch (error) {
      if (probe.id === 'home') throw error;
      if (error && STOP_CODES.includes(error.code)) { stopped = error; unchecked.push({ probe: probe.id, reason: error.code }); break; }
      answers[probe.id] = null;
      unchecked.push({ probe: probe.id, reason: error && error.code ? error.code : 'unreachable' });
    }
  }
  const verdict = sourcePlatforms.classify({ url: sourceUrl, answers });
  const sign = readerSign(verdict); const named = sign && isRendered(sign.platform) ? sign : null;
  if (sign && !named) return { sign, unchecked };
  if (stopped) throw stopped;
  if (verdict.result === 'blocked') return { sign: { platform: null, signals: verdict.signals, message: 'the store refused the platform check' }, unchecked };
  return { sign: null, named, unchecked, answers };
}

async function confirmStore(sourceUrl, reader, answers) {
  const origin = new URL(sourceUrl).origin;
  let confirmation;
  const home = Buffer.from(answers.home.body);
  const result = await require('../../../source-detect/entity-check').runEntityCheck({
    origin, serial: true,
    home: { url: origin + '/', bodyText: home.subarray(0, 65536).toString(), bodyTruncated: home.length > 65536 },
    confirm: page => { confirmation = page; },
    async get(id, url, accept, limit = 65536) {
      try {
        const response = await reader.request(url, { accept });
        const bytes = Buffer.from(response.text);
        return { ...response, bodyText: bytes.subarray(0, limit).toString(), bodyTruncated: bytes.length > limit };
      } catch (error) {
        if (STOP_CODES.includes(error.code)) throw error;
        return { ok: false };
      }
    },
  });
  const store = result.entities.find(row => row.entity === 'store');
  const verdict = confirmation && sourcePlatforms.classify({ url: sourceUrl, answers, mode: 'full', confirmingBody: confirmation.body });
  const ok = store?.result === 'confirmed' && verdict?.result === 'supported' && verdict.platform === 'pagedata';
  return { sign: readerSign(verdict), ok: Boolean(ok), result: store?.result || 'none', url: confirmation?.url };
}

// --- preflight ----------------------------------------------------------------------------------
// The trial read, before any Wix site exists: find the candidates from the sitemap, open the
// first ten in sitemap order (all of them in a smaller store), count an unreadable one as a failure,
// and proceed only when at least 80% give a name, a price and the store's currency. Otherwise the
// run stops here, naming a failing page, and the store keeps the standard import.
// `readerOptions` is the test seam (an offline fetch and clock); a real run passes nothing.
// A refusal that is about the source, not about a block, names where the run goes next.
const STANDARD_NEXT = 'the standard import remains available for this site';

async function preflight(projectDir, { readerOptions = {} } = {}) {
  const { sourceUrl, productUrl } = await sourceOf(projectDir);
  const reader = pagedata.createPageDataReader(sourceUrl, { ...readerOptions, cacheReads: true, postPath: PLATFORM_POST_PATH(sourceUrl) });
  const checks = []; let trial = null; let currency; let message;
  const note = (entity, route, ok, extra = {}) => checks.push({ entity, route, ok, ...extra });
  try {
    const { sign: initialSign, named, unchecked, answers } = await platformCheck(sourceUrl, reader.reader);
    const { sign: sampleSign, ...store } = initialSign ? {} : await confirmStore(sourceUrl, reader.reader, answers);
    const sign = initialSign || sampleSign || (store.ok ? null : named);
    note('platform', 'source-platforms classify', !sign, { ...(sign ? { code: 'IMPORTED_PLATFORM_SIGN', platform: sign.platform, signals: sign.signals, message: sign.message } : {}), ...(unchecked.length ? { unchecked } : {}) });
    if (sign) throw Object.assign(new Error(sign.message), { code: 'IMPORTED_PLATFORM_SIGN', recorded: true });
    note('store', 'priced product confirmation', store.ok, store);
    if (!store.ok) throw new Error(`Store evidence: ${store.result}. A confirmed store with priced product JSON-LD is required before trial; ${STANDARD_NEXT}.`);
    const found = await reader.candidates({ productUrl: productUrl || store.url });
    note('sitemap', 'robots.txt Sitemap: / /sitemap.xml', found.paths.length > 0, {
      sitemaps: found.sitemaps.length, candidates: found.paths.length, source: found.source,
      ...(found.paths.length ? {} : { message: 'the sitemap lists no product pages (no product or shop sitemap, and no confirmed product page to follow); ' + STANDARD_NEXT }),
    });
    if (found.paths.length) {
      const sample = found.paths.slice(0, TRIAL_PAGES);
      const pages = [];
      for (const pathname of sample) pages.push({ pathname, entry: await reader.page(pathname) });
      currency = (pages.find((page) => productPage.trialPasses(page.entry)) || {}).entry?.currency;
      const passing = pages.filter((page) => productPage.trialPasses(page.entry) && page.entry.currency === currency);
      const failing = pages.filter((page) => !passing.includes(page));
      const required = Math.ceil(sample.length * TRIAL_SHARE);
      const ok = passing.length >= required;
      trial = {
        read: sample.length, passed: passing.length, required,
        failing: failing.map((page) => ({ path: page.pathname, reason: page.entry.note ? page.entry.note.reason : page.entry.currency && page.entry.currency !== currency ? 'other-currency' : 'no-currency' })),
      };
      if (!ok) message = `only ${passing.length} of the first ${sample.length} product pages state a name, a price and a currency (${required} needed); for example ${new URL(failing[0].pathname, sourceUrl)}; ${STANDARD_NEXT}`;
      note('product', '/<product page>', ok, { ...trial, ...(currency ? { currency } : {}), ...(ok ? {} : { message }) });
    }
    const { feed, error, feedUrl } = await readFeed(reader);
    note('post', 'link rel=alternate (RSS/Atom)', true, feed ? { feed: feed.url, posts: feed.posts.length } : { feed: feedUrl, ...(error ? { feedError: error } : {}) });
  } catch (error) {
    // A blocked or disallowed source is recorded with its reason and never retried or worked around.
    message = error.message;
    if (error.recorded) {
      // already recorded as its own check
    } else note(error.code === 'ROBOTS_DISALLOWED' ? 'robots' : 'route', error.url || pagedata.SITEMAP, false, { message: error.message, ...(error.code ? { code: error.code } : {}) });
  }
  const status = checks.length && checks.every((check) => check.ok) ? 'passed' : 'blocked';
  if (status === 'blocked' && !message) message = (checks.find((check) => !check.ok) || {}).message;
  const out = {
    schemaVersion: 1, generatedAt: new Date().toISOString(),
    adapter: { id: CONTRACT.id, version: CONTRACT.version, fingerprint: fingerprint(CONTRACT) },
    sourceUrl, status, checks, ...(trial ? { trial } : {}), ...(currency ? { currency } : {}),
    ...(status === 'blocked' && message ? { message } : {}),
  };
  await writeJson(path.join(projectDir, 'quick-mode', 'preflight.json'), out);
  return out;
}

// --- plan ---------------------------------------------------------------------------------------
// The currency is the trial's; the language is the one the home page declares. A value the store
// does not state stays unknown and the review says so. Nothing is inferred from a domain.
async function captureRegional(projectDir, sourceUrl, generatedAt, { currency, readerOptions = {} } = {}) {
  let language = null;
  try { language = await pagedata.createPageDataReader(sourceUrl, readerOptions).language(); } catch { /* an unreadable home page is an unknown, never a plan failure */ }
  const evidence = 'home page <html lang>';
  return sourceRegional.writeSourceRegional(projectDir, sourceRegional.buildSourceRegional({
    adapter: CONTRACT.id, generatedAt,
    currency: currency ? { value: String(currency).toUpperCase(), evidence: 'product JSON-LD priceCurrency (trial pages)' } : { reason: 'not-exposed', evidence: 'no product price currency on the trial pages' },
    timeZone: { reason: 'not-exposed', evidence: 'a store page states no time zone' },
    primaryLanguage: language ? { value: language.slice(0, 2).toLowerCase(), ...(language.length > 2 ? { locale: language } : {}), evidence } : { reason: 'not-exposed', evidence },
  }));
}

function assertConfirmed(check, sourceUrl) {
  const store = check.checks?.find(c => c.entity === 'store' && c.ok && c.result === 'confirmed');
  if (check.status !== 'passed' || check.sourceUrl !== sourceUrl || check.adapter?.fingerprint !== fingerprint(CONTRACT) || !store) {
    throw new Error('Run store confirmation and pass the trial before planning or extracting.');
  }
  return store;
}

async function plan(projectDir, { readerOptions = {} } = {}) {
  const { sourceUrl } = await sourceOf(projectDir);
  const preflightResult = await readJson(path.join(projectDir, 'quick-mode', 'preflight.json'));
  assertConfirmed(preflightResult, sourceUrl);
  const stamp = { id: CONTRACT.id, version: CONTRACT.version, fingerprint: fingerprint(CONTRACT) };
  const generatedAt = new Date().toISOString();
  const coverage = await sourceCoverage.writeQuickPlanCoverage(projectDir, CONTRACT, { rawText: await fs.readFile(CONTRACT_PATH, 'utf8'), generatedAt });
  await captureRegional(projectDir, sourceUrl, generatedAt, { currency: preflightResult.currency, readerOptions });
  const planResult = {
    schemaVersion: 1, generatedAt, managementImportMode: 'quick', adapter: stamp, sourceUrl,
    entities: CONTRACT.entities, requiredWixCapabilities: CONTRACT.requiredWixCapabilities,
    excluded: CONTRACT.excluded, excludedCapabilities: CONTRACT.excludedCapabilities,
    sourceAuth: 'none', sourceCoverageContract: coverage.sourceCoverageContract,
    ...(preflightResult.currency ? { currency: preflightResult.currency } : {}),
  };
  await writeJson(path.join(projectDir, 'quick-mode', 'plan.json'), planResult);
  await writeJson(path.join(projectDir, 'execution', 'execution-manifest.json'), {
    schemaVersion: 1, generatedAt, managementImportMode: 'quick', adapter: stamp,
    extractCommand: `rp-${CONTRACT.id} extract`, importCommand: `rp-${CONTRACT.id} import`, entities: ENTITY_IDS,
  });
  return planResult;
}

// --- extract ------------------------------------------------------------------------------------
// Every candidate product page, one request each, paced by the shared reader; then the feed. Each
// page is saved as it is read (shared page-reader), so an extract stopped at a time limit resumes
// from the next page. A page priced in another currency than the trial's stops extract before any
// source file is written.
class CurrencyMismatchError extends Error {
  constructor({ url, currency, expected }) {
    super(`${url} is priced in ${currency}, not the store's ${expected}; quick mode stops before anything is written`);
    this.name = 'CurrencyMismatchError'; this.code = 'SOURCE_CURRENCY_MISMATCH';
  }
}

async function selectStorefront(projectDir, sourceUrl, entries) {
  const groups = require('../lib/storefronts').groups(entries);
  if (!groups) {
    const oldChoice = await fs.stat(path.join(projectDir, 'quick-mode', 'storefront-choice.json')).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (oldChoice) throw new Error('The previous storefront groups no longer match. Inspect the listing before discarding the stale choice.');
    return { retained: new Set(entries.keys()) };
  }
  const { available, rows } = groups;
  const key = fingerprint([path.resolve(projectDir), sourceUrl, groups]);
  const offer = { fingerprint: key, available, examples: rows.slice(0, 3) };
  await writeJson(path.join(projectDir, 'quick-mode', 'storefronts.json'), offer);
  let choice;
  try { choice = await readJson(path.join(projectDir, 'quick-mode', 'storefront-choice.json')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const index = available.findIndex(item => item.group === choice?.group);
  if (index < 0 || choice.fingerprint !== key || choice.confirmed !== true) {
    throw new Error('Confirm these groups repeat the same products and choose one storefront language. Other translations will be excluded. ' + JSON.stringify(offer));
  }
  const excluded = [];
  for (const row of rows) row.forEach((p, i) => {
    if (i !== index) excluded.push({ url: new URL(p, sourceUrl).href, group: available[i].group, reason: 'other-storefront-language' });
  });
  return {
    retained: new Set(rows.map(row => row[index])),
    languageSelection: { ...offer, chosen: choice.group, retained: rows.length, excluded },
  };
}

async function extract(projectDir, { readerOptions = {} } = {}) {
  const manifestFile = path.join(projectDir, 'data', 'source-extract', 'manifest.json');
  await fs.rm(manifestFile, { force: true });
  await fs.rm(path.join(projectDir, 'quick-mode', 'extract-receipt.json'), { force: true });
  const { sourceUrl, productUrl } = await sourceOf(projectDir);
  const planResult = await readJson(path.join(projectDir, 'quick-mode', 'plan.json'));
  const checked = await readJson(path.join(projectDir, 'quick-mode', 'preflight.json'));
  const store = assertConfirmed(checked, sourceUrl);
  if (planResult.sourceUrl !== sourceUrl || planResult.adapter.fingerprint !== fingerprint(CONTRACT)) throw new Error('quick adapter contract changed; re-run preflight and plan');
  const reader = pagedata.createPageDataReader(sourceUrl, readerOptions);
  const { paths, source } = await reader.candidates({ productUrl: productUrl || store.url });
  const pages = await pageReader.pageCheckpoint(projectDir, { adapterId: CONTRACT.id, sourceUrl, fingerprint: fingerprint([planResult.adapter.fingerprint, "language"]) });
  const entries = new Map();
  const records = []; const notes = []; const categories = new Map(); const links = []; const seenIds = new Set();
  for (const pathname of paths) {
    let entry = pages.done.get(pathname);
    if (!entry) { entry = await reader.page(pathname); await pages.save(pathname, entry); }
    entries.set(pathname, entry);
    if (planResult.currency && entry.currency && entry.currency !== planResult.currency) {
      throw new CurrencyMismatchError({ url: new URL(pathname, sourceUrl).toString(), currency: entry.currency, expected: planResult.currency });
    }
  }
  const { retained, languageSelection } = await selectStorefront(projectDir, sourceUrl, entries);
  for (const [pathname, entry] of entries) {
    if (!retained.has(pathname)) continue;
    if (entry.note) { notes.push(entry.note); continue; }
    if (!entry.currency || entry.currency === 'MIXED') { notes.push({ sourceId: pathname, url: new URL(pathname, sourceUrl).toString(), kind: 'product', reason: 'no-price', detail: 'the structured product data states no single currency' }); continue; }
    const { record, category } = entry;
    if (seenIds.has(record.id)) continue;
    seenIds.add(record.id);
    records.push(record);
    if (category) {
      if (!categories.has(category.id)) categories.set(category.id, { id: category.id, name: category.name, slug: category.slug });
      links.push({ id: `${category.id}:${record.id}`, productId: record.id, categoryId: category.id, categoryName: category.name });
    }
  }
  const { feed, error: feedError, feedUrl } = await readFeed(reader);
  const files = {
    product_category: [...categories.values()], product: records, product_category_link: links,
    blog_category: feed ? feed.categories : [], post: feed ? feed.posts : [],
  };
  const entities = {};
  for (const entity of CONTRACT.entities) {
    const rows = files[entity.id] || [];
    const file = path.join(projectDir, 'data', 'source-extract', `${entity.id}.ndjson`);
    await writeNdjson(file, rows);
    entities[entity.id] = { file: path.relative(projectDir, file), route: entity.route, recordCount: rows.length };
  }
  // What was set aside, with its address and reason: the import checks each against its saved Wix
  // product first, and reports the rest as skipped (the run is then partial).
  const skipped = notes.map(({ sourceId, url, reason, detail }) => ({ sourceId, url, reason, ...(detail ? { detail } : {}) }));
  // An advertised feed that could not be read: one row, with its address, reason and the action.
  const skippedPosts = feedError ? [{ sourceId: feedUrl || 'feed', url: feedUrl, reason: 'feed-unreadable', detail: feedError, action: FEED_ACTION }] : [];
  const manifest = {
    schemaVersion: 1, generatedAt: new Date().toISOString(), managementImportMode: 'quick',
    adapter: planResult.adapter, sourceUrl, entities,
    listing: { source, ...(languageSelection ? { languageSelection } : {}), candidates: paths.length, feed: feed ? feed.url : feedUrl || null, postsInFeed: feed ? feed.posts.length : 0, ...(feedError ? { feedError } : {}) },
    ...(skipped.length || skippedPosts.length ? { skipped: { ...(skipped.length ? { product: skipped } : {}), ...(skippedPosts.length ? { post: skippedPosts } : {}) } } : {}),
    requests: reader.reader.stats().requests,
  };
  // Publish the manifest last. A failed or pending extract cannot resume an older selection.
  await writeJson(path.join(projectDir, 'quick-mode', 'extract-receipt.json'), {
    digest: fingerprint([path.resolve(projectDir), checked, planResult, manifest, ENTITY_IDS.map(id => files[id])]),
  });
  await writeJson(manifestFile, manifest);
  await pages.clear();
  return manifest;
}

// --- import -------------------------------------------------------------------------------------
// The shared quick-mode writer, unchanged: categories, the blog, products and their category links,
// as the Squarespace (blog) and Magento (links through their own client) adapters write them.
async function importData(projectDir) {
  const planResult = await readJson(path.join(projectDir, 'quick-mode', 'plan.json'));
  const manifest = await readJson(path.join(projectDir, 'data', 'source-extract', 'manifest.json'));
  importProgress.assertQuickImportAdapter({ plan: planResult, manifest, current: { id: CONTRACT.id, version: CONTRACT.version, fingerprint: fingerprint(CONTRACT) } });
  const sourceDir = path.join(projectDir, 'data', 'source-extract');
  const crosswalkPath = path.join(projectDir, CONTRACT.crosswalk);
  let crosswalk = {};
  try { crosswalk = await readJson(crosswalkPath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const checked = await readJson(path.join(projectDir, 'quick-mode', 'preflight.json'));
  const receipt = await readJson(path.join(projectDir, 'quick-mode', 'extract-receipt.json'));
  const files = {};
  for (const id of ENTITY_IDS) files[id] = await readLines(path.join(sourceDir, id + '.ndjson'));
  const { sourceUrl } = await sourceOf(projectDir);
  assertConfirmed(checked, sourceUrl);
  if (manifest.sourceUrl !== sourceUrl || receipt.digest !== fingerprint([path.resolve(projectDir), checked, planResult, manifest, ENTITY_IDS.map(id => files[id])])) {
    throw new Error('Stale page data. Re-run extract before import.');
  }
  const selection = manifest.listing.languageSelection;
  if (selection) {
    const choice = await readJson(path.join(projectDir, 'quick-mode', 'storefront-choice.json'));
    if (choice.confirmed !== true || choice.group !== selection.chosen || choice.fingerprint !== selection.fingerprint) {
      throw new Error('Stale storefront choice. Re-run extract before import.');
    }
  }
  const saved = ['product', 'product_candidate', 'product_category', 'product_category_link']
    .flatMap(entity => Object.values(crosswalk[entity] || {}));
  const previous = crosswalk.storefront;
  if (saved.length && (selection || previous)) {
    const retained = new Set([...files.product.map(row => row.id), ...(manifest.skipped?.product || []).map(row => row.sourceId)]);
    const outside = ['product', 'product_candidate'].some(entity => Object.keys(crosswalk[entity] || {}).some(key => !retained.has(key)));
    if (outside || !selection || previous?.group !== selection.chosen || previous?.sourceUrl !== sourceUrl) {
      throw new Error('Requires Import Operator: inspect conflicting saved catalog IDs before switching storefronts: ' + saved.join(', '));
    }
  }
  if (selection) crosswalk.storefront = { group: selection.chosen, sourceUrl };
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
  const seen = (entity, sourceId) => crosswalk[entity] && crosswalk[entity][String(sourceId)];
  const remember = (entity, sourceId, targetId) => { if (!dryRun) { crosswalk[entity] ||= {}; crosswalk[entity][String(sourceId)] = targetId; } };
  const checkpoint = async () => { if (!dryRun) await recovery.writeFileAtomic(crosswalkPath, `${JSON.stringify(crosswalk, null, 2)}\n`); };
  const summary = { schemaVersion: 1, generatedAt: new Date().toISOString(), managementImportMode: 'quick', adapter: planResult.adapter, dryRun, imported: {}, recovered: 0, recoveryCounts: {}, excluded: CONTRACT.excluded, regionalRefused };
  // What extract set aside is reported as skipped with its address, so the closing review counts it.
  pageReader.reportSkipped(summary, manifest);
  if (!dryRun) await importProgress.writeQuickImportStartedMarker(projectDir, planResult.adapter);
  let sweepWix = null;
  const sweepClient = () => (sweepWix ||= writers.createWixClient({ capability: capabilities.bindQuickSetup(quickRun, 'clear-install-seeded-catalog'), ...credentials() }));
  if (!dryRun) await quickProducts.sweepLateSamples({ projectDir, wix: sweepClient(), writers, crosswalk, summary });

  const categoryIds = new Map(); const blogCategoryIds = new Map();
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
    const held = new Map(destination.filter((item) => baseline.has(item.id)).map((item) => [shape.slug(item.slug), item]));
    for (const row of files.product_category) {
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
  wix = await clientFor('blog_category');
  if (wix) {
    const existing = new Map(((await wix.send(writers.buildQueryBlogCategoriesRequest())).categories || []).map((item) => [shape.slug(item.slug), item]));
    for (const row of files.blog_category) {
      if (seen('blog_category', row.id)) { blogCategoryIds.set(String(row.id), seen('blog_category', row.id)); continue; }
      const { input, recoveries } = shape.blogCategoryInput(row);
      const created = existing.get(input.slug) || await writers.createBlogCategory(wix, input);
      blogCategoryIds.set(String(row.id), created.id); remember('blog_category', row.id, created.id);
      if (recoveries.length) { if (!dryRun) await recovery.appendRecoveries(projectDir, planResult.adapter, row.id, recoveries); recovery.recordRecoveredRecord(summary, recoveries); }
      await checkpoint();
    }
    summary.imported.blog_category = blogCategoryIds.size;
    capabilities.finishQuickEntity(quickRun, 'blog_category');
  }
  wix = await clientFor('post');
  if (wix) {
    const postRows = files.post;
    const memberId = env.WIX_BLOG_FALLBACK_MEMBER_ID;
    if (postRows.length && !memberId) throw new Error('setup must provision WIX_BLOG_FALLBACK_MEMBER_ID before importing blog posts');
    const readOrNull = async (url) => { try { return (await wix.send(writers.buildBlogBuildReadRequest(url))) || {}; } catch (error) { if (error && error.status === 404) return null; throw error; } };
    let posts = 0;
    for (const row of postRows) {
      if (seen('post', row.id)) { posts += 1; continue; }
      const { input, html, recoveries } = shape.postInput(row, { categoryIds: blogCategoryIds, tagIds: new Map(), memberId });
      // The draft is saved as soon as it exists, so a run that stops before the publish never makes
      // the post again (the same resume as the Squarespace and WooCommerce adapters).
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
        const draft = await writers.createDraftPost(wix, { ...input, richContent: await writers.convertHtmlToRichContent(wix, html || '<p></p>') });
        draftId = draft.id; remember('post_draft', row.id, draftId); await checkpoint();
      }
      if (!live && !dryRun) await writers.publishDraftPost(wix, draftId);
      remember('post', row.id, draftId); posts += 1;
      if (recoveries.length) { if (!dryRun) await recovery.appendRecoveries(projectDir, planResult.adapter, row.id, recoveries); recovery.recordRecoveredRecord(summary, recoveries); }
      await checkpoint();
    }
    summary.imported.post = posts;
    capabilities.finishQuickEntity(quickRun, 'post');
  }
  const retainedProducts = [];
  let linkWix = null;
  wix = await clientFor('product');
  if (wix) {
    // The saved-ID check: a page this run could not read whose product an earlier run already
    // put on Wix is kept, with no merchant task, when a read by its saved id still returns it. No
    // entry, a deleted product or a failed read leaves the skipped row, with its reason, as it was.
    if (summary.skipped && Array.isArray(summary.skipped.product)) {
      const still = [];
      for (const row of summary.skipped.product) {
        const targetId = seen('product', row.sourceId);
        let kept = false;
        if (typeof targetId === 'string' && targetId.trim()) {
          try {
            const response = await wix.send(writers.buildQuickReconcileReadRequest('product', targetId));
            kept = response?.product?.id === targetId;
          } catch { /* Preserve the original skip on read failure. */ }
        }
        if (kept) retainedProducts.push({ sourceId: row.sourceId, targetId });
        else still.push(row);
      }
      if (still.length) summary.skipped.product = still; else delete summary.skipped.product;
      if (!Object.keys(summary.skipped).length) delete summary.skipped;
    }
    const rows = files.product;
    const slugCounts = shape.countSlugs(rows);
    // A product page states no tags; the deferred-tags step runs for every quick platform and saves
    // what the source stated, which here is nothing.
    const saved = await deferredTags.saveDeferredProductTags(projectDir, { adapter: planResult.adapter, dryRun, products: rows.map((row) => ({ sourceId: row.id, tags: (row.tags || []).map((tag) => shape.text(tag.name)) })) });
    summary.deferred = { ...(summary.deferred || {}), product_tag: saved };
    await quickProducts.importQuickProducts({
      wix, writers, projectDir, siteId: env.WIX_SITE_ID, dryRun, adapter: planResult.adapter,
      crosswalk, remember, seen, checkpoint, rows, summary,
      sweepClient,
      slugOf: (row) => shape.uniqueSlug(row, slugCounts),
      nameOf: (row) => shape.text(row.name),
      build: (row) => shape.productPayload(row, { slugCounts }),
      verify: (row, built, fullTarget, targetId) => quickProducts.productReceipt(writers, { sourceKey: String(row.id), canonical: built.canonical, payload: built.payload, fullTarget, targetId, siteId: env.WIX_SITE_ID, operation: 'quick-pagedata-product' }),
      links: files.product_category_link.map((edge) => ({
        sourceProductId: String(edge.productId), categoryId: categoryIds.get(String(edge.categoryId)),
        edgeId: String(edge.id), categoryName: edge.categoryName ?? String(edge.categoryId),
      })),
      linkEntity: 'product_category_link', linkImported: 'product_category_link',
      // Category membership is its own entity, written by its own client (as quick Magento and
      // quick Shopify do): the product entity finishes first, then the link client is bound.
      linkClient: async () => { capabilities.finishQuickEntity(quickRun, 'product'); linkWix = await clientFor('product_category_link'); return linkWix; },
    });
    if (!dryRun) summary.onSite = quickHandoff.onSiteProducts(rows, (row) => seen('product', row.id) || seen('product_candidate', row.id), (row) => shape.text(row.name));
    if (!linkWix) capabilities.finishQuickEntity(quickRun, 'product');
  } else await clientFor('product_category_link');
  if (linkWix) capabilities.finishQuickEntity(quickRun, 'product_category_link');
  await checkpoint();
  // What the merchant compares with the old store, in the report every quick adapter writes.
  const listing = manifest.listing || {};
  summary.catalogFromListing = {
    candidates: listing.candidates ?? null,
    imported: summary.imported.product || 0,
    keptFromEarlierRun: retainedProducts.length,
    retainedProducts,
    skipped: ((summary.skipped && summary.skipped.product) || []).length,
    posts: { inFeed: listing.postsInFeed || 0, imported: summary.imported.post || 0, ...(listing.feedError ? { feed: listing.feed, feedError: listing.feedError, action: FEED_ACTION } : {}) },
    ...(selection ? { languageSelection: selection } : {}),
    action: selection ? `Compare only the chosen storefront (${selection.chosen}). ${CATALOG_ACTION}` : CATALOG_ACTION,
  };
  summary.status = deriveStatus(summary, manifest);
  Object.assign(summary, await sourceCoverage.quickSummaryCoverage(projectDir));
  quickProducts.attachProductActions(summary); catalogBaseline.quickReport(projectDir, summary);
  if (!dryRun) quickHandoff.stampLastWrite(summary);
  await recovery.writeFinalReport(projectDir, summary, { dryRun });
  await writeJson(path.join(projectDir, 'execution', dryRun ? 'dry-run-completion-report.json' : 'completion-report.json'), summary);
  await quickHandoff.finish(projectDir, summary, { dryRun });
  return summary;
}

// The Blog fallback author this adapter's posts are written under, provisioned by setup. One
// implementation, in the WooCommerce adapter, provisions it for every quick platform that has a blog.
const setupAuthor = (projectDir) => require('../../rp-quick-woocommerce/scripts/quick-mode.js')
  .ensureFallbackAuthor(projectDir, { contract: CONTRACT, contractPath: CONTRACT_PATH, platform: 'pagedata', label: 'store page data' });

async function main() {
  const [command, projectDirArg] = process.argv.slice(2);
  const commands = { preflight, plan, 'setup-author': setupAuthor, extract, import: importData };
  if (!command || !projectDirArg || !commands[command]) throw new Error('Usage: quick-mode.js <preflight|plan|setup-author|extract|import> <projectDir>');
  const result = await commands[command](path.resolve(projectDirArg));
  process.stdout.write(`${JSON.stringify({ ok: true, command, status: result.status || 'completed' })}\n`);
}
if (require.main === module) main().catch(async (error) => { process.stderr.write(`${error.message}\n`); process.exit(await wixAuth.stopExitCode(error, process.argv[3] && path.resolve(process.argv[3]))); });

module.exports = { main, preflight, plan, extract, importData, captureRegional, CONTRACT, TRIAL_PAGES, TRIAL_SHARE, CATALOG_ACTION };
