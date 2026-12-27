// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// From a sheet to its drawing. elkjs orders the columns from a random start, so a small sheet is placed
// several times and the drawing with the fewest crossings stays. The same sheet always gives the same
// drawing. On a large flat sheet, rows from the current paths pull connected parts far away from each
// other. There elkjs chooses the rows as well.
(function (root) {
  'use strict';

  const node = typeof module === 'object';
  const { convert, drawing } = node ? require('./layout.js') : root.spiceLayout;
  const { crossings } = node ? require('./check.js') : root.spiceCheck;

  const TRIES = 8;
  const SMALL = 150; // wires

  /** The drawing, or the word with which `place` gave up. */
  async function arrange(sheet, place, options = {}) {
    const small = convert(sheet, options).graph.edges.length <= SMALL;
    const { tries = small ? TRIES : 1, rows = small, labels } = options;
    let best;
    let fewest = Infinity;
    for (let seed = 1; seed <= tries && fewest; seed++) {
      const input = convert(sheet, { rows, labels, seed });
      const placed = await place(input.graph);
      if (typeof placed === 'string') { return placed; }
      const next = drawing(input, placed);
      const count = tries > 1 ? crossings(next) : 0;
      if (count < fewest) { best = next; fewest = count; }
    }
    return best;
  }

  const api = { arrange, TRIES, SMALL };
  if (node) { module.exports = api; } else { root.spiceArrange = api; }
})(typeof self === 'object' ? self : this);
