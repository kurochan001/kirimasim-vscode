import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';

type Message = Record<string, unknown> & { type: string };
type Listener = (event: object) => void;
interface Trace { branches: Array<{ branch: number; exact: boolean; x: number[]; values: number[] }> }

const media = join(resolve('.'), 'media', 'waves');
const scale = require(join(media, 'scale.js'));
const plot = require(join(media, 'plot.js'));
const line = (x: number[], values: number[], exact = true, branch = 0): Trace => ({ branches: [{ branch, exact, x, values }] });

/** A context that only notes what is drawn. */
function pencil() {
  const bars: number[][] = [];
  const points: number[][] = [];
  const texts: string[] = [];
  const g: Record<string, unknown> = { measureText: (text: string) => ({ width: text.length * 7 }), fillText: (text: string) => texts.push(text),
    fillRect: (...at: number[]) => bars.push(at), moveTo: (x: number, y: number) => points.push([x, y]), lineTo: (x: number, y: number) => points.push([x, y]) };
  const context = new Proxy(g, { get: (target, name) => target[name as string] ?? (() => undefined), set: (target, name, value) => { target[name as string] = value; return true; } });
  return { bars, points, texts, canvas: { getContext: () => context } };
}

const STYLE = { surface: '#fff', text: '#000', secondary: '#666', grid: '#eee', focus: '#00f', font: '11px x', colors: plot.SHAPES.map(() => '#123456') };
const paint = (panes: object[], view: object, more: object = {}) => {
  const pen = pencil();
  const places = plot.draw(pen.canvas, { width: 488, height: 250, ratio: 1, view, unit: 's', panes, cursors: [], style: STYLE, ...more });
  return { ...pen, places };
};

test('SPICE-04 a double keeps every bit on its way to the page', () => {
  for (const value of [0, -0, 0.1, 1 / 3, 5e-324, Number.MAX_VALUE, -Infinity]) { assert.ok(Object.is(scale.numbers(scale.packed(value))[0], value)); }
  assert.ok(Number.isNaN(scale.numbers(scale.packed(NaN))[0]));
});

test('SPICE-04 values are written with a prefix, and marks with just enough digits to tell them apart', () => {
  const written = (value: number, unit: string, digits?: number) => scale.written(value, unit, digits);
  assert.deepEqual([written(0.00125, 'V'), written(-4.7e-12, 'A'), written(0, 'V'), written(999.9999999, 'V'), written(-90, '°'), written(-3.0103, 'dB'), written(12345.678, ''),
    written(NaN, 'V'), written(-Infinity, 'V'), written(1e-20, 'A'), written(2e15, 'Hz')],
  ['1.25 mV', '−4.7 pA', '0 V', '1 kV', '−90°', '−3.0103 dB', '12345.7', '–', '−∞', '0.01 aA', '2000 THz']);
  assert.deepEqual(scale.labels([1, 1.0001, 1.0002], 'V'), ['1 V', '1.0001 V', '1.0002 V']);
  assert.deepEqual(scale.labels([-1e-3, 0, 1e-3], 's'), ['−1 ms', '0 s', '1 ms']);
  assert.deepEqual([['time', 'time'], ['v(a)', 'voltage'], ['i(v1)', 'current'], ['frequency', 'frequency'], ['VIN', 'voltage'], ['temp-sweep', 'temp-sweep'], ['v-sweep', 'v-sweep']]
    .map(([name, kind]) => scale.unitOf({ name, kind })), ['s', 'V', 'A', 'Hz', 'V', '', 'V']);
});

test('SPICE-04 the marks of an axis are round and lie inside it', () => {
  for (const [low, high] of [[0, 1], [-0.37, 12.4], [1e-9, 1.0003e-9], [-5e6, 3], [3, 3.0000001]]) {
    const marks: number[] = scale.ticks(low, high, 6);
    assert.ok(marks.length >= 2 && marks.length <= 8, `${low} to ${high}: ${marks}`);
    assert.ok(marks.every((v) => v >= low - (high - low) * 1e-6 && v <= high + (high - low) * 1e-6));
    assert.equal(new Set(scale.labels(marks, 'V')).size, marks.length, 'every mark has a text of its own');
  }
  assert.deepEqual(scale.logTicks(10, 1e5, 5).map((v: number) => Math.round(v)), [10, 100, 1000, 10000, 100000]);
  assert.deepEqual(scale.logTicks(1, 100, 9).map((v: number) => +v.toPrecision(3)), [1, 2, 5, 10, 20, 50, 100]);
  assert.ok(scale.logTicks(1e-12, 1e12, 5).length <= 6);
});

test('S5 a raw operating value has the unit of its column', () => {
  assert.equal(scale.unitOf({ name: '@m1[gm]', kind: 'admittance' }), 'S');
  assert.equal(scale.unitOf({ name: '@m1[cgs]', kind: 'capacitance' }), 'F');
  assert.equal(scale.unitOf({ name: 'v(@q1[vce])', kind: 'voltage' }), 'V');
});

