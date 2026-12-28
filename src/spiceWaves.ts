// The waveform panel of a SPICE result (SPICE-04). The service keeps the files open and thins the signals,
// the page draws them. This module passes on what the page asks for, after it has checked its form.
// A run that can be paused is shown while it goes on (SPICE-06), with the buttons for it.

import { randomBytes } from 'node:crypto';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { ServiceClient } from './client';
import { watchFile } from './layoutFile';
import { isObject, Json, ServiceError } from './protocol';
import { folderPath, rootKey, Services } from './services';
import { Action, ACTIONS, Change, changeText, Control, Given, lastValues, optionLines, originOf, seconds, standing } from './spiceControl';
import { probeOf } from './netlist';
import { measureRows, Measures } from './spiceMeasures';
import { noLinks } from './text';

const t = vscode.l10n.t;
const warn = (message: string) => void vscode.window.showWarningMessage(noLinks(message));

/** Reading a large file or a signal of it for the first time takes longer than other requests. */
export const READ_MS = 120_000;
const MOST_ITEMS = 32;
/** A shorter run is shown when it has ended. */
const SOON_MS = 500;

interface PlotInfo {
  file: number;
  name: string;
  title: string;
  points: number;
  signals: number;
  complex: boolean;
  /** Missing for an operating point. */
  axis?: { name: string; kind: string };
  /** What the header promises, if the file holds other points. */
  promised?: number;
}

export interface Opened {
  /** The file of a run that goes on has no digest. */
  files: Array<{ path: string; size: number; sha256?: string }>;
  notes: Array<{ kind: string; path?: string; bytes?: number; limit?: number; message?: string }>;
  plots: PlotInfo[];
}

/** The operating point, or the first point of the first plot that has one. */
export function start(plots: Opened['plots']): number {
  const lone = plots.findIndex((plot) => !plot.axis && plot.points);
  return lone >= 0 ? lone : plots.findIndex((plot) => plot.points);
}

/** kirimaspice can record device parameters in these real analyses. */
export function supportsOperating(plot: PlotInfo | undefined): boolean {
  return !!plot?.points && !plot.complex && /^(?:DC Sweep|(?:DC )?Operating Point|Transient Analysis)$/i.test(plot.name);
}

interface PlotPage {
  plot: number;
  total: number;
  signals: Array<{ name: string; kind: string }>;
  [key: string]: unknown;
}

/** What the page reports when it has drawn everything that it asked for. */
export interface WavesDrawn {
  panel: WavePanel;
  plot: number;
  signals: string[];
  begin?: number;
  end?: number;
}

/** What a panel shows: files of one folder, and the run that wrote them, if one did. */
export interface Result {
  folder: vscode.WorkspaceFolder;
  /** Relative to the folder. */
  paths: string[];
  title: string;
  /** The directory of the run, `runs/<id>`. */
  run?: string;
  /** What the record of the run says: its netlist, and the SHA-256 of the files that it wrote and read. */
  netlist?: string;
  written?: { [path: string]: string };
  read?: { [path: string]: string };
  /** The values that the run had in place of those of the netlist, and what was changed during it. */
  set?: Given;
  changes?: Change[];
  /** The signals that it recorded beside those of the netlist. */
  probe?: string[];
  /** What `.measure` gave, once the run has ended. */
  measures?: Measures;
  /** Of a run that goes on: where it stands, and what takes the requests of the user. */
  live?: { control: Control; act: (action: Action) => void };
}

/** Where the values on a schematic come from: a computed point of a plot. */
export interface PointOf {
  plot: number;
  index: number;
  /** Whether cursor A stands there. */
  cursor: boolean;
}

/** Another file has the place of one that the run wrote. */
class OtherFile extends Error {}

