'use strict';

// What a visitor sees on an open page, as plain data: the groups of sibling cards that each hold an image
// and text, and the page's own content. `capture` runs inside the page and must stay self-contained. The
// rest reads the saved data, so an answer can be checked again without opening the site.
//
// A node is { t: tag, c?: [classes], a?: {attributes}, s?: 1 struck through, x?: 1 disabled,
// a.label: the text of the label that belongs to a form control. v?: 1 visually hidden (a screen-reader label), y?: 1 a picture, or h?: 1 a link, left out because its address holds a key, k?: [child node | text] }.
// cut: 1 on the outermost node when the page held more than is read, so what it says is not the whole.

const GROUP_MIN = 3;
// Elements read of one card, and of one page.
const CARD_NODES = 1000;
const PAGE_NODES = 8000;

function capture({ groupMin, wanted, signs, cardNodes, pageNodes, option }) {
  const KEEP = ['id', 'role', 'type', 'name', 'value', 'title', 'aria-label', 'aria-disabled', 'aria-expanded', 'aria-haspopup', 'aria-pressed', 'aria-checked', 'rel', 'itemprop', 'data-testid', 'alt', 'placeholder', 'form'];
  // What a visitor reads as a control's name: its <label>, wherever that stands, or the text it points at.
  const labelOf = (el) => {
    if (!el.matches('select,input,textarea,button,[role]')) return '';
    const ids = String(el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)).filter(Boolean);
    const own = (at) => (at === el || at.nodeType === 8 ? '' : at.nodeType === 3 ? at.data : at.nodeType === 1 && !at.matches('select,input,textarea,script,style') ? [...at.childNodes].map(own).join(' ') : '');
    return [...ids, ...(el.labels || [])].filter((at) => at !== el).map(own).join(' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  };
  const DROP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'PATH']);
  const web = (value) => { try { const url = new URL(value, location.href); return /^https?:$/.test(url.protocol) ? url.href : null; } catch { return null; } };
  const picture = (el) => {
    if (el.tagName === 'IMG') return web(el.getAttribute('src') || el.getAttribute('data-src') || String(el.getAttribute('srcset') || '').trim().split(/\s+/)[0] || '');
    const found = /url\(["']?([^"')]+)["']?\)/.exec(el.style && el.style.backgroundImage || '');
    return found ? web(found[1]) : null;
  };
  const shown = (el, style) => style.display !== 'none' && style.visibility !== 'hidden';
  function tree(el, budget) {
    if (DROP.has(el.tagName.toUpperCase()) || budget.cut) return null;
    const style = getComputedStyle(el);
    if (!shown(el, style)) return null;
    if (budget.left <= 0) { budget.cut = true; return null; }
    budget.left -= 1;
    const node = { t: el.tagName.toLowerCase() };
    if (node.t === 'svg') {
      // A drawing is not read, but the name it gives a screen reader is: "Sold out".
      const title = [...el.children].find((kid) => kid.tagName.toLowerCase() === 'title');
      const said = el.getAttribute('aria-hidden') === 'true' ? '' : (el.getAttribute('aria-label') || labelOf(el) || (title && title.textContent) || '').replace(/\s+/g, ' ').trim().slice(0, 300);
      return said ? { ...node, a: { 'aria-label': said } } : node;
    }
    const classes = [...el.classList]; if (classes.length) node.c = classes;
    const a = {};
    for (const key of KEEP) { const value = el.getAttribute(key); if (value !== null && value !== '') a[key] = String(value).slice(0, 300); }
    if (el.tagName === 'A' && el.getAttribute('href')) { const href = web(el.getAttribute('href')); if (href) a.href = href; }
    const src = picture(el); if (src) a.src = src;
    const label = labelOf(el); if (label) a.label = label;
    if (el.required || el.getAttribute('aria-required') === 'true') a.required = '1';
    if (Object.keys(a).length) node.a = a;
    if (/line-through/.test(style.textDecorationLine || style.textDecoration)) node.s = 1;
    if (el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true') node.x = 1;
    const box = el.getBoundingClientRect();
    if (el.classList.contains('sr-only') || (style.position === 'absolute' && box.width <= 1 && box.height <= 1 && style.overflow === 'hidden')) node.v = 1;
    const kids = [];
    for (const child of el.childNodes) {
      if (child.nodeType === 3) { const text = child.data.replace(/[ \t\r\n]+/g, ' '); if (text.trim()) kids.push(text); }
      else if (child.nodeType === 1) { const kid = tree(child, budget); if (kid) kids.push(kid); }
    }
    if (kids.length) node.k = kids;
    return node;
  }
  const frame = (el) => Boolean(el.closest('header,footer,nav,[role=dialog],[role=banner],[role=contentinfo]'));
  const name = (el) => [el.tagName.toLowerCase(), ...el.classList].join('.');
  const holds = (el) => (picture(el) || el.querySelector('img,[style*="background-image"]')) && (el.innerText || '').trim();
  const isCard = (el) => holds(el) && !['HEADER', 'FOOTER', 'NAV', 'MAIN', 'ASIDE'].includes(el.tagName);
  // Picture buttons with a short name and no price are the choices of one product ("Red", "Blue"), not a list.
  const control = (el) => el.matches('button,label,[role=button],[role=radio],[role=option]');
  // A sign, or a number beside a currency code or a sign written in letters (`signs`, the ones the price rules
  // read). "10 cm" is no price, and one letter after a number ("10 L") is a size.
  const either = (list) => list.map((text) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|');
  const names = [...Intl.supportedValuesOf('currency'), ...signs, 'Kr', 'Lei', 'лв', 'руб', 'дин', 'грн'].sort((a, b) => b.length - a.length);
  const money = new RegExp(`\\p{Sc}|\\p{Nd}[\\s,.:-]*(?:${either(names.filter((text) => text.length > 1))})(?!\\p{L})|(?<!\\p{L})(?:${either(names)})[\\s.]*\\p{Nd}`, 'u');
  const isChoice = (el) => (control(el) || (el.children.length === 1 && control(el.children[0]))) && (el.innerText || '').trim().length <= 40 && !money.test(el.innerText);
  // Swatches in wrappers of their own, under the name of an option: "Color" above a button and "Red", three times.
  const [names1, names2, notNames, pick] = option.map((source) => new RegExp(source, 'i'));
  const isOption = (text) => { const said = String(text || '').replace(/\s+/g, ' ').trim().replace(/\s*[:*]+$/, ''); return said.length > 0 && said.length <= 40 && (names1.test(said) || (names2.test(said) && !notNames.test(said))); };
  const swatch = (el) => Boolean(el.querySelector('button,[role=button],[role=radio],[role=option],input[type=radio],input[type=checkbox]')) && !el.matches('a[href]') && !el.querySelector('a[href]') && (el.innerText || '').trim().length <= 40 && !money.test(el.innerText);
  // Words above it can also head a list of products ("Styles"), so there each button has to say no more than its
  // swatch does, or "Select": a name with a button of its own, "Cup" and "Ask for a quote", is a product.
  const flat = (text) => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const buttonSays = (el) => { const at = el.querySelector('button,[role=button]'); return at ? flat(at.innerText || at.getAttribute('aria-label') || at.getAttribute('title')) : ''; };
  const plainSwatch = (el) => { const said = buttonSays(el); return !said || pick.test(said) || said === flat(el.innerText) || !flat(el.innerText); };
  // The same words on every button ("Shop now") make them products, whatever the group is called, unless they pick one.
  const sameAction = (cards) => cards.length > 1 && buttonSays(cards[0]) !== '' && !pick.test(buttonSays(cards[0])) && cards.every((el) => buttonSays(el) === buttonSays(cards[0]));
  const ofOption = (parent, cards) => {
    const set = parent.closest('[role=group],[role=radiogroup],[role=listbox],fieldset'); const legend = set && set.querySelector(':scope > legend');
    const near = [parent, parent.parentElement].map((el) => el && el.previousElementSibling); const first = parent.firstElementChild;
    return [parent.getAttribute('aria-label'), set && (set.getAttribute('aria-label') || labelOf(set)), legend && legend.innerText].some(isOption)
      || (cards.every(plainSwatch) && [...near.map((el) => el && el.innerText), first && !holds(first) && first.innerText].some(isOption));
  };
  // A list is known again by its own element and by which one of those it is on the page.
  const seen = new Map(); const found = [];
  for (const parent of document.querySelectorAll('body, body *')) {
    if (parent.children.length < 1 || frame(parent)) continue;
    const id = name(parent); const cards = [...parent.children].filter(isCard);
    if (!cards.length || cards.every(isChoice) || (cards.every(swatch) && !sameAction(cards) && ofOption(parent, cards))) continue;
    const tag = cards[0].tagName; const same = cards.filter((card) => card.tagName === tag);
    if (same.length < groupMin && !wanted.some((key) => key.startsWith(`${id}|${tag.toLowerCase()}|`))) continue;
    const key0 = `${id}|${tag.toLowerCase()}`; const index = seen.get(key0) || 0; seen.set(key0, index + 1);
    const key = `${key0}|${index}`;
    if (same.length < groupMin && !wanted.includes(key)) continue;
    found.push({ key, parent, cards: same });
  }
  // The innermost list: one whose cards hold another list is a page section, not a list of products.
  const groups = found.filter((group) => !found.some((other) => other !== group && other.cards.length >= groupMin && group.cards.some((card) => card.contains(other.parent))));
  const inCards = new Set(groups.filter((group) => group.cards.length >= groupMin).flatMap((group) => group.cards));
  // Next and load-more controls, and numbered page links, wherever they are on the page.
  // Each belongs to the list it stands with: the one that shares its closest container, and of several in the
  // same container the last one before it.
  const depth = (el) => { let count = 0; for (let at = el; at; at = at.parentElement) count += 1; return count; };
  const owner = (el) => {
    let best = null;
    for (const { key, parent } of groups) {
      let at = el; while (at && !at.contains(parent)) at = at.parentElement;
      const row = { key, depth: at ? depth(at) : 0, before: Boolean(parent.compareDocumentPosition(el) & 4) };
      if (!best || row.depth > best.depth || (row.depth === best.depth && row.before)) best = row;
    }
    return best || { key: null, before: false };
  };
  const controls = [];
  for (const [index, el] of [...document.querySelectorAll('a[href],button,[role=button]')].entries()) {
    if (!shown(el, getComputedStyle(el)) || !el.getClientRects().length || el.closest('form') || [...inCards].some((card) => card.contains(el))) continue;
    const label = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
    if (!label || label.length > 40) continue;
    const pager = Boolean(el.closest('[aria-label*="pagination" i],[class*="pagination" i],[class*="pager" i]'));
    const own = owner(el);
    controls.push({ tag: el.tagName.toLowerCase(), label, rel: el.getAttribute('rel') || '', href: el.tagName === 'A' ? web(el.getAttribute('href')) : null, disabled: Boolean(el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true'), pager, index, list: own.key, after: own.before });
  }
  const main = document.querySelector('main,[role=main]') || document.body;
  // Page content without the site's own frame and without lists of other products.
  function content() {
    // A header or footer inside the product's own section is part of the product; a menu or a trail of links in it is not.
    const ofSite = (el) => !el.matches('header,footer') || el.matches('[role]') || !el.parentElement.closest('article,section,main,[role=main]');
    const skip = new Set([...[...document.querySelectorAll('header,footer,[role=dialog],[role=banner],[role=contentinfo]')].filter(ofSite), ...document.querySelectorAll(':is(header,footer) :is(nav,[role=navigation])'), ...groups.filter((group) => group.cards.length >= 2).map((group) => group.parent)]);
    const budget = { left: pageNodes, cut: false };
    const walk = (el) => {
      if (skip.has(el)) return null;
      if (![...skip].some((other) => el.contains(other))) return tree(el, budget);
      const node = tree(el.cloneNode(false), { left: 1 }) || { t: el.tagName.toLowerCase(), ...(el.classList.length ? { c: [...el.classList] } : {}) };
      const kids = [];
      for (const child of el.childNodes) {
        if (child.nodeType === 3 && child.data.trim()) kids.push(child.data.replace(/\s+/g, ' '));
        else if (child.nodeType === 1 && !DROP.has(child.tagName.toUpperCase()) && shown(child, getComputedStyle(child))) { const kid = walk(child); if (kid) kids.push(kid); }
      }
      return { ...node, ...(kids.length ? { k: kids } : {}) };
    };
    const read = walk(main);
    return read && budget.cut ? { ...read, cut: 1 } : read;
  }
  const cardOf = (card) => { const budget = { left: cardNodes, cut: false }; const read = tree(card, budget); return read && budget.cut ? { ...read, cut: 1 } : read; };
  const text = (document.body.innerText || '').replace(/\s+/g, ' ').trim();
  return {
    url: location.href, title: document.title, lang: document.documentElement.lang || null,
    alternates: [...document.querySelectorAll('link[rel=alternate][hreflang]')].map((el) => el.getAttribute('hreflang')).slice(0, 20),
    text: text.slice(0, 40000),
    links: [...document.querySelectorAll('a[href]')].map((el) => ({ url: web(el.getAttribute('href')), text: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 60), menu: frame(el), card: [...inCards].some((card) => card.contains(el)) })).filter((row) => row.url).slice(0, 1500),
    groups: groups.map(({ key, cards }) => ({ key, cards: cards.map(cardOf).filter(Boolean) })),
    controls: controls.slice(0, 200),
    main: content(),
  };
}

// --- reading the saved nodes ----------------------------------------------------------------------
const squash = (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
const kidsOf = (node) => (node.k || []).filter((kid) => typeof kid === 'object');
function* walk(node, parents = []) {
  yield { node, parents };
  for (const kid of kidsOf(node)) yield* walk(kid, [...parents, node]);
}
// The text a visitor reads in a node. `struck: false` leaves out what is struck through.
function textOf(node, { struck = true, hidden = false } = {}) {
  if ((!struck && node.s) || (!hidden && node.v)) return '';
  return squash((node.k || []).map((kid) => (typeof kid === 'string' ? kid : textOf(kid, { struck, hidden }))).join(' '));
}
const isStruck = (entry) => Boolean(entry.node.s || entry.parents.some((parent) => parent.s) || (kidsOf(entry.node).length && textOf(entry.node) && !textOf(entry.node, { struck: false })));

// A small CSS subset: `tag.class[attr="value"]:nth-of-type(2)`, joined by ` ` or ` > `, from the card down.
const escapeClass = (value) => value.replace(/[^A-Za-z0-9_-]/g, (char) => `\\${char}`).replace(/^\d/, (digit) => `\\3${digit} `);
function parseSelector(selector) {
  const source = String(selector || '').trim(); let at = 0; const steps = []; let direct = false;
  const fail = () => { throw new Error(`the selector ${JSON.stringify(selector)} is not one this reader understands; copy one from the sample`); };
  const ident = () => {
    let out = '';
    while (at < source.length) {
      if (source[at] === '\\') {
        const hex = /^\\3(\d) /.exec(source.slice(at));
        if (hex) { out += hex[1]; at += hex[0].length; } else { out += source[at + 1] || fail(); at += 2; }
      } else if (/[\w-]|[^\x00-\x7f]/.test(source[at])) { out += source[at]; at += 1; } else break;
    }
    return out || fail();
  };
  while (at < source.length) {
    const step = { direct, tag: null, classes: [], attrs: [], nth: null }; const from = at;
    if (/[A-Za-z*]/.test(source[at])) { step.tag = source[at] === '*' ? (at += 1, null) : ident().toLowerCase(); }
    for (;;) {
      if (source[at] === '.') { at += 1; step.classes.push(ident()); continue; }
      const attr = /^\[([\w-]+)(?:="((?:[^"\\]|\\.)*)")?\]/.exec(source.slice(at));
      if (attr) { step.attrs.push([attr[1], attr[2] === undefined ? null : attr[2].replace(/\\(.)/g, '$1')]); at += attr[0].length; continue; }
      const nth = /^:nth-of-type\((\d+)\)/.exec(source.slice(at));
      if (nth) { step.nth = Number(nth[1]); at += nth[0].length; continue; }
      break;
    }
    if (at === from) fail();
    steps.push(step);
    const join = /^\s*(>?)\s*/.exec(source.slice(at)); direct = join[1] === '>'; at += join[0].length;
    if (!join[0] && at < source.length) fail();
  }
  if (!steps.length || direct) fail();
  return steps;
}
function matches(step, node, parent) {
  if (step.tag && step.tag !== node.t) return false;
  if (step.classes.some((name) => !(node.c || []).includes(name))) return false;
  if (step.attrs.some(([key, value]) => { const own = (node.a || {})[key]; return own === undefined || (value !== null && own !== value); })) return false;
  return step.nth === null || (parent && kidsOf(parent).filter((kid) => kid.t === node.t).indexOf(node) + 1 === step.nth);
}
// Every node under `root` the selector names, as { node, parents }. `:self` is the root itself.
function select(root, selector) {
  if (selector === ':self') return [{ node: root, parents: [] }];
  const steps = parseSelector(selector); const out = [];
  for (const entry of walk(root)) {
    if (entry.node === root) continue;
    const line = [...entry.parents, entry.node];
    const fits = (index, at) => {
      if (at < 1 || !matches(steps[index], line[at], line[at - 1])) return false;
      if (index === 0) return !steps[0].direct || at === 1;
      if (steps[index].direct) return fits(index - 1, at - 1);
      for (let above = at - 1; above >= 1; above -= 1) if (fits(index - 1, above)) return true;
      return false;
    };
    if (fits(steps.length - 1, line.length - 1)) out.push(entry);
  }
  return out;
}
// The shortest selector that names this node and nothing else in its own root and at most one node in every
// other root, preferring one more roots answer. A struck-through text and a plain one are told apart by the
// strike itself, so they never compete here. An ordinal is the last resort.
function suggest(roots, root, entry) {
  const line = [...entry.parents.slice(1), entry.node]; const own = line[line.length - 1];
  const struck = isStruck(entry); const alike = (base, selector) => select(base, selector).filter((hit) => isStruck(hit) === struck);
  const plain = (node) => [node.t, ...(node.c || []).map((name) => `${node.t}.${escapeClass(name)}`)];
  const above = line[line.length - 2];
  const candidates = [...plain(own)];
  if (own.a && own.a['data-testid']) candidates.unshift(`[data-testid="${own.a['data-testid'].replace(/["\\]/g, '\\$&')}"]`);
  if (above) for (const up of plain(above)) candidates.push(...plain(own).map((name) => `${up} > ${name}`));
  candidates.push(line.map((node) => node.t).join(' > '));
  candidates.push(line.map((node, index) => { const parent = index ? line[index - 1] : root; return `${node.t}:nth-of-type(${kidsOf(parent).filter((kid) => kid.t === node.t).indexOf(node) + 1})`; }).join(' > '));
  let best = null;
  for (const candidate of [...new Set(candidates)]) {
    const mine = alike(root, candidate);
    if (mine.length !== 1 || mine[0].node !== own) continue;
    let answers = 0; let clean = true;
    for (const other of roots) { const hits = alike(other, candidate).length; if (hits > 1) { clean = false; break; } answers += hits; }
    if (!clean) continue;
    if (!best || answers > best.answers) best = { candidate, answers };
    if (best.answers === roots.length) break;
  }
  return best ? best.candidate : candidates[candidates.length - 1];
}

module.exports = { GROUP_MIN, CARD_NODES, PAGE_NODES, capture, squash, walk, kidsOf, textOf, isStruck, parseSelector, select, suggest };
