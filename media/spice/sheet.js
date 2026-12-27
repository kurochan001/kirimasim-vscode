// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Decides what a drawing shows before anything is placed: which symbol an element has, which way up it
// stands, and in which row. It uses the kinds and connections that kirimaspice reported, never names.
// A sheet is one level of the circuit: `elements` with their `terminals`, the `ports`, and `rails`, the
// nets with a constant voltage. A pin is meant by the number of its terminal.
(function (root) {
  'use strict';

  const GROUND = '0';
  const LETTERS = {
    resistor: 'R', capacitor: 'C', inductor: 'L', voltage_source: 'V', current_source: 'I',
    behavioral_voltage: 'E', vcvs: 'E', ccvs: 'E', behavioral_current: 'G', vccs: 'G', cccs: 'G',
    diode: 'D', voltage_switch: 'S', current_switch: 'S', npn: 'Q', pnp: 'Q', bjt: 'Q',
    njf: 'J', pjf: 'J', jfet: 'J', nmf: 'J', pmf: 'J', mesfet: 'J',
    nmos: 'M', pmos: 'M', power_nmos: 'M', power_pmos: 'M', mosfet: 'M',
  };
  const P_TYPE = new Set(['pnp', 'pjf', 'pmf', 'pmos', 'power_pmos']);
  const N_TYPE = new Set(['npn', 'njf', 'nmf', 'nmos', 'power_nmos']);
  /** The two pins that the current passes, by their names in the document of inspect. */
  const CURRENT = { M: ['d', 's'], J: ['d', 's'], Q: ['c', 'e'], D: ['a', 'k'] };
  const SIDE = { M: 'g', J: 'g', Q: 'b' };
  const BULK = { M: 'b', Q: 's' };

  /** The symbol of an element and the roles of its terminals. `undefined` for one that is drawn as a box. */
  function roles({ kind, terminals }) {
    const letter = LETTERS[kind];
    const at = (name) => { const i = terminals.findIndex((t) => t.name === name); return i < 0 ? undefined : i; };
    const ends = letter && (CURRENT[letter] ?? ['+', '-']).map(at);
    const side = letter && at(SIDE[letter]);
    if (!ends || ends.includes(undefined) || (SIDE[letter] && side === undefined)) { return undefined; }
    const bulk = at(BULK[letter]);
    const used = new Set([...ends, side, bulk]);
    // What the symbol has no pin for is written beside it, such as the controlling nets.
    const labels = terminals.map((_, i) => i).filter((i) => !used.has(i));
    return { letter, p: P_TYPE.has(kind), typed: !SIDE[letter] || P_TYPE.has(kind) || N_TYPE.has(kind), ends, side, bulk, labels };
  }

  /**
   * Whether a bulk or substrate is tied where a reader expects it, so that the symbol can leave it out: to
   * the source, or to the lowest voltage of the sheet, of a p type to the highest. Any other is drawn.
   */
  function plainBulk({ letter, p, typed, ends, bulk }, terminals, rails) {
    const net = terminals[bulk].net;
    if (letter === 'M' && net === terminals[ends[1]].net) { return true; }
    const volts = new Map([...rails, [GROUND, 0]]);
    const usual = letter === 'M' && p ? Math.max(...volts.values()) : Math.min(...volts.values());
    return typed && volts.get(net) === usual;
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
    for (const { net, role } of parts) {
      if (role) { link(net(role.ends[0]), net(role.ends[1]), role.letter === 'C' ? 1e-3 : role.letter === 'I' ? 0.5 : 1); }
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

  /** The ends that the symbol has at the top and at the bottom: the source or emitter of a p type is at the top. */
  const standing = ({ p, side, ends: [a, b] }) => side !== undefined && p ? [b, a] : [a, b];

  /** Which end is up: that of the symbol of a transistor, else the higher net, else the first pin. */
  function stand({ net, role }, height) {
    const [a, b] = role.ends;
    if (role.side !== undefined) { return standing(role); }
    if (net(b) === GROUND) { return [a, b]; }
    if (net(a) === GROUND) { return [b, a]; }
    return (height.get(net(a)) ?? 0) >= (height.get(net(b)) ?? 0) - 1e-6 ? [a, b] : [b, a];
  }

  /**
   * Whether the sheet is a chain of signals, such as a filter: without a transistor or a supply there is
   * no current path to stack. It is then drawn from left to right.
   */
  const isChain = (parts, rails) => !parts.some(({ role }) => role?.side !== undefined)
    && !parts.some(({ element, role }) => !'VI'.includes(role?.letter ?? '-') && element.terminals.some((t) => rails.has(t.net)));

  /** How many elements lie between each net and the nearest source or port. */
  function distances(parts, ports) {
    const around = new Map(); // the nets that share an element with a net
    for (const { element } of parts) {
      const nets = new Set(element.terminals.map((t) => t.net).filter((net) => net !== GROUND));
      for (const net of nets) {
        if (!around.has(net)) { around.set(net, new Set()); }
        nets.forEach((other) => around.get(net).add(other));
      }
    }
    const steps = new Map();
    let front = [...ports, ...parts.filter(({ role }) => role && 'VIEG'.includes(role.letter)).flatMap(({ net, role }) => role.ends.map(net))]
      .filter((net) => net !== GROUND);
    if (!front.length && parts.length) { front = [...around.keys()].slice(0, 1); }
    for (let step = 0; front.length; step++) {
      const next = [];
      for (const net of front) {
        if (steps.has(net)) { continue; }
        steps.set(net, step);
        next.push(...around.get(net) ?? []);
      }
      front = next;
    }
    return steps;
  }

  const api = { GROUND, roles, standing, plainBulk, heights, stand, isChain, distances };
  if (typeof module === 'object') { module.exports = api; } else { root.spiceSheet = api; }
})(typeof self === 'object' ? self : this);
