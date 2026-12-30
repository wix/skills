'use strict';

// Reads a product CSV, whatever platform or person wrote it, into the shared quick source shape
// (rp-quick-runtime/lib/source-shape.js) that every quick reader writes: products with their variants,
// images and options, flat categories, and product-to-category links. Fixed code only.
//
// Which column holds what comes from, in order:
//   1. a known export layout (rp-source-csv vendor profiles: layout, column aliases, separators);
//   2. the common column names in ../column-aliases.json;
//   3. a column map the agent saved for this exact file (quick-mode/csv-column-map.json: one map, or
//      { maps: [...] } with one map per file, each bound to its file's sha256).
// When the name or the price is still unknown, `readCatalog` answers `{ unmapped }` and reads nothing;
// a file with a customer or order column and no price is not a product file (`{ noProducts }`).

const crypto = require('node:crypto');
const csvParse = require('../../rp-source-csv/lib/csv-parse.js');
const fingerprint = require('../../rp-source-csv/lib/csv-fingerprint.js');
const { toWixSlug } = require('../../rp-target-wix/lib/wix-build.js');
const { decimal, slug: wixSlug } = require('../../rp-quick-runtime/lib/source-shape.js');

const ALIASES = require('../column-aliases.json');
const weight = require('./weight.js');
const QUICK_FIELDS = Object.freeze(Object.keys(ALIASES.fields));
const REQUIRED = Object.freeze(['name', 'price']);
const SAMPLE_ROWS = 5;
const SAMPLE_CELL = 120;

// Vendor profile targets -> quick fields. A target not listed here has no quick field: its column is
// counted as not imported.
const TARGET_FIELD = Object.freeze({
  'product.name': 'name', 'product.description': 'description', 'product.shortDescription': 'short_description',
  'product.slug': 'slug', 'product.sourceId': 'id', 'product.visible': 'visible',
  'product.seoTitle': 'seo_title', 'product.seoDescription': 'seo_description',
  'variant.sku': 'sku', 'variant.price': 'price', 'variant.compareAtPrice': 'compare_at_price',
  'variant.discountedPrice': 'sale_price', 'variant.inventoryQuantity': 'stock_qty', 'variant.inventoryPolicy': 'stock_policy',
  'variant.inStock': 'in_stock', 'variant.parentRef': 'parent', 'variant.weight': 'weight', 'variant.weightUnit': 'weight_unit',
  'variant.option1.name': 'option1_name', 'variant.option1.value': 'option1_value',
  'variant.option2.name': 'option2_name', 'variant.option2.value': 'option2_value',
  'variant.option3.name': 'option3_name', 'variant.option3.value': 'option3_value',
  'image.url': 'images', 'image.altText': 'image_alt', 'image.position': 'image_position',
  'category.path': 'categories', 'tag.name': 'tags',
});

const norm = (value) => csvParse.normalizeHeaderName(value);
const text = (value) => String(value == null ? '' : value).trim();
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const shortHash = (value) => sha256(JSON.stringify(value)).slice(0, 16);

// ---- parsing ---------------------------------------------------------------------------------

function parseFile(buffer) {
  const encoding = csvParse.detectEncoding(buffer);
  if (!encoding.supported) throw Object.assign(new Error(`the file is ${encoding.encoding}; save it as UTF-8 and upload it again`), { code: 'csv-encoding-unsupported' });
  const raw = csvParse.stripBom(buffer.toString('utf8')).text;
  const { delimiter } = csvParse.detectDelimiter(raw.slice(0, 200_000));
  const rows = csvParse.parseText(raw, { delimiter: delimiter || ',' });
  if (!rows.length) throw Object.assign(new Error('the file is empty'), { code: 'csv-empty' });
  const headers = rows[0].values.map((header) => text(header));
  const records = rows.slice(1).map((row, index) => ({ line: row.line || index + 2, cells: Object.fromEntries(headers.map((header, column) => [header, text(row.values[column])])) }))
    .filter((row) => Object.values(row.cells).some(Boolean));
  return { headers, records, delimiter: delimiter || ',', sha256: sha256(buffer) };
}

// ---- the column map ---------------------------------------------------------------------------

// `columns`: quick field -> header list (in the file). `layout`: grouped | sectioned-parent |
// sectioned-follow | flat. Separators per field.
function emptyMap(source) { return { source, vendor: null, layout: 'auto', columns: {}, separators: {}, optionColumns: [], discriminator: null, childTypes: [], skipTypes: [], dropCategoryRoots: [] }; }

function headerIndex(headers) {
  const index = new Map();
  for (const header of headers) if (!index.has(norm(header))) index.set(norm(header), header);
  return index;
}

