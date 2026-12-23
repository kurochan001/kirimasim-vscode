// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception
'use strict';
const assert = require('node:assert');
const test = require('node:test');
const ELK = require('elkjs/lib/elk.bundled.js');
const { convert } = require('../web/elkgraph.js');

const node = (id, kind, label) => ({ id, kind, label });
const edge = (from, to, toPort, signal, fromPort = '') => ({ from, fromPort, to, toPort, signal });

test('only lines of one driver meet', async () => {
  const graph = {
    nodes: [node(0, 'port', 'a'), node(1, 'port', 'b'), node(2, 'comb', 'y'), node(3, 'reg', 'q'), node(4, 'process', 'p'),
      node(5, 'op', 'ror')],
    edges: [edge(0, 2, '', 'a'), edge(1, 2, '', 'b'), edge(0, 3, 'clock', 'a'), edge(1, 3, 'clock', 'b'),
      edge(4, 2, '', 'm'), edge(4, 3, 'd', 'n'), edge(2, 3, '', 'y'),
      edge(0, 5, 'i0', 'bus'), edge(1, 5, 'i0', 'bus')],
  };
  const input = convert(graph, 'bk');
  const use = new Map();
  input.edges.forEach((e, k) => {
    for (const p of [...e.sources, ...e.targets]) { use.set(p, (use.get(p) ?? new Set()).add(`${graph.edges[k].from} ${graph.edges[k].signal}`)); }
  });
  for (const [port, lines] of use) { if (port.includes('/i:')) { assert.equal(lines.size, 1, port); } }
  assert.equal([...use.keys()].filter((p) => p.startsWith('4/o:')).length, 2);
  assert.equal([...use.keys()].filter((p) => p.startsWith('0/o:')).length, 1);
  const placed = await new ELK().layout(input);
  const { x, y, width, height, ports } = placed.children.find((c) => c.id === '3');
  assert.equal(ports.length, 4);
  for (const e of placed.edges.filter((e) => e.targets[0].startsWith('3/'))) {
    const end = e.sections[0].endPoint; // each line ends on the outline of the node
    assert.ok([x, x + width].includes(end.x) || [y, y + height].includes(end.y));
  }
});