test('SPICE-04 a place on the axis leads to its value and back, also on a logarithmic axis', () => {
  for (const view of [{ begin: 0, end: 1e-3, log: false }, { begin: 10, end: 1e5, log: true }]) {
    const { x, value, left, right } = plot.across(view, 800);
    assert.deepEqual([x(view.begin), x(view.end)], [left, right]);
    for (const at of [left, 200.5, right]) { assert.ok(Math.abs(x(value(at)) - at) < 1e-6); }
  }
  assert.ok(Math.abs(plot.across({ begin: 10, end: 1000, log: true }, 800).value((plot.LEFT + 800 - plot.RIGHT) / 2) - 100) < 1e-9);
});

test('T42 a column is drawn from its smallest to its largest value', () => {
  // The spike of one point is neither the first nor the last value of its column.
  const thin = line([0, 1, 1, 2, 2, 3], [0, 0, 0, 0, 0, -1, 5, 0, 0, 0, 0, 0], false);
  const { bars, places } = paint([{ traces: [{ ...thin, name: 'v(a)', slot: 0 }], unit: 'V', log: false, title: '' }], { begin: 0, end: 3, log: false });
  const [{ y }] = places;
  const tall = bars.filter(([, top, , height]) => top <= y(5) && top + height >= y(-1));
  assert.equal(tall.filter(([, , width]) => width < 400).length, 1, 'one bar holds the whole spike');
  assert.ok(y(5) >= 20 && y(-1) <= 250, 'and the pane has room for it');
});

test('SPICE-04 the range of a pane follows what is seen, with lines that leave the picture', () => {
  const trace = line([0, 1, 2, 3], [0, 10, 10, 1000]);
  const seen = (begin: number, end: number) => { const { low, high } = plot.extent(trace, { begin, end, log: false }, false); return [low, high]; };
  assert.deepEqual([seen(0, 3), seen(1, 2), seen(0.5, 0.6), seen(2, 2.5)], [[0, 1000], [10, 10], [5, 6], [10, 505]]);
  // A flat line does not fill its pane, and noise of rounding is no signal.
  const [low, high] = plot.range([line([0, 1], [1, 1 + 1e-12])], { begin: 0, end: 1, log: false }, false);
  assert.ok(low < 0.96 && high > 1.04);
  assert.deepEqual(plot.range([line([0, 1], [NaN, NaN])], { begin: 0, end: 1, log: false }, false), [-1, 1]);
  const [least, most] = plot.range([line([0, 1, 2], [-1e-3, 0, 100])], { begin: 0, end: 2, log: false }, true);
  assert.ok(least > 0 && least < 1e-3 && most > 100, 'a logarithmic axis shows the size of a value');
});

test('SPICE-04 a line stops where there is no number, and curves of a sweep stay apart', () => {
  const view = { begin: 0, end: 4, log: false };
  const { points, places } = paint([{ traces: [{ ...line([0, 1, 2, 3, 4], [0, 1, NaN, 1, 0]), name: 'a', slot: 0 }], unit: 'V', log: false, title: '' }], view);
  const { x } = plot.across(view, 488);
  const own = points.filter(([px]) => [0, 1, 2, 3, 4].some((v) => px === x(v)));
  assert.equal(own.filter(([px]) => px === x(2)).length, 0);
  assert.ok(own.some(([px, py]) => px === x(3) && py === places[0].y(1)));
});

