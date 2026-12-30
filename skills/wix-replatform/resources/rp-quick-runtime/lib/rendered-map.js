'use strict';

// The rules that turn a rendered card and its product page into a product, given the field map an agent
// wrote: which text is the name, the price and so on. The map names places and labels, never values, so
// nothing here can invent a product or a price. Pure: no browser, no network, no clock.
//
// Two kinds of answer, kept apart on purpose:
//   skip   this product cannot be imported (no price, options to choose); it is listed for the merchant
//   MapError  the map or the evidence does not hold up; the whole run stops before anything is written
const page = require('./rendered-page.js');
const shape = require('./source-shape.js');

const { squash, textOf, isStruck, select } = page;
const MAP_FILE = 'quick-mode/field-map.json';
const PRODUCT_LIMIT = 500;

class MapError extends Error {
  constructor(problems, fields = {}) { super([].concat(problems).join('; ')); this.name = 'MapError'; this.code = 'FIELD_MAP_REJECTED'; this.problems = [].concat(problems); Object.assign(this, fields); }
}
const fold = (value) => squash(value).normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").replace(/^[\s\p{P}\p{S}]+|[\s!.…:\p{S}]+$/gu, '');
// Labels that differ only in their numbers ("17% off", "8% off") are one label.
// One spelling of a text: every kind of space and letter form alike, and nothing invisible.
const clean = (value) => squash(String(value == null ? '' : value).normalize('NFKC').replace(/\p{Cf}/gu, ''));
const labelKey = (value) => fold(clean(value)).replace(/\p{Nd}+(?:[.,]\p{Nd}+)*/gu, '#');

