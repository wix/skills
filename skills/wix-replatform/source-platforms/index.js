'use strict';

// The one list of source platforms the import knows, what it imports from each, and how to
// recognise each from a few HTTP answers.
//
// ⚠️ This folder is a published contract. The hosted import service copies it verbatim into its
// own build and calls it, so it must stay self-contained: one file, CommonJS, no `require` of
// anything (not even Node built-ins), no network, no timers, no file I/O. Renaming the folder,
// adding a dependency, or changing an export's shape without bumping `schemaVersion` breaks that
// service. Adding a platform or a rule is a data change and does not bump it.
//
// The caller does every request: it asks `probes(origin)` what to fetch, fetches with its own
// User-Agent, timeouts, body cap, redirects and network guard, and hands the answers to
// `classify`. `classify` is pure and never throws.

const schemaVersion = 1;

// ── Platforms ────────────────────────────────────────────────────────────────
//
// `support` says what we import, and every entry states BOTH modes:
//   quick    — quick mode, which brings over the store's public data;
//   standard — standard mode, which brings over its private data with the merchant's access.
// Both false: the module recognises the platform (so a merchant is told what their site is), but
// we don't import it. The storefront design copy works for every platform and is not recorded.
//
// `generic` marks a reader that is not a platform a site runs on (it reads any store whose pages
// publish the data). A caller that lists platforms to a person leaves it out; detection and routing
// treat it like any other entry. Adding this field did not change any existing field.

const entry = (id, displayName, kind, quick, standard, { generic = false, rendered = false } = {}) =>
  Object.freeze({ id, displayName, kind, generic, rendered, support: Object.freeze({ quick, standard }) });

const platforms = Object.freeze([
  entry('shopify', 'Shopify', 'site', true, true),
  entry('woocommerce', 'WooCommerce', 'site', true, true),
  entry('wordpress', 'WordPress', 'site', true, true),
  entry('squarespace', 'Squarespace', 'site', true, false),
  entry('magento', 'Magento', 'site', true, false),
  entry('godaddy-builder', 'GoDaddy Website Builder', 'site', true, false),
  entry('duda', 'Duda', 'site', true, false),
  // A store on no platform we import, read from the structured product data its pages publish.
  entry('pagedata', 'Store product pages', 'site', true, false, { generic: true }),
  // Generated apps, read in a browser as a visitor sees them. Confirmed page data goes first there.
  entry('base44', 'Base44', 'site', true, false, { rendered: true }),
  entry('lovable', 'Lovable', 'site', true, false, { rendered: true }),
  entry('sfcc', 'Salesforce Commerce Cloud', 'site', false, false),
  entry('csv', 'CSV or TSV file', 'file', true, true),
  // Recognised, not imported.
  entry('wix', 'Wix', 'site', false, false),
  entry('weebly-square-online', 'Square Online (Weebly)', 'site', true, false),
  entry('webflow', 'Webflow', 'site', false, false),
  entry('google-sites', 'Google Sites', 'site', false, false),
  entry('hostinger-builder', 'Hostinger Website Builder', 'site', false, false),
  entry('framer', 'Framer', 'site', false, false),
  entry('site123', 'SITE123', 'site', false, false),
  entry('webnode', 'Webnode', 'site', false, false),
  entry('webador', 'Webador', 'site', false, false),
  entry('canva-site', 'Canva website', 'site', false, false),
  entry('opencart', 'OpenCart', 'site', false, false),
  entry('jimdo', 'Jimdo', 'site', false, false),
  entry('tilda', 'Tilda', 'site', false, false),
  entry('tiendanube', 'Tiendanube (Nuvemshop)', 'site', false, false),
  entry('blogger', 'Blogger', 'site', false, false),
  entry('joomla', 'Joomla', 'site', false, false),
  entry('vtex', 'VTEX', 'site', false, false),
  entry('zid', 'Zid', 'site', false, false),
  entry('jane-app', 'Jane App', 'site', false, false),
  entry('gohighlevel', 'GoHighLevel', 'site', false, false),
]);

const byId = Object.create(null);
for (const p of platforms) byId[p.id] = p;
const rendered = (id) => Boolean(byId[id] && byId[id].rendered);
const imported = (id) => Boolean(byId[id] && (byId[id].support.quick || byId[id].support.standard));

// ── Probes ───────────────────────────────────────────────────────────────────

// Equal to `storefrontApiVersion` in resources/rp-quick-shopify/quick-mode.json; a test pins it.
const STOREFRONT_API_VERSION = '2026-10';

