import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { attemptLabel, attemptStatus } from '../src/attempts';
import { detailDocument, noteLines, regressionAlert, regressionState, runFields } from '../src/format';
import { plain } from '../src/text';

const opened = {
  finished: false, interrupted: false, cleanup_error: false, total: 2, counts: { pass: 2 },
  selection: { tests: ['wrap'], tags: [], items: [], not_selected: '2', priority: null },
  planDigest: '0'.repeat(64),
};
const run = { kind: 'regression', rootName: 'root', path: 'regression', opened };

test('T36: completion and selection remain independent of attempt counts', () => {
  const summary = Object.fromEntries(runFields(run, plain));
  assert.equal(summary.Completion, 'Unfinished');
  assert.equal(summary['Attempts · pass'], '2');
  assert.equal(summary['Tests not selected'], '2');
  assert.equal(summary['selection.tests'], '["wrap"]');
  assert.equal(regressionState({ ...opened, finished: true }, plain), 'Finished');
  assert.equal(regressionState({ ...opened, finished: null }, plain), 'Completion unknown');
  assert.equal(regressionState({ ...opened, interrupted: true, cleanup_error: true }, plain), 'Unfinished · Interrupted · Cleanup failed');
  assert.equal(regressionState({ ...opened, cleanup_error: true }, plain), 'Unfinished · Cleanup failed');
  assert.equal(regressionState({ ...opened, finished: true, cleanup_error: true }, plain),
    'Conflicting completion flags (finished=true) · Cleanup failed');
  assert.equal(regressionState({ ...opened, finished: true, interrupted: true }, plain),
    'Conflicting completion flags (finished=true) · Interrupted');
  assert.equal(regressionState({ ...opened, finished: null, interrupted: true }, plain), 'Completion unknown · Interrupted');
  assert.equal(regressionState({ ...opened, partial: true, rejected: 1 }, plain), 'Unfinished · Partially loaded · 1 rejected line');
  assert.match(regressionState({ ...opened, partial: true, rejected: 3 }, plain), /Partially loaded · 3 rejected lines/);
  const replay = { ...opened, replay: { attempts: 2, source: 'previous' } };
  assert.equal(Object.fromEntries(runFields({ ...run, opened: replay }, plain)).Replay, '2 selected attempts from previous');
});

test('T36: a diagnostic pass remains visible when its original result was lost', () => {
  const data = { ...opened, finished: true, rerunsWithoutOriginal: 1 };
  const retry = { kind: 'test', test: 'wrap', seed: '23', item: 'counter', attempt: '2', status: 'pass', wave: true,
    originalMissing: true, origin: 'results.jsonl:3' };
  const fields = Object.fromEntries(runFields({ ...run, opened: data }, plain));
  assert.equal(fields.Completion, 'Finished · Diagnostic reruns without original results (1)');
  assert.equal(fields['Attempts · pass'], '2');
  assert.equal(attemptStatus(retry, plain), 'pass · diagnostic rerun · Original result not loaded');
  const text = detailDocument({ ...run, opened: data }, retry, plain);
  assert.match(text, /Original result not loaded/);
  assert.doesNotMatch(text, /Partially loaded/);
});

test('T36: replay progress and missing results are distinct from completion and rejected rows', () => {
  const replay = { attempts: 3, matched: 2, source: 'previous' };
  const pending = { ...opened, replay };
  assert.equal(regressionState(pending, plain), 'Unfinished');
  const done = { ...pending, finished: true };
  const summary = Object.fromEntries(runFields({ ...run, opened: done }, plain));
  assert.equal(summary.Completion, 'Finished · Missing replay results');
  assert.equal(summary['Replay selections with results'], '2 of 3');
  assert.equal(regressionState({ ...done, replay: { ...replay, matched: 3 } }, plain), 'Finished');
  const one = { ...done, replay: { source: 'previous', attempts: 1, matched: 1 } };
  assert.equal(Object.fromEntries(runFields({ ...run, opened: one }, plain)).Replay, '1 selected attempt from previous');
});

