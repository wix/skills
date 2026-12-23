---
name: "Update Product Stock and Pre-Order (Catalog V3)"
description: "Changes the stock and pre-order settings of existing Catalog V3 product variants through their inventory items. Covers finding a variant's inventory item by product name or SKU, setting a quantity, adding or removing units, marking a variant in or out of stock, putting many products or the whole catalog in stock and creating the inventory items they lack, starting or stopping quantity tracking, and enabling or disabling pre-orders with a message and a limit."
---
# Update Product Stock and Pre-Order (Catalog V3)

Stock and pre-order settings are not part of the product. Each variant normally has an inventory item (one per location when the store has several), and the calls below change it without a product `revision` or a variants array. "Mark X in stock", "add 2 units", "set every product to 20 in stock", "stop tracking inventory" and "allow pre-orders for X" all use them. To give stock to variants that a product update has just created, use **Set Stock for New Variants** in [Update Product with Options (Catalog V3)](update-product-with-options.md).

## Required APIs

- [Search Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/search-products)
- [Query Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/query-products) and [Get Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/get-product), for products Search Products has not indexed yet
- [Query Inventory Items](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/inventory-items-v3/query-inventory-items)
- [Query Variants](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/read-only-variants-v3/query-variants), for the variants of many products at once
- [Bulk Update Inventory Items](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/inventory-items-v3/bulk-update-inventory-items)
- [Bulk Increment Inventory Items By Variant And Location](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/inventory-items-v3/bulk-increment-inventory-items-by-variant-and-location) and [Bulk Decrement Inventory Items By Variant And Location](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/inventory-items-v3/bulk-decrement-inventory-items-by-variant-and-location)
- [Bulk Increment Inventory Items](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/inventory-items-v3/bulk-increment-inventory-items) and [Bulk Decrement Inventory Items](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/inventory-items-v3/bulk-decrement-inventory-items), when you already hold the inventory item `id`
- [Update Inventory Item](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/inventory-items-v3/update-inventory-item)
- [Bulk Create Inventory Items](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/inventory-items-v3/bulk-create-inventory-items), for variants that have no inventory item

## Confirmation

A request that names the product and the change ("add 2 units to the Fertile Eggs", "mark the Tote Bag out of stock") is the user's confirmation. Ask first when:

- the product or the variant is unclear: the name matches no product or several, or the product has several variants and the user named none and did not say "all";
- the change covers more than 5 products or the whole catalog, and the user has not told you to go ahead;
- a tracked variant is to be marked in stock without a number (see Step 2);
- pre-orders are being enabled and the user gave no message for customers.

