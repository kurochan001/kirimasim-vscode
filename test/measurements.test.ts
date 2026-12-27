import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { bitRanges, coverageFile, detailDocument, instanceStatus, measurementLabel, measurementStatus, noteLines, runFields, simulationAlerts, sourceIssue } from '../src/format';
import { plain } from '../src/text';

test('T07 and T26 flag each simulation issue once without inferring counts from an exit code', () => {
  const reports = { info: '1', error: '0', fatal: '0', warning: '0', assertion_failures: '0', timing_violations: null };
  const alerts = (fields: object) => simulationAlerts({ exitCode: 0, ...fields }, plain);
  assert.deepEqual(alerts({ reports, diagnostics: { errors: '0', warnings: '0' } }), []);
  assert.deepEqual(alerts({ exitCode: 2 }), []);
  assert.deepEqual(alerts({ firstError: {} }), ['Error reported']);
  assert.deepEqual(alerts({ reports: { fatal: '1' } }), ['Error reported']);
  assert.deepEqual(alerts({ diagnostics: { errors: '1', warnings: '2' } }), ['Error reported', 'Warning reported']);
  assert.deepEqual(alerts({ reports: { error: '1', assertion_failures: null } }),
    ['Error reported', 'Assertion failures unknown']);
  const max = '18446744073709551615';
  const combined = alerts({ firstError: {}, diagnostics: { errors: '2', warnings: '1' },
    reports: { ...reports, warning: '1', error: max, assertion_failures: max, timing_violations: max } });
  assert.deepEqual(combined, ['Error reported', 'Assertion failures ' + max, 'Warning reported', 'Timing violations ' + max]);
});

test('T14 multi-file labels follow loaded paths and keep the original reference index', () => {
  const a = { state: 'loaded', path: 'work/a/run.json', reference: 'a/run.json', sha256: 'abc' };
  const b = { ...a, path: 'work/b/run.json', reference: 'b/token=secret' };
  const coverage = [{ ...a, state: 'mismatch' }, a, { ...a, state: 'unreadable' }, b];
  const opened = { coverage };
  assert.deepEqual(coverageFile(opened, { file: a.path }), { index: 1, reference: a.reference });
  assert.deepEqual(coverageFile(opened, { provenance: { coverage: { path: b.path } } }),
    { index: 3, reference: 'b/token=***' });
  assert.equal(coverageFile(opened, { file: 'run.json' }), undefined);
  assert.equal(coverageFile(opened, {}), undefined);
  assert.equal(coverageFile({ coverage: [a] }, { file: a.path }), undefined);
  assert.equal(coverageFile({ coverage: [...coverage].reverse() }, { file: b.path })?.index, 0);
  const fields = Object.fromEntries(runFields({ kind: 'simulation', rootName: 'demo', path: 'result.json', opened }, plain));
  assert.ok(fields['Coverage [3] b/token=***']);
});

test('T14 Runs separates missing code, selected kinds, empty measurements and unsupported definitions by file', () => {
  const file = { state: 'loaded', definitions: 'functional-1' };
  const opened = {
    viewCounts: { coverage: 0, bins: 4, code: 2 },
    coverage: [
      { ...file, reference: 'plain.json', binCounts: { covered: 1, below: 1, default: 1, unmeasured: 1 } },
      { ...file, reference: 'arms.json', codeDefinitions: 'code-1',
        codeCounts: { branch: { executed: 0, zero: 1, unmeasured: 1 } } },
      { ...file, reference: 'empty.json', codeDefinitions: 'code-1',
        codeCounts: { line: { executed: 0, zero: 0, unmeasured: 0 } } },
      { ...file, reference: 'future.json', codeDefinitions: 'code-99', note: 'unsupported code definitions code-99' },
      { state: 'mismatch', reference: 'changed.json' },
    ],
  };
  const fields = Object.fromEntries(runFields({ kind: 'simulation', rootName: 'a', path: 'run.json', opened }, plain));
  assert.equal(fields['Functional bins · [0] plain.json'], 'Threshold met 1 · below threshold 1 · default 1 · unmeasured 1');
  assert.equal(fields['Code coverage · [0] plain.json'], 'No code section in this file');
  assert.equal(fields['Branch arms · [1] arms.json'], 'Executed 0 · zero count 1 · unmeasured 1');
  assert.equal(fields['Line points · [1] arms.json'], undefined);
  assert.equal(fields['Line points · [2] empty.json'], 'Executed 0 · zero count 0 · unmeasured 0');
  assert.match(fields['Coverage [3] future.json'], /Association unverified/);
  assert.equal(fields['Code coverage · [3] future.json'], 'Unsupported code definitions (code-99)');
  assert.equal(fields['Code coverage · [4] changed.json'], undefined);
  assert.equal(fields['Code coverage'], undefined);
});

