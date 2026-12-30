---
name: rp-quick-magento
description: Quick-mode adapter that imports a public Magento / Adobe Commerce store into a new or existing Wix site with no credentials - products, options, variants, prices, stock, SKUs, images and categories, read from the storefront's own public GraphQL endpoint.
---

# rp-quick-magento

Reads a public Magento (Adobe Commerce) store and imports it into a new or existing Wix site. No
login, no owner keys, no browser automation. Into a new site, run the one command
(`quick-run.js --platform magento`). Into an existing site, follow the router: its destination and
setup steps come first (the site id, the notifications answer, the Wix Stores install and the catalog
baseline that protects what the site already holds), then these commands:

```
node resources/rp-quick-magento/scripts/quick-mode.js preflight <projectDir>
node resources/rp-quick-magento/scripts/quick-mode.js plan      <projectDir>
node resources/rp-quick-magento/scripts/quick-mode.js extract   <projectDir>
node resources/rp-quick-magento/scripts/quick-mode.js import    <projectDir> [--dry-run]
```

`config/source.magento.env` carries `MAGENTO_SITE_URL=https://<the storefront>` and, when the
operator needs to name a store view, `MAGENTO_STORE_VIEW=<code>`.

## What it reads

`POST /graphql`, with no token — the same endpoint the storefront's own JavaScript calls. Three
queries and nothing else:

| Query | What it gives |
| --- | --- |
| `storeConfig` | store view code, currency, locale, time zone |
| `categories(filters:{})` | every category: uid, name, url_path, path, level |
| `products(filter:{} sort:{name:ASC})` | sku, name, url_key, description, images with their labels, stock, creation date, price (regular and final), categories, and for a configurable product its options and per-variant sku, stock and price |

**Paging is sorted on purpose.** Without `sort`, Magento orders by relevance: a catalog read over
several minutes can hand back one product twice and another never.

## What it deliberately does not do

⚠️ **No fallback.** A store whose `/graphql` is absent (404/405), refused (403, a WAF) or challenged
stops at preflight and keeps the standard path. Reading the sitemap and structured data instead
would import a catalog with no options, no dates and no categories, and make the weaker result the
default.

⚠️ **The `Store` header is never assumed.** The reader asks the storefront which view it is, with no
header at all, and then states that view on every later call. On a live multi-store site,
`Store: default` was answered with a *different* view's catalog, currency and prices rather than
being refused. `MAGENTO_STORE_VIEW` makes the run block when the view served is not the view named.

⚠️ **`total_count` is not a completeness gate.** One live store answered 1807, then 1423, then 1807
within minutes, and a root category's `product_count` can disagree with the catalog total. The run
reports what it read; the stated total is recorded as what the store said when paging started.

**Set aside, never guessed:** a bundle, grouped or gift-card product; a product with no stated price;
a product with more option sets than Wix Stores takes. Each is reported with its SKU under
`skipped.product`, and the run is `partial`. A product whose type the store's own feed cannot return
has no SKU or name to report, so it is listed by its place in name order and its neighbours. Any
other feed error still stops the read.

**Flattened:** Magento states a category parent in `path`. The shared source shape is flat for every
quick platform, so categories import flat and the nesting is a declared exclusion
(`category-nesting`), not a silent loss.

**Not in Magento core:** a blog. Only a third-party extension publishes one, and it was absent on
every live store checked, so this adapter imports a store only.

## Page Builder descriptions

Magento's Page Builder stores content as a wrapper element whose inner markup is HTML-escaped
(`<div data-content-type="html">&lt;p&gt;…&lt;/p&gt;</div>`). `lib/read.js` decodes that wrapper
exactly once, and only where the wrapper is present; an ordinary description that shows an escaped
tag on purpose keeps it. Handed over as it arrives, those tags publish as visible text.

## The POST exception

The shared public reader (`rp-quick-runtime/lib/public-read.js`) is GET-only for every other
platform. This adapter is the first to declare a POST path, and the exception is narrow: one path,
the `Store` header only, a token-shaped value, `Content-Type: application/json` — and the same
robots.txt, pace, retry, challenge-stop and private-host rules as every GET. A redirected POST is
never re-sent.
