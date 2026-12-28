// The measures of a run of kirimaspice (S5), as the service reads them from the program's report, and the rows of their table.
// Nothing here depends on VS Code.

import { isObject } from './protocol';
import type { Translate } from './text';

interface Of {
  name: string;
  value: number | null;
}

export interface Measure {
  name: string;
  analysis: string;
  /** Null when the measure failed. `error` says why. */
  value: number | null;
  error?: string;
  /** What the program names with the value: `at` and `targ`, for example. */
  more?: { [name: string]: number | null };
  /** For which run of a sweep it was measured. */
  outer?: Of;
  step?: Of;
  temperature?: number;
}

export interface Measures {
  list: Measure[];
  /** All of them, if the list is only the beginning. */
  total?: number;
  /** Why the report of the program cannot be shown. */
  refused?: string;
}

/** A row of the table. `exact` has every digit of the value, and `more` begins with the reason of a failure. */
export interface MeasureRow {
  name: string;
  analysis: string;
  value: string;
  exact?: string;
  of: string;
  more: string;
}

const isNumber = (v: unknown): v is number | null => v === null || typeof v === 'number';
const isOf = (v: unknown): boolean => v === undefined || (isObject(v) && typeof v.name === 'string' && isNumber(v.value));
const isMeasure = (v: unknown): v is Measure => isObject(v) && typeof v.name === 'string' && typeof v.analysis === 'string' && isNumber(v.value)
  && (v.error === undefined || typeof v.error === 'string') && isOf(v.outer) && isOf(v.step) && (v.temperature === undefined || typeof v.temperature === 'number')
  && (v.more === undefined || (isObject(v.more) && Object.values(v.more).every(isNumber)));

/** What the record of a run says of its measures. Nothing for a program without a report. */
export function recordedMeasures(record: { [key: string]: unknown }): Measures | undefined {
  const { measures, measuresTotal: total, reportRefused: refused } = record;
  if (typeof refused === 'string') {
    return { list: [], refused };
  }
  return Array.isArray(measures) && measures.every(isMeasure) ? { list: measures, ...(typeof total === 'number' ? { total } : {}) } : undefined;
}

/** Six digits, in the way of the program's own output: `3.58365e-5` and not a row of zeros. The unit is not known. */
function short(value: number | null): string {
  const rounded = value === null ? 0 : Number(value.toPrecision(6));
  return value === null ? '–' : rounded && (Math.abs(rounded) < 1e-3 || Math.abs(rounded) >= 1e6) ? rounded.toExponential().replace('+', '') : String(rounded);
}

export function measureRows(measures: Measure[], t: Translate): MeasureRow[] {
  return measures.map(({ name, analysis, value, error, more = {}, outer, step, temperature }) => ({
    name, analysis: analysis.toUpperCase(),
    ...(value === null ? { value: t('failed') } : { value: short(value), exact: String(value) }),
    of: [...[step, outer].flatMap((of) => of ? [`${of.name} = ${short(of.value)}`] : []), ...(temperature === undefined ? [] : [`${short(temperature)} °C`])].join(', '),
    more: [...(value === null && error ? [error] : []), ...Object.entries(more).map(([key, number]) => `${key} = ${short(number)}`)].join(', '),
  }));
}