test('T14 Runs counts the rises and falls of bits even when no line or branch was selected', () => {
  const file = { state: 'loaded', definitions: 'functional-1', codeDefinitions: 'code-2' };
  const opened = { coverage: [
    { ...file, reference: 'mixed.json', codeKinds: ['line', 'toggle'],
      codeCounts: { line: { executed: 9, zero: 1, unmeasured: 1 }, toggle: { executed: 0, zero: 0, unmeasured: 2 } } },
    { ...file, reference: 'toggle.json', codeKinds: ['toggle'], codeCounts: { toggle: { executed: 9, zero: 5, unmeasured: 0 } } },
  ] };
  const fields = Object.fromEntries(runFields({ kind: 'simulation', rootName: 'a', path: 'run.json', opened }, plain));
  assert.equal(fields['Line points · [0] mixed.json'], 'Executed 9 · zero count 1 · unmeasured 1');
  assert.equal(fields['Branch arms · [0] mixed.json'], undefined);
  assert.equal(fields['Line points · [1] toggle.json'], undefined);
  assert.equal(fields['Rises and falls of bits · [0] mixed.json'], 'Positive count 0 · zero count 0 · unmeasured 2');
  assert.equal(fields['Rises and falls of bits · [1] toggle.json'], 'Positive count 9 · zero count 5 · unmeasured 0');
});

test('T14 expression and FSM counts stay with their file beside toggle data', () => {
  const file = { state: 'loaded', definitions: 'functional-1' };
  const expression = { executed: 6, zero: 3, unmeasured: 0 };
  const opened = { coverage: [
    { ...file, reference: 'terms.json', codeDefinitions: 'code-3', codeKinds: ['expression'], codeCounts: { expression } },
    { ...file, reference: 'all.json', codeDefinitions: 'code-4', codeKinds: ['toggle', 'expression', 'fsm'],
      codeCounts: { toggle: { executed: 1, zero: 1, unmeasured: 0 }, expression, fsm: { executed: 5, zero: 4, unmeasured: 2 } } },
  ] };
  const fields = Object.fromEntries(runFields({ kind: 'simulation', rootName: 'a', path: 'run.json', opened }, plain));
  assert.equal(fields['Expression outcomes · [0] terms.json'], 'Positive count 6 · zero count 3 · unmeasured 0');
  assert.equal(fields['FSM states and transitions · [0] terms.json'], undefined);
  assert.equal(fields['FSM states and transitions · [1] all.json'], 'Positive count 5 · zero count 4 · unmeasured 2');
  assert.equal(fields['Rises and falls of bits · [1] all.json'], 'Positive count 1 · zero count 1 · unmeasured 0');
});

