'use strict';

// Reads a store whose products are visible only in its rendered pages: code opens the pages and finds the
// lists of cards, an agent names the fields once (`quick-mode/field-map.json`), code checks that answer and
// then reads every card and product page. One reader for every platform that needs it.
//
//   discover()   the home page and up to ten pages it links to, plus one product page per kind of card
//   sample()     the bounded extract the agent maps from
//   validate()   the map against everything discovered, before a Wix site exists
//   collect()    every list to its end, resumable
//   finish()     candidates -> products, skipped rows and coverage
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { openBrowser, RenderedReadError, TRANSACTIONAL, bare, siteHost, withoutKeys, cleanCapture } = require('./rendered-browser.js');
const page = require('./rendered-page.js');
const rules = require('./rendered-map.js');
const shape = require('./source-shape.js');
const { writeFileAtomic } = require('./limit-recovery.js');

const { MapError, fold } = rules;
const DISCOVERY_FILE = 'quick-mode/rendered-discovery.json';
const LINKED_PAGES = 10;
const LAYOUTS = 10;
const DETAILS = 3;
const SAMPLES = 3; // products in a row that lead away before it is the store, not the product
const NAMED_SHARE = 0.8;
// One preflight call stays under the command's 120 seconds: pages first, then product pages.
const PAGES_MS = 65_000;
const PREFLIGHT_MS = 100_000;
const SAMPLE_TOKENS = 6_000;
const EXPANSIONS = 200;
const LIST_PATH = /(?:^|\/)(?:shop|store|products?|catalog(?:ue)?|collections?|categor(?:y|ies)|all|menu|gallery|tienda|productos?|catalogo|catálogo|colecci[oó]n(?:es)?|boutique|produits?|collections?|loja|produtos?|negozio|prodotti|winkel|producten|laden|produkte|sklep|produkty|magazin|חנות|מוצרים)(?:\/|$)/i;
const PRODUCT_PATH = /(?:^|\/)(?:products?|items?|p|productos?|produits?|produtos?|prodott[oi]|producten|produkte?|produkty?|מוצר|מוצרים)\/[^/]+\/?$/iu;
const NOT_A_LIST = /(?:^|\/)(?:about|contact|privacy|terms|faq|blog|news|posts?|articles?|policy|policies|shipping|returns|careers|team|legal|support|help|sobre|contacto|quienes-somos|a-propos|mentions-legales|impressum|datenschutz)(?:[/-]|$)/i;
const CONTINUE = /^(?:(?:load|show|view|see) (?:\w+ )?more(?: \w+)?|more products|next(?: page)?|older|›|»|→|>|(?:ver|cargar|mostrar) m[aá]s.*|siguiente|carregar mais|ver mais|próxim[ao]|(?:voir|charger|afficher) plus.*|suivant|mehr (?:laden|anzeigen)|weiter|nächste.*|carica altr[io].*|mostra altr[io].*|avanti|meer laden|volgende|загрузить ещ[её]|показать ещ[её]|טען עוד|הצג עוד|הבא|تحميل المزيد|التالي|আরও দেখুন)$/i;

const hash = (value) => crypto.createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const readJson = async (file) => { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };
const noHash = (value) => { const url = new URL(value); url.hash = ''; return url.href; };
// Everything a card is judged by: its texts and where they stand, what is struck or switched off, its links,
// pictures and controls. Classes count only on a node with text of its own, because the rest carry animation.
const EVIDENCE = ['href', 'src', 'role', 'type', 'name', 'value', 'title', 'label', 'aria-label', 'aria-disabled', 'aria-haspopup', 'alt', 'placeholder', 'required', 'form'];
const cardPrint = (card) => hash([...page.walk(card)].map(({ node }) => {
  const own = (node.k || []).filter((kid) => typeof kid === 'string').map(page.squash);
  return [node.t, own, own.length ? (node.c || []).filter((name) => !/opacity|cursor|pointer|animat|transition|translate|scale|duration|delay|loaded|:/.test(name)) : 0, node.s || 0, node.x || 0, node.v || 0, EVIDENCE.map((key) => (node.a && node.a[key]) || 0)];
}));
const rootName = (card) => [card.t, ...(card.c || []).filter((name) => !/opacity|grayscale|cursor|pointer/.test(name))].join('.');
const priced = (card) => rules.shortTexts(card).some((row) => { const price = rules.readPrice(row.text); return price.kind === 'amount' && price.currency; });
// Cards of the store's own lists that also stand on a product page ("you may also like") are not that product.
// Two or more side by side are a list of other products. The product itself can share their classes, so a row
// that holds the page's title, or the product's own name, is never taken for one.
function withoutCards(node, names, own = null, site = null) {
  if (!node) return node;
  const isCard = (kid) => typeof kid !== 'string' && (kid.c || []).length > 0 && names.has(rootName(kid));
  const titled = (kid) => [...page.walk(kid)].some(({ node: at }) => at.t === 'h1' || (own && fold(page.textOf(at)) === fold(own)));
  const cards = (node.k || []).filter(isCard);
  // One alone is another product only when it is a picture that leads to another page of the store, or to a
  // product address elsewhere. The product's own picture or status box leads nowhere.
  const leads = (href) => {
    let url; try { url = new URL(href); } catch { return false; }
    if (!/^https?:$/.test(url.protocol) || TRANSACTIONAL.test(url.pathname)) return false;
    if (PRODUCT_PATH.test(url.pathname)) return true;
    return site !== null && siteHost(url) === siteHost(site) && `${url.pathname}${url.search}` !== '/' && !NOT_A_LIST.test(url.pathname) && !/\.(?:avif|gif|jpe?g|png|svg|webp)$/i.test(url.pathname) && noHash(url) !== noHash(site);
  };
  const whole = (kid) => { const nodes = [...page.walk(kid)].map((entry) => entry.node); return nodes.some((at) => at.a && at.a.src) && nodes.some((at) => at.t === 'a' && at.a && leads(at.a.href)); };
  const drop = cards.length > 0 && !cards.some(titled) && (cards.length > 1 || whole(cards[0]));
  const kids = (node.k || []).filter((kid) => !(drop && isCard(kid))).map((kid) => (typeof kid === 'string' ? kid : withoutCards(kid, names, own, site)));
  return { ...node, ...(node.k ? { k: kids } : {}) };
}

