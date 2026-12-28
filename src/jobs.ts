// Explicit commands only. Opening a report never reaches this controller.

import { existsSync } from 'node:fs';
import { hostname } from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { ServiceClient } from './client';
import { Backend, canSaveEdits, Choice, Edit, endedWithResult, inputPaths, Job, Kind, overlappingEdits, PlanTest, Preview, regresses, review, RunRequest, Snapshot, subject } from './execution';
import { ServiceError } from './protocol';
import { processState } from './records';
import type { RunEntry } from './runs';
import { coverageAssociation, designChangedWarning, exitWarning, filesChangedWarning, inputsChangedWarning, jobsRemainWarning, outputConflictWarning, seedList, shortList, variables } from './format';
import { folderPath, matchEditor, rootKey, Services } from './services';
import { Action, Control, Given, givenText, originOf, seconds, spiceTime, standing } from './spiceControl';
import { changeSettings } from './spiceSettings';
import { noLinks, quote } from './text';

const t = vscode.l10n.t;
const warn = (message: string) => void vscode.window.showWarningMessage(noLinks(message));

interface RunDialogs {
  showOpenDialog(options: vscode.OpenDialogOptions): Thenable<vscode.Uri[] | undefined>;
  showInputBox(options: vscode.InputBoxOptions): Thenable<string | undefined>;
  showQuickPick<T extends vscode.QuickPickItem>(items: readonly T[], options: vscode.QuickPickOptions & { canPickMany: true }): Thenable<T[] | undefined>;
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
      : t('Build of the saved plan  {0} ({1})', quote(build ?? ''), simulator === undefined ? '-' : quote(simulator)),
    t('Root of the plan  {0}', quote(plan.root ?? '')),
    ...(plan.environment ? [t('Environment variables  {0}', variables(plan.environment))] : []),
  ];
}

/** The scripts and simulators, or nothing if only kirimasim-regress can read the plan. */
function startDetail({ starts = [], startCount = starts.length }: Preview): string[] {
  const names = starts.map((words) => words.map(quote).join(' '));
  return names.length ? [t('Scripts and simulators  {0}', shortList(names, t, startCount))] : [];
}

/** What a plan starts. Only kirimasim-regress reads a workbook or a CSV file, so its tests have no names here. */
function planDetail(plan: Preview): string[] {
  const { tests = [], tags = [], testCount, selectedCount, runs, missingScripts } = plan;
  const beside = Object.keys(plan.sources ?? {}).filter((file) => file !== plan.plan);
  return [
    t('Plan  {0}', quote(plan.plan ?? '')),
    ...(beside.length ? [t('Files that belong to it  {0}', beside.map(quote).join(', '))] : []),
    tests.length ? t('Tests  {0} of {1}: {2}', tests.length, testCount ?? '-', shortList(tests.map(quote), t))
      : tags.length ? t('Tests  {0} of {1}, with the tag {2}', selectedCount ?? '-', testCount ?? '-', shortList(tags.map(quote), t))
      : testCount === undefined ? t('Tests  all. Their names are unknown before the run, because only kirimasim-regress reads this kind of file.')
      : t('Tests  all {0} of the plan', testCount),
    ...(runs === undefined ? [] : [t('Runs  {0}, without repetitions', runs)]),
    ...startDetail(plan),
    ...(testCount !== undefined && !plan.planTests ? [t('The plan has too many tests to choose from them here, so all of them run.')] : []),
    t('Root of the plan  {0}', quote(plan.root ?? '')),
    ...(missingScripts ? [t('Not found below this root  {0}', missingScripts.map(quote).join(', '))] : []),
  ];
}

/** What dv.py of a UVM project starts. It finds its own tools, so none of the paths in the settings applies. */
function projectDetail(plan: Preview): string[] {
  return [
    t('Item table  {0}', quote(plan.table ?? '')),
    t('Tests  {0} of {1}, with the tag {2}', plan.selectedCount ?? '-', plan.testCount ?? '-', shortList((plan.tags ?? []).map(quote), t)),
    ...(plan.runs === undefined ? [] : [t('Runs  {0}, without repetitions', plan.runs)]),
    ...startDetail(plan),
  ];
}

