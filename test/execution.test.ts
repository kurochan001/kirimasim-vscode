import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { ServiceClient } from '../src/client';
import { Edit, inputPaths, Job, Preview, review, Snapshot } from '../src/execution';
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
  const dirty = () => [{ name: 'a.v', version: 1, save: async () => assert.fail('unexpected save') },
    { name: 'r.json', version: 1 }];
  assert.equal(await review(async () => scan, dirty, async () => 'save', () => true), undefined);
  assert.equal((await review(async () => scan, dirty, async () => 'disk', () => true))?.plan, scan);
});

test('T37 no save on dismiss or run from disk, and consent expires with new edits or a lost root', async () => {
  let saves = 0;
  let current = true;
  const edits = [{ name: 'a.v', version: 1, save: async () => { saves++; return true; } }];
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
    { name: 'a.v', version: 1, save: async () => { saved.push('a.v'); dirty.shift(); dirty[0].version++; return true; } },
    { name: 'b.v', version: 1, save: async () => { saved.push('b.v'); return false; } },
  ];
  const preview = async () => ({ ...plan, runId: 'review-' + ++previews });
  const edits = () => dirty.map((file) => ({ ...file }));
  const consent = await review(preview, edits, async (_, targets) => {
    if (previews === 1) {
      dirty[0].version++; // edit while the modal is open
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

function simulate(...responses: Array<Partial<Snapshot> | Error>) {
  const calls: string[] = [];
  const job = new Job(plan, {
    async request<T>(method: string, params: unknown) {
      calls.push(method);
      assert.deepEqual(params, { runId: plan.runId });
      const reply = responses.shift();
      assert.ok(reply);
      if (reply instanceof Error) {
        throw reply;
      }
      return { runId: plan.runId, seq: calls.length, ...reply } as T;
    },
  });
  return { job, calls };
}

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

test('T37 lost connection or wrong identity cannot confirm a stop or trigger another start', async () => {
  for (const response of [new Error('disconnect'), { state: 'finished' as const, runId: 'other' },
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
