// Display a saved report without running a tool. Each workspace folder owns its current selection.
import * as path from 'node:path';
import * as vscode from 'vscode';
import { Comparison, comparisons } from './lintComparison';
import { LintDiff } from './lintDiff';
import type { ServiceClient } from './client';
import {
  configurationLabel, editorHash, finding, Finding, gateMessage, LintLocation, policyMessage, reportMessage, Span, summaries, targets, waiverDelay,
} from './lintReport';
import { ListResult, OpenResult, ServiceError } from './protocol';
import { folderPath, matchEditor, rootKey, sameFile, Services } from './services';
import { noLinks } from './text';

const t = vscode.l10n.t;
const warn = (text: string) => void vscode.window.showWarningMessage(noLinks(text));
const stale = () => t('The lint selection or an input changed. Open the report again after checking the files.');
const asRange = (span: Span) => new vscode.Range(...span);

interface RelatedPick extends vscode.QuickPickItem {
  target: LintLocation;
}

interface FindingPick extends vscode.QuickPickItem {
  row: Finding;
  report: Report;
}

type ChooseLocation = (items: RelatedPick[]) => Thenable<RelatedPick | undefined>;
const pickLocation: ChooseLocation = (items) => vscode.window.showQuickPick(items,
  { title: t('Show Related Lint Locations…'), matchOnDescription: true, matchOnDetail: true });

interface Selection {
  token: symbol;
  config: string;
  policy: string;
  gate: 'pass' | 'fail';
  rows: Finding[];
}

interface Report extends Selection {
  folder: vscode.WorkspaceFolder;
  client: ServiceClient;
  id: string;
  paths: vscode.Uri[];
  hashes: Map<string, string>;
  /** Set only after verification. Problems belong to the report, independently of the open editors. */
  byFile?: Map<string, Finding[]>;
  watcher: vscode.Disposable;
  checking?: Promise<boolean>;
  recheck?: boolean;
}

function relative(folder: vscode.WorkspaceFolder, uri: vscode.Uri): string {
  return path.relative(folder.uri.fsPath, uri.fsPath).split(path.sep).join('/');
}

function inFolder(folder: vscode.WorkspaceFolder, uri: vscode.Uri): boolean {
  return folder.uri.scheme === uri.scheme && folder.uri.authority === uri.authority && !uri.query && !uri.fragment
    && vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() === rootKey(folder);
}

function matchesOther(row: Finding, diagnostics: vscode.Diagnostic[]): boolean {
  return row.originals.some((original) => diagnostics.some((diag) => {
    const code = typeof diag.code === 'object' ? diag.code.value : diag.code;
    return diag.source === original.origin && String(code) === original.id && diag.message === original.message
      && diag.range.isEqual(asRange(original.span));
  }));
}

const severities = { error: vscode.DiagnosticSeverity.Error, warning: vscode.DiagnosticSeverity.Warning,
  advice: vscode.DiagnosticSeverity.Information };

export class LintReports implements vscode.Disposable, vscode.HoverProvider, vscode.CodeActionProvider {
  private readonly reports = new Map<string, Report>();
  private readonly diff = new LintDiff();
  private readonly pending = new Map<string, symbol>();
  private readonly problems = vscode.languages.createDiagnosticCollection('kirimasim-lint');
  private readonly style = vscode.window.createTextEditorDecorationType({
    isWholeLine: true, after: { margin: '0 0 0 2em', color: new vscode.ThemeColor('editorCodeLens.foreground') },
  });
  private readonly subscriptions: vscode.Disposable[];
  private readonly documents = new Map<vscode.TextDocument, { report: Report; version: number; rows: Finding[] }>();
  private showSummary = true;

