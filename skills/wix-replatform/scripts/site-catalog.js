#!/usr/bin/env node
'use strict';

// Saves the site's catalog as names and web addresses, for a storefront built from a design.
//
//   node skills/wix-replatform/scripts/site-catalog.js --project-dir <migration project> [--index <branch number>]
//
// Reads every product and category of the project's site (reads only, all pages) and writes
// frontend/catalog.json: { products: [{ name, slug }], categories: [{ name, slug }] }. With --index it is
// written in that site branch's folder. A failed or partial read writes nothing.
const fs = require('node:fs');
const path = require('node:path');

async function siteCatalog(projectDir, { index = null, wix, writers }) {
  let dir = projectDir;
  if (index !== null) {
    dir = require('../lib/site-branches.js').branchDir(projectDir, index);
    if (!fs.existsSync(path.join(dir, 'orchestration', 'destination.json'))) throw new Error(`branch ${index} is not prepared yet: run site-branches.js prepare --index ${index} first`);
  }
  const products = await writers.queryAllStoresProducts(wix);
  const categories = await writers.queryAllStoresCategories(wix);
  const rows = (list) => list.map(({ name, slug }) => ({ name, slug }));
  const file = path.join(dir, 'frontend', 'catalog.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify({ products: rows(products), categories: rows(categories) }, null, 2)}\n`);
  fs.renameSync(`${file}.tmp`, file);
  return { ok: true, file, products: products.length, categories: categories.length };
}

function parseArgs(argv) {
  const args = { projectDir: null, index: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--project-dir' && argv[i + 1]) args.projectDir = path.resolve(argv[++i]);
    else if (argv[i] === '--index' && /^[1-9]\d*$/.test(argv[i + 1] || '')) args.index = Number(argv[++i]);
    else throw new Error(`unknown or incomplete argument ${argv[i]}`);
  }
  if (!args.projectDir) throw new Error('usage: site-catalog.js --project-dir <dir> [--index <n>]');
  return args;
}

async function main() {
  const { projectDir, index } = parseArgs(process.argv.slice(2));
  const { readEnvFile } = require('../lib/config-env.js');
  const site = (await readEnvFile(path.join(projectDir, 'config', 'wix.env')).catch(() => ({}))).WIX_SITE_ID;
  if (!site) throw new Error('config/wix.env names no WIX_SITE_ID: --project-dir is the migration project, not a branch folder');
  const writers = require('../resources/rp-target-wix/lib/wix-writers.js');
  const tokenSource = require('../lib/wix-auth.js').createWixTokenSource({ projectDir, siteId: site });
  const wix = writers.createWixClient({ siteId: site, tokenSource });
  console.log(JSON.stringify(await siteCatalog(projectDir, { index, wix, writers }), null, 2));
}

module.exports = { siteCatalog, parseArgs };

if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
