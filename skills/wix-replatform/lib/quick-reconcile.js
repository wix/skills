'use strict';

// Presence/count verification for quick runs. Values never enter the attestation or log.
const sourcePlatforms = require('../source-platforms');
const fs = require('node:fs/promises');
const path = require('node:path');
const { readEnvFile } = require('./config-env.js');
const { inParallel } = require('../resources/rp-quick-runtime/lib/quick-parallel.js');
const { appIdForStep } = require('../resources/rp-execute-setup/scripts/execute-setup.js');
const writers = require('../resources/rp-target-wix/lib/wix-writers.js');
const quickPlatforms = require('./quick-platforms.js');
const read = async (dir, rel) => JSON.parse(await fs.readFile(path.join(dir, rel), 'utf8'));
async function optional(dir, rel) {
  try { return await read(dir, rel); } catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
}
async function lines(dir, rel) {
  return (await fs.readFile(path.join(dir, rel), 'utf8')).split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
}
function mismatch(entity, reason) { throw new Error(`quick reconcile ${entity}: ${reason}`); }

// One read per target id, eight in flight at most; ten seconds per HTTP attempt, no model work.
async function liveReader(projectDir) {
  const env = await readEnvFile(path.join(projectDir, 'config/wix.env'));
  if (!env.WIX_SITE_ID) throw new Error('WIX_SITE_ID is required for quick reconciliation');
  const wix = writers.createWixClient({ siteId: env.WIX_SITE_ID,
    ...(process.env.WIX_AUTH_TOKEN ? { authToken: process.env.WIX_AUTH_TOKEN }
      : { tokenSource: require('./wix-auth.js').createWixTokenSource({ projectDir, siteId: env.WIX_SITE_ID }) }),
  });
  return (kind, id) => wix.send(writers.buildQuickReconcileReadRequest(kind, id));
}

// The empty store still needs a real destination, with every planned app setup proved installed.
async function checkEmptySite(projectDir, readTarget) {
  const env = await readEnvFile(path.join(projectDir, 'config/wix.env'));
  const destination = await optional(projectDir, 'orchestration/destination.json');
  const blocked = (item, step) => ({ ok: false, blocked: true, message: `${item} is missing or unverified; re-run ${step}` });
  if (!env.WIX_SITE_ID || destination.metaSiteId !== env.WIX_SITE_ID || !['created', 'verified'].includes(destination.status)) {
    return blocked(`site ${env.WIX_SITE_ID || '(no site id)'}`, 'the destination step');
  }
  try {
    const site = await readTarget('site');
    if (!site?.properties) return blocked(`site ${env.WIX_SITE_ID}`, 'the destination step');
  } catch { return blocked(`site ${env.WIX_SITE_ID}`, 'the destination step'); }
  const plan = await optional(projectDir, 'setup/setup-plan.json');
  const verification = await optional(projectDir, 'setup/setup-verification.json');
  if (!Array.isArray(plan.steps)) return blocked('setup plan', 'the setup-plan step');
  if (!Array.isArray(verification.requirements)) return blocked('setup verification', 'setup');
  for (const step of plan.steps) {
    const app = appIdForStep(step);
    if (!app) continue;
    const observed = verification.requirements?.find(row => row.id === step.id)?.verification?.observed;
    if (observed?.installed !== true || observed.appDefId !== app) return blocked(`app ${app}`, `setup step ${step.id}`);
    try {
      const apps = await readTarget('apps');
      if (!apps?.appInstances?.some(row => row.appDefId === app && row.enabled !== false)) return blocked(`app ${app}`, `setup step ${step.id}`);
    } catch { return blocked(`app ${app}`, `setup step ${step.id}`); }
  }
  return { ok: true };
}

// A retained product needs a live read but does not count as a new import.
async function checkPageProducts(dir, manifest, listing, mappings, found) {
  const products = await lines(dir, manifest.entities.product.file || 'data/source-extract/product.ndjson');
  const skipped = manifest.skipped?.product ?? [];
  const valid = id => typeof id === 'string' && id.trim().length > 0;
  if (products.length !== found || !Array.isArray(skipped) || listing?.keptFromEarlierRun !== skipped.length) {
    mismatch('product', 'extract or retained count differs');
  }
  const sources = [...products.map(row => row?.id), ...skipped.map(row => row?.sourceId)];
  if (new Set(sources).size !== sources.length || Object.keys(mappings).length !== sources.length ||
      sources.some(id => !valid(id) || !Object.hasOwn(mappings, id) || !valid(mappings[id]))) {
    mismatch('product', 'saved mappings differ from source');
  }
  // Older reports recorded only the count. Reconstruct from the manifest, never surplus keys.
  const pairs = listing.retainedProducts === undefined
    ? skipped.map(({ sourceId }) => ({ sourceId, targetId: mappings[sourceId] }))
    : listing.retainedProducts;
  if (!Array.isArray(pairs) || pairs.length !== skipped.length) mismatch('product', 'retained count differs');
  const pending = new Set(skipped.map(row => row.sourceId));
  for (const pair of pairs) {
    if (!pending.delete(pair?.sourceId) || mappings[pair.sourceId] !== pair.targetId) {
      mismatch('product', 'retained product evidence differs');
    }
  }
  return skipped.length;
}

