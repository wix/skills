'use strict';

// Fetches what the entity check reads and runs it. At most: the home page again (when the probe's
// 512 KB read cut it off), robots.txt, a default sitemap attempt, two root sitemaps, three child sitemaps, one contact page and
// one product page, in four rounds after the home page.

const {
  checkEntities, contactPageUrl, productPageUrl, parseSitemap, robotsSitemaps, pickChildSitemaps,
} = require('./entities');

const SITEMAP_BYTES = 1024 * 1024;
const PAGE_BYTES = 512 * 1024;
const MAX_ROOT_SITEMAPS = 2;
const MAX_CHILD_SITEMAPS = 3;
const HTML_ACCEPT = 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1';
const XML_ACCEPT = 'application/xml,text/xml;q=0.9,*/*;q=0.1';

async function runEntityCheck({ origin, home, platform, get, confirm = () => {}, serial = false, platformOnly = false }) {
  // Installed reads share a single pace and must stop immediately on a challenge.
  async function batch(tasks) {
    if (!serial) return Promise.all(tasks.map(task => task()));
    const results = [];
    for (const task of tasks) results.push(await task());
    return results;
  }
  // Round 1: robots.txt, the conventional sitemap, the whole home page when the probe's read was
  // cut off (a booking link or form in the footer), then the contact page it links.
  // The contact page is known now unless the link may sit in the part of the home page not yet read.
  const readHome = { url: home.url, body: home.bodyText };
  const earlyContact = platformOnly ? null : contactPageUrl(readHome) || (home.bodyTruncated ? null : `${origin}/contact`);
  const [robots, defaultSitemap, fullHome, early] = await batch([
    () => get('entity.robots', `${origin}/robots.txt`, 'text/plain,*/*;q=0.1'),
    () => get('entity.sitemap', `${origin}/sitemap.xml`, XML_ACCEPT, SITEMAP_BYTES),
    () => !platformOnly && home.bodyTruncated ? get('entity.home', home.url, HTML_ACCEPT, PAGE_BYTES) : null,
    () => earlyContact ? get('entity.contact', earlyContact, HTML_ACCEPT, PAGE_BYTES) : null,
  ]);
  const homePage = fullHome && fullHome.ok && fullHome.bodyText.length > home.bodyText.length
    ? { url: fullHome.url, body: fullHome.bodyText }
    : readHome;
  const contact = platformOnly ? null : early || await get('entity.contact', contactPageUrl(homePage) || `${origin}/contact`, HTML_ACCEPT, PAGE_BYTES);

  // Round 2: a sitemap robots.txt names, when the conventional one is not a sitemap.
  const roots = [];
  if (isSitemap(defaultSitemap)) roots.push(defaultSitemap);
  const named = robotsSitemaps(okBody(robots)).filter((url) => url !== `${origin}/sitemap.xml`);
  const missing = platformOnly ? [] : named.slice(0, Math.max(0, MAX_ROOT_SITEMAPS - roots.length));
  roots.push(...(await batch(missing.map((url, i) => () => get(`entity.sitemap.robots${i + 1}`, url, XML_ACCEPT, SITEMAP_BYTES)))).filter(isSitemap));

  // Round 3: the child sitemaps of an index, products first.
  const entries = [];
  let truncated = false;
  const childLocs = [];
  for (const root of roots) {
    const parsed = parseSitemap(root.bodyText);
    truncated = truncated || root.bodyTruncated;
    if (parsed.kind === 'index') childLocs.push(...parsed.locs);
    else entries.push(...parsed.locs.map((url) => ({ url, sitemap: root.url })));
  }
  const children = await batch(pickChildSitemaps([...new Set(childLocs)], platformOnly ? 1 : MAX_CHILD_SITEMAPS)
    .map((url, i) => () => get(`entity.sitemap.child${i + 1}`, url, XML_ACCEPT, SITEMAP_BYTES)));
  for (const child of children.filter(isSitemap)) {
    truncated = truncated || child.bodyTruncated;
    entries.push(...parseSitemap(child.bodyText).locs.map((url) => ({ url, sitemap: child.url })));
  }
  const sitemap = { entries, truncated, read: roots.length + children.filter(isSitemap).length };

  // Round 4: one product page, when the home page shows no priced product of its own.
  if (platformOnly) {
    const url = productPageUrl(homePage, sitemap);
    if (url) {
      const probe = await get('entity.product', url, HTML_ACCEPT, PAGE_BYTES);
      if (probe.ok) confirm({ url: probe.url, body: probe.bodyText });
    }
    return;
  }
  const contactPage = contact.ok ? { url: contact.url, body: contact.bodyText } : null;
  const first = checkEntities({ home: homePage, contact: contactPage, sitemap, platform });
  let productPage = null;
  const store = first.entities.find((e) => e.entity === 'store');
  const homePriced = store.evidence.some((e) => e.source === 'home' && e.result === 'confirmed');
  const productUrl = homePriced ? null : productPageUrl(homePage, sitemap);
  if (productUrl) {
    const probe = await get('entity.product', productUrl, HTML_ACCEPT, PAGE_BYTES);
    if (probe.ok) productPage = { url: probe.url, body: probe.bodyText };
  }
  const finalResult = productPage ? checkEntities({ home: homePage, contact: contactPage, productPage, sitemap, platform }) : first;

  // An unpriced sample can identify a platform without confirming a store.
  if (homePriced) confirm(homePage);
  else if (productPage) confirm(productPage);
  const read = ['home'];
  if (sitemap.read > 0) read.push('sitemap');
  if (contactPage) read.push('contact');
  if (productPage) read.push('product-page');
  return {
    ...finalResult,
    read,
    sitemapUrls: entries.length,
    ...(truncated ? { sitemapTruncated: true } : {}),
  };
}

function okBody(probe) {
  return probe && probe.ok ? probe.bodyText : '';
}

function isSitemap(probe) {
  return Boolean(probe && probe.ok && parseSitemap(probe.bodyText).kind !== 'unknown');
}

module.exports = { runEntityCheck };