async function confirm(dialogs: RunDialogs, plan: Preview, dirty: Edit[], paused: boolean): Promise<Choice> {
  const run = dirty.length ? t('Run from Disk') : t('Run');
  const save = t('Save and Review Again');
  const detail = [
    t('Workspace folder and working directory  {0}', quote(plan.cwd)),
    t('Host  {0} ({1})', quote(hostname()), vscode.env.remoteName || t('local')),
    t('Executable  {0}', quote(plan.executable)),
    ...(plan.kind === 'rerun' ? rerunDetail(plan) : plan.kind === 'regression' ? planDetail(plan) : plan.kind === 'uvmRegression' ? projectDetail(plan) : plan.kind === 'spice' ? [t('Netlist  {0}', quote(plan.netlist ?? '')),
      ...(plan.set ? [t('In place of the values of the netlist  {0}', givenText(plan.set, t))] : []),
      ...(plan.probe ? [t('Also recorded  {0}', plan.probe.join(', '))] : [])] : [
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
  if (plan.kind === 'regression') {
    detail.push(t('The plan decides what is started, with your permissions. The configuration files of kirimasim-regress apply too.'));
  }
  if (plan.kind === 'uvmRegression') {
    detail.push(t('dv.py and the item table of this project decide what is started, with your permissions. dv.py builds into build/ and starts kirimasim-regress for each part.'),
      t('It finds its tools through PATH, KIRIMASIM and KIRIMA_TOOLS of the extension host, not through the settings.'));
  }
  if (plan.kind === 'spice') {
    detail.push(t('Before and after the run, the program names the files that it reads (inspect). Their hashes go into the run record.'),
      t('Files that commands of the netlist write, such as write, go into the output directory too.'),
      ...(paused ? [t('The simulation pauses at the first point of its transient analysis. This needs a kirimaspice newer than 0.0.4.')] : []),
      t('Stopping the run keeps the points computed so far. With kirimaspice up to 0.0.4 it discards the waveform.'));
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
      : plan.kind === 'regression' ? t('Run this regression with kirimasim-regress?')
      : plan.kind === 'uvmRegression' ? t('Run the regression of this UVM project?')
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
  /** Of a run of kirimaspice that takes requests. */
  control?: Control;
}

export class Jobs implements vscode.Disposable {
  private readonly sessions = new Map<ServiceClient, Session>();
  /** Retire diagnostics of the previous run after confirmation, before the first point. */
  startSpice: (folder: vscode.WorkspaceFolder, plan: Preview) => void = () => undefined;
  /** Shows the record of a run of kirimaspice, and its waveforms if there are any. */
  showSpice: (folder: vscode.WorkspaceFolder, plan: Preview, result: Snapshot) => Promise<void> = async () => undefined;
  /** Shows the waveforms of a run that goes on, and that it has ended. */
  followSpice: (folder: vscode.WorkspaceFolder, plan: Preview, control: Control, act: (action: Action) => void) => void = () => undefined;
  leaveSpice: (folder: vscode.WorkspaceFolder, plan: Preview) => void = () => undefined;

  constructor(private readonly services: Services,
    private readonly showResult: (uri: vscode.Uri, digest: string, code: number | null, owner: vscode.WorkspaceFolder,
      attempts?: string) => Promise<RunEntry | undefined | void>,
    private readonly dialogs: RunDialogs = vscode.window) {}

  /** Run the netlist of the active editor, or the one that was chosen, with `set` in place of its own values. */
  async runSpice(uri = vscode.window.activeTextEditor?.document.uri, paused = false, set?: Given, probe?: string[]): Promise<void> {
    const folder = uri && vscode.workspace.getWorkspaceFolder(uri);
    const root = folder && folderPath(folder);
    if (!uri || !folder || !root) {
      warn(t('Open a netlist in a workspace folder of files on this host.'));
      return;
    }
    const netlist = path.relative(root, uri.fsPath).split(path.sep).join('/');
    await this.execute(folder, { kind: 'spice', netlist, ...(set ? { set } : {}), ...(probe?.length ? { probe } : {}) }, [netlist], undefined, paused);
  }

  /** Repeat the failed attempts of one test. Returns the new regression when it was opened. */
  async rerun(folder: vscode.WorkspaceFolder, attempts: { regression: string; resultsSha256: string; test: string },
    recordedRoot: unknown): Promise<RunEntry | undefined> {
    const root = typeof recordedRoot === 'string' ? recordedRoot : await this.planRoot(folder);
    return root === undefined ? undefined : this.execute(folder, { kind: 'rerun', root, ...attempts },
      [path.posix.join(attempts.regression, 'regression.json')]);
  }

  /** Run a verification plan, or some of its tests. Returns the regression when it was opened. */
  async regress(): Promise<RunEntry | undefined> {
    const [file] = await this.dialogs.showOpenDialog({ canSelectFiles: true, canSelectFolders: false, canSelectMany: false,
      filters: { [t('Verification Plan')]: ['toml', 'json', 'xlsx', 'csv'] }, openLabel: t('Select Verification Plan') }) ?? [];
    if (!file) {
      return undefined;
    }
    const folder = vscode.workspace.getWorkspaceFolder(file);
    const root = folder && folderPath(folder);
    if (!folder || !root) {
      warn(t('Select a plan in a workspace folder on this host.'));
      return undefined;
    }
    const plan = path.relative(root, file.fsPath).split(path.sep).join('/');
    return this.execute(folder, { kind: 'regression', plan }, [plan], async (found) => {
      // The reader finds the root by the scripts of the plan, unless it cannot read the plan or a script is nowhere.
      const known = found.testCount !== undefined && !found.missingScripts;
      const place = known || found.root === '.' ? found.root : await this.planRoot(folder, found.root);
      const choice = place === undefined ? undefined : await this.selection(found);
      return choice && { root: place, ...choice };
    });
  }

  /** The tests and options of a regression, or undefined after Escape. */
  private async selection(plan: Preview): Promise<Partial<RunRequest> | undefined> {
    let chosen: { tests?: string[]; tags?: string[] } = {};
    if (plan.planTests && plan.planTests.length > 1) {
      const all = { label: t('All Tests'), description: plan.runs === undefined ? t('{0} tests', plan.planTests.length)
        : t('{0} tests, {1} runs', plan.planTests.length, plan.runs) };
      const some = { label: t('Choose Tests…') };
      const counts = new Map<string, number>();
      for (const tag of plan.planTests.flatMap((test) => [...new Set(test.tags)])) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
      const tagged = [...counts].map(([tag, count]) => ({ label: t('Tests with the Tag {0}', tag), tag,
        description: count === 1 ? t('1 test') : t('{0} tests', count) }));
      const extent = await this.dialogs.showQuickPick<vscode.QuickPickItem & { tag?: string }>([all, some, ...tagged],
        { title: t('Which Tests of the Plan?') });
      if (!extent) {
        return undefined;
      }
      if (extent.tag !== undefined) {
        chosen = { tags: [extent.tag] };
      }
      if (extent === some) {
        const about = ({ script, build, simulator, runs, skipped }: PlanTest) => [script ?? [build, simulator].filter(Boolean).join(' · '),
          runs === null ? '' : runs === 1 ? t('1 run') : t('{0} runs', runs), skipped ? t('skipped by the plan') : ''].filter(Boolean).join(' · ');
        const picked = await this.dialogs.showQuickPick(plan.planTests.map((test) => ({ label: test.name, description: about(test) })),
          { title: t('Choose Tests'), canPickMany: true, matchOnDescription: true });
        if (!picked?.length) {
          return undefined;
        }
        chosen = { tests: picked.map((test) => test.label) };
      }
    }
    const options = await this.dialogs.showQuickPick([
      { label: t('Repeat each failure once with waveforms'), description: '--wave-rerun', picked: true, key: 'waveRerun' },
      { label: t('Collect coverage and check the goals of the plan'), description: '--coverage', key: 'coverage' },
      { label: t('Draw new seeds for tests with a number of seeds'), description: '--random-seeds', key: 'randomSeeds' },
    ], { title: t('Options of the Regression'), canPickMany: true });
    return options && { ...chosen, ...Object.fromEntries(options.map(({ key }) => [key, true])) };
  }

  /** Run the regression of a UVM project as `dv.py regress` does in a terminal. */
  async regressUvm(): Promise<RunEntry | undefined> {
    const projects = (vscode.workspace.workspaceFolders ?? []).filter((folder) => {
      const root = folderPath(folder);
      return root && existsSync(path.join(root, 'scripts', 'dv.py')) && existsSync(path.join(root, 'vplan'));
    });
    if (!projects.length) {
      warn(t('Open the folder of a UVM project itself, the one with scripts/dv.py and vplan/.'));
      return undefined;
    }
    const folder = projects.length === 1 ? projects[0] : (await this.dialogs.showQuickPick(
      projects.map((project) => ({ label: project.name, description: project.uri.fsPath, project })), { title: t('Which UVM Project?') }))?.project;
    return folder && this.execute(folder, { kind: 'uvmRegression' }, ['scripts/dv.py'], (found) => this.projectSelection(found));
  }

  /** One tag of the item table and what follows its simulations, or undefined after Escape. */
  private async projectSelection(plan: Preview): Promise<Partial<RunRequest> | undefined> {
    const tests = plan.planTests;
    const described = (tag: string) => {
      const tagged = (tests ?? []).filter((test) => (tag === 'nightly' ? ['functional', 'evidence', 'formal'] : [tag]).some((name) => test.tags?.includes(name)));
      const count = !tests ? '' : tagged.length === 1 ? t('1 test') : t('{0} tests', tagged.length);
      return tag === 'nightly' ? [count, t('functional with new seeds, evidence and formal')].filter(Boolean).join(' · ') : count;
    };
    const preferred = plan.tags?.[0];
    const tags = [...plan.knownTags ?? []].sort((a, b) => Number(b === preferred) - Number(a === preferred));
    const chosen = await this.dialogs.showQuickPick(tags.map((tag) => ({ label: tag, description: described(tag) })),
      { title: t('Which Tests of the Item Table?') });
    if (!chosen) {
      return undefined;
    }
    const whole = chosen.label === 'nightly';
    const has = (tag: string) => !whole && (!tests || tests.some((test) => test.tags?.includes(tag)));
    const choices = [
      ...(plan.waveforms ? [{ label: t('Repeat each failure once with waveforms'), description: '--wave-rerun', picked: true, key: 'waveRerun' }] : []),
      ...(has('evidence') ? [{ label: t('Judge the items that rest on assertions and coverage'), key: 'evidence',
        description: '--evidence', detail: t('Needs the runs of every functional test') }] : []),
      ...(has('formal') ? [{ label: t('Judge the items that rest on formal checks'), key: 'formal',
        description: '--formal', detail: t('Needs both formal checkers') }] : []),
    ];
    const options = choices.length ? await this.dialogs.showQuickPick<vscode.QuickPickItem & { key: string }>(choices,
      { title: t('Options of the Regression'), canPickMany: true }) : [];
    return options && { tags: [chosen.label], ...Object.fromEntries(options.map(({ key }) => [key, true])) };
  }

  /** An older regression, or one from another host, names no root in this folder. */
  private async planRoot(folder: vscode.WorkspaceFolder, planFolder = '.'): Promise<string | undefined> {
    const beside = { label: t('The folder of the plan'), description: quote(planFolder) };
    const own = { label: t('The workspace folder'), description: folder.name };
    const other = { label: t('Choose Another Folder…') };
    const choice = await this.dialogs.showQuickPick([...(planFolder === '.' ? [] : [beside]), own, other],
      { title: t('Where Are the Files That the Plan Names?') });
    if (choice !== other) {
      return choice && (choice === beside ? planFolder : '.');
    }
    const [picked] = await this.dialogs.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
      defaultUri: folder.uri, openLabel: t('Use as Root of the Plan') }) ?? [];
    if (picked && vscode.workspace.getWorkspaceFolder(picked)?.uri.toString() !== rootKey(folder)) {
      warn(t('The root of the plan must be inside the same workspace folder.'));
      return undefined;
    }
    return picked && (path.relative(folder.uri.fsPath, picked.fsPath).split(path.sep).join('/') || '.');
  }

  async launch(kind: Exclude<Kind, 'rerun' | 'regression' | 'uvmRegression' | 'spice'>): Promise<void> {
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

  /** `choose` completes the request once the first preview has named what there is to choose from. */
  private async execute(folder: vscode.WorkspaceFolder, request: RunRequest, paths: string[],
    choose?: (plan: Preview) => Promise<Partial<RunRequest> | undefined>, paused = false): Promise<RunEntry | undefined> {
    const rerun = request.kind === 'rerun';
    const project = request.kind === 'uvmRegression';
    const regression = request.kind === 'regression' || project;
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
        return (rerun || regression || spice) && local && doc.uri.scheme === folder.uri.scheme ? [{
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
    const timeoutSeconds = regression ? config.get<number>('regressionTimeoutSeconds') ?? 14400
      : config.get<number>('runTimeoutSeconds') ?? 600;
    const current = () => vscode.workspace.isTrusted && selected.every(({ uri, projectOutput }) =>
      vscode.workspace.getWorkspaceFolder(projectOutput ? folder.uri : uri)?.uri.toString() === rootKey(folder));
    if (!current()) {
      return undefined;
    }
    const client = this.services.runner(folder, request);
    const session: Session = { folder };
    this.sessions.set(client, session);
    let left: (() => void) | undefined;
    try {
      await client.start();
      if (choose) {
        const chosen = await choose(await client.request<Preview>('runs.preview', { ...request, timeoutSeconds }));
        if (!chosen || client.closed || !current()) {
          return undefined;
        }
        request = { ...request, ...chosen } as RunRequest;
      }
      const checked = await review(async () => {
        const plan = await client.request<Preview>('runs.preview', { ...request, timeoutSeconds });
        selected = select(inputPaths(plan), plan.inputs, plan.simulationRecords);
        if (!current()) {
          warn(t('All inputs must belong to the same trusted workspace folder.'));
        }
        return plan;
      }, edits, (plan, dirty) => confirm(this.dialogs, plan, dirty, paused), () => !client.closed && current());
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
        if (spice) { this.startSpice(folder, plan); }
        left = () => this.leaveSpice(folder, plan);
        const subscription = token.onCancellationRequested(() => job.cancel());
        try {
          const runs = plan.runs ?? plan.seeds?.length;
          let refused: string | undefined;
          return await job.run((state, reason, counts, control) => {
            progress.report({
              message: state === 'stopping' && reason === 'timeout'
                ? t('Time limit reached. Waiting for the process group to stop.')
                : counts && state === 'running'
                  ? runs === undefined ? t('{0} runs ended, {1} did not pass', counts.ended, counts.failed)
                    : t('{0} of {1} runs ended, {2} did not pass', counts.ended, runs, counts.failed)
                  : state === 'running' && control ? standing(control, t) : processState(state, t),
            });
            if (control) {
              if (control.refused !== undefined && refused === undefined) { this.refuse(control.refused); }
              refused = control.refused;
              const previous = session.control?.failure;
              this.controlled(session, control);
              const failure = control.failure;
              if (state === 'running' && failure && (failure.failureId !== previous?.failureId || failure.canRetry !== previous.canRetry)) {
                // A transient can fail before TSTART, with no waveform panel at all.
                const set = t('Change Settings…'), retry = t('Retry the Same Step'), stop = t('Stop');
                void vscode.window.showWarningMessage(noLinks(subject(plan) + ' · ' + standing(control, t)),
                  ...(failure.canRetry ? [retry, set, stop] : [set, stop])).then((choice) => {
                  if (choice && session.job === job) {
                    void this.control(choice === set ? 'set' : choice === retry ? 'retry' : 'stop', plan.output, failure.failureId);
                  }
                });
              }
              this.followSpice(folder, plan, control, (action) => void this.control(action, plan.output));
            }
          }, paused);
        } finally {
          subscription.dispose();
          session.job = undefined;
          this.controlled(session, undefined);
        }
      });
      if (result) {
        this.notify(folder, plan, result);
        if (spice && (result.state === 'finished' || Object.keys(result.waves ?? {}).length) && !result.recordError && current() && !client.closed) {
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
      warn(this.failure(error, rerun, project));
      return undefined;
    } finally {
      this.sessions.delete(client);
      client.dispose();
      left?.();
    }
  }

  /** The commands for a run that takes requests are offered as long as there is one. */
  private controlled(session: Session, control: Control | undefined): void {
    const some = () => [...this.sessions.values()].some((s) => s.control);
    const before = some();
    const paused = session.control?.failure;
    session.control = control;
    if (paused !== control?.failure || some() !== before) {
      const controls = [...this.sessions.values()].map((s) => s.control);
      void vscode.commands.executeCommand('setContext', 'kirimasim.spiceRetry', controls.some((c) => c?.failure?.canRetry));
      void vscode.commands.executeCommand('setContext', 'kirimasim.spiceContinue', controls.some((c) => c && !c.failure));
    }
    if (some() !== before) {
      void vscode.commands.executeCommand('setContext', 'kirimasim.spiceControl', !before);
    }
  }

  /** Pause a run of kirimaspice, let it go on, or the like. `output` names the run of a panel. */
  async control(action: Action, output?: string, forFailure?: string): Promise<void> {
    const running = [...this.sessions.values()].flatMap(({ job, folder, control }) => job && control ? [{
      label: subject(job.plan), description: folder.name, detail: `${job.plan.output} · ${standing(control, t)}`, job, control }] : []);
    // A button of a run that has just ended must not reach another one.
    const chosen = output !== undefined ? running.find(({ job }) => job.plan.output === output) : running.length < 2 ? running[0]
      : await this.dialogs.showQuickPick(running, { title: t('Select the simulation'), matchOnDescription: true, matchOnDetail: true });
    if (!chosen) {
      if (!running.length) {
        void vscode.window.showInformationMessage(t('There is no simulation that can be paused. Start one with kirimaspice newer than 0.0.4.'));
      }
      return;
    }
    const { job, control } = chosen;
    const failure = control.failure;
    if (forFailure !== undefined && forFailure !== failure?.failureId) { return; }
    if (failure && ['run', 'step', 'until', 'pause'].includes(action)) { return; }
    if (action === 'retry' && !failure?.canRetry) { return; }
    if (action === 'stop') {
      job.cancel();
      return;
    }
    if (action === 'set') {
      try {
        await changeSettings(this.dialogs, t, (elements) => job.settings(elements),
          (group) => job.control('set', failure ? { ...group, failureId: failure.failureId } : group),
          (error) => this.refuse(error.body.message), !!failure);
      } catch (error) {
        if (error instanceof ServiceError && error.body.code === 'UNAVAILABLE') {
          warn(t('This kirimaspice cannot change settings during a run. Use a version newer than 0.0.4.'));
        } else {
          this.refuse(error instanceof ServiceError ? error.body.message : String(error));
        }
      }
      return;
    }
    let method: string = action;
    let params: Record<string, string | number | null> = action === 'retry' && failure ? { failureId: failure.failureId } : {};
    if (action === 'until' || action === 'pace') {
      const until = action === 'until';
      const now = control.time ?? 0;
      const answer = await this.dialogs.showInputBox({
        title: until ? t('Run Until') : t('Pace'),
        prompt: until ? t('The simulation pauses at the first computed point at or after this time, such as 1.5m or 20us. It is at {0} now.', seconds(now))
          : t('The simulated time that passes in one second at most, such as 1m. Leave it empty for no limit.'),
        value: until || control.pace === undefined ? '' : String(control.pace),
        validateInput: (text) => {
          const value = spiceTime(text);
          return !until && !text.trim() ? undefined : value === undefined ? t('Enter a time greater than 0, such as 1.5m, 20us or 1e-3.')
            : until && value <= now ? t('Enter a time after {0}.', seconds(now)) : undefined;
        },
      });
      if (answer === undefined) {
        return;
      }
      const value = spiceTime(answer);
      method = until ? 'run' : 'pace';
      params = until && value !== undefined ? { until: value } : { rate: value ?? null };
    }
    try {
      await job.control(method, params);
    } catch (error) {
      this.refuse(error instanceof ServiceError ? error.body.message : String(error));
    }
  }

  private refuse(reason: string): void {
    warn(t('The simulation did not take the request: {0}', reason));
  }

  private failure(error: unknown, rerun: boolean, project: boolean): string {
    if (!(error instanceof ServiceError)) {
      return t('Kirimasim could not complete the request. {0}', String(error));
    }
    const { code, field, pattern, unsupportedOptions } = error.body;
    if (project && code === 'UNAVAILABLE' && field === 'executable') {
      return t('Python was not found. Check the user setting kirimasim.pythonPath, or python3 on PATH.');
    }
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
    if (typeof pattern === 'string') {
      return t('kirimasim takes {0} as a pattern and would read other files. Rename the file or folder without *, ? or "..." at the start.', pattern);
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
        regression: t('The regression names another plan or selection than the confirmed one. It was left unopened.'),
        uvmRegression: t('The summary or one of its parts does not belong to the confirmed item table and tags. It was left unopened.'),
        spice: '', // Its arguments are checked when the record is opened.
      };
      parts.push(mismatch[plan.kind]);
    } else if (result.jobsMayRemain) {
      parts.push(jobsRemainWarning(t));
    } else if (plan.kind === 'rerun' && result.result) {
      parts.push(result.state === 'cancelled' ? t('The new regression holds the attempts that ended before the stop.')
        : result.exitCode === 0 ? t('Every attempt passed. Waveforms are written only after a failure.')
        : t('At least one attempt did not pass. Its second attempt was started with waveforms.'));
    } else if ((plan.kind === 'regression' || plan.kind === 'uvmRegression') && result.result) {
      parts.push(result.state === 'cancelled' ? t('The new regression holds the attempts that ended before the stop.')
        : result.exitCode === 0 ? t('Everything that was selected passed.')
        : t('Not everything passed. The view Regression shows the tests and goals.'));
    } else if (plan.kind === 'uvmRegression' && result.state === 'cancelled') {
      parts.push(t('dv.py writes its summary last, so there is none.'));
      // A stop during the build comes before the first of them.
      if (existsSync(path.join(plan.cwd, plan.output, 'regression', 'sim', 'regression.json'))) {
        parts.push(t('The runs that ended are in {0}/regression/sim.', plan.output));
      }
    } else if (plan.kind === 'uvmRegression' && result.state === 'finished') {
      parts.push(t('dv.py ended before its summary. Check stderr.log.'));
    } else if (regresses(plan) && result.state === 'finished' && result.exitCode === 2) {
      parts.push(t('kirimasim-regress refused the request. Check stderr.log.'));
    } else if (result.schematicRefused) {
      parts.push(t('This kirimasim has no schematics. Use 0.7.4 or later, or inspect the hierarchy only.'));
    } else if (result.controlRefused && result.state === 'failedToStart') {
      parts.push(plan.set ? t('This kirimaspice takes no other values than those of the netlist. Use a version newer than 0.0.4.')
        : plan.probe ? t('This kirimaspice records no other signals than those of the netlist. Use a version newer than 0.0.4.')
        : t('This kirimaspice cannot pause. Use a version newer than 0.0.4, or run the netlist without a pause.'));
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
      } else if (result.state === 'cancelled' && waves) {
        parts.push(t('The waveform holds the points computed before the stop.'));
      }
      parts.push(...originOf({ set: plan.set, changes: result.control?.changes }, t));
    } else if (result.state === 'finished' && !result.result && !result.recordError && !result.truncated?.includes('design.json')) {
      parts.push(t('No readable result. Check stderr.log.'));
    }
    const message = noLinks(parts.join(' · '));
    if (result.recordError) {
      void vscode.window.showWarningMessage(message);
      return;
    }
    const review = t('View Run Record');
    // An attempt that fails is what a regression is for.
    const ok = result.state === 'finished' && (result.exitCode === 0 || (regresses(plan) && result.exitCode === 1)) && (result.result || plan.kind === 'spice')
      && result.sourcesVerified !== false && !result.exitMismatch && !result.jobsMayRemain && !result.truncated?.length;
    const setting = t('Open Setting');
    const response = ok ? vscode.window.showInformationMessage(message, review)
      : vscode.window.showWarningMessage(message, ...(result.waveDigestRefused || result.controlRefused && result.state === 'failedToStart' ? [setting] : []), review);
    void response.then((choice) => {
      if (choice === setting) {
        void vscode.commands.executeCommand('workbench.action.openSettings', plan.kind === 'spice' ? 'kirimasim.spicePath' : 'kirimasim.waveformDigest');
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
