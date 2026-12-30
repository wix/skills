'use strict';

// Quick mode does not create product tags on Wix:
// on a standard Wix store tags are a dashboard tool, not shown on the storefront, and creating them one
// request at a time cost minutes. The source tags are read as usual and saved here, per product, so a
// later standard (private) import can add them without reading the source again.

const fs = require('node:fs/promises');
const path = require('node:path');

const DEFERRED_TAGS_FILE = 'quick-mode/deferred-product-tags.json';
// A dry run writes its own copy and never touches the tags a live run saved.
const DRY_RUN_DEFERRED_TAGS_FILE = 'execution/dry-run-deferred-product-tags.json';

// products: [{ sourceId, tags: [name, ...] }] in source order. Names are kept as the source spells
// them; one name per product once (case ignored), empty names dropped.
function deferredProductTags(products) {
  const names = new Map();
  const rows = [];
  for (const product of products || []) {
    const own = new Map();
    for (const raw of product.tags || []) {
      const name = String(raw == null ? '' : raw).trim();
      const key = name.toLowerCase();
      if (!key || own.has(key)) continue;
      own.set(key, name);
      if (!names.has(key)) names.set(key, name);
    }
    if (own.size) rows.push({ sourceId: String(product.sourceId), tags: [...own.values()] });
  }
  return { tags: [...names.values()], products: rows };
}

