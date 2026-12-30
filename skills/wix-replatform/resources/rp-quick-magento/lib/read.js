'use strict';

// Reading a public Magento / Adobe Commerce catalog, and nothing else.
//
// Magento publishes its whole storefront catalog on `POST /graphql` with no token -- the same
// endpoint the storefront's own JavaScript calls. This module sends three queries (`storeConfig`,
// `categories`, `products`) through the shared public reader's POST path, and turns the answers into
// the shared source shape. It decides nothing about Wix, writes no file and holds no credential.
//
// ⚠️ The `Store` header is never assumed. On a live multi-store site, sending `Store: default`
// answered with a DIFFERENT store view (say `other_store`) instead of refusing, which would import
// another market's catalog, currency and prices in silence. The reader asks the storefront which view
// it is, locks onto that answer, and blocks on a mismatch. See `resolveStoreView`.
const publicRead = require('../../rp-quick-runtime/lib/public-read.js');
const shape = require('../../rp-quick-runtime/lib/source-shape.js');

const GRAPHQL_PATH = '/graphql';
// Magento's own page sizes. Categories are small records; products carry variants and images, and 20
// is what the storefront itself asks for.
const CATEGORY_PAGE_SIZE = 50;
const PRODUCT_PAGE_SIZE = 20;
// A catalog larger than this is not a quick import: the read alone outlasts the one command, and the
// store is better served by the standard path. Named rather than silently truncated.
const MAX_PRODUCT_PAGES = 400;
// Product types this reader maps. Everything else (bundle, grouped, gift card) is set aside with its
// SKU rather than guessed into a shape Wix would take but the merchant never priced.
const SINGLE_VARIANT_TYPES = new Set(['SimpleProduct', 'VirtualProduct', 'DownloadableProduct']);
const CONFIGURABLE_TYPE = 'ConfigurableProduct';

// A GraphQL answer that carries `errors[]` is a failure even with HTTP 200, and its message is the
// whole diagnosis ("Requested store is not found"). It is never retried: a refused query does not
// become accepted.
class MagentoQueryError extends Error {
  constructor({ message, detail }) {
    super(`${message}${detail ? `: ${detail}` : ''}`);
    this.name = 'MagentoQueryError'; this.code = 'SOURCE_MALFORMED';
  }
}
// The one exception: a product whose type the store's GraphQL cannot resolve (often a third-party
// product type). Magento answers `null` for that item, one error naming its place, and every other
// product on the page in full. False when anything else is wrong, or a missing item has no such error.
const UNREADABLE_TYPE = /^Concrete type for ProductInterface not implemented\.?$/i;
function onlyUnreadableItems(answer) {
  const items = answer.data && answer.data.products && answer.data.products.items;
  if (!Array.isArray(items)) return false;
  const places = new Set();
  for (const error of answer.errors) {
    const at = error && Array.isArray(error.path) ? error.path : [];
    if (!UNREADABLE_TYPE.test(String(error && error.message)) || at.length !== 3 || at[0] !== 'products' || at[1] !== 'items' || items[at[2]] !== null) return false;
    places.add(at[2]);
  }
  return items.every((item, index) => item !== null || places.has(index));
}
// The storefront answered as a store view we did not ask for. Blocking is the point: importing a
// catalog we cannot name is the failure this guards against.
class StoreViewMismatchError extends Error {
  constructor({ asked, served }) {
    super(`this storefront answered as the store view "${served}", not "${asked}"; quick mode imports only a view it can name. Set MAGENTO_STORE_VIEW=${served} in config/source.magento.env, or use the standard import`);
    this.name = 'StoreViewMismatchError'; this.code = 'SOURCE_STORE_VIEW_MISMATCH';
    this.asked = asked; this.served = served;
  }
}
// A product priced in a currency other than the store's. Amounts are never converted: the run stops
// before anything priced is written, naming both currencies.
class CurrencyMismatchError extends Error {
  constructor({ expected, found, sku, page }) {
    super(`product ${sku} (products page ${page}) is priced in ${found}, but this store's currency is ${expected}; quick mode never converts prices. Use the standard import`);
    this.name = 'CurrencyMismatchError'; this.code = 'SOURCE_CURRENCY_MISMATCH';
    this.expected = expected; this.found = found; this.sku = sku; this.page = page;
  }
}

