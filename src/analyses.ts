// triage, diff and bisect of kirimasim-regress (IO-06): text for their rows, and the open regression that a file speaks of.
// Grouping, comparing and searching belong to that tool. No VS Code types.

import { attemptLabel, regressionParts } from './attempts';
import { isObject } from './protocol';
import { logText } from './records';
import type { RunEntry } from './runs';
import { str, table } from './tables';
import type { Translate } from './text';

type Fields = { [key: string]: unknown };

export const ANALYSES = ['triage', 'diff', 'bisect'];

export interface Match {
  entry: RunEntry;
  /** The part of a regression of kirimasim-uvm-template. */
  part?: string;
  /** False for a file without the hash of the results. Then only the plan or the start time fits. */
  confirmed: boolean;
}

interface Candidate {
  entry: RunEntry;
  o: Fields;
  part?: string;
}

/** Which open regression holds the attempts that a file names, or why none does. A path in the file is never followed. */
export function findRegression(entries: RunEntry[], place: unknown, t: Translate): Match | { reason: string } {
  const wanted = isObject(place) ? place : {};
  const open = entries.filter((entry) => entry.state === 'open' && entry.opened?.kind === 'regression').flatMap((entry): Candidate[] => {
    const parts = regressionParts(entry.opened);
    return parts ? parts.map((o) => ({ entry, o, part: str(o.name) })) : [{ entry, o: entry.opened as Fields }];
  });
  const directory = logText(str(wanted.directory));
  if (wanted.resultsSha256 !== undefined) {
    const found = open.find(({ o }) => o.resultsSha256 === wanted.resultsSha256);
    if (found) {
      return { entry: found.entry, part: found.part, confirmed: true };
    }
    return { reason: open.some(({ o }) => o.planDigest === wanted.planDigest)
      ? t('An open regression has the same plan but other results. Open the one that was {0} when this file was made.', directory)
      : t('Open the regression with these results first. It was {0} when this file was made.', directory) };
  }
  const keys = ['planDigest', 'start'].filter((key) => wanted[key] !== undefined && wanted[key] !== null);
  const fitting = keys.length ? open.filter(({ o }) => keys.every((key) => o[key] === wanted[key])) : [];
  if (fitting.length === 1) {
    return { entry: fitting[0].entry, part: fitting[0].part, confirmed: false };
  }
  return { reason: fitting.length ? t('Several open regressions fit, and this older file has no hash of the results. Close all but one.')
    : t('Open the regression with these results first. It was {0} when this file was made.', directory) };
}

/** Select one attempt by its identity. Labels and row numbers never identify it. */
export function attemptFilter(row: Fields, part?: string): { [key: string]: string } {
  return { kind: str(row.kind), item: str(row.item), test: str(row.test), seed: row.seed === null ? '' : str(row.seed),
    attempt: str(row.attempt), ...(part === undefined ? {} : { part }) };
}

export function changeLabel(change: string, t: Translate): string {
  return change === 'newly failing' ? t('Newly failing') : change === 'fixed' ? t('Fixed') : t('Other changes');
}

/** The coverage goals of a comparison and its diagnostic reruns, in the order of the view. The first ones matter most. */
export const GOAL_CHANGES = ['no longer reached', 'newly reached', 'other', 'unchanged'];
export const RERUN_STATES = ['disagrees', 'unpaired', 'agrees'];

export function goalChangeLabel(change: string, t: Translate): string {
  return change === 'no longer reached' ? t('Coverage goals no longer reached') : change === 'newly reached' ? t('Coverage goals newly reached')
    : change === 'unchanged' ? t('Unchanged coverage goals') : t('Other changes of coverage goals');
}

export function rerunLabel(state: string, t: Translate): string {
  return state === 'disagrees' ? t('Diagnostic reruns with another verdict') : state === 'unpaired' ? t('Diagnostic reruns without a first run')
    : t('Diagnostic reruns with the same verdict');
}

const verdict = (value: unknown, t: Translate) => value === null ? t('missing') : logText(str(value));

