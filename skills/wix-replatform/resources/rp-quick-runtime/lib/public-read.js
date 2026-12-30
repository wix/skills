'use strict';

// The only network path a quick-mode reader uses for a public source.
//
// A fixed identity (browser by default or the declared product User-Agent), at most two
// requests a second, each host's own robots.txt Crawl-delay and Disallow, a retry for a 429 or a
// 5xx, and a clean stop -- never a retry, never a second identity, never a proxy -- the moment a
// host refuses us or puts a challenge in front of the page. Stopping is a result; evading is not a
// result this project will take.
//
//   const reader = createReader({ origin: 'https://shop.example' });
//   const home = await reader.text('/');                       // relative to the origin
//   const page = await reader.json('/api/products?page=1');
//
// GET, and -- only for a reader whose contract declares a path or storefront prefix, and only with the allow-listed
// headers below -- a POST within that scope, for a public API that answers no other way. No other
// caller-supplied headers: the pace, the robots rules and the User-Agent are this
// module's, and no reader can turn them off or add a credential. Tests inject `fetchImpl`, `sleep`
// and `now`, so no test waits a real crawl delay (see tests/lib/fixture-replay.js).
const documentUrlGuard = require('../../../lib/document-url-guard');
const { fetchPublicSource } = require('../../../lib/public-source-fetch.js');

// The transport is the project's hardened public-source boundary, not a bare `fetch`: it validates
// every DNS answer, connects to the validated address, and re-checks each redirect, so a public
// hostname that resolves to a private address cannot be read. This module adds what a crawl needs on
// top -- pacing, robots, retries and the stop rule -- and never replaces that boundary.
// Tests inject their own `fetchImpl`; nothing in a real run does.
// `init.beforeRedirect` is the reader's own policy for each redirect hop (robots, pace), so a redirect
// can never reach a page the reader itself would refuse. `init.transport`/`lookup`/`trusted` exist only
// so a test can drive this real redirect loop offline; a run never passes them.
async function hardenedFetch(url, init = {}) {
  const headers = { ...(init.headers || {}) };
  const accept = headers.Accept || headers.accept || 'text/html,application/xhtml+xml,*/*;q=0.8';
  delete headers.Accept; delete headers.accept;
  const testHooks = Object.fromEntries(['transport', 'lookup', 'trusted'].filter((key) => init[key] !== undefined).map((key) => [key, init[key]]));
  return fetchPublicSource(String(url), { accept, headers, method: init.method || 'GET', body: init.body ?? null, timeoutMs: init.timeoutMs || DEFAULT_TIMEOUT_MS, beforeRedirect: init.beforeRedirect || null, ...testHooks });
}

// --- the POST exception ---------------------------------------------------------------------------
// Some public catalogs answer only over POST: Magento's `/graphql` is the first, and it is the same
// endpoint the storefront's own JavaScript calls with no token. A reader may post ONLY within the exact
// path or storefront prefix its contract declares, and may send ONLY the headers below, whose values must be a plain
// token. Everything else -- the pace, robots.txt, the User-Agent, the stop rule, the private-host
// refusal -- is the GET path's, unchanged, and no option turns any of it off.
//
// `Store` is Magento's store-view selector. It is not a credential and carries no secret; a reader
// that tried to send a cookie, an Authorization header or an API key is refused here, by name.
const POST_HEADER_ALLOWLIST = Object.freeze(['Store']);
const POST_HEADER_VALUE = /^[A-Za-z0-9_.-]{1,64}$/;
function assertPostHeaders(headers = {}) {
  for (const [name, value] of Object.entries(headers)) {
    if (!POST_HEADER_ALLOWLIST.includes(name)) throw new Error(`a quick reader may not send the header ${name} (allowed: ${POST_HEADER_ALLOWLIST.join(', ')})`);
    if (!POST_HEADER_VALUE.test(String(value))) throw new Error(`the ${name} header must be a plain token, not ${JSON.stringify(String(value))}`);
  }
  return { ...headers };
}

