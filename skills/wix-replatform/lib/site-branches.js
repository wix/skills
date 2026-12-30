'use strict';

// Site branches for a quick run: the first listed type is the site, each next one is a new branch of it.
// One Branches API call per branch. No pre-check of what Wix supports: Wix's answer decides, and an
// error goes back to the user as Wix gave it. A rerun skips the branches already recorded.
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const path = require('node:path');

const SUPPORTED_LISTS = Object.freeze(['studio2,studio2', 'studio2,studio2,studio2', 'harmony,studio2']);
const BRANCH_HELP = `Use --branches with one of ${SUPPORTED_LISTS.join(' | ')}. For one design use --site-type.`;
const BRANCHES_FILE = path.join('orchestration', 'branches.json');
const API = 'https://www.wixapis.com/branches/v1/branches';
const EDITOR_TYPE = Object.freeze({ studio2: 'STUDIO_TWO', harmony: 'HARMONY' });
const LABEL = Object.freeze({ harmony: 'Harmony', studio2: 'Studio 2' });
const CALL_TIMEOUT_MS = 60_000;

function parseBranchList(text) {
  const types = String(text || '').split(',').map((type) => type.trim().toLowerCase());
  if (!SUPPORTED_LISTS.includes(types.join(','))) throw new Error(BRANCH_HELP);
  return types;
}

async function readBranches(projectDir) {
  try { return JSON.parse(await fs.readFile(path.join(projectDir, BRANCHES_FILE), 'utf8')); } catch { return null; }
}

async function writeBranches(projectDir, doc) {
  const file = path.join(projectDir, BRANCHES_FILE);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(`${file}.tmp`, `${JSON.stringify({ ...doc, updatedAt: new Date().toISOString() }, null, 2)}\n`);
  await fs.rename(`${file}.tmp`, file);
}

function branchOperatorActions(doc) {
  if (!Array.isArray(doc?.branches) || doc.branches.length < 2 || (!doc.finishedAt && !doc.cutoverItems?.length)) return [];
  const affectedIds = doc.branches.map((entry) => entry.branchId).filter(Boolean);
  return [{
    actionId: 'site-branch-choose-live',
    code: 'site_branch_choose_live',
    severity: 'high',
    role: 'cutover-operator',
    entity: 'website',
    action: 'Confirm the merchant’s chosen design. In Business Manager, open Website Overview and publish that design from the site branches card.',
    affectedCount: doc.branches.length,
    affectedIds,
    deadlineReason: 'one reviewed design must be selected and published before public traffic is switched to this site',
    prerequisites: ['The merchant has reviewed the candidate branches and selected one design.'],
    artifactRefs: [BRANCHES_FILE],
    resolutionEvidence: 'Read back the published branch, record its branch ID, and confirm it is the design the merchant selected.',
  }];
}

const branchName = (type, index) => `${LABEL[type] || type} (${index + 1})`;

// Records the list. Entries already made keep their branch when the rerun lists the same type at the same place.
async function planBranches(projectDir, types) {
  const prior = await readBranches(projectDir);
  const before = new Map(((prior && prior.branches) || []).map((entry) => [entry.index, entry]));
  const branches = types.map((type, index) => {
    const kept = before.get(index);
    if (kept && kept.type === type) return kept;
    return index === 0
      ? { index, type, role: 'original', branchId: null, name: null, status: 'original', error: null }
      : { index, type, role: 'branch', branchId: null, name: branchName(type, index), status: 'pending', error: null };
  });
  // A design branch put on the list later (`add`) is not in the types a rerun gives: it stays.
  branches.push(...((prior && prior.branches) || []).filter((entry) => entry.added && entry.index >= types.length));
  const unchanged = prior?.branches?.length === branches.length && branches.every((entry, i) => entry === prior.branches[i]);
  const doc = unchanged ? prior : { schemaVersion: 1, ...(prior?.startedByAdd ? { startedByAdd: true } : {}), branches };
  await writeBranches(projectDir, doc);
  return doc;
}

