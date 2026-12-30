'use strict';

const { ProbeError } = require('./errors');
const { normalizeUrl } = require('./normalize');
const { fetchProbe, DEFAULT_MAX_REDIRECTS } = require('./transport');
const { runEntityCheck } = require('./entity-check');
const { platformProfile } = require('./platform-profiles');
const sourcePlatforms = require('../source-platforms');

const JSON_ACCEPT = 'application/json, text/json;q=0.9, */*;q=0.1';
const HTML_ACCEPT = 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1';

// A follow-up that declares `singleOrigin` follows redirects only within its own origin: a hop to
// another address is returned as the redirect itself, so the reader sees it and stops.
async function followUp(request, options) {
  const init = { ...options, method: request.method, accept: JSON_ACCEPT };
  if (!request.singleOrigin) return fetchProbe(request.url, init);
  // A Square catalog challenge must end the probe under its original identity.
  if (request.id === 'square-online-catalog') delete init.retryHeaders;
  let current = new URL(request.url);
  for (let hop = 0; ; hop++) {
    const response = await fetchProbe(current.href, { ...init, followRedirects: false });
    if (options.followRedirects === false || hop >= (options.maxRedirects ?? DEFAULT_MAX_REDIRECTS) ||
        ![301, 302, 303, 307, 308].includes(response.status) || !response.headers?.location) return response;
    let next = null;
    try { next = new URL(response.headers.location, current); } catch { next = null; }
    if (!next || next.origin !== current.origin || next.username || next.password) return response;
    current = next;
  }
}

