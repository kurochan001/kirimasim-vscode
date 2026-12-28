import { strict as assert } from 'node:assert';
import { after, before, test } from 'node:test';
import * as path from 'node:path';
import { ServiceClient } from '../src/client';
import { compare, edge, Member } from '../src/compare';
import { detailDocument, issueLines, momentLines, noteLines, pointName, runFields, traceTable } from '../src/format';
import { endsWithLabel, splitHierarchy } from '../src/names';
import { DetailResult, ListResult, OpenResult } from '../src/protocol';
import { maskArg, noLinks, plain, shellWords } from '../src/text';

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
  await member('vectors', 'docs/example/formal-vectors.json', 'ap_limit');
  await member('vectors', 'docs/example/formal-vectors.json', 'ap_hold');
  await member('unr', 'docs/example/scan', 'state_10');
  await member('unr', 'docs/example/scan', 'state_11');
  await member('drivescan', 'docs/example/scan-drive', 'state_10');
  await member('analyze', 'docs/example/analyze', 'state_10');
  await member('analyze', 'docs/example/analyze', 'state_11');
  for (const id of ['seen10_branch', 'seen10_line', 'seen11_branch', 'idle_branch']) {
    await member('code', 'docs/example/analyze-code', id);
  }
  await member('formal', 'docs/example/report.json', 'cp_10');
  await member('formal', 'docs/example/report.json', 'cp_11');
});

after(() => client.dispose());

test('T31: the three kinds of the example', () => {
  const c = compare([members['sim:tb.dut.cp_10'], members['unr:state_10'], members['formal:cp_10']], plain);
  assert.equal(c.rows.length, 1);
  assert.deepEqual(c.rows[0].members.map((m) => m.runKey), ['sim', 'unr']);
  assert.ok(c.rows[0].grounds.some((g) => g.includes('result file matches the UNR manifest')), c.rows[0].grounds.join('\n'));
  assert.ok(c.rows[0].grounds.some((g) => g.includes('line 12, UTF-8 byte column 3')));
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
  const placeholders = structuredClone(c.members);
  for (const m of placeholders) {
    (m.detail.provenance as { design: string }).design = 'unknown';
  }
  assert.equal(compare(placeholders, plain).unverified.length, 1);
});

test('T31: agreement through a third result cannot override a mismatch or missing provenance', () => {
  const idle = members['sim:tb.dut.cp_10'];
  const drive = members['drive:tb.dut.cp_10'];
  const scan = members['unr:state_10'];
  for (const inputs of [[idle, drive, scan], [scan, idle, drive], [drive, scan, idle]]) {
    const c = compare(inputs, plain);
    assert.equal(c.mismatches.length, 1);
    assert.deepEqual(c.rows.map((r) => r.members.map((m) => m.runKey).sort().join('+')).sort(),
      ['drive+sim', 'sim+unr']);
  }
  const standalone = structuredClone(idle);
  standalone.key = 'cov/p1';
  standalone.runKey = 'cov';
  standalone.runKind = 'coverage';
  delete (standalone.detail.provenance as { result?: unknown }).result;
  const c = compare([standalone, idle, scan], plain);
  assert.equal(c.unverified.length, 1);
  assert.equal(c.unverified[0].a, standalone);
  assert.ok(c.rows.every((row) => row.members.length === 2));
  // Three directly confirmed pairs still make one row.
  assert.equal(compare([standalone, idle, drive], plain).rows[0].members.length, 3);
});

test('T18 and T31: zero file number is valid, zero line or byte column is unknown', () => {
  const pair = (left: number[], right: number[], scan = false) => {
    const a = structuredClone(members['sim:tb.dut.cp_10']);
    const b = structuredClone(members[scan ? 'unr:state_10' : 'drive:tb.dut.cp_10']);
    a.detail.source = left;
    b.detail.source = scan ? { coverage: right } : right;
    return compare([a, b], plain);
  };
  for (const scan of [false, true]) {
    assert.equal(pair([0, 1, 1], [0, 1, 1], scan).rows.length, 1);
    for (const [a, b] of [
      [[0, 0, 0], [0, 0, 0]], [[0, 4, 0], [0, 4, 0]],
      [[0, 4, 0], [0, 4, 17]], [[0, 4, 17], [0, 0, 24]],
    ]) {
      const c = pair(a, b, scan);
      assert.equal(c.rows.length, 0);
      assert.equal(c.mismatches.length, 0);
      assert.match(c.unverified[0].reasons.join(), /source line|byte column/);
    }
    assert.match(pair([0, 4, 0], [0, 5, 17], scan).mismatches[0].reasons.join(), /lines differ/);
    assert.match(pair([0, 4, 17], [0, 4, 24], scan).mismatches[0].reasons.join(), /byte columns/);
  }
  assert.match(pair([0, 0, 0], [1, 0, 0], true).mismatches[0].reasons.join(), /File numbers differ/);
});