// A real browser's UA. We are not pretending to be one to get past anything -- a default Node UA is
// refused by CDNs that serve every visitor happily, and the point is to look like the visitor we are.
const BROWSER_USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const DEFAULT_MAX_REQUESTS_PER_SECOND = 2;
const TRANSIENT_BACKOFF_MS = [1000, 2000, 4000];
// A host asking us to wait is waited for, up to this long. Asking for longer ends the read with
// that reason named (RateLimitedError), never a silent "malformed" and never a faster retry.
const RETRY_AFTER_MAX_MS = 10 * 60_000;
const ROBOTS_TIMEOUT_MS = 15_000;
const DEFAULT_TIMEOUT_MS = 30_000;

// A host that refuses us or asks the visitor to prove they are human. Never retried, never worked around.
class BlockedError extends Error {
  constructor({ host, status, signal, url }) {
    super(`${host} refused the request (${signal}${status ? `, HTTP ${status}` : ''}); the source is not readable without defeating that, which quick mode never does`);
    this.name = 'BlockedError';
    this.code = 'SOURCE_BLOCKED';
    this.host = host; this.status = status ?? null; this.signal = signal; this.url = url ?? null;
  }
}
// The site's own robots.txt says this path is not for automated readers. Also never worked around.
class DisallowedError extends Error {
  constructor({ host, url, rule }) {
    super(`${host} disallows ${url} in robots.txt (${rule})`);
    this.name = 'DisallowedError';
    this.code = 'ROBOTS_DISALLOWED';
    this.host = host; this.url = url; this.rule = rule;
  }
}
// The host is rate-limiting us for longer than an import should stand still. Named, not retried early.
class RateLimitedError extends Error {
  constructor({ host, url, retryAfterMs }) {
    super(`${host} asked us to wait ${retryAfterMs === null ? 'an unstated time' : `${Math.ceil(retryAfterMs / 1000)} s`} before reading ${url}; run the import again later`);
    this.name = 'RateLimitedError';
    this.code = 'SOURCE_RATE_LIMITED';
    this.host = host; this.url = url; this.retryAfterMs = retryAfterMs;
  }
}
// The route answered, but not with what its contract declares. A preflight turns this into `blocked`
// with the route named; it is never retried, because a malformed answer does not become well-formed.
class MalformedResponseError extends Error {
  constructor({ url, expected, detail, status = null }) {
    // A 401 is not a malformed answer, it is a private one -- and a quick reader never answers a
    // login prompt. The preflight reports it as "this route needs credentials", which is a reason to
    // stop and offer the standard path, not a reason to find another way in.
    super(status === 401
      ? `${url} requires a login; quick mode reads only what a visitor can read`
      : `${url} did not answer ${expected}${detail ? `: ${detail}` : ''}`);
    this.name = 'MalformedResponseError';
    this.code = status === 401 ? 'SOURCE_PRIVATE' : 'SOURCE_MALFORMED';
    this.url = url; this.expected = expected; this.status = status;
  }
}

// Signals that mean "refused or challenged": a Cloudflare challenge, an AWS WAF answer, a plain 403,
// a CAPTCHA interstitial -- the edges public storefronts put in front of a page.
// A 429 is deliberately absent: that is a host asking us to slow down, and we do.
function blockSignal({ status, headers = {}, bodyText = '' }) {
  const header = (name) => String(headers[name] || headers[name.toLowerCase()] || '');
  if (header('cf-mitigated') === 'challenge') return 'cloudflare_challenge';
  if (header('x-amzn-waf-action')) return `aws_waf_${header('x-amzn-waf-action')}`;
  if (status === 403) return 'http_403';
  const body = String(bodyText || '');
  // Cloudflare's bot-detection script (`/cdn-cgi/challenge-platform/scripts/jsd/...`) is injected into
  // ordinary pages too, so the marker blocks only on a refusal status or on the challenge page itself.
  const cloudflareChallengePage = /<title>\s*(Just a moment|Attention Required)/i.test(body) || /cf-browser-verification|cf_chl_opt|challenge-form/i.test(body);
  if (body.includes('/cdn-cgi/challenge-platform/') && (status >= 400 || cloudflareChallengePage)) return 'cloudflare_challenge_platform';
  if (status === 503 && /Just a moment|cf-browser-verification|Checking your browser/i.test(body)) return 'cloudflare_interstitial';
  // A CAPTCHA blocks only when the page IS the challenge: a challenge vendor's interstitial, a page
  // titled as one, or a refusal status carrying a widget. A storefront's own contact or newsletter
  // form embeds reCAPTCHA on a normal 200 page, and that page is readable.
  if (/captcha-delivery\.com|<title>[^<]*captcha/i.test(body)) return 'captcha';
  if (status >= 400 && /g-recaptcha|hcaptcha\.com\/captcha/i.test(body)) return 'captcha';
  return null;
}

