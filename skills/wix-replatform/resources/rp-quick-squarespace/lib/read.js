'use strict';

// Reading a public Squarespace site, through the shared public reader.
//
// ⚠️ NOT `?format=json`. Squarespace's platform-wide robots.txt disallows `/*?format=json` (and
// `page-context`, `main-content`, `json-pretty`, `ical`) for every crawler, on every Squarespace
// site. That route is how this platform is usually read, and quick mode does not use it: the shared
// reader refuses a disallowed path before the request is sent.
//
// What is allowed is the site's own sitemap and its pages, and a Squarespace page carries the same
// product model the JSON route would have returned:
//
//   `<... data-context="{...}">`                -> `.product`: variants, stock, images, tags, slug
//   `Static.SQUARESPACE_CONTEXT`                 -> `.product`: variants (stock nested in `stock`)
//   `<div id="productDetails" data-variants=…>`  -> variants, with the page's `Product` JSON-LD
//
// Three templates exist in the wild, and a store may use any of them, so the reader handles all
// three; two were never enough.
//
// Categories are the one thing the page model leaves out: they live only in the collection response
// the disallowed route would have returned. They are still readable the way a visitor reads them --
// the store page links each category as `?category=<name>` (which robots.txt does NOT disallow), and
// that category's page lists the products in it. One request per category.
//
// Discovery never guesses a collection path. The sitemap lists every page; each collection root is
// read once and classified by its own body class (`collection-type-products` / `-blog`), because a
// store can live at `/shop`, `/merch`, `/merch-1` or `/art`, and guessing finds the first and misses
// the rest.
const publicRead = require('../../rp-quick-runtime/lib/public-read.js');
const shape = require('../../rp-quick-runtime/lib/source-shape.js');
const pageReader = require('../../rp-quick-runtime/lib/page-reader.js');

const SITEMAP = '/sitemap.xml';
const FORMAT_JSON_PROBE = '/shop?format=json';

const unescapeHtml = (value) => String(value == null ? '' : value)
  .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function sitemapPaths(xml) {
  return [...String(xml).matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => {
    try { return new URL(match[1]).pathname; } catch { return null; }
  }).filter(Boolean);
}
const rootOf = (pathname) => pathname.split('/').filter(Boolean)[0] || null;
// A page says what kind of collection it is in its own body class; 7.0 and 7.1 both set it.
// The class carries the collection's LAYOUT too -- `collection-type-blog-side-by-side` is a blog --
// so the kind is the first word of it. Matching the whole class exactly dropped a live site's blog
// and its posts entirely, without reporting anything.
const COLLECTION_KINDS = ['products', 'blog'];
function collectionType(html) {
  const body = (String(html).match(/<body[^>]*class="([^"]*)"/) || [])[1] || '';
  const found = body.match(/collection-type-([a-z-]+)/);
  if (!found) return null;
  return COLLECTION_KINDS.find((kind) => found[1] === kind || found[1].startsWith(`${kind}-`)) || found[1];
}
function jsonLd(html, type) {
  for (const match of String(html).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { const parsed = JSON.parse(match[1]); if (parsed && parsed['@type'] === type) return parsed; } catch { /* a block that is not JSON is not ours to fix */ }
  }
  return null;
}
// A page nested UNDER a store collection -- `/<store>/consult` beside `/<store>/p/<item>` -- is an
// ordinary page, not a product, and the sitemap lists both. Without telling them apart, such a page
// reads as a product whose template we cannot parse, which blocks preflight (it samples one) and
// reports ordinary pages as skipped products, marking a complete run partial.
//
// The test is positive page evidence, never a missing product marker: Squarespace builds a nested
// page out of page sections (`data-page-sections`) and gives a product item its own `data-item-id`.
// Deciding by a MISSING `data-item-id` would be worse than the bug -- a template that states one
// differently would have all of its products quietly passed over as pages -- so a page must say so
// itself, and anything else stays a product item whose template this adapter could not read.
const isNestedPage = (html) => /data-page-sections/.test(String(html)) && !/data-item-id/.test(String(html));

const attribute = (html, name) => { const found = String(html).match(new RegExp(`${name}="([^"]*)"`)); return found ? unescapeHtml(found[1]) : null; };

