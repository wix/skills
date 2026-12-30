---
name: wix-manage
description: "REST recipes to configure and manage a Wix site's business solutions — stores, bookings, donations, payments, CMS, and more — and to publish HTML, CSS and JavaScript files as a live Wix site, with or without a Wix account. Open the matching recipe for the exact endpoint, method, and payload before calling — never guess a Wix API, never write Wix dashboard URL from memory. Routes to: automations, aria-routines, stores, bookings, donations, get-paid, CMS, collaborators, contacts, forms, media, multilingual, app-installation, custom-apps, pricing-plans, restaurants, ricos rich-content, sites, studio-workspace, blog, calendar, domains, events, site-properties, ecommerce, marketing, online-programs, faq, premium, google-ads, google-business-profile, analytics, accessibility, seo, dashboard-navigation."
compatibility: Requires Wix REST API access (API key or OAuth).
---

# Management Recipes Index

> **Standard call shape for every curl example across these recipes.** The `<AUTH>` placeholder in example curls is shorthand for the `Authorization` header only; body-bearing calls also need `Content-Type: application/json`.

## What Are Management Recipes?

**Management recipes are for REST API operations** that configure, set up, and manage Wix business entities on your site. These recipes use REST API calls and are designed for:

- **Site setup and configuration** — Initial setup of stores, bookings, payments, and other business apps
- **Entity management** — Creating, updating, and deleting products, services, staff members, pricing plans
- **Administrative operations** — Bulk updates, contact labeling, data migrations
- **Backend integrations** — Server-to-server automations, webhooks, data synchronization

These recipes do NOT cover frontend development or SDK usage for displaying data to users.


---

## App Installation

### [Install Wix Apps](references/app-installation/install-wix-apps.md)
Installs Wix apps on a site using Apps Installer API. Covers enabling Velo (Wix Code), app installation, and common app definition IDs.

### [List Installed Apps](references/app-installation/list-installed-apps.md)
Lists all apps installed on a site using Apps Installer API. Useful for verifying app installations before making API calls and diagnosing authorization errors.

### [App Management Dashboard Navigation](references/app-installation/app-installation-dashboard-navigation.md)
"Builds direct links to the app-management dashboard pages on manage.wix.com — the App Market and the installed-apps management page. Pairs installed apps with the List Installed Apps read API. Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

### [Add Third-Party Apps to a Wix Headless Site](references/app-installation/add-third-party-apps-to-a-headless-site.md)
"Adds App Market apps to a Wix Headless site for needs Wix's own business solutions don't cover, such as a cookie consent banner, reviews, email and SMS marketing, ads tracking or print on demand. Lists the partner apps recommended on headless, installs the app through the Apps Installer API, hands the owner the setup step only the app's own panel can do, adds the marker element a widget needs in the custom frontend, and checks the result on the live page."

---

## Custom Apps

### [Use App Tools](references/custom-apps/use-app-tools.md)
"Discovers and runs app tools, the actions and lookups that apps installed on a Wix site expose to AI agents, for example converting a price with a pricing app or tracking a package with a shipping app. Covers listing the site's app tools, choosing one by its description, and running it with a payload built from its input schema. Use when the user asks for something an installed app provides rather than a built-in Wix feature, asks what their apps can do, or names an app or app tool."

---

## SEO

### [Manage a Wix Site's SEO Tags](references/seo/manage-seo-tags.md)
Read and update SEO titles and tags at the right level, set the focus keyword of a page, product, blog post, or booking service, and publish static-page SEO changes. "Change my site's SEO title" names no page, so its default is one question and no write, also under instructions to work autonomously or pick defaults: ask whether the user means the homepage, a specific page, or a page-type pattern, with no API call; site-level tags accept meta tags only, never titles. Discover item IDs and pattern variables, preserve existing tags, and report resolved tags with their sources.

### [Manage URL Redirects on a Wix Site](references/seo/manage-url-redirects.md)
"Retrieve, create, and delete URL redirects on a Wix site using the public SEO Redirects API. Covers exact and group redirects, language-scoped redirects for multilingual sites, bulk creates of up to 100 and bulk deletes of up to 500, and the change flow for a redirect that already exists. This API has no query, search, or update method: List Redirects is the only read-many. Redirects do not chain, so creating one that points at a path another redirect starts from permanently deletes that other redirect; list and check before every write."

### [Manage Google Search Console for a Wix Site](references/seo/manage-google-search-console.md)
"Connect a Wix site to Google Search Console and drive its setup through the public GSC Connection and Site Readiness APIs: check connection and readiness, start the Google authorization, verify ownership, add the property, submit the sitemap, request indexing, read search performance, run URL inspection, recover a stale connection, or disconnect. The site owner authorizes in their own browser via a single-use connect URL."

### [Generate AI SEO Suggestions for a Wix Site](references/seo/manage-seo-suggestions.md)
"Generate AI-written SEO text for a Wix site through the public Tag Suggestions and Page Optimization APIs: title tag and meta description options for a page, store product, or blog post, alt text for the images of a page, store product, or blog post (one image or up to 20 per call), corrected heading levels for a page's headings, and a whole-page rewrite of title, description, headings, and body text aimed at the page's focus keyword, returned as before/after pairs. Use it whenever the user asks what title, meta description, or alt text would rank well or perform better in search, asks for SEO or Google-friendly wording for a page, product, blog post, or listing (including one they are about to create), or wants to improve, optimize, audit, or write the SEO text of a page or the homepage: Wix's AI writes the texts. Suggestions are returned for review; applying one is a separate SEO tags write."

### [Look Up Keyword Search Volume and Competition for a Wix Site](references/seo/get-keyword-search-volume.md)
Look up how often people search for a keyword and how much advertisers compete for it, through the public Keyword Metrics API: monthly search volume and a 0 to 100 advertising-competition index for up to 10 keywords per call, for a chosen country. Use it whenever the user asks how popular, searched, or competitive a keyword or phrase is, wants to compare candidate keywords, or wants to pick which keyword a page, product, or blog post should target based on search demand. The API returns search-demand numbers only: it does not suggest new keywords or Google Ads keyword themes (for those, use Get AI Campaign Suggestions) and does not change the site.

---

## Accessibility

### [Scan a Wix Site for Accessibility Issues](references/accessibility/scan-site-accessibility.md)
Run a Wix accessibility scan for a full site, one page, or every page in any supported page collection, including products, blog posts, booking services, events, and restaurant pages. Poll the asynchronous scan to completion, report failed pages separately, retrieve prioritized findings, and use the returned fix guidance to help the user resolve and verify issues.

---

## Analytics


