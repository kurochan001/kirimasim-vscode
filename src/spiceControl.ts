// The state of a run of kirimaspice that takes requests (SPICE-06), as the service reports it, what was changed during
// the run (SPICE-08, SPICE-09), and the numbers that the user types for it. Nothing here depends on VS Code.

import { isObject } from './protocol';
import type { Translate } from './text';

/** What the panel and the commands offer. `until`, `pace` and `set` ask for values first. */
export const ACTIONS = ['pause', 'run', 'step', 'until', 'pace', 'set', 'retry', 'stop'] as const;
export type Action = typeof ACTIONS[number];

/** A setting can be a number, a switch, a word, or null where the netlist has none. */
export type Scalar = number | boolean | string | null;

/** Values in place of those of the netlist: settings by their names in `.OPTIONS`, and sources and resistors. */
export type Given = {
  settings?: { [name: string]: number | boolean | string };
  elements?: { [name: string]: number };
};

export interface ChangedValue {
  setting?: string;
  element?: string;
  old: Scalar;
  new: Scalar;
}

/** One group that the program took, and where the run stood then. */
export interface Change {
  /** The place of the analysis in the raw file. */
  plot?: number;
  time: number;
  points: number;
  /** Whether the integration started again there, as after a corner of a source. */
  restart: boolean;
  values: ChangedValue[];
}

export interface FailedStep {
  failureId: string;
  dt: number;
  nodes: string[];
  canRetry: boolean;
  /** The paths and hashes from inspection, only when the run read the same files. */
  inputs?: Record<string, string>;
}

function isFailure(value: unknown): value is FailedStep {
  return isObject(value) && typeof value.failureId === 'string' && /^[A-Za-z0-9]{1,64}$/.test(value.failureId)
    && Number.isFinite(value.dt) && (value.dt as number) > 0 && typeof value.canRetry === 'boolean'
    && Array.isArray(value.nodes) && value.nodes.length <= 3
    && value.nodes.every((v) => typeof v === 'string' && /^[^\s\x00-\x1f\x7f]{1,1024}$/.test(v) && !/^(0|gnd)$/i.test(v))
    && new Set(value.nodes.map((v) => String(v).toLowerCase())).size === value.nodes.length
    && (value.inputs === undefined || (isObject(value.inputs) && Object.keys(value.inputs).length <= 1000
      && Object.values(value.inputs).every((v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v))));
}

export interface Control {
  failure?: FailedStep;
  /** `pausing`: a pause was requested, and the step before it is still being computed. */
  state: 'running' | 'pausing' | 'paused' | 'ended';
  reason?: 'nonconvergence' | 'start' | 'until' | 'step' | 'request' | 'end' | 'error';
  analysis?: string;
  /** The place of the analysis in the raw file, and how many of its points are complete there. */
  plot?: number;
  points?: number;
  /** Plots in the file that have points. */
  plots?: number;
  start?: number;
  stop?: number;
  time?: number;
  step?: number;
  /** Simulated seconds in one second. */
  pace?: number;
  /** What was changed so far, the latest last. */
  changes?: Change[];
  /** Why the program did not take the last change, if that became known only later. */
  refused?: string;
}

const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const isScalar = (v: unknown): v is Scalar => v === null || typeof v === 'boolean' || Number.isFinite(v) || (typeof v === 'string' && v !== '');

function isChange(value: unknown): value is Change {
  return isObject(value) && (value.plot === undefined || isCount(value.plot)) && Number.isFinite(value.time) && isCount(value.points) && typeof value.restart === 'boolean'
    && Array.isArray(value.values) && value.values.length > 0 && value.values.every((v) => isObject(v) && isScalar(v.old) && isScalar(v.new)
      && (typeof v.setting === 'string' ? v.element === undefined : typeof v.element === 'string' && typeof v.old === 'number' && typeof v.new === 'number'));
}

export function isGiven(value: unknown): value is Given {
  const all = (values: unknown, fits: (v: unknown) => boolean) => values === undefined || isObject(values) && Object.values(values).every(fits);
  return isObject(value) && all(value.settings, (v) => isScalar(v) && v !== null) && all(value.elements, (v) => Number.isFinite(v));
}

const REASONS = { paused: ['start', 'until', 'step', 'request'], ended: ['end', 'request', 'error'] };

