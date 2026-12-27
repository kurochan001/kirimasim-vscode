import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { Schematic } from '../src/design';

type Graph = Schematic['graph'];
type Listener = (event: object) => void;
interface Press { key: string; repeat?: boolean }

const folder = join(resolve('.'), 'media', 'schematic');
const ELK = require('elkjs/lib/elk-api.js');
const { Worker } = require('elkjs/lib/elk-worker.min.js');
const graphs: Graph[] = JSON.parse(readFileSync('docs/example/schematic.json', 'utf8')).graphs;

/** The real page.js with as much of a document as it needs. An element that is removed or hidden loses the focus, as in a browser. */
function openPage() {
  let focused: Element | undefined;
  const user = { inside: true }; // whether the page has the focus, and not another part of the window
  class Element {
    children: Element[] = [];
    parent?: Element;
    textContent = '';
    tabIndex = 0;
    style = {};
    dataset = {};
    clientWidth = 800;
    clientHeight = 600;
    onclick?: () => void;
    classList = { toggle: () => undefined };
    private readonly attributes = new Map<string, string>();
    private readonly listeners = new Map<string, Listener[]>();
    private concealed = false;
    get hidden() { return this.concealed; }
    set hidden(value: boolean) {
      this.concealed = value;
      if (value && this.contains(focused)) { focused = undefined; }
    }
    get lastElementChild() { return this.children.at(-1); }
    setAttribute(name: string, value: unknown) { this.attributes.set(name, String(value)); }
    getAttribute(name: string) { return this.attributes.get(name); }
    append(child: Element) {
      child.parent = this;
      this.children.push(child);
    }
    appendChild(child: Element) { this.append(child); }
    replaceChildren() {
      if (this !== focused && this.contains(focused)) { focused = undefined; }
      this.children = [];
    }
    contains(other?: Element): boolean { return other !== undefined && (other === this || this.contains(other.parent)); }
    all(): Element[] { return [this, ...this.children.flatMap((child) => child.all())]; }
    querySelector(selector: string) { return this.querySelectorAll(selector)[0]; }
    querySelectorAll(selector: string) {
      return this.all().filter((element) => element.getAttribute('class')?.split(' ').includes(selector.slice(1)));
    }
    getBoundingClientRect() { return { left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }; }
    addEventListener(type: string, listener: Listener) { this.listeners.set(type, [...this.listeners.get(type) ?? [], listener]); }
    send(type: string, event: object = {}) {
      this.listeners.get(type)?.forEach((listener) => listener({ preventDefault() {}, stopPropagation() {}, ...event }));
    }
    focus() { focused = this; }
  }
  const body = new Element();
  const parts = new Map<string, Element>();
  const part = (id: string) => {
    let element = parts.get(id);
    if (!element) {
      parts.set(id, element = Object.assign(new Element(), { value: '' }));
      body.append(element);
    }
    return element;
  };
  const posted: Array<Record<string, unknown>> = [];
  let hear = (): void => undefined;
  const early = new Element(); // The listeners of the window that hear an event before the elements do,
  const late = new Element(); // and those that hear it afterwards.
  const create = () => new Element();
  runInNewContext(['canvas.js', 'page.js'].map((name) => readFileSync(join(folder, name), 'utf8')).join('\n'), {
    acquireVsCodeApi: () => ({ postMessage: (message: Record<string, unknown>) => {
      posted.push(message);
      hear();
    } }),
    ELK,
    schematicGraph: require(join(folder, 'graph.js')),
    schematicLayouts: () => ({ stop() {}, place: (graph: unknown) =>
      new ELK({ workerFactory: (url: string) => new Worker(url) }).layout(graph) }),
    document: { body, getElementById: part, createElement: create, createElementNS: create, get activeElement() { return focused ?? body; },
      hasFocus: () => user.inside },
    addEventListener: (type: string, listener: Listener, capture = false) => (capture ? early : late).addEventListener(type, listener),
    ResizeObserver: class { observe() {} },
    URL: { createObjectURL: () => 'blob:' },
    fetch: async () => ({ blob: async () => undefined }),
    performance,
  });
  return {
    part, posted, user,
    focused: () => focused,
    arrow: (name: string) => part('drawing').all().find((element) => element.getAttribute('aria-label') === `Open: ${name}`)!,
    press(element: Element, press: Press) {
      let stopped = false;
      const event = { ...press, target: element, stopPropagation: () => { stopped = true; } };
      element.focus();
      early.send('keydown', event);
      element.send('keydown', event);
      if (!stopped) { late.send('keydown', event); }
    },
    click(element: Element) {
      element.focus();
      early.send('pointerdown');
      element.send('click');
    },
    /** Shows a level and waits for the page to report the given word. */
    show: (graph: Graph, path: string[], word = 'drawn', texts = {}) => new Promise<void>((done) => {
      hear = () => {
        if (posted.at(-1)?.type === word) { done(); }
      };
      late.send('message', { data: { type: 'show', graph, path, texts: { open: 'Open', counts: '', ...texts } } });
    }),
  };
}