/** Let a new connection open the files of a result. Those of a run have to be the files that it wrote. */
export async function openResult(client: ServiceClient, { paths, written, live }: Result): Promise<Opened> {
  await client.start();
  const growing = live && { plot: live.control.plot ?? 0, points: live.control.points ?? 0 };
  const opened = await client.request<Opened>('waves.open', { paths, ...(growing ? { growing } : {}) }, READ_MS);
  const other = written && opened.files.find((file) => written[file.path] !== file.sha256);
  if (other) {
    client.dispose();
    throw new OtherFile(t('{0} is not the file that the run wrote. Run the netlist again.', other.path));
  }
  return opened;
}

const isIndex = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isDouble = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9+/]{11}=$/.test(value);

export class WavePanel implements vscode.Disposable {
  private ready = false;
  private request = 0;
  private client?: ServiceClient;
  private opened?: Opened;
  private error?: string;
  private stale?: string;
  private plot = 0;
  /** What the schematic asked for before the page could show it. Of each request the page takes the first group that it knows. */
  private asked: string[][][] = [];
  /** The last of them. If the run has no such current, another one can record it. */
  private latest: string[][] = [];
  private shownOnce = false;
  /** The page has the signals of `plot`. */
  private shown = false;
  /** The point at cursor A. */
  private cursor?: number;
  private readonly watchers: vscode.Disposable[];
  /** Whether the new points of the run are being read, and how far the file was read. */
  private growing = false;
  private read_ = '';
  /** How many changes the page knows. */
  private told = 0;

  constructor(public result: Result, readonly panel: vscode.WebviewPanel, private readonly services: Services,
    private readonly owner: Pick<WaveView, 'goto' | 'again' | 'copy' | 'record'>, private readonly drawn: (what: WavesDrawn) => void, private readonly closed: () => void, private readonly moved: () => void) {
    panel.webview.onDidReceiveMessage((message: unknown) => void this.receive(message));
    panel.onDidDispose(() => this.dispose());
    this.watchers = result.run === undefined ? result.paths.map((file) => watchFile(vscode.Uri.joinPath(result.folder.uri, file), () => {
      this.stale = t('The file has changed. The panel shows what it held before.');
      this.send({ type: 'stale', text: this.stale });
    })) : []; // Nothing writes to the directory of a run once it has ended.
  }

  get files(): Opened['files'] {
    return this.opened?.files ?? [];
  }

  /** The connection and what it serves, once the files are open. */
  get source(): { client: ServiceClient; opened: Opened } | undefined {
    const { client, opened } = this;
    return client && opened && !client.closed ? { client, opened } : undefined;
  }

  /** The point that the user looks at: at cursor A, or the operating point that is shown. */
  get place(): PointOf | undefined {
    const info = this.opened?.plots[this.plot];
    return this.shown && this.cursor !== undefined ? { plot: this.plot, index: this.cursor, cursor: true }
      : this.shown && info?.points && !info.axis ? { plot: this.plot, index: 0, cursor: false } : undefined;
  }

  private stand(cursor?: number): void {
    if (this.cursor !== cursor) {
      this.cursor = cursor;
      this.moved();
    }
  }

  /** The run has computed more. Its points are in the file already. */
  follow(control: Control): void {
    const { live } = this.result;
    if (live) {
      live.control = control;
      this.showRun();
      if (this.changes.length !== this.told) {
        this.panel.title = titleOf(this.result);
        this.showChanges(true);
      }
      void this.grow();
    }
  }

  private async grow(): Promise<void> {
    const { client, opened, request } = this;
    const { live } = this.result;
    if (!client || !opened || !live || this.growing) {
      return;
    }
    this.growing = true;
    try {
      for (;;) {
        const { plot, points } = live.control;
        const place = `${plot} ${points}`;
        if (!points || plot === undefined || place === this.read_) {
          return;
        }
        const { plots } = await client.request<{ plots: Array<PlotInfo & { plot: number }> } & { [key: string]: never }>('waves.grow', { plot, points }, READ_MS);
        if (request !== this.request) {
          return;
        }
        this.read_ = place;
        for (const { plot: number, ...info } of plots) {
          opened.plots[number] = info;
        }
        this.send({ type: 'grow', plots });
      }
    } catch (error) {
      if (request === this.request && !client.closed) {
        this.stale = reasonOf(error);
        this.send({ type: 'stale', text: this.stale });
      }
    } finally {
      this.growing = false;
    }
  }

