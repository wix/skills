---
name: "Update Product with Options (Catalog V3)"
description: Updates products on Catalog V3 sites and previews bulk renames. Covers version checks when site information is uncertain, product lookup, revision checks, preserving rich descriptions, variant options, prices, SKUs, shipping weight, visibility, attaching a PDF to fix ITEM_NOT_FOUND_IN_CATALOG, and what to do when a physical product should be digital or the reverse.
---
**RECIPE**: Business Recipe - Updating a Wix Store Product (Catalog V3)

Use this recipe to update an existing Catalog V3 product: storefront visibility, description, media, options, variants, prices, or stock-related inventory records.

## Before Any Product Update

If the target site already reports V3, go straight to the product lookup. For a V1 app label, missing or conflicting context, resolve the version **before searching for V1 methods**. A V1 HTML update can discard V3 links and formatting. Use [Get Catalog Version](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-versioning/get-catalog-version) once. Send `GET https://www.wixapis.com/stores/v3/provision/version` without a body and read `catalogVersion` from the response. For `V3_CATALOG`, use the V3 flow below even if the site context said V1. For confirmed `V1_CATALOG`, stop this API flow, explain that the store uses Catalog V1, and share the store’s Products list link from [Stores Dashboard Navigation](stores-dashboard-navigation.md#catalog-pages-wix-stores).

For edits that preserve any part of an existing description, use the [Edit the Existing Description](#edit-the-existing-description) request table directly. It includes the lookup, revision read, PATCH, and response fields for adding or removing text.

Use the examples below directly. They include the request and response fields needed for the documented operations. Consult additional schemas only for a field or node type the examples don’t cover, or if a documented request fails.

For a bulk update, start with [Updating multiple products](#updating-multiple-products). For a replacement, follow [Replace existing products](create-product-catalog-v3.md#replace-existing-products). To make a physical product digital, or the reverse, read [Changing the Product Type Is Not Supported](#changing-the-product-type-is-not-supported) before any write.

Every Catalog V3 product update is revision-based:

- If the user gives a product name instead of a product ID, use [Search Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/search-products) and choose the exact product name match.
- For a single-product update or a variant-level update, use [Get Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/get-product) to retrieve the current product, its `product.revision`, and its existing variants. Search Products and Query Products responses do not include `variantsInfo.variants`, so a variant or price update assembled from a search result sends an empty variants array and is rejected. Re-read the product before every variant-level update.
- Include `product.id` and the current `product.revision` in every [Update Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/update-product) PATCH body.
- Update Product is a partial update: only `product`, `product.id`, and `product.revision` are required, and top-level fields you omit (for example `name`, `ribbon`, `brand`) are left unchanged. The full-array overwrite rule applies only to the repeated fields `options`, `modifiers`, `variantsInfo.variants`, and `media.itemsInfo.items`.
- Get Product returns a default set of fields. When an update keeps or carries over existing projected data, request that data in `fields` before building the PATCH. For any edit that keeps part of the existing product description, request `DESCRIPTION`; a read without it has no Rich Content document to preserve.
- For a variant SKU, price or [shipping weight](#set-shipping-weight) change, use the [Search → Get → PATCH example](#prepare-a-price-or-sku-update) in one execution. For weight, include `WEIGHT_MEASUREMENT_UNIT_INFO` in that same Get Product call. To attach a supplied download URL to an existing digital product, use [Attach a Digital File](#attach-a-digital-file).
- For description changes, see [Update Description](#update-description): replacing the whole description uses `plainDescription`; editing any existing content uses the Rich Content `description` field.

### Find the product by name

```bash
curl -X POST "https://www.wixapis.com/stores/v3/products/search" \
  -H "Content-Type: application/json" \
  -H "Authorization: <AUTH>" \
  -d '{
    "search": {
      "filter": { "name": "Product name" },
      "cursorPaging": { "limit": 100 }
    }
  }'
```

Read `products` from the search response and match the name exactly, ignoring case. While `pagingMetadata.hasNext` is true, pass `pagingMetadata.cursors.next` as `search.cursorPaging.cursor` and omit the filter on subsequent pages. If Search returns no exact match, the search index may be behind. In the same execution, call [Query Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/query-products) at `POST https://www.wixapis.com/stores/v3/products/query` with `{"query":{"cursorPaging":{"limit":100}}}`. Match `products[].name` in code. While `pagingMetadata.hasNext` is true, pass `pagingMetadata.cursors.next` as `query.cursorPaging.cursor`. If no result clearly identifies the product after the catalog lookup, or the name is ambiguous, ask for its exact name or ID. Use the resolved `products[].id` in Get Product.

### Get the current revision

```bash
curl -X GET "https://www.wixapis.com/stores/v3/products/{productId}" \
  -H "Authorization: <AUTH>"
```

To edit an existing description, request its Rich Content document in the same read:

```bash
curl -X GET "https://www.wixapis.com/stores/v3/products/{productId}?fields=DESCRIPTION" \
  -H "Authorization: <AUTH>"
```

`product.description` is returned only when `DESCRIPTION` is requested. Request every other projected field that you need to carry over with its documented `fields` value as well.

### Updating multiple products

For a bulk change that must include every match, use [Query Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/query-products), especially after an import. Send `POST https://www.wixapis.com/stores/v3/products/query` with `{"fields":[],"query":{"cursorPaging":{"limit":100}}}`. Keep `fields: []` for the default projection and [read every page](find-products-query-and-search-catalog-v3.md#step-5-handling-pagination) before writing. Retain the matching products' `id`, `revision`, and current values.

For an exact prefix rename, match each `products[].name` with case-sensitive `startsWith(prefix)` and remove only that prefix. Check that all proposed names are non-empty. If the merchant explicitly approved applying the change to all products matching the stated rule, resolve all matches and proceed. Otherwise report the count and requested before-and-after names, ask for approval, and end the turn. If the approved match set changes, ask again.

When the merchant has approved the scope, send `POST https://www.wixapis.com/stores/v3/bulk/products/update`. Include each product's current revision. If the lookup omits it, [get the product by ID](#get-the-current-revision) and verify it still matches the approved scope before writing.

```json
{
  "products": [{ "product": { "id": "<productId>", "revision": "4", "name": "Tee" } }],
  "returnEntity": true
}
```

[Bulk Update Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/bulk-update-products) accepts up to 100 products, 100 options, 100 modifiers, 100 info sections, and 1,000 variants per request. For edits that send nested arrays, split between products so each product's arrays stay complete. If a revision conflict rejects an item, read its current state, check that it still belongs to the approved scope, and recompute the change before retrying.

Match each result to the planned update by `results[].itemMetadata.id` or `results[].item.id`. Check `itemMetadata.success` and the saved fields in `item`. For the example above, a successful result looks like this:

```json
{
  "results": [{
    "itemMetadata": { "id": "<productId>", "success": true },
    "item": { "id": "<productId>", "revision": "5", "name": "Tee" }
  }]
}
```

For each planned change, count it as verified only after comparing the returned ID and saved name with the requested values:

```js
const saved = result?.item;
const verified = result?.itemMetadata?.success === true &&
  saved?.id === expected.id &&
  saved.name === expected.name;
```

Use Get Product by ID if a successful or missing result leaves the saved fields unclear. Keep requested and saved values separate during verification. Report the matched and verified counts, per-item failures, and IDs that still need verification. If a batch request fails with an unknown outcome, keep earlier outcomes and check the affected products before retrying.

## Common Update Patterns

### Hide or Show a Product

"Hide this product", "make it not show in my store", "unhide it", "put it back in the store" are all product-level visibility changes. Set the `visible` boolean on the product in an Update Product PATCH. Do not delete the product, and do not change variant visibility to hide the product.

Use one execution. Resolve the ID through [Find the product by name](#find-the-product-by-name), including its Query Products fallback if needed. Get the current revision with `GET https://www.wixapis.com/stores/v3/products/{productId}`, then use `product.id` and `product.revision` in the PATCH below.

```bash
curl -X PATCH "https://www.wixapis.com/stores/v3/products/{productId}" \
  -H "Content-Type: application/json" \
  -H "Authorization: <AUTH>" \
  -d '{
    "product": {
      "id": "{productId}",
      "revision": "{currentRevision}",
      "visible": false
    }
  }'
```

Send `"visible": true` to show it again. Nothing else needs to be in the body — `name`, `options`, `variantsInfo` and the other top-level fields you omit are left unchanged. Confirm the result from `product.visible` in the PATCH response. When asked about the variant, use its returned `variantsInfo.variants[].visible` and the product’s options to explain the outcome.

Visibility behaviour to report back accurately:

- `visible` defaults to `true`.
- For a product **without** options, updating `product.visible` automatically updates the default variant's `visible` to match.
- For a product **with** options, product and variant visibility are independent: setting `product.visible` to `false` leaves each `variantsInfo.variants[].visible` as it was.
- Point-of-sale visibility is a separate field, `visibleInPos`. Only change it when the user asks about POS. It is always `false` for `productType: DIGITAL`.

### Prepare a Price or SKU Update

For a price or SKU change, run this complete flow with the requested product, option choices, and new value. To set a price, set `change` to `{ amount: "25" }` with the requested amount. The flow supplies the complete [Search Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/search-products), [Get Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/get-product), and [Update Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/update-product) requests in one API execution. If a product ID was supplied, use it for Get Product and skip Search Products. For a single variant without options, use an empty `requestedChoices` object. Look up additional schemas only when the update needs a field outside this flow or a documented call fails.

Query Products is a fallback after Search returns no exact match across its pages. If Search finds a match, use its ID for Get Product. If Search finds multiple exact matches, ask for the ID.

Use the current revision and both complete arrays in every variant PATCH. Include `options: []` for a product without options. Get Product projects choice names for matching, plus permitted cost and choice media to carry forward. The patch body keeps writable variant fields and drops calculated and read-only data.

```javascript
async function () {
  const productName = "Classic Tee";
  const requestedChoices = { Size: "Large" };
  const change = { sku: "TEE-L-001" };

  const catalogUrl = "https://www.wixapis.com/stores/v3/products";
  async function findExactProductIds(method) {
    const ids = new Set();
    const cursorPaging = { limit: 100 };
    let request = method === "search" ? { filter: { name: productName }, cursorPaging } : { cursorPaging };
    while (true) {
      const { data } = await wix.request({
        method: "POST",
        url: `${catalogUrl}/${method}`,
        body: { [method]: request }
      });
      for (const product of data.products ?? []) {
        if (product.name.toLowerCase() === productName.toLowerCase()) ids.add(product.id);
      }
      if (!data.pagingMetadata?.hasNext) break;
      const next = data.pagingMetadata.cursors?.next;
      if (!next || next === request.cursorPaging.cursor) throw new Error("Incomplete product lookup");
      request = { cursorPaging: { limit: 100, cursor: next } };
    }
    return ids;
  }
  const searchIds = await findExactProductIds("search");
  const productIds = searchIds.size ? searchIds : await findExactProductIds("query");
  // Ask for the exact name or ID from this result without repeating the catalog scan.
  if (!productIds.size) return { updated: false, productName, reason: "No exact match in the catalog" };
  if (productIds.size > 1) return { updated: false, productName, matchingIds: [...productIds] };
  const [productId] = productIds;
  const productUrl = `${catalogUrl}/${productId}`;
  const getFields = [
    "VARIANT_OPTION_CHOICE_NAMES", "MERCHANT_DATA",
    "PRODUCT_CHOICES_MEDIA_REFERENCES", "PRODUCT_CHOICES_DISPLAY_IMAGE"
  ];
  const { data: getResponse } = await wix.request({
    method: "GET",
    url: productUrl + "?" + getFields.map(field => "fields=" + field).join("&")
  });
  const product = getResponse.product;

  // Build the complete writable variant patch. Reuse this block for other variant fields.
  const pick = (source, keys) => Object.fromEntries(keys
    .filter(key => source[key] !== undefined)
    .map(key => [key, structuredClone(source[key])]));
  const amountOnly = value => ({ amount: value.amount });
  const options = (product.options ?? []).map(option => ({
    ...pick(option, ["id", "name", "optionRenderType"]),
    choicesSettings: { choices: option.choicesSettings.choices.map(choice =>
      pick(choice, ["choiceId", "name", "choiceType", "colorCode", "media", "displayImage"])) }
  }));
  const variants = product.variantsInfo.variants.map(variant => {
    const copy = pick(variant, ["id", "visible", "sku", "barcode", "physicalProperties"]);
    copy.choices = (variant.choices ?? []).map(choice => ({
      optionChoiceNames: pick(choice.optionChoiceNames, ["optionName", "choiceName", "renderType"])
    }));
    copy.price = { actualPrice: amountOnly(variant.price.actualPrice) };
    if (variant.price.compareAtPrice) copy.price.compareAtPrice = amountOnly(variant.price.compareAtPrice);
    if (variant.revenueDetails?.cost) copy.revenueDetails = { cost: amountOnly(variant.revenueDetails.cost) };
    if (variant.digitalProperties) {
      copy.digitalProperties = variant.digitalProperties.digitalFile
        ? { digitalFile: { id: variant.digitalProperties.digitalFile.id } } : {};
    }
    if (copy.physicalProperties?.pricePerUnit) delete copy.physicalProperties.pricePerUnit.value;
    return copy;
  });

  const variantPatchProduct = {
    id: product.id, revision: product.revision, options,
    variantsInfo: { variants }
  };

  const matches = variants.filter(variant => Object.entries(requestedChoices).every(([optionName, choiceName]) =>
    variant.choices.some(({ optionChoiceNames: choice }) =>
      choice.optionName === optionName && choice.choiceName === choiceName)));
  if (matches.length !== 1) throw new Error("Clarify which variant should receive the change");
  const targetVariant = matches[0];
  const variantId = targetVariant.id;
  const changesPrice = change.amount !== undefined;
  if (changesPrice) {
    targetVariant.price.actualPrice.amount = change.amount;
  } else {
    targetVariant.sku = change.sku;
  }

  const { data: saved } = await wix.request({
    method: "PATCH",
    url: productUrl,
    body: { product: variantPatchProduct }
  });
  const savedVariant = saved.product.variantsInfo.variants.find(variant => variant.id === variantId);
  if (changesPrice) {
    const amount = savedVariant?.price?.actualPrice?.amount;
    if (!amount || Number(amount) !== Number(change.amount)) {
      throw new Error("The PATCH response did not verify the saved price");
    }
    return { productId: saved.product.id, variantId, amount };
  }
  if (savedVariant?.sku !== change.sku) throw new Error("The PATCH response did not verify the saved SKU");
  return { productId: saved.product.id, variantId, sku: savedVariant.sku };
}
```

### Attach a Digital File

For an existing digital product rejected at add-to-cart with `ITEM_NOT_FOUND_IN_CATALOG`, use this repair flow. For a supplied external PDF URL, the table below is the complete request/response contract; execute it directly after reading this recipe. Use its linked method URLs as source citations. Further schema discovery is needed only for a field not covered here or a documented call that fails.

First locate the existing product with the name lookup above, then Get Product for its revision and variants. If the requested product is absent or ambiguous, ask for the correct product or site and stop before uploading media. Repairing an existing product does not authorize creating a replacement.

A `DIGITAL` product is sellable only when its variant has both a digital file and stock. For a file-only repair, attach the file and leave inventory records alone. A missing stock field in a product response does not authorize creating or changing inventory. `digitalProperties` belongs to the variant.

| Call | Request | Response fields used next |
|---|---|---|
| [Search Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/search-products) | Use [Find the product by name](#find-the-product-by-name). | `products[].id` and `name` select the existing product. |
| [Get Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/get-product) | `GET https://www.wixapis.com/stores/v3/products/{productId}?fields=VARIANT_OPTION_CHOICE_NAMES&fields=MERCHANT_DATA&fields=PRODUCT_CHOICES_MEDIA_REFERENCES&fields=PRODUCT_CHOICES_DISPLAY_IMAGE` | `product.id`, `revision`, `productType`, `options`, and `variantsInfo.variants` supply the complete writable state. |
| [Import File](https://dev.wix.com/docs/api-reference/assets/media/media-manager/files/import-file) | `POST https://www.wixapis.com/site-media/v1/files/import` with `{ "url": "{suppliedPdfUrl}", "mimeType": "application/pdf", "displayName": "download.pdf", "private": true }` | `file.id` and `file.operationStatus`. Import the exact supplied URL once; retain this ID. |
| [Get File Descriptor](https://dev.wix.com/docs/api-reference/assets/media/media-manager/files/get-file-descriptor), only while PENDING | `GET https://www.wixapis.com/site-media/v1/files/get-file-by-id?fileId={fileId}` | `file.operationStatus`: wait for `READY`, stop on `FAILED`. The response is wrapped in `file`. |
| [Update Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/update-product) | `PATCH https://www.wixapis.com/stores/v3/products/{productId}` with `{ product: { id, revision, options, variantsInfo: { variants } } }` | `product.variantsInfo.variants[].digitalProperties.digitalFile.id` confirms the attachment on the retained variant ID. |

Chain these requests in one API execution. With `wix.request`, the REST response body is in `response.data`. Private import keeps the stored download private. For a local file rather than a supplied URL, read [Upload Media to Wix](../media/upload-media-to-wix.md) and use its Generate Upload URL flow instead.

For a supplied PDF URL and one existing variant, reuse the price/SKU example from `const catalogUrl` (with `productName` set to the requested name) through `variantPatchProduct`, then use the code below in place of the SKU-specific lines starting at `const matches`. For products with several variants, select the requested variant by ID or matching choices before importing.

```javascript
if (product.productType !== "DIGITAL" || variants.length !== 1) {
  throw new Error("Clarify which digital variant should receive the file");
}
const variant = variants[0];
const { data: { file } } = await wix.request({
  method: "POST",
  url: "https://www.wixapis.com/site-media/v1/files/import",
  body: {
    url: suppliedPdfUrl,
    mimeType: "application/pdf",
    displayName: "download.pdf",
    private: true
  }
});
const fileId = file.id;
if (!fileId) throw new Error("Import File did not return a file ID");
let status = file.operationStatus;
for (let attempt = 0; status === "PENDING" && attempt < 5; attempt++) {
  await new Promise(resolve => setTimeout(resolve, 3000));
  const { data: { file: descriptor } } = await wix.request({
    method: "GET",
    url: `https://www.wixapis.com/site-media/v1/files/get-file-by-id?fileId=${encodeURIComponent(fileId)}`
  });
  status = descriptor.operationStatus;
}
if (status !== "READY") return { productId: product.id, fileId, status, attached: false };

variant.digitalProperties = { digitalFile: { id: fileId } };
const { data: saved } = await wix.request({
  method: "PATCH",
  url: productUrl,
  body: { product: variantPatchProduct }
});
const savedVariant = saved.product.variantsInfo.variants.find(candidate => candidate.id === variant.id);
if (savedVariant?.digitalProperties?.digitalFile?.id !== fileId) {
  throw new Error("The PATCH response did not verify the attached file");
}
return { productId: saved.product.id, variantId: variant.id, fileId, attached: true };
```

Set `suppliedPdfUrl` to the URL the user provided. If the file is still pending, report that it has yet to attach and retain its file ID. To resume, get the descriptor for that ID and, once `READY`, get the current product revision and build the PATCH using the retained ID. For a failed import, report the failure. Finish after the PATCH response confirms the file on the existing variant.

### Update Description

Choose the flow from the user's request:

- "Set the description to X", "replace the description", or "write a new description": **Replace the Description**.
- "Add", "append", "prepend", "insert", "fix a typo", or "remove" existing text: **Edit the Existing Description**. Any request that keeps part of the current description is an edit.

#### Replace the Description

For a request like "set the product description to X", use `plainDescription` with valid HTML. The API converts it to rich content.

Do not send a plain string in `description`. `description` is a Rich Content object.

```bash
curl -X PATCH "https://www.wixapis.com/stores/v3/products/{productId}" \
  -H "Content-Type: application/json" \
  -H "Authorization: <AUTH>" \
  -d '{
    "product": {
      "id": "{productId}",
      "revision": "{currentRevision}",
      "plainDescription": "<p>A great product for everyone.</p>"
    }
  }'
```

For a full replacement with node types beyond the paragraph below, read [Author Ricos Rich Content](../rich-content/author-ricos-rich-content.md). Existing-document edits use the read-modify-write flow below:

```bash
curl -X PATCH "https://www.wixapis.com/stores/v3/products/{productId}" \
  -H "Content-Type: application/json" \
  -H "Authorization: <AUTH>" \
  -d '{
    "product": {
        "id": "{productId}",
        "revision": "{currentRevision}",
        "description": {
            "nodes": [
                {
                    "type": "PARAGRAPH",
                    "id": "description",
                    "nodes": [
                        {
                            "type": "TEXT",
                            "textData": {
                                "text": "Updated product description."
                            }
                        }
                    ],
                    "paragraphData": {
                        "textStyle": {
                            "textAlignment": "AUTO"
                        }
                    }
                }
            ],
            "metadata": {
                "version": 1
            }
        }
    }
  }'
```

Both fields replace the whole description. To keep any existing content, use **Edit the Existing Description**.

#### Edit the Existing Description

Read [Author Ricos Rich Content](../rich-content/author-ricos-rich-content.md) when creating other node types.

| Call | Request | Response fields used next |
|---|---|---|
| Search Products, when given a name | `POST https://www.wixapis.com/stores/v3/products/search` with `{"search":{"filter":{"name":"{productName}"},"cursorPaging":{"limit":100}}}`. | Read `products[].id` and `products[].name`. Resolve the exact name using [the lookup and paging rules](#find-the-product-by-name). |
| Query Products, if Search returns no exact match | `POST https://www.wixapis.com/stores/v3/products/query` with `{"query":{"cursorPaging":{"limit":100}}}`. | Follow `pagingMetadata.cursors.next` while `pagingMetadata.hasNext` is true. Resolve a unique `products[].id` by matching `products[].name`. |
| Get Product | `GET https://www.wixapis.com/stores/v3/products/{productId}?fields=DESCRIPTION` | `product.id`, `product.revision`, and the full `product.description`. |
| Update Product | `PATCH https://www.wixapis.com/stores/v3/products/{productId}` with `{ product: { id, revision, description }, fields: ["DESCRIPTION"] }`, using the read ID/revision and complete edited document. | `product.description` verifies the edit; `product.revision` is the new revision. |

The request-level `fields` array projects response data. A description-only PATCH needs only the three product fields shown above. Variant, option, and price changes use [Prepare a Price or SKU Update](#prepare-a-price-or-sku-update); shipping weight uses [Set Shipping Weight](#set-shipping-weight).

Use a single read-modify-write operation: locate the product, read its description and revision, make the requested change in memory, then PATCH once and verify the response.

1. Read [Get Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/get-product) with `?fields=DESCRIPTION`. Its response wraps the document as `product.description` and the current revision as `product.revision`. If the description is missing or has no `nodes`, stop and ask before replacing it.
2. Copy the complete returned `product.description`, including node IDs, decorations, `metadata`, and `documentStyle`, **before locating any nodes to edit**. Traverse the copy and keep references to its nodes; edit that same copy and send it in the PATCH. For prepend/append, insert one new `PARAGRAPH` at the beginning/end of its `nodes`. For a wording change, modify only the matching `TEXT` node's `textData.text`.
3. For removal, trim only the requested substring from the matching TEXT run and keep its decorations. When the whole run or node is targeted, remove that entry from its parent `nodes` array. If text spans runs, trim the matching portion of each run. Preserve all other nodes, spacer paragraphs, and document properties. If the requested change is already present, report that state and finish without a write.
4. Check the in-memory PATCH document before sending: the targeted text has the requested value and untouched content matches the read document. Then send [Update Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/update-product) to `PATCH https://www.wixapis.com/stores/v3/products/{productId}` with `product.id`, the read revision, the full edited `product.description`, and top-level `fields: ["DESCRIPTION"]`. Leave other product fields out of this description-only update; `plainDescription` is for whole-description replacements.
5. Verify `product.description` in the PATCH response: the requested change is present and untouched nodes, decorations, and document properties remain. Confirm completion from that response and finish. A successful PATCH has already performed the edit; verification does not require another PATCH. If the response is incomplete, read once with `?fields=DESCRIPTION` to verify. If a revision conflict rejects the write, read the latest document and reapply the requested change only if it is still needed.

For a prepend, build the complete PATCH body from the Get Product response (`getResponse` below). For an append, use `push` instead of `unshift`:

```javascript
const product = getResponse.product;
const description = structuredClone(product.description);
description.nodes.unshift({
  type: "PARAGRAPH",
  nodes: [{
    type: "TEXT",
    textData: { text: "New text.", decorations: [] }
  }],
  paragraphData: { textStyle: { textAlignment: "AUTO" } }
});
const patchBody = {
  product: { id: product.id, revision: product.revision, description },
  fields: ["DESCRIPTION"]
};
```

Send `patchBody` as the JSON body of the PATCH above. The copy retains the returned document's other properties and existing nodes, including links and buttons; the response's `product.description` includes the edited document because the request projects `DESCRIPTION`.

For example, remove only `read ` from a TEXT run containing `read the guide`, retaining its BOLD and LINK decorations and siblings. Locate the run in the cloned document, including nested nodes, rather than assuming a paragraph/run index. This example handles a phrase within one TEXT run; a phrase spanning runs uses the per-run trimming in step 3, with all run references taken from the copy.

```javascript
const product = getResponse.product;
const description = structuredClone(product.description);
const target = "read the guide";
const replacement = "the guide";
const matches = [];
function locate(node) {
  if (node.type === "TEXT" && node.textData.text.includes(target)) matches.push(node.textData);
  for (const child of node.nodes ?? []) locate(child);
}
locate(description);
if (matches.length !== 1) throw new Error("Clarify which text occurrence to edit");
const textData = matches[0];
const originalText = textData.text;
const start = originalText.indexOf(target);
if (start !== originalText.lastIndexOf(target)) throw new Error("Clarify which text occurrence to edit");
textData.text = originalText.slice(0, start) + replacement + originalText.slice(start + target.length);
if (textData.text === originalText || textData.text.includes(target)) {
  throw new Error("The PATCH document must contain the requested edit before writing");
}
const patchBody = {
  product: { id: product.id, revision: product.revision, description },
  fields: ["DESCRIPTION"]
};
```

### Update Options and Variants

When adding or changing options and variants, send the full option definitions and one variant for each option-choice combination. Use `optionChoiceNames` to reference choices.

```bash
curl -X PATCH "https://www.wixapis.com/stores/v3/products/{productId}" \
  -H "Content-Type: application/json" \
  -H "Authorization: <AUTH>" \
  -d '{
    "product": {
      "id": "{productId}",
      "revision": "{currentRevision}",
      "options": [
        {
          "name": "Color",
          "optionRenderType": "SWATCH_CHOICES",
          "choicesSettings": {
            "choices": [
              {
                "name": "White",
                "choiceType": "ONE_COLOR",
                "colorCode": "#FFFFFF"
              },
              {
                "name": "Red",
                "choiceType": "ONE_COLOR",
                "colorCode": "#FF0000"
              },
              {
                "name": "Black",
                "choiceType": "ONE_COLOR",
                "colorCode": "#000000"
              }
            ]
          }
        }
      ],
      "variantsInfo": {
        "variants": [
          {
            "choices": [
              {
                "optionChoiceNames": {
                  "optionName": "Color",
                  "choiceName": "White",
                  "renderType": "SWATCH_CHOICES"
                }
              }
            ],
            "price": {
              "actualPrice": {
                "amount": "270.00"
              }
            }
          },
          {
            "choices": [
              {
                "optionChoiceNames": {
                  "optionName": "Color",
                  "choiceName": "Red",
                  "renderType": "SWATCH_CHOICES"
                }
              }
            ],
            "price": {
              "actualPrice": {
                "amount": "270.00"
              }
            }
          },
          {
            "choices": [
              {
                "optionChoiceNames": {
                  "optionName": "Color",
                  "choiceName": "Black",
                  "renderType": "SWATCH_CHOICES"
                }
              }
            ],
            "price": {
              "actualPrice": {
                "amount": "270.00"
              }
            }
          }
        ]
      }
    }
  }'
```

When updating existing variants, include each existing variant `id`. If no GUID is passed, a variant is created with a new GUID. Each variant object is replaced whole rather than merged, so carry over the fields you are not changing: rebuilding a variant from just its `id` plus the field you want to set drops everything else and is rejected on the first required field it lost (`price must not be empty`). Start from the variant as returned by Get Product and override only what the user asked to change.

### Renaming an Existing Choice Is Not Supported

`options[].choicesSettings.choices` is immutable once a choice exists — this includes the choice's own `name`. If the user asks to rename, fix a typo in, or standardize the name of an **existing** option choice (for example a shared/reusable customization like "Color" or "Patch Design" that already has variants), do not attempt an Update Product or Update Customization PATCH: it returns `200`, `product.revision`/`customization.revision` increments, but the name is silently left unchanged — confirm this yourself with a fresh Get Product/Get Customization call and you will still see the old name. There is currently no endpoint that renames an existing choice, even when you pass back the same `choiceId` and preserve every other choice, option, and variant exactly.

Do not try workarounds that risk the existing variant matrix — do not delete and recreate the choice/option (this destroys all variants using it, along with their prices, SKUs, and inventory), and do not use Set Customization Choices (it fails once the choice is assigned to any product). Tell the user this specific rename isn't possible via the API today and that manually renaming the choice in the Wix dashboard (Site → Products → the product's options) is the only way, or point them to `SupportAndFeedback` to report the gap.

This only blocks renaming an *existing* choice. Adding brand-new choices to an option (Add/Bulk Add Customization Choices, or including a new choice name in a full Update Product `options` payload) works normally.

### Changing the Product Type Is Not Supported

`productType` is fixed when the product is created. Do not send a new one for an existing product, one at a time or in bulk: the update returns success and counts the product as updated, but the type stays the same.

When the user asks to turn physical products into digital ones, or the reverse, answer before any write: the existing products can't change, and the way there is a new product of the right type for each one. "Go ahead and change them" approves neither new products nor deleting the originals, so create and delete nothing yet. A digital product can't be sold without its file, so ask for the file of each product. Once the user has agreed and sent the files, follow [Replace existing products](create-product-catalog-v3.md#replace-existing-products).

### Convert a Simple Product to Color Variants

When adding the first option to a simple product, do not preserve a choice-less default variant unchanged. A simple product often has one existing variant with price or stock but no `choices`. After you add a `Color` option, every variant in `variantsInfo.variants` must include choices that match the product options.

Use the existing default variant as source data only. For example, copy its price if the user did not ask to change price, then send a complete optioned variants list where each variant has:

```json
{
  "choices": [
    {
      "optionChoiceNames": {
        "optionName": "Color",
        "choiceName": "Red",
        "renderType": "SWATCH_CHOICES"
      }
    }
  ],
  "price": {
    "actualPrice": {
      "amount": "{existingOrRequestedPrice}"
    }
  }
}
```

After the product update returns the new variant IDs, use those IDs to set inventory.

### Set Stock for New Variants

Inventory is handled separately from product updates. After the product update returns variant IDs, use [Bulk Create Inventory Items](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/inventory-items-v3/bulk-create-inventory-items) with `productId`, `variantId`, and `quantity`.

If the store has multiple inventory locations, include `locationId`; otherwise the store's default location is used.
After bulk inventory create, check `bulkActionMetadata.totalSuccesses` and `results[].itemMetadata.success`. Returned inventory entities are under `results[].item`, not a top-level `inventoryItems` field; confirm stock from `results[].item.quantity`.

```bash
curl -X POST "https://www.wixapis.com/stores/v3/bulk/inventory-items/create" \
  -H "Content-Type: application/json" \
  -H "Authorization: <AUTH>" \
  -d '{
    "inventoryItems": [
      {
        "productId": "{productId}",
        "variantId": "{redVariantId}",
        "quantity": 10
      },
      {
        "productId": "{productId}",
        "variantId": "{blueVariantId}",
        "quantity": 10
      }
    ],
    "returnEntity": true
  }'
```

### Update Media Only

Sets the product-level gallery (`media.itemsInfo.items`). For an image shown per option choice (a swatch's photo), see **Per-choice media** below.

**The array you send becomes the whole gallery: a picture you leave out is removed.** To add a picture, read the existing ones first and send them back with the new one:

```javascript
const url = `https://www.wixapis.com/stores/v3/products/${productId}`;
const { product } = (await wix.request({ method: "GET", url: `${url}?fields=MEDIA_ITEMS_INFO` })).data;
const existing = (product.media?.itemsInfo?.items ?? []).map(({ id, url, altText }) => ({ ...(id ? { id } : { url }), altText }));
const items = [...existing, { url: newPictureUrl, altText: "Product image" }];
const saved = (await wix.request({
  method: "PATCH",
  url,
  body: { product: { id: product.id, revision: product.revision, media: { itemsInfo: { items } } }, fields: ["MEDIA_ITEMS_INFO"] }
})).data.product.media.itemsInfo.items;
return { expected: items.length, saved: saved.length };
```

The first item is the main picture. To replace the gallery, send only the new items.

Without `MEDIA_ITEMS_INFO` in `fields`, the response has no `media.itemsInfo`, which does not mean that the gallery is empty. Check a saved picture by `items[].image.url`, not by `items[].url`: Wix keeps its own copy, so a later read returns a new `id` and no `url`. A picture you just added can still show only the `url` you sent; it counts as saved. Never send a saved picture again to repair it.

### Choice & variant fields (what you can set)

Send these inside the `options` / `variantsInfo.variants` arrays — **both arrays complete, in the
same PATCH**, with the current `revision`, and **identity-preserving** (see *Update Options and
Variants*): keep the option's `id` and every `choiceId`, or the ids are re-minted and the existing
variants no longer resolve (`400 "Variant choice not found in product options"`). Each variant needs
its `id`, its `choices` (by `optionChoiceIds` — or `optionChoiceNames`, see *Gotchas*) **and** a
`price` — omitting price is `400 "price must not be empty"`.

**Option choice** (`options[].choicesSettings.choices[]`):
- `name`, `choiceType`, `colorCode` — the choice's identity and swatch colour.
- `media` = `{ "items": [ { "mediaId" } | { "url" } ] }` — the product photos shown when this choice is picked. `url` is write-only; on read you get `mediaId` (request the `PRODUCT_CHOICES_MEDIA_REFERENCES` mask). Use `media`, **not** `linkedMedia` (a separate display-filter, returned empty when you read `media`).
  - **Gallery-first; the id you link is the gallery item's, not the upload's.** Add the `url` to the gallery, then read the product back and link the id you see there:

    ```
    GET /stores/v3/products/{id}?fields=MEDIA_ITEMS_INFO
    #  → media.itemsInfo.items[].id = "abc~mv2.jpg"   ← link THIS as choice media.items[].mediaId
    # the id from POST /site-media/v1/files/import or /files/get-file-by-id 400s as a choice mediaId
    ```
    `{ "url" }` works in place of `{ "mediaId" }` too, but only once the image is already in the gallery.
- `displayImage` — the image shown on the swatch itself (distinct from `media`).
- Read-only, don't send: `inStock`, `visible`, `key`.

**Variant** (`variantsInfo.variants[]`, by its `id` from Get Product; always send `choices` + `price` with it):
- `price` = `{ "actualPrice": { "amount" }, "compareAtPrice": { "amount" } }` — set `compareAtPrice` above `actualPrice` for a strikethrough sale; omit it for full price.
- `sku`, `barcode` — per combination.
- `visible` — hide a single variant.
- `revenueDetails` — cost / profit tracking.
- Read-only, don't send: `media` (derived from the choices' media **at creation only**, and only on single-option products — a choice image linked by a later update never reaches the variant, so a storefront reads the choice's `media`, not the variant's), `inventoryStatus` (stock — use the Inventory API, see *Set Stock for New Variants*), `subscriptionPricesInfo`.

```bash
# A choice image + a variant's sale price, one PATCH. Both arrays are complete and keep their ids —

> These calls need the Wix Stores app on the site (`appDefId` `215238eb-22a5-4c36-9e7b-e7c08025e04e`); a `428`, a `400` naming the app, or an empty result on a site that should have content means it is not there. [List Installed Apps](../app-installation/list-installed-apps.md) shows what the site has; [Install Wix Apps](../app-installation/install-wix-apps.md) adds it by that id.

# keep the option and choice IDs when rebuilding the options array, and each variant
# with its choices and price. Omitting those identities or required variant fields can reject the update.
curl -X PATCH "https://www.wixapis.com/stores/v3/products/{productId}" \
  -H "Content-Type: application/json" -H "Authorization: <AUTH>" \
  -d '{ "product": { "id": "{productId}", "revision": "{currentRevision}",
        "options": [ { "id": "{optionId}", "name": "Color", "optionRenderType": "COLOR_CHOICES",
          "choicesSettings": { "choices": [
            { "choiceId": "{choiceId1}", "name": "Red", "choiceType": "ONE_COLOR", "colorCode": "#C0392B",
              "media": { "items": [ { "mediaId": "abc~mv2.jpg" } ] } },
            { "choiceId": "{choiceId2}", "name": "Blue", "choiceType": "ONE_COLOR", "colorCode": "#2C3E50" } ] } } ],
        "variantsInfo": { "variants": [
          { "id": "{variantId1}", "sku": "TEE-RED-L",
            "price": { "actualPrice": { "amount": "20" }, "compareAtPrice": { "amount": "30" } },
            "choices": [ { "optionChoiceIds": { "optionId": "{optionId}", "choiceId": "{choiceId1}" } } ] },
          { "id": "{variantId2}", "price": { "actualPrice": { "amount": "20" } },
            "choices": [ { "optionChoiceIds": { "optionId": "{optionId}", "choiceId": "{choiceId2}" } } ] } ] } } }'
```

### Set Shipping Weight

Shipping weight belongs to the variant: `variantsInfo.variants[].physicalProperties.weight`, a number in the site's weight unit. The unit is a site-wide, read-only setting at `product.physicalProperties.weightMeasurementUnitInfo.weightMeasurementUnit` (`KG` or `LB`). Get Product returns it only when `fields` includes `WEIGHT_MEASUREMENT_UNIT_INFO`; the default read omits it.

1. Run the [Search → Get → PATCH example](#prepare-a-price-or-sku-update) in one execution. For a product name, start with `POST https://www.wixapis.com/stores/v3/products/search`. Add `"WEIGHT_MEASUREMENT_UNIT_INFO"` to its `getFields` array and use the weight update below. Use the example’s request bodies directly.
2. Convert the requested value to the returned unit in code, in either direction (1 kg = 2.20462262 lb). A value given without a unit is already in the site's unit.
3. Use the writable patch builder in **Prepare a Price or SKU Update**, select the target variants, and compare their saved weights to the requested weight. If they already match, report the saved value and unit. Otherwise, set `physicalProperties.weight` only on the targets. A named choice (`Size = Large`) selects exactly one variant, as in the SKU example; if it matches none or several, ask the user. Set every variant only when the product has one variant or the user asked for all of them; otherwise ask which variant they mean. The other variants stay in the body unchanged.
4. Send the PATCH with top-level `fields: ["WEIGHT_MEASUREMENT_UNIT_INFO"]`, in the same execution as the lookup and read. Do not send `product.physicalProperties`: product-level `physicalProperties` is accepted on create (see [Create Product (Catalog V3)](create-product-catalog-v3.md)) but not on update, where the unit cannot be changed and a PATCH that carries it is rejected with `400 productType cannot be provided with any these fields: physical_properties`.
5. Confirm the saved weight and unit on the retained variants and check that product visibility matches the initial read. Report the weight and its stored unit, for example "0.5 kg (stored as 1.1023 lb, the store's unit)".

If a correctly formed PATCH for a previously read product returns HTTP 404 or 500, read the same product ID once to check whether the weight saved. Retry once only when the same product can be read and its weight still needs updating. Use its latest revision and retain product and variant visibility.

In the [price/SKU example](#prepare-a-price-or-sku-update), replace everything from `const matches` through the final return with this snippet. Set `allVariants` to `true` only when the user requests every variant. For a weight supplied without a unit, set `requested.unit` to the returned `unit`.

```javascript
const unit = product.physicalProperties?.weightMeasurementUnitInfo?.weightMeasurementUnit;
if (!["KG", "LB"].includes(unit)) throw new Error("Cannot establish the store's weight unit");
const requested = { value: 0.5, unit: "KG" }; // requested weight and its unit ("KG" or "LB")
const factor = requested.unit === unit ? 1 : unit === "LB" ? 2.20462262 : 1 / 2.20462262;
const weight = Number((requested.value * factor).toFixed(4));
const choice = null; // for a named variant, use e.g. { optionName: "Size", choiceName: "Large" }
const allVariants = false; // true when the user asked for every variant
const targets = choice
  ? variants.filter(variant => variant.choices.some(c =>
      c.optionChoiceNames.optionName === choice.optionName && c.optionChoiceNames.choiceName === choice.choiceName))
  : variants;
if (choice && targets.length !== 1) throw new Error("Clarify which variant should receive the weight");
if (targets.length === 0) throw new Error("No variants returned by Get Product");
if (!choice && !allVariants && variants.length !== 1) throw new Error("Clarify whether every variant should receive the weight");
// Check the weights copied from Get Product before changing the patch body.
const alreadySet = targets.every(variant => variant.physicalProperties?.weight === weight);
if (alreadySet) return { weight, unit, updated: false };
for (const variant of targets) variant.physicalProperties = { ...variant.physicalProperties, weight };
if (typeof product.visible === "boolean") variantPatchProduct.visible = product.visible;
const { data: saved } = await wix.request({
  method: "PATCH",
  url: productUrl,
  body: { product: variantPatchProduct, fields: ["WEIGHT_MEASUREMENT_UNIT_INFO"] }
});
const verified = item =>
  item?.physicalProperties?.weightMeasurementUnitInfo?.weightMeasurementUnit === unit &&
  item.visible === product.visible &&
  targets.every(target => item.variantsInfo?.variants?.some(variant =>
    variant.id === target.id && variant.visible === target.visible &&
    variant.physicalProperties?.weight === weight));
if (!verified(saved.product)) {
  // Confirm incomplete or inconsistent PATCH data without writing twice.
  const { data } = await wix.request({
    method: "GET", url: productUrl + "?" + getFields.map(field => "fields=" + field).join("&")
  });
  if (!verified(data.product)) throw new Error("Could not verify weight, unit, and visibility");
}
return { weight, unit, updated: true };
```

For a visible product with one visible variant, no options, and no other variant fields to preserve, this example updates the weight on a `KG` site:

```bash
curl -X PATCH "https://www.wixapis.com/stores/v3/products/{productId}" \
  -H "Content-Type: application/json" \
  -H "Authorization: <AUTH>" \
  -d '{
    "product": {
      "id": "{productId}",
      "revision": "{currentRevision}",
      "visible": true,
      "options": [],
      "variantsInfo": {
        "variants": [{
          "id": "{existingVariantId}",
          "visible": true,
          "choices": [],
          "price": { "actualPrice": { "amount": "{existingPrice}" } },
          "physicalProperties": { "weight": 0.5 }
        }]
      }
    },
    "fields": ["WEIGHT_MEASUREMENT_UNIT_INFO"]
  }'
```

The response returns `product.variantsInfo.variants[0].physicalProperties.weight: 0.5` and `product.physicalProperties.weightMeasurementUnitInfo.weightMeasurementUnit: "KG"`, which confirm the stored weight and its unit.

### Update Variant Price Only

Read `{existingVariantId}` off the Get Product response; a Search or Query Products result does not carry it. The curl below is for a single-variant product without options. For an optioned product, use the complete options/variants body in **Prepare a Price or SKU Update**.

```bash
curl -X PATCH "https://www.wixapis.com/stores/v3/products/{productId}" \
  -H "Content-Type: application/json" \
  -H "Authorization: <AUTH>" \
  -d '{
    "product": {
      "id": "{productId}",
      "revision": "{currentRevision}",
      "options": [],
      "variantsInfo": {
        "variants": [
          {
            "id": "{existingVariantId}",
            "choices": [],
            "price": {
              "actualPrice": {
                "amount": "29.99"
              }
            }
          }
        ]
      }
    }
  }'
```

## Important Notes

- A request to hide a product is a `visible: false` update on the product, never a Delete Product call and never a variant-only change.
- To update array fields like `options`, `modifiers`, `variantsInfo.variants`, and any others, pass the entire existing array. Passing only the changed item overwrites the whole array.
- To update `variantsInfo.variants`, also pass `options`, and vice versa. Variants and options are mutually dependent and must stay aligned.
- When converting a simple product to an optioned product, rebuild the variants list so every variant has `choices`; do not keep an existing choice-less default variant unchanged.
- Always include `choicesSettings` with the complete list of choices when updating a product with options.
- An existing choice's `name` can't be changed via Update Product or Update Customization. The request succeeds and revision increments, but the rename is silently dropped — see "Renaming an Existing Choice Is Not Supported" above.
- An existing product's `productType` can't be changed. The request succeeds, but the type stays the same — see "Changing the Product Type Is Not Supported" above.
- Use `optionChoiceNames` rather than `optionChoiceIds` in variants for more reliable updates. Reading them back is not symmetric: Get Product returns each variant's `choices` with `optionChoiceIds` only, and fills in `optionChoiceNames` just when the request's `fields` array includes `"VARIANT_OPTION_CHOICE_NAMES"`. So to find the variant for a named choice such as `Large`, either pass that field and match on the name, or take the choice GUID from `options[].choicesSettings.choices[].choiceId` and match it against `variants[].choices[].optionChoiceIds.choiceId`. Matching on a name the response never carried raises nothing — it just selects no variant.
- Include the `renderType` in `optionChoiceNames`.

## Error Message Reference

| Error Message | Meaning | Fix |
|---------------|---------|-----|
| `revision must not be empty` | Missing optimistic lock | GET product first and include `product.revision` in PATCH |
| `revision mismatch` | Stale revision | Re-GET product and retry with the new revision |
| `Expected an object` for `description` | Sent `description` as a string | Use `plainDescription` for HTML strings, or send `description` as Rich Content |
| `choicesSettings must not be empty` | Missing choices array | Include full `choicesSettings.choices` array |
| `Missing product option choices` | Variant references non-existent option | Use `optionChoiceNames` with exact option and choice names |
| `price must not be empty` | A variant was sent without a price — including an existing variant rebuilt from only its `id` and the field being changed | Carry `price.actualPrice.amount` on every variant you send, not just new ones; copy it from the Get Product response for variants you are not repricing |
| `variantsInfo is invalid: variants has size 0, expected 1 or more` | Variants were read from a Search or Query Products response, which does not return them | Re-read the product with Get Product and send its `variantsInfo.variants` |
| `Missing option choices` or `INVALID_DEFAULT_VARIANT` | Product has options but at least one variant has no matching choices | Rebuild `variantsInfo.variants` so every variant includes choices for all product options |
| `productType cannot be provided with any these fields: physical_properties` | Sent `product.physicalProperties`, for example to set the weight unit | Leave it out; weight goes on `variantsInfo.variants[].physicalProperties.weight` — see [Set Shipping Weight](#set-shipping-weight) |
| `DIGITAL_PRODUCT_CANNOT_BE_VISIBLE_IN_POS` | Sent `visibleInPos: true` on a digital product | Digital products can't be visible in POS; leave `visibleInPos` out of the body |
| `ITEM_NOT_FOUND_IN_CATALOG` at add-to-cart, product exists | A `DIGITAL` variant has no `digitalProperties.digitalFile` | Attach a file — see [Attach a Digital File](#attach-a-digital-file) |
| `exceeds available inventory` at add-to-cart, product exists | The variant has no stock (`DIGITAL` products included) | Update its stock through the Inventory API; inventory is separate from an Update Product PATCH |
