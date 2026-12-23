// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Writes layout-jobs.json of prepare.py without names, so that a host without the RTL can measure the same layouts.
//     node measure/pack.js <layout-jobs.json> <layout-jobs.json.br>
// A label becomes as many "x" and a signal or pin a number, because the layout uses only lengths and which lines meet.
'use strict';
const { readFileSync, writeFileSync } = require('node:fs');
const { brotliCompressSync, constants } = require('node:zlib');

function strip(graph) {
  const numbers = new Map([['', ''], ['clock', 'clock']]); // the page places these two by name
  const number = (s) => numbers.get(s) ?? numbers.set(s, String(numbers.size)).get(s);
  return {
    nodes: graph.nodes.map(({ id, kind, label, definition }) =>
      ({ id, kind, label: 'x'.repeat(label.length), definition: definition && 'x'.repeat(definition.length) })),
    edges: graph.edges.map((e) => ({ from: e.from, fromPort: number(e.fromPort), to: e.to, toPort: number(e.toPort), signal: number(e.signal) })),
  };
}

module.exports = { strip };
if (require.main === module) {
  const [, , input, output] = process.argv;
  const jobs = JSON.parse(readFileSync(input, 'utf8'));
  const text = JSON.stringify(jobs.map(({ graph, name, ...job }, k) =>
    ({ ...job, name: job.set === 'module' ? name : `signal ${k}`, graph: strip(graph) })));
  writeFileSync(output, brotliCompressSync(text, { params: {
    [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: text.length } }));
}
