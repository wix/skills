#!/usr/bin/env node
'use strict';

// The site branches a quick run listed with --branches.
//
//   node skills/wix-replatform/scripts/site-branches.js add     --project-dir <dir> --design <built folder|https address>
//   node skills/wix-replatform/scripts/site-branches.js create  --project-dir <dir>
//   node skills/wix-replatform/scripts/site-branches.js prepare --project-dir <dir> --index <n> [--design <built folder|https address>]
//   node skills/wix-replatform/scripts/site-branches.js status  --project-dir <dir>
//
// `add` puts one more branch, built from a design, on the list (it starts the list on a Studio 2 site an import made
// without --branches) and prints its index; it sends nothing. `create` makes every listed branch not made yet (one Branches API call each) and records it in
// orchestration/branches.json. A Wix error stops it and is printed as Wix gave it, with the branches
// made so far; running it again continues from there. `prepare` sets up frontend/branches/<n>/, the
// folder that branch's front-end tool works in, reusing what the first copy left. With `--design` (a Studio 2 branch of a Studio 2 site only)
// the branch is built from that design instead: it gets its own capture, the design is recorded, and the branch is named
// "Makeover" (one Branches API update; a failure is printed under `rename` and does not stop the build).
// For a design folder, `prepare` and `status` print `designState`: not_built, current, or changed with `changedFiles`.
const fs = require('node:fs');
const path = require('node:path');
const branches = require('../lib/site-branches.js');

function parseArgs(argv) {
  const args = { command: argv[0] };
  for (let i = 1; i < argv.length; i += 1) {
    if (argv[i] === '--project-dir') args.projectDir = path.resolve(argv[++i]);
    else if (argv[i] === '--index') args.index = Number(argv[++i]);
    else if (argv[i] === '--design') args.design = argv[++i];
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  return args;
}

function siteId(projectDir) {
  const text = fs.readFileSync(path.join(projectDir, 'config', 'wix.env'), 'utf8');
  const match = text.match(/^WIX_SITE_ID=(.*)$/m);
  return match ? match[1].trim().replace(/^["']|["']$/g, '') : null;
}

function apiDeps(projectDir) {
  const site = siteId(projectDir);
  const tokenSource = require('../lib/wix-auth.js').createWixTokenSource({ projectDir, siteId: site });
  return { fetch: require('../lib/egress-proxy.js').egressFetch, siteId: site, token: () => tokenSource.current() };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.projectDir || !['add', 'create', 'prepare', 'finish', 'status'].includes(args.command)) {
    throw new Error('usage: site-branches.js add|create|prepare|finish|status --project-dir <dir> [--index <n>] [--design <built folder|https address>]');
  }
  let out;
  if (args.command === 'status') {
    const doc = await branches.readBranches(args.projectDir);
    const list = [];
    for (const entry of doc?.branches || []) { const designState = await branches.designStatus(args.projectDir, entry); list.push(designState ? { ...entry, designState } : entry); }
    out = { ok: Boolean(doc), branches: list, cutoverItems: doc?.cutoverItems || [] };
  } else if (args.command === 'add') {
    out = await branches.addDesignBranch(args.projectDir, args.design);
  } else if (args.command === 'finish') {
    out = await branches.finishBranches(args.projectDir);
  } else if (args.command === 'prepare') {
    const doc = await branches.readBranches(args.projectDir);
    const entry = doc && Array.isArray(doc.branches) ? doc.branches.find((item) => item.index === args.index) : null;
    out = await branches.prepareBranchFolder(args.projectDir, args.index, { design: args.design || null, deps: args.design || entry?.design ? apiDeps(args.projectDir) : null });
  } else {
    out = await branches.createBranches(args.projectDir, apiDeps(args.projectDir));
  }
  console.log(JSON.stringify(out, null, 2));
  if (!out.ok) process.exitCode = 1;
}

main().catch((error) => { console.log(JSON.stringify({ ok: false, error: { message: error.message } })); process.exitCode = 1; });
