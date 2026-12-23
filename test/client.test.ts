import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import * as path from 'node:path';
import { ServiceClient } from '../src/client';
import { LineDecoder } from '../src/framing';
import { Generations } from '../src/generation';
import { ListResult, logCode, OpenResult, ServiceError } from '../src/protocol';

const ROOT = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(ROOT, 'service', 'main.py');
const FAKE = path.join(ROOT, 'test', 'fixtures', 'fake_service.py');
const PYTHON = process.env.PYTHON ?? 'python3';

function client(options: Partial<ConstructorParameters<typeof ServiceClient>[0]> = {}, logs: string[] = []) {
  return new ServiceClient({
    python: PYTHON, script: SCRIPT, root: ROOT, maxFrameBytes: 1 << 20, timeoutMs: 10_000,
    log: (line) => logs.push(line), ...options,
  });
}

function fake(mode: string, options: Partial<ConstructorParameters<typeof ServiceClient>[0]> = {}, logs: string[] = []) {
  process.env.FAKE_MODE = mode;
  return client({ script: FAKE, ...options }, logs);
}

async function rejects(promise: Promise<unknown>, code: string): Promise<ServiceError> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  if (!(caught instanceof ServiceError)) {
    assert.fail(`expected ${code}, got ${String(caught)}`);
  }
  assert.equal(caught.code, code, caught.message);
  return caught;
}

test('LineDecoder keeps the limit exactly', () => {
  const decoder = new LineDecoder(5);
  assert.deepEqual(decoder.push(Buffer.from('ab')), []);
  assert.deepEqual(decoder.push(Buffer.from('cde\nxy')), [{ kind: 'line', text: 'abcde' }]);
  assert.equal(decoder.pending, 2);
  assert.deepEqual(decoder.push(Buffer.from('1234\n')), [{ kind: 'overflow', bytes: 6 }]);
  assert.deepEqual(decoder.push(Buffer.from('\n')), [], 'nothing is read after an overflow');
  const multi = new LineDecoder(3);
  assert.deepEqual(multi.push(Buffer.from('a\nbb\n\n')), [
    { kind: 'line', text: 'a' }, { kind: 'line', text: 'bb' }, { kind: 'line', text: '' }]);
});

test('generations discard the answer for an old selection (A -> B -> A)', () => {
  const g = new Generations();
  const firstA = g.next('formal');
  const b = g.next('formal');
  const secondA = g.next('formal');
  assert.equal(g.isCurrent('formal', firstA), false);
  assert.equal(g.isCurrent('formal', b), false);
  assert.equal(g.isCurrent('formal', secondA), true);
  const other = g.next('coverage');
  g.clear('formal');
  assert.equal(g.isCurrent('coverage', other), true);
  assert.equal(g.isCurrent('formal', secondA), false);
  g.clear();
  assert.notEqual(g.next('formal'), firstA, 'an old in-flight page cannot reappear after reset');
});

test('T33: the documented pages through the real service', async () => {
  const c = client();
  try {
    const hello = await c.start();
    assert.deepEqual(hello.capabilities, ['results.open', 'results.list', 'results.detail', 'results.close', 'results.waveform', 'results.check']);
    const opened = await c.request<OpenResult>('results.open', { path: 'docs/example/report.json' });
    assert.equal(opened.status, 'INCONCLUSIVE');
    const first = await c.request<ListResult>('results.list', { runId: opened.runId, view: 'formal', filter: {}, limit: 1 });
    assert.ok(first.next);
    const second = await c.request<ListResult>('results.list',
      { runId: opened.runId, view: 'formal', filter: {}, limit: 1, cursor: first.next });
    assert.deepEqual([...first.items, ...second.items].map((i) => i.id), ['cp_10', 'cp_11']);
    assert.equal(second.next, null);
    await c.request('results.close', { runId: opened.runId });
    await rejects(c.request('results.list', { runId: opened.runId, view: 'formal', filter: {}, limit: 1, cursor: first.next }),
      'STALE_REFERENCE');
  } finally {
    c.dispose();
  }
});

test('T34: a request exactly at the limit is sent, one byte over is refused locally', async () => {
  const limit = 200;
  const c = client({ maxFrameBytes: limit });
  try {
    await c.start();
    const empty = JSON.stringify({ v: 1, id: 'q2', method: 'hello', params: { pad: '' } }).length;
    const ok = await c.request('hello', { pad: 'x'.repeat(limit - empty) });
    assert.ok(ok);
    await rejects(c.request('hello', { pad: 'y'.repeat(limit - empty + 1) }), 'LIMIT_EXCEEDED');
    assert.equal(c.pendingCount, 0);
    assert.equal(c.closed, undefined, 'the connection stays usable');
  } finally {
    c.dispose();
  }
});

test('T34: a deadline releases the request; its late answer is ignored', async () => {
  const logs: string[] = [];
  const c = fake('slow', { timeoutMs: 300 }, logs);
  try {
    await c.start();
    await rejects(c.request('results.list', {}), 'TIMEOUT');
    assert.equal(c.pendingCount, 0);
    const second = await c.request<{ late: boolean }>('results.list', {}, 5_000);
    assert.deepEqual(second, { late: false });
    assert.ok(logs.some((l) => l.includes('ignored a response for "q2"')), logs.join('\n'));
  } finally {
    c.dispose();
  }
});