// The 7.1 product model, carried by the product block itself.
function productFromContext(html) {
  const raw = attribute(html, 'data-context');
  if (!raw) return null;
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch { return null; }
  return parsed && parsed.product && Array.isArray(parsed.product.variants) ? parsed.product : null;
}
// The site model Squarespace hands every page. Its `product` carries the variants when the page has
// no `data-context` block; its `website` carries the site title, which the JSON-LD name repeats.
function squarespaceContext(html) {
  const at = String(html).indexOf('Static.SQUARESPACE_CONTEXT');
  if (at < 0) return null;
  const start = String(html).indexOf('{', at);
  if (start < 0) return null;
  let depth = 0; let inString = false; let escaped = false;
  for (let index = start; index < html.length; index += 1) {
    const character = html[index];
    if (inString) { if (escaped) escaped = false; else if (character === '\\') escaped = true; else if (character === '"') inString = false; continue; }
    if (character === '"') inString = true;
    else if (character === '{') depth += 1;
    else if (character === '}') { depth -= 1; if (depth === 0) { try { return JSON.parse(html.slice(start, index + 1)); } catch { return null; } } }
  }
  return null;
}
function productFromSiteContext(html) {
  const context = squarespaceContext(html);
  const product = context && context.product;
  if (!product || !Array.isArray(product.variants)) return null;
  return { ...product, siteTitle: context.website && context.website.siteTitle };
}
// The 7.0 product: variants in their own attribute, the rest from the page's Product JSON-LD.
function productFromDetails(html) {
  const block = String(html).match(/<div[^>]*id="productDetails"[^>]*>/);
  if (!block) return null;
  const raw = (block[0].match(/data-variants="([^"]*)"/) || [])[1];
  if (!raw) return null;
  let variants = null;
  try { variants = JSON.parse(unescapeHtml(raw)); } catch { return null; }
  if (!Array.isArray(variants)) return null;
  const ld = jsonLd(html, 'Product') || {};
  const itemId = (block[0].match(/data-item-id="([^"]*)"/) || [])[1]
    || (String(html).match(/data-item-id="([^"]*)"/) || [])[1] || null;
  return { id: itemId, title: ld.name || null, description: ld.description || null, brand: ld.brand || null, image: ld.image || null, variants, legacy: true };
}

// Squarespace states a price in whichever of these shapes its template uses. Each is the site's own
// number; none of them is inferred, and a variant that states none is refused by the shared shape.
function variantPrice(value) {
  // Zero is a price (a free item); only an absent value is no price.
  if (value === null || value === undefined || value === '') return undefined;
  // These are the page model's own numbers, so a dot is a decimal point ("12.500" is 12.5 dinars).
  // The result is a `shape.decimal`, so the shared shape never re-reads "12.500" as rendered text.
  const amount = (() => {
    if (typeof value === 'string' || typeof value === 'number') return shape.money(value, { machine: true });
    if (value.decimalValue !== undefined) return shape.money(value.decimalValue, { machine: true });
    if (value.value !== undefined && value.currencyCode !== undefined) return shape.fromMinorUnits(value.value, value.fractionalDigits ?? 2);
    if (value.value !== undefined) return shape.money(value.value, { machine: true });
    return undefined;
  })();
  return amount === undefined ? undefined : shape.decimal(amount);
}
const currencyOf = (value) => (value && (value.currency || value.currencyCode)) || undefined;

