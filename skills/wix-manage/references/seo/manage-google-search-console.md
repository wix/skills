---
name: "Manage Google Search Console for a Wix Site"
description: "Connect a Wix site to Google Search Console and drive its setup through the public GSC Connection and Site Readiness APIs: check connection and readiness, start the Google authorization, verify ownership, add the property, submit the sitemap, request indexing, read search performance, run URL inspection, recover a stale connection, or disconnect. The site owner authorizes in their own browser via a single-use connect URL."
---

# Manage Google Search Console for a Wix Site

The **GSC Connection API** links a Google account to the site. The **GSC Site
Readiness API** acts through that account: verifies ownership, adds the Search
Console property, submits the sitemap, requests indexing, reads search performance
and URL inspection. Both select the site from the caller's authorization context
and take no site ID. Use the site already selected in the environment. If none is
selected, list the available sites. Select the only site automatically; if several
are available, ask the user to choose by name before making site-specific calls.
Never invent a site ID or ask the user to type one.

All endpoints are under `https://www.wixapis.com`: Connection calls under
`/gsc/connection/v1`, everything else under `/gsc/v1`.

## A site is connected only after three steps

| # | Step | Call | Done when |
|---|---|---|---|
| 1 | Authorize a Google account | Get Connect URL, the user signs in | Get Connection returns `VALID` |
| 2 | Verify ownership | Verify Site | Readiness no longer reports `SITE_OWNER_NOT_VERIFIED` |
| 3 | Add the property | Add Site | Get Site Readiness returns `READY` |

All three are required, in this order. `VALID` alone means only that step 1 is
done: Search Analytics, sitemaps and URL inspection still fail until steps 2
and 3 run. Call the site "connected" only when Get Connection is `VALID`
**and** Get Site Readiness is `READY`. Until then, say which steps are done and
which is next.

## Start every task with two reads

Both are side-effect free. Do them before describing the site's state.

```
GET https://www.wixapis.com/gsc/connection/v1/connection
```

```json
{ "connection": { "status": "VALID", "connectedEmailMasking": "m*******@gmail.com", "ownedByCaller": true } }
```

```
GET https://www.wixapis.com/gsc/v1/site-readiness
```

```json
{ "siteReadiness": { "status": "NOT_READY", "blockingReason": "SITE_OWNER_NOT_VERIFIED" } }
```

Read them together. `connection.status` says whether a Google account is linked.
`siteReadiness` names the setup step that is still missing. Use the first row
that matches:

| Signal | Meaning | Next |
|---|---|---|
| Connection `PENDING` | An authorization attempt is open | Ask the user to finish it in their browser, do not start another |
| Readiness `NOT_CONNECTED` | No Google credentials are stored for the site | Offer to connect (below) and name the prerequisites for it |
| Readiness `SITE_OWNER_NOT_VERIFIED` | Step 1 done: an account is linked, ownership is not verified for it | Verify Site, then Add Site |
| Readiness `SITE_NOT_ADDED` | Steps 1 and 2 done: the site is not a property in the linked account | Add Site |
| Readiness `TOKEN_INVALID` | Google did not accept the stored credentials for this property | Reconnect. One exception: if the call that failed returned `MISSING_TOKEN` with `data.reason` `SITE_PROPERTY_NOT_ACCESSIBLE`, do not reconnect. Ask the user to choose between adding the site to the linked account (Verify Site, then Add Site) and connecting the Google account that owns the property |
| Readiness `DOMAIN_MISSING` | No connected domain | User connects a domain first |
| Readiness `READY` | All three steps done: the linked account can read the site's property | Do what the user asked |