To put more than 5 products in stock, or products the user did not name one by one ("all my products", "everything that is sold out"), go straight to [Put Many Products in Stock](#put-many-products-in-stock).

## Step 1: Find the inventory items

Every call in this recipe is complete and was run as written: send it without looking up its schema first.

**Lookups lag behind a new product.** Search Products, the `product.variantSku` filter and the `product` object on inventory items can miss a product created in the last seconds (on a site set up minutes ago, longer). Get Product and Query Products read the catalog itself and see it at once. So, in the same execution: when a lookup returns nothing for a product that should exist, wait 3 seconds and send it again, up to 3 times, before you try the next fallback; never tell the user a product or SKU does not exist until the Query Products fallback below also found nothing.

**By product name.** Users often put the variant in the product name ("the red Eval Tee", "Large Hoodie"). Search for the product name without the choice word, and keep the choice (`Red`, `Large`) to select the variant afterwards. Resolve the product with an exact, case-insensitive name filter:

```bash
curl -X POST "https://www.wixapis.com/stores/v3/products/search" \
  -H "Content-Type: application/json" \
  -H "Authorization: <AUTH>" \
  -d '{ "search": { "filter": { "name": "Product name" } } }'
```

When that returns nothing, the user may have given part of the name: search `{ "search": { "search": { "expression": "Product name", "fields": ["name"], "mode": "AND" } } }` and pick a clear match from `products[].name`. Search can also miss a product created in the last few seconds: if both return nothing, list the products with `POST https://www.wixapis.com/stores/v3/products/query` and `{ "query": { "cursorPaging": { "limit": 100 } } }` and match `name` in code, ignoring case. Then query the inventory items by the `products[].id`:

```bash
curl -X POST "https://www.wixapis.com/stores/v3/inventory-items/query" \
  -H "Content-Type: application/json" \
  -H "Authorization: <AUTH>" \
  -d '{ "query": { "filter": { "productId": { "$in": ["{productId}"] } }, "cursorPaging": { "limit": 1000 } } }'
```

**By SKU.** The inventory filter `{ "product.variantSku": "TEE-RED-L" }` (case-sensitive) is the fast path, but it and the Search Products SKU filter both miss a product created seconds ago. The SKU itself is on `product.variantsInfo.variants[].sku` in a default Get Product response, which is current at once. Run this lookup as written, in the same execution as the update:

```javascript
const sku = "TEE-RED-L";
const sameSku = value => (value ?? "").toLowerCase() === sku.toLowerCase();
const queryItems = filter => wix.request({
  method: "POST",
  url: "https://www.wixapis.com/stores/v3/inventory-items/query",
  body: { query: { filter, cursorPaging: { limit: 1000 } } }
}).then(response => response.data.inventoryItems);
let item = (await queryItems({ "product.variantSku": sku }))[0];
if (!item) {
  const page = (await wix.request({
    method: "POST",
    url: "https://www.wixapis.com/stores/v3/products/query",
    body: { query: { cursorPaging: { limit: 100 } } }
  })).data;
  let candidates = page.products;
  if (page.pagingMetadata.hasNext) {
    candidates = (await wix.request({
      method: "POST",
      url: "https://www.wixapis.com/stores/v3/products/search",
      body: { search: { filter: { "variantsInfo.variants": { $matchItems: [{ sku }] } } } }
    })).data.products;
  }
  let match = null;
  for (const candidate of candidates) {
    const product = (await wix.request({
      method: "GET",
      url: `https://www.wixapis.com/stores/v3/products/${candidate.id}`
    })).data.product;
    const variant = product.variantsInfo.variants.find(v => sameSku(v.sku));
    if (variant) { match = { productId: product.id, variantId: variant.id, productName: product.name }; break; }
  }
  if (!match) return { status: "NO_VARIANT_WITH_THIS_SKU" };
  for (let attempt = 0; attempt < 6 && !item; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 3000));
    item = (await queryItems({ productId: { $in: [match.productId] } })).find(i => i.variantId === match.variantId);
  }
}
if (!item) return { status: "INVENTORY_ITEM_NOT_FOUND" };
```

`item` then holds the `id`, `revision` and `trackQuantity` that Step 2 needs. Tell the user a SKU does not exist only when this lookup returns `NO_VARIANT_WITH_THIS_SKU`.

`INVENTORY_ITEM_NOT_FOUND` comes after the lookup has already waited for a new item, so do not retry it: change nothing and tell the user which product and variant has no inventory item. Do not create one to mark a variant out of stock: a variant without an item already reads as sold out, and if the item exists but is still not visible, creating one would overwrite its quantity.

Do not search a SKU as free text on Search Products: it splits the SKU at `-` and can match the whole catalog.

Each `inventoryItems[]` entry has:

| Field | What it holds |
| --- | --- |
| `id`, `revision` | Needed by Bulk Update (`revision` as returned, a string) |
| `productId`, `variantId`, `locationId` | Which variant and location the item belongs to |
| `product.name`, `product.variantName`, `product.variantSku` | `variantName` is the choice name (such as `Black`), or the product name for a product without options |
| `trackQuantity` | `true`: the item has `quantity`. `false`: the item has `inStock` (`true` or `false`) and no `quantity` |
| `availabilityStatus` | `IN_STOCK`, `OUT_OF_STOCK` or `PREORDER` |
| `preorderInfo` | `enabled`, `message`, `limit` |

To select a named variant, match `product.variantName` to the choice. For a few seconds after a product is created, its inventory items can come back without the `product` object; then map choices to `variantId` with Get Product. This lookup handles both cases, in the same execution as the search and the update:

```javascript
const items = inventoryResponse.data.inventoryItems;
let item = items.find(i => i.product?.variantName?.toLowerCase() === "red");
if (!item) {
  const product = (await wix.request({
    method: "GET",
    url: `https://www.wixapis.com/stores/v3/products/${productId}?fields=VARIANT_OPTION_CHOICE_NAMES`
  })).data.product;
  const variant = product.variantsInfo.variants.find(v =>
    v.choices.some(c => c.optionChoiceNames.choiceName.toLowerCase() === "red"));
  item = variant && items.find(i => i.variantId === variant.id);
}
if (!item) throw new Error("Ask the user which variant they mean");
```

## Step 2: Change the stock

Choose the body from the request and from the item's `trackQuantity`:

| Request | Tracked item (`trackQuantity: true`) | Untracked item (`trackQuantity: false`) |
| --- | --- | --- |
| Set a quantity ("set to 10", "10 in stock") | Bulk Update, `"quantity": 10` | Bulk Update, `"quantity": 10` — tracking starts |
| Add or remove units ("add 2", "sold 1") | Bulk Increment or Bulk Decrement By Variant And Location — never read the quantity and set a sum | Fails with `INVENTORY_QUANTITY_NOT_TRACKED`: ask how many are in stock and set that `quantity` |
| Mark out of stock | Bulk Update, `"quantity": 0` — tracking stays on | Bulk Update, `"inStock": false` |
| Mark in stock, no number given | No update. Ask how many units are in stock, and set `quantity` only to the user's number: never pick one, not even 1 | Bulk Update, `"inStock": true` |
| Stop tracking inventory | Bulk Update, `"inStock": true` (or `false` to keep it unavailable) | Nothing to change |

Send `inStock` to a tracked item only when the user asks to stop tracking: it ends tracking and the `quantity` is gone.

**Bulk Update Inventory Items** — `POST https://www.wixapis.com/stores/v3/bulk/inventory-items/update`, up to 1000 items, each with its `id` and the `revision` from Step 1:

