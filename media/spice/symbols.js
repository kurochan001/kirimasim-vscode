// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// The symbols of the elements, drawn upright: the current enters at the top. `pins` gives the place of
// each pin, `path` the strokes, and `size` the width and height without names. A side pin is on the left.
(function (root) {
  'use strict';

  const two = (path) => ({ size: [40, 60], pins: { up: [20, 0], down: [20, 60] }, path });
  const CIRCLE = 'M20 0V14M20 46V60M4 30A16 16 0 1 0 36 30A16 16 0 1 0 4 30';
  const DIAMOND = 'M20 0V12M20 48V60M20 12L36 30L20 48L4 30Z';
  // `arrow` tells the type of a transistor. It is left out when the type is not known.
  const three = (path, arrow, bulk) => ({ size: [50, 60], pins: { up: [40, 0], down: [40, 60], side: [0, 30], bulk: [50, 30] }, path, arrow, bulk });
  const MOS = 'M40 0V18H22M22 42H40V60M22 14V46M16 18V42';
  const BIPOLAR = 'M40 0V12L18 24M18 36L40 48V60M18 14V46M0 30H18';
  const JUNCTION = 'M40 0V18H20M20 42H40V60M20 12V48M0 30H20';
  const SYMBOLS = {
    R: two('M20 0V12L12 16L28 24L12 32L28 40L12 46L20 50V60'),
    C: two('M20 0V26M6 26H34M6 34H34M20 34V60'),
    L: two('M20 0V10C34 10 34 20 20 20C34 20 34 30 20 30C34 30 34 40 20 40C34 40 34 50 20 50V60'),
    // The bar is the cathode. `turned` has the second pin at the top.
    D: two('M20 0V20M8 20L20 40L32 20ZM8 40H32M20 40V60'),
    Dturned: two('M20 0V20M8 40L20 20L32 40ZM8 20H32M20 40V60'),
    V: two(`${CIRCLE}M20 19V27M16 23H24M16 37H24`),
    Vturned: two(`${CIRCLE}M20 33V41M16 37H24M16 23H24`),
    I: two(`${CIRCLE}M20 20V40M16 34L20 40L24 34`),
    Iturned: two(`${CIRCLE}M20 40V20M16 26L20 20L24 26`),
    // Controlled sources: a diamond with the sign or the arrow
    E: two(`${DIAMOND}M20 19V27M16 23H24M16 37H24`),
    Eturned: two(`${DIAMOND}M20 33V41M16 37H24M16 23H24`),
    G: two(`${DIAMOND}M20 21V39M16 33L20 39L24 33`),
    Gturned: two(`${DIAMOND}M20 39V21M16 27L20 21L24 27`),
    S: two('M20 0V18M20 42V60M20 42L32 20M18 18A2 2 0 1 0 22 18A2 2 0 1 0 18 18'),
    // `p` is the type, and the source or emitter of a p type is at the top.
    M: three(`${MOS}M0 30H16`, 'M30 38L36 42L30 46', 'M22 30H50'),
    Mp: three(`${MOS}M0 30H12M12 30A2 2 0 1 0 16 30A2 2 0 1 0 12 30`, 'M30 14L24 18L30 22', 'M22 30H50'),
    Q: three(BIPOLAR, 'M29 47L36 46L33 39', 'M18 30H50'),
    Qp: three(BIPOLAR, 'M27 14L24 21L31 22', 'M18 30H50'),
    J: three(JUNCTION, 'M12 26L20 30L12 34', 'M20 30H50'),
    Jp: three(JUNCTION, 'M20 26L12 30L20 34', 'M20 30H50'),
  };

  /** Lying on its side: what was at the top is on the left. */
  const lie = ([x, y], [width]) => [y, width - x];

  const api = { SYMBOLS, lie };
  if (typeof module === 'object') { module.exports = api; } else { root.spiceSymbols = api; }
})(typeof self === 'object' ? self : this);
