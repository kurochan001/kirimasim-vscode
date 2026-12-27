// What an edit in the schematic changes in the text of a netlist (SPICE-12, S7b). An edit replaces only
// words and lines at places that kirimaspice reported, and comes with the circuit that it should give.
// kirimaspice reads the changed text before it is used, and `difference` compares the two. This file never
// reads a netlist for its meaning, and it has no dependency on VS Code.

import type { Circuit, Element, Level, Netlist, Place } from './netlist';

const GROUND = '0';

/** A replacement in a text with `\n` between its lines. Several are in order and do not overlap. */
export interface Edit {
  start: number;
  end: number;
  text: string;
}

/** The changes of the text and the circuits that it should then have. */
export interface Plan {
  edits: Edit[];
  circuits: Circuit[];
  /** An element whose value was edited. If the name of its model stands among the values, it may change as well. */
  valued?: string;
}

/** Why an edit cannot be made. The name is that of a file, a net or an element. */
export type Reason = 'included' | 'unplaced' | 'same' | 'alone' | 'spread';
export class Refusal extends Error {
  constructor(readonly reason: Reason, readonly subject = '') {
    super(`${reason} ${subject}`);
  }
}

export interface Pin {
  element: number;
  terminal: number;
}
export type Target = Pin | { net: string };

/** Two nets that both have other terminals: one name everywhere, or only this terminal at the other net. */
export type Way = 'join' | 'move';

/** An element to add. A `card` is a new line `.model` for its model. */
export interface Added {
  kind: string;
  model?: string;
  card?: boolean;
  /** Of a subcircuit: the index of its circuit. */
  circuit?: number;
  value: string;
}

interface Kind {
  letter: string;
  terminals: string[];
  value: string;
  /** The type on a `.model` line, and how a new model is called. */
  type?: string;
  model?: string;
}

/** What can be added, with the names of the terminals as kirimaspice reports them. */
export const KINDS: Record<string, Kind> = {
  resistor: { letter: 'R', terminals: ['+', '-'], value: '1k' },
  capacitor: { letter: 'C', terminals: ['+', '-'], value: '1n' },
  inductor: { letter: 'L', terminals: ['+', '-'], value: '1u' },
  voltage_source: { letter: 'V', terminals: ['+', '-'], value: '1' },
  current_source: { letter: 'I', terminals: ['+', '-'], value: '1m' },
  diode: { letter: 'D', terminals: ['a', 'k'], value: '', type: 'D', model: 'dmod' },
  npn: { letter: 'Q', terminals: ['c', 'b', 'e'], value: '', type: 'NPN', model: 'npn' },
  pnp: { letter: 'Q', terminals: ['c', 'b', 'e'], value: '', type: 'PNP', model: 'pnp' },
  nmos: { letter: 'M', terminals: ['d', 'g', 's', 'b'], value: 'W=10u L=1u', type: 'NMOS(LEVEL=1)', model: 'nmos' },
  pmos: { letter: 'M', terminals: ['d', 'g', 's', 'b'], value: 'W=10u L=1u', type: 'PMOS(LEVEL=1)', model: 'pmos' },
  njf: { letter: 'J', terminals: ['d', 'g', 's'], value: '', type: 'NJF', model: 'njf' },
  pjf: { letter: 'J', terminals: ['d', 'g', 's'], value: '', type: 'PJF', model: 'pjf' },
  vcvs: { letter: 'E', terminals: ['+', '-', 'c+', 'c-'], value: '1' },
  vccs: { letter: 'G', terminals: ['+', '-', 'c+', 'c-'], value: '1m' },
  behavioral_voltage: { letter: 'B', terminals: ['+', '-'], value: 'V=0' },
  behavioral_current: { letter: 'B', terminals: ['+', '-'], value: 'I=0' },
  voltage_switch: { letter: 'S', terminals: ['+', '-', 'c+', 'c-'], value: '', type: 'SW', model: 'sw' },
};

