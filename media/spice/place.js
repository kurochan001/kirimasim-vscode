// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// The drawing of a sheet whose symbols the user placed. The places are known, so only the wires and the
// names of the nets have to be found, each time anew. A place is that of the middle of a symbol, in steps
// of the grid, with the way it stands: { x, y, turn, mirror }. `places` holds one for each element and
// port of the sheet, or null for one that has none yet, such as an element that was added to the netlist.
(function (root) {
  'use strict';

  const node = typeof module === 'object';
  const { GRID } = node ? require('./symbols.js') : root.spiceSymbols;
  const { plan, shapeOf, portOf, put, dots, withNotes, notesUnder, textWidth, OUT, UPRIGHT } = node ? require('./layout.js') : root.spiceLayout;
  const { route } = node ? require('./route.js') : root.spiceRoute;

  const REACH = 80; // steps, how far a free place is looked for
  const CLOSE = 5; // px. Pins of symbols this far apart cannot be taken for one.
  const APART = 10; // px between symbols that the user puts side by side

  const moved = (r, { x, y }) => [r[0] + x * GRID, r[1] + y * GRID, r[2] + x * GRID, r[3] + y * GRID];
  const over = (a, b, gap = 0) => a[0] < b[2] + gap && b[0] < a[2] + gap && a[1] < b[3] + gap && b[1] < a[3] + gap;

  /** Every step within REACH, the nearest first. */
  let rings;
  function around() {
    if (!rings) {
      rings = [];
      for (let x = -REACH; x <= REACH; x++) { for (let y = -REACH; y <= REACH; y++) { rings.push([x, y]); } }
      const far = ([x, y]) => x * x + y * y;
      rings.sort((a, b) => far(a) - far(b));
    }
    return rings;
  }

  /** The shapes of a sheet as they stand at their places. `named` are nets that found no way. */
  function shapes(sheet, places, planned, named = new Set()) {
    const { parts } = planned;
    const wired = { ...planned.wired, net: (net) => planned.wired.net(net) && !named.has(net) };
    const stand = (place, way) => place ? { turn: place.turn, mirror: place.mirror } : way;
    return [...parts.map((part) => shapeOf({ ...part, way: stand(places.elements[part.index], part.way) }, wired)),
      ...sheet.ports.map((port, i) => wired.rail(port) ? undefined : portOf(port, stand(places.ports[i], UPRIGHT), wired))];
  }

  /** Whether a symbol can stand at a place beside the others: neither covers the other, and no pin is shut in. */
  function free(shape, place, others) {
    const body = moved(shape.body, place);
    const rects = shape.rects.map((r) => moved(r, place));
    const inside = ([x, y], r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];
    const front = (pin, at) => [(at.x + OUT[pin.side][0]) * GRID + pin.at[0], (at.y + OUT[pin.side][1]) * GRID + pin.at[1]];
    const fronts = shape.pins.filter((p) => !p.flag).map((p) => front(p, place));
    return others.every((other) => {
      const theirs = other.shape.rects.map((r) => moved(r, other.place));
      return !over(body, moved(other.shape.body, other.place), APART) && !rects.some((a) => theirs.some((b) => over(a, b)))
        && !fronts.some((p) => theirs.some((r) => inside(p, r)))
        && !other.shape.pins.some((p) => !p.flag && rects.some((r) => inside(front(p, other.place), r)));
    });
  }

  /** The free place nearest to the wanted one. */
  function nearest(shape, place, others, fits = free) {
    for (const [x, y] of around()) {
      const next = { ...place, x: place.x + x, y: place.y + y };
      if (fits(shape, next, others)) { return next; }
    }
    return place;
  }

  /**
   * A place for every symbol. The places of a file can lie on top of each other, for example after a change
   * of the netlist gave an element another symbol: then the later one moves aside. An element without a
   * place goes near what it is connected to, or without a connection near the point `near` in px, if given.
   */
  function settle(all, places, near) {
    const wanted = [...places.elements, ...places.ports];
    const settled = new Array(all.length).fill(null);
    const others = [];
    const take = (i, place) => {
      settled[i] = place;
      others.push({ shape: all[i], place });
    };
    const apart = (shape, place, those) => !those.some((o) => over(moved(shape.body, place), moved(o.shape.body, o.place), CLOSE));
    all.forEach((shape, i) => { if (shape && wanted[i]) { take(i, nearest(shape, wanted[i], others, apart)); } });
    const pins = new Map(); // the places of the pins of each net
    const join = (i) => all[i].pins.forEach(({ net, flag, at }) => {
      if (flag) { return; }
      if (!pins.has(net)) { pins.set(net, []); }
      pins.get(net).push([at[0] / GRID + settled[i].x, at[1] / GRID + settled[i].y]);
    });
    all.forEach((shape, i) => { if (settled[i]) { join(i); } });
    let missing = all.map((_, i) => i).filter((i) => all[i] && !settled[i]);
    const known = (i) => all[i].pins.filter((p) => !p.flag && pins.has(p.net)).length;
    while (missing.length) {
      const i = missing.reduce((a, b) => known(b) > known(a) ? b : a); // The one with the most connections first
      const spots = all[i].pins.filter((p) => !p.flag).flatMap((p) => (pins.get(p.net) ?? []).map(([x, y]) => [x - p.at[0] / GRID, y - p.at[1] / GRID]));
      const mean = (k) => Math.round(spots.reduce((sum, s) => sum + s[k], 0) / spots.length);
      const bottom = Math.max(0, ...others.map((o) => moved(o.shape.body, o.place)[3])) / GRID;
      const left = Math.min(...others.map((o) => moved(o.shape.body, o.place)[0])) / GRID;
      const at = spots.length ? { x: mean(0), y: mean(1) } : near ? { x: Math.round(near[0] / GRID), y: Math.round(near[1] / GRID) }
        : { x: Math.ceil((others.length ? left : 0) - all[i].body[0] / GRID), y: Math.ceil(bottom - all[i].body[1] / GRID) + 4 }; // below everything
      take(i, nearest(all[i], { ...at, ...all[i].way }, others));
      join(i);
      missing = missing.filter((k) => k !== i);
    }
    return settled;
  }

  /** The names of the nets beside their wires, where they cover the least. The symbol of a port has the name already. */
  function label(wires, symbols, ports, shown) {
    const CELL = 40;
    const cells = new Map();
    const each = ([x0, y0, x1, y1], act) => {
      for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++) {
        for (let y = Math.floor(y0 / CELL); y <= Math.floor(y1 / CELL); y++) { act(`${x},${y}`); }
      }
    };
    const occupy = (rect) => each(rect, (key) => { if (!cells.has(key)) { cells.set(key, []); } cells.get(key).push(rect); });
    const covered = (rect) => {
      const found = new Set();
      each(rect, (key) => { for (const r of cells.get(key) ?? []) { if (over(rect, r)) { found.add(r); } } });
      return found.size;
    };
    for (const { x, y, rects } of symbols) { rects.forEach((r) => occupy([r[0] + x, r[1] + y, r[2] + x, r[3] + y])); }
    const nets = new Map();
    for (const { net, points } of wires) {
      if (!nets.has(net)) { nets.set(net, []); }
      points.slice(1).forEach((b, i) => {
        const a = points[i];
        occupy([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]);
        nets.get(net).push([a, b]);
      });
    }
    const names = [];
    const height = 12;
    for (const [net, lines] of nets) {
      if (ports.has(net)) { continue; }
      const text = shown(net);
      const width = textWidth(text);
      const length = ([a, b]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
      let best;
      let least = Infinity;
      const consider = (x, y) => {
        if (!least) { return; }
        const count = covered([x, y, x + width, y + height]);
        if (count < least) { best = { net, text, x, y, width, height }; least = count; }
      };
      for (const [a, b] of [...lines].sort((p, q) => length(q) - length(p))) {
        if (a[1] === b[1]) {
          const [from, to] = [Math.min(a[0], b[0]) + 3, Math.max(a[0], b[0]) - 3 - width];
          const middle = (from + to) / 2;
          for (const y of [a[1] - height - 1, a[1] + 1]) { for (const x of to > from ? [middle, from, to] : [middle]) { consider(x, y); } }
        } else {
          const [from, to] = [Math.min(a[1], b[1]) + 1, Math.max(a[1], b[1]) - 1 - height];
          const middle = (from + to) / 2;
          for (const x of [a[0] + 3, a[0] - 3 - width]) { for (const y of to > from ? [middle, from, to] : [middle]) { consider(x, y); } }
        }
      }
      if (best) {
        names.push(best);
        occupy([best.x, best.y, best.x + width, best.y + height]);
      }
    }
    return names;
  }

  /** The drawing. `lost` are the nets that found no way, so that their pins carry the name. */
  async function draw(sheet, places, options = {}) {
    const planned = plan(sheet, options.labels);
    const { parts, wired: { shown, net: isWired } } = planned;
    const settled = settle(shapes(sheet, places, planned), places, options.near);
    const at = { elements: settled.slice(0, parts.length), ports: settled.slice(parts.length) };
    const lost = new Set();
    let all;
    let wires;
    for (let attempt = 0; attempt < 3; attempt++) { // The names at the pins take room as well.
      all = shapes(sheet, at, planned, lost);
      const nets = new Map();
      all.forEach((shape, i) => shape?.pins.forEach(({ net, flag, at: [x, y], side }) => {
        if (flag) { return; }
        if (!nets.has(net)) { nets.set(net, []); }
        nets.get(net).push({ at: [x / GRID + settled[i].x, y / GRID + settled[i].y], side });
      }));
      const rects = all.flatMap((shape, i) => (shape?.rects ?? []).map((r) => moved(r, settled[i]).map((v) => v / GRID)));
      const { lines } = await route(rects, [...nets.values()].map((pins) => ({ pins })), options);
      wires = [];
      const before = lost.size;
      [...nets.keys()].forEach((net, i) => {
        if (lines[i]) { wires.push(...lines[i].map((points) => ({ net, points: points.map(([x, y]) => [x * GRID, y * GRID]) }))); } else { lost.add(net); }
      });
      if (lost.size === before) { break; }
    }
    all = shapes(sheet, at, planned, lost);
    const symbols = all.flatMap((shape, i) => shape
      ? [put(i < parts.length ? { ...shape, element: i } : shape, settled[i].x * GRID, settled[i].y * GRID, shown)] : []);
    const points = [...wires.flatMap((w) => w.points), ...symbols.flatMap(({ x, y, rects }) => rects.flatMap((r) => [[r[0] + x, r[1] + y], [r[2] + x, r[3] + y]]))];
    const range = (k) => [Math.min(...points.map((p) => p[k])), Math.max(...points.map((p) => p[k]))];
    const [[left, right], [top, bottom]] = points.length ? [range(0), range(1)] : [[0, 1], [0, 1]];
    return { symbols, wires, dots: dots(wires, symbols), names: label(wires, symbols, new Set(sheet.ports), shown),
      ...withNotes([left, top, right, bottom], notesUnder(parts)), lost: [...lost].filter(isWired) };
  }

  /** The places of a finished drawing, moved to the grid if elkjs made it. */
  function placesOf({ symbols }, sheet) {
    const places = { elements: sheet.elements.map(() => null), ports: sheet.ports.map(() => null) };
    for (const { element, port, x, y, way } of symbols) {
      const place = { x: Math.round(x / GRID), y: Math.round(y / GRID), ...way };
      if (port === undefined) { places.elements[element] = place; } else { places.ports[sheet.ports.indexOf(port)] = place; }
    }
    return places;
  }

  const api = { draw, placesOf, nearest, free, shapes, REACH };
  if (node) { module.exports = api; } else { root.spicePlace = api; }
})(typeof self === 'object' ? self : this);
