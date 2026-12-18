# Wix Data Best Practices

See [WIX_DATA.md](WIX_DATA.md) for SDK methods and permissions, and
[WIX_DATA_USAGE.md](WIX_DATA_USAGE.md) for worked examples.

- Put all filters in the query request before executing. Downloading a collection and filtering it in memory is an anti-pattern.
- Put `fields` in the request to exclude large properties the code does not use.
- Use `items.distinct(collectionId, field, { filter, paging })` for unique values and paginate `values` when needed.
- `includeReferences` is expensive; use it only when code needs referenced item payloads. Multi-reference IDs are not returned by default; request full items via `includeReferences` in query options (third argument), using `{ field, limit? }` entries (multi-reference limit: up to `1000`). For further pages, use `queryReferencedItems()` and read `results`, not `items`. Keep paging order consistent and avoid duplicates when combining inline and separately paged references.
- Use offset `paging` or `cursorPaging`, never both. Keep filters and sorting unchanged between pages; use `pagingMetadata.hasNext` and the next cursor when cursor paging is selected. Responses have no `.next()` method.
- Set `consistentRead: true` in read options only when a read must reflect a recent write; otherwise, avoid it.

