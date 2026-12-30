---
name: rp-quick-lovable
description: Quick-mode adapter for a public Lovable store - products, prices, categories and stock read in a headless browser as a visitor sees them, with no credentials.
---

# Import a Lovable store

Run `source-detect.js` first, as the router says. It sends a store whose pages publish priced product data to
another reader, even when the store is named here. For a new site, use the router's one command (`quick-run.js`)
without `--platform`; give `--platform lovable` only when the user asks for this reader. For an existing site,
continue only when `discovery/source-platform.json` names `lovable`. Then follow the router's destination and setup
steps, set `LOVABLE_SITE_URL` in `config/source.lovable.env`, and run these in order from the skill root, stopping on
any refusal:

```sh
node resources/rp-quick-lovable/scripts/quick-mode.js preflight <projectDir>
node resources/rp-quick-lovable/scripts/quick-mode.js plan <projectDir>
node resources/rp-quick-lovable/scripts/quick-mode.js extract <projectDir>
node resources/rp-quick-lovable/scripts/quick-mode.js import <projectDir> [--dry-run]
```

- **Browser**: it needs Playwright with Chromium on this machine. When it is missing, the message says how to
  install it. To use a Chromium that is already installed, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`.
- **Field map**: preflight stops once with `needs_agent`. Follow
  [RENDERED-STORE.md](../rp-quick-runtime/RENDERED-STORE.md), then run the same command again.
- **A stop is final for its reason**: when the store refuses a page or a data request, sends a private key, or
  forbids a path in robots.txt, never work around it. Say what the message says.
- **Interrupted**: run the same command again. Pages already read are kept.

Not imported, and named in the completion report for the merchant: products with no price, a zero price, a price
range or options to choose, products shown twice with different details, anything past 500 products, and other
languages. A product that shows no stock is written in stock and named, so the merchant can check it.
