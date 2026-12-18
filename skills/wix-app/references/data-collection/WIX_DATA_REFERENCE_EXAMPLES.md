# Wix Data Reference Examples

Return to [all method examples](WIX_DATA_USAGE.md). See the
[Items reference](https://dev.wix.com/docs/api-reference/business-solutions/cms/data-items/introduction?apiView=SDK)
for contracts and [best practices](WIX_DATA_BEST_PRACTICES.md) for expansion costs.
Products.relatedProducts is assumed to be a multi-reference to Products;
Products.supplier is a reference to Suppliers. Referenced items must already exist.
Confirm relationship mutations unless already authorized.

## queryReferencedItems: project, page, and handle unresolved references

Use this method for a single reference or multi-reference field. It accepts a
referring item, an ID, or an array of referring items/IDs. The result uses
`results[].referringItemId` and either `item` or `unresolvedReference`, not an
`items` array. The latter can identify missing, draft, or unauthorized references.

```typescript
import { items } from "@wix/data";

export async function relatedProducts(productId: string, offset = 0) {
  const page = await items.queryReferencedItems("Products", productId, "relatedProducts", {
    fields: ["_id", "title", "price"],
    paging: { limit: 10, offset },
  });
  return { resolved: page.results.flatMap(result => result.item ? [result.item] : []),
    unresolved: page.results.flatMap(result => result.unresolvedReference
      ? [{ parentId: result.referringItemId, ...result.unresolvedReference }] : []),
    nextOffset: page.pagingMetadata.hasNext ? offset + 10 : undefined };
}

export async function referencedSuppliers(productIds: string[], cursor?: string) {
  const page = await items.queryReferencedItems("Products", productIds, "supplier", {
    fields: ["_id", "name"],
    cursorPaging: { limit: 20, ...(cursor ? { cursor } : {}) },
  });
  return { references: page.results,
    nextCursor: page.pagingMetadata.cursors?.next };
}
```

Use either offset or cursor paging; retain the referring items, field, and sort
order on later requests. Reference ordering is by when references were added.
Advance by the requested page size, not the number of resolved items, because
unresolved references also occupy result positions. An unresolved result does
not justify elevation to bypass collection permissions.

### Combining inline references with separately paged results

`includeReferences` on `get`/`query`/`search` is expensive: use it only when full
payloads are needed. Multi-reference IDs are not returned by default. When
switching from an inline batch to separate pages, start separate pagination
from its first page, retain its own page state, and deduplicate by item ID.
Do not assume an inline limit can always be reused as a safe skip offset.

```typescript
import { items } from "@wix/data";

export async function appendRelatedPage(productId: string,
  alreadyShown: Set<string>, offset: number) {
  const page = await items.queryReferencedItems("Products", productId, "relatedProducts", {
    fields: ["_id", "title"], paging: { limit: 10, offset },
  });
  const added: items.WixDataItem[] = [];
  for (const reference of page.results) {
    const item = reference.item;
    if (item && !alreadyShown.has(item._id)) {
      alreadyShown.add(item._id);
      added.push(item);
    }
  }
  return { added, nextOffset: page.pagingMetadata.hasNext ? offset + 10 : undefined };
}
```

Initialize `alreadyShown` from actual inline items, then call this helper with
offset zero. A page may add no new resolved items but still have a next page;
keep the load-more action available in that case.

## countReferencedItems: batch counts without payload expansion

Counts include unresolved references, so they can exceed the number of visible,
resolved payloads. Up to 1000 referring IDs can be provided. A single ID is
also accepted. This method requires an SDK version exposing it; verify the
installed version instead of substituting an invented alias.

```typescript
import { items } from "@wix/data";

export async function referenceCounts(productIds: string[]) {
  const response = await items.countReferencedItems("Products", productIds, "relatedProducts");
  return new Map(response.results.map(result => [result.referringItemId, result.totalCount]));
}
```

## isReferenced: test membership without reading the full referenced item

The argument order is collection, field, referring item, referenced item, options.
Both item arguments accept IDs or objects containing `_id`.

```typescript
import { items } from "@wix/data";

export async function hasRelatedProduct(productId: string, relatedId: string) {
  return items.isReferenced("Products", "relatedProducts",
    { _id: productId }, { _id: relatedId });
}
```

## insertReference: one or many targets

The public method handles multiple target IDs through its fourth argument;
there is no separate `items.bulkInsertReferences()`. It adds relationships and
resolves without a payload. It does not create target items. This operation
is for multi-reference fields and is not supported for single-item collections.

```typescript
import { items } from "@wix/data";

export async function addRelated(productId: string, relatedIds: string[]) {
  if (relatedIds.length === 0) return;
  await items.insertReference("Products", "relatedProducts", productId, relatedIds);
}

export async function addOneAndVerify(productId: string, relatedId: string) {
  await items.insertReference("Products", "relatedProducts", productId, relatedId);
  // Consistency is needed here specifically to verify the immediately preceding write.
  return items.isReferenced("Products", "relatedProducts", productId, relatedId, {
    consistentRead: true,
  });
}
```

## removeReference: remove relationships without deleting items

A string removes one target; an array removes several. The target items remain
in their collection. There is no separate `items.bulkRemoveReferences()` method.
This method also applies to multi-reference fields, not single-item collections.

```typescript
import { items } from "@wix/data";

export async function detachRelated(productId: string, relatedIds: string[]) {
  if (relatedIds.length === 0) return;
  await items.removeReference("Products", "relatedProducts", productId, relatedIds);
}
```

## replaceReferences: replace the complete relationship set

Targets can be IDs or objects with `_id`. Unlisted relationships are removed.
An empty array clears every relationship in that field; confirm that intent.

```typescript
import { items } from "@wix/data";

export async function setRelated(productId: string, desiredIds: string[]) {
  await items.replaceReferences("Products", "relatedProducts", productId, desiredIds);
}

export async function clearAllRelated(productId: string) {
  await items.replaceReferences("Products", "relatedProducts", productId, []);
}
```

Do not use the SDK's undocumented alternate reference-array overloads. For
single-reference assignments in ordinary item writes, use the collection's
reference field key and the documented `saveReferences` behavior.