async function saveDeferredProductTags(projectDir, { adapter, products, dryRun = false }) {
  const { tags, products: rows } = deferredProductTags(products);
  const relative = dryRun ? DRY_RUN_DEFERRED_TAGS_FILE : DEFERRED_TAGS_FILE;
  const file = path.join(projectDir, relative);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const body = { schemaVersion: 1, generatedAt: new Date().toISOString(), adapter: adapter || null, reason: 'quick_mode_defers_product_tags', next: 'a standard import adds these tags to the products', tags, products: rows };
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(body, null, 2)}\n`);
  await fs.rename(tmp, file);
  return { count: tags.length, products: rows.length, file: relative };
}

// On a standard continuation, the quick follow-up `apply-deferred-product-tags`
// adds the saved tags. It runs after the standard import tasks, so a tag the standard import already
// made is reused, never made twice. Each saved tag name is reused when the site has it (case
// ignored) or created once; each quick product (by the quick crosswalk) gets its saved tags added to
// the public tags it already has, with one update, and a product that already has them is left as
// it is (a rerun sends nothing). When Wix answers that the site holds no more tags, the tags not yet
// on the site are left out and recorded; the products keep the tags that exist.
const APPLIED_FILE = 'quick-mode/deferred-product-tags-applied.json';
const TAG_WORKERS = 8;
const BULK_UPDATE_SIZE = 100;
const tagLimit = error => error && (error.applicationErrorCode === 'TAGS_REACHED_LIMIT' || /TAGS_REACHED_LIMIT/.test(String(error.message || '')));
async function readJsonIfPresent(file) { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } }
async function writeAtomic(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`);
  await fs.rename(tmp, file);
}
// `wix` is a client bound to the quick setup operation `apply-deferred-product-tags`; `crosswalk`
// is the quick crosswalk (`{ product: { <source id>: <Wix id> } }`). Returns the summary it saves.
async function applyDeferredProductTags({ projectDir, wix, writers, crosswalk, isInterruption = () => false, recordLimit = async () => {} }) {
  const saved = await readJsonIfPresent(path.join(projectDir, DEFERRED_TAGS_FILE));
  if (!saved) return { status: 'nothing_saved', file: null };
  const productIds = (crosswalk && crosswalk.product) || {};
  const rows = (saved.products || []).map((row) => ({ ...row, targetId: productIds[String(row.sourceId)] || null }));
  const wanted = new Map();
  for (const row of rows) if (row.targetId) for (const name of row.tags) { const key = name.toLowerCase(); if (!wanted.has(key)) wanted.set(key, name); }
  const started = Date.now(), times = {};
  const ids = new Map();
  for (const tag of await writers.listDeferredTagTargets(wix)) if (tag && tag.id && typeof tag.name === 'string' && !ids.has(tag.name.trim().toLowerCase())) ids.set(tag.name.trim().toLowerCase(), tag.id);
  const created = [], reused = [], leftOut = [];
  const missing = [];
  for (const [key, name] of wanted) if (ids.has(key)) reused.push(name); else missing.push([key, name]);
  // Tags are created eight at a time (they share no tree, unlike store categories). Once Wix says the
  // site holds no more, no new create starts; the ones in flight finish.
  let full = false, cursor = 0, failure = null;
  const createNext = async () => {
    while (!full && !failure && cursor < missing.length) {
      const [key, name] = missing[cursor++];
      try { const tag = await writers.createDeferredProductTag(wix, name); ids.set(key, tag.id); }
      catch (error) { if (isInterruption(error) || !tagLimit(error)) { failure = failure || error; return; } full = true; }
    }
  };
  const tagsStarted = Date.now();
  await Promise.all(Array.from({ length: Math.min(TAG_WORKERS, Math.max(1, missing.length)) }, createNext));
  times.tags = { seconds: (Date.now() - tagsStarted) / 1000 };
  if (failure) throw failure;
  for (const [key, name] of missing) (ids.has(key) ? created : leftOut).push(name);
  if (leftOut.length) await recordLimit(leftOut);
  // Each quick product is read (eight at a time), and the ones missing a saved tag are updated with
  // the bulk update, up to 100 per request. A product whose revision moved meanwhile is read again
  // and sent once more.
  const outcomes = new Array(rows.length);
  const pending = [];
  const productsStarted = Date.now();
  const readAll = async (indexes) => {
    let next = 0;
    const read = async () => {
      while (next < indexes.length) {
        const index = indexes[next++], row = rows[index];
        const add = row.tags.map((name) => ids.get(name.toLowerCase())).filter(Boolean);
        try {
          const product = await writers.getStoresProduct(wix, row.targetId);
          const have = (product && product.tags && product.tags.publicTags && product.tags.publicTags.tagIds) || [];
          const merged = [...new Set([...have, ...add])];
          if (merged.length === have.length) outcomes[index] = { sourceId: row.sourceId, targetId: row.targetId, status: 'already_tagged', tags: add.length };
          else pending.push({ index, productId: row.targetId, revision: product.revision, tagIds: merged, tags: add.length });
        } catch (error) {
          if (isInterruption(error)) throw error;
          outcomes[index] = { sourceId: row.sourceId, targetId: row.targetId, status: error.status === 404 ? 'product_not_on_site' : 'failed', error: String(error.message || error).slice(0, 300) };
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(TAG_WORKERS, Math.max(1, indexes.length)) }, read));
  };
  const write = async (allowRetry) => {
    // One item per Wix product: two source rows on one product (a shared crosswalk id) send the union.
    const byProduct = new Map();
    for (const item of pending.splice(0)) {
      const seen = byProduct.get(item.productId);
      if (seen) { seen.indexes.push(item.index); seen.tagIds = [...new Set([...seen.tagIds, ...item.tagIds])]; seen.tags.push(item.tags); }
      else byProduct.set(item.productId, { productId: item.productId, revision: item.revision, tagIds: item.tagIds, indexes: [item.index], tags: [item.tags] });
    }
    const batch = [...byProduct.values()], stale = [];
    for (let start = 0; start < batch.length; start += BULK_UPDATE_SIZE) {
      const group = batch.slice(start, start + BULK_UPDATE_SIZE);
      let results;
      try { results = await writers.setDeferredProductTagsBulk(wix, group); }
      catch (error) { if (isInterruption(error)) throw error; results = group.map((item) => ({ productId: item.productId, success: false, errorCode: error.code || 'REQUEST_FAILED', message: error.message })); }
      results.forEach((result, i) => {
        const item = group[i];
        item.indexes.forEach((index, n) => {
          const row = rows[index];
          if (result.success) outcomes[index] = { sourceId: row.sourceId, targetId: row.targetId, status: 'tagged', tags: item.tags[n] };
          else if (allowRetry && result.errorCode === 'INVALID_REVISION') stale.push(index);
          else outcomes[index] = { sourceId: row.sourceId, targetId: row.targetId, status: 'failed', error: String(result.message || result.errorCode || 'update refused').slice(0, 300) };
        });
      });
    }
    return stale;
  };
  for (let index = 0; index < rows.length; index++) if (!rows[index].targetId) outcomes[index] = { sourceId: rows[index].sourceId, status: 'product_not_in_quick_crosswalk' };
  await readAll(rows.map((row, index) => (row.targetId ? index : -1)).filter((index) => index >= 0));
  const stale = await write(true);
  if (stale.length) { await readAll(stale); await write(false); }
  times.products = { seconds: (Date.now() - productsStarted) / 1000 };
  times.total = { seconds: (Date.now() - started) / 1000 };
  const count = (status) => outcomes.filter((row) => row.status === status).length;
  const summary = { schemaVersion: 1, appliedAt: new Date().toISOString(), source: DEFERRED_TAGS_FILE,
    status: count('failed') ? 'incomplete' : 'applied',
    tags: { created: created.length, reused: reused.length, leftOutForSiteLimit: leftOut },
    products: { tagged: count('tagged'), alreadyTagged: count('already_tagged'), failed: count('failed'), notOnSite: count('product_not_on_site'), notInQuickCrosswalk: count('product_not_in_quick_crosswalk') },
    times, rows: outcomes };
  await writeAtomic(path.join(projectDir, APPLIED_FILE), summary);
  return { ...summary, file: APPLIED_FILE };
}

module.exports = { DEFERRED_TAGS_FILE, DRY_RUN_DEFERRED_TAGS_FILE, APPLIED_FILE, deferredProductTags, saveDeferredProductTags, applyDeferredProductTags };