function vendorMap(headers, profile) {
  const index = headerIndex(headers);
  const map = emptyMap('vendor');
  map.vendor = profile.vendor;
  for (const row of profile.columnMap || []) {
    const field = TARGET_FIELD[row.wixTarget];
    if (!field) continue;
    for (const alias of row.aliases || []) {
      const header = index.get(norm(alias));
      if (header && !(map.columns[field] || []).includes(header)) (map.columns[field] ||= []).push(header);
    }
  }
  // An image column family numbered per image ("Product Image File - 1", "- 2", ...).
  for (const group of (profile.layout && profile.layout.columnGroups) || []) {
    if (group.entity !== 'image') continue;
    for (const prefix of group.prefixes || []) {
      const family = headers.filter((header) => header.startsWith(prefix) && /file|url|src/i.test(header) && /\d+\s*$/.test(header));
      for (const header of family) if (!(map.columns.images || []).includes(header)) (map.columns.images ||= []).push(header);
    }
  }
  const layout = profile.layout || {};
  map.layout = layout.pattern === 'grouped-by-key' ? 'grouped' : layout.pattern === 'sectioned' ? (layout.parentRefColumn ? 'sectioned-parent' : 'sectioned-follow') : 'flat';
  if (layout.groupKey) map.columns.id = [index.get(norm(layout.groupKey))].filter(Boolean);
  if (layout.discriminatorColumn) map.discriminator = index.get(norm(layout.discriminatorColumn)) || null;
  map.childTypes = (layout.childLevels || []).map((value) => value.toLowerCase());
  map.skipTypes = ['grouped', 'external', 'rule'];
  for (const derived of profile.derived || []) {
    const field = derived.entity === 'category' ? 'categories' : derived.entity === 'tag' ? 'tags' : null;
    if (field) map.separators[field] = { multi: derived.multiValueSeparator || null, hierarchy: derived.hierarchySeparator || null };
  }
  if (profile.vendor === 'magento') map.dropCategoryRoots = ['default category'];
  return map;
}

function aliasMap(headers) {
  const index = headerIndex(headers);
  const map = emptyMap('aliases');
  const taken = new Set();
  for (const field of QUICK_FIELDS) {
    for (const alias of ALIASES.fields[field]) {
      const header = index.get(norm(alias));
      if (header && !taken.has(header)) { map.columns[field] = [header]; taken.add(header); break; }
    }
  }
  map.optionColumns = (ALIASES.optionColumns || []).map((alias) => index.get(norm(alias))).filter((header) => header && !taken.has(header));
  return map;
}

// The agent's saved map: { fileSha256, layout?, columns: { field: header | [headers] }, multiValue?: { field: sep } }.
function validateSavedMap(saved, headers) {
  const errors = [];
  if (!saved || typeof saved !== 'object') return ['the column map is not an object'];
  if (!saved.columns || typeof saved.columns !== 'object') errors.push('columns must be an object of quick field -> header');
  const known = new Set(headers);
  for (const [field, value] of Object.entries(saved.columns || {})) {
    if (!QUICK_FIELDS.includes(field)) errors.push(`${field} is not a quick field (${QUICK_FIELDS.join(', ')})`);
    for (const header of [].concat(value)) if (!known.has(header)) errors.push(`${field}: "${header}" is not a column of the file`);
  }
  for (const field of REQUIRED) if (!saved.columns || !saved.columns[field]) errors.push(`${field} must be mapped`);
  if (saved.layout !== undefined && !['flat', 'grouped'].includes(saved.layout)) errors.push('layout must be flat or grouped');
  for (const [field, sep] of Object.entries(saved.multiValue || {})) if (!QUICK_FIELDS.includes(field) || typeof sep !== 'string' || !sep) errors.push(`multiValue.${field} must be a non-empty separator for a quick field`);
  return errors;
}

function savedMap(saved) {
  const map = emptyMap('agent');
  for (const [field, value] of Object.entries(saved.columns)) map.columns[field] = [].concat(value);
  map.layout = saved.layout || 'auto';
  for (const [field, sep] of Object.entries(saved.multiValue || {})) map.separators[field] = { multi: sep, hierarchy: field === 'categories' ? '>' : null };
  return map;
}

// The saved maps: one map object, or { maps: [map, ...] } for a set of files.
function savedMaps(saved) {
  if (!saved || typeof saved !== 'object') return [];
  return Array.isArray(saved.maps) ? saved.maps.filter((entry) => entry && typeof entry === 'object') : [saved];
}

// A customer or order file: one of the non-product columns, and no price column.
function isNonProductFile(parsed, map) {
  if (map.columns.price && map.columns.price.length) return false;
  const signals = new Set((ALIASES.nonProductColumns || []).map(norm));
  return parsed.headers.some((header) => signals.has(norm(header)));
}