test('T34: a raised time limit applies to the next request on the same connection', async () => {
  let limit = 10_000;
  const c = fake('slow', { timeoutMs: () => limit });
  try {
    await c.start();
    limit = 300;
    const error = await rejects(c.request('results.list', {}), 'TIMEOUT');
    assert.match(error.message, /within 0\.3 s/);
    limit = 5_000;
    assert.deepEqual(await c.request('results.list', {}), { late: false });
    assert.equal(c.closed, undefined);
  } finally {
    c.dispose();
  }
});

test('T34: a late open releases the unused run exactly once on the same connection', async () => {
  const c = fake('late-open');
  try {
    await c.start();
    await rejects(c.request('results.open', { path: 'ignored' }, 50), 'TIMEOUT');
    assert.equal(c.pendingCount, 0);
    await c.request('results.list', {});
    assert.deepEqual(await c.request('results.list', {}), { released: ['orphan'] });
    assert.equal(c.pendingCount, 0);
  } finally {
    c.dispose();
  }
});

test('T34: two responses with the same id are applied once', async () => {
  const logs: string[] = [];
  const c = fake('dup', {}, logs);
  try {
    await c.start();
    assert.deepEqual(await c.request('results.list', {}), { n: 1 });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(logs.filter((l) => l.startsWith('ignored a response')).length, 2, logs.join('\n'));
  } finally {
    c.dispose();
  }
});

test('T11: the service exits while reading; a new connection negotiates again', async () => {
  const c = fake('exit');
  await c.start();
  const error = await rejects(c.request('results.open', { path: 'x' }), 'DISCONNECTED');
  assert.match(error.message, /exit code 1/);
  assert.equal(c.pendingCount, 0);
  await rejects(c.request('results.list', {}), 'DISCONNECTED');
  const again = client();
  try {
    assert.ok(again.connection > c.connection);
    assert.ok((await again.start()).capabilities.length);
  } finally {
    again.dispose();
  }
});

test('T11: an unsupported protocol version stops the connection', async () => {
  const c = fake('v2');
  await rejects(c.start(), 'UNSUPPORTED_PROTOCOL');
  assert.equal(c.state, 'closed');
});

test('a failed hello closes the connection, so the next use starts a new one', async () => {
  for (const [mode, code] of [['mute', 'TIMEOUT'], ['refuse', 'INTERNAL_ERROR'],
    ['null-hello', 'UNSUPPORTED_PROTOCOL'], ['ambiguous', 'DISCONNECTED']]) {
    const c = fake(mode, { timeoutMs: 300 });
    await rejects(c.start(), code);
    assert.ok(c.closed, `${mode}: the connection is closed`);
    assert.equal(c.closed?.code, code);
    assert.equal(c.pendingCount, 0);
    await rejects(c.request('results.list', {}), code);
  }
});

test('a broken frame or a partial last line is never a response', async () => {
  await rejects(fake('broken').start(), 'DISCONNECTED');
  const logs: string[] = [];
  const c = fake('partial', {}, logs);
  await c.start();
  await rejects(c.request('results.list', {}), 'DISCONNECTED');
  assert.ok(logs.some((l) => l.includes('without a newline were discarded')), logs.join('\n'));
});

test('a response over the limit closes the connection', async () => {
  await rejects(fake('big', { maxFrameBytes: 1000 }).start(), 'LIMIT_EXCEEDED');
});

test('T23: missing Python never receives a hello on its failed pipe', async (t) => {
  for (const role of [{}, { runner: '' }, { viewer: '' }, { uvm: '' }]) {
    let writes = () => 0;
    const c = client({ ...role, python: '/nonexistent/python3', spawn: (program, args, options) => {
      const child = spawn(program, args, options);
      if (child.stdin) {
        const write = t.mock.method(child.stdin, 'write', () => true);
        writes = () => write.mock.callCount();
      }
      return child;
    } });
    const failure = await rejects(c.start(), 'UNAVAILABLE');
    assert.match(failure.message, /Python was not found/);
    assert.equal(writes(), 0);
    assert.equal(c.pendingCount, 0);
    assert.equal(c.state, 'closed');
  }
});

test('T23: old Python is reported as unavailable', async () => {
  const logs: string[] = [];
  const old = await rejects(fake('old', {}, logs).start(), 'UNAVAILABLE');
  assert.match(old.message, /Python 3\.12 or later is required/);
  assert.doesNotMatch(old.message + logs.join('\n'), /private-sentinel/);
});

test('T35: raw stderr and unexpected response fields stay out of the log', async () => {
  const logs: string[] = [];
  const c = fake('noisy', {}, logs);
  try {
    await c.start();
    await rejects(c.request('results.open', {}), 'DISCONNECTED');
    assert.ok(logs.some((line) => line.includes('protocol 1 on Python 3.12.16')));
    assert.ok(logs.some((line) => line.includes('ignored a response')));
    assert.equal(logs.filter((line) => line.includes('diagnostics omitted')).length, 1);
    assert.doesNotMatch(logs.join('\n'), /private-sentinel/);
    assert.equal(logCode('INVALID_INPUT'), 'INVALID_INPUT');
    assert.equal(logCode('private-sentinel'), 'UNKNOWN');
  } finally {
    c.dispose();
  }
});

test('T35: the client log holds no parameters', async () => {
  const logs: string[] = [];
  const c = client({}, logs);
  try {
    await c.start();
    await rejects(c.request('results.open', { path: 'secret-token-value.json' }), 'INVALID_INPUT');
    assert.ok(!logs.join('\n').includes('secret-token-value'), logs.join('\n'));
  } finally {
    c.dispose();
  }
});
