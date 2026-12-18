# Wix Data Read Examples

Return to [all method examples](WIX_DATA_USAGE.md). Follow
[best practices](WIX_DATA_BEST_PRACTICES.md) and use the
[Items reference](https://dev.wix.com/docs/api-reference/business-solutions/cms/data-items/introduction?apiView=SDK)
for the full contract. The examples assume Products has title, price, category,
status, country, and tags fields. Adapt keys to the actual schema.

## get: null handling, projection, referenced payloads, translation

Use `fields` to avoid downloading unused properties. Expanding references is
expensive: include them only when their payloads are needed. Here the caller
needs the supplier's name. `language` requires that language to be enabled in
Wix Multilingual. Omit it for the default language.

```typescript
import { items } from "@wix/data";

export async function getProduct(productId: string) {
  const product = await items.get("Products", productId, {
    fields: ["_id", "title", "price", "supplier"],
    includeReferences: [{ field: "supplier" }],
    language: "en",
  });
  if (!product) return { found: false as const };
  return { found: true as const, id: product._id, title: product.title,
    supplierName: product.supplier?.name };
}
```

A projected item is incomplete. Do not spread it into `update()` or `save()`:
those replace the stored item. Use `patch()` for a partial edit. Set
`consistentRead: true` only for a read that must reflect a recent write;
otherwise omit it. Wix app collection `appOptions` must come from that
collection's documentation, not arbitrary options for a custom collection.

## query: compound filters, sorting, projection, and offset pagination

The named builders produce request objects; they do not execute queries.
Group the status alternatives so the country restriction applies to both.
Use an additional `_id` sort to disambiguate equal titles.

```typescript
import { items, QueryBuilder, Filter, Sort } from "@wix/data";

export async function listProducts(offset = 0, category?: string) {
  const conditions = [
    Filter("country").eq("IL"),
    Filter.or(Filter("status").eq("active"), Filter("status").eq("pending")),
    Filter("price").gte(10),
    Filter("tags").hasSome(["featured", "sale"]),
  ];
  if (category) conditions.push(Filter("category").eq(category));
  const request = QueryBuilder()
    .withFilter(Filter.and(...conditions))
    .withSorting(Sort("title").asc(), Sort("_id").asc())
    .withPaging({ limit: 20, offset })
    .build();
  const page = await items.query("Products", {
    ...request, fields: ["_id", "title", "price", "category"],
  });
  return { products: page.items,
    nextOffset: page.pagingMetadata.hasNext ? offset + 20 : undefined };
}
```

Keep the filter, sorting, fields, and page size unchanged on subsequent pages.
Do not call `.find()` or `.next()` on a direct response. This example omits
reference expansion because it needs only the base item fields.

### Cursor pagination and bounded reference expansion

Use either `paging` or `cursorPaging`. Pass the returned cursor to the next
request; do not generate or decode it. Here the display needs the supplier
payload and the first ten related products. The multi-reference field does
not otherwise return an array of IDs.

```typescript
import { items } from "@wix/data";

export async function listWithReferences(cursor?: string) {
  const page = await items.query("Products", {
    filter: { status: { $eq: "active" } },
    sort: [{ fieldName: "_id", order: "ASC" }],
    fields: ["_id", "title", "supplier", "relatedProducts"],
    cursorPaging: { limit: 20, ...(cursor ? { cursor } : {}) },
  }, {
    includeReferences: [{ field: "supplier" }, { field: "relatedProducts", limit: 10 }],
  });
  return { products: page.items,
    nextCursor: page.pagingMetadata.hasNext ? page.pagingMetadata.cursors?.next : undefined };
}
```

For additional referenced items use
[queryReferencedItems](WIX_DATA_REFERENCE_EXAMPLES.md#queryreferenceditems-project-page-and-handle-unresolved-references).
A cursor can be absent or null; enable load-more only when a next cursor exists.

## search: fuzzy multi-term text with structured filtering

Search works on user-created collections, not Wix app collections or external
collections. Filter fields must exist in the collection schema. It is always
eventually consistent; it has no `consistentRead` option.

```typescript
import { items } from "@wix/data";

export async function searchProducts(text: string, offset = 0) {
  const result = await items.search("Products", {
    search: { expression: text, fuzzy: true, mode: "AND" },
    filter: { status: { $eq: "active" }, price: { $lte: 100 } },
    sort: [{ fieldName: "title", order: "ASC" }],
    fields: ["_id", "title", "price"],
    paging: { limit: 20, offset },
  }, { language: "en" });
  return { matches: result.items, hasMore: result.pagingMetadata.hasNext };
}
```

Use `mode: "OR"` when matching any term is intended; disable `fuzzy` for exact
term matching. Cursor paging is also available on the request. Search options
can include `includeReferences` when the result display needs related payloads.

## distinct and count: server-side values and totals

Distinct returns `values`, not `items`. Apply its filter before deduplication
and page unique values separately from the product list. Count returns a
number, not a result object. Neither operation needs referenced payloads.

```typescript
import { items } from "@wix/data";

export async function activeProductFacets(offset = 0) {
  const filter = { status: { $eq: "active" } };
  const distinct = await items.distinct<string>("Products", "category", {
    filter, paging: { limit: 50, offset }, language: "en",
  });
  const total = await items.count("Products", { filter });
  return { categories: distinct.values, total,
    nextOffset: distinct.pagingMetadata.hasNext ? offset + 50 : undefined };
}
```

Distinct also supports cursor paging; use the returned `pagingMetadata.cursors`
instead of offset paging when selected. Keep its filter unchanged between pages.
Counts and result pages are separate reads and can differ under concurrent writes.

## aggregate: ordered pipeline stages and computed results

Use the pipeline overload for custom CMS collections. Pipeline aggregation
is not supported for Wix app or external collections. Filter early, then group
and sort on the server. `Expressions.field()` identifies an input field;
`Expressions.numeric()` creates a literal number.

```typescript
import { items, PipelineBuilder, Stages, Expressions } from "@wix/data";

export async function categoryTotals(offset = 0) {
  const pipeline = PipelineBuilder().withStages([
    Stages.filter().eq("status", "active").ge("price", 0),
    Stages.group().by(Expressions.field("category"), "category")
      .count("productCount")
      .sum(Expressions.field("price"), "priceTotal")
      .avg(Expressions.field("price"), "averagePrice")
      .min(Expressions.field("price"), "lowestPrice")
      .max(Expressions.field("price"), "highestPrice"),
    Stages.sort().descending("priceTotal"),
  ]).withPaging({ limit: 20, offset }).build();
  const result = await items.aggregate("Products", pipeline);
  return { groups: result.results, paging: result.pagingMetadata };
}

export async function computedPrices() {
  const pipeline = PipelineBuilder().withStages([
    Stages.filter().eq("status", "active"),
    Stages.project().include("_id", "title").reshape(
      Expressions.multiply(Expressions.field("price"), Expressions.numeric(1.2)),
      "priceWithTax",
    ),
    Stages.sort().ascending("priceWithTax"),
  ]).withPaging({ limit: 20, offset: 0 }).build();
  return (await items.aggregate("Products", pipeline)).results;
}
```

Pagination applies to pipeline output, not raw input items. Preserve stages
while advancing the page. Other stage capabilities include array unwinding,
joins, and nested projections; consult their contracts before using them.
