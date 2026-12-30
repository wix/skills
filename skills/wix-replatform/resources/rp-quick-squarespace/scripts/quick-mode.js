#!/usr/bin/env node
'use strict';

// Public-only, read-only Squarespace quick-mode capture: the store's categories and products, and
// the blog's posts and categories. No credentials, no browser automation, no guessed route.
//
// ⚠️ Squarespace's platform-wide robots.txt disallows `/*?format=json` for every crawler, and that
// is the route this platform is normally read with. This adapter does not use it. Everything below
// comes from the site's own sitemap, its pages and the product model those pages carry -- the same
// bytes a visitor's browser receives. See `lib/read.js`.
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
const squarespace = require('../lib/read.js');
// The quick adapters share one status rule and one Blog fallback author, implemented once.
const { deriveStatus } = require('../../rp-quick-woocommerce/scripts/quick-mode.js');

const ADAPTER_DIR = path.resolve(__dirname, '..');
const CONTRACT_PATH = path.join(ADAPTER_DIR, 'quick-mode.json');
const CONTRACT = require(CONTRACT_PATH);
const ENTITY_IDS = CONTRACT.entities.map((entity) => entity.id);
// How many listed paths a sampling step may open looking for one product item. Enough to step past
// the ordinary pages a store collection carries, few enough that a blocked source is still cheap.
const SAMPLE_LIMIT = 5;
// Childless roots to classify when no store was found, looking for an empty one. A store is never
// guessed by its name -- it can be /shop, /merch or /art -- so they are read in the order the
// sitemap lists them, and a site's distinct top-level paths are few. Only on the refusing path.
const EMPTY_STORE_SCAN = 20;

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
async function sourceOf(projectDir) {
  const env = { ...(await loadEnv(projectDir, 'source.squarespace.env')), ...process.env };
  const value = env.SQUARESPACE_SITE_URL;
  if (!value) throw new Error('SQUARESPACE_SITE_URL is required (config/source.squarespace.env)');
  return publicRead.publicOrigin(value);
}

// --- preflight ----------------------------------------------------------------------------------
// Every route this adapter will use, checked on this site before anything is planned or written. A
// route that is missing, private, malformed or blocked makes the whole preflight `blocked`, with the
// blocker named, and the router stops there -- before the first destination write.
// `readerOptions` is the test seam (an offline fetch and clock); a real run passes nothing.
async function preflight(projectDir, { readerOptions = {} } = {}) {
  const sourceUrl = await sourceOf(projectDir);
  const reader = squarespace.createSquarespaceReader(sourceUrl, readerOptions);
  const checks = [];
  const note = (entity, route, ok, extra = {}) => checks.push({ entity, route, ok, ...extra });
  let collections = [];
  try {
    const discovered = await reader.discover();
    collections = discovered.collections;
    note('sitemap', squarespace.SITEMAP, discovered.paths.length > 0, { paths: discovered.paths.length, status: 200 });
    const stores = collections.filter((entry) => entry.type === 'products');
    const blogs = collections.filter((entry) => entry.type === 'blog');
    // This adapter imports a store (its contract requires Wix Stores). A blog-only site is not a
    // store, so it stops here and keeps the standard path rather than running a store import.
    // A store with nothing in it looks exactly like no store at all to discovery, which skips a root
    // with no pages under it. Saying "this site has no store" about a site whose store is simply
    // empty is the wrong answer to give a merchant, so when no store was found the childless roots
    // are classified -- only on this path, so the ordinary run still reads nothing extra.
    let emptyStore = null;
    if (!stores.length) {
      const childless = [...new Set(discovered.paths.map((entry) => entry.split('/').filter(Boolean)[0]).filter(Boolean))]
        .filter((root) => !discovered.paths.some((entry) => entry.startsWith(`/${root}/`)));
      for (const root of childless.slice(0, EMPTY_STORE_SCAN)) {
        if (squarespace.collectionType(await reader.reader.text(`/${root}`)) === 'products') { emptyStore = `/${root}`; break; }
      }
    }
    note('collections', '/<collection>', stores.length > 0, {
      stores: stores.map((entry) => entry.root), blogs: blogs.map((entry) => entry.root),
      ...(stores.length ? {} : {
        ...(emptyStore ? { emptyStore } : {}),
        message: emptyStore
          ? `the store collection ${emptyStore} on this site has no products`
          : 'the sitemap lists no store collection on this site; quick mode imports a Squarespace store',
      }),
    });
    // One real product page, so a template this adapter cannot read is found now and not at import.
    // The sitemap lists ordinary pages under a store collection beside its product items, so a
    // sample is tried until one is a product item: blocking a readable store because its first
    // listed path happened to be a page is the wrong answer, and it is what happened live.
    const candidates = stores.flatMap((entry) => entry.items);
    let sampled = null; let product = null; let sawItem = false;
    for (const candidate of candidates.slice(0, SAMPLE_LIMIT)) {
      const html = await reader.reader.text(candidate);
      if (squarespace.isNestedPage(html)) continue; // a page the store collection carries, not a product
      sawItem = true; sampled = candidate;
      product = squarespace.productFromContext(html) || squarespace.productFromSiteContext(html) || squarespace.productFromDetails(html);
      if (product) break;
    }
    if (sawItem) {
      note('product', '/<store-collection>/<item>', Boolean(product), { sampled, ...(product ? {} : { message: 'the product page carries none of the three product models this adapter reads' }) });
    } else if (stores.length) {
      note('product', '/<store-collection>/<item>', false, {
        ...(candidates.length ? { sampledPages: Math.min(candidates.length, SAMPLE_LIMIT) } : {}),
        message: candidates.length
          ? 'the store collection lists pages but no product item in the sitemap'
          : 'the store collection lists no product in the sitemap',
      });
    }
    // Every other route extract will use, each answered once on this site: the first category page
    // of each store, and each blog's feed.
    for (const store of stores) {
      const [link] = await reader.categoryLinks(store);
      if (link) { await reader.reader.text(link); note('product_category', '/<store-collection>?category=<name>', true, { sampled: link }); }
    }
    for (const blog of blogs) { await reader.rss(blog); note('post', '/<blog-collection>?format=rss', true, { sampled: `/${blog.root}?format=rss` }); }
    // The route this adapter deliberately does not use, checked rather than assumed.
    note('robots', '/*?format=json', true, { formatJsonDisallowed: await reader.formatJsonIsDisallowed() });
  } catch (error) {
    // A blocked or disallowed source is recorded with its reason and never retried or worked around.
    note(error.code === 'ROBOTS_DISALLOWED' ? 'robots' : 'route', error.url || squarespace.SITEMAP, false, { message: error.message, ...(error.code ? { code: error.code } : {}) });
  }
  const out = {
    schemaVersion: 1, generatedAt: new Date().toISOString(),
    adapter: { id: CONTRACT.id, version: CONTRACT.version, fingerprint: fingerprint(CONTRACT) },
    sourceUrl, status: checks.length && checks.every((check) => check.ok) ? 'passed' : 'blocked', checks,
    // Stated on every run, so nobody has to wonder whether the fast route was missed by accident.
    notes: ['?format=json is disallowed by Squarespace robots.txt for every crawler; this adapter reads the site\'s own pages instead'],
  };
  await writeJson(path.join(projectDir, 'quick-mode', 'preflight.json'), out);
  return out;
}

