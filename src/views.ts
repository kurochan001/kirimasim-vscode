// Tree views: Runs, Formal, Coverage / UNR, Design and Comparison.
// Every label, description and tooltip is plain text taken from the results (ENV-07).

import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  ANALYSES, analysisAlert, analysisKind, analysisRow, analysisState, changeLabel, findRegression, GOAL_CHANGES, goalChangeLabel, goalTrend, RERUN_STATES, rerunLabel,
} from './analyses';
import { attemptLabel, attemptStatus, regressionParts } from './attempts';
import { Comparison, Edge, Member } from './compare';
import {
  conditionsUnclear, coverageFile, coverCounts, exitDisagrees, instanceStatus, issueLines, measurementLabel, measurementStatus, pointName,
  noteLines, partialMeasurements, regressionAlert, regressionState, runFields, simulationAlerts,
} from './format';
import { Generations } from './generation';
import { PlaceNode, placeRows } from './errorPlaces';
import { DetailResult, isObject, ListItem, ListResult, ServiceError } from './protocol';
import { logText, processState, streams } from './records';
import { RunEntry, RunRegistry, viewOf, waveformNames } from './runs';
import { originOf, recordedOrigin } from './spiceControl';
import { Services } from './services';

const t = vscode.l10n.t;

export type Node =
  | PlaceNode
  | { type: 'placeResult'; owner: Extract<Node, { type: 'item' }>; name: string }
  | { type: 'run'; view: string; entry: RunEntry; runId?: string; connection?: number }
  | { type: 'field'; label: string; value: string; icon?: string }
  | { type: 'firstError'; label: string; value: string; entry: RunEntry; runId: string; connection: number }
  | { type: 'output'; label: string; entry: RunEntry; runId: string; connection: number; streamId?: string }
  | { type: 'group'; view: string; entry: RunEntry; group: string }
  | { type: 'item'; view: string; entry: RunEntry; kind: string; item: ListItem; runId: string; connection: number; group?: string }
  | { type: 'more'; view: string; entry: RunEntry; group: string; generation: number }
  /** One side of a changed verdict. It opens the attempt in the open regression with those results. */
  | { type: 'attempt'; view: string; entry: RunEntry; runId: string; connection: number; side: 'earlier' | 'later'; row: ListItem }
  | { type: 'message'; label: string; icon: string }
  | { type: 'section'; section: 'rows' | 'unverified' | 'mismatches' | 'stale' }
  | { type: 'row'; row: Comparison['rows'][number] }
  | { type: 'edge'; edge: Edge; mismatch: boolean }
  | { type: 'member'; member: Member }
  | { type: 'lines'; label: string; lines: string[] };

/** A group that holds one part of a regression of kirimasim-uvm-template. */
const PART = 'part:';
/** A group that holds the changes of one sort, and one that holds the failures of a triage group. */
const CHANGE = 'change:';
const FAILURES = 'failures:';
const GOALS = 'goals:';
const RERUNS = 'reruns:';
/** Lists of an analysis besides the one that is named after it, by the start of the group. */
const ANALYSIS_LISTS: Array<[string, string]> = [[FAILURES, 'failures'], [GOALS, 'diffGoals'], [RERUNS, 'diffReruns']];

function base(p: string): string {
  return path.posix.basename(p) || p;
}

const REGRESSION_RUN = /^runs\/([0-9a-f]{32})\/regression$/;

/** A regression from a run of the extension is always named regression, so the directory of its run follows. */
function regressionName(directory: string): string {
  const run = REGRESSION_RUN.exec(directory);
  return run ? `regression · ${run[1].slice(0, 12)}` : base(directory);
}

export function runLabel(entry: RunEntry): string {
  if (entry.opened?.kind === 'execution') {
    return t('Run {0}', String(entry.opened.executionId).slice(0, 12));
  }
  if (entry.opened?.kind === 'regression' && typeof entry.opened.directory === 'string') {
    return entry.opened.directory === '.' ? entry.rootName : regressionName(entry.opened.directory);
  }
  // Several results can have the same basename. Use the directory for display only.
  const run = /^runs\/([0-9a-f]{32})\//.exec(entry.path);
  const file = base(entry.path);
  return run ? `${file} · ${run[1].slice(0, 12)}` : file;
}

function themed(icon: string, color?: string): vscode.ThemeIcon {
  return new vscode.ThemeIcon(icon, color ? new vscode.ThemeColor(color) : undefined);
}

const PASS = 'testing.iconPassed';
const FAIL = 'testing.iconFailed';
const WARN = 'list.warningForeground';
const QUIET = 'disabledForeground';

function str(value: unknown): string {
  return value === null || value === undefined ? '-' : typeof value === 'string' ? value : JSON.stringify(value);
}

function issuesText(item: ListItem): string[] {
  return (item.issues ?? []).map((i) => i.code === 'FIELD_OMITTED' ? issueLines([i], t, 'regression')[0].slice(2) : `${i.code}: ${i.message}`);
}

/** Keep the reference index visible even when the path is clipped in the sidebar. */
function coverageDescription(item: ListItem, opened: Record<string, unknown> | undefined,
  label: string, counts: string, icon: vscode.ThemeIcon) {
  const partial = partialMeasurements(opened, t);
  const description = partial ? `${partial} · ${counts}` : counts;
  const file = coverageFile(opened, item);
  if (!file) {
    return { label, description, icon, text: `${label}: ${description}` };
  }
  return {
    label: `[${file.index}] ${label}`,
    description: `${description} · ${file.reference}`,
    icon,
    text: `${label}: ${description} · files.coverage[${file.index}] · ${file.reference}`,
  };
}

/** Lists of a coverage file besides its cover statements. */
const MEASUREMENTS = ['bins', 'code', 'toggle'];

/** The measurements of one instance of a coverage file in a list. The names are encoded because page keys have separators. */
const INSTANCE = 'instance:';
const instanceGroup = (view: string, instance: string, file: string): string =>
  INSTANCE + [view, ...[instance, file].map((name) => Buffer.from(name).toString('base64url'))].join(':');