/** The real page with as much of a document as it needs, and the real service behind it. */
function openPage(paths: string[], root = resolve('test/fixtures/waves')) {
  let messages: Message[] = [];
  const all = new Map<string, Element>();
  class Element {
    children: Element[] = [];
    text = '';
    hidden = false;
    disabled = false;
    checked = false;
    value = '';
    title = '';
    style: Record<string, string> = {};
    width = 0;
    height = 0;
    clientWidth = 800;
    clientHeight = 400;
    onclick?: () => void;
    onchange?: () => void;
    readonly classes = new Set<string>();
    readonly classList = { add: (name: string) => this.classes.add(name), remove: (name: string) => this.classes.delete(name) };
    readonly attributes = new Map<string, string>();
    readonly listeners = new Map<string, Listener[]>();
    className = '';
    get textContent(): string { return this.text + this.children.map((child) => child.textContent).join(''); }
    set textContent(value: string) { this.children = []; this.text = value; }
    setAttribute(name: string, value: string) { this.attributes.set(name, value); }
    getAttribute(name: string) { return this.attributes.get(name) ?? null; }
    removeAttribute(name: string) { this.attributes.delete(name); }
    append(...children: Element[]) { this.children.push(...children); }
    appendChild(child: Element) { this.children.push(child); return child; }
    focus() {}
    replaceChildren() { this.children = []; }
    getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 400 }; }
    getContext() { return pencil().canvas.getContext(); }
    setPointerCapture() {}
    addEventListener(type: string, listener: Listener) { this.listeners.set(type, [...this.listeners.get(type) ?? [], listener]); }
    send(type: string, event: object = {}) { this.listeners.get(type)?.forEach((listener) => listener({ preventDefault() {}, button: 0, pointerId: 1, clientX: 0, ...event })); }
  }
  const part = (id: string) => { if (!all.has(id)) { all.set(id, new Element()); } return all.get(id)!; };
  const own = new Element();
  const context = createContext({ acquireVsCodeApi: () => ({ postMessage: (message: Message) => { messages.push(structuredClone(message)); } }),
    document: { body: new Element(), getElementById: part, createElement: () => new Element(), querySelectorAll: () => [] },
    addEventListener: own.addEventListener.bind(own), requestAnimationFrame: (act: () => void) => act(), devicePixelRatio: 1, atob, btoa,
    getComputedStyle: () => ({ getPropertyValue: () => '' }), ResizeObserver: class { observe() {} }, MutationObserver: class { observe() {} } });
  runInContext('var window = globalThis;', context);
  for (const name of ['scale.js', 'plot.js', 'page.js']) { runInContext(readFileSync(join(media, name), 'utf8'), context); }
  /** What the run has computed so far, while it goes on. */
  let growing: { plot: number; points: number } | undefined;
  /** The service answers in the order of the requests. One process for each round is enough for a test. */
  const ask = (requests: Array<[string, object]>) => {
    const lines = [['hello', {}], ['waves.open', { paths, ...(growing ? { growing } : {}) }], ...requests]
      .map(([method, params], id) => JSON.stringify({ v: 1, id: String(id), method, params }));
    const { stdout, stderr } = spawnSync('python3', ['-I', '-B', join(resolve('.'), 'service', 'main.py'), '--root', root, '--waves'],
      { input: lines.join('\n') + '\n', encoding: 'utf8' });
    const answers = stdout.trim().split('\n').map((text) => JSON.parse(text));
    assert.equal(answers.length, lines.length, stderr);
    return answers.slice(1).map((answer) => { assert.ok(answer.result, JSON.stringify(answer)); return answer.result; });
  };
  const hear = (data: object) => own.send('message', { data });
  const TEXTS = { signal: 'Signal', value: 'Value', pointer: 'Pointer', schematic: '', noMatch: 'No match', listed: '{0} of {1}', most: 'At most {0}', missing: 'No {0}', unrecorded: 'Not recorded: {0}', counts: '{0} points, {1} signals',
    points: '{0} points', signals: '{0} signals', cut: 'promised {0}', unfinished: 'not completed', curve: 'curve {0} of {1}', curves: '{0} more', none: 'Choose', noPoints: 'No points', noPlots: 'No plot',
    reading: 'Reading', restarted: 'started again', elsewhere: 'in plot {0}', show: 'Show', parts: { value: '', db: 'dB', mag: 'mag', phase: 'phase', real: 're', imag: 'im' } };
  const page = {
    part, hear, ask,
    get messages() { return messages; },
    /** Answers what the page asked for, as the extension does, until it asks for nothing more. */
    serve() {
      const seen: Message[] = [];
      while (messages.length) {
        const now = messages;
        messages = [];
        seen.push(...now);
        const requests = now.flatMap((m): Array<{ m: Message; call: [string, object]; more?: object }> => m.type === 'plot' ? [{ m, call: ['waves.plot', { plot: m.plot }] }]
          : m.type === 'read' ? (m.items as Array<[number, string]>).map(([signal, name]) => ({ m, more: { signal, part: name },
            call: ['waves.read', { plot: m.plot, signal, part: name, begin: m.begin, end: m.end, columns: m.columns, log: m.log }] }))
          : m.type === 'at' ? (m.parts as string[]).map((name) => ({ m, call: ['waves.at', { plot: m.plot, signals: m.signals, part: name, x: m.x, branch: m.branch, ...(m.past === undefined ? {} : { past: m.past }) }] }))
          : []);
        const answers = requests.length ? ask(requests.map(({ call }) => call)).slice(1) : [];
        for (const m of now) {
          const mine = requests.flatMap((r, i) => r.m === m ? [{ ...r.more, ...answers[i] as object }] : []);
          if (m.type === 'plot') { hear({ request: 1, ...mine[0], type: 'plot' }); }
          if (m.type === 'read') { mine.forEach((answer) => hear({ request: 1, type: 'data', plot: m.plot, ...answer })); hear({ request: 1, type: 'done', plot: m.plot }); }
          if (m.type === 'at') { hear({ request: 1, ...mine[0], type: 'at', plot: m.plot, cursor: m.cursor, signals: m.signals, values: mine.map((a) => (a as { values: string }).values) }); }
        }
      }
      return seen;
    },
    show(more: object = {}) {
      const [opened] = ask([]);
      hear({ request: 1, type: 'show', notes: [], texts: TEXTS, fresh: true, plots: opened.plots, ...more });
      page.stand();
      return page.serve();
    },
    /** The file has so many points now. */
    grow(plot: number, points: number, state = 'running') {
      const before = growing ?? { plot: 0, points: 0 };
      growing = { plot, points };
      const [{ plots }] = ask([]) as Array<{ plots: Array<{ points: number }> }>;
      page.stand(state);
      hear({ request: 1, type: 'grow', plots: plots.flatMap((info, i) => i > before.plot || i === before.plot && info.points > before.points ? [{ plot: i, ...info }] : []) });
      return page.serve();
    },
    stand: (state?: string, stop = 4e-3) => hear({ request: 1, type: 'run', ...(state ? { state, plot: growing!.plot, stop, text: state } : {}) }),
    /** The run begins, or ends: then its file is read again. */
    follow(plot: number, points: number, state = 'running') {
      growing = { plot, points };
      const [opened] = ask([]);
      hear({ request: 1, type: 'show', notes: [], texts: TEXTS, fresh: true, plots: opened.plots });
      page.stand(state);
      return page.serve();
    },
    end(points?: number) {
      growing = points === undefined ? undefined : { plot: 0, points };
      const [opened] = ask([]);
      hear({ request: 1, type: 'show', notes: [], texts: TEXTS, fresh: false, keep: true, plot: Number(part('plots').value), plots: opened.plots });
      page.stand();
      return page.serve();
    },
    key: (key: string, more: object = {}) => { part('plot').send('keydown', { key, ...more }); return page.serve(); },
    press: (id: string) => { part(id).onclick!(); return page.serve(); },
    rows: () => part('values').children.flatMap((group) => group.children.map((row) => row.children.map((cell) => cell.textContent))),
    names: () => part('list').children.map((label) => [label.textContent, label.children[0].checked] as const),
    choose: (name: string, on = true) => {
      const box = part('list').children.find((label) => label.textContent === name)!.children[0];
      box.checked = on;
      box.onchange!();
      return page.serve();
    },
  };
  assert.deepEqual(messages.splice(0).map((m) => m.type), ['ready']);
  return page;
}