  private showRun(): void {
    const { live } = this.result;
    const { state, plot, stop } = live?.control ?? {};
    const failure = live?.control.failure;
    this.send({ type: 'run', ...(live ? { state, plot, stop, text: standing(live.control, t),
      ...(failure ? { failureId: failure.failureId, canRetry: failure.canRetry } : {}) } : {}) });
  }

  private get changes(): Change[] {
    return this.result.live?.control.changes ?? this.result.changes ?? [];
  }

  /** What was changed during the run. With values that are not those of the netlist, it can run again, or give them for the netlist. */
  private showChanges(fresh = false): void {
    const { set, live } = this.result;
    this.told = this.changes.length;
    this.send({ type: 'changes', fresh, given: !!lastValues(set, this.changes), again: !live && this.result.netlist !== undefined,
      changes: this.changes.map((change) => ({ plot: change.plot, time: change.time, at: seconds(change.time), text: changeText(change, t), restart: change.restart })) });
  }

  private showMeasures(): void {
    const { list = [], total } = this.result.measures ?? {};
    this.send({ type: 'measures', rows: measureRows(list, t), ...(total === undefined ? {} : { cut: t('Only the first {0} of {1} are listed.', list.length, total) }) });
  }

  /** The run has ended. What it wrote is read again and checked, and the view stays as it is. */
  async finish(result: Result): Promise<void> {
    this.result = result;
    this.panel.title = titleOf(result);
    await this.load(true);
  }

  /** The run has ended without a file that belongs to it. */
  abandon(): void {
    this.result = { ...this.result, changes: this.changes, live: undefined };
    this.stale = t('The run ended without a complete record. The panel shows the points that it had written.');
    this.showRun();
    this.showChanges();
    this.send({ type: 'stale', text: this.stale });
  }

  async load(keep = false): Promise<void> {
    const request = this.leave();
    this.opened = this.error = this.stale = undefined;
    this.shown = false;
    this.cursor = undefined;
    const client = this.client = this.services.waves(this.result.folder);
    const { live } = this.result;
    this.read_ = live ? `${live.control.plot} ${live.control.points}` : '';
    try {
      const opened = await openResult(client, this.result);
      if (request !== this.request) {
        return;
      }
      this.opened = opened;
      if (!this.shownOnce) { // A run with .op writes the operating point first.
        this.plot = Math.max(0, opened.plots.findIndex((plot) => plot.axis && plot.points));
      }
      client.onClose((reason) => {
        if (this.client === client) {
          this.stale = t('The connection to the reader service was lost ({0}).', reason.code);
          this.send({ type: 'stale', text: this.stale });
        }
      });
    } catch (error) {
      if (request !== this.request) {
        return;
      }
      this.error = reasonOf(error);
    }
    this.show(keep);
    this.moved();
    await this.grow(); // What came in the meantime
  }

  private notes({ notes, plots }: Opened): string[] {
    const { refused } = this.result.measures ?? {};
    return [...(refused === undefined ? [] : [t('The measures cannot be shown: {0}', refused)]), ...notes.map((note) => note.kind === 'failed' ? t('{0} cannot be read: {1}', note.path ?? '', note.message ?? '')
      : note.kind === 'plots' ? t('Only the first {0} plots are shown.', note.limit ?? plots.length)
      : t('{0} has {1} bytes behind its last plot, which are not shown.', note.path ?? '', note.bytes ?? 0))];
  }

