---
name: "Manage Google Business Profile Locations for a Wix Site"
description: Import Google Business Profile locations into the authenticated Wix site, list and query them with or without live Google data, update Wix-side and Google-side details through the correct method for each, create a new Google listing, check whether a profile is actually live on Google, verify a listing with Google (list the methods, start one, enter the PIN), and remove a location from Wix or delete its Google listing. Checks the site's Google connection first and reports a missing one as a setup step, warns before destructive or Google-visible writes, and respects Google's shared rate budget.
---

# Manage Google Business Profile Locations for a Wix Site

Use the public **Google Business Profile Locations API** to manage the
authenticated Wix site's Business Profile locations — the entries that decide
how the business appears on Google Search and Maps. The REST requests do not
contain a site ID — the site comes from the caller's authorization context.
Use the site the environment already supplies; if no site is selected, list
the user's sites once and auto-select the only one, or ask the user to choose
by site name when several are available. Never invent a site ID or ask the
user to type one.

> **Unconnected-site fast path — read first.** Read the connection once. Treat
> a top-level `status` of `NEVER_CONNECTED` or `NEEDS_RECONNECT` as the
> same setup state. Query Wix-only GBP locations once to answer what the site
> already has, report the result, explain the connect → account selection →
> unimported-location selection → bulk-create flow, and stop — after that one
> query the **next action is the final response**, with no other tool call. Do
> not call a Google-backed location method, probe for Business Profile
> accounts, guess an endpoint, or make further API probes or documentation
> searches until the connection is `VALID`. A `403` or `PERMISSION_DENIED` is
> terminal: the **next action is the final response** explaining it. Stop
> without the Wix-only query, documentation search, or any other tool call.

The API is a live view onto Google, not a copy: most calls make a real Google
request, with Google's latency and rate limits. A location's ID is Google's
opaque location ID and is what identifies it everywhere.

## Direct calls for the unconnected-site path

Use these request shapes directly; do not search the API reference before
calling them.

| Method | Call |
|---|---|
| **Get Connection** | `GET https://www.wixapis.com/gbp/v1/connection` — no body or parameters |
| **Query GBP Locations** | `POST https://www.wixapis.com/gbp/v1/locations/query` with body below |

```json
{ "query": { "paging": { "limit": 100 } } }
```

Make **Get Connection** first, then branch on its top-level `status` field
(`{"connection": {...}, "status": "VALID"}`) before making any other call:

- `403` or `PERMISSION_DENIED` — stop. The next action is the final response;
  explain that the current Wix identity cannot inspect the site's GBP state.
  Do not query locations, inspect installed apps, search documentation, or try
  another endpoint.
- `NEVER_CONNECTED` or `NEEDS_RECONNECT` — make one
  **Query GBP Locations** call, report the Wix-stored result, explain the future
  import steps, and stop. The next action is the final response.
- `VALID` — proceed with the requested Google-backed flow.
- `UNKNOWN_CONNECTION_STATUS` or no `status` — report the Get Connection answer
  as it came back and stop. Do not turn it into an error of your own or ask the
  owner to reconnect.

Do not call **List GBP Accounts** or another Google-backed method until the
connection is `VALID` — account discovery requires the connection, and its
request shape is not the locations query. Never guess an endpoint that is not
in the table above or in the loaded reference.

## Check the connection first

Google-backed methods require a Google connection, established through the
**Google Business Profile Connection API** (see the connect recipe). Before
Google-backed work, call **Get Connection**:

- `VALID` — proceed.
- `NEVER_CONNECTED` or `NEEDS_RECONNECT` — report a setup step, not an error,
  and offer to run the connect flow. Do not retry location calls until the
  connection is `VALID`.

Wix-only reads and deletes still work without active Google credentials:
**Get GBP Location**, **Query GBP Locations**, **Update Location**,
**Delete Location**, and **Bulk Delete Locations**.

## Import locations

Importing registers listings that already exist at Google; it never creates
one. Each step narrows the next:

1. Call **List GBP Accounts**. One Google login can hold several Business
   Profile accounts, so present the list and let the owner pick — never assume
   the first one.