// --- reading pages --------------------------------------------------------------------------------
// Scrolls until nothing new appears: true. False when it still grew at the bound, so the end was not seen.
async function scrollToEnd(browser, { rounds = 400, deadline = Infinity } = {}) {
  let last = ''; let same = 0;
  for (let round = 0; round < rounds && Date.now() < deadline; round += 1) {
    const now = await browser.page.evaluate(() => {
      const step = innerHeight * 0.9; const end = document.documentElement.scrollHeight;
      scrollTo(0, Math.min(end, scrollY + step));
      return { mark: `${end}:${document.querySelectorAll('img').length}`, bottom: scrollY + innerHeight >= end - 4 };
    });
    await browser.settleQuick();
    if (now.bottom && now.mark === last) { same += 1; if (same >= 2) return true; } else same = 0;
    last = now.mark;
  }
  return false;
}
const captureArgs = (wanted = []) => ({ groupMin: page.GROUP_MIN, wanted, signs: rules.SIGN_TEXTS, option: rules.OPTION_WORDS, cardNodes: page.CARD_NODES, pageNodes: page.PAGE_NODES });
// A stock label or an option can stand in the part that was not read, so nothing is imported from a part.
function whole(nodes, url) {
  if (nodes.some((node) => node && node.cut)) throw new RenderedReadError('PAGE_TOO_LARGE', `${bare(url)} holds more than this reader reads of one product, so its stock and options cannot be known`);
  return nodes;
}
const capture = async (browser, wanted = []) => {
  const seen = await browser.page.evaluate(page.capture, captureArgs(wanted));
  return cleanCapture({ ...seen, links: seen.links.filter((link) => !withoutKeys(link.url).held) });
};

function linkedPages(home, origin) {
  const seen = new Set([new URL(home.url).pathname.replace(/\/$/, '')]); const rows = [];
  for (const link of home.links) {
    const url = new URL(link.url);
    if (siteHost(url) !== siteHost(origin) || TRANSACTIONAL.test(url.pathname) || NOT_A_LIST.test(url.pathname) || /\.[a-z0-9]{2,4}$/i.test(url.pathname)) continue;
    const key = url.pathname.replace(/\/$/, '');
    if (seen.has(key)) continue;
    const list = LIST_PATH.test(url.pathname); const depth = key.split('/').filter(Boolean).length;
    if (link.card && !(list && /collection|categor|catalog/i.test(url.pathname))) continue;
    seen.add(key); rows.push({ url: noHash(link.url), score: (list ? 4 : 0) + (link.menu ? 2 : 0) - depth * 0.5 });
  }
  return rows.sort((a, b) => b.score - a.score).map((row) => row.url);
}

// What the site calls a page: its headings, its title, and the links that lead to it.
function pageNames(row, pages) {
  const own = noHash(row.url); const names = new Map(); const add = (text) => { const name = page.squash(text); if (name && name.length <= 60 && fold(name)) names.set(fold(name), names.get(fold(name)) || name); };
  if (row.main) for (const { node } of page.walk(row.main)) if (node.t === 'h1' || node.t === 'h2') add(page.textOf(node));
  pages.flatMap((one) => one.links).filter((link) => !link.card && noHash(link.url) === own).forEach((link) => add(link.text));
  String(row.title || '').split(/\s+[|–—·-]\s+/).forEach(add);
  return [...names.values()].slice(0, 12);
}

// Reads a page that may leave while it is read. The refusal to follow it is the reason, not the error it caused.
async function reading(browser, work) {
  try { const out = await work(); browser.throwStop(); return out; } catch (error) { browser.throwStop(); throw error; }
}
const allLeadAway = (url) => new RenderedReadError('PAGE_NOT_READ', `${SAMPLES} products in a row, the last at ${bare(url)}, lead to another site, or to a cart, login or account page, so the store's products cannot be read now`);

async function discover(browser, sourceUrl) {
  const started = Date.now(); const pagesUntil = started + PAGES_MS; const until = started + PREFLIGHT_MS;
  const pages = []; const notOpened = [];
  const read = async (url, deadline, mayMove = false) => {
    await browser.go(url, { deadline, mayMove });
    pages.push(await reading(browser, async () => { await scrollToEnd(browser, { rounds: 8, deadline }); browser.throwStop(); return capture(browser); }));
    return pages[pages.length - 1];
  };
  const home = await read(sourceUrl, pagesUntil, true);
  const origin = new URL(home.url).origin;
  if (siteHost(origin) !== siteHost(sourceUrl)) throw new RenderedReadError('SOURCE_MOVED', `${bare(sourceUrl)} now opens ${origin}; run the import with that address`);
  const linked = linkedPages(home, origin);
  for (const url of linked) {
    if (pages.length > LINKED_PAGES || Date.now() > pagesUntil) { notOpened.push({ url: bare(url), reason: 'limit' }); continue; }
    if (!(await browser.allowed(url))) { notOpened.push({ url: bare(url), reason: 'robots.txt' }); continue; }
    try { await read(url, pagesUntil + 10_000); } catch (error) {
      if (!['PAGE_UNREADABLE', 'READ_TIMEOUT', 'PAGE_NOT_READ'].includes(error.code)) throw error;
      notOpened.push({ url: bare(url), reason: error.code });
    }
  }
  // Each list once, with a short name for the map; the same kind of card is one layout wherever it stands.
  const lists = []; const layouts = new Map();
  for (const row of pages) for (const group of row.groups) {
    const layout = rootName(group.cards[0]);
    const list = { group: `g${lists.length + 1}`, url: noHash(row.url), key: group.key, layout, cards: group.cards };
    lists.push(list);
    const known = layouts.get(layout) || { layout, lists: [], cards: 0, priced: 0 };
    known.lists.push(list.group); known.cards += group.cards.length; known.priced += group.cards.filter(priced).length; layouts.set(layout, known);
  }
  // The home page can lead straight to one product. A page that a priced card opens is that product's page,
  // although it was opened as a list, when it has no priced list of its own or shows that card's heading or a text only that card has.
  for (const row of pages) {
    const url = noHash(row.url); const own = row.groups.some((group) => group.cards.length >= page.GROUP_MIN && group.cards.some(priced));
    const shows = new Set(row.main ? rules.shortTexts(row.main).map((text) => fold(text.text)) : []);
    row.product = lists.some((list) => {
      if (list.url === url) return false;
      const texts = list.cards.map((card) => new Set(rules.shortTexts(card).filter((text) => text.text.length > 2 && rules.readPrice(text.text).kind !== 'amount').map((text) => fold(text.text))));
      const headed = (card) => [...page.walk(card)].some(({ node }) => /^h[1-6]$/.test(node.t) && shows.has(fold(page.textOf(node))));
      return productLinks(list.cards, origin, new Set([list.url])).some((link, index) => link === url && priced(list.cards[index])
        && (!own || headed(list.cards[index]) || [...texts[index]].some((text) => shows.has(text) && texts.filter((other) => other.has(text)).length === 1)));
    });
  }
  const ranked = [...layouts.values()].sort((a, b) => Number(b.priced > 0) - Number(a.priced > 0) || b.cards - a.cards);
  const details = [];
  for (const layout of ranked.slice(0, LAYOUTS)) {
    if (details.length >= DETAILS) break;
    const cards = lists.filter((list) => list.layout === layout.layout).flatMap((list) => list.cards.map((card) => ({ card, list })));
    const own = productLinks(cards.map((row) => row.card), origin, new Set(pages.filter((row) => !row.product).map((row) => noHash(row.url))));
    // One product that leads away says nothing about the others, so the next one is the sample.
    let away = 0;
    for (const url of [...new Set(own.filter((one) => one && !TRANSACTIONAL.test(new URL(one).pathname)))].slice(0, SAMPLES)) {
      if (Date.now() > until - 8_000) { notOpened.push({ url: bare(url), reason: 'limit' }); break; }
      if (!(await browser.allowed(url))) { notOpened.push({ url: bare(url), reason: 'robots.txt' }); break; }
      let content;
      try { content = await reading(browser, async () => { await browser.go(url, { deadline: until }); return capture(browser); }); } catch (error) {
        if (error.code !== 'PAGE_NOT_READ') throw error;
        if ((away += 1) === SAMPLES) throw allLeadAway(url);
        continue; // the import itself names it as skipped
      }
      details.push({ url, layout: layout.layout, title: content.title, text: content.text.slice(0, 5000), main: content.main });
      break;
    }
  }
  return {
    schemaVersion: 1, sourceUrl, origin, readAt: new Date().toISOString(), language: home.lang, otherLanguages: [...new Set(pages.flatMap((row) => row.alternates))].filter((lang) => lang !== 'x-default' && fold(lang).slice(0, 2) !== fold(home.lang || '').slice(0, 2)),
    pages: pages.map((row) => ({ url: noHash(row.url), title: row.title, text: row.text, controls: row.controls, names: pageNames(row, pages), ...(row.product ? { product: true } : {}) })),
    lists, layouts: ranked, details, notOpened, elapsedMs: Date.now() - started, browser: browser.stats(),
  };
}

