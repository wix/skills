'use strict';

// Weights in the unit the file states, written in the site's unit. Wix Stores keeps one weight unit
// per store (KG or LB), refuses a unit on the product and takes every number in its own unit, so a
// Shopify "Variant Grams" of 168 on a pound store would read 168 lb. No Wix API returns the store's
// unit before a product exists: it is read from a product already on the store, or else taken from
// the site's country (pounds in the countries that weigh in pounds), and checked after the writes.

const KG_PER = Object.freeze({ g: 0.001, kg: 1, lb: 0.45359237, oz: 0.028349523125 });
const SITE_UNIT_KG = Object.freeze({ KG: 1, LB: KG_PER.lb });
const POUND_COUNTRIES = new Set(['US', 'LR', 'MM']);
const UNIT_NAMES = Object.freeze({
  g: 'g', gr: 'g', gram: 'g', grams: 'g', kg: 'kg', kgs: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg',
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb', oz: 'oz', ounce: 'oz', ounces: 'oz',
});

const text = (value) => String(value == null ? '' : value).trim();
// "g", "Grams", "lbs." -> "g", "g", "lb"; anything else -> null.
function unitOf(value) { return UNIT_NAMES[text(value).toLowerCase().replace(/\.$/, '')] || null; }
// A header that names its unit: "Variant Grams", "Weight (kg)", "Weight [lb]".
function headerUnit(header) {
  const name = text(header).toLowerCase();
  if (/\bgrams\b/.test(name)) return 'g';
  const inBrackets = name.match(/[([]\s*([a-z.]+)\s*[)\]]\s*$/);
  return inBrackets ? unitOf(inBrackets[1]) : null;
}

// The number in the site's unit, to the gram (three decimals of a kilogram or a pound).
function convert(value, unit, siteUnit) {
  if (!KG_PER[unit] || !SITE_UNIT_KG[siteUnit]) return value;
  return Number((value * KG_PER[unit] / SITE_UNIT_KG[siteUnit]).toFixed(3));
}

// A product row with each stated-unit weight in the site's unit. A weight with no stated unit is the
// site's own number and is left as written. Returns the row and how many weights were converted.
function inSiteUnit(row, siteUnit) {
  let converted = 0;
  const variants = (row.variants || []).map((variant) => {
    if (!variant || !Number.isFinite(variant.weight) || !variant.weightUnit) return variant;
    converted += 1;
    return { ...variant, weight: convert(variant.weight, variant.weightUnit, siteUnit) };
  });
  return { row: { ...row, variants }, converted };
}
const hasStatedUnit = (rows) => rows.some((row) => (row.variants || []).some((variant) => variant && Number.isFinite(variant.weight) && variant.weightUnit));

// The store's weight unit: from a product on it, or else from the site's country.
async function siteWeightUnit(wix, writers) {
  const read = await wix.send(writers.buildQueryStoresProductsRequest({ cursorPaging: { limit: 1 } }, ['WEIGHT_MEASUREMENT_UNIT_INFO']));
  const unit = read && read.products && read.products[0] && read.products[0].physicalProperties
    && read.products[0].physicalProperties.weightMeasurementUnitInfo && read.products[0].physicalProperties.weightMeasurementUnitInfo.weightMeasurementUnit;
  if (SITE_UNIT_KG[unit]) return { unit, basis: 'store' };
  const properties = await writers.getSiteProperties(wix);
  const country = text(properties && properties.locale && properties.locale.country).toUpperCase() || null;
  return { unit: POUND_COUNTRIES.has(country) ? 'LB' : 'KG', basis: 'country', country };
}

module.exports = { KG_PER, POUND_COUNTRIES, unitOf, headerUnit, convert, inSiteUnit, hasStatedUnit, siteWeightUnit };
