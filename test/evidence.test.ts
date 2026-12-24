import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { attemptEvidence, simulatorError } from '../src/evidence';
import { detailDocument, issueLines, runFields } from '../src/format';
import { plain } from '../src/text';

const opened = { finished: true, interrupted: false, cleanup_error: false, total: 1, planDigest: '0'.repeat(64) };
const run = { kind: 'regression', rootName: 'root', path: 'regression', opened };
const row = { kind: 'test', item: 'PERF-001', test: 'copy', seed: '2', attempt: '1', status: 'fail', class: 'fail',
  reason: 'measurement limits', origin: 'results.jsonl:2', command: ['runner', '--seed=2'] };
const value = (name: string, status: string, extra: object = {}) =>
  ({ name, unit: 'cycles', value: '7', status, detail: '', ...extra });
const check = (name: string, verdict: string, extra: object = {}) => ({ name, verdict, detail: '', kind: 'assert', mode: 'bmc',
  status: 'proven', depth: null, engine: null, seconds: null, trace: null, replay: null, ...extra });

test('IO-06: every measurement shows its limits, and only a failed one is marked', () => {
  const observations = [value('beats', 'observed'),
    value('latency', 'fail', { value: '131', rule: { unit: 'cycles', max: '100' }, detail: 'latency: 131 cycles is outside its limits' }),
    value('period', 'pass', { unit: 'ns', value: '10.02', rule: { unit: 'ns', target: '10', tolerance: '0.05' } }),
    value('range', 'pass', { rule: { unit: 'cycles', min: '1', max: '9' } }),
    value('stalls', 'error', { unit: null, value: null, rule: { unit: 'cycles', max: '4' }, detail: 'stalls: no value was recorded' })];
  const text = detailDocument(run, { ...row, measurements: { manifest: 'm.json', error: '', observations } }, plain).split('\n');
  const line = (name: string) => text.filter((l) => l.includes(` ${name} `) && l.includes('|'));
  assert.deepEqual([...line('beats'), ...line('latency'), ...line('period'), ...line('range'), ...line('stalls')], [
    '  observed | beats   |     7 | cycles | -',
    '! fail     | latency |   131 | cycles | max 100',
    '  pass     | period  | 10.02 | ns     | target 10 ± 0.05',
    '  pass     | range   |     7 | cycles | min 1, max 9',
    '! error    | stalls  |     - | -      | max 4 cycles',
  ]);
  assert.ok(text.includes('! latency: 131 cycles is outside its limits'));
  assert.ok(text.includes('! stalls: no value was recorded'));
});

test('IO-06: a bounded check shows its depth and is not called a proof', () => {
  const observations = [
    check('grant/onehot', 'pass', { status: 'bounded', depth: '24', seconds: '3.5', engine: 'smtbmc z3',
      rule: { expect: ['proven', 'bounded'], min_depth: '20' } }),
    check('grant/fair', 'fail', { status: 'violated', depth: '3', trace: 'traces/fair.vcd', detail: 'grant/fair: violated, expected proven',
      rule: { expect: ['proven'] }, replay: ['python3', 'replay.py', '--token', 'do-not-copy', 'a b'] }),
    check('gone', 'error', { kind: null, mode: null, status: null, rule: { expect: ['proven'] }, detail: 'gone: the manifest has no such check' })];
  const formal = { manifest: 'formal.json', error: '', tools: [{ name: 'sby', version: '0.50' }, { name: 'z3', version: '' }], observations };
  const text = attemptEvidence({ formal }, plain).join('\n');
  assert.match(text, /^ {2}pass +\| grant\/onehot \| assert \| bmc +\| bounded +\| +24 \| proven \/ bounded, min_depth 20 \| smtbmc z3 \| +3\.5 \| -$/m);
  assert.match(text, /^! fail +\| grant\/fair .* \| traces\/fair\.vcd$/m);
  assert.match(text, /^! error +\| gone +\| - /m);
  assert.match(text, /tools = sby 0\.50, z3$/m);
  assert.match(text, /beyond its depth\. It is no proof\./);
  assert.match(text, /- grant\/fair: python3 replay\.py --token '\*\*\*' 'a b'/);
  assert.doesNotMatch(text, /do-not-copy/);
  const proven = attemptEvidence({ formal: { ...formal, observations: [check('a', 'pass')] } }, plain).join('\n');
  assert.doesNotMatch(proven, /no proof|replay/);
});