// The one same-site address each card points at, or null. An address several differently named cards share is
// a button ("contact us"), not a product page.
function productLinks(cards, origin, lists) {
  const all = cards.map((card) => [...page.walk(card)].filter(({ node }) => node.t === 'a' && node.a && node.a.href && siteHost(node.a.href) === siteHost(origin))
    .map(({ node }) => { const url = new URL(node.a.href); url.hash = ''; for (const key of [...url.searchParams.keys()]) if (rules.TRACKING.test(key)) url.searchParams.delete(key); return { url: url.href, weight: page.textOf(node).length + (page.select(node, 'img').length ? 1000 : 0) }; })
    .filter((row) => !lists.has(row.url) && new URL(row.url).pathname !== '/'));
  const users = new Map();
  all.forEach((rows, index) => new Set(rows.map((row) => row.url)).forEach((url) => users.set(url, new Set([...(users.get(url) || []), page.textOf(cards[index])]))));
  const best = (rows) => (rows.sort((a, b) => b.weight - a.weight)[0] || {}).url || null;
  // A product address shared by many different names is a contradiction to report, not a button to ignore.
  return all.map((rows) => best(rows.filter((row) => users.get(row.url).size < (NOT_A_LIST.test(new URL(row.url).pathname) ? 2 : 3)))
    || best(rows.filter((row) => PRODUCT_PATH.test(new URL(row.url).pathname) || (PRODUCT_PATH.test(`${new URL(row.url).pathname}/x`) && new URL(row.url).search))));
}

// --- the agent's sample ---------------------------------------------------------------------------
// An upper estimate, because the limit is a promise: short word pieces, every mark and digit pair counted alone.
const tokens = (value) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value); let sum = 0;
  for (const [piece] of text.matchAll(/[A-Za-z]+|[0-9]+|\s+|[^\x00-\x7f]|[^A-Za-z0-9\s]/g)) sum += /^[A-Za-z]/.test(piece) ? Math.ceil(piece.length / 4) : /^[0-9]/.test(piece) ? Math.ceil(piece.length / 2) : /^\s/.test(piece) ? (piece.length > 1 ? 1 : 0) : piece.charCodeAt(0) > 127 ? 1.5 : 1;
  return Math.ceil(sum);
};
const short = (value, limit) => (value.length > limit ? `${value.slice(0, limit - 1)}…` : value);

function fieldsOf(roots, shown, limit, most) {
  const rows = new Map(); const base = roots.slice(0, 24);
  base.forEach((root) => {
    for (const entry of page.walk(root)) {
      const text = page.squash((entry.node.k || []).filter((kid) => typeof kid === 'string').join(' '));
      if (!text || entry.node === root || entry.node.v || entry.parents.some((parent) => parent.v)) continue;
      const struck = page.isStruck(entry); const selector = page.suggest(base, root, entry); const key = `${selector}|${struck}`;
      if (!rows.has(key)) rows.set(key, { selector, struck, order: rows.size });
    }
  });
  return [...rows.values()].slice(0, most).map(({ selector, struck }) => {
    const values = roots.map((root) => page.select(root, selector).filter((hit) => page.isStruck(hit) === struck).map((hit) => page.textOf(hit.node))[0]);
    const distinct = [...new Set(values.filter(Boolean))]; const count = values.filter(Boolean).length;
    return { selector, ...(struck ? { struckThrough: true } : {}), ...(roots.length > 1 ? { in: `${count}/${roots.length}` } : {}), text: shown.map((index) => (values[index] ? short(values[index], limit) : null)), ...(roots.length > 3 && distinct.length > 1 && distinct.length <= 6 && count > distinct.length ? { allValues: distinct.map((value) => short(value, 40)) } : {}) };
  });
}
// Three cards that differ: the first, one on sale, one without a price.
function pick(cards, count) {
  const wanted = [0, cards.findIndex((card) => [...page.walk(card)].some(({ node }) => node.s)), cards.findIndex((card) => !priced(card)), 1, cards.length - 1];
  return [...new Set(wanted.filter((index) => index >= 0 && index < cards.length))].slice(0, count);
}
// Text that can settle which currency a sign means: a currency code or name.
function currencyText(discovery) {
  const codes = Intl.supportedValuesOf('currency').join('|');
  const finder = new RegExp(`(?<![\\p{L}])(?:${codes})(?![\\p{L}])|(?<![\\p{L}])(?:dollars?|euros?|dirhams?|pesos?|taka|rand|pounds?|rupees?|naira|shekels?|currency|moneda|devise)(?![\\p{L}])`, 'giu');
  const found = new Set();
  for (const row of [...discovery.pages, ...discovery.details]) for (const match of row.text.matchAll(finder)) {
    if (new RegExp(`^(?:${codes})$`, 'i').test(match[0]) && match[0] !== match[0].toUpperCase()) continue;
    found.add(row.text.slice(Math.max(0, match.index - 25), match.index + match[0].length + 25).trim());
    if (found.size >= 8) return [...found];
  }
  return [...found];
}
const isContinue = (control) => CONTINUE.test(control.label) || /(?:^|\s)next(?:\s|$)/.test(control.rel);

