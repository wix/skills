'use strict';

const { unescapeHtml } = require('./product-page');

function attributes(tag) {
  return Object.fromEntries([...tag.matchAll(/\s([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)]
    .map(([, name, a, b, c]) => [name.toLowerCase(), unescapeHtml(a ?? b ?? c)]));
}

function evidence(html, url) {
  const language = attributes(html.match(/<html\b[^>]*>/i)?.[0] || '').lang?.toLowerCase();
  const alternates = [];
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const { rel, href, hreflang } = attributes(tag);
    const lang = hreflang?.toLowerCase();
    if (!href || !lang || !/\balternate\b/i.test(rel)) continue;
    let target;
    try { target = new URL(href, url); } catch { continue; }
    if (target.hostname.replace(/^www\./, '') === new URL(url).hostname.replace(/^www\./, '')) {
      alternates.push({ path: target.pathname + target.search, language: lang === 'x-default' ? null : lang });
    }
  }
  return { language, alternates };
}

function conflict(paths) {
  throw new Error('Use standard import for incomplete or conflicting language pairs: ' + [...paths].join(', '));
}

// Every row must have exactly one member in every offered group. Never infer
// equivalence from a product name or SKU. Keep the query in every key.
function groups(entries) {
  const prefixes = new Map();
  const labels = new Map();
  const rowFor = new Map();
  function label(p, lang) {
    if (!lang) return;
    const previous = labels.get(p);
    if (previous && previous !== lang && !previous.startsWith(lang + '-') && !lang.startsWith(previous + '-')) conflict([p]);
    if (!previous || previous.length < lang.length) labels.set(p, lang);
  }
  for (const p of entries.keys()) {
    const prefix = p.match(/^\/([a-z]{2}(?:[-_][a-z]{2})?)(?=\/)/i)?.[0] || '';
    if (!prefixes.has(prefix)) prefixes.set(prefix, new Map());
    const key = p.slice(prefix.length);
    prefixes.get(prefix).set(key, p);
    rowFor.set(p, key);
  }
  const ids = [...prefixes.keys()];
  const first = prefixes.get(ids[0]);
  const complete = ids.length > 1 && [...prefixes.values()].every(map =>
    map.size === first.size && [...first.keys()].every(key => map.has(key)));
  for (const [p, entry] of entries) {
    label(p, entry.language);
    for (const alt of entry.alternates || []) {
      if (!entries.has(alt.path)) continue;
      if (p !== alt.path && (!complete || rowFor.get(p) !== rowFor.get(alt.path))) conflict([p, alt.path]);
      label(alt.path, alt.language);
    }
  }
  if (!complete) return null;

  const rows = [...first.keys()].map(key => ids.map(id => prefixes.get(id).get(key)));
  const available = ids.map(id => {
    const map = prefixes.get(id);
    const langs = new Set([...map.values()].map(p => labels.get(p)).filter(Boolean));
    if (langs.size > 1) conflict(map.values());
    return { group: id || 'default', language: [...langs][0] || null, count: map.size };
  });
  return { available, rows };
}

module.exports = { evidence, groups };
