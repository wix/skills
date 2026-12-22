---
name: "Create Product (Catalog V1)"
description: Creates and replaces products on Catalog V1 sites. Covers simple products, options, verification of saved values, and protection of originals during partial replacements.
---
# RECIPE: Business Recipe - Create Product (Catalog V1)

The app label V1 alone does not confirm this catalog. Before product lookup, schema discovery or writes, check the target site’s `catalogVersion`. Run [Get Catalog Version](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-versioning/get-catalog-version) as a standalone `GET https://www.wixapis.com/stores/v3/provision/version` if you have not checked it yet.

- `V1_CATALOG`: continue below.
- `V3_CATALOG`: stop here and read [Create Product (Catalog V3)](https://dev.wix.com/docs/api-reference/business-solutions/stores/skills/create-product-catalog-v3) before preparing requests. Its batch image upload and bulk creation flow applies even when the app reports V1.

## Replace existing products

Apply the [replacement decision table](create-product-catalog-v3.md#replace-existing-products) to the entire merchant request, including deferred listings. Never split a batch into independent create-and-delete pairs.

### A file or another prerequisite is missing

Only create explicitly approved additions. Skip original lookups. After verifying the POST response, **return the result to the merchant immediately**. For example:

> I created the physical listing and verified its price. The download still needs its file. I kept both original listings live until the whole replacement is ready.

### Complete set only

Resolve original IDs with [Query Products V1](query-products-catalog-v1.md). Create and verify the replacements in a separate execution. Before deletion, match a distinct saved ID, name, type and price to **each** requested replacement. If any match is missing, stop. Otherwise, with merchant approval, call [Delete Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v1/catalog/delete-product) via `DELETE https://www.wixapis.com/stores/v1/products/{id}` for each original and report each result.

## STEP 1: Create a Simple Product

Use `POST https://www.wixapis.com/stores/v1/products` to create a product.

**CRITICAL: Description accepts an HTML string in V1** (unlike V3 which requires rich text nodes).

```bash
curl -X POST 'https://www.wixapis.com/stores/v1/products' \
-H 'Content-Type: application/json' \
-H 'Authorization: <AUTH>' \
-d '{
  "product": {
    "name": "Air Max Runner",
    "description": "<p>Premium running sneaker with advanced cushioning technology.</p>",
    "visible": true,
    "productType": "physical",
    "priceData": {
      "price": 129.99
    }
  }
}'
```

**Key V1 fields:**

| Field | Type | Notes |
|---|---|---|
| `name` | string | Required. Max 80 characters |
| `description` | string | HTML string — NOT rich text nodes (e.g. `"<p>text</p>"`) |
| `productType` | string | `"physical"` only (digital not supported via API) |
| `priceData.price` | number | Product base price |
| `visible` | boolean | Whether the product is visible to customers |

---

## STEP 2: Create a Product with Options

In V1, options are defined via `productOptions`. Variants are **auto-generated** from the choices — you do not need to define them manually.

```bash
curl -X POST 'https://www.wixapis.com/stores/v1/products' \
-H 'Content-Type: application/json' \
-H 'Authorization: <AUTH>' \
-d '{
  "product": {
    "name": "Colombian Arabica",
    "description": "<p>The best organic coffee that Colombia has to offer.</p>",
    "visible": true,
    "productType": "physical",
    "priceData": {
      "price": 35
    },
    "productOptions": [
      {
        "name": "Weight",
        "optionType": "drop_down",
        "choices": [
          { "value": "250g", "description": "250g", "inStock": true, "visible": true },
          { "value": "500g", "description": "500g", "inStock": true, "visible": true }
        ]
      },
      {
        "name": "Ground for",
        "optionType": "drop_down",
        "choices": [
          { "value": "Stovetop", "description": "Stovetop", "inStock": true, "visible": true },
          { "value": "Filter", "description": "Filter", "inStock": true, "visible": true }
        ]
      }
    ]
  }
}'
```

**V1 Options structure:**
- `optionType`: `"drop_down"` for text choices, `"color"` for color swatches
- `choices[].description`: Display name shown to customers
- `choices[].value`: Internal value (use hex color code for `color` type, e.g. `"#000000"`)
- `choices[].inStock`: Whether this choice is in stock
- `choices[].visible`: Whether this choice is visible to customers

**Variants in V1 responses** are returned as an object with option name keys:
```json
"choices": {
  "Weight": "250g",
  "Ground for": "Stovetop"
}
```
This is different from V3 which uses an array structure.

---

## Key Differences from V3

| Feature | Catalog V1 | Catalog V3 |
|---|---|---|
| Create endpoint | `POST /stores/v1/products` | `POST /stores/v3/products` |
| Description | HTML string (`"<p>text</p>"`) | Rich text nodes object |
| Options field | `productOptions` | `options` |
| Option type field | `optionType` (`drop_down`, `color`) | `optionRenderType` (`TEXT_CHOICES`, `SWATCH_CHOICES`) |
| Choice visibility | `choices[].visible` | `choices[].isVisible` |
| Variants | Auto-generated from choices | Must be explicitly defined in `variantsInfo.variants` |
| Variant choices | Object: `{"Weight": "250g"}` | Array of `optionChoiceNames` |
| Price field | `priceData.price` (number) | `price.actualPrice.amount` (string) |

---

## Important Notes

- For `V1_CATALOG`, use `/stores/v1/` product write endpoints. Do not send Catalog V3 product requests to V1 stores. If a product request returns HTTP 428, verify the catalog version before retrying.
- `productType` only supports `"physical"` via the API.
- To add media to a product, use the separate **Add Product Media** endpoint after creation.
- To query products on a V1 site, see [Query Products (Catalog V1)](query-products-catalog-v1.md).

## References

- [V1 Create Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v1/catalog/create-product)
- [Catalog Versioning Overview](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-versioning/introduction)
