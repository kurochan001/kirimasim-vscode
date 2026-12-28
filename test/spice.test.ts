import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { probeOf } from '../src/netlist';
import { choose, find, follow, Level, library, Netlist, Place, Selection, Sheet, Step, top } from '../src/netlist';

interface Pin { index: number; at: [number, number]; net: string; flag?: boolean; text?: string }
/** `x` and `y` are the middle of the symbol. */
interface Drawn { element?: number; port?: string; x: number; y: number; pins: Pin[]; hidden: number[];
  texts: Array<{ text: string; net?: string; index?: number }> }
interface Drawing { width: number; height: number; symbols: Drawn[]; wires: Array<{ net: string; points: Array<[number, number]> }>;
  dots: object[]; names: Array<{ net: string; text: string }>; notes: Array<{ element: number; text: string }> }
interface Problem { type: string; element?: number; terminal?: number; port?: string; net?: string; nets?: string[] }

const code = (name: string) => require(join(resolve('.'), 'media', 'spice', name));
const { arrange } = code('arrange.js') as { arrange(sheet: Sheet, place: (graph: unknown) => Promise<unknown>): Promise<Drawing | string> };
const { compare, overlaps } = code('check.js') as { compare(drawing: Drawing, sheet: Sheet): Problem[];
  overlaps(drawing: Drawing): { covered: number; touching: number; slanted: number; struck: number } };
const ELK = require('elkjs/lib/elk-api.js');
const { Worker } = require('elkjs/lib/elk-worker.min.js');
const elk = new ELK({ workerFactory: (url: string) => new Worker(url) });
const draw = async (sheet: Sheet) => await arrange(sheet, (graph) => elk.layout(graph)) as Drawing;

/** The circuits that kirimaspice reported for the netlists beside them. scripts/check-spice.py compares them again. */
const fixture = (name: string): Netlist => JSON.parse(readFileSync(join('test', 'fixtures', 'spice', `${name}.json`), 'utf8'));
const NAMES = ['opamp_two_stage', 'gilbert_mixer', 'passive_filters', 'sram_2x2', 'devices'];
const levels = (netlist: Netlist): Level[] => [new Level(netlist, top('t.sp')),
  ...netlist.instances.map(({ path, circuit }) => new Level(netlist, [...top('t.sp'), { name: path, circuit, path }]))];
const devices = fixture('devices');
const named = (level: Level, name: string) => level.circuit.elements.findIndex((e) => e.name === name);

test('SPICE-02 every drawing agrees with its netlist, and nothing covers anything', async () => {
  for (const name of NAMES) {
    for (const { sheet, trail } of levels(fixture(name))) {
      const drawing = await draw(sheet);
      const at = `${name} ${trail[trail.length - 1].name}`;
      assert.deepEqual(compare(drawing, sheet), [], at);
      assert.deepEqual(overlaps(drawing), { covered: 0, touching: 0, slanted: 0, struck: 0 }, at);
      assert.equal(drawing.symbols.filter((s) => s.element !== undefined).length + drawing.notes.length, sheet.elements.length, at);
    }
  }
});

test('T43 a drawing without one of its wires, or with a wire beside its place, is refused', async () => {
  const { sheet } = levels(fixture('opamp_two_stage'))[0];
  const drawing = await draw(sheet);
  assert.ok(drawing.wires.length > 10);
  drawing.wires.forEach((wire, i) => {
    assert.ok(compare({ ...drawing, wires: drawing.wires.filter((w) => w !== wire) }, sheet).length, `wire ${i} left out`);
    const moved = { ...wire, points: wire.points.map(([x, y]) => [x + 3, y + 3] as [number, number]) };
    assert.ok(compare({ ...drawing, wires: drawing.wires.map((w) => w === wire ? moved : w) }, sheet).length, `wire ${i} moved`);
  });
});