  private show(keep = false): void {
    if (!this.ready || !(this.opened || this.error)) {
      return;
    }
    if (!this.opened) {
      this.send({ type: 'show', plots: [], notes: [], texts: this.texts(), fresh: true, error: this.error });
      this.showRun();
      return;
    }
    const files = this.opened.files.length > 1;
    this.send({ type: 'show', plot: this.plot, notes: this.notes(this.opened), texts: this.texts(), fresh: !this.shownOnce, keep, linked: this.result.netlist !== undefined && !this.result.live,
      plots: this.opened.plots.map((plot) => ({ ...plot, name: files ? `${plot.name} (${path.posix.basename(this.opened!.files[plot.file].path)})` : plot.name })) });
    this.showRun();
    this.showChanges();
    this.showMeasures();
    this.send({ type: 'stale', text: this.stale });
    this.shownOnce = true;
  }

  private texts(): object {
    return {
      signal: t('Signal'), value: t('Value'), pointer: t('Pointer'), schematic: t('Show in Schematic'), noMatch: t('No match'),
      listed: t('{0} of {1} are listed. Type a part of the name.', '{0}', '{1}'), most: t('At most {0} signals are shown at once.', '{0}'),
      missing: t('This plot has no {0}.', '{0}'),
      unrecorded: t('This plot has no {0}. With .options savecurrents in the netlist, kirimaspice records the current of every element.', '{0}'), counts: t('{0} points · {1} signals', '{0}', '{1}'), points: t('{0} points', '{0}'), signals: t('{0} signals', '{0}'),
      cut: t('the header promises {0}, the rest is missing', '{0}'), unfinished: t('the file was not completed'),
      curve: t('curve {0} of {1}', '{0}', '{1}'), curves: t('{0} more curves are not drawn. Zoom in to see them.', '{0}'),
      restarted: t('the integration started again'), elsewhere: t('in plot {0}', '{0}'), show: t('Move the cursor there'),
      none: t('Choose a signal in the list.'), noPoints: t('This plot has no complete point.'), noPlots: t('The file holds no plot.'), reading: t('Reading…'),
      parts: { value: '', db: t('Magnitude'), mag: t('Magnitude'), phase: t('Phase'), real: t('Real part'), imag: t('Imaginary part') },
    };
  }

  private send(message: { type: string; [key: string]: unknown }): void {
    if (this.ready) {
      void this.panel.webview.postMessage({ request: this.request, ...message });
    }
  }

  /** Show signals by their names in the netlist: the first group of which the plot has one. */
  add(...groups: string[][]): void {
    this.asked.push(groups);
    this.latest = groups;
    this.panel.reveal(undefined, true);
    if (this.shown) {
      this.giveAsked();
    }
  }

  private giveAsked(): void {
    // Follow the point used on the schematic, even when a different plot
    // happens to be visible and has no cursor.
    const plots = this.opened?.plots;
    if (plots && this.asked.some((group) => probeOf(group)?.startsWith('@'))) {
      const at = this.place?.plot ?? start(plots);
      const plot = supportsOperating(plots[at]) ? at : plots.findIndex(supportsOperating);
      if (plot >= 0 && plot !== this.plot) {
        void this.receive({ type: 'plot', request: this.request, plot });
        return;
      }
    }
    for (const groups of this.asked.splice(0)) {
      const probe = probeOf(groups);
      this.send({ type: 'add', plot: this.plot, groups, record: this.canRecord(probe) });
    }
  }

  private canRecord(probe: string | undefined): probe is string {
    const { netlist, live, probe: previous = [] } = this.result;
    return !!probe && netlist !== undefined && !live && previous.length < 64 && !previous.some((name) => name.toLowerCase() === probe);
  }

