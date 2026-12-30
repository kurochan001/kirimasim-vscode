// Read-only documents with the details of an item, including the trace table (UI-02).
// The details are requested again each time the document is shown, and when an input gains or
// loses unsaved edits, so the service checks the inputs just before evidence is used (RUN-05).

import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { PlaceNode, placePath, placeText } from './errorPlaces';
import { readDesignDetail } from './design';
import { detailDocument, partialMeasurements } from './format';
import { instanceOf, LineMark, lineMarks, MarkStatus, PLACED, sameSource } from './marks';
import { DetailResult, isObject, Json, ListItem, ListResult, ServiceError } from './protocol';
import { RunEntry, RunRegistry, sourcesOf } from './runs';
import { logText, streams, streamText, utf16Column, verifiedBytes } from './records';
import type { Node } from './views';
import type { ServiceClient } from './client';
import { folderPath, matchEditor, Services } from './services';

export const DETAIL_SCHEME = 'kirimasim-detail';
const t = vscode.l10n.t;
/** Pages of 500 measurements to read for the marks of one preview. */
const MARK_PAGES = 20;

/** A bar before the line and in the overview ruler. The text after the line says the same without the color. */
function markStyle(color?: string): vscode.TextEditorDecorationType {
  const bar = color && new vscode.ThemeColor(color);
  return vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    ...(bar ? { borderStyle: 'solid', borderWidth: '0 0 0 3px', borderColor: bar,
      overviewRulerColor: bar, overviewRulerLane: vscode.OverviewRulerLane.Left } : {}),
    after: { margin: '0 0 0 3em', color: new vscode.ThemeColor('editorCodeLens.foreground') },
  });
}

/** A node of a schematic, with the recorded input that the reader named for it. */
export interface SchematicSource {
  type: 'schematic';
  entry: RunEntry;
  runId: string;
  connection: number;
  itemId: string;
  node: number;
  target: { path: string; line: string; column: string; sha256: string };
}

/** `log` is true for a stream of a run, or names the log of an attempt. */
export function detailUri(entry: RunEntry, itemId: string, label: string, log: boolean | string = false): vscode.Uri {
  // The connection is part of the address: a new service numbers its runs from r1 again.
  const query = new URLSearchParams({ run: entry.key, conn: String(entry.connection ?? ''), runId: entry.runId ?? '', item: itemId });
  if (log) {
    // A new request must await the reader even if an earlier preview is still open.
    query.set('log', '1');
    query.set('preview', randomUUID());
    if (typeof log === 'string') {
      label += ` ${log}`;
    }
  }
  return vscode.Uri.from({ scheme: DETAIL_SCHEME, path: `/${label.replace(/[\\/]/g, '_')}.txt`, query: query.toString() });
}

export class DetailsProvider implements vscode.TextDocumentContentProvider {
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changed.event;
  // Supply checked bytes only to a preview created by Go to Source. A URI by
  // itself never authorizes another file read, even when a tab is restored.
  private readonly places = new Map<string, PlaceNode>();
  private readonly pendingSources = new Map<string, string>();
  // Attempt logs, and RTL opened from coverage. Their files are not inputs of the result.
  private readonly previews = new Map<string, {
    uri: vscode.Uri; files: Array<{ name: string; path: string; target: vscode.Uri }>; folder: vscode.WorkspaceFolder;
    watcher?: vscode.Disposable; marks?: LineMark[];
  }>();
  private readonly styles: Record<MarkStatus, vscode.TextEditorDecorationType> = {
    covered: markStyle('charts.green'), partial: markStyle('charts.yellow'), zero: markStyle('charts.red'), neutral: markStyle(),
  };
  // An editor that was hidden comes back without its decorations.
  private readonly editors = vscode.window.onDidChangeVisibleTextEditors((editors) => this.paint(editors));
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

  /** The marks of an open preview, for tests. VS Code cannot return decorations. */
  marks(uri: vscode.Uri): LineMark[] | undefined {
    return this.previews.get(uri.toString())?.marks;
  }