// The smallest question that answers "which store view is this?", asked before anything else and
// with no `Store` header.
const STORE_VIEW_QUERY = `{ storeConfig { store_code } }`;
const STORE_CONFIG_QUERY = `{ storeConfig { store_code store_name base_currency_code default_display_currency_code locale weight_unit timezone } }`;
// `timezone` is present on every live store checked, but a Magento whose schema predates it would
// refuse the whole query over one field. The fallback keeps the run, and the time zone is then simply
// a value this source does not state.
const STORE_CONFIG_QUERY_BASIC = `{ storeConfig { store_code store_name base_currency_code default_display_currency_code locale weight_unit } }`;
const CATEGORY_QUERY = `query Categories($pageSize: Int!, $currentPage: Int!) {
  categories(filters: {}, pageSize: $pageSize, currentPage: $currentPage) {
    total_count
    page_info { current_page total_pages }
    items { uid name url_path path level product_count }
  }
}`;
// `sort` is what makes paging stable: without it Magento orders by relevance, and a catalog read over
// several minutes can hand back the same product twice and never hand back another.
const PRODUCT_QUERY = `query Products($pageSize: Int!, $currentPage: Int!) {
  products(filter: {}, pageSize: $pageSize, currentPage: $currentPage, sort: { name: ASC }) {
    total_count
    page_info { current_page total_pages }
    items {
      __typename
      uid sku name url_key created_at stock_status
      description { html }
      image { url label }
      media_gallery { url label }
      categories { uid name }
      price_range { minimum_price { regular_price { value currency } final_price { value } } }
      ... on ConfigurableProduct {
        configurable_options { label attribute_code values { label } }
        variants {
          attributes { code label }
          product { sku stock_status price_range { minimum_price { regular_price { value } final_price { value } } } }
        }
      }
    }
  }
}`;

// Magento's Page Builder stores its content as a wrapper element whose inner markup is HTML-escaped,
// so `description.html` arrives as `<div data-content-type="html">&lt;p&gt;…&lt;/p&gt;</div>`.
// Handing that to the shared HTML converter publishes the tags as visible text, which is what a live
// store's descriptions do today. Decoded exactly once, and only inside that wrapper: an ordinary
// description that genuinely shows an escaped tag keeps it.
function decodePageBuilder(html) {
  const raw = String(html == null ? '' : html);
  if (!/data-content-type=/.test(raw) || !/&lt;/.test(raw)) return raw;
  return raw.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&');
}

const stockOf = (value) => (value === 'IN_STOCK' ? true : value === 'OUT_OF_STOCK' ? false : null);
const priceOf = (range) => {
  const minimum = (range && range.minimum_price) || {};
  const regular = minimum.regular_price && minimum.regular_price.value;
  const final = minimum.final_price && minimum.final_price.value;
  const price = Number.isFinite(final) ? final : regular;
  if (!Number.isFinite(price)) return null;
  // A final price below the regular one is a live discount: Wix takes the selling price plus what it
  // was. Equal prices are not a discount, and a zero sale price is not one either.
  const compareAt = Number.isFinite(regular) && Number.isFinite(final) && regular > final && final > 0 ? regular : undefined;
  return { price, ...(compareAt === undefined ? {} : { compareAtPrice: compareAt }) };
};
const currencyOf = (range) => {
  const code = range && range.minimum_price && range.minimum_price.regular_price && range.minimum_price.regular_price.currency;
  return code ? String(code).toUpperCase() : null;
};

