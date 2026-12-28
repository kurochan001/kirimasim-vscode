import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { ServiceClient } from '../src/client';
import { Edit, endedWithResult, inputPaths, Job, Preview, regresses, review, Snapshot, subject } from '../src/execution';
import { OpenResult, ServiceError } from '../src/protocol';

const plan: Preview = {
  runId: 'job1', seq: 0, state: 'waiting', kind: 'inspect', top: 'design', executable: '/bin/example',
  cwd: '/root', sources: { 'a.v': 'abc' }, args: [], output: 'runs/job1', result: 'runs/job1/design.json', timeoutSeconds: 5,
};

test('T38 include the plan and measurements in review and never save raw results', async () => {
  const scan: Preview = { ...plan, kind: 'scan', inputs: {
    plan: { path: 'p.json', sha256: 'p' }, result: { path: 'r.json', sha256: 'r' },
    coverage: { path: 'c.json', sha256: 'c' },
  } };
  assert.deepEqual(inputPaths(scan), ['a.v', 'p.json', 'r.json', 'c.json']);
  assert.deepEqual(inputPaths({ ...scan, simulationRecords: { 'request.json': 'a', 'completion.json': 'b' } }),
    ['a.v', 'p.json', 'r.json', 'c.json', 'request.json', 'completion.json']);
  const source = {}, result = {};
  const dirty = () => [{ name: 'a.v', document: source, version: 1, save: async () => assert.fail('unexpected save') },
    { name: 'r.json', document: result, version: 1 }];
  assert.equal(await review(async () => scan, dirty, async () => 'save', () => true), undefined);
  assert.equal((await review(async () => scan, dirty, async () => 'disk', () => true))?.plan, scan);
});

test('T37 no save on dismiss or run from disk, and consent expires with new edits or a lost root', async () => {
  let saves = 0;
  let current = true;
  const edits = [{ name: 'a.v', document: {}, version: 1, save: async () => { saves++; return true; } }];
  const choose = (choice: 'disk' | undefined) => review(async () => plan, () => edits.map((e) => ({ ...e })),
    async () => choice, () => current);
  assert.equal(await choose(undefined), undefined);
  const checked = await choose('disk');
  assert.ok(checked && checked.stillCurrent());
  edits[0].version++;
  assert.ok(!checked.stillCurrent());
  const again = await choose('disk');
  current = false;
  assert.ok(!again?.stillCurrent());
  assert.equal(saves, 0);
});

test('T37 save only the reviewed version and confirm a new preview after saving', async () => {
  let previews = 0;
  const saved: string[] = [];
  const dirty: Edit[] = [
    { name: 'a.v', document: {}, version: 1, save: async () => {
      saved.push('a.v');
      dirty.shift();
      dirty[0] = { ...dirty[0], version: dirty[0].version + 1 };
      return true;
    } },
    { name: 'b.v', document: {}, version: 1, save: async () => { saved.push('b.v'); return false; } },
  ];
  const preview = async () => ({ ...plan, runId: 'review-' + ++previews });
  const edits = () => dirty.map((file) => ({ ...file }));
  const consent = await review(preview, edits, async (_, targets) => {
    if (previews === 1) {
      dirty[0] = { ...dirty[0], version: dirty[0].version + 1 }; // edit while the modal is open
      return 'save';
    }
    assert.equal(targets[0].version, 2);
    return previews === 2 ? 'save' : 'disk';
  }, () => true);
  assert.equal(consent?.plan.runId, 'review-3');
  assert.deepEqual(saved, ['a.v']);
  assert.equal(await review(preview, edits, async () => 'save', () => true), undefined);
  assert.deepEqual(saved, ['a.v', 'b.v']);
});

test('T37 reopening a dirty document at the same version invalidates both choices and a pending start', async () => {
  for (const choice of ['disk', 'save'] as const) {
    let document = {};
    const edits = () => [{ name: 'a.v', document, version: 2, save: async () => assert.fail('unreviewed save') }];
    let prompts = 0;
    const checked = await review(async () => plan, edits, async () => {
      if (++prompts === 1) {
        document = {};
        return choice;
      }
      return undefined;
    }, () => true);
    assert.equal(checked, undefined);
    assert.equal(prompts, 2);
    const accepted = await review(async () => plan, edits, async () => 'disk', () => true);
    assert.ok(accepted && accepted.stillCurrent());
    document = {};
    assert.equal(accepted.stillCurrent(), false);
  }
});

