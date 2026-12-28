import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { noteLines, runFields, seedList } from '../src/format';
import { DetailResult, OpenResult } from '../src/protocol';
import { linkedOrigin, logText, matchesOrigin, processState, Stream, streams, streamText, utf16Column, verifiedBytes } from '../src/records';
import { plain } from '../src/text';

const data = Buffer.from('記録\n');
const stream: Stream = {
  itemId: 'p1', name: 'stderr.log', size: data.length, sha256: createHash('sha256').update(data).digest('hex'),
  verified: true, truncated: false,
};

function block(offset: number): DetailResult {
  const end = offset === 0 ? 1 : data.length;
  return { runId: 'r1', itemId: 'p1', origin: 'stderr.log',
    log: { offset, sha256: stream.sha256, size: data.length, base64: data.subarray(offset, end).toString('base64'),
      next: end < data.length ? end : null } };
}

test('T12 and T32 reload checks the original path, hashes and source of the exit code', () => {
  const result = { path: 'runs/' + 'c'.repeat(32) + '/result.json', sha256: stream.sha256 };
  const live: OpenResult = { runId: 'r1', kind: 'simulation', total: 0, warnings: [], observedExitCode: null, result };
  const record = { ...live, kind: 'execution', artifact: result, recordedExitCode: 2 };
  const recordHashes = { 'request.json': 'a'.repeat(64), 'completion.json': 'b'.repeat(64) };
  const saved = { ...live, recordHashes, recordedExitCode: 2 };
  const origin = linkedOrigin(record, saved);
  assert.ok(origin);
  assert.ok(matchesOrigin(origin, result.path, saved));
  assert.equal(linkedOrigin(record, live), undefined);
  for (const change of [{ recordedExitCode: 0 }, { observedExitCode: 2 }, { recordHashes: undefined },
    { recordHashes: { ...recordHashes, 'request.json': 'e'.repeat(64) } }, { recordHashes: { 'request.json': recordHashes['request.json'] } },
    { result: { ...result, path: 'another.json' } }, { result: { ...result, sha256: 'f'.repeat(64) } }]) {
    assert.ok(!matchesOrigin(origin, result.path, { ...saved, ...change }));
  }
  const observed = { sha256: result.sha256, exitCode: 2 };
  assert.ok(matchesOrigin(observed, result.path, live));
  assert.ok(!matchesOrigin(observed, result.path, saved));
  // A regression keeps its attempts in a second file.
  const attempts = { ...observed, attemptsSha256: 'c'.repeat(64) };
  assert.ok(matchesOrigin(attempts, result.path, { ...live, resultsSha256: 'c'.repeat(64) }));
  assert.ok(!matchesOrigin(attempts, result.path, { ...live, resultsSha256: 'd'.repeat(64) }));
  assert.ok(!matchesOrigin(attempts, result.path, live));
  // The summary of a UVM project stands for several parts, and has one digest for all their files.
  assert.ok(matchesOrigin(attempts, result.path, { ...live, partsSha256: 'c'.repeat(64) }));
  assert.ok(!matchesOrigin(attempts, result.path, { ...live, partsSha256: 'd'.repeat(64), resultsSha256: 'c'.repeat(64) }));
});

test('UI-08 join split UTF-8 and verify every log block before displaying any text', async () => {
  const seen: number[] = [];
  const result = await streamText({ ...stream, verified: false, truncated: true }, 'r1', async (offset) => {
    seen.push(offset);
    return block(offset);
  }, () => true, plain);
  assert.deepEqual(seen, [0, 1]);
  assert.match(result, /no hash for this log/);
  assert.match(result, /truncated/);
  assert.match(result, /記録/);
});

test('T37 a matching log hash does not confirm the end of a run', async () => {
  const read = async (offset: number) => block(offset);
  const preview = await streamText(stream, 'r1', read, () => true, plain, true);
  assert.match(preview, /unconfirmed.*log may be incomplete/);
  assert.doesNotMatch(preview, /no hash|truncated/);
  assert.match(preview, /記録/);
  const legacy = await streamText({ ...stream, verified: false, truncated: true }, 'r1', read, () => true, plain, true);
  assert.match(legacy, /unconfirmed/);
  assert.match(legacy, /no hash/);
  assert.match(legacy, /truncated/);
  assert.doesNotMatch(await streamText(stream, 'r1', read, () => true, plain), /unconfirmed/);
});

test('UI-08 no mixed log on a stale response, gap, altered bytes or disposal', async () => {
  for (const change of [{ offset: 0 }, { size: 99 }, { sha256: 'bad' }, { next: 1 }, { base64: 'YWJjZGVm' }]) {
    const text = await streamText(stream, 'r1', async (offset) => {
      const response = block(offset);
      if (offset) {
        Object.assign(response.log as object, change);
      }
      return response;
    }, () => true, plain);
    assert.match(text, /Reopen the run/);
    assert.doesNotMatch(text, /記録|abcdef/);
  }
  assert.match(await streamText(stream, 'r2', async (offset) => block(offset), () => true, plain), /Reopen/);
  assert.match(await streamText(stream, 'r1', async () => assert.fail('read after close'), () => false, plain), /Reopen/);
});