function imagesOf(item) {
  const gallery = Array.isArray(item.media_gallery) ? item.media_gallery : [];
  const rows = gallery.length ? gallery : (item.image && item.image.url ? [item.image] : []);
  const seen = new Set();
  return rows
    .map((entry) => ({ url: entry && entry.url, altText: entry && entry.label ? shape.text(entry.label) : undefined }))
    .filter((image) => image.url && !seen.has(image.url) && seen.add(image.url));
}

// One catalog item -> one source product record, or a note saying why it was set aside. Nothing is
// guessed: a type this reader does not map, a product with no readable price, or more option sets
// than Wix Stores takes is named with its SKU, never approximated.
function toProductRecord(item) {
  const sourceId = item.sku || item.uid;
  const aside = (reason) => ({ note: { sourceId: String(sourceId), url: item.url_key ? `/${item.url_key}` : null, kind: 'product', reason } });
  const base = {
    id: String(sourceId),
    slug: shape.slug(item.url_key || item.name),
    name: shape.text(item.name),
    ...(item.description && item.description.html ? { description: decodePageBuilder(item.description.html) } : {}),
    ...(item.sku ? { sku: String(item.sku) } : {}),
    ...(item.created_at ? { publishedAt: String(item.created_at).replace(' ', 'T') + 'Z' } : {}),
    images: imagesOf(item),
    tags: [],
    categories: (item.categories || []).filter((entry) => entry && entry.uid).map((entry) => ({ id: String(entry.uid), name: entry.name ? shape.text(entry.name) : undefined })),
  };
  if (SINGLE_VARIANT_TYPES.has(item.__typename)) {
    const money = priceOf(item.price_range);
    if (!money) return aside('the product states no public price');
    return { record: { ...base, optionNames: [], variants: [{ ...money, ...(item.sku ? { sku: String(item.sku) } : {}), inStock: stockOf(item.stock_status), choices: {} }] } };
  }
  if (item.__typename === CONFIGURABLE_TYPE) {
    const options = (item.configurable_options || []).filter((option) => option && option.label);
    if (options.length > shape.MAX_OPTIONS) return aside(`the product has ${options.length} option sets; Wix Stores takes ${shape.MAX_OPTIONS}`);
    const labelByCode = new Map(options.map((option) => [String(option.attribute_code), shape.text(option.label)]));
    const optionNames = options.map((option) => shape.text(option.label));
    // A configurable product is written whole or not at all: written with only its readable variants
    // it silently loses an option value, and written as a simple product it silently loses its options.
    const variants = []; const unreadable = [];
    for (const variant of item.variants || []) {
      const sku = variant.product && variant.product.sku ? String(variant.product.sku) : '(no SKU)';
      const money = priceOf(variant.product && variant.product.price_range);
      if (!money) { unreadable.push(`${sku}: no stated price`); continue; } // never priced at zero
      const choices = {};
      for (const attribute of variant.attributes || []) {
        const name = labelByCode.get(String(attribute.code));
        if (name) choices[name] = shape.text(attribute.label);
      }
      if (optionNames.some((name) => !choices[name])) { unreadable.push(`${sku}: does not answer every option`); continue; }
      variants.push({ ...money, ...(variant.product && variant.product.sku ? { sku: String(variant.product.sku) } : {}), inStock: stockOf(variant.product && variant.product.stock_status), choices });
    }
    if (unreadable.length) return aside(`the configurable product has variants this adapter cannot read (${unreadable.join('; ')}); it is set aside whole rather than written without them`);
    if (!variants.length) return aside('the configurable product states no variant; it is not written as a product without its options');
    return { record: { ...base, optionNames, variants } };
  }
  return aside(`this adapter reads simple, virtual, downloadable and configurable products; this one is ${item.__typename}`);
}