test('T36: locate both excluded lines and any invalid fields without quoting the original values', () => {
  const warnings = [
    { code: 'DUPLICATE_ATTEMPT', firstLine: 2, line: 6 },
    { code: 'INVALID_INPUT', field: 'first_error', line: 6, message: 'private text' },
    { code: 'UNSUPPORTED_SCHEMA', field: 'schema', line: 7 },
    { code: 'LIMIT_EXCEEDED', field: 'JSON', line: 8 },
    { code: 'REPLAY_MISMATCH', line: 9, message: 'private text' },
  ];
  assert.deepEqual(noteLines({ kind: 'regression', warnings }, plain), [
    '- DUPLICATE_ATTEMPT: Lines 2 and 6 of results.jsonl identify the same attempt. Both were excluded.',
    '- INVALID_INPUT: Invalid first_error on line 6 of results.jsonl.',
    '- UNSUPPORTED_SCHEMA: Unsupported schema on line 7 of results.jsonl.',
    '- LIMIT_EXCEEDED: JSON nesting exceeds the limit on line 8 of results.jsonl.',
    '- REPLAY_MISMATCH: Line 9 of results.jsonl was excluded because the item, test and seed did not match the replay selection.',
  ]);
  assert.deepEqual(noteLines({ kind: 'simulation', warnings: [warnings[1]] }, plain), ['- INVALID_INPUT: private text']);
});

test('T15: seed, attempt, known failure and masked arguments survive in details', () => {
  const row = { kind: 'test', item: 'counter', test: 'wrap', seed: '23', attempt: '1', status: 'known failure',
    class: 'fail', reason: 'mismatch', known_issue: 'sample', origin: 'results.jsonl:3', first_error: 'counter',
    command: ['runner', '--token', 'do-not-copy', '--key=hidden', 'input file'] };
  assert.equal(attemptLabel(row, plain), 'counter / wrap · seed 23 · attempt 1');
  assert.equal(attemptStatus({ ...row, wave: true, status: 'pass' }, plain), 'pass · diagnostic rerun');
  const text = detailDocument(run, row, plain);
  assert.match(text, /known failure/);
  assert.match(text, /known_issue = sample/);
  assert.match(text, /results.jsonl:3/);
  assert.match(text, /runner --token/);
  assert.doesNotMatch(text, /do-not-copy|hidden|attempts,|successes/);
});

test('T15 and ENV-09: keep the attempt verdict when a log is ambiguous and mask log excerpts', () => {
  const row = { kind: 'test', test: 'wrap', item: 'counter', seed: '23', attempt: '2', status: 'pass',
    wave: true, logUnavailable: true, reason: 'error: API_KEY=private-a', first_error: 'Bearer private-b',
    known_issue: '[label](command:private-c)', command: ['env', 'TOKEN=private-d', '--secret', 'private-e'] };
  const text = detailDocument(run, row, plain);
  assert.match(text, /pass · diagnostic rerun · invalid or shared log directory/);
  assert.match(text, /API_KEY=\*\*\*/);
  assert.doesNotMatch(text, /private-[abde]|command:|\]\(/);
});

const single = { finished: true, interrupted: false, cleanup_error: false, partial: false, rejected: 0, planDigest: 'a'.repeat(64) };
const template = {
  run: 'nightly', date: '2026-12-24', commit: '5f0c3a9be1d2', changed: true, partial: false, masterSeed: '7',
  tools: { kirimasim: '0.7.1' }, items: { 'REG-01': 'pass', 'FIFO-01': 'fail', 'APB-01': 'pass' },
};
const uvm = {
  total: 6, warnings: [] as unknown[], template,
  parts: [{ ...single, name: 'sim', counts: { pass: 3, fail: 1 } }, { ...single, name: 'formal', counts: { pass: 2 } }],
};
const uvmRun = (opened: { [key: string]: unknown }) => ({ kind: 'regression', rootName: 'root', path: 'work/nightly', opened });