2. Call **List Unimported Locations** with the chosen `accountId`. It returns
   only what the site hasn't imported yet, so re-running never offers
   duplicates. An empty page is not the end while `pagingMetadata.hasNext`
   is `true`: send `pagingMetadata.cursors.next` back as `paging.cursor` on
   the next call. When the whole list is empty (`locations` is empty and
   `hasNext` is not `true`):
   - If **Query GBP Locations** shows the site already has imported
     locations, everything is imported. Show those instead.
   - If the site has no imported location and every entry in the
     **List GBP Accounts** response's `accounts[]` has
     `accountType: "PERSONAL"` (only the login's own account), the listing
     the owner sees on Google is owned or managed by a different Google
     account. Ask which Google
     account manages it on business.google.com (or to add this login as a
     manager there), then reconnect with that account, following the
     switching-account warning in the connect flow. Do not reconnect the same
     login again, and do not import a listing found by search: it has no
     location ID this login can import.
3. Let the owner select which locations to import, and confirm before writing.
4. Call **Bulk Create Locations** with the selected locations, supplying `id`
   and `accountId` on each.
5. Inspect every `results[].itemMetadata.error`. The call reports per-item
   failures instead of aborting, so a `200` does not mean every location
   imported. Report failures explicitly.

Repeat steps 2–5 per account if the owner wants locations from more than one.

## List and query locations

Choose by whether live Google data is needed:

- **Just the site's locations:** call **Query GBP Locations**. Wix-stored rows
  only — fast, no Google round-trip, no Google rate limit. Use it for counts,
  ID lookups, and anything driven by `id`, `googleLocationId`, or `accountId`.
- **Locations with live business details:** call **Query Google Locations**
  (or **Get Google Location** for one). Each row is hydrated with a live
  Google fetch. Check each row for `googleError` — one location failing at
  Google does not fail the request or break paging, so render it as a
  per-location problem, not an empty result.

## Update the correct side

Wix stores almost nothing; the method name tells you which side a write
reaches. Check before calling anything destructive:

| Method | Wix row | Google listing |
|---|---|---|
| **Create Location**, **Bulk Create Locations** | created | untouched (imports an existing listing) |
| **Create Google Location** | created | **created** |
| **Update Location** | updated | untouched (writes Wix-stored fields only) |
| **Update Google Location** | untouched | **updated** |
| **Delete Location**, **Bulk Delete Locations** | deleted | untouched |
| **Delete Google Location** | deleted | **deleted** |

- **Update Location** is not the way to edit a Business Profile — it writes
  only Wix-stored fields. To change Google-owned data (title, address, hours,
  categories, the business description), call **Update Google Location**, and
  confirm with the owner first: the change is publicly visible on Google.
- To create a brand-new Google listing, call **Create Google Location** after
  explicit confirmation. Use the API's reference-data methods (address schema,
  category and region suggestions) rather than inventing values.
- Google allows roughly 10 profile edits per minute per Business Profile, and
  the budget is shared across every write method. Pace the profile as a whole
  and treat a `429` as worth retrying after a delay, not as a rejection.

### Change the business description

The business description is the text about the business on its Google
profile in Search and Maps ("the text of my store's profile on Google"). It
is Google-owned data in `profile.description`, and this API changes it. It is
not the site's SEO meta description, which only shows under a page's search
result. Once the owner says they mean the profile, stay here: never ask
again whether they mean the site's SEO, never send them to SEO settings, and
never tell them Wix cannot change it.

1. Call **Get Connection**. Not `VALID`: follow the unconnected-site fast
   path, and tell the owner the description can be changed here once the
   site is connected and the location imported.
2. Find the location: **Query GBP Locations**. With several locations, ask
   which one by title.