// --- plan ---------------------------------------------------------------------------------------
// The site states its own language, time zone and currency in the model it hands every page; a value
// it does not state stays unknown and the review says so. Nothing here is inferred from a domain.
async function captureRegional(projectDir, sourceUrl, generatedAt, readerOptions = {}) {
  const reader = publicRead.createReader({ origin: sourceUrl, ...readerOptions });
  let website = null; let currency;
  try {
    const context = squarespace.squarespaceContext(await reader.text('/'));
    website = (context && context.website) || null;
  } catch { /* an unreadable home page is an unknown, never a plan failure */ }
  try {
    const { collections } = await squarespace.createSquarespaceReader(sourceUrl, readerOptions).discover();
    // Not the first listed path: a store collection carries ordinary pages beside its items, and
    // taking the first one made a priced store report no currency -- which stops the whole run,
    // since a currency is never guessed. Sample until a product states its price.
    const candidates = collections.filter((entry) => entry.type === 'products').flatMap((entry) => entry.items);
    for (const candidate of candidates.slice(0, SAMPLE_LIMIT)) {
      const html = await reader.text(candidate);
      if (squarespace.isNestedPage(html)) continue;
      const product = squarespace.productFromContext(html) || squarespace.productFromSiteContext(html) || squarespace.productFromDetails(html);
      // The same price rule the product record uses, so a digital product (its price on the product,
      // no variants) states the currency here too, and a digital-only store is never asked for it.
      currency = product && squarespace.productCurrency(product);
      if (currency) break;
    }
  } catch { /* same */ }
  const evidence = 'Squarespace page model (Static.SQUARESPACE_CONTEXT.website)';
  return sourceRegional.writeSourceRegional(projectDir, sourceRegional.buildSourceRegional({
    adapter: 'quick-squarespace', generatedAt,
    currency: currency ? { value: String(currency).toUpperCase(), evidence: 'product price currency' } : { reason: 'not-exposed', evidence: 'no public product price on this site' },
    timeZone: website && website.timeZone ? { value: website.timeZone, evidence } : { reason: 'not-exposed', evidence },
    primaryLanguage: website && website.language ? { value: String(website.language).slice(0, 2), locale: website.language, evidence } : { reason: 'not-exposed', evidence },
  }));
}