function instanceFilter(group: string): Record<string, string> {
  const [instance, file] = group.split(':').slice(2).map((name) => Buffer.from(name, 'base64url').toString());
  return { instance, file };
}

/** The list that a group shows. The groups of an instance repeat the lists of the run. */
function listOf(group: string): string {
  return group.startsWith(INSTANCE) ? group.slice(INSTANCE.length).split(':')[0] : group;
}

export function describeItem(kind: string, item: ListItem, opened?: Record<string, unknown>): { label: string; description: string; icon: vscode.ThemeIcon; text: string } {
  if (ANALYSES.includes(kind) || ANALYSIS_LISTS.some(([, list]) => list === kind)) {
    const { label, description } = analysisRow(kind, item, t);
    const icon = kind === 'triage' ? item.class === 'known failure' ? themed('warning', WARN) : themed('error', FAIL)
      : kind === 'failures' ? themed('go-to-file')
      : kind === 'diffReruns' ? item.status === 'disagrees' ? themed('warning', WARN) : themed('circle-slash', QUIET)
      : kind === 'diffGoals' ? { asked: themed('warning', WARN), worse: themed('error', FAIL), better: themed('pass', PASS),
        none: themed('circle-slash', QUIET) }[goalTrend(item) ?? 'none']
        : (kind === 'diff' ? item.change === 'newly failing' : item.outcome === 'fail') ? themed('error', FAIL)
          : (kind === 'diff' ? item.change === 'fixed' : item.outcome === 'pass') ? themed('pass', PASS)
            : themed('circle-slash', QUIET);
    return { label, description, icon, text: `${label}: ${description}` };
  }
  if (kind === 'regression') {
    const label = attemptLabel(item, t);
    const description = attemptStatus(item, t);
    const icon = item.originalMissing || item.status === 'known failure' || item.status === 'unknown' ? themed('warning', WARN)
      : item.status === 'pass' ? themed('pass', PASS)
        : item.status === 'skipped' || item.status === 'not run' ? themed('circle-slash', QUIET) : themed('error', FAIL);
    return { label, description, icon, text: `${label}: ${description}` };
  }
  if (kind === 'instances') {
    const icon = item.status === 'unmeasured' ? themed('circle-slash', QUIET)
      : item.status === 'covered' ? themed('circle-filled', PASS) : themed('circle-large-outline', WARN);
    return coverageDescription(item, opened, str(item.instance), instanceStatus(item, t), icon);
  }
  if (MEASUREMENTS.includes(kind)) {
    const label = measurementLabel(item, t);
    const description = measurementStatus(item, t);
    const icon = item.status === 'unmeasured' ? themed('circle-slash', QUIET)
      : item.status === 'default' ? themed('info')
        : item.status === 'covered' || item.status === 'executed' ? themed('circle-filled', PASS)
          : themed('circle-large-outline', WARN);
    return coverageDescription(item, opened, label, description, icon);
  }
  if (kind === 'design') {
    const label = str(item.label);
    const description = [str(item.kind), str(item.definition),
      t('{0} ports · {1} parameters', str(item.ports), str(item.parameters))].join(' · ');
    const icon = themed(item.kind === 'interface' ? 'symbol-interface' : 'symbol-module');
    return { label, description, icon, text: `${str(item.name)}: ${description}` };
  }
  if (kind === 'formal') {
    const depth = opened?.depth;
    const status = str(item.status);
    const parts = [status];
    if (item.place !== undefined) {
      parts.push(str(item.place));
    }
    if (item.sample !== undefined) {
      parts.push(t('sample {0}', str(item.sample)));
    }
    if ((status === 'BOUNDED_SAFE' || status === 'NOT_REACHED') && depth !== undefined) {
      // Bounded: nothing is claimed beyond the depth, so the icon is not the one for a pass.
      parts.push(t('within depth {0}', str(depth)));
    }
    if (item.evidence === 'unverified') {
      parts.push(t('evidence unverified'));
    }
    const has = (code: string) => item.issues?.some((i) => i.code === code) === true;
    if (has('ANTECEDENT_NOT_REACHED')) {
      parts.push(t('never triggered'));
    } else if (has('ANTECEDENT_UNDECIDED')) {
      parts.push(t('trigger undecided'));
    }
    if (has('UNKNOWN_ENTRY')) {
      parts.push(t('unknown entries'));
    }
    const icon = item.evidence === 'unverified' || has('ANTECEDENT_NOT_REACHED') || has('UNKNOWN_ENTRY') ? themed('warning', WARN)
      : has('ANTECEDENT_UNDECIDED') ? themed('question', QUIET)
      : status === 'COVERED' ? themed('pass', PASS)
        : status === 'BOUNDED_SAFE' ? themed('shield')
          : status === 'FAILED' ? themed('error', FAIL)
            : status === 'INCONCLUSIVE' || status === 'NOT_REACHED' ? themed('question', QUIET)
              : themed('warning', WARN);
    const label = str(item.id);
    return { label, description: parts.join(' · '), icon, text: `${label}: ${parts.join(', ')}` };
  }
  if (kind === 'unr') {
    const scan = str(item.scan);
    const counters = item.counters as { [k: string]: unknown } | null | undefined;
    const parts = [pointName(item, t), scan, t('reachability {0}', str(item.verdict))];
    // MAP-03: the reader lists only replays whose observation points it confirmed.
    const replays = Array.isArray(item.replays) ? item.replays as Array<{ [k: string]: unknown }> : [];
    parts.push(...new Set(replays.map((r) => t('sample {0} at {1} in the replay', str(r.sample), str(r.time)))));
    const unconfirmed = item.issues?.some((i) => i.code === 'REPLAY_UNVERIFIED');
    if (unconfirmed) {
      parts.push(t('replay unverified'));
    }
    if (counters && item.ordinal !== undefined) {
      parts.push(t('Count {0}', str(counters.count)));
    } else if (counters && item.kind === 'cover-sequence') {
      parts.push(t('{0} attempts · {1} matches', str(counters.attempts), str(counters.matches)));
    } else if (counters) {
      parts.push(t('{0}/{1}/{2} attempts/successes/vacuous', str(counters.attempts), str(counters.successes), str(counters.vacuous)));
    } else {
      parts.push(t('counters unknown'));
    }
    const icon = unconfirmed ? themed('warning', WARN)
      : scan === 'HIT' ? themed('pass', PASS) : scan === 'MISS' ? themed('circle-large-outline', WARN)
      : scan === 'MAPPING_ERROR' ? themed('error', FAIL) : themed('circle-slash', QUIET);
    const label = str(item.id);
    return { label, description: parts.join(' · '), icon, text: `${label}: ${parts.join(', ')}` };
  }
  const name = str(item.name);
  const description = coverCounts(item, t);
  const hit = item.kind === 'cover-sequence' ? item.matches !== '0' : item.successes !== '0';
  const icon = item.issues?.length ? themed('warning', WARN) : hit ? themed('pass', PASS)
    : item.attempts === '0' ? themed('circle-slash', QUIET) : themed('circle-large-outline', WARN);
  return coverageDescription(item, opened, name, description, icon);
}

