'use strict';

// The CSV's own operator actions, beside the shared ones: the columns not imported, the category
// names several paths end in, and the rows set aside. Each is a durable row of `operatorActions` in
// execution/completion-report.json and the quick handoff, where every quick platform's items go.

const READ_FILE = 'quick-mode/csv-read.json';
const ACTION_PREFIX = 'quick-csv:';

function csvActions(read, products) {
  const rows = [];
  const names = (ids) => ids.map((id) => products.get(String(id))).filter(Boolean).slice(0, 3);
  const notCarried = Object.entries(read.notCarried || {}).sort((a, b) => b[1] - a[1]);
  if (notCarried.length) {
    rows.push({
      actionId: `${ACTION_PREFIX}columns-not-imported`, code: 'csv-columns-not-imported', severity: 'low', role: 'cutover-operator', entity: 'stores/product',
      action: `Cutover Operator: ${notCarried.length} column(s) of the file have no field in this import and were not imported (each row in affected names the column and how many products have a value in it). If a value is needed, enter it in Business Manager > Store Products.`,
      affectedCount: notCarried.length,
      affected: notCarried.map(([column, count]) => ({ column, products: count })),
      artifactRefs: [READ_FILE],
      resolutionEvidence: 'The needed values are entered on the products in Business Manager, or the operator accepts them as not needed.',
    });
  }
  if ((read.mergedCategories || []).length) {
    rows.push({
      actionId: `${ACTION_PREFIX}category-leaf-merged`, code: 'csv-category-leaf-merged', severity: 'low', role: 'cutover-operator', entity: 'stores/category',
      action: `Cutover Operator: ${read.mergedCategories.length} category name(s) end more than one category path in the file, so each became one category on Wix (each row in affected names the paths and products). If they must stay apart, create the second category in Business Manager > Store Products > Categories and move its products.`,
      affectedCount: read.mergedCategories.length,
      affected: read.mergedCategories.map((entry) => ({ category: entry.category, paths: entry.paths, products: names(entry.products) })),
      artifactRefs: [READ_FILE],
      resolutionEvidence: 'The categories are split in Business Manager, or the operator accepts one category.',
    });
  }
  if ((read.setAside || []).length) {
    rows.push({
      actionId: `${ACTION_PREFIX}rows-skipped`, code: 'csv-rows-skipped', severity: 'medium', role: 'import-operator', entity: 'stores/product',
      action: `**Requires Import Operator:** ${read.setAside.length} row(s) of the file were set aside and not imported (each row in affected names the file, the line and the reason). Fix them in the file and import it again into the same site.`,
      importOperatorPrompt: 'Requires Import Operator. Open quick-mode/csv-read.json and fix, in the CSV file, each row listed under setAside, in place (keep every other row, and do not delete a listed row: a later product of the same name would then get a new URL and be created again) (a missing or unreadable price, a missing name or option value, more than three options, a variant row whose product is not in the file, a reused id, or the same variant twice). Then import the fixed file as a new project into the same site: put this site\'s WIX_SITE_ID in the new project\'s config/wix.env and run `node scripts/quick-run.js <newProjectDir> --platform csv --source-file <fixed file> --mute-notifications on|off`. A product already on the site is never written over or created twice; the new report lists it as already on the site.',
      deadlineReason: 'before switching traffic; these products are missing from the store',
      affectedCount: read.setAside.length,
      affected: read.setAside.map((entry) => ({ file: entry.file, line: entry.line, reason: entry.reason, ...(entry.name ? { name: entry.name } : {}), ...(entry.sku ? { sku: entry.sku } : {}) })),
      artifactRefs: [READ_FILE],
      resolutionEvidence: 'A later import of the fixed file lists none of these rows under setAside, and the products are on the site.',
    });
  }
  return rows;
}

// Adds the CSV rows to the summary's operator actions (replacing any from an earlier pass) and a
// short `csv` block with the counts.
function attachCsvActions(summary, read, productRows) {
  if (!read) return summary;
  const products = new Map((productRows || []).map((row) => [String(row.id), row.name]));
  const others = (summary.operatorActions || []).filter((row) => !String(row.actionId || '').startsWith(ACTION_PREFIX));
  const rows = csvActions(read, products);
  const unit = summary.weightUnit;
  if (unit && unit.storeUnit && unit.storeUnit !== unit.unit) {
    const affected = (productRows || []).flatMap((row) => (row.variants || []).filter((variant) => variant && Number.isFinite(variant.weight) && variant.weightUnit)
      .map((variant) => ({ name: row.name, ...(variant.sku ? { sku: variant.sku } : {}), weight: variant.weight, unit: variant.weightUnit })));
    rows.push({
      actionId: `${ACTION_PREFIX}weight-unit-mismatch`, code: 'csv-weight-unit-mismatch', severity: 'high', role: 'cutover-operator', entity: 'stores/product',
      action: `Cutover Operator: ${affected.length} weight(s) were written in ${unit.unit}, but the store weighs in ${unit.storeUnit}, so they are wrong (each row in affected gives the product, its SKU and its weight as the file states it). Enter each weight in ${unit.storeUnit} in Business Manager > Store Products, or change the store's weight unit to ${unit.unit} in its settings.`,
      affectedCount: affected.length, affected, artifactRefs: [READ_FILE],
      resolutionEvidence: 'The weights on the products match the file, or the store weighs in the unit they were written in.',
    });
  }
  if (rows.length || summary.operatorActions) summary.operatorActions = [...others, ...rows];
  summary.csv = { notCarried: read.notCarried || {}, setAside: (read.setAside || []).length, mergedCategories: (read.mergedCategories || []).length };
  return summary;
}

module.exports = { attachCsvActions, csvActions, READ_FILE };
