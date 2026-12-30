'use strict';

const platforms = require('../../../source-platforms');
const { createReader } = require('../../rp-quick-runtime/lib/public-read');
const shape = require('../../rp-quick-runtime/lib/source-shape');
const { inferTimeZone } = require('../../../lib/source-regional');
const { LIMITS } = require('../../rp-target-wix/lib/selection-route');
const { userAgent, singleOrigin } = require('../quick-mode.json');

const ceiling = 500;
const limit = 100;
function stop(code, fields = {}) {
  throw Object.assign(new Error(code), { code, fields });
}

function prompt(url, error, late) {
  const start = 'Requires Import Operator. ';
  const store = 'the Square Online store at ' + url;
  const same = "the same Wix site, named in this result's destination.";
  if (error.code === 'SOURCE_BLOCKED') return start + 'Quick mode was refused by ' + store +
    ' (' + error.signal + ')' + (late ? '; nothing was imported. Run the standard import into ' + same : '; import it with the standard import.');
  if (error.code === 'SOURCE_STORE_CHANGED') return start + 'The Square Online store at ' + url +
    ' changed after this import was planned (SOURCE_STORE_CHANGED: ' + error.detail +
    '); nothing was imported. Running the same command again stops the same way. Check that the address is still the right store, then run the standard import into ' + same;
  if (late) return start + 'Quick mode stopped reading ' + store + ' (' + error.code +
    '); nothing was imported. Run the same command again. If it stops again, run the standard import into ' + same;
  if (error.code === 'SOURCE_ORIGIN_CHANGED') return start + 'The Square Online store at ' + url +
    ' redirects its catalog to another address (SOURCE_ORIGIN_CHANGED); import it with the standard import.';
  if (error.code === 'CATALOG_TOO_LARGE') return start + 'Import ' + store + ' with the standard import; quick mode refused it as CATALOG_TOO_LARGE (' +
    error.fields.count + ' products over the ' + ceiling + ' ceiling).';
  return start + 'Cannot read ' + store + '. Use the standard import.';
}

function identify(home) {
  const input = { url: home.url, answers: { home: { status: home.status, body: home.text, headers: home.headers } } };
  const request = platforms.followUps(input).find(r => r.id === 'square-online-catalog');
  const currency = home.text.match(/"currency"\s*:\s*"([A-Z]{3})"/)?.[1];
  const country = home.text.match(/"country"\s*:\s*"([A-Z]{2})"/)?.[1];
  const locale = home.text.match(/"locale"\s*:\s*"([a-zA-Z_-]+)"/)?.[1].replaceAll('_', '-');
  const regional = {
    currency: { value: currency, evidence: 'currency' },
    country: { value: country, evidence: 'country' },
    language: { value: locale?.split('-')[0], locale, evidence: 'locale' },
    timeZone: inferTimeZone({ country, gmtOffset: null, evidence: 'country' }),
  };
  return { input, request, identity: { uid: request?.uid, sid: request?.sid, regional } };
}

function route(identity, kind, page) {
  return '/app/store/api/v28/editor/users/' + identity.uid + '/sites/' + identity.sid + '/' + kind +
    '?page=' + page + '&per_page=100' + (kind === 'products' ? '&include=skus,images,categories,options,discounts' : '');
}

async function probe(sourceUrl, options) {
  const reader = createReader({ ...options, origin: sourceUrl, userAgent, singleOrigin });
  const home = await reader.request('/');
  const { input, request, identity } = identify(home);
  if (!request) stop('SOURCE_NOT_SUPPORTED');
  if (!identity.regional.currency.value) stop('SOURCE_CURRENCY_UNKNOWN');
  const origin = new URL(home.url).origin;
  const response = await reader.request(origin + route(identity, 'products', 1), { accept: 'application/json' });
  const answer = platforms.reduceAnswer(request, { status: response.status, url: response.url, body: response.text });
  input.answers[request.id] = answer;
  const verdict = platforms.classify(input);
  if (verdict.platform !== 'weebly-square-online' || verdict.result !== 'supported') stop('SOURCE_HAS_NO_STORE');
  const count = JSON.parse(answer.body).total;
  if (!Number.isSafeInteger(count) || count < 1) stop('SOURCE_UNREADABLE');
  if (count > ceiling) stop('CATALOG_TOO_LARGE', { count, ceiling });
  return { identity, origin, count };
}

