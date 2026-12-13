import { strict as assert } from 'node:assert';
import { after, before, test } from 'node:test';
import * as path from 'node:path';
import { ServiceClient } from '../src/client';
import { compare, Member } from '../src/compare';
import { detailDocument, maskArg, runFields, traceTable } from '../src/format';
import { leaf, splitHierarchy } from '../src/names';
import { DetailResult, ListResult, OpenResult } from '../src/protocol';
import { noLinks, plain } from '../src/text';

const ROOT = path.resolve(__dirname, '..', '..');
let client: ServiceClient;
const members: { [name: string]: Member } = {};
const runs: { [name: string]: OpenResult } = {};

async function member(name: string, file: string, id: string): Promise<void> {
  const opened = runs[name] ?? await client.request<OpenResult>('results.open', { path: file });
  runs[name] = opened;
  const view = opened.kind === 'formal' ? 'formal' : opened.kind === 'unr' ? 'unr' : 'coverage';
  const list = await client.request<ListResult>('results.list', { runId: opened.runId, view, filter: {}, limit: 500 });
  const item = list.items.find((i) => i.id === id || i.name === id);
  assert.ok(item, `${id} in ${file}`);
  const detail = await client.request<DetailResult>('results.detail', { runId: opened.runId, itemId: item.itemId });
  members[`${name}:${id}`] = {
    key: `${name}/${item.itemId}`, runKey: name, runKind: opened.kind, runLabel: file,
    run: opened as unknown as { [key: string]: unknown }, detail,
  };
}

before(async () => {
  client = new ServiceClient({
    python: process.env.PYTHON ?? 'python3', script: path.join(ROOT, 'service', 'main.py'), root: ROOT,
    maxFrameBytes: 1 << 20, timeoutMs: 10_000,
  });
  await client.start();
  await member('sim', 'docs/example/runs/example/idle-result.json', 'tb.dut.cp_10');
  await member('sim', 'docs/example/runs/example/idle-result.json', 'tb.dut.cp_11');
  await member('drive', 'docs/example/runs/example/drive-result.json', 'tb.dut.cp_10');
  await member('unr', 'docs/example/scan', 'state_10');
  await member('unr', 'docs/example/scan', 'state_11');
  await member('drivescan', 'docs/example/scan-drive', 'state_10');
  await member('formal', 'docs/example/report.json', 'cp_10');
  await member('formal', 'docs/example/report.json', 'cp_11');
});

after(() => client.dispose());

test('T31: the three kinds of the example', () => {
  const c = compare([members['sim:tb.dut.cp_10'], members['unr:state_10'], members['formal:cp_10']], plain);
  assert.equal(c.rows.length, 1);
  assert.deepEqual(c.rows[0].members.map((m) => m.runKey), ['sim', 'unr']);
  assert.ok(c.rows[0].grounds.some((g) => g.includes('result file matches the UNR manifest')), c.rows[0].grounds.join('\n'));
  assert.ok(c.rows[0].grounds.some((g) => g.includes('line 12, column 3')));
  assert.equal(c.mismatches.length, 0);
  assert.deepEqual(c.unverified.map((e) => [e.a.runKey, e.b.runKey].sort().join('+')).sort(), ['formal+sim', 'formal+unr']);
  assert.ok(c.unverified[0].reasons.some((r) => r.includes('hash of the DUT')));
});

test('T31: a different point, another run and different content are mismatches', () => {
  const wrongPoint = compare([members['sim:tb.dut.cp_11'], members['unr:state_10']], plain);
  assert.equal(wrongPoint.rows.length, 0);
  assert.match(wrongPoint.mismatches[0].reasons.join('\n'), /full names differ/);

  // The drive run is a different result file than the one UNR scanned for idle.
  const otherRun = compare([members['drive:tb.dut.cp_10'], members['unr:state_10']], plain);
  assert.equal(otherRun.rows.length, 0);
  assert.match(otherRun.mismatches[0].reasons.join('\n'), /UNR read a different result file/);
  // ... but matches the scan of its own run.
  assert.equal(compare([members['drive:tb.dut.cp_10'], members['drivescan:state_10']], plain).rows.length, 1);

  const instance = structuredClone(members['sim:tb.dut.cp_10']);
  instance.detail.name = 'tb.dut2.cp_10';
  instance.key = 'sim/other';
  const another = compare([instance, members['unr:state_10']], plain);
  assert.match(another.mismatches[0].reasons.join('\n'), /tb\.dut2\.cp_10/);

  const formalWrong = compare([members['formal:cp_11'], members['sim:tb.dut.cp_10']], plain);
  assert.match(formalWrong.mismatches[0].reasons.join('\n'), /label cp_11 is not the last part of tb\.dut\.cp_10/);
});