const named = (definition: string): Graph => {
  const graph = graphs.find((g) => g.definition === definition)!;
  return { ...graph, nodes: graph.nodes.map((node) => node.kind === 'instance' ? { ...node, itemId: `i-${node.name}` } : node) };
};
const outer = named('accumulator');
const inner = named(outer.nodes.find((node) => node.name === 'half[0].add')!.definition!);

const levels = ['accumulator', 'half[0].add'];

test('P14 M1 the keyboard goes on in the new drawing after each level', async () => {
  const page = openPage();
  await page.show(outer, levels.slice(0, 1));
  assert.equal(page.focused(), undefined, 'the first drawing takes no focus');

  page.press(page.arrow('half[0].add'), { key: 'Enter' });
  assert.equal(page.posted.at(-1)?.type, 'open');
  await page.show(inner, levels);
  const first = page.part('drawing').querySelector('.node');
  assert.equal(page.focused(), first);

  page.press(first, { key: 'Backspace' });
  assert.deepEqual({ ...page.posted.at(-1) }, { type: 'up', index: 0 });
  await page.show(outer, levels.slice(0, 1));
  assert.equal(page.focused(), page.arrow('half[0].add'));

  const count = page.posted.length;
  page.press(page.arrow('half[0].add'), { key: 'Backspace' });
  assert.equal(page.posted.length, count, 'there is no level above');
});

test('P14 M1 the keyboard goes on in a large module after it is drawn anyway', async () => {
  const page = openPage();
  await page.show(outer, levels.slice(0, 1));
  page.press(page.arrow('half[0].add'), { key: 'Enter' });
  await page.show(inner, levels, 'asked', { large: 'Large', drawAnyway: 'Draw Anyway', placing: 'Placing', cancel: 'Cancel' });
  const action = page.part('action');
  page.press(action, { key: 'Enter' });
  action.onclick?.();
  assert.equal(action.textContent, 'Cancel');
  while (page.posted.at(-1)?.type !== 'drawn') { await new Promise((done) => setImmediate(done)); }
  assert.equal(page.focused(), page.part('drawing').querySelector('.node'));
});

test('P14 M1 a new level takes no focus after a click or when the user has moved on', async () => {
  const page = openPage();
  await page.show(outer, levels.slice(0, 1));
  page.click(page.arrow('half[0].add'));
  assert.equal(page.posted.at(-1)?.type, 'open');
  await page.show(inner, levels);
  assert.equal(page.focused(), undefined);

  page.press(page.part('drawing').querySelector('.node'), { key: 'Backspace' });
  page.user.inside = false;
  await page.show(outer, levels.slice(0, 1));
  assert.equal(page.focused(), undefined);
});

test('P14 M1 a held key counts once, and Backspace edits the text of the search', async () => {
  const page = openPage();
  await page.show(outer, levels.slice(0, 1));
  await page.show(inner, levels);
  const count = page.posted.length;
  const node = page.part('drawing').querySelector('.node');
  for (const key of ['Enter', ' ', 'Backspace']) { page.press(node, { key, repeat: true }); }
  page.press(page.part('find'), { key: 'Backspace' });
  assert.equal(page.posted.length, count);
  page.press(node, { key: 'Enter' });
  assert.equal(page.posted.at(-1)?.type, 'source');
});