// `readerOptions` is the same test seam as preflight's; a real run passes nothing.
async function plan(projectDir, { readerOptions = {} } = {}) {
  const sourceUrl = await sourceOf(projectDir);
  const preflightResult = await readJson(path.join(projectDir, 'quick-mode', 'preflight.json'));
  if (preflightResult.status !== 'passed') throw new Error('quick mode preflight must pass before planning');
  const stamp = { id: CONTRACT.id, version: CONTRACT.version, fingerprint: fingerprint(CONTRACT) };
  const generatedAt = new Date().toISOString();
  const coverage = await sourceCoverage.writeQuickPlanCoverage(projectDir, CONTRACT, { rawText: await fs.readFile(CONTRACT_PATH, 'utf8'), generatedAt });
  await captureRegional(projectDir, sourceUrl, generatedAt, readerOptions);
  const planResult = {
    schemaVersion: 1, generatedAt, managementImportMode: 'quick', adapter: stamp, sourceUrl,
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
// Reads the whole catalog and blog into the shared source shape. One request per product page and
// one per category, paced by the shared reader; the counts land in the manifest. Categories are read
// first: a category listing longer than the page bound throws, so extract stops before any product
// page is read or any source file is written, and the store takes the standard import.
async function extract(projectDir, { readerOptions = {} } = {}) {
  const sourceUrl = await sourceOf(projectDir);
  const planResult = await readJson(path.join(projectDir, 'quick-mode', 'plan.json'));
  if (planResult.adapter.fingerprint !== fingerprint(CONTRACT)) throw new Error('quick adapter contract changed; re-run preflight and plan');
  const reader = squarespace.createSquarespaceReader(sourceUrl, readerOptions);
  const { collections } = await reader.discover();
  const { categories, membership } = await reader.readCategories(collections);
  // Each product page is saved as it is read, so an extract stopped at a time limit resumes from
  // the next page instead of reading the catalog again. The file goes once the manifest is written.
  const pages = await pageReader.pageCheckpoint(projectDir, { adapterId: CONTRACT.id, sourceUrl, fingerprint: planResult.adapter.fingerprint });
  const { records, notes } = await reader.readProducts(collections, { done: pages.done, onPage: pages.save });
  const byPath = new Map(records.map((record) => [record.sourcePath, record]));
  const categoryIds = new Set(categories.map((category) => category.id));
  const addCategory = (record, id) => { if (categoryIds.has(id) && !record.categories.some((entry) => entry.id === id)) record.categories.push({ id }); };
  for (const row of membership) { const record = byPath.get(row.path); if (record) addCategory(record, row.categoryId); }
  // The names a product model states, as the same `<store>/<name>` ids the category pages give.
  for (const record of records) {
    const root = String(record.sourcePath || '').split('/').filter(Boolean)[0];
    for (const name of record.categoryNames || []) addCategory(record, `${root}/${name}`);
    delete record.categoryNames;
  }
  const { posts, missing } = await reader.readPosts(collections);
  // A blog category exists because a post names it; Squarespace states no description or slug for it.
  const blogCategories = [...new Set(posts.flatMap((post) => post.categoryIds))].map((name) => ({ id: name, name, slug: shape.slug(name) }));
  const files = { product_category: categories, blog_category: blogCategories, post: posts, product: records };
  const entities = {};
  for (const entity of CONTRACT.entities) {
    const rows = files[entity.id] || [];
    const file = path.join(projectDir, 'data', 'source-extract', `${entity.id}.ndjson`);
    await writeNdjson(file, rows);
    entities[entity.id] = { file: path.relative(projectDir, file), route: entity.route, recordCount: rows.length };
  }
  // What was set aside, with its address: the import reports these as skipped and the run is partial.
  // A path the sitemap lists under a store collection that is an ordinary page rather than a product
  // item is recorded too -- pages are excluded from a quick import -- but it is not a product we
  // failed to read, so it never makes the run partial.
  const unreadable = notes.filter((note) => note.kind !== 'page');
  const nestedPages = notes.filter((note) => note.kind === 'page');
  const skipped = { ...(unreadable.length ? { product_page: unreadable } : {}), ...(missing.length ? { post: missing } : {}) };
  const manifest = {
    schemaVersion: 1, generatedAt: new Date().toISOString(), managementImportMode: 'quick',
    adapter: planResult.adapter, sourceUrl, entities,
    ...(nestedPages.length ? { nestedPages } : {}),
    collections: collections.map((entry) => ({ root: entry.root, type: entry.type, items: entry.items.length })),
    ...(Object.keys(skipped).length ? { skipped } : {}),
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
  const summary = { schemaVersion: 1, generatedAt: new Date().toISOString(), managementImportMode: 'quick', adapter: planResult.adapter, dryRun, imported: {}, recovered: 0, recoveryCounts: {}, excluded: CONTRACT.excluded, regionalRefused };
  // What extract set aside (an unreadable product page, a post the blog feed no longer carries) is
  // reported as skipped with its address, so the closing review counts it and the run is `partial`.
  pageReader.reportSkipped(summary, manifest);
  if (!dryRun) await importProgress.writeQuickImportStartedMarker(projectDir, planResult.adapter);
  // Samples Wix seeded after setup are deleted under setup's own operation before any category is
  // matched, exactly as the WooCommerce and Shopify adapters do.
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
  wix = await clientFor('blog_category');
  if (wix) {
    const existing = new Map(((await wix.send(writers.buildQueryBlogCategoriesRequest())).categories || []).map((item) => [shape.slug(item.slug), item]));
    for (const row of await readLines(path.join(sourceDir, 'blog_category.ndjson'))) {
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
    const memberId = env.WIX_BLOG_FALLBACK_MEMBER_ID;
    if (!memberId) throw new Error('setup must provision WIX_BLOG_FALLBACK_MEMBER_ID before importing blog posts');
    const readOrNull = async (url) => { try { return (await wix.send(writers.buildBlogBuildReadRequest(url))) || {}; } catch (error) { if (error && error.status === 404) return null; throw error; } };
    let posts = 0;
    for (const row of await readLines(path.join(sourceDir, 'post.ndjson'))) {
      if (seen('post', row.id)) { posts += 1; continue; }
      const { input, html, recoveries } = shape.postInput(row, { categoryIds: blogCategoryIds, tagIds: new Map(), memberId });
      // The draft is saved as soon as it exists, so a run that stops before the publish never makes
      // the post again: the next run publishes that draft, or only records it when it is already
      // live (the same resume as the WooCommerce adapter). A draft that is gone is made again.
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
  wix = await clientFor('product');
  if (wix) {
    const rows = await readLines(path.join(sourceDir, 'product.ndjson'));
    const slugCounts = shape.countSlugs(rows);
    // Product tags are not created by quick mode (the contract excludes them): the names a template
    // states are saved for the deferred-tags step and the standard import, as quick Shopify's are.
    const saved = await deferredTags.saveDeferredProductTags(projectDir, { adapter: planResult.adapter, dryRun, products: rows.map((row) => ({ sourceId: row.id, tags: (row.tags || []).map((tag) => shape.text(tag.name)) })) });
    summary.deferred = { ...(summary.deferred || {}), product_tag: saved };
    await quickProducts.importQuickProducts({
      wix, writers, projectDir, siteId: env.WIX_SITE_ID, dryRun, adapter: planResult.adapter,
      crosswalk, remember, seen, checkpoint, rows, summary,
      sweepClient,
      slugOf: (row) => shape.uniqueSlug(row, slugCounts),
      nameOf: (row) => shape.text(row.name),
      build: (row) => shape.productPayload(row, { slugCounts }),
      verify: (row, built, fullTarget, targetId) => quickProducts.productReceipt(writers, { sourceKey: String(row.id), canonical: built.canonical, payload: built.payload, fullTarget, targetId, siteId: env.WIX_SITE_ID, operation: 'quick-squarespace-product' }),
      links: rows.flatMap((row) => (row.categories || []).map((category) => ({ sourceProductId: String(row.id), categoryId: categoryIds.get(String(category.id)), edgeId: `${category.id}:${row.id}`, categoryName: category.name ?? String(category.id) }))),
      linkEntity: 'product_category_link',
    });
    if (!dryRun) summary.onSite = quickHandoff.onSiteProducts(rows, (row) => seen('product', row.id) || seen('product_candidate', row.id), (row) => shape.text(row.name));
    capabilities.finishQuickEntity(quickRun, 'product');
  }
  await checkpoint();
  // The same status rule the WooCommerce adapter applies: complete, partial, no-data or simulated.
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
  .ensureFallbackAuthor(projectDir, { contract: CONTRACT, contractPath: CONTRACT_PATH, platform: 'squarespace', label: 'Squarespace' });

async function main() {
  const [command, projectDirArg] = process.argv.slice(2);
  const commands = { preflight, plan, 'setup-author': setupAuthor, extract, import: importData };
  if (!command || !projectDirArg || !commands[command]) throw new Error('Usage: quick-mode.js <preflight|plan|setup-author|extract|import> <projectDir>');
  const result = await commands[command](path.resolve(projectDirArg));
  process.stdout.write(`${JSON.stringify({ ok: true, command, status: result.status || 'completed' })}\n`);
}
if (require.main === module) main().catch(async (error) => { process.stderr.write(`${error.message}\n`); process.exit(await wixAuth.stopExitCode(error, process.argv[3] && path.resolve(process.argv[3]))); });

module.exports = { main, preflight, plan, extract, importData, captureRegional, CONTRACT };
