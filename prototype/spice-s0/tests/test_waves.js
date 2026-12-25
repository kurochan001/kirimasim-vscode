// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Run with `node --test tests/test_waves.js`.
'use strict';
const assert = require('node:assert');
const test = require('node:test');
const { columns, draw, label, ticks } = require('../web/waves.js');

const pack = (values) => Buffer.from(new Float64Array(values).buffer).toString('base64');

/** A canvas that notes which pixels of the plot are painted. */
function canvas(width, height) {
  const painted = new Set();
  const context = new Proxy({ fillRect(x, y, w) { if (w < width) { for (let i = 0; i < w; i++) { painted.add(x + i); } } } }, { get: (t, k) => t[k] ?? (() => {}), set: () => true });
  return { width, height, painted, getContext: () => context };
}

test('columns that do not start at a pixel leave no gap', () => {
  const c = canvas(472, 100);
  const count = columns(c);
  assert.strictEqual(count, 400);
  const time = [];
  const values = [];
  // Edges that lie up to a quarter of a column early, as with whole blocks
  const edge = (k) => k === 0 || k === count ? k : k - 0.25 * ((k * 7) % 5) / 4;
  for (let k = 0; k < count; k++) {
    time.push(edge(k), edge(k + 1) - 1e-3);
    values.push(0, -1, 1, 0);
  }
  draw(c, { begin: 0, end: count, exact: false, time: pack(time), values: [pack(values)] }, ['v(a)']);
  for (let px = 64; px < 464; px++) { assert.ok(c.painted.has(px), `pixel ${px}`); }
});

test('a flat signal and one that differs by rounding are drawn', () => {
  for (const values of [[0, 0], [0.9, 0.9], [1, 1 + 2 ** -52], [1e-12, 1e-12], [-0.4, 0.9], [-0.9, 0.95], [-1e-3, 1.9e-3]]) {
    draw(canvas(472, 100), { begin: 0, end: 1, exact: true, time: pack([0, 1]), values: [pack(values)] }, ['v(a)']);
  }
});

test('an axis with a single mark has a label', () => {
  // From 0.07 to 1.93, a step of 1 leaves only one mark.
  assert.deepStrictEqual(ticks(0.07, 1.93, 1).length, 1);
  assert.strictEqual(label(1, 'V', undefined), '1 V');
  assert.strictEqual(label(0, 'V', undefined), '0');
  for (let i = 0; i < 200; i++) {
    const values = [Math.sin(i), Math.cos(i * 1.7)].map((v) => v * 10 ** (i % 12 - 9));
    draw(canvas(472, 100), { begin: 0, end: 10 ** (i % 9 - 9), exact: true, time: pack([0, 10 ** (i % 9 - 9)]), values: [pack(values)] }, ['v(a)']);
  }
});

test('neighbouring labels differ', () => {
  for (const [low, high] of [[0, 1], [1.0249e-3, 1.0252e-3], [-5, 5], [3.3, 3.3001], [1, 1 + 1e-6]]) {
    const marks = ticks(low, high, 8);
    const texts = marks.map((v) => label(v, 's', marks[1] - marks[0]));
    assert.strictEqual(new Set(texts).size, marks.length, texts.join());
    assert.ok(marks.length > 2);
  }
});
