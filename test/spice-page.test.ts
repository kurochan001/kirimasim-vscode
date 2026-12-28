import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { Level, Netlist, Selection, top } from '../src/netlist';
import type { Places } from '../src/places';

type Listener = (event: object) => void;
type Message = Record<string, unknown> & { type: string };

const media = join(resolve('.'), 'media');
const ELK = require('elkjs/lib/elk-api.js');
const { Worker } = require('elkjs/lib/elk-worker.min.js');
const devices: Netlist = JSON.parse(readFileSync('test/fixtures/spice/devices.json', 'utf8'));
const TEXTS = { counts: '', large: 'Large: {0} elements, {1} wires', drawAnyway: 'Draw Anyway', drawAgain: 'Draw Again', placing: 'Placing', cancel: 'Cancel',
  timeout: 'Too long', empty: 'Empty', failed: 'Failed', open: 'Open', noMatch: 'No match', ground: 'Ground', port: 'port', net: 'Net', resultName: 'Result',
  named: 'No wire: {0}', terminals: 'Terminals', different: 'Different', notDrawn: '{0} is not drawn', split: '{0} is split: {1}', joined: '{0} and {1} are one',
  value: 'Value', reading: 'Reading', cursor: 'Cursor A', first: 'First point', noRoom: 'Without room: {0}',
  operating: 'Operating values', recorded: 'Show {0}', missing: 'Missing {0}' };
/** Doubles as the service sends them. */
const packed = (...values: number[]) => Buffer.from(Float64Array.from(values).buffer).toString('base64');