interface PageState {
  generation: number;
  items: ListItem[];
  next: string | null;
  total: number;
  matched: number;
  error?: string;
}

function coverageGroups(entry: RunEntry): string[] {
  const counts = entry.opened?.viewCounts;
  return counts && MEASUREMENTS.some((group) => counts[group])
    ? ['coverage', ...MEASUREMENTS].filter((group) => counts[group] > 0) : [];
}

/** Coverage pages have independent totals. Wait for all groups before summing the current filter. */
function runCounts(entry: RunEntry, page: (group: string) => PageState | undefined): string | undefined {
  if (entry.opened?.kind === 'design') {
    // The first page describes only the roots. Every parent has a separate cursor.
    const roots = page('all');
    return roots && !roots.error ? t('Roots loaded {0} / {1}', roots.items.length, roots.matched) : undefined;
  }
  const groups = coverageGroups(entry);
  let shown = 0;
  let matching = 0;
  let total = 0;
  for (const key of groups.length ? groups : ['all']) {
    const state = page(key);
    if (!state || state.error) {
      return undefined;
    }
    shown += state.items.length;
    matching += state.matched;
    total += state.total;
  }
  return t('{0} shown of {1} matching, {2} in the run', shown, matching, total);
}

function expandableAttempt(node: Extract<Node, { type: 'item' }>): boolean {
  return node.kind === 'regression' && node.entry.state === 'open' && typeof node.item.logPath === 'string'
    && ['fail', 'known failure', 'timeout', 'error'].includes(String(node.item.status));
}

/** Runs with independent pages per formal group, coverage filter or design parent. */
export class ItemsProvider implements vscode.TreeDataProvider<Node> {
  private readonly changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly pages = new Map<string, PageState>();
  private readonly gens = new Generations();
  filter: { [key: string]: string } = {};

  constructor(
    readonly viewId: string,
    private readonly views: string[],
    private readonly registry: RunRegistry,
    private readonly services: Services,
    private readonly pageSize: () => number,
  ) {}

  refresh(): void {
    this.changed.fire(undefined);
  }

  setFilter(filter: { [key: string]: string }): void {
    this.filter = filter;
    this.reset();
  }

  /** Forget every page: a new generation for each list, so late answers are discarded. */
  reset(): void {
    this.gens.clear();
    this.pages.clear();
    this.refresh();
  }

  /** A close or a reload releases only this run, including in-flight pages. */
  release(entry: RunEntry): void {
    const prefix = `${entry.key}|`;
    this.gens.clear(prefix);
    for (const key of this.pages.keys()) {
      if (key.startsWith(prefix)) {
        this.pages.delete(key);
      }
    }
  }

  private pageKey(entry: RunEntry, group: string): string {
    return `${entry.key}|${entry.connection}|${entry.runId}|${group}|${JSON.stringify(this.filter)}`;
  }

  private genKey(pageKey: string): string {
    return pageKey.split('|').slice(0, 4).join('|');
  }

  getTreeItem(node: Node): vscode.TreeItem {
    return treeItem(node, this.viewId, this.pages, (e, g) => this.pageKey(e, g));
  }

  /** Read just the requested attempt. Several result files never share one list of places. */
  private async attemptPlaces(owner: Extract<Node, { type: 'item' }>, result?: string): Promise<Node[]> {
    const { entry, runId, connection, item } = owner;
    const client = this.services.current(entry.rootKey);
    const current = () => vscode.workspace.isTrusted && this.registry.get(entry.key) === entry && entry.state === 'open'
      && entry.runId === runId && entry.connection === connection && client?.connection === connection
      && this.services.current(entry.rootKey) === client;
    if (!client || !current()) {
      return [];
    }
    const ref = { runId, itemId: item.itemId };
    const out: Node[] = [];
    try {
      if (!result) {
        const detail = await client.request<DetailResult>('results.detail', ref);
        if (!current() || detail.changed) {
          return [];
        }
        if (typeof detail.first_error === 'string' && /\bUVM_(?:FATAL|ERROR)\b/.test(detail.first_error)) {
          out.push({ type: 'field', label: t('Runner message'), value: logText(detail.first_error) });
        }
      }
      const { files } = await client.request<DetailResult>('results.detail', { ...ref, files: true });
      if (!current() || !isObject(files) || !Array.isArray(files.results)) {
        return [];
      }
      const names = files.results.filter((n): n is string => typeof n === 'string');
      if (files.partial) {
        out.push({ type: 'message', label: t('Only part of the attempt directory could be listed.'), icon: 'warning' });
      }
      if (!result && names.length > 1) {
        return [...out, ...names.map((name): Node => ({ type: 'placeResult', owner, name }))];
      }
      const name = result ?? names[0];
      const overview = name && await client.request<DetailResult>('results.detail', { ...ref, places: true, result: name });
      if (!current() || (overview && overview.changed)) {
        return [];
      }
      const wave = Array.isArray(files.waveforms) && files.waveforms.length > 0;
      return [...out, ...placeRows({ entry, runId, connection, item }, overview ? overview.errorPlaces : undefined, wave, t, name)];
    } catch {
      return current() ? [...out, { type: 'message', icon: 'warning', label: t('Cannot read the error list. Check the result and reopen the attempt.') }] : [];
    }
  }

