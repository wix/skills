---
name: rp-quick-runtime
description: Shared deterministic runtime every rp-quick-<platform> quick-mode adapter uses - the public reader, the normalized source shape, the batched product writer, target-limit recovery and the final report.
---

# rp-quick-runtime

## Before quick-run

Quick mode imports bounded public data. The adapter's versioned `quick-mode.json` owns its source routes, entity graph, field matrix and exclusions.
Keep destination setup, application installation, the notification safety check, execution approval, shared write runtime, crosswalks and completion accounting.

A Shopify or WooCommerce source, or a WordPress site with no store (`wordpress`: its blog only), into a new site runs as one command, `scripts/quick-run.js`; its exit status ends the run (see After quick-run below). So does a product CSV (`--platform csv --source-file <file>`, `../rp-quick-csv/`), also into the site `config/wix.env` names.

When the user asked you to choose the store's time zone, look for a place on the store's home or contact page before the command.
If it names one, pass its zone as `--time-zone <IANA zone>`; otherwise leave the option out. A zone the store states always wins.

## After quick-run

`completed` (0) ends the import: report `counts`, `message` and the dashboard URL.
`completed_with_issues` (16) also ends it: report the counts and issues.
Then act on the result's `makeover` as `../rp-makeover/` says; when its `next` is `none`, or `ask` without a tool that makes images, stop.
Do not re-route or write a run log, entity attestation or completion receipt by hand.
Do not change the time zone or country after quick-run; cutover confirms them.
A later front-end request starts its own turn from the import's handoff.

Not invoked directly — this is a shared library (`lib/public-read.js`, `lib/source-shape.js`,
`lib/page-reader.js`, `lib/limit-recovery.js`, `lib/quick-products.js`), not a standalone
adapter. Every `rp-quick-<platform>` quick-mode adapter
requires it from its own `scripts/quick-mode.js` and must use it from its first version.

A folder's `quick-mode.json` is its whole registration: `lib/quick-platforms.js` discovers it and
every gate (router, the one command, coverage, regional, the capability layer, finalization) reads
that discovery, so there is no list to add a new reader to. Besides the entity graph the contract
must declare `platform` (matching the folder), `id` (`quick-<platform>`), `crosswalk` and
`sourceUrlKey`. The one thing it cannot grant itself is `auxiliaryTargets` on its product entity --
writing stock or tags beyond the entity's own target needs a matching, hand-reviewed entry in
`execution-capability.js`'s `QUICK_PRODUCT_AUXILIARY`. Platform adapters own source extraction and field semantics; this runtime owns
target-limit enforcement, recovery-ledger aggregation, and the human-readable final report — so a
Wix Stores validation limit never silently turns an otherwise-valid record into an opaque skip.

```js
const recovery = require('../rp-quick-runtime/lib/limit-recovery.js');

const normalized = recovery.normalizeProduct({ sourceId, sku, tagIds });
// normalized.sku / normalized.tagIds are the capped/trimmed values to write;
// normalized.recoveries lists what was capped or trimmed, if anything.
await writeProduct({ ...product, sku: normalized.sku, tagIds: normalized.tagIds });
// Record written_with_loss only after the target write succeeds, and never in a dry run.
if (normalized.recoveries.length) {
  if (!dryRun) await recovery.appendRecoveries(projectDir, adapterName, sourceId, normalized.recoveries);
  recovery.recordRecoveredRecord(summary, normalized.recoveries);
}
// ...after the run:
await recovery.writeFinalReport(projectDir, summary, { dryRun });
```

## Adding a quick platform

A new platform is a folder, a reader and its tests; no shared code changes. The cross-gate test
(`tests/orchestration/quick-platforms-cross-gate-test.js`) discovers the contract and fails on any
step below that is missing.

1. `resources/rp-quick-<platform>/quick-mode.json`: `platform`, `id` (`quick-<platform>`),
   `crosswalk`, `sourceUrlKey`, `minimumProbeConfidence: "high"`, `publicAuth: "none"`, the entity
   graph, `excluded` with its capability translations. A store adapter declares the setup operations
   `clear-install-seeded-catalog` and `apply-deferred-product-tags`, as every store adapter does.