  /** The page can only name plots and signals by their numbers, and places on the axis. */
  async receive(message: unknown): Promise<void> {
    if (!isObject(message)) {
      return;
    }
    if (message.type === 'ready') {
      this.ready = true;
      this.show();
      return;
    }
    const { client, opened, request } = this;
    if (message.request !== request) {
      return;
    }
    if (message.type === 'reload') {
      return this.load(true);
    }
    if (message.type === 'control') {
      const action = ACTIONS.find((name) => name === message.action);
      const live = this.result.live;
      if (action && live && (action === 'stop' || message.failureId === live.control.failure?.failureId)) { live.act(action); }
      return;
    }
    if (message.type === 'again' || message.type === 'copy') {
      const given = lastValues(this.result.set, this.changes);
      if (given && message.type === 'copy') {
        await this.owner.copy(optionLines(given));
        void vscode.window.showInformationMessage(t('Copied. Paste the lines into the netlist. What belongs to .tran or to an element is in comments.'));
      } else if (given && !this.result.live && this.result.netlist !== undefined) {
        this.owner.again(this.result, given);
      }
      return;
    }
    if (message.type === 'record') {
      const probe = probeOf(this.latest);
      if (this.canRecord(probe)) {
        await this.owner.record(this.result, probe, this.latest);
      }
      return;
    }
    if (!client || !opened || !isIndex(message.plot) || message.plot >= opened.plots.length) {
      return;
    }
    const { plot } = message;
    try {
      if (message.type === 'plot') {
        await this.signals(client, plot, request);
      } else if (message.type === 'read') {
        await this.read(client, plot, message, request);
      } else if (message.type === 'at') {
        await this.at(client, plot, message, request);
      }
    } catch (error) {
      if (request === this.request && !client.closed) {
        this.send({ type: 'failed', plot, text: reasonOf(error) });
      }
    }
    if (message.type === 'left' && plot === this.plot) {
      this.stand();
    } else if (message.type === 'goto' && typeof message.name === 'string') {
      this.owner.goto(this, message.name);
    } else if (message.type === 'drawn' && Array.isArray(message.signals)) {
      const signals = message.signals.filter((name): name is string => typeof name === 'string');
      this.drawn({ panel: this, plot, signals, ...(typeof message.begin === 'number' && typeof message.end === 'number' ? { begin: message.begin, end: message.end } : {}) });
    }
  }

  private async signals(client: ServiceClient, plot: number, request: number): Promise<void> {
    const first = await client.request<PlotPage>('waves.plot', { plot }, READ_MS);
    while (first.signals.length < first.total) {
      const next = await client.request<PlotPage>('waves.plot', { plot, offset: first.signals.length });
      if (!next.signals.length) { break; }
      first.signals.push(...next.signals);
    }
    if (request === this.request) {
      this.plot = plot;
      this.shown = true;
      this.cursor = undefined; // The page takes its cursors away as well.
      this.send({ ...first, type: 'plot' });
      this.giveAsked();
      this.moved();
    }
  }

  private async read(client: ServiceClient, plot: number, message: { [key: string]: unknown }, request: number): Promise<void> {
    const { items, begin, end, columns, log } = message;
    if (!Array.isArray(items) || items.length > MOST_ITEMS || !isDouble(begin) || !isDouble(end) || !isIndex(columns) || typeof log !== 'boolean') {
      return;
    }
    for (const item of items as unknown[]) {
      if (!Array.isArray(item) || !isIndex(item[0]) || typeof item[1] !== 'string') {
        return;
      }
      const [signal, part] = item as [number, string];
      const answer = await client.request<{ [key: string]: Json }>('waves.read', { plot, signal, part, begin, end, columns, log }, READ_MS);
      if (request !== this.request) {
        return;
      }
      this.send({ ...answer, type: 'data', plot, signal, part });
    }
    this.send({ type: 'done', plot });
  }

