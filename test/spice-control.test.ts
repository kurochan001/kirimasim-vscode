import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Job, Preview, Snapshot } from '../src/execution';
import { runFields } from '../src/format';
import { ServiceError } from '../src/protocol';
import { Control, isControl, seconds, spiceTime, standing } from '../src/spiceControl';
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
