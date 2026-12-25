// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// From a sheet to its drawing. elkjs orders the columns from a random start, so a small sheet is placed
// several times and the drawing with the fewest crossings stays. The same sheet always gives the same drawing.
// On a large flat sheet, rows from the current paths pull connected parts far away from each other. There
// elkjs chooses the rows as well.
(function (root) {
  'use strict';

  const node = typeof module === 'object';
  const { convert, drawing } = node ? require('./layout.js') : root.spiceLayout;
  const { measure } = node ? require('./check.js') : root.spiceCheck;

  const TRIES = 8;
  const SMALL = 150; // wires

  async function arrange(sheet, elk, options = {}) {
    const small = convert(sheet, options).graph.edges.length <= SMALL;
    const { tries = small ? TRIES : 1, rows = small, labels } = options;
    const place = async (seed) => {
      const input = convert(sheet, { rows, labels, elk: { 'elk.randomSeed': String(seed) } });
      const { children, edges } = input.graph;
      return { drawing: drawing(input, await elk.layout(input.graph)), nodes: children.length, edges: edges.length };
    };
    let best = await place(1);
    if (tries > 1) {
      best.crossings = measure(best.drawing).crossings;
      for (let seed = 2; seed <= tries && best.crossings; seed++) {
        const next = await place(seed);
        next.crossings = measure(next.drawing).crossings;
        if (next.crossings < best.crossings) { best = next; }
      }
    }
    return { drawing: best.drawing, nodes: best.nodes, edges: best.edges };
  }

  const api = { arrange, TRIES, SMALL };
  if (node) { module.exports = api; } else { root.spiceArrange = api; }
})(typeof self === 'object' ? self : this);
