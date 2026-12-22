// Read-only documents with the details of an item, including the trace table (UI-02).
// The details are requested again each time the document is shown, and when an input gains or
// loses unsaved edits, so the service checks the inputs just before evidence is used (RUN-05).

import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { readDesignDetail } from './design';
import { detailDocument } from './format';
import { DetailResult, isObject, ServiceError } from './protocol';
import { RunEntry, RunRegistry, sourcesOf } from './runs';
import { logText, streams, streamText, utf16Column, verifiedBytes } from './records';
import type { Node } from './views';
import { folderPath, matchEditor, Services } from './services';

export const DETAIL_SCHEME = 'kirimasim-detail';
const t = vscode.l10n.t;

export function detailUri(entry: RunEntry, itemId: string, label: string, logPreview = false): vscode.Uri {
  // The connection is part of the address: a new service numbers its runs from r1 again.
  const query = new URLSearchParams({ run: entry.key, conn: String(entry.connection ?? ''), runId: entry.runId ?? '', item: itemId });
  if (logPreview) {
    // A new request must await the reader even if an earlier preview is still open.
    query.set('log', '1');
    query.set('preview', randomUUID());
    if (entry.opened?.kind !== 'execution') {
      label += ' output.log';
    }
  }
  return vscode.Uri.from({ scheme: DETAIL_SCHEME, path: `/${label.replace(/[\\/]/g, '_')}.txt`, query: query.toString() });
}

export class DetailsProvider implements vscode.TextDocumentContentProvider {
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changed.event;
  // Supply checked bytes only to a preview created by Go to Source. A URI by
  // itself never authorizes another file read, even when a tab is restored.
  private readonly pendingSources = new Map<string, string>();
  // Attempt logs, and RTL opened from coverage. Their files are not inputs of the result.
  private readonly previews = new Map<string, {
    uri: vscode.Uri; target: vscode.Uri; path: string; folder: vscode.WorkspaceFolder; watcher?: vscode.Disposable;
  }>();
  private logWatcher?: vscode.FileSystemWatcher;
  private readonly problems = vscode.languages.createDiagnosticCollection('kirimasim');
  private readonly problemUris = new Map<string, vscode.Uri>();

  constructor(private readonly registry: RunRegistry, private readonly services: Services,
    private readonly invalidate: (entry: RunEntry, reason: string) => void) {}

  /** Ask VS Code to read one document again, as showing an open document does not. */
  refresh(uri: vscode.Uri): void {
    this.changed.fire(uri);
  }

  private clearProblem(runKey: string): void {
    const uri = this.problemUris.get(runKey);
    if (uri) {
      this.problems.delete(uri);
      this.problemUris.delete(runKey);
    }
  }

  closePreview(uri: vscode.Uri): void {
    this.pendingSources.delete(uri.toString());
    this.previews.get(uri.toString())?.watcher?.dispose();
    if (this.previews.delete(uri.toString()) && !this.previews.size) {
      this.logWatcher?.dispose();
      this.logWatcher = undefined;
    }
    const key = new URLSearchParams(uri.query).get('run');
    if (key && this.problemUris.get(key)?.toString() === uri.toString()) {
      this.clearProblem(key);
    }
  }

  /** A changed log or RTL file expires only its previews, leaving the rest of the result usable. */
  expirePreviews(file: vscode.Uri, except?: string): void {
    for (const [key, attempt] of this.previews) {
      if (key !== except && matchEditor(file, attempt.folder)(attempt.target)) {
        this.closePreview(attempt.uri);
        this.refresh(attempt.uri);
      }
    }
  }