test('T14 an instance has one short text and a table of its points', () => {
  const instance = { category: 'instances', kind: 'instance', instance: 'top.u', name: 'top.u', origin: 'c.json', status: 'partial',
    counts: { toggle: [2, 5, 1], line: [9, 1, 1], fsm: [0, 0, 2], cover: [0, 2, 0] } };
  assert.equal(instanceStatus(instance, plain), 'line 9/10 · cover 0/2 · toggle 2/7 · fsm unmeasured');
  const text = detailDocument({ kind: 'coverage', rootName: 'a', path: 'c.json', opened: {} }, instance, plain);
  assert.ok(text.includes(['       | reached | missed | unmeasured', '-------+---------+--------+-----------',
    'line   |       9 |      1 |          1', 'cover  |       0 |      2 |          0', 'toggle |       2 |      5 |          1',
    'fsm    |       0 |      0 |          2'].join('\n')), text);
  assert.match(text, /without the instances below it/);
});

test('T14 a signal lists what its bits never did', () => {
  assert.equal(bitRanges([0, 4, 5, 6, 7], plain), '7:4, 0');
  assert.equal(bitRanges([3], plain), '3');
  assert.equal(bitRanges(Array.from({ length: 44 }, (_, i) => 2 * i), plain).split(', ').length, 20);
  assert.match(bitRanges(Array.from({ length: 44 }, (_, i) => 2 * i), plain), /^86, 84, .*, 48 and 24 more$/);

  const signal = { category: 'toggle', kind: 'toggle', instance: 'top.u', name: 'top.u', source: [0, 4, 15], ordinal: '0',
    sourceFile: 'rtl/top.sv', origin: 'c.json#code.points[9]', width: 4, rises: 3, falls: 2, both: 2, status: 'partial' };
  assert.equal(measurementLabel(signal, plain), 'toggle top.u · rtl/top.sv:4:15 #0');
  assert.equal(measurementStatus(signal, plain), '2 of 4 bits rose and fell');
  assert.equal(measurementStatus({ ...signal, status: 'unmeasured', reason: 'unpacked' }, plain), 'Unmeasured (unpacked)');
  const run = { kind: 'coverage', rootName: 'a', path: 'c.json', opened: {} };
  const text = detailDocument(run, { ...signal, bits: [['3', '2'], ['1', '1'], ['1', '0'], ['0', '0']] }, plain);
  assert.ok(text.includes(['Bits that rose: 3 of 4. Bits that fell: 2 of 4.',
    'Bit 0 is the least significant bit, whatever range the declaration has. Changes from or to X and Z do not count.',
    'Never rose: 3', 'Never fell: 3:2', '',
    'bit | 0->1 | 1->0', '----+------+-----', '  0 |    3 |    2', '  1 |    1 |    1', '  2 |    1 |    0', '  3 |    0 |    0'].join('\n')), text);
  const all = detailDocument(run, { ...signal, width: 1, rises: 1, falls: 1, both: 1, bits: [['1', '1']] }, plain);
  assert.doesNotMatch(all, /Never/);
  assert.match(detailDocument(run, { ...signal, bitsOmitted: true }, plain), /too wide to list its bits/);
  assert.doesNotMatch(detailDocument(run, { ...signal, width: undefined, status: 'unmeasured', reason: 'unpacked' }, plain), /Bits that rose/);
});

test('T14 explain zero counters, short circuits and wide states without losing the original arm', () => {
  const run = { kind: 'coverage', rootName: 'a', path: 'coverage.json', opened: {} };
  const item = { category: 'code', instance: 'control', ordinal: '0', source: [0, 10, 17], status: 'zero', count: '0' };
  const wide = (2n ** 90n + 1n).toString();
  for (const [kind, arm, expected] of [
    ['expression', 'true@10', 'term 10 was true and determined the result'],
    ['expression', 'false-masked@0', 'term 0 was false without determining the result'],
    ['expression', 'skipped@1', 'short circuits that skipped term 1'],
    ['expression', 'unknown@0', 'unknown truth value'],
    ['fsm', 'state@' + wide, 'the new sample is state ' + wide],
    ['fsm', 'state@unknown', 'a value with X or Z'],
    ['fsm', 'state@other', 'outside the state set'],
    ['fsm', 'arc@other', 'without a listed arc'],
    ['fsm', 'arc@' + wide + '-2', 'from state ' + wide + ' to state 2'],
  ]) {
    const text = detailDocument(run, { ...item, kind, arm }, plain);
    assert.ok(text.includes(arm) && text.includes(expected) && text.includes('Count 0'), text);
  }
  const unmeasured = detailDocument(run, { ...item, kind: 'expression', arm: '0', reason: 'constant',
    status: 'unmeasured', count: undefined }, plain);
  assert.match(unmeasured, /Unmeasured \(constant\)/);
  assert.doesNotMatch(unmeasured, /Counts /);
});

