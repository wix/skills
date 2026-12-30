'use strict';

// The entity check: whether a site's pages show records a Wix site would hold as entities (a
// store, bookings, a blog, forms and the rest) or only pages the editor crawler can copy.
//
// Pure: it reads pages the caller already fetched (the home page, the sitemap, one contact page and
// at most one product page) and never fetches. Every entity gets one result:
//
//   confirmed — a widget, a schema.org type or markup that only that entity writes
//   likely    — many URLs of the entity's kind, or a platform that builds that kind of site
//   weak      — a URL path alone
//   none      — nothing
//
// Signals come from markup only: link and embed addresses (href, src, action, data-url), JSON-LD,
// microdata, form fields and visible text with scripts removed. A word in a script or a "Book now"
// button never counts. The answer is an upper bound on what the pages read can show: an entity
// behind a page that was not read is missed.

const ENTITY_TYPES = Object.freeze([
  'store', 'booking', 'restaurant_menu', 'blog', 'events', 'forms', 'members', 'pricing_plans', 'donations', 'courses',
]);

// A store is `likely` from this many product URLs in the sitemap.
const STORE_LIKELY_PRODUCT_URLS = 20;
// The other path-counted entities are `likely` from this many item URLs (posts, events, courses).
const LIKELY_ITEM_URLS = 3;
const MAX_EVIDENCE = 3;

// ── Path shapes ─────────────────────────────────────────────────────────────

const PATHS = {
  // An item page under the segment (a product, a post), not the listing page itself.
  product: /(^|\/)(product|products|produkt|produkte|produto|produtos|producto|productos|prodotto|prodotti|produit|produits|item|items|shop)\/[^/]+/,
  // VTEX's product pages end in /p.
  productSuffix: /\/[^/]+\/p\/?$/,
  shop: /(^|\/)(shop|store|catalog|catalogue|collections|cart|basket|checkout|tienda|loja|boutique|negozio|winkel)(\/|$)/,
  post: /(^|\/)(blog|blogs|news|post|posts|article|articles|journal|insights|stories|nieuws|noticias|actualites|aktuelles)\/[^/]+/,
  blog: /(^|\/)(blog|blogs|news|journal|articles)\/?$/,
  event: /(^|\/)(event|events|evenement|evenements|evento|eventos|veranstaltungen|whats-on)\/[^/]+/,
  events: /(^|\/)(event|events|evenements|eventos|veranstaltungen|whats-on|calendar)\/?$/,
  course: /(^|\/)(course|courses|curso|cursos|kurse|cours|formation|formations|lesson|lessons|academy)\/[^/]+/,
  courses: /(^|\/)(course|courses|cursos|kurse|cours|formations|lessons|academy)\/?$/,
  booking: /(^|\/)(book|booking|bookings|book-online|book-now|appointment|appointments|schedule|reservation|reservations|reserve|termin|reservar|prenota)(\/|$)/,
  menu: /(^|\/)(menu|menus|our-menu|food-menu|drinks-menu|carta|speisekarte|la-carte)(\/|$)/,
  register: /(^|\/)(register|registration|signup|sign-up|join|create-account|my-account|members|member-area|account\/register)(\/|$)/,
  login: /(^|\/)(login|log-in|signin|sign-in|account\/login|wp-login\.php)(\/|$)/,
  pricing: /(^|\/)(pricing|prices|plans|membership|memberships|subscribe|subscriptions|tarifs|precios|preise|abonnement)(\/|$)/,
  donate: /(^|\/)(donate|donation|donations|give|giving|support-us|spenden|doar|donar|faire-un-don)(\/|$)/,
  // /contact, /contacts, /contact-us, /contact-info-page, /kontakt.html …
  contact: /(^|\/)(contact|contacts|contactus|kontakt|kontakty|contacto|contato|contatti|contactez-nous)([-/.]|$)/,
};