// The requests to make, in order. `home` is always first and always made; a caller that holds the
// typed URL may fetch `home` there instead and make the rest on the origin `home` landed on.
function probes(origin) {
  const root = String(origin).replace(/\/+$/, '');
  return [
    { id: 'home', method: 'GET', url: `${root}/` },
    { id: 'wp-index', method: 'GET', url: `${root}/wp-json/?_fields=namespaces` },
    { id: 'shopify-products', method: 'GET', url: `${root}/products.json?limit=1` },
    { id: 'wc-store-products', method: 'GET', url: `${root}/wp-json/wc/store/v1/products?per_page=1` },
    {
      id: 'shopify-storefront',
      method: 'POST',
      url: `${root}/api/${STOREFRONT_API_VERSION}/graphql.json`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: '{shop{name}}' }),
    },
  ];
}

// ── Markers ──────────────────────────────────────────────────────────────────

const SHOPIFY_HTML_MARKERS = ['Shopify.shop', 'shopify-digital-wallet'];
const SHOPIFY_WEAK_MARKER = 'cdn.shopify.com';
const MYSHOPIFY_HOST = /\b[a-z0-9][a-z0-9-]*\.myshopify\.com\b/i;
const SFCC_MARKERS = ['/on/demandware.static/', '/on/demandware.store/', '/dw/image/v2/'];

