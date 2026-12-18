# Wix Data SDK Reference

## Installation

`@wix/data` must be a dependency before use: `npm install @wix/data`.

`Cannot find module '@wix/data'` means it is not installed. Install it — never mock it.

## Related References

Before implementing, read [WIX_DATA_USAGE.md](WIX_DATA_USAGE.md) for
examples, schemas, and dates. Read
[WIX_DATA_TYPES.md](WIX_DATA_TYPES.md) for request and response shapes.

## SDK Methods & Interfaces

Use the public `items` API from `@wix/data` for new code. Queries take a request
object and execute immediately; pass `{}` even for an unfiltered query. The
single-argument query builder is a supported legacy API (see below).

Items are flat objects (`item.title`, `item._id`), not REST `DataItem` envelopes
(`item.data.title`). CRUD method names remain `get`, `insert`, `update`, etc.
See the [Items reference](https://dev.wix.com/docs/api-reference/business-solutions/cms/data-items/introduction?apiView=SDK)
for the full public API and [WIX_DATA_TYPES.md](WIX_DATA_TYPES.md) for request,
response, options, item, and bulk-result types.

In the signatures below, `Item` extends `Record<string, any>`; `update` and
`bulkUpdate` require `Item` to include `_id: string`. `WithId` means
`{ _id: string }`; `Result` is the aggregation result object type, and `Value`
is the distinct field value type. Method availability depends on the installed
SDK version; the linked reference describes the current public API.

| Method Call | TypeScript Signature | Description |
| --- | --- | --- |
| `items.get()` | `(collectionId: string, itemId: string, options?: WixDataGetOptions) => Promise<(Item & WixDataItem) \| null>` | Get a flat item by ID |
| `items.query()` | `(collectionId: string, request: WixDataQueryRequest, options?: WixDataQueryOptions) => Promise<WixDataQueryResponse<Item & WixDataItem>>` | Execute a query; read `items` and `pagingMetadata` |
| `items.insert()` | `(collectionId: string, item: Item, options?: WixDataInsertOptions) => Promise<Item & WixDataItem>` | Insert an item |
| `items.update()` | `(collectionId: string, item: Item, options?: WixDataUpdateOptions) => Promise<Item & WixDataItem>` | Replace an item; include `_id` and all fields to retain |
| `items.save()` | `(collectionId: string, item: Item, options?: WixDataSaveOptions) => Promise<Item & WixDataItem>` | Insert or update based on `_id` |
| `items.patch()` | `(collectionId: string, itemId: string, modifications: FieldModification[], options?: WixDataPatchOptions) => Promise<Item & WixDataItem>` | Change only the specified fields |
| `items.remove()` | `(collectionId: string, itemId: string, options?: WixDataRemoveOptions) => Promise<(Item & WixDataItem) \| null>` | Remove an item |
| `items.bulkInsert()` | `(collectionId: string, items: Item[], options?: WixDataBulkInsertOptions) => Promise<WixDataBulkResult>` | Insert up to 1000 items |
| `items.bulkUpdate()` | `(collectionId: string, items: Item[], options?: WixDataBulkUpdateOptions) => Promise<WixDataBulkResult>` | Replace up to 1000 items |
| `items.bulkSave()` | `(collectionId: string, items: Item[], options?: WixDataBulkSaveOptions) => Promise<WixDataBulkResult>` | Insert or update up to 1000 items |
| `items.bulkRemove()` | `(collectionId: string, itemIds: string[], options?: WixDataBulkRemoveOptions) => Promise<WixDataBulkResult>` | Remove up to 1000 items |
| `items.distinct()` | `(collectionId: string, fieldName: string, options?: WixDataDistinctOptions) => Promise<WixDataDistinctResponse<Value>>` | Read distinct values from `values` |
| `items.count()` | `(collectionId: string, options?: WixDataCountOptions) => Promise<number>` | Count matching items using `options.filter` |
| `items.queryReferencedItems()` | `(collectionId: string, referringItem: WixDataItem \| string \| (WixDataItem \| string)[], field: string, options?: WixDataQueryReferencedItemsOptions) => Promise<WixDataQueryReferencedItemsResponse<Item & WixDataItem>>` | Read `results[].item` or `results[].unresolvedReference` and `pagingMetadata` |
| `items.truncate()` | `(collectionId: string) => Promise<void>` | Remove every item in the collection |
| `items.bulkPatch()` | `(collectionId: string, itemIds: string[], modifications: FieldModification[], options?: WixDataBulkPatchOptions) => Promise<WixDataBulkResult>` | Partially update up to 100 items |
| `items.asyncPatchByFilter()` | `(collectionId: string, filter: WixDataFilterInput, modifications: FieldModification[], options?: WixDataAsyncPatchByFilterOptions) => Promise<WixDataAsyncPatchByFilterResponse>` | Start a background patch job; read `jobId` |
| `items.asyncRemoveByFilter()` | `(collectionId: string, filter: WixDataFilterInput, options?: WixDataAsyncRemoveByFilterOptions) => Promise<WixDataAsyncRemoveByFilterResponse>` | Start a background removal job; read `jobId` |
| `items.getAsyncJobStatus()` | `(jobId: string) => Promise<WixDataAsyncJobStatus>` | Poll a background job; read `status` and `successCount` |
| `items.search()` | `(collectionId: string, request: WixDataSearchRequest, options?: WixDataSearchOptions) => Promise<WixDataSearchResponse<Item & WixDataItem>>` | Execute a search request; read `items` and `pagingMetadata` |
| `items.aggregate()` | `(collectionId: string, pipeline: AggregationPipeline, options?: WixDataAggregateOptions) => Promise<WixDataAggregateResponse<Result>>` | Execute a pipeline; read `results` and `pagingMetadata` |
| `items.countReferencedItems()` | `(collectionId: string, referringItem: string \| string[], field: string, options?: WixDataCountReferencedItemsOptions) => Promise<WixDataCountReferencedItemsResponse>` | Read `results[].referringItemId` and `totalCount`, including unresolved references |
| `items.isReferenced()` | `(collectionId: string, field: string, referringItem: WithId \| string, referencedItem: WithId \| string, options?: WixDataIsReferencedOptions) => Promise<boolean>` | Check whether a reference exists |
| `items.insertReference()` | `(collectionId: string, field: string, referringItem: WithId \| string, referencedItem: WithId \| string \| WithId[] \| string[], options?: WixDataOptions) => Promise<void>` | Add one or more references; internally uses the bulk REST endpoint |
| `items.removeReference()` | `(collectionId: string, field: string, referringItem: WithId \| string, referencedItem: WithId \| string \| WithId[] \| string[], options?: WixDataOptions) => Promise<void>` | Remove one or more references; internally uses the bulk REST endpoint |
| `items.replaceReferences()` | `(collectionId: string, field: string, referringItem: WithId \| string, referencedItem: WithId \| string \| WithId[] \| string[], options?: WixDataOptions) => Promise<void>` | Replace references in a field; an empty array clears them |
| `items.createDataItemDraft()` | `(collectionId: string, itemId: string) => Promise<WixDataItem>` | Create a draft copy of a published item |
| `items.publishDataItemDraft()` | `(collectionId: string, itemId: string) => Promise<WixDataItem>` | Publish a draft item |
| `items.unpublishDataItem()` | `(collectionId: string, itemId: string, options?: WixDataUnpublishDataItemOptions) => Promise<WixDataItem \| undefined>` | Unpublish an item; `copyToDraft` controls draft creation |
| `items.bulkCreateDataItemDrafts()` | `(collectionId: string, itemIds: string[], options?: WixDataBulkCreateDataItemDraftsOptions) => Promise<WixDataBulkDraftResult>` | Create draft copies of published items |
| `items.bulkPublishDataItemDrafts()` | `(collectionId: string, itemIds: string[], options?: WixDataBulkPublishDataItemDraftsOptions) => Promise<WixDataBulkDraftResult>` | Publish multiple draft items |
| `items.bulkUnpublishDataItems()` | `(collectionId: string, itemIds: string[], options?: WixDataBulkUnpublishDataItemsOptions) => Promise<WixDataBulkDraftResult>` | Unpublish multiple items |

## Best Practices

Read [WIX_DATA_BEST_PRACTICES.md](WIX_DATA_BEST_PRACTICES.md) before implementing queries.

## Permissions

| Operation | Required Scope |
| --- | --- |
| `get`, `query`, `distinct`, `count`, `queryReferencedItems`, `getAsyncJobStatus`, `search`, `aggregate`, `countReferencedItems`, `isReferenced` | `SCOPE.DC-DATA.READ` |
| `insert`, `update`, `save`, `patch`, `remove`, `bulkInsert`, `bulkUpdate`, `bulkSave`, `bulkRemove`, `truncate`, `bulkPatch`, `asyncPatchByFilter`, `asyncRemoveByFilter`, `insertReference`, `removeReference`, `replaceReferences`, `createDataItemDraft`, `publishDataItemDraft`, `unpublishDataItem`, `bulkCreateDataItemDrafts`, `bulkPublishDataItemDrafts`, `bulkUnpublishDataItems` | `SCOPE.DC-DATA.WRITE` |

### Elevating permissions (backend only)

In backend code (service plugins, events, backend APIs), wrap the `items` method with `auth.elevate` from `@wix/essentials` to run with elevated permissions:

```typescript
import { items } from '@wix/data';
import { auth } from '@wix/essentials';
const elevatedQuery = auth.elevate(items.query);
const configResult = await elevatedQuery('MyCollection', { paging: { limit: 20, offset: 0 } });
```

## Legacy API Reference (supported)

Existing chained queries are supported legacy code, not broken code. Prefer
request objects for new code. Read [WIX_DATA_LEGACY.md](WIX_DATA_LEGACY.md) when
maintaining legacy code; it includes migration mappings and legacy-only
`AggregateDataItems` aggregation.