async function list(reader, identity, kind, saved) {
  const rows = new Map();
  let total, pages;
  for (let page = 1; page === 1 || page <= pages; page++) {
    const body = await reader.json(route(identity, kind, page));
    const p = body?.meta?.pagination;
    if (!Number.isSafeInteger(p?.total) || p.total < 0) stop('CATALOG_PAGE_COUNT_MISMATCH');
    total ??= p.total;
    if (p.total !== total || (kind === 'products' && total !== saved)) stop('CATALOG_CHANGED_DURING_READ');
    pages = Math.ceil(total / limit);
    const empty = kind === 'categories' && total === 0 && p.total_pages === 1;
    if (p.per_page !== limit || (!empty && p.total_pages !== pages)) stop('CATALOG_PAGE_COUNT_MISMATCH');
    if (p.current_page !== page || !Array.isArray(body.data) || p.count !== body.data.length ||
        p.count !== Math.min(limit, total - (page - 1) * limit)) stop('CATALOG_PAGE_SHORT');
    for (const row of body.data) {
      if (!row?.id) stop('CATALOG_PAGE_SHORT');
      const id = String(row.id);
      if (rows.has(id)) stop(kind === 'products' ? 'CATALOG_DUPLICATE_PRODUCT' : 'CATALOG_DUPLICATE_CATEGORY');
      rows.set(id, row);
    }
  }
  if (rows.size !== total) stop('CATALOG_PAGE_SHORT');
  return rows;
}

function tree(rows) {
  const ordered = new Map(), visiting = new Set();
  function add(id) {
    const row = rows.get(id);
    if (!row || row.published === false || ordered.has(id)) return;
    if (visiting.has(id)) stop('CATALOG_PAGE_COUNT_MISMATCH');
    visiting.add(id);
    const parent = String(row.parent);
    add(parent);
    visiting.delete(id);
    ordered.set(id, { id, name: row.name, slug: shape.slug(row.name + '-' + id),
      parentId: ordered.get(parent)?.id, depth: (ordered.get(parent)?.depth ?? -1) + 1,
      path: [ordered.get(parent)?.path, row.name].filter(Boolean).join(' > ') });
  }
  for (const id of rows.keys()) add(id);
  return ordered;
}

