// What a regression records of an attempt beside its verdict (IO-06): measurements, formal checks and what it ran on.
// kirimasim-regress judged every value. Its words are shown as they are and nothing is judged again.

import { isObject } from './protocol';
import { logText } from './records';
import { str, table } from './tables';
import { SECRET, shellWords, Translate } from './text';

type Fields = { [key: string]: unknown };

const plainText = (value: unknown) => logText(str(value));
const failed = (verdict: unknown) => verdict === 'fail' || verdict === 'error';

/** A table whose failed rows start with a mark, which needs no color. */
function judged(rows: Fields[], verdict: string, columns: Array<[string, (row: Fields) => string]>, left: string): string[] {
  const lines = table(columns.map(([name]) => name), rows.map((row) => columns.map(([, cell]) => cell(row))), left);
  return lines.map((line, index) => (index > 1 && failed(rows[index - 2][verdict]) ? '! ' : '  ') + line);
}

const column = (name: string): [string, (row: Fields) => string] => [name, (row) => plainText(row[name])];

function limits(rule: unknown, unit: unknown): string {
  if (!isObject(rule)) {
    return '-';
  }
  const parts = ['min', 'max'].filter((key) => rule[key] !== undefined).map((key) => `${key} ${str(rule[key])}`);
  if (rule.target !== undefined) {
    parts.push(`target ${str(rule.target)} ± ${str(rule.tolerance)}`);
  }
  return parts.join(', ') + (rule.unit === unit ? '' : ` ${str(rule.unit)}`);
}

function expected(rule: unknown): string {
  if (!isObject(rule) || !Array.isArray(rule.expect)) {
    return '-';
  }
  return rule.expect.map(str).join(' / ') + (rule.min_depth === undefined ? '' : `, min_depth ${str(rule.min_depth)}`);
}

/** Lines below a table: what the publisher says about each failed row, and what the reader left out. */
function notes(data: Fields, rows: Fields[], t: Translate): string[] {
  const out = rows.filter((row) => row.detail).map((row) => `! ${plainText(row.detail)}`);
  if (data.error) {
    out.push(`error = ${plainText(data.error)}`);
  }
  if (data.omitted) {
    out.push(t('{0} more entries are not shown. Those that failed take precedence. See results.jsonl.', str(data.omitted)));
  }
  return out;
}

function measurementLines(data: Fields, t: Translate): string[] {
  const rows = Array.isArray(data.observations) ? data.observations.filter(isObject) : [];
  return ['', t('Measurements from {0}, judged by the regression tool', plainText(data.manifest)),
    ...(rows.length ? judged(rows, 'status', [...['status', 'name', 'value', 'unit'].map(column),
      ['limits', (row) => limits(row.rule, row.unit)]], 'status name unit limits') : []),
    ...notes(data, rows, t)];
}

function formalLines(data: Fields, t: Translate): string[] {
  const rows = Array.isArray(data.observations) ? data.observations.filter(isObject) : [];
  const lines = ['', t('Formal checks from {0}, judged by the regression tool', plainText(data.manifest))];
  if (Array.isArray(data.tools) && data.tools.length) {
    lines.push(`tools = ${data.tools.filter(isObject).map((tool) => plainText(`${str(tool.name)} ${str(tool.version)}`).trim()).join(', ')}`);
  }
  if (rows.length) {
    lines.push(...judged(rows, 'verdict', [column('verdict'), ['check', (row) => plainText(row.name)],
      ...['kind', 'mode', 'status', 'depth'].map(column), ['expected', (row) => expected(row.rule)],
      ...['engine', 'seconds', 'trace'].map(column)], 'verdict check kind mode status expected engine trace'));
  }
  lines.push(...notes(data, rows, t));
  if (rows.some((row) => row.status === 'bounded' || row.status === 'unreached')) {
    lines.push(t('A bounded or unreached check says nothing beyond its depth. It is no proof.'));
  }
  const replays = rows.filter((row) => Array.isArray(row.replay) && row.replay.length);
  if (replays.length) {
    lines.push(t('Recorded replay commands (display only)'),
      ...replays.map((row) => `- ${str(row.name)}: ${shellWords((row.replay as unknown[]).map(plainText))}`));
  }
  return lines;
}

/** Whole seconds between two recorded times, when both can be read. */
function taken(start: unknown, end: unknown, t: Translate): string {
  const span = Date.parse(str(end)) - Date.parse(str(start));
  return span >= 0 ? `    (${t('{0} s', span / 1000)})` : '';
}

/** One line, as kirimasim-regress writes it: scope, message, position and time. */
export function simulatorError(error: Fields): string {
  const place = error.file ? [error.file, error.line].filter((part) => part !== undefined).map(str).join(':') : '';
  const where = [place, isObject(error.time) ? str(error.time.text) : ''].filter(Boolean).join(', ');
  return plainText(`${error.scope ? `${str(error.scope)}: ` : ''}${str(error.message)}${where ? ` (${where})` : ''}`.replace(/\s+/g, ' '));
}

export function attemptEvidence(detail: Fields, t: Translate): string[] {
  const lines: string[] = [];
  if (detail.start || detail.end) {
    lines.push(`start = ${plainText(detail.start)}    end = ${plainText(detail.end)}${taken(detail.start, detail.end, t)}`);
  }
  if (detail.simulator) {
    lines.push(`simulator = ${plainText(detail.simulator)} ${detail.simulator_version ? plainText(detail.simulator_version) : ''}`.trimEnd());
  }
  for (const key of ['design_fingerprint', 'experiment_error', 'waveform']) {
    if (detail[key]) {
      lines.push(`${key} = ${plainText(detail[key])}`);
    }
  }
  for (const [name, value] of Object.entries(isObject(detail.params) ? detail.params : {})) {
    lines.push(`params.${plainText(name)} = ${SECRET.test(name) ? '***' : plainText(value)}`);
  }
  for (const [kind, file] of Object.entries(isObject(detail.inputs) ? detail.inputs : {})) {
    if (isObject(file)) {
      lines.push(`inputs.${plainText(kind)} = ${plainText(file.path)}    SHA-256 ${str(file.sha256)}`);
    }
  }
  if (isObject(detail.measurements)) {
    lines.push(...measurementLines(detail.measurements, t));
  }
  if (isObject(detail.formal)) {
    lines.push(...formalLines(detail.formal, t));
  }
  return lines;
}