test('T37 saving one file cannot authorize a replacement of the next file', async () => {
  let prompts = 0;
  let saves = 0;
  const dirty: Edit[] = [
    { name: 'a.v', document: {}, version: 2, save: async () => {
      saves++;
      dirty.shift();
      dirty[0] = { ...dirty[0], document: {} };
      return true;
    } },
    { name: 'b.v', document: {}, version: 2, save: async () => assert.fail('unreviewed second file') },
  ];
  const checked = await review(async () => plan, () => [...dirty],
    async () => ++prompts === 1 ? 'save' : undefined, () => true);
  assert.equal(checked, undefined);
  assert.equal(saves, 1);
  assert.equal(prompts, 2);
});

test('T37 edits through a hard link forbid saving and a changed link invalidates disk approval', async () => {
  const document = {};
  let linkedAs: string | undefined = 'other.v';
  const edits = () => [{ name: 'a.v', document, version: 1, linkedAs,
    save: async () => assert.fail('saving one hard link can replace only that name') }];
  assert.equal(await review(async () => plan, edits, async () => 'save', () => true), undefined);
  const checked = await review(async () => plan, edits, async () => 'disk', () => true);
  assert.ok(checked && checked.stillCurrent());
  linkedAs = undefined;
  assert.equal(checked.stillCurrent(), false);
});

test('T37 two unsaved buffers for one input may only run from disk', async () => {
  const dirty = [{}, {}].map((document) => ({
    name: 'a.v', document, version: 2, save: async () => assert.fail('conflicting edits saved'),
  }));
  assert.equal(await review(async () => plan, () => dirty, async () => 'save', () => true), undefined);
  const accepted = await review(async () => plan, () => dirty, async () => 'disk', () => true);
  assert.ok(accepted?.stillCurrent());
});

function simulate(...responses: Array<Partial<Snapshot> | Error | null>) {
  return simulateFor(plan, ...responses);
}

function simulateFor(preview: Preview, ...responses: Array<Partial<Snapshot> | Error | null>) {
  const calls: string[] = [];
  const job = new Job(preview, {
    async request<T>(method: string, params: unknown) {
      calls.push(method);
      assert.deepEqual(params, { runId: plan.runId });
      const reply = responses.shift();
      if (reply === null) {
        return null as T;
      }
      assert.ok(reply);
      if (reply instanceof Error) {
        throw reply;
      }
      return { runId: plan.runId, seq: calls.length, ...reply } as T;
    },
  });
  return { job, calls };
}

test('T13 a changed or truncated inspection cannot supply a design', async () => {
  const changed = { state: 'finished', exitCode: 0, designChanged: true } as const;
  const truncated: Partial<Snapshot> = { state: 'finished', exitCode: 0, truncated: ['design.json'] };
  assert.equal((await simulate(changed).job.run(() => undefined)).designChanged, true);
  assert.equal((await simulate(truncated).job.run(() => undefined)).state, 'finished');
  for (const invalid of [{ ...changed, result: plan.result }, { ...changed, resultSha256: 'a'.repeat(64) },
    { ...changed, sourcesVerified: true }, { ...changed, version: '1' }, { ...changed, ...truncated },
    { ...truncated, result: plan.result }, { ...truncated, sourcesVerified: true }]) {
    assert.equal((await simulate(invalid).job.run(() => undefined)).state, 'endUnconfirmed');
  }
});