test('UI-04 source blocks must agree on the checked path, line, size and content', async () => {
  const target = { itemId: 'p1', field: 'definitionSource' as const, path: '設計.sv', line: '2', sha256: stream.sha256 };
  const read = async (offset: number, change?: object) => {
    const { log, ...detail } = block(offset);
    return { ...detail, definitionSource: { ...log as object, path: target.path, line: target.line, ...change } };
  };
  assert.deepEqual(await verifiedBytes(target, 'r1', read, () => true), data);
  for (const change of [{ path: 'elsewhere.sv' }, { line: '1' }, { size: 2 }, { offset: 0 }, { sha256: 'other' }]) {
    const value = await verifiedBytes(target, 'r1', (offset) => read(offset, offset ? change : undefined), () => true);
    assert.equal(value, undefined);
  }
  assert.equal(await verifiedBytes(target, 'r1', async (offset) => block(offset), () => true), undefined);
  let active = true;
  assert.equal(await verifiedBytes(target, 'r1', async (offset) => {
    active = false;
    return read(offset);
  }, () => active), undefined);
});

test('T18: one-based UTF-8 byte columns become UTF-16 offsets only at character boundaries', () => {
  const line = '\t/*日本😀*/ `FAIL; $display("again");';
  assert.equal(utf16Column(line, '1'), 0);
  assert.equal(utf16Column(line, '2'), 1);
  assert.equal(utf16Column(line, '17'), line.indexOf('`FAIL'));
  assert.equal(utf16Column(line, '24'), line.indexOf('$display'));
  assert.equal(utf16Column(line, String(Buffer.byteLength(line) + 1)), line.length);
  assert.equal(utf16Column(line, '20', true), 10);
  assert.equal(utf16Column(line, '3', true), undefined);
  for (const column of [undefined, '0', '-1', '5', '11', '13', '999', '1e1', '18446744073709551615']) {
    assert.equal(utf16Column(line, column), undefined, column);
  }
});

test('T18: coverage source blocks cannot substitute a definition or the other statement on a line', async () => {
  const target = { itemId: 'p1', field: 'coverageSource' as const, path: 'top.sv', line: '3', column: '17', sha256: stream.sha256 };
  const read = async (offset: number) => ({
    ...block(offset), coverageSource: { ...target, ...block(offset).log as object },
  });
  assert.deepEqual(await verifiedBytes(target, 'r1', read, () => true), data);
  assert.equal(await verifiedBytes({ ...target, column: '24' }, 'r1', read, () => true), undefined);
  assert.equal(await verifiedBytes({ ...target, field: 'definitionSource' }, 'r1', read, () => true), undefined);
});

test('T18: a first error preview cannot switch columns or use definition blocks', async () => {
  const target = { itemId: 'firstError', field: 'firstErrorSource' as const, path: 'pos.sv', line: '4', column: '17', sha256: stream.sha256 };
  const read = async (offset: number) => ({
    runId: 'r1', itemId: target.itemId, origin: 'first_error',
    firstErrorSource: { ...target, ...block(offset).log as object },
  });
  assert.deepEqual(await verifiedBytes(target, 'r1', read, () => true), data);
  assert.equal(await verifiedBytes({ ...target, column: '24' }, 'r1', read, () => true), undefined);
  assert.equal(await verifiedBytes(target, 'r1', async (offset) => {
    const { firstErrorSource, ...detail } = await read(offset);
    return { ...detail, definitionSource: firstErrorSource };
  }, () => true), undefined);
});

test('ENV-09 conceal common credentials and prevent command links in text logs', () => {
  const text = logText(['--token=fake1', 'API_KEY = fake2', 'password fake3', 'Authorization: Bearer fake4',
    '{"client_secret":"fake5"}', '[example](COMMAND:doSomething)', 'key timing', '測定値 = 7'].join('\n'));
  assert.doesNotMatch(text, /fake|command:|\]\(/i);
  assert.match(text, /key timing\n測定値 = 7/);
});

