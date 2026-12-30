---
name: rp-quick-wordpress
description: Runs the bounded deterministic public quick-import adapter for a WordPress site with no store - its blog categories, tags and posts.
---

# rp-quick-wordpress

Use only when the router selected this resource for `managementImportMode=quick` and the source is
WordPress with no WooCommerce store (`sourcePlatform=wordpress`). It imports the blog only: the
categories, tags and posts of the public `/wp-json/wp/v2/` routes, as Wix blog categories, tags and
posts. It is the `rp-quick-woocommerce` adapter's blog half: the same commands and the same blog
writer, run with this folder's `quick-mode.json`. It uses no credentials, no browser and no LLM mapping.

```bash
node skills/wix-replatform/resources/rp-quick-wordpress/scripts/quick-mode.js preflight <projectDir>
node skills/wix-replatform/resources/rp-quick-wordpress/scripts/quick-mode.js plan <projectDir>
node skills/wix-replatform/resources/rp-quick-wordpress/scripts/quick-mode.js extract <projectDir>
node skills/wix-replatform/resources/rp-quick-wordpress/scripts/quick-mode.js import <projectDir> [--dry-run]
```

Or the whole path as one command: `scripts/quick-run.js ... --platform wordpress` (see `resources/rp-quick-runtime/`).

**Store gate.** `preflight` first reads the REST index `/wp-json/`. Any `wc/` entry in its `namespaces`
means a WooCommerce store: preflight is `blocked` (with a `reason`) and no blog route is read. Use the
WooCommerce adapter for a store whose Store API answers; a store whose Store API errors is named as a
store that cannot be read, never as a site with no store. An index that cannot be read, or has no
`namespaces` list, is `blocked` too: the source stays on the standard path. The one exception is a
`*.wordpress.com` site: it has no index of its own and cannot run a store, so the gate passes when
WordPress.com's public API answers (otherwise `blocked`, with the API address and status as the
reason), and every blog route is read from that API
(`https://public-api.wordpress.com/wp/v2/sites/<site>/...`, `wpRestUrl` in
`rp-source-wordpress/lib/wp-http.js`).

**Locale.** `plan` writes `discovery/source-locale.json` from the home page's `<html lang>`. There is
no store, so no currency: the plan writes nothing priced, so setup keeps the site's own currency and
nothing asks for it. The time zone keeps the site's own zone and is confirmed at cutover, as in quick
WooCommerce. Language and locale must be known, as in every quick run.

**Setup.** Setup installs Wix Blog only (never Wix Stores) and provisions the fallback Blog member
that authors every post.

**Not imported** (declared in `excluded[]`, one coverage row each): pages, comments, custom post types,
users, menus, products, plugin data, draft/private/password-protected content, and media the posts do
not reference.

Limits, recoveries, crosswalk (`state/crosswalk/quick-mode.json`), dry-run isolation and the blog
writer are the WooCommerce adapter's; see `resources/rp-quick-woocommerce/SKILL.md`.
