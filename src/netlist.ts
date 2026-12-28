// The circuit that kirimaspice reported for a netlist (SPICE-02, SPICE-03). The service has checked its
// fields. This file finds the level to draw and the places that belong to a selection. It never reads a
// netlist for its meaning, and it has no dependency on VS Code.

export interface Place {
  /** An index into `files`. Lines and columns count from 1, and columns count bytes. */
  file: number;
  line: number;
  column?: number;
}

interface Word {
  name: string;
  location: Place | null;
}

export interface Terminal extends Word {
  net: string;
}

export interface Element extends Word {
  kind: string;
  terminals: Terminal[];
  /** Of F, H and W the controlling sources, of K the inductors. */
  elements?: Word[];
  model?: Word;
  value?: { text: string; location: Place | null; end: Place | null };
  /** Of an X element: an index into `circuits`. */
  circuit?: number;
  /** Behind its last character, also in continuation lines. kirimaspice reports it from the release after 0.0.4 on. */
  end?: Place | null;
}

/** A model that the elements of a kind can name. */
export interface Model extends Word {
  kind: string;
  end?: Place | null;
}

export interface Circuit {
  name: string;
  ports: string[];
  elements: Element[];
  location?: Place | null;
  /** Behind the last character of its `.subckt`. */
  end?: Place | null;
  /** From the release after 0.0.4 on. */
  models?: Model[];
}

export interface SourceFile {
  /** Relative to the workspace folder, or absolute for a file outside it. */
  path: string;
  sha256: string;
  /** Only a file with one of these may be opened: inside the folder, or in a library folder of the user settings. */
  rel?: string;
  library?: string;
}

export interface Netlist {
  version: string;
  files: SourceFile[];
  circuits: Circuit[];
  instances: Array<{ path: string; circuit: number; nets: string[] }>;
  supplies: Array<{ net: string; source: string; volts: number }>;
  globals: string[];
}

export interface NetlistError {
  version: string;
  files: SourceFile[];
  error: { message: string; location?: Place | null };
}

/** One step from the top level to the circuit that is shown. */
export interface Step {
  /** The name of the X element, or of the netlist at the top. */
  name: string;
  circuit: number;
  /** Of the instance, as in the results: `x1.x2`. Undefined in a subcircuit that no instance was chosen for. */
  path?: string;
}

/** What the page draws: one level of the circuit. */
export interface Sheet {
  elements: Array<{
    name: string;
    kind: string;
    terminals: Array<{ name: string; net: string }>;
    controls?: string[];
    model?: string;
    value?: string;
    /** The name of the subcircuit of an X element, and whether its body can be opened. */
    circuit?: string;
    opens?: boolean;
  }>;
  ports: string[];
  /** The nets that a source holds at a constant voltage. */
  rails: Array<[string, number]>;
  /** The names in the results, where they differ from those on the sheet. */
  names: Array<[string, string]>;
}

export type Selection = { element: number; terminal?: number } | { net: string };

/** One operating value, with the name of its column in the results. */
export type Operating = { element: number; parameter: string; unit: string; name: string };
/** A net, an element, a terminal or a transistor parameter. */
export type Quantity = (Selection & { name: string }) | Operating;

// kirimaspice writes terminal currents separately. The model determines which
// of the other operating values it can actually supply.
const FET = ['gm', 'gds', 'vth', 'vgs', 'vds', 'cgs', 'cgd'];
const MOS = [...FET, 'vdsat', 'gmb', 'vbs', 'cgb'];
const BJT = ['gm', 'go', 'gpi', 'gmu', 'vbe', 'vbc', 'vce', 'cpi', 'cmu'];

function parameters(kind: string): string[] {
  if (kind === 'npn' || kind === 'pnp') { return BJT; }
  if (kind === 'nmos' || kind === 'pmos') { return MOS; }
  return ['njf', 'pjf', 'nmf', 'pmf', 'power_nmos', 'power_pmos'].includes(kind) ? FET : [];
}

