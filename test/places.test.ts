import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Level, Netlist, top } from '../src/netlist';
import { changed, checked, Layout, parse, Place, placed, placesFor, print, SCHEMA } from '../src/places';

const devices: Netlist = JSON.parse(readFileSync('test/fixtures/spice/devices.json', 'utf8'));
const whole = new Level(devices, top('devices.sp'));
const index = (level: Level, name: string) => level.sheet.elements.findIndex((e) => e.name === name);
const inside = (name: string) => new Level(devices, whole.inside(index(whole, name))!);
const at = (x: number, y: number, turn = 0, mirror = false): Place => ({ x, y, turn, mirror });
/** Every symbol of a level in a row. */
const row = ({ sheet }: Level) => ({ elements: sheet.elements.map((e, i) => e.terminals.length ? at(10 * i, 0) : null), ports: sheet.ports.map((_, i) => at(10 * i, 20, 1, true)) });
const file = (circuits: string) => `{"schema": "${SCHEMA}", "circuits": ${circuits}}`;

test('SPICE-12 the file has one line for each symbol, and reading it gives the same places', () => {
  const body = inside('X1');
  const layout = changed(changed(new Map(), '', placed(whole.circuit, whole.sheet, row(whole))), body.circuit.name, placed(body.circuit, body.sheet, row(body)));
  const text = print(layout);
  const lines = text.split('\n');
  assert.deepEqual(lines.slice(0, 6), ['{', `  "schema": "${SCHEMA}",`, '  "circuits": {', '    "": {', '      "elements": {', '        "VCC": {"x": 0, "y": 0},']);
  assert.ok(lines.includes('        "in": {"x": 0, "y": 20, "turn": 90, "mirror": true},'));
  assert.equal(lines.filter((line) => line.includes('"x":')).length, whole.sheet.elements.length - 1 + body.sheet.elements.length + body.sheet.ports.length,
    'the coupling has no symbol');
  assert.deepEqual(parse(text), layout);
  assert.equal(print(parse(text)), text);
  assert.deepEqual(placesFor(parse(text), body.circuit, body.sheet), row(body));
  assert.equal(print(new Map()), `{\n  "schema": "${SCHEMA}",\n  "circuits": {}\n}\n`);
});

test('SPICE-12 a file that is not understood is refused with the place of the error', () => {
  const element = (value: string) => file(`{"": {"elements": {"R1": ${value}}}}`);
  for (const [text, reason] of [
    ['', /JSON/], ['[]', /^the file is not an object$/], ['{"schema": "kirimasim.spice-layout/2", "circuits": {}}', /^schema is "kirimasim.spice-layout\/2", not /],
    [file('[]'), /^circuits is not an object$/], [file('{"": {"wires": []}}'), /^circuits\[""\] has the unknown entry "wires"$/],
    [element('[1, 2]'), /^circuits\[""\]\.elements\["R1"\] is not an object$/], [element('{"x": 1}'), /needs whole numbers x and y/],
    [element('{"x": 1.5, "y": 2}'), /needs whole numbers/], [element('{"x": 1e9, "y": 2}'), /up to 100000/], [element('{"x": 1, "y": 2, "turn": 45}'), /a turn other than/],
    [element('{"x": 1, "y": 2, "mirror": 1}'), /a mirror other than/], [element('{"x": 1, "y": 2, "note": ""}'), /the unknown entry "note"/],
    [file('{"": {"elements": {"r1": {"x": 1, "y": 2}, "R1": {"x": 3, "y": 4}}}}'), /\["R1"\] is there twice$/],
  ] as Array<[string, RegExp]>) {
    assert.throws(() => parse(text), (error: Error) => reason.test(error.message), `${text}: ${reason}`);
  }
  assert.equal(parse(`\ufeff${file('{}')}`).size, 0);
  // A name that JavaScript gives a meaning is a name like any other.
  assert.deepEqual(parse(file('{"__proto__": {"elements": {"constructor": {"x": 1, "y": 2}}}}')).get('__proto__')!.value.elements.get('constructor')!.value, at(1, 2));
});

test('SPICE-12 places follow the names of the netlist and not their order or case', () => {
  const layout = parse(file('{"AMPLIFIER": {"elements": {"x2": {"x": 1, "y": 2}, "gone": {"x": 9, "y": 9}}, "ports": {"OUT": {"x": 3, "y": 4}}}}'));
  const body = inside('X1');
  const places = placesFor(layout, body.circuit, body.sheet)!;
  assert.deepEqual(places.elements, body.sheet.elements.map((e) => e.name === 'X2' ? at(1, 2) : null));
  assert.deepEqual(places.ports, body.sheet.ports.map((port) => port === 'out' ? at(3, 4) : null));
  assert.equal(placesFor(layout, whole.circuit, whole.sheet), null, 'the top level is placed automatically');
  assert.equal(placesFor(parse(file('{"amplifier": {"elements": {"gone": {"x": 9, "y": 9}}}}')), body.circuit, body.sheet), null, 'and so is one of which nothing is left');
});

test('SPICE-12 a move drops names that are gone and keeps a port without a symbol on this sheet', () => {
  const body = inside('X1');
  const before = parse(file('{"amplifier": {"elements": {"gone": {"x": 9, "y": 9}}, "ports": {"low": {"x": 7, "y": 8}, "in": {"x": 0, "y": 0}}}}')).get('amplifier')!.value;
  assert.ok(!body.sheet.ports.includes('low') && body.circuit.ports.includes('low'), 'this instance ties the port to ground');
  const after = placed(body.circuit, body.sheet, row(body), before);
  assert.deepEqual([...after.elements.keys()], body.sheet.elements.map((e) => e.name.toLowerCase()));
  assert.deepEqual(after.ports.get('low')!.value, at(7, 8));
  assert.deepEqual(after.ports.get('in')!.value, row(body).ports[body.sheet.ports.indexOf('in')]);
});

test('SPICE-12 other circuits keep their places, and one without any is placed automatically', () => {
  const layout: Layout = parse(file('{"": {"elements": {"R1": {"x": 1, "y": 2}}}, "stage": {"ports": {"in": {"x": 3, "y": 4}}}}'));
  const next = changed(layout, 'stage');
  assert.deepEqual([...next.keys()], ['']);
  assert.equal(next.get(''), layout.get(''));
  assert.equal(layout.size, 2, 'the layout before stays for undo');
});

test('SPICE-12 only places for this very sheet are taken from the page', () => {
  const good = row(whole);
  assert.deepEqual(checked(structuredClone(good), whole.sheet), good);
  const other = (change: (places: { elements: unknown[]; ports: unknown[] }) => void) => {
    const places = structuredClone(good) as { elements: unknown[]; ports: unknown[] };
    change(places);
    return checked(places, whole.sheet);
  };
  for (const wrong of [undefined, null, [], {}, { elements: good.elements }]) { assert.equal(checked(wrong, whole.sheet), undefined); }
  assert.equal(other((p) => p.elements.pop()), undefined);
  assert.equal(other((p) => { p.ports.push(at(1, 1)); }), undefined);
  for (const wrong of [at(0.5, 1), at(1, 1e6), at(1, 1, 4), { ...at(1, 1), mirror: 1 }, 'R1']) { assert.equal(other((p) => { p.elements[1] = wrong; }), undefined, JSON.stringify(wrong)); }
  assert.equal(other((p) => { p.elements = p.elements.map(() => null); }), undefined, 'no place at all');
  assert.deepEqual(other((p) => { p.elements[1] = { ...at(1, 1), more: 'x' }; })!.elements[1], at(1, 1), 'and nothing else is written to the file');
});
