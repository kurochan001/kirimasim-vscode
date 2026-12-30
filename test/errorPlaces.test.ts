import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { PlaceOwner, placeRows, placeText } from '../src/errorPlaces';
import { plain } from '../src/text';

const owner: PlaceOwner = {
  entry: { key: 'x', rootKey: 'a', rootName: 'b', path: 'result.json', state: 'open' },
  runId: 'r1', connection: 1,
};
const overview = { state: 'ok', sha256: 'a'.repeat(64), omitted: '13', rows: [
  { count: '23', file: 'rtl.sv', line: '2', scope: 'd.p', message: 'early', time: '10 ns' },
  { count: '2', scope: 'd.q', message: '[go](command:danger)', time: '45 ns' },
  { count: '1', file: 'x.sv', line: '3', message: 'token=hidden' },
] };

test('IO-02 places retain order, independent source/time capabilities and omitted reports', () => {
  const nodes = placeRows(owner, overview, true, plain);
  assert.equal(nodes.length, 4);
  const [first, second, last, warning] = nodes;
  assert.ok(first.type === 'place' && second.type === 'place' && last.type === 'place');
  assert.match(first.label, /23 reports.*10 ns.*rtl.sv:2.*d.p/);
  assert.ok(first.source && first.waveform);
  assert.ok(!second.source && second.waveform);
  assert.ok(last.source && !last.waveform);
  assert.equal(second.place.index, 1);
  assert.doesNotMatch(second.description, /command:/);
  assert.doesNotMatch(last.description, /hidden/);
  assert.match(warning.label, /13 more reports/);
  assert.match(placeRows(owner, { state: 'missing' }, false, plain)[0].label, /unknown/);
  assert.match(placeRows(owner, { state: 'invalid' }, false, plain)[0].label, /malformed/);
  assert.deepEqual(placeRows(owner, { ...overview, rows: [], omitted: '0' }, false, plain), []);
});

test('IO-06 full message stops when the attempt, result or connection changes', async () => {
  const [node] = placeRows({ ...owner, item: { itemId: 'a2' } }, overview, true, plain, 'out/result.json');
  assert.ok(node.type === 'place');
  assert.equal(node.place.result, 'out/result.json');
  const read = async (offset: number) => ({ runId: 'r1', itemId: 'a2', origin: 'results.jsonl:3',
    errorPlace: { ...overview.rows[0], message: offset ? 'end' : 'start', next: offset ? null : 65536 } });
  assert.match((await placeText(node, read, () => true, plain))!, /startend/);
  assert.equal(await placeText(node, async (offset) => ({ ...await read(offset), itemId: 'a3' }), () => true, plain), undefined);
  assert.equal(await placeText(node, async (offset) => ({ ...await read(offset),
    changed: { path: 'result.json', reason: 'edit' } }), () => true, plain), undefined);
  let current = true;
  assert.equal(await placeText(node, async (offset) => {
    current = false;
    return read(offset);
  }, () => current, plain), undefined);
});
