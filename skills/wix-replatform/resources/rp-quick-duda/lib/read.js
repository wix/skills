'use strict';

const { createReader } = require('../../rp-quick-runtime/lib/public-read');
const { STORES_CATEGORIES_MAX } = require('../../rp-quick-runtime/lib/limit-recovery');
const shape = require('../../rp-quick-runtime/lib/source-shape');
const { inferTimeZone } = require('../../../lib/source-regional');
const { postPathPrefix } = require('../quick-mode.json');

const ceiling = 300;
const combinationBudget = 1000;
const limit = 100;
function refuse(code, message = 'Run again later or use the standard import.', fields = {}) {
  throw Object.assign(new Error(code + ' — ' + message), { code, fields });
}

function budgetStop(url, counts, budget) {
  const exceeded = budget === 'combination'
    ? counts.combinationRequests + ' variant-combination requests over the 1,000-request budget, refused at extract'
    : (counts.listingRequestsLowerBound ?? counts.listingRequests) + ' listing requests over the 300-request ceiling, refused at ' +
        (counts.listingRequestsLowerBound ? 'preflight' : 'extract');
  refuse('CATALOG_TOO_LARGE', 'Requires Import Operator. Import the Duda store at ' + url +
    ' with the standard import. Quick mode refused it as CATALOG_TOO_LARGE: ' + exceeded + '.', { budget, ...counts });
}

function api(identity, options) {
  const { storeId, origin } = identity;
  if (!/^[0-9]{1,16}$/.test(storeId) || !/^https:\/\/[a-z0-9-]+-storefront-api\.ecwid\.com$/.test(origin)) refuse('INVALID_STOREFRONT');
  const prefix = postPathPrefix.replace('{storeId}', storeId);
  const reader = createReader({ ...options, origin, postPathPrefix: prefix });
  return (route, body = {}) => reader.postJson(body, { path: prefix + route });
}

async function probe(sourceUrl, options) {
  const site = createReader({ ...options, origin: sourceUrl });
  const html = await site.text('/');
  const address = html.match(/\becwidScriptUrl["']?\s*[:=]\s*["'](https:\/\/app\.multiscreenstore\.com\/script\.js\?([0-9]{1,16}))(?=&|["'])/);
  if (!address) refuse('SOURCE_HAS_NO_STORE', 'This site has no store with a valid public store address.');
  const [, scriptUrl, storeId] = address;
  const script = await site.text(scriptUrl);
  const origin = script.match(/\bapiBaseUrl["']?\s*[:=]\s*["'](https:\/\/[a-z0-9-]+-storefront-api\.ecwid\.com)(?=\/|["'])/)?.[1];
  const identity = { storeId, origin };
  const post = api(identity, options);
  const categories = tree(await post('catalog/categories'));
  if (categories.filter(c => !c.parentId).length >= STORES_CATEGORIES_MAX) refuse('CATEGORY_LIMIT_EXCEEDED');
  const page = catalogPage(await post('catalog', { pagination: { offset: 0, limit: 1 } }), '0');
  checkPage(page, 0, 1);
  if (!categories.length && !page.totalProductsCount) refuse('SOURCE_EMPTY', 'The store has no products.');
  const listingRequestsLowerBound = Math.max(1, Math.ceil(page.totalProductsCount / limit)) + categories.length;
  if (listingRequestsLowerBound > ceiling) budgetStop(sourceUrl, { listingRequestsLowerBound, ceiling }, 'listing');
  return { identity, listingRequestsLowerBound, ceiling };
}

