import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { CheckResult, FileReports } from '../src/reports';
import { RunEntry } from '../src/runs';

function entry(): RunEntry {
  return { key: 'k1', rootKey: 'r', rootName: 'r', path: 'a.json', state: 'open', runId: 'r1', connection: 1,
    opened: { runId: 'r1', kind: 'formal', total: 0, warnings: [], observedExitCode: null, watchedPaths: ['a.json', 'b.vcd'] } };
}

/** Answers wait until the test releases them, as in a busy reader. */
function harness(answer: (paths: string[]) => CheckResult | Error) {
  const calls: string[][] = [];
  const notes: string[] = [];
  const release: Array<() => void> = [];
  const reports = new FileReports((_, paths) => new Promise((resolve, reject) => {
    calls.push(paths);
    release.push(() => {
      const result = answer(paths);
      if (result instanceof Error) {
        reject(result);
      } else {
        resolve(result);
      }
    });
  }), (run, note) => {
    notes.push(note);
    run.state = 'changed';
  }, (file) => `changed ${file}`);
  const next = async () => {
    release.shift()?.();
    await new Promise((r) => setImmediate(r));
  };
  return { reports, calls, notes, next };
}

test('T32 a file event marks a result only after the reader found a difference', async () => {
  const run = entry();
  const same = harness(() => ({ unchecked: [] }));
  const done = same.reports.add(run, 'a.json', 'event a');
  assert.deepEqual([run.state, same.notes], ['open', []], 'the event alone says nothing about the content');
  await same.next();
  await done;
  assert.deepEqual([run.state, same.notes, same.reports.unchanged.get(run)], ['open', [], 1]);

  const other = harness(() => ({ changed: { path: 'b.vcd', reason: 'internal text' } }));
  const later = other.reports.add(run, 'a.json', 'event a');
  await other.next();
  await later;
  assert.deepEqual([run.state, other.notes, other.reports.unchanged.get(run)], ['changed', ['changed b.vcd'], undefined]);
  await other.reports.add(run, 'a.json', 'event again');
  assert.equal(other.calls.length, 1, 'a changed result needs no other check');
  assert.deepEqual(other.notes, ['changed b.vcd', 'event again']);
});

test('T32 a check that proves nothing counts as a change', async () => {
  const replies: Array<[unknown, string]> = [
    [new Error('timeout'), 'event a'], [{}, 'event a'], [null, 'event a'], [{ unchecked: 'none' }, 'event a'],
    [{ changed: 'yes', unchecked: [] }, 'event a'], [{ unchecked: ['b.vcd'] }, 'event b'],
  ];
  for (const [reply, note] of replies) {
    const run = entry();
    const h = harness((paths) => paths.length === 2 ? reply as CheckResult : { unchecked: [] });
    const done = h.reports.add(run, 'a.json', 'first');
    void h.reports.add(run, 'a.json', 'event a');
    void h.reports.add(run, 'b.vcd', 'event b');
    await h.next();
    assert.equal(run.state, 'open');
    await h.next();
    await done;
    assert.deepEqual([run.state, h.notes, h.reports.unchanged.get(run)], ['changed', [note], 1], JSON.stringify(reply));
  }
});

test('T32 events that arrive during a check share the next one', async () => {
  const run = entry();
  const h = harness(() => ({ unchecked: [] }));
  const done = h.reports.add(run, 'a.json', 'a');
  for (const path of ['a.json', 'b.vcd', 'a.json']) {
    void h.reports.add(run, path, path);
  }
  assert.deepEqual(h.calls, [['a.json']]);
  await h.next();
  assert.deepEqual(h.calls, [['a.json'], ['a.json', 'b.vcd']], 'a file written again after the first reading is read again');
  await h.next();
  await done;
  assert.equal(h.calls.length, 2);
  const again = h.reports.add(run, 'b.vcd', 'b');
  await h.next();
  await again;
  assert.equal(h.reports.unchanged.get(run), 3);
});

test('T32 a result reopened during the check is checked again under its new ID', async () => {
  const run = entry();
  const h = harness((paths) => h.calls.length === 1 ? new Error('STALE_REFERENCE') : { changed: { path: paths[0], reason: '' } });
  const done = h.reports.add(run, 'a.json', 'a');
  void h.reports.add(run, 'b.vcd', 'b');
  Object.assign(run, { runId: 'r2' });
  await h.next();
  assert.deepEqual([run.state, h.notes], ['open', []], 'the error belongs to the released ID');
  await h.next();
  await done;
  assert.deepEqual([run.state, h.notes, h.calls[1]], ['changed', ['changed a.json'], ['a.json', 'b.vcd']]);

  // A file that the new reading no longer uses says nothing about it.
  const fresh = entry();
  const g = harness(() => new Error('STALE_REFERENCE'));
  const end = g.reports.add(fresh, 'b.vcd', 'b');
  void g.reports.add(fresh, 'b.vcd', 'b again');
  Object.assign(fresh, { runId: 'r2', opened: { ...fresh.opened, watchedPaths: ['a.json'] } });
  await g.next();
  await end;
  assert.deepEqual([fresh.state, g.notes, g.calls.length], ['open', [], 1]);
});

test('T32 a lost connection keeps its own state and note', async () => {
  const run = entry();
  const h = harness(() => new Error('DISCONNECTED'));
  const done = h.reports.add(run, 'a.json', 'a');
  run.state = 'disconnected';
  await h.next();
  await done;
  assert.deepEqual([run.state, h.notes], ['disconnected', []]);
});
