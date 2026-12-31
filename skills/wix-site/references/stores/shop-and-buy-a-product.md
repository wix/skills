---
name: "Shop and Buy a Product"
description: End-to-end visitor flow for Wix Stores (Catalog V3, plus the Catalog V1 endpoints for older stores) — answer "what do you sell / show me X / is it in stock / any sales / do you ship or can I pick up / how much is shipping", pick a variant (size, colour, scent), add to the cart, change quantities, apply a coupon code, read totals, fill in the buyer, address and delivery, then place a free order or hand the visitor a prefilled checkout, through Query Products, Search Products, Query Variants, the eCommerce Current Cart, Cart V2 and the checkout URL. Includes the exact endpoints and the 400/404s you get when you guess.
---
# RECIPE: Shop and Buy a Product

## When to use this recipe

Any visitor request about a Wix Stores catalog or a purchase. Examples:

- "What do you sell?" / "Do you have journals?" / "Show me only the Wear items"
- "What colours does the journal come in? Is every colour in stock?"
- "Is the Breathing Cards deck available?" / "Is anything on sale?"
- "Add a Focus Candle in Fig and two mugs to my cart" / "Make it one mug, remove the candle"
- "I'm ready to pay" / "Do you ship or can I pick up?"
- "I have a coupon code" / "What would it cost in total, delivered to New York?"

## Inputs you need before STEP 4

| Input | How to get it |
|---|---|
| Visitor token | STEP 1 (`GenerateVisitorToken`, or reuse one already in the conversation) |
| Product `id`, `slug`, price range, stock status, options | STEP 2 (`POST /stores/v3/products/query` or `/search`) |
| Category `id` (only for "show me the X category") | STEP 3 (`POST /categories/v1/categories/query`); on a V1 store, STEP 3-V1 |
| `variantId` for the chosen size/colour/scent (**mandatory** for any product with options; use the single variant otherwise) | STEP 4 (`POST /stores/v3/products/query-variants`) |
| Cart line `id`s (for quantity changes / removal) | STEP 5 response (`cart.lineItems[].id`) |
| Cart `id` (for every Cart V2 call) | STEP 5 response (`cart.id`) |
| Buyer name, email, phone and delivery address | Ask the visitor before STEP 7 |
| Delivery method `code` and `appId` | STEP 8 (`GET /ecom/v2/carts/<CART_ID>/available-delivery-methods`) |
| `priceVerificationToken` and `payNow` | STEP 9 (`POST /ecom/v2/carts/<CART_ID>/calculate`) |

## Catalog version — check it first

Stores run on **Catalog V3** or the older **Catalog V1**, and each answers only its own endpoints. **Before STEP 2, call `GetBusinessDetails`** unless a `<site-context>` block from `WixREADME` already names the catalog: its Stores line says `V1_CATALOG` or `V3_CATALOG`. Don't start with a `/stores/v3/*` call to find out: on a V1 store it costs a failed call (`428`). If neither source names it, a `428` from `/stores/v3/*` means the store is V1. On a V1 store, replace STEP 2–4 with **STEP 2-V1** (and **STEP 3-V1** when they name a category) and build the cart line as STEP 2-V1 shows; STEP 5 onward is the same.

## Decision tree — pick the shortest path

