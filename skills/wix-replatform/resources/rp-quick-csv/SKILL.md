---
name: rp-quick-csv
description: Quick-mode adapter for a product CSV from any platform or made by hand - fixed code reads the file into the shared quick source shape and the shared quick writer imports it, into a new site or the site config/wix.env names, with one agent step only when the columns are unknown.
---

# rp-quick-csv

Quick mode for a file of products. Run it through the one command (`resources/rp-quick-runtime/`):

```bash
node skills/wix-replatform/scripts/quick-run.js <projectDir> --platform csv --source-file <file> [--source-file <file> ...] --site-type <type>
```

A public link to the file (a direct download link that answers the CSV itself) runs the same way
with `--source-url <link>` instead of `--source-file`: it is downloaded once into
`quick-mode/source/` (recorded in `quick-mode/link.json`) and read as the file. A link that opens a
web page (a share or sign-in page, a spreadsheet's edit link) stops with nothing written: ask the
person for a direct download link, or for the file itself. A rerun uses the saved copy; if that copy
is missing or changed, the run stops (`source_link_copy_changed`) rather than download it again.

Into a site that already exists: put its `WIX_SITE_ID` in `<projectDir>/config/wix.env` first, and
pass `--mute-notifications on|off` (ask the person whether to mute that live site's notifications;
the command's `needs_input` answer carries the question) instead of `--site-type`.
A product or category that was on that store before the import is held and reported, never taken
over or created twice.

Or command by command (`config/source.csv.env` holds `CSV_FILES=["<absolute path>", ...]`):

```
node resources/rp-quick-csv/scripts/quick-mode.js preflight <projectDir>
node resources/rp-quick-csv/scripts/quick-mode.js plan      <projectDir>
node resources/rp-quick-csv/scripts/quick-mode.js extract   <projectDir>
node resources/rp-quick-csv/scripts/quick-mode.js import    <projectDir> [--dry-run]
```

Only the reading is this adapter's (`lib/read.js`, `lib/report.js`). The file becomes the shared
quick source shape (`rp-quick-runtime/lib/source-shape.js`) and the shared quick writer imports it,
as for every public store.

## What is read

The column map comes from, in order:

1. a known export layout (`rp-source-csv` vendor profiles: Shopify, WooCommerce, Magento, BigCommerce),
   with its row grouping, column names and separators;
2. the common column names in `column-aliases.json` ("Name", "Price", "SKU", "Image", "Size", ...);
3. the column map the agent saved for this exact file, `quick-mode/csv-column-map.json`.

Rows are grouped into products and variants (by a key column that repeats, a parent column, or one
row per product). Each product gets its name, description, visibility, images, up to three options,
its variants (SKU, price, compare-at or sale price, stock state, weight), SEO title and description,
tags (saved for a later standard import, not created) and categories. Categories are flat: each
category path's last level becomes one category. Stock is a state (in or out of stock); a quantity is
read only to tell that state, as for every quick platform.

Not imported, and counted per column in the completion report: every column with no field here (barcode,
cost, brand and anything else).

A weight whose unit the file states (a header such as "Variant Grams" or "Weight (kg)", else a
weight-unit column) is written in the store's unit (`lib/weight.js`): read from a product on the
store, or else taken from the site's country and checked after the writes. A weight with no stated
unit is sent as written, in the store's unit.

Set aside with a reason, and listed row by row: a row with no product name; a product with a blank
price (a stated 0 is a price) or a price that is not a number; a variant with no value for one of its
product's options; a product with more than three options; a variant row whose product is not in the
file; a second product with the same id; a row type the import does not read. The rest are written.

## Store settings

A file states no store settings. When it has a `Currency` column (one currency for the whole file),
that is the site's currency, set as for any quick platform. Otherwise the products are priced in the
site's own currency. The time zone and language are always the site's own, and the closing review
lists them for cutover. Several currencies in one file stop the run at preflight: quick mode never
converts prices.

## When preflight stops

Preflight reads the whole file before any site is created and writes `quick-mode/preflight.json`.
The command answers with its `reason`:

- `csv-columns-unmapped` (`needs_agent`, 14): fixed code cannot tell which column is the name or the
  price. The details
  (`unmapped`: the headers, five sample rows, the quick fields and the file's `fileSha256`) are in
  `quick-mode/preflight.json`. Do not ask the merchant. Write the column map below, then run the same
  command again.
Each of the others is `blocked` (12):

- `csv-no-product-file`: the file has customer or order columns and no price. Quick mode imports
  products only: import that file with the step-by-step skill, in a new project. Write no map.
- `csv-no-importable-rows`: every product row is set aside (`setAside` lists them). Fix the file.
- `csv-currencies-mixed`: the file states more than one currency, on any row.
- `csv-currency-unreadable`: a row's currency is not a three-letter code (`unreadableCurrencies` lists
  them). Fix the file.
- `source_file_changed`: this project already imported its files and a file changed. Import the
  changed file as a new project into the same site (see below).

Into an existing site already in use, a currency the file states that differs from the site's is the
owner's to approve: the command answers `needs_input`, reason `site_regional_approval`, with its
`requestId` and `choices` (`change` or `keep`). Ask the person, record the answer with `node
scripts/user-action.js answer --project <projectDir> --request <requestId> --choice change|keep`,
then run the same command again. On `keep`, priced products are held (the site's own currency stays).

The column map, `quick-mode/csv-column-map.json`:

```json
{ "fileSha256": "<from the answer>", "layout": "flat",
  "columns": { "name": "Product", "price": "Cost", "images": "Picture" },
  "multiValue": { "images": "|" } }
```

- `columns`: quick field -> the header that holds it (a list for several image columns). `name` and
  `price` are required. Map a column only when its samples show it holds that field: a merchant's own
  cost is a price only when the file has no other price.
- `layout`: `grouped` when rows that share a key (or a product name) are the variants of one product;
  otherwise `flat`. Leave it out to let the reader decide.
- `multiValue`: the separator inside one cell, for `images`, `tags` or `categories`.

Several files that each need a map: write `{ "maps": [ ... ] }`, one map like the one above per file,
each with its own `fileSha256`. A map saved for another file is ignored; an invalid one is answered
the same way with `errors`.

## A corrected file

A file changed after its import was planned stops the run: nothing unplanned is imported. Import the
corrected file as a new project into the same site (its `WIX_SITE_ID` in the new project's
`config/wix.env`): a product already on the site is never written over or created twice; the
report lists it as already on the site.

## Its report rows

Written to the completion report and the handoff (`operatorActions`):
`csv-columns-not-imported` (columns with no field, with counts), `csv-category-leaf-merged` (two
category paths that ended in one category name), and `csv-rows-skipped` (rows set aside, **Requires
Import Operator**, with a prompt). The details are in `quick-mode/csv-read.json`.
