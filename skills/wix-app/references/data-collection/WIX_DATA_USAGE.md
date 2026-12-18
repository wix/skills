# Wix Data Usage Examples

Every public method in [WIX_DATA.md](WIX_DATA.md) has a call example below.
Read [best practices](WIX_DATA_BEST_PRACTICES.md) before choosing queries and
[types](WIX_DATA_TYPES.md) for response shapes. Use collection IDs and field keys from the actual schema;
these examples assume Products, Suppliers, and Articles already exist.

Select the calls needed for the task; these are not a transaction. Confirm the scope of every site
mutation unless already authorized. Handle rejected promises at the calling UI
or job boundary; do not turn failures into successful empty results.

| Detailed examples | Methods |
| --- | --- |
| [Reads and analytics](WIX_DATA_READ_EXAMPLES.md) | `get`, `query`, `search`, `distinct`, `count`, `aggregate` |
| [Item and bulk writes](WIX_DATA_WRITE_EXAMPLES.md) | `insert`, `update`, `save`, `patch`, `remove`, `truncate`, `bulkInsert`, `bulkUpdate`, `bulkSave`, `bulkPatch`, `bulkRemove` |
| [References](WIX_DATA_REFERENCE_EXAMPLES.md) | `queryReferencedItems`, `countReferencedItems`, `isReferenced`, `insertReference`, `removeReference`, `replaceReferences` |
| [Background jobs](WIX_DATA_ASYNC_EXAMPLES.md) | `asyncPatchByFilter`, `asyncRemoveByFilter`, `getAsyncJobStatus` |
| [Drafts and publishing](WIX_DATA_PUBLISHING_EXAMPLES.md) | `createDataItemDraft`, `publishDataItemDraft`, `unpublishDataItem`, `bulkCreateDataItemDrafts`, `bulkPublishDataItemDrafts`, `bulkUnpublishDataItems` |

## Reads: projection, filters, search, distinct, count, aggregation

```typescript
import { items, PipelineBuilder, Stages, Expressions } from "@wix/data";

export async function readExamples(productId: string) {
  const product = await items.get("Products", productId, {
    fields: ["_id", "title", "price"],
  });
  if (!product) throw new Error("Product not found");

  const page = await items.query("Products", {
    filter: { status: { $eq: "active" }, price: { $gt: 10 } },
    fields: ["_id", "title", "price"],
    sort: [{ fieldName: "title", order: "ASC" }],
    paging: { limit: 20, offset: 0 },
  });
  // page.items and page.pagingMetadata; request subsequent pages explicitly.
  const matches = await items.search("Products", {
    search: { expression: "ceramic mug", fuzzy: true, mode: "AND" },
    filter: { status: { $eq: "active" } },
    fields: ["_id", "title"],
    paging: { limit: 20, offset: 0 },
  });
  const categories = await items.distinct<string>("Products", "category", {
    filter: { status: { $eq: "active" } },
    paging: { limit: 50, offset: 0 },
  });
  const count = await items.count("Products", {
    filter: { status: { $eq: "active" } },
  });
  const pipeline = PipelineBuilder().withStages([
    Stages.filter().eq("status", "active"),
    Stages.group().by(Expressions.field("category"), "category")
      .count("productCount").sum(Expressions.field("price"), "priceTotal"),
  ]).withPaging({ limit: 20, offset: 0 }).build();
  const totals = await items.aggregate("Products", pipeline);
  return { product, page, matches, categories: categories.values, count,
    totals: totals.results, totalsPaging: totals.pagingMetadata };
}
```

Search is eventually consistent; use it for text search, not read-after-write
verification. Aggregation uses the pipeline overload; the single-argument
builder remains [legacy](WIX_DATA_LEGACY.md).

## Item writes: creation, replacement, upsert, partial changes, deletion

```typescript
import { items } from "@wix/data";

export async function itemWriteExamples(existing: items.WixDataItem) {
  const created = await items.insert("Products", {
    title: "Ceramic mug", price: 29, status: "active",
  });
  const replaced = await items.update("Products", {
    ...existing, title: "Updated title",
  }); // Include _id and every field to retain; do not update a projected item.
  const saved = await items.save("Products", {
    _id: "stable-product-id", title: "Imported mug", price: 29,
  }); // Existing ID: replace; missing ID: insert. Omitting _id creates a new item.
  const patched = await items.patch("Products", created._id, [
    { fieldPath: "price", action: "SET_FIELD", value: 39 },
    { fieldPath: "stock", action: "INCREMENT_FIELD", value: 1 },
  ]);
  const removed = await items.remove("Products", created._id);
  return { created, replaced, saved, patched, removed };
}

// Destructive: only use for an explicitly confirmed full-collection cleanup.
export async function truncateExample(confirmedCollectionId: string) {
  await items.truncate(confirmedCollectionId); // Resolves without a result item.
}
```

## Bulk writes: inspect partial failures

Use at most 1000 items per insert/update/save/remove batch; bulk patch accepts
at most 100 IDs. Skip empty batches. These are independent operation examples.