test('V2 a waveform digest belongs only to a finished simulation with a planned waveform', async () => {
  const result = plan.output + '/result.json';
  const status: Snapshot = { state: 'finished', seq: 1, runId: plan.runId, exitCode: 0,
    result, resultSha256: '1'.repeat(64), waveformSha256: '2'.repeat(64) };
  const simulateWave = (args: string[], s: Snapshot) => new Job({
    ...plan, kind: 'simulation', args, result,
  }, { async request<T>() { return s as T; } }).run(() => undefined);
  const args = ['--wave=' + plan.output + '/waves.fst'];
  assert.equal((await simulateWave(args, status)).state, 'finished');
  assert.equal((await simulateWave(args, { ...status, waveformSha256: null })).state, 'finished');
  assert.equal((await simulateWave(args, { ...status, waveformSha256: 'bad' })).state, 'endUnconfirmed');
  assert.equal((await simulateWave([], status)).state, 'endUnconfirmed');
  assert.equal((await simulateWave(['--wave=other.fst'], status)).state, 'endUnconfirmed');
});

test('T12 only a run that never launched can report an output conflict', async () => {
  const conflict = { state: 'failedToStart', outputConflict: true } as const;
  const { job } = simulate(conflict);
  assert.equal((await job.run(() => undefined)).outputConflict, true);
  for (const update of [{ exitCode: 0 }, { result: 'result.json' }, { cancelledBeforeLaunch: true }]) {
    const invalid = simulate({ ...conflict, ...update });
    assert.equal((await invalid.job.run(() => undefined)).state, 'endUnconfirmed');
  }
  const launched = simulate({ state: 'running' }, conflict);
  assert.equal((await launched.job.run(() => launched.job.cancel())).state, 'endUnconfirmed');
});

test('T37 a change before launch cannot accompany a process or an output conflict', async () => {
  const changed = { state: 'failedToStart', inputsChanged: true } as const;
  assert.equal((await simulate(changed).job.run(() => undefined)).inputsChanged, true);
  for (const invalid of [{ ...changed, outputConflict: true }, { ...changed, exitCode: 0 },
    { ...changed, state: 'finished', exitCode: 0 },
    { ...changed, state: 'cancelled', cancelledBeforeLaunch: true, stopReason: 'requested', exitCode: null }] as const) {
    assert.equal((await simulate(invalid).job.run(() => undefined)).state, 'endUnconfirmed');
  }
});

test('T12 and T37 a failed or cancelled launch cannot claim tool output', async () => {
  for (const base of [{ state: 'failedToStart' }, { state: 'failedToStart', outputConflict: true },
    { state: 'failedToStart', inputsChanged: true },
    { state: 'cancelled', cancelledBeforeLaunch: true, stopReason: 'requested', exitCode: null }] as const) {
    assert.equal((await simulate(base).job.run(() => undefined)).state, base.state);
    for (const claims of [{ version: '1' }, { sourcesVerified: true }, { exitMismatch: true }, { inputMismatch: true },
      { resultSha256: 'a'.repeat(64) }, { truncated: ['stderr.log'] }, { logSha256: { 'stderr.log': 'c'.repeat(64) } }]) {
      const { job } = simulate({ ...base, ...claims });
      assert.equal((await job.run(() => undefined)).state, 'endUnconfirmed');
    }
  }
  const { job } = simulate({ state: 'running' }, { state: 'failedToStart' });
  assert.equal((await job.run(() => job.cancel())).state, 'endUnconfirmed');
});

test('T37 a stopped preview cannot launch and cancellation wakes the waiting job once', async () => {
  const stopped = { state: 'cancelled', cancelledBeforeLaunch: true, stopReason: 'requested', exitCode: null } as const;
  const preview = simulate(stopped);
  preview.job.cancel();
  assert.equal((await preview.job.run(() => undefined)).cancelledBeforeLaunch, true);
  assert.deepEqual(preview.calls, ['runs.cancel']);
  const unexpected = simulate({ state: 'finished', exitCode: 0, result: plan.result, resultSha256: 'a'.repeat(64) });
  unexpected.job.cancel();
  assert.equal((await unexpected.job.run(() => undefined)).state, 'endUnconfirmed');
  assert.deepEqual(unexpected.calls, ['runs.cancel']);
  const { job, calls } = simulate({ state: 'waiting' }, { state: 'stopping' }, stopped);
  const end = await job.run((state) => {
    if (state === 'waiting') {
      queueMicrotask(() => { job.cancel(); job.cancel(); });
    }
  });
  assert.equal(end.state, 'cancelled');
  assert.equal(end.exitCode, null);
  assert.deepEqual(calls, ['runs.start', 'runs.cancel', 'runs.status']);
});