- **"What do you sell?" / "Do you have X?"** → STEP 1 + STEP 2. Read the names, descriptions (`plainDescription` on V3, `description` on V1) and option names yourself and decide which match. Offer to add to cart.
- **Requirements like "SPF 50 or higher", "under €20", "size 42"** → read each candidate's `name` and description yourself and decide; do not extract the value with a regex. Names put numbers on either side ("Sunscreen 50 SPF", "SPF 30 Day Cream"), and a pattern that misses one makes you answer "none found" for a product the store sells.
- **"Show me only the <category>"** → STEP 1 + STEP 3 (find the category) + STEP 2b (search by category). On a V1 store: STEP 1 + STEP 3-V1.
- **"What sizes/colours/scents?" / "Is <colour> in stock?"** → STEP 2 for the product, then STEP 4 (variants carry per-choice stock).
- **"Is X available?" / "Anything on sale?"** → STEP 2 only: `inventory.availabilityStatus` and `compareAtPriceRange`.
- **"Add X to my cart"** → STEP 2 → STEP 4 (resolve `variantId`) → STEP 5 → STEP 6 (totals).
- **"Change quantity / remove"** → STEP 6 with the line `id`s from the last cart response.
- **"I have a coupon code"** → add the product (STEP 5), then the coupon (STEP 6a).
- **"What would X cost, delivered to <place>?"** → STEP 2 → STEP 4 → STEP 5 → STEP 8a with that product and place → set the method → STEP 9 for the total. Give the price, the delivery cost and the total. For the address send only what they told you (country, city) and the region it is in (`subdivision`, STEP 7); never make up a street or postal code. The product is already in the cart, so always finish with the checkout link (STEP 10) and say they can buy it there.
- **"I'm ready to pay" / "buy it for me"** → STEP 7 (buyer and address) → STEP 8 (delivery) → STEP 9 (calculate) → STEP 9a (confirmed free order only) or STEP 10 (checkout URL). Send the URL the API returns; never build one yourself, and do not create a redirect session (Common errors #7).
- **"Do you ship or can I pick up?" / "How much is shipping?"** → STEP 8a. Don't ask which product: if the cart is empty, put any in-stock product in it to check, then take it out. Ask only where they want it delivered if they didn't say, set the country (and city if they give it), then list the methods. Don't ask for a name, email or phone for this question.

**This recipe holds every call and body these paths need.** Go straight to the calls: don't search the docs or read the API reference for them first. Look something up only when a call fails in a way this page doesn't explain.

**Don't choose for the visitor.** When they ask for ideas ("a gift under $50"), show the products that fit, with prices, and stop there. Add to the cart only what they named or picked, or what their request settles by itself ("add the cheapest one").

**End every answer about products or prices with the next step**, as its last sentence: "Tell me which one you'd like and I'll put it in your cart and give you the checkout link." "You can order online" is not a next step.

All calls below run with the **visitor token** through `CallWixSiteAPI` / `ExecuteWixAPI`. Both return the API's real status and message on a failure (verified 2026-12-22: a rejected query came back as `400` with the field message, and a refused read as `403` with its error code, through each tool).

The `curl` examples show the HTTP call only. Through the MCP, pass the token as the tool's `visitorToken` argument, exactly as `GenerateVisitorToken` returned it. Never put it in code or in an `Authorization` header: inside `ExecuteWixAPI` use `wix.request({ method, url, body })`, which attaches it.

---

## STEP 1: Get a visitor token

Call `GenerateVisitorToken` once and reuse the `access_token` for every step. The cart is **owned by the visitor identity**: a new token means an empty cart and a `404 OWNED_CART_NOT_FOUND` on checkout.

---

## STEP 2: List or find products

`POST https://www.wixapis.com/stores/v3/products/query`

```bash
curl -X POST 'https://www.wixapis.com/stores/v3/products/query' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{
  "query": { "filter": { "visible": true }, "cursorPaging": { "limit": 100 } },
  "fields": ["CURRENCY", "PLAIN_DESCRIPTION"]
}'
```

Filterable fields on this endpoint: `id`, `slug`, `visible`, `handle`, `options.id`, created/updated dates. **`name` is not filterable** — fetch up to 100 and match client-side. For one product by URL slug: `"filter": { "slug": "breathing-cards" }`.

**Page size and next page.** The page size goes in `cursorPaging.limit`, at most 100 (`101` → `400 limit got 101, expected 100 or less`). A `paging` key is ignored and returns the default page. When `pagingMetadata.hasNext` is `true`, ask for the next page with the cursor **alone**:

```jsonc
{ "query": { "cursorPaging": { "limit": 100, "cursor": "<pagingMetadata.cursors.next>" } }, "fields": ["CURRENCY", "PLAIN_DESCRIPTION"] }
```

The cursor already holds the filter and sort. Sending `filter` or `sort` beside it → `400 Invalid cursor. Sort or filter can not be specified together with cursor` (`INVALID_CURSOR`).

**`fields`** adds data the default answer leaves out. The useful values: `CURRENCY` (formatted prices), `PLAIN_DESCRIPTION`, `URL` (the product page as `url.url`; a headless site without product pages returns none), `MEDIA_ITEMS_INFO` (every image, not only the main one), `DIRECT_CATEGORIES_INFO`, `VARIANT_OPTION_CHOICE_NAMES`. There is no `MEDIA`, `PRICE` or `INVENTORY` value: a word not in the API's list → `400 fields [at index N] enum must be in [...]`, and the message lists the valid ones. The main image, prices and stock come without asking.

**Filter keys are dotted strings**, one key per field path: `{ "directCategoriesInfo.categories": … }`, `{ "productData.productId": … }`. Writing the path as nested objects (`{ "productData": { "productId": … } }`) → `400 Field 'productData' is not declared as filterable`.

### What you need from the response (verified 2026-09-16)

```jsonc
{
  "products": [{
    "id": "f5007949-2d28-48e4-b0b2-6431b2badc77",   // ← productId for STEP 4 and catalogItemId for STEP 5
    "name": "Focus Candle",
    "slug": "focus-candle",
    "visible": true,
    "plainDescription": "<p>A slow-burning soy candle…</p>",  // only with PLAIN_DESCRIPTION; holds simple HTML: strip the tags before quoting it
    "currency": "ILS",                                 // only with CURRENCY
    "actualPriceRange":    { "minValue": { "amount": "65.00", "formattedAmount": "₪65.00" }, "maxValue": { … } },
    "compareAtPriceRange": { "minValue": { "amount": "140.00", "formattedAmount": "₪140.00" } },  // present → "on sale"
    "inventory": { "availabilityStatus": "IN_STOCK" },  // IN_STOCK | OUT_OF_STOCK | PARTIALLY_OUT_OF_STOCK
    "options": [{ "id": "…", "name": "Scent", "optionRenderType": "TEXT_CHOICES",
                  "choicesSettings": { "choices": [{ "name": "Cedar & Sage" }, { "name": "Fig" }, { "name": "Sea Salt" }] } }],
    "media": { "main": { "altText": "Focus Candle",
                         "image": { "url": "https://static.wixstatic.com/media/…~mv2.png", "width": 800, "height": 800 } } }   // may be absent
  }],
  "pagingMetadata": { "count": 8 }
}
```

- Price to show: `actualPriceRange.minValue.formattedAmount` (already in the site currency). If min ≠ max say "from …".
- "On sale" = `compareAtPriceRange.minValue.amount` > `actualPriceRange.minValue.amount`.
- `inventory.availabilityStatus === "OUT_OF_STOCK"` → say "sold out"; still list it.
- `options[]` tells you what the visitor must choose before STEP 5.
- Picture to show: `media.main.image.url`, a public `https://` address. No `fields` value is needed for it.

### STEP 2b: Products in a category

`POST https://www.wixapis.com/stores/v3/products/search` — the **only** product endpoint that can filter by category (`query` rejects `directCategoriesInfo`).

```bash
curl -X POST 'https://www.wixapis.com/stores/v3/products/search' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{
  "search": { "filter": { "directCategoriesInfo.categories": { "$matchItems": [{ "id": "<CATEGORY_GUID>" }] } } },
  "fields": ["CURRENCY"]
}'
```

Body is wrapped in `search` (a top-level `filter` is ignored). Operator is `$matchItems` with the key `id`; `$hasSome` is rejected. Response is `{ "products": [ … same shape as STEP 2 … ] }`.

The filter key is the one quoted string `"directCategoriesInfo.categories"`, dot included. In `ExecuteWixAPI` code write it the same way:

```js
const filter = { "directCategoriesInfo.categories": { $matchItems: [{ id: categoryId }] } };
// not { directCategoriesInfo: { categories: … } } → 400 Field 'directCategoriesInfo' is not declared as filterable
```

### STEP 2-V1: Products on a Catalog V1 store

`POST https://www.wixapis.com/stores-reader/v1/products/query`

```bash
curl -X POST 'https://www.wixapis.com/stores-reader/v1/products/query' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{ "query": { "filter": "{\"name\": {\"$contains\": \"sunscreen\"}}", "paging": { "limit": 100 } } }'
```

- `filter` is a **JSON string**, not an object. Unlike V3, `name` is filterable: `$contains` and `$startsWith` both work and ignore case. Drop the filter to list the whole catalog (`totalResults` gives the count).
- A name filter finds only names with that word: `$contains "sunscreen"` misses "Face Moisturiser 15 SPF". When the visitor asks by a property ("anything with SPF", "something vegan") or a name search comes back empty, list the whole catalog without a filter and read the names and descriptions yourself. Never say the store has none from a filtered search alone.
- Page size: `paging.limit`, at most 100. Next page: the same body with `paging.offset` raised by the limit, until `totalResults` is reached.
- The description is `description`, in simple HTML: strip the tags before quoting it.
- Add `"includeVariants": true` to get `variants[]`. When a variant has `stock.trackQuantity: true`, don't add more than `stock.quantity`: tell the visitor how many are left.

```jsonc
{
  "products": [{
    "id": "6858c206-c7a9-41d2-b66c-f4a080cfb479",          // ← catalogItemId for the cart
    "name": "Sunscreen 50 SPF",
    "slug": "sunscreen-50-spf",
    "priceData": { "currency": "EUR", "price": 12, "discountedPrice": 12,
                   "formatted": { "price": "€12,00", "discountedPrice": "€12,00" } },   // discountedPrice < price → "on sale"
    "stock": { "inStock": true, "inventoryStatus": "IN_STOCK" },
    "manageVariants": false,
    "productOptions": [],                                  // [{ "name": "Size", "choices": [{ "description": "Medium" }] }]
    "variants": [ … ]                                      // variant ids when manageVariants is true
  }],
  "totalResults": 2
}
```

Cart line for STEP 5 (same endpoint and `appId`), by product type:

| Product | `catalogReference.options` |
|---|---|
| No options (`productOptions: []`) | omit `options` |
| `manageVariants: true` | `{ "variantId": "<VARIANT_ID from variants[].id>" }` |
| `manageVariants: false` with options | `{ "options": { "Size": "Medium", "Color": "Red" } }` (option `name` → choice `description`) |

Verified 2026-10-25 on a V1 store: the name query returned "Sunscreen 50 SPF" and "Sunscreen 30 SPF", and `add-to-cart` with `{ "catalogItemId": "<id>", "appId": "215238eb-…" }` and no `options` added it.

---

## STEP 3: Categories (only when the visitor names one)

Catalog V3 only. On a V1 store this call answers `428 APP_NOT_INSTALLED`, even though the store has categories (verified 2026-12-30): use STEP 3-V1.

`POST https://www.wixapis.com/categories/v1/categories/query`

```bash
curl -X POST 'https://www.wixapis.com/categories/v1/categories/query' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{
  "query": { "filter": { "name": { "$exists": true } } },
  "treeReference": { "appNamespace": "@wix/stores", "treeKey": null }
}'
```

- `treeReference` is **top-level** and mandatory. An empty `filter` is rejected (`INVALID_FILTER`), hence the `$exists` condition.
- Response: `{ "categories": [{ "id": "8f01c2bf-…", "name": "Wear", "slug": "wear", "visible": true }] }`. Read the names yourself and pick the one the visitor means ("clothes" → Wear).

### STEP 3-V1: Categories on a Catalog V1 store

V1 calls them collections. List them, pick the one the visitor means by its name, then query the products in it:

```bash
curl -X POST 'https://www.wixapis.com/stores-reader/v1/collections/query' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{ "query": { "paging": { "limit": 100 } } }'
```

Response: `{ "collections": [{ "id": "…", "name": "New Arrivals", "slug": "new-arrivals", "visible": true }], "totalResults": 12 }`.

- A `numberOfProducts` of `0` here doesn't mean an empty collection: the count is filled in only when the body has `"includeNumberOfProducts": true` beside `query`.
- With more than 100 collections (`totalResults`), ask for the rest with `paging.offset`.

Take the `id` for the next call:

```bash
curl -X POST 'https://www.wixapis.com/stores-reader/v1/products/query' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{ "query": { "filter": "{\"collections.id\": {\"$hasSome\": [\"<COLLECTION_ID>\"]}}", "paging": { "limit": 100 } } }'
```

The products come back as in STEP 2-V1, with the same paging. For the built-in "All Products" collection (`00000000-000000-000000-000000000001`), drop the filter instead: filtering by that id can return nothing.

Verified 2026-12-30 with visitor tokens on several V1 stores: both calls answered `200`, and the filter returned only the products of the chosen collection. References: [Query Collections](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v1/catalog/query-collections), [V1 filters](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v1/catalog/filter-and-sort).

---

## STEP 4: Resolve the variant (size / colour / scent + per-choice stock)

`POST https://www.wixapis.com/stores/v3/products/query-variants` — **not** `/stores/v3/variants/query` (404).

```bash
curl -X POST 'https://www.wixapis.com/stores/v3/products/query-variants' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{ "query": { "filter": { "productData.productId": "<PRODUCT_GUID>" }, "cursorPaging": { "limit": 100 } }, "fields": ["CURRENCY"] }'
```

```jsonc
{
  "variants": [{
    "variantId": "…",                                       // ← options.variantId in STEP 5 (NOT "id")
    "optionChoices": [{ "optionChoiceNames": { "optionName": "Scent", "choiceName": "Fig" } }],
    "price": { "actualPrice": { "amount": "65.00", "formattedAmount": "₪65.00" } },   // formattedAmount only with "fields": ["CURRENCY"]
    "inventoryStatus": { "inStock": true }                  // ← per-choice stock
  }]
}
```

Match the visitor's words to `optionChoices[].optionChoiceNames.choiceName` (case-insensitive, accept synonyms like "grey" for "Charcoal" only if you say so). A product without options has exactly one variant — use it. If the requested choice has `inStock: false`, offer the choices that are in stock. When every returned variant has `inventoryStatus.inStock: false`, the product is sold out: say so, do not add it, and offer similar products that are in stock.

---

## STEP 5: Add to the cart

`POST https://www.wixapis.com/ecom/v1/carts/current/add-to-cart`

```bash
curl -X POST 'https://www.wixapis.com/ecom/v1/carts/current/add-to-cart' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{
  "lineItems": [
    { "catalogReference": { "catalogItemId": "<PRODUCT_GUID>", "appId": "215238eb-22a5-4c36-9e7b-e7c08025e04e", "options": { "variantId": "<VARIANT_ID>" } }, "quantity": 1 },
    { "catalogReference": { "catalogItemId": "<PRODUCT_GUID_2>", "appId": "215238eb-22a5-4c36-9e7b-e7c08025e04e", "options": { "variantId": "<VARIANT_ID_2>" } }, "quantity": 2 }
  ]
}'
```

```jsonc
{ "cart": {
  "id": "…", "currency": "ILS",
  "lineItems": [{
    "id": "4f4dc9f5-…",                                   // ← line id for STEP 6
    "productName": { "original": "Focus Candle" },
    "quantity": 1,
    "price": { "amount": "65.00", "formattedAmount": "₪65.00" },
    "descriptionLines": [{ "name": { "original": "Scent" }, "plainText": { "original": "Fig" } }],
    "availability": { "status": "AVAILABLE" }
  }]
} }
```

**Check the cart response, on both catalogs.** The cart can change what you asked for without an error:

- **Asking for more than is left is not an error.** The cart lowers the line to the stock left and returns no violation (verified: V3, 31 asked with 30 left → a line of 30, and `calculate` returned `violations: []` and priced 30; V1, 60 asked with 50 left → a line of 50). After STEP 5, and again after STEP 9, compare each line's quantity in the cart response (`lineItems[].quantity`; Cart V2 responses carry it in `quantityInfo`) with what you asked for. If it is lower, stop and ask the visitor to accept the new quantity before proceeding.
- **A line can be dropped.** If `lineItems` is missing a product you added (for example a product with options sent without its `variantId` or `options`), add it again with the right options before going on (Common errors #8).
- **A sold-out item is accepted.** Its line comes back `"availability": { "status": "NOT_AVAILABLE", "quantityAvailable": 0 }` with no error (verified 2026-12-14): that line cannot be bought. Remove it (STEP 6) and tell the visitor.

**Mark the cart as an agent sale, once, right after the first add.** A cart made through the current cart is stamped `WEB`, so without this the order looks like a storefront order to the owner. Use `cart.id` from the response:

```bash
curl -X PATCH 'https://www.wixapis.com/ecom/v2/carts/<CART_ID>' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{ "cart": { "id": "<CART_ID>", "source": { "channelType": "UCP_AGENTIC_CHECKOUT" } } }'
```

The response's `cart.source.channelType` is `UCP_AGENTIC_CHECKOUT`, and it stays through later adds, an address update, the delivery list and the checkout (verified 18 Dec 2026 with a visitor token; the `PATCH` and the address update again 2026-12-22). If this call fails, carry on: the purchase still works. Skip it for a cart you fill only to check delivery (STEP 8a).

Same call works for Restaurants dishes with the Orders app id — a visitor can hold shop and café items in **one** cart (verified: Flat White + planner, ₪105).

---

## STEP 6: Change quantities, remove lines, read totals

```bash
# quantity
curl -X POST 'https://www.wixapis.com/ecom/v1/carts/current/update-line-items-quantity' -H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{ "lineItems": [{ "id": "<LINE_ID>", "quantity": 1 }] }'
# remove
curl -X POST 'https://www.wixapis.com/ecom/v1/carts/current/remove-line-items' -H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{ "lineItemIds": ["<LINE_ID>"] }'
# totals (the cart entity itself has no totals)
curl -X POST 'https://www.wixapis.com/ecom/v1/carts/current/estimate-totals' -H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' -d '{}'
# read
curl 'https://www.wixapis.com/ecom/v1/carts/current' -H 'Authorization: <VISITOR_TOKEN>'
```

`estimate-totals` → `{ "cart": {…}, "priceSummary": { "subtotal": { "amount": "70.00", "formattedAmount": "₪70.00" }, "total": {…} } }`. Quote `formattedAmount`; never hardcode a currency symbol.

**Show every part of the total.** It can already include delivery (`priceSummary.shipping`) before the visitor chose a method, and tax. Return those fields too, and list each one that is not zero, so the numbers add up: "T-Shirt $20.00, coupon −$2.00, delivery $6.00, total $24.00", not "$20.00, −$2.00, total $24.00".

### STEP 6a: Apply a coupon code

Add the products first, then the code. One coupon per cart.

```bash
curl -X POST 'https://www.wixapis.com/ecom/v2/carts/<CART_ID>/add-coupon' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{ "coupon": { "code": "SAVE10" } }'
```

The code goes inside `coupon`; a top-level `code` → `400`. Then read the totals above: `priceSummary.discount` is what the coupon took off. Tell the visitor that amount, the delivery cost if the total includes one, and the new total. The coupon stays on the cart, so the checkout link (STEP 10) already includes it (verified 2026-12-24).

- `400 INVALID_COUPON_CODE`: the store has no such code. Say so and give the total without it. Don't try other codes.
- `428 COUPON_ALREADY_EXISTS`: it is already applied. Go on.
- In a STEP 9 answer the subtotal already has the coupon taken off and `priceSummary.discount` is `0`: read the amount from `summary.discounts[].total`.

---

## STEP 7: Buyer and address

STEP 7 to STEP 10 are the same for Catalog V3 and Catalog V1 stores.

Ask the visitor for their name, email, phone and delivery address, then put them on the cart. Use `cart.id` from STEP 5 for every Cart V2 call below: the cart you filled through the current cart is the same cart.

`PATCH https://www.wixapis.com/ecom/v2/carts/<CART_ID>`

```bash
curl -X PATCH 'https://www.wixapis.com/ecom/v2/carts/<CART_ID>' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{
  "cart": {
    "id": "<CART_ID>",
    "customerInfo": { "firstName": "Dana", "lastName": "Levi", "email": "dana@example.com", "phone": "+972501234567" },
    "deliveryInfo": { "address": { "addressLine": "12 Herzl St", "city": "Tel Aviv", "postalCode": "6100000", "country": "IL", "subdivision": "" } }
  }
}'
```

- The street goes in `addressLine`. `addressLine1` is dropped without an error.
- `subdivision`: the state or region, with the country in front: `"US-CA"`, `"FR-ARA"` for Lyon, `"ES-MD"` for Madrid, `"GB-ENG"` for London. Work it out from the city; don't ask the visitor. Send the widest region, never a department, province or county: `FR-69` and `ES-M` are refused. A store that delivers to parts of a country lists no delivery method without it (`428 INVALID_SUBDIVISION`). Leave it empty only for a country with no regions, or when you have no city.
- Use the visitor's own details only. Never make up an email or phone to get past a required field: ask.

---

## STEP 8: Delivery method

The cart needs an address before it lists or accepts a delivery method, pickup included. For a purchase that's the address from STEP 7.

### STEP 8a: Only asking about delivery

Delivery methods belong to a cart, so the check needs a cart with at least one item. **Don't ask the visitor which product.** Shipping and pickup are set per region, so any in-stock physical product shows which methods a country gets. If the visitor named a product, use it. If the cart is empty, take the first product from STEP 2 that is physical and in stock: `productType` `PHYSICAL` and `inventory.availabilityStatus` `IN_STOCK` on Catalog V3 (verified 2026-12-22), `productType` `physical` and `stock.inStock` `true` on Catalog V1. Don't use a digital product: it has nothing to deliver. Resolve the product's `variantId` as in STEP 4 and add one (STEP 5). Nothing is ordered. Then set only the country, without any buyer details:

```bash
curl -X PATCH 'https://www.wixapis.com/ecom/v2/carts/<CART_ID>' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{ "cart": { "id": "<CART_ID>", "deliveryInfo": { "address": { "country": "IL" } } } }'
```

A country is enough to list the methods in most stores (verified in review, 16 Dec 2026, and again 2026-12-22 with a visitor token). When the visitor named a city, send `city` and `subdivision` with it from the start (STEP 7): some stores deliver to parts of a country only. If the country alone answers `428 INVALID_SUBDIVISION`, ask which city it goes to. Then list them as below. If you added a product only to check, remove its line afterwards (STEP 6) unless the visitor wants it, and say the costs are for a sample item: prices can still depend on the order's weight or total.

```bash
# list
curl 'https://www.wixapis.com/ecom/v2/carts/<CART_ID>/available-delivery-methods' -H 'Authorization: <VISITOR_TOKEN>'
# set
curl -X POST 'https://www.wixapis.com/ecom/v2/carts/<CART_ID>/set-delivery-method' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{ "deliveryMethod": { "code": "<CODE>", "appId": "<APP_ID>" } }'
```

`availableDeliveryMethods[]` gives each method's `code`, `appId`, title and `cost`. Use this list to answer "do you ship or can I pick up?". Set the method the visitor picks, or the cheapest one if they don't mind, and tell them which one you set. Pass both `code` and `appId`.

An **empty list** with a valid address means the store doesn't deliver there, or has no shipping or pickup set up. Don't repeat STEP 7: tell the visitor delivery isn't available to that address and give the business contact details from `GetBusinessDetails`.

---

## STEP 9: Calculate, then finish

```bash
curl -X POST 'https://www.wixapis.com/ecom/v2/carts/<CART_ID>/calculate' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' \
-d '{ "refreshCart": true }'
```

```jsonc
{
  "cart": { "id": "<CART_ID>", "revision": "4", "orderPlaced": false, "businessInfo": { "currencyCode": "EUR" } },
  "summary": {
    "cartId": "<CART_ID>", "cartRevision": "4",
    "priceSummary": { "total": { "amount": "0.00" } },
    "paymentSummary": {
      "payNow": { "amount": "0.00" },
      "payLater": { "amount": "0.00" },
      "payAfterFreeTrial": { "amount": "0.00" },
      "totalAfterGiftCards": { "amount": "0.00" },
      "requiresPaymentAfterGiftCard": false,
      "subscriptionCharges": []
    },
    "priceVerificationToken": "<PRICE_VERIFICATION_TOKEN>",
    "violations": [], "spiViolations": []
  }
}
```

- Stop for an already placed order, an unresolved previous attempt, an ERROR or an unknown violation. Explain the problem. Fix cart errors before continuing. Disclose warnings and any stock reductions (STEP 5).
- Quote the full total and currency. Use STEP 10 for paid, deferred, subscription or uncertain payment cases. Only consider STEP 9a if all five amounts above are explicitly zero, no payment is required after gift cards, and there are no subscription charges.

### 9a. Confirm and place a free order once

**Before asking for confirmation**, read the saved cart immediately after STEP 9 with the same visitor token:

```bash
curl 'https://www.wixapis.com/ecom/v2/carts/<CART_ID>' -H 'Authorization: <VISITOR_TOKEN>'
```

Use this GET response's `cart.revision` as `<REVIEWED_REVISION>`. The calculation can return revision "4" while the stored cart is already at "5" on both catalogs. Never add one yourself or use a later revision to bypass a mismatch. Stop if the order is already placed, the saved cart is missing, or the items, quantities, buyer, currency or delivery differ from STEP 9. Review any changes before continuing.

Show the exact items, variants, quantities, buyer, delivery method and destination from the saved cart, plus the total, currency and warnings from STEP 9. Ask “Place this free order now?” Wait for an explicit yes to that summary. A shopping request or a request for a checkout link is not consent. If anything changes, repeat STEP 9 and ask again.

Only after confirmation, substitute the saved cart ID and GET revision from before consent below and set `confirmed` to true for **one attempt**. Never infer these values from the new calculation. Run this single `ExecuteWixAPI` call once, without retries or parallel calls. This passes the fresh token directly without copying it.

```js
async () => {
  const confirmed = false;
  const cartId = "<CART_ID>", revision = "<REVIEWED_REVISION>";
  if (!confirmed || !cartId || !revision || cartId.startsWith("<") || revision.startsWith("<"))
    return { notPlaced: true, reason: "confirmation required" };
  const base = `https://www.wixapis.com/ecom/v2/carts/${cartId}`;
  const calc = await wix.request({ method: "POST", url: `${base}/calculate`, body: { refreshCart: true } });
  const { cart, summary: s } = calc.data || {};
  if (cart?.orderPlaced !== false || cart.id !== cartId || s?.cartId !== cartId ||
      cart.revision !== revision || s.cartRevision !== revision)
    return { notPlaced: true, reason: "check order status and review cart again" };
  const safe = v => Array.isArray(v) && v.every(x => ["WARNING", "INFO"].includes(x?.severity));
  if (!safe(s.violations) || !safe(s.spiViolations))
    return { notPlaced: true, reason: "check violations", violations: s.violations, spiViolations: s.spiViolations };
  const p = s.paymentSummary;
  const zero = money => typeof money?.amount === "string" && /^0+(?:\.0+)?$/.test(money.amount);
  if (p?.requiresPaymentAfterGiftCard !== false ||
      ![s.priceSummary?.total, p.totalAfterGiftCards, p.payNow, p.payLater, p.payAfterFreeTrial].every(zero) ||
      !Array.isArray(p.subscriptionCharges) || p.subscriptionCharges.length ||
      typeof s.priceVerificationToken !== "string" || !s.priceVerificationToken.trim())
    return { notPlaced: true, reason: "hosted checkout" };
  const order = await wix.request({ method: "POST", url: `${base}/place-order`, body: { priceVerificationToken: s.priceVerificationToken } });
  return order.data?.orderId ? { orderId: order.data.orderId } : { outcomeUnknown: true };
}
```

Only `orderId` confirms success. Tell the visitor what was ordered and how it will arrive. For `notPlaced`, follow the reason above. Use STEP 10 only for the hosted checkout branch.

**Unknown outcome** (timeout, exception, missing order ID or lost response): stop. Do not retry, send another checkout link or start a replacement cart. Check order history or ask the store to verify first. A cart read alone does not rule out an order. A verified failed attempt requires a fresh review and new consent.

A `428 SITE_NOT_ACCEPTING_PAYMENTS` means the site can't take orders online at all, even free ones. Tell the visitor and give the business contact details from `GetBusinessDetails`.

---

## STEP 10: Something to pay: send the visitor to checkout

`POST https://www.wixapis.com/ecom/v2/carts/<CART_ID>/get-checkout-url`

```bash
curl -X POST 'https://www.wixapis.com/ecom/v2/carts/<CART_ID>/get-checkout-url' \
-H 'Authorization: <VISITOR_TOKEN>' -H 'Content-Type: application/json' -d '{}'
```

`<CART_ID>` is `cart.id` from STEP 5. Use this Cart V2 call, not `GET /ecom/v1/checkouts/<id>/checkout-url`: that one is deprecated and is removed on 1 February 2027.

→ `{ "checkoutUrl": "https://<site>/checkout?checkoutId=…" }`: the site's own checkout page, with the cart in it (verified 2026-11-26: it opens in the visitor's browser with the items and total). The buyer, address and delivery method from STEP 7 and STEP 8 are already filled in. Send this URL exactly as returned. Say "pay here to complete the order" and stop: payment cannot be completed through the API, and on a site without a payment provider the page will show that payment is unavailable.