function createMagentoReader(sourceUrl, options = {}) {
  const { storeView = null, ...readerOptions } = options;
  const reader = publicRead.createReader({ origin: sourceUrl, postPath: GRAPHQL_PATH, ...readerOptions });
  // The view this storefront answered as. Resolved once, then sent on every later call so a
  // load-balanced host cannot switch views half way through a read.
  let resolvedView = null;
  let askedView = storeView;

  // `label` names the query and page in a refusal, so a failed page says which one it was.
  // `allowUnreadable` lets a product page through when its only errors are unreadable products.
  async function query(document, variables, label = null, { allowUnreadable = false } = {}) {
    const answer = await reader.postJson(
      { query: document, ...(variables ? { variables } : {}) },
      { headers: resolvedView ? { Store: resolvedView } : {} },
    );
    const where = label ? ` (${label})` : '';
    if (answer && Array.isArray(answer.errors) && answer.errors.length && !(allowUnreadable && onlyUnreadableItems(answer))) {
      throw new MagentoQueryError({ message: `the store refused the query${where}`, detail: String(answer.errors[0] && answer.errors[0].message || '').slice(0, 200) });
    }
    if (!answer || !answer.data) throw new MagentoQueryError({ message: `/graphql answered without data${where}` });
    return answer.data;
  }

  // The first call sends no `Store` header on purpose: the question is which view this storefront
  // serves, and naming one in the question is how the wrong answer gets accepted.
  async function resolveStoreView() {
    if (resolvedView) return resolvedView;
    const data = await query(STORE_VIEW_QUERY);
    const config = data.storeConfig || {};
    const served = config.store_code ? String(config.store_code) : null;
    if (!served) throw new MagentoQueryError({ message: 'storeConfig states no store_code; the view cannot be named' });
    if (askedView && askedView !== served) throw new StoreViewMismatchError({ asked: askedView, served });
    resolvedView = served;
    return resolvedView;
  }

  async function storeConfig() {
    await resolveStoreView();
    let data;
    try { data = await query(STORE_CONFIG_QUERY); }
    catch (error) {
      if (!(error instanceof MagentoQueryError) || !/timezone|Cannot query field/i.test(error.message)) throw error;
      data = await query(STORE_CONFIG_QUERY_BASIC);
    }
    const config = data.storeConfig || {};
    if (resolvedView && config.store_code && String(config.store_code) !== resolvedView) {
      throw new StoreViewMismatchError({ asked: resolvedView, served: String(config.store_code) });
    }
    return config;
  }

  // Every category the store publishes, flat. Magento states a parent in `path`; the shared source
  // shape is flat for every quick platform, so the tree is flattened and the nesting is reported as a
  // field with no destination rather than invented here.
  async function readCategories() {
    await resolveStoreView();
    const rows = []; let page = 1; let totalPages = 1; let total = null;
    do {
      const data = await query(CATEGORY_QUERY, { pageSize: CATEGORY_PAGE_SIZE, currentPage: page }, `categories currentPage ${page}`);
      const result = data.categories || {};
      if (total === null) total = Number(result.total_count) || 0;
      totalPages = Number(result.page_info && result.page_info.total_pages) || 1;
      for (const item of result.items || []) {
        // The root ("Default Category", level 1) is Magento's container, not a category a shopper sees.
        if (!item || !item.uid || !item.name || Number(item.level) <= 1) continue;
        rows.push({ id: String(item.uid), name: shape.text(item.name), slug: shape.slug(item.url_path || item.name) });
      }
      page += 1;
    } while (page <= totalPages);
    return { categories: rows, statedTotal: total };
  }

  // Every product, paged under a stable sort. `onPage` saves each page as it is read, so an extract
  // stopped at a time limit resumes from the next page instead of reading the catalog again.
  // `expectedCurrency` is the store's own: a product priced in any other stops the read.
  async function readProducts({ done = new Map(), onPage = async () => {}, expectedCurrency = null } = {}) {
    await resolveStoreView();
    const records = []; const notes = [];
    let page = 1; let totalPages = 1; let statedTotal = null; let currency = null;
    do {
      const key = `products:${page}`;
      // A page already saved by an earlier, interrupted extract comes back from the checkpoint --
      // its rows AND what it knew about the rest of the catalog, so a resumed read still knows how
      // many pages are left instead of stopping at the first cached one.
      // A saved page checked against another currency than this run's is read again, never reused: a store
      // that changed currency between two runs would otherwise publish the old page's prices under
      // the new one.
      const saved = typeof done.get === 'function' ? done.get(key) : null;
      const savedCurrencyOk = !saved || (saved.checkedCurrency ?? null) === (expectedCurrency ?? null);
      if (saved && Array.isArray(saved.rows) && savedCurrencyOk) {
        records.push(...saved.rows);
        for (const note of saved.notes || []) notes.push(note);
        totalPages = Number(saved.totalPages) || totalPages;
        statedTotal ??= saved.statedTotal ?? null;
        currency ||= saved.currency || null;
        page += 1;
        continue;
      }
      const data = await query(PRODUCT_QUERY, { pageSize: PRODUCT_PAGE_SIZE, currentPage: page }, `products currentPage ${page}`, { allowUnreadable: true });
      const result = data.products || {};
      if (statedTotal === null) statedTotal = Number(result.total_count) || 0;
      totalPages = Number(result.page_info && result.page_info.total_pages) || 1;
      if (totalPages > MAX_PRODUCT_PAGES) {
        const error = new Error(`this catalog is ${totalPages} pages of ${PRODUCT_PAGE_SIZE}; quick mode reads at most ${MAX_PRODUCT_PAGES}. Use the standard import`);
        error.code = 'SOURCE_TOO_LARGE';
        throw error;
      }
      const pageRows = []; const pageNotes = [];
      for (const [index, item] of (result.items || []).entries()) {
        if (item === null) {
          // The store gives no name or SKU for it, so its place in the name-sorted catalog names it.
          const position = (page - 1) * PRODUCT_PAGE_SIZE + index + 1;
          const before = result.items[index - 1]; const after = result.items[index + 1];
          const near = [before && before.name && `after "${shape.text(before.name)}"`, after && after.name && `before "${shape.text(after.name)}"`].filter(Boolean).join(' and ');
          pageNotes.push({ sourceId: `position-${position}`, url: null, kind: 'product', reason: `the store's own feed cannot return product ${position} in name order${near ? ` (${near})` : ''}; add it to Wix by hand` });
          continue;
        }
        if (!item || !item.sku) continue;
        const itemCurrency = currencyOf(item.price_range);
        if (expectedCurrency && itemCurrency && itemCurrency !== expectedCurrency) throw new CurrencyMismatchError({ expected: expectedCurrency, found: itemCurrency, sku: String(item.sku), page });
        currency ||= itemCurrency;
        const mapped = toProductRecord(item);
        if (mapped.note) pageNotes.push(mapped.note); else pageRows.push(mapped.record);
      }
      records.push(...pageRows); notes.push(...pageNotes);
      await onPage(key, { rows: pageRows, notes: pageNotes, totalPages, statedTotal, currency, checkedCurrency: expectedCurrency });
      page += 1;
    } while (page <= totalPages);
    return { records, notes, statedTotal, currency };
  }

  return {
    reader, query, storeConfig, resolveStoreView, readCategories, readProducts,
    storeViewServed: () => resolvedView,
    GRAPHQL_PATH,
  };
}

module.exports = {
  createMagentoReader, decodePageBuilder, toProductRecord, priceOf, stockOf, currencyOf, imagesOf,
  MagentoQueryError, StoreViewMismatchError, CurrencyMismatchError,
  GRAPHQL_PATH, CATEGORY_PAGE_SIZE, PRODUCT_PAGE_SIZE, MAX_PRODUCT_PAGES,
  STORE_VIEW_QUERY, STORE_CONFIG_QUERY, STORE_CONFIG_QUERY_BASIC, CATEGORY_QUERY, PRODUCT_QUERY,
};