test('T31: the same coverage file requires the same file number, design and counts', () => {
  const sim = members['sim:tb.dut.cp_10'];
  for (const change of [
    { source: [1, 12, 3] },
    { successes: '1' },
    { provenance: { ...sim.detail.provenance as object, design: 'f'.repeat(64) } },
  ]) {
    const c = compare([{ ...sim, detail: { ...sim.detail, ...change } }, members['unr:state_10']], plain);
    assert.equal(c.rows.length, 0);
    assert.equal(c.mismatches.length, 1);
  }
});

test('names keep escaped identifiers whole', () => {
  assert.deepEqual(splitHierarchy('tb.\\a.b[0] .cp'), ['tb', '\\a.b[0]', 'cp']);
  assert.ok(endsWithLabel('tb.dut.cp_10', 'cp_10'));
  assert.ok(endsWithLabel('tb.\\x.y ', '\\x.y '));
  assert.ok(!endsWithLabel('tb.\\x.y ', 'y'));
  // A property in a generate block or an instance has its path below the formal top.
  assert.ok(endsWithLabel('tb.dut.slot[0].cp', 'slot[0].cp'));
  assert.ok(!endsWithLabel('tb.dut.slot[1].cp', 'slot[0].cp'));
  assert.ok(!endsWithLabel('tb.dut.my_slot[0].cp', 'slot[0].cp'));
  assert.ok(!endsWithLabel('cp', 'slot[0].cp'));
});

