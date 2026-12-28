// RUN-01–03. A preview belongs to one service connection. Keep UI decisions
// and process status separate from the verdict inside a result file.

import { ServiceClient } from './client';
import { CLIENT_CODES, Json, ServiceError } from './protocol';
import { Control, Given, isControl } from './spiceControl';
import { isPresent, Present } from './spiceSettings';

export type Kind = 'simulation' | 'inspect' | 'scan' | 'formal' | 'rerun' | 'regression' | 'uvmRegression' | 'spice';
export type Backend = 'native' | 'informal';
export type RunRequest =
  | { kind: 'simulation' | 'inspect'; top: string; sources: string[]; instrument: boolean;
      waveFormat?: 'vcd' | 'fst'; waveDigest?: boolean; extendedCoverage?: boolean; toggleCoverage?: boolean;
      schematic?: boolean }
  | { kind: 'scan'; plan: string }
  | { kind: 'formal'; top: string; sources: string[]; backend: Backend; depth: number }
  /** Paths are relative to the workspace folder. `root` is where the plan of the regression finds its files. */
  | { kind: 'rerun'; regression: string; resultsSha256: string; root: string; test: string }
  /** Without `tests` and `tags` the whole plan runs, without `root` from the nearest folder that has its scripts. */
  | { kind: 'regression'; plan: string; root?: string; tests?: string[]; tags?: string[]; waveRerun?: boolean; coverage?: boolean; randomSeeds?: boolean }
  /** Without `tags` the reader takes smoke, as dv.py does. */
  | { kind: 'uvmRegression'; tags?: string[]; waveRerun?: boolean; evidence?: boolean; formal?: boolean }
  /** `set`: values in place of those of the netlist. `probe`: signals to record beside its own. */
  | { kind: 'spice'; netlist: string; set?: Given; probe?: string[] };
export type State = 'waiting' | 'running' | 'stopping' | 'finished' | 'cancelled' | 'failedToStart' | 'endUnconfirmed';

export interface Snapshot {
  runId: string;
  seq: number;
  state: State;
  started?: string;
  exitCode?: number | null;
  stopReason?: 'requested' | 'timeout' | null;
  cancelledBeforeLaunch?: boolean;
  truncated?: string[];
  logSha256?: Record<string, string>;
  result?: string;
  resultSha256?: string;
  waveformSha256?: string | null;
  /** results.jsonl of a new regression, or the files of all parts. */
  attemptsSha256?: string;
  /** The runs of a regression that have ended so far. Only a running one has it. */
  progress?: { ended: number; failed: number };
  /** kirimasim-regress failed itself, or could not end a job. */
  jobsMayRemain?: boolean;
  designChanged?: boolean;
  outputConflict?: boolean;
  inputsChanged?: boolean;
  recordError?: boolean;
  sourcesVerified?: boolean;
  version?: string;
  inputMismatch?: boolean;
  exitMismatch?: boolean;
  /** This kirimasim does not know the option for schematics. */
  schematicRefused?: boolean;
  /** This kirimasim does not know the option for the digest of a waveform. */
  waveDigestRefused?: boolean;
  /** What a run of kirimaspice wrote, by the names in its directory, and which files it read. */
  waves?: Record<string, string>;
  /** The SHA-256 of the file in which kirimaspice tells the measures. */
  report?: string;
  inputFiles?: Record<string, string>;
  /** Where a run of kirimaspice stands that can be paused, or that the program is too old for it. */
  control?: Control;
  controlRefused?: boolean;
}

export interface PlanTest {
  name: string;
  /** Null if only kirimasim-regress can tell. */
  runs: number | null;
  script?: string;
  build?: string;
  simulator?: string | null;
  /** The command before the script. */
  interpreter?: string;
  skipped?: boolean;
  tags?: string[];
}