test('IO-06: a template regression shows its summary as written and each part apart', () => {
  const summary = Object.fromEntries(runFields(uvmRun(uvm), plain));
  assert.equal(summary.Completion, 'Finished');
  assert.equal(summary.run, 'nightly · 2026-12-24');
  assert.equal(summary['source.commit'], 'Uncommitted changes on 5f0c3a9be1d2');
  assert.equal(summary['Master seed'], '7');
  assert.equal(summary['Items · pass'], '2 · REG-01, APB-01');
  assert.equal(summary['Items · fail'], '1 · FIFO-01');
  assert.equal(summary['Part · sim'], 'Finished · 3 pass · 1 fail');
  const labels = runFields(uvmRun(uvm), plain).map(([label]) => label);
  assert.ok(labels.indexOf('Items · fail') < labels.indexOf('Items · pass'));
  assert.equal(summary['tools.kirimasim'], '0.7.1');
  // One plan is named once. Parts of different plans show both.
  assert.equal(runFields(uvmRun(uvm), plain).filter(([label]) => label === 'Plan digest').length, 1);
  const mixed = { ...uvm, parts: [uvm.parts[0], { ...uvm.parts[1], planDigest: 'b'.repeat(64) }] };
  assert.equal(runFields(uvmRun(mixed), plain).filter(([label]) => label === 'Plan digest').length, 2);
  const outside = Object.fromEntries(runFields(uvmRun({ ...uvm, template: { ...template, commit: null, changed: null, masterSeed: null } }), plain));
  assert.equal(outside['source.commit'], 'not in Git');
  assert.equal('Master seed' in outside, false);
});

test('IO-06: figures of the template are shown as written, and what did not pass stands first', () => {
  const figures = { ...template, items: { 'A-01': 'not selected', 'B-01': 'pass', 'C-01': 'not run', 'D-01': 'fail', 'E-01': 'timeout' },
    simulations: { runs: 11, passed: 2 }, syncRandom: { requested: 11, active: 9 }, formal: { assert: { proven: 2, bounded: 1 }, cover: { reached: 3 } },
    coverage: { cmd_dma: { runs: 1, shares: { covergroups: [217, 721], line: [575, 576], toggle: [9999, 10000], covers: [0, 0] } } } };
  const parts = [{ ...uvm.parts[0], counts: { fail: 2, pass: 2 }, reruns: 1 }, { ...uvm.parts[1], reruns: 2 }];
  const fields = runFields(uvmRun({ ...uvm, parts, template: figures }), plain);
  const summary = Object.fromEntries(fields);
  assert.deepEqual(fields.map(([label]) => label).filter((label) => label.startsWith('Items')),
    ['Items · fail', 'Items · timeout', 'Items · not run', 'Items · pass', 'Items · not selected']);
  assert.equal(summary.Simulations, '2 of 11 passed');
  assert.equal(summary['Random synchronizer depths'], 'reported by 9 of 11 simulations');
  assert.equal(summary['Formal · assert'], '2 proven · 1 bounded');
  assert.equal(summary['Formal · cover'], '3 reached');
  // Rounded down, so nothing reads as complete before it is.
  assert.equal(summary['Coverage · cmd_dma'],
    '1 run · covergroups 30.0 % (217 of 721) · line 99.8 % (575 of 576) · toggle 99.9 % (9999 of 10000) · covers nothing to count');
  assert.equal(summary['Part · sim'], 'Finished · 2 fail · 2 pass · 1 of them a diagnostic rerun');
  assert.equal(summary['Part · formal'], 'Finished · 2 pass · 2 of them diagnostic reruns');
  const usual = Object.fromEntries(runFields(uvmRun({ ...uvm, template: { ...figures, syncRandom: { requested: 0, active: 0 } } }), plain));
  assert.ok(!('Random synchronizer depths' in usual));
  const omitted = { ...uvm, kind: 'regression', warnings: [{ code: 'FIGURE_OMITTED', field: 'coverage', message: 'coverage is no object' }] };
  assert.match(noteLines(omitted, plain)[0], /Cannot show coverage from summary\.json\. It is malformed or too large\.$/);
  assert.equal(regressionAlert(omitted), false);
});

