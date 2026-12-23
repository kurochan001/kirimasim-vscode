// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// The layout times without a window: node measure/node.js <layout-jobs.json or .br> <result.jsonl> [runs] [every n-th job]
'use strict';
const { readFileSync, openSync, writeSync } = require('node:fs');
const { brotliDecompressSync } = require('node:zlib');
const ELK = require('elkjs/lib/elk.bundled.js');
const { convert, enough, PLACEMENTS } = require('../web/elkgraph.js');

(async () => {
  const [, , input, output, runs = '10', step = '1'] = process.argv;
  const file = readFileSync(input);
  const jobs = JSON.parse(input.endsWith('.br') ? brotliDecompressSync(file) : file).filter((_, k) => k % Number(step) === 0);
  const elk = new ELK();
  const time = async (graph, placement) => {
    const g = convert(graph, placement);
    const begin = performance.now();
    await elk.layout(g);
    return performance.now() - begin;
  };
  for (const j of jobs.filter((j) => j.graph.nodes.length < 300).slice(0, 200)) { for (const p of Object.keys(PLACEMENTS)) { await time(j.graph, p); } }
  const out = openSync(output, 'w');
  for (const { graph, ...job } of jobs) {
    for (const placement of Object.keys(PLACEMENTS)) {
      const row = { ...job, placement, nodes: graph.nodes.length, edges: graph.edges.length, ms: [] };
      try {
        while (!enough(row.ms, Number(runs))) { row.ms.push(await time(graph, placement)); }
      } catch (e) { row.error = String(e.message || e).slice(0, 200); }
      writeSync(out, JSON.stringify(row) + '\n');
    }
  }
})();