export interface Preview extends Snapshot {
  kind: Kind;
  /** Missing for a rerun, which names a test instead. */
  top?: string;
  test?: string;
  netlist?: string;
  set?: Given;
  probe?: string[];
  /** Every failed seed of the test, null for an unseeded attempt. */
  seeds?: Array<string | null>;
  regression?: string;
  root?: string;
  /** The plan of a regression, the selected tests and what the reader knows about the plan. */
  plan?: string;
  tests?: string[];
  tags?: string[];
  planTests?: PlanTest[];
  /** The item table of a UVM project, the tags that dv.py takes, and whether its tests can write waveforms. */
  table?: string;
  knownTags?: string[];
  waveforms?: boolean;
  evidence?: boolean;
  formal?: boolean;
  testCount?: number;
  selectedCount?: number;
  /** The first of the scripts, each after its interpreter, and simulators that the selected tests start. */
  starts?: string[][];
  startCount?: number;
  missingScripts?: string[];
  runs?: number;
  /** What the saved plan starts for the test. */
  runner?: { script?: string; build?: string; simulator?: string };
  /** What the jobs of a repeated regression of kirimasim-uvm-template read from their environment. */
  environment?: Record<string, string>;
  executable: string;
  backend?: Backend;
  depth?: number;
  antecedents?: boolean;
  companion?: string;
  coverageVerified?: boolean;
  schematic?: boolean;
  simulationRecords?: Record<string, string>;
  simulationSourcesVerified?: boolean;
  cwd: string;
  sources?: Record<string, string>;
  inputs?: Record<string, { path: string; sha256: string }>;
  args: string[];
  output: string;
  result: string;
  timeoutSeconds: number;
}

/** The top, the test, the netlist or the plan, as a short name of the run. */
export function subject(plan: Preview): string {
  return plan.top ?? plan.test ?? plan.netlist ?? plan.plan ?? plan.table ?? plan.kind;
}

/** Runs of kirimasim-regress, the last kind through dv.py of a UVM project. They lead to a new regression. */
export function regresses(plan: Pick<Preview, 'kind'>): boolean {
  return plan.kind === 'rerun' || plan.kind === 'regression' || plan.kind === 'uvmRegression';
}

/** A stopped kirimasim-regress still records the attempts that ended. No other tool leaves a result then. */
export function endedWithResult(plan: Preview, snapshot: Snapshot): boolean {
  return snapshot.state === 'finished' || (regresses(plan) && snapshot.state === 'cancelled');
}

/** Include indirect scan inputs in the same trust and editor checks as selected sources. */
export function inputPaths(plan: Preview): string[] {
  return [...Object.keys(plan.sources ?? {}), ...Object.values(plan.inputs ?? {}).map((file) => file.path),
    ...Object.keys(plan.simulationRecords ?? {})];
}

export interface Edit {
  readonly name: string;
  /** The editor's TextDocument object. A reopened file can reuse both path and version. */
  readonly document: object;
  readonly version: number;
  /** Another directory entry for the input. Saving the editor could replace just that entry. */
  readonly linkedAs?: string;
  /** Raw measurements and edits under a different hard link are never saved. */
  save?(): PromiseLike<boolean>;
}

export type Choice = 'save' | 'disk' | undefined;

function sameEdit(current: Edit, reviewed: Edit): boolean {
  return current.document === reviewed.document && current.version === reviewed.version
    && current.name === reviewed.name && current.linkedAs === reviewed.linkedAs && !!current.save === !!reviewed.save;
}

/** Two editor buffers can refer to one input even when their paths differ. */
export function overlappingEdits(edits: Edit[]): boolean {
  return new Set(edits.map((edit) => edit.name)).size !== edits.length;
}

export function canSaveEdits(edits: Edit[]): boolean {
  return edits.length > 0 && edits.every((edit) => edit.save && !edit.linkedAs) && !overlappingEdits(edits);
}

/** Only a decision about these precise edits permits saving or starting. */
export async function review(
  preview: () => Promise<Preview>,
  edits: () => Edit[],
  confirm: (plan: Preview, dirty: Edit[]) => Promise<Choice>,
  current: () => boolean,
): Promise<{ plan: Preview; stillCurrent: () => boolean } | undefined> {
  while (current()) {
    const plan = await preview();
    if (!current()) {
      return;
    }
    const dirty = edits();
    const stillCurrent = () => {
      if (!current()) {
        return false;
      }
      const now = edits();
      return now.length === dirty.length && now.every((file, i) => sameEdit(file, dirty[i]));
    };
    const choice = await confirm(plan, dirty);
    if (!choice) {
      return;
    }
    if (!stillCurrent()) {
      continue;
    }
    if (choice === 'disk') {
      return { plan, stillCurrent };
    }
    if (!canSaveEdits(dirty)) {
      return;
    }
    for (const edit of dirty) {
      if (!current()) {
        return;
      }
      const targets = edits().filter((file) => file.name === edit.name);
      if (targets.length !== 1 || !sameEdit(targets[0], edit)) {
        break;
      }
      if (!edit.save || !await edit.save()) {
        return;
      }
    }
    // Saving may trigger formatting or change another target. Always preview again.
  }
  return undefined;
}