// One product page as the shared source record. The option names come from the variants' own
// choices, which is the only place this template states them.
// The product slideshow, scoped to the product's own block so a related-products strip or a footer
// image never becomes one of this product's photos.
function slideshowImages(html) {
  const start = String(html).indexOf('id="productSlideshow"');
  if (start < 0) return [];
  const end = String(html).indexOf('id="productDetails"', start);
  const block = html.slice(start, end > start ? end : start + 60000);
  return [...new Set([...block.matchAll(/data-src="([^"?]+)/g)].map((match) => match[1]))].map((url) => ({ url }));
}
// Stock, in whichever shape the template states it. `null` only when it states none at all.
function stockOf(variant) {
  const stock = variant.stock || variant;
  if (stock.unlimited === true || variant.unlimited === true) return true;
  if (typeof variant.soldOut === 'boolean') return !variant.soldOut;
  const quantity = typeof stock.quantity === 'number' ? stock.quantity : typeof variant.qtyInStock === 'number' ? variant.qtyInStock : null;
  return quantity === null ? null : quantity > 0;
}
// "Product name — Site Title" is the page title Squarespace writes into the JSON-LD, not the
// product's own name. The site title comes from the page's own model, never guessed off a dash.
function withoutSiteTitle(name, siteTitle) {
  const suffix = siteTitle ? ` — ${siteTitle}` : null;
  return suffix && name.endsWith(suffix) ? name.slice(0, -suffix.length).trim() : name;
}
// A digital product (`productType: 2`) states its price on the product and carries NO variants at
// all. Requiring a variant skipped every one of them: nine of sixteen products on a live site. The
// price is read from where this source states it -- nothing is inferred -- and the single implicit
// variant is the one Wix needs for a product with no options.
function statedVariants(product) {
  return (product.variants || []).length ? product.variants
    : (product.price ? [{ price: product.price, salePrice: product.salePrice, onSale: product.onSale, soldOut: product.soldOut, attributes: {} }] : []);
}
// The currency the product's first stated price carries. The regional capture reads it through this
// same rule, so a store whose products are all digital states its currency there too.
function productCurrency(product) {
  const [first = {}] = statedVariants(product);
  return currencyOf(first.priceMoney || first.price);
}
function toProductRecord(product, { url, html }) {
  const variants = statedVariants(product);
  const optionNames = [...(product.variantAttributeNames || [])];
  for (const variant of variants) {
    const choices = variant.attributes || Object.fromEntries((variant.optionValues || []).map((choice) => [choice.optionName, choice.value]));
    for (const name of Object.keys(choices)) if (!optionNames.includes(name)) optionNames.push(name);
  }
  const ld = jsonLd(html, 'Product');
  // Whichever template this is, the page states its own site title; the JSON-LD name repeats it.
  const siteTitle = product.siteTitle || ((squarespaceContext(html) || {}).website || {}).siteTitle;
  const pathname = new URL(url).pathname;
  const record = {
    id: String(product.id || pathname),
    slug: product.urlSlug || pathname.split('/').filter(Boolean).pop(),
    // The JSON-LD name carries the site title ("Product — Shop"); the product's own title does not.
    name: shape.text(withoutSiteTitle(String(product.title || (ld && ld.name) || ''), siteTitle)),
    description: product.description || (ld && ld.description) || undefined,
    images: (product.images || []).map((image) => ({ url: image.assetUrl || image.url })).filter((image) => image.url),
    optionNames,
    tags: (product.tags || []).map((name) => ({ name })),
    // The category names the product model states. They become category ids only in extract, which
    // knows the store collection a name belongs to (`<root>/<name>`, as the category pages give it).
    categoryNames: (product.categories || []).map((name) => shape.text(name)).filter(Boolean),
    categories: [],
    variants: variants.map((variant) => {
      const choices = variant.attributes || Object.fromEntries((variant.optionValues || []).map((choice) => [choice.optionName, choice.value]));
      const price = variantPrice(variant.priceMoney || variant.price);
      const sale = variantPrice(variant.salePriceMoney || variant.salePrice);
      const onSale = variant.onSale === true && sale !== undefined && Number(sale.decimal) > 0;
      return {
        sku: variant.sku || undefined,
        choices,
        // On sale, the sale price is what the shop charges and the list price is the compare-at.
        price: onSale ? sale : price,
        compareAtPrice: onSale ? price : undefined,
        // The source states stock three ways; `null` only when it states none at all, which the
        // shared shape turns into "in stock, and on the merchant's list to check".
        inStock: stockOf(variant),
      };
    }),
  };
  // The older template carries the gallery in the page's own slideshow rather than in the model.
  if (!record.images.length) record.images = slideshowImages(html);
  if (!record.images.length && ld && ld.image) record.images = [{ url: String(ld.image) }];
  return { record, currency: productCurrency(product), sourceUrl: url };
}

// --- the reader ---------------------------------------------------------------------------------

