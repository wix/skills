'use strict';

const { AsyncLocalStorage } = require('node:async_hooks');

// The quick-mode product writer every quick adapter uses. The adapter reads its source and turns
// each source row into a Wix product payload; this module does everything from the catalog read to
// the summary: identity rules, batched creates with inline stock that return the created products
// (the returned product is the read-back, so no created product is read again), refused batches
// resent without the products Wix names, stock sent with each create and not read back, category
// links eight calls at a time, atomic per-batch checkpoints and the timing file. Images are the
// exception: Wix attaches them after it answers, so the store is looked at once more for products
// that ended with none (`restoreLostImages`).
//
// One call per run:
//   importQuickProducts({ wix, writers, projectDir, siteId, dryRun, adapter,
//     crosswalk, remember, seen, checkpoint, rows, slugOf, build, verify, stockKeys,
//     links, linkEntity, linkImported, linkClient, summary })
// - `slugOf(row)` the Wix slug the row lands on (throws for a row with no usable slug).
// - `nameOf(row)` (optional) the product name, matched against products already on the store.
// - `build(row)` -> { payload, canonical, recoveries, name }; throws to skip the row with its message.
//   `canonical` is the variant view stock and read-back use ({ slug, variants: [{ choices, inStock }] }).
// - `verify(row, built, fullTarget, targetId)` -> { receipt } (see `productReceipt`).
// - `stockKeys(row)` the source variant ids a row's stock gaps are reported under (default [null]).
// - `links` [{ sourceProductId, categoryId, edgeId }]; confirmed links are remembered under `linkEntity`
//   and refused ones listed under `summary.skipped[linkEntity]`. `linkImported` names the
//   `summary.imported` key for the link count (optional). `linkClient()` returns the client links are
//   sent with (default: `wix`; then each product's links go out as soon as its read-back confirms it)
//   and is called once, after stock.
const path = require('node:path');
const wixAuth = require('../../../lib/wix-auth');
const catalogBaseline = require('../../../lib/catalog-baseline');
const verificationState = require('../../../lib/write-verification-state');
const verification = require('../../rp-target-wix/lib/write-verification');
const inventory = require('../../rp-target-wix/lib/stores-inventory');
const productBatch = require('../../rp-target-wix/lib/product-batch');
const { resolveInventoryRows } = require('../../rp-target-wix/lib/variant-correlation');
const recovery = require('./limit-recovery');

// Read-backs and links may overlap; this caps all their requests in flight together.
const IN_FLIGHT_MAX = 12;
const TIMES_FILE = 'quick-mode/product-times.json';
const DRY_RUN_TIMES_FILE = 'execution/dry-run-product-times.json';
const PHASES = ['catalog', 'create', 'readBack', 'links', 'stock', 'images'];
// The fields the create returns the products with: the same as the verification read.
const RETURN_FIELDS = ['MEDIA_ITEMS_INFO', 'PLAIN_DESCRIPTION'];
// The stock of a with-inventory create comes back apart from the products, in `inventoryResults`.
// Returns null when Wix reports no stock failure, else { all, productIds, reason }: a failed result
// that names its product marks only that product; a failure that names none (a result without an
// item, undetailed failures, or a request-level error) marks every product the request created.
// A missing `inventoryResults` (no answer about stock) is not read as a failure.
function stockFailures(inventoryResults) {
  if (!inventoryResults || typeof inventoryResults !== 'object') return null;
  const meta = inventoryResults.bulkActionMetadata || {};
  const failed = (inventoryResults.results || []).filter((result) => result && result.itemMetadata && result.itemMetadata.success === false);
  const totalFailures = Number(meta.totalFailures) || 0, undetailed = Number(meta.undetailedFailures) || 0;
  const error = inventoryResults.error || null;
  if (!failed.length && !error && !totalFailures && !undetailed) return null;
  const named = failed.map((result) => result.item && result.item.productId).filter(Boolean);
  const all = Boolean(error) || undetailed > 0 || named.length < failed.length || totalFailures > failed.length;
  const first = failed.find((result) => result.itemMetadata.error)?.itemMetadata.error || error || {};
  const reason = `Wix did not confirm this product's stock: ${String(first.description || first.message || first.code || 'stock create failed').slice(0, 200)}`;
  return { all, productIds: new Set(named), reason };
}

// Which products of a refused request Wix named, as indexes into `batch` (product-batch.js, shared
// with the standard product import); null when the refusal names none.
function namedInRefusal(error, batch) { return productBatch.namedInRefusal(error, batch.map((item) => item.built.payload)); }

// When every product of a request fails because two of them have choice names that differ only by
// letter case, Wix names the choice ("Choice name queen is not unique"). Returns the names (lower
// case), or null when the failures are anything else.
function clashingChoiceNames(failures) {
  const names = new Set();
  for (const { outcome } of failures) {
    const match = /Choice name (.+?) is not unique/i.exec(String(outcome.errorMessage || ''));
    if (!match) return null;
    names.add(match[1].trim().toLowerCase());
  }
  return names.size ? names : null;
}
const usesChoiceName = (item, names) => ((item.built.payload.variantsInfo && item.built.payload.variantsInfo.variants) || [])
  .some((variant) => (variant.choices || []).some((c) => names.has(String((c.optionChoiceNames || {}).choiceName || '').trim().toLowerCase())));
