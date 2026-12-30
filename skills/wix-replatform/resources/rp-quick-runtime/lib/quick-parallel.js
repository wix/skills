'use strict';

// Quick mode creates store categories and writes blog posts several at a time instead of one
// after another. Each adapter still decides every row in source order first (reuse, hold, create)
// and applies the results in source order afterwards, so the crosswalk and the summary come out
// the same as a one-at-a-time run.

const wixAuth = require('../../../lib/wix-auth');

const PARALLEL_WRITES = 8;
// LIVE-VERIFIED (2026-12-05): store categories created at the same time race on the store's one
// category tree. Wix refuses some with 409 INVALID_REVISION, and some of those leave a category
// that holds its slug but that no query returns, so the next create of that slug is refused
// DUPLICATE_SLUG and the category is lost. Store categories are therefore created one at a time.
const CATEGORY_WORKERS = 1;

// Runs `task` over `items` with at most `workers` in flight. A run interruption (expired login,
// budget), or any error when `stopOnError` is set, stops new items from starting; the ones in
// flight finish. Returns one outcome per item, in item order: { value }, { error }, or undefined
// for an item that never started.
async function inParallel(items, task, { workers = PARALLEL_WRITES, stopOnError = false } = {}) {
  const outcomes = new Array(items.length);
  let next = 0;
  let stopped = false;
  async function worker() {
    while (!stopped && next < items.length) {
      const index = next++;
      try {
        outcomes[index] = { value: await task(items[index], index) };
      } catch (error) {
        outcomes[index] = { error };
        if (stopOnError || wixAuth.isRunInterruption(error)) stopped = true;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, workers), items.length) }, () => worker()));
  return outcomes;
}

// The first run interruption among the outcomes, or null.
function interruptionOf(outcomes) {
  const hit = outcomes.find((outcome) => outcome && outcome.error && wixAuth.isRunInterruption(outcome.error));
  return hit ? hit.error : null;
}

// LIVE-VERIFIED (2026-12-05): store categories created several at a time share one category tree,
// and Wix refuses a create that raced another with HTTP 409 INVALID_REVISION ("Outdated revision
// for entity id" on @wix/stores); about 3 in 10 at eight at a time. The refused create wrote
// nothing, so it is sent again after a short random wait.
const REVISION_DELAYS_MS = [200, 400, 800, 1200, 1600, 2000, 2500, 3000];
const isRevisionConflict = (error) => Boolean(error) && error.status === 409 && (error.applicationErrorCode === 'INVALID_REVISION' || /INVALID_REVISION/.test(String(error.message || '')));
async function retryRevisionConflict(fn, { delays = REVISION_DELAYS_MS, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), random = Math.random } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try { return await fn(); } catch (error) {
      if (!isRevisionConflict(error) || attempt >= delays.length) throw error;
      await sleep(Math.round(delays[attempt] * (0.5 + random())));
    }
  }
}

// A store category create that failed with a rate limit, a server error or a timeout may still
// have made the category: Wix can answer 5xx after the write. Before the create is sent again, the
// store's categories are read and one with the same slug is taken instead of a second create.
// `retry` is the product step's transient retry (429, 5xx).
async function createStoresCategoryOnce(wix, writers, category, { retry }) {
  let failed = false;
  return retry(async () => {
    if (failed) {
      const landed = (await writers.queryAllStoresCategories(wix)).find((item) => item && item.slug === category.slug);
      if (landed) return landed;
    }
    try { return await retryRevisionConflict(() => writers.createStoresCategory(wix, category)); } catch (error) { failed = true; throw error; }
  });
}

// Calls run one after another, in call order, even when started from parallel workers.
function serialized(fn) {
  let chain = Promise.resolve();
  return (...args) => {
    const run = chain.then(() => fn(...args));
    chain = run.catch(() => {});
    return run;
  };
}

module.exports = { PARALLEL_WRITES, CATEGORY_WORKERS, REVISION_DELAYS_MS, inParallel, interruptionOf, serialized, isRevisionConflict, retryRevisionConflict, createStoresCategoryOnce };
