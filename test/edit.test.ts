import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { apply, difference, editable, Editor, inverse, KINDS, leftovers, Pin, Plan, Refusal } from '../src/edit';
import { Level, Netlist, top } from '../src/netlist';

/** kirimaspice reported the circuit for this text. scripts/check-spice.py compares it again. */
const TEXT = readFileSync(join('test', 'fixtures', 'spice', 'editing.sp'), 'utf8');
const netlist: Netlist = JSON.parse(readFileSync(join('test', 'fixtures', 'spice', 'editing.json'), 'utf8'));
const whole = new Level(netlist, top('editing.sp'));
const element = (level: Level, name: string) => level.circuit.elements.findIndex((e) => e.name === name);
const body = new Level(netlist, whole.inside(element(whole, 'X1'))!);
const editor = new Editor(whole, TEXT);
const inner = new Editor(body, TEXT);
/** A terminal as `R1:+`. */
const pin = (name: string, level = whole): Pin => {
  const [e, t] = name.split(':');
  const index = element(level, e);
  return { element: index, terminal: level.circuit.elements[index].terminals.findIndex((x) => x.name === t) };
};

/** The lines that an edit takes away and those that it brings. All others stay as they are, in their order. */
function changed(plan: Plan): { old: string[]; now: string[] } {
  const next = apply(TEXT, plan.edits);
  assert.equal(apply(next, inverse(TEXT, plan.edits)), TEXT, 'the text comes back');
  const [before, after] = [TEXT.split('\n'), next.split('\n')];
  const [old, now] = [before.filter((l) => !after.includes(l)), after.filter((l) => !before.includes(l))];
  assert.deepEqual(before.filter((l) => !old.includes(l)), after.filter((l) => !now.includes(l)));
  return { old, now };
}
const now = (plan: Plan) => changed(plan).now;
const refuses = (reason: string, subject: string, act: () => unknown) =>
  assert.throws(act, (error) => error instanceof Refusal && error.reason === reason && error.subject === subject, `${reason} ${subject}`);
const nets = ({ circuits }: Plan, name: string, circuit = 0) => circuits[circuit].elements.find((e) => e.name === name)!.terminals.map((t) => t.net);

test('SPICE-12 a lone terminal takes the name of the net as the netlist writes it, on either side of the wire', () => {
  for (const plan of [editor.connect(pin('R5:-'), pin('R1:-')), editor.connect(pin('R1:-'), pin('R5:-'))]) {
    assert.deepEqual(now(plan), ['R5 out Mid 1k']);
    assert.deepEqual(nets(plan, 'R5'), ['out', 'mid']);
  }
  assert.equal(editor.question(pin('R1:-'), pin('R5:-')), undefined);
  assert.deepEqual(now(editor.connect(pin('R5:-'), { net: '0' })), ['R5 out 0 1k'], 'the first of its names, 0 or GND');
  assert.deepEqual(now(editor.connect(pin('R5:-'), { net: 'vcc' })), ['R5 out VCC 1k']);
});

test('SPICE-12 joining two nets asks first, and one name is kept', () => {
  const ask = (from: string, to: string, level = whole) => new Editor(level, TEXT).question(pin(from, level), pin(to, level));
  assert.deepEqual(ask('R1:-', 'D1:a'), { net: 'mid', other: 'out', kept: 'out', ports: [] });
  assert.deepEqual(ask('D1:a', 'VCC:+'), { net: 'out', other: 'vcc', kept: 'vcc', ports: [] }, 'a global net before any other');
  assert.deepEqual(ask('VCC:+', 'D1:k'), { net: 'vcc', other: '0', kept: '0', ports: ['vcc'] }, 'ground before everything');
  assert.deepEqual(ask('M1:g', 'M1:d', body), { net: 'a', other: 'y', kept: 'y', ports: ['a'] });
  assert.equal(ask('R1:-', 'C1:+'), undefined, 'the same net');
  const joined = editor.connect(pin('R1:-'), pin('D1:a'));
  assert.deepEqual(now(joined), ['R1 in out 1k     ; 抵抗 R1 mid', 'r2 out gnd 2k', '  C1 out 0 1p IC=0', 'M1 out out 0 0 NCH W=2u']);
  assert.ok(!joined.circuits[0].elements.some((e) => e.terminals.some((t) => t.net === 'mid')));
  assert.deepEqual(now(editor.connect(pin('R1:-'), pin('D1:a'), 'move')), ['R1 in out 1k     ; 抵抗 R1 mid']);
  refuses('same', 'mid', () => editor.connect(pin('R1:-'), pin('M1:g')));
});

