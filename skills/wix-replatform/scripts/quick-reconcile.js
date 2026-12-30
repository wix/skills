#!/usr/bin/env node
'use strict';
const path = require('node:path');
const { reconcile } = require('../lib/quick-reconcile.js');
async function main() {
  if (!process.argv[2]) throw new Error('Usage: quick-reconcile.js <projectDir> [--empty-site-check]');
  const result = await reconcile(path.resolve(process.argv[2]), { emptySiteCheck: process.argv.includes('--empty-site-check') });
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