export function isControl(value: unknown): value is Control {
  if (!isObject(value) || !['running', 'pausing', 'paused', 'ended'].includes(value.state as string)) {
    return false;
  }
  const count = (v: unknown) => v === undefined || isCount(v);
  const number = (v: unknown) => v === undefined || Number.isFinite(v);
  const reasons = value.state === 'ended' ? REASONS.ended : REASONS.paused;
  const failure = value.reason === 'nonconvergence';
  if (failure ? (value.state !== 'paused' || value.analysis !== 'tran' || !Number.isFinite(value.time) || (value.time as number) < 0
    || !isCount(value.points) || !isFailure(value.failure)) : value.failure !== undefined) { return false; }
  return (failure || (value.reason === undefined ? value.state !== 'ended' : reasons.includes(value.reason as string)))
    && [value.analysis, value.refused].every((v) => v === undefined || typeof v === 'string')
    && (value.changes === undefined || Array.isArray(value.changes) && value.changes.every(isChange))
    && [value.plot, value.points, value.plots].every(count) && [value.start, value.stop, value.time, value.step, value.pace].every(number);
}

const PREFIXES: Record<number, string> = { [-18]: 'a', [-15]: 'f', [-12]: 'p', [-9]: 'n', [-6]: 'µ', [-3]: 'm', 0: '', 3: 'k', 6: 'M', 9: 'G', 12: 'T' };

/** A value as the waveform panel writes it, such as `1.25 ms` or `4.7 kΩ`. */
export function quantity(value: number, unit: string, digits = 6): string {
  const size = Math.abs(value);
  if (!size) {
    return `0 ${unit}`;
  }
  const most = unit === 's' ? 0 : 12; // Nobody writes ks.
  let power = Math.min(most, Math.max(-18, 3 * Math.floor(Math.log10(size) / 3 + 1e-12)));
  if (+(size / 10 ** power).toPrecision(digits) >= 1000 && power < most) { // Rounding went up to the next prefix.
    power += 3;
  }
  return `${value < 0 ? '−' : ''}${+(size / 10 ** power).toPrecision(digits)} ${PREFIXES[power]}${unit}`;
}

export const seconds = (value: number, digits = 6) => quantity(value, 's', digits);

/** Where a run stands, for the panel and the notification. */
export function standing(control: Control, t: Translate): string {
  const { state, analysis, time, stop, pace } = control;
  if (control.failure && time !== undefined) {
    const { dt, nodes } = control.failure;
    return [t('Paused after a failed step at {0} (step size {1})', seconds(time, 12), seconds(dt)),
      nodes.length ? t('Did not converge') + ' · ' + nodes.join(', ') : t('No unsettled nodes were reported.')].join(' · ');
  }
  const word = state === 'paused' ? t('Paused') : state === 'pausing' ? t('Pause requested') : state === 'ended' ? t('Simulation ended') : t('Running');
  const place = analysis !== 'tran' ? analysis && `.${analysis}` : time === undefined ? undefined
    : stop === undefined ? seconds(time) : t('at {0} of {1}', seconds(time), seconds(stop, 4));
  return [word, place, pace === undefined ? undefined : t('at most {0} in one second', seconds(pace))].filter(Boolean).join(' · ');
}

const POWERS: Record<string, number> = { t: 12, g: 9, meg: 6, k: 3, '': 0, m: -3, u: -6, µ: -6, μ: -6, n: -9, p: -12, f: -15, a: -18 };

/** A number as a netlist writes it, such as `1.5m`, `-2.5` or `1e-3`, with or without its unit. As there, `m` is milli and `meg` is mega. */
export function spiceNumber(text: string, unit = ''): number | undefined {
  const [, sign, digits, exponent, letters] = /^\s*([+-]?)(\d+\.?\d*|\.\d+)(?:e([+-]?\d{1,3}))?([a-zµμΩ\s]*)$/i.exec(text) ?? [];
  if (digits === undefined) {
    return undefined;
  }
  const word = letters.replace(/\s/g, '').toLowerCase();
  const units = [...(unit === 'Ω' ? ['ω', 'ohm'] : [unit.toLowerCase()]), '']; // The unit first: 1A is an ampere here, although it is atto in a netlist.
  const prefix = units.filter((name) => word.endsWith(name)).map((name) => word.slice(0, word.length - name.length)).find((rest) => Object.hasOwn(POWERS, rest));
  // In one piece, so that 1.5m is the same double as 1.5e-3.
  const value = prefix === undefined ? NaN : Number(`${sign}${digits}e${Number(exponent ?? 0) + POWERS[prefix]}`);
  return Number.isFinite(value) ? value : undefined;
}