test('SPICE-04 the page shows a run, and a cursor stands on computed points only', () => {
  const page = openPage(['step.raw']);
  const seen = page.show();
  assert.deepEqual(seen.map((m) => m.type), ['plot', 'read', 'drawn']);
  assert.deepEqual(seen.at(-1)!.signals, ['v(in)', 'v(out)'], 'the voltages come first');
  assert.equal(page.part('counts').textContent, '6 points, 3 signals');
  page.key('Home');
  assert.deepEqual(page.rows(), [['time', 'A: 0 s'], ['v(in)', '0 V'], ['v(out)', '0 V']]);
  page.key('ArrowRight');
  assert.equal(page.rows()[0][1], 'A: 1 ns', 'one step leaves a point, however close the next one is');
  page.key('b');
  page.key('End');
  assert.deepEqual(page.rows(), [['time', 'A: 1 ns', 'B: 4 ms', 'B − A: 3.999999 ms (250 Hz)'], ['v(in)', '1 V', '1 V', '0 V'], ['v(out)', '999.999 nV', '981.684 mV', '981.683 mV']]);
  page.choose('i(v1)');
  assert.deepEqual(page.rows()[3], ['i(v1)', '−999.999 µA', '−18.3156 µA', '981.683 µA'], 'a new signal is read at the cursors');
  page.choose('v(in)', false);
  assert.deepEqual(page.rows().map(([name]) => name), ['time', 'v(out)', 'i(v1)']);
  assert.equal(page.part('said').textContent.startsWith('B: 4 ms. v(out) 981.684 mV'), true);
});

test('SPICE-04 zoom and pan stay inside the run and read only what is shown', () => {
  const page = openPage(['step.raw']);
  page.show();
  const range = (seen: Message[]) => { const read = seen.filter((m) => m.type === 'drawn').at(-1)!; return [read.begin, read.end] as number[]; };
  const [begin, end] = range(page.key('+'));
  assert.ok(begin > 0 && end < 4e-3 && Math.abs((end - begin) - 4e-3 / 1.5) < 1e-9);
  assert.deepEqual(range([...page.key('PageDown'), ...page.key('PageDown'), ...page.key('PageDown')])[1], 4e-3, 'the end stays the end');
  assert.deepEqual(range([...page.key('-'), ...page.key('-')]), [0, 4e-3]);
  assert.deepEqual(page.key('-').filter((m) => m.type === 'drawn').map((m) => [m.begin, m.end]), [[0, 4e-3]]);
  // Pressed with Shift, the pointer chooses a range.
  const canvas = page.part('plot');
  const { left, right } = plot.across({ begin: 0, end: 4e-3, log: false }, 800);
  canvas.send('pointerdown', { clientX: left + (right - left) / 4, shiftKey: true });
  canvas.send('pointermove', { clientX: (left + right) / 2 });
  canvas.send('pointerup', { clientX: (left + right) / 2 });
  assert.deepEqual(range(page.serve()).map((v) => +v.toPrecision(6)), [1e-3, 2e-3]);
  // Time zero has no place on a logarithmic axis: it begins at the first time behind it.
  assert.equal(range(page.press('logx'))[0], 1e-9);
});

