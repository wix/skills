# eCom — seeding

Seed by **running `seed-ecom.mjs` with a plan file** — don't hand-write the REST calls. The script
mints its own site token via the Wix CLI (logged-in session + `wix.config.json` required), sets the
site currency when the plan names one, installs Wix CMS and the eCom platform if needed, creates
the catalog collection, adds the Catalog plugin to it, attaches the images, inserts the items and
verifies they read back.

```bash
# from the project root (where wix.config.json lives):
node <SKILL_ROOT>/templates/ecom/seed/seed-ecom.mjs plan.json
```

`plan.json` is plain data — write it from the brief. Read what the site already holds first
(`read-site.mjs` lists its catalog collections and a sample of their items) and confirm the target
site and the proposed items before seeding. A frontend-only request never reseeds. The example
below illustrates fields, not a business's facts.

Every item gets an image — the default is an `imagePrompt` (AI-generated, ~1 Wix AI credit per
image, account-billed): the item itself in the brand's setting, always ending "no text, no
watermarks". For an asset the user supplied use `imageMediaId` (a file already in the site's Media
Manager: used as it is, no copy; a `static.wixstatic.com/media/<file id>` URL of a site file counts
as one), `imagePath` (a file on this machine) or `imageUrl` (their own hosted URL; verify with
`curl -sI` → 200) — never a stock or guessed URL. Images resolve in parallel and never block the
seed; a failed image leaves the item without one.

```json
{
  "currency": "USD",
  "collectionId": "Catalog",
  "items": [
    {
      "name": "Oak Cutting Board",
      "price": 48,
      "description": "End-grain oak, oiled by hand.",
      "quantity": 5,
      "sku": "OAK-1",
      "imagePrompt": "an end-grain oak cutting board on a linen cloth, soft window light, product photo, no text, no watermarks"
    },
    { "name": "Beeswax Polish", "price": 12, "quantity": 20, "imagePrompt": "a small tin of beeswax polish on a wooden bench, soft window light, no text, no watermarks" }
  ]
}
```

- `name` — the item's name; also the key the seed matches on.
- `price` — a number, 0 or more, in the site currency. One price per item.
- `description`, `sku` — optional text.
- `quantity` — a whole number, **on every item of the plan or on none**. With quantities the
  catalog tracks stock: Wix refuses a cart quantity over what is left and an order lowers the
  number; an item without a quantity in such a catalog is sold out. Without quantities every item
  is always available. A plan that mixes the two is refused, and so is a plan that disagrees with
  the rule of a collection that already exists.
- `collectionId` — default `Catalog`. A second catalog is a second run with another id (and
  `displayName`); the pages pass that id to the reads and to the add.
- `currency` — 3-letter ISO code, set **only when the brief names one**: a sentence about currency,
  or a price written with its unit ("$48", "€40"). Do **not** infer it from a language, a country,
  or an address. The seed sets the site to it first, because a collection's price is a bare number
  read in the site currency.

**Seeding is additive and idempotent** — an existing collection is used as it is, an item whose
name the collection already holds is left as it is, nothing is deleted or overwritten. The result's
`preexisting` names the items that were there before and are not in the plan; name them in the
close with the dashboard link and leave them to the owner.

## Supplied content

The general rules are in `templates/shared/SUPPLIED-CONTENT.md`. For eCom, each thing the user
lists for sale is one item: its name, its price, the sentence beside it as `description`, a stock
count as `quantity`. Their images only (`imagePath` / `imageUrl` / `imageMediaId`) — never an
`imagePrompt` beside supplied content.

## What the seed cannot do — tell the owner

- **Taking real orders needs a plan that accepts payments and a connected payment method**
  (dashboard → Accept Payments). A cart, its totals and a redirect session all work before that;
  the hosted checkout then tells the buyer the site cannot accept payments.
- Delivery (shipping rates, pickup), tax and coupons are the owner's settings in the dashboard;
  the cart reads whatever is configured.
- The result JSON's `installed` field says whether each app install succeeded.

## Escape hatch — individual functions
`setupEcom` composes exported steps — `installApp`, `createCatalogCollection`, `addCatalogPlugin`,
`existingItems`, `insertItems`, `buildItem`, plus `makeCtx()` — import them only for a partial
re-seed.

## Reference
Unexpected shape or an uncovered operation → read the live Wix API reference; every call the script
makes carries a `docs:` line with its reference page.
