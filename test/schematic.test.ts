import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { readSchematic, Schematic } from '../src/design';
import { DetailResult } from '../src/protocol';

type Graph = Schematic['graph'];
interface Box { id: string; x: number; y: number; width: number; height: number; ports: Array<{ id: string; pin: string; x: number; y: number }>;
  labels?: Array<{ height: number }>; layoutOptions: Record<string, string> }
interface Placed { width: number; height: number; children: Box[]; edges: Array<{ id: string; sources: string[]; targets: string[]; sections?: unknown[] }> }

const root = resolve('.');
const { arrival, convert, find, lines, short } = require(join(root, 'media', 'schematic', 'graph.js')) as {
  arrival(from: string[], to: string[], graph: Graph): { node: number; arrow: boolean };
  convert(graph: Graph): Placed; find(graph: Graph, text: string): number[]; lines(node: Graph['nodes'][number]): string[]; short(text: string, max?: number): string };
const layouts = require(join(root, 'media', 'schematic', 'layout.js')) as (create: () => unknown, limit: number) => {
  place(graph: string): Promise<string>; stop(word: string): void };
const ELK = require('elkjs/lib/elk-api.js');
const { Worker } = require('elkjs/lib/elk-worker.min.js');
const graphs: Graph[] = JSON.parse(readFileSync('docs/example/schematic.json', 'utf8')).graphs;
const layout = async (graph: Graph): Promise<Placed> =>
  new ELK({ workerFactory: (url: string) => new Worker(url) }).layout(convert(graph));

test('P14 M1 every edge of the example is drawn between nodes that do not overlap', async () => {
  for (const graph of graphs) {
    const placed = await layout(graph);
    assert.equal(placed.children.length, graph.nodes.length);
    assert.equal(placed.edges.length, graph.edges.length);
    assert.ok(placed.edges.every((edge) => edge.sections?.length));
    // The drawing extends an instance by its name above the box that elkjs placed.
    const boxes = placed.children.map((box) => ({ ...box, top: box.y - (box.labels?.[0].height ?? 0) }));
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.ok(
      a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.top || b.y + b.height <= a.top,
      `${graph.nodes[Number(a.id)].name} covers ${graph.nodes[Number(b.id)].name}`)));
  }
});

test('P14 M1 the same graph always gets the same drawing', async () => {
  // elkjs numbers all objects of a process in $H.
  const plain = async () => JSON.stringify(await layout(graphs[0]), (key, value) => key === '$H' ? undefined : value);
  assert.equal(await plain(), await plain());
});

test('P14 M1 each driver of a pin keeps a line of its own', () => {
  const node = (name: string, kind = 'assign') => ({ kind, name });
  const graph: Graph = { definition: 'm', omitted: {}, nodes: [node('a'), node('b'), node('u', 'instance'), node('q', 'register')],
    edges: [{ from: 0, to: 2, toPin: 'in', signal: 'bus', select: '[3:0]' }, { from: 1, to: 2, toPin: 'in', signal: 'bus', select: '[7:4]' },
      { from: 0, to: 2, toPin: 'in', signal: 'bus', select: '[9:8]' }, { from: 2, fromPin: 'clk', to: 3, toPin: 'event', signal: 'clk' }] };
  const { children, edges } = convert(graph);
  const sideOf = (id: string) => children.flatMap((c) => c.ports).find((p) => p.id === id) as unknown as { layoutOptions: Record<string, string> };
  assert.notEqual(edges[0].targets[0], edges[1].targets[0]);
  assert.equal(edges[0].targets[0], edges[2].targets[0]); // Two parts from one driver share its line.
  assert.deepEqual(children[2].ports.map((p) => p.pin), ['in', 'in', 'clk']);
  assert.equal(sideOf(edges[3].targets[0]).layoutOptions['elk.port.side'], 'SOUTH');
  assert.equal(sideOf(edges[3].sources[0]).layoutOptions['elk.port.side'], 'EAST');
});

test('P14 M1 a layout that is replaced, cancelled or too long does not disturb the next one', async () => {
  const workers: string[] = [];
  const { place, stop } = layouts(() => {
    const own = workers.push('runs') - 1;
    return {
      // A stopped worker never answers, like the real one.
      layout: (graph: string) => new Promise((done) => setImmediate(() => {
        if (graph !== 'slow' && workers[own] === 'runs') {
          done(`${graph} by ${own}`);
        }
      })),
      terminateWorker: () => { workers[own] = 'ended'; },
    };
  }, 50);
  assert.equal(await place('a'), 'a by 0');
  assert.equal(await place('b'), 'b by 0', 'a finished layout keeps its worker');
  const replaced = place('slow');
  assert.deepEqual(await Promise.all([replaced, place('c')]), ['replaced', 'c by 1']);
  const cancelled = place('slow');
  stop('cancelled');
  assert.equal(await cancelled, 'cancelled');
  assert.equal(await place('slow'), 'timeout');
  assert.equal(await place('d'), 'd by 3');
  assert.deepEqual(workers, ['ended', 'ended', 'ended', 'runs']);
  stop('cancelled'); // Nothing runs, so nothing ends.
  assert.equal(await place('e'), 'e by 3');
});