<details>
<summary>Internal skills (loaded by Answer Questions About a Site's Numbers — do NOT use directly)</summary>

</details>

### [Query Site Analytics](references/analytics/query-site-analytics.md)
Retrieve a Wix site's analytics through the Semantic Model API. Covers listing semantic models, inspecting a model's schema (measures, dimensions, parameters), and querying model data with a required time interval, filters, sorting, paging, and human-readable formatting.

### [Analyze Site Speed and Core Web Vitals](references/analytics/analyze-site-speed.md)
Report how fast a Wix site is for its real visitors — the Core Web Vitals (LCP, INP, CLS) and FCP, per device, with ratings, the slowest pages and days, and a link to the Site Speed dashboard — from the site's own analytics, for Wix sites and Wix Headless sites alike.

### [Analytics Dashboard Navigation](references/analytics/analytics-dashboard-navigation.md)
"Builds direct links to Wix Analytics dashboard pages on manage.wix.com — highlights, reports, per-domain overviews (traffic, behavior, sales, marketing), and performance insights/benchmarks. Pairs analytics data with its read API so you can answer a question via API and hand back a 'see it in your dashboard' link. Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

---

## Blog

### [How to Create Blog Posts](references/blog/how-to-create-blog-posts.md)
Writes new blog posts for a Wix site and saves them as drafts or publishes them, using the Blog Posts API. Covers planning a post from the user's request and the site's business, language and location, writing it as Ricos rich content, adding images through Media Manager, resolving the required author memberId (including creating an author member when the site has none), category and tag assignment, and bulk post creation.

### [Find and Update Blog Posts](references/blog/find-and-update-blog-posts.md)
"Finds a site's live blog posts and changes existing posts and drafts through the Wix Blog REST APIs. Covers looking up published posts by title, publish date, category or tag (including the newest and the first post ever), editing an existing post (adding or changing a sentence, paragraph or link in its text, its cover image, excerpt, categories and tags), publishing a draft, moving a live post back to drafts, and deleting or restoring posts. Use whenever the user names a post that already exists on the blog: to find it, change its content, publish, unpublish or delete it; writing a new post is How to Create Blog Posts."

### [Blog Dashboard Navigation](references/blog/blog-dashboard-navigation.md)
"Builds direct links to Wix Blog dashboard pages on manage.wix.com — posts list (published and draft tabs), categories, tags, writers, comment moderation, blog analytics, monetization, and settings. Pairs each main Blog entity with its read API so you can fetch an entity and hand back a 'view it in your dashboard' link. Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

---

## Bookings

### [Google Bookings Plan](references/bookings/google-bookings-plan.md)
Helps a Wix bookings business get booked from Google once clients can book it from its Google listing: a short note on why Google suits the business, then a plan the owner picks from, covering replies to Google reviews, a review-request email after each session, photos of the owner's work on the Google Business Profile and a local ad with Google Ads with Wix. Use when the owner says clients can book them from Google, or asks how to get more bookings from Google or Maps. Doesn't connect the booking channel or check whether it's connected.

### [Booking Service Policy Setup](references/bookings/booking-service-policy-setup.md)
Sets up booking policies, cancellation rules, and waitlist configuration using the Booking Policies API — query for the (default) bookingPolicy entity, then PATCH it with its revision. Covers cancellationPolicy, reschedulePolicy, booking-notice limits, waitlistPolicy, and participants limits — e.g. "customers can cancel up to 24 hours before".

### [Bookings Staff Setup](references/bookings/bookings-staff-setup.md)
"Creates staff members and configures custom working hours using Staff API + Calendar Events API. Critical two-step process: create staff → assign schedule → create working hours events."

### [Create and Update Booking Services](references/bookings/create-and-update-booking-services.md)
"Creates and updates Wix Bookings services of every type — appointments, classes and courses — from a plain request such as 'a 60-minute consultation for $75', 'a yoga class for 12 people every Tuesday' or 'a 6-week photography course'. Covers choosing the service type, defaults for what the request leaves out, pricing (free, fixed, free-to-paid), staff, capacity, duration, categories, visibility, images, scheduling class and course sessions on the calendar, and changing existing services."

### [Check Bookings Availability (and Diagnose Issues)](references/bookings/diagnose-availability-issues.md)
"Answers whether an appointment-based Wix Bookings service currently has bookable availability — the primary question — and diagnoses the cause only when there's no availability or the owner asks why. To diagnose, first rules out service-level blockers the availability endpoint can't see (service hidden, online booking off), then runs DiagnoseAvailability for ordered, machine-readable staff/setup reasons, with a manual fallback for booking-policy and capacity causes. Use when someone asks whether a service has availability, or why a service shows no times / customers can't book it."

### [End-to-End Booking Flow](references/bookings/end-to-end-booking-flow.md)
Books and settles appointments, classes and courses with the site owner's credentials — an operator managing bookings, or server-side code booking as the owner. Covers service discovery, availability with Time Slots V2, creating the booking, and settling it by direct confirmation or by taking payment through eCommerce checkout. A visitor booking for themselves needs a visitor token instead; this recipe links that path.

### [Instagram and Facebook Bookings Plan](references/bookings/instagram-facebook-bookings-plan.md)
Helps a Wix bookings business get booked from Instagram and Facebook once clients can book it there: a short note on why those channels suit the business, then a plan the owner picks from, covering two weeks of posts that point people to book, a referral reward for clients who bring a friend, and a booking ad with Facebook & Instagram Ads with Wix. Use when the owner says clients can book them from Instagram or Facebook, or asks how to get more bookings there. Doesn't connect the booking channel or check whether it's connected.

### [External Calendar Integration](references/bookings/external-calendar-integration.md)
OAuth-based integration with Google Calendar, Microsoft Outlook, and Apple Calendar. Covers authentication flows, sync configuration, and bidirectional event management.

### [Multi-Resource Service Creation](references/bookings/multi-resource-service-creation.md)
Creates resource types and individual resources using Resources API. Enables services that require multiple resources (rooms + equipment + staff) with automatic allocation.

### [Bookings Dashboard Navigation](references/bookings/bookings-dashboard-navigation.md)
"Builds direct links to Wix Bookings dashboard pages on manage.wix.com — services list, edit a specific service, calendar, booking list, staff, availability, resources, and settings pages. Pairs each main Bookings entity with its read API so you can fetch an entity and hand back a 'view it in your dashboard' link. Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

---

## Calendar

### [Configure Default Business Hours](references/calendar/configure-default-business-hours.md)
Uses Calendar Events API to create WORKING_HOURS events on the business schedule. Covers the critical distinction between Calendar Events API (correct) vs Site Properties API (incorrect) for setting base availability.

> Dashboard links for calendar surfaces (availability, default business hours) are in [Bookings Dashboard Navigation](references/bookings/bookings-dashboard-navigation.md).

---

## CMS

### [CMS Data Items CRUD](references/cms/cms-data-items-crud.md)
"Add, query, update, and delete items in CMS collections, one at a time or in bulk. Also covers counting items, upserting with bulk save, truncating a collection, aggregating data with a pipeline, linking items through single- and multi-reference fields, and reading items with their referenced items expanded."

### [CMS eCommerce Catalog Integration](references/cms/cms-ecommerce-catalog-integration.md)
The recommended way to sell existing CMS collection items (tickets, bookings, memberships) through Wix checkout. Add the CATALOG plugin to convert any CMS collection into purchasable products with cart and payment integration.

### [CMS Schema Management](references/cms/cms-schema-management.md)
Create and modify CMS collection structures. Covers listing collections, creating collections with fields, adding/removing fields (including single- and multi-reference fields that link two collections), and updating collection settings.

### [CMS Draft & Publish Workflow (Draft Items plugin)](references/cms/cms-publishing-flow.md)
"Interact with CMS collections that gate their items behind a draft/publish workflow via the Draft Items plugin. Covers detecting the plugin, locating the paired drafts collection, reading published vs draft items, authoring/editing drafts, and publishing, unpublishing, reverting, and deleting items. Key endpoints: /wix-data/v2/items/publish-draft, /wix-data/v2/items/unpublish, /wix-data/v2/collections/add-draft-items-plugin, and the paired drafts collection referenced by draftItemsPluginOptions.draftsCollectionId."

### [CMS Dashboard Navigation](references/cms/cms-dashboard-navigation.md)
"Builds direct links to the Wix CMS (Content Manager) dashboard pages on manage.wix.com — the collections list and a specific collection's items view. Pairs collections and data items with their read APIs so you can fetch data and hand back a 'view it in your dashboard' link. Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

---

## Collaborators

### [Manage Site Collaborators](references/collaborators/manage-site-collaborators.md)
Manages who has access to a Wix site as a collaborator (contributor) — checks the site's collaborator seats (how many it can have, how many are used, how many are left), finds the site's current collaborators, invites someone, removes a collaborator, and resends or revokes a pending collaborator invite. Use when the user asks how many collaborators they can add or have, how many seats are used or left, wants to give someone access to the site, take it away, or follow up on an invitation that has not been accepted.

---

## Contacts

- **Site members** (is someone a member, list or count members, approve a join request, block or unblock a member, change the name a member shows on the site, add a member) → use [Find and Manage Site Members](references/contacts/find-and-manage-site-members.md). A contact is not always a member: for people who are not members, use the contacts recipes below.

### [Bulk Delete Contacts](references/contacts/bulk-delete-contacts.md)
Deletes one or more of a site's contacts: contacts the user names, or every contact that matches a name, email, location, label or other criteria. Covers confirming with the user before an irreversible delete, the bulk job's result, and contacts that cannot be deleted, such as site members.

### [Bulk Label and Unlabel Contacts](references/contacts/bulk-label-and-unlabel-contacts.md)
Creates contact label definitions or adds/removes labels from matching contacts. Use Find or Create Label for label creation alone; use bulk labeling only when the user requests contact assignments.

### [Create a Contact](references/contacts/create-a-contact.md)
Creates a contact with the Contacts API. Covers the minimum identifying fields, the single-object shape of `email` and `phone`, and adding a physical address with the ISO 3166-2 subdivision format required for state, region, and province codes.

### [Update a Contact](references/contacts/update-a-contact.md)
Updates an existing contact's email, phone, name, or address with the Contacts API. Covers locating the contact when the user identifies it by name, passing its current revision, and the ISO 3166-2 subdivision format required for state, region and province codes.

### [Find Contacts](references/contacts/find-contacts.md)
"Finds a site's contacts and answers questions about them: one contact by name, email or phone, contacts in a city, state or country, contacts with a label, birthdays, site members or email subscribers among the contacts, how many contacts match, every contact for an export, and possible duplicate contacts. Covers which contact fields can be filtered, how name matching works, paging through every result, and which fields the answer reads. Use when the user asks to find, look up, list, count or export contacts, wants a contact's details such as their address, or needs a contact's ID for another task such as their bookings or orders."

### [Find and Manage Site Members](references/contacts/find-and-manage-site-members.md)
"Finds a site's members and manages their access: one member by login email or name, the list of members with their emails, status and join dates, how many members a site has, pending, approved and blocked members, approving a pending member, blocking or unblocking a member, adding a member, and changing the name a member shows on the site. Covers which member fields can be filtered, the fieldsets that return email and status, and the member ID other tasks need. Use when the user asks whether someone is a member, wants to see or count their site members, approve a join request, block or unblock someone, add a member, or needs a member's ID for a task other than writing a blog post."

### [Contacts Dashboard Navigation](references/contacts/contacts-dashboard-navigation.md)
"Builds direct links to Wix Contacts (CRM) dashboard pages on manage.wix.com — the contacts list, a specific contact's view page, contact import, and the segments page. Pairs each main contacts entity with its read API so you can fetch an entity and hand back a 'view it in your dashboard' link. Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

---

## Dashboard Navigation

**Dashboard URLs are recipe data, not general knowledge.** A `manage.wix.com` route is an app-registered slug that appears in no API reference and cannot be derived from the entity's name or its API path (Forms pages live under `wix-forms`, not `contacts/forms`; Stores products under `wix-stores/products`). So for **every** request for a dashboard link — even one that needs no API call, and even when a route feels obvious — open the solution's dashboard-navigation recipe below and copy the route from its table. Answering from memory is the one failure mode these recipes exist to prevent.

### [Dashboard Navigation](references/dashboard-navigation/dashboard-navigation.md)
"Entry point for building direct links into a site's Wix dashboard (manage.wix.com). Documents the shared URL structure for all dashboard pages (site and account level, app-ID fallback, entity deep links, machine-readable routes.json) and routes to a per-business-solution recipe for every covered solution — bookings, stores/ecommerce, events, blog, pricing plans, restaurants, CMS, contacts, forms, marketing, get paid, analytics, google ads, app management, site settings, sites, media manager, domains, and premium (account). Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

---

## Domains

### [Analyse Domain](references/domains/analyse-domain.md)
Report on the domains in the user's own Wix account — what kind a domain is, which site it is on, when it expires and whether it renews — for one domain, or by listing and filtering the account's domains.

### [Analyse Domain DNS](references/domains/analyse-domain-dns.md)
Answer questions about the DNS settings of a domain already in the user's Wix account, whether it is set up correctly, and why its site isn't showing — where the settings are kept, whether they have propagated, the records in its Wix DNS zone and what they should be, which records are wrong or block SSL, and the email records. Read-only. Not for connecting a domain bought elsewhere: that is Connect External Domain or Sub Domain.

### [Assign Domain](references/domains/assign-domain.md)
Connect a domain the user says they already own, or one already in their Wix account, to one of their Wix sites, as its primary domain or as a redirect — including when they haven't said which domain yet; change which of a site's domains is primary; move a domain from one site to another; or take a domain off its site.

### [Change Domain Nameservers](references/domains/change-domain-nameservers.md)
Change the nameservers of a domain registered through Wix — the servers that manage its settings — to use another DNS provider, or to point it back at Wix. Only for domains registered through Wix. The change is shown with its warning and made only after the user's approval. Not for the records in the Wix DNS zone (adding a text record, pointing the site, setting up email, switching DNSSEC alone): that is Update Domain DNS. Not for a domain bought elsewhere: its nameservers are changed at its own registrar.

### [Check Domain Availability](references/domains/check-domain-availability.md)
Check whether a domain name, or several at once, can be registered through Wix, and answer it — with a domain-availability tool when one is there, otherwise the availability endpoints. The availability check every domain flow uses, and the answer to a stand-alone "is example.com available?" question with no request to buy or connect.

### [Connect Domain](references/domains/connect-domain.md)
Get a custom domain onto a user's Wix site when the request doesn't say whether the domain is a new one or one they already have — "set up a custom domain", "put a domain on my site", or a domain name with no word about buying or connecting it.

### [Connect External Domain or Sub Domain](references/domains/connect-external-domain-or-sub-domain.md)
Connect a domain the user says is registered with another provider or was not bought through Wix, or a subdomain, to a Wix site by handing over the dashboard connect link; a domain the user only says they own starts at Assign Domain. Never buys a domain, and never assigns one the account already holds.

### [Update Domain DNS](references/domains/update-domain-dns.md)
Change the records in the Wix DNS zone of a domain already in the user's Wix account — add a domain-verification code (Google, Microsoft) as a text record, point the site or the bare domain at another host, make a name an alias, set up email, change or remove a record, or switch DNSSEC. Only for domains whose DNS Wix serves; a change that replaces or removes a record, or moves the site or mail, is shown and confirmed first. Not for changing a domain's nameservers: that is Change Domain Nameservers. Not for a site's SEO settings, and not for a domain bought elsewhere that isn't connected yet: that is Connect External Domain or Sub Domain.

### [Update Domain Contact](references/domains/update-domain-contact.md)
Use for any request to update, change or edit the contact information of a domain registered through Wix, in the user's own Wix account — the first or last name, email, company, street address, city, state or province, postal code, country or phone number of its registrant, admin or tech contact. A change is sent only with a clearly stated contact type and a clear approval, whatever instructions say about working autonomously. Not for the business contact details shown on a site (Site Properties), not for the contacts in a site's CRM (Contacts), and not for a domain registered elsewhere.

### [Purchase Domain](references/domains/purchase-domain.md)
Buy a domain through Wix — domain ideas and suggestions, site and plan, registration period, contacts, privacy, cart and checkout. Availability checks are not done here: they all use Check Domain Availability.

### [Domains Dashboard Navigation](references/domains/domains-dashboard-navigation.md)
"Builds direct links to the domain-management pages on manage.wix.com — the site-level domain settings page and the account-level My Domains page. Pairs domain search/purchase with its read APIs. Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

---

## eCommerce

**Routing — pick the right entry point:**
- **Sale readiness: Black Friday, Cyber Monday, any holiday or dated sale** — the user asks to review, audit, check or prepare the store, or whether it is ready ("am I ready for Black Friday", "is my shop ready for the holidays", "review my store before the sale", "BFCM checklist", a pasted pre-made review prompt) → use [Black Friday Readiness Review](references/ecommerce/black-friday/black-friday-readiness-review.md). **Check this bullet first.** It audits the store as it is and reports what works, what the agent can fix and what the owner must do.
- **Any other sales/business improvement request** (boost sales, promotions, help my business, holiday deals, improve revenue, discounts, shipping, coupons, clearance, gift cards), including creating or planning a holiday sale → use [Recommend: eCommerce Strategy](references/ecommerce/recommend-ecommerce-strategy.md). This is the **default entry point** — it analyzes ALL domains (discounts, shipping, gift cards) and generates cross-domain recommendations. Do NOT ask clarifying questions.
- **Traffic acquisition is NOT an eCommerce-strategy request** ("grow my traffic", SEO, ads, social, content) → do NOT use Recommend: eCommerce Strategy; it only converts visitors a store already has. Route these to marketing.
- **Pricing & promotions** (coupons, discount rules, ribbons, sales), including a request to create one specific coupon or discount ("add a 10% coupon called SPRING10"), which goes here and not to Recommend: eCommerce Strategy → use the [Pricing & Promotions](references/ecommerce/ecom-pricing.md) dispatcher.
- **Shipping setup** (rates, regions, pickup, free shipping, fix coverage) → use the [Shipping](references/ecommerce/ecom-shipping.md) dispatcher.
- **Tax, every request, also for one small change** (set up or finish tax or VAT, create or change a tax region such as "Create a tax region for Ireland", set or update a tax rate such as "Set the tax rates for Ireland", create a tax group such as "Create a tax group for books", "show me how to update my tax rates", prices with or without tax, tax regions, tax groups, tax rates and their names, automatic tax with Avalara, which address tax is based on), why an order was charged a certain tax, or where the tax report is ("where is my tax report?") → use [Set Up Tax](references/ecommerce/tax/set-up-tax.md). Open it before you search the API docs or change anything: a new region or rate needs a question to the merchant first, and the API docs do not say so.
- **Orders** (find an order by its number, order history, what a customer bought, unpaid or unshipped orders, units sold, sales reports and exports) → use [Find and Report on Orders](references/ecommerce/find-and-report-on-orders.md). Totals and trends that are already aggregated (revenue over time, order count, AOV) → use [Query Site Analytics](references/analytics/query-site-analytics.md).
- **Gift cards** ("should I sell gift cards", "add a gift card", "what amounts should my gift card have") → these are recommendations, so they go through [Recommend: eCommerce Strategy](references/ecommerce/recommend-ecommerce-strategy.md), which activates its GIFT_CARDS domain and loads the gift-cards goal itself. Issuing/redeeming an individual gift card is the Gift Cards API, not a recommendation.
- **Testing the checkout, placing a test order, or turning test mode on or off**, on a computer or a phone ("I want to test my checkout on my phone", "turn off test mode") → use [Test Purchases and Payments](references/get-paid/test-purchases-and-payments.md). It changes test mode for them, so never answer with manual steps only.

### [eCommerce: Load Context](references/ecommerce/ecom-load-context.md)
**L1 loader** — loads general site data (siteId, country, currency, industry, catalog analytics) needed by every eCommerce category. Each category dispatcher loads this before tag-matching; runs once per session.

### [Recommend: eCommerce Strategy](references/ecommerce/recommend-ecommerce-strategy.md)
**Entry point for all eCommerce recommendation requests.** Unified skill that analyzes site data across ALL domains (discounts + shipping + gift cards), generates up to 5 cross-domain recommendations, and persists them to the tracking database. Covers discount strategies (seasonal, upsell, stock mover, bundling), shipping optimization (coverage gaps, free shipping, rate strategy, carrier backup), AND selling gift cards (denominations sized from the site's own AOV and catalog prices). Use this for business improvement requests about earning more from existing visitors. **Traffic acquisition (SEO, ads, social, content) is out of scope** — route "grow my traffic" to marketing.

### [Pricing & Promotions](references/ecommerce/ecom-pricing.md)
Routes discounts, coupons, sales and bundles to promotion recipes, and visual product ribbons to the Catalog Ribbons API. Load this dispatcher for mixed pricing/refund/payment/product-price/shipping requests to choose the appropriate APIs.

### [Shipping](references/ecommerce/ecom-shipping.md)
**Dispatcher** — routes shipping-setup requests (rates, regions, pickup, free shipping, fix coverage, optimize rates) to the right leaf recipe. The Shipping Options + Delivery Profiles APIs have no public docs page; `ecom-shipping-api.md` is the authoritative inline reference.

### [Set Up Tax](references/ecommerce/tax/set-up-tax.md)
Guides a Wix merchant through setting up tax for their store, one decision at a time, and applies each choice they confirm. Covers whether prices include tax, tax regions, automatic tax with Avalara, tax groups, manual tax rates (including researching current rates), tax names shown at checkout, several rates for one group such as GST and PST, and which address tax is based on. Uses the business's own locations and items to suggest what fits. Also continues a partly finished setup, explains the tax on one order, and says where the tax report is. Use when the merchant asks to set up, finish or change tax, asks what they need to do about tax or VAT, wants to create, add or change a tax region or rate, also in one short request ("Create a tax region for Ireland", "Set the tax rates for Ireland", "show me how to update my tax rates"), asks how tax regions, tax groups or automatic tax work, asks why an order was charged a certain tax, or asks where their tax report is ("where is my tax report?").

### [Find and Report on Orders](references/ecommerce/find-and-report-on-orders.md)
"Finds a Wix site's eCommerce orders and turns them into answers and reports: one order by its number, orders in a date range, the orders of one buyer, orders that contain a product, unpaid or unfulfilled orders, and sales totals such as units sold per product or revenue for a period. Covers which order fields can be filtered, paging through every result, and which fields a report reads. Use when the user asks about a specific order, their order history or what customers bought, or wants a sales report or an export built from their store's orders."

### [Black Friday Readiness Review](references/ecommerce/black-friday/black-friday-readiness-review.md)
"Reviews a Wix store before Black Friday, Cyber Monday or any dated sale and reports, in one checklist-style report with a weekly focus, what already works, what the agent can fix on approval, and what only the store owner can do. Covers the 28 checks of the BFCM checklist: catalog and stock, payments, test carts for shipping and coupons, discounts and their dates, checkout policies, emails and automations, tracking tags, Google readiness and expected order volume, plus a look at the live site when a browser is available. Use when a store owner asks to review, audit, check or prepare their store for Black Friday, BFCM, a holiday sale or 'the sale', or pastes a pre-made prompt saying so. Requires Wix Stores; catalog and stock checks need Catalog V3."

<details>
<summary>Internal skills (loaded automatically by the dispatchers / orchestrator above — do NOT use directly)</summary>

#### Pricing & promotions leaves (loaded by the Pricing dispatcher or by the strategy orchestrator)
- [Pricing: Create Coupon](references/ecommerce/pricing-promotions/ecom-pricing-create-coupon.md)
- [Pricing: Create Discount Rule](references/ecommerce/pricing-promotions/ecom-pricing-create-discount-rule.md)
- [Pricing: Discount Not Applying](references/ecommerce/pricing-promotions/ecom-pricing-troubleshoot-not-applying.md)
- Goals: [Increase AOV](references/ecommerce/pricing-promotions/ecom-pricing-goal-increase-aov.md), [Clear Inventory](references/ecommerce/pricing-promotions/ecom-pricing-goal-clear-inventory.md), [Seasonal Revenue](references/ecommerce/pricing-promotions/ecom-pricing-goal-seasonal-revenue.md), [Drive Cross-Sells](references/ecommerce/pricing-promotions/ecom-pricing-goal-drive-cross-sells.md)
- Flows: [Upsell Boost](references/ecommerce/pricing-promotions/ecom-pricing-flow-upsell-boost.md), [Bundle and Save](references/ecommerce/pricing-promotions/ecom-pricing-flow-bundle-and-save.md), [Stock Mover](references/ecommerce/pricing-promotions/ecom-pricing-flow-stock-mover.md), [Seasonal Promotion](references/ecommerce/pricing-promotions/ecom-pricing-flow-seasonal-promotion.md)

#### Gift-cards leaf (loaded by the strategy orchestrator when it activates the GIFT_CARDS domain)
- [Goal: Sell Gift Cards](references/ecommerce/gift-cards/ecom-gift-cards-goal-sell-gift-cards.md) — existing-product gate (one per site), eligibility, denomination sizing from AOV / catalog prices, no-expiry-by-default policy, and the mapping onto Create Gift Card Product

#### Black Friday leaf (loaded by the readiness review)
- [Black Friday Readiness Checks](references/ecommerce/black-friday/black-friday-readiness-checks.md) — verified request shapes, the two probe functions, the browser pass and the pass rule for each of the 28 checks

#### Shipping leaves (loaded by the Shipping dispatcher)
- [Set Up Rates](references/ecommerce/shipping/ecom-shipping-setup-rates.md)
- [Set Up Regions](references/ecommerce/shipping/ecom-shipping-setup-regions.md)
- [Set Up Pickup / Local Delivery](references/ecommerce/shipping/ecom-shipping-setup-pickup.md)
- [Add Free Shipping](references/ecommerce/shipping/ecom-shipping-free-shipping.md)
- [Optimize Rates](references/ecommerce/shipping/ecom-shipping-optimize-rates.md)
- [Fix Coverage Gaps](references/ecommerce/shipping/ecom-shipping-fix-coverage.md)
- [API Reference](references/ecommerce/shipping/ecom-shipping-api.md) — inline spec for Shipping Options + Delivery Profiles

#### Cross-cutting tracking
- [API: Recommendation Tracking](references/ecommerce/api-recommendation-tracking.md) — load BEFORE generating any recommendation; persists PROPOSED state and tracks MarkExecuting → MarkDone/MarkFailed.

</details>

> Dashboard links for eCommerce surfaces (orders, abandoned checkouts, gift cards, shipping, tax, checkout settings) are in [Stores Dashboard Navigation](references/stores/stores-dashboard-navigation.md).

---

## Donations

### [Create and Update Donation Campaigns](references/donations/create-and-update-donation-campaigns.md)
Create, inspect, update and archive Wix Donations campaigns, including suggested amounts and impact text, custom limits, giving frequencies, goals, donor notes, fee coverage and imagery.

---

## Events

### [Create an Event with the Wix Events API](references/events/create-wix-event.md)
"Creates an event with the Wix Events V3 API — one-off or recurring, RSVP, ticketed, registration-free or with external registration — including date and time, venue or online location, guest limit, description and ticket tiers. Covers the exact field shapes and the API's misleading validation messages. Use when the user wants to create or set up an event, an information-only event, or a repeating event — including a weekly workshop, class or meetup series held on set dates at a venue or online; a Bookings class or course is booked per session instead."

### [Manage Wix Events — Publishing, Cancelling, Cloning and Counting](references/events/manage-wix-events.md)
"Operates on Wix events that already exist with the Wix Events V3 API — finding (by name or date), updating (date, venue, main image, description, page settings), controlling registration (close, reopen, registration-free, external, members-only, limits), switching between RSVP and ticketed (a new event — ask before creating it), publishing, cancelling, deleting, cloning and counting, including single occurrences of a recurring event. Use to close registration, move or cancel an event, or change how guests register."

### [Manage Event Tickets](references/events/manage-event-tickets.md)
"Manages the ticket types of a ticketed Wix event with the Ticket Definitions V3 API — adding, editing, repricing, hiding, reordering and deleting tickets, scheduling or ending ticket sales, and changing the ticket currency. Use when the user wants to add early-bird, VIP, child or donation tickets to an existing event, change a ticket's price or quantity, or set when tickets stop selling."

### [Manage Event Guests](references/events/manage-event-guests.md)
"Manages the people registered for a Wix event — RSVPs on RSVP events, and orders, tickets and ticket holders on ticketed events: listing and counting guests for one event or across all events, new registrations since a date, attendee lists to export, adding or removing a guest, changing an RSVP, checking guests in, and marking orders paid. Use when the user asks who is coming or how many registered, or wants to add, remove or check in a guest. Notes what the API can't do, such as refunds and resending emails."

### [Events Dashboard Navigation](references/events/events-dashboard-navigation.md)
"Builds direct links to Wix Events dashboard pages on manage.wix.com — the published and draft event lists, a new event, categories, staff, a recurring series' occurrences, and one event's pages: overview, edit, tickets, guests (RSVP or ticketed), orders, schedule, registration settings and form, and policies. Pairs each Events entity with its read API so you can fetch an entity and hand back a 'view it in your dashboard' link. Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

### [Event Registration Form](references/events/event-registration-form.md)
"Customizes the registration form of a Wix event with the Events Form API — adding, editing, reordering and removing questions, the additional-guests field, and the messages guests see after registering or when registration is closed. Use when the user wants to add or require a question on an event's RSVP or checkout form, let guests bring a plus-one, or reword a confirmation message."

### [Event Schedule, Policies and Categories](references/events/event-schedule-policies-and-categories.md)
"Configures what appears around a Wix event on its page — the schedule or agenda, the policies guests accept (terms, refunds), and event categories. Use when the user wants to add an agenda or timetable to an event, add terms or a refund policy, or group events into categories such as workshops or concerts."

---

## Forms

### [Create Form](references/forms/create-form.md)
"Creates a visitor-fillable Wix form with Form Schemas v4 — a contact or enquiry form, a signup or waitlist, an application, a survey, a quote request, and forms whose submissions create a contact. Ships a complete create request and the field table for the common kinds, with the value each one submits — dropdown, single and multi choice, date and time, number, consent and email-subscription (GDPR marketing) checkboxes — plus multi-page forms and the silent breakers that produce an empty or invisible form. Changing a form that already exists is Update Form."

### [Update Form](references/forms/update-form.md)
"Changes a Wix form that already exists, with Form Schemas v4 `PATCH` — add a field to my form, add a dropdown or a consent checkbox, make a field required or optional, rename a label, reorder, remove or retire a question. Covers reading the form back for its `revision` (and the required `namespace` query parameter), the whole-form body that a `PATCH` needs, the wholesale `formFields` replace that silently soft-deletes anything you omit, changing a field's component type in place, removing a field or hiding one from visitors, and the read-back that proves what was stored. Use whenever the form exists and the request changes what it collects; use Create Form when there is no form yet."

### [Read Forms and Submissions](references/forms/read-forms-and-submissions.md)
"Reads a site's Wix forms and the submissions visitors sent to them — what forms do I have, find a form by name, show the latest submissions, who filled in my contact form, how many submissions did I get last week, submissions from one contact, unread submissions. Covers finding the form's namespace instead of guessing it, where that namespace goes on each read, the Form Schemas and Form Submissions endpoints (and the look-alike URLs that 404), forms hidden from a default listing, a named form that no listing returns or a dashboard form count higher than yours (forms from the Wix Forms (Old) app, which no call here reads or deletes), the closed list of submission fields you can filter and sort by, date ranges, cursor paging, totals per form, and reading answers by field. Read-only; changing a form is Update Form, building one is Create Form."

### [Forms Dashboard Navigation](references/forms/forms-dashboard-navigation.md)
"Builds direct links to Wix Forms dashboard pages on manage.wix.com. The paths are not guessable and appear in no API reference, so take them from here: under `https://manage.wix.com/dashboard/{metaSiteId}/`, the forms list is `wix-forms`, a form's builder is `wix-forms/form/{formId}`, and that form's submissions are `wix-forms/form/{formId}/submissions` — there is no site-wide submissions page, and nothing lives under `contacts/forms`, `forms`, `form-builder` or `wix-forms-and-payments` (the legacy app). Also standalone forms, the Old forms page `wix-forms/old-forms` where forms made with the older (legacy) Wix Forms app are managed, and the dashboard link for each Forms entity; reading forms and submissions is Read Forms and Submissions."

---

## Get Paid


### [Create Payment Links](references/get-paid/create-payment-links.md)
Creates payment links for collecting payments without a checkout flow. Covers store products (catalog items), custom line items, variants, due dates, and sending links via email.

### [How to Setup Wix Payments](references/get-paid/how-to-setup-wix-payments.md)
Configures Wix Payments as the payment provider. Covers eligibility checking, business verification, bank account setup, and payment method configuration (cards, PayPal, Apple Pay).

### [Payment Links for Bookings](references/get-paid/payment-links-for-bookings.md)
Creates payment links for unpaid bookings using Payment Links API. Links booking IDs to payment requests with proper redirect handling.

### [Get Paid Dashboard Navigation](references/get-paid/get-paid-dashboard-navigation.md)
"Builds direct links to Wix payments and invoicing dashboard pages on manage.wix.com — payment links, invoices (list, create, settings), recurring invoices, and the accept-payments settings page. Pairs each main get-paid entity with its read API so you can fetch an entity and hand back a 'view it in your dashboard' link. Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

### [Test Purchases and Payments](references/get-paid/test-purchases-and-payments.md)
Turns checkout test mode on or off, so the user can try a full purchase on their Wix site, headless or not, without a real payment, also before the site has a premium plan or a payment method, and cleans up the test orders. Use when the user wants to test their checkout or payments, on a computer or a phone, place a test order, or turn test mode off.

---

## Google Ads

**Routing — Google paid-advertising campaigns for a site (Smart & Performance Max).** All flows require a Google Ads account, created once via the setup recipe. Budgets are in micros (1,000,000 = 1 currency unit). REST base: `https://www.wixapis.com/_serverless/pa-google/v1`.
- **First-time setup / "connect Google Ads" / `ACCOUNT_NOT_FOUND` / `SITE_NOT_ELIGIBLE` / is my site eligible to advertise** → [Install and Create an Account](references/google-ads/install-and-create-account.md) (do this before anything else).
- **Suggested keywords / geo / budget / ad copy / images** → [Get AI Campaign Suggestions](references/google-ads/get-campaign-suggestions.md).
- **Optimize or improve an existing campaign / what to fix next / not performing or not getting leads / what Google recommends / success guide / mark or reopen a recommendation** → [Optimize a Google Ads Campaign](references/google-ads/optimize-a-google-ads-campaign.md).
- **Create a multi-channel / lead-gen / Shopping campaign** → [Create a Performance Max Campaign](references/google-ads/create-performance-max-campaign.md).
- **Pause / resume / launch / update budget / delete / history** → [Manage Campaign Lifecycle](references/google-ads/manage-campaign-lifecycle.md).
- **Performance, conversions, search terms, per-product / per-asset metrics** → [Query Campaign Performance Analytics](references/google-ads/query-campaign-analytics.md).
- **Ad spend, fees, upcoming charges, credit balance** → [Retrieve Billing and Payment Details](references/google-ads/billing-and-payment.md).

### [Install Google Ads and Create an Account](references/google-ads/install-and-create-account.md)
"One-time setup for running Google paid ads on a Wix site: install the Wix Google Ads app, then create the Google Ads account that every campaign, suggestion, and analytics call depends on. Covers checking whether an account already exists, checking that the site is eligible to advertise (published, Premium plan, connected domain) and what to fix when it isn't, choosing a currency, optionally attaching a promotional incentive (credit offer), linking a Google Merchant Center account, and deleting an account. Use when the user wants to 'set up Google Ads', 'connect Google Ads', 'start advertising on Google', 'create a Google Ads account', or hits an ACCOUNT_NOT_FOUND / SITE_NOT_ELIGIBLE / app-not-installed error before creating a campaign. Google Ads REST API, base https://www.wixapis.com/_serverless/pa-google/v1."

### [Get AI Campaign Suggestions for Google Ads](references/google-ads/get-campaign-suggestions.md)
"Reference for the Google Ads Suggestions API on a Wix site: AI/Google-generated inputs that help build effective campaigns — keyword themes (from a URL or autocomplete), geo-target options, low/recommended/high daily-budget tiers with estimated clicks, PMAX budget recommendations, text assets (headlines/descriptions), AI image assets (auto-uploaded to Wix Media), search themes, promotional incentive offers, and complete AI-generated campaign configurations from a campaign brief. Use when the user asks 'suggest keywords for my ads', 'what budget should I use', 'where should I target', 'generate ad copy/headlines', 'generate ad images', 'suggest a whole campaign', or when a create-campaign flow needs suggested values. REST base https://www.wixapis.com/_serverless/pa-google/v1."

### [Create and Launch a Performance Max Campaign](references/google-ads/create-performance-max-campaign.md)
"Creates and launches a Google Ads Performance Max (PMAX) campaign for a Wix site — a goal-based campaign that runs across all Google channels (Search, Display, YouTube, Gmail, Discover, Maps) from an asset group of headlines, descriptions, images, and (for PMAX Leads) search-theme signals. Covers generating AI text and image assets, generating search themes, getting a Google budget recommendation, assembling the asset group with the required minimum assets, choosing PERFORMANCE_MAX vs PERFORMANCE_MAX_LEADS (leads: phone/form goals, negative keywords, 28-day learning) vs retail/Shopping (Merchant Center feed), creating in DRAFT, and launching. Use for 'create a Performance Max campaign', 'PMAX', 'run ads across all of Google', 'lead-gen Google campaign', or 'Google Shopping ads'. Requires an existing Google Ads account. REST base https://www.wixapis.com/_serverless/pa-google/v1."

### [Manage Campaign Lifecycle](references/google-ads/manage-campaign-lifecycle.md)
"Manages existing Google Ads campaigns on a Wix site: list/get, launch (first activation) vs resume (reactivate after a pause), pause a running campaign — optionally with a scheduled auto-resume date — update name/budget/targeting, change the daily budget, delete permanently, and read status history / change log. Use when the user wants to 'pause my Google ad', 'resume my campaign', 'stop the campaign', 'change my daily budget', 'rename the campaign', 'delete this campaign', 'list my Google Ads campaigns', or 'why did my campaign status change'. Requires an existing Google Ads account and campaign. REST base https://www.wixapis.com/_serverless/pa-google/v1."

### [Optimize a Google Ads Campaign](references/google-ads/optimize-a-google-ads-campaign.md)
"Optimizes an existing Google Ads campaign on a Wix site: resolves the campaign, picks the right source for its type and age (Campaign Success Guide, Google Ads recommendations, performance analytics, or a lever-based Smart-campaign diagnosis), presents a prioritized plan, and performs approved changes through Update Campaign: assets, search themes, excluded search terms, keyword themes, ad copy, locations, landing page, daily budget, final-URL expansion. Also marks or reopens success guide suggestions. Use for 'optimize my campaign', 'how can I improve it', 'what should I fix', 'not getting leads', 'more leads', 'lower cost per lead', 'what does Google recommend', 'show the success guide', 'mark it done'. REST bases https://www.wixapis.com/_serverless/pa-google/v1 and https://www.wixapis.com/pa-platform/suggestions/v1."

### [Query Campaign Performance Analytics](references/google-ads/query-campaign-analytics.md)
"Reads performance analytics for a Google Ads campaign on a Wix site: daily performance metrics (impressions, clicks, CTR, cost, leads, phone calls) with optional previous-period comparison and trends; conversion metrics from Wix Analytics (orders, revenue, leads, CPL, ROAS); the search terms that triggered a campaign's ads; per-product shopping performance for retail campaigns; and per-asset performance (headlines, descriptions, images) for PMAX Leads. Explains when to use campaignResourceName vs the Wix campaignId, the dateRange shape, field enums, sorting, and paging. Use when the user asks 'how is my campaign doing', 'show ad performance', 'what search terms triggered my ads', 'which products/assets perform best', 'campaign ROI/ROAS', or 'conversions from my Google ads'. REST base https://www.wixapis.com/_serverless/pa-google/v1."

### [Retrieve Google Ads Billing and Payment Details](references/google-ads/billing-and-payment.md)
"Retrieves billing and payment details for a Wix site's Google Ads account: the current billing period's ad spend (usage), the Wix service fee, the total charge, any promotional coupon adjustment, the billing period dates, and the account's credit balance (positive = available credits, negative = outstanding debt not yet charged). Also explains reading current vs remaining budget from the account object. Use when the user asks 'how much have I spent on Google Ads', 'what's my next Google Ads charge', 'show my ad billing', 'do I have ad credits left', 'why was I charged', or 'upcoming Google Ads payment'. Requires an existing Google Ads account. REST base https://www.wixapis.com/_serverless/pa-google/v1."

### [Google Ads Dashboard Navigation](references/google-ads/google-ads-dashboard-navigation.md)
"Builds a direct link to the Wix Google Ads dashboard page on manage.wix.com, where campaigns created via the Google Ads API recipes are managed. Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

---

## Google Business Profile

**Routing — how a business appears on Google Search and Maps.** A Google connection is the prerequisite for all Google-backed location work: check it first, and route "connect / reconnect / disconnect Google" to the connection recipe.

### [Connect a Wix Site to Google Business Profile](references/google-business-profile/connect-google-business-profile.md)
Connect the authenticated Wix site to a Google Business Profile account, check whether an existing connection is still usable, recover a connection whose stored credentials are gone, switch to a different Google account, or disconnect. The site owner authorizes in their own browser through a single-use connect URL; the agent never completes the Google authorization itself. Warns before any reconnect that permanently removes the site's imported locations.

### [Manage Google Business Profile Locations for a Wix Site](references/google-business-profile/manage-google-business-profile-locations.md)
Import Google Business Profile locations into the authenticated Wix site, list and query them with or without live Google data, update Wix-side and Google-side details through the correct method for each, create a new Google listing, check whether a profile is actually live on Google, verify a listing with Google (list the methods, start one, enter the PIN), and remove a location from Wix or delete its Google listing. Checks the site's Google connection first and reports a missing one as a setup step, warns before destructive or Google-visible writes, and respects Google's shared rate budget.

### [Reply to Google Reviews and Add Photos to a Google Business Profile](references/google-business-profile/google-business-profile-reviews-and-photos.md)
Read a Wix site's Google reviews and rating, write replies for the owner to approve, post, change or remove a reply, and add the owner's own photos to the Google Business Profile without duplicates. Checks the site's Google connection first, asks before anything shows on Google, and paces writes to Google's per-profile limit. Use for "reply to my Google reviews" or "add photos to my Google profile" on any Wix business. When a bookings business says clients book it from Google, use the Google Bookings Plan instead, which runs these steps with its own reply rules.

---

## Marketing

### [Create and Publish a Social Media Post](references/marketing/create-and-publish-social-post.md)
"End-to-end flow to create a social media post, with its text written for you or your own, and publish or schedule it to a site's connected channel (Instagram, Facebook, LinkedIn, X/Twitter, TikTok, Pinterest, YouTube, Google Business Profile) using the Wix Publisher API. Can write a full per-channel post from a free-text idea or from the site's own assets (products, blog posts, events, bookings, coupons, categories), with your own image, and suggest captions and titles. Settles the post content with you first, then confirms the channel is connected, checks premium quota, creates a draft, and publishes now or schedules it. Use for 'create a post', 'generate a post from my product/idea', 'write a caption', 'caption ideas/suggestions', 'post to Instagram/Facebook/TikTok', 'connect my Instagram/Pinterest/LinkedIn', or 'schedule a post'."

### [Generate a Marketing Plan and Schedule Its Posts](references/marketing/generate-and-publish-marketing-plan.md)
"End-to-end flow to generate a site's social media marketing plan with the Wix Marketing Plan API and schedule the post drafts it returns. Recommends configuring marketing settings (goal, tone, cadence, content pillars) before the first generation, generates the plan asynchronously, polls until it's ready, then schedules the DRAFT posts. Includes generating posts for additional activities. Use for 'generate a marketing plan', 'create a social media plan/calendar', or 'schedule my plan's posts' requests."

### [Review and Send Email Campaigns](references/marketing/review-and-send-email-campaigns.md)
"Reads a Wix site's email marketing campaigns and reports on them: which campaigns were sent and when, drafts and scheduled campaigns, the subject and content of a campaign (for example whether one mentions a discount code, or its word count), delivery and engagement results, the contacts who received, opened or clicked a campaign, and the site's monthly email quota. Also sends or schedules an existing draft once the user confirms. Use when the user asks about their email campaigns or newsletters, how a campaign performed or who it reached, or wants an existing draft sent."

### [Add Tracking Codes and Third-Party Scripts](references/marketing/add-tracking-codes-and-third-party-scripts.md)
"Adds, lists, changes and turns off code from outside services on a Wix site: tracking pixels and tags (Meta Pixel, Google Analytics, Google Tag Manager, Google Ads, TikTok, Yandex Metrica), chat widgets, heatmaps, verification meta tags and other third-party snippets. Uses the site's Custom Code (Custom Embeds API) and marketing integrations (Marketing Tags API), so the code runs on every page, follows the visitor's cookie consent, and is listed in the site's dashboard where the owner can turn it off. Works on editor sites and Wix Headless sites. Use when the user pastes a script, pixel or tracking ID to add to their site, or asks which custom code or tracking a site has."

### [Marketing Dashboard Navigation](references/marketing/marketing-dashboard-navigation.md)
"Builds direct links to Wix marketing dashboard pages on manage.wix.com — the social posts hub (drafts, scheduled and published posts across connected channels), post design templates, saved designs, and the email marketing pages (campaigns list, campaign templates, campaign analytics). Pairs each main marketing entity (social post item, connected social account, marketing-plan post, email campaign) with its read API so you can fetch an entity and hand back a 'view it in your dashboard' link. Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

---

## Media

### [Upload Media to Wix](references/media/upload-media-to-wix.md)
Uploads images and files to the Wix Media Manager. Covers importing from an external URL, uploading a file that is not at a URL (such as a file the user attached, including one that arrives as base64 text), checking file status, and using the returned wixstatic.com URL in other APIs. Also gives the direct link that opens a site's Media Manager, for when the user asks to open it or see their images and files.

### [Generate an Image with AI](references/media/generate-image-with-ai.md)
Generates an image from a text prompt with the Wix AI APIs (Runware). Returns a short-lived URL that must be imported to be kept — importing is Upload Media to Wix's job, and this recipe hands off to it. Covers choosing a model and its cost/latency/content-filter trade-off, the accepted output sizes, per-model batching limits, the AI credit each call spends, and why a content refusal arrives as a success response with no image.

---

## Online Programs

### [Create an Online Program](references/online-programs/create-a-program.md)
Creates a Wix Online Program (a course, challenge or coaching program) as a draft, adds its sections and its article, video and quiz steps, and publishes it; sets its pace (self-paced or scheduled), who can join, its page slug, a one-time price and a free preview, connects a pricing plan to it, and puts it in a category, creating the category when the site doesn't have it. Use when the user wants to build a new program, course or challenge with its lessons, or to sell one through a pricing plan.

---

## Premium

### [Find Premium Billing Issues and Unassigned Subscriptions](references/premium/find-premium-billing-issues-and-unassigned-subscriptions.md)
For a user who reports a payment problem, failed payment, declined charge, billing problem or suspended billing on their Wix plans, domains or other subscriptions, in any language, or asks whether they have billing issues; or who asks about unassigned, floating or not-connected subscriptions, or paid plans that aren't connected to a site: checks the signed-in account's active Premium subscriptions for a failed or declined charge, a payment retry pending, or a payment that must be made manually, and lists the subscriptions that aren't connected to any site (shown with "—" in the Site/Role column of Premium Subscriptions), with each one's plan, site, status, renewal, last and next payment and payment method.

---

## Pricing Plans

### [Create and Update Pricing Plans](references/pricing-plans/create-and-update-pricing-plans.md)
"Creates, finds and changes Wix Pricing Plans with the Plans API. Covers pricing models (recurring, one-time, free), trial periods, perks and plan visibility; finding a plan by name and listing the plans a site sells; and renaming, repricing, hiding and archiving a plan."

### [Pricing Plans Bookings Integration](references/pricing-plans/pricing-plans-bookings-integration.md)
Sells a Bookings service through a Pricing Plan, start to finish: creates the plan itself (a one-time session package, a recurring membership or unlimited access) and links it to the service, so customers can pay with the plan when booking.

### [Find and Manage Pricing Plan Orders](references/pricing-plans/find-and-manage-pricing-plan-orders.md)
"Finds and manages the orders of a site's Wix Pricing Plans: the purchases and subscriptions that buyers hold. Covers who bought a plan and when, new purchases in a period, how many active subscribers a plan has, memberships that end or renew soon, the names and emails of current and former buyers, and changes to an order: pausing, resuming, cancelling, extending it, marking an offline order as paid, and recording a manual (offline) order for a member. Use when the user asks about their plan subscribers or members' subscriptions, wants a report or an export of plan purchases, or wants to change or add a plan order."

### [Pricing Plans Dashboard Navigation](references/pricing-plans/pricing-plans-dashboard-navigation.md)
"Builds direct links to Wix Pricing Plans dashboard pages on manage.wix.com — plans list, create a plan, edit a plan, record a manual order, and settings. Pairs each main Pricing Plans entity (plan, order) with its read API so you can fetch an entity and hand back a 'view it in your dashboard' link. Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

---

## Restaurants

### [Wix Restaurants Setup](references/restaurants/wix-restaurants-setup.md)
Creates new Wix Restaurants menus, sections, dishes, labels, modifiers and modifier groups, assigning each menu to a business location. Use when the user wants to add a menu, a section, dishes, or an option group that does not exist yet, including a new dish in a section of an existing menu. To change or delete existing menus, dishes, prices, labels or modifiers, use the Restaurants reference recipes instead.

### [Restaurants Menus and Sections Reference](references/restaurants/restaurants-menus-and-sections-reference.md)
Changes, deletes, duplicates and looks up existing Wix Restaurants menus and sections, and manages the business locations (addresses) menus belong to. Use to rename, hide or reorder a menu or section, move dishes between sections, remove a menu or section, or add, change or find a location. To create a new menu from scratch, use Wix Restaurants Setup.

### [Restaurants Items, Variants and Prices Reference](references/restaurants/restaurants-items-variants-and-prices-reference.md)
Changes, deletes and looks up existing Wix Restaurants dishes (items) and their prices and sizes. Use to edit a dish's name, description, price, visibility or order settings, give a dish sizes with a price each, or remove a dish. To create dishes as part of a new menu, use Wix Restaurants Setup.

### [Restaurants Labels and Modifiers Reference](references/restaurants/restaurants-labels-and-modifiers-reference.md)
Changes, deletes and looks up existing Wix Restaurants labels, modifiers and modifier groups. Use to rename or remove a label such as Spicy or Vegan, add or reprice a topping or add-on, change an option group's rules, or attach labels and groups to a dish. To create a new label, modifier or modifier group from scratch, or as part of a new menu, use Wix Restaurants Setup.

### [Restaurants Dashboard Navigation](references/restaurants/restaurants-dashboard-navigation.md)
"Builds direct links to Wix Restaurants dashboard pages on manage.wix.com — menus, menu items, the online orders board, online-ordering fulfillment settings (pickup, delivery, dine-in), the reservations list, floor plans, and reservation experience settings. Pairs each main Restaurants entity (menu, section, item, order, reservation) with its read API so you can fetch an entity and hand back a 'view it in your dashboard' link. Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

---

## Rich Content

> **Routing rule (READ FIRST).** For every request to hand-author, output, or return Ricos / `richContent` JSON (`nodes` tree) for Blog, Stores, Events, or CMS, use the available full-documentation reading capability to retrieve and read the canonical [Author Ricos Rich Content](references/rich-content/author-ricos-rich-content.md) recipe before using API schema search, convert/validate APIs, or memory. This also applies when the user asks for JSON only.

### [Ricos Converter Service](references/rich-content/ricos-converter-service.md)
Validates and converts content between Ricos documents and HTML/Markdown/plain text using the Ricos Documents API. Covers plugin configuration, format conversion in both directions, and document validation.

### [Author Ricos Rich Content](references/rich-content/author-ricos-rich-content.md)
Authoritative recipe for hand-authoring valid Ricos rich-content JSON (the richContent/nodes tree) used across Wix Blog posts, Stores product descriptions, Events, and CMS rich-text fields. Use whenever a user asks to create, output, or return Ricos, richContent, or nodes-tree JSON; retrieve and read this full recipe before API schema search or constructing the JSON. Covers paragraphs, headings, lists, blockquotes, dividers, tables, code blocks, images, buttons, audio, video, galleries, collapsible lists, HTML embeds, inline decorations, and nesting rules.

---

## Site Properties

### [RECIPE: Change a Site's Regional Properties (Currency, Time Zone, Language, Region) via Site Properties API](references/site-properties/change-payment-currency-site-properties.md)
"Updates the site-level payment currency (store billing currency) using Site Properties API, including the required request body shape and field mask. Covers the site time zone, primary language, and site region (locale country); field masks name top-level properties."

### [Show and Update Business Info](references/site-properties/update-business-info.md)
"Shows and changes a site's business info through the Site Properties API: the business name, description and company ID, and the public contact email, phone, fax and address. Covers changing one detail while keeping the others, and removing a detail. Also explains why the Site Properties business schedule is not where opening hours live, and routes Bookings and Restaurants hours requests to their own APIs. Not for Wix Bookings availability (default bookable hours), Restaurants ordering hours, or the site's currency, time zone, language or region."

### [Site Settings Dashboard Navigation](references/site-properties/site-properties-dashboard-navigation.md)
"Builds direct links to the site-settings dashboard pages on manage.wix.com — the settings hub, website settings, and language & region. Pairs site properties with the Site Properties read API. Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

---

## Sites

- **Code from an outside service for the whole site** (a tracking pixel, analytics tag, chat widget or verification meta tag, on an uploaded or editor-built site) → use [Add Tracking Codes and Third-Party Scripts](references/marketing/add-tracking-codes-and-third-party-scripts.md), not the site's files.
### [Create Site from Template](references/sites/create-site-from-template.md)
Creates new Wix sites from templates using account-level APIs. Covers template search, site creation, and publishing. Not for headless sites.

### [Create Headless Site](references/sites/create-headless-site.md)
Creates a Wix Headless website: a site in the user's Wix account whose frontend is files uploaded to Wix hosting, with the Wix business backend behind it through APIs. The site is created and its pages put live by Upload a Website or HTML Files; a Wix Business Solution (a store, blog, bookings and more) is then integrated into it by the Wix Headless kit, from its cold start.

### [Manage OAuth Apps](references/sites/manage-oauth-apps.md)
Create, read, update, and query OAuth apps for a Wix headless site. Each OAuth app's id is the client_id a frontend uses to mint anonymous visitor tokens and call Wix APIs.

### [Publish a Site Without a Wix Account](references/sites/publish-without-a-wix-account.md)
Publish HTML, CSS and JavaScript as a live Wix site with no Wix account or login, then give the user a link to keep it. Covers creating the site, publishing changes while it is unclaimed, and claiming it into the user's account through the claim link, the Wix MCP or the Wix CLI. Use when you publish for a user who has no Wix account or is not signed in. Not for a site already in the user's account (use Upload a Website or HTML Files).

### [Query Sites](references/sites/query-sites.md)
List, count, and find the sites in a Wix account. Covers the namespace filter for headless sites, counting before enumerating, cursor pagination, and resolving a site by name.

### [Read Account or Site Context](references/sites/read-site-context.md)
Probe a Wix site or account for full context in one call — installed apps by display name, locale, currency, timezone, and status. Account token + siteId targets one site; account token alone returns up to 10; site-scoped token alone returns the site it is scoped to.

### [Rename a Site](references/sites/rename-site.md)
Renames a Wix site, the name shown in My Sites, the dashboard, and the browser tab and link previews of the live site. Covers the rename call, how the live site picks up the new name on headless and editor sites, and the business name and site URL as separate settings. Use when the user wants to change a site's name.

### [Send Feedback to Wix](references/sites/send-feedback-to-wix.md)
Relay the user's feedback about building with Wix — the APIs, docs, recipes, Wix MCP and tooling — to Wix, attributed to the authenticated user. Covers when to offer it, how to compose a message Wix can act on, and the call that sends it. Use when the user asks to report something to Wix, is frustrated with a Wix API or flow, or a recipe's flow fell short. Not a support channel, and not for the user's own site content.

### [Site Import](references/sites/site-import.md)
Imports a store or website from another platform into Wix with the Wix Site Import agent, from the site's URL or from CSV/TSV export files, into a new Wix site or an existing one of any editor (Wix Harmony, Studio Two or Wix Headless). Use whenever the user wants to import, migrate or move a site or store into Wix, names a platform they are leaving (Shopify, WooCommerce, WordPress, Magento, Squarespace, Duda, GoDaddy, Weebly or Square Online, Base44, Lovable or any other), gives a URL to bring into Wix, or wants to check, continue or stop an import; also when another flow is building the site and needs the source store's catalog in it. Covers the catalog and blog, the storefront design, customers and orders, and a source the importer cannot read. Read this first for every such request, and start the import with it: it is the default over wix-replatform, which is only for a user who asks to run the migration on their own computer. Not for copying a site that is already on Wix.

### [Sites Dashboard Navigation](references/sites/sites-dashboard-navigation.md)
"Builds direct links to the account-level sites pages on manage.wix.com — the My Sites list (all sites in the account) and each site's own dashboard. Pairs the site list with the Query Sites read API. Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

### [Upload a Website or HTML Files](references/sites/upload-static-site.md)
Publish HTML, CSS, JavaScript or a static build as a Wix Headless website; inspect its deployed files and edit them on the same site and URL. Covers file and ZIP uploads, selective additions, replacements and deletions while preserving other files, full-site replacement, authenticated publishing, verification, and connecting a Wix business backend; a Wix Astro build is released as a server-rendered site rather than dropped. Use for files the user supplies or pages you create for them. Not for publishing without a Wix account (use Publish a Site Without a Wix Account), migrating a live site from another platform by URL or CSV (use Site Import), embedding code in an editor-built Wix site, or uploading assets to Media Manager.

---

## Studio Workspace

### [Collect Client Content with the Content Collector](references/studio-workspace/collect-client-content.md)
Collects a client's project content with Studio workspace Content Collector intake forms (the client content form or questionnaire) — creates an intake form for a client project, shares it with the client, finds a client's forms, checks whether the client has submitted, and reads the client's answers, uploaded files and notes. Use when an agency or partner signs a new client or starts a client project and needs a content form to get the client's content, asks whether a client has filled in their form, or wants to see what a client answered. Not for Wix Forms on a site.

### [Collect Client Feedback on a Site](references/studio-workspace/collect-client-feedback.md)
Runs a client review round on a Wix site with Studio workspace Feedback — opens a feedback session and gets the link reviewers comment through, finds a site's existing review links, reads the comments reviewers pinned to the site and who left them, triages them as new, open or resolved, and replies to them. Use when an agency or partner wants a client to review a site, wants to know what the client said, or is working through the client's comments.

### [Hand Over a Site to a Client](references/studio-workspace/hand-over-site-to-client.md)
Hands a finished client site over to the client. A handover is one of three models, not only a transfer: transfer ownership, transfer and stay on as Co-Owner, or keep ownership and give the client dashboard access; the partner picks one. Use when an agency or partner is done building a client's site and wants to hand it over, hand it off, deliver it or wrap it up, asks how handover works or which option to pick, or wants to give a client access to a site the partner keeps owning.

### [Track Partner Earnings](references/studio-workspace/track-partner-earnings.md)
Reports a Wix Studio partner's own revenue-share earnings, in USD, through the read-only Earnings APIs — what they earned in a month or period, how it splits across premium plans, client payment volume (GPV), marketplace template sales, app market and Symphony, what Wix has invoiced and paid, and whether Wix's latest payment to them went through. Use when an agency or partner asks how much they earned or made in revenue share, wants the figures their Wix Studio earnings dashboard shows, asks whether Wix has paid them or why a payment failed, or which client sites or plans their revenue share came from. Not for Partner Program level or points, or for a site's own sales and payouts.

### [Track a Client's Site Status](references/studio-workspace/track-client-site-status.md)
Reports where one client's Wix site stands after launch, for the agency or partner that built it — whether it's published and when it was last updated, whether it has a Premium plan, whether a custom domain is connected, and whether the client has access — as a short read-only status summary with what's set up, what's missing and one suggested next step. Use when a partner asks how a client's site is doing, whether it's live, whether it has a Premium plan, or whether anything is missing on it. Not for traffic, visitors or sales (use Query Site Analytics).

### [Track Partner Program Level](references/studio-workspace/track-partner-program-level.md)
Reads a Wix partner's standing in the Wix Partners Program — their level (Pioneer, Creator, Icon or Legend), total points, the points left to reach the next level, and the achievements that earned those points, such as Premium plans on client sites and Wix certifications. Use when an agency or partner asks for their partner level, tier, status or points, how far they are from the next level, where their points come from or which of their sites and certifications earned them, or how to earn more points. Not for partner earnings or payouts.

---

## Stores

- **Choose the product API from the target site's catalog version.** Use Catalog V3 when the target site's context confirms V3. If context says V1, omits the version, or gives conflicting information, call [Get Catalog Version](https://dev.wix.com/docs/api-reference/business-solutions/stores/catalog-versioning/get-catalog-version) for that site first. Send only `GET https://www.wixapis.com/stores/v3/provision/version` and wait for the response before searching for product methods, documentation or schemas. Use Catalog V1 only when `catalogVersion` is `V1_CATALOG`. To change an existing product, skip this separate call: the update and price rule recipes check the version in their scripts.
- **Find, price-check, count or list products, including products without a picture, on a V3 or unconfirmed catalog** → Open [Find Products (Query and Search, Catalog V3)](https://dev.wix.com/docs/api-reference/business-solutions/stores/skills/find-products-query-and-search-catalog-v3) before looking up product endpoints. It also covers reading a product's pictures: a missing picture list means that it was not requested, not that the product has no picture. Open [Query Products (Catalog V1)](https://dev.wix.com/docs/api-reference/business-solutions/stores/skills/query-products-catalog-v1) instead only after Get Catalog Version returns `V1_CATALOG` or a V3 call fails with `CATALOG_V1_SITE_CALLING_CATALOG_V3_API`.
- **Replace existing products** → Before searching for API methods, open [Create Product (Catalog V3)](https://dev.wix.com/docs/api-reference/business-solutions/stores/skills/create-product-catalog-v3) for Catalog V3 or an unknown version, or [Create Product (Catalog V1)](https://dev.wix.com/docs/api-reference/business-solutions/stores/skills/create-product-catalog-v1) for confirmed Catalog V1. If one replacement is blocked, create only the ready listings the merchant approved and end the turn with all originals intact. Delete originals only after every requested replacement is verified and the merchant has approved deletion.
- **Create a named product with no approved selling price** → Read [Create Product (Catalog V3)](https://dev.wix.com/docs/api-reference/business-solutions/stores/skills/create-product-catalog-v3) and ask for the price before looking up site context or API methods when the store uses Catalog V3 or its version is unknown.
- **Change stock or pre-orders on a V3 or unconfirmed catalog, for one product or the whole store** → When the site context says V1, call Get Catalog Version first, as above: the context can be wrong. Unless it returns `V1_CATALOG`, open [Update Product Stock and Pre-Order (Catalog V3)](https://dev.wix.com/docs/api-reference/business-solutions/stores/skills/update-product-stock-and-pre-order-catalog-v3) before looking up inventory endpoints. For many products, follow its Put Many Products in Stock section.
- **Update a product, add or replace its pictures, change its tags, or preview a bulk rename on a V3 or unconfirmed catalog** → Open [Update Product with Options (Catalog V3)](https://dev.wix.com/docs/api-reference/business-solutions/stores/skills/update-product-with-options-catalog-v3) before product lookup or method discovery, and no find or V1 recipe next to it: it finds the product and checks the version in its own script. The recipe covers shipping weight and unit conversion. For a partial text edit, retrieve and patch the existing Rich Content document with the current revision.
- **Change many prices by a rule (a percentage, a margin, .99 endings), finish or replace such a change, or put original prices back, also from a list the user gives** → Open [Change Prices by Rule (Catalog V3)](https://dev.wix.com/docs/api-reference/business-solutions/stores/skills/change-prices-by-rule-catalog-v3) before reading or writing prices. A rule that runs twice stacks, and a list exported after the change does not hold the original prices. The recipe handles both.
- **Rename, add or delete product options or choices (colors, sizes), including options no product uses, or rename a modifier (a dropdown or text box on the product page)** → Open [Update Product with Options (Catalog V3)](https://dev.wix.com/docs/api-reference/business-solutions/stores/skills/update-product-with-options-catalog-v3) before looking up customization endpoints. It has a complete example for each.
- **Finish any Stores change** → Report it from what was saved. A success status or count is not proof: the catalog can accept a field and ignore it. Compare the saved value of every item you changed with the request, in the returned entity if it holds that field, otherwise with a new read. Then say what changed, what did not, and the error the API gave for it. After a timeout, read before you retry. If you can't confirm the result, say so. Never call it done or still running.
- **Before you say a Stores change can't be made** → Check. A recipe that doesn't mention it proves nothing: look up the method and its fields in the API docs. After a rejection, read which field the error names and what that field holds, because an ID and a name have different limits. Never change or invent the user's values to get past a rejection.

### [Change Store Currency](references/stores/change-store-currency.md)
Changes the store's payment currency through Site Properties and explains delayed currency updates in catalog responses.

### [TikTok Catalog Sales Plan](references/stores/tiktok-catalog-sales-plan.md)
Helps a Wix store sell on TikTok after it adds its products to a TikTok for Business catalog through the TikTok Catalog sales channel: a short note on why TikTok suits the business, then a plan the owner picks from, covering product readiness for TikTok's catalog, the TikTok Pixel, a TikTok discount code, TikTok posts and an ad with TikTok Ads. Use when the owner says their store is connected to TikTok, or asks what to do next to sell there. Its product check needs Catalog V3. Doesn't connect the channel or check whether it's connected.

### [Create Product (Catalog V1)](references/stores/create-product-catalog-v1.md)
Creates and replaces products on Catalog V1 sites. Covers simple products, options, verification of saved values, and protection of originals during partial replacements.

### [Create Product (Catalog V3)](references/stores/create-product-catalog-v3.md)
Creates or replaces Wix Stores products on Catalog V3 and checks readiness when the version is uncertain. Covers price approval, single and bulk creation, inventory, downloads, images, options, variants, SKUs, verification and safe replacement.

### [Find Products (Query and Search, Catalog V3)](references/stores/find-products-query-and-search-catalog-v3.md)
Find, search, query, and list products from a Wix Store using Catalog V3 Search Products, Query Products, Get Product, and Query Inventory Items: by name, SKU, option choice, stock status, price, or missing pictures, with sorting and paging; reading one product's variants, pictures and details; and listing products with their variant count and stock.

### [Google Sales Plan](references/stores/google-sales-plan.md)
Helps a Wix store sell on Google after it connects through the Google & YouTube or Google Catalog sales channel: a short note on why Google suits the business, then a plan the owner picks from, covering product readiness for Google's rules, cart reminders, YouTube Shorts and a Shopping campaign with Google Ads with Wix. Use when the owner says their store is connected to Google or YouTube, or asks what to do next to sell there. Its product check needs Catalog V3. Doesn't connect the channel or check whether it's connected.

### [Query Products (Catalog V1)](references/stores/query-products-catalog-v1.md)
Finds products and checks prices on Catalog V1 sites. Open it only after Get Catalog Version returned `V1_CATALOG` or a V3 call failed with `CATALOG_V1_SITE_CALLING_CATALOG_V3_API`; an app that reports V1 is not enough. Covers filtering, sorting, and pagination.

### [Pinterest Catalogs Sales Plan](references/stores/pinterest-catalogs-sales-plan.md)
Helps a Wix store sell on Pinterest after it uploads its product catalog to a Pinterest business account through the Pinterest Catalogs sales channel: a short note on why Pinterest suits the business, then a plan the owner picks from, covering product readiness for Pinterest's catalog rules and a month of scheduled Pins that link to the products. Use when the owner says their store is connected to Pinterest, or asks what to do next to sell there. Its product check needs Catalog V3. Doesn't connect the channel or check whether it's connected.

### [Manage Store Categories (Catalog V3)](references/stores/manage-store-categories-catalog-v3.md)
Organizes a Wix Store's products into categories with the Catalog V3 Categories API. Covers listing the category tree and finding a category by name; creating categories and subcategories; renaming a category or changing its description or URL slug; hiding or showing it; reordering it or moving it under another parent; deleting it; and adding products to a category, removing them, listing what a category holds, or moving all of a category's products to another category. Use when the user wants to see, set up, reorganize or clean up their store categories, or asks which products are in a category.

### [Update Product Stock and Pre-Order (Catalog V3)](references/stores/update-product-stock-and-pre-order.md)
Changes the stock and pre-order settings of existing Catalog V3 product variants through their inventory items. Covers finding a variant's inventory item by product name or SKU, setting a quantity, adding or removing units, marking a variant in or out of stock, putting many products or the whole catalog in stock and creating the inventory items they lack, starting or stopping quantity tracking, and enabling or disabling pre-orders with a message and a limit.

### [Change Prices by Rule (Catalog V3)](references/stores/change-prices-by-rule-catalog-v3.md)
Changes the prices of many existing Catalog V3 products by one rule, once, from the original prices. Covers raising or lowering prices by a percentage, adding a margin or import costs, a different factor above a price limit, prices that end in .99, finishing a price change that stopped partway, replacing one rule with another, putting old prices back, and what to do when nobody recorded the old prices. Use when the user wants a price change calculated from current or earlier prices, for a group of products or the whole store. To set one product to a given price, use Update Product with Options.

### [Update Product with Options (Catalog V3)](references/stores/update-product-with-options.md)
Updates products on Catalog V3 sites and previews bulk renames. Covers version checks when site information is uncertain, product lookup, revision checks, preserving rich descriptions, renaming or adding options and choices such as colors and sizes, renaming modifiers (dropdowns and text boxes), deleting options no product uses, prices and SKUs, shipping weight, visibility, adding or replacing product pictures, adding or removing product tags, attaching a PDF to fix ITEM_NOT_FOUND_IN_CATALOG, and what to do when a physical product should be digital or the reverse.

### [Meta Catalog Sales Plan](references/stores/meta-catalog-sales-plan.md)
Helps a Wix store sell on Instagram and Facebook after it connects to Meta through the Meta Catalog sales channel: a short note on why those channels suit the business, then a plan the owner picks from, covering product readiness for Meta's catalog, social posts, a discount email, cart reminders and a sales ad. Use when the owner says their store is connected to Instagram or Facebook, or asks what to do next to sell there. Its product check needs Catalog V3. Doesn't connect the channel or check whether it's connected.

### [Stores Dashboard Navigation](references/stores/stores-dashboard-navigation.md)
"Builds direct links to Wix Stores and eCommerce dashboard pages on manage.wix.com — products list, edit a specific product, categories, inventory, orders list, a specific order, abandoned checkouts, gift cards, shipping and tax settings. Pairs each main Stores/eCommerce entity with its read API so you can fetch an entity and hand back a 'view it in your dashboard' link. Use when the user asks where something is in the Wix dashboard, wants a direct link to a dashboard page, or you need a dashboard URL to include with the result of an API operation."

<!-- automations-builder-sync:begin -->
## Aria Routines

---

## Automations

### [Build and Manage Wix Automations](references/automations/build-and-manage-automations.md)
Create, update, activate or deactivate Wix Automations with app actions, trigger filters, conditions, delays, variables, branches and schedules, and check their current status, using the public Wix Automations APIs.

<details>
<summary>Supporting references for Build and Manage Wix Automations — prerequisites and topic guides, not standalone workflows</summary>

After reading the entry point, load the matching supporting reference using the descriptions below.

For entity IDs/keys or provider-owned configuration, load [Automations Entity and Provider Configuration](references/automations/entity-ids-and-providers.md) before selecting or preserving values.

- [Automations API Catalog](references/automations/api-catalog.md)
  Discover site-specific triggers and actions, authenticate public Automation API calls, and choose the API for validation, persistence or catalog lookups.

- [Automations Graph and Data Model](references/automations/automation-model.md)
  Assemble builder-editable automation graphs with valid node relationships, namespaces and ancestor data access.

- [Automations Trigger Configuration](references/automations/triggers.md)
  Select and configure automation triggers, trigger filters and event payload schemas using the site catalog.

- [Automations Action Configuration](references/automations/actions.md)
  Configure app-defined automation actions from their input schemas and preserve supported existing action mappings.

- [Automations Entity and Provider Configuration](references/automations/entity-ids-and-providers.md)
  Resolve entity identifiers through verified vertical read APIs and find provider-owned automation configuration workflows.

- [Automations Email Actions](references/automations/email-actions.md)
  Initialize new automation email actions, including additions during updates, then configure content, recipients and sender while preserving existing emails.

- [Automations Mapping Expressions](references/automations/bracket-expressions.md)
  Write builder-compatible automation mapping expressions, literals and data references.

- [Automations Conditions](references/automations/conditions.md)
  Configure visual and code conditions while preserving boolean intent, comparison boundaries and builder editability.

- [Automations Delays Variables and Branches](references/automations/special-actions.md)
  Configure delay, rate-limit, variable and parallel-branch steps, preserving supported existing step metadata.

- [Automations Schemas and Scheduling](references/automations/schemas-and-scheduling.md)
  Configure dynamic schemas and scheduled automation triggers with correct timezone and calendar behavior.

- [Automations Validation and Persistence](references/automations/validation-and-verification.md)
  Validate automation configuration, check builder compatibility, persist changes and verify the saved result.

- [Automations Activation Status](references/automations/activation-status.md)
  Inspect or change active status with lock checks, revision handling and read-back, without requiring unrelated repairs before deactivation.

</details>

<!-- automations-builder-sync:end -->
