// Commands for saved results, static designs and confirmed CLI runs.

import * as path from 'node:path';
import * as vscode from 'vscode';
import { ANALYSES, attemptFilter, findRegression } from './analyses';
import { attemptLabel } from './attempts';
import { compare, Member } from './compare';
import { coveragePosition, partOf, pointName, sourceIssue } from './format';
import { DetailsProvider, DETAIL_SCHEME, detailUri } from './details';
import { LintReports } from './lint';
import { LineMark } from './marks';
import { CLIENT_CODES, DetailResult, ErrorBody, isObject, Json, ListItem, ListResult, logCode, OpenResult, ServiceError } from './protocol';
import { CheckResult, FileReports } from './reports';
import { RunEntry, RunRegistry, sourcesOf, viewOf } from './runs';
import { folderPath, matchEditor, rootKey, sameFile, Services } from './services';
import { boundedInteger } from './settings';
import { SchematicView } from './schematic';
import type { Preview } from './execution';
import { sameFiles, Shown, SpiceView } from './spice';
import { recordedOrigin } from './spiceControl';
import { recordedMeasures } from './spiceMeasures';
import { SpiceValues } from './spiceValues';
import { Result, WaveView } from './spiceWaves';
import { str } from './tables';
import { ComparisonProvider, describeItem, describePoint, ItemsProvider, Node, RunsProvider, runLabel } from './views';
import { noLinks } from './text';
import { Jobs } from './jobs';
import { Projects } from './projects';
import { openWaveform } from './waveform';
import { linkedOrigin, logText, matchesOrigin, streams } from './records';

const t = vscode.l10n.t;

/** Every notification goes through these, as its text may quote result files. */
const inform = (message: string, ...items: string[]) => vscode.window.showInformationMessage(noLinks(message), ...items);
const warn = (message: string, ...items: string[]) => vscode.window.showWarningMessage(noLinks(message), ...items);

/** A point to compare; `runId` and `connection` are those it was listed under, when known. */
export interface CompareKey {
  runKey: string;
  itemId: string;
  runId?: string;
  connection?: number;
}

type ComparisonChoice = vscode.QuickPickItem & { key?: CompareKey };

interface OpenOptions {
  cwd?: string;
  uri?: vscode.Uri;
  plan?: string;
  replace?: RunEntry;
  from?: Extract<Node, { type: 'output' }>;
  completion?: { sha256: string; exitCode: number | null; attemptsSha256?: string };
  attempt?: RunEntry['attempt'];
}

/** What the commands need; exported for the integration tests. */
export interface Api {
  registry: RunRegistry;
  reports: FileReports;
  runs: RunsProvider;
  lint: LintReports;
  services: Services;
  comparison: ComparisonProvider;
  formal: ItemsProvider;
  coverage: ItemsProvider;
  design: ItemsProvider;
  regression: ItemsProvider;
  schematic: SchematicView;
  spice: SpiceView;
  waves: WaveView;
  /** What the views do for a run of kirimaspice. */
  spiceRuns: Pick<Jobs, 'startSpice' | 'showSpice' | 'followSpice' | 'leaveSpice'>;
  open(uri: vscode.Uri, cwd?: string, plan?: vscode.Uri): Promise<RunEntry | undefined>;
  openCompleted(uri: vscode.Uri, sha256: string, exitCode: number | null, owner: vscode.WorkspaceFolder,
    attemptsSha256?: string): Promise<RunEntry | undefined>;
  comparisonChoices(root: string): Promise<ComparisonChoice[]>;
  marks(uri: vscode.Uri): LineMark[] | undefined;
  compareKeys(keys: CompareKey[]): Promise<void>;
  rerunAttempt(node: Node | undefined, runner?: Jobs): Promise<void>;
}

function relative(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
}

/** Execution records are relative to the folder that owns runs/<id>, even if runs is a nested root. */
function resultFolder(uri: vscode.Uri): vscode.WorkspaceFolder | undefined {
  const record = /\/runs\/[0-9a-f]{32}(?:\/(?:request|completion)\.json)?\/?$/.exec(uri.path);
  if (record) {
    const owner = uri.with({ path: uri.path.slice(0, record.index) || '/' });
    const folder = vscode.workspace.workspaceFolders?.find((f) => rootKey(f) === owner.toString());
    if (folder) {
      return folder;
    }
  }
  return vscode.workspace.getWorkspaceFolder(uri);
}

function errorBody(error: unknown): ErrorBody {
  if (error instanceof ServiceError) {
    return error.body;
  }
  return { code: 'INTERNAL_ERROR', message: String(error), retryable: false };
}

