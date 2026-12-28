import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { Level, Netlist, Sheet, top } from '../src/netlist';
import type { Places } from '../src/places';

type Point = [number, number];
type Rect = [number, number, number, number];
interface Shape { element?: number; port?: string; x: number; y: number; body: Rect; rects: Rect[]; inner?: Rect[]; leads?: Array<[Point, Point]>; pins: Array<{ index: number; at: Point; net: string; flag?: boolean }> }
interface Drawing { x: number; y: number; width: number; height: number; symbols: Shape[]; wires: Array<{ net: string; points: Point[] }>;
  names: Array<{ net: string; text: string; x: number; y: number; width: number; height: number }>; notes: Array<{ text: string; at: Point }> }
interface Put { net?: string; element?: number; text: string; x: number; y: number; width: number; height: number }

const code = (name: string) => require(join(resolve('.'), 'media', 'spice', name));
const { values, arrow } = code('values.js') as { arrow(symbol: Shape, value: number): string | undefined;
  values(drawing: Drawing, voltages: Map<string, string>, currents: Map<number, string>): { placed: Put[]; missing: Put[] } };
const { arrange } = code('arrange.js') as { arrange(sheet: Sheet, place: (graph: unknown) => Promise<unknown>): Promise<Drawing> };
const { draw, placesOf } = code('place.js') as { draw(sheet: Sheet, places: Places): Promise<Drawing>; placesOf(drawing: Drawing, sheet: Sheet): Places };
const ELK = require('elkjs/lib/elk-api.js');
const { Worker } = require('elkjs/lib/elk-worker.min.js');
const elk = new ELK({ workerFactory: (url: string) => new Worker(url) });

const fixture = (name: string): Netlist => JSON.parse(readFileSync(join('test', 'fixtures', 'spice', `${name}.json`), 'utf8'));
const NAMES = ['opamp_two_stage', 'gilbert_mixer', 'passive_filters', 'sram_2x2', 'devices'];
const levels = (netlist: Netlist): Level[] => [new Level(netlist, top('t.sp')),
  ...netlist.instances.map(({ path, circuit }) => new Level(netlist, [...top('t.sp'), { name: path, circuit, path }]))];
const automatic = (sheet: Sheet) => arrange(sheet, (graph) => elk.layout(graph));
const netsOf = (sheet: Sheet) => [...new Set([...sheet.ports, ...sheet.elements.flatMap((e) => e.terminals.map((t) => t.net))])].filter((net) => net !== '0');

const box = ({ x, y, width, height }: Put): Rect => [x, y, x + width, y + height];
const over = (a: Rect, b: Rect) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const moved = (r: Rect, s: Shape): Rect => [r[0] + s.x, r[1] + s.y, r[2] + s.x, r[3] + s.y];
const lines = (points: Point[]) => points.slice(1).map((b, i): Rect => [Math.min(points[i][0], b[0]), Math.min(points[i][1], b[1]), Math.max(points[i][0], b[0]), Math.max(points[i][1], b[1])]);
/** From one box to another, 0 if they meet. */
const gap = (a: Rect, b: Rect) => Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));

