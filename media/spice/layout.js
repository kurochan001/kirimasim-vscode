// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// The symbols of a sheet with their names, and how elkjs places them. The rows come from the current
// paths, and elkjs orders the columns and routes the wires. With `rows: false` elkjs chooses the rows as
// well. place.js uses the same symbols where the user placed them. check.js reads a finished drawing of
// either without knowing how it was made.
(function (root) {
  'use strict';

  const node = typeof module === 'object';
  const { SYMBOLS, MIDDLE, GRID, face, sideOf } = node ? require('./symbols.js') : root.spiceSymbols;
  const { GROUND, roles, standing, plainBulk, heights, stand, isChain, distances } = node ? require('./sheet.js') : root.spiceSheet;

  const CHAR = 6.7; // the width of a character in the 11 px font of page.css
  const LINE = 13;
  const GAP = 4; // between a name and a wire beside it
  const FLAG = 26; // the room of a supply or ground symbol
  const MAX_TEXT = 20;
  const PORT_ROW = 20;
  const OUT = { NORTH: [0, -1], EAST: [1, 0], SOUTH: [0, 1], WEST: [-1, 0] };
  /** A net with more pins than this is named at each of them instead of being wired. */
  const WIRED_PINS = 8;

  const columns = (text) => [...text].reduce((sum, c) => sum + (c.codePointAt(0) >= 0x2e80 ? 2 : 1), 0);
  const textWidth = (text) => Math.ceil(columns(text) * CHAR);
  function short(text, max = MAX_TEXT) {
    const chars = [...text];
    return chars.length <= max ? text : chars.slice(0, max - 1).join('') + '…';
  }

  /** What is written for each net. Two nets never share a text, however long their names are. */
  function namer(nets) {
    const shown = new Map();
    const count = new Map();
    for (const net of nets) {
      const chars = [...net];
      const text = chars.length <= MAX_TEXT ? net : `${chars.slice(0, 9).join('')}…${chars.slice(-10).join('')}`;
      shown.set(net, text);
      count.set(text, (count.get(text) ?? 0) + 1);
    }
    return (net) => count.get(shown.get(net)) === 1 ? shown.get(net) : net;
  }

  /** A parameter of the line as it is written there, such as `W=5u`. */
  const written = (text, name) =>
    new RegExp(`(?:^|[\\s,])(${name}\\s*=\\s*(?:'[^']*'|"[^"]*"|\\{[^}]*\\}|[^\\s,]+))`, 'i').exec(text)?.[1];

  /** What is written beside a symbol, below its name. */
  function notesOf({ model, value = '' }, letter) {
    if (letter === 'M') { return [model, written(value, 'W'), written(value, 'L')]; }
    return [model, value];
  }

  // A shape is a symbol with its pins and names, seen from its middle, which is on the grid when the user
  // places it. `rects` are the places that wires and other symbols have to leave free: first the symbol,
  // then its names, and the names of the nets at the pins that are not wired. A rectangle is
  // [left, top, right, bottom].

  /** The rectangle that two opposite corners span. */
  const span = ([ax, ay], [bx, by]) => [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];

  /** The room for the sign or the name at a pin that is not wired. */
  function flagRoom({ at: [x, y], side, net, tall }, wired) {
    const width = textWidth(wired.shown(net));
    const [dx, dy] = OUT[side];
    if (dx) { return span([x, y - 8], [x + dx * (12 + width), y + (net === GROUND ? 17 : 6)]); }
    return tall && net !== GROUND ? span([x - 8, y], [x + 6, y + dy * (12 + width)])
      : span([x - Math.max(24, width) / 2, y], [x + Math.max(24, width) / 2, y + dy * FLAG]);
  }

  /** The pins of a symbol as it stands. */
  const facing = (pins, { net, way }, wired, tall = false) => pins.map(({ index, at, side }) => {
    const pin = { index, at: face(at, way), side: sideOf(side, way), net: net(index) };
    return { ...pin, flag: !wired.net(pin.net), ...(tall && OUT[pin.side][1] ? { tall } : {}) };
  });

  const rooms = (pins, wired) => pins.filter((p) => p.flag).map((p) => flagRoom(p, wired));

  /** The symbol of an element. Its names stay level however it stands. */
  function symbolOf(part, wired) {
    const { element, role, net, way } = part;
    const { letter } = role;
    const symbol = SYMBOLS[letter + (role.p ? 'p' : '')];
    const from = ([x, y]) => [x - MIDDLE[0], y - MIDDLE[1]];
    const ends = standing(role);
    const bulk = role.bulk !== undefined && !plainBulk(role, element.terminals, wired.rails);
    const pins = facing([{ index: ends[0], at: from(symbol.pins.up), side: 'NORTH' }, { index: ends[1], at: from(symbol.pins.down), side: 'SOUTH' },
      ...(role.side === undefined ? [] : [{ index: role.side, at: from(symbol.pins.side), side: 'WEST' }]),
      ...(bulk ? [{ index: role.bulk, at: from(symbol.pins.bulk), side: 'EAST' }] : [])], part, wired);
    const beside = bulk ? pins[pins.length - 1] : undefined;
    if (beside) { beside.flag = true; } // A bulk is never wired.
    const body = span(face(from([0, 0]), way), face(from(symbol.size), way));
    const notes = [...notesOf(element, letter).filter(Boolean).map((text) => ({ text: short(text) })),
      ...(element.controls?.length ? [{ text: short(element.controls.join(' ')) }] : []),
      ...role.labels.map((i) => ({ text: `${element.terminals[i].name} ${wired.shown(net(i))}`, index: i, net: net(i) }))];
    const { texts, rects } = way.turn % 2 ? namesAcross(part, body, notes, beside) : namesBeside(part, body, notes, beside, wired);
    return { path: symbol.path + (role.typed ? symbol.arrow ?? '' : '') + (bulk ? symbol.bulk : ''), from: MIDDLE, way, body,
      rects: [body, ...rects, ...rooms(pins, wired)], pins, hidden: role.bulk !== undefined && !bulk ? [role.bulk] : [], texts };
  }

  const widest = (texts) => Math.max(...texts.map((t) => textWidth(t.text)));

  /** Of a symbol whose current runs up or down: at the side away from the gate or base, around the middle. */
  function namesBeside({ element, way }, body, notes, bulk, wired) {
    const right = way.mirror === (way.turn === 2);
    const all = [{ text: short(element.name), name: true }, ...notes];
    const away = 4 + (bulk ? 12 + textWidth(wired.shown(bulk.net)) : 0);
    const x = right ? body[2] + away : body[0] - away;
    const first = body[1] + Math.max(10, 34 - (all.length - 1) * LINE / 2);
    const texts = all.map((text, i) => ({ ...text, at: [x, first + i * LINE], ...(right ? {} : { end: true }) }));
    return { texts, rects: [span([x, first - 10], [x + (right ? 1 : -1) * (widest(all) + GAP), first + (all.length - 1) * LINE + 4])] };
  }

  /** Of a symbol that lies: the name above and the rest below, or all of them away from the gate or base. */
  function namesAcross({ element, role, way }, body, notes, bulk) {
    const name = { text: short(element.name), name: true };
    const stack = (all, first) => ({ texts: all.map((text, i) => ({ ...text, at: [0, first + i * LINE], middle: true })),
      rects: all.length ? [[-widest(all) / 2 - GAP, first - 11, widest(all) / 2 + GAP, first + (all.length - 1) * LINE + 3]] : [] });
    if (role.side === undefined) {
      const half = role.letter === 'R' ? 8 : 'LCD'.includes(role.letter) ? 14 : 18; // from the wire to the edge of the symbol
      const [above, below] = [stack([name], -half - 3), stack(notes, half + 13)];
      return { texts: [...above.texts, ...below.texts], rects: [...above.rects, ...below.rects] };
    }
    const all = [name, ...notes];
    const room = bulk ? FLAG : 0;
    return stack(all, face([1, 0], way)[1] > 0 ? body[3] + room + 12 : body[1] - room - 4 - (all.length - 1) * LINE);
  }

  /** The names in a box turn with it, but are never upside down. They begin at `at` and lead away in `dir`. */
  function turned({ at, dir, ...text }, way) {
    const [x, y] = face(at, way);
    const [dx, dy] = face([dir, 0], way);
    return dx ? { ...text, at: [x, y + 4], ...(dx < 0 ? { end: true } : {}) } : { ...text, at: [x + 4, y], tall: true, ...(dy > 0 ? { end: true } : {}) };
  }

  /** An element without a symbol of its own: a box with its pins at both sides. */
  function box(part, wired) {
    const { element, way } = part;
    const count = element.terminals.length;
    if (!count) { return undefined; } // It is written as a note.
    const half = Math.ceil(count / 2);
    const labels = element.terminals.map((t) => short(t.name));
    const title = [short(element.name), short(element.circuit ?? element.model ?? element.value ?? '')];
    const width = Math.max(50, 2 * Math.max(...labels.map(textWidth)) + 16, textWidth(title[0]) + (element.opens ? 28 : 10), textWidth(title[1]) + 10);
    const right = Math.ceil(width / 2 / GRID) * GRID;
    const height = half * PORT_ROW + 30;
    const top = -Math.round(height / 2 / GRID) * GRID;
    const y = (index) => top + 40 + (index < half ? index : index - half) * PORT_ROW;
    const pins = facing(element.terminals.map((_, index) => ({ index, at: [index < half ? -right : right, y(index)], side: index < half ? 'WEST' : 'EAST' })),
      part, wired, true);
    const body = span(face([-right, top], way), face([right, top + height], way));
    const texts = [{ text: title[0], name: true, at: [5 - right, top + 8], dir: 1 }, ...(title[1] ? [{ text: title[1], at: [5 - right, top + 20], dir: 1 }] : []),
      ...labels.map((text, i) => ({ text, pin: true, at: [i < half ? 4 - right : right - 4, y(i)], dir: i < half ? 1 : -1 }))];
    return { box: true, path: `M${-right} ${top}H${right}V${top + height}H${-right}Z`, from: [0, 0], way, body, rects: [body, ...rooms(pins, wired)],
      pins, hidden: [], texts: texts.map((text) => turned(text, way)), ...(element.opens ? { open: face([right - 11, top + 11], way) } : {}) };
  }

  /** The arrow of a port. Its pin is the middle, so it stays where it is when the name changes. */
  function portOf(port, way, wired) {
    const text = wired.shown(port);
    const width = textWidth(text) + 16;
    const body = span(face([-width, -9], way), face([0, 9], way));
    return { port, path: `M${-width} -9H-8L0 0L-8 9H${-width}Z`, from: [0, 0], way, body, rects: [body], hidden: [],
      pins: [{ net: port, at: [0, 0], side: sideOf('EAST', way), flag: !wired.net(port) }], texts: [turned({ text, net: port, at: [5 - width, 0], dir: 1 }, way)] };
  }

  /** The room of a shape for elkjs, which wants every wired pin at the edge: a lead brings it there. What was
      to be left free inside stays known as `inner`. */
  function framed(shape) {
    const frame = shape.rects.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
    const leads = [];
    const pins = shape.pins.map((pin) => {
      if (pin.flag) { return pin; }
      const [x, y] = pin.at;
      const at = { NORTH: [x, frame[1]], EAST: [frame[2], y], SOUTH: [x, frame[3]], WEST: [frame[0], y] }[pin.side];
      if (at[0] !== x || at[1] !== y) { leads.push([pin.at, at]); }
      return { ...pin, at };
    });
    return { ...shape, pins, leads, frame, rects: [frame], inner: shape.rects };
  }

  const UPRIGHT = { turn: 0, mirror: false };

  /** What is wired, and how the elements stand. `upright` holds the ends that are at the top and at the bottom, or left and right. */
  function plan(sheet, labels = WIRED_PINS) {
    const rails = new Map(sheet.rails);
    const ports = new Set(sheet.ports);
    const parts = sheet.elements.map((element, index) => ({ index, element, role: roles(element), net: (i) => element.terminals[i].net }));
    const uses = new Map();
    const nets = new Set(sheet.ports);
    for (const { element, role } of parts) {
      element.terminals.forEach(({ net }, i) => {
        nets.add(net);
        // The bulk and the controlling nets are never wired.
        if (role && (i === role.bulk || role.labels.includes(i))) { return; }
        uses.set(net, (uses.get(net) ?? 0) + 1);
      });
    }
    const rail = (net) => net === GROUND || rails.has(net);
    const pins = (net) => (uses.get(net) ?? 0) + (ports.has(net) ? 1 : 0); // A port is a pin too.
    const net = (name) => !rail(name) && pins(name) > 1 && pins(name) <= labels;
    const height = heights(parts, rails);
    const chain = isChain(parts, rails);
    const steps = chain ? distances(parts, sheet.ports) : undefined;
    for (const part of parts) {
      part.way = UPRIGHT;
      if (!part.role) { continue; }
      part.upright = stand(part, height);
      const [a, b] = part.upright;
      if (chain && 'RLCD'.includes(part.role.letter) && !rail(part.net(a)) && !rail(part.net(b))) {
        part.lying = true;
        part.upright = (steps.get(part.net(a)) ?? 0) <= (steps.get(part.net(b)) ?? 0) ? [a, b] : [b, a];
      }
      // Turned over, the names stay at the right.
      const over = part.upright[0] !== standing(part.role)[0];
      part.way = { turn: part.lying ? over ? 1 : 3 : over ? 2 : 0, mirror: over };
    }
    return { parts, wired: { net, rail, rails, shown: namer(nets) }, height, chain };
  }

  const shapeOf = (part, wired) => (part.role ? symbolOf : box)(part, wired);

  /** A coupling has no pins. It is written below the drawing, as is any other element without them. */
  const notesUnder = (parts) => parts.filter((p) => !p.element.terminals.length).map(({ index, element }) => ({ element: index,
    text: [element.name, ...(element.controls ?? []), element.value ?? ''].filter(Boolean).join(' ') }));

  /** The row of each element: below everything that feeds it. */
  function stack({ parts, wired, height }) {
    const middle = ({ net, upright }) => (height.get(net(upright[0])) ?? 0) + (height.get(net(upright[1])) ?? 0);
    const stacked = parts.filter((p) => p.role).sort((a, b) => middle(b) - middle(a));
    // A capacitor sets a row only for a net that nothing else feeds.
    const fed = new Set(stacked.filter((p) => p.role.letter !== 'C').map((p) => p.net(p.upright[1])));
    const below = new Map(); // the lowest row that ends at a net
    for (const part of stacked) {
      const [up, down] = part.upright.map(part.net);
      part.row = wired.rail(up) ? 0 : (below.get(up) ?? -1) + 1;
      if (!wired.rail(down) && (part.role.letter !== 'C' || !fed.has(down))) { below.set(down, Math.max(below.get(down) ?? 0, part.row)); }
    }
  }

  const OPTIONS = {
    'elk.algorithm': 'layered', 'elk.direction': 'DOWN', 'elk.edgeRouting': 'ORTHOGONAL',
    'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF', 'elk.randomSeed': '1',
    'elk.spacing.nodeNode': '16', 'elk.layered.spacing.nodeNodeBetweenLayers': '24',
    'elk.layered.mergeEdges': 'true', 'elk.layered.thoroughness': '7',
    'elk.spacing.edgeNode': '10', 'elk.spacing.edgeEdge': '10',
    'elk.layered.spacing.edgeNodeBetweenLayers': '12', 'elk.layered.spacing.edgeEdgeBetweenLayers': '10',
  };
  const ROW = 400; // between the rows given to elkjs, more than any symbol is high

  /** The graph for elkjs, and the symbols that `drawing` puts at the places that it finds. */
  function convert(sheet, { rows = true, labels, seed = 1 } = {}) {
    const planned = plan(sheet, labels);
    const { parts, wired, chain } = planned;
    const byRows = rows && !chain;
    if (byRows) { stack(planned); }
    const blocks = [];
    for (const part of parts) {
      const shape = shapeOf(part, wired);
      if (shape) { blocks.push({ ...framed(shape), element: part.index, row: part.row ?? 0, feeds: part.role?.letter !== 'C' }); }
    }
    for (const port of sheet.ports) {
      if (wired.rail(port)) { continue; }
      blocks.push({ ...framed(portOf(port, UPRIGHT, wired)), row: 0, feeds: true });
    }

    const nets = new Map();
    const children = blocks.map((b, i) => {
      const ports = [];
      b.pins.forEach((pin, k) => {
        if (pin.flag) { return; }
        const id = `${i}.${k}`;
        ports.push({ id, x: pin.at[0] - b.frame[0], y: pin.at[1] - b.frame[1], width: 0, height: 0, layoutOptions: { 'elk.port.side': pin.side } });
        if (!nets.has(pin.net)) { nets.set(pin.net, []); }
        nets.get(pin.net).push({ id, side: pin.side, row: b.row, feeds: b.feeds });
      });
      return { id: String(i), width: b.frame[2] - b.frame[0], height: b.frame[3] - b.frame[1], ports, layoutOptions: { 'elk.portConstraints': 'FIXED_POS' },
        ...(byRows ? { x: 0, y: b.row * ROW } : {}) };
    });
    const edges = [];
    const connect = (net, from, to, more) => edges.push({ id: `e${edges.length}`, net, sources: [from], targets: [to], ...more });
    const ports = new Set(sheet.ports);
    [...nets].forEach(([net, pins], number) => {
      // The symbol of a port already has the name.
      const name = ports.has(net) ? {} : { labels: [{ text: wired.shown(net), width: textWidth(wired.shown(net)) + 4, height: 12 }] };
      const from = pins.filter((p) => p.side === (chain ? 'EAST' : 'SOUTH'));
      if (pins.length === 2) {
        const first = from[0] ?? pins[0];
        connect(net, first.id, pins.find((p) => p !== first).id, name);
        return;
      }
      const id = `j${number}`;
      // Below the lowest element that feeds the net, or above all of its pins
      const strong = from.some((p) => p.feeds) ? from.filter((p) => p.feeds) : from;
      const y = from.length ? Math.max(...strong.map((p) => p.row)) * ROW + ROW / 2 : Math.min(...pins.map((p) => p.row)) * ROW - ROW / 4;
      children.push({ id, net, width: 0, height: 0, ...(byRows ? { x: 0, y } : {}), ...name,
        layoutOptions: { 'elk.nodeLabels.placement': 'OUTSIDE H_RIGHT V_TOP', 'elk.spacing.labelNode': '3' } });
      for (const pin of pins) {
        if (from.includes(pin)) { connect(net, pin.id, id); } else { connect(net, id, pin.id); }
      }
    });
    const layoutOptions = { ...OPTIONS, 'elk.randomSeed': String(seed), ...(chain ? { 'elk.direction': 'RIGHT' } : {}),
      ...(byRows ? { 'elk.layered.layering.strategy': 'INTERACTIVE', 'elk.layered.cycleBreaking.strategy': 'INTERACTIVE' } : {}) };
    return { graph: { id: 'root', layoutOptions, children, edges }, blocks, notes: notesUnder(parts), shown: wired.shown };
  }

  /** Where three or more lines of one net meet, counting the pins. Each such place gets a dot. */
  function dots(wires, symbols) {
    const nets = new Map();
    const of = (net) => { if (!nets.has(net)) { nets.set(net, { lines: [], pins: [] }); } return nets.get(net); };
    for (const { net, points } of wires) {
      points.slice(1).forEach((b, i) => { if (points[i][0] !== b[0] || points[i][1] !== b[1]) { of(net).lines.push([points[i], b]); } });
    }
    for (const symbol of symbols) { for (const pin of symbol.pins) { if (!pin.flag) { of(pin.net).pins.push(pin); } } }
    const found = [];
    for (const [net, { lines, pins }] of nets) {
      const seen = new Map();
      const around = ([x, y]) => {
        const sides = new Set();
        for (const [[ax, ay], [bx, by]] of lines) {
          if (ay === y && by === y && x >= Math.min(ax, bx) && x <= Math.max(ax, bx)) {
            if (x > Math.min(ax, bx)) { sides.add('W'); }
            if (x < Math.max(ax, bx)) { sides.add('E'); }
          } else if (ax === x && bx === x && y >= Math.min(ay, by) && y <= Math.max(ay, by)) {
            if (y > Math.min(ay, by)) { sides.add('N'); }
            if (y < Math.max(ay, by)) { sides.add('S'); }
          }
        }
        // The symbol lies opposite to the side that its pin faces.
        for (const pin of pins) { if (pin.at[0] === x && pin.at[1] === y) { sides.add({ NORTH: 'S', SOUTH: 'N', EAST: 'W', WEST: 'E' }[pin.side]); } }
        return sides.size;
      };
      for (const point of lines.flat()) {
        const key = point.join();
        if (!seen.has(key)) {
          seen.set(key, true);
          if (around(point) > 2) { found.push({ net, x: point[0], y: point[1] }); }
        }
      }
    }
    return found;
  }

  const round = (v) => Math.round(v * 100) / 100; // elkjs leaves errors of rounding.

  /** A shape with its middle at a place of the drawing. Only its pins are given in the coordinates of the drawing. */
  const put = (shape, x, y, shown) => ({ ...shape, x: round(x), y: round(y),
    pins: shape.pins.map((p) => ({ ...p, text: shown(p.net), at: [round(p.at[0] + x), round(p.at[1] + y)] })) });

  /** The placed graph as things to draw. */
  function drawing({ blocks, notes, shown, graph }, placed) {
    const at = new Map(placed.children.map((c) => [c.id, c]));
    const symbols = blocks.map(({ row, feeds, frame, ...b }, i) => {
      const { x, y } = at.get(String(i));
      return put(b, x - frame[0], y - frame[1], shown);
    });
    const netOf = new Map([...graph.edges, ...graph.children].map((e) => [e.id, e.net]));
    const wires = placed.edges.map((edge) => ({ net: netOf.get(edge.id),
      points: (edge.sections ?? []).flatMap((s) => [s.startPoint, ...(s.bendPoints ?? []), s.endPoint]).map((p) => [round(p.x), round(p.y)]) }));
    const label = (net, l, dx = 0, dy = 0) => ({ net, text: l.text, x: round(dx + l.x + 2), y: round(dy + l.y), width: l.width - 4, height: l.height });
    const names = [...placed.children.filter((c) => netOf.get(c.id) !== undefined).flatMap((c) => (c.labels ?? []).map((l) => label(netOf.get(c.id), l, c.x, c.y))),
      ...placed.edges.flatMap((e) => (e.labels ?? []).map((l) => label(netOf.get(e.id), l)))];
    return { symbols, wires, dots: dots(wires, symbols), names, ...withNotes([0, 0, placed.width, placed.height], notes) };
  }

  /** The extent of a drawing with its notes. Each has a line of its own below the circuit. */
  function withNotes([left, top, right, bottom], notes) {
    const below = bottom + 10;
    return { x: left, y: top, width: Math.max(right - left, ...notes.map((n) => textWidth(n.text)), 1),
      height: (notes.length ? below + notes.length * LINE : bottom) - top, notes: notes.map((n, i) => ({ ...n, at: [left, below + (i + 1) * LINE - 3] })) };
  }

  const api = { convert, drawing, plan, shapeOf, portOf, put, dots, withNotes, notesUnder, textWidth, flagRoom, OUT, UPRIGHT };
  if (node) { module.exports = api; } else { root.spiceLayout = api; }
})(typeof self === 'object' ? self : this);