/** The real scripts of the page with as much of a document as they need. */
function openPage() {
  let focused: Element | undefined;
  class Element {
    children: Element[] = [];
    parent?: Element;
    text = '';
    hidden = false;
    disabled = false;
    value = '';
    style = {};
    dataset = {};
    clientWidth = 800;
    clientHeight = 600;
    onclick?: () => void;
    readonly classes = new Set<string>();
    readonly classList = { add: (name: string) => this.classes.add(name), remove: (name: string) => this.classes.delete(name) };
    private readonly attributes = new Map<string, string>();
    private readonly listeners = new Map<string, Listener[]>();
    get textContent(): string { return this.text + this.children.map((child) => child.textContent).join(''); }
    set textContent(value: string) { this.replaceChildren(); this.text = value; }
    setAttribute(name: string, value: unknown) {
      this.attributes.set(name, String(value));
      if (name === 'class') { String(value).split(' ').forEach((c) => this.classes.add(c)); }
    }
    getAttribute(name: string) { return this.attributes.get(name); }
    get parentNode() { return this.parent; }
    removeAttribute(name: string) { this.attributes.delete(name); }
    toggleAttribute(name: string, on: boolean) { if (on) { this.attributes.set(name, ''); } else { this.attributes.delete(name); } }
    append(child: Element) { child.parent = this; this.children.push(child); }
    appendChild(child: Element) { this.append(child); }
    remove() { this.parent?.children.splice(this.parent.children.indexOf(this), 1); }
    replaceChildren() {
      if (this !== focused && this.contains(focused)) { focused = undefined; }
      this.children = [];
    }
    contains(other?: Element): boolean { return other !== undefined && (other === this || this.contains(other.parent)); }
    all(): Element[] { return [this, ...this.children.flatMap((child) => child.all())]; }
    querySelector(selector: string) { return this.all().find((element) => element.classes.has(selector.slice(1))); }
    getBoundingClientRect() { return { left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }; }
    addEventListener(type: string, listener: Listener) { this.listeners.set(type, [...this.listeners.get(type) ?? [], listener]); }
    /** Sends an event through the element and those around it, as a browser does. */
    send(type: string, event: object = {}) {
      let stopped = false;
      const all = { target: this, defaultPrevented: false, preventDefault() { all.defaultPrevented = true; }, stopPropagation: () => { stopped = true; }, ...event };
      if (type !== 'message') { early.listeners.get(type)?.forEach((listener) => listener(all)); }
      for (let at: Element | undefined = this; at && !stopped; at = at.parent) {
        at.listeners.get(type)?.forEach((listener) => listener(all));
        if (type === 'click' && !at.disabled) { at.onclick?.(); }
      }
      if (!stopped && this !== late) { late.listeners.get(type)?.forEach((listener) => listener(all)); }
    }
    focus() {
      focused = this;
      this.send('focusin');
    }
    matches() { return false; } // only asked for :focus-visible, which brings an element into view
    select() { focused = this; }
  }
  const early = new Element(); // The listeners of the window that hear an event before the elements do,
  const late = new Element(); // and those that hear it afterwards.
  const body = new Element();
  const parts = new Map<string, Element>();
  const part = (id: string) => {
    if (!parts.has(id)) {
      parts.set(id, new Element());
      body.append(parts.get(id)!);
    }
    return parts.get(id)!;
  };
  let under: Element | undefined; // what the pointer is on
  const posted: Message[] = [];
  let hear: () => void = () => undefined;
  const create = () => new Element();
  const context = createContext({
    acquireVsCodeApi: () => ({ postMessage: (message: Message) => { posted.push(structuredClone(message)); hear(); } }),
    // A message to a real worker is a copy as well.
    ELK: class {
      private readonly engine = new ELK({ workerFactory: (url: string) => new Worker(url) });
      layout(graph: object) { return this.engine.layout(structuredClone(graph)); }
    },
    Worker, URL: { createObjectURL: () => 'blob:' }, fetch: async () => ({ blob: async () => undefined }),
    document: { body, getElementById: part, createElement: create, createElementNS: create, elementFromPoint: () => under, get activeElement() { return focused ?? body; }, hasFocus: () => true },
    addEventListener: (type: string, listener: Listener, capture = false) => (capture ? early : late).addEventListener(type, listener),
    ResizeObserver: class { observe() {} }, performance, setTimeout, clearTimeout, atob, btoa,
  });
  const load = (...file: string[]) => runInContext(readFileSync(join(media, ...file), 'utf8'), context);
  for (const name of ['layout.js', 'canvas.js']) { load('schematic', name); }
  load('waves', 'scale.js');
  for (const name of ['symbols.js', 'sheet.js', 'layout.js', 'check.js', 'arrange.js', 'route.js', 'place.js', 'values.js', 'move.js', 'wire.js']) { load('spice', name); }
  load('spice', 'page.js');
  const send = (data: object) => late.send('message', { data });
  let request = 0;
  const wait = (word: string) => new Promise<Message>((done, fail) => {
    const from = posted.length;
    hear = () => {
      const found = posted.slice(from).find(({ type }) => [word, 'drawn', 'different', 'failed', 'asked'].includes(type));
      if (found?.type === word) { done(found); } else if (found) { fail(new Error(JSON.stringify(found))); }
    };
  });
  return {
    part, posted, context, send, wait,
    focused: () => focused,
    /** Shows a level and waits for the page to report the given word. */
    show(level: Level, word = 'drawn', more: object = {}) {
      const end = wait(word);
      send({ type: 'show', request: ++request, keep: false, path: level.trail.map((s, i) => i ? `${s.name} (${level.netlist.circuits[s.circuit].name})` : s.name),
        sheet: level.sheet, selection: null, limit: { nodes: 500, edges: 1200 }, texts: TEXTS, ...more });
      return end;
    },
    element: (name: string) => part('drawing').all().find((e) => e.classes.has('element') && e.getAttribute('aria-label')?.startsWith(`${name} `))!,
    press(element: Element, key: string, repeat = false) {
      element.focus();
      element.send('keydown', { key, repeat });
    },
    click(element: Element) {
      early.send('pointerdown');
      element.send('click');
    },
    /** Presses the pointer on an element, moves it by some pixels and lets it go, unless something else happens before. */
    async drag(element: Element, dx: number, dy: number, before: () => void = () => undefined) {
      element.send('pointerdown', { button: 0, clientX: 100, clientY: 100 });
      for (const part of [0.5, 1]) { late.send('pointermove', { buttons: 1, clientX: 100 + dx * part, clientY: 100 + dy * part }); }
      before();
      late.send('pointerup');
      element.send('click');
    },
    /** Pulls a wire from a terminal to a part of the drawing. */
    async pull(name: string, to: Element | undefined, before?: () => void) {
      under = to;
      await this.drag(this.terminal(name), 50, 0, before);
      under = undefined;
    },
    terminal: (name: string) => part('drawing').all().find((e) => e.classes.has('terminal') && e.textContent.startsWith(`${name} `))!,
    net: (name: string) => part('drawing').all().find((e) => e.classes.has('wire') && e.textContent.split('.').at(-1) === name)!,
    key(key: string, more: object = {}) { (focused ?? body).send('keydown', { key, repeat: false, ...more }); },
    port: (name: string) => part('drawing').all().find((e) => e.classes.has('port') && e.textContent.startsWith(name))!,
    lit: () => body.all().filter((e) => e.classes.has('lit')).length,
  };
}

const whole = new Level(devices, top('devices.sp'));
const index = (level: Level, name: string) => level.sheet.elements.findIndex((e) => e.name === name);
const inside = (name: string) => new Level(devices, whole.inside(index(whole, name))!);

test('SPICE-02 the page draws every element and reports what it drew', async () => {
  const page = openPage();
  const end = await page.show(whole);
  assert.deepEqual([end.request, end.symbols], [1, whole.sheet.elements.length - 1], 'all but the coupling, which is written below');
  for (const { name } of whole.sheet.elements) { assert.ok(page.element(name), name); }
  assert.ok(page.part('table').hidden);
});