function createSquarespaceReader(sourceUrl, options = {}) {
  const reader = publicRead.createReader({ origin: sourceUrl, ...options });

  // Every page the site lists, grouped into collections, each classified by its own page.
  async function discover() {
    const paths = sitemapPaths(await reader.text(SITEMAP));
    const roots = [...new Set(paths.map(rootOf).filter(Boolean))];
    const collections = [];
    for (const root of roots) {
      const items = paths.filter((entry) => entry.startsWith(`/${root}/`));
      if (!items.length) continue; // a page with nothing under it is not a collection we read
      const type = collectionType(await reader.text(`/${root}`));
      if (type === 'products' || type === 'blog') collections.push({ root, type, items });
    }
    return { paths, collections };
  }

  // The category links a store page shows, as the visitor sees them.
  async function categoryLinks(collection) {
    const html = await reader.text(`/${collection.root}`);
    return [...new Set([...String(html).matchAll(/href="([^"]*\?category=[^"&]+)"/g)].map((match) => unescapeHtml(match[1])))];
  }
  // A blog's RSS feed, refused as malformed when it is not one.
  async function rss(collection) {
    const xml = await reader.text(`/${collection.root}?format=rss`);
    if (!/<rss[\s>]|<channel[\s>]/.test(String(xml))) throw new publicRead.MalformedResponseError({ url: `/${collection.root}?format=rss`, expected: 'an RSS feed' });
    return xml;
  }

  // Each category of a store collection, and the products in it, from the links the store page shows.
  async function readCategories(collections) {
    const categories = []; const membership = [];
    for (const collection of collections.filter((entry) => entry.type === 'products')) {
      const links = await categoryLinks(collection);
      for (const link of links) {
        const name = decodeURIComponent((link.split('?category=')[1] || '').replace(/\+/g, ' '));
        if (!name) continue;
        const id = `${collection.root}/${name}`;
        if (categories.some((entry) => entry.id === id)) continue;
        categories.push({ id, name, slug: shape.slug(`${collection.root}-${name}`) });
        const pages = await pageReader.listingPages(reader, link, { origin: sourceUrl, keep: 'category', decode: unescapeHtml });
        const items = [...new Set(pages.flatMap((page) => [...String(page).matchAll(new RegExp(`href="(/${collection.root}/[^"?#]+)"`, 'g'))].map((match) => match[1])))];
        for (const item of items) membership.push({ categoryId: id, path: item });
      }
    }
    return { categories, membership };
  }

  // `done` holds pages an interrupted extract already read (path -> { record } or { note }); `onPage`
  // is told each page as it is read, so a rerun resumes instead of starting over.
  async function readProducts(collections, { done = new Map(), onPage = async () => {} } = {}) {
    const records = []; const notes = []; const seen = new Set();
    let currency;
    for (const collection of collections.filter((entry) => entry.type === 'products')) {
      for (const pathname of collection.items) {
        let entry = done.get(pathname);
        if (!entry) {
          const html = await reader.text(pathname);
          const product = productFromContext(html) || productFromSiteContext(html) || productFromDetails(html);
          // Set aside with its reason, never dropped silently: the import reports it as skipped.
          entry = product
            ? toProductRecord(product, { url: new URL(pathname, sourceUrl).toString(), html })
            : {
              note: {
                sourceId: pathname,
                url: new URL(pathname, sourceUrl).toString(),
                // Only a page that IS a product item and still carries no model is a product we
                // could not read. A nested page is reported as what it is, and pages are excluded
                // from a quick import anyway, so it never makes the run partial.
                kind: isNestedPage(html) ? 'page' : 'product',
                reason: isNestedPage(html)
                  ? 'a page nested under the store collection, not a product item'
                  : 'the product page carries none of the three product models this adapter reads',
              },
            };
          await onPage(pathname, entry);
        }
        if (entry.note) { notes.push(entry.note); continue; }
        const { record, currency: found } = entry;
        if (seen.has(record.id)) continue; // one product listed in two collections is one product
        seen.add(record.id);
        record.sourcePath = pathname;
        currency = currency || found;
        records.push(record);
      }
    }
    return { records, currency, notes };
  }

  // The blog through the collection's own RSS feed, which robots.txt allows. The feed carries only a
  // blog's newest posts; every post the sitemap lists that the feed does not carry is returned in
  // `missing` with its address, so the import reports it as skipped (an owner-accepted loss).
  async function readPosts(collections) {
    const posts = []; const missing = [];
    for (const collection of collections.filter((entry) => entry.type === 'blog')) {
      const xml = await rss(collection);
      const before = posts.length;
      for (const item of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/g)) {
        const field = (name) => {
          const found = item[1].match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
          if (!found) return undefined;
          const value = found[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1');
          return value.trim() || undefined;
        };
        const link = field('link');
        posts.push({
          id: field('guid') || link,
          sourceUrl: link,
          slug: link ? new URL(link).pathname.split('/').filter(Boolean).pop() : undefined,
          title: shape.text(field('title')),
          html: field('content:encoded') || field('description') || '',
          excerpt: field('description') ? shape.text(field('description')).slice(0, 500) : undefined,
          publishedAt: field('pubDate'),
          categoryIds: [...item[1].matchAll(/<category[^>]*>([\s\S]*?)<\/category>/g)].map((match) => shape.text(match[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1'))).filter(Boolean),
          tagIds: [],
        });
      }
      // The feed's own links against the sitemap: what the feed leaves out is reported, not lost.
      missing.push(...pageReader.unlisted(collection.items, posts.slice(before).map((post) => post.sourceUrl), {
        origin: sourceUrl, reason: 'the blog feed carries only the newest posts; this older post was not imported (owner-accepted loss)',
      }));
    }
    return { posts, missing };
  }

  return {
    reader,
    discover,
    readCategories,
    readProducts,
    readPosts,
    categoryLinks,
    rss,
    // The route this adapter deliberately does not use, so a preflight can record that it checked.
    async formatJsonIsDisallowed() {
      const robots = await reader.robotsFor(sourceUrl);
      return !publicRead.robotsVerdict(robots, FORMAT_JSON_PROBE).allowed;
    },
  };
}

module.exports = { createSquarespaceReader, isNestedPage, slideshowImages, sitemapPaths, collectionType, productFromContext, productFromSiteContext, productFromDetails, squarespaceContext, toProductRecord, productCurrency, variantPrice, stockOf, withoutSiteTitle, jsonLd, unescapeHtml, SITEMAP };
