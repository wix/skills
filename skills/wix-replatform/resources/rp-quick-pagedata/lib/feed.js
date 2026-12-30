'use strict';

// The site's blog feed -> posts and blog categories in the shared quick source shape, the way the
// Squarespace reader builds them. Pure: no network.
//
// The feed is the one the home page advertises (`<link rel="alternate">` of type RSS or Atom); the
// first one wins, and no address is guessed. RSS 2.0 (with `content:encoded`) and Atom (RFC 4287)
// are read. A feed usually carries only the newest posts: the import reports how many it held, and
// the merchant compares that with the old blog (owner-accepted).
const shape = require('../../rp-quick-runtime/lib/source-shape.js');
const { unescapeHtml } = require('./product-page.js');

const FEED_TYPES = ['application/rss+xml', 'application/atom+xml'];

function attributes(tag) {
  const out = {};
  for (const match of String(tag).matchAll(/([A-Za-z_:][-\w:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) out[match[1].toLowerCase()] ??= match[2] ?? match[3] ?? match[4] ?? '';
  return out;
}

// The feed address the home page advertises, absolute, or null.
function feedLink(homeHtml, baseUrl) {
  for (const match of String(homeHtml).matchAll(/<link\b[^>]*>/gi)) {
    const attrs = attributes(match[0]);
    const rel = String(attrs.rel || '').toLowerCase().split(/\s+/);
    if (!rel.includes('alternate') || !FEED_TYPES.includes(String(attrs.type || '').toLowerCase()) || !attrs.href) continue;
    try { return new URL(unescapeHtml(attrs.href), baseUrl).toString(); } catch { /* an unusable address is no feed */ }
  }
  return null;
}

const cdata = (value) => String(value).replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1');
// An element's text: CDATA as written, otherwise entity-escaped markup decoded once.
function field(xml, name) {
  const found = String(xml).match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  if (!found) return undefined;
  const raw = found[1];
  const value = /^\s*<!\[CDATA\[/.test(raw) ? cdata(raw) : unescapeHtml(raw);
  return value.trim() || undefined;
}
const slugOf = (link) => { try { return decodeURIComponent(new URL(link).pathname.split('/').filter(Boolean).pop() || '') || undefined; } catch { return undefined; } };

// `{ posts, categories }`, or null when the text is not a feed at all.
function parseFeed(xml) {
  const text = String(xml || '');
  const posts = [];
  if (/<rss[\s>]|<channel[\s>]/.test(text)) {
    for (const item of text.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/g)) {
      const body = item[1];
      const link = field(body, 'link');
      const description = field(body, 'description');
      posts.push({
        id: field(body, 'guid') || link,
        sourceUrl: link,
        slug: slugOf(link),
        title: shape.text(field(body, 'title')),
        html: field(body, 'content:encoded') || description || '',
        excerpt: description ? shape.text(description).slice(0, 500) : undefined,
        publishedAt: field(body, 'pubDate') || field(body, 'dc:date'),
        categoryIds: [...body.matchAll(/<category(?:\s[^>]*)?>([\s\S]*?)<\/category>/g)].map((match) => shape.text(cdata(match[1]))).filter(Boolean),
        tagIds: [],
      });
    }
  } else if (/<feed[\s>]/.test(text)) {
    for (const entry of text.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/g)) {
      const body = entry[1];
      const links = [...body.matchAll(/<link\b[^>]*>/g)].map((match) => attributes(match[0]));
      const link = (links.find((attrs) => !attrs.rel || attrs.rel === 'alternate') || {}).href;
      const summary = field(body, 'summary');
      posts.push({
        id: field(body, 'id') || link,
        sourceUrl: link,
        slug: slugOf(link),
        title: shape.text(field(body, 'title')),
        html: field(body, 'content') || summary || '',
        excerpt: summary ? shape.text(summary).slice(0, 500) : undefined,
        publishedAt: field(body, 'published') || field(body, 'updated'),
        categoryIds: [...body.matchAll(/<category\b[^>]*>/g)].map((match) => { const attrs = attributes(match[0]); return shape.text(attrs.label || attrs.term); }).filter(Boolean),
        tagIds: [],
      });
    }
  } else return null;
  const usable = posts.filter((post) => post.id && post.title);
  // A blog category exists because a post names it; a feed states no slug or description for it.
  const categories = [...new Set(usable.flatMap((post) => post.categoryIds))].map((name) => ({ id: name, name, slug: shape.slug(name) }));
  return { posts: usable, categories };
}

module.exports = { FEED_TYPES, feedLink, parseFeed };
