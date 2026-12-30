'use strict';

const platforms = require('../../../source-platforms');
const { createReader } = require('../../rp-quick-runtime/lib/public-read');
const shape = require('../../rp-quick-runtime/lib/source-shape');
const { knownTimeZone, inferTimeZone } = require('../../../lib/source-regional');

const ceiling = 500;
const limit = 100;
function stop(code, message = 'Use the standard import.', fields = {}) {
  throw Object.assign(new Error(message), { code, fields });
}

function regional(config) {
  const country = config.country_iso;
  const zone = config.time_zone?.display_name?.replace(/^\([^)]*\)\s*/, '').trim();
  return {
    currency: { value: config.currency?.format?.currency, evidence: 'currency.format.currency' },
    country: { value: country, evidence: 'country_iso' },
    language: { value: config.locale?.split('-')[0], locale: config.locale, evidence: 'locale' },
    timeZone: knownTimeZone(zone) ? { value: zone, evidence: 'time_zone.display_name' }
      : inferTimeZone({ country, gmtOffset: null, evidence: 'country_iso' }),
  };
}

function route(page, category) {
  return '/api/v2/products?page=' + page + '&per_page=' + limit +
    (category ? '&taxon_permalink=' + encodeURIComponent(category.permalink) : '');
}

async function probe(sourceUrl, options) {
  const site = createReader({ ...options, origin: sourceUrl });
  const home = await site.request('/');
  if (!home.ok) stop('SOURCE_UNREADABLE');
  const answers = { home: { status: home.status, headers: home.headers, body: home.text } };
  const input = { url: home.url, answers };
  const configs = new Map();
  for (const request of platforms.followUps(input)) {
    const response = await site.request(request.url, { accept: 'application/json' });
    const reduced = platforms.reduceAnswer(request, { status: response.status, body: response.text });
    answers[request.id] = reduced;
    if (response.status !== 200 || JSON.parse(reduced.body).store_status !== 'LIVE') continue;
    const config = JSON.parse(response.text);
    configs.set(request.id, { accountId: request.accountId, taxonomy: config.categories_taxonomy_id,
      regional: regional(config) });
  }
  const verdict = platforms.classify(input);
  const identity = verdict.platform === 'godaddy-builder' && verdict.result === 'supported'
    && configs.get(verdict.signals.at(-1));
  if (!identity) stop(configs.size ? 'SOURCE_STORE_UNCONFIRMED' : 'SOURCE_HAS_NO_STORE');
  const first = await site.json('https://' + identity.accountId + '.mysimplestore.com' + route(1));
  const count = first.total_count;
  if (!Number.isSafeInteger(count) || count < 0) stop('SOURCE_UNREADABLE');
  if (!count) stop('SOURCE_EMPTY');
  if (count > ceiling) stop('CATALOG_TOO_LARGE', 'Requires Import Operator. Import the GoDaddy store at ' +
    sourceUrl + ' with the standard import; quick mode refused it as CATALOG_TOO_LARGE (' + count +
    ' products over the ' + ceiling + ' ceiling).', { count, ceiling });
  return { identity, count };
}

async function list(reader, savedCount, category) {
  const rows = new Map();
  let count, pages;
  for (let n = 1; n === 1 || n <= pages; n++) {
    const page = await reader.json(route(n, category));
    if (n === 1) {
      count = page.total_count;
      if (!category && (count !== savedCount || count > ceiling || !count)) stop('CATALOG_CHANGED_DURING_READ');
      if (!Number.isSafeInteger(count) || count < 0 || count > ceiling) stop('CATALOG_PAGE_COUNT_MISMATCH');
      pages = Math.ceil(count / limit);
    }
    if (page.total_count !== count) stop('CATALOG_CHANGED_DURING_READ');
    if (page.pages !== pages || String(page.per_page) !== String(limit)) stop('CATALOG_PAGE_COUNT_MISMATCH');
    if (page.current_page !== n || !Array.isArray(page.products) ||
        page.products.length !== Math.min(limit, count - (n - 1) * limit)) stop('CATALOG_PAGE_SHORT');
    for (const item of page.products) {
      if (!item?.id) stop('CATALOG_PAGE_SHORT');
      const id = String(item.id);
      if (rows.has(id)) stop('CATALOG_DUPLICATE_PRODUCT');
      rows.set(id, item);
    }
  }
  if (rows.size !== count) stop('CATALOG_PAGE_SHORT');
  return rows;
}

