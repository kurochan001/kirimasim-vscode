import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { find, Level, Netlist, top } from '../src/netlist';

const pin = (net: string) => ({ net, name: net, location: null });
const instance = (name: string) => ({ name, kind: 'subcircuit', circuit: 1, terminals: [pin('in'), pin('in')], location: null });
const circuit: Netlist = {
  version: '', files: [], supplies: [], globals: [],
  circuits: [
    { name: '', ports: [], elements: [instance('X1'), instance('X2')] },
    { name: 'stage', ports: ['a', 'b'], elements: [
      { name: 'M1', kind: 'pmos', terminals: [pin('out'), pin('a'), pin('b')], location: null },
    ] },
  ],
  instances: ['x1', 'x2'].map((path) => ({ path, circuit: 1, nets: ['in', 'in'] })),
};

test('Unsettled nets use full names, including port aliases, independently of recorded waves', () => {
  const level = new Level(circuit, top('dc.sp'));
  const first = new Level(circuit, level.inside(0)!);
  const second = new Level(circuit, level.inside(1)!);
  assert.deepEqual(level.netsNamed('x1.out'), []);
  assert.deepEqual(first.netsNamed('X1.OUT'), ['out']);
  assert.deepEqual(first.netsNamed('out'), []);
  assert.deepEqual(second.netsNamed('x1.out'), []);
  assert.deepEqual(first.netsNamed('in'), ['a', 'b']);
  assert.deepEqual(find(circuit, 'dc.sp', 'v(x2.out)')?.selection, { net: 'out' });
  assert.deepEqual(new Level(circuit, [...top('dc.sp'), { name: 'stage', circuit: 1 }]).netsNamed('out'), []);
});

test('The parameters of two transistors with the same local name stay separate', () => {
  const level = new Level(circuit, top('dc.sp'));
  for (const i of [0, 1]) {
    const sub = new Level(circuit, level.inside(i)!);
    const names = sub.operating({ element: 0 });
    const prefix = '@x' + (i + 1) + '.m1';
    assert.equal(names.find((v) => v.parameter === 'gm')?.name, prefix + '[gm]');
    assert.equal(names.find((v) => v.parameter === 'vth')?.name, 'v(' + prefix + '[vth])');
  }
});

test('A literal voltage named like an operating value is never read as the threshold', () => {
  const deck = structuredClone(circuit);
  deck.circuits[0].elements.push({ name: 'V1', kind: 'voltage_source', terminals: [pin('@x1.m1[vth]'), pin('0')], location: null });
  const level = new Level(deck, top('dc.sp'));
  const first = new Level(deck, level.inside(0)!);
  const other = new Level(deck, level.inside(1)!);
  assert.ok(!first.operating({ element: 0 }).some((v) => v.parameter === 'vth'));
  assert.ok(other.operating({ element: 0 }).some((v) => v.parameter === 'vth'));
  assert.deepEqual(find(deck, 'dc.sp', 'v(@x1.m1[vth])')?.selection, { net: '@x1.m1[vth]' });
});
