import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Job, Preview, Snapshot } from '../src/execution';
import { runFields } from '../src/format';
import { ServiceError } from '../src/protocol';
import { Change, changeText, Control, Given, givenText, isControl, isGiven, lastValues, optionLines, originOf, quantity, recordedOrigin, seconds, spiceNumber, spiceTime, standing } from '../src/spiceControl';
import { plain } from '../src/text';

test('SPICE-06 times are read as a netlist writes them', () => {
  const good: Array<[string, number]> = [['1.5m', 1.5e-3], ['20us', 20e-6], ['20 µs', 20e-6], ['1e-3', 1e-3], ['.5M', 0.5e-3], ['2MEG', 2e6], ['3n', 3e-9], ['7', 7], ['1.1e2u', 1.1e-4],
    [' +4. s ', 4], ['100f', 1e-13], ['2k', 2000]];
  for (const [text, value] of good) { assert.ok(Object.is(spiceTime(text), value), text); }
  for (const text of ['', 'm', '-1m', '0', '0u', '1x', '1mm', '1,5m', '1e', '1e400', '{tend}', '1m 2m', 'Infinity', '0x10']) { assert.equal(spiceTime(text), undefined, text); }
});

test('SPICE-06 a run says where it stands', () => {
  assert.deepEqual([0, 1.25e-3, 999.9999999e-6, 3.0000000000000074e-3, 12, 4.7e-20, 1234].map((v) => seconds(v)), ['0 s', '1.25 ms', '1 ms', '3 ms', '12 s', '0.047 as', '1234 s']);
  const at = { analysis: 'tran', time: 1.2e-3, stop: 4e-3 };
  const texts = ([{ ...at, state: 'paused' }, { ...at, state: 'pausing', pace: 1e-3 }, { state: 'running', analysis: 'op' }, { state: 'running' }, { state: 'running', analysis: 'tran' },
    { ...at, state: 'ended', reason: 'request' }] as Control[]).map((control) => standing(control, plain));
  assert.deepEqual(texts, ['Paused · at 1.2 ms of 4 ms', 'Pause requested · at 1.2 ms of 4 ms · at most 1 ms in one second', 'Running · .op', 'Running', 'Running', 'Simulation ended · at 1.2 ms of 4 ms']);
});

test('T51 a state of the wrong form is refused', () => {
  const good = { state: 'paused', reason: 'until', analysis: 'tran', plot: 1, points: 3, plots: 2, start: 0, stop: 1, time: 0.5, step: 0.1, pace: 2 };
  assert.ok(isControl(good) && isControl({ state: 'running' }) && isControl({ state: 'ended', reason: 'error' }));
  for (const wrong of [undefined, [], {}, { state: 'tea' }, { ...good, reason: 'end' }, { state: 'ended' }, { ...good, points: 1.5 }, { ...good, plot: -1 }, { ...good, time: '1' }, { ...good, time: null }, { ...good, analysis: 1 }]) {
    assert.ok(!isControl(wrong), JSON.stringify(wrong));
  }
});

const plan = { runId: 'r', kind: 'spice', output: 'runs/r', result: 'runs/r/waves.raw', args: [], timeoutSeconds: 1, seq: 0, state: 'waiting' } as unknown as Preview;
const waves = { 'waves.raw': '0'.repeat(64) };

/** A runner that gives one snapshot after the other. */
function runner(snapshots: Array<Partial<Snapshot>>) {
  const asked: Array<[string, object]> = [];
  let seq = 0;
  return { asked, request: async <T>(method: string, params: object): Promise<T> => {
    asked.push([method, params]);
    return { runId: 'r', seq: ++seq, ...(snapshots.length > 1 ? snapshots.shift() : snapshots[0]) } as T;
  } };
}

test('SPICE-07 the points of a stopped run are kept, if the program takes requests', async () => {
  const ended = { state: 'ended', reason: 'request', analysis: 'tran', time: 1, stop: 2, points: 3, plot: 0 } as const;
  const end = async (last: Partial<Snapshot>) => (await new Job(plan, runner([{ state: 'running' }, { exitCode: 0, ...last }])).run(() => undefined)).state;
  assert.equal(await end({ state: 'cancelled', stopReason: 'requested', control: ended, waves }), 'cancelled');
  assert.equal(await end({ state: 'cancelled', stopReason: 'timeout', control: ended, waves }), 'cancelled');
  assert.equal(await end({ state: 'cancelled', stopReason: 'requested', waves }), 'endUnconfirmed');
  assert.equal(await end({ state: 'cancelled', stopReason: 'requested', controlRefused: true, waves }), 'endUnconfirmed');
  assert.equal(await end({ state: 'finished', controlRefused: true, waves }), 'finished');
  assert.equal(await end({ state: 'finished', controlRefused: true, control: ended }), 'endUnconfirmed');
  assert.equal(await end({ state: 'finished', control: { state: 'ended' } as Control }), 'endUnconfirmed');
  const refused = runner([{ state: 'failedToStart', controlRefused: true }]);
  assert.equal((await new Job(plan, refused).run(() => undefined, true)).controlRefused, true);
  assert.deepEqual(refused.asked, [['runs.start', { runId: 'r', paused: true }]]);
});

