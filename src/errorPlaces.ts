// IO-02 / IO-06. A place always belongs to a particular result snapshot, even in a diagnostic rerun.
import * as path from 'node:path';
import { DetailResult, isObject, Json, ListItem } from './protocol';
import { logText } from './records';
import type { RunEntry } from './runs';
import { Translate } from './text';

export interface PlaceOwner {
  entry: RunEntry;
  runId: string;
  connection: number;
  item?: ListItem;
}

export interface PlaceNode extends PlaceOwner {
  type: 'place';
  label: string;
  description: string;
  place: { index: number; sha256: string; result?: string };
  source: boolean;
  waveform: boolean;
}

export function placePath(node: PlaceNode): string {
  return node.place.result && typeof node.item?.logPath === 'string'
    ? path.posix.join(path.posix.dirname(node.item.logPath), node.place.result) : node.entry.path;
}

type Notice = { type: 'message'; label: string; icon: string };

function location(row: Record<string, Json>): string {
  return [row.file && [row.file, row.line, row.column].filter(Boolean).join(':'), row.scope].filter(Boolean).join(' · ');
}

export function placeRows(owner: PlaceOwner, overview: unknown, wave: boolean, t: Translate, result?: string): (PlaceNode | Notice)[] {
  if (!isObject(overview) || overview.state === 'missing') {
    return [{ type: 'message', icon: 'info', label: t('No error list was recorded. Other error locations are unknown.') }];
  }
  const { rows, sha256, omitted } = overview;
  if (overview.state !== 'ok' || !Array.isArray(rows) || typeof sha256 !== 'string') {
    return [{ type: 'message', icon: 'warning', label: t('The error list is malformed. Check the first error and the result file.') }];
  }
  const nodes: (PlaceNode | Notice)[] = [];
  for (const [index, row] of rows.entries()) {
    if (!isObject(row)) {
      continue;
    }
    const label = [row.count === '1' ? t('1 report') : t('{0} reports', String(row.count)), row.time, location(row)].filter(Boolean).join(' · ');
    nodes.push({ type: 'place', ...owner, label: logText(label), description: logText(String(row.message)),
      place: { index, sha256, ...(result ? { result } : {}) }, source: !!(row.file && row.line), waveform: wave && !!row.time });
  }
  if (!nodes.length && result) {
    nodes.push({ type: 'message', icon: 'info', label: t('No simulator errors in this result.') });
  }
  if (typeof omitted === 'string' && omitted !== '0') {
    nodes.push({ type: 'message', icon: 'warning', label: t('{0} more reports came from locations beyond the first 100.', omitted) });
  }
  return nodes;
}

/** Join only chunks requested for this selection. The next offset counts Unicode code points in Python. */
export async function placeText(node: PlaceNode, read: (offset: number) => Promise<DetailResult>,
  current: () => boolean, t: Translate): Promise<string | undefined> {
  let offset = 0;
  const chunks: string[] = [];
  while (current()) {
    const reply = await read(offset);
    const row = reply.errorPlace;
    if (!current() || reply.runId !== node.runId || reply.itemId !== (node.item?.itemId ?? 'errorPlaces')
        || reply.changed || !isObject(row) || typeof row.message !== 'string') {
      break;
    }
    chunks.push(row.message);
    if (row.next === null) {
      return [t('Error location {0}', node.place.index + 1), node.place.result, String(row.kind),
        row.count === '1' ? t('1 report') : t('{0} reports', String(row.count)), location(row), isObject(row.time) ? row.time.text : '',
        '', chunks.join('')].filter((value) => value !== undefined).map((value) => logText(String(value))).join('\n') + '\n';
    }
    if (row.next !== offset + 65536 || offset >= 64 * 1024 * 1024) {
      break;
    }
    offset = row.next;
  }
  return undefined;
}
