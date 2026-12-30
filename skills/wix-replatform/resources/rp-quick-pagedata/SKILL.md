---
name: rp-quick-pagedata
description: Quick-mode adapter for a public store on a platform we do not import - products, variants, categories and blog posts read from the structured product data its own pages publish, with no credentials.
---

# rp-quick-pagedata

Reads a public store that runs on no platform we import, from the schema.org product data its product
pages publish for search engines, and imports it into a new or existing Wix site. No login, no owner
keys, no browser automation, and the visible page is never read. Into a new site, run the one command
(`quick-run.js --platform pagedata`); into an existing site, follow the router as for every quick
platform, then these commands:

```
node resources/rp-quick-pagedata/scripts/quick-mode.js preflight     <projectDir>
node resources/rp-quick-pagedata/scripts/quick-mode.js plan          <projectDir>
node resources/rp-quick-pagedata/scripts/quick-mode.js setup-author  <projectDir>
node resources/rp-quick-pagedata/scripts/quick-mode.js extract       <projectDir>
node resources/rp-quick-pagedata/scripts/quick-mode.js import        <projectDir> [--dry-run]
```

`config/source.pagedata.env` carries `PAGEDATA_SITE_URL=https://<the store>`, and optionally
`PAGEDATA_PRODUCT_URL=<one product page>` when the store's sitemap does not name its product pages.

## What it reads

- **Product pages** come from the sitemaps robots.txt names (else `/sitemap.xml`): the URLs whose path
  says product or shop, else the URLs under the confirmed product page's first path segment.
- **Each product** is the page's JSON-LD `Product` or `ProductGroup`: name, description, brand, images,
  SKU, price per variant and stated stock. A `ProductGroup`'s options come from `variesBy`. The category
  is the breadcrumb item just before the product, flat.
- **The blog** is the RSS or Atom feed the home page advertises, written by the same blog writer as
  every quick platform. A store with no feed imports products only.

## Preflight and trial

First, the site must show no sign of a platform with its own reader: preflight sends the probe's own
requests to the shared `classify`, and stops on a Shopify, WooCommerce, WordPress, Squarespace or Magento
sign (or a refused page), even when `--platform pagedata` was given. Lovable and Base44 are the exception: priced
product data confirmed on the site goes first there, and only without it is the site left to that platform's reader. Then confirm the store as described below before starting the trial.

The first 10 product pages in sitemap order are read, and 80% of them (at any store size: 8 of 10,
4 of 5, 3 of 3) must give a name, a price and one currency. Fewer stops the run before the first Wix
write and names a failing page. The store currency is the trial pages'; a page in another currency
stops extract before anything is written.

## Set aside, never guessed

A page is its path and query (`/product?id=1`). A page whose data has no price, several prices with no named options, or options its variants do not
answer is listed under `skipped.product` with its URL and reason, and the run is `partial`. A product
an earlier run already put on Wix (found by its saved Wix id) is kept, not listed again. A variant
that states no stock is written in stock and counted in the closing review, as on every quick platform.
An advertised feed that cannot be read is listed under `skipped.post` with its address and the merchant's
action; a store with no feed simply has no blog.
`catalogFromListing` in the completion report gives the counts to compare with the old store.

## What has no source here

Product tags, category nesting, descriptions and images; compare-at prices; posts older than the feed;
forms, customers and orders. Saved pages (`state/quick-pagedata-pages.jsonl`) let a stopped extract
resume from the next page.

## Cost

One request per product page plus the sitemaps, the home page and the feed, paced at two a second:
1,000 products take about 8–9 minutes of extract.

## Store confirmation and language choice

Before trial, both routes require confirmed store evidence and priced product JSON-LD
on the home page or the single sampled product. A likely store cannot proceed.

Only parallel paths with matching queries can form a group. Language links help
label groups and detect conflicts. If they disagree with the paths, show the
affected URLs and offer standard import. It may require credentials. Never use a
saved choice to bypass this stop.

When extract pauses for a choice, show the counts and paired URLs in `quick-mode/storefronts.json`.
Ask “Do these groups repeat the same products? Which storefront language should we
keep? Other translations will be excluded.” Never guess a language for a default path.
Only after explicit confirmation write `quick-mode/storefront-choice.json` with
`{"fingerprint":"<offered fingerprint>","group":"<chosen group>","confirmed":true}`.
Resume extract in this project. A changed listing requires fresh confirmation.
If prior writes conflict, have the Import Operator inspect the saved IDs and resolve
the destination before continuing. Never delete products or switch automatically.
Compare the chosen catalog with the completion report's language selection.
