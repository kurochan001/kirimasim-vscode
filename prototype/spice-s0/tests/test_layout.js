// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Run with `node --test tests/test_layout.js`.
'use strict';
const assert = require('node:assert');
const path = require('node:path');
const test = require('node:test');
const ELK = require('elkjs');
const load = require('../measure/load.js');
const { arrange } = require('../web/arrange.js');
const { compare, measure, pairs } = require('../web/check.js');
const { sheets } = require('../web/sheet.js');

const elk = new ELK();
const all = load(path.resolve(__dirname, '../measure/circuits.jsonl.br'));
const find = (name) => all.find((s) => s.name === name);
const height = (drawing, name) => { const s = drawing.symbols.find((x) => x.element.name === name); return s.y + s.at[1]; };

test('every sheet of up to 60 elements passes the check, and nothing covers anything', async () => {
  const small = all.filter((s) => s.elements.length <= 60);
  assert.ok(small.length > 70);
  for (const sheet of small) {
    const { drawing } = await arrange(sheet, elk);
    assert.deepStrictEqual(compare(drawing, sheet), [], sheet.name);
    const { covered, touching, slanted } = measure(drawing);
    assert.deepStrictEqual([covered, touching, slanted], [0, 0, 0], sheet.name);
  }
});

test('the check refuses a drawing with any wire left out or moved', async () => {
  for (const name of ['opamp_two_stage.sp', 'gilbert_mixer.sp', 'r2r_dac.sp']) {
    const sheet = find(name);
    const { drawing } = await arrange(sheet, elk);
    const { wires } = drawing;
    assert.ok(wires.length > 10);
    wires.forEach((wire, i) => {
      drawing.wires = wires.filter((_, k) => k !== i);
      assert.notDeepStrictEqual(compare(drawing, sheet), [], `${name}: wire ${i} left out`);
      drawing.wires = wires.with(i, { ...wire, points: wire.points.map(([x, y]) => [x + 3, y + 3]) });
      assert.notDeepStrictEqual(compare(drawing, sheet), [], `${name}: wire ${i} moved`);
    });
  }
});

test('the check refuses a missing symbol and two nets that touch', async () => {
  const sheet = find('opamp_two_stage.sp');
  const { drawing } = await arrange(sheet, elk);
  const { symbols, wires } = drawing;
  drawing.symbols = symbols.slice(1);
  assert.ok(compare(drawing, sheet).some((p) => p.endsWith('is not drawn')));
  drawing.symbols = symbols;
  const other = wires.find((w) => w.net !== wires[0].net);
  drawing.wires = [...wires, { net: '', points: [wires[0].points[0], [other.points[0][0], wires[0].points[0][1]], other.points[0]] }];
  assert.ok(compare(drawing, sheet).some((p) => p.endsWith('are drawn as one')));
});

test('an amplifier has its load above its pair above its tail', async () => {
  const sheet = sheets({ file: 'amplifier', held: { vdd: { source: 'VDD', volts: 1.8 } }, instances: [], circuits: [{ name: '', ports: [], elements: [
    ['VDD', 'V', [['+', 'vdd'], ['-', '0']]], ['M3', 'M', [['d', 'a'], ['g', 'a'], ['s', 'vdd'], ['b', 'vdd']], true], ['M4', 'M', [['d', 'out'], ['g', 'a'], ['s', 'vdd'], ['b', 'vdd']], true],
    ['M1', 'M', [['d', 'a'], ['g', 'inp'], ['s', 'tail'], ['b', '0']]], ['M2', 'M', [['d', 'out'], ['g', 'inn'], ['s', 'tail'], ['b', '0']]],
    ['M5', 'M', [['d', 'tail'], ['g', 'bias'], ['s', '0'], ['b', '0']]], ['VP', 'V', [['+', 'inp'], ['-', '0']]], ['VN', 'V', [['+', 'inn'], ['-', '0']]], ['VB', 'V', [['+', 'bias'], ['-', '0']]],
  ].map(([name, letter, terminals, p], i) => ({ name, letter, line: i + 1, ...(p ? { p } : {}), value: letter === 'M' ? 'X' : '1', terminals: terminals.map(([n, net]) => ({ name: n, net })) })) }] })[0];
  const { drawing } = await arrange(sheet, elk);
  assert.deepStrictEqual(compare(drawing, sheet), []);
  assert.deepStrictEqual(pairs(drawing, sheet), { pairs: 1, level: 1 });
  const at = Object.fromEntries(['M1', 'M2', 'M3', 'M4', 'M5'].map((m) => [m, height(drawing, m)]));
  assert.ok(at.M3 === at.M4 && at.M3 < at.M1 && at.M1 === at.M2 && at.M2 < at.M5, JSON.stringify(at));
});

test('the same sheet gives the same drawing', async () => {
  const sheet = find('folded_cascode.sp');
  const [a, b] = [await arrange(sheet, elk), await arrange(sheet, elk)];
  assert.deepStrictEqual(a, b);
});