test('T37 a running tool needs an exit code to confirm cancellation', async () => {
  const stopped = { state: 'cancelled', stopReason: 'requested', exitCode: null } as const;
  for (const last of [stopped, { ...stopped, cancelledBeforeLaunch: true }]) {
    const { job } = simulate({ state: 'running' }, last);
    assert.equal((await job.run(() => job.cancel())).state, 'endUnconfirmed');
  }
  const { job } = simulate({ state: 'running' }, { ...stopped, exitCode: 0 });
  assert.equal((await job.run(() => job.cancel())).state, 'cancelled');
});

test('T37 stopping is provisional, a natural finish can win and no request is repeated', async () => {
  const { job, calls } = simulate({ state: 'running' }, { state: 'stopping' }, { state: 'finished', exitCode: 1 });
  const states: string[] = [];
  const end = await job.run((state) => {
    states.push(state);
    job.cancel();
    job.cancel();
  });
  assert.deepEqual(states, ['running', 'stopping', 'finished']);
  assert.deepEqual(calls, ['runs.start', 'runs.cancel', 'runs.status']);
  assert.equal(end.exitCode, 1);
});

test('T37 a timeout starts polling for the end even if the user also cancels', async () => {
  const pending = { state: 'stopping', stopReason: 'timeout' } as const;
  const { job, calls } = simulate(pending, { ...pending, seq: 1 },
    { state: 'cancelled', stopReason: 'timeout', exitCode: -9 });
  const progress: string[] = [];
  const end = await job.run((state, reason) => {
    progress.push(state + ' ' + reason);
    job.cancel();
  });
  assert.deepEqual(progress, ['stopping timeout', 'cancelled timeout']);
  assert.deepEqual(calls, ['runs.start', 'runs.status', 'runs.status']);
  assert.equal(end.exitCode, -9);
  assert.equal(end.stopReason, 'timeout');
});

test('T37 a stop reason cannot change but a natural exit can still win', async () => {
  const pending = { state: 'stopping', stopReason: 'timeout' } as const;
  for (const reply of [{ state: 'stopping', stopReason: 'requested' },
    { state: 'cancelled', stopReason: 'requested', exitCode: -15 },
    { state: 'finished', stopReason: 'timeout', exitCode: 2 }] as const) {
    const { job, calls } = simulate(pending, reply);
    assert.equal((await job.run(() => undefined)).state, 'endUnconfirmed');
    assert.deepEqual(calls, ['runs.start', 'runs.status']);
  }
  const { job } = simulate(pending, { state: 'finished', stopReason: null, exitCode: 2 });
  assert.equal((await job.run(() => undefined)).state, 'finished');
});

test('T12 and T37 only a consistent completion can supply the previewed result', async () => {
  const file = { result: plan.result, resultSha256: '1'.repeat(64) };
  const complete = { ...file, state: 'finished', exitCode: 0 } as const;
  for (const invalid of [null, { state: 'unknown' as Snapshot['state'] }, { ...complete, exitCode: undefined },
    { ...complete, exitCode: null }, { ...complete, exitCode: 1.5 }, { ...complete, exitCode: 2 ** 31 },
    { ...complete, result: 'different.json' }, { ...complete, resultSha256: 'bad' },
    { ...complete, result: undefined }, { ...complete, resultSha256: undefined }, { ...complete, inputMismatch: true },
    { ...complete, state: 'cancelled', stopReason: 'requested' }, { ...complete, state: 'endUnconfirmed' },
    { state: 'cancelled', stopReason: 'timeout', exitCode: -(2 ** 31) - 1 }, { state: 'running', exitCode: 0 },
    { state: 'stopping', exitCode: -15 }, { state: 'waiting', ...file }] as const) {
    const { job, calls } = simulate(invalid, complete);
    const progress: string[] = [];
    const end = await job.run((state) => progress.push(state));
    assert.deepEqual(end, { runId: plan.runId, seq: 0, state: 'endUnconfirmed' });
    assert.deepEqual(progress, []);
    assert.deepEqual(calls, ['runs.start']);
  }
  const natural = await simulate({ state: 'stopping', stopReason: 'requested' },
    { ...complete, exitCode: 2, exitMismatch: true }).job.run(() => undefined);
  assert.equal(natural.state, 'finished');
  assert.equal(natural.exitCode, 2);
  assert.equal(natural.resultSha256, file.resultSha256);
  const unconfirmed = await simulate({ state: 'endUnconfirmed', exitCode: 0 }).job.run(() => undefined);
  assert.equal(unconfirmed.state, 'endUnconfirmed');
  assert.equal(unconfirmed.exitCode, 0);
});