function experimentText(row: Fields, t: Translate): string {
  const reasons = Array.isArray(row.reasons) && row.reasons.length ? ` (${row.reasons.map((r) => logText(str(r))).join(', ')})` : '';
  const text = row.experiment === 'same' ? t('same experiment') : row.experiment === 'different' ? t('different experiment')
    : row.experiment === 'unverified' ? t('experiment unverified') : logText(str(row.experiment));
  return (row.same_seed_discrepancy ? `${t('same-seed discrepancy')} · ` : '') + text + reasons;
}

/** Names of a coverage goal. The same goal can be required of each configuration, test or run. */
function goalLabel(row: Fields, t: Translate): string {
  if (row.kind === 'code') {
    return [`${logText(str(row.build))} / ${logText(str(row.scope))}`, ...(typeof row.sources === 'string' ? [logText(row.sources)] : []),
      str(row.metric)].join(' · ');
  }
  return [`${logText(str(row.item))} / ${logText(str(row.goal))}`, ...['configuration', 'test'].filter((key) => typeof row[key] === 'string')
    .map((key) => logText(str(row[key]))), ...(typeof row.seed === 'string' ? [t('seed {0}', row.seed)] : [])].join(' · ');
}

const isPercent = (row: Fields) => row.kind === 'code' || row.selector === 'group';

const counted = (goal: Fields, prefix = '') => {
  const [reached, total] = [goal[`${prefix}counted`], goal[`${prefix}total`]];
  return typeof reached !== 'string' ? '' : typeof total === 'string' ? `${reached}/${total}` : reached;
};

function goalState(goal: unknown, t: Translate): string {
  return isObject(goal) ? [logText(str(goal.status)), counted(goal)].filter(Boolean).join(' ') : t('missing');
}

/** What the plan asked for before and after. The tool does not count a change of it as a difference. */
const required = (row: Fields) => [row.earlier, row.later].map((side) => isObject(side) ? side.required : undefined);

/** Whether a goal got better or worse. A new state says neither if the plan asks for less now, or for more, and that alone can explain it. */
export function goalTrend(row: Fields): 'better' | 'worse' | 'asked' | undefined {
  const [before, after] = required(row).map(Number);
  return row.change === 'newly reached' ? after < before ? 'asked' : 'better'
    : row.change === 'no longer reached' ? after > before ? 'asked' : 'worse' : undefined;
}

function requiredChange(row: Fields, t: Translate): string {
  const [before, after] = required(row);
  const unit = isPercent(row) ? ' %' : '';
  return before === undefined || after === undefined || before === after ? '' : t('required {0} → {1}', str(before) + unit, str(after) + unit);
}

/** Whether the tool found the same conditions on both sides. Without them, two numbers say nothing about each other. */
function comparisonText(row: Fields, t: Translate): string {
  const reasons = Array.isArray(row.reasons) && row.reasons.length ? ` (${row.reasons.map((r) => logText(str(r))).join(', ')})` : '';
  return (row.comparison === 'same' ? t('comparable') : row.comparison === 'different' ? t('not comparable')
    : row.comparison === 'unverified' ? t('comparability unverified') : logText(str(row.comparison))) + reasons;
}

/** The label and the short state of a row in the Regression view. */
export function analysisRow(kind: string, row: Fields, t: Translate): { label: string; description: string } {
  switch (kind) {
    case 'triage':
      return { label: `${str(row.count)} × ${logText(str(row.signature))}`,
        description: [str(row.class), ...(row.kind === 'build' ? [t('build')] : []), ...(row.known_issue ? [logText(str(row.known_issue))] : [])].join(' · ') };
    case 'failures':
      return { label: attemptLabel(row, t), description: [...(row.representative ? [t('representative')] : []), logText(str(row.position ?? row.message))].join(' · ') };
    case 'diff':
      return { label: attemptLabel(row, t), description: `${verdict(row.earlier, t)} → ${verdict(row.later, t)} · ${experimentText(row, t)}` };
    case 'diffGoals':
      return { label: goalLabel(row, t), description: [`${goalState(row.earlier, t)} → ${goalState(row.later, t)}`, requiredChange(row, t), comparisonText(row, t)].filter(Boolean).join(' · ') };
    case 'diffReruns':
      return { label: `${row.side === 'earlier' ? t('Earlier') : t('Later')}: ${attemptLabel(row, t)}`,
        description: t('first run {0}, rerun {1}', verdict(row.primary, t), verdict(row.diagnostic, t)) };
    default:
      return { label: str(row.commit).slice(0, 12), description: [logText(str(row.outcome)), ...(row.cleanupFailed ? [t('Cleanup failed')] : []),
        ...(row.reason ? [logText(str(row.reason))] : [])].join(' · ') };
  }
}