test('SPICE-04 an AC table is shown in decibels and degrees over a logarithmic axis', () => {
  const page = openPage(['pole_ac.csv']);
  const seen = page.show();
  assert.deepEqual((seen[1].items as string[][]).map(([, name]) => name), ['db', 'phase', 'db', 'phase']);
  assert.equal(page.part('logx').getAttribute('aria-pressed'), 'true');
  page.key('End');
  assert.deepEqual(page.rows()[2], ['v(out)', '−40.0004 dB · −89.4271°']);
  page.part('form').value = 'real';
  page.part('form').onchange!();
  page.serve();
  assert.deepEqual(page.rows()[2], ['v(out)', '99.99 µV · −9.999 mV']);
});

test('SPICE-04 the curves of a nested sweep are told apart, and an operating point is a table', () => {
  const page = openPage(['sweeps.raw']);
  page.show();
  page.key('Home');
  assert.equal(page.rows()[0][1], 'A: 0 V · curve 1 of 2');
  page.key('ArrowDown');
  page.key('End');
  assert.deepEqual(page.rows(), [['vd', 'A: 2 V · curve 2 of 2'], ['v(d)', '2 V'], ['v(g)', '2 V']]);
  page.part('plots').value = '1';
  page.part('plots').onchange!();
  const seen = page.serve();
  assert.deepEqual(page.rows(), [['Signal', 'Value'], ['v(d)', '1.5 V'], ['i(vd)', '−2 mA']]);
  assert.deepEqual(seen.at(-1), { request: 1, type: 'drawn', plot: 1, signals: ['v(d)', 'i(vd)'] });
  assert.ok(page.part('main').hidden && page.part('fit').disabled);
  page.hear({ request: 1, type: 'add', plot: 1, groups: [['@m1[gm]']], record: true });
  assert.deepEqual([page.part('note').textContent, page.part('record').hidden], ['No @m1[gm]', false]);
  page.hear({ request: 1, type: 'add', plot: 1, groups: [['i(vd)']] });
  page.serve();
  assert.deepEqual(page.rows()[1], ['i(vd)', '−2 mA']);
  assert.ok(page.part('record').hidden);
});

test('S5 the selected parameter reaches the table even after the first 200 columns', (context) => {
  const root = mkdtempSync(join(tmpdir(), 'kirimasim-vscode-'));
  context.after(() => rmSync(root, { recursive: true }));
  const columns = Array.from({ length: 200 }, (_, i) => `\t${i}\tv(n${i})\tvoltage\n`);
  columns.push('\t200\t@m1[gm]\tadmittance\n');
  const data = new Float64Array(columns.length);
  data[200] = 0.002;
  writeFileSync(join(root, 'op.raw'), Buffer.concat([
    Buffer.from(`Title: t\nPlotname: DC Operating Point\nFlags: real\nNo. Variables: 201\nNo. Points: 1\nVariables:\n${columns.join('')}Binary:\n`),
    Buffer.from(data.buffer),
  ]));
  const page = openPage(['op.raw'], root);
  page.show();
  assert.equal(page.rows().length, 201);
  for (const name of ['@m1[gm]', 'v(n199)', '@m1[gm]']) {
    page.hear({ request: 1, type: 'add', plot: 0, groups: [[name]] });
  }
  page.serve();
  assert.deepEqual(page.rows()[1], ['@m1[gm]', '2 mS']);
  assert.equal(page.rows().length, 201);
});

test('SPICE-04 at most eight signals share the panel, and each keeps its colour', () => {
  const page = openPage(['many.raw']);
  page.show();
  for (const n of [5, 6, 7, 8]) { page.choose(`v(n${n})`); }
  page.choose('v(n9)');
  assert.equal(page.part('note').textContent, 'At most 8');
  assert.deepEqual(page.names().filter(([, on]) => on).map(([name]) => name), [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `v(n${n})`));
  page.part('find').value = 'n1';
  page.part('find').send('input');
  assert.deepEqual(page.names().map(([name]) => name), ['v(n1)', 'v(n10)']);
  // The schematic asks for signals by the names of the netlist.
  page.choose('v(n1)', false);
  const add = (...groups: string[][]) => { page.hear({ request: 1, type: 'add', plot: 0, groups }); page.serve(); };
  add(['v(nowhere)', 'i(r1)'], ['V(N10)', 'v(nowhere)'], ['v(n1)']);
  assert.equal(page.part('note').textContent, '', 'the first group with a signal is enough');
  assert.deepEqual(page.names(), [['v(n1)', false], ['v(n10)', true]]);
  add(['v(nowhere)']);
  assert.equal(page.part('note').textContent, 'No v(nowhere)');
  page.hear({ request: 1, type: 'add', plot: 0, groups: [['v(n10)']] });
  assert.deepEqual(page.serve().map((m) => m.type), ['drawn'], 'a signal that is shown already is answered for at once');
  add(['i(R1)'], ['i(R1:a)', 'i(R1:b)']);
  assert.equal(page.part('note').textContent, 'Not recorded: i(R1)');
});