test('RUN-03 only a stopped rerun keeps a result, and only a rerun names a file of attempts', async () => {
  const rerun: Preview = { ...plan, kind: 'rerun', top: undefined, sources: undefined, test: 'order', seeds: ['7'],
    result: 'runs/job1/regression/regression.json', inputs: { regression: { path: 'n/regression.json', sha256: 'a' },
      results: { path: 'n/results.jsonl', sha256: 'b' }, plan: { path: 'n/plan.json', sha256: 'c' } } };
  assert.equal(subject(rerun), 'order');
  assert.deepEqual(inputPaths(rerun), ['n/regression.json', 'n/results.jsonl', 'n/plan.json']);
  const file = { result: rerun.result, resultSha256: '1'.repeat(64) };
  const stopped = { ...file, state: 'cancelled', stopReason: 'requested', exitCode: 130, attemptsSha256: '2'.repeat(64) } as const;
  const complete = { ...file, state: 'finished', exitCode: 1 } as const;
  for (const [preview, end, state] of [[rerun, stopped, 'cancelled'], [rerun, complete, 'finished'],
    [rerun, { ...stopped, attemptsSha256: 'x' }, 'endUnconfirmed'], [rerun, { ...stopped, inputMismatch: true }, 'endUnconfirmed'],
    [rerun, { ...complete, state: 'endUnconfirmed' }, 'endUnconfirmed'],
    [rerun, { ...stopped, jobsMayRemain: true }, 'cancelled'], [rerun, { ...stopped, jobsMayRemain: 1 as never }, 'endUnconfirmed'],
    [{ ...rerun, kind: 'scan' }, { ...complete, jobsMayRemain: true }, 'endUnconfirmed'],
    [rerun, { state: 'finished', exitCode: 1, jobsMayRemain: true }, 'endUnconfirmed'],
    // dv.py of a UVM project writes its summary last, so its jobs can remain without a result.
    [{ ...rerun, kind: 'uvmRegression' }, { state: 'cancelled', stopReason: 'requested', exitCode: -15, jobsMayRemain: true }, 'cancelled'],
    [{ ...rerun, kind: 'uvmRegression' }, { state: 'finished', exitCode: -9, jobsMayRemain: true }, 'finished'],
    [{ ...rerun, kind: 'uvmRegression' }, { state: 'endUnconfirmed', exitCode: -9, jobsMayRemain: true }, 'endUnconfirmed'],
    [{ ...rerun, kind: 'simulation' }, stopped, 'endUnconfirmed'],
    [{ ...rerun, kind: 'scan' }, { ...complete, attemptsSha256: '2'.repeat(64) }, 'endUnconfirmed']] as const) {
    const final = await simulateFor(preview, { state: 'running' }, end).job.run(() => undefined);
    assert.equal(final.state, state, JSON.stringify(end));
    assert.equal(endedWithResult(preview, final), state !== 'endUnconfirmed');
  }
});

