import { strict as assert } from 'node:assert';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { ServiceClient } from '../src/client';
import { instanceOf, lineMarks, PLACED, sameSource } from '../src/marks';
import { ListItem, ListResult, OpenResult } from '../src/protocol';
import { plain } from '../src/text';

const ROOT = resolve(__dirname, '../..');
const client = new ServiceClient({ python: 'python3', script: resolve(ROOT, 'service/main.py'), root: ROOT, maxFrameBytes: 1 << 20, timeoutMs: 30_000 });
before(() => client.start());
after(() => client.dispose());

async function marked(path: string, instance: string): Promise<{ [line: number]: string }> {
  const { runId, viewCounts } = await client.request<OpenResult>('results.open', { path });
  const items: ListItem[] = [];
  for (const view of PLACED.filter((name) => viewCounts?.[name])) {
    items.push(...(await client.request<ListResult>('results.list', { runId, view, filter: { instance }, limit: 500 })).items);
  }
  return Object.fromEntries(lineMarks(items, items[0], undefined, plain).map(({ line, status, text }) => [line, `${status}: ${text}`]));
}

test('UI-06: each line of the source gets its counts in one short text', async () => {
  assert.deepEqual(await marked('docs/example/coverage.json', 'coverage_demo'), {
    6: 'neutral: line unmeasured',
    21: 'covered: coverage_demo · line 1', 22: 'covered: line 1', 23: 'covered: line 1',
    24: 'partial: line 1, 1, 1 · branch true: 1, false: 0', 25: 'zero: line 0',
    26: 'covered: line 1', 27: 'covered: line 1', 28: 'covered: line 1',
  });
  // An outcome of an expression, or a state, does not say whether the line ran.
  const control = await marked('docs/example/control-coverage.json', 'control');
  assert.equal(control[6], 'neutral: fsm 5/9');
  assert.match(control[10], /expression 6\/9/);
  assert.deepEqual(await marked('docs/example/runs/example/idle.json', 'tb.dut'), { 12: 'zero: tb.dut · cover 0', 13: 'zero: cover 0' });
  const toggle = await marked('docs/example/toggle.json', 'toggle_demo');
  assert.deepEqual([3, 4, 6, 7].map((line) => toggle[line]), ['covered: toggle 1/1', 'partial: toggle 2/4', 'zero: toggle 0/1', 'neutral: toggle unmeasured']);
});

test('UI-06: marks keep to the file and instance of the selected item and name them', () => {
  const at = (fields: object): ListItem => ({ itemId: 'p1', category: 'code', kind: 'line', instance: 'tb.a', arm: '', count: '2',
    status: 'executed', file: 'c.json', source: [0, 3, 5], ordinal: '0', ...fields });
  const own = at({});
  assert.deepEqual([{}, { source: [1, 3, 5] }, { file: 'd.json' }, { source: undefined }].map((f) => sameSource(at(f), own)),
    [true, false, false, false]);
  // The full name of a cover statement ends with its label. A dot in an escaped identifier separates nothing.
  assert.deepEqual([own, at({ instance: '' }), ...['tb.g[0].cp', 'tb.\\u.x .cp', 'cp', 'tb.\\c.p '].map((name) => at({ instance: undefined, name }))].map(instanceOf),
    ['tb.a', undefined, 'tb.g[0]', 'tb.\\u.x ', undefined, 'tb']);
  const many = Array.from({ length: 60 }, (_, i) => at({ source: [0, 3, 60 - i], count: String(i) }));
  const [mark, cover] = lineMarks([...many, at({ category: undefined, kind: 'cover-property', source: [0, 9, 0], count: undefined,
    attempts: '4', successes: '0', vacuous: '0' }), at({ source: [0, 0, 0] })], at({ instance: 'tb.\n```a' }), 'Partial measurements (time-limit)', plain);
  assert.equal(mark.status, 'partial');
  assert.match(mark.text, /^tb\. ```a · Partial measurements \(time-limit\) · line 59, 58, .{140,160}…$/);
  assert.deepEqual(mark.details.slice(0, 3), ['Counts of tb. ```a', 'Partial measurements (time-limit)', '1: line · Count 59']);
  assert.equal(mark.details.at(-1), '20 more');
  assert.deepEqual(cover, { line: 9, status: 'zero', text: 'cover 0',
    details: ['Counts of tb. ```a', 'Partial measurements (time-limit)', '-: cover-property · 4 attempts · 0 successes · 0 vacuous'] });
});
