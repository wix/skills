'use strict';

// The one shape every quick-mode source reader produces, and the mapping from it to what quick
// mode already writes.
//
// A reader's whole job is: fetch its platform's public data, turn each record into the shape below,
// write it as NDJSON. Nothing else. The payloads, the batching, the identity rules, the recovery
// ledger and the report are the existing shared writer's, unchanged.
//
// This module deliberately does NOT invent a second product vocabulary. `rp-target-wix` already owns
// the canonical one (`wix-target-spec.js` CANONICAL_FIELDS) and the builder that turns it into a Wix
// payload, and the standard import and quick Shopify both go through it. A source record is the
// thin, platform-shaped thing in front of that; `productPayload` is the only bridge.
//
//   SOURCE RECORDS (one NDJSON file per entity, the ids a quick-mode contract declares)
//
//   product          { id, slug, name, description?, vendor?, publishedAt?, sku?,
//                      images: [{ url, altText?, displayName? }],
//                      optionNames: [String],                 // [] for a product without options
//                      variants: [{ choices: { <optionName>: <choiceName> }, price,
//                                   compareAtPrice?, sku?, inStock, weight? }],
//                      // price/compareAtPrice: a number, rendered text ("1.234,50"), or decimal("12.500")
//                      // for a data-model value whose dot is always a decimal point
//                      tags: [{ id?, name }], categories: [{ id, name? }], visible?,
//                      seoTitle?, seoDescription? }        // only when the source states them
//   product_category { id, slug, name }                      // flat: no parent, no description
//   blog_category    { id, slug, name, description? }
//   post             { id, slug, title, html, excerpt?, publishedAt?, categoryIds: [], tagIds: [] }
//
// ⚠️ A product category is flat and carries only a name. A reader whose platform states a parent or a
// description extends `categoryInput` to write it (and ledgers any cap), rather than dropping it here.
//
// ⚠️ `inStock` is three-valued ON PURPOSE. `true`/`false` mean the source stated it. `null` means the
// source states nothing for that variant. A `null` is written in stock AND recorded as
// `stock-assumed-in-stock` in the recovery ledger, which the one command's closing review counts so
// the merchant checks that stock. A reader must never turn "I could not tell" into a plain `true`: that is the one way this
// loses a fact silently.
//
// ⚠️ Anything the source does not state is left out, never defaulted. No guessed price, currency,
// date or tag. A field with no source is left empty on Wix.
const { buildProduct, toWixSlug } = require('../../rp-target-wix/lib/wix-build.js');
const recovery = require('./limit-recovery.js');

const MAX_OPTIONS = 3; // Wix Stores V3 takes at most three option sets per product.