  async getChildren(node?: Node): Promise<Node[]> {
    if (node?.type === 'placeResult') {
      return this.attemptPlaces(node.owner, node.name);
    }
    if (node?.type === 'item' && expandableAttempt(node)) {
      return this.attemptPlaces(node);
    }
    if (!node) {
      return this.registry.all()
        .filter((e) => e.opened && this.views.includes(viewOf(e.opened.kind) ?? ''))
        .map((entry) => ({ type: 'run', view: this.viewId, entry }));
    }
    if (node.type === 'run') {
      const { entry } = node;
      if (entry.state === 'disconnected') {
        return [{ type: 'message', label: t('The connection was lost. Reopen the results to read them again.'), icon: 'debug-disconnect' }];
      }
      if (entry.opened?.kind === 'formal') {
        return ['assert', 'cover'].map((group) => ({ type: 'group', view: this.viewId, entry, group }));
      }
      if (entry.opened?.kind === 'regression') {
        const parts = regressionParts(entry.opened);
        const nodes: Node[] = (parts?.map((part) => PART + str(part.name)) ?? ['build', 'test'])
          .map((group) => ({ type: 'group', view: this.viewId, entry, group }));
        if (parts && entry.opened.warnings.some((w) => w.code === 'PART_MISSING' || w.code === 'PART_UNREADABLE')) {
          nodes.unshift({ type: 'message', icon: 'warning', label: t('A part of this regression is missing or cannot be read. Check it in Runs.') });
        }
        return nodes;
      }
      if (entry.opened && ANALYSES.includes(entry.opened.kind)) {
        return this.analysisNodes(entry, entry.opened);
      }
      const withheld = coverageWarning(entry);
      const groups = coverageGroups(entry);
      let children: Node[] = [];
      if (groups.length) {
        children = [...entry.opened?.viewCounts?.instances ? ['instances'] : [], ...groups]
          .map((group) => ({ type: 'group', view: this.viewId, entry, group }));
      } else if (!withheld || entry.opened?.total) {
        children = await this.pageNodes(entry, 'all');
      }
      if (withheld) {
        const label = withheld === 'unreadable'
          ? t('Some coverage files could not be read. Check the affected files in Runs.')
          : t('Coverage counts were withheld. Check the file hashes and paths in Runs.');
        children.unshift({ type: 'message', icon: 'warning', label });
      }
      return children;
    }
    if (node.type === 'item' && node.kind === 'design' && node.item.children
        && node.entry.runId === node.runId && node.entry.connection === node.connection) {
      return this.pageNodes(node.entry, node.item.itemId);
    }
    if (node.type === 'group') {
      return this.pageNodes(node.entry, node.group);
    }
    if (node.type === 'item' && node.entry.runId === node.runId && node.entry.connection === node.connection) {
      const { entry, runId, connection, item } = node;
      if (node.kind === 'triage') {
        return this.pageNodes(entry, FAILURES + str(item.group));
      }
      if (node.kind === 'instances') {
        const counts = Object.keys(isObject(item.counts) ? item.counts : {});
        const lists = [...counts.includes('cover') ? ['coverage'] : [],
          ...counts.some((kind) => kind !== 'cover' && kind !== 'toggle') ? ['code'] : [], ...counts.includes('toggle') ? ['toggle'] : []];
        return lists.map((list) => ({ type: 'group', view: this.viewId, entry, group: instanceGroup(list, str(item.instance), str(item.file)) }));
      }
      if (node.kind === 'diff') {
        return (['earlier', 'later'] as const).map((side) => ({ type: 'attempt', view: this.viewId, entry, runId, connection, side, row: item }));
      }
    }
    return [];
  }

  /** What kirimasim-regress made of a regression, with a note when that regression is not open. */
  private async analysisNodes(entry: RunEntry, opened: NonNullable<RunEntry['opened']>): Promise<Node[]> {
    const nodes: Node[] = [];
    const match = opened.kind === 'bisect' ? undefined
      : findRegression(this.registry.open(entry.rootKey), opened.kind === 'diff' ? opened.later : opened.regression, t);
    if (match && 'reason' in match) {
      nodes.push({ type: 'message', icon: 'info', label: match.reason });
    }
    if (opened.kind !== 'diff') {
      return [...nodes, ...await this.pageNodes(entry, 'all')];
    }
    const counts = isObject(opened.counts) ? opened.counts : {};
    const changes = ['newly failing', 'fixed', 'other'].filter((change) => counts[change]);
    const [goals, reruns] = [opened.goals, opened.reruns].map((o) => isObject(o) ? o : {});
    const groups = [...changes.map((change) => CHANGE + change), ...RERUN_STATES.filter((state) => reruns[state]).map((state) => RERUNS + state),
      ...GOAL_CHANGES.filter((change) => goals[change]).map((change) => GOALS + change)];
    return [...nodes, ...(changes.length ? [] : [{ type: 'message', icon: 'info', label: t('No verdict changed') } as Node]),
      ...groups.map((group): Node => ({ type: 'group', view: this.viewId, entry, group }))];
  }

  private async pageNodes(entry: RunEntry, group: string): Promise<Node[]> {
    const { connection, runId } = entry;
    if (!runId || connection === undefined || this.registry.get(entry.key) !== entry || entry.state === 'disconnected') {
      return [];
    }
    const key = this.pageKey(entry, group);
    let state = this.pages.get(key);
    if (!state) {
      state = await this.fetch(entry, group, undefined);
      if (!state) {
        return [];
      }
    }
    const list = listOf(group);
    const kind = list === 'instances' || MEASUREMENTS.includes(list) ? list : ANALYSIS_LISTS.find(([start]) => group.startsWith(start))?.[1]
      ?? viewOf(entry.opened?.kind ?? '') ?? 'coverage';
    if (this.pages.get(this.pageKey(entry, group)) !== state) {
      return [];
    }
    const nodes: Node[] = state.items.map((item) => ({ type: 'item', view: this.viewId, entry, kind, item, runId, connection,
      ...list !== group ? { group } : {} }));
    if (state.next) {
      nodes.push({ type: 'more', view: this.viewId, entry, group, generation: state.generation });
    }
    if (state.error) {
      nodes.push({ type: 'message', label: state.error, icon: 'error' });
    } else if (!state.items.length) {
      nodes.push({ type: 'message', label: Object.keys(this.filter).length ? t('No item matches the filter.') : t('No items.'), icon: 'info' });
    }
    return nodes;
  }