test('T43 a drawing that differs from the netlist is not shown', async () => {
  const page = openPage();
  await page.show(whole);
  // A drawing that loses a wire, whatever the reason.
  runInContext('const { arrange } = spiceArrange; spiceArrange.arrange = async (...a) => { const d = await arrange(...a); d.wires.shift(); return d; };', page.context);
  const end = await page.show(whole, 'different');
  assert.ok(Number(end.problems) > 0);
  assert.equal(page.part('drawing').children.length, 0);
  assert.equal(page.part('table').hidden, false);
  assert.match(page.part('problems').textContent, /^Different.*is (not drawn|split)/);
  assert.ok(page.part('connections').disabled, 'there is no drawing to go back to');
  for (const { name } of whole.sheet.elements.filter((e) => e.terminals.length)) { assert.ok(page.part('nets').textContent.includes(`${name}:`), name); }
});

test('SPICE-02 the table lists every terminal with its net and the name in the results', async () => {
  const page = openPage();
  const level = inside('X1');
  await page.show(level);
  page.click(page.part('connections'));
  assert.equal(page.part('table').hidden, false);
  const rows = page.part('nets').children[1].children.map((row) => row.children.map((cell) => cell.textContent));
  assert.deepEqual(rows, [['in', 'a', 'portX1:inRb:-'], ['mid', 'x1.mid', 'X1:outX2:in'], ['0 (Ground)', '0', 'X1:lowX2:lowVbias:-'],
    ['out', 'out', 'portX2:out'], ['q', 'x1.q · 2 V', 'Vbias:+Rb:+']]);
  page.click(page.part('nets').all().find((e) => e.text === 'X2:in')!);
  assert.deepEqual(page.posted.at(-1)!.selection, { element: 1, terminal: 0 });
});

test('SPICE-03 a click selects an element, a terminal or a net, and one beside them nothing', async () => {
  const page = openPage();
  await page.show(whole);
  const last = () => { const { type, selection } = page.posted.at(-1)!; return [type, selection]; };
  const m1 = index(whole, 'M1');
  page.click(page.element('M1'));
  assert.deepEqual(last(), ['select', { element: m1 }]);
  assert.equal(page.part('selected').textContent, 'M1 · nmos · MN · W=2u L=0.18u · d=d g=a s=0 b=0');
  assert.ok(page.element('M1').classes.has('lit'));
  page.click(page.element('M1').all().filter((e) => e.classes.has('terminal'))[0]);
  assert.deepEqual(last(), ['select', { element: m1, terminal: 0 }]);
  assert.equal(page.element('M1').classes.has('lit'), false);
  const wire = page.part('drawing').all().find((e) => e.classes.has('wire') && e.textContent === 'j')!;
  page.click(wire);
  assert.deepEqual(last(), ['select', { net: 'j' }]);
  assert.equal(page.part('selected').textContent, 'j · B1:+, Rp:+');
  page.click(page.part('drawing'));
  assert.deepEqual(last(), ['select', null]);
  assert.equal(page.lit(), 0);
  assert.ok(page.part('goto').disabled);
});

test('SPICE-03 a selection from the netlist is shown and not sent back', async () => {
  const page = openPage();
  await page.show(whole);
  const count = page.posted.length;
  const select = (selection: Selection, request: number) => page.send({ type: 'select', request, selection });
  select({ element: 0 }, 1);
  assert.ok(page.element('VCC').classes.has('lit'));
  select({ element: 1 }, 0);
  assert.ok(page.element('VCC').classes.has('lit'), 'a message for an earlier drawing changes nothing');
  assert.equal(page.posted.length, count);
  for (const id of ['goto', 'wave']) {
    page.part(id).onclick?.();
    assert.equal(page.posted.at(-1)!.type, id);
  }
  page.posted.length = 0;
  page.key('w');
  assert.deepEqual(page.posted.map(({ type }) => type), ['wave']);
});

test('SPICE-02 the keyboard opens a body, goes on there and comes back', async () => {
  const page = openPage();
  await page.show(whole);
  const arrow = (name: string) => page.element(name).querySelector('.open')!;
  page.press(arrow('X2'), 'Enter', true);
  assert.notEqual(page.posted.at(-1)!.type, 'open', 'a held key counts once');
  page.press(arrow('X2'), 'Enter');
  assert.deepEqual(page.posted.at(-1), { type: 'open', request: 1, element: index(whole, 'X2') });
  const body = inside('X2');
  await page.show(body);
  assert.equal(page.focused(), page.element(body.sheet.elements[0].name));
  page.press(page.focused()!, 'Backspace');
  assert.deepEqual(page.posted.at(-1), { type: 'up', request: 2, index: 0 });
  await page.show(whole);
  assert.equal(page.focused(), arrow('X2'));
});

