// The schematic of one instance (P14 M1). The reader sends a checked graph, the page draws it,
// and every click goes through the checks of Go to Source.

import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { readSchematic, Schematic } from './design';
import { DetailsProvider } from './details';
import { DetailResult, isObject, ServiceError } from './protocol';
import { RunEntry, RunRegistry } from './runs';
import { Services } from './services';
import { noLinks } from './text';
import type { Node } from './views';

const t = vscode.l10n.t;

/** Larger graphs are hard to read, and their layout can take a minute (P14 M0). */
export const LIMIT = { nodes: 500, edges: 1200 };

interface Shown {
  entry: RunEntry;
  runId: string;
  connection: number;
  itemId: string;
  data: Schematic;
  /** The number of the request that the page answers. */
  request: number;
}

const ENDS = ['drawn', 'failed', 'timeout', 'cancelled', 'empty', 'asked'] as const;

/** What the page reports about the request that it answers. */
export interface Drawn {
  type: typeof ENDS[number];
  itemId: string;
  nodes?: number;
  edges?: number;
  ms?: number;
  reason?: string;
}

export class SchematicView implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private shown?: Shown;
  private ready = false;
  private request = 0;
  private stale = false;
  private readonly ended = new vscode.EventEmitter<Drawn>();
  readonly onDidEnd = this.ended.event;

  constructor(private readonly extension: vscode.Uri, private readonly registry: RunRegistry,
    private readonly services: Services, private readonly details: DetailsProvider,
    private readonly invalidate: (entry: RunEntry, reason: string) => void) {
    registry.onChange(() => this.refresh());
  }

  get current(): Shown | undefined {
    return this.shown;
  }

  async open(node: Extract<Node, { type: 'item' }>): Promise<void> {
    await this.show(node.entry, node.runId, node.connection, node.item.itemId);
  }

  private async show(entry: RunEntry, runId: string, connection: number, itemId: string, fromPage = false): Promise<void> {
    const request = ++this.request;
    const client = this.services.current(entry.rootKey);
    const result = entry.opened?.result;
    const live = () => vscode.workspace.isTrusted && this.usable(entry, runId, connection)
      && this.services.current(entry.rootKey) === client;
    if (!client || !live() || !isObject(result) || typeof result.path !== 'string') {
      return this.warn(this.changedText());
    }
    let data: Schematic | undefined;
    try {
      data = await readSchematic(runId, itemId, result.path, async (offset) => {
        const block = await client.request<DetailResult>('results.detail', { runId, itemId, schematic: true, offset });
        if (live() && block.changed) {
          this.invalidate(entry, block.changed.reason);
        }
        return block;
      }, live);
    } catch (error) {
      return request === this.request ? this.warn(t('The schematic could not be read: {0}',
        error instanceof ServiceError ? `${error.code}: ${error.message}` : String(error))) : undefined;
    }
    if (request !== this.request) {
      return; // Another instance was chosen while this one was read.
    }
    if (!data || !live()) {
      return this.warn(this.changedText());
    }
    this.shown = { entry, runId, connection, itemId, data, request };
    this.stale = false;
    const panel = this.panel ?? this.create();
    panel.title = noLinks(t('Schematic · {0}', data.path[data.path.length - 1].label));
    if (!fromPage) { // There the panel is in view, and revealing it would take the focus off the pressed element.
      panel.reveal(undefined, false);
    }
    this.post();
  }

  private usable(entry: RunEntry, runId: string, connection: number): boolean {
    return this.registry.get(entry.key) === entry && entry.state === 'open' && entry.opened?.kind === 'design'
      && entry.runId === runId && entry.connection === connection;
  }

  private changedText(): string {
    return t('The inspection changed or was closed. Reopen it and open the schematic again.');
  }

  private warn(message: string): void {
    void vscode.window.showWarningMessage(noLinks(message));
  }

  private create(): vscode.WebviewPanel {
    const at = (...parts: string[]) => vscode.Uri.joinPath(this.extension, ...parts);
    const panel = vscode.window.createWebviewPanel('kirimasim.schematic', t('Schematic'), vscode.ViewColumn.Active, {
      enableScripts: true, retainContextWhenHidden: true,
      localResourceRoots: [at('media', 'schematic'), at('node_modules', 'elkjs', 'lib')],
    });
    this.panel = panel;
    this.ready = false;
    const { webview } = panel;
    const uri = (...parts: string[]) => webview.asWebviewUri(at(...parts));
    const nonce = randomBytes(16).toString('hex');
    const text = (value: string) => value.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const button = (id: string, label: string, sign: string) =>
      `<button id="${id}" title="${text(label)}" aria-label="${text(label)}">${sign}</button>`;
    webview.html = `<!DOCTYPE html>
<html lang="${text(vscode.env.language)}"><head><meta charset="utf-8"><title>${text(t('Schematic'))}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; worker-src blob:; connect-src ${webview.cspSource}; style-src ${webview.cspSource};">
<link rel="stylesheet" href="${uri('media', 'schematic', 'page.css')}"></head>
<body data-worker="${uri('node_modules', 'elkjs', 'lib', 'elk-worker.min.js')}">
<header><nav id="path" aria-label="${text(t('Path of the instance'))}"></nav><span id="counts"></span>
<input id="find" type="search" spellcheck="false" disabled placeholder="${text(t('Find a node'))}" aria-label="${text(t('Find a node'))}"><span id="found" role="status"></span>
<div class="tools">${button('out', t('Zoom Out'), '−')}${button('in', t('Zoom In'), '+')}${button('fit', t('Show Everything'), text(t('Fit')))}</div></header>
<div id="stale" role="alert" hidden></div>
<main><svg id="drawing" role="group" aria-label="${text(t('Schematic'))}"></svg>
<div id="notice" role="status" hidden><div id="text"></div><button id="action" hidden></button></div></main>
<script nonce="${nonce}" src="${uri('node_modules', 'elkjs', 'lib', 'elk-api.js')}"></script>
<script nonce="${nonce}" src="${uri('media', 'schematic', 'graph.js')}"></script>
<script nonce="${nonce}" src="${uri('media', 'schematic', 'layout.js')}"></script>
<script nonce="${nonce}" src="${uri('media', 'schematic', 'canvas.js')}"></script>
<script nonce="${nonce}" src="${uri('media', 'schematic', 'page.js')}"></script>
</body></html>`;
    webview.onDidReceiveMessage((message: unknown) => void this.receive(message));
    panel.onDidDispose(() => {
      this.panel = undefined;
      this.shown = undefined;
      this.request++;
    });
    return panel;
  }

  /** Send the current graph, as soon as the page can receive it. */
  private post(): void {
    if (!this.ready || !this.panel || !this.shown) {
      return;
    }
    const { graph, path } = this.shown.data;
    const nodes = graph.nodes.length;
    const edges = graph.edges.length;
    const omitted = Object.entries(graph.omitted).map(([why, count]) => `${why} ${count}`).join(', ');
    void this.panel.webview.postMessage({
      type: 'show', request: this.shown.request, path: path.map((step) => step.label),
      graph,
      texts: {
        counts: t('{0} nodes · {1} edges', nodes, edges) + (omitted ? ' · ' + t('Not drawn: {0}', omitted) : ''),
        omitted: omitted ? t('These processes drive nothing in the drawing, or only at the start or the end.')
          + (graph.omitted.switch ? ' ' + t('switch counts the switches that pass signals both ways, such as tran.') : '') : undefined,
        large: nodes > LIMIT.nodes || edges > LIMIT.edges
          ? t('This module has {0} nodes and {1} edges. The drawing can take a minute and be hard to read.', nodes, edges) : undefined,
        empty: t('Nothing to draw. This module has no ports, instances or logic.'),
        placing: t('Placing the nodes…'), cancel: t('Cancel'), cancelled: t('The drawing was cancelled.'),
        timeout: t('The layout took longer than 60 seconds and was stopped.'),
        drawAgain: t('Draw Again'), drawAnyway: t('Draw Anyway'), open: t('Open This Instance'), bits: t('bits'),
        noPosition: t('No position in the source'), noMatch: t('No match'),
        incomplete: t('Inputs can be missing, because the process uses class objects.'),
      },
    });
  }

  private refresh(): void {
    if (this.shown && !this.stale && !this.usable(this.shown.entry, this.shown.runId, this.shown.connection)) {
      this.stale = true;
      this.tellStale();
    }
  }

  private tellStale(): void {
    void this.panel?.webview.postMessage({ type: 'stale', text: this.changedText() });
  }

  /** The page can only name a node or a step of what it was sent. */
  async receive(message: unknown): Promise<void> {
    if (!isObject(message)) {
      return;
    }
    if (message.type === 'ready') {
      this.ready = true;
      this.post();
      if (this.stale) {
        this.tellStale();
      }
      return;
    }
    const shown = this.shown;
    if (!shown) {
      return;
    }
    const { entry, runId, connection, itemId, data } = shown;
    const end = ENDS.find((type) => type === message.type);
    if (end) {
      if (message.request !== shown.request) {
        return;
      }
      const reason = typeof message.reason === 'string' ? message.reason : undefined;
      if (end === 'failed') {
        void this.panel?.webview.postMessage({ type: 'notice', text: t('The schematic could not be drawn: {0}', reason ?? '') });
      }
      const count = (value: unknown) => typeof value === 'number' ? value : undefined;
      this.ended.fire({ type: end, itemId, nodes: count(message.nodes), edges: count(message.edges),
        ms: count(message.ms), reason });
      return;
    }
    const step = message.type === 'up' && typeof message.index === 'number' ? data.path[message.index] : undefined;
    const index = typeof message.node === 'number' ? message.node : -1;
    const node = data.graph.nodes[index];
    if (message.type === 'open' || step) {
      const target = step?.itemId ?? node?.itemId;
      if (target) {
        await this.show(entry, runId, connection, target, true);
      }
    } else if (message.type === 'source' && node) {
      await this.source(shown, index);
    }
  }

  private async source({ entry, runId, connection, itemId, data }: Shown, index: number): Promise<void> {
    const node = data.graph.nodes[index];
    const place = node.location;
    if (!place) {
      return this.warn(t('{0} has no position in the source.', node.name));
    }
    if (!Object.hasOwn(data.sources, place.file)) {
      return this.warn(t('{0}, line {1} is not one of the checked inputs of this inspection. No RTL is opened by guessing (MAP-01).',
        place.file, place.line));
    }
    // Keep the drawing in view, so that one node after another can be looked up.
    const viewColumn = this.panel?.viewColumn === vscode.ViewColumn.One ? vscode.ViewColumn.Two : vscode.ViewColumn.One;
    const reason = await this.details.showSource({ type: 'schematic', entry, runId, connection, itemId, node: index,
      target: { path: place.file, line: place.line, column: place.column, sha256: data.sources[place.file] } },
    { viewColumn, preserveFocus: true });
    if (reason) {
      this.warn(reason);
    }
  }

  /** ENV-08: nothing of a removed folder stays open. */
  release(rootKey: string): void {
    if (this.shown?.entry.rootKey === rootKey) {
      this.panel?.dispose();
    }
  }

  dispose(): void {
    this.panel?.dispose();
    this.ended.dispose();
  }
}