  private async at(client: ServiceClient, plot: number, message: { [key: string]: unknown }, request: number): Promise<void> {
    const { cursor, signals, parts, x, branch, past } = message;
    if (typeof cursor !== 'string' || !Array.isArray(signals) || !signals.every(isIndex) || !Array.isArray(parts) || !parts.length || parts.length > 2
        || !parts.every((part): part is string => typeof part === 'string') || !isDouble(x) || !isIndex(branch) || (past !== undefined && !isIndex(past))) {
      return;
    }
    const values: Json[] = [];
    let place: { [key: string]: Json } = {};
    for (const part of parts) {
      place = await client.request<{ [key: string]: Json }>('waves.at', { plot, signals, part, x, branch, ...(past === undefined ? {} : { past }) }, READ_MS);
      values.push(place.values);
    }
    if (request === this.request) {
      this.send({ ...place, type: 'at', plot, cursor, signals, values });
      if (cursor === 'A' && plot === this.plot && isIndex(place.index)) {
        this.stand(place.index);
      }
    }
  }

  /** Ends the connection. What it still says is no news. */
  private leave(): number {
    const { client } = this;
    this.client = undefined;
    client?.dispose();
    return ++this.request;
  }

  dispose(): void {
    this.leave();
    this.watchers.forEach((watcher) => watcher.dispose());
    this.closed();
    this.moved();
  }
}

export function reasonOf(error: unknown): string {
  if (!(error instanceof ServiceError)) {
    return error instanceof OtherFile ? error.message : String(error);
  }
  const { code, message, kind } = error.body;
  return kind === 'ltspice' ? t('This is a raw file of LTspice. The panel reads SPICE3 raw files, as kirimaspice and ngspice write them.')
    : kind === 'unknown' ? t('This is neither a SPICE3 raw file nor an AC table of kirimaspice.')
    : code === 'STALE_REFERENCE' ? t('The file has changed since it was opened. Reload it.') : `${code}: ${message}`;
}

const titleOf = (result: Result) => noLinks([t('SPICE Waveform · {0}', result.title), ...originOf({ set: result.set, changes: result.live?.control.changes ?? result.changes }, t)].join(' · '));

export class WaveView implements vscode.Disposable {
  private readonly panels = new Map<string, WavePanel>();
  private readonly drawn = new vscode.EventEmitter<WavesDrawn>();
  readonly onDidDraw = this.drawn.event;
  private readonly moved = new vscode.EventEmitter<void>();
  /** A panel was loaded or closed, or shows another plot, or its cursor A moved. */
  readonly onDidMove = this.moved.event;
  /** A different run of the same netlist is now in front. */
  selected: (result: Result) => void = () => undefined;
  /** Leads from a signal to the schematic. */
  goto: (panel: WavePanel, name: string) => void = () => undefined;
  /** Runs the netlist of a result once more, from the start and with other values than its own. */
  again: (result: Result, given: Given) => void = () => undefined;
  /** Runs it once more with a signal that it did not record, and shows that. */
  record: (result: Result, signal: string, groups: string[][]) => Promise<void> = async () => undefined;
  copy: (text: string) => Thenable<void> = (text) => vscode.env.clipboard.writeText(text);
  /** The runs that go on: since when, and whether the user has closed their panel. */
  private readonly runs = new Map<string, { since: number; closed: boolean }>();

  constructor(private readonly extension: vscode.Uri, private readonly services: Services) {}

  /** The panels that are open, the latest last. */
  get open(): WavePanel[] {
    return [...this.panels.values()];
  }

  /** The panel that shows a run. */
  panelOf({ folder, run }: Result): WavePanel | undefined {
    return this.open.find(({ result }) => run !== undefined && result.run === run && rootKey(result.folder) === rootKey(folder));
  }

  /** A file that the user chose. */
  async choose(uri?: vscode.Uri): Promise<WavePanel | undefined> {
    const [file] = uri ? [uri] : await vscode.window.showOpenDialog({ canSelectMany: false, openLabel: t('Open Waveform'),
      defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri, filters: { [t('SPICE results')]: ['raw', 'csv'], [t('All files')]: ['*'] } }) ?? [];
    if (!file) {
      return undefined;
    }
    const folder = vscode.workspace.getWorkspaceFolder(file);
    const root = folder && folderPath(folder);
    if (!folder || !root) {
      warn(t('Open a result in a workspace folder of files on this host.'));
      return undefined;
    }
    return this.show({ folder, paths: [path.relative(root, file.fsPath).split(path.sep).join('/')], title: path.basename(file.fsPath) });
  }