// --- small shared helpers, so every reader does not write its own -------------------------------
const nonEmpty = (value) => { const out = value == null ? '' : String(value).trim(); return out || undefined; };
// Entity-decoded plain text. A source title arrives HTML-escaped often enough that every reader needs this.
function text(value) {
  return String(value == null ? '' : value)
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}
const slug = (value) => toWixSlug(String(value == null ? '' : value));
// A money string Wix accepts, from whatever the platform states. Minor units are converted by the
// reader with the currency's own decimal count (`fromMinorUnits`), not guessed here.
// At least two decimals, and the source's own precision when it states more (KWD, BHD, OMR use three).
const withPlaces = (amount, text) => amount.toFixed(Math.min(4, Math.max(2, ((String(text).split('.')[1]) || '').length)));
// `machine: true` is for a value a source states as a number ("12.500" from a data model), never a
// rendered price: its dot is a decimal point, whatever follows it.
//
// A source record carries that kind of price as `decimal("12.500")` -> `{ decimal: "12.500" }`, so the
// meaning travels with the value: a bare string in a record is always rendered text, and "12.500" as
// rendered text is twelve thousand five hundred. Every later step (validation, price, compare-at)
// reads the object the same way, which is how "12.500" dinars stays 12.5 all the way to Wix.
const decimal = (value) => { const out = value === null || value === undefined ? '' : String(value).trim(); return /^-?\d+(\.\d+)?$/.test(out) ? { decimal: out } : undefined; };
const isDecimal = (value) => Boolean(value) && typeof value === 'object' && typeof value.decimal === 'string';
function money(value, { machine = false } = {}) {
  if (value === null || value === undefined || value === '') return undefined;
  if (isDecimal(value)) return money(value.decimal, { machine: true });
  if (typeof value === 'number') return Number.isFinite(value) ? withPlaces(value, value) : undefined;
  if (typeof value === 'object') return undefined;
  if (machine && /^-?\d+(\.\d+)?$/.test(String(value).trim())) return withPlaces(Number(String(value).trim()), String(value).trim());
  const digits = String(value).replace(/[^\d.,\-]/g, '').replace(/\s/g, '');
  // A price with no digit in it is a label ("Out of stock", "Free", "POA"), and a label is not zero.
  // Stripping the words and letting Number('') become 0 is how a catalog ships priced at nothing.
  if (!/\d/.test(digits)) return undefined;
  // A page states a price as it renders it, in the shop's own locale: "1,234.50"
  // and "1.234,50" are the same money. The LAST separator decides, and one that is followed by three
  // digits is a thousands separator, never a decimal point.
  const lastDot = digits.lastIndexOf('.'); const lastComma = digits.lastIndexOf(',');
  const decimalAt = Math.max(lastDot, lastComma);
  let plain;
  if (decimalAt === -1) plain = digits;
  else if (digits.length - decimalAt - 1 === 3 && !(lastDot >= 0 && lastComma >= 0)) plain = digits.replace(/[.,]/g, '');
  else plain = `${digits.slice(0, decimalAt).replace(/[.,]/g, '')}.${digits.slice(decimalAt + 1).replace(/[.,]/g, '')}`;
  const amount = Number(plain);
  return Number.isFinite(amount) ? amount.toFixed(2) : undefined;
}
const fromMinorUnits = (value, decimals = 2) => { const amount = Number(value); return Number.isFinite(amount) ? (amount / 10 ** Number(decimals || 0)).toFixed(Math.max(2, Number(decimals || 0))) : undefined; };
// An ISO instant, or nothing. A date the source did not state is never invented as "now".
function instant(value) {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = typeof value === 'number' ? new Date(value < 1e12 ? value * 1000 : value) : new Date(String(value));
  return Number.isNaN(parsed.valueOf()) ? undefined : parsed.toISOString();
}

// --- validation ---------------------------------------------------------------------------------
class SourceShapeError extends Error {
  constructor(message, { entity, sourceId, field } = {}) {
    super(`${entity || 'record'}${sourceId === undefined ? '' : ` ${sourceId}`}: ${message}`);
    this.name = 'SourceShapeError'; this.code = 'SOURCE_SHAPE_INVALID';
    this.entity = entity ?? null; this.sourceId = sourceId ?? null; this.field = field ?? null;
  }
}
function assertProductRecord(record) {
  const id = record && record.id;
  const fail = (message, field) => { throw new SourceShapeError(message, { entity: 'product', sourceId: id, field }); };
  if (!record || typeof record !== 'object') fail('is not a record');
  if (nonEmpty(id) === undefined) fail('has no source id', 'id');
  if (nonEmpty(record.name) === undefined) fail('has no name', 'name');
  if (!slug(record.slug || record.name)) fail('has no usable slug', 'slug');
  const optionNames = record.optionNames || [];
  if (!Array.isArray(optionNames)) fail('optionNames must be an array', 'optionNames');
  if (optionNames.length > MAX_OPTIONS) fail(`has ${optionNames.length} options; Wix Stores takes ${MAX_OPTIONS}`, 'optionNames');
  const variants = record.variants || [];
  if (!Array.isArray(variants) || variants.length === 0) fail('has no variants; a product with no options still has one', 'variants');
  variants.forEach((variant, index) => {
    if (money(variant.price) === undefined) fail(`variant ${index} has no readable price (${JSON.stringify(variant.price)})`, 'variants.price');
    const choices = variant.choices || {};
    const given = Object.keys(choices).filter((name) => nonEmpty(choices[name]) !== undefined);
    if (given.length !== optionNames.length) fail(`variant ${index} answers ${given.length} of ${optionNames.length} options`, 'variants.choices');
    for (const name of optionNames) if (nonEmpty(choices[name]) === undefined) fail(`variant ${index} has no choice for option "${name}"`, 'variants.choices');
    if (!(variant.inStock === true || variant.inStock === false || variant.inStock === null || variant.inStock === undefined)) fail(`variant ${index} has a non-boolean inStock; use null when the source states nothing`, 'variants.inStock');
  });
  return record;
}