const SQUARESPACE_ASSET_HOSTS = ['static1.squarespace.com', 'squarespace-cdn.com', 'squarespace.com/static'];
const SQUARESPACE_GENERATOR = /generator["'\s]*content=["']squarespace/i;
const SQUARESPACE_PAGE_MODEL = 'static.squarespace_context';

// `mage/` is matched as a path segment on purpose: matched loosely it also matches `image/`.
const MAGENTO_SIGNALS = [
  { id: 'static_version', re: /\/static\/version\d+\// },
  { id: 'media_catalog_cache', re: /\/media\/catalog\/product\/cache\// },
  { id: 'magento_module', re: /\bMagento_[A-Z][A-Za-z]+/ },
  { id: 'mage_requirejs', re: /(["'(/])mage\/[a-z-]+/ },
];

// Recognised, not imported. Each platform's signals were confirmed on a live site of that
// platform. A strong signal is unique to the platform (2 points), a weak one supports it (1 point).
// `c` is { html, h (lowercase headers), host, setCookie }. A platform is named only with at least
// one strong signal and a score no other platform ties; weak signals alone never name one.
const RECOGNISED = {
  wix: {
    strong: [['header x-wix-request-id', (c) => c.h['x-wix-request-id']], ['generator Wix.com Website Builder', (c) => /generator[^>]*Wix\.com/i.test(c.html)], ['static.parastorage.com', (c) => /static\.parastorage\.com/.test(c.html)]],
    weak: [['static.wixstatic.com', (c) => /static\.wixstatic\.com/.test(c.html)], ['server Pepyaka', (c) => /pepyaka/i.test(c.h.server || '')]],
  },
  'weebly-square-online': {
    strong: [['generator Square Online', (c) => /generator[^>]*Square Online/i.test(c.html)], ['APP_ORIGIN square.online', (c) => /square\.online/.test(c.html) && /window\._W/.test(c.html)]],
    weak: [['editmysite.com assets', (c) => /editmysite\.com/.test(c.html)], ['square.site host', (c) => /\.square\.site$/.test(c.host)], ['wsite-* classes', (c) => /wsite-/.test(c.html)], ['weebly.com host', (c) => /weebly\.com$/.test(c.host)]],
  },
  'godaddy-builder': {
    strong: [['generator Go Daddy Website Builder', (c) => /generator[^>]*(Go Daddy Website Builder|Starfield Technologies)/i.test(c.html)], ['mysimplestore.com storefront', (c) => /mysimplestore\.com/.test(c.html)]],
    weak: [['img1.wsimg.com assets', (c) => /wsimg\.com\/isteam/.test(c.html)], ['_OLS_DATA / _BLOG_DATA', (c) => /window\._(OLS|BLOG)_DATA/.test(c.html)]],
  },
  webflow: {
    strong: [['generator Webflow', (c) => /generator[^>]*Webflow/i.test(c.html)], ['data-wf-site/data-wf-page', (c) => /data-wf-site=|data-wf-page=/.test(c.html)]],
    weak: [['website-files.com assets', (c) => /website-files\.com/.test(c.html)], ['header x-wf-region', (c) => c.h['x-wf-region']], ['w-commerce classes', (c) => /w-commerce-/.test(c.html)]],
  },
  'google-sites': {
    strong: [['sites-viewer-frontend', (c) => /sites-viewer-frontend/.test(c.html)], ['sitesv-images-rt', (c) => /sitesv-images-rt/.test(c.html)]],
    weak: [['server ESF', (c) => /^ESF$/i.test(c.h.server || '')], ['sites.google.com host', (c) => /sites\.google\.com$/.test(c.host)]],
  },
  duda: {
    strong: [['cdn-website.com assets', (c) => /cdn-website\.com/.test(c.html)], ['multiscreensite.com / multiscreenstore.com', (c) => /multiscreensite\.com|multiscreenstore\.com/.test(c.html)]],
    weak: [['dmRespRow markup', (c) => /dmRespRow|dmNewParagraph/.test(c.html)], ['_dm_ globals', (c) => /window\.Parameters|_dm_/.test(c.html)]],
  },
  'hostinger-builder': {
    strong: [['generator Hostinger Website Builder', (c) => /generator[^>]*Hostinger (Website|AI) Builder/i.test(c.html)], ['x-powered-by HostingerWebsiteBuilder', (c) => /HostingerWebsiteBuilder/.test(c.h['x-powered-by'] || '')], ['zyrosite.com assets', (c) => /zyrosite\.com/.test(c.html)]],
    weak: [['astro-island pageData', (c) => /astro-island/.test(c.html) && /pageData/.test(c.html)], ['api-ecommerce.hostinger.com', (c) => /api-ecommerce\.hostinger\.com/.test(c.html)]],
  },
  framer: {
    strong: [['generator Framer', (c) => /generator[^>]*Framer/i.test(c.html)], ['framerusercontent.com', (c) => /framerusercontent\.com/.test(c.html)]],
    weak: [['framer-search-index meta', (c) => /framer-search-index/.test(c.html)], ['framer.website/app host', (c) => /\.framer\.(website|app)$/.test(c.host)]],
  },
  site123: {
    strong: [['site123.me host', (c) => /\.site123\.me$/.test(c.host)], ['s123-module/s123-page-data', (c) => /s123-(module|page-data|js-pjax)/.test(c.html)]],
    weak: [['header site123-proxy-cache', (c) => c.h['site123-proxy-cache']], ['f-static.net / cdn-files-a.com', (c) => /f-static\.net|cdn-files-a\.com/.test(c.html)]],
  },
  webnode: {
    strong: [['generator Webnode', (c) => /generator[^>]*Webnode/i.test(c.html)], ['cbaul-cdnwnd.com images', (c) => /cbaul-cdnwnd\.com/.test(c.html)]],
    weak: [['webnode.com footer link', (c) => /webnode\.com\?utm_source/.test(c.html)], ['webnode.page host', (c) => /\.webnode\.(page|[a-z]{2,3})$/.test(c.host)]],
  },
  webador: {
    strong: [['window.JOUWWEB', (c) => /window\.JOUWWEB/.test(c.html)], ['jwwb.nl assets', (c) => /(primary|assets)\.jwwb\.nl/.test(c.html)]],
    weak: [['cookie JWSESSION', (c) => /JWSESSION|JwStickySession/.test(c.setCookie)], ['webadorsite.com host', (c) => /webadorsite\.com$/.test(c.host)]],
  },
  'canva-site': {
    strong: [['my.canva.site host', (c) => /\.my\.canva\.site$/.test(c.host)], ['meta app-name export_website', (c) => /app-name[^>]*export_website/.test(c.html)]],
    weak: [["window['bootstrap']", (c) => /window\['bootstrap'\]/.test(c.html)], ['canva_loadFooterHtml', (c) => /canva_loadFooterHtml|canva_installFooter/.test(c.html)]],
  },
  opencart: {
    strong: [['cookie OCSESSID', (c) => /OCSESSID/.test(c.setCookie)], ['catalog/view/theme path', (c) => /catalog\/view\/(theme|javascript)\//.test(c.html)]],
    weak: [['route=product/ URLs', (c) => /route=(product|common)\//.test(c.html)], ['/image/cache/catalog/', (c) => /\/image\/(cache\/)?catalog\//.test(c.html)]],
  },
  jimdo: {
    strong: [['generator Jimdo', (c) => /generator[^>]*Jimdo/i.test(c.html)], ['header x-jimdo-wid', (c) => c.h['x-jimdo-wid']], ['image.jimcdn.com', (c) => /jimcdn\.com/.test(c.html)]],
    weak: [['jimdofree/jimdosite host', (c) => /\.jimdo(free|site)\.com$/.test(c.host)], ['j-module classes', (c) => /j-module|cc-matrix-/.test(c.html)]],
  },
  tilda: {
    strong: [['static.tildacdn.com', (c) => /static\.tildacdn\.com/.test(c.html)], ['data-tilda-project-id', (c) => /data-tilda-project-id/.test(c.html)], ['header x-tilda-server', (c) => c.h['x-tilda-server'] || c.h['x-tilda-imprint']]],
    weak: [['tilda.ws host', (c) => /\.tilda\.ws$/.test(c.host)], ['t-records / tilda-blocks-page', (c) => /tilda-blocks-page|t-records/.test(c.html)]],
  },
  // Only host patterns: its stores answered a challenge page, so no page signal is confirmed.
  tiendanube: {
    strong: [['mitiendanube.com / lojavirtualnuvem.com.br host', (c) => /(^|\.)(mitiendanube\.com|lojavirtualnuvem\.com\.br|tiendanube\.com)$/.test(c.host)]],
    weak: [],
  },
  blogger: {
    strong: [['generator blogger', (c) => /generator['"]?[^>]*blogger|name=.generator.[^>]*blogger/i.test(c.html)], ['blogger.com feed link', (c) => /blogger\.com\/feeds\//.test(c.html)]],
    weak: [['blogspot.com host', (c) => /blogspot\./.test(c.host)], ['blogger.com/static', (c) => /blogger\.com\/static/.test(c.html)]],
  },
  joomla: {
    strong: [['generator Joomla!', (c) => /generator[^>]*Joomla/i.test(c.html)], ['/media/system/js/', (c) => /\/media\/system\/js\//.test(c.html)]],
    weak: [['option=com_ URLs', (c) => /option=com_/.test(c.html)], ['com_hikashop', (c) => /hikashop/i.test(c.html)]],
  },
  vtex: {
    strong: [['header x-vtex-*', (c) => Object.keys(c.h).some((name) => name.startsWith('x-vtex-'))], ['generator vtex.render-server', (c) => /generator[^>]*vtex\.render-server/i.test(c.html)], ['vtexassets.com assets', (c) => /\.vtexassets\.com/.test(c.html)]],
    weak: [['vteximg.com.br assets', (c) => /\.vteximg\.com\.br/.test(c.html)], ['vtex.store-components', (c) => /vtex\.store-components/.test(c.html)]],
  },
  zid: {
    strong: [['static/media.zid.store assets', (c) => /(static|media)\.zid\.store/.test(c.html)]],
    weak: [['img.zid.store images', (c) => /img\.zid\.store/.test(c.html)], ['zid-visible-* classes', (c) => /zid-visible-(guest|customer)/.test(c.html)]],
  },
  // A clinic on another builder links its *.janeapp.com booking page too: that link is weak only.
  'jane-app': {
    strong: [['Jane Websites badge', (c) => /jane_websites_logo|jane\.app\/features\/websites/.test(c.html)], ['janewebsites.com host', (c) => /\.janewebsites\.com$/.test(c.host)]],
    weak: [['*.janeapp.com booking link', (c) => /https:\/\/[a-z0-9-]+\.janeapp\.com/.test(c.html)]],
  },
  // Its chat widget (widgets.leadconnectorhq.com) is embedded on other builders: not a signal.
  gohighlevel: {
    strong: [['header x-ghl-*', (c) => Object.keys(c.h).some((name) => name.startsWith('x-ghl-'))], ['images/stcdn.leadconnectorhq.com assets', (c) => /(images|stcdn)\.leadconnectorhq\.com/.test(c.html)], ['assets.cdn.filesafe.space', (c) => /assets\.cdn\.filesafe\.space/.test(c.html)]],
    weak: [['msgsndr.com assets', (c) => /cdn\.msgsndr\.com/.test(c.html)], ['hl-image-picture / hl-optimized', (c) => /hl-image-picture|hl-optimized/.test(c.html)]],
  },
  base44: {
    strong: [['base44_access_token', (c) => /base44_access_token/.test(c.html)], ['media.base44.com assets', (c) => /media\.base44\.com/.test(c.html)]],
    weak: [['app.base44.com', (c) => /app\.base44\.com/.test(c.html)]],
  },
  // Its own script and asset paths, so a custom domain is recognised too. Root-relative only: another
  // site can hold a full link to an image on a Lovable host.
  lovable: {
    strong: [['/__l5e/ script or asset', (c) => /["'(,\s]\/__l5e\/(events\.|assets-v1\/)/.test(c.html)], ['lovable.app host', (c) => /\.lovable\.app$/.test(c.host)]],
    weak: [['author Lovable', (c) => /<meta[^>]*name=["']author["'][^>]*content=["']Lovable["']/i.test(c.html)]],
  },
};

// The public-data probe's own Squarespace and Magento signals. Accepting a store for import takes the
// stricter rules 12–13; these only keep naming a page those rules miss, as a hint.
const IMPORTED_HINTS = {
  squarespace: {
    strong: [['static1.squarespace.com / squarespace-cdn', (c) => /static1\.squarespace\.com|images\.squarespace-cdn\.com/.test(c.html)], ['Static.SQUARESPACE_CONTEXT', (c) => /Static\.SQUARESPACE_CONTEXT/.test(c.html)]],
    weak: [['sqs-layout class', (c) => /sqs-layout|sqs-grid-12/.test(c.html)]],
  },
  magento: {
    strong: [['mage/requirejs / data-mage-init', (c) => /data-mage-init|mage\/requirejs|"mage\/[a-z-]+"/.test(c.html)], ['static/version<digits> path', (c) => /\/static\/version\d+\//.test(c.html)]],
    weak: [['/media/catalog/product/cache images', (c) => /\/media\/catalog\/product\/cache\//.test(c.html)], ['og:type product.item', (c) => /product\.item/.test(c.html)]],
  },
};

// The platform of `table` the page belongs to, or null.
function recognise(ctx, table = RECOGNISED) {
  const scored = [];
  for (const id of Object.keys(table)) {
    const rule = table[id];
    const strong = rule.strong.filter(([, test]) => test(ctx)).map(([name]) => name);
    const weak = rule.weak.filter(([, test]) => test(ctx)).map(([name]) => name);
    const score = strong.length * 2 + weak.length;
    if (score > 0) scored.push({ id, score, strong: strong.length, signals: [...strong, ...weak] });
  }
  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  if (!top || top.strong === 0) return null;
  if (scored[1] && scored[1].score >= top.score) return null; // a tie names nothing
  return { id: top.id, signals: top.signals.map((name) => `${top.id}:${name}`) };
}


// A page served instead of the site. The whole list decides the fall-through, as the hosted
// service always has. `/cdn-cgi/challenge-platform/` is also injected into ordinary pages by
// Cloudflare's bot detection, so the guard that keeps the HTML-only rules off a challenge page
// leaves it out: on its own it must never hide a platform.
const CHALLENGE_MARKERS = [
  'Just a moment...',
  'cf-browser-verification',
  '/cdn-cgi/challenge-platform/',
  '_Incapsula_Resource',
  'px-captcha',
  'Attention Required! | Cloudflare',
  'enable JavaScript and cookies to continue',
  'cf_chl_opt',
];
const GUARD_MARKERS = CHALLENGE_MARKERS.filter((m) => m !== '/cdn-cgi/challenge-platform/');
const CHALLENGE_TITLE = /<title>\s*(just a moment|attention required)/i;

// ── Helpers ──────────────────────────────────────────────────────────────────

function parseJson(body) {
  if (typeof body !== 'string' || body === '') return null;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

function answerOf(answers, id) {
  const a = answers[id];
  return a !== null && typeof a === 'object' ? a : null;
}

function headerOf(answer, name) {
  if (!answer || answer.headers === null || typeof answer.headers !== 'object') return '';
  const value = answer.headers[name];
  return typeof value === 'string' ? value : '';
}

// Header names lowercased, string values only.
function headersOf(answer) {
  const out = {};
  if (!answer || answer.headers === null || typeof answer.headers !== 'object') return out;
  for (const name of Object.keys(answer.headers)) {
    const value = answer.headers[name];
    if (typeof value === 'string') out[name.toLowerCase()] = value;
  }
  return out;
}

// Set-Cookie, whether the caller kept it as one string or as a list, under any name case.
function setCookieOf(answer) {
  const headers = answer && answer.headers && typeof answer.headers === 'object' ? answer.headers : {};
  const name = Object.keys(headers).find((key) => key.toLowerCase() === 'set-cookie');
  const value = name === undefined ? undefined : headers[name];
  if (Array.isArray(value)) return value.filter((v) => typeof v === 'string').join('; ');
  return typeof value === 'string' ? value : '';
}

// The host the page was served from: `url` is the address home landed on after redirects.
function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function bodyOf(answer) {
  return answer && typeof answer.body === 'string' ? answer.body : '';
}

// The REST index lists namespaces first, but a site with many plugins can push it past the
// caller's body cap, so a cut-off body still yields them.
function wpNamespaces(body) {
  const whole = parseJson(body);
  if (whole !== null && typeof whole === 'object' && Array.isArray(whole.namespaces)) return whole.namespaces;
  if (typeof body !== 'string') return null;
  const m = body.match(/"namespaces"\s*:\s*(\[[^\]]*\])/);
  const list = m !== null ? parseJson(m[1]) : null;
  return Array.isArray(list) ? list : null;
}

const GOOGLE_SHEETS = /^https?:\/\/docs\.google\.com\/spreadsheets\//i;
const CSV_QUERY = /[?&](format|output|export|type)=(csv|tsv)\b/i;

// A URL that names a CSV/TSV file: a .csv/.tsv path, an export query, or a Google Sheets link.
function isFileUrl(url) {
  if (typeof url !== 'string') return false;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return /\.(csv|tsv)$/i.test(parsed.pathname) || CSV_QUERY.test(parsed.search) || GOOGLE_SHEETS.test(url);
}

// A page that publishes a schema.org Product or ProductGroup with a price in its JSON-LD: what the
// page-data quick reader reads. The visible page is never read.
const PAGEDATA_SIGNAL = 'pagedata:priced-product-jsonld';
function ldNodes(html) {
  const nodes = [];
  const visit = (value) => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (value === null || typeof value !== 'object') return;
    nodes.push(value);
    if (Array.isArray(value['@graph'])) value['@graph'].forEach(visit);
  };
  const re = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) visit(parseJson(m[1].trim()));
  return nodes;
}
const ldTypes = (node) => [].concat(node['@type'] || []).map((t) => String(t).replace(/^https?:\/\/schema\.org\//i, ''));
const stated = (v) => v !== undefined && v !== null && v !== '';
function offerPriced(offer) {
  if (offer === null || typeof offer !== 'object') return false;
  if (stated(offer.price) || stated(offer.lowPrice)) return true;
  const spec = [].concat(offer.priceSpecification || [])[0];
  if (spec && typeof spec === 'object' && stated(spec.price)) return true;
  return [].concat(offer.offers || []).some(offerPriced);
}
function pricedProduct(html) {
  return ldNodes(html).some((node) => {
    const types = ldTypes(node);
    if (!types.includes('Product') && !types.includes('ProductGroup')) return false;
    if ([].concat(node.offers || []).some(offerPriced)) return true;
    return [].concat(node.hasVariant || []).some((v) => v && typeof v === 'object' && [].concat(v.offers || []).some(offerPriced));
  });
}

// ── Classify ─────────────────────────────────────────────────────────────────

const result = (kind, platform, signals) => ({ result: kind, platform, signals });

function followUps({ url, answers }) {
  const home = answers?.home;
  const html = bodyOf(home);
  if (!(home?.status >= 200 && home.status < 300)) return [];
  const platform = recognise({ html, h: headersOf(home), host: hostOf(url), setCookie: setCookieOf(home) })?.id;
  if (platform === 'weebly-square-online') {
    const settings = html.match(/\bwindow\._W\s*=\s*\{([\s\S]*?)(?:<\/script>|$)/i)?.[1] || '';
    const uid = settings.match(/\buser_id['"]?\s*:\s*['"](\d+)['"]/)?.[1];
    const sid = settings.match(/\bsite_id['"]?\s*:\s*['"](\d+)['"]/)?.[1];
    if (!uid || !sid) return [];
    let origin;
    try { origin = new URL(home.url || url).origin; } catch { return []; }
    return [{ id: 'square-online-catalog', method: 'GET', uid, sid, singleOrigin: true,
      url: origin + '/app/store/api/v28/editor/users/' + uid + '/sites/' + sid + '/products?page=1&per_page=1',
      keep: ['total', 'rows'] }];
  }
  if (platform !== 'godaddy-builder') return [];
  const ids = new Set();
  for (const match of html.matchAll(/\bimg1\.wsimg\.com\/isteam\/ip\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\//gi)) {
    ids.add(match[1].toLowerCase());
    if (ids.size === 3) break;
  }
  return [...ids].map((accountId, i) => ({
    id: 'godaddy-config-' + (i + 1), method: 'GET', accountId,
    url: 'https://' + accountId + '.mysimplestore.com/api/v3/config', keep: ['store_status', 'store_page_url'],
  }));
}

function reduceAnswer(request, answer) {
  let data;
  try { data = JSON.parse(bodyOf(answer)); } catch { data = null; }
  const kept = {};
  if (request.id === 'square-online-catalog') {
    kept.rows = 0;
    // A missing or invalid final address cannot establish a store: it reads as another origin.
    let sameOrigin = false;
    try { sameOrigin = new URL(answer.url).origin === new URL(request.url).origin; } catch { sameOrigin = false; }
    if (sameOrigin && Array.isArray(data?.data)) {
      kept.rows = data.data.length;
      if (Number.isSafeInteger(data.meta?.pagination?.total)) kept.total = data.meta.pagination.total;
    }
  }
  if (request.id.startsWith('godaddy-config-') && data && typeof data === 'object' && !Array.isArray(data)) {
    if (typeof data.store_status === 'string') kept.store_status = data.store_status;
    if (typeof data.store_page_url === 'string') kept.store_page_url = hostOf(data.store_page_url);
  }
  return { status: answer?.status ?? null, body: JSON.stringify(kept) };
}

function classifyUnsafe(input) {
  const url = input.url;
  const answers = input.answers !== null && typeof input.answers === 'object' ? input.answers : {};
  const home = answerOf(answers, 'home');
  const homeBody = bodyOf(home);
  const initial = classifyPlatform(url, answers, home, homeBody);
  // A platform read in a browser yields to confirmed page data, but only when the caller asks for the reader
  // (`mode: 'full'`). Without it the answer is admission: the name alone, whatever the page publishes.
  const yields = rendered(initial.platform) && input.mode === 'full';
  if (initial.result !== 'none' && !yields) return initial;
  if (initial.platform === 'weebly-square-online') {
    const [request] = followUps(input);
    const answer = request && answers[request.id];
    if (answer?.status === 200) {
      // An unreadable reduced answer is unverified: no rows.
      let rows = 0;
      try { ({ rows } = JSON.parse(bodyOf(answer))); } catch { rows = 0; }
      if (Number.isSafeInteger(rows) && rows > 0) return result('supported', initial.platform,
        [...initial.signals, 'weebly-square-online:store', request.id]);
    }
    return initial;
  }
  if (initial.platform === 'godaddy-builder') {
    const normalize = host => host.toLowerCase().replace(/^www\./, '');
    const host = normalize(hostOf(url));
    const matches = followUps(input).filter(({ id }) => {
      const answer = answers[id];
      if (!host || answer?.status !== 200) return false;
      try {
        const data = JSON.parse(bodyOf(answer));
        return data.store_status === 'LIVE' && normalize(data.store_page_url) === host;
      } catch { return false; }
    });
    return matches.length === 1
      ? result('supported', initial.platform, [...initial.signals, 'godaddy-builder:ols_store', matches[0].id])
      : initial;
  }

  // Check each page independently so two partial markers cannot combine into a strong match.
  const body = input.confirmingBody === undefined ? homeBody : input.confirmingBody;
  if (body && body !== homeBody) {
    const sample = classifyPlatform(url, {}, { status: 200 }, body);
    if ((sample.result !== 'none' && !rendered(sample.platform)) || ['godaddy-builder', 'weebly-square-online'].includes(sample.platform)) return sample;
  }
  return pricedProduct(body)
    ? result('supported', 'pagedata', [PAGEDATA_SIGNAL, ...(initial.platform ? [`named:${initial.platform}`] : [])])
    : initial;
}

function classifyPlatform(url, answers, home, homeBody) {
  const supported = (platform, signal) => result('supported', platform, [signal]);
  // 1. CSV/TSV: the URL names a file, or the server says it is one.
  if (isFileUrl(url)) return supported('csv', 'url:csv');
  if (/text\/(csv|tab-separated-values)/i.test(headerOf(home, 'content-type'))) return supported('csv', 'content-type:csv');
  if (/filename\*?=["']?[^;"']*\.(csv|tsv)\b/i.test(headerOf(home, 'content-disposition'))) {
    return supported('csv', 'content-disposition:csv');
  }

  // 2. Shopify's products feed.
  const products = parseJson(bodyOf(answerOf(answers, 'shopify-products')));
  if (products !== null && typeof products === 'object' && Array.isArray(products.products)) {
    return supported('shopify', 'products.json');
  }
  // 3. The tokenless Storefront API answering on this origin (storefronts with no markers).
  const storefront = parseJson(bodyOf(answerOf(answers, 'shopify-storefront')));
  const shop = storefront && storefront.data && storefront.data.shop;
  if (shop && typeof shop.name === 'string') return supported('shopify', 'storefront-api');
  // 4. Shopify's own response headers; an empty value is not a signal.
  if (headerOf(home, 'x-shopid') !== '' || headerOf(home, 'x-shopify-stage') !== '') {
    return supported('shopify', 'header:x-shopid');
  }
  // 5. Shopify's own page markup.
  const shopifyMarker = SHOPIFY_HTML_MARKERS.find((m) => homeBody.includes(m));
  if (shopifyMarker !== undefined) return supported('shopify', `html:${shopifyMarker}`);

  // 6. Weak signs, remembered rather than returned: too weak to gate on either way. A later one
  // overrides an earlier one.
  let weak = null;
  if (homeBody.includes(SHOPIFY_WEAK_MARKER)) weak = { signal: `weak:${SHOPIFY_WEAK_MARKER}`, platform: 'shopify' };
  if (MYSHOPIFY_HOST.test(homeBody)) weak = { signal: 'shopify-headless:myshopify-domain', platform: 'shopify' };
  if (/hydrogen/i.test(headerOf(home, 'powered-by'))) weak = { signal: 'shopify-headless:hydrogen', platform: 'shopify' };

  // 7. WooCommerce's store API.
  if (Array.isArray(parseJson(bodyOf(answerOf(answers, 'wc-store-products'))))) {
    return supported('woocommerce', 'wc-store-api');
  }
  // 8. The WordPress REST index; a `wc/` namespace means WooCommerce is installed.
  const namespaces = wpNamespaces(bodyOf(answerOf(answers, 'wp-index')));
  if (namespaces !== null && namespaces.length > 0) {
    if (namespaces.some((n) => typeof n === 'string' && n.startsWith('wc/'))) {
      return supported('woocommerce', 'wp-json:wc-namespace');
    }
    return supported('wordpress', 'wp-json');
  }
  // 9. WordPress's generator tag.
  if (/<meta[^>]+name=["']generator["'][^>]+content=["']WordPress/i.test(homeBody)) {
    return supported('wordpress', 'html:generator-wordpress');
  }
  // 10. WordPress's own page carries both directories; a lone wp-content link is a hot-linked file.
  if (homeBody.includes('/wp-content/')) {
    if (homeBody.includes('/wp-includes/')) return supported('wordpress', 'html:wp-content+wp-includes');
    weak = weak || { signal: 'weak:wp-content', platform: 'wordpress' };
  }
  // 11. (Salesforce Commerce Cloud is recognised, not imported: rule 14.)

  // 12–14 read only a real page: a 2xx home page that is not a challenge page. A refused or
  // challenged page says nothing reliable about the site behind it, whatever it carries.
  const status = home && typeof home.status === 'number' ? home.status : null;
  const lower = homeBody.toLowerCase();
  const realPage = status !== null && status >= 200 && status < 300
    && !GUARD_MARKERS.some((m) => homeBody.includes(m)) && !CHALLENGE_TITLE.test(homeBody);
  if (realPage) {
    // 12. Squarespace: its asset hosts AND the markup only it writes.
    const assetHost = SQUARESPACE_ASSET_HOSTS.some((m) => lower.includes(m));
    const pageModel = SQUARESPACE_GENERATOR.test(homeBody) || lower.includes(SQUARESPACE_PAGE_MODEL);
    if (assetHost && pageModel) {
      return result('supported', 'squarespace', ['squarespace:asset_host', 'squarespace:page_model']);
    }
    if (assetHost || pageModel) {
      weak = weak || { signal: `weak:squarespace:${assetHost ? 'asset_host' : 'page_model'}`, platform: 'squarespace' };
    }
    // 13. Magento: two independent signals.
    const magento = MAGENTO_SIGNALS.filter((s) => s.re.test(homeBody));
    if (magento.length >= 2) return result('supported', 'magento', magento.map((s) => `magento:${s.id}`));
    if (magento.length === 1) weak = weak || { signal: `weak:magento:${magento[0].id}`, platform: 'magento' };
    // 13b. The public-data probe's Squarespace and Magento signals, as a hint only.
    if (weak === null) {
      const hinted = recognise({ html: homeBody, h: headersOf(home), host: hostOf(url), setCookie: setCookieOf(home) }, IMPORTED_HINTS);
      if (hinted !== null) weak = { signal: `weak:${hinted.signals[0]}`, platform: hinted.id };
    }
    // A Duda brochure is still recognised below. Only a numeric storefront is importable.
    if (/\becwidScriptUrl["']?\s*[:=]\s*["']https:\/\/app\.multiscreenstore\.com\/script\.js\?[0-9]{1,16}(?=&|["'])/.test(homeBody)) {
      const store = recognise({ html: homeBody, h: headersOf(home), host: hostOf(url), setCookie: setCookieOf(home) }, { duda: RECOGNISED.duda });
      if (store) return result('supported', 'duda', [...store.signals, 'duda:ecwid_store']);
    }
    // 14. Recognised, not imported: named, never accepted. Only when no weak sign of a platform we
    // import was seen: a Webflow or Framer front over a headless Shopify store is a hint, not `none`.
    if (weak === null) {
      const sfccMarker = SFCC_MARKERS.find((m) => homeBody.includes(m));
      if (sfccMarker !== undefined) return result('none', 'sfcc', [`sfcc:${sfccMarker}`]);
      const recognised = recognise({ html: homeBody, h: headersOf(home), host: hostOf(url), setCookie: setCookieOf(home) });
      if (recognised !== null) return result(rendered(recognised.id) ? 'supported' : 'none', recognised.id, recognised.signals);
    }
  }

  // 15. Nothing matched. Only a normal page that matches nothing is `none`: no answer, a block, an
  // error or a challenge page is not evidence.
  if (status === null) return result('blocked', null, ['no-response']);
  if (status < 200 || status >= 300) return result('blocked', null, [`home-status-${status}`]);
  if (weak !== null) return result('hint', weak.platform, [weak.signal]);
  if (CHALLENGE_MARKERS.some((m) => homeBody.includes(m)) || CHALLENGE_TITLE.test(homeBody)) return result('blocked', null, ['challenge-page']);
  return result('none', null, [`no-match:home-status-${status}`]);
}

// Never throws: a bug here must never turn a merchant away as "unsupported".
function classify(input) {
  try {
    if (input === null || typeof input !== 'object') throw new TypeError('classify takes { url, answers }');
    const out = classifyUnsafe(input);
    if (out.result === 'supported' && !imported(out.platform)) throw new Error(`${out.platform} is not imported`);
    return out;
  } catch {
    return result('blocked', null, ['classify-error']);
  }
}

module.exports = { schemaVersion, platforms, probes, followUps, reduceAnswer, classify, isFileUrl };