test('T43 what else a drawing can get wrong has a name', async () => {
  const level = levels(devices)[0];
  const { sheet } = level;
  const drawing = await draw(sheet);
  const change = (element: number, to: (symbol: Drawn) => Drawn): Drawing =>
    ({ ...drawing, symbols: drawing.symbols.map((s) => s.element === element ? to(s) : s) });
  const [first, second] = [drawing.wires[0], drawing.wires.find((w) => w.net !== drawing.wires[0].net)!];
  const bridge = { net: '', points: [first.points[0], [second.points[0][0], first.points[0][1]], second.points[0]] as Array<[number, number]> };
  assert.ok(compare({ ...drawing, wires: [...drawing.wires, bridge] }, sheet).some((p) => p.type === 'joined'));
  assert.deepEqual(compare({ ...drawing, symbols: drawing.symbols.filter((s) => s.element !== 0) }, sheet), [{ type: 'element', element: 0 }]);
  assert.deepEqual(compare({ ...drawing, notes: [] }, sheet), [{ type: 'element', element: named(level, 'K1') }]);
  const e1 = named(level, 'E1');
  assert.deepEqual(compare(change(e1, (s) => ({ ...s, texts: s.texts.map((t) => t.index === 2 ? { ...t, net: 'b' } : t) })), sheet),
    [{ type: 'terminal', element: e1, terminal: 2 }]);
  const m1 = named(level, 'M1');
  assert.deepEqual(compare(change(m1, (s) => ({ ...s, pins: s.pins.slice(1) })), sheet), [{ type: 'terminal', element: m1, terminal: 0 }]);
  const inner = levels(devices)[1].sheet;
  const body = await draw(inner);
  assert.deepEqual(compare({ ...body, symbols: body.symbols.filter((s) => s.port !== 'in') }, inner), [{ type: 'port', port: 'in' }]);
});

test('SPICE-02 a bulk is left out only where a reader expects it', async () => {
  const level = levels(devices)[0];
  const drawing = await draw(level.sheet);
  const symbol = (name: string) => drawing.symbols.find((s) => s.element === named(level, name))!;
  assert.deepEqual(symbol('M1').hidden, [3], 'tied to the source');
  assert.ok(symbol('M2').pins.some((p) => p.index === 3 && p.net === '0'), 'the bulk of a p type at ground is drawn');
  assert.deepEqual(symbol('Q2').hidden, [3], 'the substrate at the lowest voltage');
  const hide = { ...drawing, symbols: drawing.symbols.map((s) => s === symbol('M2') ? { ...s, pins: s.pins.filter((p) => p.index !== 3), hidden: [3] } : s) };
  assert.deepEqual(compare(hide, level.sheet), [{ type: 'terminal', element: named(level, 'M2'), terminal: 3 }]);
});

test('SPICE-02 an amplifier has its load above its pair above its tail', async () => {
  const level = levels(fixture('opamp_two_stage'))[0];
  const drawing = await draw(level.sheet);
  const y = (name: string) => drawing.symbols.find((x) => x.element === named(level, name))!.y;
  assert.equal(y('M3'), y('M4'));
  assert.equal(y('M1'), y('M2'));
  assert.ok(y('M3') < y('M1') && y('M1') < y('M5'));
});

test('SPICE-02 the same circuit always gets the same drawing', async () => {
  const { sheet } = levels(fixture('gilbert_mixer'))[0];
  assert.deepEqual(await draw(sheet), await draw(sheet));
});

test('SPICE-02 two long names of nets that shorten to the same text are written out', async () => {
  const netlist = structuredClone(fixture('passive_filters'));
  const long = (middle: string) => `the_first_part_${middle}_the_last_part`;
  for (const e of netlist.circuits[0].elements) {
    for (const terminal of e.terminals) { terminal.net = { n1: long('a'), n2: long('b') }[terminal.net] ?? terminal.net; }
  }
  const { sheet } = levels(netlist)[0];
  const drawing = await draw(sheet);
  assert.deepEqual(compare(drawing, sheet), []);
  assert.ok([long('a'), long('b')].every((name) => drawing.names.some(({ text }) => text === name)));
});

