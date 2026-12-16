import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { detailDocument, measurementLabel, measurementStatus, runFields } from '../src/format';
import { plain } from '../src/text';

test('T14: partial runs retain the exact count and branch identity', () => {
  const run = { kind: 'simulation', rootName: 'demo', path: 'test.json', opened: {
    coveragePartial: true, viewCounts: { coverage: 0, bins: 4, code: 13 },
  } };
  const item = { category: 'code', kind: 'branch', instance: 'top', ordinal: '7', arm: 'default',
    source: [1, 30, 42], count: '18446744073709551615', status: 'executed', origin: 'cov.json#code.points[7]' };
  const text = detailDocument(run, item, plain);
  assert.match(text, /branch top · 1:30:42 #7 · default/);
  assert.match(text, /Partial measurements/);
  assert.match(text, /Count 18446744073709551615/);
  assert.doesNotMatch(text, /attempts|successes/);
  assert.equal(Object.fromEntries(runFields(run, plain)).Coverage, 'Partial measurements');
  assert.equal(measurementStatus({ ...item, status: 'unmeasured', reason: 'loop' }, plain), 'Unmeasured (loop)');
});

test('T14: a default bin is separate from achievement, even above threshold', () => {
  const item = { category: 'bins', group: 'top.cg', instance: '[0,2,0,1,3]', point: '2', bin: '0',
    name: 'x', status: 'default', hits: '3', at_least: '2' };
  assert.equal(measurementLabel(item, plain), 'top.cg [0,2,0,1,3] · x #2 · bin 0');
  assert.equal(measurementStatus(item, plain), 'Hits 3 · default bin excluded from coverage');
});
