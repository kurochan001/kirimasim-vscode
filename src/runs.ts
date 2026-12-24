// The runs the user has opened, kept apart per workspace folder (ENV-02). No VS Code types.

import { ErrorBody, isObject, OpenResult } from './protocol';
import type { ResultOrigin } from './records';

export type RunState = 'open' | 'changed' | 'disconnected' | 'quarantined';

export interface RunEntry {
  key: string;
  rootKey: string;
  rootName: string;
  /** The input as given, relative to the root, with forward slashes. */
  path: string;
  origin?: ResultOrigin;
  cwd?: string;
  plan?: string;
  state: RunState;
  connection?: number;
  runId?: string;
  opened?: OpenResult;
  error?: ErrorBody;
  /** The attempt whose directory this result was opened from, as its regression recorded it. */
  attempt?: { label: string; status: string; reason: string; origin: string };
  /** Why the run is changed or disconnected. */
  note?: string;
}

export function waveformNames(entry: RunEntry): string[] {
  const files = entry.opened?.files;
  return entry.state === 'open' && entry.opened?.kind === 'simulation' && isObject(files)
    && Array.isArray(files.waveforms) && files.waveforms.every((w): w is string => typeof w === 'string')
    ? files.waveforms : [];
}

export function viewOf(kind: string): string | undefined {
  switch (kind) {
    case 'regression':
    case 'triage':
    case 'diff':
    case 'bisect':
      return kind;
    case 'design':
      return 'design';
    case 'formal':
      return 'formal';
    case 'unr':
      return 'unr';
    case 'simulation':
    case 'coverage':
      return 'coverage';
    default:
      return undefined;
  }
}

/** Files read when the run was opened, relative to the root, to watch for changes (RUN-05). */
export function sourcesOf(entry: RunEntry): string[] {
  const o = entry.opened;
  if (!o) {
    return [entry.path];
  }
  const out = new Set<string>();
  for (const paths of [o.watchedPaths, o.files]) {
    if (Array.isArray(paths)) {
      for (const f of paths) {
        if (typeof f === 'string') {
          out.add(f);
        }
      }
    }
  }
  const result = o.result as { path?: unknown } | undefined;
  if (result && typeof result.path === 'string') {
    out.add(result.path);
  }
  if (Array.isArray(o.coverage)) {
    for (const c of o.coverage as Array<{ path?: unknown }>) {
      if (c && typeof c.path === 'string') {
        out.add(c.path);
      }
    }
  }
  if (!out.size) {
    out.add(entry.path);
  }
  return [...out];
}

export class RunRegistry {
  private readonly entries: RunEntry[] = [];
  private readonly listeners: Array<(entry?: RunEntry) => void> = [];
  private counter = 0;

  onChange(listener: (entry?: RunEntry) => void): void {
    this.listeners.push(listener);
  }

  private fire(entry?: RunEntry): void {
    for (const listener of this.listeners) {
      listener(entry);
    }
  }

  newKey(): string {
    return `k${++this.counter}`;
  }

  add(entry: RunEntry): RunEntry {
    this.entries.push(entry);
    this.fire(entry);
    return entry;
  }

  update(entry: RunEntry, changes: Partial<RunEntry>): void {
    Object.assign(entry, changes);
    this.fire(entry);
  }

  remove(entry: RunEntry): void {
    const index = this.entries.indexOf(entry);
    if (index >= 0) {
      this.entries.splice(index, 1);
      this.fire();
    }
  }

  get(key: string): RunEntry | undefined {
    return this.entries.find((e) => e.key === key);
  }

  all(): RunEntry[] {
    return [...this.entries];
  }

  /** Runs that can be read now, optionally of one root and one view. */
  open(rootKey?: string, view?: string): RunEntry[] {
    return this.entries.filter((e) => e.state !== 'quarantined' && e.opened
      && (rootKey === undefined || e.rootKey === rootKey)
      && (view === undefined || viewOf(e.opened.kind) === view));
  }

  forConnection(rootKey: string, connection: number): RunEntry[] {
    return this.entries.filter((e) => e.rootKey === rootKey && e.connection === connection);
  }

  forRoot(rootKey: string): RunEntry[] {
    return this.entries.filter((e) => e.rootKey === rootKey);
  }
}
