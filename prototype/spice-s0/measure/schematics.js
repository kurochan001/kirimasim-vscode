// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// The time from a circuit to its schematic in Chrome, with elkjs in a worker as in the extension:
//     node measure/schematics.js <circuits.jsonl or .br> <result.jsonl> [runs]
'use strict';
const { writeFileSync } = require('node:fs');
const load = require('./load.js');
const { browse } = require('./chrome.js');

const [, , input, output, runs = '10'] = process.argv;
const all = load(input);
const rows = [];

async function main() {
  const elk = new ELK({ workerFactory: () => new Worker('/elk-worker.min.js') });
  const holder = document.getElementById('sheet');
  const place = async (sheet) => {
    const t = [performance.now()];
    const { drawing: done, nodes, edges } = await spiceArrange.arrange(sheet, elk);
    t.push(performance.now());
    const problems = spiceCheck.compare(done, sheet);
    t.push(performance.now());
    holder.innerHTML = spiceSvg.svg(done, sheet.rails);
    holder.getBoundingClientRect();
    t.push(performance.now());
    return { nodes, edges, problems: problems.length,
      ms: [t[3] - t[0], t[1] - t[0], t[2] - t[1], t[3] - t[2]].map((v) => +v.toFixed(2)) };
  };
  const read = (s) => ({ ...s, rails: new Map(s.rails) });
  let last;
  for (let next; (next = await ask({ last }));) {
    const sheet = read(next.sheet);
    if (next.warm) { last = undefined; for (let i = 0; i < 5; i++) { await place(sheet); } continue; }
    const results = [];
    try {
      for (let i = 0, spent = 0; i < next.runs && (i < 3 || spent < 30000); i++) {
        results.push(await place(sheet));
        spent += results.at(-1).ms[0];
      }
    } catch (error) {
      last = { sheet: sheet.name, elements: sheet.elements.length, error: String(error?.message ?? error) };
      continue;
    }
    last = { sheet: sheet.name, elements: sheet.elements.length, nodes: results[0].nodes, edges: results[0].edges, problems: results[0].problems, runs: results.map((r) => r.ms) };
  }
}

const plain = (sheet) => ({ ...sheet, rails: [...sheet.rails] });
const queue = [...all.filter((s) => s.elements.length < 60).slice(0, 40).map((sheet) => ({ sheet: plain(sheet), warm: true })),
  ...all.map((sheet) => ({ sheet: plain(sheet), runs: Number(runs) }))];
browse({ scripts: ['/elk-api.js', '/symbols.js', '/sheet.js', '/layout.js', '/svg.js', '/check.js', '/arrange.js'], body: '<div id="sheet"></div>', main,
  answer: ({ last }) => { if (last) { rows.push(last); } return queue.shift(); } })
  .then(() => writeFileSync(output, rows.map((r) => JSON.stringify(r)).join('\n') + '\n'));
