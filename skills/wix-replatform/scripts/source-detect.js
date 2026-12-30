#!/usr/bin/env node
'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { detectSource } = require('../source-detect');

async function run([project, flag, url, ...extra], options = {}) {
  if (!project || flag !== '--source-url' || !url || extra.length) {
    throw new Error('Usage: node scripts/source-detect.js <projectDir> --source-url <url>');
  }
  const { schemaVersion, sourceUrl, resolvedUrl, status, reachability, result, platform, support, entityCheck } =
    await detectSource({ ...options, url, mode: 'full' });
  const { id, confidence, signals } = platform;
  const decision = {
    schemaVersion, sourceUrl, resolvedUrl: resolvedUrl ?? null, status, reachability, result,
    platform: { id, confidence, signals }, support,
    ...(entityCheck ? { entityCheck } : {}),
  };
  const dir = path.join(project, 'discovery');
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, 'source-platform.json');
  const temp = file + '.' + randomUUID();
  await fs.writeFile(temp, JSON.stringify(decision, null, 2) + '\n', { mode: 0o600 });
  await fs.rename(temp, file);
  return decision;
}

if (require.main === module) {
  run(process.argv.slice(2)).then(answer => console.log(JSON.stringify(answer))).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { run };