test('SPICE-02 the layout can end with a word instead of a drawing', async () => {
  assert.equal(await arrange(levels(devices)[0].sheet, async () => 'timeout'), 'timeout');
});

const X1: Step = { name: 'X1', circuit: 2, path: 'x1' };

test('SPICE-02 a body is shown with its nets and with their names in the results', () => {
  const level = new Level(devices, new Level(devices, top('devices.sp')).inside(named(levels(devices)[0], 'X1'))!);
  assert.deepEqual(level.trail[1], X1);
  // Its third port is tied to ground outside, and vcc is global.
  assert.deepEqual(level.sheet.ports, ['in', 'out']);
  assert.deepEqual(level.sheet.names, [['in', 'a'], ['mid', 'x1.mid'], ['q', 'x1.q']]);
  assert.deepEqual(level.sheet.rails, [['q', 2]]);
  const stage = new Level(devices, level.inside(0)!);
  assert.equal(stage.trail[2].path, 'x1.x1');
  assert.deepEqual(stage.sheet.rails, [['vcc', 5]]);
  assert.equal(level.inside(named(level, 'Rb')), undefined, 'a resistor has no body');
});

test('SPICE-02 an update keeps the level as long as it exists', () => {
  const trail = [...top('devices.sp'), X1];
  const moved = structuredClone(devices);
  moved.circuits[0].elements.reverse();
  assert.deepEqual(follow(moved, trail).trail, trail);
  moved.circuits[0].elements = moved.circuits[0].elements.filter((e) => e.name !== 'X1');
  assert.deepEqual(follow(moved, trail).trail, trail.slice(0, 1));
});

test('SPICE-02 a file that only defines subcircuits offers them', () => {
  assert.deepEqual(library(devices), []);
  const cells = structuredClone(devices);
  cells.circuits[0].elements = [];
  cells.instances = [];
  assert.deepEqual(library(cells), [{ name: 'stage', elements: 2 }, { name: 'amplifier', elements: 4 }]);
  const trail = choose(cells, top('cells.sp'), 'amplifier')!;
  const level = new Level(cells, trail);
  assert.deepEqual(level.sheet.ports, ['in', 'out', 'low'], 'nothing is known of the outside');
  assert.deepEqual(level.sheet.names, []);
  assert.deepEqual(follow(cells, trail).trail, trail);
  const inner = level.inside(0)!;
  assert.equal(inner[2].path, undefined);
  assert.equal(new Level(cells, inner).circuit.name, 'stage');
  assert.equal(choose(cells, top('cells.sp'), 'other'), undefined);
});

