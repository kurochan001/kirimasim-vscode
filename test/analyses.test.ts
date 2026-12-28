import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { analysisAlert, analysisRow, analysisState, attemptFilter, findRegression, goalTrend } from '../src/analyses';
import { detailDocument, runFields } from '../src/format';
import type { RunEntry } from '../src/runs';
import { plain } from '../src/text';

const HASH = 'a'.repeat(64);
const PLAN = 'b'.repeat(64);
const START = '2026-12-24T06:19:42Z';
const place = { directory: 'nightly', commit: null, start: START, planDigest: PLAN, resultsSha256: HASH };
const entry = (key: string, opened: object, state = 'open') =>
  ({ key, rootKey: 'root', path: key, state, opened: { kind: 'regression', ...opened } }) as unknown as RunEntry;
const reason = (found: ReturnType<typeof findRegression>) => 'reason' in found ? found.reason : `matched ${found.entry.key}`;

test('IO-06: an attempt is looked up only in the regression with the same results', () => {
  const same = entry('same', { resultsSha256: HASH, planDigest: PLAN });
  const night = entry('night', { resultsSha256: 'c'.repeat(64), planDigest: PLAN, start: START });
  assert.deepEqual(findRegression([night, same], place, plain), { entry: same, part: undefined, confirmed: true });
  // The same plan, start and directory name are not enough when the file has the hash of its results.
  assert.match(reason(findRegression([night], place, plain)), /^An open regression has the same plan but other results\. .*nightly/);
  assert.match(reason(findRegression([entry('x', { resultsSha256: 'c'.repeat(64) })], place, plain)), /^Open the regression with these results first/);
  for (const state of ['stale', 'closed']) {
    assert.match(reason(findRegression([entry('same', { resultsSha256: HASH }, state)], place, plain)), /^Open the regression/, state);
  }
});

test('IO-06: a part of a template regression can hold the results', () => {
  const parts = entry('uvm', { parts: [{ name: 'sim', resultsSha256: 'c'.repeat(64) }, { name: 'formal', resultsSha256: HASH }] });
  const found = findRegression([parts], place, plain);
  assert.deepEqual(found, { entry: parts, part: 'formal', confirmed: true });
  assert.deepEqual(attemptFilter({ kind: 'test', item: 'A', test: 't', seed: null, attempt: '1' }, 'formal'),
    { kind: 'test', item: 'A', test: 't', seed: '', attempt: '1', part: 'formal' });
});

test('IO-06: a file without a hash needs one single fit and is marked as unconfirmed', () => {
  const old = { directory: 'nightly', commit: null, start: START };
  const one = entry('one', { start: START, resultsSha256: HASH });
  assert.deepEqual(findRegression([one, entry('two', { start: 'later' })], old, plain), { entry: one, part: undefined, confirmed: false });
  assert.match(reason(findRegression([one, entry('copy', { start: START })], old, plain)), /^Several open regressions fit/);
  // A place that names nothing to compare never fits by chance.
  assert.match(reason(findRegression([entry('blank', {})], { directory: 'nightly', commit: null }, plain)), /^Open the regression/);
});

test('IO-06: rows say the verdicts, the experiment and the symptom', () => {
  const row = { kind: 'test', item: 'BR-01', test: 't_burst', seed: '3', attempt: '1', earlier: null, later: 'fail', change: 'newly failing',
    experiment: 'unverified', reasons: ['simulator'], same_seed_discrepancy: true };
  assert.deepEqual(analysisRow('diff', row, plain), { label: 'BR-01 / t_burst · seed 3 · attempt 1',
    description: 'missing → fail · same-seed discrepancy · experiment unverified (simulator)' });
  assert.equal(analysisRow('triage', { count: 5, signature: 'ERROR <number>', class: 'known failure', known_issue: 'BUG-1', kind: 'build' }, plain).description,
    'known failure · build · BUG-1');
  assert.equal(analysisRow('bisect', { commit: 'd'.repeat(40), outcome: 'skip', reason: 'no build', cleanupFailed: true }, plain).description,
    'skip · Cleanup failed · no build');
});