function sample(discovery, { problems = [] } = {}) {
  const known = rules.labelRules({});
  const build = ({ cards: perLayout, limit, most }) => ({
    ...(problems.length ? { fixThis: problems } : {}),
    language: discovery.language,
    layouts: discovery.layouts.slice(0, LAYOUTS).map((layout, index) => {
      const lists = discovery.lists.filter((list) => list.layout === layout.layout); const cards = lists.flatMap((list) => list.cards);
      const places = new Set(); cards.forEach((card) => rules.availability(card, { known, places }));
      const unfamiliar = [...new Set(cards.flatMap((card) => rules.availability(card, { known, places }).unresolved))];
      const onCards = [...new Set(cards.flatMap((card) => rules.choices(card, {}).unclear))].map((label) => short(label, 60));
      const detail = discovery.details.find((row) => row.layout === layout.layout); const names = new Set(discovery.layouts.map((row) => row.layout));
      const main = detail && withoutCards(detail.main, names, null, detail.url); const asked = main && rules.choices(main, {});
      return {
        layout: index + 1, lists: lists.slice(0, 12).map((list) => ({ url: list.url, group: list.group, cards: list.cards.length, pageNames: ((discovery.pages.find((row) => row.url === list.url) || {}).names || []).slice(0, 4).map((name) => short(name, 40)) })),
        fields: fieldsOf(cards, pick(cards, perLayout), limit, most),
        buttons: [...new Set(cards.flatMap((card) => [...page.walk(card)].filter(({ node }) => rules.isButton(node)).map(({ node }) => `${short(rules.controlText(node), 40)}${node.x ? ' (switched off)' : ''}`)))].slice(0, 6),
        ...(unfamiliar.length ? { stockLabelsToName: unfamiliar.slice(0, 12) } : {}),
        ...(onCards.length ? { controlsToName: onCards.slice(0, 12) } : {}),
        productPage: detail ? {
          url: detail.url, fields: fieldsOf([main], [0], limit * 2, most),
          images: rules.imagesOf(main).length,
          ...(asked.choice.length ? { choices: asked.choice.map((label) => short(label, 60)) } : {}), ...(asked.unclear.length ? { controlsToName: asked.unclear.map((label) => short(label, 60)) } : {}),
          stockLabelsToName: rules.availability(main, { known, places }).unresolved.slice(0, 12),
        } : null,
      };
    }),
    continueControls: discovery.pages.flatMap((row) => row.controls.filter((control) => isContinue(control) || control.pager).map((control) => ({ url: row.url, label: control.label, kind: control.tag }))).slice(0, 12),
    currencyText: currencyText(discovery),
    ...(discovery.layouts.length > LAYOUTS ? { layoutsNotShown: discovery.layouts.length - LAYOUTS } : {}),
    ...(discovery.notOpened.length ? { notOpened: discovery.notOpened.slice(0, 10) } : {}),
  });
  for (const size of [{ cards: 3, limit: 90, most: 30 }, { cards: 3, limit: 50, most: 20 }, { cards: 2, limit: 40, most: 14 }, { cards: 2, limit: 28, most: 10 }]) {
    const out = build(size);
    if (tokens(out) <= SAMPLE_TOKENS) return { sample: out, tokens: tokens(out) };
  }
  throw new RenderedReadError('SAMPLE_TOO_LARGE', 'the store has too many kinds of product card to describe safely in one request; quick mode stops here');
}

// --- cards to candidates ---------------------------------------------------------------------------
// `lists` is [{ url, category, cards }]. Everything a card states, read with the map; no product page yet.
function readLists(lists, map, { origin, siteText, language, sourceLists }) {
  const known = rules.labelRules(map); const places = new Set();
  const rows = lists.flatMap((list, at) => list.cards.map((card, index) => ({ card, list, at, index })));
  const problems = []; const moved = []; // cards whose price stands where the map does not look
  const links = productLinks(rows.map((row) => row.card), origin, sourceLists);
  rows.forEach((row, index) => {
    row.url = links[index];
    try { Object.assign(row, rules.readCard(row.card, map, { origin, listUrl: row.list.url })); } catch (error) { if (!(error instanceof MapError)) throw error; problems.push(...error.problems); }
    const offered = rules.choices(row.card, map); row.choices = offered.choice.map((label) => short(label, 60));
    if (offered.unclear.length) problems.push(`controls to name in "controls": ${offered.unclear.map((label) => JSON.stringify(short(label, 60))).join(', ')}`);
    row.price = rules.readPrice(row.priceText || ''); row.old = row.oldText ? rules.readPrice(row.oldText) : null;
    row.named = new Set(); row.prose = new Set();
    try {
      row.named.add(rules.scalarNode(row.card, map.name, 'name'));
      for (const field of ['description', 'category']) row.prose.add(rules.proseNode(row.card, map[field], field, known));
    } catch (error) { if (!(error instanceof MapError)) throw error; problems.push(...error.problems); }
    const stray = row.price.kind === 'none' ? rules.strayAmount(row.card) : null;
    if (stray) moved.push(`"price" finds no amount on "${short(row.name || 'a card', 40)}", which shows ${JSON.stringify(stray)} in another place; name a selector that finds the price on every card`);
    if (row.price.kind === 'unclear') problems.push(`the price text "${short(row.priceText, 40)}" is unclear (${row.price.why})`);
    if (row.old && row.old.kind !== 'amount') problems.push(`the old price text "${short(row.oldText, 40)}" is not one amount`);
  });
  if (rows.some((row) => row.price.kind === 'amount')) problems.push(...moved);
  if (map.oldPrice && !rows.some((row) => row.old)) problems.push('"oldPrice" finds no struck-through text on any card, so nothing proves it is an old price; leave it out');
  if (problems.length) throw new MapError([...new Set(problems)].slice(0, 8));
  const amounts = rows.flatMap((row) => [row.price, row.old]).filter((price) => price && price.kind === 'amount');
  if (!amounts.length) throw new MapError('"price" finds no amount on any card');
  rules.checkCurrency(map, amounts, siteText, language);
  const style = rules.numberStyle(amounts.map((price) => price.raw), { currency: map.currency.code, locale: language });
  // Twice: the first pass learns where this store shows stock, the second reads every card with that.
  const state = (row) => rules.availability(row.card, { known, places, name: row.name || null, named: row.named, prose: row.prose, texts: new Set([row.description, row.category].filter(Boolean).map(fold)) });
  rows.forEach(state);
  for (const row of rows) {
    const read = state(row); row.inStock = read.state;
    // A purchase button that waits for a choice is switched off for that reason, not for stock.
    row.unresolved = row.choices.length ? [] : read.unresolved;
    row.amount = row.price.kind === 'amount' ? rules.amountOf(row.price.raw, style) : null;
    row.oldAmount = row.old ? rules.amountOf(row.old.raw, style) : null;
    if (row.oldAmount && row.amount && Number(row.oldAmount) < Number(row.amount)) throw new MapError(`"${row.name}" has an old price (${row.oldAmount}) below its price (${row.amount})`);
  }
  const unresolved = [...new Set(rows.flatMap((row) => row.unresolved))];
  if (unresolved.length) throw new MapError(`stock labels to name in "unavailable", "available" or "notStock": ${unresolved.slice(0, 12).map((text) => JSON.stringify(text)).join(', ')}`);
  return { rows, places, known };
}

