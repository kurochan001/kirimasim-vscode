// Explicit commands only. Opening a report never reaches this controller.

import { hostname } from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { ServiceClient } from './client';
import { Backend, canSaveEdits, Choice, Edit, endedWithResult, inputPaths, Job, Kind, overlappingEdits, Preview, review, RunRequest, Snapshot, subject } from './execution';
import { ServiceError } from './protocol';
import { processState } from './records';
import type { RunEntry } from './runs';
import { coverageAssociation, designChangedWarning, exitWarning, filesChangedWarning, inputsChangedWarning, jobsRemainWarning, outputConflictWarning, seedList, variables } from './format';
import { folderPath, matchEditor, rootKey, Services } from './services';
import { noLinks, quote } from './text';

const t = vscode.l10n.t;
const warn = (message: string) => void vscode.window.showWarningMessage(noLinks(message));

interface RunDialogs {
  showOpenDialog(options: vscode.OpenDialogOptions): Thenable<vscode.Uri[] | undefined>;
  showInputBox(options: vscode.InputBoxOptions): Thenable<string | undefined>;
  showQuickPick<T extends vscode.QuickPickItem>(items: readonly T[], options: vscode.QuickPickOptions): Thenable<T | undefined>;
  showWarningMessage(message: string, options: vscode.MessageOptions, ...items: string[]): Thenable<string | undefined>;
}

/** What a rerun repeats. The saved plan names the script or build, so this is known before the tool starts. */
function rerunDetail(plan: Preview): string[] {
  const { script, build, simulator } = plan.runner ?? {};
  return [
    t('Regression  {0}', quote(plan.regression ?? '')),
    t('Test  {0}', quote(plan.test ?? '')),
    t('Failed seeds, all of which run again  {0}', seedList(plan.seeds, t)),
    script !== undefined ? t('Script of the saved plan  {0}', quote(script))
      : t('Build of the saved plan  {0} ({1})', quote(build ?? ''), simulator ?? '-'),
    t('Root of the plan  {0}', quote(plan.root ?? '')),
    ...(plan.environment ? [t('Environment variables  {0}', variables(plan.environment))] : []),
  ];
}

async function confirm(dialogs: RunDialogs, plan: Preview, dirty: Edit[]): Promise<Choice> {
  const run = dirty.length ? t('Run from Disk') : t('Run');
  const save = t('Save and Review Again');
  const detail = [
    t('Workspace folder and working directory  {0}', quote(plan.cwd)),
    t('Host  {0} ({1})', quote(hostname()), vscode.env.remoteName || t('local')),
    t('Executable  {0}', quote(plan.executable)),
    ...(plan.kind === 'rerun' ? rerunDetail(plan) : plan.kind === 'spice' ? [t('Netlist  {0}', quote(plan.netlist ?? ''))] : [
      t('Top  {0}', subject(plan)),
      t('Sources in order  {0}', Object.keys(plan.sources ?? {}).map(quote).join(', ')),
    ]),
    t('Arguments  {0}', plan.args.map(quote).join(', ')),
    t('New output directory  {0}', plan.output),
    t('Time limit  {0} s', plan.timeoutSeconds),
  ];
  if (plan.backend && plan.depth !== undefined) {
    detail.push(t('Checker  {0}', plan.backend), t('Depth  {0} samples (0 to {1})', plan.depth, plan.depth - 1));
    if (plan.companion) {
      detail.push(t('Companion executable  {0}', quote(plan.companion)));
    }
  }
  if (plan.kind === 'rerun') {
    detail.push(t('The plan decides what is started, with your permissions. A second attempt with waveforms follows each new failure.'));
  }
  if (plan.kind === 'spice') {
    detail.push(t('Before and after the run, the program names the files that it reads (inspect). Their hashes go into the run record.'),
      t('Files that commands of the netlist write, such as write, go into the output directory too.'),
      t('Stopping the run discards its waveform.'));
  }
  if (plan.kind === 'scan' && plan.inputs) {
    detail.push(t('UNR plan  {0}', quote(plan.inputs.plan.path)),
      t('Simulation result  {0}', quote(plan.inputs.result.path)),
      t('Coverage file  {0}', quote(plan.inputs.coverage.path)),
      coverageAssociation(plan.coverageVerified === true, t),
      plan.simulationSourcesVerified ? t('Selected RTL matches the simulation request and completion checks.')
        : t('The RTL at simulation completion is unverified. Check the source versions before scanning.'));
  }
  if (dirty.length) {
    const names = new Set(dirty.map((f) => quote(f.name)));
    detail.push(t('Unsaved edits in {0}. Running from disk ignores these edits.', [...names].join(', ')));
  }
  if (overlappingEdits(dirty)) {
    detail.push(t('Multiple unsaved documents refer to one input. Dismiss to resolve the edits before saving.'));
  }
  for (const edit of dirty) {
    if (edit.linkedAs) {
      detail.push(t('{0} is a hard link to {1}. Review the edits in the editor before saving.', quote(edit.linkedAs), quote(edit.name)));
    }
  }
  if (dirty.some((edit) => !edit.save && !edit.linkedAs)) {
    detail.push(t('The extension cannot save edited results, coverage or run records. Dismiss to review them in the editor.'));
  }
  const choice = await dialogs.showWarningMessage(
    plan.kind === 'formal' ? t('Run bounded formal verification?')
      : plan.kind === 'scan' ? t('Scan this plan with kirimasim-unr U0?')
      : plan.kind === 'rerun' ? t('Run the failed attempts of this test again?')
      : plan.kind === 'spice' ? t('Run this netlist with kirimaspice?')
      : plan.kind === 'inspect' ? t('Inspect this design with kirimasim?') : t('Run this simulation with kirimasim?'),
    { modal: true, detail: noLinks(detail.join('\n')) }, ...(canSaveEdits(dirty) ? [save, run] : [run]));
  return choice === save ? 'save' : choice === run ? 'disk' : undefined;
}

