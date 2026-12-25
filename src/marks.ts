// Measurements beside the lines of the checked RTL preview that Go to Source opens from coverage (UI-06).
// They belong to one instance and one coverage file. Other instances of the module have their own counts.

import { coverCounts, measurementStatus } from './format';
import { parentPath } from './names';
import { ListItem } from './protocol';
import { str } from './tables';
import { Translate } from './text';

/** Lists of a simulation whose items have a source position. */
export const PLACED = ['coverage', 'code', 'toggle'];
const TEXT_LIMIT = 160;
const DETAIL_LIMIT = 40;

export type MarkStatus = 'covered' | 'partial' | 'zero' | 'neutral';

export interface LineMark {
  /** One-based, as in the coverage file. */
  line: number;
  status: MarkStatus;
  /** A short text after the line. */
  text: string;
  /** One row for each measurement, with its column. */
  details: string[];
}

/** The instance of a measurement. The file names it only for code, and a cover statement by its full name. */
export function instanceOf(item: ListItem): string | undefined {
  return item.instance === undefined ? parentPath(str(item.name)) : str(item.instance) || undefined;
}

/** Whether both items were measured in the same source file, according to the same coverage file. */
export function sameSource(item: ListItem, selected: ListItem): boolean {
  return Array.isArray(item.source) && Array.isArray(selected.source) && item.file === selected.file
    && item.source[0] === selected.source[0];
}

function count(item: ListItem, t: Translate): string {
  if (item.status === 'unmeasured') {
    return t('unmeasured');
  }
  return item.kind === 'toggle' ? `${str(item.both)}/${str(item.width)}` : str(item.count ?? item.successes ?? item.matches);
}

/** What the measurement says about reaching the line. An outcome of an expression or a state says nothing by itself. */
function reached(item: ListItem): MarkStatus {
  if (item.status === 'unmeasured' || item.kind === 'expression' || item.kind === 'fsm') {
    return 'neutral';
  }
  if (item.kind === 'toggle') {
    return item.status === 'covered' || item.status === 'partial' ? item.status : 'zero';
  }
  return str(item.count ?? item.successes ?? item.matches) === '0' ? 'zero' : 'covered';
}

function group<K>(items: ListItem[], key: (item: ListItem) => K): Map<K, ListItem[]> {
  const groups = new Map<K, ListItem[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) {
      group.push(item);
    } else {
      groups.set(key(item), [item]);
    }
  }
  return groups;
}

function summary(kind: string, items: ListItem[], t: Translate): string {
  if (kind === 'expression' || kind === 'fsm') {
    // One group for each place. Its arms are the outcomes, or the states and transitions.
    const measured = items.filter((item) => item.status !== 'unmeasured');
    return measured.length ? `${kind} ${measured.filter((item) => str(item.count) !== '0').length}/${measured.length}`
      : `${kind} ${t('unmeasured')}`;
  }
  return `${kind} ${items.map((item) => (item.arm ? `${str(item.arm)}: ` : '') + count(item, t)).join(', ')}`;
}

function described(item: ListItem, t: Translate): string {
  return item.category ? measurementStatus(item, t) : coverCounts(item, t);
}

/**
 * One mark for each line with measurements of one instance, in the order of the lines. The same file can be open for another
 * instance, so the selected line and every list of details name the one that was measured.
 */
export function lineMarks(items: ListItem[], selected: ListItem, partial: string | undefined, t: Translate): LineMark[] {
  const instance = (instanceOf(selected) ?? '').replace(/[\p{Cc}\u2028-\u202e\u2066-\u2069]/gu, ' ').trimEnd();
  const own = (selected.source as unknown[])[1];
  const place = (item: ListItem, index: number): number => Array.isArray(item.source) ? Number(item.source[index]) : 0;
  const lines = [...group(items, (item) => place(item, 1))].filter(([line]) => Number.isSafeInteger(line) && line > 0);
  return lines.sort(([a], [b]) => a - b).map(([line, found]) => {
    found.sort((a, b) => place(a, 2) - place(b, 2));   // A stable sort keeps the order of the arms.
    const kinds = group(found, (item) => str(item.kind).replace(/^cover-(property|sequence)$/, 'cover'));
    // An initial value is an unmeasured statement. Beside a measurement of another kind only the details need it.
    const measured = [...kinds].filter(([, some]) => some.some((item) => item.status !== 'unmeasured'));
    const states = new Set(found.map(reached).filter((status) => status !== 'neutral'));
    const text = (measured.length ? measured : [...kinds]).map(([kind, some]) => summary(kind, some, t)).join(' · ');
    const details = [t('Counts of {0}', instance), ...partial ? [partial] : [], ...found.slice(0, DETAIL_LIMIT).map((item) =>
      `${place(item, 2) || '-'}: ${str(item.kind)}${item.arm ? ` ${str(item.arm)}` : ''} · ${described(item, t)}`)];
    return {
      line,
      status: !states.size ? 'neutral' : states.size > 1 ? 'partial' : [...states][0],
      text: [...line === own ? [instance, partial] : [],
        text.length > TEXT_LIMIT ? text.slice(0, TEXT_LIMIT - 1) + '…' : text].filter(Boolean).join(' · '),
      details: found.length > DETAIL_LIMIT ? [...details, t('{0} more', found.length - DETAIL_LIMIT)] : details,
    };
  });
}
