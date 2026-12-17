// RUN-01–03. A preview belongs to one service connection. Keep UI decisions
// and process status separate from the verdict inside a result file.

import { setTimeout as delay } from 'node:timers/promises';
import { ServiceClient } from './client';
import { CLIENT_CODES, ServiceError } from './protocol';

export type Kind = 'simulation' | 'inspect' | 'scan' | 'formal';
export type Backend = 'native' | 'informal';
export type RunRequest =
  | { kind: 'simulation' | 'inspect'; top: string; sources: string[]; instrument: boolean }
  | { kind: 'scan'; plan: string }
  | { kind: 'formal'; top: string; sources: string[]; backend: Backend; depth: number };
export type State = 'waiting' | 'running' | 'stopping' | 'finished' | 'cancelled' | 'failedToStart' | 'endUnconfirmed';

export interface Snapshot {
  runId: string;
  seq: number;
  state: State;
  exitCode?: number | null;
  stopReason?: 'requested' | 'timeout' | null;
  truncated?: string[];
  result?: string;
  resultSha256?: string;
  recordError?: boolean;
  sourcesVerified?: boolean;
  inputMismatch?: boolean;
  exitMismatch?: boolean;
}

export interface Preview extends Snapshot {
  kind: Kind;
  top: string;
  executable: string;
  backend?: Backend;
  depth?: number;
  companion?: string;
  coverageVerified?: boolean;
  cwd: string;
  sources: Record<string, string>;
  inputs?: Record<'plan' | 'result' | 'coverage', { path: string; sha256: string }>;
  args: string[];
  output: string;
  result: string;
  timeoutSeconds: number;
}

/** Include indirect scan inputs in the same trust and editor checks as selected sources. */
export function inputPaths(plan: Preview): string[] {
  return [...Object.keys(plan.sources), ...Object.values(plan.inputs ?? {}).map((file) => file.path)];
}

export interface Edit {
  readonly name: string;
  /** The editor's TextDocument object. A reopened file can reuse both path and version. */
  readonly document: object;
  readonly version: number;
  /** Raw measurement outputs are always read-only (RUN-04). */
  save?(): PromiseLike<boolean>;
}

export type Choice = 'save' | 'disk' | undefined;

function sameEdit(current: Edit, reviewed: Edit): boolean {
  return current.document === reviewed.document && current.version === reviewed.version
    && current.name === reviewed.name && !!current.save === !!reviewed.save;
}

/** Two editor buffers can refer to the same selected path on a normalizing file system. */
export function overlappingEdits(edits: Edit[]): boolean {
  return new Set(edits.map((edit) => edit.name)).size !== edits.length;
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
    if (!dirty.length || overlappingEdits(dirty) || dirty.some((file) => !file.save)) {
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

/** Serial requests prevent a delayed poll from replacing a cancellation response. */
export class Job {
  private stopRequested = false;

  constructor(readonly plan: Preview, private readonly client: Pick<ServiceClient, 'request'>) {}

  cancel(): void {
    this.stopRequested = true;
  }

  async run(report: (state: State) => void): Promise<Snapshot> {
    const ref = { runId: this.plan.runId };
    let method = 'runs.start';
    let sent = false;
    let last = -1;
    for (;;) {
      let next: Snapshot;
      try {
        next = await this.client.request<Snapshot>(method, ref);
      } catch (error) {
        if (method === 'runs.start' && error instanceof ServiceError &&
            ['INVALID_INPUT', 'STALE_REFERENCE', 'REFUSED', 'UNAVAILABLE', CLIENT_CODES.limitExceeded].includes(error.code)) {
          throw error; // Rejected before launch.
        }
        return { ...ref, seq: last + 1, state: 'endUnconfirmed' };
      }
      if (next.runId !== ref.runId || !Number.isSafeInteger(next.seq) || next.seq < last) {
        return { ...ref, seq: last + 1, state: 'endUnconfirmed' };
      }
      if (next.seq !== last) {
        report(next.state);
        last = next.seq;
      }
      if (!['waiting', 'running', 'stopping'].includes(next.state)) {
        return next;
      }
      if (!this.stopRequested || sent) {
        await delay(250);
      }
      method = this.stopRequested && !sent ? 'runs.cancel' : 'runs.status';
      sent ||= this.stopRequested;
    }
  }
}