const SKIP = Object.freeze({
  'no-name': 'the card shows no product name',
  'no-price': 'the site shows no price for it',
  'price-range': 'the site shows a price range, not one price',
  'zero-price': 'the site shows it as free',
  'link-holds-key': 'its page address contains an access key, so its page cannot be checked',
  'page-leads-away': 'its page leads to another site, or to a cart or account page, so it was not read',
  options: 'its page offers options to choose, which this import does not read',
  'conflicting-duplicate': 'the site shows it more than once with different details',
  'ambiguous-duplicate': 'several products share this name and have no page of their own',
  'over-limit': `it is beyond the first ${rules.PRODUCT_LIMIT} products`,
});
const heldLink = (root) => [...page.walk(root)].some(({ node }) => node.h);
const heldImages = (root) => [...page.walk(root)].some(({ node }) => node.y);
// One entry per product, every appearance considered before anything is written.
function stage(rows, origin) {
  const byKey = new Map();
  for (const row of rows) {
    const key = row.url ? `url:${row.url}` : row.name ? `name:${fold(row.name)}` : `card:${row.at}:${row.index}`;
    byKey.set(key, [...(byKey.get(key) || []), row]);
  }
  return [...byKey.values()].map((all) => {
    const first = all[0]; const url = first.url && new URL(first.url);
    const id = url ? `${url.pathname}${url.search}` : first.name ? `name:${slugOr(first.name, '')}-${hash(fold(first.name)).slice(0, 8)}` : `card:${hash(first.list.url).slice(0, 8)}:${first.index}`;
    const same = (row) => fold(row.name || '') === fold(first.name || '') && row.amount === first.amount && row.oldAmount === first.oldAmount;
    const skip = all.length > 1 && !first.url ? 'ambiguous-duplicate' : !all.every(same) ? 'conflicting-duplicate' : !first.name ? 'no-name' : all.some((row) => row.choices.length) ? 'options' : !first.url && heldLink(first.card) ? 'link-holds-key' : first.price.kind === 'range' ? 'price-range' : first.price.kind === 'free' || (first.amount !== null && Number(first.amount) === 0) ? 'zero-price' : first.amount === null ? 'no-price' : null;
    return {
      id, url: first.url || null, page: first.list.url, name: first.name || null, amount: first.amount, oldAmount: first.oldAmount && Number(first.oldAmount) > Number(first.amount) ? first.oldAmount : null,
      inStock: all.some((row) => row.inStock === false) ? false : all.some((row) => row.inStock === true) ? true : null,
      categories: [...new Set(all.flatMap((row) => [row.category, row.list.category]).filter(Boolean))], description: first.description || null, images: first.images,
      ...(skip ? { skip } : {}), ...(skip === 'options' ? { choices: [...new Set(all.flatMap((row) => row.choices))] } : {}), ...(all.some((row) => heldImages(row.card)) ? { imagesHeld: true } : {}), ...(all.length > 1 ? { occurrences: all.map((row) => ({ page: row.list.url, position: row.index + 1, name: row.name || null, price: row.priceText || null })) } : {}),
    };
  });
}
const namedLike = (name, text) => { const want = fold(name).replace(/…$/, ''); return want.length > 0 && fold(text).includes(want); };
const readsDetail = (candidate, map) => Boolean(map.detail && candidate.url && !candidate.skip);

// Whether a page shows this product's name, as a text of its own: a review that mentions it does not count.
const showsName = (main, name) => Boolean(main) && [...page.walk(main)].some(({ node }) => { const text = page.textOf(node, { hidden: true }); return (text.length <= name.length + 12 || /^h[12]$/.test(node.t) || /…$/.test(name)) && namedLike(name, text); });
// Whether a page may be this product's: its name stands anywhere on it, or a heading is part of the name.
const mentions = (main, name) => Boolean(main) && (namedLike(name, page.textOf(main, { hidden: true })) || [...page.walk(main)].some(({ node }) => { const text = /^h[1-4]$/.test(node.t) ? fold(page.textOf(node)) : ''; return text.length > 2 && ` ${fold(name)} `.includes(` ${text} `); }));
// A product page's own evidence, added to its candidate. Never falls back to the card when the page fails.
function applyDetail(candidate, content, map, { known, places, cardNames }) {
  const main = withoutCards(content, cardNames, candidate.name, candidate.url);
  if (!showsName(main, candidate.name)) throw new MapError(`the product page of "${candidate.name}" does not show that name`);
  const offered = rules.choices(main, map);
  if (offered.unclear.length) throw new MapError(`controls to name in "controls": ${offered.unclear.map((label) => JSON.stringify(short(label, 60))).join(', ')}`);
  const description = map.detail.description ? rules.scalar(main, map.detail.description, 'detail.description') : null;
  const named = new Set([...page.walk(main)].map(({ node }) => node).filter((node) => /^h[1-6]$/.test(node.t)));
  const stock = rules.availability(main, { known, places, name: candidate.name, named, prose: new Set([rules.proseNode(main, map.detail.description, 'detail.description', known)]), texts: new Set([description, candidate.description, ...candidate.categories].filter(Boolean).map(fold)) });
  // A purchase button that waits for a choice is switched off for that reason, not for stock.
  if (offered.choice.length) return { ...candidate, skip: 'options', choices: offered.choice.map((label) => short(label, 60)) };
  if (stock.unresolved.length) throw new MapError(`stock labels to name in "unavailable", "available" or "notStock": ${stock.unresolved.slice(0, 12).map((text) => JSON.stringify(text)).join(', ')}`);
  const scope = map.detail.images ? page.select(main, map.detail.images).flatMap((hit) => rules.imagesOf(hit.node)) : rules.imagesOf(main);
  return {
    ...candidate, ...(heldImages(main) ? { imagesHeld: true } : {}), description: description || candidate.description, images: [...new Set(scope.length ? scope : candidate.images)],
    inStock: candidate.inStock === false || stock.state === false ? false : candidate.inStock === true || stock.state === true ? true : null,
  };
}

// --- the check before a site exists -----------------------------------------------------------------
function selectedLists(discovery, map) {
  return map.pages.map((row) => {
    const list = discovery.lists.find((item) => item.group === row.group);
    if (!list || noHash(new URL(row.url, discovery.origin)) !== list.url) throw new MapError(`"pages" names ${row.url} ${row.group}, which is not in the sample`);
    // A category becomes a category on Wix, so the site itself has to call this page that.
    if (row.category && !((discovery.pages.find((one) => one.url === list.url) || {}).names || []).some((name) => fold(name) === fold(row.category))) throw new MapError(`the category ${JSON.stringify(row.category)} is not how the site names ${bare(list.url)}; copy it from "pageNames"`);
    return { ...list, category: row.category || null };
  });
}
const contextOf = (discovery) => ({ origin: discovery.origin, language: discovery.language, siteText: [...discovery.pages, ...discovery.details].map((row) => row.text).join('\n'), sourceLists: new Set(discovery.pages.filter((row) => !row.product).map((row) => row.url)), cardNames: new Set(discovery.layouts.map((row) => row.layout)) });