test('RUN-01–03 a regression names its plan, keeps a result after a stop and counts only while it runs', async () => {
  const regression: Preview = { ...plan, kind: 'regression', top: undefined, plan: 'dv/plan.toml', sources: { 'dv/plan.toml': 'abc' },
    tests: [], runs: 4, result: 'runs/job1/regression/regression.json' };
  assert.equal(subject(regression), 'dv/plan.toml');
  assert.deepEqual(inputPaths(regression), ['dv/plan.toml']);
  assert.deepEqual([regression, { ...plan, kind: 'rerun' } as Preview, plan].map(regresses), [true, true, false]);
  const end = { state: 'cancelled', stopReason: 'requested', exitCode: 130, result: regression.result, resultSha256: '1'.repeat(64),
    attemptsSha256: '2'.repeat(64) } as const;
  const seen: unknown[] = [];
  const { job } = simulateFor(regression, { state: 'running' }, { state: 'running', progress: { ended: 2, failed: 1 } }, end);
  const final = await job.run((state, _, progress) => seen.push([state, progress]));
  assert.equal(final.state, 'cancelled');
  assert.ok(endedWithResult(regression, final));
  assert.deepEqual(seen, [['running', undefined], ['running', { ended: 2, failed: 1 }], ['cancelled', undefined]]);
  for (const [preview, change] of [[regression, { state: 'running', progress: { ended: 1, failed: 2 } }], [regression, { state: 'running', progress: null }],
    [regression, { state: 'running', progress: { ended: 1.5, failed: 0 } }], [regression, { ...end, progress: { ended: 1, failed: 0 } }],
    [{ ...regression, kind: 'scan' }, { state: 'running', progress: { ended: 1, failed: 0 } }]] as Array<[Preview, object]>) {
    assert.equal((await simulateFor(preview, { state: 'running' }, change).job.run(() => undefined)).state, 'endUnconfirmed', JSON.stringify(change));
  }
});

test('U8 the regression of a UVM project is named by its item table and has a result only from its summary', async () => {
  const project: Preview = { ...plan, kind: 'uvmRegression', top: undefined, table: 'vplan/dma_items.toml', tags: ['smoke'],
    sources: { 'vplan/dma_items.xlsx': 'a', 'vplan/dma_items.toml': 'b', 'scripts/dv.py': 'c' }, result: 'runs/job1/regression/summary.json' };
  assert.equal(subject(project), 'vplan/dma_items.toml');
  assert.deepEqual(inputPaths(project), ['vplan/dma_items.xlsx', 'vplan/dma_items.toml', 'scripts/dv.py']);
  assert.ok(regresses(project));
  const end = { state: 'finished', exitCode: 1, result: project.result, resultSha256: '1'.repeat(64), attemptsSha256: '2'.repeat(64) } as const;
  for (const [change, state] of [[{}, 'finished'], [{ result: 'runs/job1/regression/sim/regression.json' }, 'endUnconfirmed'],
    [{ state: 'cancelled', stopReason: 'requested', exitCode: -15, result: undefined, resultSha256: undefined, attemptsSha256: undefined }, 'cancelled'],
    [{ result: undefined, resultSha256: undefined }, 'endUnconfirmed']] as Array<[object, string]>) {
    const final = await simulateFor(project, { state: 'running', progress: { ended: 1, failed: 0 } }, { ...end, ...change }).job.run(() => undefined);
    assert.equal(final.state, state, JSON.stringify(change));
  }
});

test('SPICE-05 a run of kirimaspice names its waveforms and the files that it read', async () => {
  const hash = '1'.repeat(64);
  const spice: Preview = { ...plan, kind: 'spice', top: undefined, netlist: 'deck/top.sp', sources: { 'deck/top.sp': 'abc' }, result: 'runs/job1/waves.raw' };
  assert.equal(subject(spice), 'deck/top.sp');
  assert.deepEqual(inputPaths(spice), ['deck/top.sp']);
  const end = { state: 'finished', exitCode: 1, version: '0.0.4', sourcesVerified: true, waves: { 'waves.raw': hash, 'waves_ac_r_1000.csv': hash }, inputFiles: { 'deck/top.sp': hash, '/lib/x.inc': hash } } as const;
  for (const [change, state, preview] of [[{}, 'finished'], [{ waves: {} }, 'finished'], [{ waves: undefined, inputFiles: undefined }, 'finished'],
    [{ waves: { '../waves.raw': hash } }, 'endUnconfirmed'], [{ waves: { 'waves.raw': 'x' } }, 'endUnconfirmed'], [{ waves: null }, 'endUnconfirmed'], [{ inputFiles: { 'deck/top.sp': 1 } }, 'endUnconfirmed'],
    [{ result: spice.result, resultSha256: hash }, 'endUnconfirmed'], [{ state: 'cancelled', stopReason: 'requested' }, 'endUnconfirmed'], [{}, 'endUnconfirmed', { ...spice, kind: 'scan' }]] as Array<[object, string, Preview?]>) {
    const final = await simulateFor(preview ?? spice, { state: 'running' }, { ...end, ...change }).job.run(() => undefined);
    assert.equal(final.state, state, JSON.stringify(change));
  }
});