test('SPICE-12 disconnecting gives a name that nothing in the netlist uses', () => {
  assert.deepEqual(now(editor.disconnect(pin('M1:g'))), ['M1 out n1 0 0 NCH W=2u']);
  const text = TEXT.replace('.end\n', '.print v(N1) v(n2)\n.end\n');
  assert.equal(apply(text, new Editor(whole, text).disconnect(pin('M1:g')).edits), text.replace('M1 out mid', 'M1 out n3'));
  const alone = pin('V2:+');
  const next = new Editor(new Level({ ...netlist, circuits: editor.disconnect(alone).circuits }, top('t')), apply(TEXT, editor.disconnect(alone).edits));
  refuses('alone', 'n1', () => next.disconnect(alone));
  assert.deepEqual(now(inner.disconnect(pin('M1:g', body))), ['M1 y n1 0 0 NCH W={w} L={l}'], 'also the only terminal at a port');
});

test('SPICE-12 deleting takes the lines of the element, and leaves comments between them', () => {
  const plan = editor.remove(element(whole, 'M1'));
  assert.deepEqual(changed(plan), { now: [], old: ['M1 out mid 0 0 NCH W=2u', '+ L=1u ; length', '+ AD=1p AS=1p'] });
  assert.equal(plan.circuits[0].elements.length, netlist.circuits[0].elements.length - 1);
  assert.deepEqual(changed(editor.remove(element(whole, 'V2'))).old, ['V2\tin\tGND\tPULSE( 0 1 1n 1n', '+ 1n 5n', '+ 10n ) $ pulse']);
  const last = 'title\nR1 a 0 1\nR2 a 0 1';
  const place = (line: number, column: number) => ({ file: 0, line, column });
  const two: Netlist = { ...netlist, circuits: [{ name: '', ports: [], models: [], elements: [2, 3].map((line) => ({ name: `R${line - 1}`, kind: 'resistor',
    location: place(line, 1), end: place(line, 9), terminals: [{ name: '+', net: 'a', location: place(line, 4) }, { name: '-', net: '0', location: place(line, 6) }] })) }] };
  const short = new Editor(new Level(two, top('t')), last);
  assert.equal(apply(last, short.remove(1).edits), 'title\nR1 a 0 1\n');
  assert.equal(apply(last, short.add({ kind: 'capacitor', value: '1p' }).edits), `${last}\nC1 n1 n2 1p`, 'a last line without an end');
});

test('SPICE-12 a value changes where it differs, over continuation lines and comments', () => {
  const value = (name: string, text: string) => editor.value(element(whole, name), text);
  assert.deepEqual(now(value('R1', ' 4k7 ')), ['R1 in Mid 4k7     ; 抵抗 R1 mid']);
  assert.deepEqual(now(value('M1', 'W=2u L=1u AD=1p AS=2p')), ['+ AD=1p AS=2p']);
  assert.deepEqual(now(value('M1', 'W=3u L=2u AD=1p AS=1p')), ['M1 out mid 0 0 NCH W=3u', '+ L=2u ; length'], 'words on two lines');
  assert.deepEqual(now(value('M1', 'W=2u L=1u M=2 AD=1p AS=1p')), ['+ M=2 AD=1p AS=1p'], 'a new word');
  assert.deepEqual(now(value('V2', 'PULSE( 0 1 1n 1n 1n 5n 12n )')), ['+ 12n ) $ pulse']);
  assert.deepEqual(now(value('X1', '')), ['X1 out y1 inv']);
  assert.deepEqual(now(value('X2', 'w=2u')), ['X2 y1 y2 INV w=2u'], 'a line that had none');
  assert.deepEqual(value('X2', ' ').edits, []);
  assert.deepEqual(value('R1', '1k').edits, []);
  refuses('spread', 'M1', () => value('M1', 'W=2u'));
  refuses('spread', 'M1', () => value('M1', ''));
  assert.equal(value('R1', '4k7').circuits[0].elements[element(whole, 'R1')].value?.text, '4k7');
});

