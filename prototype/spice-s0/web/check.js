// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Reads a finished drawing as a person does, from places and names alone, and compares its nets with
// those of the sheet. Then counts what makes a drawing hard to read.
(function (root) {
  'use strict';

  const node = typeof module === 'object';
  const { GROUND } = node ? require('./sheet.js') : root.spiceSheet;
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

  /**
   * What the lines say. Two lines are joined where one ends or bends on the other, where they run on
   * top of each other, and where a dot marks a crossing. Lines that only cross are not joined.
   */
  function read(drawing) {
    const { find, join } = groups();
    const lines = drawing.wires.map((w) => segments(w.points));
    const corners = drawing.wires.map((w) => w.points);
    const dots = drawing.joints.map((j) => [j.x, j.y]);
    for (let i = 0; i < lines.length; i++) {
      for (let k = 0; k < i; k++) {
        if (corners[i].some((p) => lines[k].some((s) => on(p, s))) || corners[k].some((p) => lines[i].some((s) => on(p, s)))) {
          join(`w${i}`, `w${k}`);
        }
      }
      dots.forEach(([x, y], d) => {
        if (lines[i].some((s) => on([x, y], s))) { join(`w${i}`, `d${d}`); }
      });
    }
    const pins = [];
    drawing.symbols.forEach((symbol, s) => symbol.pins.forEach((pin, p) => {
      const key = `p${s}.${p}`;
      pins.push({ key, element: symbol.element.name, name: pin.name, port: symbol.kind === 'port' });
      // Two symbols that touch at their pins are joined as well.
      lines.forEach((own, i) => { if (own.some((seg) => on(pin.end ?? pin.at, seg))) { join(key, `w${i}`); } });
      if (pin.flag) { join(key, `n${pin.net}`); }
      if (symbol.kind === 'port') { join(key, `n${pin.net}`); }
    }));
    return pins.map((pin) => ({ ...pin, group: find(pin.key) }));
  }

  /** The differences between the drawing and the sheet, as text. None means that they agree. */
  function compare(drawing, sheet) {
    const problems = [];
    const pins = read(drawing);
    const drawn = new Map(pins.map((p) => [`${p.port ? 'port ' : ''}${p.element}:${p.name}`, p.group]));
    const nets = new Map();
    const symbols = new Map(drawing.symbols.map((s) => [s.element.name, s]));
    for (const element of sheet.elements) {
      const symbol = symbols.get(element.name);
      if (!symbol) {
        if (!drawing.notes.some((n) => n.name === element.name)) { problems.push(`${element.name} is not drawn`); }
        continue;
      }
      for (const t of element.terminals) {
        const group = drawn.get(`${element.name}:${t.name}`);
        const hidden = symbol.hidden.find((h) => h.name === t.name);
        if (hidden) {
          const source = element.terminals.find((o) => o.name === 's')?.net;
          if (!hidden.shown && hidden.net !== source && hidden.net !== GROUND && !sheet.rails.has(hidden.net)) { problems.push(`${element.name}:${t.name} is left out`); }
        } else if (!group) {
          problems.push(`${element.name}:${t.name} is not drawn`);
        } else {
          if (!nets.has(t.net)) { nets.set(t.net, new Map()); }
          nets.get(t.net).set(group, `${element.name}:${t.name}`);
        }
      }
    }
    for (const port of sheet.ports) {
      const group = drawn.get(`port ${port}:${port}`);
      if (group) {
        if (!nets.has(port)) { nets.set(port, new Map()); }
        nets.get(port).set(group, `port ${port}`);
      }
    }
    const owner = new Map();
    for (const [net, found] of nets) {
      if (found.size > 1) { problems.push(`net ${net} is drawn in ${found.size} parts: ${[...found.values()].join(', ')}`); }
      for (const group of found.keys()) {
        if (owner.has(group) && owner.get(group) !== net) { problems.push(`nets ${owner.get(group)} and ${net} are drawn as one`); }
        owner.set(group, net);
      }
    }
    return problems;
  }

  const cuts = ([[ax, ay], [bx, by]], [x0, y0, x1, y1]) =>
    Math.max(ax, bx) > x0 + EPS && Math.min(ax, bx) < x1 - EPS && Math.max(ay, by) > y0 + EPS && Math.min(ay, by) < y1 - EPS;

  /**
   * Pairs that belong together: transistors of one kind and size that share the net of their source or
   * emitter. In a familiar drawing they stand side by side.
   */
  function pairs(drawing, sheet) {
    const height = new Map(drawing.symbols.map((s) => [s.element.name, s.y + s.at[1]]));
    const found = new Map();
    for (const e of sheet.elements) {
      const source = 'MJZ'.includes(e.letter) ? 's' : e.letter === 'Q' ? 'e' : undefined;
      const net = source && e.terminals.find((t) => t.name === source)?.net;
      if (!net || net === GROUND || sheet.rails.has(net)) { continue; }
      const key = `${e.letter}|${e.value.toUpperCase()}|${net}`;
      if (!found.has(key)) { found.set(key, []); }
      found.get(key).push(e.name);
    }
    const both = [...found.values()].filter((names) => names.length === 2);
    return { pairs: both.length, level: both.filter(([a, b]) => Math.abs(height.get(a) - height.get(b)) < 1).length };
  }

  function measure(drawing) {
    const lines = drawing.wires.flatMap((w) => segments(w.points).map((s) => ({ net: w.net, s })));
    let crossings = 0;
    const seen = new Set();
    const level = lines.filter(({ s: [a, b] }) => a[1] === b[1]);
    const upright = lines.filter(({ s: [a, b] }) => a[0] === b[0]);
    for (const h of level) {
      for (const v of upright) {
        const [x, y] = [v.s[0][0], h.s[0][1]];
        if (h.net !== v.net && x > Math.min(h.s[0][0], h.s[1][0]) + EPS && x < Math.max(h.s[0][0], h.s[1][0]) - EPS
          && y > Math.min(v.s[0][1], v.s[1][1]) + EPS && y < Math.max(v.s[0][1], v.s[1][1]) - EPS) {
          const key = `${Math.round(x)},${Math.round(y)}`;
          if (!seen.has(key)) { seen.add(key); crossings++; }
        }
      }
    }
    // A wire over a symbol, its name or its flags. The box of a symbol holds all of them.
    let covered = 0;
    let slanted = 0;
    for (const { s } of lines) { if (s[0][0] !== s[1][0] && s[0][1] !== s[1][1]) { slanted++; } }
    for (const symbol of drawing.symbols) {
      const box = [symbol.x, symbol.y, symbol.x + symbol.size[0], symbol.y + symbol.size[1]];
      if (lines.some(({ s }) => cuts(s, box))) { covered++; }
    }
    let touching = 0;
    drawing.symbols.forEach((a, i) => drawing.symbols.forEach((b, k) => {
      if (k < i && a.x < b.x + b.size[0] - EPS && b.x < a.x + a.size[0] - EPS && a.y < b.y + b.size[1] - EPS && b.y < a.y + a.size[1] - EPS) { touching++; }
    }));
    const bends = drawing.wires.reduce((sum, w) => sum + Math.max(0, w.points.length - 2), 0);
    const length = lines.reduce((sum, { s: [a, b] }) => sum + Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]), 0);
    return { crossings, bends, length: Math.round(length), covered, touching, slanted, width: Math.round(drawing.width), height: Math.round(drawing.height) };
  }

  const api = { read, compare, measure, pairs };
  if (node) { module.exports = api; } else { root.spiceCheck = api; }
})(typeof self === 'object' ? self : this);