test('IO-06: an attempt shows what it ran on, or why that is unknown', () => {
  const lines = attemptEvidence({
    start: '2026-12-24T05:55:43Z', end: '2026-12-24T05:57:45Z', simulator: 'kirimasim', simulator_version: '0.7.1',
    design_fingerprint: 'a'.repeat(64), waveform: 'runs/t/1/attempt-2/wave.vcd',
    params: { BEATS: '64', api_token: 'do-not-copy' }, inputs: { limits: { path: 'limits.txt', sha256: 'b'.repeat(64) } },
  }, plain);
  assert.deepEqual(lines, [
    'start = 2026-12-24T05:55:43Z    end = 2026-12-24T05:57:45Z    (122 s)',
    'simulator = kirimasim 0.7.1',
    `design_fingerprint = ${'a'.repeat(64)}`,
    'waveform = runs/t/1/attempt-2/wave.vcd',
    'params.BEATS = 64',
    'params.api_token = ***',
    `inputs.limits = limits.txt    SHA-256 ${'b'.repeat(64)}`,
  ]);
  assert.deepEqual(attemptEvidence({ experiment_error: 'experiment.json: missing file' }, plain),
    ['experiment_error = experiment.json: missing file']);
  assert.deepEqual(attemptEvidence({ start: 'soon', end: 'later' }, plain), ['start = soon    end = later']);
  assert.deepEqual(attemptEvidence({ start: '2026-12-24T05:55:43Z' }, plain), ['start = 2026-12-24T05:55:43Z    end = -']);
});

test('IO-06: a manifest error, an omitted field and the rest of a long list are named', () => {
  const measurements = { manifest: 'm.json', error: 'm.json: missing file', observations: [], omitted: 3 };
  const text = detailDocument(run, { ...row, measurements, issues: [{ code: 'FIELD_OMITTED', field: 'formal', line: 2, message: 'raw' }] }, plain);
  assert.match(text, /^error = m\.json: missing file$/m);
  assert.match(text, /^3 more entries are not shown\. Those that failed take precedence\. See results\.jsonl\.$/m);
  assert.match(text, /^- FIELD_OMITTED: Cannot show formal from line 2 of results\.jsonl\. It is malformed or too large\.$/m);
  assert.deepEqual(issueLines([{ code: 'FIELD_OMITTED', field: 'end', line: 4, message: 'raw' }], plain), ['- FIELD_OMITTED: raw']);
});

test('IO-06: an attempt without these fields has the same details as before', () => {
  assert.deepEqual(attemptEvidence(row, plain), []);
});

test('IO-06: the error of the simulator reads as one line, however little it holds', () => {
  const error = { kind: 'error', message: 'Assertion\nfailed', file: 'rtl/fifo.sv', line: '5', scope: 'tb.dut', time: { text: '395 ns' } };
  assert.equal(simulatorError(error), 'tb.dut: Assertion failed (rtl/fifo.sv:5, 395 ns)');
  assert.equal(simulatorError({ message: 'x', file: 'a.sv' }), 'x (a.sv)');
  assert.equal(simulatorError({ message: 'x' }), 'x');
  const text = detailDocument(run, { ...row, first_error: 'FAIL', simulator_error: error }, plain);
  assert.match(text, /^first_error = FAIL\nsimulator_error = tb\.dut: Assertion failed \(rtl\/fifo\.sv:5, 395 ns\)$/m);
});

test('IO-06: a result opened from an attempt carries the verdict of its regression', () => {
  const attempt = { label: 't_fifo · seed 2 · attempt 1', status: 'fail', reason: 'exit code 1', origin: 'results.jsonl:2 in nightly' };
  const result = { kind: 'simulation', rootName: 'root', path: 'result.json', opened: { warnings: [] } };
  const fields = runFields({ ...result, attempt }, plain);
  const value = (name: string) => fields.find(([label]) => label === name)?.[1];
  assert.equal(value('Regression attempt'), 't_fifo · seed 2 · attempt 1 · fail (exit code 1)');
  assert.equal(value('Origin of the attempt'), 'results.jsonl:2 in nightly · The regression records no hash of this result.');
  assert.ok(!runFields(result, plain).some(([label]) => label === 'Regression attempt'));
});