```bash
curl -X POST "https://www.wixapis.com/stores/v3/bulk/inventory-items/update" \
  -H "Content-Type: application/json" \
  -H "Authorization: <AUTH>" \
  -d '{
    "inventoryItems": [
      { "inventoryItem": { "id": "{inventoryItemId1}", "revision": "{revision1}", "quantity": 0 } },
      { "inventoryItem": { "id": "{inventoryItemId2}", "revision": "{revision2}", "inStock": true } }
    ],
    "reason": "MANUAL",
    "returnEntity": true
  }'
```

**Add or remove units** — [Bulk Increment Inventory Items By Variant And Location](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/inventory-items-v3/bulk-increment-inventory-items-by-variant-and-location), `POST https://www.wixapis.com/stores/v3/bulk/inventory-items/increment-by-variant-and-location`, up to 300 items. It takes the `productId` and the variant's `id` from Search Products and Get Product, so it needs no inventory item lookup and no revision; leave out `locationId` for the store's default location. For a product without options, the one variant in `GET https://www.wixapis.com/stores/v3/products/{productId}` → `product.variantsInfo.variants[0].id` is the one to change. To remove units, send the same shape to `https://www.wixapis.com/stores/v3/bulk/inventory-items/decrement-by-variant-and-location` with `decrementData` and `decrementBy`.

```bash
curl -X POST "https://www.wixapis.com/stores/v3/bulk/inventory-items/increment-by-variant-and-location" \
  -H "Content-Type: application/json" \
  -H "Authorization: <AUTH>" \
  -d '{
    "incrementData": [ { "productId": "{productId}", "variantId": "{variantId}", "incrementBy": 2 } ],
    "reason": "MANUAL",
    "returnEntity": true
  }'
```

