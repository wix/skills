#!/usr/bin/env node
'use strict';

// Prints what follows a finished import, as one JSON object: { next: ask|start|none, reason, … }. Read-only.
//   node scripts/makeover-offer.js <projectDir>
// What to do with the answer: resources/rp-makeover/SKILL.md.
const { makeoverOffer } = require('../lib/makeover-offer.js');

const dir = process.argv[2];
if (!dir || dir.startsWith('-') || process.argv.length > 3) {
  console.error('Usage: node scripts/makeover-offer.js <projectDir>');
  process.exitCode = 2;
} else {
  makeoverOffer(dir).then((offer) => console.log(JSON.stringify(offer, null, 2)), (error) => { console.error(`makeover-offer: ${error.message}`); process.exitCode = 1; });
}
