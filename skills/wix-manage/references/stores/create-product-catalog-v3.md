---
name: "Create Product (Catalog V3)"
description: Read this recipe first for any Catalog V3 product creation, replacement, or readiness question, including what is still needed before adding a product. A catalog write requires a product name and a merchant-approved selling price. With no product identified, offer image upload or text description. With no approved price, return an unsaved draft and ask what price to use. Covers single and bulk creation, inventory, digital downloads, images, options, variants, and SKUs.
---

# Create Product (Catalog V3)

### Named product without a selling price

A product-create request commits a selling price to the merchant’s catalog. Submit it only when the merchant provides the amount or approves a suggested amount. A request to create a named product gives no permission to choose what customers will pay. Apply defaults only to optional fields.

If the amount is missing, complete the turn with an unsaved draft, mark the price as pending, and end with a direct question. This also applies when the merchant asks what is still needed before adding the product. Skip site calls until a selling price is approved.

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

For any replacement request, follow [Replace existing products](#replace-existing-products) before writing. If any replacement is blocked, use the create-only path for the whole request and keep every original.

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

Before any writes, review the complete set of requested replacements. A digital download replacement is blocked while its file is missing. Check each proposed replacement against the [creation preflight](#preflight-respond-and-return-before-mutation). Missing inputs block that listing and all deletions. Choose the path for the whole request:

- **Any replacement is blocked — create only.** Keep every original. If the merchant approved a ready subset, follow the [core flow](#core-flow) for that subset alone. Verify the saved listings from the create response, report what is still missing, and stop. No original IDs or deletion calls are needed on this path. Without approval for the subset, ask before writing.
- **Every replacement is ready — create, verify, then delete.** Use the steps below. The examples cover the complete replacement flow. Consult additional schemas only for an uncovered field or a failed call. Keep all originals if any creation fails or any replacement cannot be verified.

1. **Resolve the originals in a read-only step.** For a supplied ID, use [Get Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/get-product) at `GET https://www.wixapis.com/stores/v3/products/{productId}`. Verify `product.id` and any supplied name against `product.name`. For names alone, call [Search Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/search-products) at `POST https://www.wixapis.com/stores/v3/products/search` with `{"search":{"filter":{"name":{"$in":["{firstOriginalName}","{secondOriginalName}"]}},"cursorPaging":{"limit":100}}}`. Read `products[].id` and `products[].name`. When Search has more pages, pass `pagingMetadata.cursors.next` as `search.cursorPaging.cursor` and omit the filter on subsequent pages.
   - If Search misses any name, run [Query Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/query-products) at `POST https://www.wixapis.com/stores/v3/products/query` with `{"query":{"cursorPaging":{"limit":100}}}`. Match all supplied names against the Query Products results, which read the catalog when the index is behind. While `pagingMetadata.hasNext` is true, pass `pagingMetadata.cursors.next` as `query.cursorPaging.cursor` in the next request. Finish the lookup before deciding a product is missing or unique.
   - Match each name exactly, ignoring case. Require one distinct ID per original. If an ID and name disagree, a name matches multiple products, or the catalog lookup still misses a name, ask for its exact name or ID before writing.
2. **Create and verify the new listings.** Follow the [core flow](#core-flow) in an execution that only creates and verifies. Match the saved ID, name, product type, and requested variant prices for every replacement from the create results or Get Product by returned ID. For a sellable download, verify its file ID and stock. If stock information is missing, [query inventory by product ID](find-products-query-and-search-catalog-v3.md#step-7-stock-quantities-variant-count-and-total-stock) and match the variant IDs.
3. **End the turn if any replacement is blocked, failed, or unverified.** Report what was saved and what is needed, and keep every original. After all replacements are verified, ask for approval if deletion of the named originals has yet to be approved. If approval comes in a later turn, recheck the saved replacements before deleting.
4. **Delete in a separate execution after verifying every replacement and confirming approval.** For one original, use [Delete Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/delete-product) with `DELETE https://www.wixapis.com/stores/v3/products/{productId}` and check the response for success. For several originals, use [Bulk Delete Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/bulk-delete-products) with `POST https://www.wixapis.com/stores/v3/bulk/products/delete` and `{"productIds":["{originalId1}","{originalId2}"]}`. Send up to 100 IDs per call. Match `results[].itemMetadata.id` to each original ID and confirm deletion only where `itemMetadata.success` is true. Report missing results as unverified.

For example, when a two-product replacement includes a download with no file and the merchant approves creating only the ready physical product today, create and verify that physical product and keep both originals.

## Core flow

1. Apply the preflight. When it says **RETURN**, make no API call in that turn.
2. Send site-scoped calls with `Authorization`, `wix-site-id`, and `Content-Type: application/json`.
3. If the catalog version is unknown, run:

   ```bash
   curl --request GET \
     --url 'https://www.wixapis.com/stores/v3/provision/version' \
     --header 'Authorization: <AUTH>' \
     --header 'wix-site-id: <SITE_ID>' \
     --header 'Content-Type: application/json'
   ```

   Continue here only for `V3_CATALOG`; use the V1 recipe for `V1_CATALOG`.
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
| Type | `PHYSICAL` requires both `productType: "PHYSICAL"` and product-level `physicalProperties`, plus both `productType: "PHYSICAL"` and variant-level `physicalProperties` on every variant. `DIGITAL` omits physical properties. For a sellable digital variant, include the download in `digitalProperties.digitalFile` and configure availability. Omit `inventoryItem` if the merchant requests no inventory. |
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

A digital variant needs both a download file and stock to be **sellable**. If the merchant requests no inventory, create the catalog entry without stock and explain that it needs availability configured before checkout. If the file is also missing, explain that it needs to be attached. For a sellable listing, upload the file first ([Upload Media to Wix](../media/upload-media-to-wix.md) → Generate Upload URL, then `PUT` the bytes) and send the returned `file.id` to `POST /stores/v3/products-with-inventory`:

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

With no file supplied, create the product and report it as not sellable until one is attached — [Update Product with Options](update-product-with-options.md) → Attach a digital file.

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

Prefer the available dedicated Wix image-upload capability and upload all attachments and public image URLs together. Do not reconstruct that capability inside a general API-execution call. When no dedicated uploader is available, use `POST /site-media/v1/files/import` with the external URL in the body field named exactly `url`—not `importUrl`:

```json
{"url":"https://example.com/product.jpg","mimeType":"image/jpeg","displayName":"Product.jpg","mediaType":"IMAGE"}
```

A successful upload that returns the matching `wixstatic.com` URL may be used in product media while asynchronous processing is `PENDING`; do not treat `PENDING` alone as a failure. Stop if the upload reports `FAILED`. Poll `GET /site-media/v1/files/get-file-by-id?fileId=<FILE_ID>` until `file.operationStatus` is `READY` only when the workflow needs guaranteed processing, image metadata, transformations, or independent proof that the asset is ready. A pending URL proves submission, not completed processing, so do not describe it as ready or fully verified unless a later response proves that. Do not use a thumbnail URL or reuse the original external URL after upload.

Track every upload as its own product-to-file record. A poll or timeout fallback may return only that file's URL—never another product's URL. If an upload fails, retry the same asset through another supported transfer method when possible; never silently replace it with a different image. If the exact asset cannot be preserved, create only products whose requested images uploaded successfully and report every blocked product and failed source exactly; for a single required-image product, make no product-create call.

## Wrap the request

Use the chosen product object directly in either envelope:

```json
{"product": PRODUCT}
```

```json
{"products": [PRODUCT_1, PRODUCT_2], "returnEntity": true}
```

The first is for single endpoints; the second is for bulk endpoints. If the user supplies only a SKU pattern for variants, generate a stable unique SKU per combination and preserve the mapping in the result.

For one product when the user supplied no quantity, stock state, or inventory-tracking request, the complete direct path is `POST /stores/v3/products` with `{"product": PRODUCT}`. Do not infer `inStock: true`, add `inventoryItem`, or choose `/products-with-inventory`; physical product type does not imply inventory. If it has ready images, add `"fields": ["MEDIA_ITEMS_INFO"]` to the same no-inventory request.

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
