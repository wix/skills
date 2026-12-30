'use strict';

// A WooCommerce product's options (sizes, colors) as canonical variants, from the public Store API:
// the product's own `attributes[]` and `variations[]` say which choices exist, and each variation's own
// record (`/products?type=variation`) says its price, SKU and stock.
const { decodeHtmlEntities } = require('../../../lib/link-census.js');
const { LIMITS } = require('../../rp-target-wix/lib/selection-route.js');

const CHOICE_NAME_MAX = 50; // Wix cuts a longer choice name, so the read-back is compared with the cut one.
const RECOVERY_CODE = 'woocommerce_options_not_imported';

const plain = (value) => decodeHtmlEntities(String(value == null ? '' : value).replace(/<[^>]*>/g, '')).trim();
const isAny = (value) => value == null || value === '';
const hasPrice = (record) => { const value = record.prices && record.prices.price; return value != null && String(value).trim() !== '' && Number.isFinite(Number(value)); };
const distinct = (names) => names.every(Boolean) && new Set(names.map((name) => name.toLowerCase())).size === names.length;

// Returns null for a product with no options; { reason } when its options cannot be carried over; else
// { optionNames, choiceOrder: Map(optionName -> [choiceName]), variants: [{ choices, record }] }.
// `variationsById` maps a variation id (a string) to its own record.
function readOptions(product, variationsById) {
  const listed = product.variations || [];
  const attributes = (product.attributes || []).filter((attribute) => attribute.has_variations).map((attribute) => ({
    key: plain(attribute.name),
    terms: (attribute.terms || []).map((term) => ({ slug: String(term.slug ?? ''), full: plain(term.name), name: plain(term.name).slice(0, CHOICE_NAME_MAX).trim() })),
  }));
  if (!attributes.length && !listed.length) return null;
  if (!listed.length) return { reason: 'the store shows no choice of its options that can be bought' };
  if (!attributes.length) return { reason: 'the store does not say what its options are' };
  if (attributes.length > LIMITS.options) return { reason: `it has ${attributes.length} options and Wix takes ${LIMITS.options}` };
  if (!distinct(attributes.map((attribute) => attribute.key))) return { reason: 'two of its options have the same name' };

  // Each variation as one list of possible terms per option; an "Any" option is every term of it.
  const rows = [];
  for (const variation of listed) {
    const record = variationsById.get(String(variation.id));
    if (!record || !hasPrice(record)) return { reason: 'the store did not give the price of every choice' };
    const values = new Map((variation.attributes || []).map((attribute) => [plain(attribute.name), attribute.value]));
    let anyCount = 0;
    const terms = [];
    for (const { key, terms: all } of attributes) {
      const value = values.get(key);
      if (isAny(value)) { anyCount += 1; terms.push(all); continue; }
      const term = all.find((row) => row.slug === String(value)) || all.find((row) => row.full === plain(value));
      if (!term) return { reason: `the store lists a choice of "${key}" that the option does not have` };
      terms.push([term]);
    }
    rows.push({ record, terms, anyCount });
  }

  // The variation that names more choices wins a combination, then the first listed (the sort is stable).
  rows.sort((a, b) => a.anyCount - b.anyCount);
  const combinations = new Map();
  for (const { record, terms } of rows) {
    const picked = [];
    const walk = (depth) => {
      if (combinations.size > LIMITS.variants) return;
      if (depth === terms.length) {
        const key = JSON.stringify(picked.map((term) => term.slug || term.full));
        if (!combinations.has(key)) combinations.set(key, { record, picked: [...picked] });
        return;
      }
      for (const term of terms[depth]) { picked.push(term); walk(depth + 1); picked.pop(); }
    };
    walk(0);
  }
  if (combinations.size > LIMITS.variants) return { reason: `it has more than ${LIMITS.variants} combinations of choices, the most Wix takes` };
  if (!combinations.size) return { reason: 'the store does not list the choices of its options' };

  // The choices in use, in the store's own order.
  const choiceOrder = new Map();
  for (const [index, { key, terms }] of attributes.entries()) {
    const used = new Set([...combinations.values()].map(({ picked }) => picked[index]));
    const names = terms.filter((term) => used.has(term)).map((term) => term.name);
    if (names.length > LIMITS.choicesPerOption) return { reason: `"${key}" has ${names.length} choices and Wix takes ${LIMITS.choicesPerOption}` };
    if (!distinct(names)) return { reason: `two choices of "${key}" have the same name on Wix` };
    choiceOrder.set(key, names);
  }
  return {
    optionNames: attributes.map((attribute) => attribute.key),
    choiceOrder,
    variants: [...combinations.values()].map(({ record, picked }) => ({ record, choices: picked.map((term, index) => ({ optionName: attributes[index].key, choiceName: term.name })) })),
  };
}

// One id per written variant, for the stock a run could not set: the variation's own id, with its choices when an
// "Any" variation became several variants. A product written without options has the single key.
function stockKeys(product, variationsById) {
  const read = readOptions(product, variationsById);
  if (!read || read.reason) return [null];
  const uses = new Map();
  for (const { record } of read.variants) uses.set(record.id, (uses.get(record.id) || 0) + 1);
  return read.variants.map(({ record, choices }) => (uses.get(record.id) === 1 ? String(record.id) : `${record.id}:${choices.map((choice) => choice.choiceName).join('/')}`));
}

// The row the import report names the product with.
function notImported(name, reason) {
  return { code: RECOVERY_CODE, field: 'options', name, reason, action: 'It was imported with one price and nothing to choose. Add its options in the Wix product before going live' };
}

module.exports = { readOptions, stockKeys, notImported, RECOVERY_CODE };