function variant(row, tracked, options) {
  const price = shape.decimal(row.price);
  const sale = row['on_sale?'] === true && shape.decimal(row.sale_price);
  if (!price || Number(price.decimal) < 0 || (row['on_sale?'] && (!sale || Number(sale.decimal) < 0))) stop('variants_unverified');
  const discounted = sale && Number(sale.decimal) < Number(price.decimal);
  const choices = Object.fromEntries(options.map(option => {
    const matches = row.option_values.filter(v => option.id != null && v.option_type_id === option.id);
    if (matches.length !== 1) stop('variants_unverified');
    return [option.presentation || option.name, matches[0].presentation || matches[0].name];
  }));
  const inStock = row.in_stock === false ? false : tracked === true && row.in_stock === true ? true : null;
  return { choices, sku: row.sku, price: discounted ? sale : price, compareAtPrice: discounted ? price : undefined,
    inStock, quantity: inStock && Number.isSafeInteger(row.total_on_hand) && row.total_on_hand > 0 ? row.total_on_hand : undefined };
}

function media(address, account) {
  const url = String(address).split('/:/')[0];
  if (!url.startsWith('https://img1.wsimg.com/') || /[\\\s]/.test(url)) return;
  try {
    const parsed = new URL(url);
    if (parsed.pathname.startsWith('/isteam/ip/' + account + '/')) return parsed.href;
  } catch { /* omitted below */ }
}

function product(detail, item, identity, info) {
  if (detail?.id !== item.id || detail.slug !== item.slug) stop('detail_mismatch');
  if (detail.product_type !== 'physical') stop('unsupported_product_type');
  if (!detail.currency || detail.currency !== identity.regional.currency.value) stop('currency_mismatch');
  const options = detail.has_variants ? detail.option_types : [];
  const optionNames = options.map(o => o.presentation || o.name);
  if (typeof detail.has_variants !== 'boolean' || (detail.has_variants && !options.length) ||
      optionNames.some(n => !n) || new Set(optionNames).size !== options.length) stop('variants_unverified');
  const make = row => variant(row, detail.track_inventory, options);
  const variants = detail.has_variants ? detail.variants.map(make) : [make(detail)];
  const combinations = new Set(variants.map(v => JSON.stringify(v.choices)));
  if (combinations.size !== variants.length) stop('variants_unverified');
  const free = variants.filter(v => Number(v.price.decimal) === 0).map(v => Object.values(v.choices).join(' / ') || 'product');
  if (detail.has_variants && Number(variant(detail, false, []).price.decimal) === 0) free.unshift('product');
  const losses = [];
  if (free.length) losses.push({ code: 'zero_price_hidden', reason: 'Zero price for ' + free.join(', '), choices: free,
    action: 'In Business Manager, price each listed choice and show the product or keep it hidden before launch.' });
  if (/\bsubscri(ption|be)\b/i.test(detail.name)) losses.push({ code: 'subscription_not_carried', reason: 'Imported as a one-off purchase',
    action: 'In Business Manager, set up a subscription, reword as a one-off product or hide it before launch.' });
  const images = [], seen = new Set();
  let missing = 0;
  for (const asset of detail.assets?.length ? detail.assets : detail.master?.images || []) {
    if (seen.has(asset.id)) continue;
    if (asset.id != null) seen.add(asset.id);
    const url = media(asset.original_url, identity.accountId);
    if (url) images.push({ url, altText: item.assets?.find(a => a.id === asset.id)?.alt });
    else missing++;
  }
  if (missing) losses.push({ code: 'image_left_out', count: missing, reason: missing + ' unverified image(s)',
    action: 'Upload the missing images in Business Manager before launch.' });
  return shape.assertProductRecord({ ...info, id: info.sourceId, name: detail.name, description: detail.description,
    slug: item.slug, visible: !free.length, images, optionNames, variants, categories: [], losses });
}

