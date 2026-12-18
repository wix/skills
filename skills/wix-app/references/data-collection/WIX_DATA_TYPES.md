# Wix Data SDK Type Definitions

See [methods](WIX_DATA.md), [examples](WIX_DATA_USAGE.md), and
[legacy patterns](WIX_DATA_LEGACY.md). Core public shapes; infer types
when SDK exports vary. The
[Items reference](https://dev.wix.com/docs/api-reference/business-solutions/cms/data-items/introduction?apiView=SDK)
has the full contract.

## Items and Query Requests

Items are flat. `get` and `remove` can return `null`.

```ts
interface WixDataItem {
  _id: string; // Item ID.
  readonly _createdDate?: Date; // Wix-set creation timestamp.
  readonly _updatedDate?: Date; // Wix-set update timestamp.
  _owner?: string; // Creator ID.
  [key: string]: any; // Custom collection fields.
}

interface WixDataQueryRequest {
  filter?: Record<string, any>; // Item selection filter.
  sort?: { // Ordered sort fields.
    fieldName: string; // Field key to sort by.
    order: "ASC" | "DESC"; // Ascending or descending order.
  }[];
  fields?: string[]; // Field keys to return.
  paging?: { // Offset-based page settings.
    limit: number; // Maximum page size.
    offset?: number; // Items to skip.
  };
  cursorPaging?: { // Cursor-based page settings.
    limit?: number; // Maximum page size.
    cursor?: string; // Requested page token.
  };
}
```

Use one paging mode. Build requests directly or with `QueryBuilder`, `Filter`,
and `Sort` from `@wix/data`, then `.build()`.

## Query, Distinct, and Reference Responses

Read `pagingMetadata` and request the next page explicitly.

```ts
interface PagingMetadata {
  count?: number | null; // Items in this page.
  offset?: number | null; // Items to skip.
  total?: number | null; // Matching total with offset paging and returnTotalCount, unless tooManyToCount.
  tooManyToCount?: boolean | null; // Whether total could not be calculated.
  cursors?: { // Page navigation tokens.
    next?: string | null; // Token for the next page.
    prev?: string | null; // Token for the previous page.
  };
  hasNext?: boolean | null; // Whether more results exist.
}

// Returned by items.query(collectionId, request, options).
interface WixDataQueryResponse<Item = WixDataItem> {
  items: Item[]; // Items in this page.
  pagingMetadata: PagingMetadata; // Page metadata.
}

// Returned by items.distinct(collectionId, fieldName, options).
interface WixDataDistinctResponse<Value = any> {
  values: Value[]; // Distinct values in this page.
  pagingMetadata: PagingMetadata; // Page metadata.
}

// Returned by items.queryReferencedItems(collectionId, referringItem, field, options).
interface WixDataQueryReferencedItemsResponse<Item = WixDataItem> {
  results: ReferencedResult<Item>[]; // References in this page.
  pagingMetadata: PagingMetadata; // Page metadata.
}

interface ReferencedResult<Item = WixDataItem> {
  referringItemId: string; // Referring item ID.
  item?: Item; // Resolved referenced item.
  unresolvedReference?: { // Unresolved reference details.
    referencedItemId: string; // Unresolved item ID.
    unauthorized: boolean; // Whether access to the item is denied.
  };
}
```

## Read Options

Query requests are argument two; query options are argument three.

```ts
interface WixDataQueryOptions {
  includeReferences?: { // Fields to expand into full items.
    field: string; // Reference field key.
    limit?: number; // Multi-reference expansion limit, up to 1000.
  }[];
  language?: string; // BCP 47 translation language.
  consistentRead?: boolean; // Read primary DB after writes.
  suppressHooks?: boolean; // Skip hooks (backend only).
  showDrafts?: boolean; // Include draft items.
  appOptions?: Record<string, any>; // Wix app collection options.
  returnTotalCount?: boolean; // Include matching total.
}

interface WixDataGetOptions {
  fields?: string[]; // Field keys to return.
  includeReferences?: { // Fields to expand into full items.
    field: string; // Reference field key.
    limit?: number; // Multi-reference expansion limit, up to 1000.
  }[];
  language?: string; // BCP 47 translation language.
  consistentRead?: boolean; // Read primary DB after writes.
  suppressHooks?: boolean; // Skip hooks (backend only).
  showDrafts?: boolean; // Include draft items.
  appOptions?: Record<string, any>; // Wix app collection options.
}

interface WixDataCountOptions {
  filter?: Record<string, any>; // Item selection filter.
  language?: string; // BCP 47 translation language.
  consistentRead?: boolean; // Read primary DB after writes.
  suppressHooks?: boolean; // Skip hooks (backend only).
  appOptions?: Record<string, any>; // Wix app collection options.
}

interface WixDataDistinctOptions {
  filter?: Record<string, any>; // Item selection filter.
  language?: string; // BCP 47 translation language.
  consistentRead?: boolean; // Read primary DB after writes.
  suppressHooks?: boolean; // Skip hooks (backend only).
  appOptions?: Record<string, any>; // Wix app collection options.
  returnTotalCount?: boolean; // Include matching total.
  paging?: { // Offset-based page settings.
    limit?: number; // Maximum page size.
    offset?: number; // Items to skip.
  };
  cursorPaging?: { // Cursor-based page settings.
    limit?: number; // Maximum page size.
    cursor?: string; // Requested page token.
  };
}

interface WixDataQueryReferencedItemsOptions {
  language?: string; // BCP 47 translation language.
  consistentRead?: boolean; // Read primary DB after writes.
  showDrafts?: boolean; // Include draft items.
  appOptions?: Record<string, any>; // Wix app collection options.
  returnTotalCount?: boolean; // Include matching total.
  fields?: string[]; // Field keys to return.
  paging?: { // Offset-based page settings.
    limit?: number; // Maximum page size.
    offset?: number; // Items to skip.
  };
  cursorPaging?: { // Cursor-based page settings.
    limit?: number; // Maximum page size.
    cursor?: string; // Requested page token.
  };
}
```

## Writes and Field Modifications

Updates replace items; retain all fields. Direct patches need no `.run()`.
Confirm mutations unless authorized.

```ts
type FieldModification =
  | { fieldPath: string; action: "SET_FIELD"; value: any }
  | { fieldPath: string; action: "REMOVE_FIELD" }
  | { fieldPath: string; action: "INCREMENT_FIELD"; value: any }
  | { fieldPath: string; action: "APPEND_TO_ARRAY"; value: any }
  | { fieldPath: string; action: "REMOVE_FROM_ARRAY"; value: any };

interface WixDataInsertOptions {
  suppressHooks?: boolean; // Skip hooks (backend only).
  saveReferences?: boolean; // Save item references.
}
interface WixDataSaveOptions {
  suppressHooks?: boolean; // Skip hooks (backend only).
  saveReferences?: boolean; // Save item references.
}
interface WixDataBulkInsertOptions {
  suppressHooks?: boolean; // Skip hooks (backend only).
  saveReferences?: boolean; // Save item references.
}
interface WixDataBulkSaveOptions {
  suppressHooks?: boolean; // Skip hooks (backend only).
  saveReferences?: boolean; // Save item references.
}

// Conditions accept plain filters or legacy WixDataFilter.
interface WixDataUpdateOptions {
  suppressHooks?: boolean; // Skip hooks (backend only).
  saveReferences?: boolean; // Save item references.
  condition?: Record<string, any> | WixDataFilter; // Only change matching items.
}
interface WixDataBulkUpdateOptions {
  suppressHooks?: boolean; // Skip hooks (backend only).
  saveReferences?: boolean; // Save item references.
  condition?: Record<string, any> | WixDataFilter; // Only change matching items.
}
interface WixDataRemoveOptions {
  suppressHooks?: boolean; // Skip hooks (backend only).
  condition?: Record<string, any> | WixDataFilter; // Only change matching items.
}
interface WixDataBulkRemoveOptions {
  suppressHooks?: boolean; // Skip hooks (backend only).
  condition?: Record<string, any> | WixDataFilter; // Only change matching items.
}
interface WixDataPatchOptions {
  suppressHooks?: boolean; // Skip hooks (backend only).
  condition?: Record<string, any> | WixDataFilter; // Only change matching items.
}
interface WixDataBulkPatchOptions {
  suppressHooks?: boolean; // Skip hooks (backend only).
  condition?: Record<string, any> | WixDataFilter; // Only change matching items.
}
```

### Bulk Results

Check `errors` for partial failures. Draft bulk results differ.

```ts
interface WixDataBulkResult {
  inserted: number; // Successful insertion count.
  updated: number; // Successful update count.
  removed: number; // Successful removal count.
  skipped: number; // Unprocessed item count.
  errors: WixDataBulkError[]; // Per-item failures despite call success.
  insertedItemIds: string[]; // Successfully inserted IDs.
  updatedItemIds: string[]; // Successfully updated IDs.
  removedItemIds: string[]; // Successfully removed IDs.
}

interface WixDataBulkError extends Error {
  code: string; // Failure code.
  originalIndex: number; // Zero-based request index.
  item: WixDataItem | string; // Failed item or bulk-removal ID.
}
```

## Legacy Types (supported)

Supported legacy query results; see [legacy patterns](WIX_DATA_LEGACY.md).

```ts
// Returned by legacy query().find() and queryReferenced().
interface WixDataResult<Item = WixDataItem> {
  readonly items: Item[]; // Items in this page.
  readonly totalCount: number | undefined; // Matching total when returnTotalCount is true.
  readonly totalPages: number | undefined; // Total pages when returnTotalCount is true.
  readonly pageSize: number | undefined; // Page size, when available.
  readonly currentPage: number | undefined; // Page index, when available.
  readonly length: number; // Number of items in this page.
  hasNext(): boolean; // Whether a next page exists.
  hasPrev(): boolean; // Whether a previous page exists.
  next(): Promise<WixDataResult<Item>>; // Fetch the next page.
  prev(): Promise<WixDataResult<Item>>; // Fetch the previous page.
}
```

Do not mix legacy and direct response shapes.