// The error fields the user gets, unchanged: HTTP status, Wix's code, message and request id.
function wixError(response, json) {
  const details = json && json.details && json.details.applicationError;
  return {
    status: response.status,
    code: (details && details.code) || (json && json.code) || null,
    message: (details && details.description) || (json && json.message) || null,
    requestId: (response.headers && typeof response.headers.get === 'function' && response.headers.get('x-wix-request-id')) || null,
  };
}

async function call(deps, method, url, body) {
  const token = await deps.token();
  let response;
  try {
    response = await deps.fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: /^(Bearer\s|IST\.)/i.test(token) ? token : `Bearer ${token}`, 'wix-site-id': deps.siteId },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(deps.timeoutMs || CALL_TIMEOUT_MS),
    });
  } catch (error) {
    return { ok: false, error: { status: null, code: error.name === 'TimeoutError' ? 'timeout' : 'transport', message: error.message, requestId: null } };
  }
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  if (!response.ok) return { ok: false, error: wixError(response, json) };
  return { ok: true, json };
}

// Creates every branch not made yet, in order, from the site's original branch. Stops at the first error.
async function createBranches(projectDir, deps) {
  const doc = await readBranches(projectDir);
  if (!doc || !Array.isArray(doc.branches)) return { ok: false, error: { status: null, code: 'no_branch_list', message: `${BRANCHES_FILE} is missing: run quick-run.js with --branches first`, requestId: null }, branches: [] };
  const pending = doc.branches.filter((entry) => entry.role === 'branch' && entry.status !== 'created');
  if (!pending.length) return { ok: true, branches: doc.branches };
  const original = doc.branches[0];
  if (!original.branchId) {
    const read = await call(deps, 'GET', `${API}/default`);
    if (!read.ok) return { ok: false, error: read.error, branches: doc.branches };
    original.branchId = (read.json && read.json.branch && read.json.branch.id) || null;
    await writeBranches(projectDir, doc);
  }
  for (const entry of pending) {
    const branch = {
      type: 'USER',
      name: entry.name,
      sourceType: 'SOURCE_BRANCH',
      sourceBranchProperties: { branchId: original.branchId },
      ...(entry.type !== original.type && EDITOR_TYPE[entry.type] ? { editorType: { editorTypeOptions: EDITOR_TYPE[entry.type] } } : {}),
    };
    const made = await call(deps, 'POST', API, { branch });
    if (!made.ok) {
      Object.assign(entry, { status: 'failed', error: made.error });
      await writeBranches(projectDir, doc);
      return { ok: false, error: made.error, failedEntry: entry.index, branches: doc.branches };
    }
    Object.assign(entry, { status: 'created', branchId: (made.json && made.json.branch && made.json.branch.id) || null, error: null, createdAt: new Date().toISOString() });
    await writeBranches(projectDir, doc);
  }
  return { ok: true, branches: doc.branches };
}

// The folder a later branch's front-end tool works in: its own state, the site's shared data, and what the
// first copy left (captures, menus, media log) so nothing is captured or uploaded again.
const SHARED = Object.freeze([
  'config', 'execution', 'setup', 'state', 'discovery', 'docs', 'mapping', 'import', 'quick-mode', 'source-schema.json',
  path.join('orchestration', 'decisions.json'),
]);
// Not for a branch built from a design (`prepare --design`), which captures its own.
const FROM_FIRST_COPY = Object.freeze([['frontend', 'capture'], ['frontend', 'source-menus.json'], ['frontend', 'media-log.jsonl']]);

// The site's editor address with the branch: `branchId=<id>` added (not yet verified live).
function branchEditorUrl(url, branchId) {
  try { const u = new URL(url); u.searchParams.set('branchId', branchId); return u.toString(); } catch { return url; }
}

function branchDir(projectDir, index) { return path.join(projectDir, 'frontend', 'branches', String(index)); }

async function linkIfPresent(from, to) {
  try { await fs.access(from); } catch { return false; }
  try { await fs.lstat(to); return true; } catch { /* not there yet */ }
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.symlink(path.relative(path.dirname(to), from), to);
  return true;
}

