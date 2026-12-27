import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { Level, Netlist, Selection, top } from '../src/netlist';

type Listener = (event: object) => void;
type Message = Record<string, unknown> & { type: string };

const media = join(resolve('.'), 'media');
const ELK = require('elkjs/lib/elk-api.js');
const { Worker } = require('elkjs/lib/elk-worker.min.js');
const devices: Netlist = JSON.parse(readFileSync('test/fixtures/spice/devices.json', 'utf8'));
const TEXTS = { counts: '', large: 'Large: {0} elements, {1} wires', drawAnyway: 'Draw Anyway', drawAgain: 'Draw Again', placing: 'Placing', cancel: 'Cancel',
  timeout: 'Too long', empty: 'Empty', failed: 'Failed', open: 'Open', noMatch: 'No match', ground: 'Ground', port: 'port', net: 'Net', resultName: 'Result',
  terminals: 'Terminals', different: 'Different', notDrawn: '{0} is not drawn', split: '{0} is split: {1}', joined: '{0} and {1} are one' };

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
    toggleAttribute(name: string, on: boolean) { if (on) { this.attributes.set(name, ''); } else { this.attributes.delete(name); } }
    append(child: Element) { child.parent = this; this.children.push(child); }
    appendChild(child: Element) { this.append(child); }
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
      const all = { target: this, preventDefault() {}, stopPropagation: () => { stopped = true; }, ...event };
      if (type !== 'message') { early.listeners.get(type)?.forEach((listener) => listener(all)); }
      for (let at: Element | undefined = this; at && !stopped; at = at.parent) {
        at.listeners.get(type)?.forEach((listener) => listener(all));
        if (type === 'click' && !at.disabled) { at.onclick?.(); }
      }
      if (!stopped && this !== late) { late.listeners.get(type)?.forEach((listener) => listener(all)); }
    }
    focus() { focused = this; }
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
    document: { body, getElementById: part, createElement: create, createElementNS: create, get activeElement() { return focused ?? body; }, hasFocus: () => true },
    addEventListener: (type: string, listener: Listener, capture = false) => (capture ? early : late).addEventListener(type, listener),
    ResizeObserver: class { observe() {} }, performance, setTimeout, clearTimeout,
  });
  const load = (...file: string[]) => runInContext(readFileSync(join(media, ...file), 'utf8'), context);
  for (const name of ['layout.js', 'canvas.js']) { load('schematic', name); }
  for (const name of ['symbols.js', 'sheet.js', 'layout.js', 'check.js', 'arrange.js']) { load('spice', name); }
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
  page.part('goto').onclick?.();
  assert.equal(page.posted.at(-1)!.type, 'goto');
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