// Never checkpoint this response or include response/error text in regional evidence.
function settings(data) {
  const profile = data.storeProfile?.value ?? data;
  const format = (profile.formats ?? data.formats)?.currencyFormat;
  const code = format?.currencyCode ?? format?.currency ?? format?.code ?? format;
  return {
    currency: typeof code === 'string' ? code.match(/\b[A-Z]{3}\b/)?.[0] : undefined,
    country: typeof profile.store?.country === 'string' ? profile.store.country.toUpperCase() : undefined,
    // Live shape (2026-12-21): "Europe/London (GMT+00)"; the zone name is the text before the bracket.
    timeZone: typeof profile.store?.timezone === 'string' ? profile.store.timezone.replace(/\s*\(.*$/, '').trim() : undefined,
  };
}

async function regional(sourceUrl, identity, options) {
  let language, values = {};
  try {
    const html = await createReader({ ...options, origin: sourceUrl }).text('/');
    const tag = html.match(/<html\b[^>]*>/i)?.[0];
    language = tag?.match(/\slang\s*=\s*["']?([a-z]{2})(?=-|["'\s>])/i)?.[1]?.toLowerCase();
  } catch (error) { if (['ROBOTS_DISALLOWED', 'SOURCE_BLOCKED', 'SOURCE_RATE_LIMITED'].includes(error.code)) throw error; }
  try { values = settings(await api(identity, options)('initial-data')); }
  catch (error) { if (['ROBOTS_DISALLOWED', 'SOURCE_BLOCKED', 'SOURCE_RATE_LIMITED'].includes(error.code)) throw error; }
  return {
    currency: { value: values.currency, evidence: 'formats.currencyFormat' },
    timeZone: values.timeZone ? { value: values.timeZone, evidence: 'store.timezone' }
      : inferTimeZone({ country: values.country, gmtOffset: null, evidence: 'store.timezone absent; store.country' }),
    country: { value: values.country, evidence: 'store.country' },
    language: { value: language, evidence: 'html lang' },
  };
}

function tree(response) {
  const rows = [], ids = new Set();
  function visit(nodes, ancestors) {
    if (!Array.isArray(nodes)) refuse('INVALID_CATEGORY_TREE');
    for (const node of nodes) {
      const id = String(node.id);
      if (!/^[1-9]\d*$/.test(id) || ids.has(id) || !node.name || node.depth !== ancestors.length) refuse('INVALID_CATEGORY_TREE');
      ids.add(id);
      const row = { id, name: node.name, slug: shape.slug(node.name + '-' + id), depth: node.depth,
        parentId: ancestors.at(-1)?.id, path: [...ancestors.map(c => c.name), node.name] };
      rows.push(row);
      visit(node.subcategories ?? [], [...ancestors, row]);
    }
  }
  // Live shape (2026-12-21, two stores): { items: [ { id, name, depth, slugs, subcategories } ] }.
  visit(response?.items, []);
  return rows;
}

function catalogPage(response, requestedId) {
  const page = response?.expandedCategories?.[0];
  if (String(page?.categoryInfo?.id) !== requestedId) refuse('INVALID_CATALOG', 'The storefront did not return the requested category.');
  return page;
}

function checkPage(page, offset, size, expected = page.totalProductsCount, seen = new Set()) {
  const { products, totalProductsCount: total } = page;
  if (!Array.isArray(products) || !Number.isSafeInteger(total) || total < 0) refuse('INVALID_CATALOG');
  if (total !== expected) refuse('CATALOG_CHANGED_DURING_READ');
  const required = Math.min(size, total - offset);
  if (products.length !== required) refuse(products.length < required ? 'CATALOG_PAGE_SHORT' : 'CATALOG_PAGE_OVERSIZED');
  for (const row of products) {
    const id = String(row.identifier?.productId);
    if (!/^[1-9]\d*$/.test(id)) refuse('INVALID_PRODUCT_ID');
    if (seen.has(id)) refuse('CATALOG_PAGE_OVERLAP');
    seen.add(id);
  }
}

function dimensions(row) {
  const prices = row.defaultOptionsOverrides?.pricesOverrides;
  const ids = new Set();
  return (row.options || []).map(option => {
    const id = String(option.optionId ?? option.id ?? option.name ?? '');
    const name = option.optionText ?? option.name ?? id;
    if (!id || ids.has(id)) refuse('INVALID_OPTION');
    ids.add(id);
    // A text, date, file or checkbox option cannot become a variant (decision D2). The refusal is
    // permanent for this catalog, so it names the product and option and never says "run again".
    if (!['SIZE', 'DROPDOWN', 'RADIO', 'SWATCHES'].includes(option.type)) {
      refuse('UNSUPPORTED_OPTION_TYPE', `product ${row.identifier?.productId ?? '?'} has a ${option.type} option "${name}" that cannot become a variant; use the standard import.`,
        { productId: row.identifier?.productId, optionType: option.type, option: name });
    }
    const entries = prices?.optionsChoicesWithModifiersAndTaxes?.filter(item => String(item.optionId) === id) || [];
    const choices = entries.flatMap(item => item.choices ?? item);
    if (!choices.length || !name) refuse('INVALID_OPTION');
    const keys = new Set();
    const values = choices.map(choice => {
      const key = String(choice.choiceId ?? '');
      if (!key || keys.has(key)) refuse('INVALID_OPTION');
      keys.add(key);
      const label = option.choices?.find(c => String(c.id ?? c.choiceId) === key);
      const name = choice.choiceName ?? label?.text ?? label?.name ?? label?.value ?? choice.text ?? choice.name ?? key;
      if (!name) refuse('INVALID_OPTION');
      return { key, name };
    });
    return { id, type: option.type, name, values };
  });
}

// Generate lazily so even a huge choice matrix stops at the request budget.
function* combinations(options, index = 0, selected = {}, choices = {}) {
  if (index === options.length) { yield { selected, choices }; return; }
  const { id, type, name, values } = options[index];
  for (const value of values) yield* combinations(options, index + 1,
    { ...selected, [id]: { type, choice: value.key } }, { ...choices, [name]: value.name });
}

function variant(answer, choices, hasOptions) {
  const stock = answer.variationOverrides;
  const prices = answer.pricesOverrides;
  if (!stock || !prices) refuse('INVALID_VARIANT');
  const shared = hasOptions && stock.isBaseProductQuantity === true;
  return {
    choices, sku: stock.sku, price: shape.decimal(prices.basePriceWithModifiersDiscount),
    compareAtPrice: shape.decimal(prices.strikethroughPrice?.price ?? prices.strikethroughPrice),
    inStock: typeof stock.isSoldOut === 'boolean' ? !stock.isSoldOut : null,
    shared, quantity: shared ? undefined : stock.quantity,
  };
}

async function readCatalog({ sourceUrl, identity, language, pages, options }) {
  const { storeId } = identity;
  const post = api(identity, options);
  const counts = { listingRequests: 0, ceiling, combinationRequests: 0, combinationBudget };
  async function cached(key, load) {
    if (pages.done.has(key)) return pages.done.get(key);
    const value = await load();
    await pages.save(key, value);
    return value;
  }
  const categories = await cached('categories:store=' + storeId, async () => tree(await post('catalog/categories')));
  const held = new Map(categories.map(c => [c.id, 0]));
  const products = new Map();
  async function page(list, offset) {
    if (++counts.listingRequests > ceiling) budgetStop(sourceUrl, counts, 'listing');
    const key = 'catalog:store=' + storeId + ';category=' + (list.id || 'all') + ';offset=' + offset + ';limit=' + limit;
    let data = pages.done.get(key);
    if (!data) {
      const { products, totalProductsCount } = catalogPage(await post('catalog', {
        ...(list.id ? { parentCategoryId: Number(list.id) } : {}), pagination: { offset, limit },
      }), list.id ?? '0');
      data = { products, totalProductsCount };
    }
    checkPage(data, offset, limit, list.total, list.seen);
    if (!pages.done.has(key)) await pages.save(key, data);
    list.total = data.totalProductsCount;
    for (const row of data.products) {
      const id = String(row.identifier.productId);
      if (products.has(id)) continue;
      const direct = new Set();
      for (const path of row.categoryPaths || []) {
        const ids = (path.categoryPath ?? path.path ?? path).map(c => String(c.id ?? c.categoryId ?? c)).filter(key => key !== '0');
        if (ids.length) direct.add(ids.at(-1));
      }
      for (const key of direct) {
        if (!held.has(key)) refuse('CATALOG_CHANGED_DURING_READ', 'A product references a category missing from the public tree. Check category visibility or use the standard import.');
        held.set(key, held.get(key) + 1);
      }
      products.set(id, { id, row, categories: [...direct].map(id => ({ id })) });
    }
  }
  async function rest(list) {
    for (let offset = limit; offset < list.total; offset += limit) await page(list, offset);
  }
  const full = { seen: new Set() };
  await page(full, 0);
  await rest(full);
  const lists = categories.map(c => ({ id: c.id, seen: new Set() }));
  for (const list of lists) await page(list, 0);
  for (const list of lists) if (held.get(list.id) < list.total) await rest(list);
  if (lists.some(list => held.get(list.id) !== list.total)) refuse('CATALOG_CHANGED_DURING_READ');
  if (!products.size) refuse('SOURCE_EMPTY', 'The store has no products.');

  const records = [];
  let verifiedPreset = false;
  for (const { id, row, categories } of products.values()) {
    const options = dimensions(row);
    if (options.length > shape.MAX_OPTIONS) refuse('TOO_MANY_OPTIONS');
    const defaults = row.defaultOptionsOverrides;
    const stock = defaults?.variationOverrides ?? row.variationOverrides;
    const base = { pricesOverrides: defaults?.pricesOverrides ?? row.pricesOverrides, variationOverrides: stock };
    const preset = row.preselectedOptions ?? defaults?.preselectedOptions;
    const variants = [], variations = new Set();
    const independent = stock?.isBaseProductQuantity === false && options.length > 0;
    if (!options.length) variants.push(variant(base, {}, false));
    else for (const { selected, choices } of combinations(options)) {
      if (++counts.combinationRequests > combinationBudget) budgetStop(sourceUrl, counts, 'combination');
      const pairs = Object.keys(selected).sort().map(k => encodeURIComponent(k) + '=' + encodeURIComponent(selected[k].choice)).join('&');
      const answer = await cached('overrides:store=' + storeId + ';product=' + id + ';sel=' + pairs,
        () => post('catalog/product/overrides', { productIdentifier: { type: 'PUBLISHED', productId: row.identifier.productId }, selectedOptions: selected, lang: language }));
      const variation = answer.variationOverrides;
      if (variation?.variationId != null) {
        const key = String(variation.variationId);
        if (variations.has(key)) refuse('VARIANT_SELECTION_IGNORED');
        variations.add(key);
      }
      if (independent && !verifiedPreset && options.every(({ id }) => String(preset?.[id]?.choice ?? preset?.[id]) === selected[id].choice)) {
        if (variation?.variationId == null || variation.sku !== stock.sku) refuse('VARIANT_SELECTION_IGNORED');
        verifiedPreset = true;
      }
      variants.push(variant(answer, choices, true));
    }
    if (independent && (!verifiedPreset || !variations.size)) refuse('VARIANT_SELECTION_IGNORED');
    const vendor = (stock?.attributes ?? row.variationOverrides?.attributes)?.find(a => a.type === 'BRAND')?.value;
    const images = (stock?.mediaItems ?? row.mediaItems ?? []).map(item => ({
      url: item.imageOriginalUrl ?? item.url ?? item.image?.url ?? item.image?.originalImageUrl ?? item.image?.original?.url ?? item.originalImageUrl,
      altText: item.altType === 'Fallback' ? undefined : item.alt,
    }));
    records.push(shape.assertProductRecord({ id, name: row.name, description: row.description, vendor, images,
      categories, optionNames: options.map(o => o.name), variants }));
  }
  return { records, categories, counts };
}

module.exports = { probe, regional, readCatalog };