// The name a design branch gets (`prepare --design`), so the merchant can tell it from the copy.
const DESIGN_BRANCH_NAME = 'Makeover';

// A design for a branch: a built folder with an index.html (recorded as its absolute path) or an https address.
function designOf(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('--design needs the design\'s built folder or its https address');
  if (/^https:\/\//i.test(value)) return { kind: 'url', url: new URL(value).href };
  const dir = path.resolve(value);
  if (!fsSync.existsSync(path.join(dir, 'index.html'))) throw new Error(`${dir} has no index.html: give the design's built folder (for example dist/ or out/), or its https address`);
  checkMakeoverDesign(dir);
  return { kind: 'folder', dir };
}

// A folder of a store makeover: only the full prototype of a finished makeover is a design. Its report shows some of the
// products, and `previous/` holds older versions.
function checkMakeoverDesign(dir) {
  const real = fsSync.realpathSync(dir);
  // The outermost run folder owns the design: a kept version in `previous/` has a finished run.json of its own.
  let run = null;
  for (let at = path.dirname(real); at !== path.dirname(at); at = path.dirname(at)) {
    if (fsSync.existsSync(path.join(at, 'run.json')) && fsSync.existsSync(path.join(at, '5-site'))) run = at;
  }
  if (!run) return;
  const prototype = path.join(run, '5-site', 'prototype');
  if (real !== prototype) throw new Error(`${dir} is not the makeover's full design: use ${prototype}`);
  let status = null;
  try { status = JSON.parse(fsSync.readFileSync(path.join(run, 'run.json'), 'utf8')).status; } catch { /* not finished */ }
  if (status !== 'done') throw new Error(`the makeover in ${run} is not finished (${status || 'unreadable run.json'}): finish it before its branch is made or updated`);
}

// Every file of a design folder with its hash, and one hash for all of them.
function readDesignFiles(dir) {
  const files = {};
  for (const item of fsSync.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!item.isFile()) continue;
    const file = path.join(item.parentPath || item.path, item.name);
    files[path.relative(dir, file).split(path.sep).join('/')] = crypto.createHash('sha256').update(fsSync.readFileSync(file)).digest('hex');
  }
  const names = Object.keys(files).sort();
  return { hash: crypto.createHash('sha256').update(names.map((name) => `${name}\0${files[name]}\n`).join('')).digest('hex'), files };
}

// The design files the branch was last built from, written by `finish`.
const builtFile = (projectDir, index) => path.join(branchDir(projectDir, index), 'frontend', 'design-built.json');

// A branch against its design folder: `not_built`, `current`, or `changed` with the files that differ. null: no design folder.
async function designStatus(projectDir, entry) {
  if (entry.design?.kind !== 'folder') return null;
  const built = await fs.readFile(builtFile(projectDir, entry.index), 'utf8').then(JSON.parse).catch(() => null);
  if (!built) return { state: 'not_built' };
  if (!fsSync.existsSync(entry.design.dir)) return { state: 'missing' };
  const now = readDesignFiles(entry.design.dir);
  if (now.hash === built.hash) return { state: 'current' };
  const names = new Set([...Object.keys(now.files), ...Object.keys(built.files)]);
  return { state: 'changed', changedFiles: [...names].filter((name) => now.files[name] !== built.files[name]).sort() };
}