test('SPICE-03 an update keeps the last drawing until the new one is ready', async () => {
  const page = openPage();
  await page.show(whole);
  page.press(page.element('M1'), 'Enter');
  const update = page.show(whole, 'drawn', { keep: true, selection: { element: index(whole, 'M1') } });
  const old = page.element('M1');
  assert.ok(old, 'the old drawing is still there');
  assert.ok(page.part('notice').hidden);
  const count = page.posted.length;
  page.click(old);
  assert.equal(page.posted.length, count, 'but its elements have other numbers now');
  await update;
  assert.notEqual(page.element('M1'), old);
  assert.ok(page.element('M1').classes.has('lit'));
  assert.equal(page.focused(), page.element('M1'));
});

test('SPICE-02 a large circuit is drawn only after a question, and its updates without one', async () => {
  const page = openPage();
  const limit = { nodes: 10, edges: 1200 };
  await page.show(whole, 'asked', { limit });
  assert.match(page.part('text').textContent, /^Large: 41 elements, \d+ wires$/);
  assert.equal(page.part('action').textContent, 'Draw Anyway');
  const drawn = page.wait('drawn');
  page.part('action').onclick!();
  await drawn;
  await page.show(whole, 'drawn', { limit, keep: true });
  await page.show(whole, 'asked', { limit });
});

test('SPICE-02 a circuit without elements says so', async () => {
  const page = openPage();
  const netlist = structuredClone(devices);
  netlist.circuits[0].elements = [];
  await page.show(new Level(netlist, top('empty.sp')), 'empty');
  assert.equal(page.part('text').textContent, 'Empty');
});

test('SPICE-02 the search visits elements and nets by name and by model', async () => {
  const page = openPage();
  await page.show(whole);
  const find = page.part('find');
  const type = (value: string) => { find.value = value; find.send('input'); return page.part('found').textContent; };
  assert.equal(type('amplifier'), '1 / 2');
  assert.deepEqual(page.posted.at(-1)!.selection, { element: index(whole, 'X1') });
  find.send('keydown', { key: 'Enter' });
  assert.deepEqual(page.posted.at(-1)!.selection, { element: index(whole, 'X2') });
  assert.equal(type('a_very_long'), '1 / 1');
  assert.deepEqual(page.posted.at(-1)!.selection, { net: 'a_very_long_name_of_a_net_that_is_shortened' });
  assert.equal(type('nothing'), 'No match');
});

interface Moved extends Message { step: number; places: Places }
const moved = (page: ReturnType<typeof openPage>) => page.posted.filter(({ type }) => type === 'moved') as Moved[];
const scale = (page: ReturnType<typeof openPage>) => Number(/scale\((.+)\)/.exec(view(page))![1]);
const view = (page: ReturnType<typeof openPage>) => (page.part('drawing').children[0].style as { transform: string }).transform;

test('SPICE-12 a dragged symbol goes to the grid, and nothing else moves', async () => {
  const page = openPage();
  await page.show(whole);
  const m1 = index(whole, 'M1');
  const before = view(page);
  const drawn = page.wait('drawn');
  const step = 10 * scale(page);
  page.press(page.element('M1'), 'r'); // A symbol that is only focused can be turned as well.
  await drawn;
  const [{ places: turned }] = moved(page);
  assert.equal(turned.elements[m1]!.turn, 1);
  const again = page.wait('drawn');
  await page.drag(page.element('M1'), 200 * step, 0);
  const end = await again;
  assert.deepEqual([end.placed, end.named], [true, 0]);
  const [, { step: number, places }] = moved(page);
  assert.equal(number, 2);
  const was = turned.elements[m1]!;
  assert.deepEqual({ ...places.elements[m1], y: was.y }, { ...was, x: was.x + 200 });
  assert.deepEqual({ ...places, elements: places.elements.map((p, i) => i === m1 ? was : p) }, turned);
  assert.equal(places.elements[index(whole, 'K1')], null, 'a coupling is written below and has no place');
  assert.equal(view(page), before, 'the view stays under the pointer');
  assert.equal(page.part('selected').textContent.split(' ')[0], 'M1');
  assert.ok(page.element('M1').classes.has('lit'), 'and what was moved is selected');
});

test('SPICE-12 a press without a move selects, and Escape puts a held symbol back', async () => {
  const page = openPage();
  await page.show(whole);
  await page.drag(page.element('M1'), 2, 2);
  assert.deepEqual(page.posted.at(-1)!.selection, { element: index(whole, 'M1') });
  await page.drag(page.element('M2'), 200, 50, () => {
    assert.ok(page.element('M2').getAttribute('transform')?.startsWith('translate('), 'it follows the pointer');
    assert.ok(page.part('drawing').querySelector('.guides'), 'with lines to where it is connected');
    page.key('Escape');
  });
  assert.equal(page.element('M2').getAttribute('transform'), undefined);
  assert.equal(page.part('drawing').querySelector('.guides'), undefined);
  assert.deepEqual(moved(page), []);
  assert.deepEqual(page.posted.at(-1)!.selection, { element: index(whole, 'M1') }, 'nor is this a click');
});