test('S5 a current that the run lacks can be recorded by another run', () => {
  const page = openPage(['step.raw']);
  page.show({ linked: true });
  const add = (groups: string[][], record?: boolean) => { page.hear({ request: 1, type: 'add', plot: 0, groups, record }); page.serve(); return [page.part('note').textContent, !page.part('record').hidden]; };
  assert.deepEqual(add([['i(R1)']], true), ['Not recorded: i(R1)', true]);
  assert.deepEqual(page.press('record').map(({ type, request }) => [type, request]), [['record', 1]]);
  assert.deepEqual(add([['i(R1)']]), ['Not recorded: i(R1)', false], 'a single file belongs to no netlist');
  add([['i(R1)']], true);
  assert.deepEqual(add([[page.names()[0][0] as string]], true), ['', false], 'the offer goes with the next request');
});

test('SPICE-03 a signal of a run leads to the schematic, and one of a single file leads nowhere', () => {
  const page = openPage(['step.raw']);
  page.show();
  const names = () => page.part('values').children[1].children.map((row) => row.children[0].children.at(-1)!);
  assert.deepEqual(names().map((name) => [name.textContent, !!name.onclick]), [['v(in)', false], ['v(out)', false]]);
  page.show({ linked: true });
  names()[1].onclick!();
  assert.deepEqual(page.serve().map(({ type, plot, name, request }) => [type, plot, name, request]), [['goto', 0, 'v(out)', 1]]);
});

test('SPICE-04 an answer to an older request changes nothing', () => {
  const page = openPage(['step.raw']);
  page.show();
  page.key('Home');
  const before = page.rows();
  page.hear({ request: 0, type: 'at', plot: 0, cursor: 'A', signals: [0], index: 1, branch: 0, x: scale.packed(7), values: [scale.packed(7)] });
  page.hear({ request: 1, type: 'at', plot: 3, cursor: 'A', signals: [0], index: 1, branch: 0, x: scale.packed(7), values: [scale.packed(7)] });
  assert.deepEqual(page.rows(), before);
  page.hear({ request: 1, type: 'failed', plot: 0, text: 'The file has changed' });
  assert.deepEqual([page.part('stale').hidden, page.part('why').textContent], [false, 'The file has changed']);
});

test('SPICE-04 the extension hears when cursor A is taken away, since the schematic shows the values there', () => {
  const page = openPage(['step.raw']);
  page.show();
  const left = (seen: Message[]) => seen.filter((m) => m.type === 'left').map(({ request, plot }) => [request, plot]);
  page.key('Home');
  page.key('b');
  assert.deepEqual(left(page.key('Escape')), [[1, 0]]);
  assert.deepEqual(left(page.key('Escape')), [], 'there is none any more');
  page.key('a');
  assert.deepEqual([left(page.press('cursorA')), page.rows()], [[[1, 0]], [['time'], ['v(in)'], ['v(out)']]]);
  // The key comes before the answer to the last place. The cursor stays away all the same.
  page.part('plot').send('keydown', { key: 'a' });
  page.part('plot').send('keydown', { key: 'Escape' });
  assert.deepEqual(left(page.serve()), [[1, 0]], 'and the extension hears it after the place');
  assert.deepEqual([page.rows()[0], page.part('cursorA').getAttribute('aria-pressed')], [['time'], 'false']);
  page.key('End');
  assert.equal(page.rows()[0][1], 'A: 4 ms');
});

/** The file of a run with two transient analyses, of six points and of three. */
function going(context: { after(act: () => void): void }) {
  const root = mkdtempSync(join(tmpdir(), 'kirimasim-vscode-'));
  context.after(() => rmSync(root, { recursive: true }));
  const names = ['time', 'v(in)', 'v(out)', 'i(v1)'];
  writeFileSync(join(root, 'waves.raw'), Buffer.concat([[0, 1e-9, 1e-3, 2e-3, 3e-3, 4e-3], [0, 1e-3, 4e-3]].flatMap((times, i) => [
    Buffer.from(`Title: t\nPlotname: Transient Analysis\nFlags: real\nNo. Variables: 4\nNo. Points: ${String(times.length).padEnd(20)}\nVariables:\n${
      names.map((name, k) => `\t${k}\t${name}\t${['time', 'voltage', 'voltage', 'current'][k]}\n`).join('')}Binary:\n`),
    Buffer.from(new Float64Array(times.flatMap((x) => [x, 1, x * 250 + i, -x])).buffer)])));
  return openPage(['waves.raw'], root);
}

const range_ = (seen: Message[]) => { const { begin, end } = seen.filter((m) => m.type === 'drawn').at(-1)!; return [begin, end]; };

