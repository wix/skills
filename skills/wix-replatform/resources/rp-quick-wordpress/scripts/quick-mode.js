#!/usr/bin/env node
'use strict';

// Public-only, read-only quick import of a WordPress site with no store: its blog categories, tags and
// posts. It runs the WooCommerce quick adapter's commands with this folder's contract (the blog entities
// only). What it adds is the store gate before preflight and a regional read with no store in it.
const path = require('node:path');

const woo = require('../../rp-quick-woocommerce/scripts/quick-mode.js');
const sourceRegional = require('../../../lib/source-regional.js');
const { fetchPublicSource } = require('../../../lib/public-source-fetch.js');
const { BROWSER_USER_AGENT } = require('../../rp-quick-runtime/lib/public-read.js');
const { buildQuickWordPressRegional } = require('../../rp-source-wordpress/lib/regional-capture.js');
const { wordpressComSite, wpRestUrl, WPCOM_PUBLIC_API } = require('../../rp-source-wordpress/lib/wp-http.js');

const CONTRACT_PATH = path.join(__dirname, '..', 'quick-mode.json');
const STORE_API_ROUTE = '/wp-json/wc/store/v1/products?per_page=1';

async function get(url) {
  try {
    const response = await fetchPublicSource(url, { headers: { 'User-Agent': BROWSER_USER_AGENT } });
    let body = null;
    try { body = JSON.parse(await response.text()); } catch { /* not JSON */ }
    return { status: response.status, ok: response.ok, body };
  } catch { return { status: 0, ok: false, body: null }; }
}

// The store gate. The REST index lists the API namespaces the site's plugins register; any `wc/` one is
// WooCommerce, so the site is a store and this adapter does not apply. The index decides: a store call
// that fails never means "no store". The store call is read only to say whether a store it found can
// be read by the WooCommerce quick import.
async function storeGate(sourceUrl) {
  const url = woo.storeUrl(sourceUrl, '/wp-json/').toString();
  const index = await get(url);
  const namespaces = index.ok && index.body && Array.isArray(index.body.namespaces) ? index.body.namespaces.map(String) : null;
  const check = { id: 'store-gate', route: '/wp-json/', url, status: index.status };
  // A `*.wordpress.com` site serves no REST index of its own and cannot run plugins, so it has no
  // store; its blog is read from WordPress.com's public API (see wpRestUrl in wp-http.js).
  if (!namespaces && wordpressComSite(sourceUrl)) {
    const apiUrl = wpRestUrl(sourceUrl, '/wp/v2/posts?per_page=1').toString();
    const api = await get(apiUrl);
    if (api.ok && Array.isArray(api.body)) return { ...check, ok: true, api: WPCOM_PUBLIC_API };
    return { ...check, ok: false, apiUrl, apiStatus: api.status, message: `the source is hosted on WordPress.com, and WordPress.com's public API ${apiUrl} could not be read (${api.status || 'no answer'}); nothing was imported` };
  }
  if (!namespaces) return { ...check, ok: false, message: `the WordPress REST index ${url} could not be read (${index.status || 'no answer'}${index.ok ? ', no namespaces list' : ''}); this source stays on the standard path` };
  const storeNamespaces = namespaces.filter((name) => name.startsWith('wc/'));
  if (!storeNamespaces.length) return { ...check, ok: true, namespaces };
  const storeUrl = woo.storeUrl(sourceUrl, STORE_API_ROUTE).toString();
  const store = await get(storeUrl);
  return {
    ...check, ok: false, namespaces, storeNamespaces, storeStatus: store.status,
    message: store.ok
      ? `the source is a WooCommerce store (${storeNamespaces.join(', ')}): run the WooCommerce quick import (--platform woocommerce) or the standard path`
      : `the source is a WooCommerce store (${storeNamespaces.join(', ')}) whose store API answered ${store.status || 'nothing'} at ${storeUrl}: it cannot be read, and nothing was imported`,
  };
}

// Currency and time zone are not public without a store; the language comes from the home page.
async function captureRegional(projectDir, sourceUrl, generatedAt) {
  const page = await woo.readPublic(woo.storeUrl(sourceUrl, '/'), 'text/html', (html) => ({ html }));
  return sourceRegional.writeSourceRegional(projectDir, buildQuickWordPressRegional({ page, generatedAt }));
}

// The public REST API can return password-protected post shells. Exclude them before extraction
// counts and again before writes, including when resuming an extraction made by an older adapter.
function includeRecord(entity, row) {
  return entity !== 'post' || (row?.content?.protected !== true && row?.excerpt?.protected !== true
    && !row?.password && (!row?.status || row.status === 'publish'));
}

const WORDPRESS = Object.freeze({ platform: 'wordpress', label: 'WordPress', contractPath: CONTRACT_PATH, contract: require(CONTRACT_PATH), gate: storeGate, captureRegional, includeRecord });

if (require.main === module) woo.cli(WORDPRESS);

module.exports = {
  WORDPRESS,
  storeGate,
  preflight: (projectDir) => woo.preflight(projectDir, WORDPRESS),
  plan: (projectDir) => woo.plan(projectDir, WORDPRESS),
  extract: (projectDir) => woo.extract(projectDir, WORDPRESS),
  importData: (projectDir) => woo.importData(projectDir, WORDPRESS),
};
