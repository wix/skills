'use strict';

// A headless browser that can only read. The page's own code runs, but every request it makes is
// paused and checked here, before anything is sent:
//
//   - GET and HEAD only, plus the browser's own CORS preflight for a GET;
//   - public hosts only, by name and by every address the name resolves to, and the connection goes to those
//     addresses (`pinned-proxy.js`);
//   - pages of the site that was asked for only: one that leads to another site is not opened;
//   - the host's robots.txt and Crawl-delay, and the shared reader's pace, one request at a time per host;
//   - no private, service-role or admin key: such a request is never sent and the run stops.
//
// An allowed request goes out exactly as the page made it, so a public key the site ships to every visitor
// reaches only the address the page sends it to. Nothing here reads, stores or reports a header value.
//
// A refused page or data request stops the run even when the page still shows products: what it shows may be
// a stale copy built into the app. Raw DevTools interception is used on purpose: Playwright's own `route`
// answers a CORS preflight itself, so a preflight the server refuses would go unseen.
const dns = require('node:dns');
const path = require('node:path');
const { isPrivateHostname, isGlobalUnicastAddress } = require('../../../lib/document-url-guard');
const publicRead = require('./public-read.js');
const { startPinnedProxy } = require('./pinned-proxy.js');

const NAVIGATION_MS = 30_000;
const SETTLE = Object.freeze({ quietMs: 700, minMs: 1_000, maxMs: 15_000, pollMs: 100 });
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const REFUSED = new Set([401, 403, 407, 429, 451]);
// Account, cart and order addresses are never opened. Whole path segments only: `/products/golf-cart` is a product.
const TRANSACTIONAL = /(?:^|\/)(?:cart|checkout|basket|bag|login|log-in|signin|sign-in|signup|sign-up|register|account|my-account|profile|logout|admin|dashboard|orders?|place-order|wishlist|carrito|panier|warenkorb)(?:\/|$)/i;
// "Who is signed in?" is answered 401 for every visitor. That is not a refusal to show the products.
const IDENTITY = /\/(?:auth\/v\d+\/user|user\/me|users\/me|auth\/me|me)\/?$/i;
// Visitor statistics carry no product data. They are not sent, so they can never stop a run.
const STATISTICS = /(?:^|\.)(?:google-analytics\.com|googletagmanager\.com|doubleclick\.net|googleadservices\.com|facebook\.com|facebook\.net|hotjar\.com|clarity\.ms|segment\.(?:io|com)|mixpanel\.com|posthog\.com|sentry\.io|plausible\.io|tiktok\.com|umami\.is)$/i;

class RenderedReadError extends Error {
  constructor(code, message, fields = {}) { super(message); this.name = 'RenderedReadError'; this.code = code; Object.assign(this, fields); }
}
const notOpened = (url) => new RenderedReadError('PAGE_NOT_READ', `${bare(url)} is an account, cart or checkout page and is never opened`);
const siteHost = (value) => new URL(value).hostname.toLowerCase().replace(/^www\./, '');
const decoded = (value) => { try { return decodeURIComponent(value); } catch { return value; } };
// An address as it may be reported: no query, and no path that holds a key.
const bare = (value) => { try { const url = new URL(value); const path = decoded(url.pathname); return `${url.origin}${holdsKey(path) || SECRET.test(path) ? '/[address with a key]' : url.pathname}`; } catch { return 'an unreadable address'; } };

// --- keys -----------------------------------------------------------------------------------------
const SECRET = /(?:^|[^A-Za-z0-9])(?:sb_secret_|sk_live_|sk_test_|rk_live_|shpat_|shpss_|service_role)/;
function jwtRole(token) {
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  try { const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); return String(claims.role || (claims.app_metadata && claims.app_metadata.role) || '') || null; } catch { return null; }
}
const JWT = /[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]*/g;
// True when a request carries a key no visitor should hold.
function carriesPrivateKey({ url, headers = {} }) {
  let parts;
  try { const { pathname, search } = new URL(url); parts = [decoded(pathname), decoded(search)]; } catch { parts = [String(url)]; }
  return [...parts, ...Object.values(headers).map(String)].some((value) => SECRET.test(value)
    || (value.match(JWT) || []).some((token) => /service|admin/i.test(jwtRole(token) || '')));
}