test('T14 Runs identifies unsupported functional definitions independently of code coverage', () => {
  const file = { state: 'loaded', definitions: 'functional-99', note: 'unsupported functional definitions' };
  const opened = { coverage: [
    { ...file, reference: 'lines.json', codeDefinitions: 'code-1',
      codeCounts: { line: { executed: 9, zero: 1, unmeasured: 1 } } },
    { ...file, reference: 'both.json', codeDefinitions: 'code-99' },
    { ...file, reference: 'absent.json' },
  ] };
  const fields = Object.fromEntries(runFields({ kind: 'simulation', rootName: 'a', path: 'run.json', opened }, plain));
  for (const [index, name] of ['lines.json', 'both.json', 'absent.json'].entries()) {
    const reference = `[${index}] ${name}`;
    assert.equal(fields['Functional coverage · ' + reference], 'Unsupported functional definitions (functional-99)');
    assert.match(fields['Coverage ' + reference], /Association unverified/);
  }
  assert.equal(fields['Line points · [0] lines.json'], 'Executed 9 · zero count 1 · unmeasured 1');
  assert.equal(fields['Code coverage · [1] both.json'], 'Unsupported code definitions (code-99)');
  assert.equal(fields['Code coverage · [2] absent.json'], 'No code section in this file');
});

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
  assert.doesNotMatch(text, /Go to Source|source table/);
  assert.doesNotMatch(text, /attempts|successes/);
  assert.equal(Object.fromEntries(runFields(run, plain)).Coverage, 'Partial measurements');
  assert.equal(measurementStatus({ ...item, status: 'unmeasured', reason: 'loop' }, plain), 'Unmeasured (loop)');
});

