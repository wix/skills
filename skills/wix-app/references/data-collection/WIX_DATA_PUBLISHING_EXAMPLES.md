# Wix Data Draft and Publishing Examples

Return to [all method examples](WIX_DATA_USAGE.md). See the
[Items reference](https://dev.wix.com/docs/api-reference/business-solutions/cms/data-items/introduction?apiView=SDK)
for the full contract. Confirm each requested mutation unless already authorized,
especially publishing or retracting live content. The examples assume the
existing user-created Articles collection supports drafts and has title and
body fields. The published collection ID is `Articles`; its drafts shadow
collection is `Articles__drafts`.

## createDataItemDraft: copy a published item without changing the live version

Call the method with the published collection ID and item ID. The returned SDK
item is flat and contains `_id`. Edit its shadow-collection item with ordinary
`get`/`patch`/`update` calls, not by changing the live collection. Creating a draft
can overwrite an existing draft; confirm that when unsaved editorial work exists.

```typescript
import { items } from "@wix/data";

export async function prepareRevision(articleId: string, newTitle: string) {
  const draft = await items.createDataItemDraft("Articles", articleId);
  const edited = await items.patch("Articles__drafts", draft._id, [
    { fieldPath: "title", action: "SET_FIELD", value: newTitle },
  ]);
  return { draftId: edited._id, title: edited.title }; // Still not published.
}
```

For a brand-new unpublished article, insert directly into `Articles__drafts`:
`createDataItemDraft` copies an existing published item, not an arbitrary payload.
Use `patch` to retain other draft fields; `update` replaces the full draft.

## publishDataItemDraft: publish an approved draft

Publish against the base collection ID, not the `__drafts` ID. The result is the
published flat item. Publishing creates or updates the live item and removes
its draft. Do not publish automatically after creating an editorial draft unless
that publication was also requested and approved.

```typescript
import { items } from "@wix/data";

export async function publishApprovedRevision(draftId: string) {
  const published = await items.publishDataItemDraft("Articles", draftId);
  return { publishedId: published._id, title: published.title,
    updatedAt: published._updatedDate };
}
```

## unpublishDataItem: retract live content with or without a draft copy

Pass `copyToDraft` explicitly. With `true`, the live item is retracted and a draft
copy is returned; an existing draft may be overwritten. With `false`, no draft
copy is created and the return value is undefined. Retraction is a separate
action from editing a draft: creating or editing a draft leaves live content up.

```typescript
import { items } from "@wix/data";

export async function retractToDraft(articleId: string) {
  const draft = await items.unpublishDataItem("Articles", articleId, { copyToDraft: true });
  if (!draft) throw new Error("The requested draft copy was not returned");
  return { draftId: draft._id, title: draft.title };
}

export async function retractWithoutCopy(articleId: string) {
  await items.unpublishDataItem("Articles", articleId, { copyToDraft: false });
  return { retractedId: articleId };
}
```

## Bulk draft results differ from ordinary item bulk results

These methods return `results` and `bulkActionMetadata`, not an `errors` array
or `insertedItemIds`. Check `results[].itemMetadata.success` and its `error` on
each entry. `originalIndex` identifies the requested ID; `dataItem` is returned
only for successful entries when `returnEntity: true` was requested. Do not
assume that every ID in the input succeeded.

```typescript
import { items } from "@wix/data";

export function summarizeDraftBatch(batch: items.WixDataBulkDraftResult, requestedIds: string[]) {
  return { successes: batch.bulkActionMetadata?.totalSuccesses,
    failures: batch.bulkActionMetadata?.totalFailures,
    entries: (batch.results ?? []).map(result => {
      const meta = result.itemMetadata;
      return { requestedId: meta?.originalIndex === undefined ? undefined
          : requestedIds[meta.originalIndex],
        id: meta?.id, success: meta?.success === true,
        error: meta?.error, item: result.dataItem };
    }) };
}
```

## bulkCreateDataItemDrafts: prepare several published articles

```typescript
import { items } from "@wix/data";

export async function prepareRevisions(articleIds: string[]) {
  if (!articleIds.length) return { results: [], bulkActionMetadata: {} };
  return items.bulkCreateDataItemDrafts("Articles", articleIds, { returnEntity: true });
}
```

Summarize the returned batch before proceeding. Edit only drafts whose creation
succeeded. Do not publish the whole original input list after partial failures.
Use `returnEntity: false` or omit it when item payloads are not needed.

## bulkPublishDataItemDrafts: publish only reviewed, selected drafts

```typescript
import { items } from "@wix/data";

export async function publishApprovedRevisions(approvedDraftIds: string[]) {
  if (!approvedDraftIds.length) return { results: [], bulkActionMetadata: {} };
  return items.bulkPublishDataItemDrafts("Articles", approvedDraftIds, { returnEntity: true });
}
```

The argument is the approved set of draft IDs, not an unreviewed list of all live
articles. Use `summarizeDraftBatch` with that exact input array and report each
failure. Retrying successful entries can fail because their drafts were removed.

## bulkUnpublishDataItems: retract selected live articles

```typescript
import { items } from "@wix/data";

export async function retractSelectedArticles(articleIds: string[], keepDrafts = true) {
  if (!articleIds.length) return { results: [], bulkActionMetadata: {} };
  return items.bulkUnpublishDataItems("Articles", articleIds, {
    copyToDraft: keepDrafts, returnEntity: true,
  });
}
```

With `copyToDraft: false`, successful entries have no resulting draft payload,
even when `returnEntity: true` is requested. Use per-item metadata to distinguish
successful retraction from failure. These operations are not transactions;
retain the original ID list and resolve individual failures before retrying.
