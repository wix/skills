---
name: rp-quick-godaddy-builder
description: Import a public GoDaddy store into Wix Stores through the public GoDaddy storefront API in quick mode.
---

# Import a GoDaddy store

For a new site, use the router’s one-command flow with `quick-run.js --platform godaddy-builder`.
For an existing site, follow the router’s destination and setup instructions. Confirm
the site ID and notification choice, install Wix Stores and capture the catalog baseline
before writing. Set `GODADDY_SITE_URL` in `config/source.godaddy-builder.env` to the storefront URL.
Run these stages in order from the skill root, stopping on any refusal.

```sh
node resources/rp-quick-godaddy-builder/scripts/quick-mode.js preflight <projectDir>
node resources/rp-quick-godaddy-builder/scripts/quick-mode.js plan <projectDir>
node resources/rp-quick-godaddy-builder/scripts/quick-mode.js extract <projectDir>
node resources/rp-quick-godaddy-builder/scripts/quick-mode.js import <projectDir> [--dry-run]
```

Quick mode requires one confirmed live store with at most 500 products.
Check the completion summary and `execution/quick-limit-recoveries.ndjson`
before launch. Review hidden free products, one-off subscriptions, assumed
inventory, omitted products, missing images and unverified category links.
For an incomplete catalog, follow the retry instructions on the recorded site.
