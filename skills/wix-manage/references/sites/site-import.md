---
name: "Site Import"
description: Imports a store or website from another platform into Wix with the Wix Site Import agent, from the site's URL or from CSV/TSV export files, into a new Wix site or an existing one of any editor (Wix Harmony, Studio Two or Wix Headless). Use whenever the user wants to import, migrate or move a site or store into Wix, names a platform they are leaving (Shopify, WooCommerce, WordPress, Magento, Squarespace, Duda, GoDaddy, Weebly or Square Online, Base44, Lovable or any other), gives a URL to bring into Wix, or wants to check, continue or stop an import; also when another flow is building the site and needs the source store's catalog in it. Covers the catalog and blog, the storefront design, customers and orders, and a source the importer cannot read. Read this first for every such request, and start the import with it: it is the default over wix-replatform, which is only for a user who asks to run the migration on their own computer. Not for copying a site that is already on Wix.
---

# Site Import

A Wix-hosted import agent does the migration. You start it over REST, read its
status, pass the user's messages to it and its questions back, and move it from
one step to the next. Every request to bring a site into Wix starts here,
whether the import creates the site, the site exists already in any editor
(Wix Harmony, Studio Two or Wix Headless), or another flow is building it
right now: the Start call checks the source, and its answer says
whether this recipe goes on or the request goes to another skill. 
**This recipe or `wix-replatform`.** Both move a site to Wix. This recipe is
the hosted import: Wix runs it, and the user needs nothing installed. It is
the default for any request to import, migrate or move a site, and for a
request for the catalog only, even when you can run commands on the user's
computer. `wix-replatform` runs the migration as a project on the user's
computer, with a coding agent. Use it only when the user asks for
`wix-replatform` or for a migration they run themselves, when a
`wix-replatform` project is already under way, or as the
[Run it yourself](#run-it-yourself) route here.

Base URL: `https://www.wixapis.com/site-import`. This recipe is the reference
for these calls: every endpoint and field you need is below, so don't search
the API reference for them.

## Rules for every message

1. **Say only what the API returned.** A step is finished only when the status
   is `DEPLOYED`, and the only link you give is `deployUrl` or one inside
   `message` or `reply`, and the partner link in
   [When the source can't be imported](#when-the-source-cant-be-imported).
   Say what a link opens, and whether the site is
   published, only as `message` says it: never call a site live or published
   on your own.
2. **Plain language.** Write for a shop owner: no JSON, status names, HTTP
   codes, endpoints or ids. The one id you show is `importId`, once, after
   Start. A user who asks how the API works gets the technical answer.
3. **Never answer for the user or for the import.** A question from the import
   goes to the user, and the user's words go to the import as written.
4. **No other site-building capability while an import runs or after it
   fails.** Two exceptions: a flow that is building the site's pages and asked
   for the catalog goes on building them
   ([Catalog only](#catalog-only-into-a-site-another-flow-builds)), and the
   hand-off in
   [When the source can't be imported](#when-the-source-cant-be-imported).
5. **All calls are server-side**, never from a web page or other client code.
   Make the calls with the Wix REST API capability you have, with the full URL.
6. **Never ask for a password, token or key in the chat.** When the import
   needs access to the source store, its question carries a link where the
   user approves it. If the user pastes a secret, don't repeat it and don't
   pass it on.

## The steps of an import

An import runs in steps, in this order. Each step ends in `DEPLOYED`. Tell the
user before Start how long to expect: the catalog takes a few minutes for a
small store and longer for a large one, the storefront design from about 15
minutes for a small site to an hour for one with many pages, and the import
may stop to ask them a question on the way.

| Step | What it brings | When |
|---|---|---|
| Catalog | Public products, categories and blog posts | Always first: Start runs it |
| Storefront design | A copy of the source's pages and design, unpublished, to review in the editor | Right after the catalog, without asking |
| Makeover | A report with a new design for the site. The site itself doesn't change | Only if the user wants it |
| Private data | Customers, orders, and members, coupons and reviews | Only if the user wants it, and only when `sourcePlatform` is `SHOPIFY` or `WOOCOMMERCE` |

What the catalog step brings depends on the platform the source check finds:

| Source | Catalog step brings |
|---|---|
| Shopify, Magento, Duda, GoDaddy Website Builder, Weebly or Square Online, Base44, Lovable | Products and categories |
| WooCommerce | Products, categories and tags, and blog posts with their categories and tags |
| Squarespace | Products and categories, and blog posts with their categories |
| WordPress with no store | Blog posts with their categories and tags |
| Any other site whose pages expose their data | The products, categories and blog posts it can read |
| CSV/TSV files | Products and categories |

No platform is second-class: never tell a user their platform is unsupported
before Start has answered.

A file run (`fileUrls` with no site) has only the first step: there is no
storefront to copy and no makeover. So has an import into a site whose pages
another flow builds:
[Catalog only](#catalog-only-into-a-site-another-flow-builds).

## 1. Before Start

Collect, from what the user already said, and ask only for what is missing, in
one message:

- **The source**: the site's URL, or the URLs of CSV/TSV export files. Pass a
  URL as the user gave it and never judge its platform yourself. A site the
  user says is built on Wix is not a source: importing from one Wix site to
  another isn't supported. Say so and start nothing.
- **The destination**: a new Wix site, or one of the user's existing sites. If
  the user didn't say, ask. A new site is a Wix Headless, Studio Two or Wix
  Harmony site, and the type can't be changed later: when the user named one,
  write it in the `Destination:` line of `request` ("a new Wix Studio Two
  site"), with the business type (store, bookings or other) for Harmony. When
  they didn't, don't ask: the import asks if it needs it. For an existing site, tell them the import writes
  into that site and can add to or replace its content, and wait for their yes.
  Resolve the site they name to its id with
  [Query Sites](query-sites.md); if several match, ask which one. Never guess a
  site id.
- **A site another flow is building**: when a flow that builds a site (Wix
  Headless, Studio Two, Wix Harmony) sent you here for the source's data,
  the destination is that flow's site and the user already chose it: don't ask
  about the destination again, and follow
  [Catalog only](#catalog-only-into-a-site-another-flow-builds).

Start writes to the user's account, so start only once the user gave the source
and the destination. A user who gave the source and asked for a new site in one
message has confirmed: don't ask again. An existing site always needs the
user's yes to the warning above, unless they already said they know the import
writes into it.

## 2. Start

`POST https://www.wixapis.com/site-import/v1/imports`

Into a new site, as an account-level call:

```json
{
  "request": "Source site: https://example-store.com\nDestination: a new Wix site.\nThe user's own words: Move my store example-store.com to Wix, keep the product descriptions as they are.\nStep: the catalog, the first step (the products, categories and blog), as a quick import, without asking. Import what the source has; a missing store or blog is not a reason to stop or ask. The storefront design, the makeover and the private data are later steps: run each only when a later message asks for it.",
  "sourceUrl": "https://example-store.com",
  "destination": "NEW_SITE"
}
```

Into an existing site, make the same call as that site: send the destination
site id in the `wix-site-id` header, or scope the call to that site the way
your REST capability does. Change two things: `"destination": "CONTEXT_SITE"`,
and in `request` the line `Destination: the Wix site this call is made for, an
existing site the user chose. Import into it and never create another site.`

| Field | What to send |
|---|---|
| `request` | Required, 1-20000 characters. The lines above, with everything the user wrote about the import, in their words. Leave nothing out and invent nothing. |
| `sourceUrl` | The source site. Send it whenever the user names a site: it decides which import the call joins. |
| `fileUrls` | Up to 20 http/https URLs of CSV/TSV exports. Makes this a file run: no site is checked and no source login is asked for. With no `sourceUrl`, the set of files identifies the import. |
| `destination` | `NEW_SITE` creates a site, whatever site the call is made for. `CONTEXT_SITE` writes into the site the call is made for; on an account-level call it creates a new site. Always send one of the two. |
| `forceNew` | `true` only when the user asks to import the same source again from scratch. It starts a separate import and leaves the earlier one and its site as they are. The new import is found only by its `importId`: the source's address keeps leading to the earlier one, so tell the user to keep the id. |

Read from the response:

| Field | Meaning |
|---|---|
| `importId` | The one id of this import. Use it in every later call. |
| `supported` | `false`: the source was checked and nothing was started. Go to [When the source can't be imported](#when-the-source-cant-be-imported). |
| `existingImport` | `true`: the account already has an import of this source and `importId` is that one. See below. |
| `sourcePlatform` | What the source check found: `SHOPIFY`, `WOOCOMMERCE`, `WORDPRESS`, `SQUARESPACE`, `MAGENTO`, `GODADDY_BUILDER`, `DUDA`, `WEEBLY_SQUARE_ONLINE`, `LOVABLE`, `BASE44`, `GENERIC` for any other site it can read, `CSV` for a file run. Keep it: it decides whether the private data step exists. |
| `destinationSiteId` | The existing site the import writes into. Empty when it creates a new one. |
| `message` | Text for the user, set when `supported` is `false`. |

Then, by case:

- **Started** (`supported` is not `false`, `existingImport` is not `true`): tell
  the user in two short sentences that the import is under way and give the
  `importId` to keep. Go to step 3. After a `CONTEXT_SITE` Start, first check
  that `destinationSiteId` is the site the user chose. When it is empty or
  another site, the call was not made as that site and the import would
  create a new one: cancel it (step 6, no need to ask), tell the user, and
  start again as the site with `forceNew: true`.
- **Earlier import found** (`existingImport: true`): an account has one import
  and one site per source, so nothing new was started and `request` was not
  delivered. Tell the user you found their earlier import and are continuing
  it. Read its status (step 3). If the user asked for something new, send it
  with [Send a message](#5-send-a-message): the line `The user came back to
  continue this import. Continue it from where it stopped.`, then their words.
  Don't send the step line of a new import.
  When the user chose an existing site now and `destinationSiteId` is another
  site, or the earlier import is `CANCELLED`, don't continue it: tell the user
  the earlier import went to another site or was stopped, and ask whether to
  start a separate one. On a yes, call Start again with `forceNew: true`. When
  the user asked for a new site, the earlier import's site is that site:
  continue it.
- **Not supported** (`supported: false`): see the next section.

### When the source can't be imported

`supported: false` means no import is running. Show `message`: it says why,
and that the user's CSV export files can still be imported, which is a new
Start with `fileUrls`. Offer that first to a user with a store. The `importId` is real but there
is nothing behind it: never send it a message or cancel it. `message` says
which case it is:

- **The site could not be reached** (`message` opens with "I couldn't reach"):
  tell the user, ask them to check that the address is public and the site is
  up, and call Start again when they send an address.
- **The site is on a platform the importer can't read** (`message` opens with
  "I can't import from"): the import ends here. Tell the user the importer
  can't read this site. Then:
  - When a flow that builds the site sent you here, go back to it and say the
    catalog was not imported. It brings the content its own way.
  - Otherwise the other way is rebuilding the site's pages from its URL with
    the skill of the editor the user works in: Studio Two (`wix-studio-two`),
    Wix Headless (`wix-headless-replatform`) or Wix Harmony
    (`wix-harmony-editor`). It brings the pages and design, and no store data
    from the importer. If the user named no editor and no existing site says
    which, ask. Offer it only when you have that skill; on a yes, continue
    with it and follow it, its own conditions included. When you don't have
    it, name the route as something the user can do with an agent that has
    it, show `message` and stop. On a no, stop.
  - Two more routes, offered last and in one sentence: the user runs the
    migration themselves with an AI coding agent on their own computer
    ([Run it yourself](#run-it-yourself)), or hires a Wix partner who does it
    for them, at https://www.wix.com/marketplace/hire. Never name a partner,
    a price or a timeline.
- **Neither opening**: show `message` and ask the user how they want to go on.

A different URL from the user is a new Start.

#### Run it yourself

When the user picks this route and you can run commands and install skills on
their computer, follow the `wix-replatform` skill for the source site. If you
can't, send this prompt in a code fence and nothing else, for the user to paste
into an AI coding agent that runs commands on their computer:

```
I want to migrate my existing website into a new Wix site using the Wix "wix-replatform" skill.

Source site: <source url>
Detected platform: <platform>

If the "wix-replatform" skill isn't installed yet, install it first with npx skills add wix/skills/skills/wix-replatform (needs Node.js). If that fails or the skill still isn't available afterwards, tell me exactly what went wrong and stop.

Then use the skill for the source site above and let it drive the whole workflow (discovery, mapping, setup, import, and the storefront if I choose it). Work in the current folder: name the migration project "<project name>" and keep its files under migrations/<project name>/.

When the skill needs a Wix login, a destination site, source access details, or a decision from me, ask me and wait. Don't make those choices for me, and never print passwords or tokens.

Go step by step and wait for my approval at each checkpoint, unless I tell you to run it in "1-click mode".

The skill's README: https://github.com/wix/skills/tree/main/skills/wix-replatform
```

- `<source url>`: the site as the user wrote it, with `https://` in front when
  it has no scheme.
- `<platform>`: the platform the user named, or `unknown`.
- `<project name>`: `wix-migration-` and the source host without `www.`, each
  run of other characters as one hyphen (`https://www.tuticafe.co.il` gives
  `wix-migration-tuticafe-co-il`).
- For an existing site as the destination, write "a Wix site" in the first
  line and add after the platform line: `Destination: my existing Wix site
  <site id>. Don't create another site.`

### Catalog only, into a site another flow builds

For a site whose pages are built outside the import: a Wix Headless site in
code, a Studio Two site, a Wix Harmony site. The import fills the store's
catalog and builds no pages, while the other flow goes on building them. The
site exists before Start. With Wix Stores already installed, the import writes
into it; without it, the import installs the app, and the app's sample products
stay beside the imported ones.

Start is made as that site, with `"destination": "CONTEXT_SITE"`, and this
text in `request` in place of the `Step:` line, after the source, destination
and user's-words lines:

```
Import the products and categories of <store link> into this site. Use the quick import mode. Public data only: do not import customers or orders, and do not ask for access to the store. Backend only: do not build or change a storefront or any website files; the site's pages are built separately.
```

- The import still asks its questions with `NEEDS_INPUT`, and they go to the
  user as always. Nothing is written before the last one is answered.
- At `DEPLOYED`, `deployUrl` opens the site's dashboard, where the user reviews
  the imported products. It is not the site's address: the pages and their
  address belong to the flow that builds them. Say so in one line.
- Don't send `Copy the storefront design now.` and don't offer the makeover.
  Offer the private data only if the user asks for customers or orders, and
  only for `SHOPIFY` or `WOOCOMMERCE`.
- Then go back to the flow that builds the pages, with what was imported.

This works for every source in the table under
[The steps of an import](#the-steps-of-an-import); for a source with a blog,
write "products, categories and blog posts" in the text. Some sources can't
yet be imported into a site that already exists: the import then says so in
`message`, and you go back to the flow that builds the pages with that.

As an example of what to expect, on Shopify stores of 20 to 60 products the
import asked three questions (the rights to the content, muting the site's
notifications, the import plan), the first within a minute of Start, and
reached `DEPLOYED` 6 to 8 minutes after Start. It wrote products with their
variants, every image, prices and compare-at prices, stock status and the
categories that hold products, kept each product's handle as its slug, and set
the site's currency and locale to the store's. It did not write brands, tags or
pages. Notifications stay muted after the import when the user chose to mute
them.

## 3. Read the status

`GET https://www.wixapis.com/site-import/v1/imports/<importId>?includeRecentActivity=true`

Read every 30 seconds while `status` is `IMPORTING`. Never ask the user whether
to keep checking. In a turn-based chat, end the turn with one concrete update
and read the status again before answering the next message.

| Field | Use |
|---|---|
| `status` | See the table below. |
| `message` | Ready-to-show text: the progress line, the question, the closing summary, the hand-off or the failure. Rephrase it lightly. |
| `options[]` | Suggested answers to a `NEEDS_INPUT` question. The user may also answer in their own words. |
| `deployUrl` | The link of a finished step. Set only with `DEPLOYED`. |
| `reply` | The import's answer to the last message you sent. Empty until it answers. |
| `recentActivity[]`, `todos[]` | What the agent said and did (`kind`, `text`, up to 20, oldest first) and its plan (`content`, `status`, `activeForm`). Use them for progress updates of 1-3 sentences; don't repeat an entry you already covered. |
| `artifacts[]` | Review documents: `id`, `title`, `contentLength`, with `content` empty. |
| `destinationSiteId` | The site the import writes into, once it exists. |

| `status` | What to do |
|---|---|
| `IMPORTING` | Keep reading. Report only news: a platform found, a plan item done. |
| `NEEDS_INPUT` | Show `message` as your own question, with `options` as a numbered list, and ask the user to reply. Send their answer with step 5, then keep reading. |
| `DEPLOYED` | The step that was running is finished. Give `deployUrl` and a short summary of `message`, then go to step 4. Present the link as `message` does: it can be the site's address, its dashboard or its editor. |
| `HANDED_OFF` | The import stopped on purpose and tells the user how to carry on. Show `message` and stop reading. It is neither a success nor a failure. |
| `FAILED` | Lead your next message with the failure and the reason from `message`. Offer to try the step again; on a yes, send `Try again` with step 5. |
| `CANCELLED` | Tell the user the import was stopped. |
| Any other value | Not finished. Show `message` and keep reading only if it says work is going on. |

The first question of a new import is the rights confirmation (`options`:
`I confirm`, `Cancel`). Show it and send the user's answer; never confirm it
yourself.

When `message` names a review document, read it before you ask the user:
`GET https://www.wixapis.com/site-import/v1/imports/<importId>?includeRecentActivity=true&artifactIds=mapping-plan,mapping-gaps`
returns `artifacts[].content` for the ids you list (up to 10; an unknown id is
ignored). Summarize it for the user. They cannot open a file.

## 4. The next step

Send each of these with step 5, then read the status as in step 3. The
status you saw before sending is not the answer: the new step is finished at a
`DEPLOYED` that comes after `reply` filled or the status changed, with a
`message` about that step.

- **After the catalog**: send `Copy the storefront design now.` without asking
  the user. For a file run, skip to the last bullet.
- **After the storefront design**: give the link, then ask one question. For
  `SHOPIFY` or `WOOCOMMERCE`: does the user want a makeover of the site (a
  report with a new design, ready in about 25 minutes), their private data
  (customers, orders and the rest), both, or neither. For any other
  `sourcePlatform`, offer only the makeover.
- **Makeover** on a yes: send `Make a makeover of my store now and send me the
  link to its report.`
- **Private data** on a yes: send `Import the private data now, in 1-click
  mode.` The import asks once, with `NEEDS_INPUT`, for access to the source
  store, with a link where the user approves it. Give the link, and send the
  user's reply once they say it is done.
- **Both**: the makeover first, then the private data, without asking again.
- **Neither**, or nothing left to offer: say what is in the site now, whether it
  is published as the last `message` said, and that they can come back with
  the same address. Call nothing.

After the makeover or the private data, offer the other one if it exists for
this source and wasn't done.

When you pick up an import you didn't start in this conversation, find where
it stands before sending a step: `todos[]` and the closing `message` say which
steps are done. Never send a step that is done or running. When you don't know
its `sourcePlatform`, don't offer the private data; if the user asks for it,
send the message and relay what the import answers. A user who asks for a step in their own words
("now the customers") gets that step. When the `sourcePlatform` the API
returned is neither `SHOPIFY` nor `WOOCOMMERCE`, a request for private data
gets one line: it is available only for Shopify and WooCommerce stores.

## 5. Send a message

`POST https://www.wixapis.com/site-import/v1/imports/<importId>/messages`

```json
{ "message": "Use the blue logo from the About page instead" }
```

This is the one way anything reaches the import: an answer to its question, a
question from the user, a change request, or a next step. It works while the
import runs, at a question, and after a step finished. Send each message once,
as the user wrote it (1-20000 characters). The call returns when the message is
accepted, not when it is answered: keep reading the same `importId`, and show
`reply` when it fills.

Two kinds of user message are not sent: a request for the status (read it with
step 3 and answer) and a request to stop the whole import (step 6). A request to
stop a part, such as "skip the blog", is a message.

## 6. Continue, find or stop an import

- **The user comes back with the URL** ("continue my import of
  example-store.com"), or the `importId` is lost:
  `GET https://www.wixapis.com/site-import/v1/imports?sourceUrl=https://example-store.com`
  returns `importId`. For a file run with no `sourceUrl`, send the same
  `fileUrls` instead. It finds the account's import of that source whoever
  started it, for 7 days after its last activity. Then read its status with
  step 3: `destinationSiteId` there names the site it writes into. When it finds nothing, tell the user and offer a new import as in
  step 1.
- **The user gives an `importId`**: read its status with step 3. Don't call
  Start.
- **Stop the whole import**: ask the user to confirm, because it can't be
  undone, then `POST https://www.wixapis.com/site-import/v1/imports/<importId>/cancel`
  with body `{}`.

An import that wrote into an existing site keeps that scope: make every later
call for it as the same site.

## Errors

| Answer | What to do |
|---|---|
| `SITE_UNIDENTIFIED` on Start or on the lookup | No site and no files were named. Ask for the site's URL or the export files. |
| `INVALID_FILE_URL` on Start | A file URL can't be fetched and nothing was started. Tell the user which link failed and ask for a working one. |
| `400` on Start | `request` is empty or over 20000 characters, a URL is over 2048, or there are more than 20 `fileUrls`. |
| `401`, `403` or `404` with no code on an account-level Start | This connection isn't allowed to start an import. Say so and stop. Don't retry, and create no site another way. |
| `401`, `403` or `404` with no code on a site-scoped call | The destination site isn't reachable with this connection: a wrong id or another account. Say so and stop. |
| `401`, `403` or `404` on a status read after the lookup | The import writes into an existing site: ask the user which site it was and make the call as that site. |
| `IMPORT_NOT_FOUND` on the lookup | No import of that source in the last 7 days. Offer to start one. |
| `409` with `SESSION_EXPIRED` on Send a message | The import can no longer be continued. Offer a new one and, on the user's yes, call Start with `forceNew: true`. |
| `TURN_OWNED_BY_ANOTHER_USER` on Send a message, or a refusal saying the import is running for another team member | The message was not sent. Tell the user a teammate is running this import and to send it again later. Don't resend it yourself. |
| Anything else | Say in plain words that the call didn't work and what went wrong. Don't retry silently, and never say a message was delivered or an import stopped when the call failed. |