test('SPICE-13 a value covers nothing, stands beside what it belongs to, and none is lost without a word', async () => {
  let all = 0;
  let without = 0;
  for (const name of NAMES) {
    for (const { sheet, trail } of levels(fixture(name))) {
      const first = await automatic(sheet);
      for (const drawing of [first, await draw(sheet, placesOf(first, sheet))]) {
        const at = `${name} ${trail.at(-1)!.name}`;
        const nets = netsOf(sheet);
        const { placed, missing } = values(drawing, new Map(nets.map((net, i) => [net, ['1.8 V', '−523.9 mV'][i % 2]])),
          new Map(sheet.elements.map((_, i) => [i, ['↓ 19.7 µA', '0 A'][i % 2]])));
        const things = [...drawing.symbols.flatMap((s) => [...(s.inner ?? s.rects).map((r) => moved(r, s)), ...(s.leads ?? []).flatMap((lead) => lines(lead).map((r) => moved(r, s)))]),
          ...drawing.names.map((n) => box(n)), ...drawing.wires.flatMap(({ points }) => lines(points))];
        for (const [i, value] of placed.entries()) {
          assert.ok(!things.some((thing) => over(box(value), thing)), `${at}: ${JSON.stringify(value)} covers something`);
          assert.ok(!placed.some((other, k) => k < i && over(box(value), box(other))), `${at}: ${JSON.stringify(value)} covers a value`);
          if (value.element !== undefined) {
            const far = (element: boolean) => Math.min(...drawing.symbols.filter((s) => s.element !== undefined && (s.element === value.element) === element)
              .flatMap((s) => (s.inner ?? s.rects).map((r) => gap(box(value), moved(r, s)))));
            assert.ok(far(true) < 10 && far(true) < far(false), `${at}: ${JSON.stringify(value)} is as near to another element`);
          } else {
            const parts = (net: boolean) => [...drawing.names.filter((n) => (n.net === value.net) === net).map((n) => box(n)), ...drawing.wires.filter((w) => (w.net === value.net) === net).flatMap((w) => lines(w.points))];
            const pins = drawing.symbols.flatMap((s) => s.pins.filter((p) => p.net === value.net && (p.flag || s.port !== undefined)).map((p): Rect => [...p.at, ...p.at]));
            const nearest = (rects: Rect[]) => Math.min(Infinity, ...rects.map((r) => gap(box(value), r)));
            assert.ok(nearest(parts(true)) < 5 || nearest(pins) < 200, `${at}: ${JSON.stringify(value)} is not at its net`);
            assert.ok(nearest(parts(true)) < nearest(parts(false)) || nearest(pins) < 200, `${at}: ${JSON.stringify(value)} is nearer to another net`);
          }
        }
        const drawn = drawing.symbols.flatMap((s) => s.element === undefined ? [] : [s.element]);
        const told = (list: Put[]) => list.flatMap((v) => v.element === undefined ? [] : [v.element]).sort((a, b) => a - b);
        assert.deepEqual(told([...placed, ...missing]), drawn.sort((a, b) => a - b), at);
        // A net at a hidden bulk or a controlling terminal only is not on the drawing as a thing of its own.
        const shown = new Set([...placed, ...missing].map((v) => v.net));
        for (const net of new Set([...drawing.wires.map((w) => w.net), ...drawing.symbols.flatMap((s) => s.pins.filter((p) => p.flag && p.net !== '0').map((p) => p.net))])) { assert.ok(shown.has(net), `${at}: ${net}`); }
        all += placed.length + missing.length;
        without += missing.length;
      }
    }
  }
  assert.ok(all > 400 && without / all < 0.1, `${without} of ${all} values find no room`);
});

test('SPICE-13 an arrow shows the way of a current through a symbol as it stands', async () => {
  const sheet = new Level(fixture('devices'), top('devices.sp')).sheet;
  const places = placesOf(await automatic(sheet), sheet);
  const at = (name: string) => sheet.elements.findIndex((e) => e.name === name);
  /** The arrows of a positive and a negative current with a symbol that stands in some way. */
  const arrows = async (name: string, turn: number, mirror = false) => {
    const i = at(name);
    const drawing = await draw(sheet, { ...places, elements: places.elements.map((p, k) => k === i ? { ...p!, x: 200, y: -200, turn, mirror } : p) });
    const symbol = drawing.symbols.find((s) => s.element === i)!;
    const [from, to] = [0, name[0] === 'M' ? 2 : 1].map((index) => symbol.pins.find((p) => p.index === index)!.at);
    const way = Math.abs(to[0] - from[0]) > Math.abs(to[1] - from[1]) ? to[0] > from[0] ? '→' : '←' : to[1] > from[1] ? '↓' : '↑';
    assert.equal(arrow(symbol, 1e-3), way, `${name} ${turn} ${mirror}: from the first terminal to the last one of the current`);
    assert.equal(arrow(symbol, 0), undefined);
    return `${arrow(symbol, 1e-3)}${arrow(symbol, -1e-3)}`;
  };
  assert.deepEqual(await Promise.all([0, 1, 2, 3].map((turn) => arrows('Rpar', turn))), ['↓↑', '←→', '↑↓', '→←']);
  assert.equal(await arrows('Rpar', 1, true), '←→', 'a symbol is mirrored before it is turned');
  assert.equal(await arrows('M1', 0), '↓↑');
  const p = sheet.elements.findIndex((e) => e.kind === 'pmos');
  assert.equal(await arrows(sheet.elements[p].name, 0), '↑↓', 'the drain of a PMOS transistor is below');
  const boxed = (await draw(sheet, places)).symbols.find((s) => (s as Shape & { box?: boolean }).box)!;
  assert.equal(arrow(boxed, 1), undefined, 'a box says nothing about a way');
});