// Picks the column map for a parsed file. Returns { map, vendor, unmapped, errors }.
function chooseMap(parsed, { saved = null, profiles = fingerprint.loadVendorProfiles() } = {}) {
  const detected = fingerprint.detectVendor(parsed.headers, profiles);
  let map = null;
  if (detected.reason === 'match' && detected.profile) map = vendorMap(parsed.headers, detected.profile);
  if (!map || REQUIRED.some((field) => !map.columns[field] || !map.columns[field].length)) map = aliasMap(parsed.headers);
  else {
    // A vendor's own export can carry a column its profile does not name (a Currency column added to a
    // Shopify export): the common column names fill the fields the profile leaves empty.
    const used = new Set([...Object.values(map.columns).flat(), ...map.optionColumns, map.discriminator].filter(Boolean));
    for (const [field, headers] of Object.entries(aliasMap(parsed.headers).columns)) {
      const free = (headers || []).filter((header) => !used.has(header));
      if ((!map.columns[field] || !map.columns[field].length) && free.length) { map.columns[field] = free; free.forEach((header) => used.add(header)); }
    }
  }
  const missing = (candidate) => REQUIRED.filter((field) => !candidate.columns[field] || !candidate.columns[field].length);
  let errors = [];
  const forFile = savedMaps(saved).find((entry) => entry.fileSha256 === parsed.sha256);
  if (missing(map).length && saved) {
    if (!forFile) errors = ['the saved column map is for another file'];
    else {
      errors = validateSavedMap(forFile, parsed.headers);
      if (!errors.length) map = savedMap(forFile);
    }
  }
  const unmapped = missing(map);
  return { map, vendor: detected.reason === 'match' ? detected.vendor : null, unmapped, errors };
}

// What the agent gets when the columns are unknown: the headers, a few rows and the fields to map.
function unmappedAnswer(parsed, unmapped, errors = []) {
  return {
    reason: 'csv-columns-unmapped',
    fileSha256: parsed.sha256,
    unmapped,
    errors,
    headers: parsed.headers,
    samples: parsed.records.slice(0, SAMPLE_ROWS).map((row) => Object.fromEntries(Object.entries(row.cells).map(([key, value]) => [key, value.slice(0, SAMPLE_CELL)]))),
    quickFields: QUICK_FIELDS,
    required: REQUIRED,
    file: parsed.name || null,
    write: 'quick-mode/csv-column-map.json',
    shape: { fileSha256: parsed.sha256, layout: 'flat | grouped (optional)', columns: { name: '<header>', price: '<header>' }, multiValue: { images: ',' } },
    severalFiles: 'when more than one file needs a map, write { "maps": [ <one map like shape per file, each with its own fileSha256> ] }',
  };
}

// ---- values -----------------------------------------------------------------------------------

function cellOf(row, map, field) {
  for (const header of map.columns[field] || []) { const value = row.cells[header]; if (value) return value; }
  return '';
}
function weightOf(row, map) {
  for (const header of map.columns.weight || []) {
    const raw = text(row.cells[header]).replace(',', '.');
    if (!raw) continue;
    if (!Number.isFinite(Number(raw)) || Number(raw) < 0) return null;
    return { value: Number(raw), unit: weight.headerUnit(header) || weight.unitOf(cellOf(row, map, 'weight_unit')) };
  }
  return null;
}
function cellsOf(row, map, field) { return (map.columns[field] || []).map((header) => row.cells[header]).filter(Boolean); }

// "$1,299.00", "1299", "12,50", "1.234,50 EUR" -> "1299.00", "1299", "12.50", "1234.50". The whole
// cell is checked: one number, with at most a currency sign or a three-letter code before or after it.
// Anything else (".99", "1e3", "12abc34", "12-", "(5)", a minus) is not a price, and null is returned
// rather than a different number.
const NUMBER = String.raw`(\d+(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?:\.\d{3})+,\d{1,2}|\d+,\d{1,2})`;
const ADORNMENT = String.raw`(?:\p{Sc}|[A-Za-z]{3})`;
const PRICE = new RegExp(String.raw`^(?:${ADORNMENT}\s*)?${NUMBER}(?:\s*${ADORNMENT})?$`, 'u');
function price(value) {
  const match = PRICE.exec(text(value));
  if (!match) return null;
  const raw = match[1];
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw)) return raw.replace(/,/g, '');
  if (/,\d{1,2}$/.test(raw)) return raw.replace(/\./g, '').replace(',', '.');
  return raw;
}

const HIDDEN = new Set(['false', 'no', '0', '-1', 'n', 'draft', 'archived', 'hidden', 'disabled', 'private', 'notvisibleindividually']);
// Lower case with spaces and punctuation removed, except a leading minus ("-1" is a WooCommerce draft).
const token = (value) => text(value).toLowerCase().replace(/(?!^-)[^a-z0-9]+/g, '');
function isVisible(values) { return !values.some((value) => HIDDEN.has(token(value))); }