// A child sitemap's own file name says what it lists (sitemap_products_1.xml, post-sitemap.xml,
// product-0.xml). Only the file name, word by word: the host and folders are the site's own words
// (a brochure site at productionsound.example is not a store).
const SITEMAP_WORDS = {
  product: ['product', 'products'],
  post: ['post', 'posts', 'blog', 'blogs', 'article', 'articles', 'news'],
  event: ['event', 'events'],
  course: ['course', 'courses'],
};
// WordPress core names its sitemaps by post type: wp-sitemap-posts-<type>-<n>.xml. `page` lists pages.
const WP_CORE_SITEMAP = /^wp-sitemap-posts-([a-z0-9_-]+?)-\d+\.xml$/;

function sitemapKind(sitemapUrl) {
  let name;
  try {
    name = decodeURIComponent(new URL(sitemapUrl).pathname.split('/').pop() || '').toLowerCase();
  } catch {
    return null;
  }
  const core = name.match(WP_CORE_SITEMAP);
  if (core) {
    const type = core[1];
    if (type === 'post') return 'post';
    if (/product/.test(type)) return 'product';
    if (/event/.test(type)) return 'event';
    if (/course/.test(type)) return 'course';
    return null;
  }
  const words = name.replace(/\.xml(\.gz)?$/, '').split(/[^a-z]+/).filter(Boolean);
  for (const [kind, list] of Object.entries(SITEMAP_WORDS)) {
    if (words.some((w) => list.includes(w))) return kind;
  }
  return null;
}

// ── Widgets: link and embed addresses of a service that holds the entity ────

