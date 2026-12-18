# Wix Data Legacy API Reference

Read [WIX_DATA.md](WIX_DATA.md) for the preferred public SDK methods and
[WIX_DATA_USAGE.md](WIX_DATA_USAGE.md) for current examples.
[WIX_DATA_TYPES.md](WIX_DATA_TYPES.md#legacy-types-supported) describes legacy result types.

## Legacy API Reference (supported)

Existing code such as `items.query("Products").eq("status", "active").find()`
is valid, supported **legacy** code. Do not report it as broken merely because
it uses the older API, or rewrite working code solely for that reason. Prefer
the [request-object API](WIX_DATA.md) for new code.

| Legacy pattern | Preferred API for new code |
| --- | --- |
| `items.query(id).eq("status", "active").find()` | `items.query(id, { filter: { status: { $eq: "active" } } })` |
| `.ascending("name").limit(20).skip(10).fields("name")` | Request `sort`, `paging: { limit: 20, offset: 10 }`, and `fields: ["name"]` |
| `.find({ returnTotalCount: true })` with `WixDataResult.totalCount` / `.next()` | Third-argument `returnTotalCount` with `pagingMetadata.total` / explicit page requests |
| `items.query(id).eq("status", "active").distinct("category")` | `items.distinct(id, "category", { filter: { status: { $eq: "active" } } })`; read `values` |
| `.include("supplier", "relatedProducts", 10)` | Third-argument `includeReferences: [{ field: "supplier" }, { field: "relatedProducts", limit: 10 }]` |
| `items.queryReferenced(id, itemId, field, { skip: 10, limit: 10 })` | `items.queryReferencedItems(id, itemId, field, { paging: { offset: 10, limit: 10 } })` |
| `items.filter().eq(...)` | Named `Filter` export used with `QueryBuilder().withFilter(...).build()` |

`AggregateDataItems` is available only through the supported legacy
`items.aggregate(collectionId)` builder. The preferred
`items.aggregate(collectionId, pipeline, options)` maps to
`AggregatePipelineDataItems`.

Legacy `items.filter()`/query `.or()` combine existing conditions. Starting
with an empty query/filter creates an empty branch (`{} OR x` matches all
items). Seed the first condition before `.or()`, and group alternatives with
`.and()` to preserve conditions that must apply to every branch.