async function ordered(dialogs: RunDialogs, names: string[]): Promise<string[] | undefined> {
  const remaining = [...names];
  const result: string[] = [];
  while (remaining.length > 1) {
    const pick = await dialogs.showQuickPick([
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
  /** Shows the record of a run of kirimaspice, and its waveforms if there are any. */
  showSpice: (folder: vscode.WorkspaceFolder, plan: Preview, result: Snapshot) => Promise<void> = async () => undefined;

  constructor(private readonly services: Services,
    private readonly showResult: (uri: vscode.Uri, digest: string, code: number | null, owner: vscode.WorkspaceFolder,
      attempts?: string) => Promise<RunEntry | undefined | void>,
    private readonly dialogs: RunDialogs = vscode.window) {}

  /** Run the netlist of the active editor, or the one that was chosen. */
  async runSpice(uri = vscode.window.activeTextEditor?.document.uri): Promise<void> {
    const folder = uri && vscode.workspace.getWorkspaceFolder(uri);
    const root = folder && folderPath(folder);
    if (!uri || !folder || !root) {
      warn(t('Open a netlist in a workspace folder of files on this host.'));
      return;
    }
    const netlist = path.relative(root, uri.fsPath).split(path.sep).join('/');
    await this.execute(folder, { kind: 'spice', netlist }, [netlist]);
  }

  /** Repeat the failed attempts of one test. Returns the new regression when it was opened. */
  async rerun(folder: vscode.WorkspaceFolder, attempts: { regression: string; resultsSha256: string; test: string },
    recordedRoot: unknown): Promise<RunEntry | undefined> {
    const root = typeof recordedRoot === 'string' ? recordedRoot : await this.planRoot(folder);
    return root === undefined ? undefined : this.execute(folder, { kind: 'rerun', root, ...attempts },
      [path.posix.join(attempts.regression, 'regression.json')]);
  }

  /** An older regression, or one from another host, names no root in this folder. */
  private async planRoot(folder: vscode.WorkspaceFolder): Promise<string | undefined> {
    const own = { label: t('The workspace folder'), description: folder.name };
    const other = { label: t('Choose Another Folder…') };
    const choice = await this.dialogs.showQuickPick([own, other], { title: t('Where Are the Files That the Plan Names?') });
    if (choice !== other) {
      return choice && '.';
    }
    const [picked] = await this.dialogs.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
      defaultUri: folder.uri, openLabel: t('Use as Root of the Plan') }) ?? [];
    if (picked && vscode.workspace.getWorkspaceFolder(picked)?.uri.toString() !== rootKey(folder)) {
      warn(t('The root of the plan must be inside the same workspace folder.'));
      return undefined;
    }
    return picked && (path.relative(folder.uri.fsPath, picked.fsPath).split(path.sep).join('/') || '.');
  }

  async launch(kind: Exclude<Kind, 'rerun' | 'spice'>): Promise<void> {
    const files = await this.dialogs.showOpenDialog({
      canSelectFiles: true, canSelectFolders: false, canSelectMany: kind === 'simulation' || kind === 'inspect',
      filters: kind === 'scan' ? { JSON: ['json'] } : { SystemVerilog: ['sv', 'v'] },
      openLabel: kind === 'scan' ? t('Select UNR Plan') : kind === 'formal' ? t('Select a Self-Contained DUT') : t('Select Sources'),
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
    const paths = files.map((uri) => path.relative(root, uri.fsPath).split(path.sep).join('/'));
    if (kind === 'scan') {
      await this.execute(folder, { kind, plan: paths[0] }, paths);
      return;
    }
    const sources = await ordered(this.dialogs, paths);
    if (!sources) {
      return;
    }
    const identifier = kind === 'formal' ? /^[a-zA-Z_][a-zA-Z_0-9]*$/ : /^[a-zA-Z_][a-zA-Z_0-9$]*$/;
    const top = await this.dialogs.showInputBox({ prompt: t('Top module name'),
      validateInput: (name) => identifier.test(name) ? undefined : t('Enter a simple module identifier.') });
    if (!top) {
      return;
    }
    if (kind === 'formal') {
      const depth = await this.dialogs.showInputBox({
        prompt: t('Number of samples (2 to 256), starting at sample 0'), value: '3',
        validateInput: (n) => /^[1-9][0-9]{0,2}$/.test(n) && Number(n) >= 2 && Number(n) <= 256
          ? undefined : t('Enter an integer from 2 to 256.'),
      });
      if (!depth) {
        return;
      }
      const checkers: Array<vscode.QuickPickItem & { backend: Backend; antecedents?: true }> = [
        { label: 'Native', description: 'kirimasim-formal-native', backend: 'native' },
        { label: t('Native with antecedents'), backend: 'native', antecedents: true,
          description: t('kirimasim-formal-native · also finds assertions that nothing triggers · only for a single clock') },
        { label: 'InFormal', description: 'kirimasim-formal', backend: 'informal' },
      ];
      const method = await this.dialogs.showQuickPick(checkers, { title: t('Choose one checker for this run') });
      if (!method) {
        return;
      }
      await this.execute(folder, { kind, top, sources, depth: Number(depth), backend: method.backend,
        ...(method.antecedents ? { antecedents: true } : {}) }, sources);
      return;
    }
    if (kind === 'inspect') {
      const choices: Array<vscode.QuickPickItem & { schematic: boolean }> = [
        { label: t('Hierarchy, ports and parameters'), schematic: false },
        { label: t('Hierarchy and schematics'), schematic: true,
          description: t('kirimasim 0.7.4 or later · only for a design that kirimasim can simulate') },
      ];
      const choice = await this.dialogs.showQuickPick(choices, { title: t('Select what to inspect') });
      if (!choice) {
        return;
      }
      await this.execute(folder, { kind, top, sources, instrument: false,
        ...(choice.schematic ? { schematic: true } : {}) }, sources);
      return;
    }
    const waveDigest = vscode.workspace.getConfiguration('kirimasim', folder.uri).get<boolean>('waveformDigest') ?? true;
    const digest = waveDigest ? t('kirimasim 0.7.2 or later, or turn off kirimasim.waveformDigest') : undefined;
    const presets: Array<vscode.QuickPickItem & { waveFormat?: 'vcd' | 'fst'; extendedCoverage?: boolean; toggleCoverage?: boolean }> = [
      { label: t('Four-state simulation and coverage') },
      { label: t('Also collect line and branch coverage and VCD (incompatible with U0 scan)'), waveFormat: 'vcd', description: digest },
      { label: t('Also collect line and branch coverage and FST (incompatible with U0 scan)'), waveFormat: 'fst', description: digest },
      { label: t('Line, branch, expression and FSM coverage'),
        description: t('kirimasim 0.7.1 or later · no waveform · incompatible with U0 scan'), extendedCoverage: true },
      { label: t('Line, branch, toggle, expression and FSM coverage'),
        description: t('Like the previous one, with two counts for each bit of a signal'), extendedCoverage: true, toggleCoverage: true },
    ];
    const preset = await this.dialogs.showQuickPick(presets, { title: t('Select measurements') });
    if (preset) {
      const { waveFormat, extendedCoverage, toggleCoverage } = preset;
      await this.execute(folder, { kind, top, sources, instrument: !!waveFormat || !!extendedCoverage,
        waveFormat, extendedCoverage, toggleCoverage, ...(waveFormat && waveDigest ? { waveDigest } : {}) }, sources);
    }
  }

  private async execute(folder: vscode.WorkspaceFolder, request: RunRequest,
    paths: string[]): Promise<RunEntry | undefined> {
    const rerun = request.kind === 'rerun';
    const spice = request.kind === 'spice';
    const select = (names: string[], inputs?: Preview['inputs'], records?: Preview['simulationRecords']) => {
      if (rerun) {
        // The saved regression is evidence. One that a rerun made lies below runs/, which can be a nested folder.
        return names.map((name) => ({ name, uri: vscode.Uri.joinPath(folder.uri, name), readOnly: true,
          projectOutput: /^runs\/[0-9a-f]{32}\//.test(name) }));
      }
      // Only the paired results and their fixed records can span a nested runs folder.
      const run = inputs && /^(runs\/[0-9a-f]{32})\/result\.json$/.exec(inputs.result.path)?.[1];
      const paired = !!run && inputs?.coverage.path === run + '/coverage.json';
      return names.map((name) => {
        const record = records && Object.hasOwn(records, name)
          && (name === run + '/request.json' || name === run + '/completion.json');
        const readOnly = name === inputs?.result.path || name === inputs?.coverage.path || !!record;
        return { name, uri: vscode.Uri.joinPath(folder.uri, name), readOnly, projectOutput: paired && readOnly };
      });
    };
    let selected = select(paths);
    const edits = () => vscode.workspace.textDocuments.flatMap((doc): Edit[] => {
      if (!doc.isDirty) {
        return [];
      }
      const local = vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.toString() === rootKey(folder);
      const match = matchEditor(doc.uri, folder);
      const inputs = selected.flatMap((input) => {
        const via = match(input.uri);
        // A hard link inside this project can belong to a nested folder.
        // It blocks saving but never becomes a selected input of the parent.
        return via && (via === 'hardLink' || local || input.projectOutput) ? [{ ...input, via }] : [];
      });
      if (!inputs.length) {
        // A plan names scripts, and a netlist includes files. Ask about every unsaved file of the folder.
        return (rerun || spice) && local && doc.uri.scheme === folder.uri.scheme ? [{
          name: path.relative(folder.uri.fsPath, doc.uri.fsPath).split(path.sep).join('/'), document: doc, version: doc.version,
          save: () => doc.save() }] : [];
      }
      // If any spelling names raw output, preserve its read-only status.
      const linked = inputs.find((input) => input.via === 'hardLink');
      const target = linked ?? inputs.find((input) => input.readOnly) ?? inputs[0];
      return [{ name: target.name, document: doc, version: doc.version,
        linkedAs: linked ? path.relative(folder.uri.fsPath, doc.uri.fsPath).split(path.sep).join('/') : undefined,
        save: linked || target.readOnly ? undefined : () => doc.save() }];
    });
    const config = vscode.workspace.getConfiguration('kirimasim', folder.uri);
    const timeoutSeconds = config.get<number>('runTimeoutSeconds') ?? 600;
    const current = () => vscode.workspace.isTrusted && selected.every(({ uri, projectOutput }) =>
      vscode.workspace.getWorkspaceFolder(projectOutput ? folder.uri : uri)?.uri.toString() === rootKey(folder));
    if (!current()) {
      return undefined;
    }
    const client = this.services.runner(folder, request);
    const session: Session = { folder };
    this.sessions.set(client, session);
    try {
      await client.start();
      const checked = await review(async () => {
        const plan = await client.request<Preview>('runs.preview', { ...request, timeoutSeconds });
        selected = select(inputPaths(plan), plan.inputs, plan.simulationRecords);
        if (!current()) {
          warn(t('All inputs must belong to the same trusted workspace folder.'));
        }
        return plan;
      }, edits, (plan, dirty) => confirm(this.dialogs, plan, dirty), () => !client.closed && current());
      if (!checked) {
        return undefined;
      }
      const { plan } = checked;
      const result = await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification, title: noLinks(t('Kirimasim · {0} · {1}', subject(plan), plan.output)), cancellable: true,
      }, async (progress, token) => {
        if (!checked.stillCurrent() || token.isCancellationRequested) {
          warn(t('Run skipped. Review the current inputs before starting again.'));
          return undefined;
        }
        const job = session.job = new Job(plan, client);
        const subscription = token.onCancellationRequested(() => job.cancel());
        try {
          return await job.run((state, reason) => progress.report({
            message: state === 'stopping' && reason === 'timeout'
              ? t('Time limit reached. Waiting for the process group to stop.') : processState(state, t),
          }));
        } finally {
          subscription.dispose();
          session.job = undefined;
        }
      });
      if (result) {
        this.notify(folder, plan, result);
        if (spice && result.state === 'finished' && !result.recordError && current() && !client.closed) {
          await this.showSpice(folder, plan, result);
          return undefined;
        }
        if (endedWithResult(plan, result) && result.result === plan.result && result.resultSha256
            && !result.recordError && current() && !client.closed) {
          return await this.showResult(vscode.Uri.joinPath(folder.uri, plan.result), result.resultSha256, result.exitCode ?? null, folder,
            result.attemptsSha256) || undefined;
        }
      }
      return undefined;
    } catch (error) {
      warn(this.failure(error, rerun));
      return undefined;
    } finally {
      this.sessions.delete(client);
      client.dispose();
    }
  }

  private failure(error: unknown, rerun: boolean): string {
    if (!(error instanceof ServiceError)) {
      return t('Kirimasim could not complete the request. {0}', String(error));
    }
    const { code, field, unsupportedOptions } = error.body;
    if (rerun && code === 'INCOMPLETE' && field === 'plan.json') {
      return t('This regression keeps no plan.json, so its attempts cannot run again.');
    }
    if (rerun && code === 'REFUSED' && field === 'output') {
      return t('The new run would be written into this regression. Open the folder above it and start from there.');
    }
    if (rerun && code === 'STALE_REFERENCE') {
      return t('The regression changed after it was opened. Reopen it before running an attempt again.');
    }
    if (field === 'simulation.rtl') {
      return t('The RTL changed since simulation or could not be verified at completion. Run the simulation again before scanning.');
    }
    if (field === 'simulation.record') {
      return t('The simulation record is incomplete or inconsistent. Restore the original run or simulate again.');
    }
    if (field?.startsWith('files.coverage_sha256')) {
      return t('U0 scan requires the original coverage file. Check files.coverage_sha256 in the simulation result.');
    }
    if (Array.isArray(unsupportedOptions)) {
      return t('U0 scan cannot use {0}. Select a separate simulation without these options.', unsupportedOptions.join(', '));
    }
    return t('Kirimasim could not complete the request. {0}', error.code + ' · ' + error.message);
  }

  private notify(folder: vscode.WorkspaceFolder, plan: Preview, result: Snapshot): void {
    const state = processState(result.state, t, result.cancelledBeforeLaunch);
    if (result.cancelledBeforeLaunch && !result.started) {
      void vscode.window.showInformationMessage(state);
      return;
    }
    const parts = [subject(plan), state, plan.output];
    const waves = Object.keys(result.waves ?? {}).length > 0;
    if (typeof result.exitCode === 'number') {
      parts.push(t('exit code {0}', result.exitCode));
    }
    if (result.stopReason === 'timeout') {
      parts.push(t('Time limit reached'));
    }
    if (result.outputConflict) {
      parts.push(outputConflictWarning(t));
    }
    if (result.inputsChanged) {
      parts.push(inputsChangedWarning(t));
    }
    if (result.recordError) {
      parts.push(t('Could not write completion.json'));
    }
    if (result.truncated?.length) {
      parts.push(t('Truncated output in {0}', result.truncated.join(', ')));
    }
    if (result.sourcesVerified === false && plan.kind === 'spice') {
      parts.push(filesChangedWarning(t));
    } else if (result.sourcesVerified === false) {
      parts.push(t('Inputs changed or could not be checked after the run. Go to Source is unavailable.'));
    }
    if (result.exitMismatch) {
      parts.push(exitWarning(plan.kind, t));
    }
    if (result.designChanged) {
      parts.push(designChangedWarning(t));
    } else if (result.inputMismatch) {
      const mismatch: Record<Kind, string> = {
        inspect: t('The design hierarchy does not match the confirmed top. The result was left unopened.'),
        formal: t('The report does not match the confirmed checker, top or depth. The result was left unopened.'),
        simulation: t('The simulation arguments differ from the preview. The result was left unopened.'),
        scan: t('The scan manifest does not match the confirmed inputs. The result was left unopened.'),
        rerun: t('The new regression does not hold the confirmed attempts. It was left unopened.'),
        spice: '', // Its arguments are checked when the record is opened.
      };
      parts.push(mismatch[plan.kind]);
    } else if (result.jobsMayRemain) {
      parts.push(jobsRemainWarning(t));
    } else if (plan.kind === 'rerun' && result.result) {
      parts.push(result.state === 'cancelled' ? t('The new regression holds the attempts that ended before the stop.')
        : result.exitCode === 0 ? t('Every attempt passed. Waveforms are written only after a failure.')
        : t('At least one attempt did not pass. Its second attempt was started with waveforms.'));
    } else if (plan.kind === 'rerun' && result.state === 'finished' && result.exitCode === 2) {
      parts.push(t('kirimasim-regress refused the request. Check stderr.log.'));
    } else if (result.schematicRefused) {
      parts.push(t('This kirimasim has no schematics. Use 0.7.4 or later, or inspect the hierarchy only.'));
    } else if (result.waveDigestRefused) {
      parts.push(t('This kirimasim cannot record the SHA-256 of a waveform. Use 0.7.2 or later, or turn off the setting kirimasim.waveformDigest.'));
    } else if (plan.schematic && result.state === 'finished' && result.exitCode === 2) {
      parts.push(t('kirimasim could not prepare the design for schematics. Check stderr.log, or inspect the hierarchy only.'));
    } else if (plan.antecedents && result.state === 'finished' && result.exitCode === 2 && !result.result) {
      parts.push(t('The checker refused the design or the check of antecedents. Check stderr.log, or run Native without it.'));
    } else if (plan.kind === 'spice') {
      if (result.state === 'finished' && !result.recordError) {
        parts.push(...(result.exitCode ? [t('kirimaspice reported a failure. Check stderr.log.')]
          : waves ? [] : [t('The run wrote no waveform. What it printed is in stdout.log.')]));
      }
    } else if (result.state === 'finished' && !result.result && !result.recordError && !result.truncated?.includes('design.json')) {
      parts.push(t('No readable result. Check stderr.log.'));
    }
    const message = noLinks(parts.join(' · '));
    if (result.recordError) {
      void vscode.window.showWarningMessage(message);
      return;
    }
    const review = t('View Run Record');
    // An attempt that fails again is what a rerun is for.
    const ok = result.state === 'finished' && (result.exitCode === 0 || (plan.kind === 'rerun' && result.exitCode === 1)) && (result.result || plan.kind === 'spice')
      && result.sourcesVerified !== false && !result.exitMismatch && !result.jobsMayRemain && !result.truncated?.length;
    const setting = t('Open Setting');
    const response = ok ? vscode.window.showInformationMessage(message, review)
      : vscode.window.showWarningMessage(message, ...(result.waveDigestRefused ? [setting] : []), review);
    void response.then((choice) => {
      if (choice === setting) {
        void vscode.commands.executeCommand('workbench.action.openSettings', 'kirimasim.waveformDigest');
      } else if (choice === review && vscode.workspace.isTrusted &&
          vscode.workspace.workspaceFolders?.some((item) => rootKey(item) === rootKey(folder))) {
        void vscode.commands.executeCommand('kirimasim.openResults', vscode.Uri.joinPath(folder.uri, plan.output));
      }
    });
  }

  async cancel(): Promise<void> {
    const running = [...this.sessions.values()].flatMap(({ job, folder }) => job ? [{
      label: subject(job.plan), description: folder.name, detail: job.plan.output, job,
    }] : []);
    if (!running.length) {
      void vscode.window.showInformationMessage(t('There is no active Kirimasim run to stop.'));
      return;
    }
    const picked = await this.dialogs.showQuickPick(running, {
      title: t('Select the run to stop'), matchOnDescription: true, matchOnDetail: true,
    });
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