async function detectSource(options = {}) {
  const platformOnly = options.mode === 'platformOnly';
  if (platformOnly && typeof options.fetchImpl !== 'function') {
    throw new ProbeError('internal_error', 'Platform-only detection requires a guarded fetch implementation');
  }
  const budget = platformOnly ? { remaining: 12, exhausted: false } : null;
  const record = options.record || (() => {});
  const normalized = normalizeUrl(options.url);
  const warnings = [];
  const errors = [];
  const fetchOptions = {
    timeoutMs: options.timeoutMs,
    followRedirects: options.followRedirects,
    maxRedirects: options.maxRedirects,
    fetchImpl: options.fetchImpl,
    budget, retryHeaders: platformOnly && options.retryHeaders,
    sleepImpl: options.sleepImpl,
  };

  // `home` first, at the URL as typed: the site may redirect (brand.example -> shop.brand.example),
  // and the platform endpoints live on the origin it lands on. Then the rest, at once, there.
  const homeFetch = await fetchHome(normalized.normalizedUrl, { ...fetchOptions, accept: HTML_ACCEPT, maxBytes: 512 * 1024 }, record, errors);
  const origin = landedOrigin(homeFetch, normalized);
  const requests = sourcePlatforms.probes(origin);
  const rest = await Promise.all(requests.slice(1).map((request) => fetchProbe(request.url, {
    ...fetchOptions,
    method: request.method,
    headers: request.headers,
    body: request.body,
    accept: JSON_ACCEPT,
  })));
  const fetched = [homeFetch, ...rest];

  const answers = {};
  requests.forEach((request, index) => {
    const probe = fetched[index];
    if (index > 0) {
      record(request.id, probe);
      if (probe.transportError) errors.push(makeProbeError(request.id, probe.transportError));
    }
    answers[request.id] = probe.status === null
      ? null
      : { status: probe.status, headers: { ...probe.headers, 'content-type': probe.contentType }, body: probe.bodyText };
  });

  const home = homeFetch;
  const input = { url: home.status !== null ? home.url : normalized.normalizedUrl, answers };
  let incompleteCandidates = false;
  for (const request of sourcePlatforms.followUps(input)) {
    const response = await followUp(request, fetchOptions);
    if (budget?.exhausted && (response.status === null || response.status === 429)) incompleteCandidates = true;
    answers[request.id] = sourcePlatforms.reduceAnswer(request, { url: response.url, status: response.status, body: response.bodyText });
  }
  let verdict = sourcePlatforms.classify({ ...input, mode: options.mode, confirmingBody: platformOnly ? home.bodyText : '' });
  const evidence = verdict.signals.map(signal => ({ type: 'source_platforms', probeId: signalProbe(signal), ok: true, signal }));
  const base = {
    schemaVersion: 1, sourceUrl: normalized.inputUrl,
    inputUrl: normalized.inputUrl, normalizedUrl: normalized.normalizedUrl,
    resolvedUrl: home.status !== null ? home.url : undefined,
    warnings, errors,
  };
  function finish(platform, fields) {
    const entry = sourcePlatforms.platforms.find(p => p.id === platform.id);
    return {
      ...base, ...fields, result: verdict.result,
      platform: { ...platform, id: entry ? platform.id : 'unknown', signals: verdict.signals },
      support: entry ? { ...entry.support } : { quick: false, standard: false },
      ...(budget?.exhausted ? { incomplete: true, reason: 'budget_exhausted' } : {}),
    };
  }

  if (verdict.result === 'blocked') {
    // No answer at all is `unreachable`; an answer that refused, errored or challenged is `blocked`.
    const unreachable = home.status === null;
    warnings.push(unreachable
      ? 'The site did not answer over https or http, so no platform can be proven or ruled out'
      : `The site refused, errored or served a challenge page${home.rateLimited ? ' (rate limited)' : ''}, so no platform can be proven or ruled out`);
    return finish({ id: 'unknown', confidence: 'low', ruleId: unreachable ? 'probe.unreachable' : 'probe.blocked', evidence }, {
      status: 'inconclusive', reachability: unreachable ? 'unreachable' : 'blocked',
    });
  }

  let platform = decide(verdict, evidence);
  const browserRead = isBrowserRead(platform.id);
  let confirmation; let unanswered = false;
  const entityCheck = (verdict.result === 'none' || (!platformOnly && needsEntityCheck(platform.id)))
    ? await runEntityCheck({
      origin,
      home,
      confirm: page => { confirmation = page; },
      platform: platformProfile(platform.id) ? { id: platform.id, ...platformProfile(platform.id) } : null,
      platformOnly,
      async get(id, url, accept, maxBytes) {
        const probe = await fetchProbe(url, { ...fetchOptions, accept, maxBytes });
        record(id, probe);
        if (probe.transportError) errors.push(makeProbeError(id, probe.transportError));
        if (probe.status === null || probe.status === 429 || probe.status >= 500 || (id === 'entity.product' && !probe.ok && ![404, 410].includes(probe.status))) unanswered = true;
        return probe;
      },
    })
    : undefined;
  if (confirmation && (verdict.result === 'none' || browserRead)) {
    const confirmed = sourcePlatforms.classify({ ...input, mode: 'full', confirmingBody: confirmation.body });
    if (confirmed.result !== verdict.result || confirmed.platform !== verdict.platform) {
      verdict = confirmed;
      const sampledReader = confirmed.platform !== 'pagedata' && confirmed.result !== 'none';
      const signals = sampledReader ? confirmed.signals : confirmed.signals.slice(0, 1);
      const probeId = confirmation.url === home.url ? 'home' : 'entity.product';
      platform = decide(confirmed, [...evidence, ...signals.map(signal => ({
        type: 'source_platforms', probeId, ok: true, signal,
      }))]);
    }
  }
  // The browser reader is chosen only once page data is ruled out. A check that got no answer rules nothing out.
  if (!platformOnly && isBrowserRead(verdict.platform) && unanswered) {
    verdict = { result: 'blocked', signals: [...verdict.signals, 'page-data-check-unanswered'] };
    warnings.push('The site did not answer every page-data check, so no reader was chosen; try again later');
    return finish({ id: 'unknown', confidence: 'low', ruleId: 'probe.incomplete', evidence }, { status: 'inconclusive', reachability: 'reachable' });
  }
  if (budget?.exhausted && (verdict.result !== 'supported' || incompleteCandidates)) {
    verdict = { result: 'blocked', signals: [...verdict.signals, 'budget_exhausted'] };
    return finish({ id: 'unknown', confidence: 'low', ruleId: 'probe.incomplete', evidence }, {
      status: 'inconclusive', reachability: 'reachable',
    });
  }
  if (platform.id === 'unknown') warnings.push('Probed the source without proving a known platform');
  return finish(platform, {
    status: 'ok', reachability: 'reachable',
    ...profileOf(platform.id),
    ...(entityCheck ? { entityCheck } : {}),
  });
}