/** A raw voltage is v(@m1[vth]), but the option is --probe=@m1[vth]. */
function operatingSignal(signal: string): { device: string; probe: string } | undefined {
  const lower = signal.toLowerCase();
  const voltage = lower.startsWith('v(') && lower.endsWith(')');
  const probe = voltage ? lower.slice(2, -1) : lower;
  const [, device, kind, parameter] = /^@((?:x[\w$#+-]*\.)*([mjqz])[\w$#+-]*)\[([a-z]+)\]$/.exec(probe) ?? [];
  if (!device || device.length > 200 || voltage !== parameter.startsWith('v')) { return; }
  const allowed = kind === 'q' ? BJT : kind === 'm' ? MOS : FET;
  return allowed.includes(parameter) ? { device, probe } : undefined;
}

// A legal node named @m1[vth] produces the very same raw heading as the
// threshold of M1. A name beginning with @ can only be a top-level or global
// net: expanded local names start with the instance path.
function literalNode(netlist: Netlist, probe: string): boolean {
  return netlist.globals.some((net) => net.toLowerCase() === probe)
    || netlist.circuits[0].elements.some((e) => e.terminals.some(({ net }) => net.toLowerCase() === probe));
}

const GROUND = '0';

export class Level {
  readonly circuit: Circuit;
  readonly sheet: Sheet;

  /** `trail` leads from the top level to this one. */
  constructor(readonly netlist: Netlist, readonly trail: Step[]) {
    const { circuit: index, path } = trail[trail.length - 1];
    const circuit = netlist.circuits[index];
    const outer = path ? netlist.instances.find((i) => i.path === path)?.nets : undefined;
    const ports = new Map(circuit.ports.map((port, i) => [port, outer?.[i]]));
    const globals = new Set(netlist.globals);
    const nameOf = (net: string) => net === GROUND || globals.has(net) ? net
      : ports.get(net) ?? (path ? `${path}.${net}` : net);
    const held = new Map(netlist.supplies.filter((s) => s.volts !== 0).map((s) => [s.net, s.volts]));
    // A port that is tied to ground outside is drawn as ground.
    const drawn = (net: string) => nameOf(net) === GROUND ? GROUND : net;
    const nets = [...new Set([...circuit.ports, ...circuit.elements.flatMap((e) => e.terminals.map((t) => t.net))])];
    this.circuit = circuit;
    this.sheet = {
      elements: circuit.elements.map((e) => ({
        name: e.name, kind: e.kind, terminals: e.terminals.map((t) => ({ name: t.name, net: drawn(t.net) })),
        controls: e.elements?.map((c) => c.name), model: e.model?.name, value: e.value?.text,
        ...(e.circuit === undefined ? {} : { circuit: netlist.circuits[e.circuit].name, opens: true }),
      })),
      ports: circuit.ports.filter((port) => drawn(port) !== GROUND),
      rails: nets.flatMap((net) => {
        const volts = held.get(nameOf(net));
        return volts === undefined ? [] : [[net, volts] as [string, number]];
      }),
      names: nets.filter((net) => nameOf(net) !== net && drawn(net) !== GROUND).map((net) => [net, nameOf(net)]),
    };
  }

  /** The name of a net in the results. */
  resultName(net: string): string {
    return this.sheet.names.find(([name]) => name === net)?.[1] ?? net;
  }

  /** More than one local port can be tied to the same net of the enclosing instance. */
  netsNamed(name: string): string[] {
    if (this.trail[this.trail.length - 1].path === undefined) { return []; }
    const nets = new Set([...this.sheet.ports, ...this.sheet.elements.flatMap((e) => e.terminals.map((t) => t.net))]);
    return [...nets].filter((net) => net !== GROUND && this.resultName(net).toLowerCase() === name.toLowerCase());
  }

  /** What a result can call the selection. The first group of which it holds a signal is the one to show. */
  signals(selection: Selection): string[][] {
    const voltage = (net: string) => net === GROUND ? [] : [`v(${this.resultName(net)})`];
    const { path } = this.trail[this.trail.length - 1];
    if (path === undefined) {
      return []; // The body of a subcircuit without an instance has no results.
    }
    if ('net' in selection) {
      return [voltage(selection.net)].filter((group) => group.length);
    }
    const element = this.circuit.elements[selection.element];
    const name = (path ? `${path}.` : '') + element.name;
    const current = (terminal: Terminal) => `i(${name}:${terminal.name})`;
    const whole = [`i(${name})`];
    const groups = selection.terminal === undefined ? [whole, element.terminals.map(current)]
      : [[current(element.terminals[selection.terminal])], ...(element.terminals.length === 2 ? [whole] : []),
        voltage(this.sheet.elements[selection.element].terminals[selection.terminal].net)];
    return groups.filter((group) => group.length);
  }

  /** Only the selected transistor needs extra columns from the file. */
  operating(selection?: Selection): Operating[] {
    if (!selection || !('element' in selection) || selection.terminal !== undefined) { return []; }
    const { path } = this.trail[this.trail.length - 1];
    const device = this.circuit.elements[selection.element];
    if (path === undefined || !device) { return []; }
    const own = ((path ? `${path}.` : '') + device.name).toLowerCase();
    return parameters(device.kind).flatMap((parameter) => {
      const probe = `@${own}[${parameter}]`;
      const unit = parameter.startsWith('v') ? 'V' : parameter.startsWith('g') ? 'S' : 'F';
      if (unit === 'V' && literalNode(this.netlist, probe)) { return []; }
      const name = unit === 'V' ? `v(${probe})` : probe;
      return operatingSignal(name) ? [{ element: selection.element, parameter, unit, name }] : [];
    });
  }

  /**
   * Everything on the sheet of which a result can hold a value: the voltage of each net, and the current of
   * each element, as a whole or at each terminal. Empty in a subcircuit that no instance was chosen for.
   */
  quantities(selection?: Selection): Quantity[] {
    const { path } = this.trail[this.trail.length - 1];
    if (path === undefined) {
      return [];
    }
    const nets = new Set([...this.sheet.ports, ...this.sheet.elements.flatMap((e) => e.terminals.map((t) => t.net))]);
    nets.delete(GROUND);
    return [...[...nets].map((net) => ({ net, name: `v(${this.resultName(net)})` })),
      ...this.circuit.elements.flatMap(({ name, terminals }, element) => {
        const own = (path ? `${path}.` : '') + name;
        return [{ element, name: `i(${own})` }, ...terminals.map((t, terminal) => ({ element, terminal, name: `i(${own}:${t.name})` }))];
      }), ...this.operating(selection)];
  }

  /** The way into the body of an X element. */
  inside(index: number): Step[] | undefined {
    const element = this.circuit.elements[index];
    if (element?.circuit === undefined) {
      return undefined;
    }
    const { path } = this.trail[this.trail.length - 1];
    const inner = path === undefined ? undefined : [path, element.name.toLowerCase()].filter(Boolean).join('.');
    const known = inner !== undefined && this.netlist.instances.some((i) => i.path === inner && i.circuit === element.circuit);
    return [...this.trail, { name: element.name, circuit: element.circuit, ...(known ? { path: inner } : {}) }];
  }

  has(selection: Selection): boolean {
    if ('net' in selection) {
      return this.circuit.ports.includes(selection.net) || this.places(selection).length > 0;
    }
    const element = this.circuit.elements[selection.element];
    return !!element && (selection.terminal === undefined || selection.terminal in element.terminals);
  }

  /** Where the words of a selection stand: the name of an element, or the words that name a net. */
  places(selection: Selection): Place[] {
    const { elements } = this.circuit;
    if ('net' in selection) {
      const drawn = (e: number, t: number) => this.sheet.elements[e].terminals[t].net;
      return elements.flatMap((element, e) => element.terminals
        .filter((_, t) => drawn(e, t) === selection.net).flatMap(({ location }) => location ?? []));
    }
    const element = elements[selection.element];
    const { location } = selection.terminal === undefined ? element : element.terminals[selection.terminal];
    return location ? [location] : [];
  }

  /** What stands at a place of the netlist: a terminal, or the element whose lines hold it. */
  at(file: number, line: number, column: number, end: (place: Place) => number): Selection | undefined {
    const index = this.circuit.elements.findIndex((element) => {
      const first = element.location;
      const last = Math.max(0, ...[element.value?.end, element.model?.location, ...element.terminals.map((t) => t.location)]
        .map((place) => place?.line ?? 0), first?.line ?? 0);
      return first?.file === file && line >= first.line && line <= last;
    });
    if (index < 0) {
      return undefined;
    }
    const terminal = this.circuit.elements[index].terminals.findIndex(({ location }) => location?.column !== undefined
      && location.file === file && location.line === line && column >= location.column && column <= end(location));
    return terminal < 0 ? { element: index } : { element: index, terminal };
  }
}

/** The way to the top level of a netlist with this file name. */
export function top(name: string): Step[] {
  return [{ name, circuit: 0, path: '' }];
}

/** The same way in a netlist that was read again, as far as it still exists. */
export function follow(netlist: Netlist, trail: Step[]): Level {
  let level = new Level(netlist, trail.slice(0, 1));
  for (const step of trail.slice(1)) {
    const index = level.circuit.elements.findIndex((e) => e.name === step.name && e.circuit !== undefined);
    const next = level.inside(index) ?? choose(netlist, level.trail, step.name);
    if (!next) {
      break;
    }
    level = new Level(netlist, next);
  }
  return level;
}

/** The signal to ask kirimaspice for, including all terminals for a missing current. */
export function probeOf(groups: string[][]): string | undefined {
  const operating = operatingSignal(groups[0]?.[0] ?? '');
  if (operating) { return operating.probe; }
  const [, name] = /^i\(([^()\s]+?)(?::[^:()\s]+)?\)$/i.exec(groups[0]?.[0] ?? '') ?? [];
  return name && `i(${name.toLowerCase()})`;
}

/** Where the circuit has a signal of its results, such as `v(x1.mid)`, `i(v1)` or `i(x1.m3:d)`. */
export function find(netlist: Netlist, file: string, signal: string): { trail: Step[]; selection: Selection } | undefined {
  const parameter = operatingSignal(signal);
  const operating = parameter && !(signal.toLowerCase().startsWith('v(') && literalNode(netlist, parameter.probe)) ? parameter : undefined;
  const [, kind, name] = operating ? ['', '@', operating.device] : /^([vi])\((.+)\)$/.exec(signal.toLowerCase()) ?? [];
  if (!name) { return undefined; }
  let trail: Step[] | undefined = top(file);
  while (trail) {
    const level: Level = new Level(netlist, trail);
    const { path } = trail[trail.length - 1];
    if (kind === 'v') {
      const [net] = level.netsNamed(name);
      if (net !== undefined) {
        return { trail, selection: { net } };
      }
    } else {
      const own = path ? name.slice(path.length + 1) : name;
      for (const [element, { name: device, terminals }] of level.circuit.elements.entries()) {
        if (operating) {
          if (device.toLowerCase() === own && level.operating({ element }).some((v) => v.name === signal.toLowerCase())) {
            return { trail, selection: { element } };
          }
          continue;
        }
        const terminal = terminals.findIndex((t) => `${device}:${t.name}`.toLowerCase() === own);
        if (terminal >= 0 || device.toLowerCase() === own) {
          return { trail, selection: terminal < 0 ? { element } : { element, terminal } };
        }
      }
    }
    // Into the instance that holds it
    trail = level.circuit.elements.map((_, e) => level.inside(e)).find((way) => {
      const inner = way?.[way.length - 1].path;
      return inner !== undefined && name.startsWith(`${inner.toLowerCase()}.`);
    });
  }
  return undefined;
}

/** The subcircuits of a file without a circuit of its own, such as a library. */
export function library(netlist: Netlist): Array<{ name: string; elements: number }> {
  return netlist.circuits[0].elements.length ? []
    : netlist.circuits.slice(1).map((c) => ({ name: c.name, elements: c.elements.length }));
}

export function choose(netlist: Netlist, trail: Step[], name: string): Step[] | undefined {
  const circuit = library(netlist).findIndex((c) => c.name === name) + 1;
  return circuit && trail.length === 1 ? [...trail, { name, circuit }] : undefined;
}
