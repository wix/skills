'use strict';

// What every quick reader that reads a site's public PAGES (not an API) needs, beyond the shared
// public reader: resume an interrupted extract, follow a listing's own "next" pages, account for every
// page the sitemap lists, and hand what it set aside to the import as `skipped` rows with their URLs.
// A platform reader keeps only its own page shapes; it never re-implements these.
//
//   extract:  const pages = await pageCheckpoint(projectDir, { adapterId, sourceUrl, fingerprint });
//             ... reader reads a page only when !pages.done.has(path), then await pages.save(path, entry)
//             ... after the manifest is written: await pages.clear()
//   import:   reportSkipped(summary, manifest)  // the manifest's `skipped` rows, so the run is `partial`
const fs = require('node:fs/promises');
const path = require('node:path');

const readLines = async (file) => {
  try { return (await fs.readFile(file, 'utf8')).split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line)); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
};

// Each page as it is read, under state/, so a run stopped at a time limit resumes from the next page
// instead of reading the catalog again. A line from another source or contract is ignored.
async function pageCheckpoint(projectDir, { adapterId, sourceUrl, fingerprint }) {
  const file = path.join(projectDir, 'state', `${adapterId}-pages.jsonl`);
  const done = new Map((await readLines(file))
    .filter((row) => row.sourceUrl === sourceUrl && row.fingerprint === fingerprint)
    .map((row) => [row.path, row.entry]));
  await fs.mkdir(path.dirname(file), { recursive: true });
  return {
    file,
    done,
    save: (pathname, entry) => fs.appendFile(file, `${JSON.stringify({ sourceUrl, fingerprint, path: pathname, entry })}\n`, 'utf8'),
    clear: () => fs.rm(file, { force: true }),
  };
}

// A listing longer than the page bound. Thrown, never truncated: a reader that stopped at the bound
// would drop every later page's links without a trace, so extract stops before anything is written
// and the store goes through the standard import instead.
class ListingPageLimitError extends Error {
  constructor({ listing, limit, next }) {
    super(`listing ${listing} has more than ${limit} pages (next unread page: ${next}); quick mode stops here, use the standard import for this store`);
    this.name = 'ListingPageLimitError';
    this.code = 'LISTING_PAGE_LIMIT';
    this.listing = listing;
    this.limit = limit;
    this.next = next;
  }
}

// A listing page and the pages after it: the page's own `rel="next"` link, or a pagination link
// carrying `offset=`, followed while it stays on the same path and the same query value `keep`
// names (a category, a tag). A relative link (`?category=X&offset=2`) resolves against the page it is
// on, as a browser does. Never a guessed page number. A next page still unread at `limit` pages
// throws ListingPageLimitError rather than returning a partial listing.
async function listingPages(reader, first, { origin, keep = null, limit = 200, decode = (value) => value } = {}) {
  const pages = []; const visited = new Set();
  const param = (value) => (keep ? new URL(value, origin).searchParams.get(keep) : null);
  let next = first;
  while (next && !visited.has(next) && visited.size < limit) {
    const here = next;
    visited.add(here);
    const html = String(await reader.text(here));
    pages.push(html);
    const link = nextLink(html);
    next = null;
    if (!link) break;
    try {
      const url = new URL(decode(link), new URL(here, origin));
      const base = new URL(first, origin);
      if (url.origin === base.origin && url.pathname === base.pathname && param(url.toString()) === param(base.toString())) next = `${url.pathname}${url.search}`;
    } catch { next = null; }
  }
  if (next && !visited.has(next)) throw new ListingPageLimitError({ listing: first, limit, next });
  return pages;
}

// The listing's "next" link, read from each tag's attributes in whatever order the template writes
// them (`<a href=... rel="next">` is as common as `<a rel="next" href=...>`): an `<a>` or `<link>` whose
// rel names "next", else a pagination link carrying `offset=` with a next/older class.
function tagAttributes(tag) {
  const out = {};
  for (const match of tag.matchAll(/([A-Za-z_:][-\w:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    out[match[1].toLowerCase()] ??= match[2] ?? match[3] ?? match[4] ?? '';
  }
  return out;
}
function nextLink(html) {
  const tags = [...String(html).matchAll(/<(?:a|link)\b[^>]*>/gi)].map((match) => tagAttributes(match[0])).filter((attrs) => attrs.href);
  const byRel = tags.find((attrs) => String(attrs.rel || '').toLowerCase().split(/\s+/).includes('next'));
  if (byRel) return byRel.href;
  const byClass = tags.find((attrs) => /[?&]offset=/.test(attrs.href.replace(/&amp;/g, '&')) && /(?:next|older)/i.test(String(attrs.class || '')));
  return byClass ? byClass.href : undefined;
}

// Every path a sitemap lists under a collection that the reader did not get, as a skipped row with its
// URL. Used where a platform's allowed route returns only part of a collection (a feed of the newest
// posts): what it leaves out is reported, never silently missing.
function unlisted(listed, read, { origin, reason }) {
  const clean = (value) => String(value).replace(/\/$/, '');
  const got = new Set([...read].filter(Boolean).map((value) => { try { return clean(new URL(value, origin).pathname); } catch { return null; } }));
  return listed.map(clean).filter((pathname) => !got.has(pathname))
    .map((pathname) => ({ sourceId: pathname, url: new URL(pathname, origin).toString(), reason }));
}

// What extract set aside reaches the completion report as `skipped`, so the closing review counts it
// and the shared status rule reads the run as `partial`.
function reportSkipped(summary, manifest) {
  for (const [entity, rows] of Object.entries((manifest && manifest.skipped) || {})) {
    if (!Array.isArray(rows) || !rows.length) continue;
    summary.skipped ||= {};
    summary.skipped[entity] = [...(summary.skipped[entity] || []), ...rows.map((row) => ({ ...row }))];
  }
  return summary;
}

module.exports = { ListingPageLimitError, pageCheckpoint, listingPages, nextLink, unlisted, reportSkipped };