If the visitor only wants to pay and won't share their details, you can skip STEP 7 to STEP 9 and call this directly: the checkout page collects them.

Do **not** create a redirect session (`POST /_api/redirects-api/v1/redirect-session` or `/headless/v1/redirect-session`). It needs a headless OAuth app client, which the visitor token is not, and answers `400 client Id does not seems to correspond to an headless oauth app`. The one case the checkout URL does not cover is a headless site whose own frontend has no `/checkout` page: if the visitor says the page is missing, give them the business contact details from `GetBusinessDetails` instead.

---

## Common errors and how to avoid them

### 1. A failed call and the visitor token

A `400`, `404` or `428` is about the request, not the token: read the message and fix the request. A `403` with an error code in its body is the API refusing that call for a visitor, also not the token: don't retry it. Do **not** mint a new token for it: a new token means a new, empty cart.

### 2. `POST /stores/v3/variants/query` → `404`

The variants endpoint is `POST /stores/v3/products/query-variants`. Docs search for "product variants" lists it as *Query Variants*.

### 3. `400 catalogItemId has size 0`

You built the cart body before the product query resolved (or read `_id` off a REST response). Product ids are `products[].id` in REST.

### 4. `400 lineItems[0].id is not a valid GUID`

Quantity updates need the **cart line id** from the last cart response, not the product id. Read the cart first if you no longer have it.

