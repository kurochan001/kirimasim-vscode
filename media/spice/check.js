// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Reads a finished drawing as a person does, from places, dots and names alone, and compares its nets
// with those of the sheet (SPICE-02). Then counts what makes a drawing hard to read.
(function (root) {
  'use strict';

  const node = typeof module === 'object';
  const { GROUND, plainBulk, roles } = node ? require('./sheet.js') : root.spiceSheet;
  const EPS = 0.6;

  const segments = (points) => points.slice(1).map((b, i) => [points[i], b]).filter(([a, b]) => a[0] !== b[0] || a[1] !== b[1]);
  const within = (v, a, b) => v >= Math.min(a, b) - EPS && v <= Math.max(a, b) + EPS;
  /** Whether a point lies on a segment, which is level or upright. */
  const on = ([x, y], [[ax, ay], [bx, by]]) => within(x, ax, bx) && within(y, ay, by);

  function groups() {
    const parent = new Map();
    const find = (key) => {
      if (!parent.has(key)) { parent.set(key, key); }
      while (parent.get(key) !== key) { parent.set(key, parent.get(parent.get(key))); key = parent.get(key); }
      return key;
    };
    return { find, join: (a, b) => parent.set(find(a), find(b)) };
  }

  const extent = (points) => [Math.min(...points.map((p) => p[0])) - EPS, Math.min(...points.map((p) => p[1])) - EPS,
    Math.max(...points.map((p) => p[0])) + EPS, Math.max(...points.map((p) => p[1])) + EPS];

  /**
   * What the lines say. Two lines are joined where one ends or bends on the other, where they run on
   * top of each other, and where a dot marks a crossing. Lines that only cross are not joined. Pins with
   * the same name beside them belong together, and so do those with a ground symbol.
   */
  function read(drawing) {
    const { find, join } = groups();
    const wires = drawing.wires.map((w) => ({ points: w.points, lines: segments(w.points), box: extent(w.points) }));
    const near = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
    const meets = (a, b) => a.points.some((p) => b.lines.some((s) => on(p, s)));
    wires.forEach((a, i) => {
      for (let k = 0; k < i; k++) {
        if (near(a.box, wires[k].box) && (meets(a, wires[k]) || meets(wires[k], a))) { join(`w${i}`, `w${k}`); }
      }
      drawing.dots.forEach(({ x, y }, d) => {
        if (near(a.box, [x, y, x, y]) && a.lines.some((s) => on([x, y], s))) { join(`w${i}`, `d${d}`); }
      });
    });
    const pins = [];
    drawing.symbols.forEach((symbol, s) => symbol.pins.forEach((pin, p) => {
      const key = `p${s}.${p}`;
      const [x, y] = pin.at;
      wires.forEach(({ box, lines }, i) => { if (near(box, [x, y, x, y]) && lines.some((line) => on(pin.at, line))) { join(key, `w${i}`); } });
      if (pin.flag || symbol.port !== undefined) { join(key, `n${pin.net === GROUND ? GROUND : ` ${pin.text}`}`); }
      pins.push({ key, owner: symbol.port === undefined ? `${symbol.element}:${pin.index}` : `port ${symbol.port}` });
    }));
    return new Map(pins.map(({ key, owner }) => [owner, find(key)]));
  }

  /**
   * The differences between the drawing and the sheet. None means that they agree. `element` and
   * `terminal` are numbers in the sheet.
   */
  function compare(drawing, sheet) {
    const problems = [];
    const drawn = read(drawing);
    const rails = new Set(sheet.rails.map(([net]) => net));
    const symbols = new Map(drawing.symbols.filter((s) => s.port === undefined).map((s) => [s.element, s]));
    const notes = new Set(drawing.notes.map((n) => n.element));
    const nets = new Map(); // of the sheet: the groups of the drawing that belong to each net
    const found = (net, group, pin) => {
      if (!nets.has(net)) { nets.set(net, new Map()); }
      if (!nets.get(net).has(group)) { nets.get(net).set(group, pin); }
    };
    sheet.elements.forEach((element, index) => {
      const symbol = symbols.get(index);
      if (!symbol) {
        if (!notes.has(index) || element.terminals.length) { problems.push({ type: 'element', element: index }); }
        return;
      }
      element.terminals.forEach(({ net }, terminal) => {
        const group = drawn.get(`${index}:${terminal}`);
        const label = symbol.texts.find((t) => t.index === terminal);
        if (group) {
          found(net, group, { element: index, terminal });
        } else if (label) {
          // The name is written out, so it joins the pins with this name. It must be the name of its net.
          if (label.net !== net) { problems.push({ type: 'terminal', element: index, terminal }); }
        } else if (!symbol.hidden.includes(terminal) || !plainBulk({ ...roles(element), bulk: terminal }, element.terminals, sheet.rails)) {
          problems.push({ type: 'terminal', element: index, terminal });
        }
      });
    });
    for (const port of sheet.ports) {
      if (rails.has(port) || port === GROUND) { continue; }
      const group = drawn.get(`port ${port}`);
      if (group) { found(port, group, { port }); } else { problems.push({ type: 'port', port }); }
    }
    const owner = new Map();
    for (const [net, parts] of nets) {
      if (parts.size > 1) { problems.push({ type: 'split', net, pins: [...parts.values()] }); }
      for (const group of parts.keys()) {
        if (owner.has(group)) { problems.push({ type: 'joined', nets: [owner.get(group), net] }); }
        owner.set(group, net);
      }
    }
    return problems;
  }

  const cuts = ([[ax, ay], [bx, by]], [x0, y0, x1, y1]) =>
    Math.max(ax, bx) > x0 + EPS && Math.min(ax, bx) < x1 - EPS && Math.max(ay, by) > y0 + EPS && Math.min(ay, by) < y1 - EPS;
  const lines = (drawing) => drawing.wires.flatMap((w) => segments(w.points).map((s) => ({ net: w.net, s })));

  /** The places where wires of different nets cross. */
  function crossings(drawing) {
    const all = lines(drawing);
    const seen = new Set();
    const level = all.filter(({ s: [a, b] }) => a[1] === b[1]);
    const upright = all.filter(({ s: [a, b] }) => a[0] === b[0]);
    const inside = (v, a, b) => v > Math.min(a, b) + EPS && v < Math.max(a, b) - EPS;
    for (const h of level) {
      for (const v of upright) {
        const [x, y] = [v.s[0][0], h.s[0][1]];
        if (h.net !== v.net && inside(x, h.s[0][0], h.s[1][0]) && inside(y, v.s[0][1], v.s[1][1])) { seen.add(`${Math.round(x)},${Math.round(y)}`); }
      }
    }
    return seen.size;
  }

  /** What lies on top of each other: wires over symbols, symbols over symbols, and names over either. For the tests. */
  function overlaps(drawing) {
    const all = lines(drawing);
    const places = drawing.symbols.map(({ x, y, rects }) => rects.map((r) => [r[0] + x, r[1] + y, r[2] + x, r[3] + y]));
    const boxes = places.flat();
    const names = drawing.names.map(({ x, y, width, height }) => [x, y, x + width, y + height]);
    const over = (a, b) => a[0] < b[2] - EPS && b[0] < a[2] - EPS && a[1] < b[3] - EPS && b[1] < a[3] - EPS;
    return {
      covered: places.filter((own) => own.some((b) => all.some(({ s }) => cuts(s, b)))).length,
      touching: places.reduce((sum, own, i) => sum + places.slice(0, i).filter((others) => own.some((a) => others.some((b) => over(a, b)))).length, 0),
      slanted: all.filter(({ s: [a, b] }) => a[0] !== b[0] && a[1] !== b[1]).length,
      struck: names.filter((n, i) => all.some(({ s }) => cuts(s, n)) || boxes.some((b) => over(n, b)) || names.some((m, k) => k < i && over(n, m))).length,
    };
  }

  const api = { read, compare, crossings, overlaps };
  if (node) { module.exports = api; } else { root.spiceCheck = api; }
})(typeof self === 'object' ? self : this);