  private keyOf({ folder, run, netlist, paths }: Result): string {
    return [rootKey(folder), ...(run === undefined ? ['', ...paths] : [netlist, run])].join('\n');
  }

  /** The run of the panel that the user works with, if it goes on. */
  get active(): string | undefined {
    return this.open.find(({ panel, result }) => panel.active && result.live)?.result.run;
  }

  /** A run goes on. Its panel opens at a pause, or if the run takes longer. */
  follow(result: Result, control: Control, act: (action: Action) => void): void {
    const key = this.keyOf(result);
    const run = this.runs.get(key) ?? { since: Date.now(), closed: false };
    this.runs.set(key, run);
    const panel = this.panels.get(key);
    if (panel) {
      panel.follow(control);
    } else if (!run.closed && control.points && control.analysis === 'tran' && (control.state === 'paused' || Date.now() - run.since >= SOON_MS)) {
      void this.show({ ...result, live: { control, act } }, true);
    }
  }

  /** A run has ended. If `show` has not got what it wrote, its panel keeps what it has. */
  leave(result: Result): void {
    const key = this.keyOf(result);
    this.runs.delete(key);
    const panel = this.panels.get(key);
    if (panel?.result.live) { panel.abandon(); }
  }

  /** One panel for the files, and another one if a run links them to its netlist. */
  async show(result: Result, keepFocus = false): Promise<WavePanel> {
    const key = this.keyOf(result);
    const known = this.panels.get(key);
    if (known) {
      if (known.result.live) {
        await known.finish(result);
      } else {
        known.panel.reveal(undefined, keepFocus);
      }
      return known;
    }
    const closed = () => {
      if (this.panels.get(key) === panel) { this.panels.delete(key); }
      const run = this.runs.get(key);
      if (run) { run.closed = true; }
    };
    const view = this.create(result, keepFocus);
    const panel: WavePanel = new WavePanel(result, view, this.services, this,
      (what) => this.drawn.fire(what), closed, () => this.moved.fire());
    view.onDidChangeViewState(() => { if (view.active) { this.selected(panel.result); } });
    this.panels.set(key, panel);
    await panel.load();
    return panel;
  }