function media(raw, uid) {
  if (typeof raw !== 'string' || /[\\\s]/.test(raw) || !/^https:\/\/\d+\.cdn\d+\.editmysite\.com\/uploads\//.test(raw)) return;
  try {
    const url = new URL(raw);
    if (url.hostname.split('.')[0] === uid && url.pathname.startsWith('/uploads/') && url.pathname.includes('/' + uid + '/')) {
      return url.origin + url.pathname;
    }
  } catch { /* count as omitted */ }
}

// Wix Stores keeps a stock count from 0 to 99,999 (`rp-target-wix/lib/stores-inventory.js`).
const WIX_MAX_QUANTITY = 99999;

function variant(sku, names, plain, losses) {
  const { regular, sale } = sku.price || {};
  const price = shape.decimal(regular);
  if (!price || regular < 0) stop('variants_unverified');
  const discounted = typeof sale === 'number' && sale > 0 && sale < regular;
  const choices = Object.fromEntries(names.map(name => {
    if (plain) return [name, sku.name?.trim()];
    const matches = (sku.option_choices?.data || []).filter(item => item.name === name);
    if (new Set(matches.map(item => item.choice)).size !== 1) stop('variants_unverified');
    return [name, matches[0].choice?.replace(/<#[\da-f]{6}>$/i, '').trim()];
  }));
  const tracked = sku.sold_out === true ? false : sku.sold_out === false && sku.inventory_tracking_enabled === true ? true : null;
  // A count above what Wix can hold (merchants type 9999999999 for "never runs out") is not a count
  // Wix can store: it is written in stock with no count and listed, separately from unknown stock.
  const overLimit = tracked === true && typeof sku.inventory === 'number' && sku.inventory > WIX_MAX_QUANTITY;
  const inStock = overLimit ? null : tracked;
  if (overLimit) {
    losses.push({ code: 'stock_over_limit', variantId: String(sku.id), choice: Object.values(choices).join(' / ') || 'product',
      sourceQuantity: sku.inventory, reason: "Source quantity exceeds Wix's limit", action: 'Confirm or set stock before launch.' });
  } else if (tracked === null) {
    losses.push({ code: 'stock-assumed-in-stock', variantId: String(sku.id),
      reason: 'Stock not stated', action: 'Confirm or set stock in Business Manager before launch.' });
  }
  return { id: sku.id, sku: sku.sku, choices, price: discounted ? shape.decimal(sale) : price,
    compareAtPrice: discounted ? price : undefined, inStock,
    quantity: inStock && Number.isSafeInteger(sku.inventory) && sku.inventory > 0 ? sku.inventory : undefined };
}

function product(row, info, uid, categories) {
  if (!['1', '2', '3'].includes(row.variation_type)) stop('unknown_variation_type', { variationType: row.variation_type });
  if (row.product_type !== 'physical') stop('unsupported_product_type');
  if (row.only_subscribable) stop('subscription_only');
  const skus = [...(row.skus?.data || [])].sort((a, b) => a.display_order - b.display_order);
  if (skus.some(s => s.has_buyer_controlled_price)) stop('buyer_controlled_price');
  const plain = skus.length > 1 && row.variation_type === '3';
  const optionNames = skus.length <= 1 ? [] : plain ? ['Options'] : (row.options?.data || []).map(o => o.name);
  if ((skus.length > 1 && !optionNames.length) || optionNames.some(n => !n?.trim()) ||
      new Set(optionNames).size !== optionNames.length || skus.length > LIMITS.variants) stop('variants_unverified');
  const losses = [];
  const variants = skus.map(s => variant(s, optionNames, plain, losses));
  if (new Set(variants.map(v => JSON.stringify(v.choices))).size !== variants.length ||
      optionNames.some(n => new Set(variants.map(v => v.choices[n])).size > LIMITS.choicesPerOption)) stop('variants_unverified');
  if (plain) losses.push({ code: 'option_name_assigned', reason: 'Unnamed choices grouped under Options',
    action: 'In Business Manager, rename the option before launch if the label does not fit.' });
  const free = variants.filter(v => Number(v.price.decimal) === 0).map(v => Object.values(v.choices).join(' / ') || 'product');
  if (free.length) losses.push({ code: 'zero_price_hidden', choices: free, reason: 'Zero price for ' + free.join(', '),
    action: 'In Business Manager, price and show the product or keep it hidden before launch.' });
  if (row.price?.high_with_modifiers != null && row.price.high_with_modifiers !== row.price.high) {
    losses.push({ code: 'modifiers_not_carried', reason: 'Price changes with add-ons',
      action: 'In Business Manager, add extras as options or custom text, or hide the product before launch.' });
  }
  const urls = new Set(), missing = new Set();
  for (const image of [...(row.images?.data || []), ...skus.flatMap(s => s.images || [])]) {
    const url = media(image.absolute_url, uid);
    if (url) urls.add(url);
    else missing.add(image.absolute_url);
  }
  if (missing.size) losses.push({ code: 'image_left_out', count: missing.size, reason: missing.size + ' unverified image(s)',
    action: 'Upload missing images in Business Manager before launch.' });
  return shape.assertProductRecord({ ...info, id: info.sourceId, description: row.short_description,
    slug: row.site_link?.match(/(?:^|\/)product\/([^/]+)\//)?.[1], visible: !free.length,
    images: [...urls].map(url => ({ url })), optionNames, variants, losses,
    categories: [...new Set((row.categoryIds || []).map(String))].filter(id => categories.has(id))
      .map(id => ({ id, name: categories.get(id).name })) });
}

async function readCatalog({ sourceUrl, identity, origin, count, options }) {
  const reader = createReader({ ...options, origin, fixedOrigin: origin, userAgent, singleOrigin });
  const { identity: current } = identify(await reader.request('/'));
  const currency = current.regional.currency.value;
  const planned = identity.regional.currency.value;
  const change = current.uid !== identity.uid ? ['account', 'another Square account'] :
    current.sid !== identity.sid ? ['site', 'another Square site'] :
      currency !== planned ? ['currency', 'currency ' + planned + ', now ' + (currency || 'not stated')] : null;
  if (change) throw Object.assign(new Error('Store changed'), { code: 'SOURCE_STORE_CHANGED', fields: { changed: change[0] }, detail: change[1] });
  const products = await list(reader, identity, 'products', count);
  const categories = tree(await list(reader, identity, 'categories'));
  const records = [], losses = [], skipped = { product: [] }, discounts = new Set();
  for (const [sourceId, row] of products) {
    for (const d of row.discounts?.data || []) {
      if (discounts.has(d.id)) continue;
      discounts.add(d.id);
      losses.push({ code: 'discount_not_carried', name: d.name, sourceId: String(d.id), sourceUrl,
        kind: d.discount_type, percentage: d.percentage, amount: d.amount_money?.amount,
        currency: d.amount_money?.currency, allProducts: d.all_products, reason: 'Discount not imported. Shoppers may pay full price',
        action: 'In Business Manager, recreate under Marketing → Discounts or decide to drop it before launch.' });
    }
    const info = { sourceId, sourceUrl: row.absolute_site_link || sourceUrl, name: row.name };
    try { records.push(product(row, info, identity.uid, categories)); }
    catch (error) {
      if (!error.fields && !(error instanceof shape.SourceShapeError)) throw error;
      const loss = { ...info, code: 'product_omitted', outcome: 'skipped', ...error.fields,
        reason: error instanceof shape.SourceShapeError ? 'variants_unverified' : error.code,
        action: 'In Business Manager, add the product from its source page before launch or decide not to sell it.' };
      losses.push(loss);
      skipped.product.push(loss);
    }
  }
  return { records, categories: [...categories.values()], losses, skipped };
}

module.exports = { probe, readCatalog, prompt };