test('IO-06: the details of a failed job name each simulation that failed and how to repeat it', () => {
  const detail = { kind: 'test', item: 'FIFO-01', test: 't_fifo', seed: '2', attempt: '1', part: 'sim', status: 'fail', class: 'fail', exit_code: 1,
    origin: 'sim/results.jsonl:4', failedRuns: [
      { run: 't_fifo, bridge, seed 2', reason: 'UVM_ERROR [label](command:evil) TOKEN=private-a', again: 'python3 scripts/dv.py sim --test t_fifo --waves' },
      { run: 't_apb, bridge, seed 2', reason: 'timeout', again: 'python3 scripts/dv.py sim --test t_apb --waves' }] };
  const text = detailDocument(uvmRun(uvm), detail, plain);
  assert.match(text, /^Failed simulations of this job, from summary\.json$/m);
  assert.match(text, /^- t_fifo, bridge, seed 2: UVM_ERROR/m);
  assert.match(text, /^ {2}Run it again with: python3 scripts\/dv\.py sim --test t_apb --waves$/m);
  assert.doesNotMatch(text, /private-a/);
});

test('IO-06: a conflict between the summary and a part is shown and never resolved', () => {
  assert.equal(regressionAlert(uvm), false);
  const parts = [uvm.parts[0], { ...uvm.parts[1], finished: false, interrupted: true }];
  assert.equal(regressionState({ ...uvm, parts }, plain), 'sim: Finished · formal: Unfinished · Interrupted');
  assert.equal(regressionAlert({ ...uvm, parts }), true);
  const cases: Array<[{ [key: string]: unknown }, RegExp, RegExp]> = [
    [{ code: 'PART_MISSING', part: 'evidence', reason: 'INCOMPLETE', path: 'work/nightly/evidence/regression.json' },
      /Finished · Missing or unreadable part$/, /The part evidence is missing\. summary\.json names it\./],
    [{ code: 'PART_UNREADABLE', part: 'evidence', reason: 'REFUSED', path: 'evidence/regression.json' },
      /Missing or unreadable part$/, /cannot be read\. REFUSED in evidence\/regression\.json/],
    [{ code: 'PART_NOT_LISTED', part: 'formal' }, /Conflicting summary$/, /The part formal is there/],
    [{ code: 'SUMMARY_MISMATCH', part: 'sim', field: 'results', recorded: '4 pass', found: '1 fail, 3 pass' },
      /Conflicting summary$/, /results of sim: summary\.json says 4 pass, but the results say 1 fail, 3 pass\./],
  ];
  for (const [warning, state, line] of cases) {
    const found = { ...uvm, kind: 'regression', warnings: [warning] };
    assert.match(regressionState(found, plain), state);
    assert.match(noteLines(found, plain)[0], line);
    assert.equal(regressionAlert(found), true);
  }
});

test('IO-06: a warning and the details name the part of an attempt', () => {
  const [line] = noteLines({ ...uvm, kind: 'regression', warnings: [{ code: 'INVALID_INPUT', line: 3, field: 'class', part: 'sim' }] }, plain);
  assert.equal(line, '- INVALID_INPUT: sim: Invalid class on line 3 of results.jsonl.');
  const parts = [uvm.parts[0], { ...uvm.parts[1], finished: false, planDigest: 'b'.repeat(64) }];
  const detail = { kind: 'test', item: 'FIFO-01', test: 'f_fifo', seed: null, attempt: '1', part: 'formal', status: 'pass', class: 'pass',
    exit_code: 0, origin: 'formal/results.jsonl:1' };
  const text = detailDocument(uvmRun({ ...uvm, parts }), detail, plain);
  assert.match(text, /^Unfinished$/m);
  assert.match(text, /^Origin: formal\/results\.jsonl:1 in work\/nightly$/m);
  assert.match(text, new RegExp(`^plan\\.digest = ${'b'.repeat(64)}$`, 'm'));
});
