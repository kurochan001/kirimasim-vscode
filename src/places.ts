// The file with the places of the symbols beside a netlist, `<netlist>.layout.json` (SPICE-12). The
// netlist says what is connected, and this file only where the user put each symbol. It names elements and
// ports as the netlist does, so it survives a change of the netlist. This file has no dependency on VS Code.

import type { Circuit, Sheet } from './netlist';

export const SCHEMA = 'kirimasim.spice-layout/1';
export const ENDING = '.layout.json';
/** No place is further away, so that a drawing stays one that can be computed. */
const FAR = 100_000;
export const MAX_BYTES = 4 * 1024 * 1024;

/** The middle of a symbol in steps of the grid. It is mirrored from left to right and then turned clockwise by quarters. */
export interface Place {
  x: number;
  y: number;
  turn: number;
  mirror: boolean;
}

/** One for each element and port of a sheet, or null for one that has no place yet. */
export interface Places {
  elements: Array<Place | null>;
  ports: Array<Place | null>;
}

/** By name in lower case, with the name as it is written. */
type Named<T> = Map<string, { name: string; value: T }>;

export interface CircuitPlaces {
  elements: Named<Place>;
  ports: Named<Place>;
}

/** The circuits of a netlist by their names. The top level has the empty one. */
export type Layout = Named<CircuitPlaces>;

const KINDS = ['elements', 'ports'] as const;

const isPlain = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Only the fields that are known, so that writing the file again loses nothing. */
function fields(value: unknown, at: string, known: readonly string[]): Record<string, unknown> {
  if (!isPlain(value)) {
    throw new Error(`${at} is not an object`);
  }
  const extra = Object.keys(value).find((key) => !known.includes(key));
  if (extra !== undefined) {
    throw new Error(`${at} has the unknown entry ${JSON.stringify(extra)}`);
  }
  return value;
}

function named<T>(value: unknown, at: string, read: (value: unknown, at: string) => T): Named<T> {
  if (!isPlain(value)) {
    throw new Error(`${at} is not an object`);
  }
  const found: Named<T> = new Map();
  for (const [name, item] of Object.entries(value)) {
    const place = `${at}[${JSON.stringify(name)}]`;
    if (found.has(name.toLowerCase())) {
      throw new Error(`${place} is there twice`);
    }
    found.set(name.toLowerCase(), { name, value: read(item, place) });
  }
  return found;
}

function readPlace(value: unknown, at: string): Place {
  const { x, y, turn = 0, mirror = false } = fields(value, at, ['x', 'y', 'turn', 'mirror']);
  if (![x, y].every((v) => Number.isInteger(v) && Math.abs(v as number) <= FAR)) {
    throw new Error(`${at} needs whole numbers x and y up to ${FAR}`);
  }
  if (![0, 90, 180, 270].includes(turn as number) || typeof mirror !== 'boolean') {
    throw new Error(`${at} has a turn other than 0, 90, 180 and 270, or a mirror other than true and false`);
  }
  return { x: x as number, y: y as number, turn: turn as number / 90, mirror };
}

/** Throws an error that names what is wrong. */
export function parse(text: string): Layout {
  const { schema, circuits } = fields(JSON.parse(text.replace(/^\ufeff/, '')), 'the file', ['schema', 'circuits']);
  if (schema !== SCHEMA) {
    throw new Error(`schema is ${JSON.stringify(schema)}, not ${JSON.stringify(SCHEMA)}`);
  }
  return named(circuits, 'circuits', (circuit, at) => {
    const { elements = {}, ports = {} } = fields(circuit, at, KINDS);
    return { elements: named(elements, `${at}.elements`, readPlace), ports: named(ports, `${at}.ports`, readPlace) };
  });
}

/** One line for each symbol, so that a change of one place is a change of one line. */
export function print(layout: Layout): string {
  const place = ({ x, y, turn, mirror }: Place) =>
    `{"x": ${x}, "y": ${y}${turn ? `, "turn": ${turn * 90}` : ''}${mirror ? ', "mirror": true' : ''}}`;
  const block = <T>(items: Named<T>, indent: string, write: (value: T) => string) => items.size
    ? `{\n${[...items.values()].map(({ name, value }) => `${indent}  ${JSON.stringify(name)}: ${write(value)}`).join(',\n')}\n${indent}}` : '{}';
  const circuits = block(layout, '  ', (circuit) => block<Named<Place>>(
    new Map(KINDS.map((kind) => [kind, { name: kind, value: circuit[kind] }])), '    ', (items) => block(items, '      ', place)));
  return `{\n  "schema": ${JSON.stringify(SCHEMA)},\n  "circuits": ${circuits}\n}\n`;
}

/** The places for a sheet, or null if its circuit is placed automatically. */
export function placesFor(layout: Layout, circuit: Circuit, sheet: Sheet): Places | null {
  const found = layout.get(circuit.name.toLowerCase())?.value;
  if (!found) {
    return null;
  }
  const take = (items: Named<Place>, names: string[]) => names.map((name) => items.get(name.toLowerCase())?.value ?? null);
  const places = { elements: take(found.elements, sheet.elements.map((e) => e.name)), ports: take(found.ports, sheet.ports) };
  return [...places.elements, ...places.ports].some(Boolean) ? places : null;
}

/** What the page sent as the places of a sheet, or undefined if it is none. */
export function checked(value: unknown, sheet: Sheet): Places | undefined {
  if (!isPlain(value)) {
    return undefined;
  }
  const list = (items: unknown, count: number) => {
    if (!Array.isArray(items) || items.length !== count) {
      return undefined;
    }
    const good = items.every((p) => p === null || isPlain(p) && [p.x, p.y].every((v) => Number.isInteger(v) && Math.abs(v as number) <= FAR)
      && [0, 1, 2, 3].includes(p.turn as number) && typeof p.mirror === 'boolean');
    return good ? (items as Array<Place | null>).map((p) => p && { x: p.x, y: p.y, turn: p.turn, mirror: p.mirror }) : undefined;
  };
  const [elements, ports] = [list(value.elements, sheet.elements.length), list(value.ports, sheet.ports.length)];
  return elements && ports && [...elements, ...ports].some(Boolean) ? { elements, ports } : undefined;
}

/**
 * The places of a circuit after the user moved something on its sheet. Names that the circuit no longer has
 * are dropped. A port that this instance ties to ground has no symbol on the sheet, and keeps its place.
 */
export function placed(circuit: Circuit, sheet: Sheet, places: Places, before?: CircuitPlaces): CircuitPlaces {
  const collect = (names: string[], known: string[], values: Array<Place | null>, old?: Named<Place>): Named<Place> => {
    const now = new Map(names.map((name, i) => [name.toLowerCase(), values[i]]));
    return new Map(known.flatMap((name) => {
      const key = name.toLowerCase();
      const value = now.get(key) ?? old?.get(key)?.value;
      return value ? [[key, { name, value }] as const] : [];
    }));
  };
  return {
    elements: collect(sheet.elements.map((e) => e.name), circuit.elements.map((e) => e.name), places.elements, before?.elements),
    ports: collect(sheet.ports, circuit.ports, places.ports, before?.ports),
  };
}

/** The layout with other places for one circuit, or with none, so that it is placed automatically. */
export function changed(layout: Layout, circuit: string, places?: CircuitPlaces): Layout {
  const next = new Map(layout);
  if (places) { next.set(circuit.toLowerCase(), { name: circuit, value: places }); } else { next.delete(circuit.toLowerCase()); }
  return next;
}