  private create(result: Result, preserveFocus: boolean): vscode.WebviewPanel {
    const at = (...parts: string[]) => vscode.Uri.joinPath(this.extension, ...parts);
    const panel = vscode.window.createWebviewPanel('kirimasim.waves', titleOf(result), { viewColumn: vscode.ViewColumn.Beside, preserveFocus }, {
      enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [at('media', 'schematic'), at('media', 'waves')],
    });
    const { webview } = panel;
    const uri = (...parts: string[]) => webview.asWebviewUri(at(...parts));
    const nonce = randomBytes(16).toString('hex');
    const text = (value: string) => value.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const button = (id: string, label: string, sign = label, more = '') =>
      `<button id="${id}" title="${text(label)}" aria-label="${text(label)}"${more}>${text(sign)}</button>`;
    const off = ' aria-pressed="false"';
    webview.html = `<!DOCTYPE html>
<html lang="${text(vscode.env.language)}"><head><meta charset="utf-8"><title>${text(t('SPICE Waveform'))}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src ${webview.cspSource};">
<link rel="stylesheet" href="${uri('media', 'schematic', 'page.css')}"><link rel="stylesheet" href="${uri('media', 'waves', 'page.css')}"></head>
<body><header id="header"><select id="plots" aria-label="${text(t('Plot'))}"></select><span id="counts"></span>
<div class="tools">${button('cursorA', t('Cursor A (A)'), 'A', off)}${button('cursorB', t('Cursor B (B)'), 'B', off)}</div>
<div class="tools"><select id="form" aria-label="${text(t('Form of complex values'))}" hidden><option value="db">${text(t('dB and phase'))}</option><option value="mag">${
  text(t('Magnitude and phase'))}</option><option value="real">${text(t('Real and imaginary part'))}</option></select>${
  button('logx', t('Logarithmic Axis Below'), t('Log X'), off)}${button('logy', t('Logarithmic Axis of the Values'), t('Log Y'), off)}${
  button('split', t('One Pane for Each Signal'), t('Split'), off)}</div>
<div class="tools">${button('out', t('Zoom Out'), '−')}${button('in', t('Zoom In'), '+')}${button('fit', t('Show Everything'), t('Fit'))}</div></header>
<div id="run" class="tools" role="toolbar" aria-label="${text(t('Simulation'))}" hidden>${
  button('resume', t('Resume (Space)'), t('Resume'))}${button('pause', t('Pause (Space)'), t('Pause'))}${button('step', t('Compute One Point (S)'), t('Step'))}${
  button('retry', t('Retry the Same Step'), t('Retry the Same Step'), ' hidden')}${button('until', t('Run Until…'))}${button('pace', t('Pace…'))}${button('set', t('Change Settings…'), t('Settings…'))}${button('stop', t('Stop and Keep the Points'), t('Stop'))}<span id="state"></span></div>
<div id="stale" role="alert" hidden><span id="why"></span>${button('reload', t('Reload'))}</div><div id="notes" role="status" hidden></div>
<main id="main"><div id="signals"><input id="find" type="search" spellcheck="false" placeholder="${text(t('Find a signal'))}" aria-label="${text(t('Find a signal'))}">
<div id="list" role="group" aria-label="${text(t('Signals'))}"></div><span id="found" role="status"></span></div>
<div id="view"><canvas id="plot" tabindex="0" role="application" aria-label="${
  text(t('Waveforms. Left and Right move the cursor, + and − zoom, Page Up and Page Down go along the axis, A and B choose the cursor.'))}" hidden></canvas><div id="band" hidden></div><div id="notice" role="status"></div></div></main>
<div id="bottom"><span id="note"></span> ${button('record', t('Run Again and Record This Signal'), t('Run Again and Record It…'), ' hidden')} <span id="more"></span><table id="values" aria-label="${text(t('Values at the cursors'))}"></table>
<section id="measures" aria-labelledby="measured" hidden><span id="measured">${text(t('Measures'))}</span> <span id="cut"></span><table id="results" aria-labelledby="measured"><thead><tr>${
  [t('Name'), t('Value'), t('Analysis'), t('Condition'), t('Details')].map((label) => `<th scope="col">${text(label)}</th>`).join('')}</tr></thead><tbody id="rows"></tbody></table></section>
<section id="changes" aria-label="${text(t('Changed during the run'))}" hidden><div class="tools"><span id="changed">${text(t('Changed during the run'))}</span>${
  button('again', t('Run Again from the Start with These Values'), t('Run Again from the Start…'))}${button('copy', t('Copy the Values as Lines for the Netlist'), t('Copy as .OPTIONS'))}</div><ol id="log"></ol></section></div><div id="said" role="status"></div>
${['scale.js', 'plot.js', 'page.js'].map((name) => `<script nonce="${nonce}" src="${uri('media', 'waves', name)}"></script>`).join('\n')}
</body></html>`;
    return panel;
  }

  release(key: string): void {
    for (const panel of this.open.filter(({ result }) => rootKey(result.folder) === key)) {
      panel.panel.dispose();
    }
  }

  dispose(): void {
    this.open.forEach(({ panel }) => panel.dispose());
    this.drawn.dispose();
    this.moved.dispose();
  }
}
