'use strict';

// Read-only source HTTP boundary shared by quick WordPress and WooCommerce. Validate every DNS
// answer, connect to that validated address, and re-check each redirect. Trust is per exact origin;
// trusting a local fixture does not grant its redirects access to other private services.
const dns = require('node:dns');
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const zlib = require('node:zlib');
const { isPrivateHostname, isGlobalUnicastAddress } = require('./document-url-guard.js');

const DEFAULT_MAX_RESPONSE_BYTES = 16 * 1024 * 1024;

// Keep connection reuse without sharing a pool across different validated DNS answers.
const httpAgent = new class extends http.Agent {
  getName(options) { return `${super.getName(options)}:${options.pinnedAddress}`; }
}({ keepAlive: true });
const httpsAgent = new class extends https.Agent {
  getName(options) { return `${super.getName(options)}:${options.pinnedAddress}`; }
}({ keepAlive: true });

function trustedOrigins() {
  return String(process.env.RP_TRUSTED_ORIGINS || '').split(',').map((entry) => entry.trim()).filter(Boolean);
}

function sourceUrl(value, trusted = trustedOrigins()) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('sourceUrl must use http or https');
  if (url.username || url.password) throw new Error('sourceUrl must not contain credentials');
  if (!trusted.includes(url.origin) && isPrivateHostname(url.hostname)) throw new Error('sourceUrl must be a public host, not a loopback, private or link-local address');
  return url;
}

// HTTP's lookup hook pins the connection while leaving Host and HTTPS certificate verification
// bound to the source hostname. No global fetch or proxy can silently resolve it a second time.
//
// `method`/`body` exist for one reason: a public API that answers only over POST (Magento's
// `/graphql` is the first). The body is sent on the pinned connection like any other request, and
// every check above it -- DNS validation, the private-address refusal, the redirect re-check -- is
// unchanged. A POST here is still a read: it carries no credential, and the caller's own policy
// decides which single path may be posted to.
function pinnedGet(url, { address, family, accept, signal, bodyLimit, maxResponseBytes, headers: extraHeaders = {}, method = 'GET', body = null }) {
  const client = url.protocol === 'https:' ? https : http;
  const payload = body === null || body === undefined ? null : Buffer.from(String(body), 'utf8');
  const verb = String(method).toUpperCase();
  // A GET keeps the exact call it always made (`client.get`, which ends the request itself); only a
  // request with a body needs `client.request`. Same options, same pinning, one code path each.
  // A GET with no body keeps the exact call it always made (`client.get`, which ends the request
  // itself); anything else goes through `client.request` and is ended below.
  const bare = verb === 'GET' && !payload;
  const send = bare ? client.get.bind(client) : client.request.bind(client);
  return new Promise((resolve, reject) => {
    const request = send(url, {
      ...(verb === 'GET' && !payload ? {} : { method: verb }),
      agent: url.protocol === 'https:' ? httpsAgent : httpAgent,
      // This is a pool key only. `lookup` pins the remote address; `sourceAddress` would instead
      // try to bind that remote IP locally and fail with EADDRNOTAVAIL.
      pinnedAddress: address,
      signal,
      // `extraHeaders` is how a caller states who it is -- a quick-mode reader sends the browser
      // User-Agent it declares, because several public storefronts refuse a request that names no
      // browser. It can add headers, never replace the two this boundary sets.
      headers: { ...extraHeaders, accept, 'accept-encoding': 'identity', ...(payload ? { 'content-length': payload.length } : {}) },
      lookup: (_host, options, callback) => options?.all
        ? callback(null, [{ address, family }]) : callback(null, address, family),
    }, (response) => {
      const status = response.statusCode || 0;
      const headers = new Headers();
      for (const [key, value] of Object.entries(response.headers)) if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      if ([301, 302, 303, 307, 308].includes(status)) {
        response.destroy();
        resolve({ status, headers });
        return;
      }
      // Match fetch's decoding even if the source ignores Accept-Encoding: identity.
      const encoding = response.headers['content-encoding'];
      const decoder = encoding === 'gzip' ? zlib.createGunzip() : encoding === 'deflate' ? zlib.createInflate() : encoding === 'br' ? zlib.createBrotliDecompress() : null;
      const body = decoder ? response.pipe(decoder) : response;
      const chunks = [];
      let settled = false;
      const bodyResult = (buffer, extra = {}) => ({
        status,
        headers,
        ...extra,
        text: async () => buffer.toString('utf8'),
        arrayBuffer: async () => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
      });
      const fail = (error) => {
        if (settled) return;
        settled = true;
        decoder?.destroy();
        response.destroy();
        reject(error);
      };
      response.on('error', fail);
      body.on('error', fail);
      // Apply the caller's limit to decoded bytes, before buffering a whole response.
      const limit = bodyLimit?.(headers.get('content-type') || '');
      let bytes = 0;
      body.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes > maxResponseBytes) {
          fail(new Error(`source response exceeds ${maxResponseBytes} bytes`));
          return;
        }
        if (limit == null || bytes <= limit) {
          chunks.push(chunk);
          return;
        }
        chunks.push(chunk.subarray(0, chunk.length - (bytes - limit)));
        settled = true;
        resolve(bodyResult(Buffer.concat(chunks), { truncated: true, bytes }));
        decoder?.destroy();
        response.destroy();
      });
      body.on('end', () => {
        if (settled) return;
        settled = true;
        resolve(bodyResult(Buffer.concat(chunks, bytes)));
      });
    });
    request.on('error', reject);
    // `client.request` does not end the request, and one that is never ended simply hangs until the
    // timeout -- with the reader's retry loop paying that wait again on every attempt.
    if (!bare) { if (payload) request.write(payload); request.end(); }
  });
}