test('SPICE-12 the keys and buttons turn, mirror and move what was chosen last, also a port', async () => {
  const page = openPage();
  const body = inside('X1');
  await page.show(body);
  const buttons = () => ['turn', 'mirror', 'undo', 'redo', 'automatic'].filter((id) => !page.part(id).disabled);
  assert.deepEqual(buttons(), [], 'nothing is chosen');
  const after = async (act: () => void) => {
    const drawn = page.wait('drawn');
    act();
    await drawn;
    return moved(page).at(-1)!.places;
  };
  const out = body.sheet.ports.indexOf('out');
  page.click(page.port('out').children[0]);
  assert.deepEqual(page.posted.at(-1)!.selection, { net: 'out' });
  assert.deepEqual(buttons(), ['turn', 'mirror']);
  const first = await after(() => page.part('mirror').onclick!());
  assert.deepEqual([first.ports[out]!.mirror, first.ports[out]!.turn], [true, 0]);
  assert.deepEqual(buttons(), ['turn', 'mirror', 'automatic'], 'undo waits for the answer of the extension');
  const second = await after(() => page.key('ArrowDown', { altKey: true }));
  assert.equal(second.ports[out]!.x, first.ports[out]!.x);
  assert.ok(second.ports[out]!.y > first.ports[out]!.y);
  page.click(page.element('X2'));
  const third = await after(() => page.key('x'));
  assert.deepEqual(third.elements[1], { ...second.elements[1], mirror: true });
  page.click(page.part('drawing'));
  assert.deepEqual(buttons(), ['automatic']);
  const count = page.posted.length;
  page.key('r');
  page.key('ArrowUp', { altKey: true });
  assert.equal(page.posted.length, count);
});

test('SPICE-12 undo is asked of the extension, and only its last answer counts', async () => {
  const page = openPage();
  await page.show(whole);
  const answer = (more: object) => page.send({ type: 'placed', request: 1, fixed: false, undo: true, redo: false, ...more });
  let drawn = page.wait('drawn');
  await page.drag(page.element('M1'), 300, 0);
  await drawn;
  const [{ places }] = moved(page);
  drawn = page.wait('drawn');
  await page.drag(page.element('M1'), 300, 0);
  await drawn;
  const count = page.posted.length;
  answer({ step: 1, places }); // The answer to the first move comes after the second one.
  assert.ok(page.part('undo').disabled);
  answer({ step: 2 });
  assert.equal(page.part('undo').disabled, false);
  assert.equal(page.posted.length, count, 'the page shows the places already');
  page.key('z', { metaKey: true });
  assert.deepEqual(page.posted.at(-1), { type: 'undo', request: 1, step: 3 });
  drawn = page.wait('drawn');
  answer({ step: 3, places, redo: true });
  assert.equal((await drawn).placed, true);
  page.key('Z', { ctrlKey: true, shiftKey: true });
  assert.deepEqual(page.posted.at(-1), { type: 'redo', request: 1, step: 4 });
  drawn = page.wait('drawn');
  answer({ places: null, undo: false }); // Without a number the extension changed the places by itself.
  assert.equal((await drawn).placed, undefined, 'the automatic drawing is back');
  assert.ok(page.part('automatic').disabled && page.part('undo').disabled);
});

test('SPICE-12 with a file that cannot be used, a drag moves the view and nothing is sent', async () => {
  const page = openPage();
  await page.show(whole, 'drawn', { fixed: true });
  const count = page.posted.length;
  const before = view(page);
  await page.drag(page.element('M1'), 200, 0);
  assert.notEqual(view(page), before);
  await page.drag(page.element('M1'), 0, 0);
  page.key('r');
  assert.deepEqual(page.posted.slice(count).map(({ type }) => type), ['select']);
  assert.ok(page.part('turn').disabled);
});

test('SPICE-12 a large circuit with places is drawn without a question, and automatically only after one', async () => {
  const page = openPage();
  await page.show(whole);
  let drawn = page.wait('drawn');
  await page.drag(page.element('M1'), 300, 0);
  await drawn;
  const [{ places }] = moved(page);
  const limit = { nodes: 10, edges: 1200 };
  assert.equal((await page.show(whole, 'drawn', { limit, places })).placed, true);
  const asked = page.wait('asked');
  page.part('automatic').onclick!();
  await asked;
  assert.equal(page.posted.at(-2)!.type, 'automatic');
});

const edits = (page: ReturnType<typeof openPage>) => page.posted.filter(({ type }) => type === 'edit').map(({ type, request, ...more }) => more);