### 5. `404 OWNED_CART_NOT_FOUND` on a cart call

The cart belongs to a different visitor token (you minted a new one) or nothing was added. Reuse the token from STEP 1 and re-check `GET /ecom/v1/carts/current`.

### 6. Category filter returns nothing / `400 not declared as filterable`

Use `/products/search` with `"search": { "filter": { "directCategoriesInfo.categories": { "$matchItems": [{ "id": … }] } } }`. `query` cannot filter by category, and `$hasSome` is not accepted.

### 7. `400 client Id does not seems to correspond to an headless oauth app`

You asked for a redirect session. The visitor token cannot create one. Use the checkout URL (STEP 10); `/checkout?checkoutId=…` on the site's own domain is the right page.

### 8. Adding a product with options without `variantId`

The cart can drop the line without an error: on a V1 store, `add-to-cart` for a product with a Color option and no `options` returned `200` with `lineItems: []`, and `calculate` then gave `EMPTY_CART`. Always resolve the variant first (STEP 4, or the STEP 2-V1 table), and check that `lineItems` holds every product after STEP 5. A product without options still has one variant.

### 9. Saying "your order is placed" too early

A cart or a checkout is not an order. An order exists only after `place-order` returns an `orderId` (STEP 9a, nothing to pay) or after the visitor pays on the hosted page (STEP 10). Until then, never say "your order is placed".