const WIDGETS = {
  // Systems a business takes bookings of its services in.
  booking: [
    ['Acuity Scheduling', /(^|\.)(acuityscheduling\.com|as\.me)\//],
    ['Setmore', /(^|\.)setmore\.com\//],
    ['SimplyBook.me', /(^|\.)simplybook\.(me|it|net)\//],
    ['Square Appointments', /(squareup\.com\/appointments|book\.squareup\.com|app\.squareup\.com\/appointments)/],
    ['Booksy', /(^|\.)booksy\.com\/[a-z-]+\/\d/],
    ['Fresha', /(^|\.)fresha\.com\/(a|book-now|providers)\//],
    ['Vagaro', /(^|\.)vagaro\.com\/./],
    ['Mindbody', /(clients|widgets|brandedweb)\.mindbodyonline\.com|(^|\.)healcode\.com\//],
    ['Jane App', /^[a-z0-9-]+\.janeapp\.com\//],
    ['Picktime', /(^|\.)picktime\.com\/./],
    ['Timely', /bookings\.gettimely\.com\//],
    ['Zenoti', /\.zenoti\.com\//],
    ['Appointy', /\.appointy\.com\//],
    ['Bookwhen', /(^|\.)bookwhen\.com\/./],
  ],
  // A meeting scheduler books a call with the owner (often a sales call), not a service: weak only.
  meetingSchedulers: [
    ['Calendly', /(^|\.)calendly\.com\/./],
    ['Cal.com', /^(app\.)?cal\.com\/./],
    ['TidyCal', /(^|\.)tidycal\.com\/./],
    ['YouCanBookMe', /\.youcanbook\.me\//],
    ['HubSpot Meetings', /meetings\.hubspot\.com\/./],
    ['Google appointment schedule', /(calendar\.app\.google\/|calendar\.google\.com\/calendar\/appointments)/],
    ['Microsoft Bookings', /outlook\.office365\.com\/(owa\/calendar|book)\//],
  ],
  restaurant_menu: [
    ['Toast', /(^|\.)toasttab\.com\/./],
    ['ChowNow', /(^|\.)chownow\.com\/./],
    ['DoorDash storefront', /^order\.online\/|doordash\.com\/store\//],
    ['OpenTable', /(^|\.)opentable\.[a-z.]+\/(r|restref|restaurant)\//],
    ['Resy', /(^|\.)resy\.com\/cities\//],
    ['SevenRooms', /(^|\.)sevenrooms\.com\/(reservations|explore)\//],
    ['Tock', /(^|\.)exploretock\.com\/./],
    ['Slice', /(^|\.)slicelife\.com\/restaurants\//],
    ['Menufy', /\.menufy\.com\//],
    ['Uber Eats', /(^|\.)ubereats\.com\/[a-z-]*\/?store\//],
    ['Grubhub', /(^|\.)grubhub\.com\/restaurant\//],
    ['Deliveroo', /(^|\.)deliveroo\.[a-z.]+\/menu\//],
    ['TheFork', /(^|\.)thefork\.[a-z.]+\/restaurant\//],
  ],
  events: [
    ['Eventbrite', /(^|\.)eventbrite\.[a-z.]+\/(e|o)\/|eventbrite\.[a-z.]+\/static\/widgets/],
    ['Ticket Tailor', /(^|\.)tickettailor\.com\/(events|checkout)/],
    ['Tito', /^ti\.to\/./],
    ['Universe', /(^|\.)universe\.com\/events\//],
    ['DICE', /(^|\.)dice\.fm\/event\//],
    ['Humanitix', /(^|\.)humanitix\.com\/./],
    ['TryBooking', /(^|\.)trybooking\.com\/./],
    ['Ticketmaster', /(^|\.)ticketmaster\.[a-z.]+\/[^/]+\/event\//],
    ['TicketSource', /(^|\.)ticketsource\.(co\.uk|us|eu)\/./],
  ],
  // A hosted form, linked or framed.
  forms: [
    ['Typeform', /(form\.typeform\.com\/to\/|[a-z0-9-]+\.typeform\.com\/to\/)/],
    ['Jotform', /(form\.jotform\.com\/|jotform\.com\/\d)/],
    ['Google Forms', /(docs\.google\.com\/forms\/|^forms\.gle\/)/],
    ['Tally', /^tally\.so\/(r|embed)\//],
    ['Microsoft Forms', /forms\.office\.com\//],
    ['Cognito Forms', /(^|\.)cognitoforms\.com\/./],
    ['Formstack', /\.formstack\.com\/forms\//],
    ['Wufoo', /\.wufoo\.com\/forms\//],
    ['Paperform', /\.paperform\.co\//],
    ['123FormBuilder', /(^|\.)123formbuilder\.com\/./],
    ['Zoho Forms', /forms\.zohopublic\.[a-z.]+\//],
    ['HubSpot form', /share\.hsforms\.com\//],
    ['Mailchimp signup', /\.list-manage\.com\/subscribe/],
  ],
  // A form service's script, whose form renders only in the browser.
  formScripts: [
    ['HubSpot forms script', /js\.hsforms\.net\//],
    ['Typeform embed script', /embed\.typeform\.com\//],
    ['Jotform embed script', /form\.jotform\.com\/jsform\//],
    ['Mailchimp popup script', /chimpstatic\.com\//],
    ['Klaviyo forms script', /static\.klaviyo\.com\/onsite\//],
  ],
  members: [
    ['Memberstack', /memberstack\.(com|io)\//],
    ['Outseta', /\.outseta\.com\//],
    ['Memberful', /\.memberful\.com\//],
    ['Wild Apricot', /\.wildapricot\.org\//],
  ],
  pricing_plans: [
    ['Stripe pricing table', /js\.stripe\.com\/v3\/pricing-table/],
    ['Chargebee', /js\.chargebee\.com\//],
    ['Paddle', /cdn\.paddle\.com\//],
    ['Recurly', /js\.recurly\.com\//],
    ['Memberful plan', /\.memberful\.com\/checkout\?plan=/],
  ],
  donations: [
    ['Donorbox', /(^|\.)donorbox\.org\/./],
    ['Givebutter', /(^|\.)givebutter\.com\/./],
    ['PayPal donate', /paypal\.com\/(donate|cgi-bin\/webscr\?[^ ]*cmd=_donations)/],
    ['GoFundMe', /(^|\.)gofundme\.com\/f\//],
    ['Classy', /(^|\.)classy\.org\/(give|campaign)\//],
    ['JustGiving', /(^|\.)justgiving\.com\/./],
    ['Every.org', /(^|\.)every\.org\/[^/]+\/?(#|\/)?donate/],
    ['Fundraise Up', /(^|\.)fundraiseup\.com\//],
    ['GiveLively', /secure\.givelively\.org\/donate\//],
    ['Zeffy', /(^|\.)zeffy\.com\/[a-z-]+\/donation-form/],
    ['HelloAsso', /(^|\.)helloasso\.com\/associations\//],
    ['Qgiv', /secure\.qgiv\.com\/for\//],
    ['Tithe.ly', /(^|\.)tithe\.ly\/give/],
    ['Pushpay', /(^|\.)pushpay\.com\/g\//],
  ],
  courses: [
    ['Teachable', /\.teachable\.com\//],
    ['Thinkific', /\.thinkific\.com\//],
    ['Kajabi', /\.mykajabi\.com\/|kajabi-cdn\.com\//],
    ['LearnWorlds', /\.learnworlds\.com\//],
    ['Podia', /\.podia\.com\//],
  ],
};

// Widget lists that count for another entity, or below `confirmed`.
const WIDGET_TIERS = {
  formScripts: ['forms', 'likely'],
  meetingSchedulers: ['booking', 'weak'],
};

// Markup written only by a plugin for that entity (class or id names, not prose).
const MARKUP = {
  forms: [
    ['Contact Form 7', /class=["'][^"']*\bwpcf7-form\b/],
    ['Gravity Forms', /class=["'][^"']*\bgform_wrapper\b/],
    ['WPForms', /class=["'][^"']*\bwpforms-form\b/],
    ['Ninja Forms', /class=["'][^"']*\bnf-form-cont\b/],
    ['Elementor form', /class=["'][^"']*\belementor-form\b/],
  ],
  members: [
    ['MemberPress', /class=["'][^"']*\bmepr-(login|signup)/],
    ['Ultimate Member', /class=["'][^"']*\bum-(login|register)\b/],
    ['Paid Memberships Pro', /class=["'][^"']*\bpmpro_(login|checkout)/],
  ],
  donations: [
    ['GiveWP form', /class=["'][^"']*\bgive-form\b/],
  ],
  courses: [
    ['LearnDash', /class=["'][^"']*\blearndash-/],
    ['Tutor LMS', /class=["'][^"']*\btutor-course/],
    ['LifterLMS', /class=["'][^"']*\bllms-(course|syllabus)/],
  ],
  pricing_plans: [
    ['<stripe-pricing-table>', /<stripe-pricing-table\b/],
  ],
  cart: [
    ['add-to-cart markup', /(class|id|name)=["'][^"']*\b(add-to-cart|add_to_cart|addtocart|btn-cart)\b/i],
    ['cart form', /action=["'][^"']*\/cart\/add/i],
  ],
};

const FOOD_ESTABLISHMENTS = new Set([
  'FoodEstablishment', 'Restaurant', 'CafeOrCoffeeShop', 'Bakery', 'BarOrPub', 'FastFoodRestaurant', 'IceCreamShop',
  'Winery', 'Brewery', 'Distillery',
]);
const RECURRING_PRICE = /(?:[$€£₪¥]\s?\d[\d.,]*|\d[\d.,]*\s?(?:[$€£₪¥]|usd|eur|gbp|aud|cad))\s*(?:\/\s*|per\s+|a\s+)(?:mo|month|monthly|yr|year|annum|week)\b/i;

// ── Reading a page ──────────────────────────────────────────────────────────

// Link and embed addresses, absolute, without scheme: `host/path?query`.
function addressesOf(html, base) {
  const out = [];
  const re = /\b(?:href|src|action|data-url|data-src)\s*=\s*["']([^"'<>\s]+)["']/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const raw = decodeEntities(m[1]);
    if (/^(javascript|mailto|tel|data):/i.test(raw) || raw.startsWith('#')) continue;
    try {
      const url = new URL(raw, base);
      if (url.protocol === 'http:' || url.protocol === 'https:') out.push(url);
    } catch {
      // not an address
    }
  }
  return out;
}

function decodeEntities(text) {
  return text.replace(/&amp;/g, '&').replace(/&#x2F;/gi, '/').replace(/&#47;/g, '/');
}

const bare = (url) => `${url.hostname.toLowerCase()}${url.pathname}${url.search}`;
const sameSite = (url, host) => stripWww(url.hostname) === stripWww(host);
const stripWww = (host) => String(host || '').toLowerCase().replace(/^www\./, '');

function visibleText(html) {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');
}

// Every JSON-LD object on the page, nested ones included.
function jsonLdObjects(html) {
  const out = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    let parsed;
    try {
      parsed = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    walk(parsed, out, 0);
  }
  return out;
}

function walk(value, out, depth) {
  if (depth > 8 || value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) walk(item, out, depth + 1);
    return;
  }
  out.push(value);
  for (const child of Object.values(value)) walk(child, out, depth + 1);
}

function typesOf(obj) {
  const t = obj['@type'];
  return (Array.isArray(t) ? t : [t]).filter((x) => typeof x === 'string').map((x) => x.replace(/^https?:\/\/schema\.org\//, ''));
}

function hasPrice(offers) {
  const list = Array.isArray(offers) ? offers : [offers];
  return list.some((o) => o && typeof o === 'object' && [o.price, o.lowPrice, o.highPrice, o.priceSpecification && o.priceSpecification.price]
    .some((p) => p !== undefined && p !== null && String(p).trim() !== '' && Number(String(p).replace(',', '.')) > 0));
}

// A product with a price on the page: JSON-LD, microdata or the OpenGraph product price.
function pricedProduct(html, objects) {
  if (objects.some((o) => typesOf(o).includes('Product') && hasPrice(o.offers))) return 'JSON-LD Product with a price';
  if (/itemtype=["']https?:\/\/schema\.org\/Product["']/i.test(html) && /itemprop=["']price["']/i.test(html)) return 'microdata Product with a price';
  if (/property=["'](product|og):price:amount["']/i.test(html)) return 'OpenGraph product price';
  return null;
}

// Forms with a field a person fills in. A search box, a hidden or password field and the buttons
// do not count; a password field makes it a sign-in form instead.
function formsOf(html) {
  const out = [];
  const re = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1];
    const inner = m[2];
    if (/role=["']search["']|(id|class|action)=["'][^"']*search/i.test(attrs)) continue;
    const password = /<input\b[^>]*type=["']?password/i.test(inner);
    let fields = (inner.match(/<(textarea|select)\b/gi) || []).length;
    const inputs = inner.match(/<input\b[^>]*>/gi) || [];
    for (const input of inputs) {
      const type = (input.match(/type=["']?([a-z-]+)/i) || [])[1];
      const name = (input.match(/name=["']?([^"'\s>]+)/i) || [])[1];
      if (['search', 'hidden', 'submit', 'password', 'button', 'image', 'reset'].includes((type || 'text').toLowerCase())) continue;
      if (['s', 'q', 'search', 'query'].includes((name || '').toLowerCase())) continue;
      fields += 1;
    }
    out.push({ fields, password });
  }
  return out;
}

function readPage(page) {
  if (!page || typeof page.body !== 'string' || page.body === '') return null;
  const addresses = addressesOf(page.body, page.url);
  const host = safeHost(page.url);
  return {
    url: page.url,
    html: page.body,
    addresses,
    own: addresses.filter((a) => sameSite(a, host)),
    objects: jsonLdObjects(page.body),
    text: visibleText(page.body),
    forms: formsOf(page.body),
  };
}

function safeHost(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

// ── Choosing the extra pages ────────────────────────────────────────────────

// The contact page linked from the home page, on the same site.
function contactPageUrl(home) {
  const page = readPage(home);
  if (!page) return null;
  const link = page.own.find((a) => PATHS.contact.test(a.pathname.toLowerCase()));
  return link ? link.href : null;
}

// The product page to read for a price: the first product URL in the sitemap or on the home page.
function productPageUrl(home, sitemap) {
  const fromSitemap = sitemapProductUrls(sitemap, safeHost(home && home.url))[0];
  if (fromSitemap) return fromSitemap;
  const page = readPage(home);
  const link = page && page.own.find((a) => isProductPath(a.pathname));
  return link ? link.href : null;
}

const isProductPath = (pathname) => PATHS.product.test(pathname.toLowerCase()) || PATHS.productSuffix.test(pathname);

function sitemapEntries(sitemap) {
  return sitemap && Array.isArray(sitemap.entries) ? sitemap.entries : [];
}

function sitemapProductUrls(sitemap, host) {
  return sitemapEntries(sitemap)
    .filter((e) => (sitemapKind(e.sitemap) === 'product' || isProductPath(pathOf(e.url))) && (!host || sameHostUrl(e.url, host)))
    .map((e) => e.url);
}

function sameHostUrl(url, host) {
  try {
    return sameSite(new URL(url), host);
  } catch {
    return false;
  }
}

function pathOf(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

// ── The check ───────────────────────────────────────────────────────────────

/**
 * @param {object} input
 * @param {{url:string, body:string}} input.home
 * @param {{url:string, body:string}|null} [input.contact]
 * @param {{url:string, body:string}|null} [input.productPage]
 * @param {{entries:{url:string, sitemap?:string}[], truncated?:boolean}|null} [input.sitemap]
 * @param {{id:string, serves:string}|null} [input.platform]  a platform the probe named, with its kind
 */
function checkEntities(input) {
  const home = readPage(input.home);
  const contact = readPage(input.contact);
  const product = readPage(input.productPage);
  const pages = [home, contact].filter(Boolean);
  const entries = sitemapEntries(input.sitemap);
  const host = safeHost(input.home && input.home.url);
  const platform = input.platform || null;

  const results = {};
  for (const entity of ENTITY_TYPES) results[entity] = { entity, result: 'none', evidence: [] };
  const rank = { none: 0, weak: 1, likely: 2, confirmed: 3 };
  const note = (entity, result, evidence) => {
    const r = results[entity];
    if (rank[result] > rank[r.result]) r.result = result;
    r.evidence.push({ result, ...evidence });
  };

  // Widgets and plugin markup on the home and contact pages.
  for (const page of pages) {
    for (const [entity, list] of Object.entries(WIDGETS)) {
      const [target, result] = WIDGET_TIERS[entity] || [entity, 'confirmed'];
      for (const [name, re] of list) {
        const hit = page.addresses.find((a) => re.test(bare(a)));
        if (hit) note(target, result, { source: sourceOf(page, home), url: hit.href, match: name });
      }
    }
    for (const [entity, list] of Object.entries(MARKUP)) {
      for (const [name, re] of list) {
        if (!re.test(page.html)) continue;
        if (entity === 'cart') note('store', 'weak', { source: sourceOf(page, home), url: page.url, match: name });
        else note(entity, 'confirmed', { source: sourceOf(page, home), url: page.url, match: name });
      }
    }
    // Forms a person fills in; a password field is a sign-in.
    for (const form of page.forms) {
      if (form.password) note('members', 'confirmed', { source: sourceOf(page, home), url: page.url, match: 'a sign-in form' });
      else if (form.fields > 0) note('forms', 'confirmed', { source: sourceOf(page, home), url: page.url, match: `a form with ${form.fields} field${form.fields === 1 ? '' : 's'}` });
    }
    // JSON-LD types.
    for (const obj of page.objects) {
      const types = typesOf(obj);
      const src = { source: sourceOf(page, home), url: page.url };
      if (types.some((t) => ['BlogPosting', 'Blog', 'NewsArticle', 'Article'].includes(t))) note('blog', 'confirmed', { ...src, match: `JSON-LD ${types.join('/')}` });
      if (types.some((t) => /Event$/.test(t))) note('events', 'confirmed', { ...src, match: `JSON-LD ${types.join('/')}` });
      if (types.some((t) => t === 'Course' || t === 'CourseInstance')) note('courses', 'confirmed', { ...src, match: 'JSON-LD Course' });
      if (types.some((t) => ['Menu', 'MenuSection', 'MenuItem'].includes(t)) || obj.hasMenu) note('restaurant_menu', 'confirmed', { ...src, match: 'JSON-LD menu' });
      else if (types.some((t) => FOOD_ESTABLISHMENTS.has(t))) note('restaurant_menu', 'likely', { ...src, match: `JSON-LD ${types.join('/')}` });
      if (types.includes('UnitPriceSpecification') && obj.billingDuration !== undefined) note('pricing_plans', 'confirmed', { ...src, match: 'JSON-LD recurring price' });
      if (types.includes('NGO') && page.own.some((a) => PATHS.donate.test(a.pathname.toLowerCase()))) note('donations', 'likely', { ...src, match: 'JSON-LD NGO with a donate page' });
    }
  }

  if (home) {
    // Feeds the home page announces (a comments feed is not a blog).
    const feed = home.html.match(/<link\b[^>]*type=["']application\/(rss|atom)\+xml["'][^>]*>/i);
    if (feed && !/comments/i.test(feed[0])) note('blog', 'confirmed', { source: 'home', url: home.url, match: `${feed[1].toUpperCase()} feed link` });
    // A price that recurs, in the visible text.
    const recurring = home.text.match(RECURRING_PRICE);
    if (recurring) note('pricing_plans', 'likely', { source: 'home', url: home.url, match: `recurring price "${recurring[0].trim()}"` });
    // Own links by path alone.
    const ownPaths = [...new Set(home.own.map((a) => a.pathname.toLowerCase()))];
    const linkHit = (re) => ownPaths.find((p) => re.test(p));
    const pathNotes = [
      ['store', PATHS.shop], ['store', PATHS.product], ['booking', PATHS.booking], ['restaurant_menu', PATHS.menu],
      ['blog', PATHS.blog], ['blog', PATHS.post], ['events', PATHS.events], ['events', PATHS.event],
      ['courses', PATHS.courses], ['courses', PATHS.course], ['members', PATHS.login], ['pricing_plans', PATHS.pricing],
      ['donations', PATHS.donate],
    ];
    for (const [entity, re] of pathNotes) {
      const p = linkHit(re);
      if (p) note(entity, 'weak', { source: 'home', url: new URL(p, home.url).href, match: 'a link by its path' });
    }
    const register = linkHit(PATHS.register);
    if (register) note('members', 'likely', { source: 'home', url: new URL(register, home.url).href, match: 'a sign-up or member-area link' });
  }

  // The sitemap: how many item URLs of each kind.
  const counted = countSitemap(entries, host);
  if (counted.product.length >= STORE_LIKELY_PRODUCT_URLS) {
    note('store', 'likely', { source: 'sitemap', url: counted.product[0], match: `${counted.product.length} product URLs` });
  } else if (counted.product.length > 0) {
    note('store', 'weak', { source: 'sitemap', url: counted.product[0], match: `${counted.product.length} product URL${counted.product.length === 1 ? '' : 's'}` });
  }
  for (const [entity, list] of [['blog', counted.post], ['events', counted.event], ['courses', counted.course]]) {
    if (list.length >= LIKELY_ITEM_URLS) note(entity, 'likely', { source: 'sitemap', url: list[0], match: `${list.length} item URLs` });
    else if (list.length > 0) note(entity, 'weak', { source: 'sitemap', url: list[0], match: `${list.length} item URL${list.length === 1 ? '' : 's'}` });
  }
  for (const [entity, re] of [['booking', PATHS.booking], ['restaurant_menu', PATHS.menu], ['pricing_plans', PATHS.pricing], ['donations', PATHS.donate], ['store', PATHS.shop]]) {
    const hit = entries.find((e) => sameHostUrl(e.url, host) && re.test(pathOf(e.url).toLowerCase()));
    if (hit) note(entity, 'weak', { source: 'sitemap', url: hit.url, match: 'a URL by its path' });
  }

  // A store is confirmed only by a priced product: on the home page or the one product page read.
  for (const page of [home, product].filter(Boolean)) {
    const priced = pricedProduct(page.html, page.objects);
    if (priced) note('store', 'confirmed', { source: page === home ? 'home' : 'product-page', url: page.url, match: priced });
  }

  // A platform that builds only one kind of site.
  if (platform && platform.serves === 'store') note('store', 'likely', { source: 'platform', match: `${platform.id} builds stores` });
  if (platform && platform.serves === 'booking') note('booking', 'likely', { source: 'platform', match: `${platform.id} builds booking sites` });

  const entities = ENTITY_TYPES.map((entity) => {
    const r = results[entity];
    // The evidence for the result given first, then the rest, at most MAX_EVIDENCE.
    const evidence = [...r.evidence].sort((a, b) => rank[b.result] - rank[a.result]).slice(0, MAX_EVIDENCE);
    return { entity, result: r.result, evidence };
  });
  const found = entities.filter((e) => e.result === 'confirmed' || e.result === 'likely').map((e) => e.entity);
  return {
    verdict: found.length > 0 ? 'entities' : 'pure-content',
    found,
    entities,
  };
}

function sourceOf(page, home) {
  return page === home ? 'home' : 'contact';
}

function countSitemap(entries, host) {
  const out = { product: [], post: [], event: [], course: [] };
  for (const e of entries) {
    if (host && !sameHostUrl(e.url, host)) continue;
    const p = pathOf(e.url);
    const kind = sitemapKind(e.sitemap);
    if (kind === 'product' || isProductPath(p)) out.product.push(e.url);
    else if (kind === 'post' || PATHS.post.test(p.toLowerCase())) out.post.push(e.url);
    else if (kind === 'event' || PATHS.event.test(p.toLowerCase())) out.event.push(e.url);
    else if (kind === 'course' || PATHS.course.test(p.toLowerCase())) out.course.push(e.url);
  }
  return out;
}

// ── Sitemaps ────────────────────────────────────────────────────────────────

// Only http and https addresses are ever fetched: a sitemap is the site's own text and can name any.
function isWebUrl(url) {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

// A sitemap's own kind and addresses: an index lists child sitemaps, a urlset lists pages.
function parseSitemap(xml) {
  if (typeof xml !== 'string' || xml === '') return { kind: 'unknown', locs: [] };
  const kind = /<sitemapindex\b/i.test(xml) ? 'index' : /<urlset\b/i.test(xml) ? 'urlset' : 'unknown';
  const locs = [];
  const re = /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi;
  let m;
  while ((m = re.exec(xml)) !== null) locs.push(decodeEntities(m[1].trim()));
  return { kind, locs };
}

// The sitemaps robots.txt names.
function robotsSitemaps(text) {
  if (typeof text !== 'string') return [];
  return [...text.matchAll(/^\s*sitemap\s*:\s*(https?:\/\/\S+)/gim)].map((m) => m[1]);
}

// Which child sitemaps of an index to read, best first: products, then posts, events and courses,
// then the rest in the order listed.
function pickChildSitemaps(locs, max) {
  const rank = { product: 0, post: 1, event: 2, course: 3 };
  const score = (loc) => {
    const kind = sitemapKind(loc);
    return kind === null ? 4 : rank[kind];
  };
  return locs
    .filter(isWebUrl)
    .map((loc, index) => ({ loc, index, score: score(loc) }))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .slice(0, max)
    .map((x) => x.loc);
}

module.exports = {
  ENTITY_TYPES,
  STORE_LIKELY_PRODUCT_URLS,
  LIKELY_ITEM_URLS,
  checkEntities,
  contactPageUrl,
  productPageUrl,
  parseSitemap,
  robotsSitemaps,
  pickChildSitemaps,
  sitemapKind,
  isWebUrl,
};