test('SPICE-12 a new element is one line behind the last one, outside of a condition', () => {
  const lines = (plan: Plan) => {
    const all = apply(TEXT, plan.edits).split('\n');
    const at = all.findIndex((l) => !TEXT.split('\n').includes(l));
    return all.slice(at - 1, at + 3);
  };
  const plan = editor.add({ kind: 'resistor', value: '1k' });
  assert.deepEqual([plan.name, ...lines(plan)], ['R3', 'B1 y3 0 I=V(mid)*1u', 'R3 n1 n2 1k', '.subckt inv a y w=1u', '+ l=1u ; ports'], 'r2 is taken as well');
  assert.deepEqual(plan.circuits[0].elements.at(-1)!.terminals.map((t) => `${t.name}=${t.net}`), ['+=n1', '-=n2']);
  const card = editor.add({ kind: 'nmos', model: 'nmos1', card: true, value: 'W=1u L=1u' });
  assert.deepEqual(lines(card).slice(1, 3), ['M2 n1 n2 n3 n4 nmos1 W=1u L=1u', '.model nmos1 NMOS(LEVEL=1)']);
  assert.deepEqual(card.circuits[0].models!.at(-1), { name: 'nmos1', kind: 'nmos', location: null });
  assert.deepEqual(lines(editor.add({ kind: 'subcircuit', circuit: element(whole, 'X1') && whole.circuit.elements[element(whole, 'X1')].circuit!, value: '' }))[1], 'X3 n1 n2 inv');
  assert.deepEqual(lines(inner.add({ kind: 'diode', model: 'DX', value: '' })).slice(0, 2), ['Rl vcc y 10k', 'D1 n1 n2 DX']);
  // With the last element in a branch, the new one would depend on its condition.
  const text = 'title\n.if (1)\nR5 a 0 1\n.else\nR6 a 0 1\n.endif\n.op\n';
  const at = (line: number, column: number) => ({ file: 0, line, column });
  const branch: Netlist = { ...netlist, circuits: [{ name: '', ports: [], models: [], elements: [{ name: 'R5', kind: 'resistor', location: at(3, 1), end: at(3, 9), terminals: [] }] }] };
  assert.equal(apply(text, new Editor(new Level(branch, top('t')), text).add({ kind: 'resistor', value: '1' }).edits), text.replace('.op', 'R1 n1 n2 1\n.op'));
  // A circuit without elements
  const empty: Netlist = { ...netlist, circuits: [{ name: '', ports: [], models: [], elements: [] }] };
  assert.equal(apply('title\n* note\n.end\n', new Editor(new Level(empty, top('t')), 'title\n* note\n.end\n').add({ kind: 'resistor', value: '1' }).edits), 'title\n* note\nR1 n1 n2 1\n.end\n');
  assert.equal(apply('title', new Editor(new Level(empty, top('t')), 'title').add({ kind: 'resistor', value: '1' }).edits), 'title\nR1 n1 n2 1');
});

test('SPICE-12 the models offered are those that an element can name here', () => {
  assert.deepEqual([editor.models('nmos'), inner.models('nmos'), inner.models('diode'), editor.models('npn')], [['NCH'], ['NCH'], ['DX'], []]);
  assert.equal(editor.newModel('nmos'), 'nmos1');
  for (const [kind, { terminals, type, model }] of Object.entries(KINDS)) {
    assert.ok(terminals.length >= 2 && !type === !model, kind);
  }
});

test('SPICE-12 only what stands in the opened netlist is edited', () => {
  const amplifier = new Level(netlist, whole.inside(element(whole, 'Xamp'))!);
  const other = new Editor(amplifier, TEXT);
  for (const act of [() => other.check(0), () => other.remove(0), () => other.value(3, '1k'), () => other.disconnect({ element: 0, terminal: 1 }),
    () => other.connect({ element: 0, terminal: 0 }, { element: 1, terminal: 1 }, 'move')]) {
    refuses('included', 'lib/stages.inc', act);
  }
  const nowhere = structuredClone(netlist);
  nowhere.circuits[0].elements[element(whole, 'R1')].terminals[0].location = null;
  nowhere.circuits[0].elements[element(whole, 'R1')].terminals[1].location!.column! += 1;
  const lost = new Editor(new Level(nowhere, top('t')), TEXT);
  refuses('unplaced', '', () => lost.disconnect(pin('R1:+')));
  refuses('unplaced', '', () => lost.disconnect(pin('R1:-')));
  assert.ok(editable(netlist));
  assert.ok(!editable({ ...netlist, circuits: netlist.circuits.map(({ models, ...c }) => c) }), 'kirimaspice up to 0.0.4');
});

