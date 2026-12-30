'use strict';
// After an order import pass: new Wix orders continue the source's order numbers, and numbers that
// an imported order shares with an order placed on Wix are listed. Nothing here changes an order.
//
// The counter is the LAST number Wix used: set to 500, the next order is 501 (verified live
// 2026-12-24; the public docs say otherwise). It is only ever raised: Wix refuses a lower value with
// 428, which means its numbering is already past the import.
const ORDER_NUMBER_CHOICE = 'order-number-counter';
const MAX_COUNTER = 999999999n;
// Search Orders leaves out INITIALIZED, PENDING and REJECTED orders unless the filter names a status.
const ANY_STATUS = { status: { $in: ['INITIALIZED', 'APPROVED', 'CANCELED', 'PENDING', 'REJECTED'] } };
const PAGE = 100;
const RETRY_DELAYS_MS = [500, 1500];

const writers = () => require('./wix-writers.js');
const numberOf = value => (/^\d+$/.test(String(value ?? '')) ? BigInt(value) : null);
const highestOf = values => values.map(numberOf).filter(n => n !== null).reduce((a, b) => (a === null || b > a ? b : a), null);
const problem = error => ({ code: error?.applicationErrorCode || error?.code || null, httpStatus: error?.status ?? null, message: String(error?.message || error).slice(0, 300) });

// `sent`: the orders that landed in this pass, [{ id, number, sourceOrderId }]. Search misses an
// order for some seconds after its import, so they are always added.
// Returns null when the site has no imported order.
async function settleOrderNumbers(wix, { sent = [], choice = null, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), isInterruption = () => false } = {}) {
  const w = writers();
  const retried = async call => {
    for (let attempt = 0; ; attempt++) {
      try { return await call(); } catch (error) {
        if (isInterruption(error) || attempt >= RETRY_DELAYS_MS.length || !w.isTransientWixError(error)) throw error;
        await sleep(RETRY_DELAYS_MS[attempt]);
      }
    }
  };
  const search = body => retried(() => w.searchOrders(wix, body));
  const mode = choice === 'leave' ? 'leave' : 'continue';
  let highest = highestOf(sent.map(order => order.number));
  try {
    const top = await search({ filter: { imported: true, ...ANY_STATUS }, sort: [{ fieldName: 'number', order: 'DESC' }], cursorPaging: { limit: 1 } });
    highest = highestOf([highest, ...top.orders.map(order => order.number)]);
  } catch (error) {
    if (isInterruption(error)) throw error;
    // Without the read an earlier import's higher number could be missed, so nothing is set.
    return { counter: { status: 'failed', choice: mode, highestImported: highest === null ? null : String(highest), error: problem(error) }, usedTwice: { status: 'check-failed', orders: [], error: problem(error) } };
  }
  if (highest === null) return null;

  const counter = { status: 'left-by-choice', choice: mode, highestImported: String(highest) };
  if (mode === 'continue' && highest > MAX_COUNTER) counter.status = 'number-too-high';
  else if (mode === 'continue') {
    try {
      const { oldCounter, newCounter } = await retried(() => w.setOrderNumberCounter(wix, String(highest)));
      Object.assign(counter, { status: 'set', oldCounter, newCounter });
    } catch (error) {
      if (isInterruption(error)) throw error;
      if (error?.applicationErrorCode === 'CANNOT_SET_LOWER_ORDER_NUMBER_COUNTER') counter.status = 'already-higher';
      else Object.assign(counter, { status: 'failed', error: problem(error) });
    }
  }

  try {
    return { counter, usedTwice: { status: 'checked', orders: await numbersUsedTwice(search, sent, highest) } };
  } catch (error) {
    if (isInterruption(error)) throw error;
    return { counter, usedTwice: { status: 'check-failed', orders: [], error: problem(error) } };
  }
}

// Orders placed on Wix, lowest number first, up to the highest imported number; then the imported
// orders with the same numbers. A new store costs one read.
async function numbersUsedTwice(search, sent, highest) {
  const placed = new Map();
  for (let cursor = null; ;) {
    const page = await search(cursor ? { cursorPaging: { limit: PAGE, cursor } }
      : { filter: { imported: false, ...ANY_STATUS }, sort: [{ fieldName: 'number', order: 'ASC' }], cursorPaging: { limit: PAGE } });
    let past = false;
    for (const order of page.orders) {
      const n = numberOf(order.number);
      if (n === null || n === 0n) continue; // 0: Wix has not numbered it yet
      if (n > highest) { past = true; break; }
      if (!placed.has(String(n))) placed.set(String(n), []);
      placed.get(String(n)).push(order.id);
    }
    if (past || !page.nextCursor || page.nextCursor === cursor) break;
    cursor = page.nextCursor;
  }
  const imported = new Map();
  const note = (id, number, sourceOrderId) => { const n = numberOf(number); if (id && n !== null && placed.has(String(n)) && !imported.has(id)) imported.set(id, { number: String(n), sourceOrderId: sourceOrderId == null ? null : String(sourceOrderId) }); };
  for (const order of sent) note(order.id, order.number, order.sourceOrderId);
  const numbers = [...placed.keys()];
  for (let i = 0; i < numbers.length; i += PAGE) {
    const base = { filter: { imported: true, number: { $in: numbers.slice(i, i + PAGE) }, ...ANY_STATUS }, cursorPaging: { limit: PAGE } };
    for (let cursor = null; ;) {
      const page = await search(cursor ? { cursorPaging: { limit: PAGE, cursor } } : base);
      for (const order of page.orders) note(order.id, order.number, order.channelInfo?.externalOrderId);
      if (!page.nextCursor || page.nextCursor === cursor) break;
      cursor = page.nextCursor;
    }
  }
  return [...imported].flatMap(([importedOrderId, { number, sourceOrderId }]) => placed.get(number).map(wixOrderId => ({ number, importedOrderId, sourceOrderId, wixOrderId })))
    .sort((a, b) => (BigInt(a.number) < BigInt(b.number) ? -1 : BigInt(a.number) > BigInt(b.number) ? 1 : a.importedOrderId < b.importedOrderId ? -1 : 1));
}

module.exports = { ORDER_NUMBER_CHOICE, settleOrderNumbers };
