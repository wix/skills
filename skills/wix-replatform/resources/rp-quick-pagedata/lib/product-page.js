'use strict';

// One product page -> one product in the shared quick source shape, from the structured product data
// the page publishes for search engines (schema.org JSON-LD). Pure: no network, no clock.
//
// ⚠️ Only JSON-LD is read. The visible page, its layout and its CSS classes are never read: a price
// a store shows only in its layout is a price this reader does not have, and the trial (preflight)
// sends that store to the standard import instead.
//
// What a page states becomes a record; what it does not state is left out, never guessed:
//   name, description, SKU, brand   Product / ProductGroup, as stated
//   price, currency                 offers: one Offer, an array of them, or an AggregateOffer
//   options                         ProductGroup.variesBy + hasVariant[], each variant with its price
//   stock                           offers.availability; unstated -> inStock: null (the shared
//                                   `stock-assumed-in-stock` recovery)
//   images                          image, in source order
//   category                        BreadcrumbList: the item before the product; flat
//
// A page this cannot read as exactly one product is set aside with its reason:
//   no-product-data           no Product / ProductGroup JSON-LD
//   no-price                  no price stated
//   price-without-options     more than one price and no named options to tell them apart
//   unreadable-options        options named, but a variant does not answer them (or more than Wix takes)
const shape = require('../../rp-quick-runtime/lib/source-shape.js');

const REASONS = Object.freeze({
  'no-product-data': 'the page publishes no structured product data (JSON-LD Product)',
  'no-price': 'the structured product data states no price',
  'price-without-options': 'the structured product data states several prices and no named options to tell them apart',
  'unreadable-options': 'the structured product data names options its variants do not answer, or more than Wix takes',
});

const unescapeHtml = (value) => String(value == null ? '' : value)
  .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// Every JSON-LD node on the page, flattened: a block may hold one node, an array, or an `@graph`.
function jsonLdNodes(html) {
  const nodes = [];
  const visit = (value) => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!value || typeof value !== 'object') return;
    nodes.push(value);
    if (Array.isArray(value['@graph'])) value['@graph'].forEach(visit);
  };
  for (const match of String(html).matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    const raw = match[1].trim().replace(/^<!--|-->$/g, '').replace(/^\/\/\s*<!\[CDATA\[|\/\/\s*\]\]>$/g, '');
    try { visit(JSON.parse(raw)); } catch { /* a block that is not JSON is not this page's product */ }
  }
  return nodes;
}

