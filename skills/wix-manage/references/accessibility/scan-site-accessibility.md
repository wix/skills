---
name: "Scan a Wix Site for Accessibility Issues"
description: Run a Wix accessibility scan for a full site, one page, or every page in any supported page collection, including products, blog posts, booking services, events, and restaurant pages. Poll the asynchronous scan to completion, report failed pages separately, retrieve prioritized findings, and use the returned fix guidance to help the user resolve and verify issues.
---

# Scan a Wix Site for Accessibility Issues

## First: check the site the user named

If the user names a site, check it before any other request, including
collection discovery. Read the selected site's display name (step 5 of
[Use one selected site](#use-one-selected-site-for-the-whole-scan)). If it is
not the named site, search the account with
[Query Sites](../sites/query-sites.md) for an exact, case-insensitive
display-name match.

**If no site has that exact name, stop here.** Do not start a scan of the
selected site or of any other site, and do not treat the user's only site as
the one they meant. End your answer with a direct question and wait, for
example: "I couldn't find a site named <name>. The site I can scan is
<selected site's name>. Should I scan it, or which site did you mean?"

Use the public **Accessibility Scans API** to scan one Wix site and turn the
results into an actionable accessibility report. The API reads the site from
the caller's authorization context, not from the request body, so the site a
request is made against is the site it scans or reads.

Starting a scan requires the **Manage Accessibility Scans** permission. Reading
collections or previous results does not prove that the caller can start new
work.

## Use one selected site for the whole scan

A scan ID exists only on the site that ran it. Settle the site before the first
request, then make every request of the scan against it: collection discovery,
Run, every Get poll, the page summaries, and the findings.

1. If the user names a site, check it against the site the conversation
   already selects (a single connected site, a site ID supplied by the
   environment, or the site the user is working in) by its display name, read
   as step 5 says. If
   they differ, or none is selected, find the named site with
   [Query Sites](../sites/query-sites.md) and keep only exact,
   case-insensitive display-name matches. Select the only match; if several
   match, ask the user to choose and wait. If none matches, stop and ask, as
   [the first section](#first-check-the-site-the-user-named) says.
2. If the user names no site, use the site the conversation already selects
   and continue without asking. If none is selected, count the account's sites
   with [Query Sites](../sites/query-sites.md): with one, select it
   automatically; with several, ask the user to choose by name and wait.
3. Make every request against that site. The site is the one the request is
   addressed to, not a field of the scan API: with an account-level
   authorization, address each request to the selected site's ID; with a
   site-scoped authorization, it must be the selected site's. Never put a site
   ID in a request body; the API takes none.
4. Never change sites mid-scan. If Get, page summaries, or findings answer
   not found for a scan ID that Run just returned, the request most likely
   went to another site: repeat it once against the selected site. If it is
   still not found, treat the results as expired. Do not start a new scan for
   it.
5. Read the selected site's name and URL once with the JSON endpoint of
   [Read Account or Site Context](../sites/read-site-context.md):
   `POST https://www.wixapis.com/_api/dynamic-context/v1/dynamic-context` with
   `{"siteId": "<site-id>"}` for an account-level authorization, or `{}` for a
   site-scoped one. Read `sites[].displayName` and `sites[].url` only for the
   entry whose `id` is the selected site's.

## Choose the target

Match the user's words to one target:

| User intent | Target |
|---|---|
| "Scan my site" | Full-site scope |
| "Scan this page" or a specific URL/page | One page, identified by its URL or page ID |
| "Scan all products/blog posts/menu pages/etc." | One supported page collection |

For a generated vertical page, prefer its page URL unless a unique Wix page ID
is already available. The caller never needs to know the page type.

For a collection request, first call **List Accessibility Scan Page
Collections** and match the user's intent to a returned display name. Pass its
`collectionId` unchanged to the scan. Never hardcode a list of verticals or
invent a collection ID: installed apps determine what the site currently
supports.

If the target is ambiguous, ask one short question before starting. An explicit
request to scan, check, or audit is already confirmation to create the scan job.

## Run and read the scan

1. Generate one UUID for this intended scan.
2. Call **Run Accessibility Scan** once and keep the returned scan ID. Reuse the
   UUID only when retrying this exact request; use a new UUID for a new scan.
3. Poll **Get Accessibility Scan** with that scan ID. Wait the response's
   `suggestedPollIntervalSeconds` between reads. Polling ends when the status
   is terminal: `ACCESSIBILITY_SCAN_STATUS_COMPLETED`,
   `ACCESSIBILITY_SCAN_STATUS_PARTIALLY_COMPLETED`, or
   `ACCESSIBILITY_SCAN_STATUS_FAILED` (equivalently,
   `suggestedPollIntervalSeconds` is `0`).
   - Within one tool call, poll for at most about 60 seconds. If the scan is
     still not terminal, return its current progress and poll again in a later
     call.
   - Never start a second poll loop for a scan while one may still be running,
     and never start a new scan to retry a slow one.
4. On `ACCESSIBILITY_SCAN_STATUS_COMPLETED` or
   `ACCESSIBILITY_SCAN_STATUS_PARTIALLY_COMPLETED`, read:
   - the scan summary for totals and executed-rule coverage;
   - **List Accessibility Scan Page Summaries** for every discovered page,
     including clear pages and pages that failed to scan;
   - **List Accessibility Scan Findings** for actionable issues. Follow cursor
     paging for the result set the user requested.
5. On `ACCESSIBILITY_SCAN_STATUS_FAILED`, report the public failure guidance.
   Do not request findings or present the scan as clean.

Use a findings filter when the user asks about one page, rule, severity, or
accessibility category. Do not issue a separate findings request for every page.

## Present actionable results

Check the site before reporting. A page URL belongs to the selected site when
it equals the site's URL, or continues it with `/`, `?`, or `#` (ignore one
trailing slash on the site's URL). Compare the whole URL, not the host alone:
free sites of one account share a host and differ by path. If any page URL
does not belong, these are not the selected site's results: do not present
them. Tell the user which site they asked for and that the scan ran on another
site, then run the scan once more against the selected site with a new
idempotency key. If that scan's page URLs still do not match, report the
site's name, its URL, one page URL that did not match, and stop. If
the site's URL could not be read, name the site and continue.

Lead with the site's name, the scan status, and aggregate totals. Then:

- Report failed pages separately. A failed page with zero findings is
  **unknown**, not clean.
- Prioritize findings by severity, then page and rule.
- For each useful finding, include the affected page and element reference,
  what failed, why it matters, WCAG criteria, remediation summary, and the
  ordered fix and verification steps.
- Use the returned collection and item IDs to identify the owning business
  entity when a generated page must be updated through another public Wix API.
- If `humanInputRequired` is true, explain the decision needed and ask the user
  instead of guessing content, intent, or design.

The scan API reports issues but does not edit the site. Get confirmation before
applying fixes through another API or editor capability. After fixes, run the
same target again with a **new** idempotency key and compare the results.

## Recovery rules

- **Permission denied when starting a scan:** stop after the first `403` or
  `PERMISSION_DENIED`. Do not retry with another URL, request shape, target, or
  site. Explain that the current Wix identity cannot start accessibility scans
  and must be reconnected or authorized with **Manage Accessibility Scans**.
  Never imply that collection discovery means the scan ran.
- **Scan already in progress:** poll the existing scan ID returned by the error;
  do not start a duplicate.
- **Scan state unknown:** read the returned scan ID until its state is known;
  do not start another scan.
- **Rate limited or transient retry:** wait, then retry the same intended run
  with the same idempotency key.
- **Target unavailable:** ask for a valid page or refresh the collection list.
- **Scan size limit exceeded:** never imply the site was fully scanned. Narrow
  the target, preferably into supported page collections, and report the limit.
- **Partially completed (`ACCESSIBILITY_SCAN_STATUS_PARTIALLY_COMPLETED`):**
  return the usable findings and clearly list every failed page and its failure
  guidance.
- **Results expired:** start a new scan only when the user still wants fresh
  results.

Load the current public API reference before constructing requests so field
names, filters, permissions, and error schemas come from the live contract.
