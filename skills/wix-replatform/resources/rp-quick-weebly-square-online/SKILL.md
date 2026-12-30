---
name: rp-quick-weebly-square-online
description: Import a public Square Online catalog with quick mode.
---

Use the quick run with `--platform weebly-square-online` and the public store address.
The reader checks the store identity and currency before reading products and categories.
A refusal stops the run. Follow the returned Import Operator instructions and reuse the
named destination when present. Never change identity to retry a challenge.

Review the completion summary and `execution/quick-limit-recoveries.ndjson` before launch.
Check untracked stock, hidden prices, option labels, missing images and omitted products.
Recreate discounts and add-ons in Business Manager. Add-ons that leave the price unchanged
may go undetected. The import covers public physical products and their categories only.
