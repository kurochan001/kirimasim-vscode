// Reads and writes the file with the places of the symbols of one netlist, and undoes what was moved and
// edited. The file is written only over the text that this class knows, so a change of another program is
// never lost.

import * as path from 'node:path';
import * as vscode from 'vscode';
import type { Edit } from './edit';
import type { Step } from './netlist';
import { changed, CircuitPlaces, ENDING, Layout, MAX_BYTES, parse, print } from './places';

const t = vscode.l10n.t;
const { fs } = vscode.workspace;

/** Calls `act` when a file appears, changes or goes away. */
export function watchFile(target: vscode.Uri, act: () => void): vscode.Disposable {
  const name = path.posix.basename(target.path);
  const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(target, '..'), /[*?[\]{}]/.test(name) ? '*' : name));
  const check = (uri: vscode.Uri) => { if (uri.toString() === target.toString()) { act(); } };
  return vscode.Disposable.from(watcher, watcher.onDidChange(check), watcher.onDidCreate(check), watcher.onDidDelete(check));
}

/** One step that can be undone: an edit of the netlist, other places of the symbols of a circuit, or both. */
export interface Change {
  circuit: string;
  trail: Step[];
  /** Without places a circuit is placed automatically. */
  places?: { before?: CircuitPlaces; after?: CircuitPlaces };
  text?: { back: Edit[]; again: Edit[] };
}

/** Edits the netlist. Gives the reason if it did not. */
export type Rewrite = (edits: Edit[]) => Promise<string | undefined>;

interface Found {
  /** Undefined if there is no file. */
  text?: string;
  layout: Layout;
  problem?: string;
}

export class LayoutFile implements vscode.Disposable {
  readonly uri: vscode.Uri;
  readonly name: string;
  private found: Found = { layout: new Map() };
  private past: Change[] = [];
  private future: Change[] = [];
  private readonly watcher: vscode.Disposable;
  private disposed = false;
  /** One access after another. */
  private last: Promise<unknown> = Promise.resolve();

  /** `outside` hears that another program changed the places. */
  constructor(netlist: vscode.Uri, private readonly outside: () => void) {
    this.uri = netlist.with({ path: netlist.path + ENDING });
    this.name = path.posix.basename(this.uri.path);
    this.watcher = watchFile(this.uri, () => void this.queue(async () => {
      if (this.disposed) { return; }
      let found = await this.read();
      // A writer can truncate the file or unlink it before supplying the replacement.
      // Confirm an apparent loss once. A move still checks the current bytes before writing.
      if (this.exists && !this.problem && (found.problem !== undefined || found.text === undefined)) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        if (this.disposed) { return; }
        found = await this.read();
      }
      if (!this.disposed && this.adopt(found)) {
        this.outside();
      }
    }));
  }

  get layout(): Layout {
    return this.found.layout;
  }

  /** Why the file cannot be used. It is then never written, so that nothing in it is lost. */
  get problem(): string | undefined {
    return this.found.problem;
  }

  get exists(): boolean {
    return this.found.text !== undefined;
  }

  get undoable(): boolean {
    return this.past.length > 0;
  }

  get redoable(): boolean {
    return this.future.length > 0;
  }

  load(): Promise<void> {
    return this.queue(async () => void this.adopt(await this.read()));
  }

  /** Save other places of a circuit and keep the step for undo. Gives the reason if the file could not be written. */
  move(change: Change): Promise<string | undefined> {
    return this.queue(async () => {
      const reason = await this.write(change.circuit, change.places?.after);
      if (reason === undefined) {
        this.keep(change);
      }
      return reason;
    });
  }

  /**
   * Keep an edit of the netlist, which is made already. The places that the symbols had on the sheet are saved
   * with it, so that they stay there. If that fails, only the edit is kept, and the reason is given.
   */
  edited(change: Change): Promise<string | undefined> {
    return this.queue(async () => {
      const reason = change.places && await this.write(change.circuit, change.places.after);
      this.keep(reason === undefined ? change : { ...change, places: undefined });
      return reason;
    });
  }

  private keep(change: Change): void {
    this.past.push(change);
    this.future = [];
  }

  /** Undo or repeat the last step. */
  step(back: boolean, rewrite: Rewrite): Promise<{ change?: Change; reason?: string }> {
    return this.queue(async () => {
      const [from, to] = back ? ['past', 'future'] as const : ['future', 'past'] as const;
      const change = this[from].pop();
      if (!change) {
        return {};
      }
      let reason = change.text && await rewrite(back ? change.text.back : change.text.again);
      if (reason !== undefined) {
        this[from].push(change);
        return { change, reason };
      }
      const { found } = this;
      reason = change.places && await this.write(change.circuit, back ? change.places.before : change.places.after);
      if (reason === undefined) {
        this[to].push(change);
      } else if (change.text) {
        this[to].push({ ...change, places: undefined });
      } else if (this.found === found) {
        this[from].push(change); // The file could not be written. If another program changed it, the step is void.
      }
      return { change, reason };
    });
  }

  /** The netlist was changed elsewhere. The places can still be undone, but edits no longer fit. */
  forgetEdits(): void {
    this.past = this.past.filter((change) => !change.text);
    this.future = this.future.filter((change) => !change.text);
  }

  private queue<T>(act: () => Promise<T>): Promise<T> {
    const next = this.last.then(act);
    this.last = next.catch(() => undefined);
    return next;
  }

  private async read(): Promise<Found> {
    const layout: Layout = new Map();
    let text: string | undefined;
    try {
      const { type, size } = await fs.stat(this.uri);
      if (type !== vscode.FileType.File) {
        return { text: '', layout, problem: t('It is not a regular file') };
      }
      if (size > MAX_BYTES) {
        return { text: '', layout, problem: t('It is larger than {0} bytes', MAX_BYTES) };
      }
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await fs.readFile(this.uri));
      return { text, layout: parse(text) };
    } catch (error) {
      return error instanceof vscode.FileSystemError && error.code === 'FileNotFound' ? { layout }
        : { text: text ?? '', layout, problem: error instanceof Error ? error.message : String(error) };
    }
  }

  /** Take what was found. Places from elsewhere cannot be undone here, but edits of the netlist can. */
  private adopt(found: Found): boolean {
    const other = found.text !== this.found.text || found.problem !== this.found.problem;
    if (other) {
      this.found = found;
      const edits = (steps: Change[]) => steps.filter((step) => step.text).map((step) => ({ ...step, places: undefined }));
      this.past = edits(this.past);
      this.future = edits(this.future);
    }
    return other;
  }

  private async write(circuit: string, places?: CircuitPlaces): Promise<string | undefined> {
    if (this.adopt(await this.read())) {
      return t('Another program changed {0}. The drawing now shows the places in it, and your last step was not saved.', this.name);
    }
    if (this.problem !== undefined) {
      return this.trouble();
    }
    const layout = changed(this.layout, circuit, places);
    const text = layout.size ? print(layout) : undefined;
    try {
      if (text !== undefined) { await fs.writeFile(this.uri, new TextEncoder().encode(text)); } else if (this.exists) { await fs.delete(this.uri); }
    } catch (error) {
      return t('{0} could not be written: {1}', this.name, error instanceof Error ? error.message : String(error));
    }
    this.found = { text, layout };
    return undefined;
  }

  /** What is wrong with the file, for the user. */
  trouble(): string | undefined {
    return this.problem === undefined ? undefined
      : t('{0} cannot be used, so the symbols are placed automatically and cannot be moved. Correct or delete it. {1}', this.name, this.problem);
  }

  dispose(): void {
    this.disposed = true;
    this.watcher.dispose();
  }
}
