#!/usr/bin/env node
'use strict';

// A Lovable store, read as its rendered pages show it. Everything is the shared browser adapter's.
const path = require('node:path');
const adapter = require('../../rp-quick-runtime/lib/rendered-adapter.js').createAdapter({ adapterDir: path.resolve(__dirname, '..'), label: 'Lovable' });

if (require.main === module) adapter.cli();
module.exports = adapter;