// Puts one more branch, built from a design, on the project's list; `create` then makes it. A project with no list gets
// one from its verified Studio 2 site: any import, quick or not. Nothing is sent to Wix. The same design is added once.
async function addDesignBranch(projectDir, value) {
  if (!value) throw new Error('add needs --design <built folder|https address>');
  const design = designOf(value);
  const receipt = await fs.readFile(path.join(projectDir, 'orchestration', 'destination.json'), 'utf8').then(JSON.parse).catch(() => null);
  if (!receipt || receipt.status !== 'verified' || !receipt.metaSiteId) throw new Error('add needs a site this project created and verified (orchestration/destination.json)');
  const doc = (await readBranches(projectDir)) || { schemaVersion: 1, startedByAdd: true, branches: [{ index: 0, type: receipt.requestedSiteType, role: 'original', branchId: null, name: null, status: 'original', error: null }] };
  const site = doc.branches[0].type;
  if (site !== 'studio2' || receipt.requestedSiteType !== 'studio2') throw new Error(`a design branch needs a Studio 2 site: this one is ${LABEL[receipt.requestedSiteType] || receipt.requestedSiteType}`);
  const same = doc.branches.find((entry) => entry.design && (entry.design.dir || entry.design.url) === (design.dir || design.url));
  if (same) return { ok: true, added: false, index: same.index, branches: doc.branches };
  const index = doc.branches.length;
  doc.branches.push({ index, type: 'studio2', role: 'branch', branchId: null, name: DESIGN_BRANCH_NAME, status: 'pending', error: null, added: true, design });
  await writeBranches(projectDir, doc);
  return { ok: true, added: true, index, branches: doc.branches };
}

// What a design branch starts from: "copy" when Wix made it after the first copy passed its read-back (it then holds
// that copy, which the design is written over), or when a copy was already imported into the branch itself (its own
// frontend state, from an earlier prepare without --design); else "blank".
async function startsFrom(projectDir, entry) {
  // The first design preparation may have moved the only import evidence to frontend.copy.
  if (entry.startsFrom === 'copy') return 'copy';
  const readState = (dir) => fs.readFile(path.join(dir, 'frontend', 'frontend-copy.json'), 'utf8').then(JSON.parse).catch(() => null);
  const state = await readState(projectDir);
  const readAt = state && state.readback && state.readback.ok ? Date.parse(state.readback.at) : NaN;
  if (Date.parse(entry.createdAt) > readAt) return 'copy';
  const own = await readState(branchDir(projectDir, entry.index));
  return own && own.mode !== 'design' && (own.imported || (own.imports && own.imports.length) || (own.readback && own.readback.ok)) ? 'copy' : 'blank';
}

// Names the branch with the Branches API (Update Branch, name only, at its current revision). Once named, a rerun
// sends nothing. A failure is recorded on the entry and returned; it never stops the build and is not retried.
async function nameBranch(projectDir, doc, entry, deps) {
  if (entry.name === DESIGN_BRANCH_NAME && entry.renamed) return { ok: true, name: entry.name, sent: false };
  const url = `${API}/${encodeURIComponent(entry.branchId)}`;
  const read = await call(deps, 'GET', url);
  let result;
  if (!read.ok) result = { ok: false, error: read.error };
  else if (read.json && read.json.branch && read.json.branch.name === DESIGN_BRANCH_NAME) result = { ok: true, sent: false };
  else {
    const branch = { id: entry.branchId, revision: read.json && read.json.branch ? read.json.branch.revision : undefined, name: DESIGN_BRANCH_NAME };
    const made = await call(deps, 'PATCH', url, { branch });
    result = made.ok ? { ok: true, sent: true } : { ok: false, error: made.error };
  }
  if (result.ok) Object.assign(entry, { name: DESIGN_BRANCH_NAME, renamed: true, renameError: null });
  else entry.renameError = result.error;
  await writeBranches(projectDir, doc);
  return { ...result, name: entry.name };
}

