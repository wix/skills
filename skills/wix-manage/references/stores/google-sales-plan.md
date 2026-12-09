---
name: "Google Sales Plan"
description: "Helps a Wix store sell on Google after it connects through the Google & YouTube or Google Catalog sales channel: a short note on why Google suits the business, then a plan the owner picks from, covering product readiness for Google's rules, cart reminders, YouTube Shorts and a Shopping campaign with Google Ads with Wix. Use when the owner says their store is connected to Google or YouTube, or asks what to do next to sell there. Its product check needs Catalog V3. Doesn't connect the channel or check whether it's connected."
---

# Google Sales Plan

A plan for a store whose products already reach Google Merchant Center, through either of Wix's Google sales channels: **Google & YouTube** (Wix creates the Merchant Center account) or **Google Catalog** (the owner adds the store's product feed to their own Merchant Center). Google shows the products in Search, Shopping, Images and YouTube, and a customer who clicks one buys on the store's own checkout. The plan holds only what can be done for the owner through public Wix APIs.

**Two facts shape the plan.**
- **There is no public API for the sales channels.** Nothing here can connect a store to Google, read whether it is connected, or read what Merchant Center turned down. Take the owner's word that the store is connected; the site's app list doesn't show it, so don't look for it there. The product check below grades each product against Google's published product data rules, on Wix's side. Never tell the owner that Google approved or disapproved a product.
- **Every step is the owner's choice.** Offer the steps, run the one the owner picks, and change nothing until they approve the exact change.

## When to use

- The owner has connected their store to Google (Google & YouTube, Google Shopping or Google Catalog) and asks what to do next, how to sell more on Google or YouTube, or how to get their products seen there.
- The owner asks one step on its own ("check my products for Google Shopping", "make YouTube Shorts from my videos"): run that step only.

Not for:
- **Connecting the store to Google.** No public API does it. Give the link to the channel's page and say the owner connects it there: Google & YouTube is `https://manage.wix.com/dashboard/<siteId>/wix-stores/channel/google`, and Google Catalog is `https://manage.wix.com/dashboard/<siteId>/wix-stores/channel/google-catalog` (both checked on 6 Dec 2026: each opens the page the Sales Channels menu opens for that channel). If a link stops working, send the owner to Sales Channels in the dashboard menu instead.
- An AI-planned content calendar across topics and content types: [Generate a Marketing Plan and Schedule Its Posts](../marketing/generate-and-publish-marketing-plan.md). This plan's posts are a few chosen product videos, as one step of a channel plan.
- A Google Ads campaign with no plan around it: [Create and Launch a Performance Max Campaign](../google-ads/create-performance-max-campaign.md).
- A store on Catalog V1: the product check reads products through the Catalog V3 API, so say it needs Catalog V3 and offer steps 2 to 4 only. Step 3 then writes each Short's text from what the owner says the video shows, with no product as its subject, and step 4 shows the campaign without listing products.

## Flow