/** A partial or unverified capture cannot supply a design for automatic opening. */
function consistentDesign(snapshot: Snapshot, kind: Kind): boolean {
  if ((snapshot.designChanged !== undefined && typeof snapshot.designChanged !== 'boolean')
      || (snapshot.truncated !== undefined && !Array.isArray(snapshot.truncated))) {
    return false;
  }
  const truncated = snapshot.truncated?.includes('design.json');
  if (!snapshot.designChanged && !truncated) {
    return true;
  }
  return kind === 'inspect' && snapshot.result === undefined && snapshot.resultSha256 === undefined
    && snapshot.sourcesVerified === undefined && snapshot.version === undefined
    && snapshot.inputMismatch === undefined && snapshot.exitMismatch === undefined
    && (!snapshot.designChanged || (!truncated && snapshot.state === 'finished' && Number.isInteger(snapshot.exitCode)));
}

/** Check the live outcome before displaying progress or handing a result to the reader. */
function consistentStatus(snapshot: Snapshot, plan: Preview, ran: boolean, previous?: Snapshot): boolean {
  const { state, stopReason, exitCode, result, resultSha256 } = snapshot;
  const wave = snapshot.waveformSha256;
  if (wave !== undefined && (plan.kind !== 'simulation' || !result
    || !plan.args.some((arg) => arg === '--wave=' + plan.output + '/waves.vcd' || arg === '--wave=' + plan.output + '/waves.fst')
    || (wave !== null && (typeof wave !== 'string' || !/^[0-9a-f]{64}$/.test(wave))))) {
    return false;
  }
  if (exitCode != null && (!Number.isInteger(exitCode) || exitCode < -(2 ** 31) || exitCode >= 2 ** 31)) {
    return false;
  }
  if (result !== undefined || resultSha256 !== undefined) {
    if (plan.kind === 'spice' || !endedWithResult(plan, snapshot) || snapshot.inputMismatch || result !== plan.result
        || typeof resultSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(resultSha256)) {
      return false;
    }
  }
  if ((snapshot.control !== undefined && (plan.kind !== 'spice' || snapshot.controlRefused !== undefined || !isControl(snapshot.control)))
      || (snapshot.controlRefused !== undefined && (plan.kind !== 'spice' || snapshot.controlRefused !== true))) {
    return false;
  }
  // Of a program that takes requests, the points up to a stop are kept.
  const written = state === 'finished' || (state === 'cancelled' && snapshot.control !== undefined);
  for (const [files, name] of [[snapshot.waves, /^waves(?:\.raw|_(?:ac|disto)[^/\\]*\.csv)$/], [snapshot.inputFiles, /./]] as const) {
    if (files !== undefined && (plan.kind !== 'spice' || !written || typeof files !== 'object' || files === null
        || !Object.entries(files).every(([file, hash]) => name.test(file) && typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash)))) {
      return false;
    }
  }
  if (snapshot.report !== undefined && (plan.kind !== 'spice' || !written || typeof snapshot.report !== 'string' || !/^[0-9a-f]{64}$/.test(snapshot.report))) {
    return false;
  }
  if (snapshot.attemptsSha256 !== undefined && (!regresses(plan) || !result || !/^[0-9a-f]{64}$/.test(snapshot.attemptsSha256))) {
    return false;
  }
  // The summary of a UVM project comes last, so its jobs can remain without a result.
  if (snapshot.jobsMayRemain !== undefined && (typeof snapshot.jobsMayRemain !== 'boolean' || !regresses(plan)
      || !(result || (plan.kind === 'uvmRegression' && endedWithResult(plan, snapshot))))) {
    return false;
  }
  const { progress } = snapshot;
  if (progress !== undefined && (!regresses(plan) || !['running', 'stopping'].includes(state)
      || !progress || !Number.isSafeInteger(progress.ended) || !Number.isSafeInteger(progress.failed)
      || progress.failed < 0 || progress.ended < progress.failed)) {
    return false;
  }
  if ((snapshot.inputsChanged !== undefined && typeof snapshot.inputsChanged !== 'boolean')
    || (snapshot.inputsChanged && (state !== 'failedToStart' || snapshot.outputConflict))) {
    return false;
  }
  const pending = previous?.stopReason;
  if (pending && stopReason !== pending && (state === 'stopping' || stopReason != null)) {
    return false;
  }
  if (state === 'failedToStart' || snapshot.outputConflict || snapshot.cancelledBeforeLaunch) {
    if (ran || snapshot.version !== undefined
      || snapshot.sourcesVerified !== undefined || snapshot.inputMismatch !== undefined || snapshot.exitMismatch !== undefined
      || snapshot.truncated?.length || Object.keys(snapshot.logSha256 ?? {}).length) {
      return false;
    }
    return snapshot.cancelledBeforeLaunch === true
      ? !snapshot.outputConflict && state === 'cancelled' && stopReason === 'requested' && snapshot.exitCode === null
      : state === 'failedToStart' && stopReason == null && snapshot.exitCode == null;
  }
  const known = stopReason === 'requested' || stopReason === 'timeout';
  switch (state) {
    case 'waiting':
      return !ran && previous?.state !== 'stopping' && exitCode == null && stopReason == null;
    case 'running':
      return previous?.state !== 'stopping' && exitCode == null && stopReason == null;
    case 'stopping':
      return exitCode == null && (stopReason == null || known);
    case 'finished':
      // A natural exit can win a race with a stop request.
      return exitCode != null && stopReason == null;
    case 'cancelled':
      return exitCode != null && known;
    case 'endUnconfirmed':
      // The group leader may already have exited.
      return stopReason == null || known;
    default:
      return false;
  }
}

