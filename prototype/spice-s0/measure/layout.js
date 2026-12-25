// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Places every sheet of the exported circuits, checks each drawing and writes one result a line:
//     node measure/layout.js <circuits.jsonl or .br> <result.jsonl> [runs] [folder for the drawings]
'use strict';
const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const ELK = require('elkjs');
const load = require('./load.js');
const { arrange } = require('../web/arrange.js');
const { compare, measure, pairs } = require('../web/check.js');
const { svg } = require('../web/svg.js');

const VARIANTS = {
  chosen: {}, // as the view would draw it
  rows: { rows: true }, // rows from the current paths, whatever the size
  elk: { rows: false }, // rows by elkjs
  once: { tries: 1, rows: true }, // one start instead of eight
  wires: { tries: 1, rows: true, labels: Infinity }, // every net as wires, without labels
};
const [, , input, output, runs = '5', folder] = process.argv;

(async () => {
  const elk = new ELK();
  const all = load(input);
  for (const sheet of all.filter((s) => s.elements.length < 60)) { await arrange(sheet, elk); } // warm up
  const lines = [];
  for (const sheet of all) {
    for (const [variant, options] of Object.entries(VARIANTS)) {
      const row = { sheet: sheet.name, elements: sheet.elements.length, variant };
      try {
        const times = [];
        let done;
        for (let run = 0; run < Number(runs) && (run < 2 || times.reduce((a, b) => a + b) < 20000); run++) {
          const start = performance.now();
          const { drawing, ...size } = await arrange(sheet, elk, options);
          const problems = compare(drawing, sheet);
          times.push(performance.now() - start);
          done = drawing;
          Object.assign(row, size, { problems });
        }
        Object.assign(row, measure(done), pairs(done, sheet), { ms: times.map((t) => +t.toFixed(2)) });
        if (folder) {
          mkdirSync(folder, { recursive: true });
          writeFileSync(path.join(folder, `${sheet.name.replace(/[^\w.-]/g, '_')}.${variant}.svg`), svg(done, sheet.rails));
        }
      } catch (error) {
        row.error = String(error?.message ?? error).split('\n')[0].slice(0, 200);
      }
      lines.push(JSON.stringify(row));
    }
  }
  writeFileSync(output, lines.join('\n') + '\n');
})();