test('SPICE-03 a selection has names in the results, and each of them leads back to it', () => {
  const [whole] = levels(devices);
  const inner = new Level(devices, [...top('devices.sp'), X1]);
  const stage = new Level(devices, inner.inside(0)!);
  const of = (level: Level, name: string, terminal?: string) => {
    const element = named(level, name);
    const { terminals } = level.circuit.elements[element];
    return { element, ...(terminal === undefined ? {} : { terminal: terminals.findIndex((t) => t.name === terminal) }) };
  };
  assert.deepEqual(whole.signals({ net: 'a' }), [['v(a)']]);
  assert.deepEqual(inner.signals({ net: 'mid' }), [['v(x1.mid)']]);
  assert.deepEqual(inner.signals({ net: 'in' }), [['v(a)']], 'a port is the net outside');
  assert.deepEqual(stage.signals({ net: 'vcc' }), [['v(vcc)']]);
  assert.deepEqual(whole.signals({ net: '0' }), []);
  assert.deepEqual(whole.signals(of(whole, 'Rpar')).slice(0, 1), [['i(Rpar)']]);
  assert.deepEqual(whole.signals(of(whole, 'Q1')), [['i(Q1)'], ['i(Q1:c)', 'i(Q1:b)', 'i(Q1:e)']]);
  assert.deepEqual(whole.signals(of(whole, 'M1', 'd')), [['i(M1:d)'], ['v(d)']], 'the voltage, if no current was recorded');
  assert.deepEqual(whole.signals(of(whole, 'M1', 's')), [['i(M1:s)']]);
  assert.deepEqual(inner.signals(of(inner, 'Rb'))[0], ['i(x1.Rb)']);
  const cells = new Level(devices, [...top('devices.sp'), { name: 'stage', circuit: 1 }]);
  assert.deepEqual([cells.signals({ net: 'in' }), cells.signals({ element: 0 })], [[], []], 'without an instance nothing was simulated');

  for (const level of levels(devices)) {
    // An instance deeper down has its full path in the name of its step here, so only the last step is compared.
    const path = level.trail.at(-1)!.path;
    for (const [element, { name, terminals }] of level.circuit.elements.entries()) {
      for (const selection of [{ element }, ...terminals.map((_, terminal) => ({ element, terminal }))]) {
        const [[signal]] = level.signals(selection);
        const back = find(devices, 'devices.sp', signal.toUpperCase().replace(/^I/, 'i'));
        assert.deepEqual([back?.trail.at(-1)!.path, back?.selection], [path, selection], `${path} ${name} ${signal}`);
      }
    }
    for (const net of new Set(level.sheet.elements.flatMap((e) => e.terminals.map((t) => t.net)))) {
      const [[signal] = []] = level.signals({ net });
      const back = signal && find(devices, 'devices.sp', signal);
      if (back) { assert.deepEqual(new Level(devices, back.trail).signals(back.selection), [[signal]]); } else { assert.equal(net, '0'); }
    }
  }
  // All of them at once, for the values on the drawing
  for (const level of levels(devices)) {
    const wanted = level.quantities();
    const nets = new Set([...level.sheet.ports, ...level.sheet.elements.flatMap((e) => e.terminals.map((t) => t.net))]);
    assert.equal(wanted.length, [...nets].filter((net) => net !== '0').length + level.circuit.elements.reduce((sum, e) => sum + 1 + e.terminals.length, 0));
    for (const { name, ...selection } of wanted) { assert.equal(level.signals(selection)[0][0], name); }
  }
  assert.deepEqual(cells.quantities(), []);
  for (const signal of ['v(nowhere)', 'v(x1.nowhere)', 'i(x9.r1)', 'frequency', 'v()', '@m1[go]', 'v(0)']) {
    assert.equal(find(devices, 'devices.sp', signal), undefined, signal);
  }
});

test('S5 operating values keep their terminal, device family and instance distinct', () => {
  const [whole] = levels(devices);
  const mos = { element: named(whole, 'M1') };
  const inner = new Level(devices, [...top('devices.sp'), X1]);
  const stage = new Level(devices, inner.inside(0)!);
  const bjt = { element: named(stage, 'Q1') };
  const actual = (level: Level, selection: Selection) => Object.fromEntries(level.operating(selection).map(({ parameter, name, unit }) => [parameter, [name, unit]]));
  assert.deepEqual(actual(whole, mos).gm, ['@m1[gm]', 'S']);
  assert.deepEqual(actual(whole, mos).vth, ['v(@m1[vth])', 'V']);
  assert.deepEqual(actual(whole, mos).cgb, ['@m1[cgb]', 'F']);
  assert.deepEqual(actual(stage, bjt).vce, ['v(@x1.x1.q1[vce])', 'V']);
  assert.equal(actual(stage, bjt).gds, undefined);
  assert.equal(actual(whole, { element: named(whole, 'J1') }).gmb, undefined);
  assert.deepEqual(whole.operating({ ...mos, terminal: 0 }), []);
  assert.deepEqual(whole.operating({ element: named(whole, 'Rpar') }), []);
  assert.deepEqual(whole.quantities(mos).slice(whole.quantities().length), whole.operating(mos));
  for (const level of levels(devices)) {
    for (const [element] of level.circuit.elements.entries()) {
      for (const { name } of level.operating({ element })) {
        const back = find(devices, 'devices.sp', name.toUpperCase());
        assert.deepEqual([back?.trail.at(-1)?.path, back?.selection], [level.trail.at(-1)?.path, { element }], name);
        assert.equal(probeOf([[name]]), name.startsWith('v(') ? name.slice(2, -1) : name);
      }
    }
  }
  for (const bad of ['@m1[gpi]', '@q1[vbe]', 'v(@m1[gm])', '@r1[gm]', '@m1[gm] --set', '@m1[gm]\n', '@x1..m1[gm]']) {
    assert.equal(probeOf([[bad]]), undefined, bad);
  }
});