test('SPICE-06 a request is followed by the next status at once', async () => {
  const paused = { state: 'running', control: { state: 'paused', reason: 'start', time: 0, points: 1 } } as const;
  const client = runner([paused]);
  const job = new Job(plan, client);
  const seen: string[] = [];
  let began = 0;
  const run = job.run((state, _reason, _progress, control) => {
    seen.push(`${state} ${control?.state}`);
    if (seen.length === 1) {
      setTimeout(() => { began = Date.now(); void job.control('step', { count: 2 }); }, 5);
    } else if (seen.length === 2) {
      assert.ok(Date.now() - began < 200, 'without the rest of a quarter of a second');
      job.cancel();
    }
  });
  setTimeout(() => { client.request = async <T>() => ({ runId: 'r', seq: 99, state: 'cancelled', stopReason: 'requested', exitCode: 0 }) as T; }, 60);
  assert.equal((await run).state, 'cancelled');
  assert.deepEqual(client.asked.slice(0, 3), [['runs.start', { runId: 'r' }], ['runs.control', { runId: 'r', method: 'step', params: { count: 2 } }], ['runs.status', { runId: 'r' }]]);
  const failing = new Job(plan, { request: async () => { throw new ServiceError({ code: 'REFUSED', message: 'until must be later', retryable: false }); } });
  await assert.rejects(failing.control('run', { until: 1 }), ServiceError);
});

test('SPICE-07 the record of a run says how far it came', () => {
  const rows = (opened: object) => Object.fromEntries(runFields({ kind: 'execution', path: 'runs/r', rootName: 'r', opened: { operation: 'spice', netlist: 'a.sp', ...opened } as never }, plain));
  assert.equal(rows({ control: { state: 'ended', reason: 'request', time: 1.2e-3, stop: 4e-3 } })['Simulated time'], '1.2 ms of the requested 4 ms');
  for (const control of [undefined, { state: 'ended', reason: 'end' }, { state: 'ended', reason: 'request', time: 'soon', stop: 1 }]) { assert.equal(rows({ control })['Simulated time'], undefined); }
});

const change = (...values: Change['values']): Change => ({ plot: 0, time: 1e-3, points: 11, restart: false, values });

test('SPICE-08 numbers of a setting are read as a netlist writes them, with the unit or without', () => {
  const good: Array<[string, string, number]> = [['4.7k', 'Ω', 4700], ['4.7 kΩ', 'Ω', 4700], ['2.2megohm', 'Ω', 2.2e6], ['-5', 'V', -5], ['-5V', 'V', -5], ['0', 'V', 0], ['3mV', 'V', 3e-3], ['10uA', 'A', 1e-5],
    ['1A', 'A', 1], ['1aA', 'A', 1e-18], ['1a', 'V', 1e-18], ['1e-3', '', 1e-3], ['1m', '', 1e-3], ['1.5E-4', '', 1.5e-4]];
  for (const [text, unit, value] of good) { assert.ok(Object.is(spiceNumber(text, unit), value), `${text} ${unit}: ${spiceNumber(text, unit)}`); }
  for (const [text, unit] of [['', 'V'], ['5V', 'A'], ['5s', ''], ['-', 'V'], ['1e999', ''], ['nan', ''], ['true', '']]) { assert.equal(spiceNumber(text, unit), undefined, text); }
});

test('SPICE-08 a change says what was before and what is now', () => {
  const values: Change['values'] = [{ setting: 'RELTOL', old: 1e-3, new: 1e-4 }, { setting: 'METHOD', old: 'trap', new: 'gear2' }, { setting: 'ADAPTIVE_STEP', old: false, new: true }, { setting: 'ITL5', old: null, new: 5000 },
    { setting: 'TSTOP', old: 4e-3, new: 8e-3 }, { element: 'X1.R1', old: 4700, new: 1e7 }, { element: 'Vdd', old: 5, new: -3.3 }, { element: 'I1', old: 0, new: 1e-3 }];
  assert.equal(changeText(change(...values), plain),
    'RELTOL 0.001 → 0.0001, METHOD trap → gear2, ADAPTIVE_STEP off → on, ITL5 not set → 5000, TSTOP 4 ms → 8 ms, X1.R1 4.7 kΩ → 10 MΩ, Vdd 5 V → −3.3 V, I1 0 A → 1 mA');
  assert.equal(givenText({ settings: { METHOD: 'be', TMAX: 1e-6 }, elements: { R1: 1000 } }, plain), 'METHOD = be, TMAX = 1 µs, R1 = 1 kΩ');
  assert.deepEqual([quantity(-0.0999999999, 'V'), quantity(2.5e13, 'Ω'), quantity(1e-21, 'A')], ['−100 mV', '25 TΩ', '0.001 aA']);
});