// --- source record -> canonical product -------------------------------------------------------
// The canonical record `rp-target-wix` already defines. Only fields the source actually stated are
// set: an absent key is a field with no source, and it must stay absent rather than become a guessed value.
function toCanonicalProduct(record, { slugOverride } = {}) {
  assertProductRecord(record);
  const optionNames = (record.optionNames || []).map((name) => text(name)).filter(Boolean);
  const stockAssumed = [];
  const variants = (record.variants || []).map((variant, index) => {
    const stated = variant.inStock === true || variant.inStock === false;
    if (!stated) stockAssumed.push(String(variant.sku || variant.id || index));
    return {
      ...(nonEmpty(variant.sku) ? { sku: text(variant.sku) } : {}),
      price: money(variant.price),
      ...(money(variant.compareAtPrice) && Number(money(variant.compareAtPrice)) > Number(money(variant.price)) ? { compareAtPrice: money(variant.compareAtPrice) } : {}),
      visible: variant.visible === undefined ? true : variant.visible !== false,
      inStock: stated ? variant.inStock : true,
      inventoryTracked: false,
      ...(Number.isFinite(variant.weight) && variant.weight >= 0 ? { weight: variant.weight } : {}),
      choices: optionNames.map((name) => ({ optionName: name, choiceName: text((variant.choices || {})[name]) })),
    };
  });
  return {
    sourceId: String(record.id),
    name: text(record.name),
    slug: slugOverride || slug(record.slug || record.name),
    ...(nonEmpty(record.description) ? { description: recovery.trimDescription(String(record.description)) } : {}),
    ...(nonEmpty(record.vendor) ? { brand: text(record.vendor) } : {}),
    ...(nonEmpty(record.seoTitle) ? { seoTitle: text(record.seoTitle) } : {}),
    ...(nonEmpty(record.seoDescription) ? { seoDescription: text(record.seoDescription) } : {}),
    visible: record.visible === undefined ? true : record.visible !== false,
    optionNames,
    variants,
    stockAssumed,
    images: (record.images || []).map((image) => ({ url: nonEmpty(image && image.url), ...(nonEmpty(image && image.altText) ? { altText: text(image.altText) } : {}), ...(nonEmpty(image && image.displayName) ? { displayName: String(image.displayName) } : {}) })).filter((image) => image.url)
      // Wix takes 50 media items. Over that it refuses the whole batch create, so the products
      // batched beside this one are lost too: capped here, and reported, rather than lost silently.
      // Readers that build their own payload (quick Shopify, quick WooCommerce) do not pass here.
      .slice(0, recovery.STORES_PRODUCT_MEDIA_MAX),
  };
}