### 10. `428` from `/stores/v3/*`

The store is on Catalog V1. Switch to STEP 2-V1; do not retry V3 endpoints or fall back to guessing. Calling `GetBusinessDetails` before STEP 2 avoids it.

`428 APP_NOT_INSTALLED` from `/categories/v1/categories/query` has the same cause: find the category with STEP 3-V1.

### 11. `428 MISSING_DELIVERY_ADDRESS` / an empty delivery list

`428 MISSING_DELIVERY_ADDRESS` from `available-delivery-methods` means the cart has no address yet: set one first (STEP 7, or only the country for STEP 8a), with the street in `addressLine`. An empty `availableDeliveryMethods` list with an address set is different: the store doesn't deliver there. Say so and give the business contact details; don't loop back to STEP 7.

`428 INVALID_SUBDIVISION` ("missing a subdivision, or its subdivision isn't recognized") means the store delivers to parts of that country, and the address has no region or a smaller area than a region. Set `subdivision` as STEP 7 says and list the methods again (verified 2026-12-28). It does not mean the store doesn't deliver there.

### 12. `400 Field 'productData' is not declared as filterable` (or `'directCategoriesInfo'`)

The filter key was written as nested objects. Write the whole path as one dotted key: `"productData.productId"`, `"directCategoriesInfo.categories"`.