2. `lib/read.js` reads the source through `lib/public-read.js` only, and maps each record with
   `lib/source-shape.js`. A page reader uses `lib/page-reader.js` for resume (`pageCheckpoint`),
   listing pages (`listingPages`), anything the sitemap lists that its route leaves out
   (`unlisted`), and the manifest's `skipped` rows.
3. `scripts/quick-mode.js` answers `preflight`, `plan`, `setup-author`, `extract`, `import` like the
   others. `import` writes through `lib/quick-products.js` with the setup-bound `sweepClient`, calls
   `sweepLateSamples` before categories, saves tags with `deferred-tags.js` into `summary.deferred`,
   reports `pageReader.reportSkipped(summary, manifest)`, and sets the status with the shared rule.
4. Writing a target beyond the product entity's own (stock, tags) needs a reviewed entry in
   `execution-capability.js`'s `QUICK_PRODUCT_AUXILIARY`; the adapter script goes on the reviewed
   caller list in `lib/wix-client-callers.js`.
5. `source-platforms/index.js` lists the platform: an entry with its `displayName`, `kind` and both
   `support` modes (`quick: true`, and `standard` true or false), and a rule that returns
   `supported` on the platform's own markers, a `hint` on one weak marker, and nothing on a
   challenge or error page. A platform the module already recognises but did not import gets its
   modes switched on and its rule moved up among the imported ones. Add a fixture for it to the
   module's tests. The cross-gate test (`tests/orchestration/source-platforms-cross-gate-test.js`)
   fails without the entry. The hosted import service accepts sources by this list, so a platform
   missing from it is turned away before quick mode runs. The contract's `requiredProbeStrategies`
   still names the probe's entity rule.

Three optional contract fields, each defaulting to a public store's answer:

- `sourceInput: "files"`: the source is local files, not an address. The one command takes
  `--source-file <file>` (once per file), records `sourceMode=files_only` and `fileInputPaths`, and
  writes the absolute paths as a JSON list under `sourceUrlKey` in `config/source.<platform>.env`.
- `fileLinks: true` (only with `sourceInput: "files"`): the one command also takes one
  `--source-url <link>` to a file. The adapter's `fetch-link <projectDir> <link>` command downloads
  it once into the project through the shared public reader, before any Wix access, and prints
  `{ status: 'saved', path }` or `{ status: 'refused', reason, message }` (exit 12, a `blocked` stop).
  The saved copy is then read as `--source-file <path>`.
- `existingSite: true`: the run may write into a site that already exists. When `config/wix.env`
  names `WIX_SITE_ID`, the one command records `targetSiteStrategy=existing_site` and needs
  `--mute-notifications on|off` (the existing-site question) instead of `--site-type`.
- `unstatedRegional: "site"`: a currency, time zone or language the source does not state stays the
  site's own, and records are priced in the site's currency. The plan's locale check asks for none,
  setup keeps each such value, and the import is not held for a kept currency.

## Reading a public source: `lib/public-read.js`

The only network path a quick adapter uses for a public page source. GET -- plus, for an adapter
whose contract declares one path, a POST to that one path for a public API that answers no other way
(see below) -- a browser
User-Agent, at most two requests a second, the host's own `robots.txt` `Crawl-delay` and `Disallow`,
a retry for a 429 (after `Retry-After`, up to ten minutes) and for a 5xx (1s/2s/4s), and a
loopback/private/link-local guard on the origin, over `lib/public-source-fetch.js`'s DNS-pinned
transport.

```js
const { createReader } = require('../rp-quick-runtime/lib/public-read.js');
const reader = createReader({ origin: sourceUrl });
const home = await reader.text('/');
```

The policy is not configurable: an adapter cannot switch robots off, raise the pace or send its own
headers (so no cookie, token or API key). An adapter whose platform needs more extends this module
for every adapter, in its own reviewed change.

