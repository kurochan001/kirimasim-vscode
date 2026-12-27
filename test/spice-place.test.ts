import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { Level, Netlist, Sheet, top } from '../src/netlist';
import type { Place, Places } from '../src/places';

type Point = [number, number];
type Rect = [number, number, number, number];
interface Pin { index: number; at: Point; net: string; side: string; flag?: boolean; text?: string }
interface Shape { element?: number; port?: string; x: number; y: number; pins: Pin[]; rects: Rect[]; body: Rect; texts: Array<{ text: string; at: Point; tall?: boolean; end?: boolean }> }
interface Drawing { x: number; y: number; width: number; height: number; symbols: Shape[]; wires: Array<{ net: string; points: Point[] }>; names: Array<{ net: string; text: string }>;
  notes: object[]; lost: string[] }
interface Way { turn: number; mirror: boolean }

const code = (name: string) => require(join(resolve('.'), 'media', 'spice', name));
const { arrange } = code('arrange.js') as { arrange(sheet: Sheet, place: (graph: unknown) => Promise<unknown>): Promise<Drawing> };
const { compare, overlaps } = code('check.js') as { compare(drawing: Drawing, sheet: Sheet): object[]; overlaps(drawing: Drawing): Record<string, number> };
const { draw, placesOf, nearest, shapes } = code('place.js') as { draw(sheet: Sheet, places: Places, options?: { limit?: number; pause?: () => Promise<void> }): Promise<Drawing>;
  placesOf(drawing: Drawing, sheet: Sheet): Places; nearest(shape: Shape, place: Place, others: Array<{ shape: Shape; place: Place }>): Place;
  shapes(sheet: Sheet, places: Places, planned: object): Array<Shape | undefined> };
const { plan } = code('layout.js') as { plan(sheet: Sheet): object };
const { route } = code('route.js') as { route(rects: Rect[], nets: Array<{ pins: Array<{ at: Point; side: string }> }>, options?: { limit?: number; pause?: () => Promise<void> }): Promise<{ lines: Array<Point[][] | undefined>; work: number }> };
const { face, quarter, flip } = code('symbols.js') as { face(point: Point, way: Way): Point; quarter(way: Way): Way; flip(way: Way): Way };
const ELK = require('elkjs/lib/elk-api.js');
const { Worker } = require('elkjs/lib/elk-worker.min.js');
const elk = new ELK({ workerFactory: (url: string) => new Worker(url) });

const fixture = (name: string): Netlist => JSON.parse(readFileSync(join('test', 'fixtures', 'spice', `${name}.json`), 'utf8'));
const NAMES = ['opamp_two_stage', 'gilbert_mixer', 'passive_filters', 'sram_2x2', 'devices'];
const levels = (netlist: Netlist): Level[] => [new Level(netlist, top('t.sp')),
  ...netlist.instances.map(({ path, circuit }) => new Level(netlist, [...top('t.sp'), { name: path, circuit, path }]))];
const automatic = async (sheet: Sheet) => placesOf(await arrange(sheet, (graph) => elk.layout(graph)), sheet);
const UPRIGHT = { turn: 0, mirror: false };
const list = ({ elements, ports }: Places) => [...elements, ...ports];
const change = <T>(items: T[], i: number, item: T) => items.map((old, k) => k === i ? item : old);

/** The places with one symbol put at the free place that is nearest to the wanted one, as the page does it. */
function move(sheet: Sheet, places: Places, i: number, to: Partial<Place>): Places {
  const all = list(places).map((p, k) => k === i ? { ...p!, ...to } : p);
  const split = (flat: Array<Place | null>): Places => ({ elements: flat.slice(0, sheet.elements.length), ports: flat.slice(sheet.elements.length) });
  const drawn = shapes(sheet, split(all), plan(sheet));
  const others = drawn.flatMap((shape, k) => shape && k !== i ? [{ shape, place: all[k]! }] : []);
  return split(change(all, i, nearest(drawn[i]!, all[i]!, others)));
}