test('SPICE-06 the lines of a run that goes on grow into the place that they will have', (context) => {
  const page = going(context);
  const reads = (seen: Message[]) => seen.filter((m) => m.type === 'read').length;
  assert.deepEqual(range_(page.follow(0, 1, 'paused')), [0, 4e-3], 'one point, and room for the others');
  assert.equal(page.part('counts').textContent, '1 points, 3 signals');
  assert.deepEqual([page.part('run').hidden, page.part('resume').hidden, page.part('pause').hidden, page.part('state').textContent], [false, false, true, 'paused']);
  const seen = page.grow(0, 3);
  assert.deepEqual([range_(seen), reads(seen), page.part('counts').textContent, page.part('plots').children[0].textContent], [[0, 4e-3], 1, '3 points, 3 signals', '1 · Transient Analysis · 3 points']);
  assert.deepEqual([page.part('resume').hidden, page.part('pause').hidden, page.part('pause').disabled], [true, false, false]);
  page.key('End');
  const [, at] = page.rows()[0];
  // The view and the cursor stay where the user has put them, also when the run has ended.
  const zoomed = range_(page.key('+'));
  assert.deepEqual(range_(page.grow(0, 5, 'pausing')), zoomed);
  assert.ok(page.part('pause').disabled);
  assert.equal(page.rows()[0][1], at);
  const last = page.end();
  assert.deepEqual([range_(last), page.rows()[0][1], page.part('run').hidden, page.part('counts').textContent], [zoomed, at, true, '6 points, 3 signals']);
  assert.ok(last.some((m) => m.type === 'at' && m.cursor === 'A'), 'the extension hears where cursor A stands');
});

test('SPICE-07 a run that was stopped shows what it has computed', (context) => {
  const page = going(context);
  page.follow(0, 3, 'paused');
  page.key('+');
  assert.deepEqual(range_(page.press('fit')), [0, 4e-3]);
  assert.deepEqual(range_(page.end(3)), [0, 1e-3], 'without the room for more');
  // A range that the run did not reach gives way to the whole.
  const other = going(context);
  other.follow(0, 3, 'paused');
  for (let i = 0; i < 5; i++) { other.key('+'); }
  other.key('PageDown');
  assert.ok((range_(other.key('PageDown'))[0] as number) > 1e-3);
  assert.deepEqual(range_(other.end(3)), [0, 1e-3]);
});

test('SPICE-06 the panel goes on to the next analysis unless something is looked at in this one', (context) => {
  for (const [act, shown] of [[() => undefined, '1'], [(page: ReturnType<typeof going>) => page.key('Home'), '0'], [(page: ReturnType<typeof going>) => page.key('+'), '0']] as const) {
    const page = going(context);
    page.follow(0, 2);
    act(page);
    page.grow(1, 1);
    assert.deepEqual(page.part('plots').children.map((option) => option.textContent), ['1 · Transient Analysis · 6 points', '2 · Transient Analysis · 1 points']);
    assert.equal(page.part('plots').value, shown);
    page.grow(1, 3);
    assert.equal(page.part('counts').textContent, `${shown === '1' ? 3 : 6} points, 3 signals`);
    page.end();
    assert.equal(page.part('plots').value, shown);
  }
});

test('SPICE-06 the buttons and keys of a run reach the extension, and only while it goes on', (context) => {
  const page = going(context);
  const orders = (seen: Message[]) => seen.filter((m) => m.type === 'control').map((m) => m.action);
  page.show();
  assert.deepEqual([page.part('run').hidden, orders(page.key(' ')), orders(page.key('s'))], [true, [], []]);
  page.follow(0, 2, 'paused');
  assert.deepEqual(orders([...page.key(' '), ...page.key('s')]), ['run', 'step']);
  page.stand('running');
  assert.deepEqual(orders(page.key(' ')), ['pause']);
  assert.deepEqual(['resume', 'pause', 'step', 'until', 'pace', 'set', 'stop'].flatMap((id) => orders(page.press(id))), ['run', 'pause', 'step', 'until', 'pace', 'set', 'stop']);
  page.stand('ended');
  assert.ok(['step', 'until', 'pace', 'set', 'stop'].every((id) => page.part(id).disabled));
});

test('SPICE-08 a change of the settings has a numbered line in the panes', () => {
  const pane = { traces: [{ ...line([0, 1, 2, 3, 4], [0, 1, 2, 3, 4]), name: 'a', slot: 0 }], unit: 'V', log: false, title: '' };
  const view = { begin: 0, end: 4, log: false };
  const { x } = plot.across(view, 488);
  const numbers = (changes: object[]) => {
    const { points, texts } = paint([pane], view, { changes });
    const plain = paint([pane], view);
    return [points.filter(([px, y]) => y === 0 && !plain.points.some(([other, top]) => other === px && top === 0)).map(([px]) => px), texts.filter((text) => !plain.texts.includes(text))];
  };
  assert.deepEqual(numbers([{ name: '#1', value: 1.5 }, { name: '#2', value: 3 }, { name: '#3', value: 5 }]), [[x(1.5), x(3)], ['#1', '#2']], 'and none outside the range');
  assert.deepEqual(numbers([{ name: '#1', value: 1.5 }, { name: '#2', value: 1.51 }]), [[x(1.5), x(1.51)], ['#1']], 'numbers do not cover one another');
});