**The POST exception.** A reader created with `postPath` may POST to that one path, and to nothing
else:

```js
const reader = createReader({ origin: sourceUrl, postPath: '/graphql' });
const answer = await reader.postJson({ query }, { headers: { Store: 'default' } });
```

`Store` is the whole header allow-list and its value must be a plain token, so a header value cannot
smuggle a second header; `Content-Type: application/json` is added by this module. Any other header,
any other path and any other method are refused by name, in `request()`, so no call style sails past
the check. Everything else -- robots.txt, the pace, the retries, the stop rule, the private-host
guard -- is the GET path's, unchanged, and a redirected POST is never re-sent. Quick Magento is the
first adapter to use it.

**The stop rule.** A 403, a Cloudflare or other challenge, a CAPTCHA interstitial or an AWS WAF answer throws
`BlockedError` on the first response, carrying the host, the status and the signal. It is never
retried, the User-Agent is never varied to get around it, and no proxy is ever used. An adapter turns
that into a `blocked` preflight naming the host. A path the site disallows throws `DisallowedError`
before the request is sent. A host asking for a wait longer than ten minutes throws `RateLimitedError`
with the wait named. Stopping is a result; evading is not one this project takes.

## The source shape: `lib/source-shape.js`

One record shape every adapter produces, and the bridge from it to the payload quick mode already
writes (`rp-target-wix`'s canonical product, then the batched writer below). An adapter fetches and
maps; it owns nothing downstream of that.

```js
const shape = require('../rp-quick-runtime/lib/source-shape.js');
const slugCounts = shape.countSlugs(productRows);
await quickProducts.importQuickProducts({
  /* ... */ rows: productRows,
  slugOf: (row) => shape.uniqueSlug(row, slugCounts),
  nameOf: (row) => shape.text(row.name), // matched against products already on the store
  build: (row) => shape.productPayload(row, { slugCounts, tagIds }),
});
```

`inStock` is three-valued on purpose: `true`/`false` mean the source stated it, `null` means it did
not. A `null` is written in stock **and** recorded as `stock-assumed-in-stock` in
`execution/quick-limit-recoveries.ndjson` (source and variant id); the one command's closing review
counts those variants and asks the merchant to check their stock. No report lists them by product or
Wix id yet. Never convert "I could not tell" into `true`.

Anything the source does not state is left out, never defaulted — no guessed price, currency, date or
tag. `money()` returns nothing for a price with no digits in it ("Free", "POA"): a label is not zero.
A sold-out variant stays visible and out of stock; only the source's own `visible: false` hides it.

`normalizeProduct` applies the two verified Stores limits deterministically: caps `tagIds` at
`STORES_PRODUCT_TAGS_MAX` (first-seen source order, extras omitted) and trims `sku` to
`STORES_SKU_MAX` Unicode-safe characters with a stable source-ID-derived suffix so a trimmed SKU
stays unique. Every cap/trim is reported back in `recoveries[]`, never applied silently.

`appendRecoveries` ledgers each recovery to `execution/quick-limit-recoveries.ndjson` under the
adapter's own name, tagged `outcome: written_with_loss` — the durable record of what was
preserved versus lost, per source record. Call it only after the target write succeeds.

`recordRecoveredRecord` increments `summary.recovered` once for the written source record and
increments `summary.recoveryCounts` once for each recovery event on that record.

`writeFinalReport` renders `execution/quick-mode-final-report.md`: a count of records imported
with deterministic recovery plus a per-recovery-code breakdown, so the operator gets a compact,
actionable account instead of a bare skip count. It adds a "Collections not migrated" section
from `summary.excludedCollections`, a "Products to check" section from
`summary.writtenUnverified.product`, and an inventory pointer when `summary.inventory` is set.
With `{ dryRun: true }` it writes `execution/dry-run-final-report.md` instead and sets
`summary.finalReport` to that path, so a dry run can never overwrite or stand in for the live
report. A dry run must write no live artifact at all (report, ledger, audit log, crosswalk or
marker); adapters skip those writes when `dryRun` is true. `writeFileAtomic` (temp file, then
rename) is the shared way to publish a report that a crash must not leave half-written.

## The shared product writer

Both adapters write products through `lib/quick-products.js` (`importQuickProducts`, one call per run).
The adapter keeps only its source reading and its mapping of a source row to a Wix product (`slugOf`,
`build` -> `{ payload, canonical, recoveries, name }`, `verify` -> `{ receipt }`). Categories and
blog posts stay in the adapter, one create per request. Product tags are not created in quick mode:
`lib/deferred-tags.js` (`saveDeferredProductTags`) saves each product's source tag names in
`quick-mode/deferred-product-tags.json`, the summary records `deferred.product_tag`, and the review and
final report say they are saved for the standard import (not an issue). A standard continuation adds
them with `scripts/quick-deferred-tags.js` (quick setup operation `apply-deferred-product-tags`,
`applyDeferredProductTags`), which a merchant who stays on quick mode can also run on its own. The writer does the rest, the same way for
every adapter:

- **Identity first, over every row.** The store's catalog is read once. A product that was on the store
  before this import is never taken over: a row that would land on it is held and reported as a
  collision. Two rows that land on one Wix product are both skipped. A product an earlier run created
  but did not write down is found by its slug and adopted, never created twice. A product confirmed by
  an earlier run is a `product_candidate` again until this run's read-back confirms it as `product`.
- **Batched creates.** Products go to the bulk create (`bulkCreateStoresProductsWithInventory`) in
  batches closed by every per-request cap at once (`BULK_PRODUCT_LIMITS`, `storesProductBulkCost`): 100
  products, 1,000 variants, 100 options, 100 modifiers, 100 info sections. A product over a cap on its
  own is skipped as `Product exceeds bulk limits` and never sent. Each product's answer is used only
  when it correlates by its original index: a refused product is skipped with `code: message` and the
  rest land; an index with no detailed answer is `Unresolved bulk product result`, never counted as
  written (the next run adopts it by slug if Wix created it). One refused product never costs its
  batch: a product with two variants of the same option choices is skipped as
  `DUPLICATE_VARIANT_OPTION_CHOICE` before batching (Wix would refuse the whole request), and a
  whole-request validation refusal (a readable 4xx other than 408/429) is split in halves and resent
  until the refused product is alone. Wix compares option choice names across a request ignoring
  case, so products whose choices differ only in case ("QUEEN", "Queen") go in different batches; a
  product refused inside a batch with `INVALID_ARGUMENT` (or no code) is sent once more alone, and
  that answer is final. A batch that fails as a whole for any other reason (timeout, rate
  limit, server or network error) is not split and skips every product in it. One create is in flight at a time; the next batch's create goes out while the last
  one is still being read back, after that batch's candidates are saved.
- **A refused batch is resent without the products Wix names.** A whole-request 400 that names
  products (`products[1].name`), or a 428 repeated choice whose product can be found, skips the
  named products with Wix's reason and sends the rest once more; only a refusal that names no one
  is split in halves.
- **Stock sent with the create, not checked.** Each variant's stock goes with the create
  (`inventoryItem`). Quick mode does not read stock back or rewrite it: `state/inventory-report.json`
  has `mode: 'sent_with_create'`, `checked: false`, one `sent_with_create` row per variant sent, and
  the variants of products that were not written as `decision-needed` gaps. A product whose stock the
  create's own answer (`inventoryResults`) reports as failed is written, but its variants are gaps too
  (all products of that request when the failure names none). A standard import checks stock against
  the store.
- **The create's answer is the read-back.** The bulk create asks for the products back
  (`returnEntity: true`, `fields: [MEDIA_ITEMS_INFO, PLAIN_DESCRIPTION]`), and every field sent is
  compared against the returned product (`productReceipt`); its out-of-stock state is ignored. Only
  a product the answer does not carry, and a product from an earlier run (adopted or a
  `product_candidate`), is read with `getStoresProductForVerification`, eight in flight
  (`READ_WORKERS`), retrying a short-lived 404, and a 429 or 5xx after Wix's Retry-After or
  1 s / 2 s / 4 s before the product fails. Tags are not compared when none are sent. A product that
  differs keeps its stock and links, is listed in `writtenUnverified.product`, and makes the run
  `partial`.
- **Category links, eight calls at a time.** Links are grouped by product, at most 50 categories per
  call, eight calls in flight (`LINK_WORKERS`), with the same 429/5xx retry. With the product's own
  client (no `linkClient`), a product's links go out as soon as its read-back confirms it; a separate
  link client is bound after the product step. Reads and links together stay at 12 requests in
  flight or fewer. Every per-category answer is checked: a refused link is listed under `skipped.<link entity>`
  with `category link refused: <code>` and makes the run `partial`; one that already exists counts as
  done. Each confirmed link is remembered on its own, so a resume sends only the rest.
- **Checkpoints per batch step, atomic.** The crosswalk is saved after each batch's creates, after its
  read-backs and after the links, always through `writeFileAtomic`.
- **Timing.** Every live import rewrites `quick-mode/product-times.json`: per phase (`catalog`,
  `create` with its `batches`, `bisectionRequests` and `retryRequests`, `readBack`, `links`, `stock`) its wall-clock span (phases overlap) and the
  HTTP attempts it made (`clientRetries` of them the client's own 429 resends), plus `totalMs` for the whole product step
  and a run-level `requests` block (`wire`, `clientRetries`, `rateLimitWaitMs`). A dry run sends nothing, records the batch plan under `productBatches` in its
  completion report, and writes `execution/dry-run-product-times.json` instead.

`lib/import-progress.js` holds three more shared pieces. Each adapter's `import` first calls
`assertQuickImportAdapter`, which fails unless the plan and extract manifest both carry exactly
the loaded contract's `{ id, version, fingerprint }`. It then calls
`writeQuickImportStartedMarker(projectDir, plan.adapter)` before its first destination write.
It is skipped on a dry run and never rewritten on resume; concurrent first attempts publish
one marker (temp file, then a no-replace hard link). It writes
`state/quick-import-started.json`, which the router reads as evidence of an interrupted import.
`validateQuickExecutionManifest` is the router's check of the manifest that `plan` writes.

## One command for the whole quick path

For a Shopify or WooCommerce source, or a WordPress site with no store (its blog only), and a new site, run the whole quick path as one command, with no
model turn between its steps. It needs only the source address, the platform and the site type, asks
nothing else, and ends with a short review of what was imported. **On a new project, ask the rights
question first** (start telemetry, ask, log the answer; `resources/rp-project-intake/`), and run
this command only after the user confirms:

```bash
node skills/wix-replatform/scripts/quick-run.js <projectDir> --source-url <url> --platform shopify|woocommerce|wordpress --site-type <type>
```

The import step ends by writing `execution/review/migration-handoff.json` through the shared handoff writer (the apps
that landed, and the names of the products the run wrote under `onSite`), so a front-end copy that follows can see what is
on the site. Products whose fields differ on Wix and refused category links reach it as `operatorActions` rows
(`quick-products:fields-differ`, `quick-products:category-links-refused`, `quick-products:images-missing`) naming each Wix id and name, built from the
completion report by `attachProductActions` (Shopify names the category by its collection title). Each row's
`importOperatorPrompt` is shown in `migration-handoff.md` as a copyable prompt marked **Requires Import Operator**. For a partial import it is best effort and a failure prints a `warning`; clean runs require a fresh handoff to finalize. A dry run writes none; a `no-data` run writes the handoff with no products after the site/apps check.

**Site branches.** For a new site, `--branches` accepts only `studio2,studio2`, `studio2,studio2,studio2` or `harmony,studio2`.
Other lists stop with `needs_input` before setup. Use `--site-type` for one design.
The first type is the site and replaces `--site-type`: the data and its
front end go there, exactly as without the option. Each next type becomes a branch of the same site, sharing its data.
Specify the list when starting a new site. Existing sites reject the option, and rerunning a completed import
does not add a branch plan. A store makeover's branch is not listed here: `site-branches.js add` puts it on the list when
its design is ready (`../rp-makeover/`, "The makeover branch").

1. Run `quick-run.js … --branches <list>`. Its result lists the branches.
2. Finish the original front end. For Harmony, keep the mirror and media ledger in `frontend/capture/`
   as described in `wix-harmony-editor`. For Studio 2, complete read-back.
3. `node skills/wix-replatform/scripts/site-branches.js create --project-dir <projectDir>`: one Branches API call per
   branch. A Wix error stops it and is printed as Wix gave it (status, code, message, request id) with the branches made
   so far: show it to the user as is; do not retry with other settings or work around it. Running it again continues.
4. For each branch `n`: `site-branches.js prepare --project-dir <projectDir> --index <n>` sets up
   `<projectDir>/frontend/branches/<n>/`, the branch's own folder (its own state, the site's shared data, and the first
   copy's captures, menus and media log). Build that branch's front end with its type's tool on that folder, from the
   first copy: reuse its pages, text and pictures; read the source only for what the first copy does not have, and
   say which pages you read. Studio 2: `studio2-site.mjs … --project <projectDir>/frontend/branches/<n>`, skipping
   `capture` when `frontend/capture` is already there. Export the branch separately. A Studio 2 branch made after a
   Studio 2 first copy already holds that copy: compare its export (`frontend/studio2/packages/site-app/src`) with the first
   copy's read-back (`<projectDir>/frontend/studio2-readback-*/site/packages/site-app/src`, `diff -r`) and, when they
   match, keep it and only check, import and read it back. Never copy the first workspace's files over it: that renames
   every element id and exceeds the ten-page round. Reuse Wix image IDs from the
   original workspace or Harmony media ledger. On a tool error, stop and show the unchanged status, code,
   message and request ID with the branches made so far.

   **A Studio 2 branch built from a coded design** (a store makeover prototype, or a site made with Claude Code or
   Codex): `site-branches.js prepare --project-dir <projectDir> --index <n> --design <built folder|https address>`
   instead. It gives the branch its own capture (nothing linked from the first copy), records the design and names the
   branch "Makeover"; a rename Wix refuses is printed under `rename`: tell the user, and go on. A copy already built in
   that branch's folder is moved to `frontend.copy` (printed as `setAside`), never deleted. Then follow
   `wix-studio2-editor`'s COPY-FROM-DESIGN.md on that folder. Only a Studio 2 branch of a Studio 2 site takes a design: with `harmony,studio2`, say so before the import starts.
5. Once every design is complete and each Studio 2 read-back passes, run
   `node skills/wix-replatform/scripts/site-branches.js finish --project-dir <projectDir>` to record the
   merchant's pending choice in `orchestration/branches.json`. Tell the user which branch holds which front end (name and id) and that each is reviewed by switching to that
   branch in the editor.

No branch is made the default, and nothing is published.

It runs to the end with no time limit. From a tool that has its own time ceiling, pass `--budget-seconds <n>` (at least 120, the supported minimum, and just under that ceiling): the command then stops cleanly with `in_progress` and the same command continues it. The import needs 100 s left after the earlier steps; the supported minimum adds estimated headroom and does not guarantee a fresh app install will finish. Its JSON `status` and exit code say what to do next: `completed` (0) and `completed_with_issues` (16) end
the run (report `counts` and `message`; this is not an acceptance); `needs_input` (11) names the missing
flag; `blocked` (12) and `failed` (13) carry the reason; `in_progress` (15, only with `--budget-seconds`) means run the same command
again; `auth_expired` (75) needs the Wix login renewed first; `needs_agent` (14) means continue with the
step-by-step path from the router's own answer; the step-by-step commands stay the fallback.