// The entity check runs where the probe has no entity discovery of its own: a site with no platform
// fingerprint, or one on a platform we recognise but don't import. Wix keeps its own discovery.
function needsEntityCheck(platformId) {
  if (platformId === 'unknown') return true;
  if (platformId === 'wix') return false;
  const entry = sourcePlatforms.platforms.find((p) => p.id === platformId);
  if (isBrowserRead(platformId)) return true;
  return Boolean(entry && entry.kind === 'site' && !entry.support.quick && !entry.support.standard);
}

// A platform quick mode reads in a browser, where confirmed page data goes first.
function isBrowserRead(platformId) {
  return Boolean(sourcePlatforms.platforms.find((p) => p.id === platformId)?.rendered);
}

// What the named platform builds and whether it has a public data API, when known.
function profileOf(platformId) {
  const profile = platformProfile(platformId);
  return profile ? { platformProfile: profile } : {};
}

// The home page, over the other scheme as well when the typed one gets no answer at all: some
// sites still serve only http, and some answer https but not http.
async function fetchHome(url, fetchOptions, record, errors) {
  const first = await fetchProbe(url, fetchOptions);
  record('home', first);
  if (first.status !== null) return first;
  errors.push(makeProbeError('home', first.transportError));
  const other = new URL(url);
  other.protocol = other.protocol === 'https:' ? 'http:' : 'https:';
  const second = await fetchProbe(other.toString(), fetchOptions);
  record('home.other-scheme', second);
  if (second.transportError) errors.push(makeProbeError('home.other-scheme', second.transportError));
  return second.status !== null ? second : first;
}

// The origin the home page landed on after redirects, or the typed one when it got no answer.
function landedOrigin(homeFetch, normalized) {
  if (homeFetch.status !== null) {
    try {
      return new URL(homeFetch.url).origin;
    } catch {
      // keep the typed origin
    }
  }
  return normalized.origin.replace(/\/+$/, '');
}

// The module's answer as the probe's platform.
function decide(verdict, evidence) {
  if (verdict.result === 'supported') {
    return { id: verdict.platform, confidence: 'high', ruleId: `${verdict.platform}.source-platforms`, evidence };
  }
  if (verdict.result === 'hint' && verdict.platform) {
    return { id: verdict.platform, confidence: 'medium', ruleId: `${verdict.platform}.source-platforms.hint`, evidence };
  }
  if (verdict.result === 'none' && verdict.platform) {
    // A platform the module recognises without an eligible import verdict.
    return { id: verdict.platform, confidence: 'medium', ruleId: `${verdict.platform}.source-platforms.recognised`, evidence };
  }
  return { id: 'unknown', confidence: 'low', ruleId: 'unknown.no_match', evidence };
}

// Which of the module's requests a signal came from.
function signalProbe(signal) {
  if (signal.startsWith('godaddy-config-')) return signal;
  if (signal === 'square-online-catalog') return signal;
  if (signal === 'products.json') return 'shopify-products';
  if (signal === 'storefront-api') return 'shopify-storefront';
  if (signal === 'wc-store-api') return 'wc-store-products';
  if (signal.startsWith('wp-json')) return 'wp-index';
  if (signal === 'url:csv') return 'url';
  return 'home';
}

function makeProbeError(probeId, message) {
  return {
    probeId,
    code: 'probe_failed',
    message,
  };
}

module.exports = { detectSource, ProbeError };
