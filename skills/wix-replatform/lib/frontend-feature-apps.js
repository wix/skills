'use strict';

// Source features a Wix app does. One row per feature: setup installs the row's app only when
// the source site shows the feature, and the Studio 2 copy uses the app's component in the source's place.
// A row is added only after its app's install on a Studio 2 site is verified live. The copy skill keeps the
// same rows as `FEATURE_APPS` in wix-studio2-editor/scripts/lib/workspace.mjs (skills do not import each
// other); the cross-gate test fails when they differ.
const FEATURE_APPS = Object.freeze([
  Object.freeze({
    feature: 'search',
    name: 'Wix Site Search',
    appDefId: '1484cb44-49cd-5b39-9681-75188ab429de',
    stepId: 'install-wix-site-search',
    // Quick mode's requirement id, as `wix-stores` is for `install-wix-stores`.
    quickId: 'wix-site-search',
    addsPages: true,
    // What a visitor search looks like in a page's markup: a search input, a search landmark, a form or a
    // link to the site's search page (`/search`, WordPress `?s=`).
    sourceSignals: Object.freeze([
      /<input\b[^>]*\btype\s*=\s*["']?search\b[^>]*>/i,
      /<[a-z][^>]*\brole\s*=\s*["']?search\b[^>]*>/i,
      /<form\b[^>]*\baction\s*=\s*["'][^"']*\/search(?:[/?#"']|$)[^>]*>/i,
      /<a\b[^>]*\bhref\s*=\s*["'][^"']*\/search(?:[/?#"'])[^>]*>/i,
      /<(?:form|a)\b[^>]*\b(?:action|href)\s*=\s*["'][^"']*[?&]s=[^>]*>/i,
      /<input\b[^>]*\bname\s*=\s*["']s["'][^>]*>/i,
    ]),
  }),
  Object.freeze({
    feature: 'instagram-feed',
    // Wix Instagram Feed, the builder app, not the classic Instagram app (14635256-…). Verified live on a Studio 2
    // site (2026-11-29): the editor route installs it in about 12 s and adds no page.
    name: 'Wix Instagram Feed',
    appDefId: 'deb18ef1-e0c6-4668-a7bc-4a13785eb5b7',
    stepId: 'install-wix-instagram-feed',
    quickId: 'wix-instagram-feed',
    addsPages: false,
    // A grid of an account's posts, as feed plugins and themes render it: a feed plugin's container (Smash Balloon
    // `#sb_instagram`, Instafeed, a theme's `instagram-feed` block), or two links to Instagram posts. A link to the
    // account alone ("Follow us") is not a feed. A feed drawn only by a script is recovered by the copy's check.
    sourceSignals: Object.freeze([
      /<[a-z][^>]*\b(?:id|class)\s*=\s*["'][^"']*\b(?:sb_instagram|sbi_images|instafeed|instagram[-_]feed)\b[^>]*>/i,
      /<a\b[^>]*\bhref\s*=\s*["']https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel)\/[^"']+["'][^>]*>[\s\S]{0,4000}?<a\b[^>]*\bhref\s*=\s*["']https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel)\/[^"']+["']/i,
    ]),
  }),
]);

const EVIDENCE_MAX = 200;

// The visible part of a page: the body without scripts, styles, templates and comments. A theme's script
// naming its search route is not a search the visitor sees.
function visibleMarkup(html) {
  const text = String(html || '');
  const body = text.match(/<body\b[\s\S]*$/i);
  return (body ? body[0] : text)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, ' ');
}

// The table's features a page shows, each with the first matching markup as evidence.
function detectFeatures(html) {
  const markup = visibleMarkup(html);
  const found = [];
  for (const row of FEATURE_APPS) {
    for (const signal of row.sourceSignals) {
      const match = markup.match(signal);
      if (match) { found.push({ feature: row.feature, evidence: match[0].replace(/\s+/g, ' ').slice(0, EVIDENCE_MAX) }); break; }
    }
  }
  return found;
}

function featureApp(feature) {
  return FEATURE_APPS.find((row) => row.feature === feature) || null;
}

module.exports = { FEATURE_APPS, detectFeatures, featureApp, EVIDENCE_MAX };