export function apply(text: string, edits: Edit[]): string {
  let at = 0;
  const parts = edits.map(({ start, end, text: next }) => {
    const part = text.slice(at, start) + next;
    at = end;
    return part;
  });
  return parts.join('') + text.slice(at);
}

/** The edits that restore a text, for the text after them. */
export function inverse(text: string, edits: Edit[]): Edit[] {
  let shift = 0;
  return edits.map(({ start, end, text: next }) => {
    const back = { start: start + shift, end: start + shift + next.length, text: text.slice(start, end) };
    shift += next.length - (end - start);
    return back;
  });
}

/** Whether this kirimaspice says enough about a netlist to edit it: from the release after 0.0.4 on. */
export function editable(netlist: Netlist): boolean {
  return netlist.circuits.every((c) => c.models !== undefined);
}

const lower = (text: string) => text.toLowerCase();
const isPin = (target: Target): target is Pin => 'element' in target;

/** The lines of the netlist that was opened. Its file has the number 0. */
class Text {
  private readonly lines: string[];
  private readonly starts: number[] = [];

  constructor(readonly text: string) {
    this.lines = text.split('\n');
    let at = 0;
    for (const line of this.lines) {
      this.starts.push(at);
      at += line.length + 1;
    }
  }

  get count(): number {
    return this.lines.length;
  }

  /** Lines count from 1. */
  line(number: number): string {
    return this.lines[number - 1];
  }

  start(line: number): number {
    return line <= this.count ? this.starts[line - 1] : this.text.length;
  }

  offset({ line, column = 1 }: Place): number {
    const bytes = Buffer.from(this.line(line) ?? '');
    if (line > this.count || column > bytes.length + 1) {
      throw new Refusal('unplaced');
    }
    return this.starts[line - 1] + bytes.toString('utf8', 0, column - 1).length;
  }

  /** New lines behind a line. The last line of a file may have no end. */
  insert(behind: number, lines: string[]): Edit {
    const at = this.start(behind + 1);
    const open = behind >= this.count && !this.text.endsWith('\n') && this.text !== '';
    return { start: at, end: at, text: open ? lines.map((l) => `\n${l}`).join('') : lines.map((l) => `${l}\n`).join('') };
  }
}

/** One circuit of a netlist with its text, for the edits in it. */
export class Editor {
  private readonly source: Text;
  private readonly netlist: Netlist;
  private readonly circuit: Circuit;
  private readonly index: number;

  constructor(private readonly level: Level, text: string) {
    this.source = new Text(text);
    this.netlist = level.netlist;
    this.circuit = level.circuit;
    this.index = level.trail[level.trail.length - 1].circuit;
  }

  // Nets

  private net({ element, terminal }: Pin): string {
    return this.circuit.elements[element].terminals[terminal].net;
  }

  private pins(net: string): Pin[] {
    return this.circuit.elements.flatMap((e, element) => e.terminals.flatMap((t, terminal) => t.net === net ? [{ element, terminal }] : []));
  }

  /** Whether a net has a meaning of its own, besides the terminals that name it. */
  private known(net: string): boolean {
    return net === GROUND || this.circuit.ports.includes(net) || this.netlist.globals.includes(net);
  }

  /** The word that names the net of a terminal, or a refusal if it is not in this file. */
  private word(pin: Pin): Edit {
    const { net, location } = this.circuit.elements[pin.element].terminals[pin.terminal];
    this.own(location);
    const start = this.source.offset(location!);
    const rest = this.source.text.slice(start, this.source.start(location!.line + 1));
    const name = [net, ...(net === GROUND ? ['gnd'] : [])].find((n) => lower(rest.slice(0, n.length)) === n && !/^[^\s,()[\];=]/.test(rest.slice(n.length)));
    if (name === undefined) {
      throw new Refusal('unplaced');
    }
    return { start, end: start + name.length, text: rest.slice(0, name.length) };
  }