test('SPICE-09 a run can begin again with the last values, and the netlist can get them', () => {
  const start: Given = { settings: { RELTOL: 1e-4 }, elements: { V1: 2 } };
  assert.equal(lastValues(), undefined);
  assert.deepEqual(lastValues(start), start);
  const first = change({ setting: 'METHOD', old: 'auto', new: 'be' }, { element: 'R1', old: 1000, new: 2000 });
  assert.deepEqual(lastValues(undefined, [first]), { settings: { METHOD: 'be' }, elements: { R1: 2000 } });
  const back = change({ element: 'R1', old: 2000, new: 1000 }, { element: 'V1', old: 2, new: 3 });
  assert.deepEqual(lastValues(start, [first, back]), { settings: { RELTOL: 1e-4, METHOD: 'be' }, elements: { V1: 3 } }, 'R1 is as in the netlist again');
  assert.deepEqual(lastValues(start, [change({ element: 'V1', old: 2, new: 3 }), change({ element: 'V1', old: 3, new: 2 })]), start, 'but nobody knows that of V1');
  assert.equal(lastValues(undefined, [first, change({ setting: 'METHOD', old: 'be', new: 'auto' }, { element: 'R1', old: 2000, new: 1000 })]), undefined);
  assert.equal(optionLines({ settings: { METHOD: 'be', ADAPTIVE_STEP: true, TSTOP: 8e-3, RELTOL: 1e-4 }, elements: { R1: 2000, 'X1.V2': -1 } }),
    '.options METHOD=be ADAPTIVE_STEP=1 RELTOL=0.0001\n* .tran: TSTOP=0.008\n* R1=2000\n* X1.V2=-1\n');
  assert.equal(optionLines({ elements: { R1: 2000 } }), '* R1=2000\n');
});

test('SPICE-09 a result with other values says so, also from its record', () => {
  const changes = [change({ element: 'V1', old: 1, new: 2 })];
  assert.deepEqual([originOf({}, plain), originOf({ changes: [] }, plain), originOf({ set: { elements: { V1: 2 } }, changes }, plain)], [[], [], ['other values than in the netlist', 'changed during the run']]);
  const control = { state: 'ended', reason: 'end', changes };
  assert.deepEqual(recordedOrigin({ set: { elements: { V1: 2 } }, control }), { set: { elements: { V1: 2 } }, changes });
  assert.deepEqual([recordedOrigin({}), recordedOrigin({ set: 7, control: { ...control, reason: 'tea' } })], [{ set: undefined, changes: undefined }, { set: undefined, changes: undefined }]);
  const rows = runFields({ kind: 'execution', path: 'runs/r', rootName: 'r', opened: { operation: 'spice', netlist: 'a.sp', set: { elements: { V1: 2 } },
    control: { ...control, changes: [...changes, change({ setting: 'METHOD', old: 'trap', new: 'be' })] } } as never }, plain);
  assert.deepEqual(rows.filter(([name]) => /values|Changed/.test(name)), [['In place of the values of the netlist', 'V1 = 2 V'], ['Changed during the run', '1 ms: V1 1 V → 2 V'],
    ['Changed during the run', '1 ms: METHOD trap → be']]);
});

test('T51 changes and values of the wrong form are refused', () => {
  const good = change({ setting: 'ITL5', old: null, new: 7 }, { element: 'V1', old: 1, new: 2 });
  assert.ok(isControl({ state: 'running', changes: [], refused: 'no' }) && isControl({ state: 'paused', changes: [good, { ...good, plot: undefined }] }));
  const [value] = good.values;
  for (const wrong of [{}, { ...good, time: '1' }, { ...good, points: -1 }, { ...good, plot: 0.5 }, { ...good, restart: 1 }, { ...good, values: [] }, { ...good, values: [{ ...value, new: {} }] },
    { ...good, values: [{ old: 1, new: 2 }] }, { ...good, values: [{ ...value, element: 'V1' }] }, { ...good, values: [{ element: 'V1', old: 1, new: '2' }] }]) {
    assert.ok(!isControl({ state: 'paused', changes: [wrong] }), JSON.stringify(wrong));
  }
  assert.ok(!isControl({ state: 'paused', changes: {} }) && !isControl({ state: 'paused', refused: 1 }));
  assert.ok(isGiven({}) && isGiven({ settings: { METHOD: 'be', X: true, Y: 1 }, elements: { V1: 1 } }));
  for (const wrong of [undefined, [], { settings: [] }, { settings: { X: null } }, { elements: { V1: '1' } }, { elements: { V1: NaN } }]) { assert.ok(!isGiven(wrong), JSON.stringify(wrong)); }
});