test('IO-06: coverage goals and reruns of a comparison keep the words of the tool', () => {
  const side = { status: 'reached', simulator: 'kirimasim', version: '0.7.5', required: '100', counted: '3', total: '3' };
  const group = { kind: 'functional', item: 'FIFO-01', goal: 'tb.levels', scope: 'run', configuration: 'depth 4', test: 'levels', seed: '7',
    selector: 'group', countedFrom: null, earlier: side, later: { ...side, status: 'not reached', counted: '2' }, comparison: 'same', reasons: [] };
  assert.deepEqual(analysisRow('diffGoals', group, plain), { label: 'FIFO-01 / tb.levels · depth 4 · levels · seed 7',
    description: 'reached 3/3 → not reached 2/3 · comparable' });
  // A plan that asks for less can reach a goal with the same hits.
  const less = { ...group, earlier: { ...side, status: 'not reached', required: '90', counted: '1', total: '2' },
    later: { ...side, required: '10', counted: '1', total: '2' } };
  assert.equal(analysisRow('diffGoals', less, plain).description, 'not reached 1/2 → reached 1/2 · required 90 % → 10 % · comparable');
  const trend = (change: string, before: string, after: string) => goalTrend({ change, earlier: { ...side, required: before }, later: { ...side, required: after } });
  assert.deepEqual([['9', '10'], ['10', '10'], ['10', '9']].map(([before, after]) =>
    [trend('newly reached', before, after), trend('no longer reached', before, after), trend('other', before, after)]),
  [['better', 'asked', undefined], ['better', 'worse', undefined], ['asked', 'worse', undefined]]);
  const code = { kind: 'code', build: 'fifo', scope: 'tb', metric: 'line', sources: 'rtl/fifo.sv', earlier: { ...side, raw_counted: '3', raw_total: '4' },
    later: null, comparison: 'unverified', reasons: ['missing evidence'] };
  assert.deepEqual(analysisRow('diffGoals', code, plain), { label: 'fifo / tb · rtl/fifo.sv · line',
    description: 'reached 3/3 → missing · comparability unverified (missing evidence)' });
  const run = { kind: 'diff', rootName: 'root', path: 'diff.json', opened: { kind: 'diff', counts: {}, earlier: place, later: place,
    reruns: { disagrees: 1 }, goals: { unchanged: 2, 'no longer reached': 1 } } };
  const text = detailDocument(run, { ...code, origin: 'diff.json:coverage[0]' }, plain);
  for (const line of [/^fifo \/ tb · rtl\/fifo\.sv · line$/m, /^required +\| +100 % \| missing$/m, /^before exclusions \| +3\/4 \| missing$/m,
    /^The conditions differ or are not recorded\. The two numbers cannot be compared directly\.$/m]) {
    assert.match(text, line);
  }
  const same = detailDocument(run, { ...group, origin: 'diff.json:coverage[1]' }, plain);
  assert.match(same, /^Counted over: run$/m);
  assert.match(same, /^Simulator: 0\.7\.5$/m);
  assert.match(detailDocument(run, { ...group, later: { ...side, version: '0.7.6' }, origin: 'diff.json:coverage[1]' }, plain), /^Simulator: 0\.7\.5 → 0\.7\.6$/m);
  assert.doesNotMatch(same, /cannot be compared directly|Only the first run|requires another value/);
  assert.match(detailDocument(run, { ...less, origin: 'diff.json:coverage[1]' }, plain), /^The plan requires another value than before\. /m);
  // A name with a line break adds no entry of its own.
  const forged = detailDocument(run, { ...group, scope: 'run\ncomparable\r\nstatus: reached', origin: 'diff.json:coverage[1]' }, plain);
  assert.match(forged, /^Counted over: run\n  \| comparable\n  \| status: reached$/m);
  // A file that changed since keeps the names alone.
  assert.match(detailDocument(run, { ...group, earlier: undefined, later: undefined, comparison: undefined, reasons: undefined,
    changed: { reason: 'x' } }, plain), /^FIFO-01 \/ tb\.levels/);
  const rerun = { kind: 'test', item: 'BR-01', test: 't_burst', seed: '3', attempt: '2', side: 'later', primary: 'fail', diagnostic: 'pass', status: 'disagrees' };
  assert.deepEqual(analysisRow('diffReruns', rerun, plain), { label: 'Later: BR-01 / t_burst · seed 3 · attempt 2', description: 'first run fail, rerun pass' });
  assert.match(detailDocument(run, { ...rerun, origin: 'diff.json:diagnostics[0]' }, plain), /^A rerun is for diagnosis\. The first run keeps its verdict\.$/m);
  const fields = runFields(run, plain).map(([label, value]) => `${label}: ${value}`);
  assert.deepEqual(fields.filter((f) => /goals|reruns/.test(f)),
    ['Diagnostic reruns with another verdict: 1', 'Coverage goals no longer reached: 1', 'Unchanged coverage goals: 2']);
});

test('IO-06: a search without one commit and an unfinished side stand out', () => {
  assert.equal(analysisState({ kind: 'bisect', state: 'ambiguous', firstFailing: null }, plain), 'ambiguous');
  assert.equal(analysisAlert({ kind: 'bisect', state: 'ambiguous', firstFailing: null }), true);
  assert.equal(analysisAlert({ kind: 'bisect', firstFailing: 'd'.repeat(40) }), false);
  const side = { directory: 'x', finished: true, interrupted: false, partial: false };
  assert.equal(analysisAlert({ kind: 'diff', earlier: side, later: side }), false);
  assert.equal(analysisAlert({ kind: 'diff', earlier: { ...side, finished: false }, later: side }), true);
  assert.equal(analysisState({ kind: 'diff', counts: {} }, plain), 'No verdict changed');
});

test('IO-06: the details call a group a symptom, and Runs names what it was made from', () => {
  const run = { kind: 'triage', rootName: 'root', path: 'triage.json',
    opened: { kind: 'triage', counts: { groups: 1, failures: 2 }, regression: place, earlier: [{ directory: 'before', commit: null }] } };
  const identity = { kind: 'test', item: 'BR-01', test: 't_burst', seed: '3', attempt: '1' };
  const group = detailDocument(run, { group: '1', class: 'fail', count: 2, signature: 'ERROR <number>', origin: 'triage.json:groups[0]',
    representative: identity, first_seen: { ...identity, directory: 'before', time: START }, positions: [{ position: 'a.sv:3', count: 2 }] }, plain);
  assert.match(group, /A group is a symptom, not a cause/);
  assert.match(group, /^Representative: BR-01 \/ t_burst · seed 3 · attempt 1$/m);
  assert.match(group, /^- a\.sv:3 \(2\)$/m);
  const fields = Object.fromEntries(runFields(run, plain));
  assert.equal(fields.Result, 'Failure groups: 1 · failures: 2');
  assert.equal(fields['Regression · results.jsonl SHA-256'], HASH);
  assert.equal(fields['Earlier regression'], 'before');
});
