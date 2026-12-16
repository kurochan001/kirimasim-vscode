// Explicit commands only. Opening a report never reaches this controller.

import { hostname } from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { ServiceClient } from './client';
import { Choice, Edit, Job, Kind, Preview, review, Snapshot, State } from './execution';
import { ServiceError } from './protocol';
import { folderPath, rootKey, Services } from './services';
import { noLinks } from './text';

const t = vscode.l10n.t;
const warn = (message: string) => void vscode.window.showWarningMessage(noLinks(message));
const quote = (value: string) => JSON.stringify(value).replace(/[\u2028-\u202e\u2066-\u2069]/g,
  (char) => '\\u' + char.charCodeAt(0).toString(16));

function status(state: State): string {
  switch (state) {
    case 'waiting': return t('Waiting');
    case 'running': return t('Running');
    case 'stopping': return t('Stop requested');
    case 'cancelled': return t('Cancelled');
    case 'finished': return t('Finished');
    case 'failedToStart': return t('Failed to start');
    case 'endUnconfirmed': return t('End unconfirmed');
  }
}

async function confirm(plan: Preview, dirty: Edit[]): Promise<Choice> {
  const run = dirty.length ? t('Run from Disk') : t('Run');
  const save = t('Save and Review Again');
  const detail = [
    t('Workspace folder and working directory  {0}', quote(plan.cwd)),
    t('Host  {0} ({1})', quote(hostname()), vscode.env.remoteName || t('local')),
    t('Executable  {0}', quote(plan.executable)),
    t('Top  {0}', plan.top),
    t('Sources in order  {0}', Object.keys(plan.sources).map(quote).join(', ')),
    t('Arguments  {0}', plan.args.map(quote).join(', ')),
    t('New output directory  {0}', plan.output),
    t('Time limit  {0} s', plan.timeoutSeconds),
  ];
  if (dirty.length) {
    detail.push(t('Unsaved edits in {0}. Running from disk ignores these edits.', dirty.map((f) => quote(f.name)).join(', ')));
  }
  const choice = await vscode.window.showWarningMessage(
    plan.kind === 'inspect' ? t('Inspect this design with kirimasim?') : t('Run this simulation with kirimasim?'),
    { modal: true, detail: noLinks(detail.join('\n')) }, ...(dirty.length ? [save, run] : [run]));
  return choice === save ? 'save' : choice === run ? 'disk' : undefined;
}

async function ordered(names: string[]): Promise<string[] | undefined> {
  const remaining = [...names];
  const result: string[] = [];
  while (remaining.length > 1) {
    const pick = await vscode.window.showQuickPick([
      { label: t('Keep the remaining files in this order'), index: -1 },
      ...remaining.map((name, index) => ({ label: quote(name), index })),
    ], { title: t('Choose source {0} of {1}', result.length + 1, names.length) });
    if (!pick) {
      return;
    }
    if (pick.index < 0) {
      break;
    }
    result.push(...remaining.splice(pick.index, 1));
  }
  return result.concat(remaining);
}

interface Session {
  folder: vscode.WorkspaceFolder;
  job?: Job;
}

export class Jobs implements vscode.Disposable {
  private readonly sessions = new Map<ServiceClient, Session>();

  constructor(private readonly services: Services,
    private readonly showResult: (uri: vscode.Uri, digest: string, code: number | null) => Promise<void>) {}