test('SPICE-08 the list of the changes says what was changed where, and leads there', (context) => {
  const page = going(context);
  const change = (plot: number, time: number, text: string, restart = false) => ({ plot, time, at: `${time * 1e3} ms`, text, restart });
  const told = (changes: object[], more: object = {}) => { page.hear({ request: 1, type: 'changes', fresh: false, given: true, again: false, changes, ...more }); return page.serve(); };
  const log = () => page.part('log').children.map((row) => [row.textContent, !!row.children[0].onclick]);
  const shown = () => ['changes', 'changed', 'copy', 'again'].filter((id) => !page.part(id).hidden);
  page.follow(0, 6);
  page.grow(1, 3, 'paused');
  told([], { given: false });
  assert.deepEqual(shown(), [], 'nothing was changed');
  const changes = [change(0, 2e-3, 'RELTOL 0.001 → 0.0001'), change(1, 1e-3, 'V1 1 V → 2 V', true)];
  told(changes, { fresh: true });
  assert.deepEqual(shown(), ['changes', 'changed', 'copy'], 'it can run again only after its end');
  assert.deepEqual(log(), [['2 ms: RELTOL 0.001 → 0.0001 · in plot 1', false], ['1 ms: V1 1 V → 2 V · started again', true]]);
  assert.equal(page.part('said').textContent, '2 ms: RELTOL 0.001 → 0.0001. 1 ms: V1 1 V → 2 V');
  page.part('log').children[1].children[0].onclick!();
  page.serve();
  assert.equal(page.rows()[0][1], 'A: 1 ms');
  // In a range without the place, the range moves.
  for (let i = 0; i < 3; i++) { page.key('+'); }
  page.key('PageDown');
  assert.ok((range_(page.key('PageDown'))[0] as number) > 1e-3);
  page.part('log').children[1].children[0].onclick!();
  const [begin, end] = range_(page.serve()) as number[];
  assert.ok(begin < 1e-3 && 1e-3 < end);
  page.end();
  told(changes, { again: true });
  assert.deepEqual(shown(), ['changes', 'changed', 'copy', 'again']);
  assert.deepEqual([...page.press('again'), ...page.press('copy')].map(({ type, request }) => [type, request]), [['again', 1], ['copy', 1]]);
  page.part('plots').value = '0';
  page.part('plots').onchange!();
  page.serve();
  assert.deepEqual(log().map(([, leads]) => leads), [true, false], 'the other plot leads to its own places');
  told([], { again: true });
  assert.deepEqual([shown(), log()], [['changes', 'copy', 'again'], []], 'a run that began with other values');
});

test('S5 the measures of a run stand in a table below its waveforms', () => {
  const page = openPage(['step.raw']);
  page.show();
  const told = (rows: object[], cut?: string) => page.hear({ request: 1, type: 'measures', rows, cut });
  const table = () => page.part('rows').children.map((row) => row.children.map((cell) => cell.textContent));
  const row = { name: 'half', value: '9.19e-7', exact: '9.190123e-7', analysis: 'TRAN', of: '', more: 'at = 0.001' };
  told([row, { ...row, value: 'failed', exact: undefined }], 'Only the first 2 of 9');
  assert.deepEqual([page.part('measures').hidden, page.part('cut').textContent, table()],
    [false, 'Only the first 2 of 9', [['half', '9.19e-7', 'TRAN', '', 'at = 0.001'], ['half', 'failed', 'TRAN', '', 'at = 0.001']]]);
  assert.deepEqual(page.part('rows').children.map(({ children }) => children[1].title), ['9.190123e-7', '']);
  assert.equal(page.part('results').className, 'plain', 'no column for conditions that nothing has');
  told([{ ...row, of: 'r = 1000' }]);
  assert.deepEqual([page.part('results').className, table()[0][3]], ['', 'r = 1000']);
  page.hear({ request: 0, type: 'measures', rows: [] });
  assert.equal(page.part('measures').hidden, false, 'an older message changes nothing');
  told([]);
  assert.deepEqual([page.part('measures').hidden, page.part('cut').textContent, table()], [true, '', []]);
});

test('SPICE-08 another end of the analysis changes the room for its points', (context) => {
  const page = going(context);
  const stop = (time: number) => { page.stand('paused', time); return range_(page.serve()); };
  page.follow(0, 3, 'paused');
  assert.deepEqual(stop(8e-3), [0, 8e-3]);
  assert.deepEqual(stop(2e-3), [0, 2e-3]);
  const zoomed = range_(page.key('+')) as number[];
  assert.deepEqual(stop(6e-3), zoomed, 'a range that the user chose stays');
  assert.deepEqual(range_(page.press('fit')), [0, 6e-3]);
  for (let i = 0; i < 4; i++) { page.key('+'); }
  for (let i = 0; i < 9; i++) { page.key('PageDown'); }
  assert.deepEqual(stop(3e-3), [0, 3e-3], 'unless it lies behind the end');
});