  /** Read one page. Returns undefined when the answer belongs to an older selection. */
  private async fetch(entry: RunEntry, group: string, cursor: string | undefined): Promise<PageState | undefined> {
    const key = this.pageKey(entry, group);
    const gk = this.genKey(key);
    const generation = this.gens.next(gk);
    const previous = this.pages.get(key);
    const list = listOf(group);
    const filter: Record<string, string> = entry.opened?.kind === 'design'
      ? { parent: group === 'all' ? '' : group }
      : list === 'instances' ? Object.fromEntries(Object.entries(this.filter).filter(([key]) => key !== 'kind'))
      : { ...this.filter, ...(list !== group ? instanceFilter(group)
        : group.startsWith(PART) ? { part: group.slice(PART.length) }
        : group.startsWith(CHANGE) ? { change: group.slice(CHANGE.length) }
        : group.startsWith(FAILURES) ? { group: group.slice(FAILURES.length) }
        : group.startsWith(GOALS) ? { change: group.slice(GOALS.length) }
        : group.startsWith(RERUNS) ? { status: group.slice(RERUNS.length) }
        : ['assert', 'cover', 'build', 'test'].includes(group) ? { kind: group } : {}) };
    let state: PageState;
    try {
      const client = this.services.current(entry.rootKey);
      if (!client || client.connection !== entry.connection || !entry.runId || !entry.opened) {
        throw ServiceError.of('DISCONNECTED', t('The connection was lost. Reopen the results to read them again.'));
      }
      const params: { [key: string]: string | number | { [key: string]: string } } = {
        runId: entry.runId, view: list === 'instances' || MEASUREMENTS.includes(list) ? list
          : ANALYSIS_LISTS.find(([start]) => group.startsWith(start))?.[1] ?? viewOf(entry.opened.kind) as string,
        filter, limit: this.pageSize(),
      };
      if (cursor) {
        params.cursor = cursor;
      }
      const page = await client.request<ListResult>('results.list', params);
      if (page.runId !== entry.runId) {
        return undefined;
      }
      state = {
        generation,
        items: [...(cursor && previous ? previous.items : []), ...page.items],
        next: page.next, total: page.total, matched: page.matched,
      };
    } catch (error) {
      const message = error instanceof ServiceError ? `${error.code}: ${error.message}` : String(error);
      state = { generation, items: previous && cursor ? previous.items : [], next: null,
        total: previous?.total ?? 0, matched: previous?.matched ?? 0, error: message };
    }
    if (!this.gens.isCurrent(gk, generation) || this.pageKey(entry, group) !== key) {
      return undefined;
    }
    this.pages.set(key, state);
    this.refresh();
    return state;
  }

  async loadMore({ entry, group, generation }: Extract<Node, { type: 'more' }>): Promise<void> {
    const key = this.pageKey(entry, group);
    const state = this.pages.get(key);
    // fetch advances the generation before sending. An old or repeated click
    // cannot take a cursor from a newer page, filter or connection.
    if (state?.next && this.gens.isCurrent(this.genKey(key), generation)) {
      await this.fetch(entry, group, state.next);
    }
  }

  dispose(): void {
    this.changed.dispose();
  }
}

export class RunsProvider implements vscode.TreeDataProvider<Node> {
  private readonly changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;

  constructor(private readonly registry: RunRegistry) {}

  refresh(): void {
    this.changed.fire(undefined);
  }

  getTreeItem(node: Node): vscode.TreeItem {
    return treeItem(node, 'kirimasim.runs');
  }

  getChildren(node?: Node): Node[] {
    if (!node) {
      return this.registry.all().map((entry) => ({ type: 'run', view: 'kirimasim.runs', entry,
        runId: entry.runId, connection: entry.connection }));
    }
    if (node.type !== 'run') {
      return [];
    }
    const { entry } = node;
    const out: Node[] = [];
    if (entry.note) {
      out.push({ type: 'message', label: entry.note, icon: entry.state === 'disconnected' ? 'debug-disconnect' : 'warning' });
    }
    if (entry.state === 'quarantined' && entry.error) {
      const e = entry.error;
      out.push(
        { type: 'field', label: t('Workspace folder'), value: entry.rootName },
        { type: 'field', label: t('Input'), value: entry.path },
        { type: 'field', label: t('Code'), value: e.code, icon: 'error' },
        { type: 'field', label: t('File'), value: e.path ?? entry.path },
        { type: 'field', label: t('Field'), value: e.field ?? '-' },
        { type: 'field', label: t('Reason'), value: e.message },
      );
      return out;
    }
    if (entry.opened) {
      const view = { kind: entry.opened.kind, path: entry.path, rootName: entry.rootName, opened: entry.opened, attempt: entry.attempt };
      const o = entry.opened;
      if (o.kind === 'execution' && entry.state === 'open' && entry.runId && entry.connection !== undefined) {
        const ref = { entry, runId: entry.runId, connection: entry.connection };
        if (isObject(o.artifact) && typeof o.artifact.path === 'string') {
          out.push({ type: 'output', ...ref, label: t('Open {0}', base(o.artifact.path)) });
        }
        if (Array.isArray(o.waves) && o.waves.length) {
          out.push({ type: 'output', ...ref, label: t('Open Waveform') });
        }
        for (const stream of streams(o)) {
          out.push({ type: 'output', ...ref, streamId: stream.itemId, label: t('Open {0} ({1} bytes)', stream.name, stream.size) });
        }
      }
      for (const [label, value, action] of runFields(view, t)) {
        if (action === 'firstError' && o.kind === 'simulation' && isObject(o.firstErrorSource)
            && entry.state === 'open' && entry.runId && entry.connection !== undefined) {
          out.push({ type: action, label, value, entry, runId: entry.runId, connection: entry.connection });
        } else {
          out.push({ type: 'field', label, value });
        }
      }
      if (o.kind === 'simulation' && o.errorPlaces && entry.state === 'open' && entry.runId && entry.connection !== undefined) {
        out.push(...placeRows({ entry, runId: entry.runId, connection: entry.connection }, o.errorPlaces, waveformNames(entry).length > 0, t));
      }
      out.push(...noteLines(entry.opened, t).map((line): Node => ({ type: 'message', label: line.replace(/^- /, ''), icon: 'warning' })));
    }
    return out;
  }

