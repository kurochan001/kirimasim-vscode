import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { runFields } from '../src/format';
import { Measure, measureRows, recordedMeasures } from '../src/spiceMeasures';

const plain = (message: string, ...args: unknown[]) => message.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)]));
const half: Measure = { name: 'half', analysis: 'tran', value: 9.190123456789e-7, more: { at: 1e-3 } };
const none: Measure = { name: 'none', analysis: 'ac', value: null, error: 'No crossing' };

test('S5 a measure is a row with its value, its condition and what belongs to it', () => {
  const swept: Measure = { name: 'a', analysis: 'dc', value: 0, outer: { name: 'V2', value: 2.5 }, step: { name: 'r', value: 1000 }, temperature: 85 };
  assert.deepEqual(measureRows([half, none, swept, { name: 'b', analysis: 'param', value: null }], plain), [
    { name: 'half', analysis: 'TRAN', value: '9.19012e-7', exact: '9.190123456789e-7', of: '', more: 'at = 0.001' },
    { name: 'none', analysis: 'AC', value: 'failed', of: '', more: 'No crossing' },
    { name: 'a', analysis: 'DC', value: '0', exact: '0', of: 'r = 1000, V2 = 2.5, 85 °C', more: '' },
    { name: 'b', analysis: 'PARAM', value: 'failed', of: '', more: '' }]);
  const written = (value: number) => measureRows([{ ...half, value }], plain)[0].value;
  assert.deepEqual([3.5836512e-5, -0.001, 0.000999999999, 999999.4, -1e6, 4.7e12, 1e300].map(written), ['3.58365e-5', '-0.001', '0.001', '999999', '-1e6', '4.7e12', '1e300']);
});

test('S5 a record without a readable report shows no measures, and says why if it knows', () => {
  assert.deepEqual(recordedMeasures({ measures: [half], measuresTotal: 5 }), { list: [half], total: 5 });
  assert.deepEqual(recordedMeasures({ reportRefused: 'changed' }), { list: [], refused: 'changed' });
  for (const measures of [undefined, {}, [1], [{ ...half, value: '1' }], [{ ...half, more: { at: 'x' } }], [{ ...half, step: { name: 'r' } }], [{ ...half, temperature: null }]]) {
    assert.equal(recordedMeasures({ measures }), undefined, JSON.stringify(measures));
  }
});

test('S5 the details of a run count its measures', () => {
  const of = (opened: object) => Object.fromEntries(runFields({ kind: 'execution', path: 'runs/r', rootName: 'r', opened: { operation: 'spice', netlist: 'a.sp', ...opened } as never }, plain)).Measures;
  assert.deepEqual([of({}), of({ measures: [] }), of({ measures: [half] }), of({ measures: [half, none] }), of({ measures: [half, none], measuresTotal: 2000 }), of({ reportRefused: 'x' })],
    [undefined, 'none', '1', '2, 1 failed', '2000', 'not obtained']);
});