1. **Context.** [Read Account or Site Context](../sites/read-site-context.md) for the named site. Take `siteId`, the time zone, the currency and the Wix Stores line of the app list. No Wix Stores: say this plan is for stores and stop. The Wix Stores line shows "Catalog app version: V1" (`installedApps[].catalogVersion` is `V1` when the JSON endpoint was used): drop plan step 1, say why, and skip the products read.
2. **Read once.** Make the four reads in [Reads](#reads), together when a tool can run them in one call. A failed read leaves out what it feeds and never stops the plan. A new store can answer the products read with `CATALOG_V3_SITE_PROVISIONING` while its catalog is still being set up: wait about ten seconds and read again, up to three times, before treating the read as failed. An empty product list right after that answer means the catalog is still being set up, not that the store has no products: keep waiting and reading within the same three tries. A product the owner names that isn't in the read may have just been added: wait about ten seconds and read once more before saying it isn't there.
3. **Write the note** from those reads ([The note](#the-note)).
4. **Show the plan:** the note, then the four steps as one numbered list in that order, each in one line, and how to start ("Reply with a number, or 'start' for the first one"). Use each step's line from [The plan](#the-plan) word for word, with nothing under it, and say nothing about whether a step suits the store yet: a step's caveats, such as a store with no videos, come up only when the owner starts that step.
5. **Run the step the owner picks.** "Start" means step 1. Each step shows its result and asks for approval before any write. After a step, show the plan again and say which step is done.

## Reads

These four calls are verified as written, and each row links its method's reference page, the source to cite for the call. Make them as shown, without searching the docs or reading a method's schema, and in one call when a tool can run them together. The fields each read returns are in its last column. The products query returns every field the product check needs, so never read products one by one.

| Read | Call | Fields used |
|---|---|---|
| Products ([Query Products](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/query-products)) | `POST https://www.wixapis.com/stores/v3/products/query` with `{"fields": ["PLAIN_DESCRIPTION", "MEDIA_ITEMS_INFO"], "query": {"cursorPaging": {"limit": 100}}}`. While `pagingMetadata.hasNext` is `true`, send `{"fields": [...the same...], "query": {"cursorPaging": {"limit": 100, "cursor": "<pagingMetadata.cursors.next>"}}}` | `id`, `revision` (Query Products returns it on every product, checked on a Catalog V3 store on 2026-11-23; send it unchanged in that product's update. If a product ever comes back without one, read it with [Get Product](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/products-v3/get-product), `GET https://www.wixapis.com/stores/v3/products/<productId>`, before its update), `name`, `visible`, `plainDescription` (HTML), `brand.name` (absent when none), `actualPriceRange.minValue.amount` (string), `media.main.image.{url, width, height}`, `media.itemsInfo.items[].{id, image.url, image.width, image.height}` (the first item is the main photo), `createdDate` |
| Orders, last 90 days ([Search Orders](https://dev.wix.com/docs/api-reference/business-solutions/e-commerce/orders/orders/search-orders)) | `POST https://www.wixapis.com/ecom/v1/orders/search` with `{"search": {"filter": {"purchasedDate": {"$gte": "<90 days ago, local midnight, UTC>"}}, "cursorPaging": {"limit": 100}}}`. While `metadata.hasNext` is `true`, send `{"search": {"cursorPaging": {"limit": 100, "cursor": "<metadata.cursors.next>"}}}`. Skip orders whose `status` is `CANCELED` | `status`; per line item, `lineItems[].catalogReference.catalogItemId` (the product's `id`) and `lineItems[].quantity`, added up per product for units sold |
| Business ([Get Site Properties](https://dev.wix.com/docs/api-reference/business-management/site-properties/properties/get-site-properties)) | `GET https://www.wixapis.com/site-properties/v4/properties` | `properties.businessName`, `properties.siteDisplayName`, `properties.description` |
| Customers by where they came from, last 90 days ([Query Semantic Model Data](https://dev.wix.com/docs/api-reference/business-management/analytics/semantic-models/query-semantic-model-data)) | List and Get the model first, then `POST https://www.wixapis.com/analytics/semantic-model/v3/semantic-models/query-data`, as below | One row per source |

The last read, in the site's time zone (see [Query Site Analytics](../analytics/query-site-analytics.md) for how to set `interval`):

```json
{
  "semanticModelId": "<id of the sales model, from List Semantic Models>",
  "interval": { "start": "<90 days ago, local midnight, UTC>", "end": "<tomorrow, local midnight, UTC>", "timezone": "<site time zone>" },
  "fields": ["sales.referrer_source_name", "sales.customers_count"],
  "sort": { "fieldName": "sales.customers_count", "order": "DESC", "nullsLast": true },
  "paging": { "limit": 20 }
}
```

Find the model first, as [Query Site Analytics](../analytics/query-site-analytics.md) shows: [List Semantic Models](https://dev.wix.com/docs/api-reference/business-management/analytics/semantic-models/list-semantic-models) (`GET https://www.wixapis.com/analytics/semantic-model/v3/semantic-models`) and keep the `id` of the model whose `slug` is `sales`, then [Get Semantic Model](https://dev.wix.com/docs/api-reference/business-management/analytics/semantic-models/get-semantic-model) (`GET https://www.wixapis.com/analytics/semantic-model/v3/semantic-models/<id>`) and check that `sales.referrer_source_name` and `sales.customers_count` are among its dimensions and measures. Use the ID and field names those calls return. After the query, check that both fields appear in `results[].fields`: a field that is missing was dropped, so the read failed, and it never means zero customers. With no `sales` model, a missing field or a failed read, the note uses no number. `sales.referrer_source_name` holds values such as `Google`, `YouTube`, `Instagram` or a referring domain. A visit counts toward its last source that was not direct, so the Google row is a floor, never an exact share.

## The note

Three sentences at most, before the steps. It says why Google suits this business. It reads like someone who knows the shop, not like a report.

- Talk about the business: what it makes, who buys, how people find it. Take this from `properties.description`, the product descriptions and the best sellers.
- **Best sellers** are the products with the most units sold in the orders read. With no orders in the 90 days, use the visible products that have a photo, newest first (`createdDate`), and don't call them best sellers or say why they were picked. With no description either, the note says only what the product names show; it never guesses who the customers are.
- Tie one true thing about it to why Google fits (people search for exactly what they want to buy), and end with where to start, in the owner's terms: name a best seller. When the products read was skipped (a Catalog V1 store), name no product: end on the first step instead.
- Use at most one number, and only one about the owner's own customers. The customers-by-source read supplies it when the Google row has at least 5 customers: "60 of your customers in the last three months found you through Google." Below 5, or when the read failed, use no number.
- Never list problems or counts of products that fail (those are the steps), never say the store has had no orders, sales or customers ("no orders in the last three months"), never explain how the channel works, never promise results, and say nothing that was not read in this session.

Example: "People already search for hand-thrown planters by name, and 60 of your customers in the last three months found you through Google. Now your products can show up right in those searches, with the price and photo. I'd start with the Terracotta Planter, your best seller."

## The plan

| # | The line the owner reads | What happens |
|---|---|---|
| 1 | Check that all your products fit Google's rules | [Step 1](#step-1-check-the-products-against-googles-rules) |
| 2 | Turn on cart reminders for customers who leave without buying | [Step 2](#step-2-turn-on-cart-reminders) |
| 3 | Schedule YouTube Shorts from your own product videos | [Step 3](#step-3-schedule-youtube-shorts) |
| 4 | Run a Shopping campaign with Google Ads with Wix | [Step 4](#step-4-run-a-shopping-campaign-with-google-ads) |

The campaign comes last: Shopping ads show only products that pass Google's rules, so an ad on a catalog that fails them wastes money. When the owner picks step 4 while step 1 has not run, run step 1's check first and say how many products the campaign could show.

### Step 1: Check the products against Google's rules

Grade every product with `visible: true` from the products read against these rules. They follow [Google's product data specification](https://support.google.com/merchants/answer/7052112) and its [image requirements](https://support.google.com/merchants/answer/6324350). Check 26 of [Black Friday Readiness Checks](../ecommerce/black-friday/black-friday-readiness-checks.md) shares only the character thresholds below (title 15 to 150, description at least 50) and the brand rule; this step also fails all-caps or promotional titles, descriptions over 5,000 characters, promotional descriptions and the template placeholder, which check 26 doesn't, so the two can disagree on a product. Change the shared thresholds together. Their 15-character title and 50-character description minimums are that check's bar for Google and AI search, stricter than Google's own.

| Rule | Passes when | When it fails |
|---|---|---|
| Price | `actualPriceRange.minValue.amount` above 0 | Ask the owner for the price. Never invent one |
| Photo | `media.main.image` is set, and its `width` and `height` are both at least 100 px (250 px for clothing), Google's minimum | When another item in `media.itemsInfo.items` is an image that size or larger, move it to the front (the first item is the main photo). Otherwise ask the owner for a photo of the product (a larger one when it has only a small one), with no text, border or watermark on it |
| Title | `name` has 15 to 150 characters, isn't in all capital letters, and has no promotional text such as "free shipping", "sale" or "best price" | Rewrite it as what the product is, in 15 to 150 characters, keeping the words people search for |
| Description | `plainDescription`, with tags stripped, has 50 to 5,000 characters, has no promotional text, and is not the template's placeholder (text that starts with "I'm a product description" or contains "I'm a great place to add more details") | Write one from the product's name, its options and `properties.description`, two or three sentences, in the store's language. Never copy the placeholder |
| Brand | `brand` is set | Use `properties.businessName`. When it is empty, ask the owner for the brand name, suggesting `properties.siteDisplayName` unless it is a default name such as "My Site 12" |

Google asks for a barcode (GTIN) only on products whose manufacturer assigned one; this check doesn't grade barcodes, and a handmade product needs none. When the owner asks about barcodes, say so and point them to the variant's barcode in the product page.

Report the result before any write: how many products fit, and the fixes as one list, grouped by kind ("6 products need a fix: 3 descriptions, 2 photos, 1 title"), each with the product's name and the exact change. A fix that applies to most products is one line, not one per product: "No product has a brand. I'll set it to Fern & Clay on all 12." For descriptions, show the first two written in full and the rest by name. Missing prices and photos the owner must supply go below the list as questions. Ask once to save the fixes, with a way to say no ("Reply 'save all', the numbers to save, or 'none'"). When the owner's message already names fixes and says to save them ("set the brand to Fern & Clay and save it"), that is the approval for exactly those: run the check, save only those fixes, and ask about the rest.

Apply only the approved fixes, one product at a time, each with the product's current `revision` (a failed update leaves the product as it was; read it again and retry once):

- **Brand.** Get the brand's ID once with [Get Or Create Brand](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-v3/brands-v3/get-or-create-brand), `POST https://www.wixapis.com/stores/v3/brands/get-or-create` with `{"brandName": "<business name>"}`, and take `brand.id`. Then, per product:

  ```json
  PATCH https://www.wixapis.com/stores/v3/products/<productId>
  { "product": { "id": "<productId>", "revision": "<revision>", "brand": { "id": "<brandId>" } } }
  ```

- **Description.** Send `plainDescription` as HTML, which replaces the whole description (do this only for products whose description failed the rule):

  ```json
  PATCH https://www.wixapis.com/stores/v3/products/<productId>
  { "product": { "id": "<productId>", "revision": "<revision>", "plainDescription": "<p>Hand-thrown terracotta planter with a drainage hole and saucer. 15 cm across, for indoor plants.</p>" } }
  ```

- **Title.** The same call with `"name": "<rewritten title>"`.
- **Photo.** Send `media.itemsInfo.items` with every existing item, each by its `id`, the larger photo first. The array replaces the gallery, so an item left out is removed. See Update Media Only in [Update Product with Options](update-product-with-options.md).

A fix changes the product on the site too, so the site and Google show the same product. After the writes, say what changed in one line per kind, and that Google picks up the changes on its next product feed update.

### Step 2: Turn on cart reminders

Customers who click through from Google buy on the store's own checkout, so a cart they leave is the store's to recover.

1. Find the abandoned-cart automation: `POST https://www.wixapis.com/automations-service/v2/automations/query` with `{"query": {"cursorPaging": {"limit": 100}}}`, and look for `configuration.trigger.triggerKey` equal to `wix_e_commerce-cart_abandonment`. That is the "Checkout abandoned" trigger of Wix eCommerce (`appId` `1380b703-ce81-ff05-f115-39571d94dfcd`), confirmed with Resolve Triggers on a store on 2026-11-23. Before building a new automation, confirm it the same way, as [Build and Manage Wix Automations](../automations/build-and-manage-automations.md) shows; if Resolve Triggers doesn't return it, find the site's checkout-abandoned trigger there instead of using this key.
2. **One exists and its `configuration.status` is `ACTIVE`:** say it's already on, and count the step as done.
3. **One exists and is `INACTIVE`:** ask to turn it on, then follow [Automations Activation Status](../automations/activation-status.md).
4. **None exists:** ask to create one, then build it as [Build and Manage Wix Automations](../automations/build-and-manage-automations.md) shows, with the trigger confirmed in item 1 and one email to the customer.

A reminder reaches only customers who entered their email at checkout. Say so in one line.

### Step 3: Schedule YouTube Shorts

Shorts are made only from videos the owner already has: no API makes a video.

1. **Find the owner's videos:** `POST https://www.wixapis.com/site-media/v1/files/search` with `{"mediaTypes": ["VIDEO"], "rootFolder": "MEDIA_ROOT", "paging": {"limit": 50}}` ([Search Files](https://dev.wix.com/docs/api-reference/assets/media/media-manager/files/search-files)). Each file's `displayName` and `url` (on `video.wixstatic.com`) are what the post needs. No videos: say Shorts need a video of the product, that the owner can upload one in the Media Manager, and stop.
2. **Ask which videos to use**, listing them by `displayName`, at most four, and which product each one shows.
3. Run [Create and Publish a Social Media Post](../marketing/create-and-publish-social-post.md) once per Short, with the plan answering its first questions: the channel is `YOUTUBE` with the `SHORT` type (`youtubeShort`), the subject is the product the owner named, and the video is the file's `url`. That recipe's STEP 2b writes the title and description, and its STEP 4b gives the `channelId`.
4. Plan one Short a week, on Tuesdays at 17:00 in the site's time zone, starting next Tuesday. Check the plan first (STEP 5 of that recipe): when `SCHEDULE_POST` is off, offer to publish the first Short now instead.
5. Show every Short with its video, title and date in one message, and ask once to schedule them. Every `scheduledDate` must be in the future when it is sent.

Not connected to YouTube in Social Media Marketing: follow STEP 4c of that recipe, then continue. That connection is the owner's YouTube channel for posting, separate from YouTube Shopping.

### Step 4: Run a Shopping campaign with Google Ads

A Shopping campaign is a retail Performance Max campaign that serves from the store's Merchant Center products.

1. Say which products the campaign can show: those that passed step 1, by name when there are five or fewer, else the count and the top three best sellers.
2. **Account.** Follow [Install Google Ads and Create an Account](../google-ads/install-and-create-account.md): its STEP 0 finds an existing account, and its STEP 1 checks that the site is eligible (published, Premium plan, connected domain). Not eligible: give that recipe's fixes and stop the step.
3. **Merchant Center link.** When the account has no `merchantCenterAccountId`, ask the owner for their Merchant Center ID (the number at the top of Merchant Center) and link it as "Link a Google Merchant Center account" in that recipe shows. Say that the Merchant Center owner approves the link in Merchant Center before product ads can serve.
4. **The campaign.** Follow [Create and Launch a Performance Max Campaign](../google-ads/create-performance-max-campaign.md) for a retail campaign: `campaignType` `PERFORMANCE_MAX` with `performanceMaxCampaign.feedLabel`, a daily budget from its STEP 4 recommendation, created as a `DRAFT`.
5. Show the campaign (name, daily budget in the site's currency, the products it can show), and ask to launch it. Launch only after a yes, as that recipe's STEP 5 shows, and say Google needs about two weeks to learn before results settle.

## How to talk to the store owner

- **Calm, short and on their side.** One to three sentences per message outside the plan. No exclamation points, no "please", no "sorry". "I" is only for what you checked or will change.
- **Use the names the owner sees in Wix** for what they will open: Google & YouTube, Google Catalog, Automations, Media Manager, Social Media Marketing, Google Ads with Wix. Say "customers", never "shoppers" or "users". No API names, field names or error codes.
- **Real names and numbers from this store**: "3 products have no description: Terracotta Planter, Moss Bowl, Ash Vase."
- **Every approval names the exact change** and gives a way to say no. The reminders, the Shorts and the campaign each get their own yes, even after "save all" in step 1.
- **After each change, say what it was before**, so the owner can ask to put it back.
- **Answer in the language the owner writes in.** Dates, times and money use the site's time zone and currency.

## Guardrails

- Never write without the owner's yes to that change. Reading is free.
- Never invent a price, a product photo, a video, a Merchant Center ID, or what Google approved.
- Never launch a campaign or schedule a Short whose content changed after the owner approved it: show it again.
- A campaign spends the owner's money: launch it only after a yes that names the daily budget.
- Use only endpoints from this recipe or the recipes it links. Anything else is confirmed in the Wix REST docs first.
- Don't ask for what the reads already hold (best sellers, the business name, the time zone). Ask only for what the owner alone knows: a price, a photo, which videos, the Merchant Center ID.

## Common mistakes

| Mistake | Fix |
|---|---|
| Telling the owner Google approved or disapproved a product | The check grades Google's rules on Wix's side; no API reads Merchant Center's verdict |
| Trying to connect the channel or read whether it's connected | No API exists; give the channel page link |
| Making a Short without a video | Shorts use the owner's own videos only; ask them to upload one |
| Launching the campaign before the owner approved its budget | Create it as a `DRAFT`, show it, launch on a yes |
| Creating a Shopping campaign with no Merchant Center link | Link `merchantCenterAccountId` first; product ads can't serve without it |
| Flagging a handmade product for a missing barcode | Google asks for a GTIN only when the manufacturer assigned one |
| Sending a product update without its current `revision` | Read the product, then send its `revision` |
| Sending `media.itemsInfo.items` with only the new main photo | The array replaces the gallery; send every item, reordered |
| Setting `brand.name` on an existing product | Get Or Create Brand, then set `brand.id` |
| Stating the Google number as an exact share | It's a floor: say "at least" or use it as a count of customers |
| Passing a product whose description is the template's placeholder | "I'm a product description…" counts as no description |
| Setting the brand to a default site name | With no business name, ask; never brand products "My Site 12" |