test('ENV-09 conceal credentials named by a longer field or held in a URL', () => {
  const secrets = ['AWS_SECRET_ACCESS_KEY=fake1', 'aws_secret_access_key = fake2', 'export DEPLOY_SECRET_KEY="fake3"',
    '{"accessToken": "fake4"}', 'clientSecret: fake5', 'credentials=fake6', 'passphrase=fake7',
    'https_proxy=http://user:fake8@proxy.example:8080', 'cloning https://x:fake9@git.example/ip.git'];
  const text = logText(secrets.join('\n'));
  assert.doesNotMatch(text, /fake/);
  assert.equal(text.split('\n').length, secrets.length);
  assert.match(text, /^AWS_SECRET_ACCESS_KEY=\*\*\*$/m);
  assert.match(text, /http:\/\/user:\*\*\*@proxy\.example:8080/);
  // Signals, times and ordinary URLs in a simulation log keep their text.
  const plainLines = ['tb.dut.token_valid = 1 at 40 ns', 'secret_state: 3', 'tokens=5', 'monkey=1', 'key = 8',
    'the accessToken was refreshed', 'https://example.com:8080/a@b', 'top.sv:12:3: error: unknown module'].join('\n');
  assert.equal(logText(plainLines), plainLines);
});

test('IO-01 live and historical exit codes are compared separately with results', () => {
  const fields = (kind: string, opened: Record<string, unknown>) =>
    Object.fromEntries(runFields({ kind, path: 'run', rootName: 'a', opened }, plain));
  const sim = fields('simulation', { exitCode: 0, observedExitCode: 2 });
  assert.equal(sim['Exit code in the file'], '0');
  assert.equal(sim['Exit code of the process'], '2');
  assert.equal(sim['Recorded exit code'], undefined);
  assert.match(sim.Warning, /disagrees with the result file/);
  const scan = fields('unr', { exitCode: 4, recordedExitCode: 0, observedExitCode: null });
  assert.equal(scan['Exit code in the manifest'], '4');
  assert.equal(scan['Exit code of the process'], 'not obtained');
  assert.equal(scan['Recorded exit code'], '0');
  assert.match(scan.Warning, /disagrees with the result file/);
  const formal = fields('formal', { status: 'COVERED', recordedExitCode: 4 });
  assert.equal(formal['Overall verdict'], 'COVERED');
  assert.equal(formal['Exit code expected by the specification'], '0');
  assert.match(formal.Warning, /formal verdict/);
  assert.match(fields('execution', { operation: 'simulation', exitMismatch: true }).Warning, /result file/);
  assert.match(fields('execution', { operation: 'rerun', jobsMayRemain: true }).Warning, /may still be running/);
  assert.equal(fields('simulation', { exitCode: 1, observedExitCode: null }).Warning, undefined);
  assert.equal(fields('unr', { exitCode: 4, recordedExitCode: 4 }).Warning, undefined);
  assert.equal(fields('formal', { status: 'INCONCLUSIVE', observedExitCode: 4 }).Warning, undefined);
  assert.equal(fields('design', { observedExitCode: 0 })['Exit code of the process'], '0');
});

test('T38 scan records display only the input names with sensitive values masked', () => {
  const opened = { operation: 'scan', sourcePaths: ['dut.sv', 'tb.sv'], scanInputs: {
    plan: 'plans/日本語.json', result: 'runs/example/result.json', coverage: 'old/token=private.json', dut: 'dut.sv',
  } };
  const fields = Object.fromEntries(runFields({ kind: 'execution', path: 'runs/ab', rootName: 'a', opened }, plain));
  assert.equal(fields['UNR plan'], 'plans/日本語.json');
  assert.equal(fields['Simulation result'], 'runs/example/result.json');
  assert.equal(fields['Coverage file'], 'old/token=***');
  assert.equal(fields['Formal source'], 'dut.sv');
  assert.equal(fields.Sources, 'dut.sv, tb.sv');
});

test('IO-06 a rerun record names the test, the seeds and the regression that it repeated', () => {
  const opened = { operation: 'rerun', test: 'order', seeds: ['7', null], rerunOf: 'nightly', rerunRoot: '.', state: 'cancelled' };
  const fields = Object.fromEntries(runFields({ kind: 'execution', path: 'runs/ab', rootName: 'a', opened }, plain));
  assert.equal(fields.Test, 'order');
  assert.equal(fields['Repeated seeds'], '7, unseeded');
  assert.equal(fields['Repeated regression'], 'nightly');
  assert.equal(fields['Root of the plan'], '.');
  assert.ok(!('Top' in fields) && !('Sources' in fields) && !('Environment variables' in fields));
  const template = { ...opened, environment: { DV_UVM: 'kirima', DV_SYNC_RANDOM: '1' } };
  assert.equal(Object.fromEntries(runFields({ kind: 'execution', path: 'runs/ab', rootName: 'a', opened: template }, plain))['Environment variables'],
    'DV_UVM=kirima, DV_SYNC_RANDOM=1');
  assert.match(seedList(Array.from({ length: 23 }, (_, seed) => String(seed)), plain), /^0, 1, .*, 19 and 3 more$/);
});

