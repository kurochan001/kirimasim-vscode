import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { InputBoxOptions, QuickPickItem, QuickPickOptions } from 'vscode';
import { ServiceError } from '../src/protocol';
import type { Given } from '../src/spiceControl';
import { changeSettings, isPresent, Present } from '../src/spiceSettings';
import { plain } from '../src/text';

const present: Present = {
  types: { METHOD: { type: 'word', values: ['auto', 'trap', 'be'] }, TSTOP: { type: 'number', unit: 's' }, RELTOL: { type: 'number' }, ADAPTIVE_STEP: { type: 'boolean' }, ITL5: { type: 'integer' } },
  settings: { METHOD: 'auto', TSTOP: 4e-3, RELTOL: 1e-3, ADAPTIVE_STEP: false, ITL5: null }, elements: {},
};
const values: { [name: string]: number } = { V1: 5, 'X1.R1': 4700 };
const refusal = (message: string) => new ServiceError({ code: 'REFUSED', message, retryable: false });

/** Plays a user: each step picks the item that contains a text, or types one. `undefined` is Escape. */
async function play(steps: Array<string | undefined>, apply: (group: Given) => Promise<void> = async () => undefined) {
  const lists: string[][] = [];
  const boxes: InputBoxOptions[] = [];
  const groups: Given[] = [];
  const reasons: string[] = [];
  const read: string[][] = [];
  await changeSettings({
    showQuickPick: async <T extends QuickPickItem>(items: readonly T[], options: QuickPickOptions) => {
      lists.push([options.title!, ...items.map(({ label, description }) => `${label}${description ? ` | ${description}` : ''}`)]);
      assert.ok(steps.length, 'one question too many');
      const step = steps.shift();
      const found = items.find(({ label }) => step !== undefined && label.includes(step));
      assert.ok(step === undefined || found, `${step} is not among ${lists.at(-1)!.join(', ')}`);
      return found;
    },
    showInputBox: async (options) => { boxes.push(options); assert.ok(steps.length, 'one question too many'); return steps.shift(); },
  }, plain, async (elements) => {
    read.push([...elements]);
    const missing = elements.find((name) => !(name in values));
    if (missing) { throw refusal(`the circuit has no element ${missing}`); }
    return { ...present, elements: Object.fromEntries(elements.map((name) => [name, values[name]])) };
  }, async (group) => { groups.push(group); await apply(group); }, (error) => reasons.push(error.body.message));
  assert.deepEqual(steps, [], 'every step was asked for');
  return { lists, boxes, groups, reasons, read };
}

test('SPICE-08 several settings and elements change together', async () => {
  const { lists, boxes, groups, reasons } = await play(['METHOD', 'be', 'RELTOL', '1e-4', 'ADAPTIVE_STEP', 'on', 'Source or Resistor', 'X1.R1', '10k', 'Apply 4 Changes']);
  assert.deepEqual(groups, [{ settings: { METHOD: 'be', RELTOL: 1e-4, ADAPTIVE_STEP: true }, elements: { 'X1.R1': 1e4 } }]);
  assert.deepEqual(reasons, []);
  assert.deepEqual(lists[0], ['Settings of the Simulation', '$(add) Source or Resistor…', 'METHOD | auto', 'TSTOP | 4 ms', 'RELTOL | 0.001', 'ADAPTIVE_STEP | off', 'ITL5 | not set']);
  assert.deepEqual(lists[1], ['METHOD', 'auto | present value', 'trap', 'be']);
  assert.deepEqual(lists.at(-1), ['Settings of the Simulation', '$(check) Apply 4 Changes | METHOD be, RELTOL 0.0001, ADAPTIVE_STEP on, X1.R1 10 kΩ', 'X1.R1 | 4.7 kΩ → 10 kΩ', '$(add) Source or Resistor…',
    'METHOD | auto → be', 'TSTOP | 4 ms', 'RELTOL | 0.001 → 0.0001', 'ADAPTIVE_STEP | off → on', 'ITL5 | not set']);
  assert.deepEqual(boxes.map(({ title, value }) => [title, value]), [['RELTOL', '0.001'], ['Settings of the Simulation', undefined], ['X1.R1', '4700']]);
  const { validateInput, prompt } = boxes[2];
  assert.match(prompt!, /in Ω/);
  assert.deepEqual(await Promise.all(['', '2.5k', '2.5 kΩ', 'much'].map(async (text) => !!await validateInput!(text))), [false, false, false, true]);
});

test('SPICE-08 nothing changes before the group is applied, and a value that is set back is no change', async () => {
  assert.deepEqual((await play([undefined])).groups, []);
  assert.deepEqual((await play(['RELTOL', '1e-4', undefined])).groups, []);
  const { lists, groups } = await play(['RELTOL', '1e-4', 'RELTOL', '1m', 'ITL5', undefined, 'TSTOP', '', 'METHOD', undefined, undefined]);
  assert.deepEqual(groups, []);
  assert.ok(lists.at(-1)!.every((item) => !/Apply|→/.test(item)), lists.at(-1)!.join(', '));
  const { boxes } = await play(['ITL5', '7', undefined]);
  assert.deepEqual(await Promise.all(['5000', '5k', '1.5'].map(async (text) => !!await boxes[0].validateInput!(text))), [false, false, true]);
});

test('SPICE-08 a refused group and an unknown element can be corrected', async () => {
  const first = await play(['Source or Resistor', 'R9', 'Source or Resistor', ' V1 ', '3.3', 'Apply 1 Change']);
  assert.deepEqual([first.groups, first.reasons, first.read], [[{ elements: { V1: 3.3 } }], ['the circuit has no element R9'], [[], ['R9'], [], ['V1']]]);
  let refuse = true;
  const second = await play(['TSTOP', '1u', 'Apply 1 Change', 'TSTOP', '8m', 'Apply 1 Change'], async () => { if (refuse) { refuse = false; throw refusal('TSTOP must be later'); } });
  assert.deepEqual([second.groups, second.reasons], [[{ settings: { TSTOP: 1e-6 } }, { settings: { TSTOP: 8e-3 } }], ['TSTOP must be later']]);
  assert.equal(second.boxes[1].value, '0.000001', 'the box keeps what was typed');
  // An error of another kind, such as the end of the service, ends the dialog.
  await assert.rejects(play(['RELTOL', '1u', 'Apply 1 Change'], async () => { throw new ServiceError({ code: 'UNAVAILABLE', message: 'gone', retryable: false }); }), /gone/);
});

test('T51 settings of the wrong form are refused', () => {
  assert.ok(isPresent(present) && isPresent({ ...present, elements: values }));
  for (const wrong of [undefined, {}, { ...present, types: [] }, { ...present, types: { METHOD: {} } }, { ...present, settings: { METHOD: {} } }, { ...present, elements: undefined }, { ...present, elements: { V1: '5' } }]) {
    assert.ok(!isPresent(wrong), JSON.stringify(wrong));
  }
});