### 13. `400 Invalid cursor. Sort or filter can not be specified together with cursor`

For the next page, send `cursorPaging` with the cursor and nothing else in `query`.

### 14. `400 fields [at index N] enum must be in [...]`

A `fields` value that doesn't exist, such as `MEDIA`. Leave `fields` to the values STEP 2 lists; the main image comes without asking.

---

## Constants

| Constant | Value |
|---|---|
| Wix Stores catalog `appId` (cart `catalogReference.appId`) | `215238eb-22a5-4c36-9e7b-e7c08025e04e` |
| Categories tree reference | `{ "appNamespace": "@wix/stores", "treeKey": null }` |
| Product read fields worth requesting | `["CURRENCY", "PLAIN_DESCRIPTION"]` |

Product, variant, category, line and checkout ids are per site and per visitor — discover them during the conversation.

---

## References

- [Query Products (V3)](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/query-products)
- [Search Products (V3)](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/search-products)
- [Query Variants (V3)](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/read-only-variants-v3/query-variants)
- [Query Categories](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/categories/query-categories)
- [Query Products (V1)](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v1/catalog/query-products)
- [eCommerce Integration (V1 cart lines)](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v1/catalog/e-commerce-integration)
- [Add To Current Cart](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart/current-cart/add-to-current-cart)
- [Estimate Current Cart Totals](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart/current-cart/estimate-current-cart-totals)
- [Add Coupon (V2)](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/add-coupon)
- [Update Cart (V2)](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/update-cart)
- [List Available Delivery Methods (V2)](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/list-available-delivery-methods)
- [Set Delivery Method (V2)](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/set-delivery-method)
- [Calculate Cart (V2)](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/calculate-cart)
- [Place Order (V2)](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/place-order)
- [Get Checkout URL (Cart V2)](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/purchase-flow/cart-v2/get-checkout-url)
