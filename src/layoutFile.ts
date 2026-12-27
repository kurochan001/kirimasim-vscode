// Reads and writes the file with the places of the symbols of one netlist, and undoes what was moved. The
// file is written only over the text that this class knows, so a change of another program is never lost.

import * as path from 'node:path';
import * as vscode from 'vscode';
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

/** One step that can be undone: the places of a circuit before and after it. Without places it is placed automatically. */
export interface Change {
  circuit: string;
  trail: Step[];
  before?: CircuitPlaces;
  after?: CircuitPlaces;
}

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
  /** One access after another. */
  private last: Promise<unknown> = Promise.resolve();

  /** `outside` hears that another program changed the places. */
  constructor(netlist: vscode.Uri, private readonly outside: () => void) {
    this.uri = netlist.with({ path: netlist.path + ENDING });
    this.name = path.posix.basename(this.uri.path);
    this.watcher = watchFile(this.uri, () => void this.queue(async () => {
      if (this.adopt(await this.read())) {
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

  /** Make a change and keep it for undo. Gives the reason if the file could not be written. */
  make(change: Change): Promise<string | undefined> {
    return this.queue(async () => {
      const reason = await this.write(change.circuit, change.after);
      if (reason === undefined) {
        this.past.push(change);
        this.future = [];
      }
      return reason;
    });
  }

  /** Undo or repeat the last change. */
  step(back: boolean): Promise<{ change?: Change; reason?: string }> {
    return this.queue(async () => {
      const [from, to] = back ? [this.past, this.future] : [this.future, this.past];
      const change = from[from.length - 1];
      if (!change) {
        return {};
      }
      const reason = await this.write(change.circuit, back ? change.before : change.after);
      if (reason === undefined) {
        from.pop();
        to.push(change);
      }
      return { change, reason };
    });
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

  /** Take what was found. Places from elsewhere cannot be undone here. */
  private adopt(found: Found): boolean {
    const other = found.text !== this.found.text || found.problem !== this.found.problem;
    if (other) {
      this.found = found;
      this.past = [];
      this.future = [];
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
    this.watcher.dispose();
  }
}