  async launch(kind: Kind): Promise<void> {
    const files = await vscode.window.showOpenDialog({
      canSelectFiles: true, canSelectFolders: false, canSelectMany: true,
      filters: { SystemVerilog: ['sv', 'v'] }, openLabel: t('Select Sources'),
    });
    if (!files?.length) {
      return;
    }
    const folder = vscode.workspace.getWorkspaceFolder(files[0]);
    const root = folder && folderPath(folder);
    if (!root || !folder || files.some((uri) => vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() !== rootKey(folder))) {
      warn(t('Select sources in one workspace folder on this host.'));
      return;
    }
    const sources = await ordered(files.map((uri) => path.relative(root, uri.fsPath).split(path.sep).join('/')));
    if (!sources) {
      return;
    }
    const top = await vscode.window.showInputBox({ prompt: t('Top module name'),
      validateInput: (name) => /^[a-zA-Z_][a-zA-Z_0-9$]*$/.test(name) ? undefined : t('Enter a simple module identifier.') });
    if (!top) {
      return;
    }
    let instrument = false;
    if (kind === 'simulation') {
      const preset = await vscode.window.showQuickPick([
        { label: t('Four-state simulation and coverage'), instrument: false },
        { label: t('Also collect line and branch coverage and VCD (incompatible with U0 scan)'), instrument: true },
      ], { title: t('Select measurements') });
      if (!preset) {
        return;
      }
      instrument = preset.instrument;
    }
    const selected = new Map(files.map((uri) => [uri.toString(), path.relative(root, uri.fsPath).split(path.sep).join('/')]));
    const edits = () => vscode.workspace.textDocuments.flatMap((doc) => {
      const name = selected.get(doc.uri.toString());
      return doc.isDirty && name ? [{ name, version: doc.version, save: () => doc.save() }] : [];
    });
    const config = vscode.workspace.getConfiguration('kirimasim', folder.uri);
    const timeoutSeconds = config.get<number>('runTimeoutSeconds') ?? 600;
    const current = () => vscode.workspace.isTrusted && files.every((uri) =>
      vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() === rootKey(folder));
    if (!current()) {
      return;
    }
    const client = this.services.runner(folder);
    const session: Session = { folder };
    this.sessions.set(client, session);
    try {
      await client.start();
      const checked = await review(
        () => client.request<Preview>('runs.preview', { kind, top, sources, instrument, timeoutSeconds }),
        edits, confirm, () => !client.closed && current());
      if (!checked) {
        return;
      }
      const { plan } = checked;
      const result = await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification, title: noLinks(t('Kirimasim · {0} · {1}', top, plan.output)), cancellable: true,
      }, async (progress, token) => {
        if (!checked.stillCurrent() || token.isCancellationRequested) {
          warn(t('Run skipped. Review the current inputs before starting again.'));
          return;
        }
        const job = session.job = new Job(plan, client);
        const subscription = token.onCancellationRequested(() => job.cancel());
        try {
          return await job.run((state) => progress.report({ message: status(state) }));
        } finally {
          subscription.dispose();
          session.job = undefined;
        }
      });
      if (result) {
        this.notify(plan, result);
        if (result.state === 'finished' && result.result === plan.result && result.resultSha256 && current() && !client.closed) {
          await this.showResult(vscode.Uri.joinPath(folder.uri, plan.result), result.resultSha256, result.exitCode ?? null);
        }
      }
    } catch (error) {
      const reason = error instanceof ServiceError ? error.code + ' · ' + error.message : String(error);
      warn(t('Kirimasim could not complete the request. {0}', reason));
    } finally {
      this.sessions.delete(client);
      client.dispose();
    }
  }

  private notify(plan: Preview, result: Snapshot): void {
    const parts = [plan.top, status(result.state), plan.output];
    if (typeof result.exitCode === 'number') {
      parts.push(t('exit code {0}', result.exitCode));
    }
    if (result.stopReason === 'timeout') {
      parts.push(t('Time limit reached'));
    }
    if (result.recordError) {
      parts.push(t('Could not write completion.json'));
    }
    if (result.truncated?.length) {
      parts.push(t('Truncated output in {0}', result.truncated.join(', ')));
    }
    if (result.state === 'finished' && !result.result) {
      parts.push(t('No readable result. Check stderr.log.'));
    }
    const message = noLinks(parts.join(' · '));
    if (result.state === 'finished' && result.exitCode === 0 && result.result && !result.recordError && !result.truncated?.length) {
      void vscode.window.showInformationMessage(message);
    } else {
      warn(message);
    }
  }

  async cancel(): Promise<void> {
    const running = [...this.sessions.values()].flatMap(({ job, folder }) => job ? [{
      label: job.plan.top, description: folder.name, detail: job.plan.output, job,
    }] : []);
    if (!running.length) {
      void vscode.window.showInformationMessage(t('There is no active Kirimasim run to stop.'));
      return;
    }
    const picked = await vscode.window.showQuickPick(running, { title: t('Select the run to stop') });
    picked?.job.cancel();
  }

  release(key: string): void {
    for (const [client, session] of this.sessions) {
      if (rootKey(session.folder) === key) {
        client.dispose();
        this.sessions.delete(client);
      }
    }
  }

  dispose(): void {
    for (const client of this.sessions.keys()) {
      client.dispose();
    }
    this.sessions.clear();
  }
}
