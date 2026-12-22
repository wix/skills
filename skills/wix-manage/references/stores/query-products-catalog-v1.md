---
name: "Query Products (Catalog V1)"
description: Finds products and checks prices on Catalog V1 sites. Covers catalog version lookup, filtering, sorting, and pagination.
---
# RECIPE: Business Recipe - Query Products (Catalog V1)

For a replacement, check [creation readiness](create-product-catalog-v1.md#replace-existing-products) before querying originals. If any replacement is blocked, skip the query and leave all originals intact.

If the target site's catalog version is uncertain or its context says V1, confirm it once with [Get Catalog Version](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-versioning/get-catalog-version) at `GET https://www.wixapis.com/stores/v3/provision/version`. Send this GET by itself, without preparing a V1 write or looking up product schemas. Wait for `catalogVersion` before choosing the recipe. For `V3_CATALOG`, use [Create Product V3](create-product-catalog-v3.md#replace-existing-products) for replacements, [Find Products](find-products-query-and-search-catalog-v3.md) for reads or [Update Product with Options](https://dev.wix.com/docs/api-reference/business-solutions/stores/skills/update-product-with-options-catalog-v3) for edits, including read-only rename previews, price and shipping weight. Read the weight unit from Get Product before converting the requested value. Continue here only for `V1_CATALOG`.

## STEP 1: Query Products

Use `POST https://www.wixapis.com/stores-reader/v1/products/query` to query products from a V1 store.

**Price by exact name.** For example, to check the price of a Travel Mug, send this body:

```json
{"query":{"filter":"{\"name\":{\"$eq\":\"Travel Mug\"}}"}}
```

Match `products[].name` exactly across all result pages. If none match, report that the product was not found. If several match, ask which product to use and include their IDs. For a single match, report `priceData.price` with `priceData.currency` and show `priceData.discountedPrice` if it differs.

**Basic query (all products):**

```bash
curl -X POST 'https://www.wixapis.com/stores-reader/v1/products/query' \
-H 'Content-Type: application/json' \
-H 'Authorization: <AUTH>' \
-d '{
  "query": {}
}'
```

---

## STEP 2: Filtering and Sorting

> **CRITICAL:** In V1, `filter` and `sort` are **JSON-encoded strings**, not objects — unlike V3 where they are plain objects.

**Query with filter and sort:**

```bash
curl -X POST 'https://www.wixapis.com/stores-reader/v1/products/query' \
-H 'Content-Type: application/json' \
-H 'Authorization: <AUTH>' \
-d '{
  "query": {
    "filter": "{\"visible\": true}",
    "sort": "[{\"fieldName\": \"name\", \"order\": \"ASC\"}]",
    "paging": {
      "limit": 50,
      "offset": 0
    }
  }
}'
```

**Query by product IDs:**

```bash
curl -X POST 'https://www.wixapis.com/stores-reader/v1/products/query' \
-H 'Content-Type: application/json' \
-H 'Authorization: <AUTH>' \
-d '{
  "query": {
    "filter": "{\"id\": {\"$in\": [\"product-id-1\", \"product-id-2\"]}}"
  }
}'
```

---

## Key Differences from V3

| Feature | Catalog V1 | Catalog V3 |
|---|---|---|
| Query endpoint | `POST /stores-reader/v1/products/query` | `POST /stores/v3/products/query` |
| Filter/sort | JSON-encoded strings | Plain objects |
| Additional fields | Not applicable | Enum values like `DESCRIPTION`, `URL` |

---

## Important Notes

- Use `/stores-reader/v1/products/query` for `V1_CATALOG`. A Catalog V3 product query on a V1 store returns `428 Precondition Required`.
- To create products on a V1 site, see [Create Product (Catalog V1)](create-product-catalog-v1.md).

## References

- [V1 Query Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v1/catalog/query-products)
- [Catalog Versioning Overview](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-versioning/introduction)