  /** Refuse an element that is not written in this file, before the user is asked anything about it. */
  check(index: number): void {
    this.own(this.circuit.elements[index].location);
  }

  private own(place: Place | null | undefined): void {
    if (!place) {
      throw new Refusal('unplaced');
    }
    if (place.file !== 0) {
      throw new Refusal('included', this.netlist.files[place.file].path);
    }
  }

  /** The name of a net as the netlist writes it. */
  private written(net: string): string {
    for (const pin of this.pins(net)) {
      try { return this.word(pin).text; } catch { /* It stands in another file. */ }
    }
    return net;
  }

  private rewrite(pins: Pin[], net: string): Plan {
    const text = this.written(net);
    const circuits = this.copy();
    for (const { element, terminal } of pins) { circuits[this.index].elements[element].terminals[terminal].net = net; }
    return { edits: pins.map((pin) => ({ ...this.word(pin), text })).sort((a, b) => a.start - b.start), circuits };
  }

  private copy(): Circuit[] {
    return structuredClone(this.netlist.circuits);
  }

  /** Ground first, then a port, a supply, a name of the netlist and a generated one. */
  private rank(net: string): number {
    return net === GROUND ? 0 : this.known(net) ? 1 : this.level.sheet.rails.some(([rail]) => rail === net) ? 2 : /^n\d+$/.test(net) ? 4 : 3;
  }

  /** The net of a target. The sheet shows a port that is tied to ground outside as ground, and the netlist does not. */
  private aim(target: Target): string {
    return isPin(target) ? this.net(target) : target.net;
  }

  /** The nets that `connect` would have to join, or undefined if there is nothing to ask. */
  question(from: Pin, to: Target): { net: string; other: string; kept: string; ports: string[] } | undefined {
    const [net, other] = [this.net(from), this.aim(to)];
    if (net === other || this.free(net) || this.free(other)) {
      return undefined;
    }
    const kept = this.rank(net) < this.rank(other) ? net : other;
    const lost = kept === net ? other : net;
    return { net, other, kept, ports: this.known(lost) ? [lost] : [] };
  }

  /** Whether only one terminal names a net. */
  private free(net: string): boolean {
    return !this.known(net) && this.pins(net).length === 1;
  }

  connect(from: Pin, to: Target, way: Way = 'join'): Plan {
    const [net, other] = [this.net(from), this.aim(to)];
    if (net === other) {
      throw new Refusal('same', net);
    }
    if (this.free(net) || way === 'move' && !this.free(other)) {
      return this.rewrite([from], other);
    }
    if (this.free(other)) {
      return this.rewrite(this.pins(other), net);
    }
    const { kept } = this.question(from, to)!;
    return this.rewrite(this.pins(kept === net ? other : net), kept);
  }

  /** Whether something else is at the net of a terminal. */
  connected(pin: Pin): boolean {
    return !this.free(this.net(pin));
  }

  disconnect(pin: Pin): Plan {
    if (!this.connected(pin)) {
      throw new Refusal('alone', this.net(pin));
    }
    return this.rewrite([pin], this.unused('n', this.words())());
  }

  // Elements

  /** All words of the netlist, so that a new name has no meaning yet, not even in a line such as `.print`. */
  private words(): Set<string> {
    return new Set(lower(this.source.text).match(/[a-z_]\w*/g));
  }

  private unused(stem: string, taken: Set<string>): () => string {
    let number = 0;
    return () => {
      do { number++; } while (taken.has(lower(`${stem}${number}`)));
      return `${stem}${number}`;
    };
  }

  /** What a new model of a kind is called. */
  newModel(kind: string): string {
    return this.unused(KINDS[kind].model!, this.words())();
  }