Readiness tests the stored credentials against Google on every read. `READY`
means a Search Analytics query on the site's property succeeded, so Search
Analytics and the other Google-facing calls can run. Verify Site and Add Site
count only when they ran after the latest connection: after the user connects
or switches the Google account, readiness asks for both again, even when List
Events still shows `SITE_VERIFIED` and `SITE_ADDED` from the earlier account.
So take the next setup step from readiness, never from List Events. The
[Get Site Readiness](https://dev.wix.com/docs/api-reference/business-management/seo/google-search-console/site-readiness-v1/get-site-readiness)
reference lists every `blockingReason` value.

**List Events** answers what readiness does not: whether the sitemap was
submitted or indexing was requested, and when each step last ran.

`blockingReason` is `UNKNOWN_BLOCKING_REASON` when the status is `READY`; not an
error. Treat an unrecognized reason as "not ready, no known next action": report
it and stop.

For a status question ("is it connected", "is it set up"), call Get Connection
and Get Site Readiness once each, plus List Events once when the question asks
whether setup is complete, then answer. Do not call List Sitemaps or any other
Google-facing read for it, and do not repeat a read.

## `VALID` can be stale, and `MISSING_TOKEN` has three causes

`INVALID` is only written when a real call to Google fails, so a site nobody
has queried since its credentials broke keeps reporting `VALID`. The tell arrives
on the first Google-facing call, for example Search Analytics:

```json
{ "message": "FAILED_PRECONDITION: GscService.getSearchAnalytics failed: the connected Google account has no access to this site's Search Console property",
  "details": { "applicationError": { "code": "MISSING_TOKEN", "data": { "reason": "SITE_PROPERTY_NOT_ACCESSIBLE" } } } }
```

`MISSING_TOKEN` is one code for three states with different fixes. The
reference describes the code only as "no Google account is connected"; the
response's `details.applicationError.data.reason` tells the states apart. Treat
a reason not listed here like an absent one:

| `data.reason` | State | Next |
|---|---|---|
| `SITE_PROPERTY_NOT_ACCESSIBLE` | A Google account is linked, but it has no access to this site's property. Connecting the same account again changes nothing. | Finish the property setup: read readiness and ask to run the step it names (Verify Site, then Add Site). If readiness says `TOKEN_INVALID`, ask the user to choose: add the site to the linked account (Verify Site, then Add Site), or connect the Google account that owns the property. |
| `TOKEN_REJECTED` | Google rejected the stored token itself: access was revoked or it expired. This is a reason on a failed call, not the readiness blocker `TOKEN_INVALID`. | Reconnect. |
| absent | No reason was given. Usually no credentials are stored for the site. | Read Get Connection and Get Site Readiness again and follow the table above. |

This is why a user can authorize Google again and again and still get
`MISSING_TOKEN`: the account is linked, and the missing part is the property.
The same failure also flips Get Connection to `INVALID`, so `INVALID` alone
does not mean "reconnect": go by the reason and by readiness.

Do not retry the failed call until the cause is fixed, and do not tell the user
the site is connected. After an approved fix, read readiness again; on `READY`,
run the user's original request once.

## Connect a Google account

Get Connect URL is `GET`, but it **writes**: every call starts a new single-use
authorization attempt (two-hour expiry) and Get Connection reports `PENDING` while
it is open. Use Get Connection to check connection status. Call Get Connect URL
when starting a connection or reconnection attempt; while the user completes that
attempt, use Get Connection for status checks. Request a new URL when a new attempt
is needed, such as after expiry. On an already-connected site it is allowed: the
same Google account refreshes the credentials, a different one replaces the
connection. Say which before you do it.

1. Read Get Connection. If `PENDING`, ask the user to finish the open attempt. If
   `VALID`, go to step 5, unless the user wants to reconnect or switch accounts
   or the sections above call for a reconnect.
2. Call [Get Connect URL](https://dev.wix.com/docs/api-reference/business-management/seo/google-search-console/connection-v1/get-connect-url). The request takes no parameters or body.

   ```
   GET https://www.wixapis.com/gsc/connection/v1/connect-url
   ```

   ```json
   { "connectUrl": "https://accounts.google.com/o/oauth2/v2/auth?client_id=407408718192.apps.googleusercontent.com&redirect_uri=https%3A%2F%2Fwww.wixapis.com%2Fgsc%2Fconnection%2Fv1%2Fconnect-callback&response_type=code&scope=openid%20email%20https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fwebmasters&state=EXAMPLE_STATE" }
   ```

   The response above is illustrative. Wix generates the authorization URL,
   including its OAuth query parameters. Give the user the exact returned
   `connectUrl`; do not construct, modify, or reuse the example URL.

3. Give the URL to the user and ask them to tell you when they have finished. Wix
   completes the exchange server-side; there is no code to send back.
4. When the user says they are done, read Get Connection once and confirm `VALID`.
   Do not poll while waiting. If it is still `PENDING`, the user has not finished;
   if the attempt expired (two hours), request a fresh URL only after they agree.
5. `VALID` completes step 1 of 3. Do not report the site as connected yet. Read
   Get Site Readiness and run the step it names: Verify Site for
   `SITE_OWNER_NOT_VERIFIED`, then Add Site for `SITE_NOT_ADDED`. Read readiness
   again after each write. If the same blocker comes back, report it and stop.
6. Report the site as connected only on `READY`, then return to what the user
   asked for.

A request to connect the site covers all three steps. Say so before calling Get
Connect URL, then run Verify Site and Add Site after the authorization without asking again. In
any other task, such as a status check or a diagnosis, ask before each write.

## Writes need a published, indexable site with a connected domain

Get Connect URL, Verify Site, Add Site, and Submit Sitemap fail with
`FAILED_PRECONDITION` until the site is published, has a connected (premium)
domain, and allows indexing. The code names the first failing check:

```json
{ "message": "FAILED_PRECONDITION: The site has no connected domain. Connect a domain before connecting the site to Google Search Console",
  "details": { "applicationError": { "code": "DOMAIN_NOT_CONNECTED" } } }
```

Codes: `SITE_NOT_PUBLISHED`, `DOMAIN_NOT_CONNECTED`, `SITE_NOT_INDEXABLE`. A free
site on a `wixsite.com` address cannot complete these writes. Report the missing
prerequisite and stop. When listing sites to find one that qualifies, filter for
premium sites with a connected domain.

## Set the site up in Search Console

Run the steps the user asked for, in this order, confirming before each write.
The one exception is Verify Site and Add Site inside a connect request, which the
user approved when they asked to connect (above).
Bodies are empty unless shown.

| Step | Call | Notes |
|---|---|---|
| Verify ownership | `POST /gsc/v1/verify-site` with `{ "method": "META" }` | Synchronous against Google, allow up to 60 s. Idempotent. Wix already places the meta tag. |
| Add the property | `POST /gsc/v1/add-site` | Requires a verified site. |
| Submit the sitemap | `POST /gsc/v1/submit-sitemap` | Wix hosts and generates the sitemap. Google processes it asynchronously. |
| Request indexing | `POST /gsc/v1/request-site-indexing` | Home page only. Success means Google accepted the request, not that the site is indexed. |

All succeed with `{}`. Re-read Get Site Readiness after each step and act on the
current `blockingReason`. Verify Site on an already-verified site returns `{}` and
re-stamps the `SITE_VERIFIED` event date: safe, but not a change to report.

Request indexing covers the site's **home page only**, capped per site per day.
Never request indexing for inner pages, blog posts or product pages: Google finds
them from the sitemap, so submit the sitemap instead, and use Inspect pages (below)
to see how Google sees one page. To index the home page, call Request indexing
above (`POST /gsc/v1/request-site-indexing`, empty body); never call
`POST /gsc/v1/request-page-indexing`. It accepts only the home page URL, which
Request indexing already covers, and any other URL fails with `INVALID_ARGUMENT`
(rule `HOME_PAGE_ONLY`). A site gets 5 indexing
requests a day, site and page requests counted together. Over that,
`RESOURCE_EXHAUSTED` (`INDEXING_REQUEST_LIMIT_REACHED`): tell the user to retry
after the delay the error gives, or tomorrow.

Two Google-side failures are retryable. `RESOURCE_EXHAUSTED` (`GOOGLE_QUOTA_EXCEEDED`):
the quota is daily, tell the user to retry tomorrow. `UNAVAILABLE`
(`GOOGLE_UNAVAILABLE`): retry once after a few seconds. Route a `MISSING_TOKEN` by
its `data.reason`, as described above. On any other error your next
message is the final response: name the step that failed and the error code, and
make no further Search Console calls.

## Check what was done: List Events and List Sitemaps

```
GET https://www.wixapis.com/gsc/v1/events
```

```json
{ "events": [
  { "eventType": "ACCOUNT_CONNECTED", "occurredDate": "2025-10-29T11:10:15.869Z" },
  { "eventType": "SITE_VERIFIED", "occurredDate": "2026-09-07T11:39:31.992Z" },
  { "eventType": "SITE_ADDED", "occurredDate": "2025-10-29T11:07:39.050Z" } ] }
```

One entry per event type with the date it **last** occurred, **not sorted by
date**: never read the last entry as the latest event. Types: `ACCOUNT_CONNECTED`,
`SITE_VERIFIED`, `SITE_ADDED`, `SITEMAP_SUBMITTED`, `SITE_INDEXING_REQUESTED`,
`PAGE_INDEXING_REQUESTED`. A missing type means that step never happened.

```
GET https://www.wixapis.com/gsc/v1/sitemaps
```

```json
{ "sitemaps": [ { "url": "https://www.example.com/blog-posts-sitemap.xml", "type": "sitemap", "pending": false,
  "lastDownloadedDate": "2026-09-05T15:14:47.210Z", "errorCount": "0", "warningCount": "0",
  "contents": [ { "type": "web", "submittedCount": "1", "indexedCount": "1" } ] } ] }
```

Wix submits several sitemaps, typically one per content type. `pending: true` with
an empty `type` means Google has not processed it yet. Counts are strings.

## Read search performance

```
GET https://www.wixapis.com/gsc/v1/search-analytics?startDate=2026-08-01&endDate=2026-08-31&dimensions=query&rowLimit=5
```

```json
{ "results": [ { "keys": ["best of santorini"], "clicks": 0, "impressions": 3, "ctr": 0, "position": 36 } ] }
```

- `startDate` and `endDate` are required, `YYYY-MM-DD`, end inclusive.
- `dimensions` repeats: `date`, `query`, `page`, `country`, `device`,
  `searchAppearance`; omit for one aggregate row. `keys` follow your order.
- `type`: `web` (default), `image`, `video`, `news`. Page with `rowLimit`/`startRow`.
- It is Google's own report: the latest days are usually missing, and there is no
  history from before the property was added. Empty `results` is a real answer.

## Inspect pages

Page IDs are Wix static-page IDs, not URLs. Discover them with
[List Item SEO Tags](https://dev.wix.com/docs/api-reference/business-management/seo/item-seo-tags-v1/list-item-seo-tags)
for `STATIC_PAGE`. The request has no body:

```
GET https://www.wixapis.com/promote/seo/v1/item-seo-tags/STATIC_PAGE
```

Relevant response fields (unrelated SEO fields omitted; IDs are illustrative):

```json
{ "itemSeoTags": [ { "id": "STATIC_PAGE:c1dmp", "itemType": "STATIC_PAGE", "itemId": "c1dmp" } ],
  "pagingMetadata": { "count": 1, "hasNext": false, "cursors": {} } }
```

If `pagingMetadata.hasNext` is `true`, pass `pagingMetadata.cursors.next` back as
`paging.cursor` in the next request's query string, URL-encoded. Continue until
`hasNext` is `false`. The optional `paging.limit` controls the page size; omit the
cursor on the first request. Treat cursors as opaque.

Use each selected entry's `itemId` as a `pageIds` entry for Inspect URLs. Do not
use the composite `id` (`STATIC_PAGE:c1dmp`) or a page URL, and never invent an ID.
The example below assumes discovery returned `c1dmp` for the selected page.

```
POST https://www.wixapis.com/gsc/v1/inspect-urls
```

```json
{ "pageIds": ["c1dmp"], "updateResults": true }
```

```json
{ "results": [ { "page": { "pageId": "c1dmp", "name": "Home", "path": "/", "itemType": "STATIC_PAGE" },
  "status": "OK", "createdDate": "2026-09-07T12:09:55.301Z",
  "data": { "inspectionResultLink": "https://search.google.com/search-console/inspect?resource_id=https%3A%2F%2Fwww.example.com%2F&id=EXAMPLE_INSPECTION_ID",
    "indexStatusResult": { "verdict": "PASS", "coverageState": "Submitted and indexed",
      "indexingState": "INDEXING_ALLOWED", "lastCrawlTime": "2026-08-16T11:39:45Z",
      "googleCanonical": "https://www.example.com/", "userCanonical": "https://www.example.com/" } } } ],
  "status": "COMPLETE", "remainingPageCount": 0 }
```

- `data.inspectionResultLink` is returned by Google. The complete URL above is
  illustrative; use the actual returned link unchanged, including its query
  parameters. Do not construct a link from the example values.
- Each page spends one unit of the account's Google quota (2,000 per property per
  day): confirm the page list first. Sites over 2,000 pages fail with
  `SITE_EXCEEDS_INSPECTION_LIMIT`.
- The site stores **one** inspection; without `updateResults: true` a new call
  replaces it. Prefer `true` unless the user wants a clean run.
- `ONGOING`: poll `GET https://www.wixapis.com/gsc/v1/inspection` every few
  seconds until `COMPLETE` or `ERROR` (same shape plus `updatedDate`).
- `remainingPageCount > 0` on `COMPLETE` means quota ran out. Name the missing
  pages; do not call it done.
- `data` is Google's raw URL Inspection payload: read `indexStatusResult.verdict`
  (`PASS`, `PARTIAL`, `FAIL`, `NEUTRAL`) and `coverageState`; text is English only.
  `UNKNOWN_INSPECTION_STATUS` with empty `results` means never inspected.

## Disconnect and clear

Two different removals; confirm which one the user wants.

| Call | Removes | Keeps |
|---|---|---|
| `POST /gsc/connection/v1/disconnect` | Stored Google credentials | Verification tag, Search Console property |
| `POST /gsc/v1/clear-verification` | Verification tag, verification state, **and** credentials | Search Console property |

Neither removes the site from Search Console or revokes Wix's access on Google's
side. Disconnect with no stored credentials returns `NOT_FOUND`
(`CONNECTION_NOT_FOUND`).

## When a call fails

- `403` or `PERMISSION_DENIED`: stop after the first and report the missing SEO
  permission (reads need view access to SEO settings, writes need manage access).
  Do not try another site, path, or method.
- `FAILED_PRECONDITION`: act on `details.applicationError.code` as above. Do not
  retry the same call.
- `MISSING_TOKEN`: route by `details.applicationError.data.reason` as above.
- Never call Get Connect URL to recover from an error on your own. The two
  tables above say when connecting or reconnecting is the fix; call it only
  after the user agrees to that.
