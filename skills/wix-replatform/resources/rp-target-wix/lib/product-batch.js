'use strict';

// Pieces every product writer shares: batching by the bulk create's per-request caps, a bounded
// read-back pool, and category links sent in parallel with a per-link answer. Plumbing only: the
// caller decides what a skipped item, a failed read or a refused link means for its own report.
const wixAuth = require('../../../lib/wix-auth.js');
const { BULK_PRODUCT_LIMITS } = require('./wix-writers');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Batches that respect every per-request cap at once (records, variants, options, modifiers,
// info sections). `costOf(item)` returns the item's cost without `records`; each item counts as one
// record. An item over a cap on its own is never sent: it is returned in `oversized`.
// With `conflictKeys(item)` (a list of `{ key, exact }`), two items whose keys are equal but whose
// exact values differ never share a batch: an item goes to the first batch it fits and does not
// conflict with, else to a new one, so batches stay as full as the caps allow.
function batchByLimits(items, costOf, limits = BULK_PRODUCT_LIMITS, { conflictKeys } = {}) {
  const batches = [], oversized = [], costs = [];
  if (conflictKeys) {
    const open = [];
    for (const item of items) {
      const next = { records: 1, ...costOf(item) };
      if (Object.entries(next).some(([key, n]) => n > limits[key])) { oversized.push(item); continue; }
      const keys = conflictKeys(item);
      const fits = (slot) => !Object.entries(next).some(([key, n]) => (slot.cost[key] || 0) + n > limits[key])
        && !keys.some(({ key, exact }) => slot.keys.has(key) && slot.keys.get(key) !== exact);
      let slot = open.find(fits);
      if (!slot) { slot = { items: [], cost: {}, keys: new Map() }; open.push(slot); }
      slot.items.push(item);
      for (const [key, n] of Object.entries(next)) slot.cost[key] = (slot.cost[key] || 0) + n;
      for (const { key, exact } of keys) if (!slot.keys.has(key)) slot.keys.set(key, exact);
    }
    return { batches: open.map((slot) => slot.items), oversized, costs: open.map((slot) => slot.cost) };
  }
  let batch = [], cost = {};
  for (const item of items) {
    const next = { records: 1, ...costOf(item) };
    if (Object.entries(next).some(([key, n]) => n > limits[key])) { oversized.push(item); continue; }
    if (batch.length && Object.entries(next).some(([key, n]) => (cost[key] || 0) + n > limits[key])) { batches.push(batch); costs.push(cost); batch = []; cost = {}; }
    batch.push(item);
    for (const [key, n] of Object.entries(next)) cost[key] = (cost[key] || 0) + n;
  }
  if (batch.length) { batches.push(batch); costs.push(cost); }
  return { batches, oversized, costs };
}

// LIVE-VERIFIED: Wix checks option choice names across a whole bulk create, ignoring letter case:
// "QUEEN" in one product and "Queen" in another refuse every product of the request ("Choice name
// queen is not unique"), although each is valid alone. These keys keep such products apart.
function choiceCaseKeys(product) {
  const out = [];
  for (const option of (product && product.options) || []) {
    for (const choice of (option.choicesSettings && option.choicesSettings.choices) || []) {
      if (choice && choice.name != null) out.push({ key: `${String(option.name ?? '').toLowerCase()}\u0000${String(choice.name).toLowerCase()}`, exact: String(choice.name) });
    }
  }
  return out;
}

// Wix refuses a whole bulk create (DUPLICATE_VARIANT_OPTION_CHOICE) when one product has two variants
// with the same option choices, so such a product is refused here, before it joins a batch.
function assertDistinctVariantChoices(product) {
  const seen = new Set();
  for (const variant of (product && product.variantsInfo && product.variantsInfo.variants) || []) {
    const names = (variant.choices || []).map((choice) => choice.optionChoiceNames || choice).map((c) => [String(c.optionName ?? ''), String(c.choiceName ?? '')]);
    const key = JSON.stringify(names.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
    if (seen.has(key)) {
      const label = names.map(([option, choice]) => `${option}: ${choice}`).join(', ') || 'no options';
      throw Object.assign(new Error(`DUPLICATE_VARIANT_OPTION_CHOICE: two variants have the same option choices (${label})`), { code: 'DUPLICATE_VARIANT_OPTION_CHOICE' });
    }
    seen.add(key);
  }
}

// Which products of a refused bulk create Wix named, as indexes into `products` (the payloads sent);
// null when the refusal names none. A 400 names a product by its index (`products[1].name`); a 428
// repeated choice names the option and choice, which point at the product whose variants repeat it.
function namedInRefusal(error, products) {
  const body = (error && error.body) || {};
  const named = new Set();
  for (const violation of (body.details && body.details.validationError && body.details.validationError.fieldViolations) || []) {
    const match = /^products\[(\d+)\]/.exec(String(violation && violation.field || ''));
    if (match) named.add(Number(match[1]));
  }
  for (const match of String(body.message || '').matchAll(/products \[at index (\d+)\]/g)) named.add(Number(match[1]));
  const application = body.details && body.details.applicationError;
  if (application && application.code === 'DUPLICATE_VARIANT_OPTION_CHOICE') {
    const wanted = ((application.data && application.data.optionChoices) || []).map((row) => [String(row.optionId), String(row.choiceId)]);
    products.forEach((product, index) => {
      const combos = ((product && product.variantsInfo && product.variantsInfo.variants) || []).map((variant) => (variant.choices || []).map((c) => c.optionChoiceNames || {}));
      const keys = combos.map((choices) => JSON.stringify(choices.map((c) => [c.optionName, c.choiceName]).sort()));
      const repeats = keys.length !== new Set(keys).size;
      const uses = combos.some((choices) => choices.some((c) => wanted.some(([option, choice]) => c.optionName === option && c.choiceName === choice)));
      if (repeats && uses) named.add(index);
    });
  }
  const valid = [...named].filter((index) => Number.isInteger(index) && index >= 0 && index < products.length);
  return valid.length && valid.length < products.length ? new Set(valid) : null;
}

// A request Wix refused as a whole with a readable validation answer (4xx other than 408/429, the
// request sent and its outcome known) wrote nothing: its products may be sent again.
function refusedAsWhole(error) {
  return Number.isInteger(error && error.status) && error.status >= 400 && error.status < 500
    && ![408, 429].includes(error.status) && error.outcomeKnown !== false && error.requestApplied !== true && error.requestSent !== false;
}

// Runs `task(item, index)` over `items` with at most `workers` in flight. Results keep input order.
async function pool(items, task, workers) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, workers), items.length) }, () => worker()));
  return results;
}

