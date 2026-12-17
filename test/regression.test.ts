import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { attemptLabel, attemptStatus, detailDocument, noteLines, regressionState, runFields } from '../src/format';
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
