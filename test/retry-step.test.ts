import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Job, Preview } from '../src/execution';
import { isControl, standing } from '../src/spiceControl';
import { changeSettings } from '../src/spiceSettings';
import { plain } from '../src/text';

const failure = { failureId: 'f1', dt: 1e-15, nodes: ['x1.a'], canRetry: false, inputs: { 'test.sp': 'a'.repeat(64) } };
const pause = { state: 'paused', reason: 'nonconvergence', analysis: 'tran', time: 1e-9, plot: 0, points: 0, failure } as const;

test('T50 and T51 a live failure is valid before recording starts and only in a paused transient', () => {
  assert.ok(isControl(pause));
  assert.match(standing(pause, plain), /1 fs.*x1\.a/);
  assert.ok(isControl({ ...pause, failure: { ...failure, nodes: [], inputs: undefined } }));
  for (const wrong of [{ reason: 'step' }, { state: 'running' }, { analysis: 'op' }, { time: -1 }, { failure: undefined }]) {
    assert.ok(!isControl({ ...pause, ...wrong }));
  }
  for (const wrong of [{ dt: 0 }, { dt: NaN }, { failureId: '' }, { nodes: ['0'] }, { nodes: ['x', 'X'] }, { inputs: { a: '?' } },
    { canRetry: 1 }, { nodes: ['x', 'y', 'z', 'a'] }, { nodes: ['bad name'] }]) {
    assert.ok(!isControl({ ...pause, failure: { ...failure, ...wrong } }));
  }
});

test('T50 only an advertising service receives a retryStep request', async () => {
  const plan = { runId: 'r', kind: 'spice', output: 'runs/r', result: 'runs/r/waves.raw', args: [], timeoutSeconds: 1 } as unknown as Preview;
  for (const available of [false, true]) {
    const sent: object[] = [];
    const job = new Job(plan, { features: available ? ['spice.retryStep/1'] : [],
      request: async <T>(method: string, params: object) => {
        if (method === 'runs.start') { sent.push(params); }
        return { runId: 'r', state: 'finished', seq: 1, exitCode: 0 } as T;
      } });
    await job.run(() => undefined, true);
    assert.deepEqual(sent, [{ runId: 'r', paused: true, ...(available ? { retryStep: true } : {}) }]);
  }
});

test('T50 the picker offers only settings from the failed step, without element edits', async () => {
  const selected: object[] = [];
  let first = true;
  await changeSettings({
    showInputBox: async () => '50',
    showQuickPick: async (items) => {
      if (first) {
        assert.deepEqual(items.map((item) => item.label), ['ITL4']);
        first = false;
      }
      return items[0];
    },
  }, plain, async () => ({ types: { ITL4: { type: 'integer' } }, settings: { ITL4: 1 }, elements: {} }),
  async (group) => { selected.push(group); }, assert.fail, true);
  assert.deepEqual(selected, [{ settings: { ITL4: 50 } }]);
});