async function fetchPublicSource(value, {
  accept = 'application/json',
  headers = {},
  method = 'GET',
  body = null,
  lookup = dns.promises.lookup,
  transport = pinnedGet,
  trusted = trustedOrigins(),
  timeoutMs = 15000,
  maxRedirects = 5,
  followRedirects = true,
  bodyLimit = null,
  maxResponseBytes = DEFAULT_MAX_RESPONSE_BYTES,
  // Called with each redirect target, after its address is validated and before it is requested. A
  // crawler applies its own policy here (robots, pace) and throws to refuse the hop; this boundary's
  // own checks still run first and are never replaced.
  beforeRedirect = null,
} = {}) {
  if (!Number.isSafeInteger(maxResponseBytes) || maxResponseBytes <= 0) throw new Error('maxResponseBytes must be a positive integer');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('source request timed out')), timeoutMs);
  const { signal } = controller;
  const aborted = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  async function read() {
    let url = sourceUrl(value, trusted);
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      // Includes redirect URLs; a trust exception on the preceding hop never carries forward.
      url = sourceUrl(url, trusted);
      const host = url.hostname.replace(/^\[|\]$/g, '');
      const literalFamily = net.isIP(host);
      const addresses = literalFamily ? [{ address: host, family: literalFamily }] : await lookup(host, { all: true });
      signal.throwIfAborted();
      if (!Array.isArray(addresses) || !addresses.length
        || addresses.some((entry) => !net.isIP(entry?.address)
          || (!trusted.includes(url.origin) && !isGlobalUnicastAddress(entry.address)))) {
        throw new Error('sourceUrl resolves to a private or non-public address');
      }
      const { address } = addresses[0];
      if (hop > 0 && beforeRedirect) { await beforeRedirect(new URL(url.toString()), { hop }); signal.throwIfAborted(); }
      const response = await transport(url, { address, family: net.isIP(address), accept, signal, headers, method, body, bodyLimit, maxResponseBytes });
      signal.throwIfAborted();
      if (followRedirects && [301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) throw new Error('source redirect has no location');
        if (hop === maxRedirects) throw new Error('too many source redirects');
        // A redirected POST is not followed: re-sending a body to wherever a host points us is how a
        // read turns into a write somewhere nobody reviewed. The caller is told instead.
        if (String(method).toUpperCase() !== 'GET') throw new Error(`source redirected a ${String(method).toUpperCase()}; quick mode does not re-send a body to a redirect target`);
        url = new URL(location, url);
        continue;
      }
      return { ...response, url: url.href, ok: response.status >= 200 && response.status < 300 };
    }
  }
  try { return await Promise.race([read(), aborted]); }
  finally { clearTimeout(timer); }
}

module.exports = { sourceUrl, fetchPublicSource };
