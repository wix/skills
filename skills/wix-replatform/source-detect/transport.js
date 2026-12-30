'use strict';

const { ProbeError } = require('./errors');

const DEFAULT_TIMEOUT_MS = 4000;
const DEFAULT_MAX_REDIRECTS = 3;
const HTML_LIMIT_BYTES = 64 * 1024;
const USER_AGENT = 'replatform-probe/0.0.0';
// A 429 is retried this many times, after Retry-After (capped) or a short default wait.
const RATE_LIMIT_RETRIES = 2;
const RATE_LIMIT_DEFAULT_WAIT_MS = 1000;
const RATE_LIMIT_MAX_WAIT_MS = 5000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchProbe(url, options = {}) {
  const wait = options.sleepImpl || sleep;
  let probe;
  for (let attempt = 0; ; attempt += 1) {
    probe = await fetchOnce(url, options);
    if (options.retryHeaders) {
      // The guarded service can supply one alternate user agent instead of the normal retries.
      if (attempt || ![403, 429].includes(probe.status)) break;
      options = { ...options, headers: { ...options.headers, ...options.retryHeaders } };
      continue;
    }
    if (probe.status !== 429 || attempt >= RATE_LIMIT_RETRIES) break;
    if (options.budget && !options.budget.remaining) {
      options.budget.exhausted = true;
      break;
    }
    await wait(rateLimitWait(probe.headers['retry-after'], attempt));
  }
  if (probe.status === 429) probe.rateLimited = true;

  return probe;
}

function rateLimitWait(retryAfter, attempt) {
  const seconds = Number.parseInt(retryAfter, 10);
  const ms = Number.isInteger(seconds) && seconds >= 0 ? seconds * 1000 : RATE_LIMIT_DEFAULT_WAIT_MS * (attempt + 1);
  return Math.min(ms, RATE_LIMIT_MAX_WAIT_MS);
}

function requestOptions(options) {
  return {
    method: options.method || 'GET',
    headers: { accept: options.accept || '*/*', 'user-agent': USER_AGENT, ...(options.headers || {}) },
    body: options.body,
    timeoutMs: options.timeoutMs || DEFAULT_TIMEOUT_MS,
    followRedirects: options.followRedirects !== false,
    maxRedirects: options.maxRedirects || DEFAULT_MAX_REDIRECTS,
    maxBytes: options.maxBytes || null,
    pickLimit: pickDefaultLimit,
  };
}

// Installed detection has no private fixture exemptions. The shared transport owns the
// deadline across DNS, pinned redirects and streaming decompression. Keep this dependency
// local so callers supplying their own guarded transport can copy just the detector.
async function fetchInstalled(url, options) {
  const { fetchPublicSource } = require('../lib/public-source-fetch');
  const { method, headers, body, timeoutMs, followRedirects } = requestOptions(options);
  const response = await fetchPublicSource(url, {
    trusted: [], method, headers, accept: headers.accept, body, timeoutMs, followRedirects,
    maxRedirects: options.maxRedirects ?? DEFAULT_MAX_REDIRECTS,
    bodyLimit: type => options.maxBytes || pickDefaultLimit(type),
  });
  const bodyText = await response.text?.() || '';
  return {
    ok: response.ok,
    status: response.status,
    contentType: response.headers.get('content-type') || '',
    headers: extractHeaders(response.headers),
    bodyText,
    bodyBytes: response.bytes ?? Buffer.byteLength(bodyText),
    bodyTruncated: !!response.truncated,
    requestedUrl: url,
    url: response.url,
  };
}