If the call reports that the inventory item was not found, the item may exist and not be visible yet. Wait 3 seconds and send the same call again, up to 3 times. If it still fails, change nothing and ask the user for the total in stock. With that total, query the item again: set its `quantity` with Bulk Update, or, if there is still no item, create one with that total, using the Bulk Create call in [Put Many Products in Stock](#put-many-products-in-stock). Never create an item with the number of units to add: that would replace the existing stock with it.

`results[].item.quantity` is the new total (3 + 2 = 5). When you already hold the inventory item `id`, `https://www.wixapis.com/stores/v3/bulk/inventory-items/increment` with `{ "incrementData": [ { "inventoryItemId", "incrementBy" } ] }` does the same.

## Step 3: Read the result per item

These bulk calls return `200` even when items fail. Check `bulkActionMetadata.totalFailures` and each `results[].itemMetadata.success`. A failed item has `results[].itemMetadata.error.code`:

| Code | Meaning | Fix |
| --- | --- | --- |
| `INVALID_REVISION` | The `revision` is stale | Query the item again (Step 1) and resend it with the new `revision` |
| `INVENTORY_QUANTITY_NOT_TRACKED` | Increment or decrement on an untracked item | Ask how many units are in stock and set `quantity` |

Confirm the new state from `results[].item.quantity`, `inStock`, `trackQuantity` and `availabilityStatus`. A result without `item` confirms nothing: query that inventory item before telling the user it changed. In the reply, name the product and the variant along with the saved stock, also when the user gave only a SKU: "Classic Tee, Red (TEE-RED-L) is out of stock". Take the names from `product.name` and `product.variantName` of the inventory item, or from Get Product. Do not confirm from the product's `inventory.availabilityStatus` in Search and Query Products: it can lag for a few seconds.

## Put Many Products in Stock

Updating every existing inventory item is not enough: a product created without inventory has no item, stays sold out, and the update still reports no failures. Start from the products, and use two separate executions, also when the user already said to go ahead: the first script only reads and returns the counts, you tell the user the number, and only then does a second script write. Never put the count and the writes in one script.

### First execution: read and count, no writes

Read all three, each with `{ "query": { "cursorPaging": { "limit": <limit> } } }` and no filter. While `pagingMetadata.cursors.next` is present, request the next page with `{ "query": { "cursorPaging": { "limit": <limit>, "cursor": "<pagingMetadata.cursors.next>" } } }`. This works for all three, while `hasNext` does not: Query Inventory Items never returns it.

| Read | Request | `limit` |
| --- | --- | --- |
| [Query Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/query-products) | `POST https://www.wixapis.com/stores/v3/products/query` | 100 |
| [Query Variants](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/read-only-variants-v3/query-variants) | `POST https://www.wixapis.com/stores/v3/products/query-variants` | 1000 |
| [Query Inventory Items](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/inventory-items-v3/query-inventory-items) | `POST https://www.wixapis.com/stores/v3/inventory-items/query` | 1000 |

Query Variants returns one entry per variant. Match it to an inventory item by both IDs, not by its deprecated `id`:

```json
{
  "variants": [ { "variantId": "{variantId}", "productData": { "productId": "{productId}", "name": "Classic Tee" } } ],
  "pagingMetadata": { "count": 1, "cursors": {}, "hasNext": false }
}
```

When a product returned fewer variants than its `variantSummary.variantCount`, take its variants from Get Product. Do not wait for missing items here: the second execution reads them again before it creates any.

Then collect in `productIds` only the products the request covers. When the user named products, that is those products and nothing else, however many they are: match each name exactly, ignoring case, and ask about a name that matches no product or several. When the user asked for the whole catalog, it is every product except the ones they excluded. If the items belong to several `locationId` values, ask which location to change, and from here on count, change and check only the items at that location. Then sort every variant of those products into one row:

| Variant | What to send | Counts as |
| --- | --- | --- |
| Item in stock | Nothing, so its `quantity` is kept | Unchanged |
| Item with `trackQuantity: false`, sold out | Bulk Update, `"inStock": true` | Will change |
| Item with `trackQuantity: true` and `quantity` 0 or below, also when it reads `PREORDER` | **Nothing**: no `quantity`, and no `inStock`, which would end tracking | Needs a quantity |
| No item | Bulk Create, `"inStock": true` | Will change |

So the updates are only the untracked items, and the creates are the variants without an item:

```javascript
const items = allItems.filter(item => productIds.has(item.productId));
const variants = allVariants.filter(v => productIds.has(v.productData.productId));
const updates = items.filter(item => !item.trackQuantity && !item.inStock);
const needsQuantity = items.filter(item => item.trackQuantity && item.quantity <= 0);
const hasItem = new Set(items.map(item => `${item.productId}:${item.variantId}`));
const creates = variants.filter(v => !hasItem.has(`${v.productData.productId}:${v.variantId}`));
```

"Mark everything in stock, go ahead" does not cover `needsQuantity`: the merchant counts these products, and only they know the number. Leaving them at 0 and asking for it is the finished result, not a failure. When the user gave one quantity for every product, send that `quantity` for every item in `items` instead.

### Tell the user the number

Say how many products will change, and name the ones that need a quantity. If the user has not told you to go ahead, ask, and stop: "all my products" names the scope, but the user has not seen the number yet. If they have, continue in the same turn.

### Second execution: write, then check

1. Read the inventory items again and build `updates` and `creates` from this read, for the same `productIds`: it has the current `revision`, and an item that was not visible before may have appeared. Send the updates with Bulk Update Inventory Items.
2. Create the items that are still missing, up to 1000 per call. When the user gave a quantity, send `"quantity": 20` instead of `"inStock": true`, with their number. Add `locationId` when the user chose a location:

   ```bash
   curl -X POST "https://www.wixapis.com/stores/v3/bulk/inventory-items/create" \
     -H "Content-Type: application/json" \
     -H "Authorization: <AUTH>" \
     -d '{
       "inventoryItems": [ { "productId": "{productId}", "variantId": "{variantId}", "inStock": true } ],
       "returnEntity": true
     }'
   ```

3. Read the inventory items again. If the ones you just created are not there yet, wait 3 seconds and read again, up to 3 times. A product is done when every variant has an item at the chosen location and each of those items is in stock, or has the requested quantity.

If a call fails midway, start again from the first execution and change only what is still not done. On HTTP 429, wait first: 5 seconds, then 10, then 20. Send the calls one after another, and never one per product.

### Report from the last read

- How many products are in stock now, and how many you changed. Never the count of items sent or accepted.
- Each product that is still sold out, by name: the ones the user excluded, and the ones that failed, with `itemMetadata.error`.
- Each product in `needsQuantity`, as a question: "Classic Tee, Medium is still sold out because you track its quantity. How many do you have?"

## Pre-Order

Pre-order lets customers buy a variant after its stock reaches zero. It is set per inventory item in `preorderInfo`, with Bulk Update Inventory Items (several variants) or Update Inventory Item (one).

- Change only the variants the user named. When the product has several variants and the user named none, ask which ones, or whether all of them.
- When enabling pre-orders without a message from the user, ask for the message customers will see.
- A `limit` (how many units can be pre-ordered after stock reaches zero) works only on a tracked item. On an untracked item, tell the user that quantity tracking will be turned on, ask for the current quantity, and send it with the limit.
- Pre-orders can't be enabled for digital products or products with subscriptions.

**Enable pre-orders on several variants** — Bulk Update Inventory Items:

```json
{
  "inventoryItems": [
    {
      "inventoryItem": {
        "id": "<inventoryItemId_variant1>",
        "revision": "<revision>",
        "preorderInfo": {
          "enabled": true,
          "message": "Available for pre-order! Ships in 2 weeks."
        }
      }
    },
    {
      "inventoryItem": {
        "id": "<inventoryItemId_variant2>",
        "revision": "<revision>",
        "preorderInfo": {
          "enabled": true,
          "message": "Available for pre-order! Ships in 2 weeks."
        }
      }
    }
  ],
  "returnEntity": true,
  "reason": "MANUAL"
}
```

**With a limit, on an item that was not tracked** (the quantity is the one the user gave):

```json
{
  "inventoryItems": [
    {
      "inventoryItem": {
        "id": "<inventoryItemId>",
        "revision": "<revision>",
        "quantity": 100,
        "preorderInfo": {
          "enabled": true,
          "message": "Pre-order now!",
          "limit": 50
        }
      }
    }
  ],
  "returnEntity": true,
  "reason": "MANUAL"
}
```

With 10 in stock and a limit of 50, customers can order up to 60 units in total: 10 from stock and 50 as pre-orders.

**One variant** — Update Inventory Item, `PATCH https://www.wixapis.com/stores/v3/inventory-items/{inventoryItemId}`:

```json
{
  "inventoryItem": {
    "id": "<inventoryItemId>",
    "revision": "<revision>",
    "preorderInfo": {
      "enabled": true,
      "message": "Coming soon! Pre-order today."
    }
  },
  "reason": "MANUAL"
}
```

**Disable pre-orders** — the same call with `"preorderInfo": { "enabled": false, "limit": null }`.

After the change, confirm it from the returned item's `preorderInfo` and `availabilityStatus`, and check that `trackQuantity` and `quantity` are as before unless the user asked to change them. If the product description mentions availability, offer to update it.
