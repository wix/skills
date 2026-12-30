'use strict';

// A public link to a product CSV, downloaded once into the project and then read exactly as an
// uploaded file. The download goes through the shared public reader (robots.txt, pace, no private
// addresses, no credentials), needs no Wix access, and runs before a site is created. A link whose
// answer is a web page, not a CSV file, is refused with nothing written.
//
// quick-mode/link.json is the record: the link as given, where the reader ended up, when, and the
// saved copy with its sha256. A resumed run with the same link and an unchanged copy makes no request.

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const publicRead = require('../../rp-quick-runtime/lib/public-read.js');
const csv = require('./read.js');

const LINK_FILE = path.join('quick-mode', 'link.json');
const SOURCE_DIR = path.join('quick-mode', 'source');
const REQUEST_TIMEOUT_MS = 120_000;
const NOT_A_FILE = 'This link opens a web page, not a CSV file, so nothing was imported. Give a direct download link, or download the file as CSV and upload it.';

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

class LinkRefusal extends Error {
  constructor(reason, message) { super(message); this.name = 'LinkRefusal'; this.reason = reason; }
}

async function readJson(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

// The saved copy's name: the server's filename, else the last path segment, else "source", cut down
// to safe characters, with the extension the answer calls for.
function fileName({ finalUrl, contentDisposition, tsv }) {
  const fromHeader = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(String(contentDisposition || ''));
  let base = fromHeader ? decodeURIComponent(fromHeader[1]) : '';
  if (!base) { try { base = decodeURIComponent(path.posix.basename(new URL(finalUrl).pathname)); } catch { base = ''; } }
  base = base.replace(/\.(csv|tsv|txt)$/i, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80) || 'source';
  return `${base}.${tsv ? 'tsv' : 'csv'}`;
}

function isHtml(contentType, text) {
  if (/text\/html|application\/xhtml/i.test(String(contentType || ''))) return true;
  return /^\s*(<!doctype\s+html|<html[\s>])/i.test(String(text || '').slice(0, 1024));
}

// The answer is a CSV file: 2xx, not HTML, and the adapter's own reader finds a header row and at
// least one data row.
function checkAnswer(response) {
  if (!response.ok) throw new LinkRefusal('source_link_unreadable', `the link answered HTTP ${response.status}, so nothing was imported. Check that the link is public, or download the file and upload it.`);
  const contentType = response.headers['content-type'] || '';
  if (isHtml(contentType, response.text)) throw new LinkRefusal('source_link_not_a_file', NOT_A_FILE);
  let parsed;
  try { parsed = csv.parseFile(Buffer.from(response.text, 'utf8')); } catch { throw new LinkRefusal('source_link_not_a_file', NOT_A_FILE); }
  if (!parsed.headers.filter(Boolean).length || !parsed.records.length) throw new LinkRefusal('source_link_not_a_file', NOT_A_FILE);
  return { tsv: parsed.delimiter === '\t' || /tab-separated/i.test(contentType) };
}

function refusalFor(error) {
  if (error instanceof LinkRefusal) return error;
  if (error instanceof publicRead.BlockedError) return new LinkRefusal('source_link_refused', `the link's host refused the download (${error.signal}), so nothing was imported. Download the file and upload it.`);
  if (error instanceof publicRead.DisallowedError) return new LinkRefusal('source_link_disallowed', `the link's host does not allow automated downloads of this address (robots.txt), so nothing was imported. Download the file and upload it.`);
  if (error instanceof publicRead.RateLimitedError) return new LinkRefusal('source_link_rate_limited', `${error.message}. Nothing was imported.`);
  if (error instanceof publicRead.MalformedResponseError) return new LinkRefusal('source_link_unreadable', `${error.message}. Nothing was imported.`);
  return new LinkRefusal('source_link_unreadable', `the link could not be downloaded (${String(error && error.message || error).slice(0, 200)}), so nothing was imported. Check the link, or download the file and upload it.`);
}

// The saved copy, when link.json records this link. The copy is the run's one snapshot of the link:
// when it is missing or no longer matches its sha256, the link is never downloaded again (the answer
// may have changed since the plan and extract read it), and the run is refused instead.
async function savedCopy(projectDir, link) {
  const record = await readJson(path.join(projectDir, LINK_FILE));
  if (!record || record.status !== 'saved') return { record, copy: null };
  if (record.link !== link) return { record, copy: null };
  let body = null;
  try { body = await fs.readFile(record.path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (body && sha256(body) === record.sha256) return { record, copy: record };
  throw new LinkRefusal('source_link_copy_changed', `the saved copy of this link (${path.relative(projectDir, record.path)}) is ${body ? 'changed' : 'missing'}, so nothing was imported and the link was not downloaded again. Put the saved file back unchanged, or import the link as a new project into the same site (set its WIX_SITE_ID in the new project's config/wix.env).`);
}

// Downloads `link` once into the project. Returns the link.json record ({ status: 'saved', path, ... })
// or throws a LinkRefusal with its reason. `options.fetchImpl` / `options.now` are for tests.
async function fetchLink(projectDir, link, options = {}) {
  const now = options.now || (() => Date.now());
  let url;
  try { url = new URL(String(link)); } catch { throw new LinkRefusal('source_link_unreadable', `the link is not a web address: ${link}`); }
  if (!/^https?:$/.test(url.protocol)) throw new LinkRefusal('source_link_unreadable', `the link must be http or https: ${link}`);
  const { record, copy } = await savedCopy(projectDir, link);
  if (copy) return { ...copy, reused: true };
  // A project that downloaded another link is that link's import; a changed link is a new project.
  if (record && record.status === 'saved' && record.link !== link) {
    throw new LinkRefusal('source_link_changed', 'this project already imported another link, so nothing was imported. Import the new link as a new project into the same site (set its WIX_SITE_ID in the new project\'s config/wix.env).');
  }
  let response;
  try {
    const reader = publicRead.createReader({ origin: url.origin, ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}), ...(options.sleep ? { sleep: options.sleep } : {}) });
    response = await reader.request(url.toString(), { timeoutMs: REQUEST_TIMEOUT_MS, accept: 'text/csv,text/tab-separated-values,text/plain;q=0.9,*/*;q=0.5' });
  } catch (error) { throw refusalFor(error); }
  const { tsv } = checkAnswer(response);
  const body = Buffer.from(response.text, 'utf8');
  const name = fileName({ finalUrl: response.url || url.toString(), contentDisposition: response.headers['content-disposition'], tsv });
  const file = path.join(projectDir, SOURCE_DIR, name);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, body);
  const saved = { schemaVersion: 1, status: 'saved', link: String(link), finalUrl: response.url || url.toString(), fetchedAt: new Date(now()).toISOString(), path: file, bytes: body.length, sha256: sha256(body) };
  await fs.mkdir(path.join(projectDir, 'quick-mode'), { recursive: true });
  await fs.writeFile(path.join(projectDir, LINK_FILE), `${JSON.stringify(saved, null, 2)}\n`);
  return saved;
}

module.exports = { fetchLink, LinkRefusal, LINK_FILE, NOT_A_FILE, fileName, isHtml };