3. Read the current text: `GET https://www.wixapis.com/gbp/v1/locations/google/{locationId}`.
   It is in `location.googleLocation.profile.description` (absent when the
   profile has none). A row with `googleError` has no Google data: report the
   error and stop (see [Recovery rules](#recovery-rules)); never treat it as
   an empty description.
4. Use the owner's text, or write one when they ask you to (Google allows up
   to 750 characters). Ask to confirm with the location's title and the old
   and new text, and end your turn.
5. After the yes:

   ```
   PATCH https://www.wixapis.com/gbp/v1/locations/{locationId}/google
   { "location": { "profile": { "description": "<new text>" } }, "fieldMask": "profile" }
   ```

   The mask is the top-level `profile`; `profile.description` is rejected with
   `INVALID_UPDATE_MASK`. An empty description clears it. Report the text from
   the response's `location.profile.description`.

   The two paths differ on purpose: **Get Google Location** is
   `/locations/google/{locationId}` and **Update Google Location** is
   `/locations/{locationId}/google`. Use each as written; don't swap them.

## Remove a location

Decide first whether the owner is removing it from Wix or deleting the real
Google listing — these are different operations and one is irreversible.
Confirm which they mean before calling anything:

- **Un-import from Wix, leave Google alone:** call **Delete Location**, or
  **Bulk Delete Locations** for several. Inspect every
  `results[].itemMetadata` entry — the bulk call can partially succeed.
- **Delete the Google listing as well:** call **Delete Google Location** once
  per location; there is no bulk Google delete. Require explicit confirmation
  naming the location — the listing disappears from Google Search and Maps.
- If **Delete Google Location** returns `LOCATION_DB_PERSIST_FAILED`, Google
  deleted the listing but Wix didn't record it. The error payload carries the
  location ID; call **Delete Location** with it to reconcile.

## Check whether a profile is actually live

A location existing in Wix does not mean it appears on Google — verification
can be pending, the profile suspended, or ownership contested. Call
**Get Voice of Merchant** for the location and act on what Google reports:
wait, verify, comply, or resolve the conflict.

To verify, call **Get Verification Options** for the location. For a business
that serves customers only at their own addresses, an address saved first with
**Update Location** (`"fieldMask": "serviceAreaPostalAddress"`) is
optional and can widen the options: Update Location only stores it in Wix, and
Get Verification Options sends it to Google. Put only the street in
`addressLines` and the city, postal code and country in their own fields. If it
fails, see `INVALID_VERIFICATION_ADDRESS` under Recovery rules.

```http
PATCH https://www.wixapis.com/gbp/v1/locations/{locationId}
```

```json
{
  "location": {
    "id": "<locationId>",
    "serviceAreaPostalAddress": {
      "addressLines": ["<street and number>"],
      "locality": "<city>",
      "administrativeArea": "<state or region, where the country has one>",
      "postalCode": "<postal code>",
      "countryCode": "<two-letter country code, e.g. US>"
    }
  },
  "fieldMask": "serviceAreaPostalAddress"
}
```

Get Verification Options only lists the methods; it verifies nothing. Show
them to the owner and let them pick one, then call **Start Verification** with
that method. For a method that sends a PIN (postcard, phone call, SMS or
email), call **Complete Verification** with the `pendingVerificationId` and the
PIN once the owner has it. A video method is finished on Google's page at its
action URL, not through the API. Verification succeeding does not make the
profile live: call **Get Voice of Merchant** again to check.

## Recovery rules

- **`FAILED_PRECONDITION` with `CONNECTION_NOT_FOUND`:** the site has no
  usable Google connection. Report the setup step and offer the connect flow;
  do not retry the same call.
- **`GOOGLE_API_CALL_FAILED`:** read the carried Google code and description.
  Some failures are permanent (profile suspended, field not editable) —
  retrying will not help; explain instead.
- **`INVALID_VERIFICATION_ADDRESS` from Get Verification Options:** save (or
  re-save) the service-area address once with **Update Location**
  (`"fieldMask": "serviceAreaPostalAddress"`, street, city, postal code and
  country in their own fields), then call **Get Verification Options** once
  more. If it fails again, stop and send the owner to Google Business Profile
  to finish verification.
- **Per-row `googleError` on hydrating reads:** report it per location and
  continue with the rest of the page.
- **Rate limited (`429`):** wait, then retry; interleaved writes share one
  budget per profile.
- **Permission denied:** stop after the first `403` or `PERMISSION_DENIED`.
  Do not retry with other locations, request shapes, or sites, and do not
  search for an alternate API or method. Deleting locations requires the
  site's `GBP_ADMIN` role.

Replying to reviews and adding photos are in
[Reply to Google Reviews and Add Photos](google-business-profile-reviews-and-photos.md).
The same API also covers bulk media uploads, attributes, verification, performance insights, and location admins — load the
specific public method reference needed before constructing a request so field
names, filters, permissions, and errors come from the live contract. Once a
connection state or typed error selects a branch above, do not search or browse
for an alternate API, method, or request shape.
