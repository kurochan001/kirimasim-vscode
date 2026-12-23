// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// The layout times without a window:
//     node measure/node.js <layout-jobs.json or .br> <result.jsonl> [runs] [every n-th job] [the first job]
// Like the page, it runs elkjs in a worker, counts the way there and back, and stops a layout after 60 seconds.
'use strict';
const { readFileSync, openSync, writeSync } = require('node:fs');
const { Worker, isMainThread, parentPort } = require('node:worker_threads');
const { brotliDecompressSync } = require('node:zlib');
const ELK = require('elkjs/lib/elk.bundled.js');
const { convert, enough, PLACEMENTS } = require('../web/elkgraph.js');

const LIMIT = 60_000;

async function main() {
  const [, , input, output, runs = '10', step = '1', first = '0'] = process.argv;
  const file = readFileSync(input);
  const jobs = JSON.parse(input.endsWith('.br') ? brotliDecompressSync(file) : file).filter((_, k) => k % Number(step) === Number(first));
  const small = jobs.filter((j) => j.graph.nodes.length < 300);
  let worker;
  const time = async (graph, placement) => {
    const g = convert(graph, placement);
    let timer;
    const begin = performance.now();
    const error = await new Promise((resolve) => {
      timer = setTimeout(resolve, LIMIT, 'timeout');
      worker.removeAllListeners().once('message', (m) => resolve(m.error)).once('error', (e) => resolve(String(e.message || e)));
      worker.postMessage(g);
    });
    const ms = performance.now() - begin;
    clearTimeout(timer);
    if (error === 'timeout') { await worker.terminate(); await start(20); }
    if (error) { throw new Error(error); }
    return ms;
  };
  // A new worker first lays out some graphs, so that no measured one pays for compiling elkjs.
  const start = async (warm) => {
    worker = new Worker(__filename, { resourceLimits: { stackSizeMb: 1 } }); // about the stack of a browser
    for (const j of small.filter((_, k) => k % Math.ceil(small.length / warm) === 0)) { await time(j.graph, 'bk'); }
  };
  await start(60);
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
  await worker.terminate();
}

if (isMainThread) {
  main();
} else {
  const elk = new ELK();
  parentPort.on('message', (g) => elk.layout(g).then((result) => parentPort.postMessage({ result }),
    (e) => parentPort.postMessage({ error: String(e.message || e) })));
}