test('SPICE-12 an answer that is not the circuit that was meant is told apart', () => {
  const plan = editor.connect(pin('R1:-'), pin('D1:a'), 'move');
  const answer = (act: (n: Netlist) => void = () => undefined): Netlist => {
    const copy = structuredClone({ ...netlist, circuits: plan.circuits });
    act(copy);
    return copy;
  };
  const r1 = element(whole, 'R1');
  assert.equal(difference(plan, answer()), undefined);
  assert.equal(difference(plan, netlist), 'R1');
  assert.equal(difference(plan, answer((n) => { n.circuits[0].elements.reverse(); })), undefined, 'the order means nothing');
  for (const [name, act] of [
    ['R1', (n) => { n.circuits[0].elements[r1].value!.text = '2k'; }],
    ['R1', (n) => { n.circuits[0].elements[r1].kind = 'capacitor'; }],
    ['R1', (n) => { n.circuits[0].elements.splice(r1, 1); }],
    ['K1', (n) => { n.circuits[0].elements[element(whole, 'K1')].elements!.pop(); }],
    ['X1', (n) => { n.circuits[0].elements[element(whole, 'X1')].circuit = 1; }],
    ['M1', (n) => { n.circuits.find((c) => c.name === 'inv')!.elements[0].model!.name = 'other'; }],
    ['inv', (n) => { n.circuits.find((c) => c.name === 'inv')!.ports.reverse(); }],
    ['inv', (n) => { n.circuits = n.circuits.filter((c) => c.name !== 'inv'); }],
    ['new', (n) => { n.circuits.push({ name: 'new', ports: [], elements: [], models: [], location: { file: 0, line: 2 } }); }],
    ['nch nmos', (n) => { n.circuits[0].models = n.circuits[0].models!.slice(1); }],
  ] as Array<[string, (n: Netlist) => void]>) {
    assert.equal(difference(plan, answer(act)), name);
  }
  // Without the element that uses it, a subcircuit of a library is reported no more, and the others move up.
  const gone = editor.remove(element(whole, 'Xamp'));
  const kept = gone.circuits.filter((c, i) => i === 0 || c.location!.file === 0);
  const less = structuredClone({ ...netlist, circuits: kept });
  for (const e of less.circuits[0].elements) { if (e.circuit !== undefined) { e.circuit = kept.findIndex((c) => c.name === 'inv'); } }
  assert.ok(kept.length < gone.circuits.length);
  assert.equal(difference(gone, less), undefined);
  const valued = editor.value(r1, '1k rmod');
  const model = structuredClone({ ...netlist, circuits: valued.circuits });
  model.circuits[0].elements[r1].model = { name: 'rmod', location: null };
  assert.equal(difference(valued, model), undefined, 'a resistor can have its model behind the value');
});

test('SPICE-12 lines that still name something that is gone are found', () => {
  const left = (plan: Plan, circuit = '') => {
    const text = apply(TEXT, plan.edits);
    // The places that kirimaspice would report: no line has moved.
    return leftovers(netlist, { ...netlist, circuits: plan.circuits }, circuit, text).map(({ name, line }) => `${name} ${text.split('\n')[line - 1]}`);
  };
  assert.deepEqual(left(editor.connect(pin('R1:-'), pin('D1:a'))), ['mid B1 y3 0 I=V(mid)*1u', 'mid .ic v(mid)=0 v(x1.y)=0', 'mid .print tran v(out) v(mid) i(V2) v(x2.y)'],
    'neither a comment nor the title');
  assert.deepEqual(left(editor.connect(pin('R1:-'), pin('D1:a'), 'move')), []);
  assert.deepEqual(left(inner.connect(pin('M1:d', body), { net: 'vcc' }), 'inv'), [], 'y is still a port');
  const numbers = 'title\nR1 1 2 1\nR2 2 0 1\n.print v(1) v(2,1) 1\n.tran 1 2\n.end\n';
  const circuit = (net: string) => ({ ...netlist, circuits: [{ name: '', ports: [], models: [], elements: [{ name: 'R1', kind: 'resistor', location: { file: 0, line: 2, column: 1 }, end: { file: 0, line: 2, column: 9 },
    value: { text: '1', location: { file: 0, line: 2, column: 8 }, end: { file: 0, line: 2, column: 9 } }, terminals: [{ name: '+', net, location: null }] }] }] });
  assert.deepEqual(leftovers(circuit('2'), circuit('1'), '', numbers), [{ name: '2', line: 4 }], 'a number is a net only between parentheses');
});