```typescript
import { items } from "@wix/data";

export async function bulkWriteExamples(existing: items.WixDataItem[], ids: string[]) {
  const inserted = await items.bulkInsert("Products", [
    { title: "Mug", price: 20 }, { title: "Plate", price: 30 },
  ]);
  const updated = await items.bulkUpdate("Products", existing.map(item => ({
    ...item, status: "active",
  })));
  const saved = await items.bulkSave("Products", [
    { _id: "imported-mug", title: "Imported mug", price: 20 },
    { title: "New plate", price: 30 },
  ]);
  const patched = await items.bulkPatch("Products", ids, [
    { fieldPath: "status", action: "SET_FIELD", value: "archived" },
  ]);
  const removed = await items.bulkRemove("Products", ids);
  for (const result of [inserted, updated, saved, patched, removed]) {
    for (const error of result.errors) console.error(error.originalIndex, error.code);
  }
  return { inserted, updated, saved, patched, removed };
}
```

## References: read pages, count, test, add, remove, replace

Request full referenced items only when their payloads are needed. Multi-reference
IDs are not returned by default. Counting or testing references avoids expansion.

```typescript
import { items } from "@wix/data";

export async function referenceReadExamples(productId: string, relatedId: string) {
  const page = await items.queryReferencedItems("Products", productId, "relatedProducts", {
    fields: ["_id", "title"], paging: { limit: 10, offset: 0 },
  });
  for (const result of page.results) {
    if (result.item) console.log(result.item.title);
    else console.log(result.unresolvedReference?.referencedItemId);
  }
  const counts = await items.countReferencedItems("Products", [productId], "relatedProducts");
  const linked = await items.isReferenced("Products", "relatedProducts", productId, relatedId);
  return { page, counts: counts.results, linked };
}

export async function referenceWriteExamples(productId: string, relatedIds: string[]) {
  await items.insertReference("Products", "relatedProducts", productId, relatedIds);
  await items.removeReference("Products", "relatedProducts", productId, relatedIds);
  await items.replaceReferences("Products", "relatedProducts", productId, relatedIds);
  // All three resolve void. An empty replacement clears the field; confirm it.
}
```

## Async writes: start a job and inspect its status

A returned `jobId` means the job was accepted, not that every item was changed.
Use bounded polling as shown in [background jobs](WIX_DATA_ASYNC_EXAMPLES.md).
An empty filter targets the whole collection; never use one accidentally.

```typescript
import { items } from "@wix/data";

export async function asyncWriteExamples() {
  const patchJob = await items.asyncPatchByFilter("Products", {
    status: { $eq: "pending" },
  }, [{ fieldPath: "status", action: "SET_FIELD", value: "active" }]);
  const removeJob = await items.asyncRemoveByFilter("Products", {
    status: { $eq: "expired" },
  });
  const progress = await items.getAsyncJobStatus(patchJob.jobId);
  return { patchJobId: patchJob.jobId, removeJobId: removeJob.jobId,
    status: progress.status, changed: progress.successCount };
}
```

## Drafts and publishing

These independent helpers demonstrate all six operations. Edit drafts in
`Articles__drafts` before publishing. See [publishing examples](WIX_DATA_PUBLISHING_EXAMPLES.md)
for sequencing and per-item failures (`results[].itemMetadata.success`).

```typescript
import { items } from "@wix/data";

export const createDraft = (id: string) => items.createDataItemDraft("Articles", id);
export const publishDraft = (id: string) => items.publishDataItemDraft("Articles", id);
export const unpublish = (id: string) => items.unpublishDataItem("Articles", id, {
  copyToDraft: true,
});
export const createDrafts = (ids: string[]) => items.bulkCreateDataItemDrafts("Articles", ids, {
  returnEntity: true,
});
export const publishDrafts = (ids: string[]) => items.bulkPublishDataItemDrafts("Articles", ids, {
  returnEntity: true,
});
export const unpublishBatch = (ids: string[]) => items.bulkUnpublishDataItems("Articles", ids, {
  copyToDraft: true, returnEntity: true,
});
```

## Collection Schema Rules

Use the collection id, field keys and field types exactly as the schema defines them. Custom fields
live in the `[key: string]: any` part of `WixDataItem`.

## Date/Time Handling

- **Date (date-only)**: Store as a string in "YYYY-MM-DD" format (as returned by `<input type="date" />`).
- **DateTime (date + time)**: Store as a Date object. Accept the YYYY-MM-DDTHH:mm format returned by `<input type="datetime-local" />` and convert to a Date object using `new Date()`.
- **Time (time-only)**: Store as a string in HH:mm or HH:mm:ss 24-hour format (as returned by `<input type="time" />`).
- Use native JavaScript Date methods for parsing, formatting, and manipulating dates/times (e.g., `new Date()`, `toISOString()`, `toLocaleString()`, `toLocaleDateString()`).
- Always validate incoming date/time values and provide graceful fallback or explicit error handling when values are invalid.
