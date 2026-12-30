---
name: rp-quick-squarespace
description: Quick-mode adapter that imports a public Squarespace store and blog into a new or existing Wix site with no credentials - products, variants, categories, category membership and posts, read from the site's own sitemap and pages.
---

# rp-quick-squarespace

Reads a public Squarespace site and imports it into a new or existing Wix site. No login, no owner
keys, no browser automation. Into a new site, run the one command (`quick-run.js --platform squarespace`);
into an existing site, follow the router: its destination and setup steps come first (the site id, the
notifications answer, the Wix apps, the catalog baseline that protects what the site already holds and
the blog author), then these commands:

```
node resources/rp-quick-squarespace/scripts/quick-mode.js preflight     <projectDir>
node resources/rp-quick-squarespace/scripts/quick-mode.js plan          <projectDir>
node resources/rp-quick-squarespace/scripts/quick-mode.js setup-author  <projectDir>
node resources/rp-quick-squarespace/scripts/quick-mode.js extract       <projectDir>
node resources/rp-quick-squarespace/scripts/quick-mode.js import        <projectDir> [--dry-run]
```

`config/source.squarespace.env` carries `SQUARESPACE_SITE_URL=https://<the site>`.

## What it reads, and what it deliberately does not

⚠️ **`?format=json` is not used.** Squarespace's robots.txt — the same file on every Squarespace
site — disallows `/*?format=json` (and `page-context`, `main-content`, `json-pretty`, `ical`) for
every crawler. That is the route this platform is usually read with, and this adapter does not use
it: the shared public reader refuses a disallowed path before the request is sent, and the preflight
records that it checked.

What it uses instead is the site's own sitemap and its pages. A Squarespace product page carries the
same product model that route would have returned, in one of three places depending on the template:

| Where | What it carries |
| --- | --- |
| `data-context` on the product block | variants, stock, images, tags, slug — the richest |
| `Static.SQUARESPACE_CONTEXT` → `product` | variants (stock nested in `stock`), option names |
| `#productDetails[data-variants]` + `Product` JSON-LD | variants, with name and description from the JSON-LD |

All three were found on live sites; two of them were not enough, which is why a reader is proved on
three sites before it ships.

**Collections are classified, never guessed.** A store can be at `/shop`, `/merch`, `/merch-1` or
`/art`. The sitemap lists every page; each collection root is read once and classified by its own
body class (`collection-type-products` / `collection-type-blog`).

**Categories come from the category pages.** The store page links each category as `?category=<name>`
(which robots.txt does not disallow), and that page lists the products in it, continued on the pages
its own "next" link points to. Category names a product model states join the same category.

**The blog comes from `?format=rss`** on each blog collection, which robots.txt also allows. The
feed carries only a blog's newest posts: every post the sitemap lists that the feed does not carry is
reported under `skipped.post` with its URL, and the run is `partial`, never `complete`.

## Preflight

Before anything is planned, preflight answers every route extract will use, on this site: the
sitemap, the store collection, one product page, the first category page of each store, and each
blog's feed. Any of them missing, private, malformed or challenged makes the preflight `blocked`
with the route named, and the run stops before the first Wix write.

A site with no store collection is blocked too: this adapter imports a store, so a blog-only
Squarespace site keeps the standard path. A product page in a template none of the three models
matches is set aside during extract and reported as skipped with its URL, never dropped silently.
A category with more than 200 listing pages stops extract with `LISTING_PAGE_LIMIT`, naming the
category, before anything is written: use the standard path for that store.

## Same steps as every quick platform

Setup clears the demo catalog Wix seeds (`clear-install-seeded-catalog`) and the import sweeps any
sample Wix adds later, before categories are matched. Product tags are saved for
`apply-deferred-product-tags`. Extract saves each product page as it reads it
(`state/quick-squarespace-pages.jsonl`, through the shared `page-reader.js`), so a run stopped at a time limit resumes from the next page.

## What has no source here

Category descriptions, images and parents; product published dates, vendor and image alt text; blog
tags. No allowed route states them (most exist only in the response the disallowed route would have
returned), so they are left empty. No run artifact lists these fields yet, as for every quick
platform: the merchant fills the ones that matter in Business Manager. Product tags a page states are
saved for `apply-deferred-product-tags`, not created. Stock, SKU, price, compare-at price, currency,
options and variants are all stated by the page and are imported; a variant that states no stock is
written in stock and counted in the closing review.

## Cost

One request per product page, one per category, one per collection root, plus the sitemap: a
store of about 50 products and a few categories reads in well under a minute. Reads are paced at two
a second, so 1,000 products take about 8–9 minutes of extract.