function tree(nodes) {
  const map = new Map();
  function visit(node, parent) {
    if (!node.id || !node.name || map.has(String(node.id))) stop('INVALID_CATEGORY_TREE');
    const id = String(node.id);
    const parentId = parent || (node.parent_id && String(node.parent_id));
    map.set(id, { id, name: node.name, slug: shape.slug(node.name + '-' + id), parentId,
      permalink: node.permalink, relativeUrl: node.relative_url });
    for (const child of node.taxons || []) visit(child, id);
  }
  for (const node of nodes) visit(node);
  const out = [];
  function add(row) {
    if (row.path) return;
    if (row.visiting) stop('INVALID_CATEGORY_TREE');
    row.visiting = true;
    const parent = map.get(row.parentId);
    if (parent) add(parent);
    delete row.visiting;
    row.parentId = parent?.builtin ? undefined : parent?.id;
    row.depth = row.parentId ? parent.depth + 1 : 0;
    row.path = [...(row.parentId ? parent.path : []), row.name];
    if (!parent && /^all products$/i.test(row.name)) row.builtin = true;
    else out.push(row);
  }
  for (const node of map.values()) add(node);
  return out;
}

function respectPolicy(error) {
  if (['ROBOTS_DISALLOWED', 'SOURCE_BLOCKED', 'SOURCE_RATE_LIMITED'].includes(error.code)) throw error;
}

async function readCatalog({ sourceUrl, identity, count, options }) {
  if (!/^[a-f0-9-]{36}$/.test(identity.accountId)) stop('SOURCE_STORE_UNCONFIRMED');
  const reader = createReader({ ...options, origin: 'https://' + identity.accountId + '.mysimplestore.com' });
  const catalog = await list(reader, count);
  const products = new Map(), losses = [], skipped = { product: [] };
  function address(path) {
    try {
      const url = new URL(path || '/', sourceUrl);
      if (url.origin === new URL(sourceUrl).origin) return url.origin + url.pathname;
    } catch { /* fall back to the storefront */ }
    return sourceUrl;
  }
  for (const [sourceId, item] of catalog) {
    const info = { sourceId, name: item.name, sourceUrl: address(item.relative_url) };
    let detail;
    try {
      if (!item.slug || /^\.{1,2}$/.test(item.slug)) stop('detail_unreadable');
      detail = await reader.json('/api/v2/products/' + encodeURIComponent(item.slug));
      products.set(sourceId, product(detail, item, identity, info));
    } catch (error) {
      respectPolicy(error);
      const reason = !detail ? 'detail_unreadable' : ['detail_mismatch', 'unsupported_product_type', 'currency_mismatch'].includes(error.code) ? error.code : 'variants_unverified';
      const loss = { ...info, code: 'product_omitted', outcome: 'skipped', reason,
        ...(reason === 'unsupported_product_type' ? { productType: detail.product_type } : {}),
        action: 'In Business Manager, add the product from its source page or decide to drop it before launch.' };
      losses.push(loss);
      skipped.product.push(loss);
    }
  }
  const categories = identity.taxonomy == null ? [] : tree((await reader.json('/api/taxonomies/' +
    encodeURIComponent(identity.taxonomy) + '/taxons?per_page=10000')).taxons);
  const memberships = new Map();
  const filter = { code: 'category_filter_ignored', action: 'In Business Manager, assign products to the listed categories before launch.' };
  for (const category of categories) {
    try {
      if (!category.permalink) stop('missing_permalink');
      const members = await list(reader, count, category);
      for (const id of members.keys()) if (!catalog.has(id)) stop('unknown_product');
      memberships.set(category, [...members.keys()]);
    } catch (error) {
      respectPolicy(error);
      losses.push({ ...filter, scope: 'category', sourceId: category.id, name: category.name,
        sourceUrl: address(category.relativeUrl), reason: error.code || 'category_unreadable' });
    }
  }
  if (categories.length >= 2 && memberships.size && [...memberships.values()].every(ids => ids.length === count)) {
    losses.push({ ...filter, scope: 'store', sourceId: identity.accountId, name: 'All categories', sourceUrl,
      reason: 'No filter returned a subset of the catalog' });
  } else {
    for (const [category, ids] of memberships) {
      for (const id of ids) products.get(id)?.categories.push({ id: category.id, name: category.name });
    }
  }
  return { records: [...products.values()], categories, losses, skipped };
}

module.exports = { probe, readCatalog, product };
