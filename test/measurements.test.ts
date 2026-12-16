import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { detailDocument, measurementLabel, measurementStatus, noteLines, runFields } from '../src/format';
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
  assert.match(text, /one-based UTF-8 byte column/);
  assert.match(detailDocument(run, { ...item, source: [0, 4, 0] }, plain), /line 4, byte column unavailable/);
  assert.match(detailDocument(run, { ...item, source: [0, 0, 0] }, plain), /line unavailable/);
  assert.match(text, /Count 18446744073709551615/);
  assert.doesNotMatch(text, /attempts|successes/);
  assert.equal(Object.fromEntries(runFields(run, plain)).Coverage, 'Partial measurements');
  assert.equal(measurementStatus({ ...item, status: 'unmeasured', reason: 'loop' }, plain), 'Unmeasured (loop)');
});

test('T14 distinguish a simulator digest from the hash computed when opening an older file', () => {
  const prefix = '0'.repeat(63);
  const run = { kind: 'simulation', rootName: 'demo', path: 'result.json', opened: {
    coverage: [
      { reference: 'a', state: 'loaded', verified: false, sha256: 'abc' },
      { reference: 'b', state: 'loaded', verified: true, sha256: 'xyz' },
      { reference: 'c', state: 'mismatch', expectedSha256: prefix + 'a', sha256: prefix + 'b' },
      { reference: 'd', state: 'invalid' },
    ],
    warnings: [{ code: 'COVERAGE_HASH_INVALID', field: 'files.coverage_sha256[3]' }],
  } };
  const fields = Object.fromEntries(runFields(run, plain));
  assert.match(fields['Coverage a'], /Association unverified/);
  assert.match(fields['Coverage b'], /Matches the simulation result/);
  assert.ok(fields['Coverage c'].includes(`Expected SHA-256 ${prefix}a, read ${prefix}b`));
  assert.match(fields['Coverage d'], /invalid/);
  assert.match(noteLines(run.opened, plain)[0], /files.coverage_sha256\[3\]/);
  const item = { provenance: { coverage: { verified: false } } };
  assert.match(detailDocument(run, item, plain), /association is unverified/);
  assert.doesNotMatch(detailDocument({ ...run, kind: 'coverage' }, item, plain), /association is unverified/);
});

test('T14: a default bin is separate from achievement, even above threshold', () => {
  const item = { category: 'bins', group: 'top.cg', instance: '[0,2,0,1,3]', point: '2', bin: '0',
    name: 'x', status: 'default', hits: '3', at_least: '2' };
  assert.equal(measurementLabel(item, plain), 'top.cg [0,2,0,1,3] · x #2 · bin 0');
  assert.equal(measurementStatus(item, plain), 'Hits 3 · default bin excluded from coverage');
});