const REFUSED_LINK = 'category_link_refused';
// Crosswalk entity: source product -> the Wix product whose create Wix answered with a stock failure.
// Kept until the product is created again; a rerun lists that product's stock as a gap again.
const STOCK_GAP = 'product_stock_gap';
const EARLIER_STOCK_GAP = "Wix did not confirm this product's stock when an earlier run created it; quick mode does not send it again";

// Counts every request a client sends. The client object is kept (its identity carries its write
// capability and response evidence); only its send is wrapped, once.
const counters = new WeakMap();
function requestCounter(wix) {
  if (!wix) return () => 0;
  if (!counters.has(wix)) {
    const state = { count: 0 };
    const inner = wix.send;
    wix.send = async function send(request) { state.count += 1; return inner.call(wix, request); };
    counters.set(wix, state);
  }
  const state = counters.get(wix);
  return () => state.count;
}

// The receipt both adapters check a read-back against: every product field sent (as normalized for
// the create), the slug marker, and each variant's sent fields on the variant it correlates with.
// Stock is not compared here: the run's stock check confirms it.
function productReceipt(writers, { sourceKey, canonical, payload, fullTarget, targetId, siteId, operation }) {
  const correspondence = resolveInventoryRows(canonical, fullTarget);
  const expected = { ...writers.buildCreateStoresProductRequest(payload).body.product };
  delete expected.options; delete expected.variantsInfo;
  // A field the create drops when empty (no media, no description) is not sent, so it is not compared.
  for (const key of Object.keys(expected)) if (expected[key] === undefined) delete expected[key];
  // Quick mode sends no tags (they are saved for the standard import), so tags are not compared: a
  // product an earlier quick run made with its tags still matches.
  const sentTagIds = (group) => (expected.tags && expected.tags[group] && expected.tags[group].tagIds) || [];
  if (expected.tags && !sentTagIds('publicTags').length && !sentTagIds('privateTags').length) delete expected.tags;
  const variants = correspondence.map((entry, index) => {
    const fields = { ...payload.variantsInfo.variants[index] };
    delete fields.choices; delete fields.inventoryItem;
    return { variantId: entry.variantId, expected: fields };
  });
  const receipt = verification.receipt({ siteId, sourceKey, kind: 'product', expected, actual: fullTarget, targetId, marker: { path: 'slug', value: payload.slug }, variants, operation });
  return { receipt, correspondence };
}
const failedFieldsOf = (receipt) => [...new Set((receipt.checks || []).filter((check) => !check.matches).map((check) => check.path))];

// Samples Wix seeds after setup recorded the catalog (catalog-baseline sweepLateSeeded): found and
// deleted before the category step, before the product catalog read and after the product writes.
// An item a record already names is never a sample. A sweep that cannot read the catalog stops the
// run: matching by slug without it could take a sample for this import's own record.
const SWEEP_UNREADABLE = 'CATALOG_SWEEP_UNREADABLE';
function crosswalkIds(crosswalk) {
  return new Set(Object.values(crosswalk || {}).flatMap((entries) => (entries && typeof entries === 'object' ? Object.values(entries) : [])).filter((id) => typeof id === 'string'));
}
async function sweepLateSamples({ projectDir, wix, writers, crosswalk, summary }) {
  let rows;
  try { rows = await catalogBaseline.sweepLateSeeded(projectDir, wix, writers, { ownIds: crosswalkIds(crosswalk) }); }
  catch (error) {
    if (wixAuth.isRunInterruption(error)) throw error;
    throw Object.assign(new Error(`${SWEEP_UNREADABLE}: the store catalog could not be read to find samples Wix added after setup (${String(error.message || error).slice(0, 200)})`), {
      code: SWEEP_UNREADABLE, blockerCode: SWEEP_UNREADABLE, recommendedAction: 'Re-run the quick import; it reads the catalog again before it matches anything.' });
  }
  if (rows.length && summary) summary.lateSeededFound = (summary.lateSeededFound || 0) + rows.length;
  return rows;
}