// The `build(row)` a reader hands `importQuickProducts`: the payload, the canonical the read-back is
// checked against, the recovery rows, and the product's name for the report. Identical in contract to
// what quick Shopify and quick WooCommerce already produce, because it is the same writer downstream.
function productPayload(record, { slugCounts = null, tagIds = new Map() } = {}) {
  const canonical = toCanonicalProduct(record, { slugOverride: uniqueSlug(record, slugCounts) });
  const payload = buildProduct(canonical);
  const tagIdsForProduct = (record.tags || []).map((tag) => tagIds.get(String(tag && (tag.id ?? tag.name)).toLowerCase()) || tagIds.get(text(tag && tag.name).toLowerCase())).filter(Boolean);
  const normalized = recovery.normalizeProduct({ sourceId: record.id, sku: payload.variantsInfo.variants[0]?.sku || '', tagIds: tagIdsForProduct });
  payload.variantsInfo.variants.forEach((variant) => { if (variant.sku) variant.sku = recovery.truncate(variant.sku, recovery.STORES_SKU_MAX, `${record.id}:${variant.sku}`); });
  payload.tags = { publicTags: { tagIds: normalized.tagIds } };
  // Every variant whose availability the source never stated: written in stock, and named so the
  // merchant gets a list to check rather than a store that silently reads sold out.
  for (const variantKey of canonical.stockAssumed) normalized.recoveries.push({ code: 'stock-assumed-in-stock', field: 'variants.inStock', action: 'defaulted_in_stock', variantId: variantKey });
  const statedImages = (record.images || []).filter((image) => nonEmpty(image && image.url)).length;
  if (statedImages > canonical.images.length) {
    normalized.recoveries.push({ code: 'stores_product_media_count', field: 'media.items', action: 'capped', originalCount: statedImages, finalCount: canonical.images.length });
  }
  if (nonEmpty(record.description) && canonical.description !== String(record.description)) {
    normalized.recoveries.push({ code: 'stores_product_description_length', field: 'description', action: 'trimmed', originalLength: String(record.description).length });
  }
  return { payload, canonical, recoveries: normalized.recoveries, name: canonical.name };
}

// Two source products that want the same Wix slug each keep their own, suffixed with the source id --
// the rule quick WooCommerce already applies, hoisted here so every reader shares it. The suffixed
// slug is normalized here, once, because a source id can be a path (`/shop/mug`): the identity
// lookup, the canonical, the create payload and the read-back must all see the same Wix slug.
function uniqueSlug(record, slugCounts) {
  const base = slug(record.slug || record.name);
  if (!base) throw new SourceShapeError('has no usable slug', { entity: 'product', sourceId: record.id, field: 'slug' });
  return slugCounts && slugCounts.get(base) > 1 ? slug(`${base}-${record.id}`) : base;
}
function countSlugs(records) {
  const counts = new Map();
  for (const record of records) { const key = slug(record.slug || record.name); if (key) counts.set(key, (counts.get(key) || 0) + 1); }
  return counts;
}

// --- the other entities -------------------------------------------------------------------------
// Thin, because their writers already take a small argument object. Each one caps what Wix caps and
// reports the loss through the same recovery ledger.
function categoryInput(record) {
  if (nonEmpty(record && record.name) === undefined) throw new SourceShapeError('has no name', { entity: 'product_category', sourceId: record && record.id, field: 'name' });
  return { name: text(record.name), slug: slug(record.slug || record.name) };
}
function blogCategoryInput(record) {
  if (nonEmpty(record && record.name) === undefined) throw new SourceShapeError('has no name', { entity: 'blog_category', sourceId: record && record.id, field: 'name' });
  const limited = recovery.normalizeBlogCategory({ description: text(record.description) });
  return { input: { label: text(record.name), slug: slug(record.slug || record.name), description: nonEmpty(limited.description) }, recoveries: limited.recoveries };
}
function postInput(record, { categoryIds = new Map(), tagIds = new Map(), memberId }) {
  if (nonEmpty(record && record.title) === undefined) throw new SourceShapeError('has no title', { entity: 'post', sourceId: record && record.id, field: 'title' });
  const limited = recovery.normalizeBlogPost({
    excerpt: text(record.excerpt),
    categoryIds: (record.categoryIds || []).map((id) => categoryIds.get(String(id))).filter(Boolean),
    tagIds: (record.tagIds || []).map((id) => tagIds.get(String(id))).filter(Boolean),
  });
  return {
    input: { title: text(record.title), memberId, slug: slug(record.slug || record.title), excerpt: limited.excerpt, categoryIds: limited.categoryIds, tagIds: limited.tagIds, ...(instant(record.publishedAt) ? { firstPublishedDate: instant(record.publishedAt) } : {}) },
    html: String(record.html || '<p></p>'),
    recoveries: limited.recoveries,
  };
}

module.exports = {
  MAX_OPTIONS, SourceShapeError,
  nonEmpty, text, slug, money, decimal, fromMinorUnits, instant,
  assertProductRecord, toCanonicalProduct, productPayload, uniqueSlug, countSlugs,
  categoryInput, blogCategoryInput, postInput,
};
