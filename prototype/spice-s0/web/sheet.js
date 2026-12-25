// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Decides what a drawing shows before anything is placed: which nets are supplies, which way up an
// element stands, and in which row. It uses the connections only, never names.
(function (root) {
  'use strict';

  const GROUND = '0';
  /** The two pins that the current passes, as they are named in the export. */
  const CURRENT = { M: ['d', 's'], J: ['d', 's'], Z: ['d', 's'], Q: ['c', 'e'], D: ['a', 'k'] };
  const SIDE = { M: 'g', J: 'g', Z: 'g', Q: 'b' };
  const BULK = { M: 'b', Q: 's' };
  const PLAIN = new Set(['R', 'C', 'L', 'V', 'I', 'B', 'E', 'F', 'G', 'H', 'W']);

  /** The circuits to draw: the top, and each subcircuit once for each way its ports meet supplies. */
  function sheets(doc) {
    const held = new Map(Object.entries(doc.held).filter(([, h]) => h.volts !== 0).map(([net, h]) => [net, h.volts]));
    const circuits = new Map(doc.circuits.map((c) => [c.name, c]));
    const result = [{ name: doc.file, elements: circuits.get('').elements, ports: [], rails: held }];
    const seen = new Set();
    for (const instance of doc.instances) {
      const circuit = circuits.get(instance.circuit);
      const rails = new Map();
      const grounds = new Set();
      circuit.ports.forEach((port, i) => {
        const outer = instance.nets[i];
        if (outer === GROUND) { grounds.add(port); } else if (held.has(outer)) { rails.set(port, held.get(outer)); }
      });
      const key = `${circuit.name}|${[...grounds].sort()}|${[...rails.keys()].sort()}`;
      if (seen.has(key)) { continue; }
      seen.add(key);
      const rename = (net) => grounds.has(net) ? GROUND : net;
      const elements = circuit.elements.map((e) => ({ ...e, terminals: e.terminals.map((t) => ({ ...t, net: rename(t.net) })) }));
      result.push({ name: `${doc.file}:${circuit.name}`, elements, ports: circuit.ports.filter((p) => !grounds.has(p)), rails });
    }
    return result;
  }

  /** The pins of an element by their role. `null` for one that is drawn as a box. */
  function roles(element) {
    const net = Object.fromEntries(element.terminals.map((t) => [t.name, t.net]));
    const { letter } = element;
    if (CURRENT[letter] && !(letter === 'M' && element.terminals.length > 4)) {
      const [first, second] = CURRENT[letter];
      return { ends: [[first, net[first]], [second, net[second]]], side: SIDE[letter] && [SIDE[letter], net[SIDE[letter]]],
        bulk: BULK[letter] in net ? [BULK[letter], net[BULK[letter]]] : undefined };
    }
    if (PLAIN.has(letter) || (letter === 'S' && element.terminals.length === 4)) {
      return { ends: [['+', net['+']], ['-', net['-']]], controls: ['c+', 'c-'].filter((c) => c in net).map((c) => [c, net[c]]) };
    }
    return null;
  }

  /**
   * How high each net lies between ground (0) and the supplies (1): the voltage it would have if every
   * element that passes direct current were the same resistor. Capacitors count little.
   */
  function heights(parts, rails) {
    const near = new Map();
    const link = (a, b, weight) => {
      for (const [from, to] of [[a, b], [b, a]]) {
        if (!near.has(from)) { near.set(from, []); }
        near.get(from).push([to, weight]);
      }
    };
    for (const { element, role } of parts) {
      if (role) { link(role.ends[0][1], role.ends[1][1], element.letter === 'C' ? 1e-3 : element.letter === 'I' ? 0.5 : 1); }
    }
    const fixed = new Map([[GROUND, 0]]);
    for (const [net, volts] of rails) { fixed.set(net, volts > 0 ? 1 : -1); }
    const height = new Map([...near.keys()].map((net) => [net, fixed.get(net) ?? 0.5]));
    for (let round = 0; round < 400; round++) {
      let change = 0;
      for (const [net, others] of near) {
        if (fixed.has(net)) { continue; }
        let sum = 0;
        let weight = 0;
        for (const [to, w] of others) { sum += height.get(to) * w; weight += w; }
        change = Math.max(change, Math.abs(sum / weight - height.get(net)));
        height.set(net, sum / weight);
      }
      if (change < 1e-7) { break; }
    }
    return height;
  }

  /** Which end is up: that of the p type's source, else the higher net, else the first pin. */
  function stand({ element, role }, height) {
    const [a, b] = role.ends;
    const type = SIDE[element.letter];
    if (type) { return element.p ? [b, a] : [a, b]; }
    if (b[1] === GROUND) { return [a, b]; }
    if (a[1] === GROUND) { return [b, a]; }
    return (height.get(a[1]) ?? 0) >= (height.get(b[1]) ?? 0) - 1e-6 ? [a, b] : [b, a];
  }

  /**
   * Whether the sheet is a chain of signals, such as a filter: without a transistor or a supply there is
   * no current path to stack. It is then drawn from left to right.
   */
  const isChain = (sheet) => !sheet.elements.some((e) => SIDE[e.letter])
    && !sheet.elements.some((e) => e.terminals.length > 1 && !'VI'.includes(e.letter) && e.terminals.some((t) => sheet.rails.has(t.net)));

  /** How many elements lie between each net and the nearest independent source. */
  function distances(parts, ports) {
    const steps = new Map();
    let front = [...ports, ...parts.filter((p) => 'VIEGHF'.includes(p.element.letter)).flatMap((p) => p.role.ends.map(([, net]) => net))];
    front = front.filter((net) => net !== GROUND);
    if (!front.length && parts.length) { front = [parts[0].element.terminals[0]?.net].filter(Boolean); }
    for (let step = 0; front.length; step++) {
      const next = [];
      for (const net of front) {
        if (steps.has(net)) { continue; }
        steps.set(net, step);
        for (const { element } of parts) {
          if (element.terminals.some((t) => t.net === net)) { next.push(...element.terminals.map((t) => t.net).filter((n) => n !== GROUND)); }
        }
      }
      front = next;
    }
    return steps;
  }

  const api = { GROUND, sheets, roles, heights, stand, isChain, distances };
  if (typeof module === 'object') { module.exports = api; } else { root.spiceSheet = api; }
})(typeof self === 'object' ? self : this);
