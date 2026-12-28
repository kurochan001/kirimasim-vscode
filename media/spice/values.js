// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Where the values of a run stand in a finished drawing (SPICE-13): the voltage beside the name of its net,
// the current beside its element. The drawing stays as it is. A value never covers anything, so one that
// finds no room is left out, and the page says how many there are.
(function (root) {
  'use strict';

  const node = typeof module === 'object';
  const { GROUND } = node ? require('./sheet.js') : root.spiceSheet;
  const { textWidth, flagRoom } = node ? require('./layout.js') : root.spiceLayout;

  const HEIGHT = 13;
  const CELL = 64;
  const STEP = 12; // between the places that are tried along a wire
  const FAR = 60; // from its element, a current could belong to another one,
  const APART = 10; // and also this near to another element
  const BESIDE = 5; // The same of a voltage and the names and wires of other nets

  /** What takes room, as boxes [left, top, right, bottom] that can be asked for quickly. `element` or `net`
      says what a box belongs to. */
  function taken() {
    const cells = new Map();
    const each = ([x0, y0, x1, y1], act) => {
      for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++) {
        for (let y = Math.floor(y0 / CELL); y <= Math.floor(y1 / CELL); y++) { if (act(`${x},${y}`)) { return true; } }
      }
      return false;
    };
    const over = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    const any = (box, wanted) => each(box, (key) => (cells.get(key) ?? []).some((other) => over(box, other.box) && wanted(other)));
    return {
      add: (box, owner = {}) => { each(box, (key) => { if (!cells.has(key)) { cells.set(key, []); } cells.get(key).push({ box, ...owner }); }); },
      has: (box) => any(box, () => true),
      /** Whether another thing of this kind is so near that a text there could belong to it. */
      crowded: ([x0, y0, x1, y1], kind, own, room) =>
        any([x0 - room, y0 - room, x1 + room, y1 + room], (other) => other[kind] !== undefined && other[kind] !== own),
    };
  }

  const line = ([ax, ay], [bx, by]) => [Math.min(ax, bx) - 1, Math.min(ay, by) - 1, Math.max(ax, bx) + 1, Math.max(ay, by) + 1];
  const moved = (box, { x, y }) => [box[0] + x, box[1] + y, box[2] + x, box[3] + y];
  const boxOf = ({ x, y, width, height }) => [x, y, x + width, y + height];
  const union = (boxes) => boxes.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
  /** The body of a symbol, its names, and the names and signs at its pins, in the drawing. */
  const rooms = (s) => (s.inner ?? s.rects).map((rect) => moved(rect, s));

  /** Everything that a value has to leave free. */
  function obstacles({ symbols, wires, names, notes }) {
    const all = taken();
    for (const s of symbols) {
      const { element } = s;
      rooms(s).forEach((box) => all.add(box, { element }));
      s.leads?.forEach(([a, b]) => all.add(moved(line(a, b), s)));
    }
    for (const { net, points } of wires) { points.slice(1).forEach((b, i) => all.add(line(points[i], b), { net })); }
    for (const name of names) { all.add(boxOf(name), { net: name.net }); }
    for (const { text, at: [x, y] } of notes) { all.add([x, y - 10, x + textWidth(text), y + 3]); }
    return all;
  }

  /** Beside a box: at its right and left, below and above it, and then at its corners. */
  const around = ([x0, y0, x1, y1], w) => {
    const [cx, cy] = [(x0 + x1 - w) / 2, (y0 + y1 - HEIGHT) / 2];
    const [below, above] = [y1 + 1, y0 - HEIGHT - 1];
    return [[x1 + 2, cy], [x0 - w - 2, cy], [cx, below], [cx, above], [x0, below], [x0, above], [x1 - w, below], [x1 - w, above],
      ...[y1 - HEIGHT, y0, below, above].flatMap((y) => [[x0 - w - 2, y], [x1 + 2, y]])];
  };

  /** The places for a current: with the names, beside the symbol, and below or above all of it. */
  function near(symbol, w) {
    const all = rooms(symbol);
    const [body, ...names] = all.slice(0, all.length - symbol.pins.filter((p) => p.flag).length);
    const whole = union(all);
    const middle = (body[0] + body[2] - w) / 2;
    return [...names.flatMap(([x0, y0, x1, y1]) => [y1 + 1, y0 - HEIGHT - 1].flatMap((y) => [[x0, y], [x1 - w, y]])), ...around(body, w),
      [middle, whole[3] + 1], [middle, whole[1] - HEIGHT - 1]]
      .filter(([x, y]) => x < body[2] + FAR && x + w > body[0] - FAR && y < body[3] + FAR && y + HEIGHT > body[1] - FAR);
  }

  const wide = (text) => textWidth(text) + 6;

  /** Along the wires of a net, the longest first: above and below a level one, beside an upright one. */
  function along(wires, w) {
    const parts = wires.flatMap(({ points }) => points.slice(1).map((b, i) => [points[i], b]));
    const size = ([a, b]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
    return parts.sort((a, b) => size(b) - size(a)).flatMap(([a, b]) => {
      const [x0, y0, x1, y1] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
      const level = x1 - x0 >= y1 - y0;
      const [from, to] = level ? [x0, Math.max(x0, x1 - w)] : [y0, Math.max(y0, y1 - HEIGHT)];
      const spots = [];
      for (let v = from; v <= to; v += STEP) { spots.push(...(level ? [[v, y0 - HEIGHT - 2], [v, y0 + 2]] : [[x0 + 3, v], [x0 - w - 3, v]])); }
      return spots;
    });
  }

  /** From the first to the second end of an element that has a symbol: where a positive current goes. */
  function flow({ box, pins }) {
    if (box || pins.length < 2) { return undefined; }
    const [from, to] = pins[0].index < pins[1].index ? pins : [pins[1], pins[0]];
    const [dx, dy] = [to.at[0] - from.at[0], to.at[1] - from.at[1]];
    return Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
  }

  const ARROWS = { '1,0': '→', '-1,0': '←', '0,1': '↓', '0,-1': '↑' };
  /** The sign for the way of a current. A box says nothing about it, so there the value keeps its own sign. */
  function arrow(symbol, value) {
    const way = value && flow(symbol);
    return way ? ARROWS[way.map((v) => (value < 0 ? -v : v) || 0).join()] : undefined;
  }

  /**
   * `voltages` holds a text for each net, `currents` one for each element. Gives the places of the texts
   * with their boxes, and what found none. A net that is named at its pins has its value at each of them.
   */
  function values(drawing, voltages, currents) {
    const { symbols, wires, names } = drawing;
    const all = obstacles(drawing);
    const placed = [];
    const missing = [];
    const put = (what, text, spots) => {
      const [kind, room] = what.net === undefined ? ['element', APART] : ['net', BESIDE];
      const width = wide(text);
      const spot = spots(width).find(([x, y]) => {
        const box = [x, y, x + width, y + HEIGHT];
        return !all.has(box) && !all.crowded(box, kind, what[kind], room);
      });
      if (!spot) { return false; }
      const [x, y] = spot;
      all.add([x - 1, y - 1, x + width + 1, y + HEIGHT + 1], what);
      placed.push({ ...what, text, x, y, width, height: HEIGHT });
      return true;
    };
    // What has the fewest places to choose from comes first.
    for (const s of symbols) {
      const { element } = s;
      const text = currents.get(element);
      if (text !== undefined && !put({ element }, text, (w) => near(s, w))) { missing.push({ element }); }
    }
    const done = new Set();
    const left = new Set();
    for (const s of symbols) {
      for (const pin of s.pins) {
        const { net } = pin;
        const text = pin.flag && net !== GROUND ? voltages.get(net) : undefined;
        if (text === undefined) { continue; }
        const box = flagRoom(pin, { shown: () => pin.text });
        (put({ net }, text, (w) => around(box, w)) ? done : left).add(net);
      }
    }
    for (const [net, text] of voltages) {
      const own = wires.filter((wire) => wire.net === net);
      if (!own.length) { continue; }
      const named = [...names.filter((name) => name.net === net).map(boxOf), ...symbols.filter((s) => s.port === net).map((s) => moved(s.body, s))];
      (put({ net }, text, (w) => [...named.flatMap((box) => around(box, w)), ...along(own, w)]) ? done : left).add(net);
    }
    missing.push(...[...left].filter((net) => !done.has(net)).map((net) => ({ net })));
    return { placed, missing };
  }

  const api = { values, arrow, obstacles, HEIGHT };
  if (node) { module.exports = api; } else { root.spiceValues = api; }
})(typeof self === 'object' ? self : this);