// A counting gate shared by several pools: at most `size` calls through it at once.
function createLimiter(size) {
  let active = 0;
  const waiting = [];
  const release = () => { active -= 1; if (waiting.length) { active += 1; waiting.shift()(); } };
  return {
    size,
    get active() { return active; },
    async run(fn) {
      if (active < size) active += 1; else await new Promise((resolve) => waiting.push(resolve));
      try { return await fn(); } finally { release(); }
    },
  };
}
// Runs `fn` through every given limiter (in order), so a call holds a slot in each.
function throughLimiters(limiters, fn) {
  const list = (limiters || []).filter(Boolean);
  const step = (index) => (index >= list.length ? fn() : list[index].run(() => step(index + 1)));
  return step(0);
}

// How many product read-backs and how many category-link calls run at once.
const READ_WORKERS = 8;
const LINK_WORKERS = 8;

// A rate limit (429) or a server error (5xx) is retried a bounded number of times: after the
// server's Retry-After when it sent one, else 1 s, 2 s, then 4 s. After that the item fails as before.
const TRANSIENT_DELAYS_MS = [1000, 2000, 4000];
const transientStatus = (error) => {
  const status = Number.isInteger(error && error.status) ? error.status : Number((/→ (\d{3})\b/.exec((error && error.message) || '') || [])[1]);
  return status === 429 || (status >= 500 && status <= 599);
};
async function withTransientRetry(fn, { delays = TRANSIENT_DELAYS_MS, sleep: wait = sleep } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try { return await fn(); } catch (error) {
      if (wixAuth.isRunInterruption(error) || !transientStatus(error) || attempt >= delays.length) throw error;
      const after = Number.isFinite(error.retryAfterMs) && error.retryAfterMs > 0 ? error.retryAfterMs : delays[attempt];
      await wait(after);
    }
  }
}

// LIVE-VERIFIED: a product read right after its create can 404 although the product exists and is
// listed under the same id moments later. That 404 is retried briefly, and a 429 or 5xx as above;
// any other error and a 404 or limit that persists are the item's error. A run interruption
// (expired login, stop request) is thrown.
const READ_AFTER_CREATE_DELAYS_MS = [500, 1500, 3000];
async function readWithRetry(read, id, delays = READ_AFTER_CREATE_DELAYS_MS, wait = sleep, transientDelays = TRANSIENT_DELAYS_MS) {
  for (let attempt = 0; ; attempt += 1) {
    try { return await withTransientRetry(() => read(id), { delays: transientDelays, sleep: wait }); } catch (error) {
      if (wixAuth.isRunInterruption(error) || !/\b404\b/.test(error && error.message) || attempt >= delays.length) throw error;
      await wait(delays[attempt]);
    }
  }
}
// One answer per id, in input order: `{ id, value }` or `{ id, error }`. `limiters` are shared gates
// (for example one across overlapping pools) each read also passes through.
// `onResult(answer, index)` is called as each answer arrives, so a caller can act on it early.
async function readBackInPool(ids, read, { workers = READ_WORKERS, delays = READ_AFTER_CREATE_DELAYS_MS, transientDelays = TRANSIENT_DELAYS_MS, sleep: wait = sleep, limiters, onResult } = {}) {
  let interruption = null;
  const results = await pool(ids, async (id, index) => {
    if (interruption) return { id, error: interruption };
    let answer;
    try { answer = { id, value: await readWithRetry((target) => throughLimiters(limiters, () => read(target)), id, delays, wait, transientDelays) }; } catch (error) {
      if (wixAuth.isRunInterruption(error)) { interruption = error; return { id, error }; }
      answer = { id, error };
    }
    if (onResult) {
      try { await onResult(answer, index); } catch (error) { if (wixAuth.isRunInterruption(error)) { interruption = error; return answer; } throw error; }
    }
    return answer;
  }, workers);
  if (interruption) throw interruption;
  return results;
}

