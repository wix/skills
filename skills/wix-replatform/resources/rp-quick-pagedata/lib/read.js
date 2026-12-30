'use strict';

// Reading a store's public pages through the shared public reader: GET only, robots.txt obeyed, two
// requests a second, and a stop on a challenge page. Nothing here bypasses it.
//
//   candidates()   the product pages the sitemap lists, in sitemap order, before any is parsed
//   page(path)     one product page -> product-page.js
//   feed()         the blog feed the home page advertises -> feed.js, or null when there is none
//
// The sitemap comes from robots.txt `Sitemap:` lines, else `/sitemap.xml`, following sitemap indexes,
// up to SITEMAP_URL_LIMIT addresses. Candidate product pages are those listed in a sitemap whose own
// address names `product` or `shop`; in a store with no such sitemap, those under the leading path
// segment of the confirmed product page (for example `/products/`). Nothing else is guessed.
const publicRead = require('../../rp-quick-runtime/lib/public-read.js');
const productPage = require('./product-page.js');
const feedLib = require('./feed.js');

const SITEMAP = '/sitemap.xml';
const SITEMAP_URL_LIMIT = 20000;
const SITEMAP_DEPTH = 3;
const PRODUCT_SITEMAP = /product|shop/i;
// A block or a rate limit stops the read (it resumes later); anything else about one page is that page's.
const STOPS = ['SOURCE_BLOCKED', 'SOURCE_RATE_LIMITED'];

const host = (value) => { try { return new URL(value).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };
const locs = (xml) => [...String(xml).matchAll(/<loc>\s*(?:<!\[CDATA\[)?([^<\]]+?)(?:\]\]>)?\s*<\/loc>/g)].map((match) => productPage.unescapeHtml(match[1].trim()));

function createPageDataReader(sourceUrl, options = {}) {
  const reader = publicRead.createReader({ origin: sourceUrl, ...options });
  // Reuse successful GETs across platform, confirmation and trial only.
  if (options.cacheReads) {
    const cache = new Map();
    const request = reader.request;
    reader.request = async (target, init = {}) => {
      const key = new URL(target, sourceUrl).href;
      if (init.method && init.method !== 'GET') return request(target, init);
      if (cache.has(key)) return cache.get(key);
      const response = await request(target, init);
      if (response.ok) cache.set(key, response);
      return response;
    };
    reader.text = async target => {
      const response = await reader.request(target);
      if (!response.ok) throw new publicRead.MalformedResponseError({ url: response.url, expected: 'a readable page', status: response.status });
      return response.text;
    };
  }
  const siteHost = host(sourceUrl);
  // Same store, with or without `www.`; any other host is not this store's page.
  const local = (url) => host(url) === siteHost;
  const pathOf = (url) => { const parsed = new URL(url, sourceUrl); return `${parsed.pathname}${parsed.search}`; };

  // Every sitemap the store lists, each with the page addresses it holds, in the order listed.
  async function sitemaps() {
    let roots = [];
    try {
      roots = String(await reader.text('/robots.txt')).split(/\r?\n/)
        .map((line) => (line.match(/^\s*sitemap\s*:\s*(\S+)/i) || [])[1]).filter(Boolean).filter(local);
    } catch (error) { if (error && STOPS.includes(error.code)) throw error; }
    if (!roots.length) roots = [new URL(SITEMAP, sourceUrl).toString()];
    const out = []; const seen = new Set(); let total = 0;
    const visit = async (url, depth) => {
      if (seen.has(url) || total >= SITEMAP_URL_LIMIT) return;
      seen.add(url);
      const xml = String(await reader.text(pathOf(url)));
      if (/<sitemapindex[\s>]/.test(xml)) {
        if (depth >= SITEMAP_DEPTH) return;
        for (const child of locs(xml).filter(local)) await visit(child, depth + 1);
        return;
      }
      if (!/<urlset[\s>]/.test(xml)) throw new publicRead.MalformedResponseError({ url, expected: 'a sitemap' });
      const urls = locs(xml).filter(local).slice(0, SITEMAP_URL_LIMIT - total);
      total += urls.length;
      out.push({ sitemap: url, urls });
    };
    for (const root of roots) await visit(root, 0);
    return out;
  }

  // The candidate product pages, as paths, in sitemap order and each once.
  async function candidates({ productUrl = null } = {}) {
    const maps = await sitemaps();
    const named = maps.filter((entry) => PRODUCT_SITEMAP.test(new URL(entry.sitemap).pathname));
    let urls = named.flatMap((entry) => entry.urls);
    let source = 'product-sitemap';
    if (!named.length && productUrl) {
      const segment = new URL(productUrl, sourceUrl).pathname.split('/').filter(Boolean)[0];
      if (segment) urls = maps.flatMap((entry) => entry.urls).filter((url) => new URL(url).pathname.startsWith(`/${segment}/`));
      source = `path:/${segment}/`;
    }
    // A page is its path AND its query: `/product?id=1` and `/product?id=2` are two products.
    const paths = [...new Set(urls.map((url) => pathOf(url)).filter((locator) => locator !== '/'))];
    return { paths, source, sitemaps: maps.map((entry) => ({ sitemap: entry.sitemap, urls: entry.urls.length })) };
  }

  // One product page. An unreadable page (404, an error page) is a page set aside; a block or a rate
  // limit stops the read, so the run resumes later instead of recording the whole store as unreadable.
  async function page(pathname) {
    const url = new URL(pathname, sourceUrl).toString();
    let html;
    try { html = await reader.text(pathname); } catch (error) {
      if (error && STOPS.includes(error.code)) throw error;
      return { note: { sourceId: pathname, url, kind: 'product', reason: 'unreadable', detail: `the page could not be read: ${error && error.message ? error.message : error}` } };
    }
    return { ...productPage.productFromPage(html, url), ...require('./storefronts').evidence(html, url) };
  }

  // The blog: `{ url, posts, categories }`, or null when the home page advertises no feed on this store.
  // A feed the home page advertises that cannot be read throws with its address (`error.feedUrl`).
  async function feed() {
    const home = String(await reader.text('/'));
    const url = feedLib.feedLink(home, sourceUrl);
    if (!url || !local(url)) return null;
    try {
      const parsed = feedLib.parseFeed(await reader.text(pathOf(url)));
      if (!parsed) throw new publicRead.MalformedResponseError({ url, expected: 'an RSS or Atom feed' });
      return { url, ...parsed };
    } catch (error) {
      if (error && typeof error === 'object') error.feedUrl = url;
      throw error;
    }
  }

  // The language the home page declares (`<html lang>`), or null.
  async function language() {
    const lang = (String(await reader.text('/')).match(/<html\b[^>]*\blang\s*=\s*["']?([A-Za-z]{2,3}(?:[-_][A-Za-z0-9]+)?)/i) || [])[1];
    return lang ? lang.replace('_', '-') : null;
  }

  return { reader, sitemaps, candidates, page, feed, language };
}

module.exports = { createPageDataReader, locs, SITEMAP, SITEMAP_URL_LIMIT };
