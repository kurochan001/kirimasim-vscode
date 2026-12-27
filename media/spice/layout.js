// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Places the symbols of a sheet. The rows come from the current paths, and elkjs orders the columns and
// routes the wires. With `rows: false` elkjs chooses the rows as well. Every position in `drawing` is
// absolute, so that check.js can read the finished drawing without knowing how it was made.
(function (root) {
  'use strict';

  const node = typeof module === 'object';
  const { SYMBOLS, lie } = node ? require('./symbols.js') : root.spiceSymbols;
  const { GROUND, roles, plainBulk, heights, stand, isChain, distances } = node ? require('./sheet.js') : root.spiceSheet;

  const CHAR = 6.7; // the width of a character in the 11 px font of page.css
  const LINE = 13;
  const FLAG = 26; // the room of a supply or ground symbol
  const MAX_TEXT = 20;
  const PORT_ROW = 16;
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

  /** The symbol of an element, its pins and its flags, in a box that keeps other things away. */
  function block(part, wired) {
    const { element, role, net, upright } = part;
    if (!role) { return box(part, wired); }
    const { letter } = role;
    const kind = role.p ? `${letter}p` : upright[0] !== role.ends[0] && SYMBOLS[`${letter}turned`] ? `${letter}turned` : letter;
    const symbol = SYMBOLS[kind];
    const [width, height] = symbol.size;
    const pins = [{ index: upright[0], at: symbol.pins.up, side: 'NORTH' }, { index: upright[1], at: symbol.pins.down, side: 'SOUTH' }];
    if (role.side !== undefined) { pins.push({ index: role.side, at: symbol.pins.side, side: 'WEST' }); }
    const bulk = role.bulk !== undefined && !plainBulk(role, element.terminals, wired.rails);
    const hidden = role.bulk !== undefined && !bulk ? [role.bulk] : [];
    if (bulk) { pins.push({ index: role.bulk, at: symbol.pins.bulk, side: 'EAST' }); }
    for (const pin of pins) {
      pin.net = net(pin.index);
      pin.flag = pin.side === 'EAST' || !wired.net(pin.net);
    }
    const texts = [{ text: short(element.name), name: true }, ...notesOf(element, letter).filter(Boolean).map((text) => ({ text: short(text) })),
      ...(element.controls?.length ? [{ text: short(element.controls.join(' ')) }] : []),
      ...role.labels.map((i) => ({ text: `${element.terminals[i].name} ${wired.shown(net(i))}`, index: i, net: net(i) }))];
    const flagged = (side) => pins.find((p) => p.side === side && p.flag);
    const left = flagged('WEST') ? 12 + textWidth(wired.shown(flagged('WEST').net)) : 0;
    const top = flagged('NORTH') ? FLAG : 0;
    const first = Math.max(10, 34 - (texts.length - 1) * LINE / 2); // The lines stand in the middle of the symbol.
    const bottom = Math.max(flagged('SOUTH') ? FLAG : 0, first + (texts.length - 1) * LINE + 4 - height);
    const beside = bulk ? 12 + textWidth(wired.shown(net(role.bulk))) : 0;
    // The name of a supply is centred on its pin, which is near the right edge of a transistor.
    const over = Math.max(0, ...pins.filter((p) => p.flag && 'NORTH SOUTH'.includes(p.side))
      .map((p) => p.at[0] + Math.max(24, textWidth(wired.shown(p.net))) / 2 - width));
    const wide = Math.max(beside + 4 + Math.max(...texts.map((t) => textWidth(t.text))), over) + 6;
    const under = Math.max(left, ...pins.filter((p) => p.flag && 'NORTH SOUTH'.includes(p.side))
      .map((p) => Math.max(24, textWidth(wired.shown(p.net))) / 2 - p.at[0]));
    const leads = [];
    for (const pin of pins) {
      pin.at = [pin.at[0] + under, pin.at[1] + top];
      // elkjs wants a port at the edge of the box, also where a name or a text needs room there.
      if (pin.flag) { continue; }
      if (pin.side === 'WEST' && under) { leads.push(`M0 ${pin.at[1]}h${under}`); pin.at[0] = 0; }
      if (pin.side === 'SOUTH' && bottom) { leads.push(`M${pin.at[0]} ${pin.at[1]}v${bottom}`); pin.at[1] += bottom; }
    }
    return { path: symbol.path + (role.typed ? symbol.arrow ?? '' : '') + (bulk ? symbol.bulk : ''), at: [under, top], symbol: [width, height],
      leads: leads.join(''),
      size: [under + width + wide, top + height + bottom], pins, hidden,
      texts: texts.map((text, i) => ({ ...text, at: [under + width + beside + 4, top + first + i * LINE] })) };
  }

  /** A resistor, inductor, capacitor or diode in a chain of signals lies between its nets. */
  function lying({ element, role, net, upright }, wired) {
    const turned = role.letter === 'D' && upright[0] !== role.ends[0];
    const symbol = SYMBOLS[role.letter + (turned ? 'turned' : '')];
    const [left, right] = upright.map((i) => wired.net(net(i)) ? 0 : 12 + textWidth(wired.shown(net(i))));
    const above = [short(element.name)];
    const below = [...notesOf(element, role.letter).filter(Boolean).map((text) => ({ text: short(text) })),
      ...role.labels.map((i) => ({ text: `${element.terminals[i].name} ${wired.shown(net(i))}`, index: i, net: net(i) }))];
    const width = Math.max(symbol.size[1], ...above.map(textWidth), ...below.map((t) => textWidth(t.text)));
    const half = role.letter === 'R' ? 8 : 14; // from the wire to the edge of the symbol
    const middle = 14 + half;
    const pins = upright.map((index, i) => ({ index, net: net(index), flag: !wired.net(net(index)), side: i ? 'EAST' : 'WEST',
      at: [i ? left + width : left, middle] }));
    const pad = (width - symbol.size[1]) / 2;
    const [, up] = lie(symbol.pins.up, symbol.size);
    const centred = (text) => left + (width - textWidth(text)) / 2;
    return { path: symbol.path, lying: symbol.size[0], at: [left + pad, middle - up], symbol: [symbol.size[1], symbol.size[0]],
      leads: pad ? `M${left} ${middle}h${pad}M${left + width} ${middle}h${-pad}` : '',
      size: [left + width + right, middle + half + 4 + below.length * LINE], pins, hidden: [],
      texts: [{ text: above[0], name: true, at: [centred(above[0]), 11] },
        ...below.map((t, i) => ({ ...t, at: [centred(t.text), middle + half + 12 + i * LINE] }))] };
  }

  /** An element without a symbol of its own: a box with its pins at both sides. */
  function box({ element, net }, wired) {
    const count = element.terminals.length;
    if (!count) { return undefined; } // It is written as a note.
    const half = Math.ceil(count / 2);
    const pins = element.terminals.map((t, index) => ({ index, net: net(index), flag: !wired.net(net(index)), side: index < half ? 'WEST' : 'EAST' }));
    const room = (side) => Math.max(0, ...pins.filter((p) => p.side === side && p.flag).map((p) => 14 + textWidth(wired.shown(p.net))));
    const [left, right] = [room('WEST'), room('EAST')];
    const labels = element.terminals.map((t) => short(t.name));
    const title = [short(element.name), short(element.circuit ?? element.model ?? element.value ?? '')];
    const width = Math.max(50, 2 * Math.max(...labels.map(textWidth)) + 16, textWidth(title[0]) + (element.opens ? 28 : 10), textWidth(title[1]) + 10);
    const height = half * PORT_ROW + 30;
    const leads = [];
    pins.forEach((pin, i) => {
      const west = pin.side === 'WEST';
      const y = 28 + PORT_ROW / 2 + (west ? i : i - half) * PORT_ROW;
      // elkjs wants a port at the edge, also where the names of other pins need room beside the box.
      pin.at = [west ? (pin.flag ? left : 0) : left + width + (pin.flag ? 0 : right), y];
      if (!pin.flag && (west ? left : right)) { leads.push(west ? `M0 ${y}H${left}` : `M${left + width} ${y}H${left + width + right}`); }
    });
    return { box: true, path: `M0 0H${width}V${height}H0Z`, leads: leads.join(''), at: [left, 0], symbol: [width, height],
      size: [left + width + right, height], pins, hidden: [],
      texts: [{ text: title[0], name: true, at: [left + 5, 12] }, ...(title[1] ? [{ text: title[1], at: [left + 5, 24] }] : []),
        ...pins.map((p, i) => ({ text: labels[i], pin: true, end: p.side === 'EAST', at: [p.side === 'WEST' ? left + 4 : left + width - 4, p.at[1] + 4] }))] };
  }

  /** What is wired, and how the elements stand and stack. */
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
      if (!part.role) { continue; }
      part.upright = stand(part, height);
      const [a, b] = part.upright;
      if (chain && 'RLCD'.includes(part.role.letter) && !rail(part.net(a)) && !rail(part.net(b))) {
        part.lying = true;
        part.upright = (steps.get(part.net(a)) ?? 0) <= (steps.get(part.net(b)) ?? 0) ? [a, b] : [b, a];
      }
    }
    return { parts, wired: { net, rail, rails, shown: namer(nets) }, height, chain };
  }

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
      const symbol = part.lying ? lying(part, wired) : block(part, wired);
      if (symbol) { blocks.push({ ...symbol, element: part.index, row: part.row ?? 0, feeds: part.role?.letter !== 'C' }); }
    }
    for (const port of sheet.ports) {
      if (wired.rail(port)) { continue; }
      const text = wired.shown(port);
      const width = textWidth(text) + 16;
      blocks.push({ port, path: `M0 0H${width - 8}L${width} 9L${width - 8} 18H0Z`, at: [0, 0], symbol: [width, 18], size: [width, 18],
        hidden: [], texts: [{ text, net: port, at: [5, 13] }],
        pins: [{ net: port, at: [width, 9], side: 'EAST', flag: !wired.net(port) }], row: 0, feeds: true });
    }
    // A coupling has no pins. It is written below the drawing, as is any other element without them.
    const notes = parts.filter((p) => !p.element.terminals.length).map(({ index, element }) => ({ element: index,
      text: [element.name, ...(element.controls ?? []), element.value ?? ''].filter(Boolean).join(' ') }));

    const nets = new Map();
    const children = blocks.map((b, i) => {
      const ports = [];
      b.pins.forEach((pin, k) => {
        if (pin.flag) { return; }
        const id = `${i}.${k}`;
        ports.push({ id, x: pin.at[0], y: pin.at[1], width: 0, height: 0, layoutOptions: { 'elk.port.side': pin.side } });
        if (!nets.has(pin.net)) { nets.set(pin.net, []); }
        nets.get(pin.net).push({ id, side: pin.side, row: b.row, feeds: b.feeds });
      });
      return { id: String(i), width: b.size[0], height: b.size[1], ports, layoutOptions: { 'elk.portConstraints': 'FIXED_POS' },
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
    return { graph: { id: 'root', layoutOptions, children, edges }, blocks, notes, shown: wired.shown };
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

  /** The placed graph as things to draw, in absolute coordinates. */
  function drawing({ blocks, notes, shown, graph }, placed) {
    const round = (v) => Math.round(v * 100) / 100; // elkjs leaves errors of rounding.
    const at = new Map(placed.children.map((c) => [c.id, c]));
    const symbols = blocks.map(({ row, feeds, ...b }, i) => {
      const { x, y } = at.get(String(i));
      return { ...b, x: round(x), y: round(y), pins: b.pins.map((p) => ({ ...p, text: shown(p.net), at: [round(p.at[0] + x), round(p.at[1] + y)] })) };
    });
    const netOf = new Map([...graph.edges, ...graph.children].map((e) => [e.id, e.net]));
    const wires = placed.edges.map((edge) => ({ net: netOf.get(edge.id),
      points: (edge.sections ?? []).flatMap((s) => [s.startPoint, ...(s.bendPoints ?? []), s.endPoint]).map((p) => [round(p.x), round(p.y)]) }));
    const label = (net, l, dx = 0, dy = 0) => ({ net, text: l.text, x: round(dx + l.x + 2), y: round(dy + l.y), width: l.width - 4, height: l.height });
    const names = [...placed.children.filter((c) => netOf.get(c.id) !== undefined).flatMap((c) => (c.labels ?? []).map((l) => label(netOf.get(c.id), l, c.x, c.y))),
      ...placed.edges.flatMap((e) => (e.labels ?? []).map((l) => label(netOf.get(e.id), l)))];
    // A note has a line of its own below the circuit.
    const below = placed.height + 10;
    return { width: Math.max(placed.width, ...notes.map((n) => textWidth(n.text)), 1), height: notes.length ? below + notes.length * LINE : placed.height,
      symbols, wires, dots: dots(wires, symbols), names, notes: notes.map((n, i) => ({ ...n, at: [0, below + (i + 1) * LINE - 3] })) };
  }

  const api = { convert, drawing, short, textWidth, FLAG, LINE };
  if (node) { module.exports = api; } else { root.spiceLayout = api; }
})(typeof self === 'object' ? self : this);
