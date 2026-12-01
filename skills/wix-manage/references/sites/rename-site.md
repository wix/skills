---
name: "Rename a Site"
description: Renames a Wix site, the name shown in My Sites, the dashboard, and the browser tab and link previews of the live site. Covers the rename call, how the live site picks up the new name on headless and editor sites, and the business name and site URL as separate settings. Use when the user wants to change a site's name.
---
# Rename a Site

A site's name is its `siteDisplayName` site property. My Sites and the dashboard show it, and the live site renders it in the browser tab and link previews (the default SEO title is `{page name} | {site name}`).

## Rename

Site call:

```
POST https://www.wixapis.com/site-properties/v4/properties/business-profile

{ "businessProfile": { "siteDisplayName": "<NEW_NAME>" }, "fields": { "paths": ["siteDisplayName"] } }
```

Response: `{}`. A path in `fields.paths` with no value in `businessProfile` is cleared. [Update Business Profile](https://dev.wix.com/docs/api-reference/business-management/site-properties/properties/update-business-profile)

## The live site

My Sites and the dashboard show the new name at once. The live site's pages are cached:

- **Editor and Studio sites**: the pages show the new name within about a minute.
- **Headless sites** (`namespace: HEADLESS` in Query Sites): the pages keep the old name until the site is published. Publishing a headless site puts nothing else live.

Publish, site call, no body:

```
POST https://www.wixapis.com/site-publisher/v1/site/publish
```

Response: `{}`. The pages show the new name within seconds. On an editor site a publish also puts the editor's saved, unpublished changes live. [Publish Site](https://dev.wix.com/docs/api-reference/account-level/sites/site-actions/publish-site)

`published` and `namespace` come from [Query Sites](query-sites.md):

```
POST https://www.wixapis.com/site-list/v2/sites/query

{ "query": { "filter": { "id": { "$in": ["<SITE_ID>"] }, "namespace": { "$in": ["WIX", "HEADLESS"] } } } }
```

## Separate settings

- **Business name** (`businessName`, same call and path rules): the business's name in business info and invoices. Not changed by a rename.
- **Site URL**: the `name` field in Query Sites, used in the free address `<account>.wixsite.com/<name>`. Not changed by a rename. No public API changes it.
