// The state of a run of kirimaspice that takes requests (SPICE-06), as the service reports it, and the numbers
// that the user types for it. Nothing here depends on VS Code.

import { isObject } from './protocol';
import type { Translate } from './text';

/** What the panel and the commands offer. `until` and `pace` ask for a number first. */
export const ACTIONS = ['pause', 'run', 'step', 'until', 'pace', 'stop'] as const;
export type Action = typeof ACTIONS[number];

export interface Control {
  /** `pausing`: a pause was requested, and the step before it is still being computed. */
  state: 'running' | 'pausing' | 'paused' | 'ended';
  reason?: 'start' | 'until' | 'step' | 'request' | 'end' | 'error';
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
}

const REASONS = { paused: ['start', 'until', 'step', 'request'], ended: ['end', 'request', 'error'] };

export function isControl(value: unknown): value is Control {
  if (!isObject(value) || !['running', 'pausing', 'paused', 'ended'].includes(value.state as string)) {
    return false;
  }
  const count = (v: unknown) => v === undefined || Number.isSafeInteger(v) && (v as number) >= 0;
  const number = (v: unknown) => v === undefined || Number.isFinite(v);
  const reasons = value.state === 'ended' ? REASONS.ended : REASONS.paused;
  return (value.reason === undefined ? value.state !== 'ended' : reasons.includes(value.reason as string))
    && (value.analysis === undefined || typeof value.analysis === 'string')
    && [value.plot, value.points, value.plots].every(count) && [value.start, value.stop, value.time, value.step, value.pace].every(number);
}

const PREFIXES: Record<number, string> = { [-18]: 'a', [-15]: 'f', [-12]: 'p', [-9]: 'n', [-6]: 'µ', [-3]: 'm', 0: '' };

/** A time as the waveform panel writes it, such as `1.25 ms`. */
export function seconds(value: number, digits = 6): string {
  const size = Math.abs(value);
  if (!size) {
    return '0 s';
  }
  let power = Math.min(0, Math.max(-18, 3 * Math.floor(Math.log10(size) / 3 + 1e-12)));
  if (+(size / 10 ** power).toPrecision(digits) >= 1000 && power < 0) { // Rounding went up to the next prefix.
    power += 3;
  }
  return `${value < 0 ? '−' : ''}${+(size / 10 ** power).toPrecision(digits)} ${PREFIXES[power]}s`;
}

/** Where a run stands, for the panel and the notification. */
export function standing(control: Control, t: Translate): string {
  const { state, analysis, time, stop, pace } = control;
  const word = state === 'paused' ? t('Paused') : state === 'pausing' ? t('Pause requested') : state === 'ended' ? t('Simulation ended') : t('Running');
  const place = analysis !== 'tran' ? analysis && `.${analysis}` : time === undefined ? undefined
    : stop === undefined ? seconds(time) : t('at {0} of {1}', seconds(time), seconds(stop, 4));
  return [word, place, pace === undefined ? undefined : t('at most {0} in one second', seconds(pace))].filter(Boolean).join(' · ');
}

const POWERS: Record<string, number> = { t: 12, g: 9, meg: 6, k: 3, '': 0, m: -3, u: -6, µ: -6, μ: -6, n: -9, p: -12, f: -15, a: -18 };

/** A positive time as a netlist writes it, such as `1.5m`, `20us` or `1e-3`. As there, `m` is milli and `meg` is mega. */
export function spiceTime(text: string): number | undefined {
  const [, digits, exponent, prefix] = /^\s*\+?(\d+\.?\d*|\.\d+)(?:e([+-]?\d{1,3}))?\s*(meg|[tgkmuµμnpfa])?s?\s*$/i.exec(text) ?? [];
  if (digits === undefined) {
    return undefined;
  }
  // In one piece, so that 1.5m is the same double as 1.5e-3.
  const value = Number(`${digits}e${Number(exponent ?? 0) + POWERS[(prefix ?? '').toLowerCase()]}`);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}