  private paint(editors: readonly vscode.TextEditor[] = vscode.window.visibleTextEditors): void {
    for (const editor of editors) {
      const marks = this.previews.get(editor.document.uri.toString())?.marks;
      for (const status of marks ? Object.keys(this.styles) as MarkStatus[] : []) {
        editor.setDecorations(this.styles[status], marks!.filter((mark) => mark.status === status && mark.line <= editor.document.lineCount)
          .map(({ line, text, details }) => ({
            range: editor.document.lineAt(line - 1).range,
            hoverMessage: new vscode.MarkdownString().appendCodeblock(details.join('\n'), 'text'),
            renderOptions: { after: { contentText: text } },
          })));
      }
    }
  }

  /** UI-06: the measurements of the selected instance beside the lines of its checked source. */
  private async mark(uri: vscode.Uri, client: ServiceClient, entry: RunEntry, runId: string, selected: ListItem,
    current: () => boolean): Promise<string | undefined> {
    const items: ListItem[] = [];
    let complete = true;
    const instance = instanceOf(selected);
    for (const view of instance ? PLACED.filter((name) => entry.opened?.viewCounts?.[name]) : []) {
      let cursor: string | null = null;
      for (let page = 0; page < MARK_PAGES && (cursor || !page); page++) {
        let result: ListResult;
        try {
          result = await client.request<ListResult>('results.list', { runId, view,
            filter: { instance: instance as string, file: selected.file as string }, limit: 500, ...(cursor ? { cursor } : {}) });
        } catch (error) {
          if (!(error instanceof ServiceError)) {
            throw error;
          }
          return current() ? t('The counts of the lines could not be read: {0}', error.message) : undefined;
        }
        if (!current()) {
          return undefined;
        }
        items.push(...result.items.filter((item) => sameSource(item, selected)));
        cursor = result.next;
      }
      complete &&= !cursor;
    }
    const preview = this.previews.get(uri.toString());
    if (!preview || !items.length) {
      return undefined;
    }
    preview.marks = lineMarks(items, selected, partialMeasurements(entry.opened, t), t);
    this.paint();
    return complete ? undefined : t('The instance has too many measurements. Lines without counts may have some.');
  }