// --- robots.txt -------------------------------------------------------------------------------
// Only the `*` group is read: we are an automated reader, and a rule written for a named crawler is
// not ours to claim. An unreadable or missing robots.txt means no rules, which is what a browser does.
function parseRobots(text) {
  const groups = []; let current = null; let sawAgent = false;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const match = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!match) continue;
    const field = match[1].toLowerCase(); const value = match[2].trim();
    if (field === 'user-agent') {
      if (!current || sawAgent === false) { current = { agents: [], rules: [], crawlDelayMs: null }; groups.push(current); }
      current.agents.push(value.toLowerCase()); sawAgent = true;
      continue;
    }
    if (!current) continue;
    if (field !== 'disallow' && field !== 'allow' && field !== 'crawl-delay') continue; // Sitemap: and friends never split a group
    sawAgent = false;
    if (field === 'disallow' || field === 'allow') { if (value) current.rules.push({ allow: field === 'allow', path: value }); else if (field === 'disallow') current.rules.push({ allow: true, path: '/' }); }
    else if (field === 'crawl-delay') { const seconds = Number(value.replace(',', '.')); if (Number.isFinite(seconds) && seconds > 0) current.crawlDelayMs = Math.round(seconds * 1000); }
  }
  const star = groups.filter((group) => group.agents.includes('*'));
  const rules = star.flatMap((group) => group.rules);
  const crawlDelayMs = star.map((group) => group.crawlDelayMs).filter((value) => Number.isFinite(value)).reduce((max, value) => Math.max(max, value), 0) || null;
  return { rules, crawlDelayMs };
}
// Longest matching rule wins; Allow wins a tie, as every major crawler resolves it.
function robotsVerdict(robots, pathWithQuery) {
  let best = null;
  for (const rule of robots.rules || []) {
    const pattern = rule.path;
    if (!matchesRobotsPattern(pattern, pathWithQuery)) continue;
    const weight = pattern.replace(/\*/g, '').length;
    if (!best || weight > best.weight || (weight === best.weight && rule.allow)) best = { ...rule, weight };
  }
  return best && !best.allow ? { allowed: false, rule: `Disallow: ${best.path}` } : { allowed: true, rule: null };
}
function matchesRobotsPattern(pattern, target) {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const expression = body.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${expression}${anchored ? '$' : ''}`).test(target);
}

// --- the reader -------------------------------------------------------------------------------

function createReader(options = {}) {
  const {
    origin,
    // The contract declares one exact path or a resolved storefront prefix. Neither means GET only.
    postPath = null, postPathPrefix = null,
    fetchImpl = hardenedFetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    now = () => Date.now(),
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = options;
  if (typeof fetchImpl !== 'function') throw new Error('public-read needs a fetch implementation');
  const userAgent = options.userAgent === 'product' ? 'Wix-Replatform/1.0' : BROWSER_USER_AGENT;
  const singleOrigin = options.singleOrigin === true;
  let fixed = singleOrigin && options.fixedOrigin ? publicOrigin(options.fixedOrigin) : null;
  const redirectedRobots = new Set();
  function checkOrigin(origin) {
    if (fixed && (origin !== fixed || redirectedRobots.has(origin))) {
      throw Object.assign(new Error('Storefront origin changed'), { code: 'SOURCE_ORIGIN_CHANGED' });
    }
  }
  const baseOrigin = origin ? publicOrigin(origin) : null;
  const minIntervalMs = Math.ceil(1000 / DEFAULT_MAX_REQUESTS_PER_SECOND);
  const gates = new Map();   // host -> { chain, nextAt }
  const robotsByOrigin = new Map(); // origin -> Promise<{rules, crawlDelayMs}>
  const stats = { requests: 0, retries: 0, waitedMs: 0, hosts: {} };

  // One request at a time per host, never closer together than the host's own pace.
  async function pace(siteOrigin) {
    const gate = gates.get(siteOrigin) || { chain: Promise.resolve(), nextAt: 0 };
    gates.set(siteOrigin, gate);
    const robots = await robotsFor(siteOrigin);
    const interval = Math.max(minIntervalMs, robots.crawlDelayMs || 0);
    let release;
    const previous = gate.chain;
    gate.chain = new Promise((resolve) => { release = resolve; });
    await previous;
    const wait = Math.max(0, gate.nextAt - now());
    if (wait > 0) { stats.waitedMs += wait; await sleep(wait); }
    gate.nextAt = now() + interval;
    return release;
  }

  // Read once per origin and cached for the run. An unreadable or missing robots.txt means no rules:
  // that is what a browser does, and inventing rules from a failed read would stop readable sites.
  async function robotsFor(siteOrigin) {
    const key = new URL(String(siteOrigin).includes('//') ? siteOrigin : `https://${siteOrigin}`).origin;
    if (!robotsByOrigin.has(key)) {
      robotsByOrigin.set(key, (async () => {
        try {
          const beforeRedirect = next => {
            if (next.origin !== key) {
              redirectedRobots.add(key);
              throw Object.assign(new Error('Robots origin changed'), { code: 'SOURCE_ORIGIN_CHANGED' });
            }
          };
          const response = await fetchImpl(key + '/robots.txt', { ...(singleOrigin ? { beforeRedirect } : {}), headers: { 'User-Agent': userAgent, Accept: 'text/plain,*/*' }, redirect: 'follow', signal: abortAfter(ROBOTS_TIMEOUT_MS), timeoutMs: ROBOTS_TIMEOUT_MS });
          if (singleOrigin && response) {
            const bodyText = await safeText(response);
            const signal = blockSignal({ status: response.status, headers: headersObject(response.headers), bodyText });
            if (signal) throw new BlockedError({ host: new URL(key).hostname, status: response.status, signal });
            if (response.status < 400) {
              const robots = parseRobots(bodyText);
              const gate = gates.get(key) || { chain: Promise.resolve() };
              gate.nextAt = now() + Math.max(minIntervalMs, robots.crawlDelayMs || 0);
              gates.set(key, gate);
              return robots;
            }
          }
          if (!response || response.status >= 400) return { rules: [], crawlDelayMs: null };
          return parseRobots(await response.text());
        } catch (error) {
          if (singleOrigin && error instanceof BlockedError) throw error;
          checkOrigin(key);
          return { rules: [], crawlDelayMs: null };
        }
      })());
    }
    return robotsByOrigin.get(key);
  }

  function abortAfter(ms) {
    if (typeof AbortSignal === 'undefined' || typeof AbortSignal.timeout !== 'function') return undefined;
    return AbortSignal.timeout(ms);
  }

  function resolve(target) {
    const url = new URL(String(target), baseOrigin || undefined);
    publicOrigin(url.origin);
    return url;
  }

  // The robots check a URL must pass before it is requested -- the first URL and every redirect hop.
  async function assertAllowed(url) {
    const verdict = robotsVerdict(await robotsFor(url.origin), `${url.pathname}${url.search}`);
    if (!verdict.allowed) throw new DisallowedError({ host: url.hostname, url: url.toString(), rule: verdict.rule });
  }

  // One request, with the pacing, the robots check, the retries and the stop rule around it.
  function assertPrefix(url) {
    if (url.origin !== baseOrigin || !url.pathname.startsWith(postPathPrefix)) throw new Error('outside the declared storefront POST prefix');
  }
  async function request(target, init = {}) {
    // The whole POST policy, in the one place every read passes through. It used to live in
    // `postJson`, which `text`/`json` sail straight past with `{ ...init }`: a caller could POST to
    // any path with any header, which is exactly what the comment at the top of this file says is
    // impossible.
    const method = init.method === undefined ? 'GET' : String(init.method).toUpperCase();
    if (method !== 'GET' && method !== 'POST') throw new Error(`a quick reader sends GET, or POST to the path its contract declares, not ${method}`);
    const url = resolve(target);
    checkOrigin(url.origin);
    if (method === 'POST') {
      if (postPathPrefix) {
        if (postPath || !/^\/storefront\/api\/v1\/[0-9]{1,16}\/$/.test(postPathPrefix)) throw new Error('invalid storefront POST prefix');
        assertPrefix(url);
      } else if (!postPath) throw new Error('this reader declares no POST path; a quick reader posts only to the path its contract declares');
      else if (url.pathname !== postPath) throw new Error(`a quick reader may post only to ${postPath}, not ${url.pathname}`);
    }
    const postHeaders = method === 'POST' ? assertPostHeaders(init.postHeaders || {}) : {};
    const host = url.hostname;
    stats.hosts[host] ||= { requests: 0, blocked: null };
    await assertAllowed(url);
    let attempt = 0;
    for (;;) {
      let release = await pace(url.origin);
      // A redirect is a new request: its target passes the same public-host guard, the same robots
      // rules and the same pace as the first URL, before it is sent. The previous hop's slot is
      // released first, so a same-host redirect waits its turn instead of waiting on itself.
      // (The transport has already checked the hop's address; this adds the reader's own policy.)
      let landedUrl = url;
      const beforeRedirect = async (next) => {
        checkOrigin(next.origin);
        if (singleOrigin) landedUrl = next;
        release(); release = () => {};
        if (method === 'POST' && postPathPrefix) assertPrefix(next);
        await assertAllowed(next);
        release = await pace(next.origin);
        stats.hosts[next.hostname] ||= { requests: 0, blocked: null };
        stats.requests += 1; stats.hosts[next.hostname].requests += 1;
      };
      let response;
      let transport = null;
      try {
        stats.requests += 1; stats.hosts[host].requests += 1;
        response = await fetchImpl(url.toString(), {
          beforeRedirect,
          method,
          ...(method === 'POST' ? { body: init.body } : {}),
          // Exactly these two headers. No Accept-Language: a platform that serves a translated page
          // to a browser stating a preference would import an English rendering of a Hebrew shop,
          // a data-fidelity bug that looks like a successful run. No caller headers, so no reader can
          // send a cookie, a token or an API key through the public path.
          headers: {
            'User-Agent': userAgent,
            Accept: init.accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            ...(method === 'POST' ? { 'Content-Type': 'application/json', ...postHeaders } : {}),
          },
          redirect: 'follow',
          signal: abortAfter(init.timeoutMs || timeoutMs),
          timeoutMs: init.timeoutMs || timeoutMs,
        });
      } catch (error) { transport = error; }
      finally { release(); }

      // Refusals are policy, not transient: a redirect onto a disallowed path is never retried.
      if (transport instanceof DisallowedError || (singleOrigin && (transport instanceof BlockedError || transport?.code === 'SOURCE_ORIGIN_CHANGED'))) throw transport;
      if (transport) {
        if (attempt >= TRANSIENT_BACKOFF_MS.length) throw transport;
        stats.retries += 1; await sleep(TRANSIENT_BACKOFF_MS[attempt]); attempt += 1; continue;
      }

      if (singleOrigin) {
        const landed = new URL(response.url || landedUrl).origin;
        fixed ||= landed;
        checkOrigin(landed);
      }
      const headers = headersObject(response.headers);
      const status = response.status;
      // The body is read before the stop rule is applied: a challenge is often a 200 with an
      // interstitial page, and a 403 body names which edge refused us.
      const text = await safeText(response);
      const signal = blockSignal({ status, headers, bodyText: text });
      if (signal) {
        stats.hosts[host].blocked = { status, signal };
        throw new BlockedError({ host, status, signal, url: url.toString() });
      }
      if (status === 429) {
        const after = retryAfterMs(headers['retry-after'], now());
        if (attempt >= TRANSIENT_BACKOFF_MS.length || (after !== null && after > RETRY_AFTER_MAX_MS)) throw new RateLimitedError({ host, url: url.toString(), retryAfterMs: after });
        stats.retries += 1; stats.waitedMs += after ?? TRANSIENT_BACKOFF_MS[attempt]; await sleep(after ?? TRANSIENT_BACKOFF_MS[attempt]); attempt += 1; continue;
      }
      if (status >= 500 && attempt < TRANSIENT_BACKOFF_MS.length) { stats.retries += 1; await sleep(TRANSIENT_BACKOFF_MS[attempt]); attempt += 1; continue; }
      return { url: response.url || landedUrl.toString(), status, ok: status >= 200 && status < 300, headers, text };
    }
  }

  async function text(target, init = {}) {
    const response = await request(target, { accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8', ...init });
    if (!response.ok) throw new MalformedResponseError({ url: response.url, expected: 'a readable page', detail: `HTTP ${response.status}`, status: response.status });
    return response.text;
  }
  async function json(target, init = {}) {
    const response = await request(target, { accept: 'application/json,text/json;q=0.9,*/*;q=0.1', ...init });
    // A refusing JSON route states its reason in the body on either verb, so the GET path reads it
    // the same way the POST path does rather than reporting a bare status.
    if (!response.ok) throw new MalformedResponseError({ url: response.url, expected: 'JSON', detail: detailFrom(response), status: response.status });
    return parseJsonOrThrow(response.text, response.url);
  }
  // The POST read. Only the contract's own path, only the allow-listed headers, and the same
  // robots, pace and stop rules as every GET above it.
  async function postJson(body, init = {}) {
    const response = await request(init.path ? String(init.path) : postPath || '/', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body ?? {}),
      postHeaders: init.headers || {},
      accept: 'application/json,text/json;q=0.9,*/*;q=0.1',
      ...(init.timeoutMs ? { timeoutMs: init.timeoutMs } : {}),
    });
    if (!response.ok) {
      // A GraphQL endpoint states its own refusals in the body with a 400 or a 500, and that text is
      // the whole diagnosis ("Requested store is not found"). It travels with the error rather than
      // being thrown away for a bare status, which is what the three live stores needed.
      throw new MalformedResponseError({ url: response.url, expected: 'JSON', detail: detailFrom(response), status: response.status });
    }
    return parseJsonOrThrow(response.text, response.url);
  }
  return { request, text, json, postJson, robotsFor, resolve, stats: () => structuredClone(stats), userAgent, origin: baseOrigin, postPath };
}

