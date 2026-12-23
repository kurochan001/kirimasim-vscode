// File events only ask for a check. They can arrive after a result was opened, and they say nothing
// about the content, so the reader compares the files before a result counts as changed (RUN-05).

import { isObject } from './protocol';
import { RunEntry, sourcesOf } from './runs';

/** The reply of `results.check`. Without `changed`, only the paths in `unchecked` remain in doubt. */
export interface CheckResult {
  changed?: { path: string; reason: string };
  unchecked?: string[];
}

export class FileReports {
  /** How many checks found every reported file as it was when the result was opened. */
  readonly unchanged = new WeakMap<RunEntry, number>();
  /** Reported path -> what to tell the user if the reader cannot compare that file. */
  private readonly waiting = new Map<RunEntry, Map<string, string>>();

  constructor(
    private readonly check: (entry: RunEntry, paths: string[]) => Promise<CheckResult>,
    private readonly invalidate: (entry: RunEntry, note: string) => void,
    private readonly changedNote: (path: string) => string,
  ) {}

  /** One check at a time for each result. Events that arrive meanwhile share the next one. */
  async add(entry: RunEntry, path: string, note: string): Promise<void> {
    if (entry.state !== 'open') {
      return this.invalidate(entry, note);
    }
    const running = this.waiting.get(entry);
    if (running) {
      running.set(path, note);
      return;
    }
    const reports = new Map([[path, note]]);
    this.waiting.set(entry, reports);
    try {
      while (reports.size && entry.state === 'open') {
        const batch = [...reports];
        reports.clear();
        const { runId, connection } = entry;
        const result = await this.check(entry, batch.map(([file]) => file)).catch(() => undefined);
        if (entry.runId !== runId || entry.connection !== connection) {
          // Reopened during the check. A file that is still in use may have changed after that reading too.
          const files = sourcesOf(entry);
          const all = [...batch, ...reports].filter(([file]) => files.includes(file));
          reports.clear();
          all.forEach(([file, text]) => reports.set(file, text));
        } else if (entry.state === 'open') {
          this.apply(entry, batch, result);
        }
      }
    } finally {
      this.waiting.delete(entry);
    }
  }

  /** Anything short of a complete comparison counts as a change. */
  private apply(entry: RunEntry, batch: Array<[string, string]>, result: CheckResult | undefined): void {
    if (isObject(result?.changed) && typeof result.changed.path === 'string') {
      this.invalidate(entry, this.changedNote(result.changed.path));
    } else if (result && !result.changed && Array.isArray(result.unchecked) && !result.unchecked.length) {
      this.unchanged.set(entry, (this.unchanged.get(entry) ?? 0) + 1);
    } else {
      const doubt = batch.find(([file]) => result?.unchecked?.includes?.(file)) ?? batch[0];
      this.invalidate(entry, doubt[1]);
    }
  }
}