async function reconcile(projectDir, { readTarget, emptySiteCheck = false } = {}) {
  readTarget ||= await liveReader(projectDir);
  if (emptySiteCheck) return checkEmptySite(projectDir, readTarget);
  const [plan, report, manifest] = await Promise.all(['quick-mode/plan.json', 'execution/completion-report.json', 'data/source-extract/manifest.json'].map(rel => read(projectDir, rel)));
  if (report.managementImportMode !== 'quick' || !['complete', 'no-data'].includes(report.status)) mismatch('report', 'not a clean quick import');
  const platform = plan.adapter?.id;
  // Every quick adapter that exists, with the crosswalk its own contract declares. This used to be
  // a hand-kept list and a two-way guess, and Squarespace shipped without being in either: a real
  // run would have reconciled as "unsupported adapter" at finalization.
  const adapter = quickPlatforms.byAdapterId(platform);
  if (!adapter) mismatch('plan', 'unsupported adapter');
  const crosswalk = await optional(projectDir, adapter.crosswalk);
  const rows = [];
  for (const { id } of plan.entities) {
    const found = manifest.entities?.[id]?.recordCount;
    if (!Number.isInteger(found) || found < 0) mismatch(id, 'source count unavailable');
    const deferred = report.deferred?.[id];
    if (deferred) {
      if (id !== 'product_tag' || typeof deferred.file !== 'string' || path.isAbsolute(deferred.file)
        || path.relative(projectDir, path.resolve(projectDir, deferred.file)).startsWith('..')) mismatch(id, 'invalid saved file');
      const saved = await read(projectDir, deferred.file);
      if (!Array.isArray(saved.tags) || saved.tags.length !== deferred.count || saved.tags.some(tag => typeof tag !== 'string' || !tag.trim())) mismatch(id, 'saved tag count differs');
      rows.push({ entity: id, imported: 0, skipped: 0 });
      continue;
    }
    // Membership edges are their own entity on some adapters (category links on quick Magento, Duda and
    // page data): each source edge must have its confirmed link, keyed as the writer keys it.
    if (id === 'collection_product' || id === 'product_category_link') {
      const edges = await lines(projectDir, manifest.entities[id].file || `data/source-extract/${id}.ndjson`);
      const keyOf = edge => id === 'collection_product' ? `${edge.collectionId}:${edge.productId}` : String(edge.id ?? `${edge.categoryId}:${edge.productId}`);
      const confirmed = edges.filter(edge => crosswalk[id]?.[keyOf(edge)]).length;
      if (edges.length !== found || confirmed !== found) mismatch(id, 'confirmed links differ from source edges');
      rows.push({ entity: id, imported: confirmed, skipped: found - confirmed });
      continue;
    }
    const mappings = crosswalk[id] || {};
    const retained = platform === 'quick-pagedata' && id === 'product'
      ? await checkPageProducts(projectDir, manifest, report.catalogFromListing, mappings, found) : 0;
    const ids = Object.values(mappings);
    // A browser-read store has no source ids of its own: equal counts prove nothing unless each product read has its own saved match.
    if (id === 'product' && sourcePlatforms.platforms.find(row => row.id === adapter.contract.platform)?.rendered) {
      const sources = await lines(projectDir, manifest.entities.product.file || 'data/source-extract/product.ndjson');
      if (sources.length !== found || new Set(sources.map(row => String(row.id))).size !== found || sources.some(row => !Object.hasOwn(mappings, String(row.id)))) mismatch(id, 'saved mappings differ from source');
    }
    if (ids.length !== found + retained || new Set(ids).size !== ids.length) mismatch(id, 'crosswalk count differs from source');
    const fields = { product: 'product', collection: 'category', product_category: 'category', blog_category: 'category', blog_tag: 'tag', post: 'post' };
    if (!fields[id]) mismatch(id, 'unsupported record kind');
    const outcomes = await inParallel(ids, async targetId => {
      const response = await readTarget(id, targetId);
      return response?.[fields[id]]?.id === targetId;
    }, { workers: 8, stopOnError: true });
    if (outcomes.some(outcome => !outcome?.value) || outcomes.filter(Boolean).length !== ids.length) mismatch(id, 'live target missing or unreadable');
    rows.push({ entity: id, imported: found, skipped: 0, ...(retained ? { keptFromEarlierRun: retained } : {}) });
  }
  // Where a product carries its own categories, the links are written within the product import and
  // never appear in the plan's independent coverage list, so they are reconciled here. That is a
  // property of the contract (a product entity that depends on product_category), not of the
  // adapter's name: Squarespace writes the same links and was missed by the name this replaced.
  const productEntity = adapter.contract.entities.find((entity) => entity.id === 'product');
  if ((productEntity?.dependsOn || []).includes('product_category')) {
    const productCount = manifest.entities?.product?.recordCount;
    const products = productCount ? await lines(projectDir, manifest.entities.product.file || 'data/source-extract/product.ndjson') : [];
    const edges = products.flatMap(product => (product.categories || []).map(category => `${category.id}:${product.id}`));
    if (products.length !== productCount || edges.some(edge => !crosswalk.product_category_link?.[edge])) mismatch('product_category_link', 'confirmed links differ from source edges');
  }
  return { ok: true, entities: rows };
}
module.exports = { reconcile, checkEmptySite, liveReader };
