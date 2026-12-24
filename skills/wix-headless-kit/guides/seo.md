# SEO tags: what every page carries

Read when you write or wire pages, on any stack. Search engines and link previews read the HTML of
a page.

## Every page

- A `<title>` and a `<meta name="description">`, different on each page.
- `lang` on `<html>`.
- One `<h1>`, and `alt` text on each picture.
- The Open Graph tags `og:title`, `og:description` and `og:image`.

On managed Astro, Wix supplies the title, description and social tags of a page at a fixed address
("Main pages on managed Astro" below) and of an item page with a Wix SEO item type ("Item pages"
below). On a static site the tags are in the files, and the owner changes them through you, not in
the dashboard. Say so when you close.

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

## Item pages: a product, a post, a service, an event, a program

- **Managed Astro, an item with a Wix SEO item type** (a product, a store category, a post, a blog
  category, a service, a rental, an event, a program, a CMS item). The page exports `wixMetadata`
  and renders `<SEO.Tags>` in the layout's `seo-tags` slot from `loadSEOTagsServiceConfig`. Keep
  these SEO pieces as the vertical's `INSTRUCTIONS.md` says, and wire a page you create the same
  way. `<SEO.Tags>` writes the `<title>`, the description and the social tags from the owner's SEO
  settings. The page writes none of its own next to them: it would carry two titles, and its own
  comes first and hides the owner's. The item's own title goes to the site layout only as the
  fallback, when the service returns no tags (`seoTagsServiceConfig?.tags?.length` is 0 or
  missing). The storefront pages always pass `title`; the storefront layout leaves it out when the
  `seo-tags` slot is filled.
  - A program (Online Programs) has the item type `CHALLENGES_PAGE` and the page metadata
    `WIX_APPS.onlinePrograms.programPageMetadata`, which needs `@wix/essentials` at `1.0.16` or
    later. The shipped program page writes the values out, so it also works with an earlier version.
  - A CMS item needs its collection too: "CMS item pages on managed Astro" below.
- **Managed Astro, an item with no Wix SEO item type** (a pricing plan, a portfolio project or
  collection, a donation campaign, a blog tag). The page renders no `<SEO.Tags>`. It passes the
  `title` of the item, and the `description` when there is one, to the site layout.
- **A static or reference-mode site.** One file serves every item, so the tags come from the item
  when it loads. Set the title, the description and the Open Graph tags from the fields the
  vertical's `static.md` names. Add a `<link rel="canonical">` with the address of the page, and
  the item's structured data (`application/ld+json`: `Product`, `BlogPosting`, `Event`) from the
  same fields. A crawler that does not run JavaScript does not see these tags; the Astro build
  renders them on the server. Say so when you close. On Wix static hosting, the site's
  `_wix/pages.json` lists its public pages, and an item page with a Wix SEO item type has an entry
  with its mapping there: Wix's sitemap, and the address Wix gives a product or a post, follow it
  (the vertical's `static.md`, "The page manifest"). Whenever you edit a site whose item page has
  no such entry, add it in the same upload.

## CMS item pages on managed Astro

A CMS item route is a dynamic route that renders one item of a Wix Data collection
(`src/pages/recipes/[slug].astro`). Its pages are written for the site, not shipped, so a site can
hold routes that carry none of the SEO pieces. A route you write in this change gets both pieces
below, as the item page skeleton in `templates/cms/INSTRUCTIONS.md` has them. A route the site
already had gets the first and keeps its own head tags: "A route the site already had" below.

The route exports the collection it serves, with its own `collectionId` and the route param mapped
to the field key that holds the slug:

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

### A route the site already had

Whenever you edit a site that has CMS item routes, check each one.

- **The export: always.** Add `wixMetadata` to every CMS item route that lacks it. It changes
  nothing on the page: it lets Wix list the route's items in the sitemap and show the collection
  in the owner's SEO settings.
- **`<SEO.Tags>`: only when the user asks.** A route that does not render them keeps its head as
  it is. `<SEO.Tags>` write the page's title, description, canonical and social tags from the
  collection's SEO pattern, in place of what the page writes today. Until the owner sets a
  pattern, the title is the item's title field and the site name, so a title written for the page
  is lost. So are translations that live in the code, and canonical or `hreflang` links the page
  writes itself. Do not render both: the page would carry two titles and two canonicals.
- **Say so when you close.** Name the routes you left, and say that the SEO settings of their
  collections in the dashboard do not reach those pages until they render `<SEO.Tags>`. Offer the
  switch, with what it replaces. On a yes, bring the route in line with the skeleton: the SEO
  service is the source of the head tags, the item's own title and description stay only as the
  fallback for when the service returns none, and the page's own canonical goes.
- **`skipStaticSeoTagsOnItemPages` stays off** while any route that exports `wixMetadata` does not
  render `<SEO.Tags>`: with it on, that route loses the tags Wix injects, the `noindex` of a site
  whose indexing is off among them. A route you add to such a site renders `<SEO.Tags>` and so
  carries the injected set too, until the last route is switched. Say that when you close.

## What Wix serves

Wix serves its own `robots.txt` and `sitemap.xml` on the site's address. A file uploaded with one
of those names is not served; do not upload them. The owner sets a site's SEO in the dashboard;
the recipes are `wix-manage/references/seo/`.