const typesOf = (node) => [].concat(node && node['@type'] || []).map((type) => String(type).replace(/^https?:\/\/schema\.org\//i, ''));
const isType = (node, type) => typesOf(node).includes(type);
const list = (value) => (value === undefined || value === null ? [] : [].concat(value));
const plain = (value) => {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'object') return plain(value.name ?? value['@value'] ?? value.value);
  const out = shape.text(unescapeHtml(String(value)));
  return out || undefined;
};

// The product the page is about: a ProductGroup first (it carries the variants), else a Product. A
// Product that only points at its group (`isVariantOf`) is read through that group.
function productNode(nodes) {
  const group = nodes.find((node) => isType(node, 'ProductGroup'));
  if (group) return group;
  const product = nodes.find((node) => isType(node, 'Product'));
  if (product && product.isVariantOf && isType(product.isVariantOf, 'ProductGroup')) return product.isVariantOf;
  return product || null;
}

// Nested offers can be a partial sample. Keep the aggregate bounds in the same price check.
function offersOf(node) {
  return list(node && node.offers).flatMap((offer) => (isType(offer, 'AggregateOffer') ? [offer, ...list(offer.offers)] : [offer]))
    .filter((offer) => offer && typeof offer === 'object');
}
function priceOf(offer) {
  const spec = list(offer.priceSpecification)[0] || {};
  if (isType(offer, 'AggregateOffer')) {
    const low = offer.lowPrice ?? offer.price; const high = offer.highPrice ?? low;
    return { low: shape.money(low, { machine: true }), high: shape.money(high, { machine: true }), currency: offer.priceCurrency || spec.priceCurrency };
  }
  const value = offer.price ?? spec.price;
  const amount = value === undefined || value === null || value === '' ? undefined : shape.money(value, { machine: true });
  return { low: amount, high: amount, currency: offer.priceCurrency || spec.priceCurrency };
}
// A stated availability, as the three-valued stock the shared shape takes.
function stockOf(offers) {
  // Prefer nested stock when stated, otherwise keep the aggregate availability.
  const stated = offers.filter(offer => !isType(offer, 'AggregateOffer') || !list(offer.offers).some(child => child?.availability))
    .map((offer) => String(offer.availability || '').replace(/^https?:\/\/schema\.org\//i, '')).filter(Boolean);
  if (!stated.length) return null;
  if (stated.some((value) => ['InStock', 'LimitedAvailability', 'OnlineOnly', 'PreOrder', 'PreSale', 'BackOrder', 'InStoreOnly'].includes(value))) return true;
  if (stated.some((value) => ['OutOfStock', 'SoldOut', 'Discontinued'].includes(value))) return false;
  return null;
}
function imagesOf(node) {
  return [...new Set(list(node && node.image).map((image) => (typeof image === 'string' ? image : image && (image.url || image.contentUrl))).filter((url) => typeof url === 'string' && /^https?:\/\//i.test(url)))]
    .map((url) => ({ url }));
}

// An option name as schema.org states it (a schema.org property URL, or `size`) or as the store wrote it.
const optionName = (value) => {
  const raw = String(value || '').replace(/^https?:\/\/schema\.org\//i, '').trim();
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : '';
};
// The choice a variant states for one option: its own schema.org property, else a named
// additionalProperty. Nothing is read from the variant's name.
function choiceOf(variant, name) {
  const key = name.charAt(0).toLowerCase() + name.slice(1);
  const own = plain(variant[key]);
  if (own) return own;
  const property = list(variant.additionalProperty).find((entry) => entry && String(entry.name || '').toLowerCase() === name.toLowerCase());
  return property ? plain(property.value) : undefined;
}

// The category the page's breadcrumb names: the item before the product, flat. A trail that names
// only the home page (or nothing before the product) gives no category.
function categoryOf(nodes, { url, name }) {
  const crumb = nodes.find((node) => isType(node, 'BreadcrumbList'));
  if (!crumb) return null;
  const items = list(crumb.itemListElement).filter((item) => item && typeof item === 'object')
    .sort((a, b) => Number(a.position || 0) - Number(b.position || 0))
    .map((item) => {
      const target = item.item && typeof item.item === 'object' ? item.item : { '@id': item.item };
      return { name: plain(item.name ?? target.name), url: target['@id'] || target.url || (typeof item.item === 'string' ? item.item : undefined) };
    });
  const pathOf = (value) => { try { return new URL(value, url).pathname.replace(/\/$/, ''); } catch { return null; } };
  const here = pathOf(url);
  const last = items[items.length - 1];
  const before = last && ((last.url && pathOf(last.url) === here) || (last.name && name && last.name === name)) ? items.slice(0, -1) : items;
  const category = before[before.length - 1];
  if (!category || !category.name) return null;
  const categoryPath = category.url ? pathOf(category.url) : null;
  if (categoryPath === '' || (before.length === 1 && /^home$/i.test(category.name))) return null;
  return { id: categoryPath || category.name, name: category.name, slug: shape.slug(categoryPath ? categoryPath.split('/').filter(Boolean).join('-') : category.name) };
}

// A page's identity is its path and its query (`/product?id=1`), as the sitemap lists it.
const locatorOf = (url) => { const parsed = new URL(url); return `${parsed.pathname}${parsed.search}`; };
// The slug: the last path segment, with the query's values when the address has one.
function slugOf(url) {
  const parsed = new URL(url);
  const segment = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() || '');
  const query = [...parsed.searchParams].map(([key, value]) => `${key} ${value}`).join(' ');
  const raw = [segment, query].filter(Boolean).join(' ');
  return raw ? (query ? shape.slug(raw) : segment) : undefined;
}
const aside = (reason, url) => ({ note: { sourceId: locatorOf(url), url, kind: 'product', reason, detail: REASONS[reason] } });

// One page: `{ record, currency, category }`, or `{ note }` with the reason it was set aside.
function productFromPage(html, url) {
  const nodes = jsonLdNodes(html);
  const node = productNode(nodes);
  if (!node) return aside('no-product-data', url);
  const name = plain(node.name);
  const base = {
    id: locatorOf(url),
    slug: slugOf(url),
    name,
    ...(plain(node.description) ? { description: unescapeHtml(String(plain(node.description))) } : {}),
    ...(plain(node.brand) ? { vendor: plain(node.brand) } : {}),
    images: imagesOf(node),
    tags: [],
  };
  const variants = isType(node, 'ProductGroup') ? list(node.hasVariant).filter((entry) => entry && typeof entry === 'object') : [];
  let optionNames = []; let rows;
  if (variants.length) {
    optionNames = [...new Set(list(node.variesBy).map(optionName).filter(Boolean))];
    rows = variants.map((variant) => {
      // Each variant's own price only: a group price is never copied onto a variant that states
      // none, so such a page is set aside as `no-price`.
      const offers = offersOf(variant);
      const prices = offers.map(priceOf);
      return { variant, prices, inStock: stockOf(offers) };
    });
    if (!base.images.length) base.images = imagesOf(variants[0]);
  } else {
    const offers = offersOf(node);
    rows = [{ variant: node, prices: offers.map(priceOf), inStock: stockOf(offers) }];
  }
  // One price per row, and no row may state a range: a range is several prices.
  for (const row of rows) {
    const distinct = new Set(row.prices.flatMap((price) => [price.low, price.high]).filter((value) => value !== undefined));
    if (distinct.size > 1) return aside('price-without-options', url);
    if (distinct.size === 0) return aside('no-price', url);
    row.price = [...distinct][0];
  }
  const currencies = new Set(rows.flatMap((row) => row.prices.map((price) => price.currency)).filter(Boolean).map((code) => String(code).toUpperCase()));
  if (variants.length && !optionNames.length) {
    // Group offers can reveal prices outside the listed variants. Only compare after validating each variant.
    const amounts = new Set(rows.map((row) => row.price));
    for (const offer of offersOf(node)) {
      const { low, high } = priceOf(offer);
      if (low !== undefined) amounts.add(low);
      if (high !== undefined) amounts.add(high);
    }
    if (amounts.size > 1) return aside('price-without-options', url);
  }
  if (optionNames.length > shape.MAX_OPTIONS) return aside('unreadable-options', url);
  const built = rows.map((row) => {
    const choices = Object.fromEntries(optionNames.map((option) => [option, choiceOf(row.variant, option)]));
    return { sku: plain(row.variant.sku), choices, price: shape.decimal(row.price) || row.price, inStock: row.inStock };
  });
  if (built.some((variant) => optionNames.some((option) => !variant.choices[option]))) return aside('unreadable-options', url);
  // A product with no options is one variant, whatever number of identical offers the page states.
  const record = { ...base, optionNames, variants: optionNames.length ? built : [built[0]], categories: [] };
  if (!optionNames.length && !record.variants[0].sku && plain(node.sku)) record.variants[0].sku = plain(node.sku);
  const category = categoryOf(nodes, { url, name });
  if (category) record.categories.push({ id: category.id, name: category.name });
  return { record, currency: currencies.size === 1 ? [...currencies][0] : currencies.size ? 'MIXED' : undefined, category };
}

// The trial's test: the page gave a name, a price and a currency.
const trialPasses = (entry) => Boolean(entry && entry.record && entry.record.name && entry.currency && entry.currency !== 'MIXED');

// A page with priced product data, for the recognition rule's own (inline) twin to agree with.
const hasPricedProduct = (html) => {
  const node = productNode(jsonLdNodes(html));
  return Boolean(node && (offersOf(node).some((offer) => priceOf(offer).low !== undefined)
    || list(node.hasVariant).some((variant) => offersOf(variant).some((offer) => priceOf(offer).low !== undefined))));
};

module.exports = { REASONS, jsonLdNodes, productNode, productFromPage, categoryOf, trialPasses, hasPricedProduct, unescapeHtml };
