# Wix Data Item and Bulk Write Examples

Return to [all method examples](WIX_DATA_USAGE.md). See the
[Items reference](https://dev.wix.com/docs/api-reference/business-solutions/cms/data-items/introduction?apiView=SDK)
for the full contract and [permissions](WIX_DATA.md#permissions) for scopes.
Confirm the intended collection, items, and changes unless already authorized.
Each function is a separate example, not a sequence to run on a live site.
These examples assume Products has title, price, status, stock, tags, supplier,
relatedProducts, and temporaryNote fields with appropriate types.

## insert: generated IDs, explicit IDs, and saving references

Omit `_id` to let Wix generate one; an explicit ID must not be null or empty,
and insertion fails if it already exists. `saveReferences` persists references
supplied with the item. The referenced items must already exist.

```typescript
import { items } from "@wix/data";

export async function insertProduct(supplierId: string, relatedIds: string[]) {
  const created = await items.insert("Products", {
    title: "Ceramic mug", price: 29, status: "active", stock: 10,
    tags: ["ceramic"], supplier: supplierId, relatedProducts: relatedIds,
  }, { saveReferences: true });
  return { id: created._id, createdAt: created._createdDate, item: created };
}

export async function insertWithStableId(importId: string) {
  return items.insert("Products", { _id: importId, title: "Imported mug", price: 29 });
}
```

Items may contain nested objects and arrays when permitted by the schema.
Maximum item size is 500 KB. `suppressHooks: true` is available only in site
backend code and skips hooks; use it only when skipping those hooks is intended.
Normal writes should leave hooks enabled.

## update: retain complete data and guard the replacement

`update` requires `_id` inside the item object; there is no separate ID argument.
It replaces the item. Fetch the complete item first, or use `patch` when changing
only selected fields. A condition can guard against stale data.

```typescript
import { items } from "@wix/data";

export async function replaceTitle(productId: string, title: string) {
  const existing = await items.get("Products", productId); // No projection.
  if (!existing) throw new Error("Product not found");
  if (!existing._updatedDate) throw new Error("Cannot guard an item without its version timestamp");
  return items.update("Products", { ...existing, title }, {
    condition: { _updatedDate: { $eq: existing._updatedDate } },
  });
}
```

If the guard fails, re-read and resolve the conflict; do not silently retry a
replacement based on the stale snapshot. A read-then-write without a guard can
lose another writer's changes. A plain `get()` does not return multi-reference
IDs, so it is not a complete relationship snapshot. Leave `saveReferences`
unset for this title-only edit. Enable it only when deliberately supplying the
intended references, or use the dedicated reference methods to change them.

## save: deliberate replacement upserts

With an existing `_id`, `save` replaces the item; with a missing ID it inserts.
Omitting `_id` creates a new item. Do not treat it as a merge operation. The
caller must supply the complete desired payload, including references to retain.

```typescript
import { items } from "@wix/data";

export async function saveImportedProduct(importId: string, title: string, price: number) {
  const saved = await items.save("Products", {
    _id: importId, title, price, status: "active",
  });
  return { id: saved._id, updatedAt: saved._updatedDate };
}
```

A stable ID makes repeated imports address the same item. Use `saveReferences`
when the full payload includes references that should be persisted.

## patch: field paths, atomic increments, arrays, removal, and guards

The direct overload takes `FieldModification[]` and executes without `.run()`.
Unmentioned fields remain unchanged. Dotted paths address nested fields. Patch
is for user-created collections, not Wix app collections.

```typescript
import { items } from "@wix/data";

export async function patchProduct(productId: string) {
  return items.patch("Products", productId, [
    { fieldPath: "price", action: "SET_FIELD", value: 39 },
    { fieldPath: "stock", action: "INCREMENT_FIELD", value: -1 },
    { fieldPath: "tags", action: "APPEND_TO_ARRAY", value: "sale" },
    { fieldPath: "tags", action: "REMOVE_FROM_ARRAY", value: "old" },
    { fieldPath: "temporaryNote", action: "REMOVE_FIELD" },
  ], { condition: { stock: { $gt: 0 } } });
}
```

Use increments for numeric deltas instead of fetching, adding in memory, and
replacing the item. The guard above requires positive stock before decrementing.
The SDK uses `{ fieldPath, action, value }`; do not copy REST-only nested
`setFieldOptions`/`incrementFieldOptions` envelopes into these modifications.

## remove: guarded deletion and missing results

```typescript
import { items } from "@wix/data";

export async function removeArchivedProduct(productId: string) {
  const removed = await items.remove("Products", productId, {
    condition: { status: { $eq: "archived" } },
  });
  return removed ? { removed: true, id: removed._id } : { removed: false };
}
```

A rejected promise is an error, not a missing item. Removing an item also clears
references to it. Do not call `removeReference` when you intend to delete an item:
that method changes only the relationship.

## bulkInsert, bulkUpdate, bulkSave, bulkPatch, bulkRemove

Insert/update/save/remove accept at most 1000 items per call; bulk patch accepts
at most 100 IDs. Check each `WixDataBulkResult.errors`, even when the promise
resolves. A successful item must not be retried just because a sibling failed.

```typescript
import { items } from "@wix/data";

function checkBatch(length: number, maximum: number) {
  if (length < 1 || length > maximum) throw new Error(`Use 1-${maximum} items`);
}

export async function bulkInsertProducts(supplierId: string) {
  const input = [
    { _id: "import-mug", title: "Mug", price: 20, supplier: supplierId },
    { _id: "import-plate", title: "Plate", price: 30, supplier: supplierId },
  ];
  const result = await items.bulkInsert("Products", input, { saveReferences: true });
  return { insertedIds: result.insertedItemIds,
    failures: result.errors.map(error => ({ input: input[error.originalIndex], code: error.code })) };
}

export async function bulkReplaceProducts(completeItems: items.WixDataItem[]) {
  checkBatch(completeItems.length, 1000);
  return items.bulkUpdate("Products", completeItems.map(item => ({
    ...item, status: "active",
  })), { condition: { status: { $ne: "locked" } } });
}

export async function bulkUpsertProducts() {
  return items.bulkSave("Products", [
    { _id: "import-mug", title: "Mug", price: 25, status: "active" },
    { title: "New plate", price: 35, status: "active" },
  ]);
}

export async function bulkChangePrices(ids: string[], price: number) {
  checkBatch(ids.length, 100);
  return items.bulkPatch("Products", ids, [
    { fieldPath: "price", action: "SET_FIELD", value: price },
  ], { condition: { status: { $ne: "locked" } } });
}

export async function bulkDeleteArchived(ids: string[]) {
  checkBatch(ids.length, 1000);
  return items.bulkRemove("Products", ids, {
    condition: { status: { $eq: "archived" } },
  });
}

export function summarizeBulk(result: items.WixDataBulkResult) {
  return { inserted: result.inserted, updated: result.updated,
    removed: result.removed, skipped: result.skipped,
    failures: result.errors.map(error => ({ index: error.originalIndex,
      code: error.code, message: error.message, item: error.item })) };
}
```

Use `summarizeBulk` on every returned bulk result. `bulkUpdate` and existing-ID
`bulkSave` replace full items, just like their single-item counterparts.
For larger inputs, split into bounded batches and retain each batch's starting
offset when translating `originalIndex` back to the full input list. Bulk calls
are not all-or-nothing transactions. Rejected calls still require explicit error
handling; do not assume there were no writes and retry blindly.

## truncate: explicit full-collection deletion

Use `truncate` only when removing every item is intended and confirmed. It takes
no filter and no options. For targeted removal use `bulkRemove` or
`asyncRemoveByFilter`. It requires the site owner or elevated backend permissions.

```typescript
import { items } from "@wix/data";

export async function clearConfirmedScratchCollection(collectionId: string) {
  await items.truncate(collectionId);
  return { clearedCollection: collectionId }; // No removed-item payload is returned.
}
```

For an immediate verification read after an authorized write, use
`items.count(collectionId, { consistentRead: true })` or the corresponding read
options. Otherwise avoid consistent reads.