// --- what may be saved ------------------------------------------------------------------------------
// A page's addresses and texts are saved and shown to an agent, so no key may ride along in them.
const KEY_NAME = /^(?:.*[-_.])?(?:api[-_]?key|access[-_]?key|anon[-_]?key|(?:[a-z]+[-_]?)?token|(?:client[-_]?)?secret|signature|password|passwd|pwd|credentials?|jwt|authorization)$|^x-(?:amz|goog)-/i;
// Short values of these are ordinary words ("key=blue"); long ones are not.
const MAYBE_KEY = /^(?:key|k|sig|auth|session|sessionid|sid|hash|policy)$/i;
const KEY_TEXT = /(?:sb_(?:publishable|secret)_|[sprw]k_(?:live|test)_|shp(?:at|ss)_|AIza)[A-Za-z0-9_-]{6,}|eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}(?:\.[A-Za-z0-9_-]*)?/g;
const holdsKey = (text) => { KEY_TEXT.lastIndex = 0; return KEY_TEXT.test(text); };
// { url, held }: the address without its credentials, or null when the path itself is one.
function withoutKeys(value) {
  let url; try { url = new URL(value); } catch { return { url: null, held: false }; }
  let held = Boolean(url.username || url.password); url.username = ''; url.password = '';
  for (const [name, text] of [...url.searchParams]) if (KEY_NAME.test(name) || (MAYBE_KEY.test(name) && text.length >= 16) || holdsKey(text)) { url.searchParams.delete(name); held = true; }
  const hash = decoded(url.hash);
  if (hash && (holdsKey(hash) || hash.slice(1).split(/[?&]/).some((part) => KEY_NAME.test(part.split('=')[0]) && part.includes('=')))) { url.hash = ''; held = true; }
  if (holdsKey(decoded(url.pathname))) return { url: null, held: true };
  return { url: held ? url.href : value, held };
}
// A capture with every key taken out. A picture whose address needs one is left out and marked `y`: without
// the key it would not load, and with it the key would be saved. A link that needs one is left out and marked `h`.
function cleanCapture(value) {
  if (typeof value === 'string') return /^https?:\/\//i.test(value) ? withoutKeys(value).url || '' : value.replace(KEY_TEXT, '[removed]');
  if (Array.isArray(value)) return value.map(cleanCapture);
  if (!value || typeof value !== 'object') return value;
  const out = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cleanCapture(item)]));
  if (value.a && value.a.src && withoutKeys(value.a.src).held) { delete out.a.src; out.y = 1; }
  if (value.a && value.a.href && withoutKeys(value.a.href).held) { delete out.a.href; out.h = 1; }
  return out;
}

function loadPlaywright(projectDir) {
  for (const base of [projectDir, process.cwd(), __dirname].filter(Boolean)) {
    try { return require(require.resolve('playwright', { paths: [base] })); } catch { /* the next place */ }
  }
  throw new RenderedReadError('BROWSER_MISSING', 'this store is read in a headless browser and Playwright is not installed. Run `npm install playwright && npx playwright install chromium`, then run the same command again');
}

// Runs before the page's own code. A socket or a worker would send requests past the check, and a
// new window would open outside it.
function closeSideDoors() {
  class ClosedSocket extends EventTarget {
    constructor(url) { super(); this.url = String(url); this.readyState = 3; }
    send() {} close() {}
  }
  for (const name of ['WebSocket', 'EventSource', 'WebTransport']) if (name in window) Object.defineProperty(window, name, { value: ClosedSocket });
  for (const name of ['Worker', 'SharedWorker', 'RTCPeerConnection']) { try { delete window[name]; } catch { /* stays */ } }
  window.open = () => null;
}