test('SPICE-12 every drawing from places agrees with its netlist, whatever was moved, turned and mirrored', async () => {
  let state = 1;
  const random = (n: number) => { state = (state * 1103515245 + 12345) % 2 ** 31; return Math.floor(state / 2 ** 31 * n); };
  const ways = new Set<string>();
  for (const name of NAMES) {
    for (const { sheet, trail } of levels(fixture(name))) {
      let places = await automatic(sheet);
      for (let step = 0; step < 12; step++) {
        const drawing = await draw(sheet, places);
        const at = `${name} ${trail[trail.length - 1].name}, step ${step}`;
        assert.deepEqual(compare(drawing, sheet), [], at);
        const { covered, slanted } = overlaps(drawing);
        assert.deepEqual({ covered, slanted }, { covered: 0, slanted: 0 }, at);
        // A symbol stands where it was put, and its pins are on the grid.
        assert.deepEqual(placesOf(drawing, sheet), places, at);
        assert.ok(drawing.symbols.every((s) => s.pins.every((p) => p.at.every((v) => v % 10 === 0))), at);
        const all = list(places);
        const movable = all.flatMap((p, i) => p ? [i] : []);
        const i = movable[random(movable.length)];
        const { x, y } = all[i]!;
        const way = { turn: random(4), mirror: random(2) === 1 };
        ways.add(`${way.turn}${way.mirror}`);
        places = move(sheet, places, i, { x: x + random(41) - 20, y: y + random(41) - 20, ...way });
      }
    }
  }
  assert.equal(ways.size, 8);
});

test('SPICE-12 the automatic drawing with its symbols on the grid needs no name in place of a wire', async () => {
  for (const name of NAMES) {
    for (const { sheet } of levels(fixture(name))) {
      const drawing = await draw(sheet, await automatic(sheet));
      assert.deepEqual(drawing.lost, [], name);
      assert.deepEqual(overlaps(drawing), { covered: 0, touching: 0, slanted: 0, struck: 0 }, name);
    }
  }
});

test('SPICE-12 the same places always give the same drawing, also with pauses', async () => {
  const { sheet } = levels(fixture('gilbert_mixer'))[0];
  const places = await automatic(sheet);
  const drawing = await draw(sheet, places);
  assert.deepEqual(await draw(sheet, places, { pause: () => new Promise((done) => { setImmediate(done); }) }), drawing);
});

test('SPICE-12 a quarter turn is clockwise, and a mirror image is as seen', () => {
  const at = (way: Way) => (['up', 'left'] as const).map((side) => face(side === 'up' ? [0, -1] : [-1, 0], way).join());
  assert.deepEqual(at(UPRIGHT), ['0,-1', '-1,0']);
  assert.deepEqual(at(quarter(UPRIGHT)), ['1,0', '0,-1']);
  assert.deepEqual(at(flip(UPRIGHT)), ['0,-1', '1,0']);
  assert.deepEqual(at(flip(quarter(UPRIGHT))), ['-1,0', '0,-1'], 'what was at the right is at the left');
  for (let turn = 0; turn < 4; turn++) {
    for (const mirror of [false, true]) {
      const way = { turn, mirror };
      assert.deepEqual(flip(flip(way)), way);
      assert.deepEqual(quarter(quarter(quarter(quarter(way)))), way);
    }
  }
});

test('SPICE-12 names stay readable: level beside a symbol, and never upside down in a box', async () => {
  const { sheet } = levels(fixture('devices'))[0];
  let places = await automatic(sheet);
  const find = (name: string) => sheet.elements.findIndex((e) => e.name === name);
  const [m1, x2] = [find('M1'), find('X2')];
  const named = (drawing: Drawing, i: number) => drawing.symbols.find((s) => s.element === i)!;
  for (let turn = 0; turn < 4; turn++) {
    places = move(sheet, move(sheet, places, m1, { turn }), x2, { turn });
    const drawing = await draw(sheet, places);
    const [mos, box] = [named(drawing, m1), named(drawing, x2)];
    assert.ok(mos.texts.every((text) => !text.tall));
    assert.ok(box.texts.every((text) => !!text.tall === (turn % 2 === 1)));
    // The gate is at the left, the top, the right and the bottom, and the names are at the other side.
    const gate = mos.pins.find((p) => p.index === 1)!;
    assert.equal(gate.side, ['WEST', 'NORTH', 'EAST', 'SOUTH'][turn]);
    const [tx, ty] = mos.texts[0].at;
    assert.ok([tx > 0, ty > 0, tx < 0, ty < 0][turn]);
  }
});