// Wix answers a create before it fetches the images, and can then drop a product's whole gallery
// without an error. Reads the store's galleries once Wix is done with them (up to IMAGE_WAIT_MS),
// sends the images again for the products of this run that have none, and returns the ones still
// without images, with any product whose images Wix is still fetching or that could not be found.
// A product with any image is never written to. New repairs stop starting after
// IMAGE_REPAIR_MS, so a large store cannot hold the run; what is left is returned, not hidden.
const IMAGE_WAIT_MS = 60000, IMAGE_POLL_MS = 10000, IMAGE_REPAIR_MS = 300000;
const sentImages = (item) => { const media = item.built.payload.media || {}; return (media.itemsInfo && media.itemsInfo.items) || media.items || []; };
async function restoreLostImages({ wix, writers, items, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  const wanted = items.filter((item) => sentImages(item).length);
  if (!wanted.length) return [];
  let galleries;
  const queued = (media) => !writers.storesProductMediaItemLanded(media);
  for (let waited = 0; ; waited += IMAGE_POLL_MS) {
    const products = await writers.queryAllStoresProducts(wix, { fields: ['MEDIA_ITEMS_INFO'] });
    galleries = new Map(products.map((product) => [product.id, (product.media && product.media.itemsInfo && product.media.itemsInfo.items) || []]));
    const fetching = wanted.some((item) => (galleries.get(item.targetId) || []).some(queued));
    if (!fetching || waited >= IMAGE_WAIT_MS) break;
    await sleep(IMAGE_POLL_MS);
  }
  const empty = wanted.filter((item) => galleries.has(item.targetId) && !galleries.get(item.targetId).length);
  const limit = productBatch.createLimiter(productBatch.READ_WORKERS), deadline = Date.now() + IMAGE_REPAIR_MS;
  const lost = [];
  const report = (item) => lost.push({ sourceId: item.sourceId, targetId: item.targetId, name: item.built.name ?? item.built.payload.name ?? null, images: sentImages(item).length });
  for (const item of wanted) { const gallery = galleries.get(item.targetId); if (!gallery || (gallery.length && gallery.every(queued))) report(item); }
  await Promise.all(empty.map((item) => limit.run(async () => {
    const landed = Date.now() < deadline && (await writers.patchStoresProductMediaVerified(wix, { productId: item.targetId, items: sentImages(item) }, { rounds: 2, sleep })).landed;
    if (!landed) report(item);
  })));
  return lost;
}

async function importQuickProducts(options) {
  const { wix, writers, projectDir, siteId, dryRun, adapter, crosswalk, remember, seen, checkpoint, rows, slugOf, build, verify, summary } = options;
  const nameOf = options.nameOf || ((row) => row.name ?? row.title);
  const stockKeys = options.stockKeys || (() => [null]);
  const sourceIdOf = (row) => String(row.id);
  const linkEntity = options.linkEntity;
  const readDelays = options.readDelays || productBatch.READ_AFTER_CREATE_DELAYS_MS;
  const count = requestCounter(dryRun ? null : wix);
  const startCount = count();
  // The client resends a rate-limited (429) or token-refused request itself. Each resend is counted in
  // the phase whose call it repeats (the phase is carried with the call), so a phase's `requests` are
  // its HTTP attempts. A client's hook is restored when the product step ends.
  const phaseOf = new AsyncLocalStorage();
  const inPhase = (name, fn) => phaseOf.run(name, fn);
  let unattributedRetries = 0;
  const restoreHooks = [];
  const observeRetries = (client) => {
    if (!client || dryRun || restoreHooks.some((entry) => entry.client === client)) return;
    const previous = client.onRetry;
    restoreHooks.push({ client, previous });
    client.onRetry = (request) => {
      const phase = phases.get(phaseOf.getStore());
      if (phase) phase.clientRetries += 1; else unattributedRetries += 1;
      if (typeof previous === 'function') previous(request);
    };
  };
  const waitStart = (wix && wix.rateLimitStats && wix.rateLimitStats.waitMs) || 0;
  const startedAt = Date.now();
  const phases = new Map(PHASES.map((name) => [name, { name, ms: 0, requests: 0, clientRetries: 0, ...(name === 'create' ? { batches: 0 } : {}) }]));
  const timed = async (name, counter, fn) => {
    const started = Date.now(), before = counter();
    try { return await fn(); } finally { const phase = phases.get(name); phase.ms += Date.now() - started; phase.requests += counter() - before; }
  };
  const skip = (entity, row) => { summary.skipped ||= {}; (summary.skipped[entity] ||= []).push(row); };

  const productIds = new Map(), unverified = new Map(), productVerification = [], inventoryRows = [];
  const items = [];
  // Checkpoints run one after another, never two at once (each is a temporary file and a rename).
  let saving = Promise.resolve();
  const save = () => { saving = saving.catch(() => {}).then(() => checkpoint()); return saving; };
  try {
    observeRetries(wix);
    // A product confirmed by an earlier run is checked again: it is a candidate until its read-back
    // confirms it. Only a rerun has such products.
    if (!dryRun) {
      let demoted = false;
      for (const row of rows) {
        const sourceId = sourceIdOf(row), known = seen('product', sourceId);
        if (!known) continue;
        remember('product_candidate', sourceId, known); delete crosswalk.product[sourceId]; demoted = true;
      }
      if (demoted) await checkpoint();
    }
    // The store's catalog, read once. A product that was on the store before this import is never
    // taken over; any other product with the row's slug is this import's own earlier write.
    // Samples Wix added after setup recorded the catalog are removed first, so none is taken for this
    // import's own product by slug; the second sweep, after the writes, catches samples added since.
    let sweepWix = null, sweepCount = () => 0;
    const sweep = async () => {
      if (!sweepWix) { sweepWix = options.sweepClient ? await options.sweepClient() : wix; sweepCount = sweepWix === wix ? () => 0 : requestCounter(sweepWix); observeRetries(sweepWix); }
      await sweepLateSamples({ projectDir, wix: sweepWix, writers, crosswalk, summary });
    };
    const catalog = dryRun ? [] : await timed('catalog', count, () => inPhase('catalog', async () => { await sweep(); return writers.queryAllStoresProducts(wix); }));
    const baselineIds = catalogBaseline.protectedIds(projectDir).products;
    const existingProducts = new Map(catalog.filter((product) => !baselineIds.has(product.id)).map((product) => [product.slug, product]));

    // Identity pre-pass over every row, before the first create.
    for (const row of rows) {
      const item = { row, sourceId: sourceIdOf(row), slug: null, slugError: null };
      try { item.slug = slugOf(row); } catch (error) { if (wixAuth.isRunInterruption(error)) throw error; item.slugError = error.message; }
      item.savedId = seen('product', item.sourceId) || seen('product_candidate', item.sourceId);
      item.targetId = item.savedId || (item.slug !== null ? existingProducts.get(item.slug)?.id : undefined);
      // A stock failure Wix reported for this product's create in an earlier run stays a gap: quick
      // mode does not send stock again or check it, so nothing on a rerun can show it was fixed.
      if (item.savedId && seen(STOCK_GAP, item.sourceId) === item.savedId) item.stockFailed = EARLIER_STOCK_GAP;
      items.push(item);
    }
    const ambiguous = new Set(items.filter((item) =>
      items.some((other) => other !== item && (other.sourceId === item.sourceId || other.slug === item.slug || (item.targetId && other.targetId === item.targetId))) ||
      catalog.filter((product) => product.slug === item.slug).length > 1).map((item) => item));
    const fail = (item, reason) => { item.failed = reason; skip('product', { sourceId: item.sourceId, reason }); };
    const known = [], toCreate = [];
    // A product on the store before this import is held by saved id, slug or name, before any other
    // failure: a row whose slug cannot be built is still held when its name matches.
    const holds = catalogBaseline.heldProducts(catalog, baselineIds, items.map((item) => ({ savedId: item.savedId, slug: item.slug, name: item.savedId ? null : nameOf(item.row) })));
    for (const [index, item] of items.entries()) {
      const held = holds[index];
      if (held) {
        if (!dryRun) catalogBaseline.recordCollision(projectDir, { entity: 'stores/product', sourceKey: item.sourceId, targetId: held.product.id, slug: held.product.slug ?? null, matchedBy: held.matchedBy });
        fail(item, catalogBaseline.collisionError('stores/product', held.product.id).message); continue;
      }
      if (item.slugError) { fail(item, item.slugError); continue; }
      if (ambiguous.has(item)) { fail(item, 'Ambiguous source product marker or target identity'); continue; }
      try {
        item.built = await build(item.row);
        // Normalized and checked one product at a time, so one product Wix would refuse never fails its batch.
        writers.buildCreateStoresProductRequest(item.built.payload);
        productBatch.assertDistinctVariantChoices(item.built.payload);
      } catch (error) { if (wixAuth.isRunInterruption(error)) throw error; fail(item, error.message); continue; }
      if (item.targetId) { remember('product_candidate', item.sourceId, item.targetId); known.push(item); } else toCreate.push(item);
    }
    const resolved = async (item) => {
      const { recoveries = [] } = item.built;
      if (!recoveries.length) return;
      if (!dryRun) await recovery.appendRecoveries(projectDir, adapter, item.sourceId, recoveries);
      recovery.recordRecoveredRecord(summary, recoveries);
    };
    for (const item of known) await resolved(item);
    if (known.length && !dryRun) await checkpoint();

    // Products whose option choices differ only in letter case never share a request (Wix refuses the whole request).
    const { batches, oversized, costs } = productBatch.batchByLimits(toCreate, (item) => writers.storesProductBulkCost(item.built.payload), writers.BULK_PRODUCT_LIMITS, { conflictKeys: (item) => productBatch.choiceCaseKeys(item.built.payload) });
    for (const item of oversized) fail(item, 'Product exceeds bulk limits');

    // Concurrency: one create in flight; read-backs (of any batch) share READ_WORKERS slots and links
    // LINK_WORKERS slots, and never more than IN_FLIGHT_MAX requests run at once in all.
    const readLimit = productBatch.createLimiter(productBatch.READ_WORKERS);
    const linkLimit = productBatch.createLimiter(productBatch.LINK_WORKERS);
    const totalLimit = productBatch.createLimiter(IN_FLIGHT_MAX);
    const background = [];
    const later = (promise) => { promise.catch(() => {}); background.push(promise); return promise; };
    const startPhase = (name) => { const phase = phases.get(name); phase.startedAt ??= Date.now(); };
    const endPhase = (name) => { const phase = phases.get(name); phase.endedAt = Date.now(); };

    // Category links. With the product client (no separate link client) a product's links go out as
    // soon as its read-back confirms its identity, while later read-backs still run.
    const productTarget = (sourceId) => productIds.get(sourceId) || unverified.get(sourceId)?.targetId || (dryRun && productIds.has(sourceId) ? `planned:${sourceId}` : undefined);
    const earlyLinks = !dryRun && Boolean(linkEntity) && !options.linkClient;
    const linksByProduct = new Map();
    for (const link of options.links || []) { if (!linksByProduct.has(link.sourceProductId)) linksByProduct.set(link.sourceProductId, []); linksByProduct.get(link.sourceProductId).push(link); }
    let notLinked = 0, linkTotal = 0, linkSends = 0;
    // Names for a refused link's cutover row: the category's from its link, the product's from its build.
    const categoryNames = new Map((options.links || []).filter((link) => link.categoryName).map((link) => [link.categoryId, link.categoryName]));
    const productNameOf = (targetId) => items.find((item) => productTarget(item.sourceId) === targetId)?.built?.payload?.name ?? null;
    const sendLinks = async (client, links) => {
      const { groups, total } = productBatch.groupLinks(links, { productTarget, seen: (edgeId) => !dryRun && seen(linkEntity, edgeId) });
      linkTotal += total;
      if (dryRun || !groups.length) return;
      startPhase('links');
      const { outcomes } = await productBatch.linkCategories(groups, { workers: productBatch.LINK_WORKERS, limiters: [linkLimit, totalLimit],
        send: (productId, categoryIds) => { linkSends += 1; return inPhase('links', () => writers.bulkAddItemToCategories(client, { productId, categoryIds })); } });
      endPhase('links');
      for (const { productId, link, error } of outcomes) {
        if (!error) { for (const edgeId of link.edgeIds) remember(linkEntity, edgeId, productId); continue; }
        notLinked += link.edgeIds.length;
        for (const edgeId of link.edgeIds) skip(linkEntity, { sourceId: edgeId, reason: `category link refused: ${error}`, kind: REFUSED_LINK,
          productId, productName: productNameOf(productId), categoryId: link.categoryId, categoryName: categoryNames.get(link.categoryId) ?? null });
      }
    };

    // The receipt check of one created product against the product Wix returned (or, when the
    // answer carried none, against a read). A product whose fields differ keeps its stock and links
    // (its identity is confirmed) and is listed as written but unverified. Stock is not compared:
    // the returned product shows every variant out of stock because Wix applies the inline stock
    // just after it answers.
    let readSends = 0;
    const accept = (item, fullTarget) => {
      let receipt, stock;
      try {
        const checked = verify(item.row, item.built, fullTarget, item.targetId);
        receipt = checked.receipt || checked;
        stock = writers.registerQuickInventoryScope(wix, item.built.canonical, fullTarget);
      } catch (failure) { if (wixAuth.isRunInterruption(failure)) throw failure; fail(item, failure.message); return; }
      productVerification.push({ sourceKey: item.sourceId, targetId: item.targetId, receipt });
      if (!item.stockFailed) { inventoryRows.push(...stock); item.stockQueued = true; }
      if (!receipt.verified) {
        unverified.set(item.sourceId, { targetId: item.targetId, name: item.built.name, failedFields: failedFieldsOf(receipt) });
        fail(item, 'Product identity or values failed read-back');
      } else {
        productIds.set(item.sourceId, item.targetId); remember('product', item.sourceId, item.targetId);
        catalogBaseline.clearCollision(projectDir, 'stores/product', item.sourceId);
      }
      if (earlyLinks && linksByProduct.has(item.sourceId)) later(sendLinks(wix, linksByProduct.get(item.sourceId)));
    };
    // A product of an earlier run, or a created product the answer did not carry, is read,
    // READ_WORKERS at a time.
    const readBack = async (list) => {
      if (!list.length) return;
      startPhase('readBack');
      await productBatch.readBackInPool(list.map((item) => item.targetId), (id) => { readSends += 1; return inPhase('readBack', () => writers.getStoresProductForVerification(wix, id)); }, {
        workers: productBatch.READ_WORKERS, delays: readDelays, limiters: [readLimit, totalLimit],
        onResult: ({ value: fullTarget, error }, index) => {
          const item = list[index];
          if (error) { fail(item, error.message); return; }
          accept(item, fullTarget);
        },
      });
      endPhase('readBack');
      await save();
    };
    const createdItems = [];
    const checkCreated = async (list) => {
      createdItems.push(...list);
      const unread = [];
      for (const item of list) {
        if (item.returned && item.returned.id === item.targetId) accept(item, item.returned);
        else unread.push(item);
      }
      await save();
      await readBack(unread);
    };

    // One create request. A request Wix refuses as a whole with a validation answer (a readable 4xx other
    // than 408/429) wrote nothing: it is split in two and each half sent again, until the refused
    // product is alone and is the only one skipped. One refused product never costs its batch. A
    // timeout, rate limit, server or network error is not split: those products may have been
    // written, and the next run finds them by slug.
    // A product Wix refuses inside a batch with an argument error that may come from another product
    // of the same request (INVALID_ARGUMENT, or no code) was not created, so it is sent once more on
    // its own, after its batch; only that answer is final. A definite per-product refusal is final at once.
    // When Wix names the products that caused a whole-request refusal, only
    // those are skipped and the rest is sent again at once (once); halving stays for a refusal that
    // names none. When every product fails because two choice names clash by letter case, the
    // products that do not use the named choice are sent again together and each suspect alone.
    let createSends = 0, bisectionSends = 0, retrySends = 0, resendSends = 0;
    const retryAlone = (outcome) => !outcome.errorCode || /^INVALID_ARGUMENT$/i.test(outcome.errorCode);
    const refusedAsWhole = productBatch.refusedAsWhole;
    const sendBatch = async (batch, created, bisecting, retries, resent = false) => {
      createSends += 1; if (bisecting) bisectionSends += 1; if (resent) resendSends += 1;
      const createdHere = [];
      try {
        const result = await inPhase('create', () => writers.bulkCreateStoresProductsWithInventory(wix, batch.map((item) => item.built.payload), { returnEntity: true, fields: RETURN_FIELDS }));
        // Wix answers each product separately. A result is used only when it correlates by its
        // own original index; an index with no detailed answer (including one counted only in
        // `bulkActionMetadata.undetailedFailures`) is unresolved: never counted as written, and
        // the next run finds the product by its slug if Wix did create it.
        for (const outcome of result.results) {
          if (!outcome.correlated) continue;
          const item = batch[outcome.index];
          if (outcome.success) { item.targetId = outcome.productId; item.returned = outcome.product || null; remember('product_candidate', item.sourceId, item.targetId); created.push(item); createdHere.push(item); }
          else if (retries && batch.length > 1 && retryAlone(outcome)) retries.push({ item, outcome });
          else fail(item, [outcome.errorCode, outcome.errorMessage].filter(Boolean).join(': ') || 'Product create failed');
        }
        for (const index of result.unresolvedIndexes) fail(batch[index], 'Unresolved bulk product result');
        // A product whose stock Wix reports as failed is still written, but its stock is a gap.
        const stock = stockFailures(result.inventoryResults);
        if (stock) for (const item of createdHere) if (stock.all || stock.productIds.has(item.targetId)) { item.stockFailed = stock.reason; remember(STOCK_GAP, item.sourceId, item.targetId); }
      } catch (error) {
        if (wixAuth.isRunInterruption(error)) throw error;
        const named = batch.length > 1 && !resent && refusedAsWhole(error) ? namedInRefusal(error, batch) : null;
        if (named) {
          const reason = String((error.body && error.body.message) || error.message).slice(0, 300);
          batch.forEach((item, index) => { if (named.has(index)) fail(item, `Wix refused this product: ${reason}`); });
          await sendBatch(batch.filter((_, index) => !named.has(index)), created, bisecting, retries, true);
          return;
        }
        if (batch.length > 1 && refusedAsWhole(error)) {
          const middle = Math.ceil(batch.length / 2);
          await sendBatch(batch.slice(0, middle), created, true, retries, resent);
          await sendBatch(batch.slice(middle), created, true, retries, resent);
          return;
        }
        // Refused before it was sent or applied: nothing in the batch was written. Any other
        // failure may have written some of it; the next run finds those products by slug.
        for (const item of batch) fail(item, error.message);
      }
    };

    if (dryRun) {
      // Nothing is sent: the batch plan is the dry run's answer.
      summary.productBatches = batches.map((batch, index) => ({ batch: index + 1, products: batch.length, cost: costs[index] }));
      for (const batch of batches) for (const item of batch) await resolved(item);
      for (const item of [...known, ...batches.flat()]) productIds.set(item.sourceId, item.targetId || null);
    } else {
      later(readBack(known));
      // Batch N+1's create goes out while batch N is still being read back; one create at a time.
      for (const batch of batches) {
        const created = [];
        phases.get('create').batches += 1;
        await timed('create', () => 0, async () => {
          const retries = [];
          await sendBatch(batch, created, false, retries);
          const clash = retries.length > 1 ? clashingChoiceNames(retries) : null;
          const suspectsOf = clash ? retries.filter(({ item }) => usesChoiceName(item, clash)) : [];
          if (clash && suspectsOf.length) {
            const suspects = retries.filter(({ item }) => usesChoiceName(item, clash)).map(({ item }) => item);
            const others = retries.filter(({ item }) => !usesChoiceName(item, clash)).map(({ item }) => item);
            // Counted once, as a resend (sendBatch counts it), not also as a retry.
            // An argument error in that resend may still come from another product in it, so such a
            // product is sent once more on its own, as on the plain retry path.
            const again = [];
            if (others.length) await sendBatch(others, created, false, again, true);
            for (const { item } of again) { retrySends += 1; await sendBatch([item], created, false, null); }
            for (const item of suspects) { retrySends += 1; await sendBatch([item], created, false, null); }
          } else {
            for (const { item } of retries) { retrySends += 1; await sendBatch([item], created, false, null); }
          }
        });
        // The batch's candidates are saved before any of its read-backs is used.
        await save();
        for (const item of created) await resolved(item);
        later(checkCreated(created));
      }
      await Promise.all(background.splice(0));
    }

    // Stock is sent with each product's create and is not read back or rewritten in quick mode
    // (owner decision): the quick payload is simple and the create applies it. The report lists
    // what was sent and, as gaps, the variants of products that were not written or whose stock the
    // create's answer reported as failed (`stockFailures`). A standard import checks stock against the store.
    const gaps = [];
    if (!dryRun) for (const item of items) if (!item.stockQueued) for (const key of stockKeys(item.row)) gaps.push({ sourceProductId: item.sourceId, sourceVariantId: key, reason: item.stockFailed || item.failed || 'not written' });
    if (dryRun) {
      summary.inventory = { status: 'simulated', complete: false, intended: items.reduce((total, item) => total + stockKeys(item.row).length, 0) };
      await inventory.persistInventoryReport(path.join(projectDir, 'execution/dry-run-inventory-report.json'), summary.inventory);
    } else {
      const rows = inventoryRows.map((row) => ({ productId: row.productId, variantId: row.variantId, inventory: row.inventory, outcome: 'sent_with_create' }));
      summary.inventory = { mode: 'sent_with_create', checked: false, rows, gaps, intended: rows.length + gaps.length,
        counts: { sent_with_create: rows.length, 'decision-needed': gaps.length },
        complete: rows.length > 0 && gaps.length === 0,
        status: rows.length + gaps.length === 0 ? 'no-data' : gaps.length ? 'partial' : 'complete' };
      await inventory.persistInventoryReport(path.join(projectDir, 'state/inventory-report.json'), summary.inventory);
    }
    if (!dryRun) { await Promise.all(background.splice(0)); await save(); }

    // A separate link client (its own entity) is bound only after the product step: its links go out here.
    const linkClient = options.linkClient ? await options.linkClient() : wix;
    observeRetries(linkClient);
    if (linkClient && linkEntity) {
      if (!earlyLinks) { await sendLinks(linkClient, options.links || []); if (!dryRun) await save(); }
      if (options.linkImported) summary.imported[options.linkImported] = linkTotal - notLinked;
    }
    if (!dryRun) await timed('catalog', count, () => inPhase('catalog', sweep));
    if (!dryRun) {
      try { summary.withoutImages = await timed('images', count, () => inPhase('images', () => restoreLostImages({ wix, writers, items: createdItems, sleep: options.sleep }))); }
      catch (error) {
        // The products are written: a failed image check is reported, it does not fail the import.
        if (wixAuth.isRunInterruption(error)) throw error;
        summary.withoutImages = []; summary.imageCheckFailed = String(error.message || error).slice(0, 200);
      }
    }
    // Per-phase request counts: reads, creates and links are counted where they are sent; the
    // catalog reads (and the late-sample sweeps) happen alone; stock is what is left of the product client's requests.
    if (!dryRun) {
      phases.get('create').requests = createSends;
      phases.get('create').bisectionRequests = bisectionSends;
      phases.get('create').retryRequests = retrySends;
      phases.get('create').resendRequests = resendSends;
      phases.get('readBack').requests = readSends;
      phases.get('links').requests = linkSends;
      phases.get('stock').requests = count() - startCount - phases.get('catalog').requests - phases.get('create').requests - phases.get('images').requests - readSends - (earlyLinks ? linkSends : 0);
      phases.get('catalog').requests += sweepCount();
      for (const phase of phases.values()) phase.requests += phase.clientRetries;
      for (const name of ['readBack', 'links', 'stock']) { const phase = phases.get(name); if (phase.startedAt) phase.ms = phase.endedAt - phase.startedAt; }
    }
    for (const phase of phases.values()) { delete phase.startedAt; delete phase.endedAt; }

    // Every skipped product without a read-back receipt still has a verification row.
    const receipted = new Set(productVerification.map((row) => row.sourceKey));
    for (const item of items) if (item.failed && !receipted.has(item.sourceId)) { productVerification.push({ sourceKey: item.sourceId, outcome: 'needs_verification' }); receipted.add(item.sourceId); }
    summary.imported.product = productIds.size;
    summary.writtenUnverified = { product: [...unverified].map(([sourceId, entry]) => ({ sourceId, targetId: entry.targetId, name: entry.name, failedFields: entry.failedFields })) };
    summary.verification = { ...(summary.verification || {}), product: dryRun ? { status: 'simulated' } : verificationState.report(productVerification, siteId) };
    // The product step did not finish cleanly: never reported complete.
    if (!dryRun && (items.some((item) => item.failed) || notLinked || summary.withoutImages.length || summary.imageCheckFailed || summary.inventory.status === 'partial')) summary.status = 'partial';
    const times = { schemaVersion: 1, adapter: adapter && adapter.id, products: rows.length, dryRun: Boolean(dryRun), totalMs: Date.now() - startedAt, phases: [...phases.values()] };
    // Run totals: every HTTP attempt of the product step, the client's own resends among them, and the
    // time the clients waited on rate limits. A separate link client is fresh: all its waiting is this run's.
    if (!dryRun) {
      const waited = (client) => (client && client.rateLimitStats && client.rateLimitStats.waitMs) || 0;
      const clientRetries = [...phases.values()].reduce((sum, phase) => sum + phase.clientRetries, 0) + unattributedRetries;
      times.requests = { wire: [...phases.values()].reduce((sum, phase) => sum + phase.requests, 0) + unattributedRetries, clientRetries,
        rateLimitWaitMs: waited(wix) - waitStart + (linkClient && linkClient !== wix ? waited(linkClient) : 0) };
    }
    await recovery.writeFileAtomic(path.join(projectDir, dryRun ? DRY_RUN_TIMES_FILE : TIMES_FILE), `${JSON.stringify(times, null, 2)}\n`);
    return { productIds, unverified, linkClient, times };
  } catch (error) {
    // A stopped run keeps what it confirmed so far.
    if (!dryRun && wixAuth.isRunInterruption(error)) await save().catch(() => {});
    throw error;
  } finally {
    for (const { client, previous } of restoreHooks) client.onRetry = previous;
  }
}

// Cutover rows for what the product step left open, built from the report's own durable rows so a
// re-run or a re-check that clears them also clears their rows. Merged into operatorActions by actionId.
const ACTION_PREFIX = 'quick-products:';
const REPORT_PATH = 'execution/completion-report.json';
function attachProductActions(summary) {
  const rows = [];
  const unverified = (summary.writtenUnverified && summary.writtenUnverified.product) || [];
  if (unverified.length) {
    rows.push({
      actionId: `${ACTION_PREFIX}fields-differ`, code: 'PRODUCT_FIELDS_DIFFER', severity: 'medium', role: 'cutover-operator', entity: 'stores/product',
      action: `Cutover Operator: ${unverified.length} product(s) are on the store, but Wix kept values that differ from the source for some fields (each row in affected names the Wix product id, the product name and the fields). In Business Manager > Store Products, open each product and set the listed fields to the source store's values. Or the Import Operator re-runs the check (**Requires Import Operator**; prompt below).`,
      importOperatorPrompt: 'Requires Import Operator. Re-check the products listed in writtenUnverified.product of execution/completion-report.json: run the quick import again for this project (for Shopify, request the re-check). Each listed product is read back, and the ones whose fields now match are cleared.',
      deadlineReason: 'before switching traffic; customers would see the differing values',
      affectedCount: unverified.length, affectedIds: unverified.map((row) => row.targetId),
      affected: unverified.map((row) => ({ sourceId: row.sourceId, targetId: row.targetId, name: row.name ?? null, fields: row.failedFields || [] })),
      artifactRefs: [REPORT_PATH], resolutionEvidence: 'A later run or re-check reads each listed product back with matching fields, and writtenUnverified.product no longer lists it.',
    });
  }
  const noImages = summary.withoutImages || [];
  if (noImages.length || summary.imageCheckFailed) {
    rows.push({
      actionId: `${ACTION_PREFIX}images-missing`, code: 'PRODUCT_IMAGES_MISSING', severity: 'medium', role: 'cutover-operator', entity: 'stores/product',
      action: noImages.length
        ? `Cutover Operator: ${noImages.length} product(s) had no images on Wix when the import finished, because Wix had not attached them (each row in affected names the product). In Business Manager > Store Products, open each listed product and add its images if they are still missing; most are already in the site's Media Manager.`
        : 'Cutover Operator: the import could not check that the products kept their images. In Business Manager > Store Products, look for products without an image and add the images from the source store.',
      deadlineReason: 'before switching traffic; customers would see products without a picture',
      affectedCount: noImages.length, affectedIds: noImages.map((row) => row.targetId), affected: noImages,
      artifactRefs: [REPORT_PATH], resolutionEvidence: 'Every listed product shows its images in Business Manager.',
    });
  }
  const refused = Object.values(summary.skipped || {}).flat().filter((row) => row && row.kind === REFUSED_LINK);
  if (refused.length) {
    rows.push({
      actionId: `${ACTION_PREFIX}category-links-refused`, code: 'CATEGORY_LINK_REFUSED', severity: 'medium', role: 'cutover-operator', entity: 'stores/product',
      action: `Cutover Operator: Wix refused ${refused.length} product-to-category link(s) (each row in affected names the Wix product and category, by id and name, and Wix's reason). In Business Manager > Store Products > Categories, open each listed category and add the listed product to it. Or the Import Operator re-runs the import to retry them (**Requires Import Operator**; prompt below).`,
      importOperatorPrompt: 'Requires Import Operator. Retry the category links listed in skipped (kind category_link_refused) of execution/completion-report.json: run the quick import again for this project. A link not yet made is sent again; a refusal that repeats is listed again with Wix\'s reason.',
      deadlineReason: 'before switching traffic; the products are missing from these category pages',
      affectedCount: refused.length, affectedIds: [...new Set(refused.map((row) => row.productId))],
      affected: refused.map((row) => ({ sourceId: row.sourceId, productId: row.productId, productName: row.productName ?? null, categoryId: row.categoryId, categoryName: row.categoryName ?? null, reason: row.reason })),
      artifactRefs: [REPORT_PATH], resolutionEvidence: 'Each listed product appears in its listed category in Business Manager, or a later run makes the link and no longer lists it.',
    });
  }
  const others = (summary.operatorActions || []).filter((row) => !String(row.actionId || '').startsWith(ACTION_PREFIX));
  if (rows.length || summary.operatorActions) summary.operatorActions = [...others, ...rows];
  return summary;
}

module.exports = { stockFailures, importQuickProducts, restoreLostImages, sweepLateSamples, SWEEP_UNREADABLE, productReceipt, failedFieldsOf, requestCounter, namedInRefusal, clashingChoiceNames, attachProductActions, REFUSED_LINK, TIMES_FILE, DRY_RUN_TIMES_FILE };
