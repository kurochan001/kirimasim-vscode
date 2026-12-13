// Activation and commands of kirimasim-vscode V0: viewing and comparing saved results.

import * as path from 'node:path';
import * as vscode from 'vscode';
import { compare, Member } from './compare';
import { DetailsProvider, DETAIL_SCHEME, detailUri } from './details';
import { CLIENT_CODES, DetailResult, ErrorBody, Json, ListResult, OpenResult, ServiceError } from './protocol';
import { RunEntry, RunRegistry, sourcesOf, viewOf } from './runs';
import { folderPath, rootKey, Services } from './services';
import { ComparisonProvider, describeItem, ItemsProvider, Node, RunsProvider, runLabel } from './views';

const t = vscode.l10n.t;

/** What the commands need; exported for the integration tests. */
export interface Api {
  registry: RunRegistry;
  services: Services;
  comparison: ComparisonProvider;
  formal: ItemsProvider;
  coverage: ItemsProvider;
  open(uri: vscode.Uri, cwd?: string): Promise<RunEntry | undefined>;
  compareKeys(keys: Array<{ runKey: string; itemId: string }>): Promise<void>;
}

function relative(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join('/');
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
    for (const entry of registry.forConnection(key, connection)) {
      if (entry.state !== 'quarantined') {
        registry.update(entry, { state: 'disconnected', note: t('Connection lost ({0}). Reopen to read again; nothing is rerun.', reason.code) });
      }
    }
    if (comparison.comparison?.members.some((m) => registry.get(m.runKey)?.connection === connection)) {
      comparison.set(undefined, t('The comparison was cleared because the connection to the reader service was lost.'));
    }
  });
  const pageSize = () => Math.min(500, Math.max(1, vscode.workspace.getConfiguration('kirimasim').get<number>('pageSize') ?? 100));
  const runs = new RunsProvider(registry);
  const formal = new ItemsProvider('kirimasim.formal', ['formal'], registry, services, pageSize);
  const coverage = new ItemsProvider('kirimasim.coverage', ['coverage', 'unr'], registry, services, pageSize);
  const details = new DetailsProvider(registry, services);

  registry.onChange(() => {
    runs.refresh();
    formal.refresh();
    coverage.refresh();
  });

  const formalView = vscode.window.createTreeView('kirimasim.formal', { treeDataProvider: formal, showCollapseAll: true });
  const coverageView = vscode.window.createTreeView('kirimasim.coverage', { treeDataProvider: coverage, showCollapseAll: true });
  const comparisonView = vscode.window.createTreeView('kirimasim.comparison', { treeDataProvider: comparison });
  context.subscriptions.push(
    log, services, runs, formal, coverage, comparison, details, formalView, coverageView, comparisonView,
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
    void vscode.window.showWarningMessage(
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

  function watch(entry: RunEntry, folder: vscode.WorkspaceFolder): void {
    unwatch(entry);
    const list: vscode.Disposable[] = [];
    for (const rel of sourcesOf(entry)) {
      const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, rel));
      const reason = (what: string) => t('{0} was {1} after it was opened.', rel, what);
      list.push(watcher,
        watcher.onDidChange(() => invalidate(entry, reason(t('changed')))),
        watcher.onDidDelete(() => invalidate(entry, reason(t('deleted')))),
        watcher.onDidCreate(() => invalidate(entry, reason(t('replaced')))));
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
    void vscode.window.showWarningMessage(message, ...actions).then((choice) => {
      if (choice === t('Open as Text') && uri) {
        void vscode.window.showTextDocument(uri, { preview: true });
      } else if (choice === t('Show Log')) {
        log.show(true);
      }
    });
  }

  async function openRun(folder: vscode.WorkspaceFolder, rel: string, cwd: string | undefined, uri: vscode.Uri | undefined,
    replace?: RunEntry): Promise<RunEntry | undefined> {
    const key = rootKey(folder);
    let client;
    try {
      client = await services.get(folder);
    } catch (error) {
      reportError(rel, uri, error);
      return undefined;
    }
    let opened: OpenResult;
    try {
      const params: { [k: string]: string } = { path: rel };
      if (cwd) {
        params.cwd = cwd;
      }
      opened = await client.request<OpenResult>('results.open', params);
    } catch (error) {
      const body = errorBody(error);
      if (replace) {
        // A failed reload keeps the earlier result and its invalidation (RUN-05).
        registry.update(replace, { note: t('Reopening failed: {0}: {1}', body.code, body.message) });
      } else if (body.code !== CLIENT_CODES.unavailable && body.code !== CLIENT_CODES.disconnected) {
        registry.add({ key: registry.newKey(), rootKey: key, rootName: folder.name, path: rel, cwd, state: 'quarantined', error: body });
      }
      reportError(rel, uri, error);
      return undefined;
    }
    if (services.current(key) !== client || !vscode.workspace.workspaceFolders?.some((f) => rootKey(f) === key)) {
      // The folder was removed or its service replaced while reading (ENV-08): show nothing of it.
      return undefined;
    }
    let entry: RunEntry;
    if (replace) {
      const old = replace.runId;
      if (old && replace.connection === client.connection) {
        await client.request('results.close', { runId: old }).catch(() => undefined);
      }
      entry = replace;
      registry.update(entry, { state: 'open', note: undefined, runId: opened.runId, connection: client.connection, opened, cwd, error: undefined });
      formal.reset();
      coverage.reset();
      if (comparison.involves(entry.key)) {
        comparison.set(undefined, t('The comparison was cleared because {0} was reopened.', rel));
      }
      details.refreshRun(entry.key);
    } else {
      entry = registry.add({
        key: registry.newKey(), rootKey: key, rootName: folder.name, path: rel, cwd, state: 'open',
        connection: client.connection, runId: opened.runId, opened,
      });
    }
    watch(entry, folder);
    log.info(`opened ${opened.kind} run ${opened.runId} (${opened.total} items)`);
    const view = viewOf(opened.kind) === 'formal' ? 'kirimasim.formal' : 'kirimasim.coverage';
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
    const runId = entry.runId;
    const choose = t('Choose the Working Directory…');
    const choice = await vscode.window.showInformationMessage(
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
      void vscode.window.showWarningMessage(t('The working directory must be inside the same workspace folder.'));
      return;
    }
    if (registry.get(entry.key) !== entry || entry.runId !== runId || !trusted()) {
      return;
    }
    await openRun(folder, entry.path, relative(root, dir.fsPath) || '.', undefined, entry);
  }

  async function open(uri: vscode.Uri, cwd?: string): Promise<RunEntry | undefined> {
    if (!trusted(uri)) {
      return undefined;
    }
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    const root = folder ? folderPath(folder) : undefined;
    if (!folder || !root) {
      void vscode.window.showWarningMessage(
        t('{0} is not inside a workspace folder of files on this host. Only results inside an open folder are read.', uri.fsPath || uri.toString()));
      return undefined;
    }
    return openRun(folder, relative(root, uri.fsPath) || '.', cwd, uri);
  }

  async function itemsOf(entry: RunEntry): Promise<Array<{ entry: RunEntry; item: ListResult['items'][number] }>> {
    const client = services.current(entry.rootKey);
    if (!client || client.connection !== entry.connection || !entry.runId || !entry.opened) {
      return [];
    }
    const out: Array<{ entry: RunEntry; item: ListResult['items'][number] }> = [];
    let cursor: string | null = null;
    do {
      const params: { [k: string]: Json } = { runId: entry.runId, view: viewOf(entry.opened.kind) as string, filter: {}, limit: 500 };
      if (cursor) {
        params.cursor = cursor;
      }
      const page: ListResult = await client.request<ListResult>('results.list', params);
      out.push(...page.items.map((item) => ({ entry, item })));
      cursor = page.next;
    } while (cursor && out.length < 5000);
    return out;
  }

  async function compareKeys(keys: Array<{ runKey: string; itemId: string }>): Promise<void> {
    const members: Member[] = [];
    for (const { runKey, itemId } of keys) {
      const entry = registry.get(runKey);
      const client = entry && services.current(entry.rootKey);
      if (!entry?.opened || !client || client.connection !== entry.connection) {
        throw ServiceError.of(CLIENT_CODES.disconnected, t('{0} is not open.', runKey));
      }
      const detail = await client.request<DetailResult>('results.detail', { runId: entry.runId as string, itemId });
      if (detail.changed) {
        throw ServiceError.of('STALE_REFERENCE', t('{0} changed after it was opened; reopen it first.', entry.path));
      }
      members.push({ key: `${runKey}/${itemId}`, runKey, runKind: entry.opened.kind, runLabel: runLabel(entry), run: entry.opened, detail });
    }
    comparison.set(compare(members, t));
    void vscode.commands.executeCommand('kirimasim.comparison.focus');
  }

  const register = (id: string, fn: (...args: never[]) => unknown) =>
    context.subscriptions.push(vscode.commands.registerCommand(id, fn as (...args: unknown[]) => unknown));

  register('kirimasim.openResults', async (uri?: vscode.Uri) => {
    if (!trusted(uri instanceof vscode.Uri ? uri : undefined)) {
      return;
    }
    let target = uri instanceof vscode.Uri ? uri : undefined;
    if (!target) {
      const folders = (vscode.workspace.workspaceFolders ?? []).filter((f) => folderPath(f));
      if (!folders.length) {
        void vscode.window.showWarningMessage(t('Open a folder of files on this host to read results. Without one, files can only be viewed as text.'));
        return;
      }
      const picked = await vscode.window.showOpenDialog({
        canSelectFiles: true, canSelectFolders: true, canSelectMany: false, defaultUri: folders[0].uri,
        openLabel: t('Open Results'), title: t('A result file, or the run directory of UNR scan'),
      });
      target = picked?.[0];
    }
    if (target) {
      await open(target);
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
      if (client && entry.runId && client.connection === entry.connection) {
        await client.request('results.close', { runId: entry.runId }).catch((e) => log.warn(`close: ${errorBody(e).code}`));
      }
      unwatch(entry);
      if (comparison.involves(entry.key)) {
        comparison.set(undefined);
      }
      registry.remove(entry);
      details.refreshRun(entry.key);
    }
  });

  register('kirimasim.reopenResults', async (node?: Node) => {
    if (node?.type !== 'run' || !trusted()) {
      return;
    }
    const folder = folderOf(node.entry);
    if (!folder) {
      return;
    }
    if (node.entry.state === 'quarantined') {
      registry.remove(node.entry);
      await openRun(folder, node.entry.path, node.entry.cwd, undefined);
      return;
    }
    await openRun(folder, node.entry.path, node.entry.cwd, undefined, node.entry);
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

  register('kirimasim.showDetails', async (node?: Node) => {
    if (node?.type !== 'item' || !trusted()) {
      return;
    }
    const d = describeItem(node.kind, node.item);
    const doc = await vscode.workspace.openTextDocument(detailUri(node.entry, node.item.itemId, `${runLabel(node.entry)} ${d.label}`));
    await vscode.window.showTextDocument(doc, { preview: true });
  });

  register('kirimasim.loadMore', async (node?: Node) => {
    if (node?.type === 'more') {
      await (node.view === 'kirimasim.formal' ? formal : coverage).loadMore(node.entry, node.group);
    }
  });

  register('kirimasim.goToSource', async (node?: Node) => {
    if (node?.type !== 'item') {
      return;
    }
    const item = node.item;
    let message: string;
    if (node.kind === 'formal') {
      message = t('The report gives no file or position for {0}. No RTL is opened by guessing (MAP-01).', String(item.id));
    } else {
      const source = Array.isArray(item.source) ? item.source
        : (item.source as { coverage?: unknown } | undefined)?.coverage;
      message = Array.isArray(source)
        ? t('{0} is at file number {1}, line {2}, column {3} of the source table of the run that wrote it. The result has no source table, so no file is opened (MAP-01).',
          String(item.name), String(source[0]), String(source[1]), String(source[2]))
        : t('{0} has no position in the result.', String(item.name ?? item.id));
    }
    void vscode.window.showInformationMessage(message);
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
    const kinds = ['cover-property', 'cover-sequence'];
    const pick = await vscode.window.showQuickPick([{ label: t('All kinds'), value: '' }, ...kinds.map((s) => ({ label: s, value: s }))],
      { title: t('Show Points of the Kind') });
    if (pick) {
      coverage.setFilter(pick.value ? { kind: pick.value } : {});
      coverageView.description = pick.value ? t('kind = {0}', pick.value) : undefined;
    }
  });

  register('kirimasim.compareResults', async () => {
    if (!trusted()) {
      return;
    }
    const counts = new Map<string, number>();
    for (const e of registry.open().filter((e) => e.state === 'open')) {
      counts.set(e.rootKey, (counts.get(e.rootKey) ?? 0) + 1);
    }
    const roots = [...counts].filter(([, n]) => n >= 2).map(([key]) => key);
    if (!roots.length) {
      void vscode.window.showInformationMessage(t('Open at least two results in the same workspace folder to compare them.'));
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
    const choices: Array<vscode.QuickPickItem & { runKey?: string; itemId?: string }> = [];
    for (const entry of registry.open(root).filter((e) => e.state === 'open')) {
      const items = await itemsOf(entry).catch(() => []);
      if (!items.length) {
        continue;
      }
      choices.push({ label: `${runLabel(entry)} (${entry.opened?.kind})`, kind: vscode.QuickPickItemKind.Separator });
      const kind = entry.opened?.kind === 'formal' ? 'formal' : entry.opened?.kind === 'unr' ? 'unr' : 'coverage';
      for (const { item } of items) {
        const d = describeItem(kind, item);
        choices.push({ label: d.label, description: d.description, runKey: entry.key, itemId: item.itemId });
      }
    }
    const picked = await vscode.window.showQuickPick(choices, {
      canPickMany: true, matchOnDescription: true,
      title: t('Choose one point from each run to compare (UI-09)'),
    });
    if (!picked) {
      return;
    }
    const chosen = picked.filter((p) => p.runKey && p.itemId) as Array<{ runKey: string; itemId: string }>;
    const runsChosen = new Set(chosen.map((c) => c.runKey));
    if (chosen.length < 2 || runsChosen.size !== chosen.length) {
      void vscode.window.showWarningMessage(t('Choose at least two points, at most one from each run.'));
      return;
    }
    try {
      await compareKeys(chosen.map((c) => ({ runKey: c.runKey, itemId: c.itemId })));
    } catch (error) {
      void vscode.window.showWarningMessage(errorBody(error).message);
    }
  });

  register('kirimasim.clearComparison', () => comparison.set(undefined));
  register('kirimasim.showLog', () => log.show(true));

  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders((event) => {
      for (const folder of event.removed) {
        // ENV-08: release only the removed root: its service, watchers, runs and comparison.
        const key = rootKey(folder);
        services.release(key);
        for (const entry of registry.forRoot(key)) {
          unwatch(entry);
          if (comparison.involves(entry.key)) {
            comparison.set(undefined, t('The comparison was cleared because its workspace folder was removed.'));
          }
          registry.remove(entry);
        }
      }
    }),
    vscode.workspace.onDidGrantWorkspaceTrust(() => {
      // Granting trust starts nothing; the views only show their trusted state.
      runs.refresh();
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('kirimasim.pageSize')) {
        formal.reset();
        coverage.reset();
      }
    }),
    { dispose: () => [...watchers.keys()].forEach((key) => { const e = registry.get(key); if (e) { unwatch(e); } }) },
  );

  return { registry, services, comparison, formal, coverage, open, compareKeys };
}

export function deactivate(): void {
  // Disposables registered on the context stop the services.
}
