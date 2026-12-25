// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

'use strict';
const { readFileSync } = require('node:fs');
const { brotliDecompressSync } = require('node:zlib');
const { sheets } = require('../web/sheet.js');

/** The sheets of a file with one exported netlist a line, as text or compressed. */
module.exports = (file) => (file.endsWith('.br') ? brotliDecompressSync(readFileSync(file)) : readFileSync(file)).toString().trim().split('\n')
  .flatMap((line) => sheets(JSON.parse(line)));
