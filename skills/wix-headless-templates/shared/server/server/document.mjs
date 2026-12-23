const HTML_ENTITIES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const DASHBOARD_SEO_TAG =
  /^\s*<(?:title|meta|link|script)\b[^>]*\swix-seo-tag=["']true["']/i;
const SAFE_ATTRIBUTE_NAME = /^[a-z][a-z0-9:-]*$/i;
const SITE_METADATA_TTL_MS = 60_000;
const SITE_METADATA_CACHE_ENTRIES = 500;
/** @type {Map<string, {metadata: Promise<any>, expiresAt: number}>} */
const siteMetadataCache = new Map();
const EVENT_HANDLER_ATTRIBUTE = /^on/i;

/**
 * @typedef {object} Page
 * @property {string} pageName Wix page name, used to resolve dashboard SEO.
 * @property {string | SafeHtml} body Site-owned HTML for the document body: an `html` template, or a
 *   string in which the page escaped every value itself.
 * @property {string} [title] The page's own title. Without `ownTags` it is used only when Wix
 *   supplies no SEO, and Wix supplies a title for every page name.
 * @property {string} [description] The page's own meta description, used as `title` is.
 * @property {{type: string, slug: string}} [item] Wix item identity for item-specific SEO.
 * @property {boolean} [ownTags] `title` and `description` are written as the page's title,
 *   description and social tags, in place of the ones Wix resolves for the page's name. For a
 *   page that shows one item Wix has no SEO type for (a plan, a campaign), and for a page whose
 *   wording is the site's own (a contact page carried over from a static site). Not with `item`.
 * @property {string} [image] With `ownTags`, the address of the page's social image: written as
 *   `og:image` and `twitter:image` in place of any Wix resolves for the page's name.
 * @property {string} [head] Site-owned HTML for the end of the head: stylesheet links, a favicon, preloads.
 * @property {string} [lang] The `lang` of the document. Defaults to `en`.
 * @property {number} [status] HTTP status. Defaults to 200.
 */

/**
 * @typedef {object} WixPageOptions
 * @property {string} pageName Page name used to resolve Wix dashboard SEO.
 * @property {string} pageUrl Absolute public URL of the page, used for the canonical link.
 * @property {{type: string, slug: string}} [item] Wix item type and decoded slug for an item page.
 */

/**
 * HTML fragments ready to insert into the server-rendered document.
 * @typedef {object} WixMarkup
 * @property {string} seo Resolved item or dashboard SEO. Empty when local metadata should be used.
 * @property {string} head Essential site properties followed by Wix head snippets.
 * @property {string} bodyStart Wix snippets for the start of the body, in response order.
 * @property {string} bodyEnd Wix snippets for the end of the body, in response order.
 */

/**
 * @typedef {object} WixSiteScript
 * @property {string} position Document location assigned by Wix.
 * @property {string} html Trusted markup from the site's Wix configuration.
 */

/**
 * @typedef {object} WixSeoTag
 * @property {string} type HTML element name supplied by the item SEO resolver.
 * @property {Record<string, string>} [props] HTML attributes.
 * @property {string} [children] Text content or serialized JSON-LD.
 * @property {boolean} [disabled] Whether the site owner disabled this tag.
 */

/** Forget the cached site scripts and dashboard SEO, for a test that changes what Wix answers. */
export function clearSiteMetadataCache() {
  siteMetadataCache.clear();
}

/** @param {unknown} value External text or quoted attribute value. */
export function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (character) => HTML_ENTITIES[character],
  );
}

/** HTML that is safe to place in a page as it is. Made by `html`, `trusted` and `json` only. */
class SafeHtml {
  #value;

  /** @param {string} value */
  constructor(value) {
    this.#value = value;
  }

  toString() {
    return this.#value;
  }
}

/**
 * The tag of a page's HTML: every `${value}` is escaped, in text and in a quoted attribute.
 *
 *   html`<h1>${item.name}</h1><ul>${item.options.map((o) => html`<li>${o.label}</li>`)}</ul>`
 *
 * A value that is itself `html`, `trusted` or `json` goes in as it is. An array goes in item by
 * item with nothing between. `null`, `undefined` and `false` add nothing.
 * @param {TemplateStringsArray} strings
 * @param {...unknown} values
 */
export function html(strings, ...values) {
  let out = strings[0];
  for (let index = 0; index < values.length; index++) {
    out += safe(values[index]) + strings[index + 1];
  }

  return new SafeHtml(out);
}

/**
 * HTML to place as it is, with no escaping: the site owner's rich text that a solution returns
 * as HTML (a description, a post's body). Never a value a visitor typed.
 * @param {unknown} value
 */
