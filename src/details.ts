// Read-only documents with the details of an item, including the trace table (UI-02).
// The details are requested again each time the document is shown, and when an input gains or
// loses unsaved edits, so the service checks the inputs just before evidence is used (RUN-05).

import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { detailDocument } from './format';
import { DetailResult, isObject, ServiceError } from './protocol';
import { RunEntry, RunRegistry, sourcesOf } from './runs';
import { streams, streamText, verifiedBytes } from './records';
import type { Node } from './views';
import { folderPath, Services } from './services';

export const DETAIL_SCHEME = 'kirimasim-detail';
const t = vscode.l10n.t;

export function detailUri(entry: RunEntry, itemId: string, label: string, logPreview = false): vscode.Uri {
  // The connection is part of the address: a new service numbers its runs from r1 again.
  const query = new URLSearchParams({ run: entry.key, conn: String(entry.connection ?? ''), runId: entry.runId ?? '', item: itemId });
  if (logPreview) {
    query.set('log', '1');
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

  constructor(private readonly registry: RunRegistry, private readonly services: Services,
    private readonly invalidate: (entry: RunEntry, reason: string) => void) {}

  /** Ask VS Code to read one document again, as showing an open document does not. */
  refresh(uri: vscode.Uri): void {
    this.changed.fire(uri);
  }

  /** Ask VS Code to read again every open details document of a run. */
  refreshRun(runKey: string): void {
    for (const doc of vscode.workspace.textDocuments) {
      if (doc.uri.scheme === DETAIL_SCHEME && new URLSearchParams(doc.uri.query).get('run') === runKey) {
        this.pendingSources.delete(doc.uri.toString());
        this.changed.fire(doc.uri);
      }
    }
  }

  /** Inputs with unsaved edits in an editor (RUN-05). */
  dirtySources(entry: RunEntry): string[] {
    const folder = vscode.workspace.workspaceFolders?.find((f) => f.uri.toString() === entry.rootKey);
    const root = folder ? folderPath(folder) : undefined;
    if (!root) {
      return [];
    }
    const wanted = new Set(sourcesOf(entry).map((rel) => path.resolve(root, rel)));
    return vscode.workspace.textDocuments
      .filter((d) => d.isDirty && d.uri.scheme === folder?.uri.scheme && d.uri.authority === folder.uri.authority
        && wanted.has(d.uri.fsPath))
      .map((d) => path.relative(root, d.uri.fsPath));
  }

  /** Open the exact input bytes in a read-only editor without following a path from JSON. */
  async showDefinition(node: Extract<Node, { type: 'item' }>): Promise<string | undefined> {
    const { entry, runId, connection, item } = node;
    const client = this.services.current(entry.rootKey);
    const folder = vscode.workspace.workspaceFolders?.find((f) => f.uri.toString() === entry.rootKey);
    const target = item.definitionSource;
    const blocked = t('The inspection or its inputs changed or have unsaved edits. Check the files and reopen the design.');
    const unavailable = t('The recorded source or definition line could not be verified. See the reported location in Details.');
    if (!folder || !client || !isObject(target) || typeof target.path !== 'string' || typeof target.line !== 'string'
        || typeof target.sha256 !== 'string' || !sourcesOf(entry).includes(target.path)) {
      return unavailable;
    }
    const source = { itemId: item.itemId, path: target.path, line: target.line, sha256: target.sha256 };
    const line = Number(source.line) - 1;
    if (!Number.isSafeInteger(line) || line < 0) {
      return unavailable;
    }
    const inRoot = (rel: string) =>
      vscode.workspace.getWorkspaceFolder(vscode.Uri.joinPath(folder.uri, rel))?.uri.toString() === entry.rootKey;
    const current = () => vscode.workspace.isTrusted && this.registry.get(entry.key) === entry && entry.state === 'open'
      && entry.opened?.kind === 'design' && entry.runId === runId && entry.connection === connection
      && client.connection === connection && this.services.current(entry.rootKey) === client
      && inRoot(source.path) && !this.dirtySources(entry).length;
    if (!current()) {
      return blocked;
    }
    try {
      const bytes = await verifiedBytes(source, runId, async (offset) => {
        const response = await client.request<DetailResult>('results.detail', { runId, itemId: item.itemId, definition: true, offset });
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
      const base = detailUri(entry, item.itemId, source.path);
      const uri = base.with({ path: '/' + source.path, query: base.query + '&source=' + randomUUID() });
      this.pendingSources.set(uri.toString(), text);
      try {
        const doc = await vscode.workspace.openTextDocument(uri);
        if (!current() || !this.pendingSources.has(uri.toString())) {
          return blocked;
        }
        if (line >= doc.lineCount || !doc.lineAt(line).text.trim()) {
          return unavailable;
        }
        const start = new vscode.Position(line, 0);
        await vscode.window.showTextDocument(doc, { preview: true, selection: new vscode.Range(start, start) });
        return undefined;
      } finally {
        this.pendingSources.delete(uri.toString());
      }
    } catch (error) {
      if (current() && error instanceof ServiceError && ['STALE_REFERENCE', 'REFUSED', 'INVALID_INPUT'].includes(error.code)) {
        this.invalidate(entry, unavailable);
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
    const logBlocked = () => opened.kind === 'execution'
      ? t('The run record or log changed. Reopen the run before reading its output.')
      : t('The regression changed or has unsaved edits. Reopen it before reading the log.');
    if (logPreview && (entry.state !== 'open' || this.dirtySources(entry).length)) {
      return logBlocked();
    }
    let detail: DetailResult;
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
        }, () => !stale() && entry.state === 'open' && !this.dirtySources(entry).length, t);
      }
      detail = await client.request<DetailResult>('results.detail', { runId: entry.runId, itemId, ...(logPreview ? { log: true } : {}) });
    } catch (error) {
      const e = error instanceof ServiceError ? `${error.code}: ${error.message}` : String(error);
      return stale() ?? (t('The details could not be read: {0}', e) + '\n');
    }
    const unavailable = stale();
    if (unavailable) {
      return unavailable;
    }
    if (detail.changed && entry.state === 'open') {
      this.invalidate(entry, detail.changed.reason);
    }
    const extra: string[] = [];
    const dirty = this.dirtySources(entry);
    if (logPreview) {
      if (dirty.length || detail.changed || entry.state !== 'open') {
        return logBlocked();
      }
      const log = detail.log as { path: string; text: string; truncated: boolean };
      return [log.path, ...(log.truncated ? [t('Only the first 96 KiB are shown.')] : []), '', log.text].join('\n');
    }
    let shown: { [key: string]: unknown } = detail;
    if (dirty.length) {
      extra.push(t('UNSAVED EDITS: {0}. The evidence is withheld until the file is saved and the results are reopened.', dirty.join(', ')), '');
    }
    if (dirty.length || entry.state === 'changed' || detail.changed) {
      const { trace: _trace, vcd: _vcd, ...rest } = detail;
      shown = rest;
    }
    if (entry.state === 'changed' && !detail.changed) {
      extra.push(t('CHANGED: {0}', entry.note ?? ''), '');
    }
    const view = { kind: entry.opened.kind, path: entry.path, rootName: entry.rootName, opened: entry.opened };
    return detailDocument(view, shown, t, extra);
  }

  dispose(): void {
    this.changed.dispose();
  }
}
