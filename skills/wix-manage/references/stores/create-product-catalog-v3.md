---
name: "Create Product (Catalog V3)"
description: Creates or replaces Wix Stores products on Catalog V3 and checks readiness when the version is uncertain. Covers price approval, single and bulk creation, inventory, downloads, images, options, variants, SKUs, verification and safe replacement.
---

# Create Product (Catalog V3)

> **Replacing products?** Start with [Replace existing products](#replace-existing-products) before looking up API methods. Count every requested replacement, including blocked ones. If even one is blocked, keep all originals, including the original of a successfully created replacement.

### Named product without a selling price

A product-create request commits a selling price to the merchant’s catalog. Submit it only when the merchant provides the amount or approves a suggested amount. A request to create a named product gives no permission to choose what customers will pay. Apply defaults only to optional fields.

If the amount is missing, complete the turn with an unsaved draft, mark the price as pending, and end with a direct question. This also applies when the merchant asks what is still needed before adding the product. Answer from this recipe without looking up site context, API methods, or schemas until the selling price is approved.

> **Linen Apron** — price pending. Nothing has been saved to the store. What selling price should I use?

### Starting without a product

> [!IMPORTANT]
> **Start with the product.** If the merchant has only expressed intent to add a product, the next action is a question. A bare request such as “I’d like to add a new product” supplies neither a product nor permission to choose one as a default. Respond only:
>
> **“What product would you like to create? You can upload up to 3 images and I’ll generate the product information from them, or describe the product in text.”**
>
> Then end the turn before checking the site, choosing an endpoint, or drafting product data. Do not ask for name, price, product type, options, SEO, inventory, or any other structured field yet. Do not replace the image-or-text choice with a checklist, form, or questionnaire. Reading this recipe must be the final tool call in that turn.

Canonical example:

- User: “For my Wix store, I’d like to add a new product.”
- Assistant: “What product would you like to create? You can upload up to 3 images and I’ll generate the product information from them, or describe the product in text.”
- Result: **Stop. Do not request structured product fields yet.**

> These calls need the Wix Stores app on the site (`appDefId` `215238eb-22a5-4c36-9e7b-e7c08025e04e`); a `428` or a `400` naming the app can indicate the app is missing. Verify the installed apps if a catalog read unexpectedly returns empty. [List Installed Apps](../app-installation/list-installed-apps.md) shows what the site has; [Install Wix Apps](../app-installation/install-wix-apps.md) adds it by that id.


Use this recipe for one or multiple Catalog V3 products. Catalog V1 remains supported through [Create Product (Catalog V1)](create-product-catalog-v1.md).

## Sections

- [Starting without a product](#starting-without-a-product) — image or text input
- [Named product without a selling price](#named-product-without-a-selling-price) — unsaved draft and price request
- [Preflight](#preflight-respond-and-return-before-mutation) — whether this turn may mutate at all, and what to answer when it may not
- [Replace existing products](#replace-existing-products) — verify every replacement before deleting any original
- [Core flow](#core-flow) — the order the rest of this recipe runs in
- [Choose the endpoint](#choose-the-endpoint) — single vs bulk, with or without inventory
- [Build each product](#build-each-product) — the product object: type, media, options, variants, prices, SKUs
- [Generated descriptions and SEO](#generated-descriptions-and-seo) — what copy written from an image may claim
- [Add images](#add-images) — uploading a supplied image, or generating one
- [Wrap the request](#wrap-the-request) — the envelope the chosen endpoint expects
- [Request projected media](#request-projected-media-when-validating-images) — which fields to project so images are proven on create
- [Validate before reporting success](#validate-before-reporting-success) — what counts as proof, and what may be claimed
- [Failure guide](#failure-guide) — reading a rejection

## Preflight: respond and return before mutation

For a readiness question, use the requirements below to answer directly. Skip catalog lookups, schema checks, and writes.

Name and price are mandatory **workflow inputs for every product**, even when the API schema accepts an omitted price or initializes it to zero. Evaluate the cases below in order. When a case says **RETURN**, end the turn immediately: do not call a create endpoint, do not continue to examples, and do not create first and ask afterward.

1. **No product identified:** Respond only: “What product would you like to create? You can upload up to 3 images and I’ll generate the product information from them, or describe the product in text.” **RETURN.** Do not replace the two paths with a form, checklist, questionnaire, text-only prompt, or requests for name, price, type, options, SEO, or inventory.
2. **Any product lacks an explicit name or price:** Return an [unsaved draft](#named-product-without-a-selling-price) in the reply. In that same reply, ask for all missing mandatory values in one question and offer to suggest them. **RETURN.**
3. **Every name and price is known:** Creation may continue. Options, variations, description, SEO, info sections, type, SKU, inventory, and images are optional. Use them when supplied or requested; do not ask the user to resolve them before creation.

Use `0` only for an explicitly free product.

Before every create call, assert both conditions:

- Every product has a non-empty name from the user or an accepted suggestion.
- Every variant has a price from the user or an accepted suggestion; no price came from an API default, placeholder, example, or assumption.

If either check fails, return the pending draft and the question from case 2. A guessed, example, temporary, or zero amount supplied by the assistant cannot satisfy the price check.

## Replace existing products

### Replacement decision table for V1 and V3

Check the [creation requirements](#preflight-respond-and-return-before-mutation) for the full request before writing. A download without its required file is blocked. Use the methods for the [confirmed catalog](#core-flow) only.

| Condition | Action |
|---|---|
| Any replacement is blocked | Keep **all** originals. Skip original lookups and deletion. Create only ready listings explicitly approved as standalone additions. Otherwise ask before writing. Report the saved listings and blocker, then stop. |
| Every replacement is ready | Resolve each original by exact name or ID, then create and verify the new listings. |
| Any creation failed or any original lacks a distinct verified replacement ID | Report partial results and keep all originals, even with advance deletion permission. Stop. |
| Every replacement is verified but deletion approval is missing | Name the originals that remain and ask whether to delete them. Stop. Recheck replacements if approval comes later. |
| Every replacement is verified and deletion is approved | Delete only the confirmed original IDs in a separate execution. Report each result. |

For example, a missing PDF leaves **1 of 2 verified** after the approved physical product is saved. Keep both originals, including the physical one.

### V3 standalone creation for a blocked set

For one approved physical listing with no inventory, make a single [Create Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/create-product) call to `POST https://www.wixapis.com/stores/v3/products`:

```json
{
  "product": {
    "name": "Replacement A",
    "productType": "PHYSICAL",
    "physicalProperties": {},
    "variantsInfo": {
      "variants": [{
        "price": { "actualPrice": { "amount": "29" } },
        "physicalProperties": {},
        "visible": true
      }]
    }
  }
}
```

Verify ID, name, type and price from the response. Use Get Product by the **new** ID only for missing values. Report the result and stop here.

### V3 steps for a ready set

For physical products with names and prices but no requested stock quantities, use the requests below directly. Look up a schema only if a required field is missing or a call fails.

1. **Resolve the originals in a read-only step.** For a supplied ID, use [Get Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/get-product) at `GET https://www.wixapis.com/stores/v3/products/{productId}`. Verify `product.id` and any supplied name against `product.name`. For names alone, call [Search Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/search-products) at `POST https://www.wixapis.com/stores/v3/products/search` using this exact-name request:

   ```json
   {
     "search": {
       "filter": { "name": { "$in": ["Original A", "Original B"] } },
       "cursorPaging": { "limit": 100 }
     }
   }
   ```

   Read `products[].id` and `products[].name`. When `pagingMetadata.hasNext` is true, pass `pagingMetadata.cursors.next` as `search.cursorPaging.cursor` and omit the filter on subsequent pages.
   - If Search misses any name, run [Query Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/query-products) at `POST https://www.wixapis.com/stores/v3/products/query` with `{"query":{"cursorPaging":{"limit":100}}}`. Match all supplied names against the Query Products results, which read the catalog when the index is behind. While `pagingMetadata.hasNext` is true, pass `pagingMetadata.cursors.next` as `query.cursorPaging.cursor` in the next request. Finish the lookup before deciding a product is missing or unique. Reuse the [cursor paging example](find-products-query-and-search-catalog-v3.md#step-5-handling-pagination) for multi-page lookups.
   - Match each name exactly, ignoring case. Require one distinct ID per original. If an ID and name disagree, a name matches multiple products, or the catalog lookup still misses a name, ask for its exact name or ID before writing.
2. **Create and verify the new listings.** Follow the [core flow](#core-flow) in an execution that only creates and verifies. Match the saved ID, name, product type, and requested variant prices for every replacement from the create results or Get Product by returned ID. Read each saved price from the returned variant. A price copied from the request does not verify a write. Compare prices by decimal value so `"29"` and `"29.00"` match. For a sellable download, verify its file ID and stock. If stock information is missing, [query inventory by product ID](find-products-query-and-search-catalog-v3.md#step-7-stock-quantities-variant-count-and-total-stock) and match the variant IDs.
   - For physical replacements without inventory, send `POST https://www.wixapis.com/stores/v3/bulk/products/create`. Include one entry per replacement, using the approved names and prices. Keep the original IDs alongside each request position for the later deletion decision.

     ```json
     {
       "returnEntity": true,
       "products": [
         {
           "name": "Replacement A",
           "productType": "PHYSICAL",
           "physicalProperties": {},
           "variantsInfo": { "variants": [{ "price": { "actualPrice": { "amount": "29" } }, "physicalProperties": {}, "visible": true }] }
         },
         {
           "name": "Replacement B",
           "productType": "PHYSICAL",
           "physicalProperties": {},
           "variantsInfo": { "variants": [{ "price": { "actualPrice": { "amount": "19" } }, "physicalProperties": {}, "visible": true }] }
         }
       ]
     }
     ```

   - In the [Bulk Create Products response](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/bulk-create-products), use `results[].itemMetadata.originalIndex` to match each result to its zero-based request position. An omitted index represents zero. If a result's index is outside the request or maps to an entry that already has a result, leave that replacement unverified.

     The first result below omits index zero and matches Replacement A. The second explicitly matches Replacement B at index one.

     ```json
     {
       "results": [
         {
           "itemMetadata": { "success": true },
           "item": {
             "id": "<newProductIdA>", "name": "Replacement A", "productType": "PHYSICAL",
             "variantsInfo": { "variants": [{ "price": { "actualPrice": { "amount": "29.00" } } }] }
           }
         },
         {
           "itemMetadata": { "originalIndex": 1, "success": true },
           "item": {
             "id": "<newProductIdB>", "name": "Replacement B", "productType": "PHYSICAL",
             "variantsInfo": { "variants": [{ "price": { "actualPrice": { "amount": "19.00" } } }] }
           }
         }
       ]
     }
     ```

   - For each successful result, verify the saved product in `results[].item`. An item with `itemMetadata.success: true`, a distinct new `item.id`, the expected name and type, and the matching amount at `item.variantsInfo.variants[0].price.actualPrice.amount` verifies the single-variant example above. If saved values are missing, use Get Product with the new ID from `item.id` or `itemMetadata.id`. Keep the verified new IDs and original IDs for step 3.
3. **Apply the [decision table](#replacement-decision-table-for-v1-and-v3).** Match every requested original to its verified replacement before considering deletion.
4. **Delete only when the table permits it.** Only when the merchant requested exactly one replacement, use [Delete Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/delete-product) with `DELETE https://www.wixapis.com/stores/v3/products/{productId}` and check the response for success. For a fully verified set of multiple replacements, use [Bulk Delete Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/bulk-delete-products) with `POST https://www.wixapis.com/stores/v3/bulk/products/delete` and `{"productIds":["{originalId1}","{originalId2}"]}`. Send up to 100 IDs per call. Match `results[].itemMetadata.id` to each original ID and confirm deletion only where `itemMetadata.success` is true. Report missing results as unverified.

## Core flow

1. Apply the preflight. When it says **RETURN**, make no API call in that turn.
2. Send site-scoped calls with `Authorization`, `wix-site-id`, and `Content-Type: application/json`.
3. If the site's context says V1, omits the version, or is inconsistent, check the target site once before choosing product endpoints:

   ```bash
   curl --request GET \
     --url 'https://www.wixapis.com/stores/v3/provision/version' \
     --header 'Authorization: <AUTH>' \
     --header 'wix-site-id: <SITE_ID>' \
     --header 'Content-Type: application/json'
   ```

   Read `catalogVersion`. Continue here for `V3_CATALOG`. For `V1_CATALOG`, use [Create Product (Catalog V1)](create-product-catalog-v1.md).
4. Resolve each product's supplied type, variants, SKUs, inventory intent, and images after its mandatory name and variant price are known. Do not invent optional attributes the user did not supply or request.
5. Choose the endpoint, build the products, upload any images, create, and validate every result. Continue until all requested products succeed or report the exact failed items.

## Choose the endpoint

| Request | No inventory | Quantity or in-stock state |
|---|---|---|
| One product | `POST /stores/v3/products` | `POST /stores/v3/products-with-inventory` |
| Multiple products | `POST /stores/v3/bulk/products/create` | `POST /stores/v3/bulk/products-with-inventory/create` |

- Bulk endpoints accept 1–100 products, so a compatible bulk endpoint is also valid for one product.
- For multiple products requested as one batch, send one bulk call. Use the with-inventory endpoint when any product needs inventory; include `inventoryItem` only on tracked variants.
- Never send `inventoryItem` to a no-inventory endpoint. Do not invent inventory.
- An explicit request for no inventory means no inventory records, including for digital products. If the entire batch is without inventory, use the no-inventory endpoint and omit `inventoryItem` on every variant. For a digital product intended to be sellable, use the with-inventory endpoint and set `inStock: true` for unlimited availability.
- Per bulk request, allow at most 100 products, 100 total options, 100 modifiers, 100 info sections, and 1000 variants. Split larger input into compliant batches.

## Build each product

> [!WARNING]
> **Hard requirement before every create call:** If `productType` is `"PHYSICAL"`, the request MUST include `physicalProperties` on the product and on every variant:
>
> ```json
> {
>   "productType": "PHYSICAL",
>   "physicalProperties": {},
>   "variantsInfo": {"variants": [{"physicalProperties": {}}]}
> }
> ```
>
> Put supplied physical fields such as weight or dimensions inside those objects; use `{}` when none were supplied. Never invent them, and never execute or retry a physical-product request when either object is absent.

| Concern | Rule |
|---|---|
| Type | Set `productType` on the product. For `PHYSICAL`, include `physicalProperties` on the product and every variant. `DIGITAL` omits physical properties. For a sellable digital variant, include the download in `digitalProperties.digitalFile` and configure availability. Omit `inventoryItem` if the merchant requests no inventory. |
| Variants | Include at least one. Price, SKU, barcode, inventory, and digital file are variant-level fields. |
| Price | Copy the merchant-approved amount as a string into `price.actualPrice.amount`. Without it, return the unsaved draft instead of sending a request. Add `compareAtPrice` only when supplied. |
| SKU | Preserve supplied strings exactly, including `#`, punctuation, and leading zeroes. Keep variant SKUs unique unless explicitly requested otherwise. |
| Options | Define non-empty choices and create every requested Cartesian combination. Each variant references one choice from every option through `optionChoiceNames`. |
| Text | Prefer `plainDescription` for unformatted copy. Use `description` only for a valid Ricos document. |
| Media | Up to 3 images are supported per product. Preserve their supplied order in `media.itemsInfo.items`; `media.main` is read-only. |

This inventory-aware physical product is the reusable shape. Remove `inventoryItem` when using a no-inventory endpoint; remove `media` when no image was supplied.

```json
{
  "name": "Canvas Tee",
  "productType": "PHYSICAL",
  "physicalProperties": {},
  "media": {"itemsInfo": {"items": [{
    "url": "https://static.wixstatic.com/media/example.jpg",
    "altText": "Canvas Tee"
  }]}},
  "options": [{
    "name": "Size",
    "optionRenderType": "TEXT_CHOICES",
    "choicesSettings": {"choices": [
      {"choiceType": "CHOICE_TEXT", "name": "Small"},
      {"choiceType": "CHOICE_TEXT", "name": "Large"}
    ]}
  }],
  "variantsInfo": {"variants": [
    {
      "choices": [{"optionChoiceNames": {
        "optionName": "Size", "choiceName": "Small", "renderType": "TEXT_CHOICES"
      }}],
      "sku": "TEE-001-S",
      "price": {
        "actualPrice": {"amount": "18.50"},
        "compareAtPrice": {"amount": "22.00"}
      },
      "inventoryItem": {"quantity": 13},
      "physicalProperties": {},
      "visible": true
    },
    {
      "choices": [{"optionChoiceNames": {
        "optionName": "Size", "choiceName": "Large", "renderType": "TEXT_CHOICES"
      }}],
      "sku": "TEE-001-L",
      "price": {"actualPrice": {"amount": "18.50"}},
      "inventoryItem": {"inStock": true},
      "physicalProperties": {},
      "visible": true
    }
  ]}
}
```

For a color option, use `SWATCH_CHOICES`; each choice uses `choiceType: ONE_COLOR` and `colorCode`, and the variant reference uses `renderType: SWATCH_CHOICES`. For a different **image** per colour (not just the swatch), each choice also carries its own `media`:

```json
"choicesSettings": {"choices": [
  {"choiceType": "ONE_COLOR", "name": "Black", "colorCode": "#000000",
   "media": {"items": [{"url": "https://static.wixstatic.com/media/<black>.jpg"}]}},
  {"choiceType": "ONE_COLOR", "name": "White", "colorCode": "#FFFFFF",
   "media": {"items": [{"url": "https://static.wixstatic.com/media/<white>.jpg"}]}}
]}
```

The image must be in the product gallery first, and the id/ordering has a trap — assign per-choice media via **[Update Product with Options](update-product-with-options.md) → Choice & variant fields** (also the full choice-vs-variant field split: choice `media`/`colorCode`; variant `price`/`sku`/`barcode`/stock).

### Digital listings

For a new digital listing without a file or stock settings, choose the endpoint for the whole request:

- One listing: use `POST /stores/v3/products` with the `product` wrapper.
- Multiple listings without inventory: include physical and digital items together in one `POST /stores/v3/bulk/products/create` with `products` and `returnEntity: true`. Grouping individual POSTs in one tool call still creates products separately. Check every bulk result before reporting success.

For each such digital listing, send `productType: "DIGITAL"` and the requested variant price and SKU. Omit `digitalProperties`, `physicalProperties`, and `inventoryItem`. Verify the ID, type, price, and SKU in the create response. Tell the merchant the listing cannot be sold yet. Ask them to send the download file or its URL so you can [attach it to the saved variant](update-product-with-options.md#attach-a-digital-file) and configure availability.

For a sellable listing with a supplied download, upload the file first ([Upload Media to Wix](../media/upload-media-to-wix.md) → Generate Upload URL, then `PUT` the bytes) and send the returned `file.id` to `POST /stores/v3/products-with-inventory`. If the merchant explicitly requests no inventory, create without stock and explain that availability must be configured before checkout.

```json
{
  "name": "Focus Planner PDF",
  "productType": "DIGITAL",
  "variantsInfo": {"variants": [{
    "sku": "PDF-FOCUS-01",
    "price": {"actualPrice": {"amount": "9.99"}},
    "visible": true,
    "inventoryItem": {"inStock": true},
    "digitalProperties": {"digitalFile": {"id": "<FILE_ID>"}}
  }]}
}
```

Before reporting a download as available, match the saved variant’s `digitalProperties.digitalFile.id` to the uploaded file and verify stock. If the create response omits stock or reports `inventoryStatus.inStock: false` despite the requested availability, [query inventory](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/inventory-items-v3/query-inventory-items) with `POST /stores/v3/inventory-items/query`:

```json
{"query":{"filter":{"productId":{"$in":["<createdProductId>"]}}}}
```

Match `inventoryItems[].variantId` to the saved variant ID. For unlimited availability, confirm untracked stock with `inStock: true`. If the file or availability remains unverified, report what was saved and what still needs attention. Do not repeat the create.

### Generated descriptions and SEO

- When copy is generated from an image, every factual claim must be user-supplied or directly visible. Preserve user-supplied facts such as a stated material; do not reject them merely because the image alone cannot prove them. Color, shape, and visible decoration may come from the image. Dimensions, capacity, care instructions, durability, compatibility, performance, and any material the user did not identify must be omitted. For example, never write “dishwasher safe” or “microwave safe” unless the user supplied that fact. Omit uncertain claims instead of turning them into marketing language.
- Use `plainDescription` unless formatting is required. SEO tags use `seoData.tags`.
- For formatted bullets, the Ricos node is `BULLETED_LIST`, not `BULLET_LIST`, and its data field is `bulletedListData`:

```json
{
  "description": {"nodes": [{
    "type": "BULLETED_LIST",
    "nodes": [{"type": "LIST_ITEM", "nodes": [{
      "type": "PARAGRAPH",
      "nodes": [{"type": "TEXT", "textData": {"text": "Visible blue glaze"}}],
      "paragraphData": {}
    }]}],
    "bulletedListData": {}
  }]}
}
```

## Add images

Skip this step when no image was supplied — unless the user asked for one to be generated, in which case create it first with [Generate an Image with AI](../media/generate-image-with-ai.md) and continue below with the Media Manager file it returns. Do not offer generation unprompted, and never generate a substitute for a supplied image that failed to upload.

Prefer the available dedicated Wix image-upload capability and upload all attachments and public image URLs together. Copy each URL exactly as supplied, including its query string, in the merchant's requested order. Do not reconstruct that capability inside a general API-execution call. When no dedicated uploader is available, use `POST /site-media/v1/files/import` with the external URL in the body field named exactly `url`—not `importUrl`:

```json
{"url":"https://example.com/product.jpg","mimeType":"image/jpeg","displayName":"Product.jpg","mediaType":"IMAGE"}
```

A successful upload that returns the matching `wixstatic.com` URL may be used in product media while asynchronous processing is `PENDING`; do not treat `PENDING` alone as a failure. Stop if the upload reports `FAILED`. Poll `GET /site-media/v1/files/get-file-by-id?fileId=<FILE_ID>` until `file.operationStatus` is `READY` only when the workflow needs guaranteed processing, image metadata, transformations, or independent proof that the asset is ready. A pending URL proves submission, not completed processing, so do not describe it as ready or fully verified unless a later response proves that. Do not use a thumbnail URL or reuse the original external URL after upload.

Track every upload as its own product-to-file record. A poll or timeout fallback may return only that file's URL—never another product's URL. If an upload fails, compare the submitted URL with the merchant's original and use the original URL for any retry or fallback. If the exact asset cannot be preserved, create only products whose requested images uploaded successfully and report every blocked product and failed source exactly; for a single required-image product, make no product-create call.

## Wrap the request

Use the chosen product object directly in either envelope:

```json
{"product": PRODUCT}
```

```json
{"products": [PRODUCT_1, PRODUCT_2], "returnEntity": true}
```

The first is for single endpoints; the second is for bulk endpoints. If the user supplies only a SKU pattern for variants, generate a stable unique SKU per combination and preserve the mapping in the result.

For one physical product when the user supplied no quantity, stock state, or inventory-tracking request, the complete direct path is `POST /stores/v3/products` with `{"product": PRODUCT}`. Do not infer `inStock: true`, add `inventoryItem`, or choose `/products-with-inventory`; physical product type does not imply inventory. If it has ready images, add `"fields": ["MEDIA_ITEMS_INFO"]` to the same no-inventory request.

For a physical product on either create endpoint, never send `productType: "PHYSICAL"` by itself. Include `physicalProperties: {}` on the product and `physicalProperties: {}` on every physical variant (or populate those objects with the supplied physical dimensions/weight). The API validates these as aligned one-of pairs and returns 400 if either corresponding field is missing.

For one physical product with inventory, the complete direct path is one `POST /stores/v3/products-with-inventory` call with `{"product": PRODUCT}`. Put `inventoryItem` on its priced variant. If it has ready images, add `"fields": ["MEDIA_ITEMS_INFO"]` to that same request. The product shape, envelope, endpoint, and validation paths are complete here: do not search another recipe or schema, probe an alternate endpoint, or make a post-create read unless needed to verify requested media or a replacement.

### Request projected media when validating images

`media.itemsInfo.items` is a projected response field. Creating a product with media does not guarantee that the create response—or an ordinary Get Product call—returns the gallery. To receive it, pass `"MEDIA_ITEMS_INFO"` in the request-level `fields` array.

For a single create with images:

```json
{"product": PRODUCT_WITH_MEDIA, "fields": ["MEDIA_ITEMS_INFO"]}
```

For a bulk create with images:

```json
{
  "products": [PRODUCT_1, PRODUCT_2],
  "returnEntity": true,
  "fields": ["MEDIA_ITEMS_INFO"]
}
```

If the create result still does not prove the stored gallery, make at most one read-only verification call:

```http
GET /stores/v3/products/<PRODUCT_ID>?fields=MEDIA_ITEMS_INFO
```

Inspect `product.media.itemsInfo.items` from that projected response. Do not interpret an omitted `itemsInfo` as lost media, search the Update Product schema, or PATCH the same media merely to retrieve it. A PATCH is appropriate only when a projected response proves the stored media is actually wrong.

## Validate before reporting success

Summarize each saved product by name and outcome. If including IDs, copy each from its matched response item verbatim. Omit uncertain IDs.

| Endpoint result | Required checks |
|---|---|
| Single, no inventory | Require `product.id`; report only response-backed fields as verified. For images, request `MEDIA_ITEMS_INFO` on create or use one projected Get Product verification call. |
| Single, with inventory | Require `product.id`; inspect `inventoryResults.results`, item metadata, and top-level error. |
| Bulk, no inventory | Inspect every `results[].itemMetadata`; with `returnEntity: true`, the created entity is `results[].item`, not `results[].product`. Reconcile `bulkActionMetadata.totalSuccesses` and `totalFailures` with the requested count. |
| Bulk, with inventory | Use the exact two-sibling response paths below. Inspect every product and inventory result, both bulk metadata objects, item metadata, and the inventory error before reporting success. |

`POST /stores/v3/bulk/products-with-inventory/create` does **not** return the same flat envelope as `/stores/v3/bulk/products/create`. Its response has two top-level sibling objects:

```json
{
  "productResults": {
    "results": [{"itemMetadata": {}, "item": {}}],
    "bulkActionMetadata": {}
  },
  "inventoryResults": {
    "results": [{"itemMetadata": {}, "item": {}}],
    "bulkActionMetadata": {},
    "error": null
  }
}
```

Before claiming that an inventory-aware bulk create succeeded:

1. Inspect every `productResults.results[]` entry and require `itemMetadata.success`; with `returnEntity: true`, read the product from `item`.
2. Reconcile `productResults.bulkActionMetadata.totalSuccesses`, `totalFailures`, and `undetailedFailures` with the requested product count.
3. Separately inspect every top-level `inventoryResults.results[]` entry and require `itemMetadata.success`; with `returnEntity: true`, read the inventory entity from `item`.
4. Reconcile `inventoryResults.bulkActionMetadata.totalSuccesses`, `totalFailures`, and `undetailedFailures` with the expected inventory-item count, and inspect `inventoryResults.error`.

The inventory error check is mandatory even when every item and metadata count succeeded. Explicitly read the sibling field—for example, normalize `inventoryResults.error ?? null`—and report success only when it is absent or null. Do not infer that value from HTTP 200, item metadata, or bulk metadata.

For `POST /stores/v3/products-with-inventory`, inspect the returned `product.id`, every `inventoryResults.results[].itemMetadata`, and top-level `inventoryResults.error` directly from the create response. Do not issue inventory queries, product searches, Get Product calls, or PATCH calls merely to reconfirm values already proven by that response. If item success proves the inventory write but the response omits the requested quantity, report the quantity as submitted; if the user needs it independently verified, make one targeted inventory read using the returned product ID without first fetching the product again. For standalone creation, the only other allowed extra read is the single projected media verification described above when requested images are not present in the projected create result. GET and HEAD requests must not include a request body.

Never read `productResults.inventoryResults`: that path does not exist. A successful product result or HTTP 200 does not prove inventory creation succeeded.

Retry only failed transient items, not successful products. If a requested field is absent from the response, call it submitted rather than API-verified; never echo the request as proof that it was stored.

`product.visible: true` proves catalog visibility, not that an unpublished site is live. Say “created” or “visible in the catalog”; say “live” only when site publication is independently confirmed.

## Failure guide

- Inventory missing: use the with-inventory endpoint and include `inventoryItem` on each tracked variant.
- Multiple requested products sent separately: use one compatible bulk call unless they cannot form a compliant batch or specific failed items are being retried.
- `variantsInfo must not be empty`: include at least one priced variant per product.
- Option/variant mismatch: create every requested combination and reference every option once per variant.
- Media not visible: use the uploaded `wixstatic.com` URL in `media.itemsInfo.items`; do not set `media.main`.
- `productType` alignment 400 (`product is invalid: productType and the corresponding physical_properties field must be passed together`): pair `productType: "PHYSICAL"` with `physicalProperties` on the product and on every physical variant. The API validates these as aligned one-of pairs, so do not retry with only one level populated. Pair `productType: "DIGITAL"` with the digital variant fields instead.
- Digital product rejected at add-to-cart: `ITEM_NOT_FOUND_IN_CATALOG` means the variant has no `digitalProperties.digitalFile`; `exceeds available inventory` means it has no `inventoryItem.inStock`. Both read back as a healthy product.