test('T09 and T18: a named source shows its position and why it can or cannot be opened', () => {
  const run = { kind: 'simulation', rootName: 'demo', path: 'result.json', opened: {} };
  const item = { category: 'code', kind: 'line', instance: 'tb.dut', ordinal: '7', source: [1, 30, 42], count: '1',
    status: 'executed', origin: 'cov.json#code.points[7]', sourceFile: 'rtl/設計.sv' };
  const target = { path: 'rtl/設計.sv', line: '30', column: '42', sha256: '0'.repeat(64) };
  const text = (change: object) => detailDocument(run, { ...item, ...change }, plain);
  assert.match(text({ coverageSource: target }), /line tb\.dut · rtl\/設計\.sv:30:42 #7/);
  assert.match(text({ coverageSource: target }), /Reported source rtl\/設計\.sv, line 30, byte column 42\nGo to Source checks/);
  assert.match(text({ source: [1, 30, 0] }), /line 30 \(byte column unavailable\)\nThis file is not a checked input/);
  assert.match(text({ source: [1, 0, 0] }), /\(line unavailable\)\nThe result gives no line/);
  assert.match(text({ sourceRepeated: true }), /uses this name more than once/);
  assert.match(text({ sourceFile: '' }), /line tb\.dut · 1:30:42 #7[^]*one-based UTF-8 byte column\)\nThe source file is outside/);
  assert.match(String(sourceIssue({ ...item, sourceFile: undefined }, plain)), /no source table/);
  assert.equal(sourceIssue({ ...item, coverageSource: target }, plain), undefined);
});

test('T14 retains the recorded cut-off with the measurements, independently of the exit code', () => {
  const item = { kind: 'cover-property', name: 'demo.p', attempts: '2', successes: '0', vacuous: '0' };
  for (const reason of ['time_limit', 'interrupted', 'fatal']) {
    const opened = { end: { reason }, exitCode: 0, coveragePartial: true };
    const run = { kind: 'simulation', rootName: 'demo', path: 'result.json', opened };
    const marker = 'Partial measurements (' + reason + ')';
    assert.equal(Object.fromEntries(runFields(run, plain)).Coverage, marker);
    assert.ok(detailDocument(run, item, plain).includes(marker));
  }
  const complete = { end: { reason: 'finish' }, exitCode: 1 };
  const run = { kind: 'simulation', rootName: 'demo', path: 'result.json', opened: complete };
  assert.doesNotMatch(detailDocument(run, item, plain), /Partial measurements/);
});

test('T14 distinguish a simulator digest from the hash computed when opening an older file', () => {
  const prefix = '0'.repeat(63);
  const run = { kind: 'simulation', rootName: 'demo', path: 'result.json', opened: {
    coverage: [
      { reference: 'a', state: 'loaded', verified: false, sha256: 'abc' },
      { reference: 'b', state: 'loaded', verified: true, sha256: 'xyz' },
      { reference: 'c', state: 'mismatch', expectedSha256: prefix + 'a', sha256: prefix + 'b' },
      { reference: 'd', state: 'invalid' },
      { reference: 'e', state: 'unexpected', expectedPath: 'runs/example/coverage.json' },
      { reference: 'f', state: 'unreadable', duplicateOf: 'files.coverage[1]' },
    ],
    warnings: [{ code: 'COVERAGE_HASH_INVALID', field: 'files.coverage_sha256[3]' },
      { code: 'COVERAGE_PATH_MISMATCH', expectedPath: 'runs/example/coverage.json' },
      { code: 'COVERAGE_UNREADABLE', field: 'files.coverage[5]', duplicateOf: 'files.coverage[1]' }],
  } };
  const fields = Object.fromEntries(runFields(run, plain));
  assert.match(fields['Coverage [0] a'], /Association unverified/);
  assert.match(fields['Coverage [1] b'], /Matches the simulation result/);
  assert.ok(fields['Coverage [2] c'].includes(`Expected SHA-256 ${prefix}a, read ${prefix}b`));
  assert.match(fields['Coverage [3] d'], /invalid/);
  assert.ok(fields['Coverage [4] e'].includes('runs/example/coverage.json without symbolic links'));
  assert.ok(noteLines(run.opened, plain)[1].includes(fields['Coverage [4] e']));
  assert.match(fields['Coverage [5] f'], /Same file as files\.coverage\[1\]/);
  assert.ok(noteLines(run.opened, plain)[2].includes('files.coverage[5] · ' + fields['Coverage [5] f']));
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

test('T14: a bin is shown with the name that kirimasim 0.7.5 or later gives it', () => {
  const item = { category: 'bins', group: 'top.cg', instance: '[0,2,0,1,3]', point: '3', bin: '12', kind: 'cross-bin',
    name: 'both', binName: '<high[1],auto[WRITE]>', status: 'below', hits: '0', at_least: '1', bins: '16', weight: '1' };
  assert.equal(measurementLabel(item, plain), 'top.cg [0,2,0,1,3] · both #3 · <high[1],auto[WRITE]> · bin 12');
  assert.match(detailDocument({ kind: 'coverage', rootName: 'root', path: 'c.json', opened: {} }, item, plain),
    /^top\.cg \[0,2,0,1,3\] · both #3 · <high\[1\],auto\[WRITE\]> · bin 12$/m);
  // The name of a state is no secret, whatever it is called.
  assert.match(measurementLabel({ ...item, binName: 'there_back[TOKEN=>READ]' }, plain), / · there_back\[TOKEN=>READ\] · bin 12$/);
  assert.equal(measurementLabel({ ...item, binName: '' }, plain), 'top.cg [0,2,0,1,3] · both #3 · bin 12');
});