// `design` (a built folder or an https address) builds the branch from that design instead of the first copy: the branch
// gets its own capture, menus and media log (none linked from the first copy), the design and what the branch starts from
// are recorded in branches.json and the branch's receipt, and the branch is named "Makeover". `deps` are the Branches
// API's (fetch, token, siteId). A rerun keeps the recorded design.
async function prepareBranchFolder(projectDir, index, { design = null, deps = null } = {}) {
  const doc = await readBranches(projectDir);
  const entry = doc && doc.branches.find((item) => item.index === index);
  if (design && (index === 0 || (entry && entry.type !== 'studio2'))) throw new Error(`--design builds a Studio 2 branch, not ${index === 0 ? 'the original site (index 0)' : `a ${LABEL[entry.type] || entry.type} one`}`);
  if (design && doc && doc.branches[0].type !== 'studio2') throw new Error(`--design needs a Studio 2 site: this one is ${LABEL[doc.branches[0].type] || doc.branches[0].type}, so its branches take no design`);
  if (!entry || entry.role !== 'branch' || entry.status !== 'created' || !entry.branchId) throw new Error(`branch ${index} is not created yet (${BRANCHES_FILE})`);
  const dir = branchDir(projectDir, index);
  const receipt = JSON.parse(await fs.readFile(path.join(projectDir, 'orchestration', 'destination.json'), 'utf8'));
  let rename = null;
  let setAside = null;
  let designState = null;
  if (design || entry.design) {
    if (design) entry.design = designOf(design);
    else if (entry.design.kind === 'folder') checkMakeoverDesign(entry.design.dir);
    if (design || !entry.startsFrom) entry.startsFrom = await startsFrom(projectDir, entry);
    // The version of the design this build uses. `finish` accepts only an import and a read-back made after it.
    const hash = entry.design.kind === 'folder' ? readDesignFiles(entry.design.dir).hash : null;
    if (hash !== (entry.designHash || null)) Object.assign(entry, { designHash: hash, designPreparedAt: new Date().toISOString() });
    designState = await designStatus(projectDir, entry);
    await writeBranches(projectDir, doc);
    // A copy built earlier in this branch's folder is set aside (never deleted), so the design build starts its own
    // state; the copy stays on Wix until the design is imported over it.
    const ownState = await fs.readFile(path.join(dir, 'frontend', 'frontend-copy.json'), 'utf8').then(JSON.parse).catch(() => null);
    if (ownState && ownState.mode !== 'design') {
      let aside = path.join(dir, 'frontend.copy');
      for (let n = 2; await fs.lstat(aside).catch(() => null); n += 1) aside = path.join(dir, `frontend.copy-${n}`);
      await fs.rename(path.join(dir, 'frontend'), aside);
      setAside = path.basename(aside);
    }
    rename = deps ? await nameBranch(projectDir, doc, entry, deps) : { ok: false, error: { status: null, code: 'no_api', message: 'the branch was not named: no Branches API access', requestId: null } };
  }
  await fs.mkdir(path.join(dir, 'orchestration'), { recursive: true });
  // The branch's own destination: the same site, this branch and its type. Its editor address opens the branch,
  // not the site's original branch.
  const editorUrl = receipt.editorUrl ? branchEditorUrl(receipt.editorUrl, entry.branchId) : receipt.editorUrl;
  const own = entry.design ? { design: entry.design, startsFrom: entry.startsFrom } : {};
  await fs.writeFile(path.join(dir, 'orchestration', 'destination.json'), `${JSON.stringify({ ...receipt, ...(editorUrl ? { editorUrl } : {}), requestedSiteType: entry.type, branchId: entry.branchId, branchIndex: index, branchName: entry.name, ...own }, null, 2)}\n`);
  const linked = [];
  for (const name of SHARED) if (await linkIfPresent(path.join(projectDir, name), path.join(dir, name))) linked.push(name);
  const reused = [];
  for (const parts of FROM_FIRST_COPY) {
    const to = path.join(dir, ...parts);
    if (!entry.design) { if (await linkIfPresent(path.join(projectDir, ...parts), to)) reused.push(parts.join('/')); continue; }
    // A design branch captures its own: a link an earlier prepare made to the first copy's is removed (only a link).
    const stat = await fs.lstat(to).catch(() => null);
    if (stat && stat.isSymbolicLink()) await fs.unlink(to);
  }
  return { ok: true, index, type: entry.type, branchId: entry.branchId, name: entry.name, dir, linked, reused, ...own, ...(designState ? { designState } : {}), ...(rename ? { rename } : {}), ...(setAside ? { setAside } : {}) };
}