/** Serial requests prevent a delayed poll from replacing a cancellation response. */
export class Job {
  private readonly stop = new AbortController();
  private wake: () => void = () => undefined;

  constructor(readonly plan: Preview, private readonly client: Pick<ServiceClient, 'request'> & Partial<Pick<ServiceClient, 'features'>>) {}

  cancel(): void {
    this.stop.abort();
    this.wake();
  }

  /** A request to a run of kirimaspice. What it leads to comes with the next status, which follows at once. */
  async control(method: string, params: { [key: string]: Json } | Given = {}): Promise<void> {
    await this.client.request('runs.control', { runId: this.plan.runId, method, params });
    this.wake();
  }

  /** What a run of kirimaspice can change now, with the values of the elements that are named. */
  async settings(elements: string[]): Promise<Present> {
    const present = await this.client.request<Present & { [key: string]: never }>('runs.settings', { runId: this.plan.runId, ...(elements.length ? { elements } : {}) });
    if (!isPresent(present)) {
      throw new ServiceError({ code: 'INVALID_INPUT', message: 'settings', retryable: false });
    }
    return present;
  }

  private rest(milliseconds: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, milliseconds);
      this.wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  async run(report: (state: State, reason: Snapshot['stopReason'], progress?: Snapshot['progress'], control?: Control) => void,
    paused = false): Promise<Snapshot> {
    const ref = { runId: this.plan.runId };
    const retryStep = this.plan.kind === 'spice' && this.client.features?.includes('spice.retryStep/1');
    const start = { ...ref, ...(paused ? { paused } : {}), ...(retryStep ? { retryStep } : {}) };
    const signal = this.stop.signal;
    let stopping = signal.aborted;
    let method = stopping ? 'runs.cancel' : 'runs.start';
    let ran = false;
    let previous: Snapshot | undefined;
    for (;;) {
      const last = previous?.seq ?? -1;
      let next: Snapshot;
      try {
        next = await this.client.request<Snapshot>(method, method === 'runs.start' ? start : ref);
      } catch (error) {
        if (method === 'runs.start' && error instanceof ServiceError &&
            ['INVALID_INPUT', 'STALE_REFERENCE', 'REFUSED', 'UNAVAILABLE', CLIENT_CODES.limitExceeded].includes(error.code)) {
          throw error; // Rejected before launch.
        }
        return { ...ref, seq: last + 1, state: 'endUnconfirmed' };
      }
      if (!next || next.runId !== ref.runId || !Number.isSafeInteger(next.seq) || next.seq < 0 || next.seq < last
          || (!previous && method === 'runs.cancel' && next.cancelledBeforeLaunch !== true)
          || (next.seq === last && (next.state !== previous?.state || next.stopReason !== previous?.stopReason))
          || (next.control?.failure !== undefined && !retryStep)
          || !consistentDesign(next, this.plan.kind) || !consistentStatus(next, this.plan, ran, previous)) {
        return { ...ref, seq: last + 1, state: 'endUnconfirmed' };
      }
      ran ||= next.state === 'running';
      if (next.state === 'stopping') {
        // The runner can initiate a stop on its own when the time limit expires.
        stopping = true;
      }
      if (next.seq !== last) {
        report(next.state, next.stopReason, next.progress, next.control);
        previous = next;
      }
      if (!['waiting', 'running', 'stopping'].includes(next.state)) {
        return next;
      }
      if (stopping || !signal.aborted) {
        // A stop or a request ends the rest at once. The waveform of a run that goes on is drawn ten times in a second.
        await this.rest(next.control && next.control.state !== 'paused' ? 100 : 250);
      }
      method = signal.aborted && !stopping ? 'runs.cancel' : 'runs.status';
      stopping ||= signal.aborted;
    }
  }
}