  /** The names of the models that an element of a kind can have here. */
  models(kind: string): string[] {
    const cards = [...this.circuit.models ?? [], ...(this.index ? this.netlist.circuits[0].models ?? [] : [])];
    return cards.filter((m, i) => m.kind === kind && cards.findIndex((o) => lower(o.name) === lower(m.name)) === i).map((m) => m.name);
  }

  static card(kind: string, model: string): string {
    return `.model ${model} ${KINDS[kind].type}`;
  }

  /** One line behind the last element of the circuit, and one for its model if that is new. */
  add({ kind, model, card, circuit: body, value }: Added): Plan & { name: string } {
    const circuits = this.copy();
    const circuit = circuits[this.index];
    const { letter, terminals } = body === undefined ? KINDS[kind] : { letter: 'X', terminals: circuits[body].ports };
    const name = this.unused(letter, new Set(circuit.elements.map((e) => lower(e.name))))();
    const net = this.unused('n', this.words());
    const nets = terminals.map(net);
    const word = body === undefined ? model : circuits[body].name;
    const lines = [[name, ...nets, word, value].filter(Boolean).join(' '), ...(card ? [Editor.card(kind, model!)] : [])];
    circuit.elements.push({ name, kind, location: null, terminals: terminals.map((t, i) => ({ name: t, net: nets[i], location: null })),
      ...(word ? { model: { name: word, location: null } } : {}), ...(value ? { value: { text: value, location: null, end: null } } : {}),
      ...(body === undefined ? {} : { circuit: body }) });
    if (card) { circuit.models!.push({ name: model!, kind, location: null }); }
    return { name, circuits, edits: [this.source.insert(this.last(), lines)] };
  }

  /** The line behind which a new element goes: the last one, or what begins the circuit with the comments that follow. */
  private last(): number {
    const ends = this.circuit.elements.flatMap((e) => e.end?.file === 0 ? [e.end.line] : []);
    if (!ends.length && this.index) {
      this.own(this.circuit.end);
      ends.push(this.circuit.end!.line);
    }
    let line = Math.max(1, ...ends); // The first line is the title.
    while (!this.circuit.elements.length && line < this.source.count && /^\s*\*/.test(this.source.line(line + 1))) { line++; }
    // Behind the last element of a branch, the new one would depend on its condition.
    for (let next = line + 1; next <= this.source.count; next++) {
      const [, word] = /^\s*\.(if|endif)\b/i.exec(this.source.line(next)) ?? [];
      if (word && lower(word) === 'if') { break; }
      if (word) { line = next; }
    }
    return line;
  }

  /** The lines of the element go, but not a comment between them. */
  remove(index: number): Plan {
    const element = this.circuit.elements[index];
    this.own(element.location);
    this.own(element.end);
    const edits: Edit[] = [];
    for (let line = element.location!.line; line <= element.end!.line; line++) {
      if (line > element.location!.line && !this.source.line(line).trimStart().startsWith('+')) {
        continue;
      }
      const [start, end] = [this.source.start(line), this.source.start(line + 1)];
      const before = edits[edits.length - 1];
      if (before?.end === start) { before.end = end; } else { edits.push({ start, end, text: '' }); }
    }
    const circuits = this.copy();
    circuits[this.index].elements.splice(index, 1);
    return { edits, circuits };
  }