test('SPICE-12 a wire from a terminal ends at a terminal, a wire or a port, and over nothing it is given up', async () => {
  const page = openPage();
  const body = inside('X1');
  await page.show(body, 'drawn', { edits: true });
  const from = { element: 0, terminal: body.sheet.elements[0].terminals.findIndex((t) => t.name === 'out') };
  const name = `${body.sheet.elements[0].name}:out`;
  const next = () => page.send({ type: 'edited', request: 1 });
  const count = page.posted.length;
  await page.pull(name, page.part('drawing'));
  await page.pull(name, page.terminal(name));
  assert.equal(page.posted.length, count, 'nothing was chosen either');
  await page.pull(name, page.terminal('Rb:+'), () => {
    assert.ok(page.part('drawing').querySelector('.pulled'));
    assert.ok(page.terminal('Rb:+').classes.has('aim'), 'the terminal under the pointer shows it');
  });
  assert.equal(page.part('drawing').querySelector('.pulled'), undefined);
  assert.ok(!page.terminal('Rb:+').classes.has('aim'));
  const rb = index(body, 'Rb');
  assert.deepEqual(edits(page), [{ op: 'connect', ...from, to: { element: rb, terminal: 0 }, places: null }]);
  await page.pull(name, page.port('in').children[0]);
  await page.drag(page.element('Rb'), 200, 0);
  assert.deepEqual([edits(page).length, moved(page).length], [1, 0], 'one edit after another, and no symbol moves meanwhile');
  next();
  await page.pull(name, page.port('in').children[0]);
  next();
  assert.deepEqual(edits(page).at(-1)!.to, { net: 'in' });
  await page.pull('Rb:+', page.net('mid').children[0], () => page.key('Escape'));
  assert.equal(edits(page).length, 2, 'Escape gives it up');
  await page.pull('Rb:+', page.net('mid').children[0]);
  assert.deepEqual(edits(page).at(-1)!.to, { net: 'mid' });
  assert.deepEqual(moved(page), [], 'the symbol stays');
});

test('SPICE-12 a sign at a terminal stands for that terminal, since a port can be ground outside', async () => {
  const page = openPage();
  const body = inside('X1');
  await page.show(body, 'drawn', { edits: true });
  const vbias = index(body, 'Vbias');
  assert.equal(body.sheet.elements[vbias].terminals[1].net, '0');
  assert.equal(body.circuit.elements[vbias].terminals[1].net, 'low');
  const ground = page.element('Vbias').all().find((e) => e.classes.has('ground'))!;
  await page.pull('Rb:+', ground);
  assert.deepEqual(edits(page).at(-1)!.to, { element: vbias, terminal: 1 });
});

test('SPICE-12 buttons and keys edit what is selected', async () => {
  const page = openPage();
  await page.show(whole, 'drawn', { edits: true });
  const names = ['add', 'connect', 'disconnect', 'value', 'delete'];
  const on = () => names.filter((id) => !page.part(id).disabled);
  const last = () => {
    const { places, ...edit } = edits(page).at(-1)!;
    page.send({ type: 'edited', request: 1 });
    return edit;
  };
  assert.deepEqual(on(), ['add'], 'nothing is selected');
  page.key('v');
  page.key('Delete');
  assert.deepEqual(edits(page), []);
  page.key('a');
  assert.deepEqual(on(), [], 'until the extension answers');
  assert.deepEqual(last(), { op: 'add' });
  const m1 = index(whole, 'M1');
  page.click(page.element('M1'));
  assert.deepEqual(on(), names);
  for (const [key, op] of [['c', 'connect'], ['d', 'disconnect'], ['v', 'value'], ['Delete', 'delete']]) {
    page.key(key);
    assert.deepEqual(last(), { op, element: m1 });
    page.click(page.part(op));
    assert.deepEqual(last(), { op, element: m1 });
  }
  page.element('M1').send('dblclick');
  assert.deepEqual(last(), { op: 'value', element: m1 });
  page.click(page.terminal('M1:g'));
  assert.deepEqual(on(), ['add', 'connect', 'disconnect', 'value'], 'a terminal cannot be deleted');
  page.key('d');
  assert.deepEqual(last(), { op: 'disconnect', element: m1, terminal: 1 });
  const count = edits(page).length;
  page.key('c', { ctrlKey: true });
  page.key('d', { shiftKey: true });
  page.key('v', { repeat: true });
  assert.equal(edits(page).length, count);
  page.click(page.net('b').children[0]);
  assert.deepEqual(on(), ['add'], 'nor a net');
});

test('SPICE-12 where nothing can be edited, the buttons say why, and a terminal moves its symbol', async () => {
  const page = openPage();
  page.part('add').setAttribute('title', 'Add');
  await page.show(whole, 'drawn', { edits: 'Too old' });
  assert.ok(['add', 'connect', 'value', 'delete'].every((id) => page.part(id).disabled && (page.part(id) as unknown as { title: string }).title === 'Too old'));
  const drawn = page.wait('drawn');
  await page.drag(page.terminal('M1:g'), 200, 0);
  await drawn;
  assert.equal(moved(page).length, 1);
});