// The most useful sentence a refusing answer carries: a GraphQL `errors[0].message` when the body is
// JSON, the status alone when it is a WAF's HTML page.
function detailFrom(response) {
  try {
    const parsed = JSON.parse(response.text);
    const message = parsed && Array.isArray(parsed.errors) && parsed.errors[0] && parsed.errors[0].message;
    if (message) return `HTTP ${response.status}: ${String(message).slice(0, 200)}`;
  } catch { /* not JSON: the status is the whole answer */ }
  return `HTTP ${response.status}`;
}

function parseJsonOrThrow(text, url) {
  try { return JSON.parse(text); } catch (error) { throw new MalformedResponseError({ url, expected: 'JSON', detail: error.message }); }
}
async function safeText(response) { try { return await response.text(); } catch { return ''; } }
function headersObject(headers) {
  const out = {};
  if (!headers) return out;
  if (typeof headers.forEach === 'function') headers.forEach((value, key) => { out[String(key).toLowerCase()] = value; });
  else for (const [key, value] of Object.entries(headers)) out[String(key).toLowerCase()] = value;
  return out;
}
function retryAfterMs(value, nowMs = Date.now()) {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - nowMs) : null;
}
// The same guard the WooCommerce reader applies to its source URL: a quick import reads the public
// internet from an operator's machine, so loopback, private and link-local (cloud metadata) hosts are refused.
function publicOrigin(value) {
  const url = new URL(String(value));
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('a public source must use http or https');
  const trusted = String(process.env.RP_TRUSTED_ORIGINS || '').split(',').map((entry) => entry.trim()).filter(Boolean);
  if (!trusted.includes(url.origin) && documentUrlGuard.isPrivateHostname(url.hostname)) throw new Error('a public source must be a public host, not a loopback, private or link-local address');
  return url.origin;
}

module.exports = {
  BROWSER_USER_AGENT, DEFAULT_MAX_REQUESTS_PER_SECOND, RETRY_AFTER_MAX_MS, hardenedFetch,
  BlockedError, DisallowedError, MalformedResponseError, RateLimitedError,
  createReader, blockSignal, parseRobots, robotsVerdict, publicOrigin,
};
