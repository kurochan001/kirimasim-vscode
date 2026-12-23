// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Turns an exported graph into the input of elkjs. Used by the webview and by Node.js.
(function (root) {
  'use strict';

  const CHAR = 7; // width of a character of the 12 px monospaced font, rounded up
  const ROW = 16;
  const PLACEMENTS = { bk: 'BRANDES_KOEPF', ns: 'NETWORK_SIMPLEX' };

  function options(placement) {
    return {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.layered.nodePlacement.strategy': PLACEMENTS[placement],
      'elk.layered.spacing.nodeNodeBetweenLayers': '40',
      'elk.spacing.nodeNode': '20',
      'elk.randomSeed': '1',
    };
  }

  /** Inputs enter on the left, clocks from below, outputs leave on the right. */
  function side(name, out) {
    return out ? 'EAST' : name === 'clock' ? 'SOUTH' : 'WEST';
  }

  function convert(graph, placement) {
    const ports = new Map(graph.nodes.map((n) => [n.id, new Map()]));
    // elkjs joins all lines of a port into one. Every driver of an input therefore gets a port of its own, also
    // when several drive parts of one pin. So does every output of a process that stays one node.
    const port = (node, name, out, line) => {
      const key = `${out ? 'o:' : 'i:'}${name}|${line}`;
      const id = `${node}/${key}`;
      ports.get(node).set(key, { id, width: 0, height: 0, layoutOptions: { 'elk.port.side': side(name, out) } });
      return id;
    };
    const kind = new Map(graph.nodes.map((n) => [n.id, n.kind]));
    const edges = graph.edges.map((e, k) => ({
      id: 'e' + k,
      sources: [port(e.from, e.fromPort, true, kind.get(e.from) === 'process' ? e.signal : '')],
      targets: [port(e.to, e.toPort, false, `${e.from}.${e.fromPort}.${e.signal}`)],
    }));
    const children = graph.nodes.map((n) => {
      const own = [...ports.get(n.id).values()];
      const left = own.filter((p) => p.layoutOptions['elk.port.side'] === 'WEST').length;
      const right = own.filter((p) => p.layoutOptions['elk.port.side'] === 'EAST').length;
      const text = Math.max(n.label.length, n.kind === 'instance' ? n.definition.length : 0);
      return {
        id: String(n.id),
        width: Math.max(30, Math.min(220, text * CHAR + 16)),
        height: Math.max(24, Math.max(left, right) * ROW + 8, n.kind === 'instance' ? 40 : 0),
        ports: own,
        layoutOptions: { 'elk.portConstraints': 'FIXED_SIDE' },
      };
    });
    return { id: 'root', layoutOptions: options(placement), children, edges };
  }

  /** Ten runs of a graph, at least three once they have taken 5 seconds together, and one if it alone took longer. */
  const enough = (ms, runs) => ms.length >= runs || ms[0] > 5_000 ||
    (ms.length >= 3 && ms.reduce((a, b) => a + b, 0) > 5_000);

  const api = { convert, enough, PLACEMENTS };
  if (typeof module === 'object') { module.exports = api; } else { root.elkGraph = api; }
})(typeof self === 'object' ? self : this);
