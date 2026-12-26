// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Turns a schematic of the reader into the input of elkjs. Used by the page and by the tests.
(function (root) {
  'use strict';

  const CHAR = 7.3; // the width of a character in the 12 px monospaced font, rounded up
  const PIN = 5.6; // and in the 9 px font of the pins
  const ROW = 14;
  const MAX_TEXT = 34; // characters of a name, which can be hundreds long
  const OPTIONS = {
    'elk.algorithm': 'layered',
    'elk.direction': 'RIGHT',
    'elk.edgeRouting': 'ORTHOGONAL',
    'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
    'elk.layered.spacing.nodeNodeBetweenLayers': '40',
    'elk.spacing.nodeNode': '20',
    'elk.randomSeed': '1',
  };

  /** Keep both ends of a long name. The end tells most names apart. */
  function short(text, max = MAX_TEXT) {
    if (text.length <= max) { return text; }
    const tail = Math.floor((max - 1) * 0.6);
    return text.slice(0, max - 1 - tail) + '…' + text.slice(-tail);
  }

  /** The two lines of a node: its name, and what it is. */
  function lines(node) {
    const second = node.kind === 'instance' ? node.definition ?? '' : node.value ?? '';
    return [short(node.name), short(second)];
  }

  /** Whether the pins of a node are names of the design. */
  const named = (node) => node.kind === 'instance' || node.kind === 'interface';

  /** Inputs enter on the left, clocks from below, outputs leave on the right. */
  const side = (pin, out) => out ? 'EAST' : pin === 'event' ? 'SOUTH' : 'WEST';

  function convert(graph) {
    const pins = graph.nodes.map(() => new Map());
    // elkjs joins all lines of a port into one. Every driver of an input therefore gets a port
    // of its own, also when several drive parts of one pin.
    const port = (node, pin, out, line) => {
      const key = `${out ? 'o' : 'i'}|${line}|${pin}`;
      let found = pins[node].get(key);
      if (!found) {
        found = { id: `n${node}p${pins[node].size}`, width: 0, height: 0, pin,
          layoutOptions: { 'elk.port.side': side(pin, out) } };
        pins[node].set(key, found);
      }
      return found.id;
    };
    const reads = new Set();
    const drives = new Set();
    const edges = graph.edges.map((edge, index) => {
      reads.add(edge.to);
      drives.add(edge.from);
      return {
        id: `e${index}`,
        sources: [port(edge.from, edge.fromPin ?? '', true, '')],
        targets: [port(edge.to, edge.toPin ?? '', false, `${edge.from}.${edge.fromPin ?? ''}.${edge.signal}`)],
      };
    });
    const children = graph.nodes.map((node, index) => {
      const own = [...pins[index].values()];
      const on = (which) => own.filter((p) => p.layoutOptions['elk.port.side'] === which);
      const longest = (list) => Math.max(0, ...list.map((p) => short(p.pin, 24).length)) * PIN;
      const [first, second] = lines(node);
      const rows = Math.max(on('WEST').length, on('EAST').length);
      const pinned = named(node);
      const titles = second ? 34 : 20;
      const result = {
        id: String(index),
        width: Math.ceil(Math.max(34, Math.max(first.length, second.length) * CHAR + (node.itemId ? 36 : 16),
          pinned ? longest(on('WEST')) + longest(on('EAST')) + 24 : 0)),
        // elkjs spreads the pins over the whole side. The name of an instance is therefore a label
        // above the box for elkjs, and the drawing extends the box around it.
        height: pinned ? Math.max(10, rows * ROW) : Math.max(24, titles + 4, rows * ROW + 4) + (on('SOUTH').length ? 6 : 0),
        ports: own,
        layoutOptions: { 'elk.portConstraints': 'FIXED_SIDE' },
      };
      if (pinned) {
        result.labels = [{ text: first, width: result.width, height: titles }];
        Object.assign(result.layoutOptions, { 'elk.nodeLabels.placement': 'OUTSIDE V_TOP H_CENTER', 'elk.spacing.labelNode': '0' });
      }
      // Ports of the module line up at the edges of the drawing, where the direction allows it.
      if (node.kind === 'port' && !reads.has(index) && drives.has(index)) {
        result.layoutOptions['elk.layered.layering.layerConstraint'] = 'FIRST';
      } else if (node.kind === 'port' && reads.has(index) && !drives.has(index)) {
        result.layoutOptions['elk.layered.layering.layerConstraint'] = 'LAST';
      }
      return result;
    });
    return { id: 'root', layoutOptions: OPTIONS, children, edges };
  }

  /**
   * The nodes to visit for a text, in this order: with exactly that name, driving a signal of that
   * name, with the text in the name, of a module with it, driving a signal with it, and with a pin
   * that has it. Upper and lower case count as equal.
   */
  function find(graph, text) {
    const wanted = text.trim().toLowerCase();
    if (!wanted) { return []; }
    const rank = (value, whole, part) => {
      const at = (value ?? '').toLowerCase();
      return at === wanted ? whole : at.includes(wanted) ? part : Infinity;
    };
    const ranks = graph.nodes.map((node) => Math.min(rank(node.name, 0, 2), rank(node.definition, 3, 3)));
    const pin = (index, name) => named(graph.nodes[index]) ? rank(name, 5, 5) : Infinity;
    for (const { from, fromPin, to, toPin, signal } of graph.edges) {
      ranks[from] = Math.min(ranks[from], rank(signal, 1, 4), pin(from, fromPin));
      ranks[to] = Math.min(ranks[to], pin(to, toPin));
    }
    return [...ranks.keys()].filter((index) => ranks[index] < Infinity).sort((a, b) => ranks[a] - ranks[b] || a - b);
  }

  /**
   * Where the keyboard goes on after the path of the instance changed. On the way up this is the
   * arrow of the instance that was left, otherwise the first node.
   */
  function arrival(from, to, graph) {
    const left = to.every((label, index) => label === from[index]) ? from[to.length] : undefined;
    const node = left === undefined ? -1 : graph.nodes.findIndex((n) => n.itemId && n.name === left);
    return node < 0 ? { node: 0, arrow: false } : { node, arrow: true };
  }

  const api = { arrival, convert, find, lines, short, PIN_TEXT: 24 };
  if (typeof module === 'object') { module.exports = api; } else { root.schematicGraph = api; }
})(typeof self === 'object' ? self : this);