// --- currency and price -----------------------------------------------------------------------------
const SIGNS = [
  ['US$', ['USD']], ['CA$', ['CAD']], ['C$', ['CAD', 'NIO']], ['A$', ['AUD']], ['AU$', ['AUD']], ['NZ$', ['NZD']], ['HK$', ['HKD']], ['S$', ['SGD']], ['NT$', ['TWD']], ['MX$', ['MXN']], ['R$', ['BRL']], ['RD$', ['DOP']], ['B/.', ['PAB']], ['S/', ['PEN']],
  ['$', ['USD', 'CAD', 'AUD', 'NZD', 'MXN', 'ARS', 'CLP', 'COP', 'HKD', 'SGD', 'TWD', 'UYU', 'DOP', 'NAD', 'JMD', 'BBD', 'TTD', 'BZD', 'FJD', 'XCD', 'BSD', 'BMD', 'GYD', 'LRD']],
  ['€', ['EUR']], ['£', ['GBP', 'EGP', 'GIP', 'FKP']], ['₪', ['ILS']], ['₹', ['INR']], ['৳', ['BDT']], ['₦', ['NGN']], ['₱', ['PHP']], ['₩', ['KRW']], ['₫', ['VND']], ['₴', ['UAH']], ['₺', ['TRY']], ['₽', ['RUB']], ['฿', ['THB']], ['₡', ['CRC']], ['₲', ['PYG']], ['₸', ['KZT']], ['₵', ['GHS']], ['₾', ['GEL']],
  ['¥', ['JPY', 'CNY']], ['zł', ['PLN']], ['Kč', ['CZK']], ['Ft', ['HUF']], ['lei', ['RON', 'MDL']], ['kr', ['SEK', 'NOK', 'DKK', 'ISK']], ['DH', ['MAD', 'AED']], ['Dhs', ['AED', 'MAD']], ['د.إ', ['AED']], ['د.م', ['MAD']], ['ر.س', ['SAR']], ['SR', ['SAR']], ['Rs', ['INR', 'PKR', 'LKR', 'NPR', 'MUR']], ['Rp', ['IDR']], ['RM', ['MYR']], ['KSh', ['KES']], ['R', ['ZAR']], ['CHF', ['CHF']], ['Fr', ['CHF', 'XAF', 'XOF']], ['FCFA', ['XOF', 'XAF']], ['CFA', ['XOF', 'XAF']], ['Q', ['GTQ']], ['L', ['HNL']],
].sort((a, b) => b[0].length - a[0].length);
const CODES = new Set(Intl.supportedValuesOf('currency'));
const digitsOf = (code) => new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits;
// Any script's digits as 0-9; Arabic decimal and grouping marks as `.` and `,`; every space alike.
const plainDigits = (value) => String(value).normalize('NFKC').replace(/\p{Nd}/gu, (char) => {
  if (/[0-9]/.test(char)) return char;
  let zero = char.codePointAt(0); while (/\p{Nd}/u.test(String.fromCodePoint(zero - 1)) && char.codePointAt(0) - zero < 9) zero -= 1;
  return String(char.codePointAt(0) - zero);
}).replace(/٫/g, '.').replace(/٬/g, ',').replace(/[\u00a0\u2000-\u200b\u202f\u2009]/g, ' ');
const NUMBER = /\d+(?:[.,' ]\d+)*/g;
const RANGE = /(?:^|[^\p{L}])(?:from|starting|starts at|as low as|up to|desde|hasta|a partir|à partir|dès|ab|von|bis|da|vanaf|od|החל)(?:$|[^\p{L}])/iu;
const FREE = /^(?:free|gratis|gratuit|gratuito|kostenlos|חינם|مجاني)$/i;

// The currency a text states: { codes } it could be, or null when it states none.
function currencyIn(text) {
  const code = (String(text).match(/(?:^|[^A-Za-z])([A-Z]{3})(?=$|[^A-Za-z])/) || [])[1];
  if (code && CODES.has(code)) return { codes: [code], sign: code };
  for (const [sign, codes] of SIGNS) {
    const letters = /[\p{L}]/u.test(sign);
    const escaped = sign.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    if (new RegExp(letters ? `(?:^|[^\\p{L}])${escaped}(?=$|[^\\p{L}])` : escaped, letters ? 'iu' : 'u').test(text)) return { codes, sign };
  }
  return null;
}
// One price text, read as written: { kind: 'none' | 'free' | 'range' | 'amount' | 'unclear', raw?, currency? }.
function readPrice(value) {
  // ".99" is 0.99, never 99. A dot after a letter belongs to an abbreviation ("Rs.500").
  const text = squash(plainDigits(value)).replace(/(^|[^\p{L}\p{N}/.,])([.,])(?=\d)/gu, (all, before, mark) => `${before}0${mark}`)
    .replace(/(?<!\p{L})([A-Z]{3})([.,])(?=\d)/gu, (all, code, mark) => (CODES.has(code) ? `${code} 0${mark}` : all));
  if (!text) return { kind: 'none' };
  if (FREE.test(text)) return { kind: 'free' };
  const numbers = text.match(NUMBER) || [];
  let currency = currencyIn(text);
  // A sign and a code have to agree: "$10 CAD" does, "€10 USD" does not.
  const said = [...text.matchAll(/(?<![A-Za-z])[A-Z]{3}(?![A-Za-z])/g)].filter(([code]) => CODES.has(code)).map(([code]) => [code]); let rest = text;
  for (const [sign, codes] of SIGNS) if (/[^\p{L}./]/u.test(sign) && rest.includes(sign)) { said.push(codes); rest = rest.split(sign).join(' '); }
  // A sign written in letters counts beside the amount or another code: "100 kr EUR". One letter alone may be a size.
  for (const [sign, codes] of SIGNS) if (!/[^\p{L}./]/u.test(sign) && !CODES.has(sign)) {
    const it = sign.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'); const by = sign.length > 1 ? '(?:\\d|(?<![A-Za-z])[A-Z]{3})' : '\\d';
    if (new RegExp(`${by}\\s*${it}(?!\\p{L})|(?<!\\p{L})${it}[.\\s]*${by}`, 'u').test(text)) { said.push(codes); break; }
  }
  if (currency && said.length) currency = { ...currency, codes: said.reduce((left, codes) => left.filter((code) => codes.includes(code)), currency.codes) };
  if (!numbers.length) return { kind: 'none' };
  if (currency && !currency.codes.length) return { kind: 'unclear', why: 'it names two currencies' };
  // "Rs.500" is an abbreviation. After any other word the mark may be a decimal point.
  if (/(?<![A-Za-z])(?!(?:rs|kr|dhs?|sr|fr|rp|rm|ksh)[.,])[A-Za-z]+[.,]\d/i.test(text)) return { kind: 'unclear', why: 'a mark with no digit before it' };
  if (/\d\s*%/.test(text) && numbers.length === 1) return { kind: 'unclear', why: 'a percentage, not a price' };
  if (RANGE.test(text) || (numbers.length === 2 && /\d\s*(?:[-–—~]|to|a|à|bis)\s*[^\d]{0,6}\d/i.test(text))) return { kind: 'range', currency };
  if (numbers.length > 1) return { kind: 'unclear', why: 'more than one amount' };
  if (/[-−]\s*[^\d\s]{0,4}\s*\d/.test(text)) return { kind: 'unclear', why: 'a negative amount' };
  // "Size 40" is a number, not a price.
  if (!currency && /\p{L}/u.test(text)) return { kind: 'unclear', why: 'a number beside words, with no currency' };
  return { kind: 'amount', raw: numbers[0], currency };
}

// How the store writes numbers: which mark is the decimal point and which groups thousands. Proven by an
// amount that can be read only one way ("12.50", "1,234.50"), or by the page's stated language and the
// currency's own decimals. Never assumed.
function numberStyle(raws, { currency, locale }) {
  const digits = digitsOf(currency); const decimals = new Set(); const groups = new Set();
  for (const raw of raws) {
    const marks = [...raw.matchAll(/[.,' ]/g)].map((match) => match[0]);
    if (!marks.length) continue;
    const last = marks[marks.length - 1]; const tail = raw.length - raw.lastIndexOf(last) - 1;
    if (new Set(marks).size > 1) { decimals.add(last); marks.slice(0, -1).forEach((mark) => groups.add(mark)); }
    else if (marks.length > 1 || last === "'" || last === ' ') groups.add(last);
    else if (tail !== 3) decimals.add(last);
    else if (digits === 0) groups.add(last);
  }
  let decimal = [...decimals][0] || null;
  if (decimals.size > 1 || (decimal && groups.has(decimal))) throw new MapError('the prices use the same mark both as a decimal point and to group thousands');
  if (!decimal && locale) {
    try {
      const parts = new Intl.NumberFormat(locale, { minimumFractionDigits: 2 }).formatToParts(12345.5);
      const stated = parts.find((part) => part.type === 'decimal');
      const mark = stated ? plainDigits(stated.value) : null;
      if (['.', ','].includes(mark) && !groups.has(mark)) decimal = mark;
    } catch { /* an unknown language proves nothing */ }
  }
  return { digits, decimal, groups };
}
// The exact amount as a decimal string, or a MapError. Nothing is rounded.
function amountOf(raw, style) {
  const bad = (why) => { throw new MapError(`the price "${raw}" cannot be read safely: ${why}`); };
  const marks = [...raw.matchAll(/[.,' ]/g)].map((match) => match[0]);
  if (!marks.length) return raw.replace(/^0+(?=\d)/, '');
  const last = marks[marks.length - 1];
  const isDecimal = style.decimal === last && marks.filter((mark) => mark === last).length === 1;
  if (!style.decimal && !style.groups.has(last)) bad('nothing on the site shows whether its mark is a decimal point or groups thousands');
  const at = isDecimal ? raw.lastIndexOf(last) : raw.length;
  const whole = raw.slice(0, at); const part = isDecimal ? raw.slice(at + 1) : '';
  if (/[.,' ]/.test(whole)) {
    const used = new Set(whole.match(/[.,' ]/g));
    if (used.size > 1 || used.has(style.decimal)) bad('its thousands are marked in two ways');
    // Groups of three, or the Indian style: two digits, then a last group of three.
    if (!/^\d{1,3}(?:[.,' ]\d{3})+$/.test(whole) && !/^\d{1,2}(?:,\d{2})+,\d{3}$/.test(whole)) bad('its thousands are not grouped correctly');
  }
  if (part.length > style.digits) bad(`it has more decimals than the currency allows`);
  return `${whole.replace(/[.,' ]/g, '').replace(/^0+(?=\d)/, '')}${part ? `.${part}` : ''}`;
}

// --- availability -----------------------------------------------------------------------------------
const UNAVAILABLE = ['sold out', 'soldout', 'out of stock', 'coming soon', 'unavailable', 'currently unavailable', 'not available', 'temporarily unavailable', 'no longer available', 'back soon', 'agotado', 'sin stock', 'sin existencias', 'próximamente', 'proximamente', 'no disponible', 'esgotado', 'em breve', 'indisponível', 'épuisé', 'en rupture de stock', 'rupture de stock', 'indisponible', 'bientôt disponible', 'bientôt', 'ausverkauft', 'nicht verfügbar', 'demnächst', 'esaurito', 'non disponibile', 'prossimamente', 'uitverkocht', 'binnenkort', 'slutsåld', 'udsolgt', 'wyprzedane', 'tükendi', 'yakında', 'нет в наличии', 'распродано', 'אזל', 'אזל מהמלאי', 'אזל המלאי', 'בקרוב', 'نفد', 'نفدت الكمية', 'غير متوفر', 'قريبا', 'قريباً', 'স্টক শেষ', 'শীঘ্রই আসছে'].map(fold);
// A number here stands for any number.
const AVAILABLE = ['in stock', 'available', 'available now', 'ready to ship', 'low stock', 'only 5 left', '5 in stock', '5 left', '5 remaining', 'only 5 remaining', '5 available', 'en stock', 'disponible', 'disponibles', 'em estoque', 'disponível', 'auf lager', 'verfügbar', 'disponibile', 'op voorraad', 'в наличии', 'במלאי', 'متوفر', 'স্টকে আছে'];
// Common badges that say nothing about stock.
const NEUTRAL = ['availability', 'new', 'new arrival', 'sale', 'on sale', 'bestseller', 'best seller', 'featured', 'popular', 'limited edition', 'handmade', 'hot', 'nuevo', 'oferta', 'destacado', 'nouveau', 'promo', 'soldes', 'neu', 'novo', 'nuovo', 'חדש', 'מבצע', 'جديد'].map(fold);
const STOCKISH = /(?:\bstock\b|\bsold\b|availab|\bsoon\b|restock|waitlist|wait list|back ?order|pre-?order|notify me|out of season|\bremaining\b|\d\s+left\b|agotad|disponib|existencias|esgotad|estoque|épuis|rupture|bientôt|ausverkauft|lager|esaurit|voorraad|наличии|מלאי|אזל|متوفر|স্টক)/i;
const STATUS_PLACE = /(?:^|[-_])(?:stock|availability|sold-?out|status|badge|ribbon)(?:$|[-_])/i;
const DISCOUNT = /\p{Nd}\s?[%٪]/u;
// A place that shows a status by its markup: named so, or the pill these apps draw for a badge.
const isStatusPlace = (node) => [...(node.c || []), node.a && node.a['data-testid'], node.a && node.a.id].filter(Boolean).some((name) => STATUS_PLACE.test(name))
  || ((node.c || []).includes('rounded-full') && (node.c || []).includes('inline-flex'));
const BUY = /(?:add to (?:cart|bag|basket)|buy(?: it)? now|\bbuy\b|order now|purchase|añadir al carrito|agregar .*carrito|comprar|adicionar ao carrinho|ajouter au panier|acheter|commander|in den warenkorb|kaufen|aggiungi al carrello|acquista|in winkelwagen|в корзину|купить|הוסף לסל|הוסף לעגלה|הוספה לסל|קנה עכשיו|أضف إلى السلة|কার্টে যোগ|কিনুন)/i;
const controlText = (node) => squash(textOf(node, { hidden: true }) || (node.a && (node.a['aria-label'] || node.a.title || node.a.value)) || '');
const isButton = (node) => node.t === 'button' || (node.a && node.a.role === 'button') || (node.t === 'input' && /^(submit|button)$/.test((node.a || {}).type || ''));

const listOf = (value) => (Array.isArray(value) ? value : []);
function labelRules(map) {
  const known = new Map();
  const put = (labels, state) => labels.forEach((label) => known.set(labelKey(label), state));
  put(NEUTRAL, 'none'); put(AVAILABLE, true);
  put(listOf(map.notStock), 'none'); put(listOf(map.available), true); put(listOf(map.unavailable), false);
  put(UNAVAILABLE, false); // last: no map can turn a plain "Sold out" into something else
  return known;
}
// "Only 0 left" has the words of a stock count and says the opposite. No label can turn a zero into stock.
const COUNTS = new Set(AVAILABLE.map(labelKey).filter((key) => key.includes('#')));
const isZero = (text) => { const numbers = plainDigits(text).match(/\d+(?:[.,]\d+)*/g) || []; return numbers.length > 0 && numbers.every((number) => /^[0.,]+$/.test(number)); };
function stateOf(known, text) {
  const key = labelKey(text); const value = known.get(key);
  return isZero(text) && (value === true || COUNTS.has(key)) ? false : value;
}
// "Add to cart — 0 in stock": what stands beside the purchase words is read on its own, and no label for the
// whole can turn it round. False when a part of it says the product cannot be bought.
const partsOf = (text) => clean(text).replace(BUY, '|').split(/\s*[|–—:.,;!?()]\s*|\s+-\s+/).filter(Boolean);
const PLAIN = new Set(UNAVAILABLE.map(labelKey));
const saysNo = (text) => partsOf(text).some((part) => PLAIN.has(labelKey(part)) || (isZero(part) && (COUNTS.has(labelKey(part)) || STOCKISH.test(part))));
// The short texts of a card or page, each with its place. Places are how an unfamiliar status is recognised:
// a new text where this store shows stock is a stock status until someone says otherwise.
function shortTexts(root, limit = 60) {
  const out = [];
  for (const { node, parents } of page.walk(root)) {
    const own = squash((node.k || []).filter((kid) => typeof kid === 'string').join(' '));
    const label = node.a && !['img', 'input'].includes(node.t) ? squash(node.a['aria-label']) : '';
    for (const text of new Set([own, label])) if (text && text.length <= limit) out.push({ text, node, parents, place: [...parents.slice(-1), node].map((at) => [at.t, ...(at.c || []).filter((name) => !/[:[\]/]/.test(name))].join('.')).join('>') });
  }
  return out;
}
// A sold-out phrase anywhere in a text, as whole words: "Sold out until our next delivery".
const SOLD_OUT = new RegExp(`(?<![\\p{L}\\p{N}])(?:${UNAVAILABLE.map((text) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, 'iu');
// "Not <b>available</b>": the word that turns a status round can stand outside the element that holds it.
// Returns the element that holds it all and its text, or null when nothing before it says no.
const NEGATION = /(?:^|\s)(?:not|no|never|isn['’]t|aren['’]t|non|nicht|kein[es]?|pas|não|nao|niet|geen|не|нет|לא|אין|غير|ليس|لا)(?:\s+\S+)?$/iu;
function turnedRound(text, parents) {
  for (const parent of parents.slice(-3).reverse()) {
    const whole = textOf(parent); if (whole.length > text.length + 40) return null;
    const at = whole.toLowerCase().indexOf(text.toLowerCase());
    if (at > 0 && NEGATION.test(whole.slice(0, at).trim())) return { parent, whole };
  }
  return null;
}
// { state: true | false | null, unresolved: [text] } for one card or product page.
// `places` is this store's stock places (filled from known labels). `name` is the product's name, `named` and
// `prose` the nodes mapped as its name and as description or category, `texts` the same texts elsewhere. A
// plain "sold out" counts wherever it stands, except as the name itself.
function availability(root, { known, places, name = null, named = new Set(), prose = new Set(), texts = new Set() }) {
  let state = null; const unresolved = [];
  const say = (value) => { if (value === false) state = false; else if (value === true && state === null) state = true; };
  const read = shortTexts(root, Infinity); const turned = new Map();
  // "Out of <b>stock</b>": sold out only when its pieces are read together.
  for (const { text, parents } of read) for (const parent of parents.slice(-3)) {
    const whole = textOf(parent); if (whole !== text && whole.length <= 60 && stateOf(known, whole) === false) turned.set(parent, whole);
  }
  for (const { text, parents } of read) if (stateOf(known, text) === true) { const found = turnedRound(text, parents); if (found) turned.set(found.parent, found.whole); }
  for (const { text, node, parents, place } of read) {
    const line = [node, ...parents]; const isName = name !== null && fold(text) === fold(name); const inName = line.some((at) => named.has(at)); const inProse = line.some((at) => prose.has(at));
    if (isName && inName) continue;
    const button = line.find(isButton);
    let value = stateOf(known, text); const holder = parents.find((at) => turned.has(at));
    if (holder && !inName && value !== false && value !== 'none') {
      value = stateOf(known, turned.get(holder));
      if (value === undefined) { unresolved.push(turned.get(holder)); continue; }
    }
    if (value === false || (value === true && !inName && !inProse)) { if (!inName && !inProse) places.add(place); say(value); continue; }
    if (value === 'none' || value === true || isName) continue;
    if (button) continue; // read as a control below
    if (inName || texts.has(fold(text))) continue;
    // "Sold out – back next week with a new batch": what it opens with is the status.
    const opens = known.get(labelKey(text.split(/\s*[–—:.,;!?(|]\s*|\s+-\s+/)[0])) === false;
    if (opens || (!inProse && SOLD_OUT.test(clean(text))) || (STOCKISH.test(clean(text)) && text.split(' ').length <= 5)) unresolved.push(text);
    else if (inProse) continue;
    else if (places.has(place) || (isStatusPlace(node) && !DISCOUNT.test(text) && readPrice(text).kind !== 'amount')) unresolved.push(text);
  }
  // "Buy now — Sold Out Tour Shirt": the product's own name says nothing about its stock.
  const withoutName = (text) => (name && fold(name).length > 2 ? squash(text.replace(wholeWords(name, 'giu'), ' ')) : text);
  // Buttons are judged last: a switched-off purchase button is explained by a stock label, or by nothing.
  for (const { node } of page.walk(root)) {
    if (!isButton(node)) continue;
    // What it shows and what it tells a screen reader can differ: "Add to cart", labelled "Sold out until Monday".
    const a = node.a || {}; const texts = [...new Set([textOf(node, { hidden: true }), a['aria-label'], a.title, node.t === 'input' ? a.value : ''].map((text) => clean(withoutName(squash(text)))).filter(Boolean))];
    const beside = (text) => (BUY.test(text) ? partsOf(text) : []);
    const values = texts.map((text) => (BUY.test(text) && (saysNo(text) || beside(text).some((part) => stateOf(known, part) === false)) ? false : stateOf(known, text)));
    if (values.includes(false)) { say(false); continue; }
    const doubt = texts.filter((text, index) => values[index] === undefined && (SOLD_OUT.test(text) || (BUY.test(text) ? beside(text).some((part) => STOCKISH.test(part) && stateOf(known, part) === undefined) : STOCKISH.test(text))));
    if (doubt.length) { unresolved.push(...doubt); continue; }
    const buy = texts.find((text) => BUY.test(text));
    if (buy && node.x) { if (state !== false) unresolved.push(`${buy} (switched off)`); } else if (buy || values.includes(true)) say(true);
  }
  return { state, unresolved: [...new Set(unresolved)] };
}

// An amount the card shows although the map's price finds none there: the price moved to another place. Text
// about delivery, savings or a minimum is not a price, and neither is an amount inside a sentence.
const NOT_THE_PRICE = /(?:shipping|delivery|save|saving|\boff\b|\bover\b|above|deposit|tax|\bvat\b|month|env[ií]o|ahorr|entrega|frete|livraison|économi|versand|sparen|spedizione|risparmi|verzend|доставк|משלוח|حفظ|توصيل)/i;
function strayAmount(card) {
  const row = shortTexts(card).find((one) => {
    if (isStruck(one) || NOT_THE_PRICE.test(one.text)) return false;
    const price = readPrice(one.text);
    return ['amount', 'range'].includes(price.kind) && price.currency && one.text.split(' ').length <= 5;
  });
  return row ? row.text : null;
}

// --- choices ---------------------------------------------------------------------------------------
const OPTION_NAME = /^(?:select |choose |elige |seleccionar? |choisir |wähle )?(?:an? |your |el |la |une? )?(?:sizes?|colou?rs?|styles?|materials?|flavou?rs?|scents?|lengths?|widths?|models?|variants?|options?|tallas?|tamaños?|tamanhos?|cor|colores|sabor|tailles?|couleurs?|größen?|farben?|misura|colore|taglia|maat|kleur|размер|цвет|מידה|צבע|גודל|المقاس|اللون|সাইজ|রঙ)\b/i;
const OPTION_VALUE = /^(?:xxs|xs|s|m|l|xl|xxl|[2-6]xl|one size|small|medium|large|\d{1,3}(?:[.,]\d+)?\s?(?:cm|mm|ml|cl|l|g|gr|kg|oz|lb|in|inch|")|(?:eu|us|uk)\s?\d{1,2}(?:[.,]5)?|black|white|red|blue|green|yellow|pink|grey|gray|brown|beige|purple|orange|gold|silver|negro|blanco|rojo|azul|verde|noir|blanc|rouge|bleu|vert)$/i;
const QUANTITY = /^(?:qty|quantity|cantidad|quantité|quantidade|menge|quantità|aantal|количество|כמות|الكمية|amount|how many\??|number of (?:items|pieces|units)|[-+−–]|increase.*|decrease.*|sumar|restar|minus|plus|#)$/i;
const ACTION = /^(?:share|save|like|wishlist|favou?rite|copy|print|zoom|close|menu|search|back|(?:previous|prev|next)(?: (?:slide|image|photo|item))?|read more|show more|see more|details|description|reviews?|shipping|returns|whatsapp|(?:quick )?view.*|preview|compare|learn more|more info(?:rmation)?|facebook|instagram|twitter|x|pinterest|contact.*|ask.*|enquire.*|inquire.*)$/i;
// What the same button says beside each colour: "Select", "Choose this colour". "Select options" opens a product.
const PICK = /^(?!.*\b(?:options|opciones|opções|optionen|opzioni|opties)\b)(?:select|choose|pick|seleccion|elegir|elige|escolh|selecion|choisir|sélectionn|wähle|auswähl|scegli|selezion|kies|selecteer|выбрать|выберите|בחר|اختر|বাছাই)/i;
const IMAGE_STEP = /^(?:(?:view |go to |show )?(?:image|slide|photo|thumbnail|picture|imagen|foto)s?\b.*|#)$/i;

// "US Size", "Frame colour": the option word at the end of a control's own label.
const QUALIFIED = /\s(?:sizes?|colou?rs?|styles?|materials?|flavou?rs?|scents?|lengths?|widths?|models?|variants?|options?)$/i;
// "Sort options", "Shipping options": the shop's own, although the last word fits.
const SITE_CHOICE = /\b(?:sort|order by|filter|shipping|delivery|pick-?up|payment|view|display|page|language|currency|country|region)\b/i;
const namesOption = (text) => OPTION_NAME.test(text) || (QUALIFIED.test(text) && !SITE_CHOICE.test(text));
// A button that opens a menu, a drawer or a panel: "Choose size", "Size", "Size: M". The same words also open what
// a page explains ("Size guide", "Materials", "Size & fit"), so the option has to be all it says.
const EXPLAINS = /\b(?:guides?|charts?|care|fit|help|info(?:rmation)?|details?|notes?|tables?|finder|more)\b/i;
function opensOption(text) {
  const said = squash(text).replace(/\s*[:*▾▼⌄]+$/, '');
  if (!said || said.length > 40 || EXPLAINS.test(said) || SITE_CHOICE.test(said)) return false;
  if (PICK.test(said) || /^(?:select|choose)\b/i.test(said)) return true;
  if (!namesOption(said)) return false;
  const rest = said.replace(OPTION_NAME, '').trim();
  return OPTION_NAME.test(said) && rest ? /^[:(–—-]/.test(rest) || OPTION_VALUE.test(rest) : !/^(?:materials?|styles?|models?)$/i.test(said);
}
// A text field that makes the product the buyer's own, and the fields every shop has that do not.
const PERSONAL = /engrav|personali[sz]|customi[sz]|monogram|inscription|initials|\b(?:custom|your) text\b|grabado|personaliz|gravur|gravure|incisione/i;
const SITE_FIELD = /search|e-?mail|phone|\bzip\b|post(?:al)? ?code|pin ?code|coupon|promo|voucher|discount|review|feedback|newsletter|subscribe|question|password|buscar|rechercher|suche|cerca|zoeken|поиск|חיפוש|بحث/i;
// The choices a product page offers: { choice: [label], unclear: [label] }.
function choices(root, map) {
  const rules = map.controls || {}; const chosen = new Set(listOf(rules.choice).map(labelKey)); const other = new Set(listOf(rules.other).map(labelKey));
  const found = { choice: new Set(), unclear: new Set() };
  const judge = (label, values, sure, own = false) => {
    const key = labelKey(label || values.join(' / '));
    // What plainly is an option stays one: the map's "other" only answers what is unclear.
    const plain = own || OPTION_NAME.test(label) || (sure && (namesOption(label) || PERSONAL.test(label))) || (values.length && values.filter((value) => OPTION_VALUE.test(value)).length * 2 >= values.length);
    if (chosen.has(key) || plain) found.choice.add(label || values.join(' / '));
    else if (other.has(key)) return;
    else if (sure) found.choice.add(label || values.join(' / '));
    else found.unclear.add(label || values.join(' / '));
  };
  const heading = (node, parents) => {
    const a = node.a || {}; const said = [a.label, a['aria-label']].map((text) => squash(text).replace(/\s*[:*]+$/, '')).filter(Boolean); const name = squash(a.name);
    // The words a visitor reads come first; `name` is the site's own technical word ("size_id").
    const words = [...said, name]; if (said.length) return words.find(namesOption) || said[0];
    if (!name || OPTION_NAME.test(name) || QUANTITY.test(name)) return name || before(node, parents);
    const near = before(node, parents); return namesOption(near) ? near : name;
  };
  // The words that stand before a control: "Color" above two swatches.
  const before = (node, parents) => {
    for (let at = parents.length - 1; at >= Math.max(0, parents.length - 2); at -= 1) {
      const kids = page.kidsOf(parents[at]); const here = kids.findIndex((kid) => kid === node || kid === parents[at + 1]);
      for (let index = here - 1; index >= 0; index -= 1) { const text = textOf(kids[index]); if (text) return text.length <= 40 ? text.replace(/\s*:.*$/, '') : ''; }
    }
    return '';
  };
  // The option a button opens, or '': by its own words, or by the words before it when it shows a value ("Size", "M").
  const opener = (node, parents) => {
    const a = node.a || {}; const own = [textOf(node, { hidden: true }), a.label, a['aria-label'], a.title].map(squash).filter(Boolean);
    if (own.some((text) => EXPLAINS.test(text))) return '';
    const found = own.find(opensOption); const near = before(node, parents); const named = opensOption(near) ? near : '';
    return found ? (namesOption(found) || !named ? found : named) : named && own.some((text) => OPTION_VALUE.test(text)) ? named : '';
  };
  // A sign-up, search, contact or review form offers no version of the product. Any other form may, however
  // its button is built.
  const sells = (form) => {
    const parts = [...page.walk(form)].map((entry) => entry.node);
    if (parts.some((part) => (isButton(part) || part.t === 'a' || part.t === 'input') && BUY.test(controlText(part) || (part.a && part.a.alt) || ''))) return true;
    const id = (form.a || {}).id; // its button can stand outside it
    if (id && [...page.walk(root)].some(({ node }) => (node.a || {}).form === id && isButton(node) && BUY.test(controlText(node)))) return true;
    return (form.a || {}).role !== 'search' && !parts.some((part) => part.t === 'textarea' || (part.t === 'input' && /^(?:email|tel|search|password)$/.test((part.a || {}).type || '')));
  };
  // A field that names an option or an engraving is one, whatever its form or its technical role.
  const wordsOf = (node) => { const a = node.a || {}; return [a.label, a['aria-label'], a.placeholder, a.name].map((text) => squash(text).replace(/_/g, ' ').replace(/\s*[:*]+$/, '')).filter(Boolean); };
  // A field built from plain elements says what it is by its role.
  const kindOf = (node) => (node.t === 'textarea' ? 'text' : node.t === 'input' ? (node.a || {}).type || 'text' : { slider: 'range', spinbutton: 'number', textbox: 'text' }[(node.a || {}).role]);
  const explicit = (node) => (node.t === 'select' || kindOf(node)) && wordsOf(node).some((text) => PERSONAL.test(text) || namesOption(text));
  const radios = new Map(); const boxes = new Map();
  for (const { node, parents } of page.walk(root)) {
    const role = (node.a && node.a.role) || '';
    if ([node, ...parents].some((at) => at.t === 'form' && !sells(at)) && !explicit(node)) continue;
    if (node.t === 'select') {
      const values = page.kidsOf(node).flatMap((kid) => (kid.t === 'optgroup' ? page.kidsOf(kid) : [kid])).map((kid) => textOf(kid)).filter(Boolean);
      const label = heading(node, parents);
      const counts = values.length > 1 && values.every((value, index) => Number(value) === index + 1);
      if (values.length < 2 || QUANTITY.test(fold(label))) continue;
      // 1, 2, 3 with no words for a visitor is a quantity. With words that are no known option, it is asked.
      const a = node.a || {}; const said = a.label || a['aria-label'];
      if (!counts || namesOption(label) || chosen.has(labelKey(label))) judge(label, values, !SITE_CHOICE.test(label) || OPTION_NAME.test(label)); else if (said) judge(label, values, false);
    } else if (/^(?:text|file|color|date|number|range)$/.test(kindOf(node) || '')) {
      // "Engraving": what the buyer writes is part of the product. An unfamiliar field is asked.
      const a = node.a || {}; const label = [a.label, a['aria-label'], a.placeholder].map((text) => squash(text).replace(/\s*[:*]+$/, '')).find(Boolean) || [before(node, parents)].find((text) => PERSONAL.test(text) || namesOption(text)) || squash(a.name);
      // A plain field can still be the search: by its short technical name, or by the button of its form.
      const form = [...parents].reverse().find((at) => at.t === 'form'); const finds = /^(?:q|s|query|keywords?)$/i.test(a.name || '') || (form && [...page.walk(form)].some((entry) => isButton(entry.node) && SITE_FIELD.test(controlText(entry.node))));
      const all = [label, a.name, a.placeholder].map(squash).join(' ').replace(/_/g, ' ');
      if (!PERSONAL.test(all) && !explicit(node) && (finds || a.role === 'searchbox' || parents.some((at) => (at.a || {}).role === 'search') || QUANTITY.test(fold(label)) || QUANTITY.test(fold(a.name)) || SITE_FIELD.test(all) || (/^(?:number|range)$/.test(kindOf(node)) && !label) || (kindOf(node) === 'range' && /price|seek|zoom|rating|progress/i.test(all)))) continue;
      judge(label, label ? [] : ['a text field'], PERSONAL.test(all) || namesOption(label), PERSONAL.test(all));
    } else if ((node.t === 'input' && (node.a || {}).type === 'checkbox') || role === 'checkbox') {
      const a = node.a || {}; const set = [...parents].reverse().find((at) => at.t === 'fieldset' || (at.a || {}).role === 'group'); const label = [...parents].reverse().find((at) => at.t === 'label');
      const legend = set && (squash((set.a || {})['aria-label']) || textOf(page.kidsOf(set).find((kid) => kid.t === 'legend') || {}));
      const key = set || a.name || (label ? parents[parents.indexOf(label) - 1] : parents[parents.length - 1]) || root;
      const group = boxes.get(key) || { label: legend || a.name || heading(label || node, label ? parents.slice(0, parents.indexOf(label)) : parents), values: [] };
      group.values.push((label && textOf(label)) || controlText(node) || 'a checkbox'); boxes.set(key, group);
    } else if (['combobox', 'listbox', 'radiogroup'].includes(role) || (isButton(node) && (node.a || {})['aria-haspopup'] === 'listbox')) {
      judge(heading(node, parents) || controlText(node), page.kidsOf(node).map((kid) => controlText(kid)).filter(Boolean), true);
    } else if (isButton(node) && role !== 'tab' && ((node.a || {})['aria-haspopup'] || (node.a || {})['aria-expanded'] !== undefined) && opener(node, parents)) {
      judge(opener(node, parents), [], true, true);
    } else if ((node.t === 'input' && (node.a || {}).type === 'radio') || (role === 'radio' && !parents.some((at) => (at.a || {}).role === 'radiogroup'))) {
      const name = (node.a || {}).name || heading(node, parents); radios.set(name, [...(radios.get(name) || []), node]);
    } else {
      const kids = page.kidsOf(node); const buttons = kids.map((kid) => (isButton(kid) ? kid : page.kidsOf(kid).length === 1 && isButton(page.kidsOf(kid)[0]) && !textOf({ ...kid, k: (kid.k || []).filter((part) => typeof part === 'string') }) ? page.kidsOf(kid)[0] : null)).filter(Boolean);
      if (buttons.length < 2) {
        // A swatch and its name in a wrapper of their own, under the name of an option.
        const wrapped = kids.map((kid) => { const inside = [...page.walk(kid)].map((entry) => entry.node); const own = inside.filter(isButton); return own.length === 1 && !inside.some((at) => at.t === 'a' && at.a && at.a.href) && textOf(kid).length <= 40 ? { kid, button: own[0] } : null; }).filter(Boolean)
          .map(({ kid, button }) => ({ kid, text: textOf(kid) || controlText(button) || squash(page.select(kid, 'img').map((hit) => (hit.node.a || {}).alt || '').join(' ')) })).filter(({ text }) => !BUY.test(text) && !QUANTITY.test(text) && !ACTION.test(text) && !IMAGE_STEP.test(text));
        if (wrapped.length < 2) continue;
        const set = [...parents].reverse().find((at) => at.t === 'fieldset' || /^(?:group|radiogroup|listbox)$/.test((at.a || {}).role || '')); const legend = set && page.kidsOf(set).find((kid) => kid.t === 'legend');
        const label = [heading(node, parents), before(wrapped[0].kid, [...parents, node]), set && (set.a || {}).label, set && (set.a || {})['aria-label'], legend && textOf(legend)].map((text) => squash(text).replace(/\s*[:*]+$/, '')).find((text) => text && namesOption(text));
        if (label) judge(label, wrapped.map(({ text }) => text).filter(Boolean), true, true);
        continue;
      }
      const live = buttons.filter((button) => { const a = button.a || {}; return a['aria-expanded'] === undefined && a.role !== 'tab' && !a['aria-haspopup']; });
      // A swatch can be a picture alone, named by its description.
      const nameOf = (button) => controlText(button) || squash(page.select(button, 'img').map((hit) => (hit.node.a || {}).alt || '').join(' '));
      const values = live.map(nameOf);
      const first = kids.find((kid) => live.length && (kid === live[0] || page.kidsOf(kid)[0] === live[0]));
      const group = [heading(node, parents), first ? before(first, [...parents, node]) : ''].find((text) => OPTION_NAME.test(text)) || '';
      const rest = live.filter((button, index) => {
        const text = fold(values[index]) || values[index]; const pictures = page.select(button, 'img').length > 0;
        return !(BUY.test(text) || QUANTITY.test(values[index]) || QUANTITY.test(text) || ACTION.test(text) || (pictures && ((!text && !group) || IMAGE_STEP.test(text))) || (pictures && !group && !OPTION_VALUE.test(text)) || IMAGE_STEP.test(text) || STOCKISH.test(text));
      });
      if (rest.length < 2) continue;
      const label = group || heading(rest[0], [...parents, node]); const named = rest.map(nameOf).filter(Boolean);
      // Icon buttons with no name and no option heading: a stepper or a toolbar.
      if (!named.length && !OPTION_NAME.test(label) && rest.every((button) => page.select(button, 'svg').length)) continue;
      judge(OPTION_NAME.test(label) ? label : '', named.length ? named : ['unnamed buttons'], false);
    }
  }
  // Several checkboxes of one group are choices too. One alone ("I agree", "Gift wrap") is not.
  for (const { label, values } of boxes.values()) if (values.length > 1) judge(label, values, false);
  for (const [name, nodes] of radios) if (nodes.length > 1) judge(name, nodes.map((node) => (node.a && node.a.value) || '').filter(Boolean), true);
  return { choice: [...found.choice], unclear: [...found.unclear] };
}

// --- the map ---------------------------------------------------------------------------------------
// The map's own form, before any card is read against it.
function checkForm(map) {
  const problems = []; const text = (value) => typeof value === 'string' && value.trim().length > 0;
  if (!map || typeof map !== 'object' || Array.isArray(map)) throw new MapError(`${MAP_FILE} is not a JSON object`);
  const known = ['pages', 'name', 'price', 'oldPrice', 'category', 'description', 'currency', 'unavailable', 'available', 'notStock', 'more', 'notMore', 'controls', 'detail'];
  for (const key of Object.keys(map)) if (!known.includes(key)) problems.push(`"${key}" is not a field of the map`);
  if (!Array.isArray(map.pages) || !map.pages.length || map.pages.some((row) => !row || !text(row.url) || !text(row.group))) problems.push('"pages" needs at least one { url, group }');
  // Full addresses tie the map to its store: one written for another store never fits this one.
  else if (map.pages.some((row) => !/^https?:\/\//i.test(row.url))) problems.push('"pages" needs each url in full, as the sample gives it');
  if (!text(map.name)) problems.push('"name" needs a selector');
  if (map.price !== null && !text(map.price)) problems.push('"price" needs a selector, or null when the site shows no prices');
  for (const key of ['oldPrice', 'category', 'description']) if (map[key] !== undefined && map[key] !== null && !text(map[key])) problems.push(`"${key}" must be a selector or null`);
  if (map.price !== null && (!map.currency || !CODES.has(map.currency.code) || !(text(map.currency.evidence) || map.currency.confirmedBy === 'merchant'))) problems.push('"currency" needs { code, evidence } with text from the site that proves it, or { code, confirmedBy: "merchant" }');
  const labels = new Map();
  for (const key of ['unavailable', 'available', 'notStock']) for (const label of listOf(map[key])) {
    if (!text(label)) { problems.push(`"${key}" holds ${JSON.stringify(label)}; each entry is a label from the site`); continue; }
    const own = labelKey(label);
    const plain = clean(label); const sold = SOLD_OUT.exec(plain); const contradicts = saysNo(plain) || (sold && (BUY.test(plain) || !NEGATION.test(plain.slice(0, sold.index).trim())));
    if (key !== 'unavailable' && (contradicts || (isZero(label) && (key === 'available' || COUNTS.has(own))))) problems.push(`${JSON.stringify(label)} means the product cannot be bought; it cannot be in "${key}"`);
    else if (labels.has(own) && labels.get(own) !== key) problems.push(`${JSON.stringify(label)} is in both "${labels.get(own)}" and "${key}"`);
    labels.set(own, key);
  }
  if (map.more && (!text(map.more.label) || !['next', 'more'].includes(map.more.kind))) problems.push('"more" needs { kind: "next" | "more", label }');
  if (map.detail !== undefined && map.detail !== null && typeof map.detail !== 'object') problems.push('"detail" must be an object or null');
  for (const selector of [map.name, map.price, map.oldPrice, map.category, map.description, map.detail && map.detail.description, map.detail && map.detail.images].filter(text)) {
    try { if (selector !== ':self') page.parseSelector(selector); } catch (error) { problems.push(error.message); }
  }
  if (problems.length) throw new MapError(problems);
  return map;
}
const wholeWords = (text, flags, end = '') => new RegExp(`(?<![\\p{L}\\p{N}])${squash(text).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}${end}(?![\\p{L}\\p{N}])`, flags);
// The currency must be one the store's own prices can mean, and the proof must be on the site.
function checkCurrency(map, prices, siteText, language) {
  const { code, evidence, confirmedBy } = map.currency;
  for (const price of prices) if (price.currency && !price.currency.codes.includes(code)) throw new MapError(`a price shows ${price.currency.sign}, which is not ${code}`);
  if (confirmedBy === 'merchant') return;
  // As whole words, and as the site writes it: "USD" is not in "USDA".
  const written = [...squash(siteText).matchAll(wholeWords(evidence, 'giu'))].map((match) => match[0]);
  if (!written.length) throw new MapError(`the currency evidence ${JSON.stringify(evidence)} is not on the site`);
  // The prices' own sign may already mean one currency only. Otherwise the evidence has to name it: a word
  // that is merely on the page, or a country the store mentions, proves nothing.
  const own = prices.map((price) => price.currency).filter(Boolean); const spells = (text, one) => new RegExp(`(?:^|[^A-Za-z])${one}(?=$|[^A-Za-z])`).test(text); const names = (one) => written.some((text) => spells(text, one));
  const stated = currencyIn(plainDigits(written.find((text) => spells(text, code)) || written[0]));
  const rivals = new Set([...own.flatMap((row) => row.codes), ...(stated ? stated.codes : [])]); rivals.delete(code);
  if ([...rivals].some(names)) throw new MapError(`the currency evidence ${JSON.stringify(evidence)} names more than one currency, or another one than ${code}`);
  const spelled = ['en', language].filter(Boolean).some((locale) => { try { return wholeWords(new Intl.DisplayNames([locale], { type: 'currency' }).of(code), 'iu', 's?').test(squash(evidence)); } catch { return false; } });
  if (names(code) || spelled || (stated && stated.codes.length === 1 && stated.codes[0] === code) || own.some((row) => row.codes.length === 1)) return;
  throw new MapError(`the currency evidence ${JSON.stringify(evidence)} does not settle that prices are in ${code}${own.length ? ` ("${own[0].sign}" can mean ${own[0].codes.slice(0, 5).join(', ')})` : ''}; use text that names the currency, or ask the merchant and write { "code": "...", "confirmedBy": "merchant" }`);
}

// Says where a visitor came from, never which product it is.
const TRACKING = /^(?:utm_|fbclid|gclid|ref$)/i;
const ordinal = (selector) => /:nth-of-type/.test(selector || '');
// One text at a selector. More than one match is a broken map, never "take the first".
function scalar(card, selector, field, options) { const node = scalarNode(card, selector, field, options); return node ? textOf(node, { struck: Boolean(options && options.struck) }) || undefined : undefined; }
function scalarNode(card, selector, field, { struck = false } = {}) {
  if (!selector) return undefined;
  const hits = select(card, selector).filter((hit) => isStruck(hit) === struck && !hit.parents.some((parent) => parent.v));
  // Nested matches of one selector name one place: keep the outermost.
  const outer = hits.filter((hit) => !hits.some((other) => other !== hit && hit.parents.includes(other.node)));
  if (outer.length > 1) throw new MapError(`"${field}" matches ${outer.length} places in one card`);
  return outer.length ? outer[0].node : undefined;
}
// The node mapped as description or category. A stock label there would hide it and is refused.
function proseNode(root, selector, field, known) {
  const node = scalarNode(root, selector, field); if (!node) return null;
  const text = textOf(node); const value = stateOf(known, text);
  if (value === true || value === false || isStatusPlace(node)) throw new MapError(`"${field}" points at a stock label or badge (${JSON.stringify(text.slice(0, 40))}); leave it out or name the right place`);
  return node;
}
const linksOf = (card, origin) => {
  const out = [];
  for (const { node } of page.walk(card)) if (node.t === 'a' && node.a && node.a.href) { const url = new URL(node.a.href); if (url.origin === origin) { url.hash = ''; for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key); out.push(url.href); } }
  return [...new Set(out)];
};
const imagesOf = (root) => [...new Set([...page.walk(root)].map(({ node }) => node.a && node.a.src).filter(Boolean))];

// One card, read with the map: its raw fields. Throws MapError on a map that does not fit.
function readCard(card, map, { origin, listUrl }) {
  const name = scalar(card, map.name, 'name');
  const links = linksOf(card, origin).filter((url) => url !== listUrl && new URL(url).pathname !== '/');
  const priceText = map.price ? scalar(card, map.price, 'price') : undefined;
  const oldText = map.oldPrice ? scalar(card, map.oldPrice, 'oldPrice', { struck: true }) : undefined;
  if (map.price && ordinal(map.price)) {
    // A position alone cannot tell a sale price from an old one.
    const chosen = readPrice(priceText || ''); const amounts = shortTexts(card).filter((row) => !isStruck(row)).map((row) => readPrice(row.text)).filter((row) => row.kind === 'amount' && row.currency);
    if (chosen.kind === 'amount' && amounts.some((row) => row.raw !== chosen.raw)) throw new MapError('the card shows two amounts and "price" picks one only by its position; nothing proves which is the price');
  }
  return { name, priceText, oldText, category: scalar(card, map.category, 'category'), description: scalar(card, map.description, 'description'), links, images: imagesOf(card) };
}

module.exports = {
  SIGN_TEXTS: SIGNS.map(([sign]) => sign), OPTION_WORDS: [OPTION_NAME, QUALIFIED, SITE_CHOICE, PICK].map((rule) => rule.source),
  MAP_FILE, BUY, strayAmount, TRACKING, scalarNode, proseNode, PRODUCT_LIMIT, MapError, fold, labelKey, currencyIn, readPrice, numberStyle, amountOf, plainDigits,
  labelRules, shortTexts, availability, choices, checkForm, checkCurrency, scalar, readCard, imagesOf, controlText, isButton, digitsOf,
  UNAVAILABLE, AVAILABLE, STOCKISH, shape,
};