function placeFields(label: string, place: unknown): Array<[string, string]> {
  const o = isObject(place) ? place : {};
  return [[label, [logText(str(o.directory)), ...(o.commit ? [logText(str(o.commit))] : [])].join(' · ')],
    ...(o.start ? [[`${label} · start`, logText(str(o.start))] as [string, string]] : []),
    ...(o.planDigest ? [[`${label} · plan.digest`, str(o.planDigest)] as [string, string]] : []),
    ...(o.resultsSha256 ? [[`${label} · results.jsonl SHA-256`, str(o.resultsSha256)] as [string, string]] : [])];
}

function sideState(o: Fields, t: Translate): string {
  return [o.finished ? t('Finished') : t('Unfinished'), ...(o.interrupted ? [t('Interrupted')] : []),
    ...(o.partial ? [t('partial')] : [])].join(' · ');
}

export function analysisState(o: Fields, t: Translate): string {
  const counts = isObject(o.counts) ? o.counts : {};
  if (o.kind === 'triage') {
    return t('Failure groups: {0} · failures: {1}', str(counts.groups), str(counts.failures));
  }
  if (o.kind === 'diff') {
    return Object.entries(counts).map(([change, count]) => `${changeLabel(change, t)} ${str(count)}`).join(' · ') || t('No verdict changed');
  }
  return typeof o.firstFailing === 'string' ? t('First failing commit {0}', o.firstFailing.slice(0, 12)) : logText(str(o.state));
}

export function analysisKind(kind: unknown, t: Translate): string {
  return kind === 'triage' ? t('Failure groups') : kind === 'diff' ? t('Comparison of two regressions') : t('Bisection');
}

/** Whether a side of a comparison did not finish, or a search did not end with one commit. */
export function analysisAlert(o: Fields): boolean {
  return o.kind === 'diff' ? [o.earlier, o.later].some((side) => isObject(side) && (!side.finished || side.interrupted === true))
    : o.kind === 'bisect' && typeof o.firstFailing !== 'string';
}

export function analysisFields(o: Fields, t: Translate): Array<[string, string]> {
  const rows: Array<[string, string]> = [[t('Kind'), analysisKind(o.kind, t)], [t('Result'), analysisState(o, t)]];
  if (o.kind === 'triage') {
    rows.push(...placeFields(t('Regression'), o.regression));
    for (const place of Array.isArray(o.earlier) ? o.earlier : []) {
      rows.push(...placeFields(t('Earlier regression'), place).slice(0, 1));
    }
  } else if (o.kind === 'diff') {
    for (const [label, side] of [[t('Earlier'), o.earlier], [t('Later'), o.later]] as Array<[string, unknown]>) {
      const [first, ...rest] = placeFields(label, side);
      rows.push([first[0], `${first[1]} · ${sideState(isObject(side) ? side : {}, t)}`], ...rest);
    }
    const [reruns, goals] = [o.reruns, o.goals].map((counts) => isObject(counts) ? counts : {});
    rows.push(...RERUN_STATES.filter((state) => reruns[state]).map((state): [string, string] => [rerunLabel(state, t), str(reruns[state])]),
      ...GOAL_CHANGES.filter((change) => goals[change]).map((change): [string, string] => [goalChangeLabel(change, t), str(goals[change])]));
  } else {
    const pair = isObject(o.pair) ? o.pair : {};
    rows.push(['status', logText(str(o.state))], [t('Attempt'), attemptLabel(pair, t)], ['good', str(o.good)], ['bad', str(o.bad)]);
    if (typeof o.firstFailing === 'string') {
      rows.push([t('First failing commit'), o.firstFailing]);
    } else if (Array.isArray(o.candidates) && o.candidates.length) {
      rows.push([t('Candidates'), o.candidates.map(str).join(', ')]);
    }
    rows.push(['history', logText(str(o.history))], ...placeFields(t('Regression'), o.regression));
  }
  return rows;
}