test('P14 M1 a long name keeps both ends', () => {
  const name = `${'a'.repeat(300)}_last_part`;
  assert.equal(short('plain'), 'plain');
  assert.equal(short(name).length, 34);
  assert.ok(short(name).startsWith('aaa') && short(name).endsWith('_last_part'));
  assert.deepEqual(lines({ kind: 'instance', name: 'u', definition: 'leaf' }), ['u', 'leaf']);
  assert.deepEqual(lines({ kind: 'constant', name: 'x', value: "4'h3" }), ['x', "4'h3"]);
});

test('P14 M1 a search finds nodes by name, module, signal and pin, whole names first', () => {
  const graph: Graph = { definition: 'm', omitted: {}, nodes: [{ kind: 'port', name: 'req_valid' }, { kind: 'instance', name: 'u_fifo', definition: 'Queue' },
    { kind: 'instance', name: 'u_out', definition: 'stage' }, { kind: 'register', name: 'q[3:0]' }, { kind: 'assign', name: 'valid' }],
  edges: [{ from: 1, fromPin: 'head', to: 2, toPin: 'tail', signal: 'n_valid' }, { from: 2, fromPin: 'last', to: 3, signal: 'next' },
    { from: 4, to: 3, toPin: 'event', signal: 'valid' }] };
  assert.deepEqual(find(graph, 'valid'), [4, 0, 1]); // The name, a part of a name, and the driver of a signal.
  assert.deepEqual(find(graph, ' QUEUE '), [1]);
  assert.deepEqual(find(graph, 'next'), [2]); // No node has the name of this signal.
  assert.deepEqual(find(graph, 'q'), [0, 3, 1]);
  assert.deepEqual(find(graph, 'q[3'), [3]); // Not a pattern.
  assert.deepEqual([find(graph, 'head'), find(graph, 'tail')], [[1], [2]]); // The pins of both ends.
  assert.deepEqual(find(graph, 'event'), []); // The pin of a clock is not a name of the design.
  assert.deepEqual([find(graph, ''), find(graph, '  '), find(graph, 'none')], [[], [], []]);
});

test('P14 M1 the keyboard goes on at the instance that was left, otherwise at the first node', () => {
  const graph: Graph = { definition: 'm', omitted: {}, edges: [], nodes: [{ kind: 'port', name: 'clk' }, { kind: 'register', name: 'u_b' },
    { kind: 'instance', name: 'u_a', itemId: 'a' }, { kind: 'instance', name: 'u_b', itemId: 'b' }] };
  const first = { node: 0, arrow: false };
  assert.deepEqual(arrival(['top', 'u_b'], ['top'], graph), { node: 3, arrow: true }); // Not the register of that name.
  assert.deepEqual(arrival(['top', 'u_a', 'u_x'], ['top'], graph), { node: 2, arrow: true }); // Two levels at once.
  assert.deepEqual(arrival(['top'], ['top', 'u_a'], graph), first);
  assert.deepEqual(arrival(['top'], ['top'], graph), first);
  assert.deepEqual(arrival(['other', 'u_b'], ['top'], graph), first);
  assert.deepEqual(arrival(['top', 'u_gone'], ['top'], graph), first);
});

test('P14 M1 a schematic is shown only when all its blocks match', async () => {
  const path = 'docs/example/schematic.json';
  const answer = { runId: 'r1', itemId: 'p1', name: '回路', path: [], graph: graphs[0], sources: {} };
  const bytes = Buffer.from(JSON.stringify(answer));
  const block = (offset: number): DetailResult => {
    const end = Math.min(offset + 1000, bytes.length);
    return { runId: 'r1', itemId: 'p1', origin: 'instances[0]', schematic: { path, offset, size: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      base64: bytes.subarray(offset, end).toString('base64'), next: end === bytes.length ? null : end } };
  };
  const read = (item: string, change: (part: DetailResult, offset: number) => DetailResult = (part) => part, current = () => true) =>
    readSchematic('r1', item, path, async (offset) => change(block(offset), offset), current);
  assert.deepEqual(await read('p1'), answer);
  assert.equal(await read('p1', (part) => part, () => false), undefined);
  const failed = async (work: Promise<unknown>) => await work.catch(() => undefined) === undefined;
  assert.ok(await failed(read('p2')));
  assert.ok(await failed(read('p1', (part, offset) => offset ? { ...part, changed: { reason: 'changed' } } as DetailResult : part)));
  assert.ok(await failed(read('p1', (part, offset) => offset === 1000
    ? { ...part, schematic: { ...part.schematic as object, base64: Buffer.alloc(1000).toString('base64') } } : part)));
});