test('SPICE-12 an edit takes the places along, and what is new comes into view and stays', async () => {
  const page = openPage();
  await page.show(whole, 'drawn', { edits: true });
  let drawn = page.wait('drawn');
  await page.drag(page.element('M1'), 200, 0);
  await drawn;
  const [{ places }] = moved(page);
  page.key('a');
  assert.deepEqual(edits(page).at(-1)!.places, places);
  const more = structuredClone(devices);
  more.circuits[0].elements.splice(3, 0, { name: 'R99', kind: 'resistor', location: null, terminals: [{ name: '+', net: 'n1', location: null }, { name: '-', net: 'n2', location: null }] });
  const level = new Level(more, top('devices.sp'));
  const known = { elements: [...places.elements.slice(0, 3), null, ...places.elements.slice(3)], ports: places.ports };
  await page.show(level, 'drawn', { edits: true, keep: true, reveal: true, selection: { element: 3 }, places: known });
  assert.equal(page.focused(), page.element('R99'), 'the keyboard goes on there');
  assert.deepEqual(['add', 'delete'].map((id) => page.part(id).disabled), [false, false]);
  page.key('v');
  const { elements } = edits(page).at(-1)!.places as Places;
  assert.ok(elements[3]);
  assert.deepEqual(elements.filter((_, i) => i !== 3), places.elements, 'nothing else moves');
  // The view moves, and the netlist is saved: the new symbol has no place in the file yet.
  page.key('ArrowLeft');
  page.key('ArrowLeft');
  await page.show(level, 'drawn', { edits: true, keep: true, selection: { element: 3 }, places: { ...known, elements: [...known.elements] } });
  page.key('v');
  assert.deepEqual((edits(page).at(-1)!.places as Places).elements[3], elements[3]);
});

test('SPICE-13 the values of the last run stand on the drawing, in the table and at the selection', async () => {
  const page = openPage();
  await page.show(whole);
  const drawing = () => page.part('drawing').all().filter((e) => e.classes.has('value')).map((e) => [e.children[0].text, e.children.at(-1)!.text]);
  const [m1, q1, rpar] = ['M1', 'Q1', 'Rpar'].map((name) => index(whole, name));
  const message = { type: 'values', request: 1, title: 'devices.sp', plot: 'Transient Analysis', axis: { name: 'time', kind: 'time' }, x: packed(1.25e-6), cursor: true,
    nets: [['a', packed(1.23456789)], ['d', packed(-0.0005)], ['j', packed(NaN)]], currents: [[rpar, -1, packed(-19.6923e-6)], [m1, 0, packed(3e-3)], [m1, 1, packed(0)], [q1, 1, packed(1e-6)]] };
  page.send(message);
  assert.deepEqual(drawing(), [], 'nobody asked for them');
  page.click(page.part('values'));
  assert.deepEqual([page.posted.at(-1), page.part('values').getAttribute('aria-pressed')], [{ type: 'values', request: 1, on: true }, 'true']);
  assert.deepEqual([page.part('place').hidden, page.part('place').textContent], [false, 'Reading']);
  page.send({ ...message, request: 0 });
  assert.deepEqual(drawing(), [], 'those of another drawing are not shown');
  page.send(message);
  const { values, missing } = page.posted.at(-1)!;
  assert.deepEqual([page.posted.at(-1)!.type, Number(values) + Number(missing) >= 5, missing], ['valued', true, 0]);
  assert.equal(page.part('place').textContent, 'Transient Analysis · time = 1.25 µs · Cursor A');
  const seen = new Map(drawing() as Array<[string, string]>);
  assert.equal(seen.get('a: 1.23457 V'), '1.235 V', 'four digits on the drawing, and six at the pointer');
  assert.equal(seen.get('d: −500 µV'), '−500 µV');
  assert.equal(seen.get('j: –'), '–', 'no number');
  assert.match(seen.get('Rpar: −19.6923 µA')!, /^[↑↓←→] 19\.7 µA$/);
  assert.match(seen.get('M1: i(d) 3 mA, i(g) 0 A')!, /^[↑↓] 3 mA$/, 'the drain current');
  assert.equal(seen.has('Q1: i(b) 1 µA'), false, 'the current of the base alone is not that of the transistor');

  page.click(page.part('drawing').all().find((e) => e.classes.has('value') && e.children[0].text.startsWith('Rpar'))!);
  assert.deepEqual(page.posted.at(-1)!.selection, { element: rpar }, 'a value leads to its element');
  assert.match(page.part('selected').textContent, / · −19\.6923 µA$/);
  page.click(page.element('M1').all().filter((e) => e.classes.has('terminal'))[0]);
  assert.match(page.part('selected').textContent, /^M1:d → d · −500 µV · 3 mA$/);
  page.click(page.part('connections'));
  const rows = () => page.part('nets').children[1].children.map((row) => row.children.map((cell) => cell.textContent));
  assert.deepEqual(rows().find(([net]) => net === 'a')!.slice(0, 3), ['a', 'a', '1.23457 V']);
  assert.deepEqual(rows().find(([net]) => net === '0 (Ground)')![2], '', 'ground is no signal of the results');

  // Off again, with the key this time
  page.click(page.part('connections'));
  page.key('o');
  assert.deepEqual([page.posted.at(-1), drawing(), page.part('place').hidden], [{ type: 'values', request: 1, on: false }, [], true]);
  assert.equal(page.part('selected').textContent, 'M1:d → d');
  assert.equal(page.part('nets').children[0].children[0].children.length, 3, 'the column is gone');
});