function validate(discovery, map) {
  rules.checkForm(map);
  const lists = selectedLists(discovery, map);
  if (map.price === null) throw new RenderedReadError('NO_PRICES', 'this site shows no prices, so there is nothing quick mode can sell on Wix');
  lists.forEach((list) => whole(list.cards, list.url));
  const context = contextOf(discovery); const { rows, places, known } = readLists(lists, map, context);
  const named = rows.filter((row) => row.name).length;
  if (named < Math.ceil(rows.length * NAMED_SHARE)) throw new MapError(`"name" finds a name on ${named} of ${rows.length} cards`);
  let candidates = stage(rows, discovery.origin);
  const problems = [];
  for (const layout of new Set(lists.map((list) => list.layout))) {
    const detail = discovery.details.find((row) => row.layout === layout);
    // Cart and order addresses are never opened, and are no product page.
    const linked = candidates.filter((candidate) => candidate.url && !TRANSACTIONAL.test(new URL(candidate.url).pathname) && lists.some((list) => list.layout === layout && list.url === candidate.page));
    if (!linked.length) continue;
    const own = detail && candidates.find((candidate) => candidate.url === detail.url);
    if (!map.detail) {
      // Links that are not product pages (an order form) may be left out, once one was opened and does not
      // show its product: a product page can say "sold out" or offer sizes where the card says nothing.
      if (!own) problems.push(`the page behind ${linked[0].name || 'a card'} could not be checked, so "detail" cannot be null`);
      else if (!own.name || mentions(withoutCards(detail.main, context.cardNames, own.name, own.url), own.name)) problems.push(`cards link to product pages (${bare(detail.url)}); "detail" cannot be null`);
      else if (map.detail === undefined) problems.push('cards have links; write "detail" as an object, or null when the links are not product pages');
      continue;
    }
    if (detail) whole([detail.main], detail.url);
    if (!detail) { problems.push(`no product page of ${linked[0].name} could be sampled, so "detail" cannot be checked`); continue; }
    if (own && !own.skip) candidates = candidates.map((candidate) => (candidate === own ? applyDetail(own, detail.main, map, { ...context, known, places }) : candidate));
    else if (map.detail.description) rules.scalar(withoutCards(detail.main, context.cardNames, null, detail.url), map.detail.description, 'detail.description');
  }
  const controls = discovery.pages.filter((row) => lists.some((list) => list.url === row.url)).flatMap((row) => row.controls);
  const left = new Set((map.notMore || []).map(fold)); const more = map.more ? page.squash(map.more.label) : null;
  if (more && !controls.some((control) => control.label === more)) problems.push(`"more" names ${JSON.stringify(map.more.label)}, which no selected page shows`);
  if (more && rules.BUY.test(more)) problems.push(`"more" names ${JSON.stringify(more)}, which buys a product; it is never pressed`);
  else if (more && controls.some((control) => control.label === more) && !controls.some((control) => control.label === more && lists.some((list) => list.key === control.list))) problems.push(`${JSON.stringify(more)} stands with another list on the page, not with one named in "pages"`);
  if (!more) { const unnamed = controls.filter((control) => isContinue(control) && !left.has(fold(control.label))); if (unnamed.length) problems.push(`the page shows ${JSON.stringify(unnamed[0].label)}: name it in "more", or in "notMore" when it does not continue the product list`); }
  if (problems.length) throw new MapError(problems);
  const eligible = candidates.filter((candidate) => !candidate.skip);
  if (!eligible.length) throw new RenderedReadError('NO_ELIGIBLE_PRODUCTS', `none of the ${candidates.length} products checked can be imported (${[...new Set(candidates.map((candidate) => candidate.skip))].join(', ')})`);
  return { products: candidates.length, eligible: eligible.length, currency: map.currency.code };
}

// --- reading every list -----------------------------------------------------------------------------
const listState = (projectDir, id) => path.join(projectDir, 'state', `${id}-lists.json`);
// What the saved cards depend on. A corrected label or selector is applied to them again without a new read.
const readVersion = (discovery, map) => hash([discovery.sourceUrl, map.pages.map((row) => [row.url, row.group]), map.more || null]);
const mapVersion = (map) => hash(map);
// Whether a control is known to continue a list: by its words, its place in a pager, or a link to the same
// page with another query. Any other is never pressed, whatever the map says.
const continues = (control, listUrl) => !rules.BUY.test(control.label) && (isContinue(control) || (control.pager && !/^\p{Nd}+$/u.test(control.label))
  || Boolean(control.href && new URL(control.href).search && siteHost(control.href) === siteHost(listUrl) && new URL(control.href).pathname === new URL(listUrl).pathname));