test('T31: two simulation runs of the same design share a row by its fingerprint', () => {
  const c = compare([members['sim:tb.dut.cp_10'], members['drive:tb.dut.cp_10']], plain);
  assert.equal(c.rows.length, 1);
  assert.ok(c.rows[0].grounds.some((g) => g.includes('design fingerprint')));
  const changed = structuredClone(members['drive:tb.dut.cp_10']);
  (changed.detail.provenance as { design: string }).design = 'f'.repeat(64);
  assert.match(compare([members['sim:tb.dut.cp_10'], changed], plain).mismatches[0].reasons.join(), /fingerprints differ/);
});

test('names keep escaped identifiers whole', () => {
  assert.deepEqual(splitHierarchy('tb.\\a.b[0] .cp'), ['tb', '\\a.b[0]', 'cp']);
  assert.equal(leaf('tb.dut.cp_10'), 'cp_10');
  assert.equal(leaf('tb.\\x.y '), '\\x.y');
});

test('the trace table shows samples, not times', () => {
  const detail = members['formal:cp_10'].detail;
  const table = traceTable(detail.trace, plain);
  assert.deepEqual(table, [
    'sample | en | hi | lo',
    '-------+----+----+---',
    '     0 |  1 |  0 |  0',
    '     1 |  1 |  0 |  1',
    '     2 |  0 |  1 |  0',
  ]);
  const doc = detailDocument({ kind: 'formal', path: 'docs/example/report.json', rootName: 'r', opened: runs.formal as never }, detail, plain);
  assert.match(doc, /Sample: 2 \(a formal sample number, not a time\)/);
  assert.doesNotMatch(doc, /\bns\b/);
  assert.doesNotMatch(doc, /UNREACHABLE/);
});

test('run fields of the first view (T01)', () => {
  const fields = Object.fromEntries(runFields({ kind: 'formal', path: 'docs/example/report.json', rootName: 'r', opened: runs.formal as never }, plain));
  assert.equal(fields['Overall verdict'], 'INCONCLUSIVE');
  assert.equal(fields['Exit code of the process'], 'not obtained');
  assert.equal(fields['Exit code expected by the specification'], '4');
  assert.equal(fields.Depth, '3 samples (0 to 2)');
  const sim = Object.fromEntries(runFields({ kind: 'simulation', path: 'x', rootName: 'r', opened: runs.sim as never }, plain));
  assert.equal(sim.End, 'finish at 40 ns (40 steps of 1ns)');
  assert.match(sim.Arguments, /\+idle/);
  assert.equal(sim.Waveforms, 'none');
  assert.equal(sim.Diagnostics, '0 errors, 0 warnings');
});

test('IO-02: diagnostics, the first error and waveforms are shown as written', () => {
  const opened = {
    ...runs.sim, diagnostics: { errors: '1', warnings: null },
    firstError: { kind: 'elaboration', message: 'unknown module <m>', file: 'rtl/top.sv', line: 12, column: 3 },
    files: { waveforms: ['wave.vcd'], coverage: [] },
  };
  const sim = Object.fromEntries(runFields({ kind: 'simulation', path: 'x', rootName: 'r', opened: opened as never }, plain));
  assert.equal(sim.Diagnostics, '1 errors, - warnings');
  assert.equal(sim['First error'], 'elaboration: unknown module <m> · rtl/top.sv:12:3');
  assert.equal(sim.Waveforms, 'wave.vcd');
});

test('T23: a label shaped like a command link stays text in a notification', () => {
  // The pattern VS Code uses to find links in notification text.
  const link = /\[([^\]]+)\]\(((?:https?:\/\/|command:|file:)[^)\s]+)(?: (["'])(.+?)(\3))?\)/gi;
  const label = '[Details](command:workbench.action.terminal.sendSequence?%7B%7D)';
  assert.match(label, link);
  link.lastIndex = 0;
  assert.doesNotMatch(noLinks(`${label} is not open.`), link);
  assert.equal(noLinks(label).replace(/\u200b/g, ''), label);
});

test('T35: secret-looking values are masked', () => {
  assert.equal(maskArg('+password=hunter2'), '+password=***');
  assert.equal(maskArg('--api-token=abc'), '--api-token=***');
  assert.equal(maskArg('--top=tb'), '--top=tb');
  assert.equal(maskArg('+idle'), '+idle');
});