  /** Only what differs is replaced, so that comments and continuation lines stay. */
  value(index: number, value: string): Plan {
    const element = this.circuit.elements[index];
    const next = value.trim();
    const circuits = this.copy();
    const plan = { circuits, valued: element.name };
    const copy = circuits[this.index].elements[index];
    if (next) { copy.value = { text: next, location: null, end: null }; } else { delete copy.value; }
    this.own(element.location);
    if (!element.value) {
      this.own(element.end);
      const at = this.source.offset(element.end!);
      return { ...plan, edits: next ? [{ start: at, end: at, text: ` ${next}` }] : [] };
    }
    const { text } = element.value;
    const pieces = this.pieces(element);
    // As many words as before: each stands on one line and is replaced there.
    const words = (all: string) => [...all.matchAll(/\S+/g)];
    const [old, now] = [words(text), words(next)];
    if (pieces.length > 1 && next && old.length === now.length) {
      return { ...plan, edits: old.flatMap(({ 0: word, index: at }, i) => {
        const { start, at: first } = pieces.find((p) => at >= p.at && at < p.at + p.length)!;
        return word === now[i][0] ? [] : [{ start: start + at - first, end: start + at - first + word.length, text: now[i][0] }];
      }) };
    }
    let [from, to, till] = [0, text.length, next.length];
    while (from < Math.min(to, till) && text[from] === next[from]) { from++; }
    while (to > from && till > from && text[to - 1] === next[till - 1]) { to--; till--; }
    if (!next) { from = 0; to = text.length; }
    const piece = pieces.find((p) => from >= p.at && to <= p.at + p.length);
    if (!piece) {
      throw new Refusal('spread', element.name);
    }
    const start = piece.start + from - piece.at;
    const end = start + to - from;
    // Without a value, the blanks before it go as well.
    const blanks = next ? 0 : /[ \t]*$/.exec(this.source.text.slice(0, start))![0].length;
    return { ...plan, edits: from === to && from === till ? [] : [{ start: start - blanks, end, text: next.slice(from, till) }] };
  }

  /** Where the parts of a value stand. kirimaspice joins continuation lines with a blank and leaves out comments. */
  private pieces({ name, value }: Element): Array<{ at: number; length: number; start: number }> {
    const { text, location, end } = value!;
    this.own(location);
    this.own(end);
    const pieces: Array<{ at: number; length: number; start: number }> = [];
    let at = 0;
    for (let line = location!.line; line <= end!.line; line++) {
      const first = line === location!.line;
      const skip = first ? 0 : /^\s*\+\s*/.exec(this.source.line(line))?.[0].length;
      if (skip === undefined) {
        continue; // A comment or an empty line
      }
      const start = first ? this.source.offset(location!) : this.source.start(line) + skip;
      const stop = line === end!.line ? this.source.offset(end!) : this.source.start(line) + this.source.line(line).length;
      const written = this.source.text.slice(start, Math.max(start, stop));
      let length = 0;
      while (length < written.length && written[length] === text[at + length]) { length++; }
      length = written.slice(0, length).trimEnd().length;
      if (length) {
        pieces.push({ at, length, start });
        at += length + 1;
      }
    }
    if (at !== text.length + 1) {
      throw new Refusal('spread', name);
    }
    return pieces;
  }
}

/** What tells an element from another one, without its places. */
function signature(element: Element, circuits: Circuit[], valued: boolean): string {
  const model = valued && element.kind !== 'subcircuit' && element.terminals.length === 2 ? undefined : element.model;
  return JSON.stringify([element.name, element.kind, element.terminals.map((t) => [t.name, t.net]), element.elements?.map((e) => e.name) ?? [],
    lower(model?.name ?? ''), element.value?.text ?? '', element.circuit === undefined ? '' : lower(circuits[element.circuit].name)]);
}

/**
 * The first thing in which a netlist differs from the circuits that an edit should give, or undefined.
 * A circuit of a library is reported only while something uses it, so it is compared only if both have it.
 */