const IN_STOCK_TRUE = new Set(['1', 'yes', 'true', 'y', 'instock', 'available']);
const IN_STOCK_FALSE = new Set(['0', 'no', 'false', 'n', 'outofstock', 'soldout', 'unavailable']);
// Explicit stock state, or a quantity; a quantity of 0 with a "continue selling" policy stays in stock.
function availability(row, map) {
  const stated = norm(cellOf(row, map, 'in_stock'));
  if (IN_STOCK_TRUE.has(stated)) return true;
  if (IN_STOCK_FALSE.has(stated)) return false;
  const qty = text(cellOf(row, map, 'stock_qty'));
  if (qty && Number.isFinite(Number(qty))) {
    if (Number(qty) > 0) return true;
    const policy = norm(cellOf(row, map, 'stock_policy'));
    return policy && policy !== 'deny' ? undefined : false;
  }
  return undefined;
}

function split(value, separators) {
  if (!value) return [];
  const parts = separators instanceof RegExp ? value.split(separators) : value.split(separators);
  return parts.map(text).filter(Boolean);
}

function imageUrls(row, map) {
  const sep = map.separators.images && map.separators.images.multi;
  const out = [];
  for (const cell of cellsOf(row, map, 'images')) {
    for (const part of split(cell, sep || /\s*[|,;]\s*(?=(?:https?:)?\/\/)|\s+(?=https?:\/\/)/)) if (/^(https?:)?\/\//i.test(part)) out.push(part.startsWith('//') ? `https:${part}` : part);
  }
  return out;
}

function categoryPaths(row, map) {
  const sep = map.separators.categories || {};
  const multi = sep.multi || /\s*[;|]\s*/;
  const hierarchy = sep.hierarchy ? new RegExp(`\\s*${sep.hierarchy.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*`) : /\s*>\s*/;
  const paths = [];
  for (const cell of cellsOf(row, map, 'categories')) {
    for (const entry of split(cell, multi)) {
      let parts = split(entry, hierarchy);
      while (parts.length && map.dropCategoryRoots.includes(parts[0].toLowerCase())) parts = parts.slice(1);
      if (parts.length) paths.push(parts);
    }
  }
  return paths;
}

function tagList(row, map) {
  const sep = (map.separators.tags && map.separators.tags.multi) || ',';
  return [...new Set(cellsOf(row, map, 'tags').flatMap((cell) => split(cell, sep)))];
}

// Option name/value pairs for a row: numbered option columns, then plain option columns ("Size").
// A BigCommerce-style variant name ("[S]Size=Small,[RT]Color=Red") is read too.
function optionPairs(row, map) {
  const pairs = [];
  for (const n of [1, 2, 3]) {
    const name = cellOf(row, map, `option${n}_name`);
    const value = cellOf(row, map, `option${n}_value`);
    if (name || value) pairs.push({ name, value, slot: n });
  }
  for (const header of map.optionColumns) if (row.cells[header]) pairs.push({ name: header, value: row.cells[header] });
  return pairs;
}
function bracketOptions(value) {
  const pairs = [];
  for (const match of String(value || '').matchAll(/\[[A-Z]+\]([^=,\]]+)=([^,]+)/g)) pairs.push({ name: text(match[1]), value: text(match[2]) });
  return pairs;
}

// ---- grouping --------------------------------------------------------------------------------

function rowType(row, map) { return map.discriminator ? norm(row.cells[map.discriminator]) : ''; }

// Rows -> [{ head: row, variantRows: [row], extraRows: [row] }]; set-aside rows with a reason.
function groupRows(records, map) {
  const groups = [];
  const setAside = [];
  const layout = map.layout === 'auto' ? autoLayout(records, map) : map.layout;
  if (layout === 'grouped') {
    const byKey = new Map();
    let current = null;
    for (const row of records) {
      const key = cellOf(row, map, 'id') || cellOf(row, map, 'slug') || (map.columns.id || map.columns.slug ? '' : cellOf(row, map, 'name'));
      if (!key) {
        // A blank-key row continues the product above (a Shopify variant or image row leaves the name
        // blank too). A row that names another product is that product, known by its name.
        // A row that names a product and states no option value is a product of its own too (a variant
        // with no option value cannot be told apart from its product), known by its SKU or name.
        const name = cellOf(row, map, 'name');
        const headName = current ? cellOf(current.rows[0], map, 'name') : '';
        const hasOption = optionPairs(row, map).some((pair) => pair.value);
        if (name && (norm(name) !== norm(headName) || !hasOption)) { current = { key: cellOf(row, map, 'sku') || null, rows: [row] }; groups.push(current); continue; }
        if (current) current.rows.push(row); else setAside.push({ line: row.line, reason: 'csv-row-no-name' });
        continue;
      }
      current = byKey.get(key);
      if (!current) { current = { key, rows: [] }; byKey.set(key, current); groups.push(current); }
      current.rows.push(row);
    }
  } else if (layout === 'sectioned-parent' || layout === 'sectioned-follow') {
    const parents = new Map();
    let last = null;
    const pending = [];
    for (const row of records) {
      const type = rowType(row, map);
      if (map.skipTypes.includes(type)) { setAside.push({ line: row.line, reason: `csv-row-type-not-imported:${type}` }); continue; }
      if (map.childTypes.includes(type)) {
        if (layout === 'sectioned-follow') { if (last) last.variantRows.push(row); else setAside.push({ line: row.line, reason: 'csv-variant-row-without-parent' }); }
        else pending.push(row);
        continue;
      }
      // With no id or SKU the product is known by its name (buildProduct), never by its line: a
      // line number repeats in every file and moves when a row is fixed.
      last = { key: cellOf(row, map, 'id') || cellOf(row, map, 'sku') || null, rows: [row], variantRows: [] };
      groups.push(last);
      for (const ref of [cellOf(row, map, 'id'), cellOf(row, map, 'sku')].filter(Boolean)) { parents.set(`id:${ref}`, last); parents.set(ref, last); }
    }
    for (const row of pending) {
      const parent = parents.get(cellOf(row, map, 'parent'));
      if (parent) parent.variantRows.push(row); else setAside.push({ line: row.line, reason: 'csv-variant-row-without-parent' });
    }
    return { groups, setAside, layout };
  } else {
    // One row per product: known by its id, else its SKU, else its name (buildProduct).
    records.forEach((row) => groups.push({ key: cellOf(row, map, 'id') || cellOf(row, map, 'sku') || null, rows: [row] }));
  }
  return { groups, setAside, layout };
}