test('IO-06 the record of a regression names the plan, the selection and the options', () => {
  const opened = { operation: 'regression', plan: 'dv/plan.xlsx', planRoot: 'dv', tests: [], sourcePaths: ['dv/plan.xlsx'], state: 'finished' };
  const shown = (o: object) => Object.fromEntries(runFields({ kind: 'execution', path: 'runs/ab', rootName: 'a', opened: { ...opened, ...o } }, plain));
  const fields = shown({});
  assert.deepEqual([fields.Plan, fields.Tests, fields['Root of the plan']], ['dv/plan.xlsx', 'all of the plan', 'dv']);
  assert.ok(!('Top' in fields) && !('Sources' in fields) && !('Options' in fields));
  const some = shown({ tests: ['a', 'b'], waveRerun: true, coverage: true, randomSeeds: true });
  assert.deepEqual([some.Tests, some.Options], ['a, b', '--random-seeds --coverage --wave-rerun']);
  assert.equal(shown({ tags: ['smoke'] }).Tests, 'with the tag smoke');
});

test('U8 the record of the regression of a UVM project names the item table, the tag and the options', () => {
  const opened = { operation: 'uvmRegression', table: 'vplan/dma_items.toml', tags: ['functional'], sourcePaths: ['scripts/dv.py'], state: 'finished' };
  const shown = (o: object) => Object.fromEntries(runFields({ kind: 'execution', path: 'runs/ab', rootName: 'a', opened: { ...opened, ...o } }, plain));
  const fields = shown({});
  assert.deepEqual([fields['Item table'], fields.Tests], ['vplan/dma_items.toml', 'with the tag functional']);
  assert.ok(!('Top' in fields) && !('Sources' in fields) && !('Options' in fields));
  assert.equal(shown({ waveRerun: true, evidence: true, formal: true }).Options, '--wave-rerun --evidence --formal');
});

test('UI-08 distinguish a changed log from an unavailable one in Runs', () => {
  const warnings = noteLines({ warnings: [
    { code: 'LOG_CHANGED', message: 'stdout.log' },
    { code: 'LOG_UNAVAILABLE', message: 'stderr.log (INCOMPLETE)' },
    { code: 'LOG_CAPTURE_FAILED', message: 'log capture could not start' },
    { code: 'LOG_SHARED', message: 'stdout.log', sharedWith: 'stderr.log' },
  ] }, plain);
  assert.match(warnings[0], /SHA-256 of stdout\.log differs from the completion record/);
  assert.match(warnings[1], /Could not read stderr\.log \(INCOMPLETE\)/);
  assert.match(warnings[2], /Log capture could not start/);
  assert.match(warnings[3], /Cannot show stdout\.log because it shares a file with stderr\.log/);
});

test('UI-01 recorded status is separate from a live exit or a verdict', () => {
  const opened: OpenResult = { runId: 'r5', kind: 'execution', total: 1, observedExitCode: null, warnings: [],
    executionId: 'ab', state: 'endUnconfirmed', completionMissing: true, operation: 'formal', top: 'dut',
    streams: [stream, { ...stream, name: '../other' }, { ...stream, size: 8 * 1024 * 1024 + 1 }] };
  const fields = Object.fromEntries(runFields({ kind: 'execution', path: 'runs/ab', rootName: 'a', opened }, plain));
  assert.equal(fields['Process state'], 'End unconfirmed');
  assert.equal(fields.Ended, undefined);
  assert.equal(fields['Last recorded'], '-');
  assert.match(fields['Completion record'], /Reopen/);
  assert.equal(fields['Overall verdict'], undefined);
  const inspect = { ...opened, operation: 'inspect', sourcesVerified: false };
  const warnings = runFields({ kind: 'execution', path: 'runs/b', rootName: 'a', opened: inspect }, plain);
  assert.match(Object.fromEntries(warnings).Warning, /Go to Source is unavailable/);
  assert.deepEqual(streams(opened), [stream]);
  assert.equal(processState('stopping', plain), 'Stop requested');
  assert.equal(processState('cancelled', plain), 'Cancelled');
  const cancelled = { ...opened, state: 'cancelled', cancelledBeforeLaunch: true, completionMissing: false };
  const rows = runFields({ kind: 'execution', path: 'runs/c', rootName: 'a', opened: cancelled }, plain);
  assert.equal(Object.fromEntries(rows)['Process state'], 'Cancelled before launch');
  assert.equal(Object.fromEntries(rows).Ended, '-');
  const conflict = { ...opened, state: 'failedToStart', outputConflict: true, completionMissing: false, streams: [] };
  const failed = Object.fromEntries(runFields({ kind: 'execution', path: 'runs/d', rootName: 'a', opened: conflict }, plain));
  assert.equal(failed['Process state'], 'Failed to start');
  assert.match(failed.Warning, /output location changed or is already in use/);
});
