# Wix Data Background Job Examples

Return to [all method examples](WIX_DATA_USAGE.md). See the
[Items reference](https://dev.wix.com/docs/api-reference/business-solutions/cms/data-items/introduction?apiView=SDK)
for the full contract and [permissions](WIX_DATA.md#permissions) for scopes.
Confirm the collection, filter, and modifications before starting mutations,
unless already authorized. These examples assume Products has status, stock,
expiresAt, and tags fields. Filter and field keys must match the actual schema.

## asyncPatchByFilter: target a population without downloading its IDs

This method applies the same modifications to every matching item and returns
`{ jobId }`. It does not return the patched items or wait for completion. An
empty filter matches the whole collection. Use `bulkPatch` for an explicit list
of at most 100 IDs; use this method for a filtered population.

```typescript
import { items } from "@wix/data";

export async function activateAvailableProducts() {
  const filter = { status: { $eq: "pending" }, stock: { $gt: 0 } };
  const started = await items.asyncPatchByFilter("Products", filter, [
    { fieldPath: "status", action: "SET_FIELD", value: "active" },
    { fieldPath: "tags", action: "APPEND_TO_ARRAY", value: "reviewed" },
  ]);
  return { jobId: started.jobId }; // Persist or display for later polling.
}
```

The modifications use the same direct field-action shape as `patch`, including
numeric increments, field removal, and array changes. These operations target
user-created collections. Do not select an unbounded population when the user
approved only specific IDs. Skipping hooks with `suppressHooks: true` is a
backend-only option and requires an explicit reason to bypass hooks.

## asyncRemoveByFilter: remove a precisely filtered population

```typescript
import { items } from "@wix/data";

export async function removeExpiredProducts(cutoff: Date) {
  if (!Number.isFinite(cutoff.getTime())) throw new Error("Invalid expiry cutoff");
  const started = await items.asyncRemoveByFilter("Products", {
    status: { $eq: "expired" }, expiresAt: { $lt: cutoff },
  });
  return started.jobId;
}
```

The cutoff and status belong in the server-side filter. Do not query all items
and filter them locally. Retain the returned job ID; avoid starting the same
removal repeatedly just because an earlier job has not finished.

## getAsyncJobStatus: one status read or bounded polling

Statuses include `INITIALIZED`, `PROCESSING`, `SUCCEEDED`, `FAILED`, and
`UNKNOWN_STATUS`. `successCount` is the number processed so far; it is final at
a terminal state. Starting a job or receiving a partial success count is not
proof that the job succeeded.

```typescript
import { items } from "@wix/data";

export async function readJobStatus(jobId: string) {
  const progress = await items.getAsyncJobStatus(jobId);
  return { jobId, status: progress.status, changed: progress.successCount };
}

export async function pollJob(jobId: string, maxAttempts = 8) {
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20) {
    throw new Error("Use 1-20 polling attempts");
  }
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const progress = await items.getAsyncJobStatus(jobId);
    if (progress.status === "SUCCEEDED") {
      return { jobId, complete: true, succeeded: true, changed: progress.successCount };
    }
    if (progress.status === "FAILED") {
      return { jobId, complete: true, succeeded: false, changed: progress.successCount };
    }
    if (attempt + 1 < maxAttempts) {
      const delayMs = Math.min(500 * 2 ** attempt, 5000);
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
  return { jobId, complete: false }; // Resume polling later; this is not failure.
}
```

Use a scheduled job or UI-driven polling for work longer than the caller's
request lifetime. Do not tie an unlimited polling loop to a backend request.
A failed status can still have successful changes; report `successCount` and
investigate before retrying. A polling/network error is not proof of job failure;
keep the job ID and resume status reads instead of submitting another mutation.