// A generic file is grouped when its key column repeats, or when it has option columns and its names repeat.
function autoLayout(records, map) {
  const keys = records.map((row) => cellOf(row, map, 'id') || cellOf(row, map, 'slug')).filter(Boolean);
  if (keys.length && new Set(keys).size < keys.length) return 'grouped';
  const blankKeyContinuation = (map.columns.id || map.columns.slug) && records.some((row) => !cellOf(row, map, 'id') && !cellOf(row, map, 'slug'));
  if (blankKeyContinuation) return 'grouped';
  const hasOptions = records.some((row) => optionPairs(row, map).length);
  const names = records.map((row) => cellOf(row, map, 'name')).filter(Boolean);
  if (hasOptions && !map.columns.id && !map.columns.slug && new Set(names).size < names.length) return 'grouped';
  return 'flat';
}

// ---- one product ------------------------------------------------------------------------------

function isVariantRow(row, map) {
  return Boolean(cellOf(row, map, 'price') || cellOf(row, map, 'sku') || optionPairs(row, map).some((pair) => pair.value));
}

function variantOf(row, map, optionNames, pairs) {
  const regular = price(cellOf(row, map, 'price'));
  const sale = price(cellOf(row, map, 'sale_price'));
  const compare = price(cellOf(row, map, 'compare_at_price'));
  const onSale = sale !== null && regular !== null && Number(sale) < Number(regular);
  const choices = {};
  for (const name of optionNames) {
    const pair = pairs.find((entry) => entry.name.toLowerCase() === name.toLowerCase());
    if (pair && pair.value) choices[name] = pair.value;
  }
  // `price` is null for a blank cell and `false` for one that is not a number: the product is set aside.
  const stated = cellOf(row, map, 'price');
  const variant = {
    choices,
    price: onSale ? decimal(sale) : regular !== null ? decimal(regular) : (stated ? false : null),
    ...(onSale ? { compareAtPrice: decimal(regular) } : compare !== null ? { compareAtPrice: decimal(compare) } : {}),
    ...(cellOf(row, map, 'sku') ? { sku: cellOf(row, map, 'sku') } : {}),
  };
  // Three-valued, as the shared shape asks: null when the file states nothing for this variant.
  const available = availability(row, map);
  variant.inStock = available === undefined ? null : available;
  // The weight with the unit the file states for it (the header's, else a weight-unit column); the
  // import writes it in the site's unit. With no unit stated the number is the site's own.
  const heavy = weightOf(row, map);
  if (heavy) { variant.weight = heavy.value; if (heavy.unit) variant.weightUnit = heavy.unit; }
  const currency = text(cellOf(row, map, 'currency')).toUpperCase();
  return { variant, currency: /^[A-Z]{3}$/.test(currency) ? currency : null };
}

const MAX_OPTIONS = 3; // Wix Stores takes three option sets per product.