/** The text that a place marks in the fixture. */
const word = ({ file, line, column }: Place) => {
  const text = readFileSync(join('test', 'fixtures', 'spice', devices.files[file].path), 'utf8').split('\n')[line - 1];
  return /^[^\s,()=]*/.exec(text.slice(column! - 1))![0];
};

test('SPICE-03 a selection marks its words in the netlist', () => {
  const level = levels(devices)[0];
  const words = (selection: Selection) => level.places(selection).map(word);
  const m1 = named(level, 'M1');
  assert.deepEqual(words({ element: m1 }), ['M1']);
  assert.deepEqual(words({ element: m1, terminal: 0 }), ['d']);
  assert.deepEqual(words({ net: 'j' }), ['j', 'j']);
  level.sheet.elements.forEach((element, e) => {
    assert.deepEqual(words({ element: e }), [element.name]);
    element.terminals.forEach(({ net }, terminal) => assert.deepEqual(words({ element: e, terminal }), [net]));
  });
  const body = levels(devices)[1];
  assert.deepEqual(body.places({ net: 'in' }).map(word), ['in', 'in'], 'a port has the name of the body');
});

test('SPICE-03 a selection that the page made up is refused', () => {
  const level = levels(devices)[0];
  assert.ok(level.has({ net: 'a' }) && level.has({ element: 0, terminal: 1 }));
  for (const wrong of [{ net: 'nowhere' }, { element: -1 }, { element: 0.5 }, { element: 99 }, { element: 0, terminal: 2 }]) {
    assert.equal(level.has(wrong), false, JSON.stringify(wrong));
  }
});

test('SPICE-03 a place in the netlist selects a terminal, or the element of its lines', () => {
  const level = levels(devices)[0];
  const lines = readFileSync('test/fixtures/spice/devices.sp', 'utf8').split('\n');
  const line = lines.findIndex((text) => text.startsWith('M1 ')) + 1;
  const end = (place: Place) => place.column! + word(place).length;
  const at = (row: number, column: number, file = 0) => level.at(file, row, column, end);
  const m1 = named(level, 'M1');
  assert.deepEqual(at(line, 1), { element: m1 });
  assert.deepEqual(at(line, 4), { element: m1, terminal: 0 });
  assert.deepEqual(at(line, 7), { element: m1, terminal: 1 });
  assert.deepEqual(at(line, 15), { element: m1 });
  assert.deepEqual(at(line + 1, 5), { element: m1 }, 'its continuation line');
  assert.equal(at(1, 1), undefined);
  assert.equal(at(line, 1, 1), undefined, 'the same line of another file');
});

test('S5 kirimaspice records a current by the name of its element', () => {
  assert.deepEqual([[['i(R1)']], [['i(x1.M3)'], ['i(x1.M3:d)']], [['i(x1.M3:d)', 'i(x1.M3)']], [['v(a)']], [[]], [], [['i(a b)']], [['i(a(b)']]].map(probeOf),
    ['i(r1)', 'i(x1.m3)', 'i(x1.m3)', undefined, undefined, undefined, undefined, undefined]);
});