// The control the map names, as it stands with this list right now. Read again before every use, so a page that
// changed between runs is judged by what it shows, not by what was saved.
// `below`: this list was continued by a button after it, so one of that name before it is something else.
async function findControl(browser, more, list, below = false) {
  const label = page.squash(more.label);
  const usable = (await browser.page.evaluate(page.capture, captureArgs([list.key]))).controls.filter((row) => row.label === label && row.list === list.key && (row.href || row.after || !below));
  if (!usable.length) return null;
  // One that is switched off says nothing while another of the same name still works.
  const live = usable.filter((row) => !row.disabled);
  if (new Set(live.map((row) => row.href)).size > 1) throw new MapError(`${JSON.stringify(more.label)} names ${live.length} different controls`);
  // The same link above and below the list is one. Of several buttons, only the one that follows the list is it.
  const following = live.filter((row) => row.after); const single = live.length < 2 || live[0].href ? live[0] : following.length === 1 ? following[0] : null;
  const row = single || live[0] || usable[0];
  return {
    ...row, sure: continues(row, list.url) && (!live.length || single !== null),
    press: async () => {
      const handle = (await browser.page.evaluateHandle(({ index, label: wanted }) => {
        const el = document.querySelectorAll('a[href],button,[role=button]')[index];
        return el && (el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim() === wanted ? el : null;
      }, { index: row.index, label })).asElement();
      if (!handle) throw new RenderedReadError('SOURCE_CHANGED', `${JSON.stringify(more.label)} moved while the page was read`);
      await handle.click({ timeout: 5_000, noWaitAfter: true });
    },
  };
}

// Reads every mapped list to its end. The state is saved after each page or expansion, so a stopped run goes on
// from there. A list that cannot be proven finished is reported as incomplete, never as read.
async function collect(projectDir, { browser, discovery, map, id, limit = rules.PRODUCT_LIMIT, rounds }) {
  const file = listState(projectDir, id); const version = readVersion(discovery, map);
  let state = await readJson(file);
  if (!state || state.version !== version) state = { version, lists: [] };
  const save = () => writeFileAtomic(file, JSON.stringify(state));
  const lists = selectedLists(discovery, map);
  const distinct = () => new Set(state.lists.flatMap((list, at) => list.cards.map((card, index) => { const url = productLinks([card], discovery.origin, new Set([lists[at].url]))[0]; return url || fold(rules.scalar(card, map.name, 'name') || `${at}:${index}`); }))).size;
  const GROWING = 'list-keeps-growing'; let endless = false;
  // False when the rest of a list is on another site: what was read stays, and the list is reported as unfinished.
  const opens = async (saved, next, work) => {
    try { await reading(browser, work); return true; } catch (error) {
      if (error.code !== 'PAGE_NOT_READ') throw error;
      saved.incomplete = 'page-leads-away'; saved.next = next; return false;
    }
  };
  const cardsNow = async (list) => {
    if (!(await scrollToEnd(browser, { rounds }))) endless = true;
    await browser.settle(); browser.throwStop();
    const found = (await capture(browser, [list.key])).groups.find((group) => group.key === list.key);
    if (!found) throw new RenderedReadError('SOURCE_CHANGED', `the product list on ${bare(list.url)} is no longer where it was; the pages changed during the import`);
    return whole(found.cards, list.url);
  };
  for (let at = 0; at < lists.length; at += 1) {
    const list = lists[at];
    const saved = state.lists[at] ||= { url: list.url, category: list.category, cards: [], steps: [], done: false, incomplete: null, next: null };
    saved.category = list.category;
    if (saved.done) continue;
    if (saved.incomplete === GROWING) { saved.done = true; await save(); continue; }
    if (distinct() >= limit) { saved.done = true; saved.incomplete = 'limit'; saved.next = list.url; await save(); continue; }
    const take = async (current, step) => {
      if (endless) { saved.incomplete = GROWING; saved.next = step.href || list.url; }
      const prints = current.map(cardPrint); const before = saved.cards.map(cardPrint); const seen = new Set(before);
      const grown = before.length > 0 && prints.length >= before.length && before.every((print, index) => print === prints[index]);
      const fresh = prints.filter((print) => !seen.has(print)).length;
      // The same list, longer, with a card or two redrawn. Anything else is another page, and a card that
      // shows on both pages is kept twice: whether it is one product is judged later, with both in view.
      const longer = !step.href && prints.length > before.length && before.filter((print) => prints.includes(print)).length * 2 > before.length;
      if (fresh) saved.cards = grown ? current : longer ? [...saved.cards, ...current.filter((card, index) => !seen.has(prints[index]))] : [...saved.cards, ...current];
      // The same cards added once more: kept, so that two products of one name are not taken for one.
      if (!fresh && grown && prints.length > before.length) { saved.cards = current; await save(); }
      // So are cards a further page shows again, unless that page is one already read.
      else if (!fresh && step.href && current.length && !saved.steps.some((one) => one.href === step.href || one.print === hash(prints))) { saved.cards = [...saved.cards, ...current]; saved.steps.push({ ...step, print: hash(prints) }); await save(); }
      if (fresh || !saved.steps.length) { saved.steps.push({ ...step, print: hash(prints) }); await save(); }
      return fresh;
    };
    // Back to where the last run stopped: a followed link is opened directly, pressed buttons are pressed again.
    const followed = saved.steps.map((step) => step.href).filter(Boolean).pop();
    const begin = followed || list.url;
    await browser.go(begin);
    endless = false; let current = await cardsNow(list);
    if (!saved.steps.length) await take(current, { href: null });
    else {
      const from = followed ? saved.steps.map((step) => step.href).lastIndexOf(followed) : 0;
      const check = (step) => { if (hash(current.map(cardPrint)) !== step.print) throw new RenderedReadError('SOURCE_CHANGED', `the product list on ${bare(list.url)} changed since the last run`, { restart: true }); };
      try {
        check(saved.steps[from]);
        for (const step of saved.steps.slice(from + 1)) { const control = await findControl(browser, map.more, list, saved.below); if (!control || !control.sure) check({}); await control.press(); await browser.settle(); current = await cardsNow(list); check(step); }
      } catch (error) {
        if (!error.restart || state.restarted) throw error;
        // One fresh read of the lists when the store changed between runs, then stop.
        state = { version, lists: [], restarted: true }; await save();
        return collect(projectDir, { browser, discovery, map, id, limit, rounds });
      }
    }
    while (map.more && saved.incomplete !== GROWING) {
      const control = await findControl(browser, map.more, list, saved.below);
      if (!control || control.disabled) {
        // The check saw this control here. Without it the list may go on unseen.
        const shown = discovery.pages.some((row) => row.url === list.url && row.controls.some((one) => one.label === page.squash(map.more.label) && one.list === list.key && !one.disabled));
        if (!control && shown && saved.steps.length === 1 && saved.steps[0].href === null) { saved.incomplete = 'control-not-found'; saved.next = list.url; }
        break;
      }
      // An address that holds a key is not opened, and not saved either: `next` is what the report shows.
      const held = Boolean(control.href && withoutKeys(control.href).held);
      const next = held ? bare(control.href) : control.href ? noHash(control.href) : list.url;
      const reason = !control.sure ? 'control-not-recognised' : distinct() >= limit ? 'limit' : saved.steps.length > EXPANSIONS ? 'too-many-pages' : held ? 'address-holds-a-key' : null;
      if (reason) { saved.incomplete = reason; saved.next = next; break; }
      const writes = browser.writesBlocked();
      if (control.href && !(control.href.split('#')[0] === browser.page.url().split('#')[0])) {
        if (siteHost(control.href) !== siteHost(discovery.origin)) throw new MapError(`${JSON.stringify(map.more.label)} leaves the site`);
        if (!(await browser.allowed(control.href))) { saved.incomplete = 'robots.txt'; saved.next = bare(control.href); break; }
        if (!(await opens(saved, bare(control.href), async () => { await browser.go(noHash(control.href)); current = await cardsNow(list); }))) break;
        if (!(await take(current, { href: noHash(control.href) }))) { saved.incomplete = 'repeated-page'; saved.next = noHash(control.href); break; }
      } else {
        if (control.after) saved.below = true;
        if (!(await opens(saved, list.url, async () => { await control.press(); await browser.settle(); current = await cardsNow(list); }))) break;
        if (!(await take(current, { href: null }))) {
          // Nothing new, although the page offered more. The list may go on unseen, whatever became of the control.
          const after = await findControl(browser, map.more, list, saved.below);
          const blocked = browser.writesBlocked() > writes;
          saved.incomplete = blocked ? 'continues-with-a-blocked-request' : !after || after.disabled ? 'nothing-more-loaded' : 'stuck-control'; saved.next = list.url; break;
        }
      }
    }
    // Page numbers with no "next" the map names: the pages behind them were not read.
    if (!map.more && !saved.incomplete) {
      const pager = (await capture(browser, [list.key])).controls.filter((control) => control.pager && /^\p{Nd}+$/u.test(control.label));
      if (pager.length > 1) { saved.incomplete = 'page-numbers-not-followed'; saved.next = list.url; }
    }
    saved.done = true; await save();
  }
  return { lists: state.lists.map((list, at) => ({ ...lists[at], cards: list.cards, incomplete: list.incomplete, next: list.next })), version };
}

// Priced cards the discovery saw in lists the map leaves out, when no product read has that text; and list pages
// that were never opened when the map relies on category pages. Either way products may be missing.
function unread(discovery, map, lists, staged) {
  const names = new Set(staged.map((row) => row.name && fold(row.name)).filter(Boolean)); const chosen = new Set(lists.map((list) => list.group)); const gaps = [];
  // A highlight often shortens the name: "Wireless Mouse" for "Quiet Wireless USB Mouse".
  const wordsOf = (text) => fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean); const wordSets = [...names].map((name) => new Set(wordsOf(name)));
  const known = (text) => { if (names.has(fold(text))) return true; const words = wordsOf(text); return words.length > 1 && /\p{L}/u.test(text) && wordSets.some((set) => words.every((word) => set.has(word))); };
  for (const list of discovery.lists) {
    if (chosen.has(list.group)) continue;
    const other = list.cards.filter((card) => priced(card) && !rules.shortTexts(card).some((row) => known(row.text)) && ![...names].some((name) => name.length > 60 && fold(page.textOf(card)).includes(name)));
    if (other.length) gaps.push({ list: list.url, reason: 'other-priced-list-not-selected', continueAt: list.url, cards: other.length });
  }
  if (map.pages.every((row) => row.category)) for (const row of discovery.notOpened) if (row.reason !== 'PAGE_UNREADABLE' && LIST_PATH.test(new URL(row.url).pathname)) gaps.push({ list: row.url, reason: 'page-not-opened', continueAt: row.url });
  return gaps;
}