// One product group -> one shared-shape product record (rp-quick-runtime/lib/source-shape.js), its
// category paths and its currency, or the rows set aside with the reason.
function buildProduct(sourceGroup, map) {
  const head = sourceGroup.rows[0];
  const name = groupFirst(sourceGroup, map, 'name');
  if (!name) return { setAside: { line: head.line, reason: 'csv-row-no-name' } };
  // A row of the group with a name of its own, other than the product's, is another product under a
  // reused id: set aside, and none of its values (images, categories, tags) go on this product.
  // Continuation rows leave the name blank and stay.
  // The blank-name rows after such a row (its extra images, its categories) are that product's too.
  const ownerOf = new Map();
  let owner = head;
  for (const row of sourceGroup.rows) {
    const own = cellOf(row, map, 'name');
    if (row !== head && own) owner = own === name ? head : row;
    ownerOf.set(row, row === head ? head : owner);
  }
  const otherProduct = (row) => ownerOf.get(row) !== head;
  const reusedRows = sourceGroup.rows.filter(otherProduct);
  const group = { ...sourceGroup, rows: sourceGroup.rows.filter((row) => !otherProduct(row)) };
  const reusedNote = (row) => ({ line: row.line, reason: 'csv-duplicate-product-id', name: cellOf(ownerOf.get(row), map, 'name'), ...(cellOf(row, map, 'sku') ? { sku: cellOf(row, map, 'sku') } : {}) });
  // The URL a set-aside row would ask for as a product of its own: it counts toward that URL, so
  // correcting its id leaves the URL of the product imported now unchanged.
  const urlOf = (row) => cellOf(row, map, 'slug') || (map.vendor === 'shopify' ? cellOf(row, map, 'id') : '') || cellOf(row, map, 'name') || groupSlug(sourceGroup, map);
  let all = [...group.rows, ...(group.variantRows || [])];
  const first = (field) => groupFirst(group, map, field);
  const id = String(cellOf(head, map, 'id') || first('slug') || group.key || name);
  const slug = groupSlug(group, map);
  // Option names: from the first row that names them, else from plain option columns or bracketed variant names.
  const variantRows = group.variantRows && group.variantRows.length ? group.variantRows : group.rows.filter((row) => isVariantRow(row, map));
  const pairsOf = (row) => { const pairs = optionPairs(row, map); return pairs.length ? pairs : bracketOptions(cellOf(row, map, 'name')); };
  const optionNames = [];
  for (const row of [...group.rows, ...variantRows]) {
    for (const pair of pairsOf(row)) {
      // A numbered option keeps its name from the product's first row (continuation rows leave it blank).
      const named = pair.name || (pair.slot ? optionNames[pair.slot - 1] : '');
      if (named && !optionNames.some((existing) => existing.toLowerCase() === named.toLowerCase())) optionNames.push(named);
    }
  }
  // A fourth numbered option ("Option4 Name", "Attribute 4 value") is not read as an option, but it is one.
  const extraOption = all.some((row) => Object.entries(row.cells).some(([header, value]) => value && EXTRA_OPTION.test(header)));
  if (extraOption || optionNames.length > MAX_OPTIONS) return { setAside: { line: head.line, reason: 'csv-too-many-options', name } };
  const named = (row) => pairsOf(row).map((pair) => ({ name: pair.name || (pair.slot ? optionNames[pair.slot - 1] || '' : ''), value: pair.value }));
  const rowsForVariants = variantRows.length ? variantRows : [head];
  // A variation row of a sectioned file takes what it leaves blank (a price, a stock state) from its
  // product row, never the product's own SKU or option values.
  const own = new Set(['sku', 'option1_value', 'option2_value', 'option3_value'].flatMap((field) => map.columns[field] || []).concat(map.optionColumns));
  const inherited = group.variantRows && group.variantRows.length ? Object.fromEntries(Object.entries(head.cells).filter(([header]) => !own.has(header))) : {};
  const read = rowsForVariants.map((row) => ({ row, ...variantOf({ cells: { ...inherited, ...Object.fromEntries(Object.entries(row.cells).filter(([, value]) => value)) } }, map, optionNames, named(row)) }));
  // A missing price is never a free product (a stated 0 is a price), and a price that is not a number
  // is never guessed. Each such row is listed with its own line (and SKU), so the fix goes to the right row.
  const rowNote = (entry, reason) => ({ line: entry.row.line, reason, name, ...(entry.variant.sku ? { sku: entry.variant.sku } : {}) });
  const unpriced = read.filter((entry) => !entry.variant.price).map((entry) => rowNote(entry, entry.variant.price === false ? 'csv-row-price-unreadable' : 'csv-row-no-price'));
  if (unpriced.length) return { setAside: unpriced };
  const unanswered = read.filter((entry) => Object.keys(entry.variant.choices).length !== optionNames.length).map((entry) => rowNote(entry, 'csv-row-option-missing'));
  if (unanswered.length) return { setAside: unanswered };
  // Two rows with the same id and the same option values: one variant twice when their SKUs agree (the
  // first is kept), another product under a reused id when each has its own SKU. Either way the other
  // row is set aside and none of its values go on this product.
  const byChoices = new Map();
  const duplicates = reusedRows.map(reusedNote);
  const setAsideUrls = reusedRows.filter((row) => ownerOf.get(row) === row).map(urlOf);
  const dropped = new Set(reusedRows);
  for (const entry of [...read]) {
    const key = JSON.stringify(Object.entries(entry.variant.choices).sort());
    if (!byChoices.has(key)) { byChoices.set(key, entry); continue; }
    read.splice(read.indexOf(entry), 1);
    dropped.add(entry.row);
    const kept = byChoices.get(key);
    const ownProduct = entry.variant.sku && kept.variant.sku && entry.variant.sku !== kept.variant.sku;
    duplicates.push({ ...rowNote(entry, ownProduct ? 'csv-duplicate-product-id' : 'csv-duplicate-variant'), name });
    setAsideUrls.push(urlOf(entry.row));
  }
  // The blank rows after a set-aside row (its extra images, its categories) are that row's: set aside
  // with it, under the same reason.
  const variantSet = new Set(rowsForVariants);
  let follows = false;
  for (const row of group.rows) {
    if (row === head || cellOf(row, map, 'name') || variantSet.has(row) || (group.variantRows || []).includes(row)) { follows = dropped.has(row) ? duplicates.find((note) => note.line === row.line) : null; continue; }
    if (follows && !dropped.has(row)) { dropped.add(row); duplicates.push({ ...reusedNote(row), reason: follows.reason, name: follows.name }); }
  }
  all = all.filter((row) => !dropped.has(row));
  const metaRows = group.rows.filter((row) => !dropped.has(row));
  // Shopify writes a product with no options as one option "Title" = "Default Title": a placeholder,
  // not an option, so it is dropped (the rule quick Shopify applies).
  if (optionNames.length === 1 && optionNames[0] === 'Title' && read.length === 1 && read[0].variant.choices.Title === 'Default Title') {
    optionNames.length = 0;
    read[0].variant.choices = {};
  }
  const images = [];
  const seen = new Set();
  const positioned = all.flatMap((row) => imageUrls(row, map).map((url, order) => ({ url, alt: cellOf(row, map, 'image_alt') || null, position: Number(cellOf(row, map, 'image_position')) || null, order })));
  positioned.sort((a, b) => (a.position || 1e9) - (b.position || 1e9) || 0);
  for (const image of positioned) if (!seen.has(image.url)) { seen.add(image.url); images.push({ url: image.url, ...(image.alt ? { altText: image.alt } : {}) }); }
  const kept = (field) => { for (const row of metaRows) { const value = cellOf(row, map, field); if (value) return value; } return ''; };
  const long = kept('description');
  const short = kept('short_description');
  const description = short && long ? `${short}\n${long}` : long || short;
  const record = {
    id, slug, name,
    ...(description ? { description } : {}),
    visible: isVisible(metaRows.flatMap((r) => cellsOf(r, map, 'visible'))),
    images,
    optionNames,
    variants: read.map((entry) => entry.variant),
    tags: [...new Set(metaRows.flatMap((r) => tagList(r, map)))].map((tag) => ({ name: tag })),
    categories: [],
  };
  if (kept('seo_title')) record.seoTitle = kept('seo_title');
  if (kept('seo_description')) record.seoDescription = kept('seo_description');
  const paths = [];
  for (const r of metaRows) for (const entry of categoryPaths(r, map)) if (!paths.some((existing) => existing.join('\u0000') === entry.join('\u0000'))) paths.push(entry);
  return { record, paths, currencies: [...new Set(read.map((entry) => entry.currency).filter(Boolean))], ...(duplicates.length ? { alsoSetAside: duplicates } : {}), setAsideUrls };
}

