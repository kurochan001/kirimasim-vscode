// What an edit in the schematic of a netlist asks the user (SPICE-12). Every question uses the menus and
// boxes of VS Code, so that all edits can be made with the keyboard alone.

import * as vscode from 'vscode';
import { Added, Editor, KINDS, Pin, Plan, Refusal, Target, Way } from './edit';
import type { Element, Level } from './netlist';
import { noLinks, quote } from './text';

const t = vscode.l10n.t;

/** The names of the kinds that can be added, in the order of the menu. */
const names = (): Record<string, string> => ({
  resistor: t('Resistor'), capacitor: t('Capacitor'), inductor: t('Inductor'), voltage_source: t('Voltage Source'), current_source: t('Current Source'),
  diode: t('Diode'), nmos: t('NMOS Transistor'), pmos: t('PMOS Transistor'), npn: t('NPN Transistor'), pnp: t('PNP Transistor'),
  njf: t('N-Channel JFET'), pjf: t('P-Channel JFET'), vcvs: t('Voltage-Controlled Voltage Source'), vccs: t('Voltage-Controlled Current Source'),
  behavioral_voltage: t('Voltage by an Expression'), behavioral_current: t('Current by an Expression'), voltage_switch: t('Voltage-Controlled Switch'),
});

type Item<T> = vscode.QuickPickItem & { value: T };

async function pick<T>(title: string, items: Array<Item<T>>): Promise<T | undefined> {
  return (await vscode.window.showQuickPick(items, { title: noLinks(title), matchOnDescription: true, matchOnDetail: true }))?.value;
}

/** What the box says about a text that no line of a netlist can hold. */
const oneLine = (text: string) => /[\r\n]/.test(text) ? t('Write it in one line.') : undefined;

/** What the page asks for. The terminal and the target can be missing: then the user is asked. */
export interface Wish {
  op: 'add' | 'connect' | 'disconnect' | 'value' | 'delete';
  element: number;
  terminal?: number;
  to?: Target;
}
export const OPS = ['add', 'connect', 'disconnect', 'value', 'delete'] as const;

export interface Question {
  net: string;
  other: string;
  /** The name that both have afterwards. */
  kept: string;
  /** Ports that nothing in the subcircuit would use any more. */
  ports: string[];
}