function goalDetail(d: Fields, t: Translate): string[] {
  const sides = [d.earlier, d.later].map((side) => isObject(side) ? side : undefined);
  if (!sides.some(Boolean)) {
    return [];   // The evidence is withheld.
  }
  const row = (name: string, value: (side: Fields) => string) => [name, ...sides.map((side) => side ? value(side) || '-' : t('missing'))];
  const rows = [row('status', (side) => logText(str(side.status))), row('required', (side) => str(side.required) + (isPercent(d) ? ' %' : '')),
    row('counted', (side) => counted(side)), ...(d.kind === 'code' ? [row('before exclusions', (side) => counted(side, 'raw_'))] : []),
    ...(d.kind === 'log' ? [row('observed', (side) => str(side.observed))] : [])];
  // A version is long and mostly the same on both sides. It would push the second column out of the view.
  const tools = [...new Set(sides.map((side) => side && (side.version ?? side.simulator)).filter((tool) => typeof tool === 'string'))];
  const scope = d.kind === 'code' ? [] : [t('Counted over: {0}', logText(str(d.scope))),
    ...(typeof d.countedFrom === 'string' ? [t('Counted from: {0}', logText(d.countedFrom))] : [])];
  return [t('Kind: {0}', str(d.kind)), ...scope, '', ...table(['', 'earlier', 'later'], rows), '',
    ...(tools.length ? [t('Simulator: {0}', tools.map((tool) => logText(tool)).join(' → '))] : []), comparisonText(d, t),
    ...(requiredChange(d, t) ? [t('The plan requires another value than before. That alone can change the state of a goal.')] : []),
    ...(d.comparison === 'same' ? [] : [t('The conditions differ or are not recorded. The two numbers cannot be compared directly.')])];
}

const identityLine = (row: Fields, t: Translate) => attemptLabel(row, t) + (row.kind === 'build' ? ` · ${t('build')}` : '');

/** The lines of a details document below its title. */
export function analysisDetail(kind: string, d: Fields, t: Translate): string[] {
  const lines = [t('Origin: {0}', str(d.origin))];
  const add = (key: string, value: unknown) => {
    if (value !== null && value !== undefined && value !== '') {
      lines.push(`${key} = ${logText(str(value))}`);
    }
  };
  if (d.signature !== undefined) {
    lines.push(t('A group is a symptom, not a cause. kirimasim-regress made it.'), '');
    for (const key of ['class', 'known_issue', 'count', 'signature', 'id']) {
      add(key, d[key]);
    }
    if (isObject(d.representative)) {
      lines.push(t('Representative: {0}', identityLine(d.representative, t)));
    }
    if (isObject(d.first_seen)) {
      lines.push(t('First observed: {0} in {1}', logText(str(d.first_seen.time)), logText(str(d.first_seen.directory))), `  ${identityLine(d.first_seen, t)}`);
      add('  commit', d.first_seen.commit);
    }
    const positions = Array.isArray(d.positions) ? d.positions.filter(isObject) : [];
    if (positions.length) {
      lines.push('', t('Positions in the messages'), ...positions.map((p) => `- ${logText(str(p.position))} (${str(p.count)})`));
    }
  } else if (kind === 'triage') {
    for (const key of ['time', 'message', 'simulator_error', 'position', 'log']) {
      add(key, d[key]);
    }
  } else if (d.goal !== undefined || d.metric !== undefined) {
    lines.push(...goalDetail(d, t));
  } else if (d.side !== undefined) {
    lines.push(t('first run {0}, rerun {1}', verdict(d.primary, t), verdict(d.diagnostic, t)),
      t('A rerun is for diagnosis. The first run keeps its verdict.'));
  } else if (kind === 'diff') {
    lines.push(`${verdict(d.earlier, t)} → ${verdict(d.later, t)}`, experimentText(d, t),
      t('Only the first run of a test is compared. A failure that failed before too is not listed.'));
  } else {
    for (const key of ['commit', 'outcome', 'exit_code', 'reason', 'directory', 'worktree', 'cleanup_error']) {
      add(key, d[key]);
    }
  }
  return lines;
}