export function trusted(value) {
  return new SafeHtml(String(value ?? ""));
}

/**
 * A value as JSON for a `<script type="application/json">` element, with `<` written so the
 * text cannot close the element.
 * @param {unknown} value
 */
export function json(value) {
  return new SafeHtml((JSON.stringify(value) ?? "null").replaceAll("<", "\\u003c"));
}

/** @param {unknown} value */
function safe(value) {
  if (value instanceof SafeHtml) return value.toString();
  if (Array.isArray(value)) return value.map(safe).join("");
  if (value === null || value === undefined || value === false) return "";

  return escapeHtml(value);
}

/**
 * Render a full HTML document with Wix SEO and site scripts around the page body.
 * @param {import("./routes.mjs").RouteContext} context The route handler's context.
 * @param {Page} page Page name, body HTML and optional metadata.
 */
export async function renderPage({ url, session }, page) {
  const { pageName, title, description, image, body, item, ownTags = false, head = "", lang = "en", status = 200 } = page;
  const pageUrl = url.origin + url.pathname;

  const wixMarkup = await loadWixMarkup(session, { pageName, pageUrl, item });
  const fallbackSeo = `<title>${escapeHtml(title ?? pageName)}</title>
<link rel="canonical" href="${escapeHtml(pageUrl)}">`;
  // Wix's tags come first: a description the owner set in the dashboard wins over the page's own.
  // An item's tags from Wix hold its description for social cards only (og:description), with no
  // <meta name="description">: when the page passes none, that text is the description.
  const hasDescription = /<meta[^>]+name=["']description["']/i.test(wixMarkup.seo);
  const fallbackDescription = hasDescription
    ? ""
    : description
      ? `<meta name="description" content="${escapeHtml(description)}">`
      : item
        ? socialDescriptionAsMeta(wixMarkup.seo)
        : "";
  // Wix knows only the page's name, so its title and description are the same on every item of
  // a page pattern, and are never the wording a page brought with it. The page's own replace
  // them; the rest of Wix's tags (the canonical address, the site name) stay.
  const seo =
    ownTags && !item && title
      ? [
          `<title>${escapeHtml(title)}</title>`,
          description ? `<meta name="description" content="${escapeHtml(description)}">` : "",
          `<meta property="og:title" content="${escapeHtml(title)}">`,
          description ? `<meta property="og:description" content="${escapeHtml(description)}">` : "",
          image ? `<meta property="og:image" content="${escapeHtml(image)}">` : "",
          image ? `<meta name="twitter:image" content="${escapeHtml(image)}">` : "",
          withoutTitleAndDescription(image ? withoutImage(wixMarkup.seo) : wixMarkup.seo) ||
            `<link rel="canonical" href="${escapeHtml(pageUrl)}">`,
        ]
          .filter(Boolean)
          .join("\n")
      : `${wixMarkup.seo || fallbackSeo}\n${fallbackDescription}`;

  const documentHtml = `<!doctype html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${seo}
${wixMarkup.head}
${head}
</head>
<body>${wixMarkup.bodyStart}${body}${wixMarkup.bodyEnd}</body>
</html>`;

  return new Response(documentHtml, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

const TITLE_OR_DESCRIPTION_TAG =
  /<title\b[^>]*>[^<]*<\/title>|<meta\b[^>]*\b(?:name|property)=["'](?:description|og:title|og:description|twitter:title|twitter:description)["'][^>]*>/gi;

const SOCIAL_IMAGE_TAG = /<meta\b[^>]*\b(?:name|property)=["'](?:og:image(?::[a-z_]+)?|twitter:image)["'][^>]*>/gi;
const SOCIAL_DESCRIPTION_TAG = /<meta\b[^>]*\bproperty=["']og:description["'][^>]*>/i;

/** @param {string} seo Wix's tags for a page. @returns {string} The same without its social image tags. */
function withoutImage(seo) {
  return seo.replace(SOCIAL_IMAGE_TAG, "");
}

/** @param {string} seo Wix's tags for an item. @returns {string} A meta description holding the item's og:description, or "". */
function socialDescriptionAsMeta(seo) {
  // The value is already escaped for an attribute: it goes into the new tag as it is.
  const content = SOCIAL_DESCRIPTION_TAG.exec(seo)?.[0].match(/\bcontent=(["'])(.*?)\1/i)?.[2];

  return content ? `<meta name="description" content="${content}">` : "";
}

/** @param {string} seo Wix's tags for a page. @returns {string} The same without its title, description and their social twins. */
function withoutTitleAndDescription(seo) {
  return seo
    .replace(TITLE_OR_DESCRIPTION_TAG, "")
    .split("\n")
    .filter((line) => line.trim())
    .join("\n");
}

/**
 * @param {import("./wix/session.mjs").Session} session
 * @param {WixPageOptions} options
 * @returns {Promise<WixMarkup>}
 */
async function loadWixMarkup(session, { pageName, pageUrl, item }) {
  const [metadata, itemSeoTags] = await Promise.all([
    loadSiteMetadata(session, pageName, pageUrl),
    loadItemSeoTags(session, pageUrl, item),
  ]);

  /** @type {WixSiteScript[]} */
  const scripts = metadata.siteScripts ?? [];
  const headScripts = scripts.filter((script) => script.position === "HEAD");
  const dashboardSeoScripts = headScripts.filter(isDashboardSeo);
  const otherHeadScripts = headScripts.filter((script) => !isDashboardSeo(script));
  const essentialsScript = `<script>window.essentials=${scriptJson(metadata.properties ?? {})};</script>`;

  return {
    seo: renderItemSeo(itemSeoTags) || joinHtml(dashboardSeoScripts),
    head: joinHtml([{ html: essentialsScript }, ...otherHeadScripts]),
    bodyStart: joinHtml(scriptsAt(scripts, "BODY_START")),
    bodyEnd: joinHtml(scriptsAt(scripts, "BODY_END")),
  };
}

/**
 * @param {import("./wix/session.mjs").Session} session
 * @param {string} pageName
 * @param {string} pageUrl
 */
function loadSiteMetadata(session, pageName, pageUrl) {
  // The site's scripts and a page's dashboard SEO are the same for every visitor, so one read
  // serves the requests of the next minute. A failed read is not kept.
  const key = `${pageName}\n${pageUrl}`;
  const cached = siteMetadataCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.metadata;
  }

  const metadata = session.request("/assets/scripts/v1/site-scripts/metadata", {
    method: "GET",
    query: { pageName, pageUrl },
  });
  if (siteMetadataCache.size >= SITE_METADATA_CACHE_ENTRIES) {
    siteMetadataCache.clear();
  }
  siteMetadataCache.set(key, { metadata, expiresAt: Date.now() + SITE_METADATA_TTL_MS });
  metadata.catch(() => siteMetadataCache.delete(key));

  return metadata;
}

/**
 * @param {import("./wix/session.mjs").Session} session
 * @param {string} pageUrl
 * @param {WixPageOptions["item"]} item
 * @returns {Promise<WixSeoTag[]>} Empty for pages that are not Wix items.
 */
async function loadItemSeoTags(session, pageUrl, item) {
  if (!item) {
    return [];
  }

  const response = await session.request(
    "/promote/seo/v1/resolve-item-seo-tags",
    {
      method: "GET",
      query: { pageUrl, itemType: item.type, slug: item.slug },
    },
  );

  return response?.seoTags?.tags ?? [];
}

/** @param {WixSiteScript} script */
function isDashboardSeo(script) {
  return DASHBOARD_SEO_TAG.test(script.html);
}

/** @param {WixSiteScript[]} scripts @param {string} position */
function scriptsAt(scripts, position) {
  return scripts.filter((script) => script.position === position);
}

/** @param {WixSiteScript[]} scripts */
function joinHtml(scripts) {
  return scripts.map((script) => script.html).join("\n");
}

/** @param {WixSeoTag[]} tags */
function renderItemSeo(tags) {
  return tags
    .filter((tag) => !tag.disabled)
    .map(renderSeoTag)
    .filter(Boolean)
    .join("\n");
}

/**
 * @param {WixSeoTag} tag
 * @returns {string} Empty for tag types that are not allowed in the head.
 */
function renderSeoTag({ type, props = {}, children = "" }) {
  if (type === "script" && props.type === "application/ld+json") {
    return `<script type="application/ld+json">${scriptJson(JSON.parse(children))}</script>`;
  }

  if (type === "title") {
    return `<title>${escapeHtml(children)}</title>`;
  }

  if (type === "meta" || type === "link") {
    return `<${type}${renderSafeAttributes(props)}>`;
  }

  return "";
}

/** @param {Record<string, string>} props Attributes; unsafe names and event handlers are dropped. */
function renderSafeAttributes(props) {
  return Object.entries(props)
    .filter(([name]) => SAFE_ATTRIBUTE_NAME.test(name))
    .filter(([name]) => !EVENT_HANDLER_ATTRIBUTE.test(name))
    .map(([name, value]) => ` ${name}="${escapeHtml(value)}"`)
    .join("");
}

/** @param {unknown} value JSON data embedded inside an HTML script element. */
function scriptJson(value) {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}