  closePreview(uri: vscode.Uri): void {
    this.pendingSources.delete(uri.toString());
    this.places.delete(uri.toString());
    this.previews.get(uri.toString())?.watcher?.dispose();
    if (this.previews.get(uri.toString())?.marks) {
      for (const editor of vscode.window.visibleTextEditors.filter(({ document }) => document.uri.toString() === uri.toString())) {
        Object.values(this.styles).forEach((style) => editor.setDecorations(style, []));
      }
    }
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
      const match = matchEditor(file, attempt.folder);
      if (key !== except && attempt.files.some(({ target }) => match(target))) {
        this.closePreview(attempt.uri);
        this.refresh(attempt.uri);
      }
    }
  }

  /** `directory` is that of the attempt, and `names` are its logs in the order to show. */
  async showAttemptLog(entry: RunEntry, uri: vscode.Uri, directory: string, names: string[]): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.find((f) => f.uri.toString() === entry.rootKey);
    if (!folder) {
      return;
    }
    const files = names.map((name) => {
      const relative = path.posix.join(directory, name);
      return { name, path: relative, target: vscode.Uri.joinPath(folder.uri, relative) };
    });
    const opened = entry.opened;
    const current = () => vscode.workspace.isTrusted && entry.state === 'open'
      && this.registry.get(entry.key) === entry && entry.opened === opened
      && files.every(({ target }) => vscode.workspace.getWorkspaceFolder(target)?.uri.toString() === entry.rootKey
        && !vscode.workspace.textDocuments.some((d) => d.isDirty && matchEditor(d.uri, folder)(target)));
    if (!current() || this.dirtySources(entry).length) {
      void vscode.window.showWarningMessage(t('Check the regression and log for changes or unsaved edits before previewing.'));
      return;
    }
    const key = uri.toString();
    // One workspace watcher while previews exist, independent of the number of attempts.
    if (!this.logWatcher) {
      this.logWatcher = vscode.workspace.createFileSystemWatcher('**/*.log');
      this.logWatcher.onDidChange(this.expirePreviews, this);
      this.logWatcher.onDidDelete(this.expirePreviews, this);
      this.logWatcher.onDidCreate(this.expirePreviews, this);
    }
    this.previews.set(key, { uri, files, folder });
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

  /** Fetch the full message on demand. Restoring a tab cannot authorize another file read. */
  async showPlace(node: PlaceNode): Promise<void> {
    const { entry, item } = node;
    if (this.registry.get(entry.key) !== entry || entry.runId !== node.runId || entry.connection !== node.connection) {
      return;
    }
    const base = detailUri(entry, item?.itemId ?? 'errorPlaces', t('Error location {0}', node.place.index + 1));
    const uri = base.with({ query: base.query + '&place=' + randomUUID() });
    const folder = vscode.workspace.workspaceFolders?.find((f) => f.uri.toString() === entry.rootKey);
    if (!folder) {
      return;
    }
    const relative = placePath(node);
    const target = vscode.Uri.joinPath(folder.uri, relative);
    const key = uri.toString();
    this.places.set(key, node);
    if (item) {
      this.previews.set(key, { uri, folder, files: [{ name: relative, path: relative, target }], watcher: this.watchSource(target) });
    }
    try {
      const doc = await vscode.workspace.openTextDocument(uri);
      if (this.places.has(key)) {
        await vscode.window.showTextDocument(doc, { preview: true });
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

  /**
   * The first error of an attempt or a selected place. A regression has no source hashes, so the reader
   * offers every file that the name can mean, and the tab says that the file is only the current one.
   */
  async showErrorSource(node: Extract<Node, { type: 'item' }> | PlaceNode): Promise<string | undefined> {
    const { entry, runId, connection } = node;
    const client = this.services.current(entry.rootKey);
    if (!client || client.connection !== connection || entry.runId !== runId || entry.state !== 'open') {
      return t('This run was closed or opened again. Open the item again from the view.');
    }
    let found: Array<{ [key: string]: unknown }>;
    try {
      const itemId = node.item?.itemId ?? 'errorPlaces';
      const detail = await client.request<DetailResult>('results.detail', { runId, itemId, sources: true,
        ...(node.type === 'place' ? { place: node.place } : {}) });
      if (detail.changed) {
        this.invalidate(entry, detail.changed.reason);
        return t('The regression changed or has unsaved edits. Reopen it before opening its files.');
      }
      found = Array.isArray(detail.sources) ? detail.sources.filter(isObject) : [];
    } catch (error) {
      if (!(error instanceof ServiceError)) {
        throw error;
      }
      const { body } = error;
      if (node.type === 'place') {
        return error.code === 'REFUSED' ? t('REFUSED · The file or source position is outside the permitted inputs.')
          : error.code === 'UNRESOLVED_SOURCE' ? t('No checked input or current attempt file matches this location.')
            : t('Check the result and select the error location again.');
      }
      return body.lineDirective && body.path
        ? t('{0} contains a `line directive, so the result can give a position the name of another file. No RTL is opened (MAP-01).', body.path)
        : error.code === 'REFUSED' ? t('The first error names a file outside the workspace folder. It is not opened.')
          : error.code === 'UNRESOLVED_SOURCE' ? t('The file of the first error was not found in the directories between the attempt and the workspace folder.')
            : t('The file of the first error cannot be read: {0}', body.message);
    }
    const choice = found.length < 2 ? found[0] : (await vscode.window.showQuickPick(
      found.map((source) => ({ label: String(source.path), source })),
      { title: node.type === 'place' ? t('Which file matches this error location?')
        : t('Several files fit the name in the first error. Which one was used?') }))?.source;
    return choice && this.showSource(node, { chosen: choice });
  }

  /** Open the exact input bytes in a read-only editor without following a path from JSON. */
  async showSource(node: Extract<Node, { type: 'item' | 'firstError' }> | SchematicSource | PlaceNode,
    { chosen, ...show }: vscode.TextDocumentShowOptions & { chosen?: { [key: string]: unknown } } = {}): Promise<string | undefined> {
    const { entry, runId, connection } = node;
    const client = this.services.current(entry.rootKey);
    const folder = vscode.workspace.workspaceFolders?.find((f) => f.uri.toString() === entry.rootKey);
    const firstError = node.type === 'firstError';
    const schematic = node.type === 'schematic';
    // Neither a covered file nor the source of an attempt is an input of the open result.
    const place = node.type === 'place';
    const attempt = !!chosen && (!place || !!node.item);
    const separate = place || (node.type === 'item' && node.kind !== 'design');
    const itemId = firstError ? 'firstError' : schematic ? node.itemId : node.item?.itemId ?? 'errorPlaces';
    const field = firstError || (place && !attempt) ? 'firstErrorSource' as const : schematic ? 'nodeSource' as const : chosen ? 'attemptSource' as const
      : separate ? 'coverageSource' as const : 'definitionSource' as const;
    const target = firstError ? entry.opened?.firstErrorSource : schematic ? node.target : chosen ?? node.item?.[field];
    const blocked = t('The run or its inputs changed or have unsaved edits. Check the files and reopen the result.');
    const unavailable = t('The recorded source or line could not be verified. Check the reported location.');
    if (!folder || !client || !isObject(target) || typeof target.path !== 'string' || typeof target.line !== 'string'
        || (target.column !== undefined && typeof target.column !== 'string')
        || typeof target.sha256 !== 'string' || (!separate && !sourcesOf(entry).includes(target.path))) {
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
    const edited = () => separate
      && vscode.workspace.textDocuments.some((d) => d.isDirty && matchEditor(d.uri, folder)(file));
    const selected = place && node.item ? vscode.Uri.joinPath(folder.uri, placePath(node)) : undefined;
    const current = () => vscode.workspace.isTrusted && this.registry.get(entry.key) === entry && entry.state === 'open'
      && (!selected || (vscode.workspace.getWorkspaceFolder(selected)?.uri.toString() === entry.rootKey
        && !vscode.workspace.textDocuments.some((d) => d.isDirty && matchEditor(d.uri, folder)(selected))))
      && entry.opened?.kind === (field === 'definitionSource' || schematic ? 'design' : attempt ? 'regression' : 'simulation') && entry.runId === runId && entry.connection === connection
      && client.connection === connection && this.services.current(entry.rootKey) === client
      && inRoot(source.path) && !this.dirtySources(entry).length && !edited();
    if (edited()) {
      return chosen ? t('{0} has unsaved edits. Save or revert them first.', source.path) : t('{0} has unsaved edits. Revert them, or save the file and run the simulation again.', source.path);
    }
    if (!current()) {
      return blocked;
    }
    try {
      const action: Record<string, Json> = schematic ? { node: node.node } : field === 'definitionSource' ? { definition: true } : { source: true };
      const bytes = await verifiedBytes(source, runId, async (offset) => {
        const response = await client.request<DetailResult>('results.detail', { runId, itemId, ...action, offset,
          ...(place ? { place: node.place } : {}), ...(attempt ? { path: source.path } : {}) });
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
      const { dir, name, ext } = path.posix.parse(source.path);
      const title = attempt ? path.posix.join(dir, `${name} (${t('provenance unverified')})${ext}`) : source.path;
      const uri = base.with({ path: '/' + title, query: base.query + '&source=' + randomUUID() });
      let shown = false;
      this.pendingSources.set(uri.toString(), text);
      if (separate) {
        this.previews.set(uri.toString(), { uri, files: [{ name: source.path, path: source.path, target: file }], folder, watcher: this.watchSource(file) });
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
        await vscode.window.showTextDocument(doc, { ...show, preview: true, selection: new vscode.Range(start, start) });
        if (!current() || doc.isClosed || !this.pendingSources.has(uri.toString())) {
          return blocked;
        }
        shown = true;
        if (firstError && column !== undefined) {
          this.showProblem(entry, uri, start);
        }
        const incomplete = field === 'coverageSource' && node.type === 'item'
          ? await this.mark(uri, client, entry, runId, node.item, () => current() && !doc.isClosed) : undefined;
        if (source.column && column === undefined) {
          return t('The reported byte column could not be verified. Showing the start of the line.');
        }
        return incomplete;
      } finally {
        this.pendingSources.delete(uri.toString());
        if (separate && !shown) {
          this.closePreview(uri);
        }
      }
    } catch (error) {
      if (current() && error instanceof ServiceError) {
        const rejected = error.body.path;
        if (rejected && error.body.lineDirective) {
          return t('{0} contains a `line directive, so the result can give a position the name of another file. No RTL is opened (MAP-01).', rejected);
        }
        if (rejected && !sourcesOf(entry).includes(rejected)) {
          // Only an RTL file outside the evidence failed its check. The result itself stays valid.
          this.expirePreviews(vscode.Uri.joinPath(folder.uri, rejected));
          return chosen ? blocked : error.code === 'LIMIT_EXCEEDED'
            ? t('{0} exceeds the size limit. Check kirimasim.maxFileMegabytes and reopen the result.', rejected)
            : t('{0} differs from the file used for this run. Run it again to use Go to Source.', rejected);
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

  /** The logs of one attempt in one document. A log that cannot be read leaves the others. */
  private async attemptLogs(uri: vscode.Uri, itemId: string, entry: RunEntry, client: ServiceClient, stale: () => string | undefined,
    blocked: () => string): Promise<string> {
    const key = uri.toString();
    const attempt = this.previews.get(key);
    const expired = () => t('Attempt log preview expired. Check the file and choose Preview Attempt Log again.');
    if (!attempt || entry.opened?.kind !== 'regression') {
      return expired();
    }
    const notes = new Set<string>();
    const sections: Array<{ path: string; lines: string[] }> = [];
    for (const { name, path: relative, target } of attempt.files) {
      let detail: DetailResult;
      try {
        detail = await client.request<DetailResult>('results.detail', { runId: entry.runId as string, itemId, log: true, name });
      } catch (error) {
        const gone = stale();
        if (gone) {
          return gone;
        }
        let reason = t('The details could not be read: {0}', error instanceof ServiceError ? `${error.code}: ${error.message}` : String(error));
        if (entry.state === 'open' && error instanceof ServiceError && ['STALE_REFERENCE', 'INCOMPLETE', 'REFUSED', 'LIMIT_EXCEEDED'].includes(error.code)
            && (error.body.path === relative || error.body.field === 'directory')) {
          // A failed file check can precede its watcher event. Retire existing previews too.
          // Keep this request's error visible and leave other attempts alone.
          this.expirePreviews(target, key);
          if (error.body.logConflict === 'attempt') {
            reason = t('Another attempt shares this {0}. Restore separate logs before previewing.', name);
          } else if (error.body.logConflict === 'input') {
            reason = t('This {0} is a hard link to a regression input. Restore the original log before previewing.', name);
          }
        }
        sections.push({ path: relative, lines: [reason] });
        continue;
      }
      const gone = stale();
      if (gone) {
        return gone;
      }
      if (detail.changed && entry.state === 'open') {
        this.invalidate(entry, detail.changed.reason);
      }
      if (this.dirtySources(entry).length || detail.changed || entry.state !== 'open') {
        return blocked();
      }
      const log = detail.log;
      if (this.previews.get(key) !== attempt || detail.itemId !== itemId || detail.runId !== entry.runId || !isObject(log)
          || log.path !== relative || typeof log.text !== 'string') {
        return expired();
      }
      notes.add(t('Origin: {0}', detail.origin));
      if (log.originalMissing) {
        notes.add(t('This log belongs to a diagnostic rerun. The original result was not loaded.'));
      }
      sections.push({ path: relative, lines: [...(log.truncated ? [t('Only the first 96 KiB are shown.')] : []), '', logText(log.text)] });
    }
    if (!notes.size) {
      return sections.map(({ lines }) => lines.join('\n')).join('\n\n') + '\n';
    }
    const head = [...notes, t('Log provenance unverified. This preview shows the current file on disk.'),
      t('Common credential values are masked. Treat this output as private.')];
    if (sections.length === 1) {
      return [logText(sections[0].path), ...head, ...sections[0].lines].join('\n');
    }
    return [...head, ...sections.flatMap(({ path: relative, lines }) =>
      ['', logText(relative), '='.repeat(Math.min(100, relative.length)), ...lines.filter((line, index) => line || index).map((line) => line.trimEnd())])].join('\n') + '\n';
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
    const logBlocked = () => opened.kind === 'execution'
      ? t('The run record or log changed. Reopen the run before reading its output.')
      : t('The regression changed or has unsaved edits. Reopen it before reading the log.');
    if (logPreview && (entry.state !== 'open' || this.dirtySources(entry).length)) {
      return logBlocked();
    }
    if (logPreview && opened.kind !== 'execution') {
      return this.attemptLogs(uri, itemId, entry, client, stale, logBlocked);
    }
    let detail: DetailResult | undefined;
    try {
      if (q.has('place')) {
        const node = this.places.get(uri.toString());
        const folder = vscode.workspace.workspaceFolders?.find((f) => f.uri.toString() === entry.rootKey);
        const unavailable = t('Check the result and select the error location again.');
        if (!node || !folder) {
          return unavailable;
        }
        const target = vscode.Uri.joinPath(folder.uri, placePath(node));
        const current = () => vscode.workspace.isTrusted && !stale() && entry.state === 'open' && !this.dirtySources(entry).length
          && vscode.workspace.getWorkspaceFolder(target)?.uri.toString() === entry.rootKey
          && !vscode.workspace.textDocuments.some((doc) => doc.isDirty && matchEditor(doc.uri, folder)(target))
          && this.places.get(uri.toString()) === node;
        return await placeText(node, (offset) => client.request<DetailResult>('results.detail',
          { runId: node.runId, itemId, place: node.place, offset }), current, t) ?? unavailable;
      }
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
        detail = await client.request<DetailResult>('results.detail', { runId: entry.runId, itemId });
      }
    } catch (error) {
      if (logPreview && !stale() && entry.state === 'open' && error instanceof ServiceError
          && ['STALE_REFERENCE', 'INCOMPLETE', 'REFUSED', 'LIMIT_EXCEEDED'].includes(error.code)) {
        // A failed file check can precede its watcher event. Retire existing previews too.
        if (opened.kind === 'execution' && error.body.path && sourcesOf(entry).includes(error.body.path)) {
          this.invalidate(entry, t('The saved log could not be verified. Reopen the run to check again.'));
          return logBlocked();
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
    let shown: { [key: string]: unknown } = detail;
    if (dirty.length) {
      extra.push(t('UNSAVED EDITS: {0}. The evidence is withheld until the file is saved and the results are reopened.', dirty.join(', ')), '');
    }
    if (dirty.length || entry.state === 'changed' || detail.changed) {
      const { trace: _trace, resetPulses: _pulses, unknownReads: _reads, highClocks: _high, mayBeCanceled: _canceled,
        balancedClocks: _balanced, simulationEnds: _ends, vcd: _vcd, directory: _directory, replays: _replays,
        ...rest } = detail;
      shown = rest;
    }
    if (entry.state === 'changed' && !detail.changed) {
      extra.push(t('CHANGED: {0}', entry.note ?? ''), '');
    }
    const view = { kind: entry.opened.kind, path: entry.path, rootName: entry.rootName, opened: entry.opened };
    return detailDocument(view, shown, t, extra);
  }

  dispose(): void {
    this.editors.dispose();
    Object.values(this.styles).forEach((style) => style.dispose());
    this.logWatcher?.dispose();
    for (const preview of this.previews.values()) {
      preview.watcher?.dispose();
    }
    this.previews.clear();
    this.problems.dispose();
    this.changed.dispose();
  }
}