export const asks = {
  /** The kind, the model and the value of a new element. */
  async element(level: Level, editor: Editor): Promise<Added | undefined> {
    const { netlist, trail } = level;
    const inside = new Set(trail.map(({ circuit }) => circuit)); // A subcircuit cannot hold itself.
    const kinds = names();
    const chosen = await pick<string | number>(t('Add an Element'), [
      ...Object.entries(KINDS).map(([kind, { letter }]) => ({ label: kinds[kind], description: letter, value: kind })),
      ...netlist.circuits.flatMap((c, i) => inside.has(i) ? [] : [{ label: noLinks(c.name), description: 'X', detail: noLinks(t('Subcircuit with the ports {0}', c.ports.join(' '))), value: i }]),
    ]);
    if (chosen === undefined) {
      return undefined;
    }
    if (typeof chosen === 'number') {
      return { kind: 'subcircuit', circuit: chosen, value: '' };
    }
    const added: Added = { kind: chosen, value: KINDS[chosen].value };
    if (KINDS[chosen].type) {
      const fresh = editor.newModel(chosen);
      const model = await pick<{ model: string; card?: boolean }>(t('Model of the New Element: {0}', kinds[chosen]), [
        ...editor.models(chosen).map((name) => ({ label: noLinks(name), value: { model: name } })),
        { label: t('New Model {0}', fresh), detail: Editor.card(chosen, fresh), value: { model: fresh, card: true } },
      ]);
      if (!model) {
        return undefined;
      }
      Object.assign(added, model);
    }
    if (added.value) {
      const value = await vscode.window.showInputBox({ title: t('Value of the New Element: {0}', kinds[chosen]), value: added.value,
        validateInput: (text) => oneLine(text) ?? (text.trim() ? undefined : t('Write a value.')) });
      if (value === undefined) {
        return undefined;
      }
      added.value = value.trim();
    }
    return added;
  },

  async value({ name, value }: Element): Promise<string | undefined> {
    return vscode.window.showInputBox({ title: noLinks(t('Value of {0}', name)), value: value?.text ?? '', validateInput: oneLine,
      prompt: t('What stands behind the nets and the model on its line') });
  },

  /** One terminal of an element. An element with a single choice is not asked about. */
  async terminal({ name, terminals }: Element, can: (index: number) => boolean = () => true): Promise<number | undefined> {
    const items = terminals.flatMap((terminal, i) => can(i) ? [{ label: noLinks(`${name}:${terminal.name}`), description: noLinks(terminal.net), value: i }] : []);
    if (!items.length) {
      void vscode.window.showInformationMessage(noLinks(t('No terminal of {0} can be chosen for this.', name)));
      return undefined;
    }
    return items.length === 1 ? items[0].value : pick(t('Terminal of {0}', name), items);
  },

  /** The net to connect a terminal to. */
  async net({ circuit }: Level, { element, terminal }: Pin): Promise<Target | undefined> {
    const { name, terminals } = circuit.elements[element];
    const nets = new Map<string, string[]>([['0', []], ...circuit.ports.map((port) => [port, [t('port')]] as [string, string[]])]);
    for (const e of circuit.elements) {
      for (const pin of e.terminals) { nets.set(pin.net, [...nets.get(pin.net) ?? [], `${e.name}:${pin.name}`]); }
    }
    nets.delete(terminals[terminal].net);
    return pick(t('Connect {0} to', `${name}:${terminals[terminal].name}`), [...nets].map(([net, pins]) => ({
      label: noLinks(net === '0' ? t('Ground (0)') : net), description: noLinks(pins.slice(0, 6).join(', ') + (pins.length > 6 ? '…' : '')), value: { net } })));
  },

  /** Both nets have other terminals. */
  async join({ name }: Element, terminal: string, { net, other, kept, ports }: Question): Promise<Way | undefined> {
    const join = t('Join the Nets');
    const move = t('Move Only {0}', `${name}:${terminal}`);
    const detail = [
      t('Join the Nets  {0}', t('Both are called {0} afterwards, everywhere in this circuit.', quote(kept))),
      ...ports.map((port) => t('Nothing in this circuit is then connected to {0}, which it shares with the outside.', quote(port))),
      t('Move Only {0}  {1}', `${name}:${terminal}`, t('It leaves {0} and goes to {1}. Everything else stays connected as it is.', quote(net), quote(other))),
    ].join('\n');
    const answer = await vscode.window.showWarningMessage(noLinks(t('{0} and {1} are both connected to something else. Join them?', quote(net), quote(other))),
      { modal: true, detail: noLinks(detail) }, join, move);
    return answer === join ? 'join' : answer === move ? 'move' : undefined;
  },

  /** An edit in a subcircuit changes every place where it is used. */
  async body(name: string, uses: number): Promise<boolean> {
    const edit = t('Edit');
    return await vscode.window.showWarningMessage(noLinks(t('The subcircuit {0} is used {1} times. An edit changes all of them.', quote(name), uses)),
      { modal: true }, edit) === edit;
  },

  leftovers(text: string, show: () => void): void {
    const label = t('Show Line');
    void vscode.window.showWarningMessage(noLinks(text), label).then((answer) => { if (answer === label) { show(); } });
  },
};

/** Ask what is missing. Undefined if the user gave it up. */
export async function planned(ask: typeof asks, level: Level, editor: Editor, { op, element: e, terminal, to }: Wish): Promise<Plan & { name?: string } | undefined> {
  const element = level.circuit.elements[e];
  if (op === 'add') {
    const added = await ask.element(level, editor);
    return added && editor.add(added);
  }
  editor.check(e);
  if (op === 'delete') {
    return editor.remove(e);
  }
  if (op === 'value') {
    const value = await ask.value(element);
    return value === undefined ? undefined : editor.value(e, value);
  }
  const pin = terminal ?? await ask.terminal(element, op === 'disconnect' ? (k) => editor.connected({ element: e, terminal: k }) : undefined);
  if (pin === undefined) {
    return undefined;
  }
  const from: Pin = { element: e, terminal: pin };
  if (op === 'disconnect') {
    return editor.disconnect(from);
  }
  const target = to ?? await ask.net(level, from);
  const question = target && editor.question(from, target);
  const way = question ? await ask.join(element, element.terminals[pin].name, question) : 'join';
  return target && way && editor.connect(from, target, way);
}

/** Why an edit cannot be made, for the user. */
export function refused({ reason, subject }: Refusal): string {
  return reason === 'included' ? t('This is written in {0}. Open that file to edit it.', subject)
    : reason === 'same' ? t('The terminal is already connected to {0}.', subject)
    : reason === 'alone' ? t('Nothing else is connected to this terminal.')
    : reason === 'spread' ? t('This changes several lines of {0} at once. Change them one after another, or edit the netlist.', subject)
    : t('kirimaspice reported no place in the netlist for this. Edit the netlist instead.');
}
