// The schematic of a SPICE netlist (S2, S7). kirimaspice reads the netlist, the page draws what it reported,
// and one selection is shown in both. An edit in the schematic changes the document of the user's editor, but
// only after kirimaspice has read the changed text and found the circuit that was meant. Where the user put
// the symbols is kept in a file beside the netlist.

import { createHash, randomBytes } from 'node:crypto';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { ServiceClient } from './client';
import { apply, difference, Edit, editable, Editor, inverse, leftovers, Refusal, Target } from './edit';
import { Change, LayoutFile, watchFile } from './layoutFile';
import { choose, find, follow, Level, library, Netlist, NetlistError, Place, Quantity, Selection, SourceFile, Step, top } from './netlist';
import { checked, ENDING, Places, placed, placesFor } from './places';
import { DetailResult, isObject, ServiceError } from './protocol';
import { utf16Column, verifiedBytes } from './records';
import { LIMIT } from './schematic';
import { folderPath, matchEditor, MAX_FRAME_BYTES, rootKey, Services } from './services';
import { asks, OPS, planned, refused, Wish } from './spiceAsk';
import type { Values } from './spiceValues';
import { noLinks, quote } from './text';

const t = vscode.l10n.t;
const warn = (message: string) => void vscode.window.showWarningMessage(noLinks(message));

/** kirimaspice may take a minute (TIME_LIMIT in spice.py), and the service then says so itself. */
const RUN_MS = 75_000;
/** Saving several files at once gives one update. */
const SETTLE_MS = 100;
const APPROVED = 'spice.approved';

interface Plan {
  token: string;
  path: string;
  executable: string;
  executableSha256: string;
}

export interface Shown {
  folder: vscode.WorkspaceFolder;
  /** Relative to the folder. */
  path: string;
  files: SourceFile[];
  level?: Level;
  error?: NetlistError['error'];
  selection?: Selection;
  /** Of the last thing sent to the page. An answer to another one is ignored. */
  request: number;
  /** The netlist as kirimaspice read it, with `\n` between its lines. Unknown if it is not UTF-8. */
  text?: string;
  /** Whether that is what the editor held, and not the file. */
  live?: boolean;
}

const ENDS = ['drawn', 'different', 'failed', 'timeout', 'cancelled', 'empty', 'asked', 'said', 'valued'] as const;

/** What the page reports about a drawing. */
export interface SpiceDrawn {
  type: typeof ENDS[number];
  symbols?: number;
  wires?: number;
  problems?: number;
  ms?: number;
  reason?: string;
  /** Whether the user placed the symbols, and how many nets are named at their pins because no wire fits. */
  placed?: boolean;
  named?: number;
  /** How many values of the last run the drawing shows, and how many find no room in it. */
  values?: number;
  missing?: number;
}

async function confirm(folder: vscode.WorkspaceFolder, plan: Plan): Promise<boolean> {
  const run = t('Run');
  const detail = [
    t('Workspace folder  {0}', quote(folder.uri.fsPath)),
    t('Netlist  {0}', quote(plan.path)),
    t('Executable  {0}', quote(plan.executable)),
    'SHA-256  ' + plan.executableSha256,
    t('Arguments  {0}', 'inspect --format=json'),
    '',
    t('This reads the netlist and the files that it includes. It simulates nothing and writes no file.'),
    t('If you edit the netlist in the schematic, it also reads the text of each edit before that is made (--stdin).'),
    t('The answer is kept for this workspace folder and this program. From then on, the schematic follows each save without asking.'),
  ].join('\n');
  return await vscode.window.showWarningMessage(t('Run kirimaspice to read this netlist?'), { modal: true, detail: noLinks(detail) }, run) === run;
}

async function confirmFile(folder: vscode.WorkspaceFolder, netlist: string, name: string): Promise<boolean> {
  const create = t('Create File');
  const detail = [
    t('Workspace folder  {0}', quote(folder.uri.fsPath)),
    t('Netlist  {0}', quote(netlist)),
    t('File beside it  {0}', quote(name)),
    '',
    t('It holds only where the symbols stand. The netlist is not changed. From then on, each move is saved there at once, and Undo takes it back.'),
  ].join('\n');
  return await vscode.window.showInformationMessage(t('Keep the places of the symbols in a file?'), { modal: true, detail: noLinks(detail) }, create) === create;
}

/** Whether a run read the files that a drawing shows. Paths and SHA-256 must agree, and none may be missing. */
export function sameFiles(files: readonly SourceFile[], read: { [path: string]: string } | undefined): boolean {
  return !!read && files.length === Object.keys(read).length && files.every((file) => read[file.path] === file.sha256);
}

