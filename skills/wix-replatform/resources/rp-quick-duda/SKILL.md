---
name: rp-quick-duda
description: Import a public Duda store into Wix Stores through the public Ecwid storefront API in quick mode.
---

# Import a Duda store

For a new site, use the router’s one-command flow with `quick-run.js --platform duda`.
For an existing site, follow the router’s destination and setup instructions. Confirm
the site ID and notification choice, install Wix Stores and capture the catalog baseline
before writing. Set `DUDA_SITE_URL` in `config/source.duda.env` to the storefront URL.
Run these stages in order from the skill root, stopping on any refusal.

```sh
node resources/rp-quick-duda/scripts/quick-mode.js preflight <projectDir>
node resources/rp-quick-duda/scripts/quick-mode.js plan <projectDir>
node resources/rp-quick-duda/scripts/quick-mode.js extract <projectDir>
node resources/rp-quick-duda/scripts/quick-mode.js import <projectDir> [--dry-run]
```

The reader discovers the public store and region from the site and storefront script.
It reads regional settings, categories, product listings and option selections without
source credentials. A brochure site has no importable store. If the catalog exceeds
300 listing requests or 1,000 selection requests, follow the Import Operator prompt
for standard import. Never delete a merchant-supplied site.

Prices include discounts and option adjustments before tax. Temporary prices may
persist. Review the import summary and `execution/quick-limit-recoveries.ndjson`
for moved or merged categories. Before launch, have the merchant set quantities
for variants that shared stock and check assumed availability in Business Manager.