export function activate(context: vscode.ExtensionContext): Api {
  const log = vscode.window.createOutputChannel('Kirimasim', { log: true });
  const registry = new RunRegistry();
  const comparison = new ComparisonProvider();
  const watchers = new Map<string, vscode.Disposable[]>();

  const services = new Services(context.asAbsolutePath(path.join('service', 'main.py')), log, (key, connection, reason) => {
    if (!services.current(key)) {
      lint.release(key);
    }
    const note = reason.body.field === 'kirimasim.maxFileMegabytes' ? reason.message
      : t('Connection lost ({0}). Reopen to read again; nothing is rerun.', reason.code);
    for (const entry of registry.forConnection(key, connection)) {
      if (entry.state !== 'quarantined') {
        releasePages(entry);
        registry.update(entry, { state: 'disconnected', note });
      }
    }
    for (const entry of registry.forConnection(key, connection)) {
      details.refreshRun(entry.key);
    }
    if (comparison.comparison?.members.some((m) => registry.get(m.runKey)?.connection === connection)) {
      comparison.set(undefined, t('The comparison was cleared because the connection to the reader service was lost.'));
    }
  });
  const pageSize = () => boundedInteger(vscode.workspace.getConfiguration('kirimasim').get<number>('pageSize'), 100, 1, 500);
  const runs = new RunsProvider(registry);
  const lint = new LintReports(services);
  const formal = new ItemsProvider('kirimasim.formal', ['formal'], registry, services, pageSize);
  const coverage = new ItemsProvider('kirimasim.coverage', ['coverage', 'unr'], registry, services, pageSize);
  const design = new ItemsProvider('kirimasim.design', ['design'], registry, services, pageSize);
  const regression = new ItemsProvider('kirimasim.regression', ['regression', ...ANALYSES], registry, services, pageSize);
  const providers = [formal, coverage, design, regression];
  const details = new DetailsProvider(registry, services, invalidate);
  const schematic = new SchematicView(context.extensionUri, registry, services, details, invalidate);
  const spice = new SpiceView(context.extensionUri, services, context.workspaceState);
  const waves = new WaveView(context.extensionUri, services);
  context.subscriptions.push(spice, waves, lint);

  function releasePages(entry: RunEntry): void {
    providers.forEach((provider) => provider.release(entry));
  }

  registry.onChange(() => {
    runs.refresh();
    providers.forEach((provider) => provider.refresh());
  });

  const formalView = vscode.window.createTreeView('kirimasim.formal', { treeDataProvider: formal, showCollapseAll: true });
  const coverageView = vscode.window.createTreeView('kirimasim.coverage', { treeDataProvider: coverage, showCollapseAll: true });
  const designView = vscode.window.createTreeView('kirimasim.design', { treeDataProvider: design, showCollapseAll: true });
  const regressionView = vscode.window.createTreeView(regression.viewId, { treeDataProvider: regression, showCollapseAll: true });
  const comparisonView = vscode.window.createTreeView('kirimasim.comparison', { treeDataProvider: comparison });
  context.subscriptions.push(
    log, services, runs, ...providers, comparison, schematic, details, formalView, coverageView, designView, regressionView, comparisonView,
    vscode.window.registerTreeDataProvider('kirimasim.runs', runs),
    vscode.workspace.registerTextDocumentContentProvider(DETAIL_SCHEME, details),
  );

  function folderOf(entry: RunEntry): vscode.WorkspaceFolder | undefined {
    return vscode.workspace.workspaceFolders?.find((f) => rootKey(f) === entry.rootKey);
  }

  /** ENV-03: every entry point checks trust itself, as menus can be bypassed. */
  function trusted(uri?: vscode.Uri): boolean {
    if (vscode.workspace.isTrusted) {
      return true;
    }
    const actions = uri ? [t('Open as Text'), t('Manage Workspace Trust')] : [t('Manage Workspace Trust')];
    void warn(
      t('Kirimasim reads results only in a trusted workspace. In Restricted Mode no service or tool is started; files can still be opened as text.'),
      ...actions,
    ).then((choice) => {
      if (choice === t('Open as Text') && uri) {
        void vscode.window.showTextDocument(uri, { preview: true });
      } else if (choice === t('Manage Workspace Trust')) {
        void vscode.commands.executeCommand('workbench.trust.manage');
      }
    });
    return false;
  }

  function invalidate(entry: RunEntry, reason: string): void {
    if (entry.state === 'open') {
      registry.update(entry, { state: 'changed', note: reason });
    }
    if (comparison.involves(entry.key)) {
      comparison.set(undefined, t('The comparison was cleared: {0}', reason));
    }
    details.refreshRun(entry.key);
  }

  const reports = new FileReports(async (entry, paths) => {
    const client = services.current(entry.rootKey);
    if (!client || client.connection !== entry.connection) {
      throw ServiceError.of('STALE_REFERENCE', t('{0} is not open.', entry.path));
    }
    return client.request<CheckResult>('results.check', { runId: entry.runId as string, paths });
  }, (entry, note) => {
    if (registry.get(entry.key) === entry) {
      invalidate(entry, note);
    }
  }, (file) => t('{0} no longer matches the opened result. Use Reopen Results to read it again.', file));

  function watch(entry: RunEntry, folder: vscode.WorkspaceFolder): void {
    unwatch(entry);
    const list: vscode.Disposable[] = [];
    for (const rel of sourcesOf(entry)) {
      // A pattern is a glob, so a name with glob characters is watched through its directory.
      const target = vscode.Uri.joinPath(folder.uri, rel);
      const base = path.posix.basename(rel);
      const literal = !/[[\]{}*?!]/.test(base);
      const dir = vscode.Uri.joinPath(folder.uri, path.posix.dirname(rel));
      const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(dir, literal ? base : '*'));
      const mine = (uri: vscode.Uri) => literal || sameFile(uri, target);
      // Events can arrive late. Their delivery time cannot date a change, so each one is checked.
      const report = (uri: vscode.Uri, note: string) => mine(uri) && void reports.add(entry, rel, note);
      list.push(watcher,
        watcher.onDidChange((uri) => report(uri,
          t('VS Code reported a change to {0}. Use Reopen Results to check it.', rel))),
        watcher.onDidDelete((uri) => report(uri,
          t('VS Code reported that {0} was deleted. Use Reopen Results to check it.', rel))),
        watcher.onDidCreate((uri) => report(uri,
          t('VS Code reported that {0} was created. Use Reopen Results to check it.', rel))));
    }
    watchers.set(entry.key, list);
  }

  function unwatch(entry: RunEntry): void {
    for (const d of watchers.get(entry.key) ?? []) {
      d.dispose();
    }
    watchers.delete(entry.key);
  }

  /** Tell the user why; never wait for the answer, so the command itself ends. */
  function reportError(entryPath: string, uri: vscode.Uri | undefined, error: unknown): void {
    const body = errorBody(error);
    const where = body.field ? ` (${body.field})` : '';
    const message = t('{0} was not opened: {1}{2}', body.path ?? entryPath, body.message, where);
    const actions = uri ? [t('Open as Text'), t('Show Log')] : [t('Show Log')];
    void warn(message, ...actions).then((choice) => {
      if (choice === t('Open as Text') && uri) {
        void vscode.window.showTextDocument(uri, { preview: true });
      } else if (choice === t('Show Log')) {
        log.show(true);
      }
    });
  }

  async function openRun(folder: vscode.WorkspaceFolder, rel: string, options: OpenOptions): Promise<RunEntry | undefined> {
    const { cwd, uri, replace, plan = replace?.plan, from, completion, attempt } = options;
    const key = rootKey(folder);
    const previous = replace?.opened;
    const origin = completion ?? replace?.origin;
    let client;
    try {
      client = await services.get(folder);
    } catch (error) {
      reportError(rel, uri, error);
      return undefined;
    }
    let opened: OpenResult;
    try {
      const params: Record<string, Json> = { path: rel };
      if (origin) {
        params.expectedSha256 = origin.sha256;
        if ('recordHashes' in origin) {
          params.expectedRecordHashes = origin.recordHashes;
        }
      }
      if (from) {
        if (client.connection !== from.connection || !validOutput(from)) {
          return undefined;
        }
        params.fromExecution = from.runId;
      }
      if (cwd) {
        params.cwd = cwd;
      }
      if (plan !== undefined) {
        params.plan = plan;
      }
      opened = await client.request<OpenResult>('results.open', params);
    } catch (error) {
      const body = errorBody(error);
      if (!vscode.workspace.workspaceFolders?.some((f) => rootKey(f) === key)
          || (replace && (registry.get(replace.key) !== replace || replace.opened !== previous))) {
        return undefined;
      }
      const serviceFailure = ([CLIENT_CODES.unavailable, CLIENT_CODES.disconnected, CLIENT_CODES.timeout] as string[]).includes(body.code);
      if (completion && (body.code === 'STALE_REFERENCE' || body.code === 'REFUSED')) {
        void warn(t('The result at {0} changed before opening. Check the run record.', rel));
        return;
      }
      if (from) {
        if (validOutput(from)) {
          const opened = from.entry.opened;
          if (opened && body.code === 'STALE_REFERENCE' && (body.field === 'inputs' || body.field === 'args')) {
            // The result disagrees with the request. Keep the independently checked logs available.
            registry.update(from.entry, { opened: { ...opened, artifact: undefined, inputMismatch: true } });
          } else if (!serviceFailure) {
            invalidate(from.entry, t('The recorded result could not be verified. Reopen the run to check again.'));
          }
          reportError(rel, undefined, error);
        }
        return undefined;
      }
      if (replace) {
        const note = t('Reopening failed: {0}: {1}', body.code, body.message);
        // The reader can reject the original inputs before a watcher reports a change.
        // A different working directory or a failed connection cannot establish that.
        const inputError = ['INVALID_INPUT', 'INCOMPLETE', 'INTEGRITY_ERROR', 'REFUSED', 'STALE_REFERENCE',
          'UNSUPPORTED_SCHEMA'].includes(body.code) || (body.code === CLIENT_CODES.limitExceeded && !!body.path);
        if (replace.state === 'open' && replace.cwd === cwd && inputError) {
          invalidate(replace, note);
        } else {
          registry.update(replace, {
            note, error: replace.state === 'quarantined' && !serviceFailure ? body : replace.error,
          });
        }
      } else if (!serviceFailure) {
        // Only a file found faulty is quarantined; a lost or slow service says nothing about it.
        registry.add({ key: registry.newKey(), rootKey: key, rootName: folder.name, path: rel, cwd, plan,
          state: 'quarantined', origin, error: body, attempt });
      }
      reportError(rel, uri, error);
      return undefined;
    }
    if (services.current(key) !== client || !vscode.workspace.workspaceFolders?.some((f) => rootKey(f) === key)) {
      // The folder was removed or its service replaced while reading (ENV-08): show nothing of it.
      return undefined;
    }
    const expected = from ? linkedOrigin(from.entry.opened, opened) : origin;
    const mismatch = expected ? !matchesOrigin(expected, rel, opened) : !!from;
    if (mismatch || (replace && (registry.get(replace.key) !== replace || replace.opened !== previous)) || (from && !validOutput(from))) {
      // Never register a discarded response, even temporarily.
      await client.request('results.close', { runId: opened.runId }).catch(() => undefined);
      if (mismatch) {
        void warn(t('The result at {0} changed before opening. Check the run record.', rel));
      }
      return undefined;
    }
    if (origin && 'exitCode' in origin) {
      opened.observedExitCode = origin.exitCode;
    }
    let entry: RunEntry;
    if (replace) {
      const old = replace.runId;
      if (old && replace.connection === client.connection) {
        // Do not yield between checking the entry and replacing it.
        void client.request('results.close', { runId: old }).catch(() => undefined);
      }
      entry = replace;
      releasePages(entry);
      registry.update(entry, { state: 'open', note: undefined, runId: opened.runId, connection: client.connection, opened, cwd, error: undefined });
      if (comparison.involves(entry.key)) {
        comparison.set(undefined, t('The comparison was cleared because {0} was reopened.', rel));
      }
      details.refreshRun(entry.key);
    } else {
      entry = registry.add({
        key: registry.newKey(), rootKey: key, rootName: folder.name, path: rel, cwd, plan, state: 'open',
        connection: client.connection, runId: opened.runId, opened, origin: expected, attempt,
      });
    }
    watch(entry, folder);
    log.info(`opened ${opened.kind} run ${opened.runId} (${opened.total} items)`);
    const view = opened.kind === 'execution' || (opened.kind === 'simulation' && opened.firstError) ? 'kirimasim.runs'
      : opened.kind === 'regression' || ANALYSES.includes(opened.kind) ? regression.viewId : opened.kind === 'design' ? design.viewId
      : opened.kind === 'formal' ? formal.viewId : coverage.viewId;
    void vscode.commands.executeCommand(`${view}.focus`);
    if (!cwd && opened.warnings.some((w) => w.code === 'BASE_UNKNOWN')) {
      void askWorkingDirectory(folder, entry);
    }
    return entry;
  }

  /**
   * The run is already shown without its coverage; the question does not hold the command.
   * An answer reopens the same entry with the chosen directory, if the run is still the same.
   */
  async function askWorkingDirectory(folder: vscode.WorkspaceFolder, entry: RunEntry): Promise<void> {
    const opened = entry.opened;
    const choose = t('Choose the Working Directory…');
    const choice = await inform(
      t('The working directory of {0} cannot be recovered from its --result argument, so its coverage was not read. Choose the directory the run was started in?', entry.path),
      choose, t('Keep without Coverage'));
    if (choice !== choose) {
      return;
    }
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: false, canSelectFolders: true, canSelectMany: false, defaultUri: folder.uri,
      openLabel: t('Use as Working Directory'),
    });
    const dir = picked?.[0];
    if (!dir) {
      return;
    }
    const root = folderPath(folder);
    if (!root || vscode.workspace.getWorkspaceFolder(dir)?.uri.toString() !== folder.uri.toString()) {
      void warn(t('The working directory must be inside the same workspace folder.'));
      return;
    }
    if (registry.get(entry.key) !== entry || entry.opened !== opened || entry.state !== 'open' || !trusted()) {
      return;
    }
    await openRun(folder, entry.path, { cwd: relative(root, dir.fsPath) || '.', replace: entry });
  }

  async function open(uri: vscode.Uri, cwd?: string, plan?: vscode.Uri): Promise<RunEntry | undefined> {
    if (!trusted(uri)) {
      return undefined;
    }
    const folder = resultFolder(uri);
    const root = folder ? folderPath(folder) : undefined;
    if (!folder || !root) {
      void warn(
        t('{0} is not inside a workspace folder of files on this host. Only results inside an open folder are read.', uri.fsPath || uri.toString()));
      return undefined;
    }
    if (plan && vscode.workspace.getWorkspaceFolder(plan)?.uri.toString() !== rootKey(folder)) {
      void warn(t('Select a report and a plan in the same workspace folder.'));
      return undefined;
    }
    return openRun(folder, relative(root, uri.fsPath) || '.', { cwd, uri, plan: plan && relative(root, plan.fsPath) });
  }

  async function itemsOf(entry: RunEntry, view = viewOf(entry.opened?.kind ?? ''), filter: { [k: string]: Json } = {}): Promise<ListResult['items']> {
    const client = services.current(entry.rootKey);
    const opened = entry.opened;
    if (!client || client.connection !== entry.connection || !entry.runId || !entry.opened) {
      return [];
    }
    const out: ListResult['items'] = [];
    let cursor: string | null = null;
    do {
      const params: { [k: string]: Json } = { runId: entry.runId, view: view as string, filter, limit: 500 };
      if (cursor) {
        params.cursor = cursor;
      }
      const page: ListResult = await client.request<ListResult>('results.list', params);
      if (registry.get(entry.key) !== entry || entry.opened !== opened || entry.state !== 'open'
        || entry.connection !== client.connection || page.runId !== entry.runId) {
        return [];
      }
      out.push(...page.items);
      cursor = page.next;
    } while (cursor && out.length < 5000);
    if (cursor) {
      void warn(t('Only the first {0} items of {1} are available in the comparison picker.', out.length, entry.path));
    }
    return out;
  }

  function comparable(entry: RunEntry): boolean {
    return entry.state === 'open' && !!entry.opened && ['formal', 'simulation', 'coverage', 'unr'].includes(entry.opened.kind)
      && (entry.opened.viewCounts?.coverage !== 0 || !!entry.opened.viewCounts.code || !!entry.opened.viewCounts.toggle);
  }

  /** The points of the open results of a root, under one heading for each result. */
  async function comparisonChoices(root: string): Promise<ComparisonChoice[]> {
    const choices: ComparisonChoice[] = [];
    const failed = (error: unknown): ListResult['items'] => {
      void warn(errorBody(error).message);
      return [];
    };
    // A simulation measures many places of the code. Offer those of the instances and kinds that an open UNR plan names.
    const wanted = new Map<string, { [k: string]: Json }>();
    const entries = registry.open(root).filter(comparable);
    for (const entry of entries.filter((e) => e.opened?.kind === 'unr')) {
      for (const { kind, instance } of await itemsOf(entry).catch(failed)) {
        if (typeof kind === 'string' && typeof instance === 'string') {
          wanted.set(`${kind} ${instance}`, { kind, instance });
        }
      }
    }
    for (const entry of entries) {
      const opened = entry.opened;
      const items = opened?.viewCounts?.coverage === 0 ? [] : await itemsOf(entry).catch(failed);
      for (const filter of wanted.values()) {
        const view = filter.kind === 'toggle' ? 'toggle' : 'code';
        if (opened?.viewCounts?.[view]) {
          items.push(...await itemsOf(entry, view, filter).catch(failed));
        }
      }
      if (!items.length || entry.opened !== opened) {
        continue;
      }
      choices.push({ label: `${logText(entry.path)} (${entry.opened?.kind}, ${entry.runId})`, kind: vscode.QuickPickItemKind.Separator });
      for (const item of items) {
        const d = describePoint(entry.opened?.kind, item, entry.opened);
        choices.push({ label: d.label, description: d.description,
          key: { runKey: entry.key, itemId: item.itemId, runId: entry.runId, connection: entry.connection } });
      }
    }
    return choices;
  }

  async function compareKeys(keys: CompareKey[]): Promise<void> {
    const members: Member[] = [];
    const labels = new Map<string, number>();
    const seen: Array<{ entry: RunEntry; runId: string | undefined; connection: number | undefined }> = [];
    const usable = (entry: RunEntry | undefined, key: CompareKey): entry is RunEntry => !!entry?.opened && comparable(entry)
      && (key.runId === undefined || key.runId === entry.runId)
      && (key.connection === undefined || key.connection === entry.connection);
    for (const key of keys) {
      const entry = registry.get(key.runKey);
      const client = entry && services.current(entry.rootKey);
      if (!usable(entry, key) || !client || client.connection !== entry.connection) {
        throw ServiceError.of('STALE_REFERENCE', t('{0} is not open.', entry?.path ?? key.runKey));
      }
      if (seen.length && seen[0].entry.rootKey !== entry.rootKey) {
        throw ServiceError.of('INVALID_INPUT', t('Open at least two results in the same workspace folder to compare them.'));
      }
      seen.push({ entry, runId: entry.runId, connection: entry.connection });
      const detail = await client.request<DetailResult>('results.detail', { runId: entry.runId as string, itemId: key.itemId });
      if (detail.changed) {
        if (registry.get(key.runKey) === entry && entry.connection === client.connection && entry.runId === detail.runId) {
          invalidate(entry, detail.changed.reason);
        }
        throw ServiceError.of('STALE_REFERENCE', t('{0} changed after it was opened; reopen it first.', entry.path));
      }
      if (detail.category === 'bins') {
        throw ServiceError.of('INVALID_INPUT', t('Functional bins cannot be compared with verification results.'));
      }
      const label = logText(runLabel(entry));
      labels.set(label, (labels.get(label) ?? 0) + 1);
      members.push({ key: `${key.runKey}/${key.itemId}`, runKey: key.runKey, runKind: entry.opened!.kind,
        runLabel: label, run: entry.opened!, detail });
    }
    // A run closed, reopened or changed while the details were read invalidates the whole comparison.
    for (const [index, s] of seen.entries()) {
      if (registry.get(s.entry.key) !== s.entry || s.entry.state !== 'open' || s.entry.runId !== s.runId || s.entry.connection !== s.connection) {
        throw ServiceError.of('STALE_REFERENCE', t('{0} changed after it was opened; reopen it first.', s.entry.path));
      }
      if (details.dirtySources(s.entry).length) {
        throw ServiceError.of('STALE_REFERENCE', t('{0} has unsaved edits. Save or revert them before comparing.', s.entry.path));
      }
      // Keep the picker's path and viewing ID when short names would be ambiguous.
      const member = members[index];
      if (labels.get(member.runLabel) !== 1) {
        member.runLabel = `${logText(s.entry.path)} (${s.runId})`;
      }
    }
    comparison.set(compare(members, t));
    void vscode.commands.executeCommand('kirimasim.comparison.focus');
  }

  const dirty = new Set(vscode.workspace.textDocuments.filter((d) => d.isDirty).map((d) => d.uri.toString()));
  function editorChanged(doc: vscode.TextDocument, event: 'change' | 'save' | 'close'): void {
    const key = doc.uri.toString();
    const isDirty = event !== 'close' && doc.isDirty;
    // A save can follow the clean-buffer event. A watcher on the original path
    // may never see a write through another hard link.
    if (doc.uri.scheme === DETAIL_SCHEME || (event !== 'save' && dirty.has(key) === isDirty)) {
      return;
    }
    if (isDirty) {
      dirty.add(key);
    } else {
      dirty.delete(key);
    }
    if (isDirty || event === 'save') {
      details.expirePreviews(doc.uri);
    }
    // An input inside a nested workspace folder can be watched by its parent's run too.
    let folder = vscode.workspace.getWorkspaceFolder(doc.uri);
    while (folder && folderPath(folder)) {
      const match = matchEditor(doc.uri, folder);
      const base = folder.uri;
      for (const entry of registry.forRoot(rootKey(folder))) {
        const rel = sourcesOf(entry).find((source) => match(vscode.Uri.joinPath(base, source)));
        if (rel && event === 'save') {
          void reports.add(entry, rel, t('VS Code reported a change to {0}. Use Reopen Results to check it.', rel));
        } else if (rel) {
          if (isDirty && comparison.involves(entry.key)) {
            comparison.set(undefined, t('The comparison was cleared because {0} has unsaved edits.', rel));
          }
          details.refreshRun(entry.key);
        }
      }
      const parent = vscode.Uri.joinPath(base, '..');
      folder = parent.path === base.path ? undefined : vscode.workspace.getWorkspaceFolder(parent);
    }
  }

  const register = (id: string, fn: (...args: never[]) => unknown) =>
    context.subscriptions.push(vscode.commands.registerCommand(id, fn as (...args: unknown[]) => unknown));

  async function openCompleted(uri: vscode.Uri, sha256: string, exitCode: number | null,
    owner: vscode.WorkspaceFolder, attemptsSha256?: string): Promise<RunEntry | undefined> {
    // The completion digests and relative output path belong to the runner's original root.
    const folder = vscode.workspace.workspaceFolders?.find((f) => rootKey(f) === rootKey(owner));
    const root = folder && folderPath(folder);
    if (!trusted(uri) || !folder || !root) {
      return undefined;
    }
    const rel = relative(root, uri.fsPath);
    if (!rel.startsWith('runs/') || vscode.Uri.joinPath(folder.uri, rel).toString() !== uri.toString()) {
      return undefined;
    }
    return openRun(folder, rel, { cwd: '.', uri, completion: { sha256, exitCode, attemptsSha256 } });
  }
  const jobs = new Jobs(services, openCompleted);
  // A failed bias has no waveform. Keep the identity of the chosen record even
  // after it becomes stale, so an older failure never takes its place.
  const selectedRuns = new Map<string, string>();
  const liveFailures = new Map<string, { run: string; nodes: string[]; inputs?: Record<string, string> }>();
  const selectionKey = (root: string, netlist: string) => JSON.stringify([root, netlist]);
  const selectRun = (root: string, netlist: string, run: string) => {
    selectedRuns.set(selectionKey(root, netlist), run);
    spice.refreshRun();
  };
  jobs.startSpice = (folder, plan) => {
    if (plan.netlist) {
      liveFailures.delete(selectionKey(rootKey(folder), plan.netlist));
      selectRun(rootKey(folder), plan.netlist, plan.output);
    }
  };
  registry.onChange((entry) => {
    const o = entry?.opened;
    if (entry?.state === 'open' && o?.kind === 'execution' && o.operation === 'spice' && typeof o.netlist === 'string') {
      selectRun(entry.rootKey, o.netlist, str(o.directory));
    } else if (!entry || o?.operation === 'spice') {
      spice.refreshRun();
    }
  });
  waves.selected = ({ folder, netlist, run, live }) => {
    if (netlist && run && !live) { selectRun(rootKey(folder), netlist, run); }
  };
  function selectedRecord(shown: Shown): RunEntry | undefined {
    const key = rootKey(shown.folder);
    const run = selectedRuns.get(selectionKey(key, shown.path));
    return run ? registry.forRoot(key).reverse().find((entry) => entry.opened?.directory === run
      && entry.opened.netlist === shown.path && entry.opened.operation === 'spice') : undefined;
  }
  spice.unsettled = (shown) => {
    const key = selectionKey(rootKey(shown.folder), shown.path);
    const live = liveFailures.get(key);
    if (live && live.run === selectedRuns.get(key)) { return sameFiles(shown.files, live.inputs) ? live.nodes : []; }
    const entry = selectedRecord(shown);
    const failure = entry?.opened?.nonconvergence;
    if (!entry || !isObject(failure) || !sameFiles(shown.files, spiceResult(entry)?.read)) { return []; }
    const { nodes } = failure;
    return Array.isArray(nodes) && nodes.every((node): node is string => typeof node === 'string') ? nodes : [];
  };
  jobs.showSpice = async (folder, plan) => {
    const entry = await openRun(folder, plan.output, { cwd: '.', uri: vscode.Uri.joinPath(folder.uri, plan.output) });
    const result = entry && spiceResult(entry);
    if (result?.paths.length) {
      await waves.show(result);
    }
  };
  /** A run that goes on has no record yet that could link it to the schematic. */
  const goingOn = (folder: vscode.WorkspaceFolder, plan: Preview): Result => ({ folder, paths: [plan.result], run: plan.output, netlist: plan.netlist, set: plan.set, probe: plan.probe,
    title: `${path.posix.basename(plan.netlist ?? '')} · ${new Date().toLocaleString(vscode.env.language)}` });
  function clearFailure(folder: vscode.WorkspaceFolder, plan: Preview): void {
    const key = selectionKey(rootKey(folder), plan.netlist ?? '');
    if (liveFailures.get(key)?.run === plan.output) {
      liveFailures.delete(key);
      spice.refreshRun();
    }
  }
  jobs.followSpice = (folder, plan, control, act) => {
    const key = selectionKey(rootKey(folder), plan.netlist ?? '');
    if (control.failure && selectedRuns.get(key) === plan.output) {
      liveFailures.set(key, { run: plan.output, nodes: control.failure.nodes, inputs: control.failure.inputs });
      spice.refreshRun();
    } else { clearFailure(folder, plan); }
    waves.follow(goingOn(folder, plan), control, act);
  };
  jobs.leaveSpice = (folder, plan) => {
    clearFailure(folder, plan);
    waves.leave(goingOn(folder, plan));
  };

  /** The waveforms of a run of kirimaspice, as its record names them. */
  function spiceResult(entry: RunEntry): Result | undefined {
    const o = entry.opened;
    const folder = folderOf(entry);
    if (!folder || entry.state !== 'open' || o?.kind !== 'execution' || o.operation !== 'spice' || typeof o.netlist !== 'string') {
      return undefined;
    }
    const files = (list: unknown) => Object.fromEntries((Array.isArray(list) ? list : []).filter(isObject).map((file) => [str(file.path), str(file.sha256)]));
    const written = files(o.waves);
    return { folder, paths: Object.keys(written), title: `${path.posix.basename(o.netlist)} · ${new Date(str(o.started)).toLocaleString(vscode.env.language)}`, run: str(o.directory),
      netlist: o.netlist, written, ...recordedOrigin(o), probe: Array.isArray(o.probe) ? o.probe.map(str) : undefined, measures: recordedMeasures(o), read: o.sourcesVerified === true && Array.isArray(o.inputFiles) ? files(o.inputFiles) : undefined };
  }

  waves.goto = (panel, signal) => {
    const { folder, netlist, read } = panel.result;
    if (netlist !== undefined && trusted()) {
      void spice.locate(folder, netlist, signal, read);
    }
  };
  waves.again = ({ folder, netlist = '', probe }, given) => {
    if (trusted()) { void jobs.runSpice(vscode.Uri.joinPath(folder.uri, netlist), false, given, probe); }
  };
  waves.record = async ({ folder, netlist = '', set, probe = [] }, signal, groups) => {
    if (!trusted()) { return; }
    const before = new Set(waves.open);
    await jobs.runSpice(vscode.Uri.joinPath(folder.uri, netlist), false, set, [...probe, signal]);
    waves.open.find((panel) => !before.has(panel) && rootKey(panel.result.folder) === rootKey(folder)
      && panel.result.netlist === netlist && panel.result.probe?.includes(signal))?.add(...groups);
  };
  /** The last run of the netlist that read the files of the drawing: an open panel, or a record that is open. If
      there is none, whether another one is known. */
  function lastRun(shown: Shown): { result?: Result; other: boolean } {
    const key = rootKey(shown.folder);
    const own = (result?: Result) => !!result && rootKey(result.folder) === key && result.netlist === shown.path;
    if (selectedRuns.has(selectionKey(key, shown.path))) {
      const entry = selectedRecord(shown);
      const result = entry && spiceResult(entry);
      const matches = result && sameFiles(shown.files, result.read);
      return { result: matches && result.paths.length ? result : undefined, other: !!result && !matches };
    }
    const recorded = registry.forRoot(key).flatMap((entry) => spiceResult(entry) ?? []).filter((result) => own(result) && result.paths.length);
    const results = [...recorded.reverse(), ...waves.open.map(({ result }) => result).filter((result) => own(result) && !result.live)];
    return { result: results.find((r) => sameFiles(shown.files, r.read)), other: results.length > 0 };
  }
  async function offerRun(shown: Shown, reason: string): Promise<void> {
    const run = t('Run…');
    if (await vscode.window.showWarningMessage(noLinks(reason), run) === run && trusted()) {
      await jobs.runSpice(vscode.Uri.joinPath(shown.folder.uri, shown.path));
    }
  }
  const noRun = t('No run of this netlist is open. Run it, or open the record of an earlier run.');
  spice.showWaveform = async (shown, groups) => {
    const { result, other } = lastRun(shown);
    if (result) {
      (await waves.show(result, true)).add(...groups);
    } else {
      await offerRun(shown, other ? t('The files of this netlist have changed since its last run. Run it again to see their waveforms.') : noRun);
    }
  };
  const values = new SpiceValues(services, waves);
  spice.leaveValues = () => values.release();
  spice.readValues = async (shown, wanted, ask) => {
    const { result, other } = lastRun(shown);
    if (result) {
      return values.read(result, wanted);
    }
    values.release();
    const reason = other ? t('The files of this netlist have changed since its last run. Run it again to see its values.') : noRun;
    if (ask) { void offerRun(shown, reason); }
    return reason;
  };
  context.subscriptions.push(waves.onDidMove(() => void spice.updateValues()));
  const projects = new Projects(services, context.workspaceState, log, undefined, context.globalState);
  context.subscriptions.push(jobs, projects, vscode.window.registerTreeDataProvider('kirimasim.project', projects));
  register('kirimasim.newUvmProject', () => trusted() && projects.create());
  register('kirimasim.openUvmProject', () => trusted() && projects.open());
  register('kirimasim.openUvmDocument', topic => trusted() && projects.document(topic));
  register('kirimasim.runSimulation', () => trusted() && jobs.launch('simulation'));
  register('kirimasim.inspectDesign', () => trusted() && jobs.launch('inspect'));
  register('kirimasim.runFormal', () => trusted() && jobs.launch('formal'));
  register('kirimasim.scanUnr', () => trusted() && jobs.launch('scan'));
  register('kirimasim.runRegression', () => trusted() && jobs.regress());
  register('kirimasim.runUvmRegression', () => trusted() && jobs.regressUvm());
  register('kirimasim.runSpice', (uri?: unknown) => trusted() && jobs.runSpice(uri instanceof vscode.Uri ? uri : undefined));
  register('kirimasim.startSpicePaused', (uri?: unknown) => trusted() && jobs.runSpice(uri instanceof vscode.Uri ? uri : undefined, true));
  register('kirimasim.pauseSpice', () => trusted() && jobs.control('pause', waves.active));
  register('kirimasim.resumeSpice', () => trusted() && jobs.control('run', waves.active));
  register('kirimasim.stepSpice', () => trusted() && jobs.control('step', waves.active));
  register('kirimasim.runSpiceUntil', () => trusted() && jobs.control('until', waves.active));
  register('kirimasim.paceSpice', () => trusted() && jobs.control('pace', waves.active));
  register('kirimasim.retrySpice', () => trusted() && jobs.control('retry', waves.active));
  register('kirimasim.changeSpiceSettings', () => trusted() && jobs.control('set', waves.active));
  register('kirimasim.openSpiceSchematic', (uri?: unknown) => trusted() && spice.open(uri instanceof vscode.Uri ? uri : undefined));
  register('kirimasim.openSpiceWaveform', (uri?: unknown) => trusted() && waves.choose(uri instanceof vscode.Uri ? uri : undefined));
  register('kirimasim.cancelRun', () => trusted() && jobs.cancel());
  register('kirimasim.openWaveform', (target?: Node | vscode.Uri) =>
    trusted() && openWaveform(services, registry, target));

  register('kirimasim.openLintReport', (uri?: vscode.Uri) => trusted() && lint.choose(uri));
  register('kirimasim.openLintGate', (uri?: vscode.Uri) => trusted() && lint.chooseGate(uri));
  register('kirimasim.showLintFindings', () => trusted() && lint.show());
  register('kirimasim.showRelatedLintLocations', () => trusted() && lint.related());
  register('kirimasim.previewLintComparison', () => trusted() && lint.preview());
  register('kirimasim.toggleLintSummaries', () => trusted() && lint.toggle());
  register('kirimasim.clearLintReports', () => lint.clear());

  register('kirimasim.openResults', async (uri?: vscode.Uri) => {
    if (!trusted(uri instanceof vscode.Uri ? uri : undefined)) {
      return;
    }
    let target = uri instanceof vscode.Uri ? uri : undefined;
    if (!target) {
      const folders = (vscode.workspace.workspaceFolders ?? []).filter((f) => folderPath(f));
      if (!folders.length) {
        void warn(t('Open a folder of files on this host to read results. Without one, files can only be viewed as text.'));
        return;
      }
      const picked = await vscode.window.showOpenDialog({
        canSelectFiles: true, canSelectFolders: true, canSelectMany: false, defaultUri: folders[0].uri,
        openLabel: t('Open Results'), title: t('A saved result, execution record, UNR scan or regression directory'),
      });
      target = picked?.[0];
    }
    if (target) {
      await open(target);
    }
  });

  register('kirimasim.openFormalWithPlan', async (report?: vscode.Uri) => {
    if (!trusted()) {
      return;
    }
    const pick = async (title: string, defaultUri?: vscode.Uri) => (await vscode.window.showOpenDialog({
      canSelectFiles: true, canSelectFolders: false, canSelectMany: false, title, defaultUri,
      filters: { JSON: ['json'] },
    }))?.[0];
    const target = report instanceof vscode.Uri ? report : await pick(t('Select the formal report'));
    if (!target) {
      return;
    }
    const plan = await pick(t('Select the formal plan'), vscode.Uri.joinPath(target, '..'));
    if (plan) {
      await open(target, undefined, plan);
    }
  });

  register('kirimasim.closeResults', async (node?: Node) => {
    let entries: RunEntry[] = [];
    if (node?.type === 'run') {
      entries = [node.entry];
    } else {
      const picks = await vscode.window.showQuickPick(registry.all().map((entry) => ({ label: runLabel(entry), description: `${entry.rootName}: ${entry.path}`, entry })),
        { canPickMany: true, title: t('Close Results') });
      entries = picks?.map((p) => p.entry) ?? [];
    }
    for (const entry of entries) {
      const client = services.current(entry.rootKey);
      unwatch(entry);
      releasePages(entry);
      if (comparison.involves(entry.key)) {
        comparison.set(undefined);
      }
      registry.remove(entry);
      details.refreshRun(entry.key);
      if (client && entry.runId && client.connection === entry.connection) {
        await client.request('results.close', { runId: entry.runId }).catch((e) => log.warn(`close: ${logCode(errorBody(e).code)}`));
      }
    }
  });

  register('kirimasim.reopenResults', async (node?: Node) => {
    if (node?.type !== 'run' || !trusted() || registry.get(node.entry.key) !== node.entry) {
      return;
    }
    const folder = folderOf(node.entry);
    if (!folder) {
      return;
    }
    await openRun(folder, node.entry.path, { cwd: node.entry.cwd, replace: node.entry });
  });

  register('kirimasim.openAsText', async (node?: Node) => {
    if (node?.type !== 'run') {
      return;
    }
    const folder = folderOf(node.entry);
    if (folder) {
      const target = vscode.Uri.joinPath(folder.uri, node.entry.path);
      const stat = await vscode.workspace.fs.stat(target).then((s) => s, () => undefined);
      if (stat?.type === vscode.FileType.Directory) {
        await vscode.commands.executeCommand('revealInExplorer', target);
      } else {
        await vscode.window.showTextDocument(target, { preview: true });
      }
    }
  });

  async function showItem(node: Node | undefined, logs?: string[]): Promise<void> {
    if (node?.type !== 'item' || !trusted()) {
      return;
    }
    if (registry.get(node.entry.key) !== node.entry || node.entry.runId !== node.runId
      || node.entry.connection !== node.connection) {
      void warn(t('This run was closed or opened again. Open the item again from the view.'));
      return;
    }
    const d = describeItem(node.kind, node.item, node.entry.opened);
    const uri = detailUri(node.entry, node.item.itemId, `${runLabel(node.entry)} ${d.label}`, logs?.at(-1));
    if (logs) {
      if (node.entry.opened?.kind === 'regression' && typeof node.item.logPath === 'string') {
        await details.showAttemptLog(node.entry, uri, path.posix.dirname(node.item.logPath), logs);
      }
      return;
    }
    if (vscode.workspace.textDocuments.some((doc) => doc.uri.toString() === uri.toString())) {
      details.refresh(uri);
    }
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc, { preview: true });
  }

  /** The attempt that an analysis names, in the open regression with the same results. Says why there is none. */
  async function openAttempt(entry: RunEntry, place: unknown, row: ListItem): Promise<string | undefined> {
    const match = findRegression(registry.open(entry.rootKey), place, t);
    if ('reason' in match) {
      return match.reason;
    }
    const reason = await showAttempt(match.entry, attemptFilter(row, match.part), row);
    if (reason === undefined && !match.confirmed) {
      void inform(t('This older file has no hash of the results. The regression was found by its plan or start time alone.'));
    }
    return reason;
  }

  /** Open the details of the only attempt that fits the filter. Says why there is none. */
  async function showAttempt(target: RunEntry, filter: { [key: string]: string }, row: ListItem): Promise<string | undefined> {
    const { runId, connection } = target;
    const client = services.current(target.rootKey);
    if (!client || client.connection !== connection || !runId) {
      return t('The connection was lost. Reopen the results to read them again.');
    }
    const page = await client.request<ListResult>('results.list',
      { runId, view: 'regression', filter, limit: 2 });
    if (registry.get(target.key) !== target || target.runId !== runId || target.connection !== connection || target.state !== 'open') {
      return t('This run was closed or opened again. Open the item again from the view.');
    }
    if (page.items.length !== 1) {
      return t('{0} is not among the attempts loaded from {1}.', attemptLabel(row, t), runLabel(target));
    }
    await showItem({ type: 'item', view: regression.viewId, entry: target, kind: 'regression', item: page.items[0], runId, connection });
    return undefined;
  }

  async function openNamedAttempt(node: Extract<Node, { type: 'attempt' | 'item' }>): Promise<void> {
    const { entry } = node;
    if (!trusted()) {
      return;
    }
    const current = registry.get(entry.key) === entry && entry.runId === node.runId && entry.connection === node.connection;
    const reason = !current || entry.state !== 'open' ? t('This analysis changed or was closed. Reopen it before opening its attempts.')
      : node.type === 'attempt' ? await openAttempt(entry, entry.opened?.[node.side], node.row)
      : await openAttempt(entry, node.kind === 'diffReruns' ? entry.opened?.[node.item.side === 'earlier' ? 'earlier' : 'later'] : entry.opened?.regression, node.item);
    if (reason !== undefined) {
      if (node.type === 'item' && current) {
        // The file itself still says what the failure was.
        await showItem(node);
      }
      void warn(reason);
    }
  }

  register('kirimasim.showDetails', async (node?: Node) => {
    if (node?.type === 'place' && trusted()) {
      return details.showPlace(node);
    }
    const named = node?.type === 'attempt' || (node?.type === 'item' && ['failures', 'diffReruns'].includes(node.kind));
    await (named ? openNamedAttempt(node) : showItem(node));
  });
  function validOutput(node: Extract<Node, { type: 'output' }>): boolean {
    const { entry } = node;
    return registry.get(entry.key) === entry && entry.state === 'open' && entry.opened?.kind === 'execution'
      && entry.runId === node.runId && entry.connection === node.connection && !details.dirtySources(entry).length;
  }

  register('kirimasim.openRunOutput', async (node?: Node) => {
    if (node?.type !== 'output' || !trusted()) {
      return;
    }
    const { entry } = node;
    if (!validOutput(node) || !entry.opened) {
      void warn(t('The run record or log changed. Reopen the run before reading its output.'));
      return;
    }
    if (node.streamId) {
      const stream = streams(entry.opened).find((s) => s.itemId === node.streamId);
      if (stream) {
        const uri = detailUri(entry, stream.itemId, `${runLabel(entry)} ${stream.name}`, true);
        const doc = await vscode.workspace.openTextDocument(uri);
        if (validOutput(node)) {
          await vscode.window.showTextDocument(doc, { preview: true });
        }
      }
      return;
    }
    const result = spiceResult(entry);
    if (result?.paths.length) {
      await waves.show(result);
      return;
    }
    const folder = folderOf(entry);
    const artifact = entry.opened.artifact;
    if (folder && isObject(artifact) && typeof artifact.path === 'string') {
      await openRun(folder, artifact.path, { from: node });
    }
  });

  /** What lies below the directory of one attempt now. A regression names few of these files and hashes none. */
  async function attemptFiles(node: Extract<Node, { type: 'item' }>): Promise<{ [key: string]: unknown } | undefined> {
    const { entry, runId, connection } = node;
    const client = services.current(entry.rootKey);
    if (!trusted() || client?.connection !== connection || entry.runId !== runId || entry.state !== 'open') {
      return undefined;
    }
    try {
      const detail = await client.request<DetailResult>('results.detail', { runId, itemId: node.item.itemId, files: true });
      return registry.get(entry.key) === entry && entry.runId === runId && isObject(detail.files) ? detail.files : undefined;
    } catch (error) {
      log.info(`the files of an attempt could not be listed: ${logCode(errorBody(error).code)}`);
      return undefined;
    }
  }

  /** The only name, or the one that the user picks. */
  async function pickName(names: unknown, title: string): Promise<string | undefined> {
    const found = Array.isArray(names) ? names.map(String) : [];
    return found.length < 2 ? found[0] : vscode.window.showQuickPick(found, { title });
  }

  register('kirimasim.openRegressionLog', async (node?: Node) => {
    if (node?.type !== 'item' || node.kind !== 'regression' || !node.item.hasLog) {
      return;
    }
    // A runner script leaves the log of the simulation below out/, and output.log holds its own words.
    const files = await attemptFiles(node);
    const own = (Array.isArray(files?.logs) ? files.logs : []).filter((name) => name !== 'output.log');
    const chosen = await pickName(own, t('Preview Which Log with output.log?'));
    if (chosen || !own.length) {
      await showItem(node, ['output.log', ...(chosen ? [chosen] : [])]);
    }
  });

  /** Repeat the failed attempts of the test and lead to what the new regression holds for the same seed. */
  async function rerunAttempt(node: Node | undefined, runner: Jobs = jobs): Promise<void> {
    if (node?.type !== 'item' || node.kind !== 'regression' || !node.item.repeatable || !trusted()) {
      return;
    }
    const { entry, item } = node;
    const folder = folderOf(entry);
    const source = entry.opened && partOf(entry.opened, item);
    if (!folder || !source || registry.get(entry.key) !== entry || entry.runId !== node.runId
      || entry.connection !== node.connection || entry.state !== 'open') {
      void warn(t('This run was closed or opened again. Open the item again from the view.'));
      return;
    }
    const repeated = await runner.rerun(folder, { regression: String(source.directory),
      resultsSha256: String(source.resultsSha256), test: String(item.test) }, source.root);
    // A failure that comes back is attempt 1, and the waveforms belong to attempt 2.
    for (const attempt of repeated ? ['2', '1'] : []) {
      const row = { ...item, attempt };
      if (await showAttempt(repeated as RunEntry, attemptFilter(row), row) === undefined) {
        return;
      }
    }
  }
  register('kirimasim.rerunAttempt', (node?: Node) => rerunAttempt(node));

  register('kirimasim.openAttemptResult', async (node?: Node) => {
    if (node?.type !== 'item' || node.kind !== 'regression' || typeof node.item.logPath !== 'string') {
      return;
    }
    const { entry, item, runId } = node;
    const folder = folderOf(entry);
    const client = services.current(entry.rootKey);
    const files = await attemptFiles(node);
    const directory = path.posix.dirname(item.logPath as string);
    if (!folder || !client || !files) {
      void warn(t('The files of this attempt cannot be listed. Check {0} and reopen the regression.', directory));
      return;
    }
    const name = await pickName(files.results, t('Open Which Result?'));
    if (!name) {
      if (Array.isArray(files.results) && !files.results.length) {
        void inform(t('There is no result.json of kirimasim below {0}.', directory));
      }
      return;
    }
    const detail = await client.request<DetailResult>('results.detail', { runId, itemId: item.itemId });
    if (registry.get(entry.key) !== entry || entry.runId !== runId) {
      return;
    }
    await openRun(folder, path.posix.join(directory, name), { attempt: {
      label: attemptLabel(detail, t), status: String(detail.status), reason: String(detail.reason ?? ''),
      origin: t('{0} in {1}', detail.origin, entry.path),
    } });
  });

  register('kirimasim.loadMore', async (node?: Node) => {
    if (node?.type === 'more') {
      const provider = providers.find((p) => p.viewId === node.view);
      await provider?.loadMore(node);
    }
  });

  register('kirimasim.openSchematic', async (node?: Node) => {
    if (trusted() && node?.type === 'item' && node.kind === 'design' && node.item.schematic) {
      await schematic.open(node);
    }
  });

  register('kirimasim.goToSource', async (node?: Node) => {
    if (!trusted()) {
      return;
    }
    if (node?.type === 'place') {
      const reason = await details.showErrorSource(node);
      if (reason) {
        void warn(reason);
      }
      return;
    }
    if (node?.type === 'firstError'
        || (node?.type === 'item' && (node.kind === 'design' ? node.item.definitionSource : node.item.coverageSource))) {
      const reason = await details.showSource(node);
      if (reason) {
        void warn(reason);
      }
      return;
    }
    if (node?.type !== 'item') {
      return;
    }
    if (node.kind === 'regression') {
      const reason = node.item.position ? await details.showErrorSource(node)
        : t('The first error of this attempt names no file and line in a known form.');
      if (reason) {
        void warn(reason);
      }
      return;
    }
    const item = node.item;
    let message: string;
    if (node.kind === 'design') {
      message = t('No checked inspection input matches this definition. See the reported location in Details.');
    } else if (node.kind === 'formal') {
      message = t('The report gives no file or position for {0}. No RTL is opened by guessing (MAP-01).', String(item.id));
    } else {
      const source = Array.isArray(item.source) ? item.source
        : (item.source as { coverage?: unknown } | undefined)?.coverage;
      const label = pointName(item, t);
      message = Array.isArray(source)
        ? t('{0} · {1}. {2}', label, coveragePosition(source, t, item.sourceFile), sourceIssue(item, t) ?? '')
        : t('{0} has no position in the result.', label);
    }
    void inform(message);
  });

  register('kirimasim.filterFormal', async () => {
    if (!trusted()) {
      return;
    }
    const statuses = ['COVERED', 'FAILED', 'BOUNDED_SAFE', 'INCONCLUSIVE', 'NOT_REACHED'];
    const pick = await vscode.window.showQuickPick([{ label: t('All statuses'), value: '' }, ...statuses.map((s) => ({ label: s, value: s }))],
      { title: t('Show Formal Items with the Status') });
    if (pick) {
      formal.setFilter(pick.value ? { status: pick.value } : {});
      formalView.description = pick.value ? t('status = {0}', pick.value) : undefined;
    }
  });

  register('kirimasim.filterCoverage', async () => {
    if (!trusted()) {
      return;
    }
    const kinds = ['cover-property', 'cover-sequence', 'coverpoint-bin', 'cross-bin', 'coverpoint-default-bin',
      'line', 'branch', 'toggle', 'expression', 'fsm'];
    const pick = await vscode.window.showQuickPick([{ label: t('All kinds'), value: '' }, ...kinds.map((s) => ({ label: s, value: s }))],
      { title: t('Show Points of the Kind') });
    if (!pick) {
      return;
    }
    const states = [
      { label: t('Reached and not reached'), value: '' },
      { label: t('Not reached'), value: 'missed', description: t('also bins below their threshold, and signals with a bit that did not rise and fall') },
      { label: t('Reached'), value: 'reached' },
      { label: t('Unmeasured'), value: 'unmeasured' },
    ];
    const state = await vscode.window.showQuickPick(states, { title: t('Show Points That Were') });
    if (!state) {
      return;
    }
    const input = await vscode.window.showInputBox({
      title: t('Filter by instance'),
      prompt: t('Enter an instance path such as tb.dut or a bin instance ID such as [0,1,0,1,0]. Leave blank for all instances.'),
      value: coverage.filter.instance ?? '',
    });
    if (input === undefined) {
      return;
    }
    const instance = input.trim();
    const filter: Record<string, string> = {};
    if (pick.value) {
      filter.kind = pick.value;
    }
    if (state.value) {
      filter.state = state.value;
    }
    if (instance) {
      filter.instance = instance;
    }
    coverage.setFilter(filter);
    coverageView.description = [pick.value && t('kind = {0}', pick.value), state.value && state.label, instance].filter(Boolean).join(' · ') || undefined;
  });

  register('kirimasim.compareResults', async () => {
    if (!trusted()) {
      return;
    }
    const counts = new Map<string, number>();
    for (const e of registry.open().filter(comparable)) {
      counts.set(e.rootKey, (counts.get(e.rootKey) ?? 0) + 1);
    }
    const roots = [...counts].filter(([, n]) => n >= 2).map(([key]) => key);
    if (!roots.length) {
      void inform(t('Open at least two results in the same workspace folder to compare them.'));
      return;
    }
    let root = roots[0];
    if (roots.length > 1) {
      const pick = await vscode.window.showQuickPick(roots.map((key) => ({ label: registry.forRoot(key)[0].rootName, key })),
        { title: t('Compare Results in the Folder') });
      if (!pick) {
        return;
      }
      root = pick.key;
    }
    const choices = await comparisonChoices(root);
    if (!choices.length) {
      void inform(t('The open results have no points to compare.'));
      return;
    }
    const picked = await vscode.window.showQuickPick(choices, {
      canPickMany: true, matchOnDescription: true,
      title: t('Choose one point from each run to compare (UI-09)'),
    });
    if (!picked) {
      return;
    }
    const chosen = picked.map((p) => p.key).filter((k): k is CompareKey => !!k);
    const runsChosen = new Set(chosen.map((c) => c.runKey));
    if (chosen.length < 2 || runsChosen.size !== chosen.length) {
      void warn(t('Choose at least two points, at most one from each run.'));
      return;
    }
    try {
      await compareKeys(chosen);
    } catch (error) {
      void warn(errorBody(error).message);
    }
  });

  register('kirimasim.clearComparison', () => comparison.set(undefined));
  register('kirimasim.showLog', () => log.show(true));

  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders((event) => {
      for (const folder of event.removed) {
        // ENV-08: release only the removed root: its service, watchers, runs and comparison.
        const key = rootKey(folder);
        jobs.release(key);
        schematic.release(key);
        spice.release(key);
        lint.release(key);
        waves.release(key);
        services.release(key);
        for (const entry of registry.forRoot(key)) {
          unwatch(entry);
          releasePages(entry);
          if (comparison.involves(entry.key)) {
            comparison.set(undefined, t('The comparison was cleared because its workspace folder was removed.'));
          }
          registry.remove(entry);
          details.refreshRun(entry.key);
        }
      }
    }),
    // RUN-05: an input that gains or loses unsaved edits changes what its details may show.
    vscode.workspace.onDidChangeTextDocument((event) => editorChanged(event.document, 'change')),
    vscode.workspace.onDidSaveTextDocument((doc) => editorChanged(doc, 'save')),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      if (doc.uri.scheme === DETAIL_SCHEME) {
        details.closePreview(doc.uri);
      } else {
        editorChanged(doc, 'close');
      }
    }),
    vscode.workspace.onDidGrantWorkspaceTrust(() => {
      // Granting trust starts nothing; the views only show their trusted state.
      runs.refresh();
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('kirimasim.maxFileMegabytes')) {
        for (const folder of vscode.workspace.workspaceFolders ?? []) {
          services.checkFileLimit(folder);
        }
      }
      if (event.affectsConfiguration('kirimasim.pageSize')) {
        providers.forEach((provider) => provider.reset());
      }
    }),
    { dispose: () => [...watchers.values()].flat().forEach((d) => d.dispose()) },
  );

  return { registry, reports, runs, lint, services, comparison, formal, coverage, design, regression, schematic, spice, waves,
    spiceRuns: { startSpice: jobs.startSpice, showSpice: jobs.showSpice, followSpice: jobs.followSpice, leaveSpice: jobs.leaveSpice }, open, openCompleted, comparisonChoices, compareKeys, rerunAttempt,
    marks: (uri) => details.marks(uri) };
}

export function deactivate(): void {
  // Disposables registered on the context stop the services.
}