/** A positive time as a netlist writes it, such as `1.5m`, `20us` or `1e-3`. */
export function spiceTime(text: string): number | undefined {
  const value = spiceNumber(text, 's');
  return value !== undefined && value > 0 ? value : undefined;
}

// What was changed

/** Settings that belong to the line `.tran` and not to `.options`. */
const TIMES = ['TSTEP', 'TMAX', 'TSTOP'];

/** Sources and resistors, in a subcircuit too: `X1.R1`. */
export function unitOfElement(name: string): string {
  const [letter] = name.slice(name.lastIndexOf('.') + 1).toUpperCase();
  return letter === 'V' ? 'V' : letter === 'I' ? 'A' : 'Ω';
}

/** The value of a setting or an element for reading. */
export function valueText({ setting, element }: Pick<ChangedValue, 'setting' | 'element'>, value: Scalar, t: Translate): string {
  return value === null ? t('not set') : typeof value === 'boolean' ? value ? t('on') : t('off') : typeof value === 'string' ? value
    : element !== undefined ? quantity(value, unitOfElement(element)) : TIMES.includes(setting ?? '') ? seconds(value) : String(value);
}

export function changeText({ values }: Change, t: Translate): string {
  return values.map((v) => `${v.setting ?? v.element} ${valueText(v, v.old, t)} → ${valueText(v, v.new, t)}`).join(', ');
}

const listed = ({ settings = {}, elements = {} }: Given): Array<[ChangedValue, number | boolean | string]> => [
  ...Object.entries(settings).map(([setting, value]) => [{ setting, old: null, new: value }, value] as [ChangedValue, typeof value]),
  ...Object.entries(elements).map(([element, value]) => [{ element, old: null, new: value }, value] as [ChangedValue, typeof value])];

export const givenText = (given: Given, t: Translate) => listed(given).map(([v, value]) => `${v.setting ?? v.element} = ${valueText(v, value, t)}`).join(', ');

/** The values that hold at the end of a run and are not those of the netlist, or undefined if all are. */
export function lastValues(given: Given = {}, changes: Change[] = []): Given | undefined {
  const last = { settings: { ...given.settings } as { [name: string]: Scalar }, elements: { ...given.elements } as { [name: string]: Scalar } };
  const first = new Map<string, Scalar>();
  for (const { setting, element, old, new: value } of changes.flatMap(({ values }) => values)) {
    const [part, name] = setting !== undefined ? [last.settings, setting] : [last.elements, element ?? ''];
    const key = `${setting !== undefined} ${name}`;
    if (!first.has(key) && !(name in part)) { first.set(key, old); }
    part[name] = value;
    if (first.has(key) && first.get(key) === value) { delete part[name]; first.delete(key); } // As in the netlist again
  }
  const some = (values: object) => Object.keys(values).length > 0;
  return some(last.settings) || some(last.elements) ? { ...(some(last.settings) ? { settings: last.settings as Given['settings'] } : {}),
    ...(some(last.elements) ? { elements: last.elements as Given['elements'] } : {}) } : undefined;
}

/** Lines for the netlist. What belongs to other lines of it stands in comments. */
export function optionLines(given: Given): string {
  const pairs = (values: Array<[string, Scalar]>) => values.map(([name, value]) => `${name}=${typeof value === 'boolean' ? Number(value) : value}`).join(' ');
  const settings = Object.entries(given.settings ?? {});
  const elements = Object.entries(given.elements ?? {});
  const [times, options] = [settings.filter(([name]) => TIMES.includes(name)), settings.filter(([name]) => !TIMES.includes(name))];
  return [...(options.length ? [`.options ${pairs(options)}`] : []), ...(times.length ? [`* .tran: ${pairs(times)}`] : []), ...elements.map((element) => `* ${pairs([element])}`)]
    .map((line) => `${line}\n`).join('');
}

/** How a result differs from a normal run of its netlist. It says so wherever it appears (SPICE-09). */
export function originOf({ set, changes }: { set?: Given; changes?: Change[] }, t: Translate): string[] {
  return [...(set ? [t('other values than in the netlist')] : []), ...(changes?.length ? [t('changed during the run')] : [])];
}

/** The same of the record of a run. */
export function recordedOrigin(record: { [key: string]: unknown }): { set?: Given; changes?: Change[] } {
  return { set: isGiven(record.set) ? record.set : undefined, changes: isControl(record.control) ? record.control.changes : undefined };
}