// ---- the whole file ---------------------------------------------------------------------------

// A URL name's key, or null for one with no usable characters (the import sets that product aside).
const slugKey = (value) => { try { return wixSlug(value); } catch { return null; } };
const EXTRA_OPTION = /^(option|attribute)\s*([4-9]|\d{2,})\s*(name|value|values)$/i;
const groupFirst = (group, map, field) => { for (const row of group.rows) { const value = cellOf(row, map, field); if (value) return value; } return ''; };
// The URL name a group asks for: its slug column, Shopify's handle, else its name.
// Only Shopify's key column is a URL name (its handle); any other key is an id, and the product's name
// is used, so a file read grouped or flat (a corrected file can change which) gives the same URL.
const groupSlug = (group, map) => groupFirst(group, map, 'slug') || (map.vendor === 'shopify' ? groupFirst(group, map, 'id') : '') || groupFirst(group, map, 'name');

// Reads parsed files into the shared quick source shape: products, flat categories (each path's last
// level) and product-to-category links, plus what was set aside, the columns not imported, the
// category names several paths end in, and every currency the file states.
function readCatalog(files, { saved = null, profiles } = {}) {
  const products = [];
  const setAside = [];
  const categoryByKey = new Map();
  const links = [];
  const notCarried = {};
  const maps = [];
  const currencies = new Set();
  const unreadableCurrencies = [];
  const read = [];
  for (const parsed of files) {
    const chosen = chooseMap(parsed, { saved, profiles });
    if (chosen.unmapped.length && isNonProductFile(parsed, chosen.map)) return { noProducts: { file: parsed.name || null, reason: 'csv-no-product-file', message: `${parsed.name || 'the file'} has customer or order columns and no price: it is not a product file` } };
    if (chosen.unmapped.length) return { unmapped: unmappedAnswer(parsed, chosen.unmapped, chosen.errors) };
    const { map } = chosen;
    const grouped = groupRows(parsed.records, map);
    map.layout = grouped.layout;
    read.push({ parsed, chosen, map, grouped });
  }
  // A URL name goes to the first product in the files that asks for it, in file order, whether it is
  // imported or set aside; a later product with the same name gets its id added. A corrected file (a
  // row fixed, removed, or given its own id) then leaves each product already imported with the URL
  // it has, and the import finds it on the site instead of creating it again.
  const claimedBy = new Map();
  const claim = (value, owner) => { const key = value && slugKey(value); if (key && !claimedBy.has(key)) claimedBy.set(key, owner); };
  const builtOf = new Map();
  for (const { map, grouped } of read) {
    for (const group of grouped.groups) {
      const built = buildProduct(group, map);
      builtOf.set(group, built);
      claim(groupSlug(group, map), group);
      for (const url of built.setAsideUrls || []) claim(url, null);
    }
  }
  // Every currency the files state, on any row, imported or not: a file in two currencies stops before
  // anything is created, whichever of its rows would import.
  for (const { parsed, map } of read) {
    for (const row of parsed.records) {
      const stated = text(cellOf(row, map, 'currency')).toUpperCase();
      if (/^[A-Z]{3}$/.test(stated)) currencies.add(stated);
      else if (stated) unreadableCurrencies.push({ file: parsed.name || null, line: row.line, value: text(cellOf(row, map, 'currency')) });
    }
  }
  for (const { parsed, chosen, map, grouped } of read) {
    const { groups, setAside: groupSetAside, layout } = grouped;
    maps.push({ file: parsed.name || null, sha256: parsed.sha256, source: map.source, vendor: chosen.vendor, layout, columns: map.columns, optionColumns: map.optionColumns });
    setAside.push(...groupSetAside.map((item) => ({ ...item, file: parsed.name || null })));
    const used = new Set([...Object.values(map.columns).flat(), ...map.optionColumns, map.discriminator].filter(Boolean));
    const unused = parsed.headers.filter((header) => header && !used.has(header));
    for (const group of groups) {
      const built = builtOf.get(group);
      if (built.setAside) { setAside.push(...[].concat(built.setAside).map((item) => ({ ...item, file: parsed.name || null }))); continue; }
      const { record } = built;
      if (built.alsoSetAside) setAside.push(...built.alsoSetAside.map((item) => ({ ...item, file: parsed.name || null })));
      if (claimedBy.get(slugKey(record.slug)) !== group) record.slug = `${record.slug}-${record.id}`;
      if (products.some((existing) => existing.id === record.id)) { setAside.push({ line: group.rows[0].line, file: parsed.name || null, reason: 'csv-duplicate-product-id', productId: record.id, name: record.name }); continue; }
      for (const parts of built.paths) {
        const leaf = parts[parts.length - 1];
        const key = toWixSlug(leaf) || shortHash(leaf);
        const category = categoryByKey.get(key) || { id: key, slug: key, name: leaf, paths: [] };
        const pathText = parts.join(' > ');
        if (!category.paths.includes(pathText)) category.paths.push(pathText);
        categoryByKey.set(key, category);
        if (!record.categories.some((entry) => entry.id === key)) {
          record.categories.push({ id: key, name: leaf });
          links.push({ id: `${key}:${record.id}`, productId: record.id, categoryId: key, categoryName: leaf });
        }
      }
      products.push(record);
      const rows = [...group.rows, ...(group.variantRows || [])];
      for (const header of unused) if (rows.some((row) => row.cells[header])) notCarried[header] = (notCarried[header] || 0) + 1;
    }
  }
  const categories = [...categoryByKey.values()].map(({ paths, ...row }) => row);
  const merged = [...categoryByKey.values()].filter((category) => category.paths.length > 1)
    .map((category) => ({ category: category.name, paths: category.paths, products: links.filter((link) => link.categoryId === category.id).map((link) => link.productId) }));
  return { products, categories, links, setAside, notCarried, merged, maps, currencies: [...currencies], unreadableCurrencies };
}

function readFiles(entries) {
  return entries.map(({ name, buffer }) => ({ ...parseFile(buffer), name: name || null }));
}

module.exports = { QUICK_FIELDS, REQUIRED, MAX_OPTIONS, parseFile, readFiles, chooseMap, savedMaps, validateSavedMap, readCatalog, price, isVisible, availability, unmappedAnswer };