  constructor(private readonly services: Services) {
    const selector = [{ scheme: 'file' }, { scheme: 'vscode-remote' }];
    this.subscriptions = [
      this.diff,
      vscode.languages.registerHoverProvider(selector, this),
      vscode.languages.registerCodeActionsProvider(selector, this, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
      vscode.workspace.onDidOpenTextDocument((doc) => this.attach(doc)),
      vscode.workspace.onDidCloseTextDocument((doc) => this.detach(doc)),
      vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
        if (document.isDirty || contentChanges.length) {
          for (const report of this.reports.values()) {
            if (report.paths.some(matchEditor(document.uri, report.folder))) {
              this.expire(report);
            }
          }
        }
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        for (const report of this.reports.values()) {
          if (report.paths.some((uri) => !inFolder(report.folder, uri))) {
            this.expire(report);
          }
        }
      }),
      vscode.window.onDidChangeVisibleTextEditors(() => this.paint()),
      vscode.languages.onDidChangeDiagnostics(({ uris }) => {
        for (const uri of uris) {
          const folder = vscode.workspace.getWorkspaceFolder(uri);
          const report = folder && this.reports.get(rootKey(folder));
          if (!folder || !report?.byFile || !this.current(report) || !inFolder(folder, uri)) {
            continue;
          }
          const rows = report.byFile.get(relative(folder, uri));
          if (rows?.some((row) => row.originals.length)) {
            this.diagnose(uri, rows);
          }
        }
      }),
    ];
  }

  dispose(): void {
    this.clear();
    this.subscriptions.forEach((sub) => sub.dispose());
    this.problems.dispose();
    this.style.dispose();
  }

  /** Invalidate pending opens too. A late response cannot restore an old selection. */
  release(key: string): void {
    this.pending.delete(key);
    const report = this.reports.get(key);
    if (!report) {
      return;
    }
    this.reports.delete(key);
    this.diff.expire(key);
    report.watcher.dispose();
    for (const file of report.byFile?.keys() ?? []) {
      this.problems.delete(vscode.Uri.joinPath(report.folder.uri, file));
    }
    for (const [doc, active] of this.documents) {
      if (active.report === report) {
        this.documents.delete(doc);
      }
    }
    this.paint();
    if (!report.client.closed) {
      void report.client.request('results.close', { runId: report.id }).catch(() => undefined);
    }
  }

  clear(): void {
    this.pending.clear();
    for (const key of this.reports.keys()) {
      this.release(key);
    }
  }

  private expire(report: Report): void {
    const key = rootKey(report.folder);
    if (this.reports.get(key) === report) {
      this.release(key);
      warn(waiverDelay(report.rows, Date.now()) === 0
        ? t('A lint waiver expired. Run lint again and open the new report.') : stale());
    }
  }

  private current(report: Report): boolean {
    const key = rootKey(report.folder);
    return vscode.workspace.isTrusted && this.reports.get(key) === report && this.services.current(key) === report.client;
  }

  private clean(report: Report): boolean {
    return report.paths.every((uri) => inFolder(report.folder, uri))
      && !vscode.workspace.textDocuments.some((doc) => doc.isDirty && report.paths.some(matchEditor(doc.uri, report.folder)));
  }

  /** Re-read all inputs after a filesystem event and before jumping to a finding. */
  private async verify(report: Report): Promise<boolean> {
    if (!this.current(report)) {
      return false;
    }
    if (report.checking) {
      // Many files may arrive together. All waiters need the check after the latest event.
      report.recheck = true;
      return report.checking;
    }
    report.checking = this.checkInputs(report);
    return report.checking;
  }

  private async checkInputs(report: Report): Promise<boolean> {
    try {
      do {
        report.recheck = false;
        const reply = await report.client.request<{ changed?: unknown; unchecked?: string[] }>('results.check',
          { runId: report.id, paths: [] });
        if (reply.changed || reply.unchecked?.length !== 0 || !this.current(report) || !this.clean(report)) {
          this.expire(report);
          return false;
        }
      } while (report.recheck);
      return true;
    } catch {
      this.expire(report);
      return false;
    } finally {
      report.checking = undefined;
    }
  }

  private watchWaivers(report: Report): vscode.Disposable {
    let timer: NodeJS.Timeout | undefined;
    let disposed = false;
    const schedule = () => {
      clearTimeout(timer);
      const delay = waiverDelay(report.rows, Date.now());
      if (disposed || delay === undefined) {
        return;
      }
      if (delay > 0) {
        timer = setTimeout(schedule, delay);
      } else {
        // Ask the reader before clearing marks. Avoid a tight loop if the host clock moves.
        void this.verify(report).then((valid) => {
          if (valid && !disposed) {
            clearTimeout(timer);
            timer = setTimeout(schedule, 60000);
          }
        });
      }
    };
    if (!report.rows.some((row) => row.waiver)) {
      return vscode.Disposable.from();
    }
    schedule();
    const focus = vscode.window.onDidChangeWindowState((state) => {
      if (state.focused) {
        schedule();
      }
    });
    return new vscode.Disposable(() => {
      disposed = true;
      clearTimeout(timer);
      focus.dispose();
    });
  }

  private watch(report: Report): vscode.Disposable {
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(report.folder, '**/*'));
    const check = (uri: vscode.Uri) => {
      // A directory moved into place can introduce a higher-priority header in one event.
      if (report.paths.some((target) => sameFile(uri, target) || (uri.scheme === target.scheme
          && uri.authority === target.authority && target.path.startsWith(uri.path + '/')))) {
        void this.verify(report);
      }
    };
    return vscode.Disposable.from(watcher, watcher.onDidChange(check), watcher.onDidCreate(check), watcher.onDidDelete(check));
  }

  /** Choose the report and its independent reference. Both paths are relative to the CLI workspace root. */
  async choose(uri?: vscode.Uri): Promise<void> {
    const file = uri ?? (await vscode.window.showOpenDialog({ canSelectMany: false,
      filters: { JSON: ['json'] }, openLabel: t('Open Lint Report') }))?.[0];
    if (!file) {
      return;
    }
    const selected = (await vscode.window.showOpenDialog({ defaultUri: vscode.Uri.joinPath(file, '..'), canSelectMany: false,
      filters: { JSON: ['json'] }, title: t('Choose the independently saved configuration and inputs (selected.json)'),
      openLabel: t('Verify Lint Inputs') }))?.[0];
    if (!selected) {
      return;
    }
    try {
      const report = await this.open(file, selected);
      if (report) {
        this.notify(report, false);
      }
    } catch (error) {
      const why = error instanceof ServiceError ? error.code + ' · ' + error.message : String(error);
      const action = t('Open as Text');
      if (await vscode.window.showWarningMessage(noLinks(t('Cannot verify the lint report. {0}', why)), action) === action) {
        await vscode.window.showTextDocument(file);
      }
    }
  }

  /** Read the output directory explicitly chosen by the user. Never launch a gate or a regression. */
  async chooseGate(uri?: vscode.Uri): Promise<void> {
    if (!vscode.workspace.isTrusted) {
      return;
    }
    const directory = uri ?? (await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true,
      canSelectMany: false, openLabel: t('Open Lint Gate'), title: t('Choose the folder containing report.json and selected.json') }))?.[0];
    if (!directory) {
      return;
    }
    try {
      const result = await this.openGate(directory);
      if (!result) {
        return;
      }
      this.notify(result, true);
    } catch (error) {
      if (error instanceof ServiceError && error.code === 'INCOMPLETE' && error.body.field === 'checks') {
        warn(t('Lint analysis is incomplete. Check the lint output before using this gate.'));
      } else if (error instanceof ServiceError && error.body.field === 'lintGate') {
        warn(t('A lint gate needs a selected.json with both reportSha256 and exitCode. For an older selection, use Open Lint Report.'));
      } else {
        warn(t('Cannot verify the lint gate. Choose the original report.json and selected.json folder. {0}',
          error instanceof Error ? error.message : String(error)));
      }
    }
  }

  private notify({ gate, rows, config, policy, token }: Selection, regression: boolean): void {
    const outcome = (regression ? gateMessage : reportMessage)(gate, rows, t);
    const message = [outcome, policy, config].filter(Boolean).join(' · ');
    if (!rows.length) {
      void vscode.window.showInformationMessage(message);
      return;
    }
    const show = t('Show Lint Findings…');
    const answer = regression && gate === 'fail' ? vscode.window.showWarningMessage(message, show)
      : vscode.window.showInformationMessage(message, show);
    void answer.then((action) => action === show ? this.show(undefined, undefined, token) : undefined);
  }

  async openGate(directory: vscode.Uri) {
    return this.open(vscode.Uri.joinPath(directory, 'report.json'), vscode.Uri.joinPath(directory, 'selected.json'), true);
  }

  async open(file: vscode.Uri, selected: vscode.Uri, gate = false): Promise<Selection | undefined> {
    const folder = vscode.workspace.getWorkspaceFolder(file);
    if (!vscode.workspace.isTrusted || !folder || !folderPath(folder) || !inFolder(folder, file)
        || !inFolder(folder, selected) || sameFile(file, selected)) {
      throw new Error(t('Choose two different files in the same trusted workspace folder.'));
    }
    const key = rootKey(folder);
    this.release(key);
    const token = Symbol();
    this.pending.set(key, token);
    const current = () => this.pending.get(key) === token && inFolder(folder, file) && vscode.workspace.isTrusted;
    let client: ServiceClient | undefined;
    let opened: OpenResult | undefined;
    let retained = false;
    try {
      client = await this.services.get(folder);
      if (!current()) {
        return;
      }
      opened = await client.request<OpenResult>('results.open',
        { path: relative(folder, file), lintSelection: relative(folder, selected), ...(gate ? { lintGate: true } : {}) });
      if (!current()) {
        return;
      }
      if (opened.kind !== 'lint' || (opened.gate !== 'pass' && opened.gate !== 'fail') || !Array.isArray(opened.watchedPaths)) {
        throw new Error(t('Malformed lint finding.'));
      }
      const config = configurationLabel(opened.profile, opened.configSha256, t);
      const rows: Finding[] = [];
      let cursor: string | null = null;
      do {
        const page: ListResult = await client.request('results.list', { runId: opened.runId, view: 'lint', cursor, limit: 20 });
        if (!current()) {
          return;
        }
        rows.push(...page.items.map((item) => finding(item, t)));
        cursor = page.next;
      } while (cursor);
      const result: Selection = { gate: opened.gate, rows, token, config, policy: policyMessage(opened.policyCounts, t) };
      const report: Report = { ...result, id: opened.runId, folder, client, hashes: targets(opened.editors),
        paths: opened.watchedPaths.map((name) => vscode.Uri.joinPath(folder.uri, name)), watcher: vscode.Disposable.from() };
      if (!this.clean(report)) {
        throw new Error(stale());
      }
      report.watcher = vscode.Disposable.from(this.watch(report), this.watchWaivers(report));
      this.reports.set(key, report);
      retained = true;
      if (!await this.verify(report) || !current()) {
        return;
      }
      const byFile = new Map<string, Finding[]>();
      for (const row of rows) {
        if (row.file && row.span && report.hashes.has(row.file)) {
          const group = byFile.get(row.file) ?? [];
          group.push(row);
          byFile.set(row.file, group);
        }
      }
      report.byFile = byFile;
      // Validate all existing buffers before publishing any diagnostics, including closed files.
      for (const doc of vscode.workspace.textDocuments) {
        this.attach(doc);
      }
      if (!current() || !this.current(report)) {
        return;
      }
      for (const [file, group] of byFile) {
        this.diagnose(vscode.Uri.joinPath(folder.uri, file), group);
      }
      this.paint();
      return result;
    } finally {
      if (this.pending.get(key) === token) {
        this.pending.delete(key);
      }
      if (!retained && opened && client && !client.closed) {
        void client.request('results.close', { runId: opened.runId }).catch(() => undefined);
      }
    }
  }

  private attach(doc: vscode.TextDocument): void {
    const folder = vscode.workspace.getWorkspaceFolder(doc.uri);
    const report = folder && this.reports.get(rootKey(folder));
    if (!folder || !report?.byFile || !this.current(report) || doc.isClosed || doc.isDirty || !inFolder(folder, doc.uri)) {
      return;
    }
    const file = relative(folder, doc.uri);
    const hash = report.hashes.get(file);
    if (!hash || this.documents.has(doc)) {
      return;
    }
    if (editorHash(doc.getText()) !== hash) {
      this.expire(report);
      return;
    }
    const rows = report.byFile.get(file) ?? [];
    this.documents.set(doc, { report, version: doc.version, rows });
    this.paint();
  }

  private detach(doc: vscode.TextDocument): void {
    if (this.documents.delete(doc)) {
      this.paint();
    }
  }

  private diagnose(uri: vscode.Uri, rows: Finding[]): void {
    const existing = rows.some((row) => row.originals.length) ? vscode.languages.getDiagnostics(uri) : [];
    const diagnostics = rows.filter((row) => !matchesOther(row, existing)).map((row) => {
      const diag = new vscode.Diagnostic(asRange(row.span!), row.message, severities[row.severity]);
      diag.source = 'kirima-lint';
      diag.code = row.rule;
      // VS Code can follow links in this already verified document. Other files need a fresh check before opening.
      const links = row.related.flatMap((item) => item.file === row.file && item.span
        ? [new vscode.DiagnosticRelatedInformation(new vscode.Location(uri, asRange(item.span)), item.message)] : []);
      if (links.length) {
        diag.relatedInformation = links;
      }
      return diag;
    });
    // This collection also emits a change event. Only publish a changed set.
    const prior = this.problems.get(uri) ?? [];
    if (prior.length !== diagnostics.length || prior.some((d, i) => !d.range.isEqual(diagnostics[i].range)
        || d.code !== diagnostics[i].code || d.message !== diagnostics[i].message || d.severity !== diagnostics[i].severity)) {
      this.problems.set(uri, diagnostics);
    }
  }

  private at(doc: vscode.TextDocument, selection: vscode.Range): Finding[] {
    const info = this.documents.get(doc);
    if (!info || !this.current(info.report) || info.version !== doc.version || doc.isDirty) {
      return [];
    }
    return info.rows.filter((row) => {
      const range = asRange(row.span!);
      // A finding opened from the list selects the entire span. A lone caret at its end is outside.
      return range.contains(selection) && selection.start.isBefore(range.end);
    });
  }

  provideHover(doc: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    const rows = this.at(doc, new vscode.Range(position, position));
    if (rows.length) {
      return new vscode.Hover(rows.map((r) => new vscode.MarkdownString().appendCodeblock(r.details, 'text')), asRange(rows[0].span!));
    }
    return undefined;
  }

  /** Do not propose a partial name, a macro, or a range which differs from the saved comparison. */
  private comparison(doc: vscode.TextDocument, selection: vscode.Range): { row: Finding; choices: Comparison[] } | undefined {
    const matches = this.at(doc, selection).filter((row) => row.comparison);
    if (matches.length !== 1) {
      return;
    }
    const [row] = matches;
    const range = asRange(row.span!);
    const line = doc.lineAt(range.start.line).text;
    if (/[\w$.'`\\]$/.test(line.slice(0, range.start.character)) || /^[\w$.\[\]]/.test(line.slice(range.end.character))) {
      return;
    }
    const choices = comparisons(row.comparison!, doc.getText(range), t);
    return choices.length ? { row, choices } : undefined;
  }

  provideCodeActions(doc: vscode.TextDocument, range: vscode.Range): vscode.CodeAction[] {
    if (!this.comparison(doc, range)) {
      return [];
    }
    const title = t('Preview Lint Comparison…');
    const action = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix);
    action.command = { title, command: 'kirimasim.previewLintComparison' };
    return [action];
  }

  async preview(editor = vscode.window.activeTextEditor, choose: (items: Comparison[]) => Thenable<Comparison | undefined> =
    (items) => vscode.window.showQuickPick(items, { title: t('Preview Lint Comparison…'), matchOnDetail: true })): Promise<void> {
    const info = editor && this.documents.get(editor.document);
    const match = editor && this.comparison(editor.document, editor.selection);
    if (!editor || !info || !match) {
      void vscode.window.showInformationMessage(t('Place the cursor on a verified KL-TB-001 comparison with a supported suggestion.'));
      return;
    }
    const { row, choices } = match;
    const chosen = await choose(choices);
    if (!chosen || !choices.includes(chosen) || !await this.verify(info.report)) {
      return;
    }
    if (vscode.window.activeTextEditor !== editor || this.comparison(editor.document, editor.selection)?.row !== row) {
      return;
    }
    await this.diff.show(rootKey(info.report.folder), row.span![0], chosen);
  }

  /** Expose the decoration text to the desktop suite. VS Code only supports setting it. */
  labels(doc: vscode.TextDocument): Map<number, string> {
    const info = this.documents.get(doc);
    return this.showSummary && info && this.current(info.report) && info.version === doc.version && !doc.isDirty
      ? summaries(info.rows, t) : new Map();
  }

  private paint(): void {
    for (const editor of vscode.window.visibleTextEditors) {
      editor.setDecorations(this.style, [...this.labels(editor.document)].map(([line, text]) => ({
        range: editor.document.lineAt(line).range, renderOptions: { after: { contentText: text } },
      })));
    }
  }

  toggle(): void {
    this.showSummary = !this.showSummary;
    this.paint();
  }

  async show(choose: (items: FindingPick[]) => Thenable<FindingPick | undefined> =
    (items) => vscode.window.showQuickPick(items, { title: t('Show Lint Findings…'), matchOnDescription: true, matchOnDetail: true }),
    chooseLocation: ChooseLocation = pickLocation, token?: symbol): Promise<void> {
    // A notification can outlive a selection, including a reopen of exactly the same configuration.
    const reports = [...this.reports.values()].filter((r) => r.byFile && this.current(r) && (!token || r.token === token));
    if (token && !reports.length) {
      return;
    }
    const choices: FindingPick[] = reports.flatMap((report) => report.rows.map((row) => ({
      label: row.rule + ' · ' + row.summary, description: [row.status, report.folder.name, row.position, report.config].join(' · '),
      detail: row.waiver?.label ?? (row.reason ? [row.reason, ...row.related.filter((link) => link.span).map((link) => link.position)].join(' · ')
        : row.message), row, report,
    })));
    if (!choices.length) {
      void vscode.window.showInformationMessage(this.reports.size ? t('The selected lint reports contain no findings.')
        : t('Open a lint report to see its findings.'));
      return;
    }
    const pick = await choose(choices);
    if (!pick || !choices.includes(pick) || !this.current(pick.report)) {
      return;
    }
    const { row, report } = pick;
    if (!row.file || !row.span) {
      if (row.related.some((link) => link.span)) {
        const targets = this.links([row]);
        const details = { label: t('Show Details'), description: row.reason, target: row };
        targets.push(details);
        const link = await chooseLocation(targets);
        if (!link || !targets.includes(link) || !this.current(report)) {
          return;
        }
        if (link !== details) {
          await this.follow(report, link.target);
          return;
        }
      }
      if (await this.verify(report)) {
        void vscode.window.showInformationMessage(noLinks(row.reason ?? ''), { modal: true, detail: noLinks(row.details) });
      }
      return;
    }
    await this.reveal(report, row);
  }

  private links(rows: Finding[]): RelatedPick[] {
    return rows.flatMap((row) => row.related.map((target) => ({
      label: target.message, description: [row.rule, target.position].join(' · '), detail: target.reason, target,
    })));
  }

  async related(editor = vscode.window.activeTextEditor, choose: ChooseLocation = pickLocation): Promise<void> {
    const info = editor && this.documents.get(editor.document);
    const choices = editor && info ? this.links(this.at(editor.document, editor.selection)) : [];
    if (!info || !choices.length) {
      void vscode.window.showInformationMessage(t('Place the cursor on a lint finding with related locations.'));
      return;
    }
    const pick = await choose(choices);
    if (pick && choices.includes(pick) && this.current(info.report)) {
      await this.follow(info.report, pick.target);
    }
  }

  private async follow(report: Report, target: LintLocation): Promise<void> {
    if (target.reason) {
      void vscode.window.showInformationMessage(noLinks(target.reason));
      return;
    }
    await this.reveal(report, target);
  }

  private async reveal(report: Report, row: LintLocation): Promise<void> {
    if (!row.file || !row.span || !report.hashes.has(row.file) || !await this.verify(report)) {
      return;
    }
    const uri = vscode.Uri.joinPath(report.folder.uri, row.file);
    let doc: vscode.TextDocument;
    try {
      doc = await vscode.workspace.openTextDocument(uri);
    } catch {
      this.expire(report);
      return;
    }
    const info = this.documents.get(doc);
    if (!info || info.report !== report || info.version !== doc.version || doc.isDirty || !this.current(report)) {
      return warn(stale());
    }
    const selection = asRange(row.span);
    if (!doc.validateRange(selection).isEqual(selection) || editorHash(doc.getText()) !== report.hashes.get(row.file)) {
      this.expire(report);
      return;
    }
    await vscode.window.showTextDocument(doc, { selection });
  }
}