test('SPICE-13 the selected transistor shows measured values, zero and missing columns separately', async () => {
  const page = openPage();
  const element = index(whole, 'M1');
  await page.show(whole, 'drawn', { selection: { element }, values: true });
  const row = page.part('operating');
  const at = (gm: number) => page.send({ type: 'values', request: 1, plot: 'DC Sweep', title: '', cursor: true, nets: [], currents: [], operating: [
    { element, parameter: 'gm', unit: 'S', value: packed(gm) }, { element, parameter: 'vth', unit: 'V', value: packed(-0.72) },
    { element, parameter: 'cgs', unit: 'F', value: packed(2.5e-15) }, { element, parameter: 'gds', unit: 'S' }] });
  at(0);
  assert.deepEqual(row.children.map((e) => e.textContent), ['Operating values', 'gm 0 S', 'vth −720 mV', 'cgs 2.5 fF', 'gds —']);
  assert.equal(row.children[4].getAttribute('title'), 'Missing gds');
  page.click(row.children[4]);
  assert.deepEqual(page.posted.at(-1), { type: 'operating', request: 1, element, parameter: 'gds' });
  at(250e-6);
  assert.equal(row.children[1].textContent, 'gm 250 µS');
  page.send({ type: 'stale', text: 'Edited' });
  assert.ok(row.hidden);
  page.send({ type: 'stale' });
  assert.ok(!row.hidden);
  page.send({ type: 'select', request: 1, selection: { element: index(whole, 'Q1') } });
  at(1);
  assert.ok(row.hidden, 'the old answer cannot label a new device');
  page.send({ type: 'select', request: 1, selection: { element } });
  page.key('o');
  assert.ok(row.hidden);
});

test('SPICE-13 values end with their drawing, and a reason stands in their place', async () => {
  const page = openPage();
  await page.show(whole);
  const count = () => page.part('drawing').all().filter((e) => e.classes.has('value')).length;
  const operating = { type: 'values', request: 1, title: '', plot: 'Operating Point', x: packed(0), cursor: false, nets: [['j', packed(1)]], currents: [] };
  page.key('o');
  page.send(operating);
  assert.deepEqual([count(), page.part('place').textContent], [1, 'Operating Point']);
  page.send({ ...operating, plot: 'AC Analysis', axis: { name: 'frequency', kind: 'frequency' }, x: packed(1e3), nets: [['j', packed(0.3, -0.4)]] });
  assert.equal(page.part('place').textContent, 'AC Analysis · frequency = 1 kHz · First point');
  assert.equal(page.part('drawing').all().find((e) => e.classes.has('value'))!.children.at(-1)!.text, '500 mV ∠−53.13°');
  // The same circuit is read again, and the user still wants the values.
  const again = page.show(whole, 'drawn', { keep: true });
  assert.equal(page.part('place').textContent, 'Reading');
  await again;
  assert.equal(count(), 0, 'the new drawing waits for its own values');
  page.send(operating);
  assert.equal(count(), 0, 'and does not take those of the last one');
  page.send({ ...operating, request: 2 });
  assert.equal(count(), 1);
  page.send({ type: 'values', request: 2, reason: 'The netlist has changed' });
  assert.deepEqual([count(), page.part('place').textContent], [0, 'The netlist has changed']);
  page.send({ type: 'say', request: 3, path: ['devices.sp'], text: 'It cannot be read' });
  assert.deepEqual([page.part('values').disabled, page.part('place').hidden], [true, true]);

  // A panel that is opened again goes on as the last one ended. From then on, the page knows better.
  const next = openPage();
  await next.show(whole, 'drawn', { values: true });
  assert.deepEqual([next.part('values').getAttribute('aria-pressed'), next.part('place').textContent], ['true', 'Reading']);
  next.key('o');
  await next.show(whole, 'drawn', { values: true });
  assert.deepEqual([next.part('values').getAttribute('aria-pressed'), next.part('place').hidden], ['false', true]);
});
