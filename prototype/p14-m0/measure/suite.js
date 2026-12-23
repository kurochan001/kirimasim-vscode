// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Runs inside VS Code (see run.js). Every result is written at once, so a stopped run keeps what it has.
'use strict';
const { readFileSync, openSync, writeSync } = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');

exports.run = async () => {
  const { mode, input, output, runs, part, parts, seconds } = JSON.parse(process.env.KIRIMASIM_P14_MEASURE);
  const out = openSync(output, 'w');
  const write = (row) => writeSync(out, JSON.stringify(row) + '\n');
  const { openPage } = await vscode.extensions.getExtension('kirimasim.kirimasim-p14-m0').activate();
  const page = await openPage();
  const placements = ['bk', 'ns'];
  const read = (name) => JSON.parse(readFileSync(path.join(input, name + '.json'), 'utf8'));
  if (mode === 'layout') {
    const all = read('layout-jobs');
    for (const j of all.filter((j, k) => k % 40 === 0 && j.graph.nodes.length < 300)) {
      for (const placement of placements) { await page.ask('layout', { graph: j.graph, placement, runs: 3 }); }
    }
    for (const [k, { graph, ...job }] of all.entries()) {
      if (k % parts !== part) { continue; }
      for (const placement of placements) {
        const { ms, error } = await page.ask('layout', { graph, placement, runs });
        write({ ...job, placement, nodes: graph.nodes.length, edges: graph.edges.length, ms, error });
      }
    }
  } else if (mode === 'svg') {
    // The drawings of some modules, to look at.
    for (const [level, list] of Object.entries(read('ibex').graphs)) {
      for (const graph of list.filter((g) => ['ibex_counter', 'ibex_wb_stage', 'ibex_fetch_fifo'].includes(g.definition))) {
        const { svg, error } = await page.ask('draw', { graph, placement: 'bk', keep: true });
        write({ name: `${graph.definition}-${level}`, svg, error });
      }
    }
  } else {
    for (const { name, graph } of read('draw-jobs')) {
      const nodes = graph.nodes.length;
      for (let k = 0; k < runs; k++) { write({ name, nodes, ...await page.ask('draw', { graph, placement: 'bk' }) }); }
      write({ name, nodes, edges: graph.edges.length, ...await page.ask('pan', { graph, placement: 'bk', seconds }) });
    }
  }
  write({ done: true });
};