// The caller confirms the original storefront is complete before creating branches.
// Each later design must also have passed Studio 2 read-back on this site's specific branch, and a design branch must hold
// the current version of its design. An original site the user never asked to copy (`add` started the list) has no copy.
async function finishBranches(projectDir) {
  const doc = await readBranches(projectDir);
  if (!Array.isArray(doc?.branches) || doc.branches.length < 2) throw new Error('No branch designs to compare');
  const receipt = JSON.parse(await fs.readFile(path.join(projectDir, 'orchestration', 'destination.json'), 'utf8'));
  const built = [];
  let originalCopied = true;
  for (const entry of doc.branches) {
    if (entry.index === 0 && entry.type === 'harmony') continue;
    const dir = entry.index === 0 ? projectDir : branchDir(projectDir, entry.index);
    const file = path.join(dir, 'frontend', 'frontend-copy.json');
    const state = await fs.readFile(file, 'utf8').then(JSON.parse).catch(() => null);
    if (entry.index === 0 && doc.startedByAdd && !state) { originalCopied = false; continue; }
    const target = entry.index === 0 ? !state?.branchId
      : entry.status === 'created' && entry.branchId && state?.branchId === entry.branchId;
    if (!target || !receipt.metaSiteId || state?.siteId !== receipt.metaSiteId || state.status !== 'copied' || !state.readback?.ok) {
      throw new Error(`Design ${entry.index} needs successful read-back on its target before cutover`);
    }
    if (entry.design?.kind !== 'folder') continue;
    checkMakeoverDesign(entry.design.dir);
    const now = readDesignFiles(entry.design.dir);
    if (now.hash !== entry.designHash) throw new Error(`Design ${entry.index} changed after it was prepared: run prepare again and update the branch`);
    // A read-back alone proves nothing about a new version: it passes for the old one still on the site.
    const imported = Math.max(...(state.imports || []).filter((item) => item.status === 0).map((item) => Date.parse(item.at)));
    if (!(imported > Date.parse(entry.designPreparedAt))) throw new Error(`Design ${entry.index} was not imported after its last prepare: write its changes and import them first`);
    if (!(Date.parse(state.readback.at) >= imported)) throw new Error(`Design ${entry.index} needs a read-back made after its last import`);
    built.push([entry, now]);
  }
  for (const [entry, now] of built) await fs.writeFile(builtFile(projectDir, entry.index), `${JSON.stringify(now, null, 2)}\n`);
  // This durable row is consumed by the canonical post-execution handoff. It names the
  // candidates, owner, timing and resolving evidence so cutover never has to infer a live-site
  // choice from branch state alone.
  doc.finishedAt = new Date().toISOString();
  doc.cutoverItems = branchOperatorActions(doc);
  await writeBranches(projectDir, doc);
  // Branches are finished after the initial backend handoff in the normal flow. Regenerate that
  // handoff now so a successful finish cannot leave the operator reading the older document.
  const completionReport = path.join(projectDir, 'execution', 'completion-report.json');
  if (await fs.access(completionReport).then(() => true, () => false)) {
    const report = JSON.parse(await fs.readFile(completionReport, 'utf8'));
    const operatorActions = Array.isArray(report.operatorActions) ? [...report.operatorActions] : [];
    for (const action of doc.cutoverItems) {
      const index = operatorActions.findIndex((row) => row?.actionId === action.actionId);
      if (index === -1) operatorActions.push(action); else operatorActions[index] = action;
    }
    await fs.writeFile(`${completionReport}.tmp`, `${JSON.stringify({ ...report, operatorActions }, null, 2)}\n`);
    await fs.rename(`${completionReport}.tmp`, completionReport);
    const refreshed = await require('./website-handoff.js').generatePostExecutionHandoff(projectDir, { appendLog: false });
    if (!refreshed.ok) throw new Error(`Branches finished, but the migration handoff could not be refreshed (${refreshed.reason})`);
  }
  return { ok: true, originalCopied, branches: doc.branches, cutoverItems: doc.cutoverItems };
}

module.exports = { addDesignBranch, branchOperatorActions, designStatus, DESIGN_BRANCH_NAME, finishBranches, BRANCH_HELP, BRANCHES_FILE, branchEditorUrl, EDITOR_TYPE, parseBranchList, readBranches, planBranches, createBranches, prepareBranchFolder, branchDir };