test('SPICE-12 an element without a place goes near what it is connected to', async () => {
  const { sheet } = levels(fixture('opamp_two_stage'))[0];
  const places = await automatic(sheet);
  const rz = sheet.elements.findIndex((e) => e.name === 'RZ');
  const drawing = await draw(sheet, { ...places, elements: change(places.elements, rz, null) });
  assert.deepEqual(compare(drawing, sheet), []);
  const found = placesOf(drawing, sheet);
  const near = (p: Place) => Math.hypot(p.x - places.elements[rz]!.x, p.y - places.elements[rz]!.y);
  assert.ok(near(found.elements[rz]!) < 30, `${near(found.elements[rz]!)} steps from where it was`);
  assert.deepEqual({ ...found, elements: change(found.elements, rz, null) }, { ...places, elements: change(places.elements, rz, null) }, 'and nothing else moves');
  // Without any connection it goes below the rest, and without any place there is still a drawing.
  const lonely: Sheet = { ...sheet, elements: [...sheet.elements, { name: 'Rnew', kind: 'resistor', terminals: [{ name: '+', net: 'new1' }, { name: '-', net: 'new2' }] }] };
  const extended = await draw(lonely, { ...places, elements: [...places.elements, null] });
  assert.deepEqual(compare(extended, lonely), []);
  assert.ok(placesOf(extended, lonely).elements.at(-1)!.y > Math.max(...places.elements.map((p) => p?.y ?? 0)));
  assert.deepEqual(compare(await draw(sheet, { elements: places.elements.map(() => null), ports: [] }), sheet), []);
});

test('SPICE-12 places on top of each other are taken apart, so that no pin can be taken for another', async () => {
  for (const { sheet } of levels(fixture('devices'))) {
    const pile = { elements: sheet.elements.map(() => ({ x: 0, y: 0, ...UPRIGHT })), ports: sheet.ports.map(() => ({ x: 0, y: 0, ...UPRIGHT })) };
    const drawing = await draw(sheet, pile);
    assert.deepEqual(compare(drawing, sheet), []);
    const bodies = drawing.symbols.map(({ x, y, body: [a, b, c, d] }) => [a + x, b + y, c + x, d + y]);
    assert.ok(bodies.every((a, i) => bodies.slice(0, i).every((b) => a[0] >= b[2] + 5 || b[0] >= a[2] + 5 || a[1] >= b[3] + 5 || b[1] >= a[3] + 5)));
  }
});

test('SPICE-12 a net for which no wire is found is named at its pins', async () => {
  const { sheet } = levels(fixture('opamp_two_stage'))[0];
  const places = await automatic(sheet);
  const drawing = await draw(sheet, places, { limit: 100 });
  assert.ok(drawing.lost.length > 3);
  assert.deepEqual(compare(drawing, sheet), [], 'and the drawing still says what the netlist says');
  for (const net of drawing.lost) {
    assert.ok(!drawing.wires.some((w) => w.net === net) && !drawing.names.some((n) => n.net === net), net);
    assert.ok(drawing.symbols.flatMap((s) => s.pins).filter((p) => p.net === net).every((p) => p.flag && p.text === net), net);
  }
});

test('SPICE-12 the router goes around, crosses at right angles and gives up at a pin that is shut in', async () => {
  const pin = (x: number, y: number, side: string) => ({ at: [x, y] as Point, side });
  const wall: Rect = [5, -5, 6, 5];
  const { lines: [around] } = await route([wall], [{ pins: [pin(0, 0, 'EAST'), pin(12, 0, 'WEST')] }]);
  assert.equal(around!.length, 1);
  assert.deepEqual([around![0][0], around![0].at(-1)].sort(), [[0, 0], [12, 0]]);
  assert.ok(around![0].some(([, y]) => Math.abs(y) === 6), 'past the end of the wall');
  const { lines: [level, upright] } = await route([], [{ pins: [pin(0, 0, 'EAST'), pin(10, 0, 'WEST')] }, { pins: [pin(5, -6, 'SOUTH'), pin(5, 6, 'NORTH')] }]);
  assert.deepEqual([level!.flat().sort(), upright!.flat().sort()], [[[0, 0], [10, 0]], [[5, -6], [5, 6]]]);
  const cell: Rect[] = [[-3, -3, 3, -2], [-3, 2, 3, 3], [-3, -3, -2, 3], [2, -3, 3, 3]];
  const { lines: [shut, other], work } = await route(cell, [{ pins: [pin(0, 0, 'EAST'), pin(20, 0, 'WEST')] }, { pins: [pin(10, 0, 'EAST'), pin(15, 0, 'WEST')] }]);
  assert.equal(shut, undefined);
  assert.deepEqual(other!.flat().sort(), [[10, 0], [15, 0]]);
  assert.ok(work < 10_000, `${work} places`);
});
