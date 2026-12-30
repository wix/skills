---
name: rp-quick-shopify
description: Runs the bounded deterministic public Shopify catalog quick-import adapter after a qualifying source probe.
---

# rp-quick-shopify

Use only when the router selected this resource for `managementImportMode=quick` and the
source probe identified `shopify` with high confidence. This adapter imports only the catalog
entity graph declared in `quick-mode.json`: public products, collections, product
media, variants, and collection membership. Product tags are read but not created on Wix: they are saved
per product in `quick-mode/deferred-product-tags.json` for a standard import to add. It reads them through the store's **tokenless
Storefront GraphQL API** (`POST /api/<storefrontApiVersion>/graphql.json`, no access token) at the
API version pinned in `quick-mode.json`. One paginated product query carries each product's
variants, images, and collection memberships, so a store with thousands of collections still
needs only a handful of requests. It never uses credentials, a Storefront or Admin access token,
browser extraction, page scraping, app endpoints, or an LLM mapping step.

Run the adapter from the repository root:

```bash
node skills/wix-replatform/resources/rp-quick-shopify/scripts/quick-mode.js preflight <projectDir>
node skills/wix-replatform/resources/rp-quick-shopify/scripts/quick-mode.js plan <projectDir>
node skills/wix-replatform/resources/rp-quick-shopify/scripts/quick-mode.js extract <projectDir>
node skills/wix-replatform/resources/rp-quick-shopify/scripts/quick-mode.js import <projectDir> [--dry-run]
node skills/wix-replatform/resources/rp-quick-shopify/scripts/quick-mode.js request-reverify <projectDir>
node skills/wix-replatform/resources/rp-quick-shopify/scripts/quick-mode.js reverify <projectDir>
```

`plan` also writes `discovery/source-coverage.json`: one `adapter-excluded` row per `excluded[]`
entry, each dispositioned as the adapter's declared exclusion and carrying the committed
`excludedCapabilities` translation from `quick-mode.json` (a target capability, or
`source-scope.<name>` when Wix has none). The plan refuses if that translation is missing, extra,
duplicated or outside both namespaces, and stamps `sourceCoverageContract: 1` in
`quick-mode/plan.json`. `import` refuses to write its completion summary when the plan is
missing or unstamped, or its coverage file is missing or does not reconcile (a declared
exclusion must name an `excluded[]` entry of the committed contract, with its committed
capability); re-run `plan` to fix any of these. The summary carries `sourceCoverage[]` and
`sourceCoverageStatus`.

`preflight` also reads the storefront's `localization` (country, its currency, and language) once,
best effort, and `plan` writes it to `discovery/source-locale.json` (adapter `quick-shopify`).
The storefront API has no time zone, and its country is the storefront's market rather than the store's location.
`preflight` also reads the shop's public `/meta.json` once, best effort, for the store's own country and city.
`plan` records the zone of a one-zone country, or the country's zone named after the store city (Halifax,
Canada → `America/Halifax`), as an inference that setup applies and the cutover confirms. Anything else
(no match, a failed read) keeps the site's own zone (an `unknown` row with an `unresolved` inference), confirmed
at cutover. The time zone is never asked, and never looked up by hand.
Neither read blocks the plan: a failed location read keeps the site's zone; a failed localization
read leaves its currency, language and locale `unknown`.

Setup requires the currency, language and locale; an unresolved time zone keeps the site's zone.
For any other value the storefront does not expose, ask the merchant and edit that field in
`discovery/source-locale.json` to
`{"state":"supplied","value":"<validated value>","evidence":"merchant input","suppliedBy":"<operator>"}`.
Then re-run `plan` and setup. The shared writer preserves a valid supplied value when the new
public capture is still unknown; never substitute a Wix default or guess.

`preflight` pages through the product and collection connections (completing any product whose
variants, images, or collections exceed the first nested page) and stores the capture that
`extract` reuses, before `plan` writes the authoritative quick plan and execution manifest. HTTP
429, 5xx, `THROTTLED`, dropped connections, and hung calls are retried: one first call plus at
most six retries per request, each call time-limited, and every wait (including a server-requested
`Retry-After`, as seconds or an HTTP date) capped at 30 seconds. Any other error is a real answer
and blocks at once. When retries run out, `quick-mode/preflight.json` records a blocked check
with the connection, page, status, error codes and `attempts`. Normal setup discovery/execution and execution approval remain mandatory before
import. An inaccessible (e.g. password-protected), malformed, or changed endpoint is a durable
blocker: do not substitute a browser, credentials, or a different endpoint; create a durable
choice between stopping and standard mode instead. The standard-mode choice must carry this
effect so the CLI applies the user's selection before it resumes:

```json
{"kind":"decision","key":"managementImportMode","choices":{"switch_to_standard":"standard"}}
```

