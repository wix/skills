# SEO tags: what every page carries

Read when you write or wire pages, on any stack. Search engines and link previews read the HTML of
a page.

## Every page

- A `<title>` and a `<meta name="description">`, different on each page.
- `lang` on `<html>`.
- One `<h1>`, and `alt` text on each picture.
- The Open Graph tags `og:title`, `og:description` and `og:image`.

On managed Astro, a page at a fixed address takes its title, description and social tags from Wix:
"Main pages on managed Astro" below. On a static site the tags are in the files, and the owner
changes them through you, not in the dashboard. Say so when you close.

## Main pages on managed Astro

A main page is a page at a fixed address: the home page, an about page, a list. Wix adds its
title, description and social tags to the HTML on the server, from the SEO settings of the site,
where the owner edits them. A tag the page writes itself comes first and hides the owner's. These
pages pass no `title` and no `description` to the site layout, and write no Open Graph tags.

After the release, set the title and the description of each main page in Wix: Set Item SEO Tags
with item type `STATIC_PAGE` and `publish: true` (`wix-manage/references/seo/manage-seo-tags.md`).
List Item SEO Tags returns one entry for each main page of the released site. Use its `itemId` as
returned: `{siteId}_HOME` for the home page, `{siteId}_{name}` for another page. A page with
nothing set shows the name of the page and the name of the site.

## Item pages: a product, a post, a service, an event

- **Managed Astro.** The shipped item pages render the owner's SEO settings on the server. Keep
  their SEO pieces as the vertical's `INSTRUCTIONS.md` says. A page you create for one item passes
  the `title` and `description` of the item to the site layout. A page of one CMS item is the
  exception: "CMS item pages on managed Astro" below.
- **A static or reference-mode site.** One file serves every item, so the tags come from the item
  when it loads. Set the title, the description and the Open Graph tags from the fields the
  vertical's `static.md` names. Add a `<link rel="canonical">` with the address of the page, and
  the item's structured data (`application/ld+json`: `Product`, `BlogPosting`, `Event`) from the
  same fields. A crawler that does not run JavaScript does not see these tags; the Astro build
  renders them on the server. Say so when you close.

## CMS item pages on managed Astro

A CMS item route is a dynamic route that renders one item of a Wix Data collection
(`src/pages/recipes/[slug].astro`). Its pages are written for the site, not shipped, so a site can
hold routes that carry none of the SEO pieces. Whenever you edit a site that has such routes, bring
each one in line with the item page skeleton in `templates/cms/INSTRUCTIONS.md`. The route exports
the collection it serves, with its own `collectionId` and the route param mapped to the field key
that holds the slug:

```ts
export const wixMetadata = {
  appDefId: "e593b0bd-b783-45b8-97c2-873d42aacaf4", // Wix Data (CMS), the same on every CMS item route
  pageIdentifier: "wix.data.sub_pages.item",
  collectionId: "recipes",
  identifiers: { slug: "slug" },
};
```

And it renders `<SEO.Tags>` in the layout's `seo-tags` slot from `loadSEOTagsServiceConfig` with
item type `WIX_DATA_PAGE_ITEM`, passing the item's own title and description to the layout only
when the service returns no tags. The export is how Wix knows which collection the route serves:
Wix's sitemap and the owner's SEO settings for the collection key on it.

The imports come from `@wix/seo` at `^1.0.137` or later. A project that lists an earlier range, or
none, gets that range in `package.json` and an install before the build.

Wix also injects the site's static-page SEO tags into every page, so an item page that renders
`<SEO.Tags>` would carry two sets. `astro.config.mjs` turns that off for item pages with
`wix({ htmlEmbeds: { skipStaticSeoTagsOnItemPages: true } })`, which needs `@wix/astro` at `^3.2.0`
or later. A new project has it. On a site whose config calls `wix()` without it, add it once every
dynamic route that exports `wixMetadata` with an `appDefId` renders its own `<SEO.Tags>`, not
before: a route without them would be left with no SEO tags at all.

## What Wix serves

Wix serves its own `robots.txt` and `sitemap.xml` on the site's address. A file uploaded with one
of those names is not served; do not upload them. The owner sets a site's SEO in the dashboard;
the recipes are `wix-manage/references/seo/`.