async function fetchOnce(url, options = {}) {
  const { fetchImpl } = options;
  if (fetchImpl != null && typeof fetchImpl !== 'function') {
    throw new ProbeError('internal_error', 'Fetch implementation is not available');
  }

  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  let timer;
  try {
    if (!fetchImpl) return await fetchInstalled(url, options);
    const controller = new AbortController();
    timer = setTimeout(() => controller.abort(), timeoutMs);
    const { budget } = options;
    const init = {
      method: options.method || 'GET',
      headers: requestOptions(options).headers,
      ...(options.body !== undefined ? { body: options.body } : {}),
      redirect: budget || options.followRedirects === false ? 'manual' : 'follow',
      signal: controller.signal,
    };
    let destination = url;
    let response;
    for (let hop = 0; ; hop++) {
      // Injected transports must make one guarded send, without hidden retries or redirects.
      if (budget && !budget.remaining) {
        budget.exhausted = true;
        throw new Error('budget_exhausted');
      }
      if (budget) budget.remaining--;
      response = await fetchImpl(destination, init);
      if (!budget || options.followRedirects === false || ![301, 302, 303, 307, 308].includes(response.status)) break;
      const location = response.headers.get('location');
      if (!location) break;
      await response.body?.cancel?.();
      if (hop >= (options.maxRedirects ?? DEFAULT_MAX_REDIRECTS)) throw new Error('too_many_redirects');
      const next = new URL(location, destination);
      if (!['http:', 'https:'].includes(next.protocol)) throw new Error('invalid_redirect');
      if (response.status === 303 || ([301, 302].includes(response.status) && init.method === 'POST')) {
        init.method = 'GET';
        delete init.body;
        delete init.headers['content-type'];
      }
      destination = next.href;
    }

    const contentType = response.headers.get('content-type') || '';
    const maxBytes = options.maxBytes || pickDefaultLimit(contentType);
    const bodyResult = await readBodyText(response, maxBytes);

    return {
      ok: response.ok,
      status: response.status,
      contentType,
      headers: extractHeaders(response.headers),
      bodyText: bodyResult.text,
      bodyBytes: bodyResult.bytesRead,
      bodyTruncated: bodyResult.truncated,
      requestedUrl: url,
      url: response.url || destination,
    };
  } catch (error) {
    if (error && (error.name === 'AbortError' || error.message === 'source request timed out')) {
      return {
        ok: false,
        status: null,
        contentType: '',
        headers: {},
        bodyText: '',
        bodyBytes: 0,
        bodyTruncated: false,
        requestedUrl: url,
        url,
        transportError: `timeout_after_${timeoutMs}ms`,
        timedOut: true,
      };
    }

    return {
      ok: false,
      status: null,
      contentType: '',
      headers: {},
      bodyText: '',
      bodyBytes: 0,
      bodyTruncated: false,
      requestedUrl: url,
      url,
      transportError: describeFetchError(error),
    };
  } finally {
    clearTimeout(timer);
  }
}

// undici reports every network failure as "fetch failed"; the reason is on `cause`.
function describeFetchError(error) {
  if (!error) return 'fetch_failed';
  const message = error.message || 'fetch_failed';
  const cause = error.cause && (error.cause.code || error.cause.message);
  return cause && message === 'fetch failed' ? `fetch failed: ${cause}` : message;
}

function pickDefaultLimit(contentType) {
  if (contentType.includes('json')) {
    return null;
  }

  return HTML_LIMIT_BYTES;
}

async function readBodyText(response, maxBytes) {
  if (maxBytes == null) {
    const text = await response.text();
    return {
      text,
      bytesRead: text.length,
      truncated: false,
    };
  }

  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text();
    return {
      text: text.length > maxBytes ? text.slice(0, maxBytes) : text,
      bytesRead: text.length,
      truncated: text.length > maxBytes,
    };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytesRead = 0;
  let text = '';
  let truncated = false;

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }

    bytesRead += value.byteLength;
    if (bytesRead > maxBytes) {
      text += decoder.decode(value.subarray(0, Math.max(0, value.byteLength - (bytesRead - maxBytes))), {
        stream: true,
      });
      truncated = true;
      if (typeof reader.cancel === 'function') {
        await reader.cancel();
      }
      break;
    }

    text += decoder.decode(value, { stream: true });
  }

  text += decoder.decode();
  return {
    text,
    bytesRead,
    truncated,
  };
}

// Every response header (the source-platforms rules read several), with Set-Cookie as one joined
// string so cookie signals survive.
function extractHeaders(headers) {
  const result = {};
  headers.forEach((value, name) => {
    result[name.toLowerCase()] = value;
  });
  if (typeof headers.getSetCookie === 'function') {
    const cookies = headers.getSetCookie();
    if (cookies.length > 0) result['set-cookie'] = cookies.join('; ');
  }
  return result;
}

module.exports = {
  DEFAULT_MAX_REDIRECTS,
  DEFAULT_TIMEOUT_MS,
  HTML_LIMIT_BYTES,
  fetchProbe,
};