Records are normalized to the storefront-JSON row shape the import consumes (numeric legacy ids,
`body_html`, `variants[].option1..3`, `variants[].available`, `images[].src`), so crosswalks keyed
by Shopify id stay valid across adapter versions. A dry run writes only
`execution/dry-run-completion-report.json`, `execution/dry-run-final-report.md`,
`execution/dry-run-inventory-report.json`, `execution/dry-run-category-capacity.json` and
`execution/dry-run-product-times.json`; it
never creates or changes a live artifact (the live completion, final and inventory reports, the
crosswalk, the limit-recovery log, the capacity file, the import-started marker or a re-check
file), so the router still sends the project to the live import afterwards.

Extraction persists the raw records and membership edges. Only collections that contain at
least one extracted product become categories (`manifest.entities.collection.excludedEmptyCount`
counts the rest): Wix Stores allows at most 1,000 categories per site, including the built-in
All Products category. Import checks that limit against the destination's current categories
before its first write and refuses, naming both counts, rather than creating categories up to
the cap and stranding the remaining memberships. The check counts only categories still to be
created (ones already crosswalked or already on the destination by slug are reused) plus the
built-in All Products category, and records `quick-mode/category-capacity.json`. When it is
`blocked`, nothing was written and the router returns `quick_mode_category_capacity_blocked`:
create a durable choice between `free_destination_categories_and_retry` (the operator frees
categories on the destination, then the import is re-run and rewrites the file as `passed`) and
`stop`. A dry run cannot see the destination, so it applies the same rule with the built-in
category as the floor and reports the real headroom as unknown. Collections left out for having
no imported product are listed by name in the completion report (`excludedCollections`) and the
final report, so the operator can recreate any the merchant still needs. Import uses the shared Stores V3
runtime, durable crosswalks, and checkpoints. The shared writer validates the product option and
variant payload; a record that cannot be represented safely is skipped and reported rather than
collapsed to a different product shape.

Quick mode maps each public Shopify variant's `available` boolean to untracked `inStock`. A variant is in stock
unless the source says it is sold out: a missing or non-boolean value is imported in stock and listed as a
`stock-assumed-in-stock` recovery for the merchant to check.
Products are written by the shared quick product writer (`rp-quick-runtime/lib/quick-products.js`): batched
creates with each variant's stock inline. Quick mode does not read stock back or write it again: the
create applies it (a standard import checks stock against the store). Match returned variants by their
option/choice identities, not response order or SKU. On resume, keep the product crosswalk.

A product that exists on the destination with uniquely correlated variants but fails a field
read-back (for example a description fragment Wix dropped) is still reported as skipped and
listed in the summary's `writtenUnverified.product` (`sourceId`, `targetId`, `name`,
`failedFields`), but it keeps the stock sent with it and its category memberships are written:
both depend only on product and variant identity. The run stays `partial` and the final report lists each such
product under "Products to check". A product whose variants do not correlate one-to-one gets no
stock and no category link, and is reported as a gap.

After the operator fixes or accepts those differences, `request-reverify` records a request
(`quick-mode/reverify-request.json`; refused when the live completion report lists none) and the
router returns `quick_mode_reverification_required` for a finished partial import. `reverify`
(refuses `--dry-run`) re-reads each listed product once with the import's read-back comparison and
only ever reads from Wix. It first stages its complete result in
`quick-mode/reverification-staged.json`, then publishes it by replay — completion report, final
report, then the receipt `quick-mode/reverification.json` — so a crash at any step is finished by
the next routing step without re-reading Wix. Once the receipt matches the request the same
request never routes again; a later fix needs a new request.

The batch create returns the created products, and each is checked against what was sent from that
answer; no created product is read again. Its stock state in that answer is not compared (Wix applies
the inline stock just after it answers). A product the answer does not carry, or one
an earlier run wrote, is read (eight at a time, retrying a transient 404 briefly). When Wix refuses a
whole batch and names the products that caused it, only those are skipped and the rest is sent again
at once; a refusal that names none is split in halves. A failed create is never retried inline,
because resume reuses it by slug. Collections are created one at a time (they share one category tree,
and parallel creates race on it); collection memberships go
through the same writer's link step.

`state/inventory-report.json` accounts for all extracted variants: each written variant as
`sent_with_create` (`checked: false`), and the variants of products that were not written as gaps,
which leave the quick completion report partial.
An empty inventory census is `no-data` with `complete:false`; an extraction count that
differs from its manifest blocks before writes. Dry runs write a separate simulated
inventory report and cannot complete or overwrite a live inventory checkpoint.

Setup scope: the quick setup router verifies the normal setup receipt (including required
notification protection and Stores provisioning). Its deterministic setup plan does not
run an inventory write canary. Do not report inventory grants as preverified from that receipt.