test('UI-02: the trace table is the same in every language, so its columns line up', () => {
  const trace = members['formal:cp_10'].detail.trace;
  const table = traceTable(trace, () => 'サンプル');
  assert.deepEqual(table, traceTable(trace, plain));
  assert.equal(new Set(table.map((line) => line.length)).size, 1);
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

test('T27 vectors show their range, and wide ones are hexadecimal', () => {
  const run = { kind: 'formal', path: 'docs/example/formal-vectors.json', rootName: 'r', opened: runs.vectors as never };
  const detail = members['vectors:ap_limit'].detail;
  assert.deepEqual(traceTable(detail.trace, plain, detail.signals), [
    'sample | en | rst_n | step[8:0] | seen | total[9:0]',
    '-------+----+-------+-----------+------+-----------',
    "     0 |  0 |     0 |     'h000 |    0 |      'h000",
    "     1 |  1 |     1 |     'h161 |    1 |      'h000",
    "     2 |  1 |     1 |     'h100 |    1 |      'h161",
    "     3 |  0 |     1 |     'h000 |    1 |      'h261",
  ]);
  assert.match(detailDocument(run, detail, plain), /Search: 4 samples checked, reason witness/);
  assert.match(detailDocument(run, members['vectors:ap_hold'].detail, plain), /Antecedent: REACHED at sample 1/);
  // Up to eight bits stay binary. A name such as constructor is only a signal here.
  assert.deepEqual(traceTable([{ constructor: 1, q: '1011' }], plain, { q: { width: 4, left: 0, right: 3 } }), [
    'sample | constructor | q[0:3]', '-------+-------------+-------', '     0 |           1 |   1011']);
  const doc = detailDocument(run, { ...detail, resetPulses: [{ input: 'rst_n', sample: 2 }],
    unknownReads: [{ memory: 'mem', sample: 1 }, { literal: 'a.sv:3:7', sample: 0 }] }, plain);
  assert.match(doc, /rst_n changes for a moment before sample 2\./);
  assert.match(doc, /Sample 1 reads mem outside its range/);
  assert.match(doc, /Sample 0 needs a value for the X bits at a\.sv:3:7/);
  const fields = Object.fromEntries(runFields({ ...run, opened: { clocks: ['negedge ck'], stopReason: 'interrupted' } as never }, plain));
  assert.equal(fields['Samples at'], 'negedge ck');
  const without = Object.fromEntries(runFields({ ...run, opened: { clocks: [] } as never }, plain));
  assert.equal(without['Samples at'], 'no clock. One sample is one set of input values');
  assert.equal(fields['Search stopped early'], 'interrupted');
});

test('T27 each thing that the native checker chose for its evidence has a sentence of its own', () => {
  const place = { call: 'a.sv:9:7', function: 'ram', value: '0101' };
  const reads = [{ lastWriter: 'a.sv:4:5' }, { beforeStart: 'a.sv:5:5' }, { comparison: 'a.sv:6:5' }, { held: 'q' }, { floating: 'a, b' },
    { conflict: 'w' }, { readBeforeChange: 'r' }, { readAfterChange: 'r' }, { glitch: 'gck' }, { noGlitch: 'gck' },
    place, { ...place, combinational: true }, { ...place, argument: 'd' }, { ...place, argument: 'd', combinational: true }];
  const lines = momentLines({ resetPulses: [{ input: 'rst', bit: 3, sample: 1 }, { input: 'rst', bit: 0, sample: 1, moment: 2 }],
    unknownReads: reads.map((read) => ({ ...read, sample: 1 })), highClocks: ['ck_a', 'ck_b'], mayBeCanceled: true, balancedClocks: true,
    simulationEnds: { call: '$finish', place: 'a.sv:8:3', sample: 2 } }, plain);
  assert.equal(new Set(lines).size, 2 + reads.length + 4);
  assert.ok(!lines.some((line) => /undefined|\{\d\}| - /.test(line)), lines.join('\n'));
  assert.equal(lines[0], 'rst (bit 3, counted from 0 at the right) changes for a moment before sample 1.');
  assert.match(lines[12], /ram, called at a\.sv:9:7 after sample 1, has to return 0101/);
  assert.match(lines[15], /ram, called at a\.sv:9:7 before sample 1, has to write 0101 to d/);
  assert.match(lines[19], /ends before it shows the target: \$finish at a\.sv:8:3 runs at sample 2/);
  assert.deepEqual(momentLines({}, plain), []);
  assert.deepEqual(momentLines({ trace: [{ io: '0z01', q: 1 }] }, plain), ['A z stands for a bit of an inout port that the design itself drives at this sample.']);
  assert.deepEqual(momentLines({ trace: [{ io: '0001', q: 1 }] }, plain), []);
});

test('IO-03 conditions of the native checker stand beside each verdict and in a comparison', () => {
  const conditions = { skipped: ['ap_old'], free: ['u.pick', 'w[7:5]'], stable: ['sel'], combinational: ['ap_one', 'cp_two'], delays: 'ignored',
    periods: [{ clock: 'a', period: 3 }, { clock: 'b', period: 5, phase: 0 }],
    imported: { ram: 'int ram(input int i)' }, incomplete: { rdata: 'read_port.sv:3:3' } };
  const opened = { ...runs.vectors, conditions, versions: { native: '0.1.0', z3: '5.3.3' } } as never;
  const run = { kind: 'formal', path: 'report.json', rootName: 'r', opened };
  const fields = Object.fromEntries(runFields(run, plain));
  assert.equal(fields['Not checked'], 'ap_old');
  assert.equal(fields['Can have any value'], 'u.pick, w[7:5]');
  assert.equal(fields['Keep one value for the whole run'], 'sel');
  assert.equal(fields['Checked at the samples only, not between them'], 'ap_one, cp_two');
  assert.equal(fields['Fixed clock periods'], 'a every 3, b every 5, with a rising edge at 0');
  assert.equal(fields['C functions whose code was not read'], 'int ram(input int i)');
  assert.equal(fields['Keep their value on some path of an always_comb'], 'rdata (read_port.sv:3:3)');
  assert.equal(fields['Delays in the RTL'], 'ignored');
  assert.equal(fields.Tool, 'native 0.1.0, z3 5.3.3');
  const doc = detailDocument(run, { ...members['vectors:ap_hold'].detail, place: 'fifo.sv:24:3' }, plain);
  assert.match(doc, /Can have any value: u\.pick, w\[7:5\]/);
  assert.match(doc, /Position \(as written\): fifo\.sv:24:3/);
  const clean = detailDocument({ ...run, opened: runs.vectors as never }, members['vectors:ap_hold'].detail, plain);
  assert.doesNotMatch(clean, /Can have any value|Not checked|as written/);
  assert.deepEqual(noteLines({ kind: 'formal', warnings: [{ code: 'CONDITION_UNREADABLE', field: 'free', message: 'x' },
    { code: 'UNKNOWN_ENTRY', fields: ['later'], message: 'x' }] }, plain), [
    '- CONDITION_UNREADABLE: free has an unexpected form. The verdicts may cover less than it seems.',
    '- UNKNOWN_ENTRY: This version does not know these entries: later. They may limit what the verdicts cover.']);

  // Without its conditions a verdict seems to cover more, so the details of each verdict say that something is missing.
  const unclear = detailDocument({ ...run, opened: { ...opened as object, warnings: [{ code: 'CONDITION_UNREADABLE', field: 'free', message: 'x' },
    { code: 'LEGAL_PATH_UNDECIDED', message: 'x' }, { code: 'PLAN_MISMATCH', message: 'x' }] } as never }, members['vectors:ap_hold'].detail, plain);
  assert.match(unclear, /^- CONDITION_UNREADABLE: free has an unexpected form/m);
  assert.match(unclear, /^- LEGAL_PATH_UNDECIDED: Every target is decided, but/m);
  assert.doesNotMatch(unclear, /PLAN_MISMATCH/);
  const undecided = detailDocument(run, { ...members['vectors:ap_hold'].detail, place: 'x.sv:1:1\nVerdict: BOUNDED_SAFE',
    antecedent: { status: 'INCONCLUSIVE', reason: 'query_timeout', checkedSamples: 1 }, issues: [{ code: 'ANTECEDENT_UNDECIDED', message: 'x' }] }, plain);
  assert.match(undecided, /^Antecedent: INCONCLUSIVE; 1 samples checked, reason query_timeout$/m);
  assert.match(undecided, /^- ANTECEDENT_UNDECIDED: The report does not say whether/m);
  assert.equal(undecided.match(/^Verdict: /gm)?.length, 1);

  // A verdict under conditions of its own is not a check under the same conditions.
  const other = members['formal:cp_10'];
  const reason = /other conditions of the formal run/;
  const missing = (run: { [key: string]: unknown }) => edge({ ...other, run: { ...other.run, ...run } }, members['unr:state_10'], plain).reasons.join('\n');
  assert.match(missing({ conditions }), reason);
  assert.doesNotMatch(missing({}), reason);
  assert.doesNotMatch(missing({ conditions: { skipped: ['ap_old'] } }), reason);
  assert.match(missing({ warnings: [{ code: 'UNKNOWN_ENTRY', fields: ['later'], message: 'x' }] }), /that this version cannot read/);
  assert.doesNotMatch(missing({ warnings: [{ code: 'PLAN_MISMATCH', message: 'x' }] }), /that this version cannot read/);
});

test('T28 a plan mismatch stays visible beside a raw COVERED verdict', () => {
  const plan = { path: 'plan.json', matches: false, missing: [{ kind: 'cover', id: 'goal' }],
    extra: [{ kind: 'assume', id: 'env' }] };
  const run = { kind: 'formal', path: 'report.json', rootName: 'r', opened: { plan, status: 'COVERED' } };
  const fields = Object.fromEntries(runFields(run, plain));
  assert.equal(fields['Overall verdict'], 'COVERED');
  assert.equal(fields['Targets and assumptions'], 'plan mismatch');
  assert.equal(fields['Missing from the report'], 'cover goal');
  assert.equal(fields['Extra in the report'], 'assume env');
  assert.match(detailDocument(run, { id: 'other', status: 'COVERED' }, plain), /plan mismatch/);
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
  assert.equal(sim['First error'], 'elaboration: unknown module <m> · rtl/top.sv, line 12, UTF-8 byte column 3');
  assert.equal(sim.Waveforms, 'wave.vcd');
  assert.equal(sim['Waveform at completion'], undefined);
  const recorded = (waveformSha256: string | null) => Object.fromEntries(runFields({
    kind: 'simulation', path: 'x', rootName: 'r', opened: { ...opened, waveformSha256 } as never,
  }, plain));
  assert.equal(recorded('1'.repeat(64))['Waveform at completion'], 'SHA-256 111111111111');
  assert.match(recorded(null).Warning, /Cannot verify the waveform/);
  const written = (waveformDigests: unknown, waveforms: string[], waveformSha256?: string) => runFields({ kind: 'simulation',
    path: 'x', rootName: 'r', opened: { ...opened, waveformDigests, waveformSha256, files: { waveforms, coverage: [] } } as never,
  }, plain).filter(([label]) => label.startsWith('Waveform ')).map(([label, value]) => label + ': ' + value);
  assert.deepEqual(written(['2'.repeat(64)], ['wave.vcd'], '1'.repeat(64)), ['Waveform recorded by the simulator: SHA-256 222222222222']);
  assert.deepEqual(written([null, '2'.repeat(64)], ['a.vcd', 'b.vcd']), ['Waveform recorded by the simulator: SHA-256 222222222222 · b.vcd']);
  assert.deepEqual(written([null], ['wave.vcd'], '1'.repeat(64)), ['Waveform at completion: SHA-256 111111111111']);
  assert.deepEqual(written(null, ['wave.vcd']), []);
  assert.deepEqual(issueLines([{ code: 'WAVEFORM_HASH_INVALID', field: 'files.waveforms_sha256[0]', message: 'x' },
    { code: 'WAVEFORM_REPLACED', message: 'x' }], plain), ['- WAVEFORM_HASH_INVALID: Invalid digest information in files.waveforms_sha256[0].',
    '- WAVEFORM_REPLACED: The waveform was replaced before the extension read it at completion.']);
  const lineOnly = { firstError: { file: 'pos.sv', line: 4 } };
  const fields = runFields({ kind: 'simulation', path: 'x', rootName: 'r', opened: lineOnly }, plain);
  assert.equal(Object.fromEntries(fields)['First error'], 'pos.sv, line 4');
});

test('T29: a matched but unsupported UNR sequence retains its own counts and warnings', () => {
  const text = detailDocument({ kind: 'unr', path: 'scan', rootName: 'r', opened: runs.unr }, {
    kind: 'cover-sequence', id: 'seq', name: 'tb.seq', scan: 'UNSUPPORTED', verdict: 'UNSUPPORTED',
    counters: { attempts: '4', matches: '6' },
    issues: [{ code: 'SOURCE_FILE_NUMBER_CHANGED', message: 'file number changed' }],
  }, plain);
  assert.match(text, /4 attempts, 6 matches/);
  assert.doesNotMatch(text, /successes|vacuous/);
  assert.match(text, /SOURCE_FILE_NUMBER_CHANGED/);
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
  const args = shellWords(['--token', 'private-value', '--top', 'tb', '+password=a\nb', '--api-key', '-another-value']);
  assert.doesNotMatch(args, /private-value|a\nb|another-value/);
  assert.match(args, /--top tb/);
});

test('T16: a sample has a time only in a confirmed replay', () => {
  const view = (name: string) => ({ kind: runs[name].kind, path: name, rootName: 'r', opened: runs[name] as never });
  const formal = detailDocument(view('formal'), members['formal:cp_10'].detail, plain);
  assert.match(formal, /Sample: 2 \(a formal sample number, not a time\)/);
  assert.doesNotMatch(formal, /\d ns/);

  const detail = members['analyze:state_10'].detail;
  const text = detailDocument(view('analyze'), detail, plain);
  assert.match(text, /reachability: REACHABLE \(WITNESS_REPLAYED\)/);
  assert.match(text, /Checker native: status COVERED · depth 3 · sample 2 · witness REPLAYED/);
  assert.match(text, /Replay of the native witness on the original DUT: sample 2 is the rising edge at 25 ns\./);
  const table = text.slice(text.indexOf('Replay of the native')).split('\n').slice(4, 9);
  assert.deepEqual(table, [
    'sample |  time | tick | en | hi | lo',
    '-------+-------+------+----+----+---',
    '     0 |  5 ns |    5 |  1 |  0 |  0',
    '     1 | 15 ns |   15 |  1 |  0 |  1',
    '     2 | 25 ns |   25 |  0 |  1 |  0',
  ]);
  const missed = detailDocument(view('analyze'), members['analyze:state_11'].detail, plain);
  assert.match(missed, /reachability: INCONCLUSIVE \(NOT_REACHED_WITHIN_DEPTH\)/);
  assert.doesNotMatch(missed, /\d ns/);
  const notice = detailDocument(view('analyze'), { ...detail, replays: undefined,
    notices: [{ backend: 'native', verdict: 'UNSUPPORTED', reason: 'BACKEND_REJECTED_INPUT' }] }, plain);
  assert.match(notice, /Notice from native: UNSUPPORTED \(BACKEND_REJECTED_INPUT\)/);
  assert.doesNotMatch(notice, /Replay of/);

  const fields = Object.fromEntries(runFields(view('analyze'), plain));
  assert.equal(fields.Kind, 'UNR analysis (U1)');
  assert.equal(fields.Reachability, 'REACHABLE 1, INCONCLUSIVE 1');
  assert.equal(Object.fromEntries(runFields(view('unr'), plain)).Reachability, 'not run in U0');
});

test('T16 and T31: a replay joins the measurement it analyzed and still not the formal report', () => {
  const c = compare([members['sim:tb.dut.cp_10'], members['analyze:state_10'], members['formal:cp_10']], plain);
  assert.deepEqual(c.rows.map((r) => r.members.map((m) => m.runKey)), [['sim', 'analyze']]);
  assert.equal(c.mismatches.length, 0);
  // The separate report has no DUT hash, so this replay does not date its samples.
  assert.ok(c.unverified.some((e) => e.reasons.some((r) => r.includes('MAP-03'))));
});

test('UI-09: a line or branch of a UNR plan joins its count in the simulation', async () => {
  const opened = await client.request<OpenResult>('results.open', { path: 'docs/example/runs/example/idle-code-result.json' });
  const list = await client.request<ListResult>('results.list', { runId: opened.runId, view: 'code',
    filter: { kind: 'branch', instance: 'tb.dut' }, limit: 500 });
  const of = async (line: number, arm: string): Promise<Member> => {
    const item = list.items.find((i) => (i.source as number[])[1] === line && i.arm === arm);
    assert.ok(item);
    return { key: `count/${item.itemId}`, runKey: 'count', runKind: 'simulation', runLabel: 'idle-code',
      run: opened as unknown as { [key: string]: unknown },
      detail: await client.request<DetailResult>('results.detail', { runId: opened.runId, itemId: item.itemId }) };
  };
  const point = members['code:seen10_branch'];
  const same = compare([await of(12, 'true'), point], plain);
  assert.equal(same.rows.length, 1, JSON.stringify(same));
  assert.ok(same.rows[0].grounds.some((g) => g.includes('instance, position (line 12, UTF-8 byte column 5), number and arm')));
  assert.equal(compare([await of(8, 'false'), members['code:idle_branch']], plain).rows.length, 1);

  // The other arm of the same if has its own number.
  const other = compare([await of(12, 'false'), point], plain);
  assert.match(other.mismatches[0].reasons.join('\n'), /numbers at the position differ: 1 and 0\.\nThe arms differ: false and true\./);
  assert.match(compare([await of(13, 'true'), point], plain).mismatches[0].reasons.join('\n'), /source lines differ: 13 and 12/);
  const counted = await of(12, 'true');
  assert.match(compare([{ ...counted, detail: { ...counted.detail, count: '1' } }, point], plain).mismatches[0].reasons.join('\n'),
    /The count differs from the coverage file read by UNR/);
  assert.match(compare([{ ...counted, detail: { ...counted.detail, name: 'tb.u2' } }, point], plain).mismatches[0].reasons.join('\n'),
    /instances differ: tb\.u2 and tb\.dut/);

  // The report of the search has the made cover, but no hash of the DUT.
  const formal = members['formal:cp_10'];
  assert.match(compare([formal, point], plain).mismatches[0].reasons.join('\n'), /cp_10 is a cover property; tb\.dut is a branch/);
  const made = compare([{ ...formal, detail: { ...formal.detail, id: 'unr_t_if_10_true' } }, point], plain);
  assert.deepEqual([made.rows.length, made.mismatches.length, made.unverified.length], [0, 0, 1]);
});

test('a line or branch of a UNR plan shows its place, count and the cover of the search', () => {
  assert.equal(pointName(members['code:seen10_branch'].detail, plain), 'branch tb.dut · docs/example/fsm_seen.sv:12:5 #0 · true');
  assert.equal(pointName(members['code:seen10_line'].detail, plain), 'line tb.dut · docs/example/fsm_seen.sv:12:20 #0');
  assert.equal(pointName(members['analyze:state_10'].detail, plain), 'tb.dut.cp_10');
  // Without a row in the coverage file, the position of the plan remains.
  const missing = { ...members['code:seen10_line'].detail, source: { plan: [0, 99, 1], coverage: null }, sourceFile: undefined };
  assert.equal(pointName(missing, plain), 'line tb.dut · 0:99:1 #0');
  const text = detailDocument({ kind: 'unr', path: 'docs/example/analyze-code', rootName: 'r', opened: runs.code as never }, members['code:seen10_branch'].detail, plain);
  for (const line of ['Instance: tb.dut', 'Number at the position: 0; arm: true', 'Counters: Count 0',
    'Reported source docs/example/fsm_seen.sv, line 12, byte column 5', 'Searched as the cover unr_t_if_10_true: hi && !lo']) {
    assert.ok(text.split('\n').includes(line), `${line}\n${text}`);
  }
  assert.match(text, /sample 2 is the rising edge at 25 ns/);
});

test('UI-09: the rise or fall of a bit in a UNR plan joins the signal of the simulation', async () => {
  const opened = await client.request<OpenResult>('results.open', { path: 'docs/example/toggle.json' });
  const { items } = await client.request<ListResult>('results.list', { runId: opened.runId, view: 'toggle', filter: {}, limit: 500 });
  const detail = await client.request<DetailResult>('results.detail', { runId: opened.runId, itemId: items[1].itemId });
  const coverage = 'c'.repeat(64);
  const result = 'd'.repeat(64);
  const signal: Member = { key: 'sim/s', runKey: 'sim', runKind: 'simulation', runLabel: 'sim', run: {},
    detail: { ...detail, provenance: { result: { sha256: result }, coverage: { sha256: coverage } } } };
  const point = (ordinal: string, arm: string, count: string): Member => ({ key: 'unr/p', runKey: 'unr', runKind: 'unr', runLabel: 'unr', run: {},
    detail: { id: 'p', kind: 'toggle', name: 'toggle_demo', instance: 'toggle_demo', ordinal, arm, counters: { count },
      source: { plan: [0, 4, 15], coverage: [0, 4, 15] }, provenance: { inputs: { result, coverage } } } });
  const why = (p: Member): string => compare([signal, p], plain).mismatches.flatMap((e) => e.reasons).join('\n');
  for (const [ordinal, arm, count] of [['0', 'rise@0', '3'], ['1', 'fall@0', '2'], ['4', 'rise@2', '1'], ['7', 'fall@3', '0']]) {
    assert.equal(compare([signal, point(ordinal, arm, count)], plain).rows.length, 1, arm);
    assert.equal(compare([point(ordinal, arm, count), signal], plain).rows.length, 1, arm);
  }
  assert.match(why(point('4', 'rise@2', '9')), /The count differs/);
  // Another signal at the same position has other numbers, and a bit outside the signal has none.
  assert.match(why(point('8', 'rise@0', '3')), /numbers at the position differ: 0 and 8/);
  assert.match(why(point('8', 'rise@4', '0')), /numbers at the position differ/);
  const wide = compare([{ ...signal, detail: { ...signal.detail, bits: undefined, bitsOmitted: true } }, point('0', 'rise@0', '3')], plain);
  assert.deepEqual([wide.rows.length, wide.mismatches.length], [0, 0]);
  assert.match(wide.unverified[0].reasons.join(), /signal is too wide/);
});