  dispose(): void {
    this.changed.dispose();
  }
}

export class ComparisonProvider implements vscode.TreeDataProvider<Node> {
  private readonly changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  comparison: Comparison | undefined;
  staleReason: string | undefined;

  set(comparison: Comparison | undefined, staleReason?: string): void {
    this.comparison = comparison;
    this.staleReason = staleReason;
    this.changed.fire(undefined);
  }

  involves(runKey: string): boolean {
    return !!this.comparison?.members.some((m) => m.runKey === runKey);
  }

  getTreeItem(node: Node): vscode.TreeItem {
    return treeItem(node, 'kirimasim.comparison', undefined, undefined, this.comparison);
  }

  getChildren(node?: Node): Node[] {
    const c = this.comparison;
    if (!node) {
      if (!c) {
        return this.staleReason ? [{ type: 'message', label: this.staleReason, icon: 'warning' }] : [];
      }
      return [
        { type: 'section', section: 'rows' },
        { type: 'section', section: 'unverified' },
        { type: 'section', section: 'mismatches' },
      ];
    }
    if (!c) {
      return [];
    }
    switch (node.type) {
      case 'section':
        if (node.section === 'rows') {
          return c.rows.map((row): Node => ({ type: 'row', row }));
        }
        if (node.section === 'unverified') {
          return c.unverified.map((edge): Node => ({ type: 'edge', edge, mismatch: false }));
        }
        return c.mismatches.map((edge): Node => ({ type: 'edge', edge, mismatch: true }));
      case 'row':
        return [...node.row.members.map((member): Node => ({ type: 'member', member })),
          { type: 'lines', label: t('Grounds'), lines: node.row.grounds }];
      case 'edge':
        return [{ type: 'member', member: node.edge.a }, { type: 'member', member: node.edge.b },
          { type: 'lines', label: node.mismatch ? t('Differences') : t('Missing grounds'), lines: node.edge.reasons }];
      case 'lines':
        return node.lines.map((line): Node => ({ type: 'message', label: line, icon: 'dash' }));
      default:
        return [];
    }
  }

  dispose(): void {
    this.changed.dispose();
  }
}

/** The point of a comparison in words. A simulation has cover statements, and measurements of the code. */
export function describePoint(runKind: string | undefined, item: ListItem, opened?: Record<string, unknown>): ReturnType<typeof describeItem> {
  return describeItem(runKind === 'unr' || runKind === 'formal' ? runKind
    : MEASUREMENTS.includes(str(item.category)) ? str(item.category) : 'coverage', item, opened);
}

export function memberText(member: Member): string {
  const d = describePoint(member.runKind, member.detail as ListItem, member.run);
  return `${member.runLabel}: ${d.text}`;
}

function coverageWarning(entry: RunEntry): 'unreadable' | 'identity' | undefined {
  const warnings = entry.opened?.warnings;
  if (warnings?.some((w) => w.code === 'COVERAGE_UNREADABLE' && typeof w.duplicateOf !== 'string')) {
    return 'unreadable';
  }
  if (warnings?.some((w) => w.code === 'COVERAGE_HASH_MISMATCH' || w.code === 'COVERAGE_HASH_INVALID'
    || w.code === 'COVERAGE_PATH_MISMATCH')) {
    return 'identity';
  }
  return undefined;
}

function runDescription(entry: RunEntry, alerts: string[]): string {
  const o = entry.opened;
  if (entry.state === 'quarantined') {
    return t('quarantined: {0}', entry.error?.code ?? '-');
  }
  if (!o) {
    return '';
  }
  const parts: string[] = [];
  if (o.kind === 'execution') {
    parts.push(entry.rootName, str(o.operation), str(o.top ?? o.test ?? o.netlist ?? o.plan ?? o.table), processState(o.state, t, o.cancelledBeforeLaunch === true));
    if (typeof o.recordedExitCode === 'number') {
      parts.push(t('exit code {0}', o.recordedExitCode));
    }
    parts.push(...originOf(recordedOrigin(o), t));
  } else if (o.kind === 'formal') {
    parts.push(t('formal'), str(o.top), str(o.status));
    if (o.warnings.some((w) => w.code === 'PLAN_MISMATCH')) {
      parts.push(t('plan mismatch'));
    }
    if (conditionsUnclear(o)) {
      parts.push(t('conditions unclear'));
    }
  } else if (o.kind === 'regression') {
    parts.push(t('Regression'), regressionState(o, t));
    if (isObject(o.replay) && typeof o.replay.source === 'string') {
      parts.push(t('repeats {0}', logText(base(o.replay.source))));
    } else if (typeof o.planFile === 'string' && REGRESSION_RUN.test(str(o.directory))) {
      // The names of these regressions differ only in the number of the run.
      const s = isObject(o.selection) ? o.selection : {};
      const [tests, tags] = [s.tests, s.tags].map((names) => Array.isArray(names) ? names.map((name) => logText(str(name))) : []);
      parts.push(logText(base(o.planFile)), ...(tests.length > 3 ? [t('{0} tests', tests.length)] : tests), ...tags);
    } else if (Array.isArray(o.parts) && REGRESSION_RUN.test(str(o.directory))) {
      // dv.py gives evidence and formal a part of their own, each with the tag of its name.
      parts.push(...new Set(o.parts.flatMap((part) => isObject(part) && isObject(part.selection) && Array.isArray(part.selection.tags)
        ? part.selection.tags.map((tag) => logText(str(tag))) : [])));
    }
  } else if (ANALYSES.includes(o.kind)) {
    // The counts of a triage already say what they count.
    parts.push(...(o.kind === 'triage' ? [] : [analysisKind(o.kind, t)]), analysisState(o, t));
  } else if (o.kind === 'design') {
    parts.push(t('Static design'), t('{0} instances', o.total));
  } else if (o.kind === 'simulation') {
    const end = o.end as { reason?: string; time?: { text?: string } } | null;
    parts.push(t('simulation'), end ? `${str(end.reason)} ${str(end.time?.text)}` : str(o.stage));
    if (entry.attempt) {
      parts.push(t('judged {0} in the regression', entry.attempt.status));
    }
    parts.push(...alerts);
  } else if (o.kind === 'unr') {
    parts.push(o.mode === 'analyze' ? t('UNR analysis') : t('UNR scan'), t('exit code {0}', str(o.exitCode)));
  } else if (o.kind === 'coverage') {
    parts.push(t('coverage file'));
  } else {
    parts.push(str(o.kind));
  }
  if (o.inputMismatch) {
    parts.push(t('Input mismatch'));
  }
  if (o.designChanged) {
    parts.push(t('Design output unverified'));
  }
  if (exitDisagrees(o.kind, o)) {
    parts.push(t('Exit code mismatch'));
  }
  const warning = coverageWarning(entry);
  if (warning) {
    parts.push(warning === 'unreadable' ? t('Unreadable coverage file') : t('Coverage counts withheld'));
  }
  if (o.coveragePartial) {
    parts.push(t('Partial measurements'));
  }
  if (entry.state === 'changed') {
    parts.push(t('changed'));
  } else if (entry.state === 'disconnected') {
    parts.push(t('disconnected'));
  }
  return parts.join(' · ');
}