// Every candidate's product page, then the products. `details` is the shared page checkpoint.
async function finish({ browser, discovery, map, lists, details, limit = rules.PRODUCT_LIMIT }) {
  const context = contextOf(discovery); const { rows, places, known } = readLists(lists, map, context);
  const named = rows.filter((row) => row.name).length;
  if (named < Math.ceil(rows.length * NAMED_SHARE)) throw new MapError(`"name" finds a name on ${named} of ${rows.length} cards`);
  const staged = stage(rows, discovery.origin); const candidates = staged.slice(0, limit); const over = staged.slice(limit);
  const saved = new Map(discovery.details.map((row) => [row.url, row.main])); const contents = new Map();
  // The check saw no product page for these cards, so nothing has shown that their links may be left out.
  if (!map.detail) {
    const layoutOf = new Map(lists.map((list) => [list.url, list.layout])); const checked = new Set(discovery.details.map((row) => row.layout));
    const later = candidates.filter((candidate) => candidate.url && !candidate.skip && !TRANSACTIONAL.test(new URL(candidate.url).pathname) && !checked.has(layoutOf.get(candidate.page)));
    if (later.length) throw new MapError(`${later.length} products further down the list, such as "${short(later[0].name, 40)}", have a page of their own; write "detail" as an object, so those pages are read`);
  }
  let away = 0;
  for (const candidate of candidates) {
    if (!readsDetail(candidate, map)) continue;
    let content = (details.done.get(candidate.id) || {}).main || saved.get(candidate.url);
    if (content) { whole([content], candidate.url); away = 0; }
    else {
      if (TRANSACTIONAL.test(new URL(candidate.url).pathname) || !(await browser.allowed(candidate.url))) throw new RenderedReadError('ROBOTS_DISALLOWED', `the product page ${bare(candidate.url)} may not be read`);
      try { content = (await reading(browser, async () => { await browser.go(candidate.url); return capture(browser); })).main; } catch (error) {
        if (error.code !== 'PAGE_NOT_READ') throw error;
        // One is that product's own. Several in a row are the store sending visitors away, so nothing is left out unseen.
        if ((away += 1) === SAMPLES) throw allLeadAway(candidate.url);
        candidate.skip = 'page-leads-away'; continue;
      }
      away = 0; whole([content], candidate.url);
      await details.save(candidate.id, { main: content });
    }
    contents.set(candidate, content);
  }
  // Twice, as for the cards: a page read early is judged by every place this store shows stock. Everything
  // that needs a name is reported together, because only one correction is allowed.
  const problems = new Set(); let out = [];
  for (const last of [false, true]) {
    out = candidates.map((candidate) => {
      if (!contents.has(candidate)) return candidate;
      try { return applyDetail(candidate, contents.get(candidate), map, { ...context, known, places }); } catch (error) {
        if (!(error instanceof MapError)) throw error;
        if (last) error.problems.forEach((problem) => problems.add(problem));
        return candidate;
      }
    });
  }
  if (problems.size) throw new MapError([...problems].slice(0, 12));
  const products = out.filter((candidate) => !candidate.skip);
  const imagesHeld = products.filter((candidate) => candidate.imagesHeld).map((candidate) => ({ sourceId: candidate.id, name: candidate.name, url: candidate.url || candidate.page }));
  const skipped = [...out.filter((candidate) => candidate.skip), ...over.map((candidate) => ({ ...candidate, skip: 'over-limit' }))]
    .map(({ id, url, page: listed, name, skip, occurrences, choices }) => ({ sourceId: id, url: url || listed, ...(name ? { name } : {}), slug: slugFor({ id, url, name }), reason: skip, detail: SKIP[skip], ...(choices ? { choices } : {}), ...(occurrences ? { occurrences } : {}) }));
  const gaps = [...lists.filter((list) => list.incomplete).map((list) => ({ list: list.url, reason: list.incomplete, continueAt: list.next })), ...unread(discovery, map, lists, staged)];
  return { products, skipped, coverage: { complete: !gaps.length && !over.length, found: staged.length, limit, gaps, ...(imagesHeld.length ? { imagesHeld } : {}) } };
}

// Text with no Latin letter or digit gives no slug.
const slugOr = (value, other) => { try { return shape.slug(value) || other; } catch { return other; } };
const escapeHtml = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// The slug a product is written with, which is also how it is found again on Wix.
function slugFor(product) {
  const slug = product.url ? decodeURIComponent(new URL(product.url).pathname.split('/').filter(Boolean).pop() || '') : '';
  const byQuery = product.url && new URL(product.url).search;
  return slugOr(byQuery ? product.name || slug : slug, null) || slugOr(product.name, `product-${hash(product.id).slice(0, 8)}`);
}
function toRecord(product) {
  return {
    id: product.id, slug: slugFor(product), name: product.name, sourceUrl: product.url || product.page,
    ...(product.description ? { description: `<p>${escapeHtml(product.description)}</p>` } : {}),
    images: product.images.map((url) => ({ url })), tags: [], optionNames: [],
    variants: [{ choices: {}, price: shape.decimal(product.amount), ...(product.oldAmount ? { compareAtPrice: shape.decimal(product.oldAmount) } : {}), inStock: product.inStock }],
    categories: product.categories.map((name) => ({ id: `category:${fold(name)}`, name })),
  };
}

module.exports = { captureArgs, cardPrint, DISCOVERY_FILE, SKIP, slugFor, SAMPLE_TOKENS, openBrowser, discover, sample, validate, collect, finish, toRecord, slugOr, tokens, mapVersion, readVersion, listState, readLists, stage, applyDetail, contextOf, productLinks, readJson };