  async showAttemptLog(entry: RunEntry, uri: vscode.Uri, relative: string): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.find((f) => f.uri.toString() === entry.rootKey);
    if (!folder) {
      return;
    }
    const target = vscode.Uri.joinPath(folder.uri, relative);
    const opened = entry.opened;
    const current = () => vscode.workspace.isTrusted && entry.state === 'open'
      && this.registry.get(entry.key) === entry && entry.opened === opened
      && vscode.workspace.getWorkspaceFolder(target)?.uri.toString() === entry.rootKey
      && !vscode.workspace.textDocuments.some((d) => d.isDirty && matchEditor(d.uri, folder)(target));
    if (!current() || this.dirtySources(entry).length) {
      void vscode.window.showWarningMessage(t('Check the regression and log for changes or unsaved edits before previewing.'));
      return;
    }
    const key = uri.toString();
    // One workspace watcher while previews exist, independent of the number of attempts.
    if (!this.logWatcher) {
      this.logWatcher = vscode.workspace.createFileSystemWatcher('**/output.log');
      this.logWatcher.onDidChange(this.expirePreviews, this);
      this.logWatcher.onDidDelete(this.expirePreviews, this);
      this.logWatcher.onDidCreate(this.expirePreviews, this);
    }
    this.previews.set(key, { uri, target, path: relative, folder });
    try {
      const doc = await vscode.workspace.openTextDocument(uri);
      if (current() && !this.dirtySources(entry).length && this.previews.has(key)) {
        await vscode.window.showTextDocument(doc, { preview: true });
      } else {
        this.closePreview(uri);
        this.refresh(uri);
      }
    } catch (error) {
      this.closePreview(uri);
      throw error;
    }
  }

  /** UI-06: only the checked preview receives a diagnostic, never the editable file. */
  private showProblem(entry: RunEntry, uri: vscode.Uri, position: vscode.Position): void {
    const error = entry.opened?.firstError;
    if (!isObject(error) || (error.kind !== 'error' && error.kind !== 'fatal')
        || typeof error.message !== 'string' || !error.message.trim()) {
      return;
    }
    const problem = new vscode.Diagnostic(new vscode.Range(position, position),
      logText(error.message), vscode.DiagnosticSeverity.Error);
    problem.source = 'kirimasim';
    problem.code = error.kind;
    this.clearProblem(entry.key);
    this.problemUris.set(entry.key, uri);
    this.problems.set(uri, [problem]);
  }

  /** Ask VS Code to read again every open details document of a run. */
  refreshRun(runKey: string): void {
    this.clearProblem(runKey);
    for (const doc of vscode.workspace.textDocuments) {
      if (doc.uri.scheme === DETAIL_SCHEME && new URLSearchParams(doc.uri.query).get('run') === runKey) {
        this.closePreview(doc.uri);
        this.changed.fire(doc.uri);
      }
    }
  }

  /** Inputs with unsaved edits in an editor (RUN-05). */
  dirtySources(entry: RunEntry): string[] {
    const folder = vscode.workspace.workspaceFolders?.find((f) => f.uri.toString() === entry.rootKey);
    if (!folder || !folderPath(folder)) {
      return [];
    }
    const dirty = vscode.workspace.textDocuments.filter((doc) => doc.isDirty).map((doc) => matchEditor(doc.uri, folder));
    return dirty.length ? sourcesOf(entry).filter((rel) => {
      const target = vscode.Uri.joinPath(folder.uri, rel);
      return dirty.some((match) => match(target));
    }) : [];
  }

  /** RUN-05 for one RTL file opened from coverage. The counts do not depend on later edits. */
  private watchSource(target: vscode.Uri): vscode.Disposable {
    // A pattern is a glob, so a name with glob characters is watched through its directory.
    const base = path.posix.basename(target.path);
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(
      vscode.Uri.joinPath(target, '..'), /[[\]{}*?!]/.test(base) ? '*' : base));
    watcher.onDidChange((uri) => this.expirePreviews(uri));
    watcher.onDidDelete((uri) => this.expirePreviews(uri));
    watcher.onDidCreate((uri) => this.expirePreviews(uri));
    return watcher;
  }

  /** Open the exact input bytes in a read-only editor without following a path from JSON. */
  async showSource(node: Extract<Node, { type: 'item' | 'firstError' }>): Promise<string | undefined> {
    const { entry, runId, connection } = node;
    const client = this.services.current(entry.rootKey);
    const folder = vscode.workspace.workspaceFolders?.find((f) => f.uri.toString() === entry.rootKey);
    const firstError = node.type === 'firstError';
    const coverage = node.type === 'item' && node.kind !== 'design';
    const itemId = firstError ? 'firstError' : node.item.itemId;
    const field = firstError ? 'firstErrorSource' as const : coverage ? 'coverageSource' as const : 'definitionSource' as const;
    const target = firstError ? entry.opened?.firstErrorSource : node.item[field];
    const blocked = t('The run or its inputs changed or have unsaved edits. Check the files and reopen the result.');
    const unavailable = t('The recorded source or line could not be verified. Check the reported location.');
    if (!folder || !client || !isObject(target) || typeof target.path !== 'string' || typeof target.line !== 'string'
        || (target.column !== undefined && typeof target.column !== 'string')
        || typeof target.sha256 !== 'string' || (!coverage && !sourcesOf(entry).includes(target.path))) {
      return unavailable;
    }
    const source = { itemId, field, path: target.path, line: target.line, column: target.column, sha256: target.sha256 };
    const line = Number(source.line) - 1;
    if (!Number.isSafeInteger(line) || line < 0) {
      return unavailable;
    }
    const inRoot = (rel: string) =>
      vscode.workspace.getWorkspaceFolder(vscode.Uri.joinPath(folder.uri, rel))?.uri.toString() === entry.rootKey;
    const file = vscode.Uri.joinPath(folder.uri, source.path);
    const edited = () => coverage
      && vscode.workspace.textDocuments.some((d) => d.isDirty && matchEditor(d.uri, folder)(file));
    const current = () => vscode.workspace.isTrusted && this.registry.get(entry.key) === entry && entry.state === 'open'
      && entry.opened?.kind === (field === 'definitionSource' ? 'design' : 'simulation') && entry.runId === runId && entry.connection === connection
      && client.connection === connection && this.services.current(entry.rootKey) === client
      && inRoot(source.path) && !this.dirtySources(entry).length && !edited();
    if (edited()) {
      return t('{0} has unsaved edits. Revert them, or save the file and run the simulation again.', source.path);
    }
    if (!current()) {
      return blocked;
    }
    try {
      const action = field === 'definitionSource' ? 'definition' : 'source';
      const bytes = await verifiedBytes(source, runId, async (offset) => {
        const response = await client.request<DetailResult>('results.detail', { runId, itemId, [action]: true, offset });
        if (current() && response.changed) {
          this.invalidate(entry, response.changed.reason);
        }
        return response;
      }, current);
      if (!bytes || !current()) {
        return blocked;
      }
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (text.includes('\0')) {
        return unavailable;
      }
      const base = detailUri(entry, itemId, source.path);
      const uri = base.with({ path: '/' + source.path, query: base.query + '&source=' + randomUUID() });
      let shown = false;
      this.pendingSources.set(uri.toString(), text);
      if (coverage) {
        this.previews.set(uri.toString(), { uri, target: file, path: source.path, folder, watcher: this.watchSource(file) });
      }
      try {
        const doc = await vscode.workspace.openTextDocument(uri);
        if (!current() || !this.pendingSources.has(uri.toString())) {
          return blocked;
        }
        if (line >= doc.lineCount || (!firstError && !doc.lineAt(line).text.trim())) {
          return unavailable;
        }
        // TextDecoder removes the initial BOM. The simulator counts those three bytes.
        const bom = line === 0 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
        const column = utf16Column(doc.lineAt(line).text, source.column, bom);
        const start = new vscode.Position(line, column ?? 0);
        await vscode.window.showTextDocument(doc, { preview: true, selection: new vscode.Range(start, start) });
        if (!current() || doc.isClosed || !this.pendingSources.has(uri.toString())) {
          return blocked;
        }
        shown = true;
        if (firstError && column !== undefined) {
          this.showProblem(entry, uri, start);
        }
        if (source.column && column === undefined) {
          return t('The reported byte column could not be verified. Showing the start of the line.');
        }
        return undefined;
      } finally {
        this.pendingSources.delete(uri.toString());
        if (coverage && !shown) {
          this.closePreview(uri);
        }
      }
    } catch (error) {
      if (current() && error instanceof ServiceError) {
        const rejected = error.body.path;
        if (rejected && error.body.lineDirective) {
          return t('{0} contains a `line directive, so the result can give a position the name of another file. No RTL is opened (MAP-01).', rejected);
        }
        if (coverage && rejected && !sourcesOf(entry).includes(rejected)) {
          // Only the RTL failed its check. The counts and their comparisons stay valid.
          this.expirePreviews(vscode.Uri.joinPath(folder.uri, rejected));
          return error.code === 'LIMIT_EXCEEDED'
            ? t('{0} exceeds the size limit. Check kirimasim.maxFileMegabytes and reopen the result.', rejected)
            : t('{0} differs from the file that was simulated. Run the simulation again to open RTL from its coverage.', rejected);
        }
        // A request or response can also exceed the IPC limit without a file change.
        if (error.code === 'LIMIT_EXCEEDED' && error.body.path === source.path) {
          const reason = t('The source file exceeds the size limit. Check kirimasim.maxFileMegabytes and reopen the result.');
          this.invalidate(entry, reason);
          return reason;
        }
        if (['STALE_REFERENCE', 'REFUSED', 'INVALID_INPUT', 'INCOMPLETE'].includes(error.code)) {
          this.invalidate(entry, unavailable);
        }
      }
      return unavailable;
    }
  }

  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const q = new URLSearchParams(uri.query);
    if (q.has('source')) {
      return this.pendingSources.get(uri.toString()) ?? t('Source preview expired. Use Go to Source again after checking the inputs.');
    }
    const entry = this.registry.get(q.get('run') ?? '');
    const itemId = q.get('item') ?? '';
    const closed = () => t('This run was closed or opened again. Open the item again from the view.') + '\n';
    const disconnected = () => t('The connection to the reader service was lost. Reopen the results to read them again.') + '\n';
    if (!entry || !entry.opened || entry.runId !== q.get('runId') || String(entry.connection ?? '') !== q.get('conn')) {
      return closed();
    }
    const client = this.services.current(entry.rootKey);
    if (!client || client.connection !== entry.connection) {
      return disconnected();
    }
    // Recheck after either outcome. A pending request can fail just after a
    // disconnect notification, or succeed just after the same entry was reloaded.
    const opened = entry.opened;
    const stale = () => {
      if (this.registry.get(entry.key) !== entry || entry.opened !== opened) {
        return closed();
      }
      return this.services.current(entry.rootKey) !== client ? disconnected() : undefined;
    };
    const logPreview = q.get('log') === '1';
    const attempt = this.previews.get(uri.toString());
    const expired = () => t('Attempt log preview expired. Check the file and choose Preview Attempt Log again.');
    const logBlocked = () => opened.kind === 'execution'
      ? t('The run record or log changed. Reopen the run before reading its output.')
      : t('The regression changed or has unsaved edits. Reopen it before reading the log.');
    if (logPreview && (entry.state !== 'open' || this.dirtySources(entry).length)) {
      return logBlocked();
    }
    if (logPreview && opened.kind !== 'execution' && (!attempt || opened.kind !== 'regression')) {
      return expired();
    }
    let detail: DetailResult | undefined;
    try {
      if (logPreview && opened.kind === 'execution') {
        const stream = streams(opened).find((s) => s.itemId === itemId);
        if (!stream) {
          return closed();
        }
        const runId = entry.runId;
        return await streamText(stream, runId, async (offset) => {
          const block = await client.request<DetailResult>('results.detail', { runId, itemId, log: true, offset });
          if (!stale() && block.changed) {
            this.invalidate(entry, block.changed.reason);
          }
          return block;
        }, () => !stale() && entry.state === 'open' && !this.dirtySources(entry).length, t, opened.state === 'endUnconfirmed');
      }
      if (opened.kind === 'design' && isObject(opened.result) && typeof opened.result.path === 'string') {
        const runId = entry.runId;
        detail = await readDesignDetail(runId, itemId, opened.result.path,
          (offset) => client.request<DetailResult>('results.detail', { runId, itemId,
            ...(offset === undefined ? {} : { designBlock: true, offset }) }),
          () => !stale() && entry.state === 'open');
      } else {
        detail = await client.request<DetailResult>('results.detail', { runId: entry.runId, itemId, ...(logPreview ? { log: true } : {}) });
      }
    } catch (error) {
      if (logPreview && !stale() && entry.state === 'open' && error instanceof ServiceError
          && ['STALE_REFERENCE', 'INCOMPLETE', 'REFUSED', 'LIMIT_EXCEEDED'].includes(error.code)) {
        // A failed file check can precede its watcher event. Retire existing previews too.
        if (opened.kind === 'execution' && error.body.path && sourcesOf(entry).includes(error.body.path)) {
          this.invalidate(entry, t('The saved log could not be verified. Reopen the run to check again.'));
          return logBlocked();
        }
        if (attempt && (error.body.path === attempt.path || error.body.field === 'directory')) {
          // Keep this request's error visible and leave other attempts alone.
          this.expirePreviews(attempt.target, uri.toString());
          if (error.body.logConflict === 'attempt') {
            return t('Another attempt shares this output.log. Restore separate logs before previewing.');
          }
          if (error.body.logConflict === 'input') {
            return t('This output.log is a hard link to a regression input. Restore the original log before previewing.');
          }
        }
      }
      const e = error instanceof ServiceError ? `${error.code}: ${error.message}` : String(error);
      return stale() ?? (t('The details could not be read: {0}', e) + '\n');
    }
    const unavailable = stale();
    if (unavailable) {
      return unavailable;
    }
    if (detail?.changed && entry.state === 'open') {
      this.invalidate(entry, detail.changed.reason);
    }
    if (!detail || (opened.kind === 'design' && !Array.isArray(detail.ports))) {
      return t('The design details could not be verified. Reopen the result and try again.');
    }
    const extra: string[] = [];
    const dirty = this.dirtySources(entry);
    if (logPreview) {
      if (dirty.length || detail.changed || entry.state !== 'open') {
        return logBlocked();
      }
      const log = detail.log;
      if (!attempt || this.previews.get(uri.toString()) !== attempt || detail.itemId !== itemId
          || detail.runId !== entry.runId || !isObject(log) || log.path !== attempt.path || typeof log.text !== 'string') {
        return expired();
      }
      return [logText(attempt.path), t('Origin: {0}', detail.origin),
        ...(log.originalMissing ? [t('This log belongs to a diagnostic rerun. The original result was not loaded.')] : []),
        t('Log provenance unverified. This preview shows the current file on disk.'),
        t('Common credential values are masked. Treat this output as private.'),
        ...(log.truncated ? [t('Only the first 96 KiB are shown.')] : []), '', logText(log.text)].join('\n');
    }
    let shown: { [key: string]: unknown } = detail;
    if (dirty.length) {
      extra.push(t('UNSAVED EDITS: {0}. The evidence is withheld until the file is saved and the results are reopened.', dirty.join(', ')), '');
    }
    if (dirty.length || entry.state === 'changed' || detail.changed) {
      const { trace: _trace, vcd: _vcd, directory: _directory, ...rest } = detail;
      shown = rest;
    }
    if (entry.state === 'changed' && !detail.changed) {
      extra.push(t('CHANGED: {0}', entry.note ?? ''), '');
    }
    const view = { kind: entry.opened.kind, path: entry.path, rootName: entry.rootName, opened: entry.opened };
    return detailDocument(view, shown, t, extra);
  }

  dispose(): void {
    this.logWatcher?.dispose();
    for (const preview of this.previews.values()) {
      preview.watcher?.dispose();
    }
    this.previews.clear();
    this.problems.dispose();
    this.changed.dispose();
  }
}