test('T37 a late status cannot put a stopped job back into an earlier phase', async () => {
  const pending = { state: 'stopping', stopReason: 'timeout' } as const;
  for (const [first, late] of [[{ state: 'running' }, { state: 'waiting' }],
    [pending, { state: 'running' }], [pending, { state: 'waiting' }],
    [pending, { state: 'endUnconfirmed', stopReason: 'requested', exitCode: 0 }],
    [{ state: 'stopping' }, { ...pending, seq: 1 }]] as const) {
    const { job, calls } = simulate(first, late, { state: 'finished', exitCode: 0 });
    const progress: string[] = [];
    const end = await job.run((state) => progress.push(state));
    assert.deepEqual(progress, [first.state]);
    assert.deepEqual(end, { runId: plan.runId, seq: 2, state: 'endUnconfirmed' });
    assert.deepEqual(calls, ['runs.start', 'runs.status']);
  }
});

test('T37 lost connection or wrong identity cannot confirm a stop or trigger another start', async () => {
  for (const response of [new Error('disconnect'), { state: 'finished' as const, runId: 'other' },
    { state: 'cancelled' as const, seq: 1, stopReason: 'requested' as const, exitCode: -15 },
    { state: 'finished' as const, seq: 0 }]) {
    const { job, calls } = simulate({ state: 'running' }, response);
    assert.equal((await job.run(() => job.cancel())).state, 'endUnconfirmed');
    assert.deepEqual(calls, ['runs.start', 'runs.cancel']);
  }
  const rejected = simulate(ServiceError.of('STALE_REFERENCE', 'changed'));
  await assert.rejects(rejected.job.run(() => undefined), /changed/);
  assert.deepEqual(rejected.calls, ['runs.start']);
});

test('T12 dedicated runner and reader clients share only a checked file on disk', async (t) => {
  const project = path.resolve(__dirname, '../..');
  const root = mkdtempSync(path.join(tmpdir(), 'kirimasim 例 '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = '実験 $x; [0].sv';
  const runner = path.join(root, 'tool test');
  writeFileSync(path.join(root, source), 'module demo; endmodule');
  writeFileSync(path.join(root, 'example.json'), readFileSync(path.join(project, 'docs/example/design.json')));
  writeFileSync(runner, '#!/usr/bin/env python3\nimport sys\nsys.stdout.buffer.write(open("example.json", "rb").read())\n',
    { mode: 0o700 });
  const options = {
    python: process.env.PYTHON ?? 'python3', script: path.join(project, 'service/main.py'),
    root, maxFrameBytes: 1 << 20, timeoutMs: 10_000,
  };
  const logs: string[] = [];
  const client = new ServiceClient({ ...options, runner, log: (line) => logs.push(line) });
  const reader = new ServiceClient(options);
  t.after(() => { client.dispose(); reader.dispose(); });
  await Promise.all([client.start(), reader.start()]);
  await assert.rejects(client.request('results.open', { path: 'example.json' }), /does not offer/);
  await assert.rejects(reader.request('runs.preview', {}), /does not offer/);
  const preview = await client.request<Preview>('runs.preview', { kind: 'inspect', top: 'demo', sources: [source] });
  assert.ok(preview.args.includes('./' + source));
  const end = await new Job(preview, client).run(() => undefined);
  assert.equal(end.state, 'finished');
  assert.equal(end.exitCode, 0);
  assert.equal(end.result, preview.result);
  client.dispose();
  const opened = await reader.request<OpenResult>('results.open', { path: preview.result, cwd: '.' });
  assert.equal(opened.kind, 'design');
  assert.deepEqual(opened.result, { path: end.result, sha256: end.resultSha256 });
  assert.ok(!logs.join('\n').includes('実験'));
});
