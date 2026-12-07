---
name: "Add Third-Party Apps to a Wix Headless Site"
description: "Adds App Market apps to a Wix Headless site for needs Wix's own business solutions don't cover, such as a cookie consent banner, reviews, email and SMS marketing, ads tracking or print on demand. Lists the partner apps recommended on headless, installs the app through the Apps Installer API, hands the owner the setup step only the app's own panel can do, adds the marker element a widget needs in the custom frontend, and checks the result on the live page."
---

# Add Third-Party Apps to a Wix Headless Site

A Wix Headless site gets App Market apps the same way any Wix site does: the app is installed on the site and set up in its own panel in the dashboard. What differs is the page. The app's embedded script reaches a headless page through the Wix site scripts, and a widget that an editor site places on a page is a marker element in the custom frontend instead.

## Apps recommended on headless

| Need | App | `appDefId` | Runs as |
|---|---|---|---|
| Cookie consent banner, GDPR, CCPA | Usercentrics for Wix | `b8cfbda5-91e8-45ad-8c8d-4d4700534ab5` | Embedded script |
| Reviews, testimonials, star ratings | Fera Reviews | `c9064755-5cc8-4faf-a5a6-41a0150a6640` | Embedded script, widget |
| Google reviews | Google Reviews | `f20b0377-bc3e-418d-9d73-2ac147543483` | Embedded script, widget |
| Email marketing, newsletter, SMS | Klaviyo: Email Marketing & SMS | `b4f8769a-a44e-4da3-931f-403feb5611c6` | Dashboard |
| TikTok ads, TikTok pixel | TikTok Ads | `fa64cde5-77c7-4669-8d13-eee2ff00da0d` | Dashboard |
| Print on demand | Printful: Print on Demand | `50d0aa3b-fb2d-4b54-9f73-db7c07c7392c` | Dashboard |

For a need outside the table, [Search Market Listings](https://dev.wix.com/docs/api-reference/app-management/market-listing/search-market-listings) finds the app's `appId` by name or keyword; match `basicInfo.name` before using it:

```bash
curl -X POST 'https://www.wixapis.com/devcenter/app-market-listing/v1/market-listings/search' \
  -H 'Authorization: <AUTH>' \
  -H 'Content-Type: application/json' \
  -d '{ "searchTerm": "<app name>" }'
```

App notes:

- **Usercentrics**: a headless site with no consent app grants every consent category by default, so analytics and advertising code runs before any visitor choice ([Manage Cookie Consent](https://dev.wix.com/docs/go-headless/wix-managed-headless/full-integration-astro/feature-guides/manage-cookie-consent)). Usercentrics sets the visitor's choice through the Wix consent runtime, which the site's custom code, marketing tags and Wix Analytics follow. Wix's own cookie banner app does not display on a headless page. A site runs one consent solution: a banner in the site's code beside Usercentrics shows a second one.
- **Fera**: its markers are `<div data-fera-container="all_reviews"></div>`, and per product `product_reviews` or `product_reviews_summary` with `data-product-id` ([Fera Widgets API](https://developers.fera.ai/docs/widgets)).
- **Google Reviews**: several App Market apps share the name. The ID above is the one listed at `https://www.wix.com/app-market/google-reviews-widget`.
- **Printful**: sells through Wix Stores, which the site needs.

## Step 1: Confirm the app with the user

Installing adds an app to the live site, and many apps have paid plans or trials. Tell the user the app, what it does for their need, and that they finish its setup in the app's panel, and wait for a yes.

## Step 2: Read what the site already has

[Get Installed Apps](https://dev.wix.com/docs/api-reference/business-management/app-installation/app-installation/get-installed-apps) with a site-scoped token returns every app instance on the site:

```bash
curl -X GET 'https://www.wixapis.com/apps-installer-service/v1/app-instances' \
  -H 'Authorization: <AUTH>'
```

The app's `appDefId` in `appInstances[]` means it is installed: skip to Step 4.

## Step 3: Install the app

[Install App](https://dev.wix.com/docs/api-reference/business-management/app-installation/app-installation/install-app):

```bash
curl -X POST 'https://www.wixapis.com/apps-installer-service/v1/app-instance/install' \
  -H 'Authorization: <AUTH>' \
  -H 'Content-Type: application/json' \
  -d '{
    "tenant": {
      "tenantType": "SITE",
      "id": "<SITE_ID>"
    },
    "appInstance": {
      "appDefId": "<APP_DEF_ID>"
    }
  }'
```

Returns `appInstance.id`. The app now appears in the site's installed apps and does nothing on the site yet.

## Step 4: Hand the owner the app's setup

An installed third-party app stays inactive until the owner goes through its setup in the app's own panel: signing up or connecting an account, choosing a plan or trial, picking the site, activating. No API reaches that panel. Send the owner the installed-apps page and the app to open:

```
<App name> is installed on your site. To finish, open
https://manage.wix.com/dashboard/<SITE_ID>/manage-installed-apps, open <App name> and go
through its setup. Tell me when it's done and I'll check the live site.
```

When the owner finishes, an embedded-script app's script is part of the site's scripts.

## Step 5: The frontend

An embedded script reaches a headless page through the Wix site scripts, with nothing in the site's code:

- A Wix-managed Astro site serves them with every page.
- A static upload loads them in the browser through the `<script id="wix-site-script" …>` tag the upload adds to each HTML page. A page without that tag runs no app scripts.
- A self-managed site loads them with the site scripts tag from [Load Site Scripts on a Self-Managed Project](https://dev.wix.com/docs/go-headless/self-managed-headless/site-scripts/load-site-scripts-on-a-self-managed-project).

The app's script copied into the page files loads a second time, outside the visitor's consent.

A widget app's script loads on every page and draws its widget into each marker element it finds; a page with no marker shows no widget. On a headless site the marker goes in the frontend code where the design puts the widget, and the site is released. The markup is in the app's developer docs or its panel.

Dashboard apps need nothing in the frontend.

## Step 6: Check the live page

Load the live site in a browser as a new visitor. A request that does not run JavaScript, such as `curl`, misses app scripts on a static upload.

- A widget app shows its widget in each marker.
- A consent app shows its banner on the first visit, and the visitor's choice changes `window.consentPolicyManager.getCurrentConsentPolicy().policy` and holds after a reload.
- A dashboard app has nothing on the page; its panel shows the account connected.
