// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Places the symbols of a sheet. The rows come from the current paths, and elkjs orders the columns and
// routes the wires. With `rows: false` elkjs chooses the rows as well.
(function (root) {
  'use strict';

  const node = typeof module === 'object';
  const { SYMBOLS, lie } = node ? require('./symbols.js') : root.spiceSymbols;
  const { GROUND, roles, heights, stand, isChain, distances } = node ? require('./sheet.js') : root.spiceSheet;

  const CHAR = 6.7; // the width of a character in the 11 px font
  const FLAG = 26; // the room of a supply or ground symbol
  const MAX_TEXT = 16;
  const PORT_ROW = 16;
  const short = (text) => text.length <= MAX_TEXT ? text : text.slice(0, MAX_TEXT - 1) + '…';
  const textWidth = (text) => Math.ceil(short(text).length * CHAR);

  /** The symbol of an element, its pins and its flags, in a box that keeps other things away. */
  function block(element, role, upright, wired) {
    if (!role) { return box(element, wired); }
    const { letter } = element;
    const turned = upright[0] !== role.ends[0];
    const kind = { B: element.value.toUpperCase().startsWith('I') ? 'G' : 'E', F: 'G', H: 'E', W: 'S', Z: 'J' }[letter] ?? letter;
    const symbol = SYMBOLS['MQJ'.includes(kind) ? kind + (element.p ? 'p' : '') : turned && SYMBOLS[kind + 'turned'] ? kind + 'turned' : kind];
    const [width, height] = symbol.size;
    const pins = [{ name: upright[0][0], net: upright[0][1], at: symbol.pins.up, side: 'NORTH' },
      { name: upright[1][0], net: upright[1][1], at: symbol.pins.down, side: 'SOUTH' }];
    if (role.side) { pins.push({ name: role.side[0], net: role.side[1], at: symbol.pins.side, side: 'WEST' }); }
    // The bulk is drawn only if it is tied to something else than the source, a supply or ground.
    const bulk = role.bulk && role.bulk[1] !== role.ends[1][1] && role.bulk[1] !== GROUND && !wired.rail(role.bulk[1]) ? role.bulk : undefined;
    const hidden = role.bulk && !bulk ? [{ name: role.bulk[0], net: role.bulk[1] }] : [];
    if (bulk) { pins.push({ name: bulk[0], net: bulk[1], at: symbol.pins.bulk, side: 'EAST', flag: true }); }
    const texts = [short(element.name), short(element.value.split(' ')[0] ?? '')];
    for (const [name, net] of role.controls ?? []) { hidden.push({ name, net, shown: true }); texts.push(short(`${name.slice(1)}${net}`)); }
    if (element.controls) { texts.push(short(element.controls.join(' '))); }
    for (const pin of pins) { pin.flag ||= !wired.net(pin.net); }
    const flagged = (side) => pins.find((p) => p.side === side && p.flag);
    const left = flagged('WEST') ? 12 + textWidth(flagged('WEST').net) : 0;
    const top = flagged('NORTH') ? FLAG : 0;
    const bottom = flagged('SOUTH') ? FLAG : 0;
    const right = (bulk ? 12 + textWidth(bulk[1]) : 0) + Math.max(...texts.map(textWidth), top || bottom ? 24 : 0) + 6;
    const wide = Math.max(right, 0);
    for (const pin of pins) { pin.at = [pin.at[0] + left, pin.at[1] + top]; }
    return { element, kind, path: symbol.path + (bulk ? symbol.bulk : ''), at: [left, top], symbol: [width, height],
      size: [left + width + wide, top + height + bottom], pins, hidden,
      texts: texts.filter(Boolean).map((text, i) => ({ text, at: [left + width + (bulk ? 12 + textWidth(bulk[1]) : 0) + 4, top + 24 + i * 13] })) };
  }

  /** A resistor, inductor, capacitor or diode in a chain of signals lies between its nets. */
  function lying(element, upright, wired) {
    const turned = element.letter === 'D' && upright[0][0] !== 'a';
    const symbol = SYMBOLS[element.letter + (turned ? 'turned' : '')];
    const [left, right] = upright.map(([, net]) => wired.net(net) ? 0 : 12 + textWidth(net));
    const texts = [element.name, element.value.split(' ')[0] ?? ''].map(short);
    const width = Math.max(symbol.size[1], ...texts.map(textWidth));
    const half = element.letter === 'R' ? 8 : 14; // from the wire to the edge of the symbol
    const middle_ = 14 + half;
    const pins = upright.map(([name, net], i) => ({ name, net, flag: !wired.net(net), side: i ? 'EAST' : 'WEST',
      at: [i ? left + width : left, middle_] }));
    const pad = (width - symbol.size[1]) / 2;
    const [, up] = lie(symbol.pins.up, symbol.size);
    return { element, kind: element.letter, path: symbol.path, lying: symbol.size[0], at: [left + pad, middle_ - up], symbol: [symbol.size[1], symbol.size[0]],
      leads: pad ? `M${left} ${middle_}h${pad}M${left + width} ${middle_}h${-pad}` : '',
      size: [left + width + right, 2 * half + 30], pins, hidden: [],
      texts: texts.filter(Boolean).map((text, i) => ({ text, at: [left + (width - textWidth(text)) / 2, i ? 2 * half + 26 : 11] })) };
  }

  /** An element without a symbol of its own: a box with its pins at both sides. */
  function box(element, wired) {
    const pins = element.terminals.map((t) => ({ name: t.name, net: t.net }));
    if (!pins.length) { return undefined; } // written as a note
    const half = Math.ceil(pins.length / 2);
    const flags = pins.map((p) => !wired.net(p.net));
    const room = (from, to) => Math.max(0, ...pins.slice(from, to).map((p, i) => flags[from + i] ? 14 + textWidth(p.net) : 0));
    const [left, right] = [room(0, half), room(half, pins.length)];
    const names = Math.max(...pins.map((p) => textWidth(p.name)));
    const width = Math.max(50, 2 * names + 16, textWidth(element.name) + 10, textWidth(element.circuit ?? element.value) + 10);
    const height = Math.max(half, pins.length - half) * PORT_ROW + 30;
    const leads = [];
    pins.forEach((pin, i) => {
      const west = i < half;
      pin.side = west ? 'WEST' : 'EAST';
      const y = 28 + PORT_ROW / 2 + (west ? i : i - half) * PORT_ROW;
      pin.flag = flags[i];
      // elkjs wants a port at the edge, also where the names of other pins need room beside the box.
      pin.at = [west ? (pin.flag ? left : 0) : left + width + (pin.flag ? 0 : right), y];
      if (!pin.flag && (west ? left : right)) { leads.push(west ? `M${-left} ${y}H0` : `M${width} ${y}H${width + right}`); }
    });
    return { element, kind: 'box', path: `M0 0H${width}V${height}H0Z${leads.join('')}`, inner: [left, left + width], at: [left, 0], symbol: [width, height],
      size: [left + width + right, height], pins, hidden: [],
      texts: [{ text: short(element.name), at: [left + 5, 12] }, { text: short(element.circuit ?? element.value), at: [left + 5, 24] }] };
  }

  /** What is wired, and how the elements stand and stack. */
  function plan(sheet, { labels = 8 } = {}) {
    const parts = sheet.elements.map((element) => ({ element, role: roles(element) }));
    const uses = new Map();
    for (const { element, role } of parts) {
      for (const t of element.terminals) {
        if (role?.controls?.some(([name]) => name === t.name) || (role?.bulk && role.bulk[0] === t.name)) { continue; }
        uses.set(t.net, (uses.get(t.net) ?? 0) + 1);
      }
    }
    const rail = (net) => net === GROUND || sheet.rails.has(net);
    // A net with many pins is named at each of them instead of being wired. A port is a pin too.
    const net = (name) => !rail(name) && (uses.get(name) ?? 0) + (sheet.ports.includes(name) ? 1 : 0) > 1 && uses.get(name) <= labels;
    const height = heights(parts, sheet.rails);
    const chain = isChain(sheet);
    const steps = chain ? distances(parts.filter((p) => p.role), sheet.ports) : undefined;
    for (const part of parts) {
      if (!part.role) { continue; }
      part.upright = stand(part, height);
      const [a, b] = part.upright;
      if (chain && 'RLCD'.includes(part.element.letter) && !rail(a[1]) && !rail(b[1])) {
        part.lying = true;
        part.upright = (steps.get(a[1]) ?? 0) <= (steps.get(b[1]) ?? 0) ? [a, b] : [b, a];
      }
    }
    return { parts, wired: { net, rail }, height, chain };
  }

  /** The row of each element: below everything that feeds it. */
  function rows({ parts, wired, height }) {
    const stacked = parts.filter((p) => p.role).sort((a, b) => middle(b, height) - middle(a, height));
    // A capacitor sets a row only for a net that nothing else feeds.
    const fed = new Set(stacked.filter((p) => p.element.letter !== 'C').map((p) => p.upright[1][1]));
    const below = new Map(); // the lowest row that ends at a net
    for (const part of stacked) {
      const [[, up], [, down]] = part.upright;
      part.row = wired.rail(up) ? 0 : (below.get(up) ?? -1) + 1;
      if (!wired.rail(down) && (part.element.letter !== 'C' || !fed.has(down))) { below.set(down, Math.max(below.get(down) ?? 0, part.row)); }
    }
  }
  const middle = (part, height) => (height.get(part.upright[0][1]) ?? 0) + (height.get(part.upright[1][1]) ?? 0);

  const OPTIONS = {
    'elk.algorithm': 'layered', 'elk.direction': 'DOWN', 'elk.edgeRouting': 'ORTHOGONAL',
    'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF', 'elk.randomSeed': '1',
    'elk.spacing.nodeNode': '16', 'elk.layered.spacing.nodeNodeBetweenLayers': '24',
    'elk.layered.mergeEdges': 'true', 'elk.layered.thoroughness': '7',
    'elk.spacing.edgeNode': '10', 'elk.spacing.edgeEdge': '10',
    'elk.layered.spacing.edgeNodeBetweenLayers': '12', 'elk.layered.spacing.edgeEdgeBetweenLayers': '10',
  };

  function convert(sheet, options = {}) {
    const planned = plan(sheet, options);
    const { parts, wired, chain } = planned;
    const byRows = options.rows !== false && !chain;
    if (byRows) { rows(planned); }
    const blocks = parts.map((part) => part.lying ? lying(part.element, part.upright, wired) : block(part.element, part.role, part.upright, wired)).map((b, i) => b && { ...b, row: parts[i].row ?? 0 }).filter(Boolean);
    for (const port of sheet.ports) {
      if (!wired.rail(port)) {
        const width = textWidth(port) + 16;
        blocks.push({ element: { name: port, letter: 'port', terminals: [] }, kind: 'port', path: `M0 0H${width - 8}L${width} 9L${width - 8} 18H0Z`,
          at: [0, 0], symbol: [width, 18], size: [width, 18], hidden: [], texts: [{ text: short(port), at: [5, 13] }],
          pins: [{ name: port, net: port, at: [width, 9], side: 'EAST', flag: !wired.net(port) }], row: 0, port: true });
      }
    }
    // A coupling has no pins. It is written below the drawing, as is any other element without them.
    const notes = sheet.elements.filter((e) => !e.terminals.length).map((e) => ({ name: e.name, text: [e.name, ...(e.controls ?? []), e.value].join(' ') }));
    const nets = new Map();
    const children = blocks.map((b, i) => {
      const ports = [];
      b.pins.forEach((pin, k) => {
        if (pin.flag) { return; }
        const id = `${i}.${k}`;
        ports.push({ id, x: pin.at[0], y: pin.at[1], width: 0, height: 0, layoutOptions: { 'elk.port.side': pin.side } });
        if (!nets.has(pin.net)) { nets.set(pin.net, []); }
        nets.get(pin.net).push({ id, side: pin.side, row: b.row, feeds: b.element.letter !== 'C' });
      });
      return { id: String(i), width: b.size[0], height: b.size[1], ports, layoutOptions: { 'elk.portConstraints': 'FIXED_POS' },
        ...(byRows ? { x: 0, y: b.row * 400 } : {}) };
    });
    const edges = [];
    const connect = (net, from, to) => edges.push({ id: `e${edges.length}`, net, sources: [from], targets: [to] });
    for (const [net, pins] of nets) {
      const from = pins.filter((p) => p.side === (chain ? 'EAST' : 'SOUTH'));
      if (pins.length === 2) {
        const first = from[0] ?? pins[0];
        connect(net, first.id, pins.find((p) => p !== first).id);
        continue;
      }
      const id = `j${net}`;
      // Below the lowest element that feeds the net, or above all of its pins
      const strong = from.some((p) => p.feeds) ? from.filter((p) => p.feeds) : from;
      const y = from.length ? Math.max(...strong.map((p) => p.row)) * 400 + 200 : Math.min(...pins.map((p) => p.row)) * 400 - 100;
      children.push({ id, width: 0, height: 0, ...(byRows ? { x: 0, y } : {}) });
      for (const pin of pins) {
        if (from.includes(pin)) { connect(net, pin.id, id); } else { connect(net, id, pin.id); }
      }
    }
    const layoutOptions = { ...OPTIONS, ...(chain ? { 'elk.direction': 'RIGHT' } : {}),
      ...(byRows ? { 'elk.layered.layering.strategy': 'INTERACTIVE',
      'elk.layered.cycleBreaking.strategy': 'INTERACTIVE' } : {}) };
    Object.assign(layoutOptions, options.elk);
    return { graph: { id: 'root', layoutOptions, children, edges }, blocks, notes };
  }

  /** The placed graph as things to draw, in absolute coordinates. */
  function drawing({ blocks, notes }, placed) {
    const at2 = (v) => Math.round(v * 100) / 100; // elkjs leaves errors of rounding
    const at = new Map(placed.children.map((c) => [c.id, c]));
    const symbols = blocks.map((b, i) => {
      const x = at2(at.get(String(i)).x);
      const y = at2(at.get(String(i)).y);
      return { ...b, x, y, pins: b.pins.map((p) => ({ ...p, at: [p.at[0] + x, p.at[1] + y] })) };
    });
    const wires = placed.edges.map((edge) => ({ net: edge.net,
      points: (edge.sections ?? []).flatMap((s) => [s.startPoint, ...(s.bendPoints ?? []), s.endPoint]).map((p) => [at2(p.x), at2(p.y)]) }));
    const joints = placed.children.filter((c) => c.id.startsWith('j')).map((c) => ({ net: c.id.slice(1), x: at2(c.x), y: at2(c.y) }));
    return { width: placed.width, height: placed.height + (notes.length ? 10 + notes.length * 14 : 0), symbols, wires, joints, notes };
  }

  const api = { convert, drawing, short, textWidth, FLAG };
  if (node) { module.exports = api; } else { root.spiceLayout = api; }
})(typeof self === 'object' ? self : this);