function treeItem(node: Node, viewId: string, pages?: Map<string, PageState>, pageKey?: (e: RunEntry, g: string) => string,
  comparison?: Comparison): vscode.TreeItem {
  switch (node.type) {
    case 'run': {
      const { entry } = node;
      const runs = viewId === 'kirimasim.runs';
      const item = new vscode.TreeItem(runLabel(entry), runs ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.Expanded);
      item.id = `${viewId}/${entry.key}/${entry.runId ?? ''}`;
      const alerts = entry.opened?.kind === 'simulation' ? simulationAlerts(entry.opened, t) : [];
      item.description = runDescription(entry, alerts);
      const counts = !runs && pages && pageKey ? runCounts(entry, (group) => pages.get(pageKey(entry, group))) : undefined;
      if (counts) {
        item.description += ` · ${counts}`;
      }
      item.tooltip = `${entry.rootName}: ${entry.path}\n${item.description}`;
      item.contextValue = `run.${entry.state}`;
      if (runs && waveformNames(entry).length) {
        item.contextValue = 'run.waveform';
      }
      item.iconPath = entry.state === 'quarantined' ? themed('error', FAIL)
        : entry.state === 'changed' || alerts.length || (entry.attempt && entry.attempt.status !== 'pass') || coverageWarning(entry) || entry.opened?.inputMismatch || entry.opened?.outputConflict
          || entry.opened?.inputsChanged || entry.opened?.designChanged || entry.opened?.coveragePartial
          || (entry.opened?.kind === 'regression' && regressionAlert(entry.opened)) || (entry.opened && analysisAlert(entry.opened))
          || (entry.opened && exitDisagrees(entry.opened.kind, entry.opened))
          || (entry.opened?.kind === 'formal' && conditionsUnclear(entry.opened))
          || entry.opened?.warnings.some((w) => w.code === 'PLAN_MISMATCH') ? themed('warning', WARN)
          : entry.state === 'disconnected' ? themed('debug-disconnect', WARN)
            : themed(entry.opened?.kind === 'formal' ? 'symbol-event' : entry.opened?.kind === 'unr' ? 'checklist' : 'pulse');
      item.accessibilityInformation = { label: `${item.label}, ${item.description}` };
      return item;
    }
    case 'output': {
      const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None);
      item.iconPath = themed(node.streamId ? 'output' : 'file-code');
      item.command = { command: 'kirimasim.openRunOutput', title: node.label, arguments: [node] };
      item.accessibilityInformation = { label: node.label };
      return item;
    }
    case 'placeResult': {
      const item = new vscode.TreeItem(logText(node.name), vscode.TreeItemCollapsibleState.Collapsed);
      item.iconPath = themed('file-code');
      return item;
    }
    case 'place': {
      const item = new vscode.TreeItem(node.label);
      item.description = node.description;
      item.tooltip = [node.label, node.description].join('\n');
      item.iconPath = themed('error', WARN);
      item.contextValue = ['place', ...(node.source ? ['source'] : []), ...(node.waveform ? ['waveform'] : [])].join('.');
      item.command = { command: 'kirimasim.showDetails', title: t('Show Details'), arguments: [node] };
      item.accessibilityInformation = { label: [node.label, node.description].join(' · ') };
      return item;
    }
    case 'firstError':
    case 'field': {
      const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None);
      item.description = node.value;
      item.tooltip = `${node.label}: ${node.value}`;
      if (node.type === 'firstError') {
        item.contextValue = 'firstError';
        item.iconPath = themed('go-to-file');
        item.command = { command: 'kirimasim.goToSource', title: node.label, arguments: [node] };
      } else if (node.icon) {
        item.iconPath = themed(node.icon);
      }
      item.accessibilityInformation = { label: `${node.label}: ${node.value}` };
      return item;
    }
    case 'group': {
      const labels: Record<string, string> = {
        bins: t('Functional bins'), code: t('Code coverage'), toggle: t('Toggle coverage'), coverage: t('Cover statements'),
        assert: t('Asserts'), cover: t('Covers'), build: t('Builds'), test: t('Tests'), instances: t('Instances'),
      };
      const list = listOf(node.group);
      const label = node.group.startsWith(PART) ? node.group.slice(PART.length)
        : node.group.startsWith(CHANGE) ? changeLabel(node.group.slice(CHANGE.length), t)
        : node.group.startsWith(GOALS) ? goalChangeLabel(node.group.slice(GOALS.length), t)
        : node.group.startsWith(RERUNS) ? rerunLabel(node.group.slice(RERUNS.length), t) : labels[list];
      // The lists of an instance, the instances and the rows without news load when they are opened.
      const item = new vscode.TreeItem(label, list !== node.group || list === 'instances' || [`${GOALS}unchanged`, `${RERUNS}agrees`].includes(node.group)
        ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.Expanded);
      item.id = `${viewId}/${node.entry.key}/${node.entry.runId}/${node.group}`;
      const state = pages && pageKey ? pages.get(pageKey(node.entry, node.group)) : undefined;
      if (state && !state.error) {
        item.description = list !== node.group ? t('{0} shown of {1} matching', state.items.length, state.matched)
          : list === 'instances' || coverageGroups(node.entry).includes(node.group)
          ? t('{0} shown of {1} matching, {2} in this group', state.items.length, state.matched, state.total)
          : t('{0} shown of {1} matching, {2} in the run', state.items.length, state.matched, state.total);
        item.accessibilityInformation = { label: `${label}, ${item.description}` };
      }
      return item;
    }
    case 'item': {
      const d = describeItem(node.kind, node.item, node.entry.opened);
      const design = node.kind === 'design' && node.item.children;
      const expandable = design || expandableAttempt(node) || node.kind === 'triage' || node.kind === 'diff' || node.kind === 'instances';
      if (design && pages && pageKey && node.runId === node.entry.runId && node.connection === node.entry.connection) {
        const children = pages.get(pageKey(node.entry, node.item.itemId));
        const counts = t('Direct children loaded {0} / {1}', children?.items.length ?? 0, str(node.item.children));
        d.description = counts + ' · ' + d.description;
        d.text += ' · ' + counts;
      }
      const item = new vscode.TreeItem(d.label, expandable ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
      item.id = `${viewId}/${node.entry.key}/${node.connection}/${node.runId}/${node.item.itemId}${node.group ? `/${node.group}` : ''}`;
      item.description = d.description;
      item.iconPath = d.icon;
      item.tooltip = [d.text, ...issuesText(node.item)].join('\n');
      item.contextValue = node.kind === 'design' && node.item.schematic && node.entry.state === 'open' ? 'item.schematic' : `item.${node.kind}`;
      if (node.kind === 'instances') {
        item.contextValue = 'instance';   // Not an item with a position in the source.
      }
      if (node.kind === 'regression') {
        const { hasLog, position, repeatable, waveforms, rerun } = node.item;
        const open = node.entry.state === 'open';
        item.contextValue = ['item', hasLog ? 'regressionLog' : 'regression', ...(open && position ? ['source'] : []),
          ...(open && repeatable ? ['repeatable'] : []), ...(open && hasLog && (waveforms || rerun) ? ['waveform'] : [])].join('.');
      }
      if (node.entry.state === 'open' && ((node.kind === 'formal' && typeof node.item.vcd === 'string')
          || (node.kind === 'unr' && Array.isArray(node.item.replays)))) {
        item.contextValue = 'item.waveform';
      }
      item.accessibilityInformation = { label: d.text };
      item.command = { command: 'kirimasim.showDetails', title: t('Show Details'), arguments: [node] };
      return item;
    }
    case 'attempt': {
      const verdict = node.row[node.side];
      const label = `${node.side === 'earlier' ? t('Earlier') : t('Later')}: ${verdict === null ? t('missing') : str(verdict)}`;
      const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.None);
      item.id = `${viewId}/${node.entry.key}/${node.connection}/${node.runId}/${node.row.itemId}/${node.side}`;
      if (verdict !== null) {
        item.iconPath = themed('go-to-file');
        item.command = { command: 'kirimasim.showDetails', title: t('Show Details'), arguments: [node] };
      }
      item.accessibilityInformation = { label };
      return item;
    }
    case 'more': {
      const state = pages && pageKey ? pages.get(pageKey(node.entry, node.group)) : undefined;
      if (!state?.next || state.generation !== node.generation) {
        return new vscode.TreeItem(t('Load more'));
      }
      const item = new vscode.TreeItem(t('Load more ({0} of {1} shown)', state.items.length, state.matched));
      item.iconPath = themed('ellipsis');
      item.command = { command: 'kirimasim.loadMore', title: t('Load more'), arguments: [node] };
      return item;
    }
    case 'message': {
      const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None);
      item.iconPath = themed(node.icon);
      item.tooltip = node.label;
      return item;
    }
    case 'section': {
      const counts = {
        rows: [t('Same row: the grounds are complete'), comparison?.rows.length ?? 0],
        unverified: [t('Provenance unverified: counts are not merged'), comparison?.unverified.length ?? 0],
        mismatches: [t('Mismatch: the mapping is refused'), comparison?.mismatches.length ?? 0],
        stale: [t('Cleared'), 0],
      } as const;
      const [label, count] = counts[node.section];
      const item = new vscode.TreeItem(label, count ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None);
      item.description = String(count);
      item.iconPath = themed(node.section === 'rows' ? 'link' : node.section === 'mismatches' ? 'error' : 'question',
        node.section === 'rows' ? PASS : node.section === 'mismatches' ? FAIL : WARN);
      return item;
    }
    case 'row': {
      const first = node.row.members[0];
      const item = new vscode.TreeItem(pointName(first.detail, t), vscode.TreeItemCollapsibleState.Expanded);
      item.description = t('{0} results', node.row.members.length);
      item.iconPath = themed('link', PASS);
      return item;
    }
    case 'edge': {
      const label = `${node.edge.a.runLabel} ↔ ${node.edge.b.runLabel}`;
      const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.Collapsed);
      item.description = `${pointName(node.edge.a.detail, t)} ↔ ${pointName(node.edge.b.detail, t)}`;
      item.iconPath = node.mismatch ? themed('error', FAIL) : themed('question', WARN);
      item.tooltip = node.edge.reasons.join('\n');
      return item;
    }
    case 'member': {
      const text = memberText(node.member);
      const item = new vscode.TreeItem(text, vscode.TreeItemCollapsibleState.None);
      item.tooltip = text;
      item.iconPath = themed('circle-small');
      return item;
    }
    case 'lines': {
      const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.Expanded);
      item.iconPath = themed('list-unordered');
      return item;
    }
  }
}