// The most categories one add-item call carries. Wix documents no limit; a conservative chunk keeps a call valid.
const CATEGORIES_PER_CALL = 50;
// Links grouped by the product's Wix id. Input links are `{ sourceProductId, categoryId, edgeId }`.
// `total` counts every link whose category and product both exist on Wix (including links already
// made); `pending` holds only the links not yet confirmed, one per category. Two source links that
// land on one Wix category are one link in the call, and both edge ids are confirmed with it.
function groupLinks(links, { productTarget, seen }) {
  const byProduct = new Map();
  let total = 0;
  for (const link of links) {
    const productId = productTarget(link.sourceProductId);
    if (!link.categoryId || !productId) continue;
    total += 1;
    if (seen(link.edgeId)) continue;
    if (!byProduct.has(productId)) byProduct.set(productId, new Map());
    const pending = byProduct.get(productId);
    if (!pending.has(link.categoryId)) pending.set(link.categoryId, { categoryId: link.categoryId, edgeIds: [] });
    pending.get(link.categoryId).edgeIds.push(link.edgeId);
  }
  return { groups: [...byProduct].map(([productId, pending]) => ({ productId, pending: [...pending.values()] })), total };
}

// The outcome of one add-item call, per category: `error` is null for a link that was made or already
// existed. A response with no per-category results (nothing to check) counts every link in the call as made.
function membershipOutcomes(response, chunk) {
  const results = new Map((Array.isArray(response && response.results) ? response.results : []).map((entry) => [entry.itemMetadata && entry.itemMetadata.id, entry.itemMetadata]));
  return chunk.map((link) => {
    const meta = results.get(link.categoryId);
    const failed = meta && meta.success === false && !(meta.error && meta.error.code === 'ALREADY_EXISTS');
    return { link, error: failed ? String((meta.error && meta.error.code) || 'unknown error') : null };
  });
}

// Sends every group's pending links, at most `perCall` categories per call and `workers` calls at
// once. `send(productId, categoryIds)` makes one add-item call; a 429 or 5xx is retried as above (adding an
// item to a category it is already in answers ALREADY_EXISTS, so a resend is safe). Returns one outcome per link:
// `{ productId, link, error }`. A call that fails as a whole is an error on each of its links; a run
// interruption is thrown after the calls in flight finish.
async function linkCategories(groups, { send, perCall = CATEGORIES_PER_CALL, workers = LINK_WORKERS, transientDelays = TRANSIENT_DELAYS_MS, sleep: wait = sleep, limiters } = {}) {
  const calls = [];
  for (const { productId, pending } of groups) for (let at = 0; at < pending.length; at += perCall) calls.push({ productId, chunk: pending.slice(at, at + perCall) });
  let interruption = null;
  const answers = await pool(calls, async ({ productId, chunk }) => {
    if (interruption) return [];
    let outcomes;
    try { outcomes = membershipOutcomes(await withTransientRetry(() => throughLimiters(limiters, () => send(productId, chunk.map((link) => link.categoryId))), { delays: transientDelays, sleep: wait }), chunk); } catch (error) {
      if (wixAuth.isRunInterruption(error)) { interruption = error; return []; }
      outcomes = chunk.map((link) => ({ link, error: String((error && error.message) || error).slice(0, 300) }));
    }
    return outcomes.map(({ link, error }) => ({ productId, link, error }));
  }, workers);
  if (interruption) throw interruption;
  return { outcomes: answers.flat(), calls: calls.length };
}

module.exports = { batchByLimits, choiceCaseKeys, assertDistinctVariantChoices, namedInRefusal, refusedAsWhole, pool, createLimiter, throughLimiters, withTransientRetry, READ_WORKERS, LINK_WORKERS, TRANSIENT_DELAYS_MS, readWithRetry, readBackInPool, READ_AFTER_CREATE_DELAYS_MS, groupLinks, membershipOutcomes, linkCategories, CATEGORIES_PER_CALL };