export class SpiceView implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private shown?: Shown;
  private ready = false;
  private request = 0;
  private running?: ServiceClient;
  private timer?: NodeJS.Timeout;
  /** Why the drawing may differ from the files, besides unsaved edits. */
  private note?: string;
  private stale?: string;
  /** Documents that hold exactly the bytes that kirimaspice read, by the version that was compared. */
  private readonly same = new Map<string, number>();
  /** The places of the symbols of the netlist that is shown. */
  private layout?: LayoutFile;
  private moving: Promise<void> = Promise.resolve();
  /** Texts of the netlist that this view has shown, and the subcircuits for which it told how often they are used. */
  private readonly known = new Set<string>();
  private readonly told = new Set<string>();
  /** While an edit of this view changes the document. */
  private writing = false;
  /** The number of the last step that the page sent, and the last one that was given up. */
  private step = 0;
  private dropped = 0;
  private readonly problems = vscode.languages.createDiagnosticCollection('kirimasim-spice');
  private readonly mark = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor('editor.wordHighlightStrongBackground'),
    border: '1px solid', borderColor: new vscode.ThemeColor('focusBorder'),
    overviewRulerColor: new vscode.ThemeColor('focusBorder'), overviewRulerLane: vscode.OverviewRulerLane.Center,
  });
  private readonly subscriptions: vscode.Disposable[] = [];
  private watchers: vscode.Disposable[] = [];
  /** Asks before the first inspection with a program. The desktop suite answers it. */
  approve = confirm;
  /** Asks before the file with the places is created. */
  approveFile = confirmFile;
  /** Shows a selection in the waveforms of the last run. Each group holds names that the results may have. */
  showWaveform: (shown: Shown, groups: string[][]) => Promise<void> = async () => undefined;
  /** Verified names even when the failure preceded the first point. */
  unsettled: (shown: Shown) => string[] = () => [];
  /** Reads the values of the last run, or tells why there are none. With `ask` it offers to run the netlist. */
  readValues: (shown: Shown, wanted: Quantity[], ask: boolean) => Promise<Values | string> = async () => '';
  /** The user no longer looks at values. */
  leaveValues: () => void = () => undefined;
  /** Whether the page shows the values of the last run. It stays so when the panel is opened again. */
  private valued = false;
  /** While values are read. `more` asks for them once more, since something has changed. */
  private reading = false;
  private more = false;
  /** Asks what an edit needs. */
  ask = asks;
  private readonly ended = new vscode.EventEmitter<SpiceDrawn>();
  readonly onDidEnd = this.ended.event;

  constructor(private readonly extension: vscode.Uri, private readonly services: Services,
    private readonly memory: vscode.Memento) {
    this.subscriptions.push(this.problems, this.mark, this.ended,
      vscode.workspace.onDidSaveTextDocument((doc) => this.saved(doc)),
      vscode.workspace.onDidChangeTextDocument((event) => this.edited(event.document, event.reason)),
      vscode.workspace.onDidCloseTextDocument((doc) => this.edited(doc)),
      vscode.window.onDidChangeVisibleTextEditors(() => void this.compareEditors()),
      vscode.window.onDidChangeTextEditorSelection((event) => this.cursor(event.textEditor)));
  }

  get current(): Shown | undefined {
    return this.shown;
  }

  /** What the last inspection reported in the Problems panel. */
  get reported(): vscode.DiagnosticCollection {
    return this.problems;
  }

  async open(uri?: vscode.Uri): Promise<void> {
    if (!uri && !vscode.window.activeTextEditor && this.shown) { // The page has the focus.
      return this.inspect(this.shown.folder, this.shown.path, false);
    }
    const file = uri ?? vscode.window.activeTextEditor?.document.uri;
    const folder = file && vscode.workspace.getWorkspaceFolder(file);
    const root = folder && folderPath(folder);
    if (!file || !folder || !root) {
      return warn(t('Open a netlist in a workspace folder of files on this host.'));
    }
    await this.inspect(folder, path.relative(root, file.fsPath).split(path.sep).join('/'), false);
  }

  /** Let kirimaspice read the netlist. An update keeps the level, the selection and the view. */
  private async inspect(folder: vscode.WorkspaceFolder, file: string, update: boolean, given?: string): Promise<void> {
    const { answer, reason, request } = await this.answer(folder, file, update, given);
    const current = () => request === this.request && vscode.workspace.isTrusted;
    if (reason !== undefined && current()) {
      if (update) { this.tell(reason); } else { warn(reason); }
    }
    if (answer && current()) {
      const layout = await this.layoutOf(folder, file);
      const text = given ?? await this.textOf(vscode.Uri.joinPath(folder.uri, file), answer.files[0].sha256);
      if (current()) {
        this.layout = layout;
        if (this.shown?.text !== text) { layout.forgetEdits(); }
        this.take(folder, file, answer, update, text, given !== undefined);
      } else if (layout !== this.layout) {
        layout.dispose();
      }
    }
  }

  /** The circuit of the netlist, or of the text given in its place. Another call ends this one without an answer. */
  private async answer(folder: vscode.WorkspaceFolder, file: string, update: boolean, given?: string):
  Promise<{ request: number; answer?: Netlist | NetlistError; reason?: string }> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const request = ++this.request;
    this.running?.dispose();
    this.running = undefined;
    const current = () => request === this.request && vscode.workspace.isTrusted;
    let client: ServiceClient | undefined;
    try {
      client = this.running = this.services.spice(folder);
      await client.start();
      const plan = await client.request<Plan & { [key: string]: string }>('spice.preview', { path: file });
      if (!current()) {
        return { request };
      }
      if (!this.approved(folder, plan)) {
        if (update) {
          return { request, reason: t('kirimaspice is another program than the one that you confirmed. Choose Open SPICE Schematic to confirm it.') };
        }
        if (!await this.approve(folder, plan) || !current()) {
          return { request };
        }
        await this.memory.update(APPROVED, { ...this.memory.get<Record<string, string>>(APPROVED), [this.approval(folder, plan)]: plan.executableSha256 });
      }
      return { request, answer: await this.read(client, plan, current, given) };
    } catch (error) {
      return { request, reason: this.reason(error) };
    } finally {
      client?.dispose();
      if (this.running === client) {
        this.running = undefined;
      }
    }
  }

  /** The file with the places, with what can be undone in it as long as the same netlist is shown. */
  private async layoutOf(folder: vscode.WorkspaceFolder, file: string): Promise<LayoutFile> {
    const uri = vscode.Uri.joinPath(folder.uri, file);
    if (this.layout && this.layout.uri.path !== uri.path + ENDING) {
      this.layout.dispose();
      this.layout = undefined;
    }
    const layout: LayoutFile = this.layout ?? new LayoutFile(uri, () => {
      if (this.layout === layout) {
        this.tell();
        this.showPlaces();
      }
    });
    await layout.load();
    return layout;
  }

  private approval(folder: vscode.WorkspaceFolder, plan: Plan): string {
    return `${rootKey(folder)} ${plan.executable}`;
  }

  private approved(folder: vscode.WorkspaceFolder, plan: Plan): boolean {
    return this.memory.get<Record<string, string>>(APPROVED)?.[this.approval(folder, plan)] === plan.executableSha256;
  }

  private async read(client: ServiceClient, { token, path: file }: Plan, current: () => boolean, text?: string): Promise<Netlist | NetlistError | undefined> {
    const first = await client.request<DetailResult>('spice.inspect', { token, ...(text === undefined ? {} : { text }) }, RUN_MS);
    const block = first.document;
    if (!isObject(block) || typeof block.size !== 'number' || typeof block.sha256 !== 'string') {
      return undefined;
    }
    const bytes = await verifiedBytes({ design: 'document', itemId: file, path: file, size: block.size, sha256: block.sha256 }, token,
      async (offset) => offset ? client.request<DetailResult>('spice.read', { token, offset }) : first, current);
    return bytes && JSON.parse(bytes.toString('utf8'));
  }

  private reason(error: unknown): string {
    if (!(error instanceof ServiceError)) {
      return t('The netlist could not be read: {0}', String(error));
    }
    const { code, field, message } = error.body;
    return code === 'UNAVAILABLE' && field === 'inspect'
      ? t('This kirimaspice cannot report the circuit of a netlist. The command inspect needs version 0.0.4 or later. Check kirimasim.spicePath.')
      : code === 'UNAVAILABLE' && field === 'executable'
      ? t('kirimaspice could not be started: {0}. Check kirimasim.spicePath in the user settings.', message)
      : t('The netlist could not be read: {0}', `${code}: ${message}`);
  }

  /** Show an answer. `added` is the name of an element that is new and gets the selection. */
  private take(folder: vscode.WorkspaceFolder, file: string, answer: Netlist | NetlistError, update: boolean, text?: string, live = false, added?: string): void {
    const before = update ? this.shown : undefined;
    if (!before) {
      this.known.clear();
      this.told.clear();
    }
    if (text !== undefined) { this.known.add(digest(text)); }
    const name = path.posix.basename(file);
    const last = before?.level && before.request; // An error after an update leaves the last good drawing, with a note.
    this.same.clear();
    this.note = undefined;
    if ('error' in answer) {
      this.report(folder, answer);
      this.shown = { folder, path: file, files: answer.files, error: answer.error, level: before?.level, selection: before?.selection,
        request: last ?? this.request, text, live };
      this.note = last ? t('The netlist cannot be read, so the drawing shows the state before: {0}', this.errorText(answer)) : undefined;
    } else {
      this.problems.clear();
      const level = before?.level ? follow(answer, before.level.trail) : new Level(answer, top(name));
      const { selection } = before ?? {};
      const element = added === undefined ? -1 : level.circuit.elements.findIndex((e) => e.name === added);
      this.shown = { folder, path: file, files: answer.files, level, request: this.request, text, live,
        selection: element >= 0 ? { element } : selection && before?.level ? this.again(before.level, level, selection) : undefined };
    }
    this.stale = this.note ?? this.unsaved() ?? this.layout?.trouble();
    this.watch();
    const panel = this.panel ?? this.create();
    panel.title = noLinks(t('SPICE Schematic · {0}', name));
    if (!update) {
      panel.reveal(undefined, false);
    }
    if ('error' in answer && last) {
      this.send({ type: 'stale', text: this.stale });
      void this.updateValues();
    } else {
      this.post(!!before?.level, added !== undefined);
    }
    void this.compareEditors();
  }

  /** The same element or net after an update, by its name. */
  private again(before: Level, after: Level, selection: Selection): Selection | undefined {
    if (before.trail.length !== after.trail.length) {
      return undefined;
    }
    let found: Selection | undefined = selection;
    if (!('net' in selection)) {
      const { name } = before.circuit.elements[selection.element];
      const element = after.circuit.elements.findIndex((e) => e.name === name);
      found = element < 0 ? undefined : { ...selection, element };
    }
    return found && after.has(found) ? found : undefined;
  }

  private errorText({ files, error }: NetlistError): string {
    const place = error.location;
    return place ? `${error.message} (${files[place.file].path}:${place.line})` : error.message;
  }

  /** An unreadable netlist goes to the Problems panel, at its place if that file may be opened. */
  private report(folder: vscode.WorkspaceFolder, answer: NetlistError): void {
    const place = answer.error.location;
    const target = place && this.uriOf(folder, answer.files[place.file]);
    const line = target ? place.line - 1 : 0;
    const problem = new vscode.Diagnostic(new vscode.Range(line, 0, line, Number.MAX_SAFE_INTEGER),
      target ? answer.error.message : this.errorText(answer), vscode.DiagnosticSeverity.Error);
    problem.source = 'kirimaspice';
    this.problems.clear();
    this.problems.set(target ?? this.uriOf(folder, answer.files[0])!, [problem]);
  }

  private uriOf(folder: vscode.WorkspaceFolder, file: SourceFile): vscode.Uri | undefined {
    return file.rel !== undefined ? vscode.Uri.joinPath(folder.uri, file.rel)
      : file.library !== undefined ? folder.uri.with({ path: file.library }) : undefined;
  }

  // The page

  private create(): vscode.WebviewPanel {
    const at = (...parts: string[]) => vscode.Uri.joinPath(this.extension, ...parts);
    const panel = vscode.window.createWebviewPanel('kirimasim.spice', t('SPICE Schematic'), vscode.ViewColumn.Beside, {
      enableScripts: true, retainContextWhenHidden: true,
      localResourceRoots: [at('media', 'schematic'), at('media', 'spice'), at('media', 'waves'), at('node_modules', 'elkjs', 'lib')],
    });
    this.panel = panel;
    this.ready = false;
    this.step = this.dropped = 0; // A new page counts its steps from the start.
    const { webview } = panel;
    const uri = (...parts: string[]) => webview.asWebviewUri(at(...parts));
    const nonce = randomBytes(16).toString('hex');
    const text = (value: string) => value.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const button = (id: string, label: string, sign = label, more = '') =>
      `<button id="${id}" title="${text(label)}" aria-label="${text(label)}"${more}>${text(sign)}</button>`;
    const script = (...parts: string[]) => `<script nonce="${nonce}" src="${uri(...parts)}"></script>`;
    webview.html = `<!DOCTYPE html>
<html lang="${text(vscode.env.language)}"><head><meta charset="utf-8"><title>${text(t('SPICE Schematic'))}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; worker-src blob:; connect-src ${webview.cspSource}; style-src ${webview.cspSource};">
<link rel="stylesheet" href="${uri('media', 'schematic', 'page.css')}"><link rel="stylesheet" href="${uri('media', 'spice', 'page.css')}"></head>
<body data-worker="${uri('node_modules', 'elkjs', 'lib', 'elk-worker.min.js')}">
<header><nav id="path" aria-label="${text(t('Path of the instance'))}"></nav><span id="counts"></span>
<input id="find" type="search" spellcheck="false" disabled placeholder="${text(t('Find an element or net'))}" aria-label="${text(t('Find an element or net'))}"><span id="found" role="status"></span>
<div class="tools">${button('add', t('Add an Element (A)'), t('Add…'), ' disabled')}${button('connect', t('Connect a Terminal (C)'), t('Connect…'), ' disabled')}${
      button('disconnect', t('Disconnect a Terminal (D)'), t('Disconnect'), ' disabled')}${button('value', t('Edit the Value (V)'), t('Value…'), ' disabled')}${
      button('delete', t('Delete the Element (Delete)'), t('Delete'), ' disabled')}</div>
<div class="tools">${button('turn', t('Rotate (R)'), t('Rotate'), ' disabled')}${button('mirror', t('Mirror (X)'), t('Mirror'), ' disabled')}${
      button('undo', t('Undo'), undefined, ' disabled')}${button('redo', t('Redo'), undefined, ' disabled')}${
      button('automatic', t('Place Automatically'), t('Auto'), ' disabled')}</div>
<div class="tools">${button('goto', t('Show in Netlist'), undefined, ' disabled')}${button('wave', t('Show in Waveform (W)'), t('Waveform'), ' disabled')}${button('values', t('Values of the Last Run (O)'), t('Values'), ' aria-pressed="false" disabled')}${
      button('connections', t('Connections'), undefined, ' aria-pressed="false" disabled')}${
      button('out', t('Zoom Out'), '−')}${button('in', t('Zoom In'), '+')}${button('fit', t('Show Everything'), t('Fit'))}</div></header>
<div id="unsettled" role="status" hidden></div>
<div id="stale" role="alert" hidden></div><div id="place" role="status" hidden></div>
<main><svg id="drawing" role="group" aria-label="${text(t('SPICE Schematic'))}"></svg>
<div id="table" hidden><div id="problems" role="alert" hidden></div><table id="nets"></table></div>
<div id="notice" role="status" hidden><div id="text"></div><div id="choices"></div><button id="action" hidden></button></div></main>
<footer id="selected" role="status"></footer>
<div id="operating" role="group" aria-label="${text(t('Transistor operating values'))}" hidden></div>
${['elk-api.js'].map((name) => script('node_modules', 'elkjs', 'lib', name)).join('\n')}
${['layout.js', 'canvas.js'].map((name) => script('media', 'schematic', name)).join('\n')}
${script('media', 'waves', 'scale.js')}
${['symbols.js', 'sheet.js', 'layout.js', 'check.js', 'arrange.js', 'route.js', 'place.js', 'values.js', 'move.js', 'wire.js', 'page.js'].map((name) => script('media', 'spice', name)).join('\n')}
</body></html>`;
    webview.onDidReceiveMessage((message: unknown) => void this.receive(message));
    panel.onDidDispose(() => this.close());
    return panel;
  }

  private close(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.request++;
    this.running?.dispose();
    this.running = undefined;
    this.panel = undefined;
    this.shown = undefined;
    this.leaveValues();
    this.note = this.stale = undefined;
    this.layout?.dispose();
    this.layout = undefined;
    this.same.clear();
    this.problems.clear();
    this.watch();
    this.showMarks();
  }

  private send(message: object): void {
    if (this.ready) {
      void this.panel?.webview.postMessage(message);
    }
  }

  /** Send what is shown, as soon as the page can receive it. */
  private post(keep = false, reveal = false): void {
    const { shown } = this;
    if (!shown || !this.ready) {
      return;
    }
    const { request, level, selection } = shown;
    const names = level?.trail.map(({ name, circuit }) => {
      const body = circuit ? level.netlist.circuits[circuit].name : name;
      return body === name ? name : `${name} (${body})`;
    }) ?? [path.posix.basename(shown.path)];
    const choices = level && level.trail.length === 1 ? library(level.netlist) : [];
    if (!level || choices.length) {
      this.send({ type: 'say', request, path: names,
        text: level ? t('This file only defines subcircuits. Choose one to draw it.')
          : t('The netlist cannot be read. The drawing follows when you correct and save it. {0}', this.errorText({ version: '', files: shown.files, error: shown.error! })),
        choices: choices.map(({ name, elements }) => ({ name, label: t('{0} · {1} elements', name, elements) })) });
      this.ended.fire({ type: 'said' });
    } else {
      const { sheet } = level;
      this.send({ type: 'show', request, keep, reveal, path: names, sheet, selection: selection ?? null, limit: LIMIT, places: this.places(level), ...this.steps(),
        edits: this.edits(level), values: this.valued, texts: {
        counts: t('{0} elements · {1} nets', sheet.elements.length, new Set(sheet.elements.flatMap((e) => e.terminals.map((p) => p.net))).size),
        large: t('This circuit has {0} elements and {1} wires. The drawing can take a minute and be hard to read.', '{0}', '{1}'),
        empty: t('Nothing to draw. This circuit has no elements.'), placing: t('Placing the elements…'), cancel: t('Cancel'),
        cancelled: t('The drawing was cancelled.'), timeout: t('The layout took longer than 60 seconds and was stopped.'),
        failed: t('The drawing failed. The connections are still in the table.'),
        drawAgain: t('Draw Again'), drawAnyway: t('Draw Anyway'), open: t('Open This Subcircuit'), noMatch: t('No match'),
        ground: t('Ground'), port: t('port'), net: t('Net'), resultName: t('Name in the results'), terminals: t('Terminals'),
        different: t('The drawing does not agree with the netlist, so it is not shown. The table has the connections that kirimaspice reported.'),
        named: t('No wire fits: {0}', '{0}'),
        notDrawn: t('{0} is not drawn', '{0}'), split: t('The net {0} is drawn in several parts: {1}', '{0}', '{1}'),
        joined: t('The nets {0} and {1} are drawn as one', '{0}', '{1}'),
        value: t('Value'), reading: t('Reading…'), cursor: t('Cursor A'), first: t('First point'), noRoom: t('Values without room: {0}. Select a net or element to read its value.', '{0}'),
        unsettled: t('Did not converge'),
        operating: t('Operating values'), recorded: t('Show {0} in the waveform panel', '{0}'),
        missing: t('{0} is missing from this plot. Open the waveform panel for recording options.', '{0}'),
      } });
    }
    this.send({ type: 'stale', text: this.stale });
    this.refreshRun();
  }

  private failures(shown: Shown) {
    const { level } = shown;
    if (!level || shown.error || shown.live || this.stale || this.unsaved()) { return []; }
    return this.unsettled(shown).map((name) => {
      const nets = level.netsNamed(name);
      const target = nets.length ? { trail: level.trail, selection: { net: nets[0] } }
        : find(level.netlist, path.posix.basename(shown.path), `v(${name})`);
      return { name, nets, target: target && 'net' in target.selection ? target : undefined };
    });
  }

  refreshRun(): void {
    if (!this.shown) { return; }
    const nodes = this.failures(this.shown).map(({ name, nets, target }) => ({ name, nets, known: !!target }));
    this.send({ type: 'unsettled', request: this.shown.request, nodes });
    void this.updateValues();
  }

  // The values of the last run

  /** Give the page the values that hold now: another circuit is shown, or a run, a panel or its cursor has changed. */
  async updateValues(ask = false): Promise<void> {
    if (this.reading || !this.valued) {
      this.more = this.reading;
      return;
    }
    this.reading = true;
    try {
      do {
        this.more = false;
        const { shown } = this;
        const level = shown?.level;
        if (!shown || !level) {
          return;
        }
        const wanted = level.quantities(shown.selection);
        const answer = wanted.length ? await this.readValues(shown, wanted, ask) : t('No instance of this subcircuit is shown, so the results have no values for it.');
        ask = false;
        if (this.valued && this.shown === shown && !this.more) {
          this.send({ type: 'values', request: shown.request, ...(typeof answer === 'string' ? { reason: answer } : answer) });
        }
      } while (this.more && this.valued);
    } finally {
      this.reading = false;
    }
  }

  /** The page can only name an element, a terminal, a net or a step of what it was sent. */
  async receive(message: unknown): Promise<void> {
    if (!isObject(message)) {
      return;
    }
    if (message.type === 'ready') {
      this.ready = true;
      this.post();
      return;
    }
    const { shown } = this;
    const level = shown?.level;
    if (!shown || !level || message.request !== shown.request) {
      return;
    }
    const end = ENDS.find((type) => type === message.type);
    if (end) {
      const count = (value: unknown) => typeof value === 'number' ? value : undefined;
      this.ended.fire({ type: end, symbols: count(message.symbols), wires: count(message.wires), problems: count(message.problems), ms: count(message.ms),
        ...(typeof message.reason === 'string' ? { reason: message.reason } : {}),
        ...(message.placed === true ? { placed: true, named: count(message.named) } : {}),
        ...(end === 'valued' ? { values: count(message.values), missing: count(message.missing) } : {}) });
    } else if (message.type === 'select') {
      const selection = this.selection(level, message.selection);
      if (selection || message.selection === null) {
        this.select(selection);
      }
    } else if (message.type === 'open' && typeof message.element === 'number') {
      this.go(level.inside(message.element));
    } else if (message.type === 'choose' && typeof message.name === 'string') {
      this.go(choose(level.netlist, level.trail, message.name));
    } else if (message.type === 'up' && typeof message.index === 'number' && message.index >= 0 && message.index < level.trail.length - 1) {
      this.go(level.trail.slice(0, message.index + 1));
    } else if (message.type === 'goto') {
      await this.goto();
    } else if (message.type === 'unsettled' && typeof message.index === 'number' && Number.isInteger(message.index)) {
      const node = this.failures(shown)[message.index];
      if (node?.target && node.name === message.name) {
        if (!node.nets.length) { this.go(node.target.trail); }
        this.select(node.target.selection);
        this.send({ type: 'select', request: this.shown?.request, selection: node.target.selection });
      }
    } else if (message.type === 'operating' && this.valued && !this.stale && !shown.error) {
      // The page can choose a parameter but never supplies a signal name or a CLI argument.
      const value = level.operating(shown.selection).find((v) => v.element === message.element && v.parameter === message.parameter);
      if (value) { await this.showWaveform(shown, [[value.name]]); }
    } else if (message.type === 'wave' && shown.selection) {
      const groups = level.signals(shown.selection);
      if (groups.length) {
        await this.showWaveform(shown, groups);
      } else {
        warn(t('The results have no signal for this: ground is always 0 V, and a subcircuit needs an instance.'));
      }
    } else if (message.type === 'values') {
      this.valued = message.on === true;
      if (this.valued) { await this.updateValues(true); } else { this.leaveValues(); }
    } else if (message.type === 'edit') {
      const wish = this.wish(level, message);
      if (wish) {
        await this.inOrder(() => this.edit(level, wish, checked(message.places, level.sheet)));
      }
    } else if (typeof message.step === 'number' && Number.isSafeInteger(message.step)) {
      const { step } = message;
      this.step = step;
      const act = message.type === 'moved' ? checked(message.places, level.sheet) : undefined;
      if (act || message.type === 'automatic') {
        await this.inOrder(() => this.move(level, step, act));
      } else if (message.type === 'undo' || message.type === 'redo') {
        await this.inOrder(() => this.retrace(message.type === 'undo'));
      }
    }
  }

  // The places of the symbols

  private places(level: Level): Places | null {
    return this.layout ? placesFor(this.layout.layout, level.circuit, level.sheet) : null;
  }

  private steps(): object {
    const { layout } = this;
    return { fixed: !layout || layout.problem !== undefined, undo: !!layout?.undoable, redo: !!layout?.redoable };
  }

  private inOrder(act: () => Promise<void>): Promise<void> {
    this.moving = this.moving.then(act).catch((error) => warn(String(error)));
    return this.moving;
  }

  /** Tell the page the places that hold now. Without `step` it takes them in any case. */
  private showPlaces(step?: number): void {
    const { shown } = this;
    if (shown?.level) {
      this.send({ type: 'placed', request: shown.request, step, places: this.places(shown.level), ...this.steps() });
    }
  }

  /** Something was moved, or everything is placed automatically again. The page shows it already. */
  private async move(level: Level, step: number, places?: Places): Promise<void> {
    const { layout, shown } = this;
    if (!layout || !shown || step <= this.dropped || !vscode.workspace.isTrusted) {
      return;
    }
    const before = layout.layout.get(level.circuit.name.toLowerCase())?.value;
    const file = path.posix.join(path.posix.dirname(shown.path), layout.name);
    if (places && !layout.exists && layout.problem === undefined && !await this.approveFile(shown.folder, shown.path, file)) {
      this.dropped = this.step; // Also what was moved while the question was open
      return this.showPlaces();
    }
    const reason = this.layout === layout ? await layout.move({ circuit: level.circuit.name, trail: level.trail,
      places: { before, after: places && placed(level.circuit, level.sheet, places, before) } }) : undefined;
    if (reason !== undefined) {
      this.dropped = this.step;
      warn(reason);
      this.tell();
      return this.showPlaces();
    }
    if (this.shown?.level === level) {
      this.send({ type: 'placed', request: this.shown.request, step, ...this.steps() });
    }
  }

  // Edits of the netlist

  /** Whether the circuit that is shown can be edited, or why not. */
  private edits({ netlist, circuit, trail }: Level): true | string {
    const { text, files } = this.shown!;
    return !editable(netlist) ? t('Editing needs a kirimaspice after version 0.0.4, with inspect --stdin.')
      : text === undefined ? t('Only a netlist in UTF-8 can be edited here.')
      : trail[trail.length - 1].circuit && circuit.location?.file !== 0
        ? t('This subcircuit is defined in {0}. Open that file to edit it.', circuit.location ? files[circuit.location.file].path : '?')
      : true;
  }

  private wish(level: Level, { op, element, terminal, to }: Record<string, unknown>): Wish | undefined {
    const has = (e: unknown, k?: unknown): e is number => typeof e === 'number' && !!this.selection(level, { element: e, terminal: k });
    const known = OPS.find((name) => name === op);
    if (known === 'add') {
      return { op: known, element: -1 };
    }
    if (!known || !has(element, terminal)) {
      return undefined;
    }
    const target = !isObject(to) ? undefined : typeof to.net === 'string' ? this.selection(level, { net: to.net }) as Target | undefined
      : has(to.element, to.terminal) && typeof to.terminal === 'number' ? { element: to.element, terminal: to.terminal } : undefined;
    return isObject(to) && !target ? undefined : { op: known, element, to: target, terminal: typeof terminal === 'number' ? terminal : undefined };
  }

  /** Make an edit that the page asked for. Without one, the page can go on as before. */
  private async edit(level: Level, wish: Wish, places?: Places): Promise<void> {
    if (this.shown?.level !== level) {
      return; // The drawing has changed since.
    }
    const reason = await this.change(level, wish, places).catch((error) => error instanceof Refusal ? refused(error) : String(error));
    if (reason) {
      warn(reason);
    }
    if (this.shown?.level === level) {
      this.send({ type: 'edited', request: this.shown.request });
    }
  }

  private async change(level: Level, wish: Wish, places?: Places): Promise<string | undefined> {
    const { shown, layout } = this;
    const can = shown && this.edits(level);
    if (!shown || !layout || !vscode.workspace.isTrusted) {
      return undefined;
    }
    if (can !== true || shown.text === undefined) {
      return String(can);
    }
    const { text } = shown;
    const stale = await this.unread(shown);
    if (stale) {
      return stale;
    }
    const { name } = level.circuit;
    const { circuit: number } = level.trail[level.trail.length - 1];
    const plan = await planned(this.ask, level, new Editor(level, text), wish);
    if (!plan?.edits.length) {
      return undefined;
    }
    const uses = level.netlist.instances.filter((i) => i.circuit === number).length;
    if (number && uses > 1 && !this.told.has(name)) {
      if (!await this.ask.body(name, uses)) {
        return undefined;
      }
      this.told.add(name);
    }
    const next = apply(text, plan.edits);
    const { answer, reason, stopped } = await this.propose(shown, next);
    if (!answer) {
      return stopped ? undefined : reason;
    }
    if ('error' in answer) {
      return t('Nothing was changed, because kirimaspice could not read the netlist after this edit: {0}', this.errorText(answer));
    }
    const other = difference(plan, answer);
    if (other !== undefined) {
      return t('Nothing was changed, because the circuit would differ from what you asked for at {0}. Edit the netlist instead.', other || shown.path);
    }
    const failed = await this.write(shown, plan.edits);
    if (failed) {
      return failed;
    }
    // What the page drew stays where it is, also what had no place in the file yet.
    const before = layout.layout.get(name.toLowerCase())?.value;
    const after = places && placed(level.circuit, level.sheet, places, before);
    const same = !after || !layout.exists || JSON.stringify([...after.elements, ...after.ports]) === JSON.stringify([...before?.elements ?? [], ...before?.ports ?? []]);
    const step: Change = { circuit: name, trail: level.trail, text: { again: plan.edits, back: inverse(text, plan.edits) }, ...(same ? {} : { places: { before, after } }) };
    const lost = await layout.edited(step);
    this.take(shown.folder, shown.path, answer, true, next, true, plan.name);
    this.mention(level.netlist, answer, name, next);
    return lost;
  }

  /** Why the netlist cannot be edited just now: it holds something that the drawing does not show. */
  private async unread(shown: Shown): Promise<string | undefined> {
    const doc = await vscode.workspace.openTextDocument(this.uriOf(shown.folder, shown.files[0])!);
    return shown.error ? t('The netlist cannot be read, so it cannot be edited here. Correct it first.')
      : plainText(doc.getText()) !== shown.text ? t('The netlist has changes that the drawing does not show. Save it first, or choose Open SPICE Schematic again.')
      : undefined;
  }

  /** Let kirimaspice read a text before it is used. */
  private async propose(shown: Shown, text: string): Promise<{ answer?: Netlist | NetlistError; reason?: string; stopped?: boolean }> {
    if (Buffer.byteLength(JSON.stringify(text)) > MAX_FRAME_BYTES - 1000) {
      return { reason: t('The netlist is too large to be edited here.') };
    }
    const { answer, reason, request } = await this.answer(shown.folder, shown.path, true, text);
    return request === this.request && this.shown === shown ? { answer, reason: reason ?? t('kirimaspice gave no answer, so nothing was changed.') } : { stopped: true };
  }

  /** Change the document. The user saves it. Gives the reason if it was not changed. */
  private async write(shown: Shown, edits: Edit[]): Promise<string | undefined> {
    const stale = await this.unread(shown);
    if (stale) {
      return stale;
    }
    const uri = this.uriOf(shown.folder, shown.files[0])!;
    const lines = shown.text!.split('\n');
    const starts: number[] = [];
    lines.reduce((at, line) => { starts.push(at); return at + line.length + 1; }, 0);
    const position = (offset: number) => {
      let [low, high] = [0, starts.length - 1];
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (starts[middle] <= offset) { low = middle; } else { high = middle - 1; }
      }
      return new vscode.Position(low, offset - starts[low]);
    };
    const change = new vscode.WorkspaceEdit();
    change.set(uri, edits.map(({ start, end, text }) => vscode.TextEdit.replace(new vscode.Range(position(start), position(end)), text)));
    this.writing = true;
    try {
      return await vscode.workspace.applyEdit(change) ? undefined : t('VS Code did not change the netlist.');
    } finally {
      this.writing = false;
    }
  }

  /** Undo or repeat an edit. The text was read before, so what it means needs no comparison. */
  private async rewrite(edits: Edit[]): Promise<string | undefined> {
    const { shown } = this;
    if (!shown || shown.text === undefined) {
      return undefined;
    }
    const stale = await this.unread(shown);
    if (stale) {
      return stale;
    }
    const next = apply(shown.text, edits);
    const { answer, reason, stopped } = await this.propose(shown, next);
    if (!answer) {
      return stopped ? t('The netlist was read again meanwhile, so nothing was undone.') : reason;
    }
    const failed = await this.write(shown, edits);
    if (!failed) {
      this.take(shown.folder, shown.path, answer, true, next, true);
    }
    return failed;
  }

  /** Lines that still name something that is gone are not changed, but the user hears of them. */
  private mention(before: Netlist, after: Netlist, circuit: string, text: string): void {
    const left = leftovers(before, after, circuit, text);
    if (left.length) {
      const names = [...new Set(left.map(({ name }) => name))].join(', ');
      const lines = [...new Set(left.map(({ line }) => line))];
      this.ask.leftovers(t('{0} no longer exists here, but the netlist still names it in line {1}. That line was not changed.', names,
        lines.slice(0, 5).join(', ') + (lines.length > 5 ? '…' : '')), () => void this.reveal(lines[0]));
    }
  }

  private async reveal(line: number): Promise<void> {
    const { shown } = this;
    if (shown) {
      const editor = await this.openBeside(this.uriOf(shown.folder, shown.files[0])!);
      const at = new vscode.Position(Math.min(line, editor.document.lineCount) - 1, 0);
      editor.selection = new vscode.Selection(at, at);
      editor.revealRange(new vscode.Range(at, at), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    }
  }

  /** Undo or repeat a step, on the sheet where it was made. */
  private async retrace(back: boolean): Promise<void> {
    const { layout } = this;
    if (!layout || !vscode.workspace.isTrusted) {
      return;
    }
    const { change, reason } = await layout.step(back, (edits) => this.rewrite(edits));
    if (reason !== undefined) {
      this.dropped = this.step;
      warn(reason);
      this.tell();
    }
    const level = this.shown?.level;
    if (change && level && reason === undefined && change.circuit !== level.circuit.name) {
      const there = follow(level.netlist, change.trail);
      if (there.circuit.name === change.circuit) {
        return this.go(there.trail);
      }
    }
    if (change?.text && !change.places && reason === undefined) {
      this.send({ type: 'placed', request: this.shown?.request, ...this.steps() }); // The edit was drawn already.
    } else {
      this.showPlaces();
    }
  }

  private selection(level: Level, value: unknown): Selection | undefined {
    if (!isObject(value)) {
      return undefined;
    }
    const { net, element, terminal } = value;
    const found = typeof net === 'string' ? { net }
      : typeof element === 'number' ? { element, ...(typeof terminal === 'number' ? { terminal } : {}) } : undefined;
    return found && level.has(found) ? found : undefined;
  }

  private go(trail?: Step[]): void {
    if (trail && this.shown?.level) {
      this.shown = { ...this.shown, level: new Level(this.shown.level.netlist, trail), selection: undefined, request: ++this.request };
      this.post();
      this.showMarks();
    }
  }

  // The netlist

  /** The number of the file that a document holds, if its text is the one that kirimaspice read. */
  private fileOf(doc: vscode.TextDocument): number | undefined {
    if (this.shown?.error || this.same.get(doc.uri.toString()) !== doc.version) {
      return undefined;
    }
    return this.fileNumber(doc);
  }

  private fileNumber(doc: vscode.TextDocument): number | undefined {
    const { shown } = this;
    if (!shown) {
      return undefined;
    }
    const match = matchEditor(doc.uri, shown.folder);
    const index = shown.files.findIndex((file) => {
      const uri = this.uriOf(shown.folder, file);
      return uri && match(uri);
    });
    return index < 0 ? undefined : index;
  }

  /** Compare the visible files with what kirimaspice read. Marks are set only where nothing differs. */
  private async compareEditors(): Promise<void> {
    const { shown } = this;
    if (!shown || shown.error) {
      return this.showMarks();
    }
    for (const { document } of vscode.window.visibleTextEditors) {
      const index = this.fileNumber(document);
      const { version } = document;
      const live = index === 0 && shown.live;
      if (index !== undefined && (live || !document.isDirty) && this.same.get(document.uri.toString()) !== version) {
        const text = live ? shown.text : await this.textOf(document.uri, shown.files[index].sha256);
        if (this.shown === shown && text === plainText(document.getText()) && document.version === version) {
          this.same.set(document.uri.toString(), version);
        }
      }
    }
    if (this.shown === shown) {
      this.showMarks();
    }
  }

  /** The text of a file, if it still has the digest that kirimaspice reported. */
  private async textOf(uri: vscode.Uri, sha256: string): Promise<string | undefined> {
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      return createHash('sha256').update(bytes).digest('hex') === sha256
        ? plainText(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) : undefined;
    } catch {
      return undefined;
    }
  }

  /** The word at a place. Its end is only for the mark: up to the next blank, comma, parenthesis or equals sign. */
  private rangeOf(doc: vscode.TextDocument, { line, column }: Place): vscode.Range | undefined {
    if (line > doc.lineCount) {
      return undefined;
    }
    const { text } = doc.lineAt(line - 1);
    const start = utf16Column(text, String(column ?? 1));
    if (start === undefined) {
      return undefined;
    }
    const length = /^[^\s,()=]*/.exec(text.slice(start))![0].length;
    return new vscode.Range(line - 1, start, line - 1, start + Math.max(1, length));
  }

  private showMarks(reveal = false): void {
    const { level, selection } = this.shown ?? {};
    const places = level && selection ? level.places(selection) : [];
    for (const editor of vscode.window.visibleTextEditors) {
      const file = this.fileOf(editor.document);
      const ranges = file === undefined ? [] : places.filter((p) => p.file === file).flatMap((p) => this.rangeOf(editor.document, p) ?? []);
      editor.setDecorations(this.mark, ranges);
      if (reveal && ranges.length && !ranges.some((range) => editor.visibleRanges.some((v) => v.contains(range)))) {
        editor.revealRange(ranges[0], vscode.TextEditorRevealType.InCenter);
      }
    }
  }

  private select(selection: Selection | undefined): void {
    if (this.shown) {
      this.shown.selection = selection;
      this.showMarks(true);
      if (this.valued && this.shown.level?.operating(selection).length) { void this.updateValues(); }
    }
  }

  /** Where the cursor is, the drawing is marked. A place that the selection already covers changes nothing. */
  private cursor(editor: vscode.TextEditor): void {
    const { shown } = this;
    const level = shown?.level;
    const file = this.fileOf(editor.document);
    if (!shown || !level || file === undefined) {
      return;
    }
    const { active } = editor.selection;
    const { text } = editor.document.lineAt(active.line);
    const column = Buffer.byteLength(text.slice(0, active.character)) + 1;
    const end = (place: Place) => {
      const range = this.rangeOf(editor.document, place);
      return range ? Buffer.byteLength(text.slice(0, range.end.character)) + 1 : 0;
    };
    const covered = shown.selection && level.places(shown.selection).some((p) => p.file === file && this.rangeOf(editor.document, p)?.contains(active));
    const found = covered ? undefined : level.at(file, active.line + 1, column, end);
    if (found) {
      shown.selection = found;
      this.showMarks();
      this.send({ type: 'select', request: shown.request, selection: found });
      if (this.valued && level.operating(found).length) { void this.updateValues(); }
    }
  }

  /** Show in Schematic: a signal of a run, if the drawing shows the files that the run read. */
  async locate(folder: vscode.WorkspaceFolder, netlist: string, signal: string, read: { [path: string]: string } | undefined): Promise<void> {
    const shows = () => this.shown && !this.shown.error && this.shown.path === netlist && rootKey(this.shown.folder) === rootKey(folder) ? this.shown : undefined;
    if (!shows()?.level) {
      await this.open(vscode.Uri.joinPath(folder.uri, netlist));
    }
    const shown = shows();
    if (!shown?.level) {
      return; // Not confirmed, or an error that the panel shows
    }
    if (!sameFiles(shown.files, read)) {
      return warn(t('The schematic does not show the files that this run read. Save the netlist and run it again to link them.'));
    }
    const found = find(shown.level.netlist, path.posix.basename(netlist), signal);
    if (!found) {
      return warn(t('The schematic has nothing with the name {0}.', signal));
    }
    this.panel?.reveal(undefined, false);
    if (found.trail.length !== shown.level.trail.length || found.trail.some((step, i) => step.path !== shown.level!.trail[i].path)) {
      this.go(found.trail);
    }
    this.select(found.selection);
    this.send({ type: 'select', request: this.shown?.request, selection: found.selection });
  }

  /** Show in Netlist: the only way from the drawing into another file. */
  private async goto(): Promise<void> {
    const { shown } = this;
    if (!shown?.level || !shown.selection) {
      return;
    }
    if (shown.error) {
      return warn(t('The netlist cannot be read, so the places of this drawing are no longer known. Correct it first.'));
    }
    const [place] = shown.level.places(shown.selection);
    if (!place) {
      return warn(t('kirimaspice reported no place in a file for this.'));
    }
    const file = shown.files[place.file];
    const uri = this.uriOf(shown.folder, file);
    if (!uri) {
      return warn(t('{0} is outside the workspace folder. To open it, add its folder to kirimasim.spiceLibraryFolders in the user settings.', file.path));
    }
    try {
      const editor = await this.openBeside(uri);
      const doc = editor.document;
      await this.compareEditors();
      const range = this.shown?.files === shown.files && this.fileOf(doc) !== undefined ? this.rangeOf(doc, place) : undefined;
      if (range) {
        editor.selection = new vscode.Selection(range.start, range.start);
        editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
      } else {
        warn(t('{0} is not the text that kirimaspice read, so the place is not shown. Save it to update the drawing.', file.path));
      }
    } catch (error) {
      warn(t('{0} cannot be opened: {1}', file.path, error instanceof Error ? error.message : String(error)));
    }
  }

  private async openBeside(uri: vscode.Uri): Promise<vscode.TextEditor> {
    const doc = await vscode.workspace.openTextDocument(uri);
    const column = vscode.window.visibleTextEditors.find((e) => e.document === doc)?.viewColumn
      ?? vscode.window.visibleTextEditors.find((e) => e.viewColumn !== this.panel?.viewColumn)?.viewColumn ?? vscode.ViewColumn.Beside;
    return vscode.window.showTextDocument(doc, { viewColumn: column, preview: true });
  }

  // Changes

  private tell(note = this.note): void {
    const text = note ?? this.unsaved() ?? this.layout?.trouble();
    this.note = note;
    if (this.shown && this.stale !== text) {
      this.stale = text;
      this.send({ type: 'stale', text });
      this.refreshRun();
    }
  }

  private saved(doc: vscode.TextDocument): void {
    if (this.fileNumber(doc) !== undefined) {
      this.update();
    }
  }

  /** Read the netlist again: the file, or what an editor holds. */
  private update(doc?: vscode.TextDocument): void {
    const { shown } = this;
    if (shown && vscode.workspace.isTrusted) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.inspect(shown.folder, shown.path, true, doc?.isDirty ? plainText(doc.getText()) : undefined), SETTLE_MS);
    }
  }

  private edited(doc: vscode.TextDocument, reason?: vscode.TextDocumentChangeReason): void {
    const index = this.shown && !this.writing ? this.fileNumber(doc) : undefined;
    if (!this.shown || index === undefined) {
      return;
    }
    // After an edit in the schematic, the drawing shows what the editor holds. It then follows an undo there,
    // and the file if the edits are given up.
    if (index === 0 && this.shown.live) {
      const text = plainText(doc.getText());
      if (doc.isClosed || !doc.isDirty && text !== this.shown.text) {
        return this.update();
      }
    }
    if (index === 0 && reason !== undefined && this.known.size > 1) {
      const text = plainText(doc.getText());
      if (text !== this.shown.text && this.known.has(digest(text))) {
        return this.update(doc);
      }
    }
    if (this.shown.error) {
      return;
    }
    this.tell();
    if (doc.isDirty) {
      this.showMarks();
    } else {
      void this.compareEditors(); // The edits were undone or saved.
    }
  }

  private unsaved(): string | undefined {
    const { shown } = this;
    const file = vscode.workspace.textDocuments.filter((doc) => doc.isDirty).map((doc) => {
      const index = this.fileNumber(doc);
      return index === 0 && shown?.live && plainText(doc.getText()) === shown.text ? undefined : index;
    }).find((n) => n !== undefined);
    return file === undefined ? undefined
      : file === 0 && shown?.live ? t('{0} has edits that the drawing does not show. It follows when you save.', shown.files[file].path)
      : t('{0} has unsaved edits. The drawing shows the saved netlist and follows when you save.', shown!.files[file].path);
  }

  /** A change on disk that no editor made, such as a checkout. It starts no program by itself. */
  private watch(): void {
    this.watchers.forEach((watcher) => watcher.dispose());
    this.watchers = [];
    const { shown } = this;
    for (const file of shown?.files ?? []) {
      if (!shown || file.rel === undefined) {
        continue;
      }
      const target = vscode.Uri.joinPath(shown.folder.uri, file.rel);
      this.watchers.push(watchFile(target, async () => {
        const bytes = await Promise.resolve(vscode.workspace.fs.readFile(target)).catch(() => undefined);
        const changed = !bytes || createHash('sha256').update(bytes).digest('hex') !== file.sha256;
        if (changed && this.shown?.files === shown.files && !this.running && !this.timer) {
          this.tell(t('{0} changed on disk. Choose Open SPICE Schematic to draw it again.', file.path));
        }
      }));
    }
  }

  /** ENV-08: nothing of a removed workspace folder stays open. */
  release(key: string): void {
    if (this.shown && rootKey(this.shown.folder) === key) {
      this.panel?.dispose();
    }
  }

  dispose(): void {
    this.panel?.dispose();
    this.close();
    this.subscriptions.forEach((s) => s.dispose());
  }
}

const digest = (text: string) => createHash('sha256').update(text).digest('hex');

/** VS Code gives all lines of a document the same end. */
function plainText(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}