export function difference({ circuits, valued }: Plan, netlist: Netlist): string | undefined {
  const own = (c: Circuit, i: number) => i === 0 || c.location?.file === 0;
  const byName = (list: Circuit[]) => new Map(list.map((c) => [lower(c.name), c]));
  const [wanted, found] = [byName(circuits), byName(netlist.circuits)];
  const lost = [...circuits.filter((c, i) => own(c, i) && !found.has(lower(c.name))), ...netlist.circuits.filter((c, i) => own(c, i) && !wanted.has(lower(c.name)))];
  if (lost.length) {
    return lost[0].name;
  }
  for (const [key, circuit] of wanted) {
    const other = found.get(key);
    if (!other) {
      continue;
    }
    if (circuit.ports.join(' ') !== other.ports.join(' ')) {
      return circuit.name;
    }
    const models = (c: Circuit) => (c.models ?? []).map((m) => `${lower(m.name)} ${m.kind}`);
    const [cards, others] = [new Set(models(circuit)), new Set(models(other))];
    const card = [...cards].find((m) => !others.has(m)) ?? [...others].find((m) => !cards.has(m));
    if (card) {
      return card;
    }
    const sign = (list: Element[], all: Circuit[]) => new Map(list.map((e) => [lower(e.name), signature(e, all, e.name === valued)]));
    const [elements, present] = [sign(circuit.elements, circuits), sign(other.elements, netlist.circuits)];
    const name = [...new Set([...elements.keys(), ...present.keys()])].find((n) => elements.get(n) !== present.get(n));
    if (name !== undefined) {
      return [...other.elements, ...circuit.elements].find((e) => lower(e.name) === name)!.name;
    }
  }
  return undefined;
}

/**
 * The lines that still name a net or an element that the edited circuit no longer has, such as `.print v(mid)`.
 * They are found by the word alone and are only shown to the user.
 */
export function leftovers(before: Netlist, after: Netlist, circuit: string, text: string): Array<{ name: string; line: number }> {
  const find = (netlist: Netlist) => netlist.circuits.find((c) => lower(c.name) === lower(circuit));
  const names = (c?: Circuit) => new Set(c ? [...c.ports, ...c.elements.flatMap((e) => [lower(e.name), ...e.terminals.map((t) => t.net)])] : []);
  const [then, now] = [find(before), find(after)];
  const left = names(now);
  const gone = [...names(then)].filter((name) => name !== GROUND && !left.has(name));
  if (!gone.length) {
    return [];
  }
  // The lines of a statement belong to one circuit, and only the values of its elements can hold a name of another
  // one. In the other lines, a name of a body stands behind that of an instance.
  const statements = new Map<number, Circuit | undefined>();
  const values = new Map<number, number>();
  const cover = (circuit: Circuit | undefined, from?: Place | null, end?: Place | null) => {
    for (let line = from?.line ?? 0; from?.file === 0 && line <= (end?.line ?? 0); line++) { statements.set(line, circuit); }
  };
  for (const c of after.circuits) {
    cover(undefined, c.location, c.end);
    c.models?.forEach((m) => cover(undefined, m.location, m.end));
    for (const e of c.elements) {
      cover(e.value ? c : undefined, e.location, e.end);
      if (e.location?.file === 0) { values.set(e.location.line, e.value?.location?.line === e.location.line ? (e.value.location.column ?? 1) - 1 : Infinity); }
    }
  }
  const escaped = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const inner = circuit !== '';
  const patterns = gone.map((name) => {
    // A number is a net only as in v(1) or v(2,1).
    const word = `(?<![\\w$#!${inner ? '' : '.'}])${escaped(name)}(?![\\w$#!])`;
    return { name, own: new RegExp(/^[\d.]/.test(name) ? `[a-z]\\w*\\([^()]*${word}` : word, 'i'), path: new RegExp(`\\.${escaped(name)}(?![\\w$#!])`, 'i') };
  });
  return text.split('\n').flatMap((whole, i) => {
    const line = i + 1;
    if (line === 1 || /^\s*\*/.test(whole)) { return []; }
    let rest = whole.replace(/;.*|\s\$\s.*|\s\/\/.*/, '');
    const own = statements.has(line);
    if (own && (!now || statements.get(line) !== now)) { return []; }
    if (own) { rest = Buffer.from(rest).toString('utf8', Math.min(values.get(line) ?? 0, Buffer.byteLength(rest))); }
    return patterns.filter((p) => (own || !inner ? p.own : p.path).test(rest)).map(({ name }) => ({ name, line }));
  });
}