// `options` is the test seam: `fetchImpl` reads robots.txt, `lookup` resolves names, `now` and `sleep`
// drive the pace. A real run passes nothing.
async function openBrowser(settings) {
  const closers = []; const close = async () => { while (closers.length) await closers.pop()().catch(() => {}); };
  // A half-opened browser or proxy would keep the command running after its error.
  try { return await open(settings, closers, close); } catch (error) { await close(); throw error; }
}
async function open({ projectDir = null, options = {} } = {}, closers, close) {
  const { chromium } = options.playwright || loadPlaywright(projectDir);
  const lookup = options.lookup || ((host) => dns.promises.lookup(host, { all: true }));
  const now = options.now || (() => Date.now());
  const sleep = options.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const trusted = String(process.env.RP_TRUSTED_ORIGINS || '').split(',').map((entry) => entry.trim()).filter(Boolean);
  const reader = publicRead.createReader(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {});
  const interval = Math.ceil(1000 / publicRead.DEFAULT_MAX_REQUESTS_PER_SECOND);
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const executablePath = String(options.executablePath || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '').trim();
  // Behind an egress proxy the browser resolves no name itself: that proxy does, and its rules decide.
  const pinned = proxy ? null : await startPinnedProxy();
  if (pinned) closers.push(pinned.close);
  let browser;
  try {
    browser = await chromium.launch({ ...(executablePath ? { executablePath } : {}), proxy: pinned ? { server: pinned.server, bypass: '<-loopback>' } : { server: proxy, bypass: '127.0.0.1,localhost' } });
  } catch (error) {
    if (/Executable doesn't exist|playwright install/i.test(error.message)) throw new RenderedReadError('BROWSER_MISSING', 'Chromium is not installed for Playwright. Run `npx playwright install chromium`, then run the same command again');
    throw error;
  }
  closers.push(() => browser.close());
  const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false, userAgent: publicRead.BROWSER_USER_AGENT, viewport: { width: 1280, height: 1600 } });
  await context.addInitScript(closeSideDoors);
  const page = await context.newPage();
  context.on('page', (extra) => { if (extra !== page) extra.close().catch(() => {}); });
  page.on('dialog', (dialog) => dialog.dismiss().catch(() => {}));
  const cdp = await context.newCDPSession(page);
  const mainFrame = (await cdp.send('Page.getFrameTree')).frameTree.frame.id;

  const stats = { loads: 0, sent: 0, preflights: 0, preflightMs: 0, waitedMs: 0, blocked: {} };
  const hosts = new Map(); const checkedHosts = new Map(); const held = new Set(); const open = new Map(); const preflightAt = new Map();
  let stop = null; let lastActivity = 0; let documentAnswer = null; let writesBlocked = 0;
  const active = () => { lastActivity = Date.now(); };
  const refuse = (error) => { stop ||= error; };
  let pageStop = null; // ends this page only; the next one can still be opened
  let site = null; // the site this page must stay on; null while the source's own address may still move

  async function publicHost(url) {
    if (!/^https?:$/.test(url.protocol)) return false;
    const exempt = trusted.includes(url.origin);
    if (!exempt && isPrivateHostname(url.hostname)) return false;
    // Resolved once: the addresses judged here are the ones every later connection to this host goes to.
    if (!checkedHosts.has(url.hostname)) checkedHosts.set(url.hostname, Promise.resolve().then(() => lookup(url.hostname)).then((rows) => [].concat(rows)).catch(() => []));
    const rows = await checkedHosts.get(url.hostname);
    if (!exempt && !(rows.length > 0 && rows.every((row) => isGlobalUnicastAddress(row.address)))) return false;
    if (rows.length) pinned?.pin(url, rows);
    return true;
  }
  async function pace(origin) {
    const gate = hosts.get(origin) || { chain: Promise.resolve(), nextAt: 0 };
    hosts.set(origin, gate);
    const wait = Math.max(interval, (await reader.robotsFor(origin)).crawlDelayMs || 0);
    const turn = gate.chain.then(async () => {
      const left = gate.nextAt - now();
      if (left > 0) { stats.waitedMs += left; await sleep(left); }
      gate.nextAt = now() + wait;
    });
    gate.chain = turn;
    return turn;
  }

  // null: send it unchanged. Otherwise the reason it is not sent.
  async function verdict(event) {
    const { request, resourceType, frameId } = event;
    const method = request.method.toUpperCase();
    const headers = Object.fromEntries(Object.entries(request.headers || {}).map(([key, value]) => [key.toLowerCase(), value]));
    const data = resourceType === 'XHR' || resourceType === 'Fetch';
    let url;
    try { url = new URL(request.url); } catch { return 'address'; }
    if (STATISTICS.test(url.hostname)) return 'statistics';
    if (method === 'OPTIONS') {
      // Only the browser can set this header, so a page's own OPTIONS request never carries it.
      if (String(headers['access-control-request-method'] || '').toUpperCase() !== 'GET') return 'method';
    } else if (method !== 'GET' && method !== 'HEAD') return 'method';
    if (resourceType === 'Media' || resourceType === 'Font') return 'media';
    if (resourceType === 'Document' && frameId !== mainFrame) return 'frame';
    // Each step of a redirect comes through here, so a page that sends the visitor on to the cart is stopped too.
    if (resourceType === 'Document' && TRANSACTIONAL.test(decoded(url.pathname))) { pageStop ||= notOpened(request.url); return 'transactional'; }
    if (resourceType === 'Document' && site && siteHost(url) !== site) { pageStop ||= new RenderedReadError('PAGE_NOT_READ', `a page of ${site} leads to another site (${url.hostname}), which is not read`); return 'another-site'; }
    if (!(await publicHost(url))) {
      if (data || resourceType === 'Document') refuse(new RenderedReadError('SOURCE_PRIVATE_ADDRESS', `${bare(request.url)} is not a public address`));
      return 'private-address';
    }
    if (carriesPrivateKey({ url: request.url, headers })) {
      refuse(new RenderedReadError('SOURCE_PRIVATE_KEY', `the site sends a private or admin key to ${url.hostname}; the run stops and the key was not sent. Tell the site's owner to replace that key`));
      return 'private-key';
    }
    const robots = publicRead.robotsVerdict(await reader.robotsFor(url.origin), `${url.pathname}${url.search}`);
    if (!robots.allowed) {
      if (data || resourceType === 'Document') refuse(new RenderedReadError('ROBOTS_DISALLOWED', `${url.hostname} disallows ${bare(request.url)} in robots.txt (${robots.rule})`));
      return 'robots';
    }
    await pace(url.origin);
    return stop ? 'stopped' : null;
  }

  async function onPaused(event) {
    held.add(event.requestId); active();
    try {
      // An answered placeholder, not a failure: many shops swap a failed image for a stand-in address.
      if (event.resourceType === 'Image' && /^(GET|HEAD)$/.test(event.request.method)) {
        await cdp.send('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'image/png' }], body: PIXEL });
        return;
      }
      const started = Date.now();
      const reason = stop ? 'stopped' : await verdict(event);
      if (reason) {
        stats.blocked[reason] = (stats.blocked[reason] || 0) + 1;
        if (reason === 'method') writesBlocked += 1;
        await cdp.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
        return;
      }
      stats.sent += 1;
      if (event.request.method === 'OPTIONS') { stats.preflights += 1; if (event.networkId) preflightAt.set(event.networkId, started); }
      else if (event.networkId) open.set(event.networkId, { type: event.resourceType, url: event.request.url });
      await cdp.send('Fetch.continueRequest', { requestId: event.requestId });
    } catch (error) {
      // The page moved on while the request waited for its turn.
      if (!/Invalid InterceptionId|Target closed|has been closed|Session closed/i.test(error.message)) refuse(error);
    } finally { held.delete(event.requestId); active(); }
  }
  const isData = (row) => row && (row.type === 'XHR' || row.type === 'Fetch');
  function onResponse({ requestId, type, response }) {
    active();
    if (type === 'Preflight') {
      if (preflightAt.has(requestId)) { stats.preflightMs += Date.now() - preflightAt.get(requestId); preflightAt.delete(requestId); }
      return; // a refused preflight fails its request, which onFailed reports
    }
    const row = open.get(requestId);
    if (type === 'Document' && row) documentAnswer = { status: response.status, headers: Object.fromEntries(Object.entries(response.headers || {}).map(([key, value]) => [key.toLowerCase(), value])) };
    if (!isData(row) || IDENTITY.test(new URL(response.url).pathname)) return;
    if (REFUSED.has(response.status) || response.status >= 500 || publicRead.blockSignal({ status: response.status, headers: response.headers })) {
      refuse(new RenderedReadError(response.status >= 500 ? 'SOURCE_DATA_FAILED' : 'SOURCE_BLOCKED', `the site's own data request to ${bare(response.url)} was answered ${response.status}; what the page still shows may be out of date, so nothing is read from it`, { status: response.status }));
    }
  }
  function onFailed({ requestId, errorText, corsErrorStatus, canceled }) {
    active();
    const row = open.get(requestId); open.delete(requestId);
    // The request behind a refused preflight was never released, so it is recognised by its CORS error.
    if (corsErrorStatus && !/BLOCKED_BY_CLIENT/.test(errorText || '')) {
      const wanted = asked.get(requestId);
      if (wanted && wanted.method === 'GET' && !IDENTITY.test(new URL(wanted.url).pathname) && !blockedUrls.has(wanted.url)) refuse(new RenderedReadError('SOURCE_BLOCKED', `the site's own data request to ${bare(wanted.url)} was refused before it was sent (CORS)`));
      return;
    }
    if (isData(row) && !canceled && !/ERR_ABORTED|BLOCKED_BY_CLIENT/.test(errorText || '')) refuse(new RenderedReadError('SOURCE_DATA_FAILED', `the site's own data request to ${bare(row.url)} failed (${errorText}); what the page still shows may be out of date`));
  }
  const asked = new Map(); const blockedUrls = new Set();
  cdp.on('Network.requestWillBeSent', ({ requestId, request }) => { active(); asked.set(requestId, { method: request.method, url: request.url }); });
  cdp.on('Network.responseReceived', onResponse);
  cdp.on('Network.loadingFinished', ({ requestId }) => { active(); open.delete(requestId); });
  cdp.on('Network.loadingFailed', onFailed);
  cdp.on('Fetch.requestPaused', (event) => {
    if (event.request.method === 'OPTIONS' && STATISTICS.test(new URL(event.request.url).hostname)) blockedUrls.add(event.request.url);
    onPaused(event);
  });
  await cdp.send('Network.enable');
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });

  const throwStop = () => { if (stop || pageStop) throw stop || pageStop; };
  // Quiet: nothing waiting, nothing in flight and no page change for a moment. A page that never goes quiet
  // is read as it stands at the limit, unless a data request is still open.
  async function settle({ deadline = Infinity } = {}) {
    const started = Date.now();
    let size = -1; let changedAt = started;
    for (;;) {
      throwStop();
      const at = Date.now();
      const next = await page.evaluate(() => document.body ? document.body.innerText.length * 31 + document.getElementsByTagName('*').length : 0).catch(() => -1);
      if (next !== size) { size = next; changedAt = at; }
      const waiting = held.size > 0 || [...open.values()].some(isData);
      const quiet = !waiting && at - Math.max(lastActivity, changedAt) >= SETTLE.quietMs && at - started >= SETTLE.minMs;
      if (quiet) return;
      if (at > deadline) throw new RenderedReadError('READ_TIMEOUT', 'the page did not finish loading within the time allowed');
      // The pace can hold requests for longer than a page normally takes: only an idle page times out.
      if (at - started > SETTLE.maxMs && !held.size) {
        if ([...open.values()].some(isData) && at - started < NAVIGATION_MS) { await sleepReal(SETTLE.pollMs); continue; }
        if ([...open.values()].some(isData)) throw new RenderedReadError('READ_TIMEOUT', 'a data request of the page did not finish');
        return;
      }
      await sleepReal(SETTLE.pollMs);
    }
  }
  // A short wait after a scroll: long enough for a lazy list to start loading, then until it has.
  async function settleQuick() {
    await sleepReal(120);
    const started = Date.now();
    while ((held.size || [...open.values()].some(isData)) && Date.now() - started < NAVIGATION_MS) { throwStop(); await sleepReal(SETTLE.pollMs); }
    throwStop();
  }
  const sleepReal = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // After a stopped navigation the browser loads its own error page, which would interrupt the next one.
  async function clear() {
    for (let i = 0; i < 5; i += 1) { try { await page.goto('about:blank', { timeout: 5_000 }); return; } catch { await sleepReal(100); } }
  }
  // `mayMove`: the source's own address, whose new address the caller reports.
  async function go(url, { deadline = Infinity, mayMove = false } = {}) {
    if (pageStop && !stop) await clear(); // also when the last page was stopped after it had opened
    pageStop = null; site = mayMove ? null : siteHost(url); throwStop();
    if (TRANSACTIONAL.test(decoded(new URL(url).pathname))) throw notOpened(url);
    open.clear(); asked.clear(); documentAnswer = null; stats.loads += 1; active();
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: Math.max(1_000, Math.min(NAVIGATION_MS * 4, deadline - Date.now())) });
    } catch (error) {
      throwStop();
      throw new RenderedReadError(/Timeout/i.test(error.message) ? 'READ_TIMEOUT' : 'SOURCE_UNREADABLE', `${bare(url)} could not be opened`);
    }
    await settle({ deadline });
    if (TRANSACTIONAL.test(decoded(new URL(page.url()).pathname))) throw notOpened(page.url());
    const answer = documentAnswer || { status: 200, headers: {} };
    const signal = publicRead.blockSignal({ ...answer, bodyText: await page.content() });
    if (signal || REFUSED.has(answer.status)) throw new RenderedReadError('SOURCE_BLOCKED', `${bare(url)} refused the read (${signal || `HTTP ${answer.status}`}); it stops here and is never worked around`, { status: answer.status });
    if (answer.status >= 400) throw new RenderedReadError('PAGE_UNREADABLE', `${bare(url)} answered HTTP ${answer.status}`, { status: answer.status });
    site ||= siteHost(page.url());
    return { url: page.url(), status: answer.status };
  }
  return {
    page, go, settle, settleQuick, throwStop,
    writesBlocked: () => writesBlocked,
    allowed: async (url) => { const target = new URL(url); return !TRANSACTIONAL.test(target.pathname) && publicRead.robotsVerdict(await reader.robotsFor(target.origin), `${target.pathname}${target.search}`).allowed; },
    stats: () => structuredClone(stats),
    close,
  };
}

module.exports = { openBrowser, RenderedReadError, carriesPrivateKey, withoutKeys, cleanCapture, bare, siteHost, TRANSACTIONAL, IDENTITY };
