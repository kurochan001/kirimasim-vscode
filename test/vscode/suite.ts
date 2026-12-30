// The integration suite, run inside VS Code by test/vscode/run.ts. It writes a report file,
// and throws on the first failure so that VS Code exits with a nonzero code.

import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import * as vscode from 'vscode';
import type { Api } from '../../src/extension';
import { Job, Preview, Snapshot } from '../../src/execution';
import { Jobs } from '../../src/jobs';
import { LayoutFile } from '../../src/layoutFile';
import { SCHEMA as LAYOUT_SCHEMA } from '../../src/places';
import { ServiceError } from '../../src/protocol';
import type { RunEntry } from '../../src/runs';
import { Drawn, LIMIT } from '../../src/schematic';
import type { SpiceDrawn } from '../../src/spice';
import type { WavesDrawn } from '../../src/spiceWaves';
import { matchEditor } from '../../src/services';
import { memberText, type Node } from '../../src/views';
import { momentText, openWaveform, suggested } from '../../src/waveform';
import { changeFolders as updateFolders } from './t21';
import { WATCHER_LOST } from './watcher';
import { checkProjectRoots, checkProjects } from './projects';

const report = process.env.KIRIMASIM_TEST_REPORT ?? '/dev/null';
const say = (line: string) => appendFileSync(report, line + '\n');

async function children(provider: vscode.TreeDataProvider<Node>, node?: Node): Promise<Node[]> {
  return (await provider.getChildren(node)) ?? [];
}

/** The lists below a run with coverage, without the sums of its instances. */
async function lists(provider: vscode.TreeDataProvider<Node>, run: Node): Promise<Node[]> {
  return (await children(provider, run)).filter((n) => n.type !== 'group' || n.group !== 'instances');
}

async function until<T>(what: string, fn: () => Promise<T | undefined> | T | undefined, ms = 15_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await fn();
    if (value) {
      return value;
    }
    if (Date.now() > end) {
      throw new Error(`timed out waiting for ${what}`);
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}

async function step(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    say(`ok   ${name}`);
  } catch (error) {
    say(`FAIL ${name}\n${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    throw error;
  }
}

/** Surfer opens only from a local folder. On a remote host, record the step as left out. */
async function viewerStep(name: string, fn: () => Promise<void>): Promise<void> {
  if (vscode.env.remoteName) {
    return say(`skip ${name}`);
  }
  return step(name, fn);
}

async function editDocument(file: vscode.Uri, viewColumn?: vscode.ViewColumn): Promise<vscode.TextDocument> {
  const doc = await vscode.workspace.openTextDocument(file);
  await vscode.window.showTextDocument(doc, { viewColumn, preview: false });
  const change = new vscode.WorkspaceEdit();
  change.insert(doc.uri, new vscode.Position(0, 0), ' ');
  assert.ok(await vscode.workspace.applyEdit(change));
  assert.ok(doc.isDirty);
  return doc;
}

/** What the page of the schematic reports next after the given work. */
function drawnBy(api: Api, work: () => unknown): Promise<Drawn> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the schematic was not drawn')), 70_000);
    const done = api.schematic.onDidEnd((result) => {
      clearTimeout(timer);
      done.dispose();
      resolve(result);
    });
    void work();
  });
}

function itemLabels(nodes: Node[]): string[] {
  return nodes.filter((n) => n.type === 'item').map((n) => (n.type === 'item' ? String(n.item.id ?? n.item.name) : ''));
}

/** Keep both hashes valid so the reader has to compare the request with the result. */
async function changeRecordedRequest(directory: vscode.Uri, edit: (request: Preview) => void): Promise<void> {
  const request = vscode.Uri.joinPath(directory, 'request.json');
  const completion = vscode.Uri.joinPath(directory, 'completion.json');
  const recorded = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(request)).toString());
  edit(recorded);
  const changed = Buffer.from(JSON.stringify(recorded));
  await vscode.workspace.fs.writeFile(request, changed);
  const end = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(completion)).toString());
  end.requestSha256 = createHash('sha256').update(changed).digest('hex');
  await vscode.workspace.fs.writeFile(completion, Buffer.from(JSON.stringify(end)));
}

/** A file system with nothing in it, for a root that is not files on this host. */
class MemoryFiles implements vscode.FileSystemProvider {
  private readonly emitter = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
  readonly onDidChangeFile = this.emitter.event;
  watch(): vscode.Disposable {
    return new vscode.Disposable(() => undefined);
  }
  stat(uri: vscode.Uri): vscode.FileStat {
    if (uri.path === '/v' || uri.path === '/') {
      return { type: vscode.FileType.Directory, ctime: 0, mtime: 0, size: 0 };
    }
    throw vscode.FileSystemError.FileNotFound(uri);
  }
  readDirectory(): [string, vscode.FileType][] {
    return [];
  }
  readFile(uri: vscode.Uri): Uint8Array {
    throw vscode.FileSystemError.FileNotFound(uri);
  }
  createDirectory(uri: vscode.Uri): void {
    throw vscode.FileSystemError.NoPermissions(uri);
  }
  writeFile(uri: vscode.Uri): void {
    throw vscode.FileSystemError.NoPermissions(uri);
  }
  delete(uri: vscode.Uri): void {
    throw vscode.FileSystemError.NoPermissions(uri);
  }
  rename(uri: vscode.Uri): void {
    throw vscode.FileSystemError.NoPermissions(uri);
  }
}

/** Draws the outputs of `kirimasim inspect --schematic --depth=all --format=json` in KIRIMASIM_TEST_SCHEMATICS. */
async function drawAll(api: Api, folder: vscode.WorkspaceFolder): Promise<void> {
  const uri = (rel: string) => vscode.Uri.joinPath(folder.uri, rel);
  await step('P14 M1 draw every module of the given inspections', async () => {
    const times: Array<{ ms: number; name: string }> = [];
    const counts: Record<string, number> = {};
    for (const [name] of await vscode.workspace.fs.readDirectory(uri('schematics'))) {
      const file = uri('schematics/' + name);
      const { graphs, instances } = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(file)).toString());
      const entry = await api.open(file);
      assert.ok(entry?.opened && entry.runId && entry.connection !== undefined, name);
      for (const [index, graph] of graphs.entries()) {
        const item = { itemId: `p${instances.findIndex((i: { graph: number }) => i.graph === index) + 1}` };
        const result = await drawnBy(api, () => api.schematic.open({ type: 'item', view: 'kirimasim.design', kind: 'design',
          entry, item, runId: entry.runId as string, connection: entry.connection as number }));
        const large = graph.nodes.length > LIMIT.nodes || graph.edges.length > LIMIT.edges;
        const place = `${name}: ${graph.definition}`;
        assert.equal(result.type, !graph.nodes.length ? 'empty' : large ? 'asked' : 'drawn', `${place} ${result.reason ?? ''}`);
        if (result.type === 'drawn') {
          assert.deepEqual([result.nodes, result.edges], [graph.nodes.length, graph.edges.length], place);
          times.push({ ms: result.ms ?? 0, name: place });
        }
        counts[result.type] = (counts[result.type] ?? 0) + 1;
      }
      await vscode.commands.executeCommand('kirimasim.closeResults', { type: 'run', view: 'kirimasim.design', entry });
    }
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    times.sort((a, b) => a.ms - b.ms);
    const at = (part: number) => times[Math.min(times.length - 1, Math.floor(times.length * part))];
    say(`     ${JSON.stringify(counts)}, ms: median ${at(0.5).ms}, 95th percentile ${at(0.95).ms}, longest ${at(1).ms} (${at(1).name})`);
  });
}

/** Wait until VS Code reports a change of a file in this folder. */
async function watched(folder: vscode.WorkspaceFolder, ms = 120_000): Promise<void> {
  const probe = vscode.Uri.joinPath(folder.uri, 'watched');
  let seen = false;
  const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, 'watched'));
  const listeners = [watcher.onDidCreate(() => { seen = true; }), watcher.onDidChange(() => { seen = true; })];
  try {
    await until('the file watcher', async () => {
      await vscode.workspace.fs.writeFile(probe, Buffer.from(String(Date.now())));
      return seen || undefined;
    }, ms);
  } finally {
    listeners.forEach((listener) => listener.dispose());
    watcher.dispose();
    await vscode.workspace.fs.delete(probe);
  }
}

/** The watcher of VS Code 1.90 can crash when a folder is removed. The current VS Code starts another one, and until then reports no change. */
async function changeFolders(...change: Parameters<typeof updateFolders>): Promise<void> {
  await updateFolders(...change);
  const [folder] = vscode.workspace.workspaceFolders ?? [];
  if (change[1] && folder) {
    await watched(folder);
  }
}

async function trusted(api: Api, folder: vscode.WorkspaceFolder): Promise<void> {
  const uri = (rel: string) => vscode.Uri.joinPath(folder.uri, rel);
  /** Write a file again and wait until the extension has compared it. */
  const rewriteSame = async (entry: RunEntry, file: vscode.Uri) => {
    const before = api.reports.unchanged.get(entry) ?? 0;
    await vscode.workspace.fs.writeFile(file, await vscode.workspace.fs.readFile(file));
    await until('the check of identical bytes', () => (api.reports.unchanged.get(entry) ?? 0) > before || entry.state !== 'open');
    assert.equal(entry.state, 'open', entry.note);
  };
  const formalItem = (label: string) => until(`the item ${label}`, async () => {
    const [run] = await children(api.formal);
    if (run?.type !== 'run' || run.entry.state !== 'open') {
      return undefined;
    }
    const [, covers] = await children(api.formal, run);
    return (await children(api.formal, covers)).find((n) => n.type === 'item' && n.item.id === label);
  });
  const showDetails = async (node: Node) => {
    await vscode.commands.executeCommand('kirimasim.showDetails', node);
    // An earlier details tab can still be the active one, so wait for the tab of this item.
    const own = (doc: vscode.TextDocument) => {
      const q = new URLSearchParams(doc.uri.query);
      return node.type !== 'item' || node.kind === 'failures' || (q.get('item') === node.item.itemId && q.get('runId') === node.runId);
    };
    return until('the details', () => {
      const doc = vscode.window.activeTextEditor?.document;
      return doc?.uri.scheme === 'kirimasim-detail' && own(doc) ? doc : undefined;
    });
  };
  const showRunLog = async (run: Node, name: 'stdout.log' | 'stderr.log') => {
    assert.ok(run.type === 'run');
    const previous = vscode.window.activeTextEditor?.document;
    const open = async () => {
      const log = api.runs.getChildren(run).find((n) => n.type === 'output' && n.label.includes(name));
      assert.ok(log?.type === 'output' && log.streamId);
      await vscode.commands.executeCommand('kirimasim.openRunOutput', log);
      return log;
    };
    const action = await open();
    return until(name, () => {
      assert.equal(run.entry.state, 'open', run.entry.note);
      const doc = vscode.window.activeTextEditor?.document;
      const q = new URLSearchParams(doc?.uri.query);
      return doc !== previous && doc?.uri.scheme === 'kirimasim-detail' && q.get('log') === '1'
        && q.get('run') === run.entry.key && q.get('conn') === String(action.connection) && q.get('runId') === action.runId
        && q.get('item') === action.streamId ? doc : undefined;
    });
  };

  await step('UVM U2 Project view, confirmation, creation, opening and root isolation', () => checkProjects(api));
  await step('UVM T21 and T35 keep same-name project links separate across roots',
    () => checkProjectRoots(api, changeFolders));

  await viewerStep('V2 open only the confirmed simulation file or formal VCD in a separate viewer', async () => {
    const output = uri('../viewer.log').fsPath;
    const launches = () => existsSync(output) ? readFileSync(output, 'utf8') : '';
    const sim = await api.open(uri('viewer/sim.json'));
    const [run] = api.runs.getChildren();
    assert.ok(run.type === 'run' && run.entry === sim);
    assert.equal(api.runs.getTreeItem(run).contextValue, 'run.waveform');
    const previews: string[] = [];
    await openWaveform(api.services, api.registry, run, async (_, preview, origin) => {
      previews.push(preview.path + ':' + (origin ?? 'unverified'));
      return false;
    });
    assert.deepEqual(previews, ['viewer/a 1.vcd:unverified']);
    assert.equal(launches(), '');
    await openWaveform(api.services, api.registry, run, async () => ({
      signals: ['top.clk', 'top.data'], tick: '9007199254740993',
    }));
    await until('the simulation snapshot', () => launches() === 'simulation\n' || undefined);

    const proof = await api.open(uri('viewer/report.json'));
    const property = await formalItem('cp_10');
    assert.equal(api.formal.getTreeItem(property).contextValue, 'item.waveform');
    await openWaveform(api.services, api.registry, property, async (_, preview, origin) => {
      previews.push(preview.path + ':' + origin);
      return true;
    });
    assert.equal(previews[1], 'viewer/work/fsm.cp_10.vcd:formal');
    await until('the formal snapshot', () => launches() === 'simulation\nformal\n' || undefined);
    const file = uri('viewer/a 1.vcd');
    await openWaveform(api.services, api.registry, file, async () => {
      writeFileSync(file.fsPath, 'replaced\n');
      return true;
    });
    assert.equal(readFileSync(file.fsPath, 'utf8'), 'replaced\n');
    await openWaveform(api.services, api.registry, run, async () => {
      await vscode.commands.executeCommand('kirimasim.closeResults', run);
      return true;
    });
    assert.ok(sim && !api.registry.get(sim.key));
    assert.equal(launches(), 'simulation\nformal\n');
    assert.ok(proof && proof.state === 'open');
    await vscode.commands.executeCommand('kirimasim.closeResults', api.runs.getChildren()[0]);
  });

  await viewerStep('T17 and T39 reuse only the linked window of the same folder and file', async () => {
    const [state, output] = ['state', 'log'].map((name) => uri('../viewer.' + name).fsPath);
    const action = (window: number) => uri('../viewer.' + window).fsPath;
    const file = uri('viewer/linked.vcd');
    // The same relative path and the same bytes in the other folder.
    const other = vscode.Uri.joinPath(vscode.workspace.workspaceFolders![1].uri, 'viewer/linked.vcd');
    mkdirSync(vscode.Uri.joinPath(other, '..').fsPath);
    for (const copy of [file, other]) {
      writeFileSync(copy.fsPath, 'linked\n');
    }
    const launched = () => readFileSync(output, 'utf8').split('linked\n').length - 1;
    const shown = () => JSON.parse(readFileSync(state, 'utf8')) as { pid: number; items: string[]; cursor: number };
    const offers: boolean[] = [];
    const send = (signals: string[], tick: string, target = file, before = async () => {}) =>
      openWaveform(api.services, api.registry, target, async (_folder, _plan, _origin, _focus, linked) => {
        offers.push(linked === true);
        await before();
        return { signals, tick, linked };
      });
    const review = async (target: vscode.Uri) => {
      let offered: boolean | undefined;
      await openWaveform(api.services, api.registry, target, async (_folder, _plan, _origin, _focus, linked) => {
        offered = linked;
        return false;
      });
      return offered;
    };
    const ended = (pid: number) => until('the end of the window', () => {
      try {
        process.kill(pid, 0);
        return undefined;
      } catch {
        return true;
      }
    });

    await send(['top.clk'], '5000');
    const { pid } = shown();
    assert.deepEqual([shown().items, shown().cursor, launched()], [['top.clk'], 5000, 1]);
    await send(['top.clk', 'top.data'], '11000');
    assert.deepEqual(shown(), { ...shown(), pid, items: ['top.clk', 'top.data'], cursor: 11000 });
    // A wrong name leaves the cursor and the link.
    await send(['top.clk', 'top.dat'], '12000');
    assert.equal(shown().cursor, 11000);
    assert.deepEqual(offers.splice(0), [false, true, true]);
    assert.equal(launched(), 1, 'a linked selection starts no window');

    assert.equal(await review(other), false, 'another folder never gets this window');
    writeFileSync(file.fsPath, 'another run\n');
    assert.equal(await review(file), false, 'the window shows the earlier bytes');
    writeFileSync(file.fsPath, 'linked\n');
    assert.equal(await review(file), true);

    // The user closes the window while the dialog is open. Nothing starts in its place.
    let closed = false;
    await send(['top.clk'], '13000', file, async () => {
      writeFileSync(action(pid), 'close');
      closed = await ended(pid);
    });
    assert.ok(closed);
    assert.equal(launched(), 1);
    assert.equal(await review(file), false);

    await send(['top.data'], '1');
    const second = shown().pid;
    assert.notEqual(second, pid);
    assert.deepEqual([shown().items, launched()], [['top.data'], 2], 'nothing carries over from the closed window');
    writeFileSync(action(second), 'load');
    await until('the other file in the window', () => existsSync(action(second)) ? undefined : true);
    assert.equal(await review(file), false, 'the window shows another file');
    await ended(second); // The stand-in leaves with its client. A real Surfer stays open.

    await send(['top.clk'], '2');
    const third = shown().pid;
    assert.equal(await review(file), true);

    // Like Surfer, a hidden window answers nothing until the user shows it.
    const show = async (word: 'hide' | 'show') => {
      writeFileSync(action(third), word);
      await until('the window to ' + word, () => existsSync(action(third)) ? undefined : true);
    };
    await show('hide');
    let sent = send(['top.data'], '3');
    await new Promise((resolve) => setTimeout(resolve, 6000));
    assert.equal(shown().cursor, 2);
    assert.equal(await review(file), false, 'a window that still waits for a selection is not offered');
    await show('show');
    await sent;
    assert.deepEqual(shown(), { ...shown(), pid: third, items: ['top.clk', 'top.data'], cursor: 3 });
    assert.equal(await review(file), true, 'a hidden window keeps its link');
    await show('hide');
    sent = send(['top.clk'], '4');
    await until('the selection for the hidden window', async () => await review(file) === false || undefined);
    api.services.release(vscode.workspace.workspaceFolders![0].uri.toString());
    await sent;
    await show('show');
    await ended(third);
    assert.equal(shown().cursor, 3, 'a selection that has ended is not sent later');
    assert.equal(await review(file), false, 'removing the folder ends its links');
    assert.equal(launched(), 3);
  });

  await step('T01 open the formal example', async () => {
    const entry = await api.open(uri('docs/example/report.json'));
    assert.ok(entry?.opened);
    assert.equal(entry.opened.status, 'INCONCLUSIVE');
    assert.equal(entry.opened.observedExitCode, null);
    const [run] = await children(api.formal);
    assert.equal(run.type, 'run');
    const groups = await children(api.formal, run);
    assert.deepEqual(groups.map((g) => (g.type === 'group' ? g.group : '')), ['assert', 'cover']);
    const asserts = await children(api.formal, groups[0]);
    assert.deepEqual(itemLabels(asserts), []);
    const covers = await until('covers', async () => {
      const nodes = await children(api.formal, groups[1]);
      return itemLabels(nodes).length ? nodes : undefined;
    });
    assert.deepEqual(itemLabels(covers), ['cp_10', 'cp_11']);
    const item = api.formal.getTreeItem(covers[0]);
    assert.match(String(item.description), /COVERED · sample 2/);
    assert.equal(api.formal.getTreeItem(covers[1]).description, 'NOT_REACHED · within depth 3');
    assert.doesNotMatch(JSON.stringify(covers.map((n) => api.formal.getTreeItem(n))), /UNREACHABLE/);
  });

  await step('T01 the trace of cp_10 as a table of samples', async () => {
    const [run] = await children(api.formal);
    const [, covers] = await children(api.formal, run);
    const [cp10] = await children(api.formal, covers);
    await vscode.commands.executeCommand('kirimasim.showDetails', cp10);
    const doc = await until('details', () => vscode.window.activeTextEditor?.document.uri.scheme === 'kirimasim-detail'
      ? vscode.window.activeTextEditor.document : undefined);
    const text = doc.getText();
    assert.match(text, /sample \| en \| hi \| lo/);
    assert.match(text, /     2 \|  0 \|  1 \|  0/);
    assert.doesNotMatch(text, /\d+ ns/);
  });

  await step('T27 the trace of a design with vectors', async () => {
    const entry = await api.open(uri('docs/example/formal-vectors.json'));
    assert.equal(entry?.opened?.status, 'FAILED');
    const run = (await children(api.formal)).find((node) => node.type === 'run' && node.entry === entry);
    const [asserts] = await children(api.formal, run);
    const failed = await until('the assertions', async () => (await children(api.formal, asserts)).find((node) => node.type === 'item'));
    assert.match(String(api.formal.getTreeItem(failed).description), /^FAILED · sample 3$/);
    await vscode.commands.executeCommand('kirimasim.showDetails', failed);
    const text = await until('the vectors', () => {
      const shown = vscode.window.activeTextEditor?.document.getText();
      return shown?.includes('total[9:0]') ? shown : undefined;
    });
    assert.match(text, /^     3 \|  0 \|     1 \|     'h000 \|    1 \|      'h261$/m);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('IO-03 and T27 what a verdict depends on and what its evidence needs', async () => {
    const entry = await api.open(uri('docs/example/formal-conditions.json'));
    assert.deepEqual(entry?.opened?.warnings, []);
    const run = (await children(api.formal)).find((node) => node.type === 'run' && node.entry === entry);
    const [asserts, covers] = await children(api.formal, run);
    const items = async (group: Node) => (await children(api.formal, group)).filter((node) => node.type === 'item');
    const rows = await until('the properties', async () => {
      const found = [...await items(asserts), ...await items(covers)];
      return found.length === 4 ? found : undefined;
    });
    assert.deepEqual(rows.map((row) => String(api.formal.getTreeItem(row).description)), [
      'FAILED · sample 0', 'BOUNDED_SAFE · bus_port.sv:25:3 · within depth 3', 'COVERED · sample 1', 'COVERED · sample 1']);
    const details = async (row: Node, wanted: string) => {
      await vscode.commands.executeCommand('kirimasim.showDetails', row);
      return until(wanted, () => {
        const shown = vscode.window.activeTextEditor?.document.getText();
        return shown?.includes(wanted) ? shown : undefined;
      });
    };
    const called = await details(rows[3], "The C function lookup, called at bus_port.sv:19:47 after sample 0, has to return 'h00000009.");
    assert.match(called, /^C functions whose code was not read: int lookup\(input int addr\)$/m);
    assert.match(called, /^Keep their value on some path of an always_comb: view \(bus_port\.sv:20:3\)$/m);
    assert.match(called, /^Delays in the RTL: ignored$/m);
    assert.match(await details(rows[2], 'zzzz'), /^ {5}0 \| +zzzz \|[^]*A z stands for a bit of an inout port/m);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('IO-03 a report that this version cannot read in full does not look like a clean one', async () => {
    const file = uri('formal-unclear.json');
    const report = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(uri('docs/example/formal-conditions.json'))).toString());
    const last = report.properties.length - 1;
    Object.assign(report, { status: 'INCONCLUSIVE', incomplete: 'view', stop_reason: 'query_timeout', properties: report.properties.slice(1) });
    Object.assign(report.properties[last - 1], { antecedent: { status: 'INCONCLUSIVE', reason: 'query_timeout', checked_samples: 1 } });
    Object.assign(report.properties[0], { only_if: 'en' });
    await vscode.workspace.fs.writeFile(file, Buffer.from(JSON.stringify(report)));
    try {
      const entry = await api.open(file);
      assert.deepEqual(entry?.opened?.warnings.map((w) => w.code), ['CONDITION_UNREADABLE', 'LEGAL_PATH_UNDECIDED']);
      const run = (await children(api.formal)).find((node) => node.type === 'run' && node.entry === entry) as Node;
      assert.equal(api.formal.getTreeItem(run).description, 'formal · bus_port · INCONCLUSIVE · conditions unclear');
      assert.equal((api.formal.getTreeItem(run).iconPath as vscode.ThemeIcon).id, 'warning');
      const groups = await children(api.formal, run);
      const rows = await until('the properties', async () => {
        const found = (await Promise.all(groups.map((group) => children(api.formal, group)))).flat().filter((node) => node.type === 'item');
        return found.length === 3 ? found : undefined;
      });
      assert.deepEqual(rows.map((row) => api.formal.getTreeItem(row)).map((item) => [item.description, (item.iconPath as vscode.ThemeIcon).id]), [
        ['BOUNDED_SAFE · bus_port.sv:25:3 · within depth 3 · trigger undecided', 'question'],
        ['COVERED · sample 1 · unknown entries', 'warning'], ['COVERED · sample 1', 'pass']]);
      const text = (await showDetails(rows[0])).getText();
      assert.match(text, /^- CONDITION_UNREADABLE: incomplete has an unexpected form/m);
      assert.match(text, /^Antecedent: INCONCLUSIVE; 1 samples checked, reason query_timeout$/m);
      await vscode.commands.executeCommand('kirimasim.closeResults', run);
    } finally {
      await vscode.workspace.fs.delete(file);
    }
  });

  await step('T24 counts and states read as text, also after filtering', async () => {
    assert.equal(vscode.window.activeColorTheme.kind, vscode.ColorThemeKind.HighContrast);
    const [run] = await children(api.formal);
    const [asserts, covers] = await children(api.formal, run);
    await children(api.formal, asserts);
    await children(api.formal, covers);
    assert.equal(api.formal.getTreeItem(asserts).description, '0 shown of 0 matching, 2 in the run');
    assert.equal(api.formal.getTreeItem(covers).description, '2 shown of 2 matching, 2 in the run');
    const [cp10] = await children(api.formal, covers);
    assert.match(String(api.formal.getTreeItem(cp10).accessibilityInformation?.label), /COVERED/);
    api.formal.setFilter({ status: 'COVERED' });
    const filtered = await until('the filtered page', async () => {
      const [r] = await children(api.formal);
      const [, c] = await children(api.formal, r);
      const nodes = await children(api.formal, c);
      return itemLabels(nodes).length ? { c, nodes } : undefined;
    });
    assert.deepEqual(itemLabels(filtered.nodes), ['cp_10']);
    assert.equal(api.formal.getTreeItem(filtered.c).description, '1 shown of 1 matching, 2 in the run');
    const doc = await showDetails(filtered.nodes[0]);
    assert.match(doc.getText(), /Verdict: COVERED/);
    api.formal.setFilter({});
  });

  await step('T05 and T31: lay out the three kinds and compare them', async () => {
    const sim = await api.open(uri('docs/example/runs/example/idle-result.json'));
    const unr = await api.open(uri('docs/example/scan'));
    const formal = api.registry.all().find((e) => e.opened?.kind === 'formal');
    assert.ok(sim?.opened && unr?.opened && formal);
    assert.equal(unr.opened.exitCode, 0);
    const runs = await children(api.coverage);
    assert.equal(runs.length, 2);
    await api.compareKeys([
      { runKey: sim.key, itemId: 'p1' }, { runKey: unr.key, itemId: 'p1' }, { runKey: formal.key, itemId: 'p1' },
    ]);
    const c = api.comparison.comparison;
    assert.ok(c);
    assert.equal(c.rows.length, 1);
    assert.deepEqual(c.rows[0].members.map((m) => m.runKind).sort(), ['simulation', 'unr']);
    assert.equal(c.unverified.length, 2);
    assert.equal(c.mismatches.length, 0);
    await vscode.commands.executeCommand('kirimasim.clearComparison');
    assert.equal(api.comparison.comparison, undefined);
    assert.equal(sim.opened.total, 2, 'clearing keeps the original results');
  });

  await viewerStep('T16 review a replay at the tick of its last sample', async () => {
    const entry = await api.open(uri('docs/example/analyze'));
    const run = (await children(api.coverage)).find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    const [reached] = await children(api.coverage, run);
    const output = uri('../viewer.log').fsPath;
    const before = existsSync(output) ? readFileSync(output, 'utf8') : '';
    const reviewed: unknown[] = [];
    let done = false;
    const opening = openWaveform(api.services, api.registry, reached, async (_, preview, origin, focus) => {
      const observation = focus && 'sample' in focus ? focus : undefined;
      reviewed.push(preview.path.split('/').slice(-4).join('/'), origin, observation?.sample, observation?.tick,
        observation?.time, observation?.before, suggested(observation).join());
      return false;
    }).finally(() => { done = true; });
    await until('the choice between two replays', async () => {
      await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
      return done || undefined;
    });
    await opening;
    const dut = 'kirimasim_unr_replay.dut.';
    assert.deepEqual(reviewed, ['informal/replay/replay-3/wave.vcd', 'replay', 2, '25', '25 ns', '24',
      ['kirimasim_unr_replay.clk', dut + 'en', dut + 'hi', dut + 'lo'].join()]);
    assert.equal(existsSync(output) ? readFileSync(output, 'utf8') : '', before, 'a declined review starts no viewer');
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T16 only a confirmed replay gives a formal sample a time, and changed evidence withdraws it', async () => {
    const entry = await api.open(uri('docs/example/analyze'));
    assert.ok(entry?.opened && entry.state === 'open');
    const run = (await children(api.coverage)).find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    const [reached, missed] = await children(api.coverage, run);
    assert.ok(reached.type === 'item' && missed.type === 'item');
    const label = String(api.coverage.getTreeItem(reached).description);
    assert.match(label, /REACHABLE · sample 2 at 25 ns in the replay/);
    assert.equal(api.coverage.getTreeItem(reached).contextValue, 'item.waveform');
    assert.doesNotMatch(String(api.coverage.getTreeItem(missed).description), /sample/);
    assert.equal(api.coverage.getTreeItem(missed).contextValue, 'item.unr');
    const doc = await showDetails(reached);
    assert.match(doc.getText(), /Replay of the native witness .*sample 2 is the rising edge at 25 ns/);
    // The same cover in the separate formal report keeps its sample number alone.
    const formal = await showDetails(await formalItem('cp_10'));
    assert.match(formal.getText(), /Sample: 2 /);
    assert.doesNotMatch(formal.getText(), /25 ns/);

    const wave = uri(String((entry.opened.files as string[]).find((f) => f.endsWith('native/replay/replay-3/wave.vcd'))));
    const bytes = await vscode.workspace.fs.readFile(wave);
    await vscode.workspace.fs.writeFile(wave, Buffer.concat([bytes, Buffer.from('\n')]));
    await until('the changed replay', () => entry.state === 'changed' || undefined);
    const withheld = await showDetails(reached);
    await until('the withheld times', () => /CHANGED/.test(withheld.getText()) || undefined);
    assert.doesNotMatch(withheld.getText(), /25 ns/);
    await vscode.workspace.fs.writeFile(wave, bytes);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('UI-09 a missed branch of a UNR plan joins its count in the simulation', async () => {
    const analysis = await api.open(uri('docs/example/analyze-code'));
    const simulation = await api.open(uri('docs/example/runs/example/idle-code-result.json'));
    assert.ok(analysis?.opened && simulation?.opened);
    const run = (await children(api.coverage)).find((n) => n.type === 'run' && n.entry === analysis);
    assert.ok(run);
    const rows = await children(api.coverage, run);
    assert.deepEqual(rows.map((n) => String(api.coverage.getTreeItem(n).label)), ['seen10_branch', 'seen10_line', 'seen11_branch', 'idle_branch']);
    assert.equal(api.coverage.getTreeItem(rows[0]).description,
      'branch tb.dut · docs/example/fsm_seen.sv:12:5 #0 · true · MISS · reachability REACHABLE · sample 2 at 25 ns in the replay · Count 0');
    assert.match((await showDetails(rows[0])).getText(), /Searched as the cover unr_t_if_10_true: hi && !lo/);

    // Of the lines and branches of the simulation, only those of the planned instance and kinds are offered.
    const choices = await api.comparisonChoices(analysis.rootKey);
    const offered = choices.filter((c) => c.key?.runKey === simulation.key);
    assert.equal(offered.length, 18, offered.map((c) => c.label).join('\n'));
    assert.ok(offered.every((c) => /^(line|branch) tb\.dut · docs\/example\/fsm_seen\.sv:/.test(c.label)));
    const count = offered.find((c) => c.label === 'branch tb.dut · docs/example/fsm_seen.sv:12:5 #0 · true');
    const point = choices.find((c) => c.key?.runKey === analysis.key && c.label === 'seen10_branch');
    assert.ok(count?.key && point?.key);
    await api.compareKeys([count.key, point.key]);
    const [row] = api.comparison.comparison?.rows ?? [];
    assert.deepEqual(row?.members.map((m) => m.runKind).sort(), ['simulation', 'unr']);
    assert.equal(api.comparison.comparison?.mismatches.length, 0);
    assert.deepEqual(row.members.map((m) => memberText(m).split(': ').slice(1).join(': ')).sort(), [
      'branch tb.dut · docs/example/fsm_seen.sv:12:5 #0 · true: Count 0',
      'seen10_branch: branch tb.dut · docs/example/fsm_seen.sv:12:5 #0 · true, MISS, reachability REACHABLE, sample 2 at 25 ns in the replay, Count 0']);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
    assert.equal(api.comparison.comparison, undefined);
    assert.ok(!(await api.comparisonChoices(simulation.rootKey)).some((c) => c.key?.runKey === simulation.key),
      'without a UNR plan no line or branch is offered');
    const measured = (await children(api.coverage)).find((n) => n.type === 'run' && n.entry === simulation);
    await vscode.commands.executeCommand('kirimasim.closeResults', measured);
  });

  await step('T18 and T31: a shared zero byte column cannot establish a match', async () => {
    const keys = [];
    for (const name of ['idle-no-column.json', 'copy-no-column.json']) {
      const entry = await api.open(uri(name));
      assert.ok(entry?.opened);
      assert.equal(entry.state, 'open');
      keys.push({ runKey: entry.key, itemId: 'p1' });
    }
    await api.compareKeys(keys);
    const c = api.comparison.comparison;
    assert.ok(c);
    assert.equal(c.rows.length, 0);
    assert.equal(c.mismatches.length, 0);
    assert.match(c.unverified[0].reasons.join(), /byte column/);
    for (const run of await children(api.coverage)) {
      if (run.type === 'run' && keys.some((key) => key.runKey === run.entry.key)) {
        const [point] = await children(api.coverage, run);
        assert.match((await showDetails(point)).getText(), /\[0,12,0\] .*byte column unavailable/);
        await vscode.commands.executeCommand('kirimasim.closeResults', run);
      }
    }
    assert.equal(api.comparison.comparison, undefined);
  });

  await step('T24 instance and kind filters show the right counts for coverage and UNR', async () => {
    for (const [instance, expected] of [['tb.other', 0], ['tb.dut', 2]] as const) {
      api.coverage.setFilter({ instance, kind: 'cover-property' });
      for (const run of await children(api.coverage)) {
        await until('instance filter', async () => {
          const rows = await children(api.coverage, run);
          return rows.length && rows.filter((n) => n.type === 'item').length === expected ? true : undefined;
        });
        const item = api.coverage.getTreeItem(run);
        assert.ok(item.accessibilityInformation?.label.includes(expected + ' shown of ' + expected + ' matching, 2 in the run'));
      }
    }
    api.coverage.setFilter({});
  });

  await step('T28 a selected formal plan is watched and checked again on reload', async () => {
    const plan = uri('docs/example/formal-plan.json');
    const report = uri('docs/example/report.json');
    const other = vscode.workspace.workspaceFolders?.[1];
    assert.ok(other);
    const foreign = vscode.Uri.joinPath(other.uri, 'docs/example/formal-plan.json');
    assert.equal(await api.open(report, undefined, foreign), undefined);
    const entry = await api.open(report, undefined, plan);
    assert.ok(entry?.opened);
    const node: Node = { type: 'run', view: 'kirimasim.formal', entry };
    const plannedPoint = async () => {
      const [, group] = await children(api.formal, node);
      return until('the planned item', async () => (await children(api.formal, group)).find((n) => n.type === 'item'));
    };
    const before = entry.runId;
    const point = await plannedPoint();
    const originalDetails = await showDetails(point);
    assert.match(originalDetails.getText(), /match the plan/);
    const original = await vscode.workspace.fs.readFile(plan);
    const doc = JSON.parse(Buffer.from(original).toString('utf8'));
    doc.targets.push({ id: 'cp_missing', kind: 'cover' });
    await vscode.workspace.fs.writeFile(plan, Buffer.from(JSON.stringify(doc)));
    // A file-system event can arrive late. Opening an item must also recheck the plan.
    await showDetails(point);
    await until('plan changed', () => entry.state === 'changed' && !originalDetails.getText().includes('sample | en'));
    await vscode.commands.executeCommand('kirimasim.reopenResults', node);
    assert.notEqual(entry.runId, before);
    assert.match(String(api.formal.getTreeItem(node).description), /plan mismatch/);
    const cp = await plannedPoint();
    const details = await showDetails(cp);
    await until('missing target', () => details.getText().includes('cover cp_missing'));
    await vscode.workspace.fs.writeFile(plan, Buffer.from('{'));
    await showDetails(cp);
    await until('broken plan changed', () => entry.state === 'changed');
    const previous = entry.runId;
    await vscode.commands.executeCommand('kirimasim.reopenResults', node);
    assert.equal(entry.runId, previous);
    assert.equal(entry.state, 'changed');
    await vscode.commands.executeCommand('kirimasim.closeResults', node);
    await vscode.workspace.fs.writeFile(plan, original);
  });

  await step('T09 a position with only a file number opens no file', async () => {
    const point = await until('a simulation point', async () => {
      const [simRun] = (await children(api.coverage)).filter((n) => n.type === 'run' && n.entry.opened?.kind === 'simulation');
      return simRun ? (await children(api.coverage, simRun)).find((n) => n.type === 'item') : undefined;
    });
    await vscode.commands.executeCommand('kirimasim.goToSource', point);
    await new Promise((r) => setTimeout(r, 300));
    const sources = vscode.workspace.textDocuments.filter((d) => d.uri.scheme === 'file' && /\.s?vh?$/.test(d.uri.path));
    assert.deepEqual(sources.map((d) => d.uri.path), []);
  });

  await step('P5 Problems lists unopened lint inputs across roots and removes only stale reports', async () => {
    const other = vscode.workspace.workspaceFolders![1];
    const b = (name: string) => vscode.Uri.joinPath(other.uri, name);
    const source = uri('rtl/shift.sv');
    const second = b('rtl/shift.sv');
    const setup = uri('rtl/selected.json');
    const original = readFileSync(setup.fsPath);
    const marks = (target: vscode.Uri) => vscode.languages.getDiagnostics(target).filter((d) => d.source === 'kirima-lint');
    const isOpen = (target: vscode.Uri) => vscode.workspace.textDocuments.some((d) => d.uri.toString() === target.toString());
    const language = vscode.languages.createDiagnosticCollection('test-unopened-language-diagnostic');
    try {
      assert.ok(!isOpen(source) && !isOpen(second));
      const report = await api.lint.open(uri('rtl/report.en.json'), setup);
      await api.lint.open(b('rtl/report.ja.json'), b('rtl/selected.json'));
      assert.equal(marks(source)[0]?.code, 'KL-RTL-001');
      assert.equal(marks(second)[0]?.code, 'KL-RTL-001');
      assert.ok(!isOpen(source) && !isOpen(second));
      const originalDiag = report?.rows[0].originals[0];
      assert.ok(originalDiag);
      const otherProblem = new vscode.Diagnostic(new vscode.Range(...originalDiag.span), originalDiag.message);
      otherProblem.code = originalDiag.id;
      otherProblem.source = originalDiag.origin;
      language.set(source, [otherProblem]);
      await until('the language diagnostic to replace the unopened lint diagnostic', () => !marks(source).length);
      assert.equal(marks(second).length, 1);
      language.delete(source);
      await until('the unopened lint diagnostic to return', () => marks(source).length === 1);
      assert.equal(isOpen(source), false);
      writeFileSync(setup.fsPath, Buffer.concat([original, Buffer.from(' ')]));
      await until('the changed selection to remove its unopened diagnostics', () => marks(source).length === 0);
      assert.equal(marks(second).length, 1);
      const editor = await vscode.window.showTextDocument(second, { preview: false });
      assert.equal(editor.document.getText(marks(second)[0].range), 'sample[7:0]');
      assert.ok(api.lint.provideHover(editor.document, marks(second)[0].range.start));
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
      assert.equal(marks(second).length, 1);
      await api.lint.open(b('tb/report.ja.json'), b('tb/selected.json'));
      assert.equal(marks(second).length, 0);
      assert.equal(marks(b('tb/check.sv')).length, 1);
    } finally {
      language.dispose();
      api.lint.clear();
      writeFileSync(setup.fsPath, original);
    }
    assert.equal(marks(b('tb/check.sv')).length, 0);
  });

  await step('P1 saved lint reports mark exactly the failing expression without changing source files', async () => {
    const other = vscode.workspace.workspaceFolders?.[1];
    assert.ok(other);
    const tb = uri('tb/check.sv');
    const second = vscode.Uri.joinPath(other.uri, 'tb/check.sv');
    const rhs = uri('rtl/shift.sv');
    const doc = await vscode.workspace.openTextDocument(tb);
    const editor = await vscode.window.showTextDocument(doc, { preview: false });
    const doc2 = await vscode.workspace.openTextDocument(second);
    const diagnosed = (file: vscode.Uri) => vscode.languages.getDiagnostics(file).filter((d) => d.source === 'kirima-lint');
    const saved = readFileSync(tb.fsPath);
    const slang = vscode.languages.createDiagnosticCollection('test-existing-language-diagnostic');
    try {
      const chosen = await api.lint.open(uri('tb/report.en.json'), uri('tb/selected.json'));
      assert.equal(chosen?.gate, 'fail');
      const [only] = diagnosed(tb);
      assert.equal(diagnosed(tb).length, 1);
      assert.equal(only.code, 'KL-TB-001');
      assert.equal(doc.getText(only.range), 'got != exp');
      assert.equal(only.range.start.line, 2);
      assert.equal(only.severity, vscode.DiagnosticSeverity.Warning);
      assert.equal(diagnosed(second).length, 0);
      assert.match(api.lint.labels(doc).get(2) ?? '', /An X result/);
      const hover = api.lint.provideHover(doc, only.range.start);
      assert.match(hover?.contents.map((m) => typeof m === 'string' ? m : m.value).join(' ') ?? '', /illustrative[^]*0000000x/);
      assert.equal(api.lint.provideHover(doc, only.range.end), undefined);
      await vscode.commands.executeCommand('kirimasim.toggleLintSummaries');
      assert.equal(api.lint.labels(doc).size, 0);
      assert.equal(diagnosed(tb).length, 1);
      await vscode.commands.executeCommand('kirimasim.toggleLintSummaries');
      assert.equal(doc.isDirty, false);
      assert.deepEqual(readFileSync(tb.fsPath), saved);

      await api.lint.open(vscode.Uri.joinPath(other.uri, 'tb/report.ja.json'), vscode.Uri.joinPath(other.uri, 'tb/selected.json'));
      assert.match(api.lint.labels(doc2).get(2) ?? '', /比較結果/);
      assert.ok(await editor.edit((edit) => edit.insert(new vscode.Position(0, 0), '// edit')));
      await until('only the edited root is cleared', () => !diagnosed(tb).length && diagnosed(second).length === 1);
      assert.equal(api.lint.provideHover(doc, only.range.start), undefined);
      await vscode.commands.executeCommand('workbench.action.files.revert');
      assert.ok(!doc.isDirty);
      const rtl = await vscode.workspace.openTextDocument(rhs);
      const report = await api.lint.open(uri('rtl/report.en.json'), uri('rtl/selected.json'));
      const [shift] = diagnosed(rhs);
      assert.equal(diagnosed(rhs).length, 1);
      assert.equal(shift.code, 'KL-RTL-001');
      assert.equal(rtl.getText(shift.range), 'sample[7:0]');
      assert.equal(shift.range.start.line, 3);
      const original = report?.rows[0].originals[0];
      assert.ok(original);
      const existing = new vscode.Diagnostic(new vscode.Range(...original.span), original.message);
      existing.source = original.origin;
      existing.code = original.id;
      slang.set(rhs, [existing]);
      await until('the original language diagnostic remains', () => diagnosed(rhs).length === 0);
      assert.ok(api.lint.provideHover(rtl, shift.range.start));
      assert.ok(vscode.languages.getDiagnostics(rhs).some((d) => d.source === original.origin));
      slang.delete(rhs);
      await until('the lint diagnostic returns', () => diagnosed(rhs).length === 1);
      const config = uri('rtl/selected.json');
      const raw = readFileSync(config.fsPath);
      try {
        writeFileSync(config.fsPath, Buffer.concat([raw, Buffer.from(' ')]));
        await until('a changed selection clears the affected report', () => diagnosed(rhs).length === 0);
        assert.equal(diagnosed(second).length, 1);
      } finally {
        writeFileSync(config.fsPath, raw);
      }
    } finally {
      slang.dispose();
      await vscode.commands.executeCommand('kirimasim.clearLintReports');
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    }
    assert.equal(diagnosed(second).length, 0);
  });

  await step('P5 notification actions select one live lint configuration and never a later replacement', async () => {
    const second = vscode.workspace.workspaceFolders![1];
    const directory = vscode.Uri.joinPath(second.uri, 'gate-other-config');
    const doc = JSON.parse(readFileSync(uri('tb/report.en.json').fsPath, 'utf8'));
    const selection = JSON.parse(readFileSync(uri('tb/selected.json').fsPath, 'utf8'));
    const { configuration, profile, tool } = doc;
    configuration.top = 'check_example';
    configuration.defines = ['TOKEN=do-not-display'];
    selection.configuration = configuration;
    doc.configSha256 = createHash('sha256').update(JSON.stringify({ configuration, profile, tool })).digest('hex');
    const data = JSON.stringify(doc);
    selection.reportSha256 = createHash('sha256').update(data).digest('hex');
    selection.exitCode = 1;
    mkdirSync(directory.fsPath);
    try {
      writeFileSync(vscode.Uri.joinPath(directory, 'report.json').fsPath, data);
      writeFileSync(vscode.Uri.joinPath(directory, 'selected.json').fsPath, JSON.stringify(selection));
      const first = await api.lint.open(uri('tb/report.en.json'), uri('tb/selected.json'));
      const gate = await api.lint.openGate(directory);
      assert.ok(first && gate);
      assert.notEqual(first.config, gate.config);
      assert.ok(gate.config.endsWith(doc.configSha256.slice(0, 12)));
      let calls = 0;
      await api.lint.show(async (items) => {
        calls++;
        assert.equal(items.length, 2);
        assert.ok(items.some((item) => item.description?.includes(first.config)));
        assert.ok(items.some((item) => item.description?.includes(gate.config)));
        assert.ok(items.every((item) => !item.description?.includes('do-not-display')));
        return undefined;
      });
      for (const selected of [first, gate]) {
        await api.lint.show(async (items) => {
          calls++;
          assert.deepEqual(items.map((item) => item.row), selected.rows);
          assert.equal(items[0].report.token, selected.token);
          return undefined;
        }, undefined, selected.token);
      }
      assert.equal(calls, 3);
      const next = await api.lint.openGate(directory);
      assert.equal(gate.config, next?.config);
      assert.notEqual(gate.token, next?.token);
      await api.lint.show(async () => assert.fail('an old notification must be inert'), undefined, gate.token);
      api.lint.clear();
      await api.lint.show(async () => assert.fail('a cleared report must stay closed'), undefined, first.token);
    } finally {
      api.lint.clear();
      rmSync(directory.fsPath, { recursive: true, force: true });
    }
  });

  await step('P3 keep unused and expired waivers visible on a gate with no findings', async () => {
    const directory = uri('gate-review');
    const doc = JSON.parse(readFileSync(uri('tb/report.en.json').fsPath, 'utf8'));
    const selected = JSON.parse(readFileSync(uri('tb/selected.json').fsPath, 'utf8'));
    const { fingerprint, ruleId } = doc.findings[0];
    const policy = JSON.stringify({ schema: 'kirima-lint.waivers/1',
      entries: [{ fingerprint, ruleId, reviewer: 'reviewer', reason: 'unused', expires: '2000-01-01' }] });
    const { configuration, profile, tool } = doc;
    const sha = (text: string) => createHash('sha256').update(text).digest('hex');
    configuration.policyFiles = { waivers: { path: 'gate-review/policy.json', sha256: sha(policy) } };
    const ordered = Object.fromEntries(Object.keys(configuration).sort().map((key) => [key, configuration[key]]));
    selected.configuration = configuration;
    doc.configSha256 = sha(JSON.stringify({ configuration: ordered, profile, tool }));
    Object.assign(doc, { findings: [], clean: true, exitCode: 0, gate: 'pass', counts: { project: 0, external: 0 } });
    const data = JSON.stringify(doc);
    Object.assign(selected, { reportSha256: sha(data), exitCode: 0 });
    mkdirSync(directory.fsPath);
    try {
      for (const [name, text] of [['report.json', data], ['selected.json', JSON.stringify(selected)], ['policy.json', policy]]) {
        writeFileSync(vscode.Uri.joinPath(directory, name).fsPath, text);
      }
      const result = await api.lint.openGate(directory);
      assert.equal(result?.gate, 'pass');
      assert.equal(result.rows.length, 0);
      assert.match(result.policy, /1.+1/);
      assert.equal(vscode.languages.getDiagnostics(uri('tb/check.sv')).filter((d) => d.source === 'kirima-lint').length, 0);
    } finally {
      api.lint.clear();
      rmSync(directory.fsPath, { recursive: true, force: true });
    }
  });

  await step('P5 open a lint gate directory, reject an older selection and a replaced report', async () => {
    const directory = uri('lint-run');
    const report = uri('lint-run/report.json');
    const selected = uri('lint-run/selected.json');
    const data = readFileSync(uri('tb/report.ja.json').fsPath);
    const selection = JSON.parse(readFileSync(uri('tb/selected.json').fsPath, 'utf8'));
    const marks = () => vscode.languages.getDiagnostics(uri('tb/check.sv')).filter((d) => d.source === 'kirima-lint');
    mkdirSync(directory.fsPath);
    try {
      writeFileSync(report.fsPath, data);
      writeFileSync(selected.fsPath, JSON.stringify(selection));
      await assert.rejects(api.lint.openGate(directory), (e: unknown) => e instanceof ServiceError && e.body.field === 'lintGate');
      assert.deepEqual(marks(), []);
      selection.reportSha256 = createHash('sha256').update(data).digest('hex');
      selection.exitCode = 1;
      writeFileSync(selected.fsPath, JSON.stringify(selection));
      await vscode.commands.executeCommand('kirimasim.openLintGate', directory);
      await until('a complete lint gate with a failing policy', () => marks().length === 1);
      assert.equal(marks()[0].code, 'KL-TB-001');
      appendFileSync(report.fsPath, ' ');
      await until('a replaced report to remove gate diagnostics', () => !marks().length);
      await assert.rejects(api.lint.openGate(directory), (e: unknown) => e instanceof ServiceError && e.body.field === 'reportSha256');
      assert.equal(marks().length, 0);
    } finally {
      api.lint.clear();
      rmSync(directory.fsPath, { recursive: true, force: true });
    }
  });

  await step('P1 a mixed lint receipt verifies only its own language and marks the two check.sv files separately', async () => {
    const project = vscode.Uri.joinPath(folder.uri, '..', 'lint-project');
    const file = (name: string) => vscode.Uri.joinPath(project, name);
    const index = vscode.workspace.workspaceFolders!.length;
    await changeFolders(index, 0, { uri: project });
    const marks = (doc: vscode.TextDocument) => vscode.languages.getDiagnostics(doc.uri)
      .filter((d) => d.source === 'kirima-lint').map((d) => doc.getText(d.range));
    try {
      const rtl = await vscode.workspace.openTextDocument(file('rtl/check.sv'));
      const tb = await vscode.workspace.openTextDocument(file('tb/check.sv'));
      for (const lang of ['en', 'ja']) {
        const result = await api.lint.open(file(lang + '/report.json'), file(lang + '/selected.json'));
        assert.equal(result?.gate, 'fail');
        assert.equal(result.rows.length, 3);
        assert.equal(new Set(result.rows.map((row) => row.status)).size, 3);
        const review = result.rows[2];
        assert.match(review.details, /Exercise the intentional X skip in demonstrate_skip/);
        assert.equal(review.span, undefined);
        await api.lint.show(async (items) => {
          assert.match(items[2].detail!, /fixture-only/);
          assert.match(items[2].detail!, /2099-12-31/);
          return undefined;
        });
        assert.deepEqual(marks(rtl), ['sample[7:0]']);
        assert.deepEqual(marks(tb), ['got != exp']);
        assert.equal(api.lint.provideCodeActions(tb, new vscode.Range(5, 20, 5, 30)).length, 1);
        assert.equal(api.lint.provideCodeActions(tb, new vscode.Range(9, 8, 9, 14)).length, 0);
      }
      await assert.rejects(api.lint.open(file('en/report.json'), file('ja/selected.json')),
        (e: unknown) => (e as { code?: string }).code === 'INTEGRITY_ERROR');
      assert.deepEqual(marks(rtl), []);
      assert.deepEqual(marks(tb), []);
    } finally {
      api.lint.clear();
      await changeFolders(index, 1);
    }
  });

  await step('P2 navigate verified macro arguments from the list, without marking the expansion', async () => {
    const source = uri('macro/check.sv');
    const report = uri('macro/report.ja.json');
    const ref = uri('macro/selected.json');
    const marks = () => vscode.languages.getDiagnostics(source).filter((d) => d.source === 'kirima-lint');
    const original = readFileSync(source.fsPath);
    try {
      const result = await api.lint.open(report, ref);
      assert.equal(result?.gate, 'pass');
      assert.equal(result.rows.length, 2);
      for (const [index, expected] of [[0, 36], [1, 41]]) {
        await api.lint.show(async (items) => {
          assert.notEqual(items[0].detail, items[1].detail);
          return items[index];
        }, async (links) => {
          assert.equal(links.length, 3);
          return links[1];
        });
        const editor = vscode.window.activeTextEditor!;
        assert.equal(editor.document.uri.toString(), source.toString());
        assert.equal(editor.document.getText(editor.selection), '%s');
        assert.equal(editor.selection.start.character, expected);
        assert.deepEqual(marks(), []);
        assert.deepEqual(api.lint.provideCodeActions(editor.document, editor.selection), []);
      }
      const previous = vscode.window.activeTextEditor!.selection;
      await api.lint.show(async (items) => items[0], async () => undefined);
      assert.ok(vscode.window.activeTextEditor!.selection.isEqual(previous));
      await api.lint.show(async (items) => items[0], async (items) => {
        api.lint.clear();
        return items[0];
      });
      assert.ok(vscode.window.activeTextEditor!.selection.isEqual(previous));
      assert.deepEqual(readFileSync(source.fsPath), original);
    } finally {
      api.lint.clear();
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    }
  });

  await step('P2 distinguish randomization operands, class member and caller with the same name', async () => {
    const source = uri('random/stimulus.sv');
    const doc = await vscode.workspace.openTextDocument(source);
    const editor = await vscode.window.showTextDocument(doc, { preview: false });
    try {
      for (const lang of ['en', 'ja']) {
        await api.lint.open(uri('random/report.' + lang + '.json'), uri('random/selected.json'));
        const marks = vscode.languages.getDiagnostics(source).filter((d) => d.source === 'kirima-lint');
        assert.deepEqual(marks.map((d) => doc.getText(d.range)), ['tr.randomize()', '==']);
        assert.equal(doc.getText(marks[0].relatedInformation![0].location.range), 'assert');
        const range = marks[1].range;
        for (const [index, line] of [[2, 2], [3, 7]]) {
          editor.selection = new vscode.Selection(range.start, range.end);
          await api.lint.related(editor, async (items) => items[index]);
          assert.equal(editor.selection.start.line, line);
          assert.equal(doc.getText(editor.selection), 'addr');
        }
      }
    } finally {
      api.lint.clear();
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    }
  });

  await step('P2 verify related lint locations before opening them, including changes while choosing', async () => {
    const source = uri('rtl/shift.sv');
    const declaration = uri('rtl/extra.svh');
    const report = uri('rtl/links.json');
    const reference = uri('rtl/links-selected.json');
    const doc = await vscode.workspace.openTextDocument(source);
    const editor = await vscode.window.showTextDocument(doc, { preview: false });
    const focus = () => { editor.selection = new vscode.Selection(3, 13, 3, 13); };
    const lint = () => vscode.languages.getDiagnostics(source).find((item) => item.source === 'kirima-lint');
    try {
      await api.lint.open(uri('rtl/report.en.json'), uri('rtl/selected.json'));
      const links = lint()?.relatedInformation;
      assert.deepEqual(links?.map((link) => link.message), ['unsigned part-select', 'signed source']);
      assert.equal(doc.getText(links![1].location.range), 'sample');
      focus();
      await api.lint.related(editor, async (items) => items.find((item) => item.label === 'signed source'));
      assert.equal(editor.selection.start.line, 0);
      assert.equal(doc.getText(editor.selection), 'sample');

      const data = 'logic sample;\n';
      const input = { path: 'rtl/extra.svh', sha256: createHash('sha256').update(data).digest('hex') };
      const saved = JSON.parse(readFileSync(uri('rtl/report.en.json').fsPath, 'utf8'));
      const selected = JSON.parse(readFileSync(uri('rtl/selected.json').fsPath, 'utf8'));
      for (const data of [saved, selected]) {
        data.inputs[0].includes = [{ name: 'extra.svh', path: input.path }];
        data.inputs.push(input);
      }
      saved.findings[0].relatedLocations = [
        { path: input.path, line: 1, column: 7, endLine: 1, endColumn: 13, message: 'test include' },
        { path: '../other.svh', line: 1, column: 7, endLine: 1, endColumn: 13, message: 'outside' },
      ];
      writeFileSync(declaration.fsPath, data);
      writeFileSync(report.fsPath, JSON.stringify(saved));
      writeFileSync(reference.fsPath, JSON.stringify(selected));
      await api.lint.open(report, reference);
      focus();
      assert.equal(lint()?.relatedInformation, undefined);
      await api.lint.related(editor, async (items) => {
        assert.ok(items[1].detail);
        return items[0];
      });
      const other = vscode.window.activeTextEditor!;
      assert.equal(other.document.uri.toString(), declaration.toString());
      assert.equal(other.document.getText(other.selection), 'sample');
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
      await vscode.window.showTextDocument(doc);
      focus();
      await api.lint.related(editor, async (items) => {
        writeFileSync(declaration.fsPath, 'logic edited;\n');
        return items[0];
      });
      assert.equal(vscode.window.activeTextEditor?.document.uri.toString(), source.toString());
      assert.equal(lint(), undefined);
    } finally {
      api.lint.clear();
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
      for (const file of [declaration, report, reference]) { rmSync(file.fsPath, { force: true }); }
    }
  });

  await step('P2 a new local header invalidates the previous include even with identical bytes', async () => {
    const source = uri('tb/check.sv');
    const report = uri('tb/search.json');
    const reference = uri('tb/search-selected.json');
    const earlier = uri('tb/shared.svh');
    const fallback = uri('shared.svh');
    const text = '// same header in both locations';
    const diagnosed = () => vscode.languages.getDiagnostics(source).some((item) => item.source === 'kirima-lint');
    try {
      const saved = JSON.parse(readFileSync(uri('tb/report.en.json').fsPath, 'utf8'));
      const selected = JSON.parse(readFileSync(uri('tb/selected.json').fsPath, 'utf8'));
      for (const data of [saved, selected]) {
        data.configuration.includeDirs = ['.'];
        data.inputs[0].includes = [{ name: 'shared.svh', path: 'shared.svh' }];
        data.inputs.push({ path: 'shared.svh', sha256: createHash('sha256').update(text).digest('hex') });
      }
      // The pinned fixture already sorts the keys of its nested objects.
      const { configuration, profile, tool } = selected;
      saved.configSha256 = createHash('sha256').update(JSON.stringify({ configuration, profile, tool })).digest('hex');
      writeFileSync(fallback.fsPath, text);
      writeFileSync(report.fsPath, JSON.stringify(saved));
      writeFileSync(reference.fsPath, JSON.stringify(selected));
      await vscode.workspace.openTextDocument(source);
      await api.lint.open(report, reference);
      assert.ok(diagnosed());
      writeFileSync(earlier.fsPath, text);
      await until('a new earlier header to invalidate the report', () => !diagnosed());
      await assert.rejects(api.lint.open(report, reference));
      unlinkSync(earlier.fsPath);
      await api.lint.open(report, reference);
      assert.ok(diagnosed());
    } finally {
      api.lint.clear();
      for (const file of [earlier, fallback, report, reference]) { rmSync(file.fsPath, { force: true }); }
    }
  });

  await step('P2 and P3 accept the selection opened from a lint finding in either direction', async () => {
    const visited: string[] = [];
    for (const [folder, file] of [['tb', 'check.sv'], ['rtl', 'shift.sv']]) {
      const source = uri(folder + '/' + file);
      const doc = await vscode.workspace.openTextDocument(source);
      try {
        await api.lint.open(uri(folder + '/report.en.json'), uri(folder + '/selected.json'));
        const [problem] = vscode.languages.getDiagnostics(source).filter((d) => d.source === 'kirima-lint');
        const range = problem.range;
        // Use the selection that Show Lint Findings passes to showTextDocument.
        const editor = await vscode.window.showTextDocument(doc, { selection: range });
        await until('the selected lint finding', () => editor.selection.isEqual(range));
        if (folder === 'tb') {
          const tooWide = new vscode.Range(range.start, range.end.translate(0, 1));
          assert.deepEqual(api.lint.provideCodeActions(doc, tooWide), []);
          assert.equal(api.lint.provideHover(doc, range.end), undefined);
        }
        const visit = async () => {
          if (folder === 'tb') {
            assert.equal(api.lint.provideCodeActions(doc, editor.selection).length, 1);
            await api.lint.preview(editor, async () => { visited.push(folder); return undefined; });
          } else {
            await api.lint.related(editor, async () => { visited.push(folder); return undefined; });
          }
        };
        await visit();
        editor.selection = new vscode.Selection(range.end, range.start);
        await visit();
      } finally {
        api.lint.clear();
        await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
      }
    }
    assert.deepEqual(visited, ['tb', 'tb', 'rtl', 'rtl']);
  });

  await step('P3 comparison previews use two read-only expressions and expire with the report', async () => {
    const source = uri('tb/check.sv');
    const before = readFileSync(source.fsPath);
    const doc = await vscode.workspace.openTextDocument(source);
    let editor = await vscode.window.showTextDocument(doc, { preview: false });
    const range = new vscode.Range(2, 8, 2, 18);
    const previews = () => vscode.workspace.textDocuments.filter((d) => d.uri.scheme === 'kirimasim-lint-preview');
    const focus = () => { editor.selection = new vscode.Selection(range.start, range.start); };
    try {
      await api.lint.open(uri('tb/report.en.json'), uri('tb/selected.json'));
      focus();
      const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>('vscode.executeCodeActionProvider', source, range, 'quickfix');
      const action = actions.find((a) => a.command?.command === 'kirimasim.previewLintComparison');
      assert.ok(action);
      assert.equal(action.edit, undefined);
      assert.deepEqual(api.lint.provideCodeActions(doc, new vscode.Range(2, 18, 2, 18)), []);
      await api.lint.preview(editor, async () => undefined);
      assert.equal(previews().length, 0);
      for (const [index, next] of ['$isunknown({got, exp}) || (got !== exp)', 'got !== exp'].entries()) {
        editor = await vscode.window.showTextDocument(doc, { preview: false });
        focus();
        await api.lint.preview(editor, async (items) => {
          assert.equal(items.length, 2);
          return items[index];
        });
        const pair = await until('the comparison diff for choice ' + index, () => {
          const opened = previews().filter((d) => [next, 'got != exp'].includes(d.getText()));
          return opened.length === 2 ? opened : undefined;
        });
        assert.deepEqual(pair.map((d) => d.getText()).sort(), ['got != exp', next].sort());
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(source.fsPath), before);
        api.lint.clear();
        await until('expired previews', () => pair.every((d) => d.isClosed || d.getText().includes('expired')));
        await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
        await api.lint.open(uri('tb/report.ja.json'), uri('tb/selected.json'));
      }
      editor = await vscode.window.showTextDocument(doc, { preview: false });
      focus();
      await api.lint.preview(editor, async (items) => {
        api.lint.clear();
        return items[0];
      });
      assert.ok(previews().every((d) => d.getText().includes('expired')));
      assert.equal(doc.isDirty, false);
    } finally {
      api.lint.clear();
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    }
  });

  await step('IO-02 an unknown working directory: the run shows at once; a chosen one reads the coverage', async () => {
    const moved = uri('moved/idle-result.json');
    await vscode.workspace.fs.copy(uri('docs/example/runs/example/idle-result.json'), moved);
    const without = await api.open(moved);
    assert.ok(without?.opened);
    assert.ok(without.opened.warnings.some((w) => w.code === 'BASE_UNKNOWN'));
    assert.equal(without.opened.total, 0);
    const withBase = await api.open(moved, 'docs/example');
    assert.equal(withBase?.opened?.total, 2);
    for (const entry of [without, withBase]) {
      await vscode.commands.executeCommand('kirimasim.closeResults', { type: 'run', view: 'kirimasim.runs', entry } as Node);
    }
  });

  await step('T08 a broken input is quarantined and the others stay', async () => {
    const bad = uri('docs/example/broken.json');
    await vscode.workspace.fs.writeFile(bad, Buffer.from('{"schema":"kirimasim-formal/1",'));
    const before = api.registry.open().length;
    await api.open(bad);
    const q = api.registry.all().find((e) => e.state === 'quarantined');
    assert.equal(q?.error?.code, 'INVALID_INPUT');
    assert.equal(api.registry.open().length, before);
  });

  await step('T32 an input changed after opening invalidates its run', async () => {
    const entry = api.registry.all().find((e) => e.opened?.kind === 'formal');
    assert.ok(entry);
    const file = uri('docs/example/report.json');
    const text = Buffer.from(await vscode.workspace.fs.readFile(file)).toString('utf8');
    await vscode.workspace.fs.writeFile(file, Buffer.from(text.replace('"en": 1, "hi": 0, "lo": 0', '"en": 0, "hi": 0, "lo": 0')));
    await until('changed state', () => entry.state === 'changed');
    const [run] = await children(api.formal);
    const [, covers] = await children(api.formal, run);
    const [cp10] = await children(api.formal, covers);
    await vscode.commands.executeCommand('kirimasim.showDetails', cp10);
    const doc = await until('details', () => vscode.window.activeTextEditor?.document.uri.scheme === 'kirimasim-detail'
      ? vscode.window.activeTextEditor.document : undefined);
    await until('withheld evidence', () => /CHANGED/.test(doc.getText()) && !/sample \| en/.test(doc.getText()));
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    await until('reopened', () => entry.state === 'open');
  });

  await step('RUN-05 unsaved edits withhold the evidence, and a revert shows it again', async () => {
    const keys = api.registry.open().map((entry) => ({ runKey: entry.key, itemId: 'p1' }));
    await api.compareKeys(keys);
    assert.ok(api.comparison.comparison);
    const doc = await showDetails(await formalItem('cp_10'));
    await until('the trace', () => /sample \| en/.test(doc.getText()));
    const report = await vscode.workspace.openTextDocument(uri('docs/example/report.json'));
    await vscode.window.showTextDocument(report, { viewColumn: vscode.ViewColumn.Beside, preview: false });
    const edit = new vscode.WorkspaceEdit();
    edit.insert(report.uri, new vscode.Position(0, 0), ' ');
    assert.ok(await vscode.workspace.applyEdit(edit));
    assert.ok(report.isDirty);
    await until('withheld for unsaved edits', () => /UNSAVED EDITS/.test(doc.getText()) && !/sample \| en/.test(doc.getText()));
    assert.equal(api.comparison.comparison, undefined);
    await assert.rejects(api.compareKeys(keys), { code: 'STALE_REFERENCE' });
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await until('reverted', () => (!report.isDirty ? true : undefined));
    await until('the trace again', () => /sample \| en/.test(doc.getText()) && !/UNSAVED/.test(doc.getText()));
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await api.compareKeys(keys);
    assert.ok(api.comparison.comparison);
    await vscode.commands.executeCommand('kirimasim.clearComparison');
  });

  await step('RUN-05 a file event without a change keeps the result, its evidence and the comparison', async () => {
    const entry = api.registry.all().find((e) => e.opened?.kind === 'formal' && e.rootKey === folder.uri.toString());
    assert.ok(entry);
    await api.compareKeys(api.registry.open().map((e) => ({ runKey: e.key, itemId: 'p1' })));
    const doc = await showDetails(await formalItem('cp_10'));
    const trace = () => /sample \| en/.test(doc.getText());
    await until('the trace', trace);
    const file = uri('docs/example/report.json');
    const original = await vscode.workspace.fs.readFile(file);
    const { runId } = entry;
    let withheld = false;
    const listener = vscode.workspace.onDidChangeTextDocument((e) => { withheld ||= e.document === doc && !trace(); });
    try {
      await rewriteSame(entry, file);
      // Another file with the same bytes takes the name.
      const before = api.reports.unchanged.get(entry) ?? 0;
      writeFileSync(uri('same.json').fsPath, original);
      renameSync(uri('same.json').fsPath, file.fsPath);
      await until('the check of the replacement', () => (api.reports.unchanged.get(entry) ?? 0) > before || entry.state !== 'open');
      assert.deepEqual([entry.state, entry.runId, entry.note, withheld, trace()], ['open', runId, undefined, false, true]);
      assert.ok(api.comparison.comparison);
      await vscode.workspace.fs.writeFile(file, Buffer.concat([original, Buffer.from('\n')]));
      await until('one more byte', () => entry.state === 'changed' && !trace());
      assert.match(entry.note ?? '', /^docs\/example\/report\.json no longer matches/);
      assert.equal(api.comparison.comparison, undefined);
    } finally {
      listener.dispose();
      await vscode.workspace.fs.writeFile(file, original);
    }
    await vscode.commands.executeCommand('kirimasim.reopenResults', { type: 'run', view: 'kirimasim.runs', entry } as Node);
    assert.equal(entry.state, 'open');
  });

  await step('a details tab of an earlier connection never shows another item', async () => {
    const previousItem = await formalItem('cp_10');
    const doc = await showDetails(previousItem);
    await until('the trace', () => /sample \| en/.test(doc.getText()));
    const entry = api.registry.all().find((e) => e.opened?.kind === 'formal' && e.rootKey === folder.uri.toString());
    assert.ok(entry);
    const before = entry.connection;
    api.services.release(entry.rootKey);
    await until('disconnected', () => (entry.state === 'disconnected' ? true : undefined));
    await until('the tab says so', () => /connection to the reader service was lost/.test(doc.getText()));
    await vscode.commands.executeCommand('kirimasim.reopenResults', { type: 'run', view: 'kirimasim.runs', entry } as Node);
    await until('reopened on a new connection', () => (entry.state === 'open' && entry.connection !== before ? true : undefined));
    assert.equal(entry.runId, 'r1', 'the new connection numbers its runs from r1 again');
    await until('the old tab is not reused', () => /closed or opened again/.test(doc.getText()));
    await vscode.commands.executeCommand('kirimasim.showDetails', previousItem);
    assert.equal(vscode.window.activeTextEditor?.document.uri.toString(), doc.uri.toString());
    // Other runs of that root lost their connection too; open them again for the later steps.
    for (const other of api.registry.all().filter((e) => e.state === 'disconnected')) {
      await vscode.commands.executeCommand('kirimasim.reopenResults', { type: 'run', view: 'kirimasim.runs', entry: other } as Node);
    }
    assert.ok(api.registry.all().every((e) => e.state === 'open' || e.state === 'quarantined'));
  });

  await step('a watched name with glob characters still invalidates its run', async () => {
    const odd = uri('docs/example/run[1]/report.json');
    await vscode.workspace.fs.copy(uri('docs/example/report.json'), odd);
    const entry = await api.open(odd);
    assert.equal(entry?.state, 'open');
    const text = Buffer.from(await vscode.workspace.fs.readFile(odd)).toString('utf8');
    await vscode.workspace.fs.writeFile(odd, Buffer.from(text + '\n'));
    await until('changed state', () => (entry.state === 'changed' ? true : undefined));
    await vscode.commands.executeCommand('kirimasim.closeResults', { type: 'run', view: 'kirimasim.runs', entry } as Node);
  });

  await step('ENV-06 a file outside the workspace folder is refused', async () => {
    const before = api.registry.all().length;
    await api.open(vscode.Uri.file('/etc/hosts'));
    assert.equal(api.registry.all().length, before);
  });

  await step('T21 two roots with the same files each read their own', async () => {
    const other = vscode.workspace.workspaceFolders?.[1];
    assert.ok(other);
    const target = uri('same-inode.sv');
    const external = vscode.Uri.joinPath(other.uri, 'sibling.sv');
    await vscode.workspace.fs.writeFile(target, Buffer.from('module demo; endmodule\n'));
    linkSync(target.fsPath, external.fsPath);
    assert.equal(matchEditor(external, folder)(target), undefined);
    assert.equal(matchEditor(target, folder)(external), undefined);
    assert.equal(matchEditor(target, folder)(target.with({ authority: 'another-host' })), undefined);
    const entry = await api.open(vscode.Uri.joinPath(other.uri, 'docs/example/report.json'));
    assert.ok(entry?.opened);
    assert.equal(entry.rootKey, other.uri.toString());
    const mine = api.services.current(folder.uri.toString());
    const theirs = api.services.current(other.uri.toString());
    assert.ok(mine && theirs && mine !== theirs && mine.connection !== theirs.connection);
    assert.equal(entry.connection, theirs.connection);
    assert.equal((await children(api.formal)).length, 2);
    const both = api.registry.open(undefined, 'formal').map((e) => ({ runKey: e.key, itemId: 'p1' }));
    await assert.rejects(api.compareKeys(both), { code: 'INVALID_INPUT' });
  });

  await step('ENV-02 the file limit of one root leaves the other root connected', async () => {
    const other = vscode.workspace.workspaceFolders?.[1];
    assert.ok(other);
    const mine = api.services.current(folder.uri.toString());
    assert.ok(mine && api.services.current(other.uri.toString()));
    const config = vscode.workspace.getConfiguration('kirimasim', other.uri);
    // VS Code refuses this target for a setting with the default scope, window.
    const limit = (value?: number) => config.update('maxFileMegabytes', value, vscode.ConfigurationTarget.WorkspaceFolder);
    try {
      await limit(1);
      await until('the other reader closed', () => (api.services.current(other.uri.toString()) ? undefined : true));
      assert.equal((await api.services.get(other)).maxFileBytes, 1024 * 1024);
      assert.equal(api.services.current(folder.uri.toString()), mine);
      assert.equal(mine.maxFileBytes, 64 * 1024 * 1024);
    } finally {
      await limit(undefined);
    }
  });

  await step('T35 removing a root while reading releases only that root', async () => {
    const other = vscode.workspace.workspaceFolders?.[1];
    assert.ok(other);
    const key = other.uri.toString();
    const reading = api.open(vscode.Uri.joinPath(other.uri, 'docs/example/scan'));
    await changeFolders(1, 1);
    await reading;
    await until('its runs released', () => (api.registry.all().every((e) => e.rootKey !== key) ? true : undefined));
    assert.equal(api.services.current(key), undefined);
    const mine = api.registry.all().filter((e) => e.rootKey === folder.uri.toString() && e.state !== 'quarantined');
    assert.deepEqual(mine.map((e) => `${e.opened?.kind} ${e.state}`).sort(), ['formal open', 'simulation open', 'unr open']);
    assert.ok(api.services.current(folder.uri.toString()));
  });

  await step('T35 a virtual root is never read', async () => {
    const scheme = 'kirimasim-virtual';
    const provider = new MemoryFiles();
    const registration = vscode.workspace.registerFileSystemProvider(scheme, provider, { isReadonly: true });
    try {
      const root = vscode.Uri.parse(`${scheme}:/v`);
      await changeFolders(1, 0, { uri: root, name: 'virtual' });
      assert.ok(vscode.workspace.getWorkspaceFolder(vscode.Uri.joinPath(root, 'report.json')));
      const before = api.registry.all().length;
      assert.equal(await api.open(vscode.Uri.joinPath(root, 'report.json')), undefined);
      assert.equal(api.registry.all().length, before);
      assert.equal(api.services.current(root.toString()), undefined);
      await changeFolders(1, 1);
    } finally {
      registration.dispose();
    }
  });

  await step('T15 and T32 saving a hard link to the rows invalidates only the affected run', async () => {
    const input = uri('saved/results.jsonl');
    const entry = await api.open(input);
    assert.ok(entry?.opened);
    const run = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    const previous = entry.runId;
    const alternate = uri('alternate.jsonl');
    const copy = await editDocument(uri('copy.jsonl'));
    assert.ok(await copy.save());
    assert.equal(entry.state, 'open');
    const linked = await editDocument(alternate);
    assert.equal(matchEditor(alternate, folder)(input), 'hardLink');
    assert.equal(entry.state, 'open');
    assert.ok(await linked.save());
    if (matchEditor(alternate, folder)(input) === 'hardLink') {
      assert.equal(Buffer.from(await vscode.workspace.fs.readFile(input)).toString(), linked.getText());
      await until('saved through the other name', () => entry.state === 'changed');
    } else {
      // An atomic save may replace just the alternate path.
      assert.equal(entry.state, 'open');
      const direct = await editDocument(input);
      assert.ok(await direct.save());
      await until('saved directly', () => entry.state === 'changed');
    }
    assert.equal(entry.runId, previous);
    assert.match(String(api.runs.getTreeItem(run).description), /\bchanged\b/);
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    assert.notEqual(entry.runId, previous);
    assert.equal(entry.state, 'open');
    assert.doesNotMatch(String(api.runs.getTreeItem(run).description), /\bchanged\b/);
    assert.equal(entry.opened?.total, 5);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T15 and T36 a regression cannot borrow attempts from a different run', async () => {
    const example = uri('docs/example/regression');
    const directory = uri('paired');
    const file = uri('paired/results.jsonl');
    const original = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(example, 'results.jsonl'));
    await vscode.workspace.fs.copy(example, directory);
    await vscode.workspace.fs.copy(example, uri('unrelated'));
    const foreign = uri('unrelated/results.jsonl');
    const other = Buffer.from(original).toString().replaceAll('"seed":23', '"seed":1234');
    await vscode.workspace.fs.writeFile(foreign, Buffer.from(other));
    await vscode.workspace.fs.delete(file);
    symlinkSync(foreign.fsPath, file.fsPath);
    assert.equal(await api.open(file), undefined);
    const entry = api.registry.all().at(-1);
    assert.ok(entry && entry.state === 'quarantined');
    assert.equal(entry.error?.code, 'REFUSED');
    assert.equal(entry.error?.path, 'paired/results.jsonl');
    assert.deepEqual(await children(api.regression), []);
    const run = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    unlinkSync(file.fsPath);
    writeFileSync(file.fsPath, original);
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    assert.equal(entry.state, 'open');
    const [restored] = await children(api.regression);
    const [, tests] = await children(api.regression, restored);
    const attempt = await until('original test attempts', async () => (await children(api.regression, tests))[1]);
    assert.equal(api.regression.getTreeItem(attempt).label, 'counter / wrap · seed 23 · attempt 1');
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T36 count replay selections separately from builds, retries and rejected rows', async () => {
    const folder = uri('replay');
    await vscode.workspace.fs.copy(uri('docs/example/regression'), folder);
    const meta = vscode.Uri.joinPath(folder, 'regression.json');
    const plan = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(meta)).toString());
    plan.replay = { source: 'previous', plan_digest: plan.plan.digest, attempts: [
      { item: 'counter', test: 'wrap', seed: 23 }, { item: 'counter', test: 'stall', seed: null },
      { item: 'counter', test: 'wrap', seed: 42 },
    ] };
    await vscode.workspace.fs.writeFile(meta, Buffer.from(JSON.stringify(plan)));
    const entry = await api.open(folder);
    assert.ok(entry?.opened);
    const [run] = await children(api.regression);
    const summary = api.runs.getChildren(run);
    assert.equal(entry.opened.total, 4);
    assert.ok(summary.some((n) => n.type === 'field' && n.label === 'Replay selections with results' && n.value === '2 of 3'));
    assert.ok(summary.some((n) => n.type === 'message' && n.label.includes('REPLAY_MISMATCH: Line 2')));
    const item = api.regression.getTreeItem(run);
    assert.match(String(item.description), /Finished · Missing replay results · Partially loaded/);
    assert.equal((item.iconPath as vscode.ThemeIcon).id, 'warning');
    const [, tests] = await children(api.regression, run);
    const rows = await children(api.regression, tests);
    assert.deepEqual(rows.map((n) => api.regression.getTreeItem(n).description),
      ['known failure', 'pass · diagnostic rerun', 'skipped']);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T15 and T36 hard-linked attempt logs cannot substitute for one another', async () => {
    const folder = uri('linked-attempts');
    const first = vscode.Uri.joinPath(folder, 'tests/wrap-23/output.log');
    const entry = await api.open(folder);
    assert.ok(entry?.opened);
    const [run] = await children(api.regression);
    const [, tests] = await children(api.regression, run);
    const rows = await until('linked attempts', async () => {
      const attempts = await children(api.regression, tests);
      return attempts.length === 4 ? attempts : undefined;
    });
    const preview = async (index: number) => {
      const node = rows[index];
      assert.ok(node.type === 'item');
      const previous = vscode.window.activeTextEditor?.document;
      return until('fresh preview for ' + node.item.itemId, async () => {
        assert.equal(entry.state, 'open', entry.note);
        await vscode.commands.executeCommand('kirimasim.openRegressionLog', node);
        const doc = vscode.window.activeTextEditor?.document;
        // A late file event can expire the request before VS Code switches tabs.
        if (!doc || doc === previous || doc.getText().includes('Attempt log preview expired')) {
          return undefined;
        }
        assert.equal(doc.uri.scheme, 'kirimasim-detail');
        assert.equal(new URLSearchParams(doc.uri.query).get('item'), node.item.itemId);
        return doc.getText();
      });
    };
    for (const index of [1, 2]) {
      const text = await preview(index);
      assert.match(text, /Another attempt shares this output.log/);
      assert.doesNotMatch(text, /rerun only/);
    }
    assert.equal(api.regression.getTreeItem(rows[1]).description, 'known failure');
    assert.equal(api.regression.getTreeItem(rows[2]).description, 'pass · diagnostic rerun');
    unlinkSync(first.fsPath);
    writeFileSync(first.fsPath, 'restored failure');
    assert.match(await preview(1), /restored failure/);
    assert.match(await preview(2), /rerun only/);
    assert.equal(entry.state, 'open');
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T15 and T36 flag a diagnostic pass without the original result', async () => {
    const folder = uri('diagnostic');
    await vscode.workspace.fs.copy(uri('docs/example/regression'), folder);
    const file = vscode.Uri.joinPath(folder, 'results.jsonl');
    const original = await vscode.workspace.fs.readFile(file);
    const rows = Buffer.from(original).toString().trimEnd().split('\n');
    const entry = await api.open(folder);
    assert.ok(entry?.opened);
    const [run] = await children(api.regression);
    const reopen = async (count: number) => {
      await vscode.commands.executeCommand('kirimasim.reopenResults', run);
      const [, group] = await children(api.regression, run);
      return until('diagnostic attempts', async () => {
        const list = await children(api.regression, group);
        return list.length === count ? list : undefined;
      });
    };
    const reload = async (data: Uint8Array, count: number) => {
      await vscode.workspace.fs.writeFile(file, data);
      await until('changed diagnostic selection', () => entry.state === 'changed');
      return reopen(count);
    };
    const [pass, retry] = await reload(Buffer.from([rows[1], rows[3], ''].join('\n')), 2);
    assert.deepEqual(entry.opened.counts, { pass: 2 });
    assert.equal(entry.opened.partial, false);
    const root = api.regression.getTreeItem(run);
    assert.match(root.accessibilityInformation?.label ?? '', /Finished · Diagnostic reruns without original results \(1\)/);
    assert.equal((root.iconPath as vscode.ThemeIcon).id, 'warning');
    assert.equal(api.regression.getTreeItem(pass).description, 'pass');
    const item = api.regression.getTreeItem(retry);
    assert.equal((item.iconPath as vscode.ThemeIcon).id, 'warning');
    assert.match(item.accessibilityInformation?.label ?? '', /pass · diagnostic rerun · Original result not loaded/);
    assert.match((await showDetails(retry)).getText(), /Original result not loaded/);
    let attempt = retry;
    const text = await until('the diagnostic log', async () => {
      if (entry.state === 'changed') {
        // A second notification for the write above can arrive late and expire the preview.
        [, attempt] = await reopen(2);
      }
      await vscode.commands.executeCommand('kirimasim.openRegressionLog', attempt);
      const doc = vscode.window.activeTextEditor?.document;
      const log = new URLSearchParams(doc?.uri.query).get('log') === '1' ? doc?.getText() : undefined;
      return log?.includes('rerun only') ? log : undefined;
    });
    assert.match(text, /This log belongs to a diagnostic rerun/);
    assert.match(text, /rerun only/);
    const restored = await reload(original, 4);
    assert.equal(api.regression.getTreeItem(restored[2]).description, 'pass · diagnostic rerun');
    assert.doesNotMatch(String(api.regression.getTreeItem(run).description), /without original results/);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T15 and T36 a malformed row can conflict with an attempt or its log', async () => {
    const file = uri('docs/example/regression/results.jsonl');
    const original = await vscode.workspace.fs.readFile(file);
    const records = Buffer.from(original).toString().trimEnd().split('\n').map((line) => JSON.parse(line));
    const entry = await api.open(file);
    assert.ok(entry?.opened);
    const [run] = await children(api.regression);
    const replace = async (data: Uint8Array) => {
      await vscode.workspace.fs.writeFile(file, data);
      await until('updated regression file', () => entry.state === 'changed');
      await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    };
    const messages = () => api.runs.getChildren(run).flatMap((n) => n.type === 'message' ? [n.label] : []);
    const icon = () => (api.runs.getTreeItem(run).iconPath as vscode.ThemeIcon).id;
    const tests = async (count: number) => {
      const [, group] = await children(api.regression, run);
      return until('current attempts', async () => {
        const items = await children(api.regression, group);
        return items.length === count ? items : undefined;
      });
    };
    records.push({ ...records[1], class: 'fail', first_error: null }, { ...records[2], seed: 77, wave: 1 });
    await replace(Buffer.from(records.map((row) => JSON.stringify(row)).join('\n') + '\n'));
    assert.equal(entry.opened.total, 4);
    assert.deepEqual(entry.opened.counts, { pass: 2, 'known failure': 1, skipped: 1 });
    assert.match(String(api.runs.getTreeItem(run).description), /Finished · Partially loaded · 3 rejected lines/);
    assert.equal(icon(), 'warning');
    assert.match(messages().join('\n'), /Lines 2 and 6 of results.jsonl/);
    assert.match(messages().join('\n'), /Invalid first_error on line 6/);
    assert.match(messages().join('\n'), /Invalid wave on line 7/);
    const [failure, retry] = await tests(3);
    const item = api.regression.getTreeItem(failure);
    assert.equal(item.label, 'counter / wrap · seed 23 · attempt 1');
    assert.equal(item.contextValue, 'item.regression');
    assert.equal(api.regression.getTreeItem(retry).contextValue, 'item.regressionLog.waveform');
    await vscode.commands.executeCommand('kirimasim.openRegressionLog', retry);
    assert.match(vscode.window.activeTextEditor?.document.getText() ?? '', /rerun only/);
    await replace(original);
    assert.deepEqual(messages(), []);
    assert.notEqual(icon(), 'warning');
    const restored = await tests(4);
    assert.equal(api.regression.getTreeItem(restored[0]).label, 'counter / wrap · seed 17 · attempt 1');
    assert.equal(api.regression.getTreeItem(restored[1]).contextValue, 'item.regressionLog.waveform');
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('IO-06 measurements and formal checks of an attempt stand in its details', async () => {
    const entry = await api.open(uri('docs/example/regression-evidence'));
    assert.equal(entry?.opened?.partial, false);
    const [run] = await children(api.regression);
    const [, tests] = await children(api.regression, run);
    const rows = await until('attempts with evidence', async () => {
      const found = await children(api.regression, tests);
      return found.length === 3 ? found : undefined;
    });
    assert.deepEqual(rows.map((row) => api.regression.getTreeItem(row).contextValue),
      ['item.regressionLog', 'item.regressionLog', 'item.regressionLog.waveform']);
    const measured = (await showDetails(rows[1])).getText();
    assert.match(measured, /^! fail +\| latency +\| +131 \| cycles +\| max 100$/m);
    assert.match(measured, /^ {2}pass +\| throughput /m);
    assert.match(measured, /^simulator = kirimasim 0\.7\.1$/m);
    const formal = (await showDetails(rows[2])).getText();
    assert.match(formal, /^ {2}pass +\| grant\/onehot .*\| bounded +\| +24 \|/m);
    assert.match(formal, /^! fail +\| grant\/fair /m);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await viewerStep('IO-06 the trace of a formal check opens as unverified evidence of its attempt', async () => {
    await api.open(uri('docs/example/regression-evidence'));
    const [run] = await children(api.regression);
    const [, tests] = await children(api.regression, run);
    const attempt = await until('the formal attempt', async () => (await children(api.regression, tests))[2]);
    const previews: string[] = [];
    let ended = true;
    let opening = Promise.resolve();
    // Two checks left a trace, so the list asks which one. It closes without an answer if something else takes the focus.
    await until('the chosen trace', async () => {
      if (previews.length) {
        return true;
      }
      if (ended) {
        ended = false;
        opening = openWaveform(api.services, api.registry, attempt, async (_, preview, origin) => {
          previews.push(preview.path + ':' + origin);
          return false;
        }).finally(() => { ended = true; });
      }
      await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
      return undefined;
    }, 60_000);
    await opening;
    assert.deepEqual(previews, ['docs/example/regression-evidence/runs/formal_arbiter/1/attempt-1/out/traces/both.vcd:attempt']);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('IO-02, IO-06 select an error place in Runs and in an attempt with a diagnostic rerun', async () => {
    const base = 'docs/example/attempt/nightly';
    const file = uri(base + '/runs/t_fifo/2/attempt-1/out/result.json');
    const saved = readFileSync(file.fsPath);
    const rows = [37, 19, 5, 2, 1].map((count, index) => ({
      kind: 'error', file: 'tb/fifo_tb.sv', line: 16 + index, column: 3, scope: 'top.check' + index, count,
      message: 'checker ' + index + ' ' + '判定'.repeat(34000) + ' end',
      time: { steps: String((index + 1) * 1000), precision: '1ps', text: (index + 1) + ' ns' },
    }));
    const active = () => vscode.window.activeTextEditor;
    try {
      writeFileSync(file.fsPath, JSON.stringify({ ...JSON.parse(saved.toString()), first_error: rows[0], error_places: rows }));
      const result = await api.open(file);
      const run = api.runs.getChildren().find((node) => node.type === 'run' && node.entry === result);
      assert.ok(run);
      const selected = api.runs.getChildren(run).filter((node) => node.type === 'place');
      assert.equal(selected.length, 5);
      assert.match(String(api.runs.getTreeItem(selected[3]).label), /2 reports.*4 ns.*fifo_tb.sv:19:3.*top.check3/);
      await vscode.commands.executeCommand('kirimasim.showDetails', selected[3]);
      assert.match(active()?.document.getText() ?? '', /checker 3 判定.* end/);
      await vscode.commands.executeCommand('kirimasim.closeResults', run);

      const regression = await api.open(uri(base));
      const group = (await children(api.regression)).find((node) => node.type === 'run' && node.entry === regression);
      assert.ok(group);
      const attempts = await until('attempts with error places', async () => {
        const found = await children(api.regression, (await children(api.regression, group)).at(-1));
        return found.length === 3 ? found : undefined;
      });
      const found = await children(api.regression, attempts[1]);
      assert.ok(found.some((node) => node.type === 'field' && node.value.includes('UVM_ERROR')));
      const place = found.filter((node) => node.type === 'place')[3];
      assert.equal(api.regression.getTreeItem(place).contextValue, 'place.source.waveform');
      await vscode.commands.executeCommand('kirimasim.showDetails', place);
      assert.match(active()?.document.getText() ?? '', /checker 3 判定.* end/);
      await vscode.commands.executeCommand('kirimasim.goToSource', place);
      assert.match(active()?.document.uri.path ?? '', /provenance unverified/);
      assert.equal(active()?.selection.start.line, 18);
      assert.equal(active()?.selection.start.character, 2);
      if (!vscode.env.remoteName && process.platform !== 'win32') {
        const cursors: unknown[] = [];
        await openWaveform(api.services, api.registry, place, async (_, preview, origin, focus) => {
          cursors.push([preview.path, origin, focus]);
          return false;
        });
        assert.deepEqual(cursors, [[base + '/runs/t_fifo/2/attempt-2/out/waves.vcd', 'attempt',
          { time: '4 ns', tick: '4000', by: 'place', attempt: '1' }]]);
      }
      await vscode.commands.executeCommand('kirimasim.closeResults', group);
    } finally {
      writeFileSync(file.fsPath, saved);
    }
  });

  await step('IO-06 the log, the result and the line of a first error open from their attempt', async () => {
    const base = 'docs/example/attempt';
    const editor = () => vscode.window.activeTextEditor;
    const active = () => editor()?.document.getText() ?? '';
    const regression = await api.open(uri(`${base}/nightly`));
    const run = (await children(api.regression)).find((node) => node.type === 'run' && node.entry === regression);
    assert.ok(run);
    const rows = await until('three attempts', async () => {
      const found = await children(api.regression, (await children(api.regression, run)).at(-1));
      return found.length === 3 ? found : undefined;
    });
    assert.deepEqual(rows.map((row) => api.regression.getTreeItem(row).contextValue),
      ['item.regressionLog', 'item.regressionLog.source.waveform', 'item.regressionLog.source.waveform']);
    const failed = rows[1];

    // One action shows what the runner said and what the simulator said.
    await vscode.commands.executeCommand('kirimasim.openRegressionLog', failed);
    await until('both logs', () => /1 UVM_ERROR message\(s\)[^]*out\/run\.log\n=+[^]*^UVM_ERROR tb\/fifo_tb\.sv\(19\) @ 405000/m.test(active()));
    assert.match(active(), /Log provenance unverified/);
    const log = editor()?.document as vscode.TextDocument;

    // Another opens the line that the message names, from the current file.
    await vscode.commands.executeCommand('kirimasim.goToSource', failed);
    await until('the source', () => /fifo_tb \(provenance unverified\)\.sv$/.test(editor()?.document.uri.path ?? ''));
    assert.equal(active(), readFileSync(uri(`${base}/tb/fifo_tb.sv`).fsPath, 'utf8'));
    assert.equal(editor()?.selection.start.line, 18);
    assert.equal(editor()?.document.uri.scheme, 'kirimasim-detail');

    // The simulator ended normally, so its result must say that the regression judged the run as failed.
    await vscode.commands.executeCommand('kirimasim.openAttemptResult', failed);
    const result = await until('the result', () => api.registry.all().find((entry) => entry.path.endsWith('attempt-1/out/result.json')));
    const shown = (await children(api.runs)).find((node) => node.type === 'run' && node.entry === result) as Node;
    const item = api.runs.getTreeItem(shown);
    assert.match(String(item.description), /judged fail in the regression/);
    assert.equal((item.iconPath as vscode.ThemeIcon).id, 'warning');
    const fields = (await children(api.runs, shown)).map((node) => api.runs.getTreeItem(node)).map((field) => `${String(field.label)}: ${String(field.description)}`);
    assert.ok(fields.some((field) => /^Regression attempt: FIFO-01 \/ t_fifo · seed 2 · attempt 1 · fail \(exit code 1\)$/.test(field)), fields.join('\n'));
    assert.ok(fields.some((field) => /^Origin of the attempt: results\.jsonl:2 in docs\/example\/attempt\/nightly · The regression records no hash/.test(field)));
    await vscode.commands.executeCommand('kirimasim.reopenResults', shown);
    assert.match(String(api.runs.getTreeItem(shown).description), /judged fail in the regression/);
    await vscode.commands.executeCommand('kirimasim.closeResults', shown);

    // The verdict also stays with a result that could not be read at first.
    const broken = uri(`${base}/nightly/runs/t_fifo/2/attempt-1/out/result.json`);
    const bytes = await vscode.workspace.fs.readFile(broken);
    try {
      await vscode.workspace.fs.writeFile(broken, Buffer.from('{'));
      await vscode.commands.executeCommand('kirimasim.openAttemptResult', failed);
      const rejected = await until('the rejected result', () => api.registry.all()
        .find((entry) => entry.state === 'quarantined' && entry.path.endsWith('attempt-1/out/result.json')));
      await vscode.workspace.fs.writeFile(broken, bytes);
      const node = (await children(api.runs)).find((n) => n.type === 'run' && n.entry === rejected) as Node;
      await vscode.commands.executeCommand('kirimasim.reopenResults', node);
      await until('the restored result', () => rejected.state === 'open');
      assert.match(String(api.runs.getTreeItem(node).description), /judged fail in the regression/);
      await vscode.commands.executeCommand('kirimasim.closeResults', node);
    } finally {
      await vscode.workspace.fs.writeFile(broken, bytes);
    }

    // A new simulator log expires the preview. The verdict of the attempt stays.
    const file = uri(`${base}/nightly/runs/t_fifo/2/attempt-1/out/run.log`);
    const original = await vscode.workspace.fs.readFile(file);
    try {
      await vscode.workspace.fs.writeFile(file, Buffer.from('another run\n'));
      await until('the expired preview', () => /Attempt log preview expired/.test(log.getText()));
      assert.equal(regression?.state, 'open');
    } finally {
      await vscode.workspace.fs.writeFile(file, original);
    }
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await viewerStep('IO-06 a failed attempt offers the waveform of its rerun at the first error', async () => {
    await api.open(uri('docs/example/attempt/nightly'));
    const run = (await children(api.regression)).find((node) => node.type === 'run' && node.entry.path.endsWith('attempt/nightly'));
    const attempt = await until('the failed attempt', async () => (await children(api.regression, (await children(api.regression, run)).at(-1)))[1]);
    const reviewed: unknown[] = [];
    await openWaveform(api.services, api.registry, attempt, async (_, preview, origin, focus) => {
      reviewed.push(preview.path, origin, focus);
      return false;
    });
    const moment = { time: '405 ns', by: 'uvm', tick: '405000', attempt: '2' } as const;
    assert.deepEqual(reviewed, ['docs/example/attempt/nightly/runs/t_fifo/2/attempt-2/out/waves.vcd', 'attempt', moment]);
    assert.match(momentText(moment).join('\n'), /attempt 2 at 405 ns, read from the text of a UVM message[^]*cursor at tick 405000/);
    assert.match(momentText({ ...moment, by: 'simulator', tick: undefined }).join('\n'), /from the result of the simulator[^]*The cursor stays/);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('RUN-01–03 IO-06 a failed attempt runs again with waveforms and its regression stays beside the new one', async () => {
    const saved = readFileSync(uri('rerun/nightly/results.jsonl').fsPath);
    const script = uri('rerun/tb/run.py');
    const reviews: string[] = [];
    const choices: string[] = [];
    const jobs = new Jobs(api.services, api.openCompleted, {
      showOpenDialog: async () => assert.fail('the regression records the root of its plan'),
      showInputBox: async () => assert.fail('a rerun asks for no name'),
      showQuickPick: async (items) => items[0],
      showWarningMessage: async (message, options, ...buttons) => {
        assert.equal(message, 'Run the failed attempts of this test again?');
        reviews.push(options.detail ?? '');
        return buttons.find((button) => button === choices[0]) && choices.shift();
      },
    });
    const active = () => vscode.window.activeTextEditor?.document.getText() ?? '';
    const attempts = async (entry: RunEntry | undefined) => {
      const run = (await children(api.regression)).find((node) => node.type === 'run' && node.entry === entry) as Node;
      return until('the attempts', async () => {
        const rows = await children(api.regression, (await children(api.regression, run)).at(-1));
        return rows.length ? rows : undefined;
      });
    };
    const states = (rows: Node[]) => rows.map((row) => api.regression.getTreeItem(row))
      .map((item) => `${String(item.label).replace('ORDER-1 / ', '')} | ${String(item.description)}`);
    const newest = () => api.registry.all().filter((entry) => /^runs\/[0-9a-f]{32}\/regression\/regression\.json$/.test(entry.path)).at(-1);
    const original = await api.open(uri('rerun/nightly'));
    const before = await attempts(original);
    const failed = before.find((row) => /repeatable/.test(String(api.regression.getTreeItem(row).contextValue)));
    assert.ok(failed);
    assert.equal(before.filter((row) => /repeatable/.test(String(api.regression.getTreeItem(row).contextValue))).length, 1);
    assert.match(states([failed])[0], /^order · seed 7 · attempt 1 \| fail$/);
    try {
      // Dismissing starts nothing. An unsaved file is named, although no plan can say who reads it.
      const edited = await editDocument(script);
      choices.push('Dismiss');
      await api.rerunAttempt(failed, jobs);
      choices.length = 0;
      assert.equal(newest(), undefined);
      assert.match(reviews[0], /Unsaved edits in "rerun\/tb\/run\.py"/);
      choices.push('Save and Review Again', 'Run');
      await api.rerunAttempt(failed, jobs);
      assert.equal(edited.isDirty, false);
      assert.equal(reviews.length, 3);
      assert.match(reviews[2], /Regression {2}"rerun\/nightly"\nTest {2}"order"\nFailed seeds, all of which run again {2}7\nScript of the saved plan {2}"tb\/run\.py"\nRoot of the plan {2}"rerun"/);
      assert.match(reviews[2], /"run", "--rerun", "\.\/rerun\/nightly", "--root", "\.\/rerun", "--test", "order", "--wave-rerun", "--out", "runs\/[0-9a-f]{32}\/regression"/);
      assert.doesNotMatch(reviews[2], /recorded|Unsaved/);

      // The failure came back. The attempt with waveforms is shown, and the first regression is as it was.
      const again = newest();
      assert.equal(again?.state, 'open');
      assert.deepEqual(states(await attempts(again)), ['order · seed 7 · attempt 1 | fail', 'order · seed 7 · attempt 2 | fail · diagnostic rerun']);
      assert.match(active(), /^ORDER-1 \/ order · seed 7 · attempt 2\n/);
      assert.match(String(api.regression.getTreeItem((await attempts(again))[1]).contextValue), /^item\.regressionLog\.source\.repeatable\.waveform$/);
      assert.deepEqual(states(await attempts(original)), states(before));
      assert.equal(original?.state, 'open');
      // The attempts are checked too, because regression.json does not name them.
      const summary = readFileSync(uri(again!.path).fsPath);
      const digests = [summary, readFileSync(uri(again!.path.replace('regression.json', 'results.jsonl')).fsPath)]
        .map((bytes) => createHash('sha256').update(bytes).digest('hex'));
      assert.equal(await api.openCompleted(uri(again!.path), digests[0], 1, folder, digests[0]), undefined);
      const reopened = await api.openCompleted(uri(again!.path), digests[0], 1, folder, digests[1]);
      assert.equal(reopened?.state, 'open');
      await vscode.commands.executeCommand('kirimasim.closeResults', { type: 'run', entry: reopened });
      await vscode.commands.executeCommand('kirimasim.goToSource', (await attempts(again))[1]);
      await until('the script of the plan', () => /run \(provenance unverified\)\.py$/.test(vscode.window.activeTextEditor?.document.uri.path ?? ''));

      // After a fix there is only the attempt that passed.
      writeFileSync(uri('rerun/fixed').fsPath, '');
      choices.push('Run');
      await api.rerunAttempt(failed, jobs);
      const passed = newest();
      assert.notEqual(passed, again);
      assert.deepEqual(states(await attempts(passed)), ['order · seed 7 · attempt 1 | pass']);
      assert.match(active(), /^ORDER-1 \/ order · seed 7 · attempt 1\n/);

      // A stop ends the job in its own session before the run counts as cancelled.
      writeFileSync(uri('rerun/slow').fsPath, '');
      choices.push('Run');
      const running = api.rerunAttempt(failed, jobs);
      const pid = uri('rerun/pid').fsPath;
      await until('the job', () => existsSync(pid) && readFileSync(pid, 'utf8').length > 0);
      await jobs.cancel();
      await running;
      assert.throws(() => process.kill(Number(readFileSync(pid, 'utf8')), 0), /ESRCH/);
      const stopped = newest();
      const row = (await children(api.regression)).find((node) => node.type === 'run' && node.entry === stopped) as Node;
      const shownRow = api.regression.getTreeItem(row);
      assert.match(String(shownRow.label), /^regression · [0-9a-f]{12}$/);
      assert.equal(shownRow.description, 'Regression · Unfinished · Interrupted · repeats nightly');
      assert.deepEqual(states(await attempts(stopped)), ['order · seed 7 · attempt 1 | not run']);

      // The run record names what was repeated.
      const record = await api.open(uri((stopped as RunEntry).path.split('/').slice(0, 2).join('/')));
      const shown = (await children(api.runs)).find((node) => node.type === 'run' && node.entry === record) as Node;
      const fields = (await children(api.runs, shown)).map((node) => api.runs.getTreeItem(node)).map((item) => `${String(item.label)}: ${String(item.description)}`);
      for (const field of ['Operation: rerun', 'Test: order', 'Repeated seeds: 7', 'Repeated regression: rerun/nightly', 'Root of the plan: rerun', 'Process state: Cancelled']) {
        assert.ok(fields.includes(field), `${field}\n${fields.join('\n')}`);
      }

      // A regression that changed on disk needs to be opened again first.
      writeFileSync(uri('rerun/nightly/results.jsonl').fsPath, Buffer.concat([saved, saved]));
      await until('the changed regression', () => original?.state === 'changed');
      const count = reviews.length;
      await api.rerunAttempt(failed, jobs);
      assert.equal(reviews.length, count);
    } finally {
      jobs.dispose();
      writeFileSync(uri('rerun/nightly/results.jsonl').fsPath, saved);
      for (const entry of api.registry.all().filter((e) => e.path.startsWith('rerun/') || e.path.startsWith('runs/'))) {
        await vscode.commands.executeCommand('kirimasim.closeResults', { type: 'run', view: 'kirimasim.runs', entry });
      }
    }
  });

  await step('RUN-01–03 IO-06 a plan runs as a whole or in part after one confirmation', async () => {
    for (const name of ['fixed', 'slow', 'pid']) {
      rmSync(uri('rerun/' + name).fsPath, { force: true });
    }
    const reviews: string[] = [];
    const titles: string[] = [];
    // What to pick from each list, by its title. A list without an entry is dismissed.
    let picks: Record<string, string[]> = {};
    const pick = async (items: readonly vscode.QuickPickItem[], options: vscode.QuickPickOptions) => {
      titles.push(String(options.title));
      const wanted = picks[String(options.title)];
      const found = wanted && items.filter((item) => wanted.includes(item.label));
      return options.canPickMany ? found : found?.[0];
    };
    let answer: string | undefined;
    let file = 'rerun/plan.toml';
    const jobs = new Jobs(api.services, api.openCompleted, {
      showOpenDialog: async () => [uri(file)],
      showInputBox: async () => assert.fail('a regression asks for no name'),
      showQuickPick: pick as never,
      showWarningMessage: async (message, options, ...buttons) => {
        assert.equal(message, 'Run this regression with kirimasim-regress?');
        reviews.push(options.detail ?? '');
        return buttons.find((button) => button === answer);
      },
    });
    const outputs = () => readdirSync(uri('runs').fsPath).length;
    const states = async (entry: RunEntry | undefined) => {
      const run = (await children(api.regression)).find((node) => node.type === 'run' && node.entry === entry) as Node;
      const rows = await until('the attempts', async () => {
        const found = await children(api.regression, (await children(api.regression, run)).at(-1));
        return found.length ? found : undefined;
      });
      return rows.map((row) => api.regression.getTreeItem(row)).map((item) => `${String(item.label)} | ${String(item.description)}`);
    };
    const all = { 'Which Tests of the Plan?': ['All Tests'], 'Options of the Regression': ['Repeat each failure once with waveforms'] };
    try {
      // Leaving any of the lists, or the confirmation, starts nothing.
      const before = outputs();
      for (const some of [{}, { 'Which Tests of the Plan?': ['All Tests'] }, { 'Which Tests of the Plan?': ['Choose Tests…'] },
        { ...all, 'Which Tests of the Plan?': ['Choose Tests…'], 'Choose Tests': [] }] as Array<Record<string, string[]>>) {
        picks = some;
        assert.equal(await jobs.regress(), undefined);
      }
      assert.equal(reviews.length, 0);
      picks = all;
      assert.equal(await jobs.regress(), undefined);
      assert.equal(reviews.length, 1);
      assert.equal(outputs(), before);

      // The whole plan. The dialog names what the plan starts.
      answer = 'Run';
      const whole = await jobs.regress();
      assert.match(reviews[1], /Plan {2}"rerun\/plan\.toml"\nTests {2}all 2 of the plan\nRuns {2}3, without repetitions\nScripts and simulators {2}"tb\/run\.py"\nRoot of the plan {2}"rerun"\n/);
      assert.match(reviews[1], /"run", "\.\/rerun\/plan\.toml", "--root", "\.\/rerun", "--wave-rerun", "--out", "runs\/[0-9a-f]{32}\/regression"/);
      assert.match(reviews[1], /Time limit {2}14400 s/);
      assert.equal(whole?.state, 'open');
      assert.deepEqual((await states(whole)).sort(), ['ORDER-1 / level · seed 1 · attempt 1 | pass', 'ORDER-1 / order · seed 1 · attempt 1 | pass',
        'ORDER-1 / order · seed 7 · attempt 1 | fail', 'ORDER-1 / order · seed 7 · attempt 2 | fail · diagnostic rerun']);

      const row = async (entry?: RunEntry) => {
        const node = (await children(api.regression)).find((n) => n.type === 'run' && n.entry === entry);
        assert.ok(node);
        return String(api.regression.getTreeItem(node).description);
      };
      assert.equal(await row(whole), 'Regression · Finished · plan.toml');

      // One test, without options.
      picks = { 'Which Tests of the Plan?': ['Choose Tests…'], 'Choose Tests': ['level'], 'Options of the Regression': [] };
      const part = await jobs.regress();
      assert.match(reviews[2], /Tests {2}1 of 2: "level"\nRuns {2}1, /);
      assert.match(reviews[2], /"run", "\.\/rerun\/plan\.toml", "--root", "\.\/rerun", "--test", "level", "--out", /);
      assert.deepEqual(await states(part), ['ORDER-1 / level · seed 1 · attempt 1 | pass']);

      picks = { ...all, 'Which Tests of the Plan?': ['Tests with the Tag quick'] };
      const quick = await jobs.regress();
      assert.match(reviews[3], /Tests {2}1 of 2, with the tag "quick"\n/);
      assert.match(reviews[3], /"--root", "\.\/rerun", "--tag", "quick", "--wave-rerun", /);
      assert.deepEqual(await states(quick), await states(part));
      assert.deepEqual([await row(part), await row(quick)],
        ['Regression · Finished · plan.toml · level', 'Regression · Finished · plan.toml · quick']);

      // Nothing here reads a workbook, so its tests have no names, and its root has to be chosen.
      file = 'rerun/plan.xlsx';
      writeFileSync(uri(file).fsPath, 'not read');
      answer = undefined;
      titles.length = 0;
      picks = { ...all, 'Where Are the Files That the Plan Names?': ['The workspace folder'] };
      assert.equal(await jobs.regress(), undefined);
      assert.deepEqual(titles, ['Where Are the Files That the Plan Names?', 'Options of the Regression']);
      assert.match(reviews[4], /Tests {2}all\. Their names are unknown before the run/);
      assert.match(reviews[4], /Root of the plan {2}"\."\n/);
      unlinkSync(uri(file).fsPath);

      // The run record names the plan and the selection.
      const record = await api.open(uri((part as RunEntry).path.split('/').slice(0, 2).join('/')));
      const shown = (await children(api.runs)).find((node) => node.type === 'run' && node.entry === record) as Node;
      const fields = (await children(api.runs, shown)).map((node) => api.runs.getTreeItem(node)).map((item) => `${String(item.label)}: ${String(item.description)}`);
      for (const field of ['Operation: regression', 'Plan: rerun/plan.toml', 'Tests: level', 'Root of the plan: rerun', 'Recorded exit code: 0']) {
        assert.ok(fields.includes(field), `${field}\n${fields.join('\n')}`);
      }
    } finally {
      jobs.dispose();
      for (const entry of api.registry.all().filter((e) => e.path.startsWith('runs/'))) {
        await vscode.commands.executeCommand('kirimasim.closeResults', { type: 'run', view: 'kirimasim.runs', entry });
      }
    }
  });

  await step('RUN-01–03 U8 the regression of a UVM project runs with its own dv.py after one confirmation', async () => {
    // An earlier step took this root away.
    const root = vscode.Uri.joinPath(folder.uri, '..', 'b');
    await changeFolders(1, 0, { uri: root });
    const at = (name: string) => vscode.Uri.joinPath(root, name);
    const reviews: string[] = [];
    const lists: Record<string, string[]> = {};
    let picks: Record<string, string[]> = {};
    let answer: string | undefined;
    const jobs = new Jobs(api.services, api.openCompleted, {
      showOpenDialog: async () => assert.fail('the folder is the project'),
      showInputBox: async () => assert.fail('a regression asks for no name'),
      showQuickPick: (async (items: readonly vscode.QuickPickItem[], options: vscode.QuickPickOptions) => {
        const title = String(options.title);
        lists[title] = items.map((item) => `${item.label} | ${item.description}`);
        const found = picks[title] && items.filter((item) => picks[title].includes(item.label));
        return options.canPickMany ? found : found?.[0];
      }) as never,
      showWarningMessage: async (message, options, ...buttons) => {
        assert.equal(message, 'Run the regression of this UVM project?');
        reviews.push(options.detail ?? '');
        return buttons.find((button) => button === answer);
      },
    });
    const waves = 'Repeat each failure once with waveforms';
    try {
      for (const some of [{}, { 'Which Tests of the Item Table?': ['smoke'] }] as Array<Record<string, string[]>>) {
        picks = some;
        assert.equal(await jobs.regressUvm(), undefined);
      }
      assert.deepEqual(lists['Which Tests of the Item Table?'],
        ['smoke | 1 test', 'functional | 2 tests', 'nightly | 4 tests · functional with new seeds, evidence and formal']);
      assert.deepEqual(lists['Options of the Regression'], [waves + ' | --wave-rerun',
        'Judge the items that rest on assertions and coverage | --evidence', 'Judge the items that rest on formal checks | --formal']);
      assert.equal(reviews.length, 0);
      picks = { 'Which Tests of the Item Table?': ['nightly'], 'Options of the Regression': [] };
      assert.equal(await jobs.regressUvm(), undefined);
      assert.deepEqual(lists['Options of the Regression'], [waves + ' | --wave-rerun']);
      assert.match(reviews[0], /"scripts\/dv\.py", "regress", "--tag", "nightly", "--out", "runs\//);
      assert.ok(!existsSync(at('runs').fsPath));

      answer = 'Run';
      picks = { 'Which Tests of the Item Table?': ['functional'],
        'Options of the Regression': [waves, 'Judge the items that rest on assertions and coverage'] };
      const entry = await jobs.regressUvm();
      assert.match(reviews[1], /Item table {2}"vplan\/demo_items\.toml"\nTests {2}3 of 4, with the tag "functional"\nRuns {2}4, without repetitions\n/);
      assert.match(reviews[1], /"--tag", "functional", "--wave-rerun", "--evidence", "--out", "runs\/[0-9a-f]{32}\/regression"/);
      assert.match(reviews[1], /Time limit {2}14400 s/);
      assert.match(reviews[1], /PATH, KIRIMASIM and KIRIMA_TOOLS of the extension host/);
      assert.equal(entry?.state, 'open');
      const run = (await children(api.regression)).find((node) => node.type === 'run' && node.entry === entry) as Node;
      assert.match(String(api.regression.getTreeItem(run).description), / · functional · evidence$/);
      const page = await api.services.current(entry?.rootKey ?? '')?.request<{ items: Array<{ [key: string]: unknown }> }>('results.list', { runId: String(entry?.runId), view: 'regression' });
      assert.deepEqual(page?.items.map((row) => `${String(row.part)} ${String(row.test)} ${String(row.seed)} ${String(row.attempt)} ${String(row.status)}`),
        ['sim order 1 1 pass', 'sim order 7 1 fail', 'sim order 7 2 fail', 'sim level 4 1 pass', 'evidence covered 1 1 pass']);

      const record = await api.open(at((entry as RunEntry).path.split('/').slice(0, 2).join('/')));
      const shown = (await children(api.runs)).find((node) => node.type === 'run' && node.entry === record) as Node;
      const fields = (await children(api.runs, shown)).map((node) => api.runs.getTreeItem(node)).map((item) => `${String(item.label)}: ${String(item.description)}`);
      for (const field of ['Operation: uvmRegression', 'Item table: vplan/demo_items.toml', 'Tests: with the tag functional',
        'Options: --wave-rerun --evidence', 'Recorded exit code: 1']) {
        assert.ok(fields.includes(field), `${field}\n${fields.join('\n')}`);
      }

      // A missing tool ends dv.py before its summary.
      writeFileSync(at('absent').fsPath, '');
      assert.equal(await jobs.regressUvm(), undefined);
      unlinkSync(at('absent').fsPath);
    } finally {
      jobs.dispose();
      await changeFolders(1, 1);
      for (const entry of api.registry.all().filter((e) => e.path.startsWith('runs/'))) {
        await vscode.commands.executeCommand('kirimasim.closeResults', { type: 'run', view: 'kirimasim.runs', entry });
      }
    }
  });

  await step('IO-06 failure groups, a comparison and a bisection lead to the attempts of an open regression', async () => {
    const base = 'docs/example/analyses';
    const active = () => vscode.window.activeTextEditor?.document.getText() ?? '';
    const texts = async (parent?: Node) => (await children(api.regression, parent)).map((node) => api.regression.getTreeItem(node))
      .map((item) => `${String(item.label)}${item.description ? ` | ${String(item.description)}` : ''}`);
    const open = async (name: string) => {
      const entry = await api.open(uri(`${base}/${name}`));
      assert.ok(entry, name);
      return (await children(api.regression)).find((node) => node.type === 'run' && node.entry === entry) as Node;
    };

    // Before the regression is open, the file says which one it speaks of and still shows its failures.
    const triage = await open('triage.json');
    assert.equal(api.regression.getTreeItem(triage).description, 'Failure groups: 2 · failures: 6');
    const groups = await until('two groups', async () => {
      const found = await children(api.regression, triage);
      return found.length === 3 ? found : undefined;
    });
    assert.match(String(api.regression.getTreeItem(groups[0]).label), /^Open the regression with these results first\. It was later/);
    assert.match(String(api.regression.getTreeItem(groups[1]).label), /^5 × ERROR scoreboard/);
    assert.match((await showDetails(groups[1])).getText(), /A group is a symptom, not a cause/);
    const failures = await until('five failures', async () => {
      const found = await children(api.regression, groups[1]);
      return found.length === 5 ? found : undefined;
    });
    await vscode.commands.executeCommand('kirimasim.showDetails', failures[1]);
    await until('the recorded failure', () => /^log = runs\/t_burst\/3\/attempt-1\/output\.log$/m.test(active()));

    // The other regression has the same plan. Its attempts must not be offered as these.
    const earlier = await open('earlier');
    assert.match((await texts(triage))[0], /^An open regression has the same plan but other results/);
    const later = await open('later');
    assert.equal((await texts(triage)).length, 2);
    await vscode.commands.executeCommand('kirimasim.showDetails', failures[1]);
    await until('the attempt itself', () => /^BR-01 \/ t_burst · seed 3 · attempt 1$/m.test(active()) && /^Origin: results\.jsonl:/m.test(active()));

    const diff = await open('diff.json');
    assert.deepEqual(await texts(diff), ['Newly failing', 'Fixed']);
    const [newly, fixed] = await children(api.regression, diff);
    assert.equal((await until('six new failures', async () => {
      const found = await children(api.regression, newly);
      return found.length === 6 ? found : undefined;
    })).length, 6);
    const [reset] = await children(api.regression, fixed);
    const sides = await children(api.regression, reset);
    assert.deepEqual(sides.map((node) => api.regression.getTreeItem(node).label), ['Earlier: fail', 'Later: pass']);
    for (const [side, status] of [[sides[0], 'fail'], [sides[1], 'pass']] as Array<[Node, string]>) {
      await vscode.commands.executeCommand('kirimasim.showDetails', side);
      await until(`the ${status} attempt`, () => /^BR-02 \/ t_reset · seed 1 · attempt 1$/m.test(active())
        && new RegExp(`^class = ${status} `, 'm').test(active()));
    }

    // Its coverage goals and a rerun that passed. The regressions of this file are not in the example.
    const goals = await open('coverage-diff.json');
    assert.deepEqual((await texts(goals)).slice(1), ['Newly failing', 'Diagnostic reruns with another verdict', 'Coverage goals no longer reached',
      'Coverage goals newly reached', 'Other changes of coverage goals', 'Unchanged coverage goals']);
    const lists = (await children(api.regression, goals)).slice(1);
    const lost = await until('three lost goals', async () => {
      const found = await texts(lists[2]);
      return found.length === 3 ? found : undefined;
    });
    assert.equal(lost[1], 'FIFO-01 / tb.levels · fifo | reached 3/3 → not reached 2/3 · comparable');
    await vscode.commands.executeCommand('kirimasim.showDetails', (await children(api.regression, lists[2]))[2]);
    await until('both sides of a goal', () => /^fifo \/ tb · rtl\/flags\.sv · branch$/m.test(active()) && /^counted +\| +3\/3 \| +2\/3$/m.test(active()));
    const [rerun] = await until('the rerun', async () => {
      const found = await children(api.regression, lists[1]);
      return found.length ? found : undefined;
    });
    assert.equal(api.regression.getTreeItem(rerun).description, 'first run fail, rerun pass');
    await vscode.commands.executeCommand('kirimasim.showDetails', rerun);
    await until('the row of the rerun', () => /^A rerun is for diagnosis\. The first run keeps its verdict\.$/m.test(active()));
    await vscode.commands.executeCommand('kirimasim.closeResults', goals);

    // A plan that asks for less reaches a goal with the same hits, and a rerun can lack its first run.
    const changed = uri(`${base}/coverage-changed.json`);
    const doc = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(uri(`${base}/coverage-diff.json`))).toString());
    const levels = doc.coverage.find((row: { goal?: string }) => row.goal === 'tb.levels');
    doc.coverage = [{ ...levels, earlier: { ...levels.later, required: 100 }, later: { ...levels.later, required: 50, status: 'reached' } }];
    Object.assign(doc.diagnostics[0], { primary: null, disagrees: false });
    await vscode.workspace.fs.writeFile(changed, Buffer.from(JSON.stringify(doc)));
    try {
      const asked = await open('coverage-changed.json');
      assert.deepEqual((await texts(asked)).slice(2), ['Diagnostic reruns without a first run', 'Coverage goals newly reached']);
      const [goal] = await until('the goal', async () => {
        const found = await children(api.regression, (await children(api.regression, asked))[3]);
        return found.length ? found : undefined;
      });
      const item = api.regression.getTreeItem(goal);
      assert.equal(item.description, 'not reached 2/3 → reached 2/3 · required 100 % → 50 % · comparable');
      assert.equal((item.iconPath as vscode.ThemeIcon).id, 'warning');
      await vscode.commands.executeCommand('kirimasim.closeResults', asked);
    } finally {
      await vscode.workspace.fs.delete(changed);
    }

    const bisect = await open('');
    assert.match(String(api.regression.getTreeItem(bisect).description), /^Bisection · First failing commit [0-9a-f]{12}$/);
    assert.deepEqual((await until('four trials', async () => {
      const found = await texts(bisect);
      return found.length === 4 ? found : undefined;
    })).map((text) => text.split(' | ')[1].split(' ')[0]), ['pass', 'fail', 'fail', 'pass']);
    for (const node of [triage, earlier, later, diff, bisect]) {
      await vscode.commands.executeCommand('kirimasim.closeResults', node);
    }
  });

  await step('IO-06 a regression of the UVM template opens with its parts, summary and conflicts', async () => {
    const folder = uri('uvm-regression-copy');
    await vscode.workspace.fs.copy(uri('docs/example/uvm-regression'), folder);
    const summary = vscode.Uri.joinPath(folder, 'summary.json');
    const entry = await api.open(folder);
    assert.equal(entry?.opened?.kind, 'regression');
    const [run] = await children(api.regression);
    assert.equal(api.regression.getTreeItem(run).description, 'Regression · Finished');
    const parts = await children(api.regression, run);
    assert.deepEqual(parts.map((node) => api.regression.getTreeItem(node).label), ['sim', 'evidence', 'formal']);
    const rows = await until('the simulated part', async () => {
      const found = await children(api.regression, parts[0]);
      return found.length === 4 ? found : undefined;
    });
    const failed = rows.find((node) => api.regression.getTreeItem(node).description === 'fail') as Node;
    assert.equal(api.regression.getTreeItem(failed).label, 'FIFO-01 / t_fifo · seed 2 · attempt 1');
    const told = (await showDetails(failed)).getText();
    assert.match(told, /^Origin: sim\/results\.jsonl:4 in uvm-regression-copy$/m);
    assert.match(told, /^ {2}Run it again with: python3 scripts\/dv\.py sim --test t_fifo --build bridge --seed 2 --waves$/m);
    const fields = async (of: RunEntry) => (await children(api.runs, { type: 'run', view: 'kirimasim.runs', entry: of }))
      .map((node) => api.runs.getTreeItem(node)).map((item) => `${String(item.label)}: ${String(item.description ?? '')}`);
    const shown = await fields(entry);
    for (const line of ['Items · fail: 1 · FIFO-01', 'Simulations: 3 of 4 passed', 'Formal · assert: 1 bounded', 'Formal · cover: 1 reached']) {
      assert.ok(shown.includes(line), shown.join('\n'));
    }
    assert.ok(shown.some((line) => /^source\.commit: Uncommitted changes on 5f0c3a9b/.test(line)));
    await vscode.commands.executeCommand('kirimasim.closeResults', run);

    // Without one part, the others stay usable and the summary is contradicted openly.
    await vscode.workspace.fs.delete(vscode.Uri.joinPath(folder, 'evidence'), { recursive: true });
    const partly = await api.open(summary);
    assert.ok(partly);
    const [again] = await children(api.regression);
    assert.equal(api.regression.getTreeItem(again).description, 'Regression · Finished · Missing or unreadable part');
    const [note, ...left] = await children(api.regression, again);
    assert.match(String(api.regression.getTreeItem(note).label), /missing or cannot be read/);
    assert.deepEqual(left.map((node) => api.regression.getTreeItem(node).label), ['sim', 'formal']);
    assert.ok((await fields(partly)).some((line) => line.startsWith('PART_MISSING: The part evidence is missing.')));
    await vscode.commands.executeCommand('kirimasim.closeResults', again);
    await vscode.workspace.fs.delete(folder, { recursive: true });
  });

  await step('T15 and T36 regression attempts, selected scope and bounded log access', async () => {
    const file = uri('docs/example/regression/results.jsonl');
    const entry = await api.open(file);
    assert.equal(entry?.opened?.kind, 'regression');
    assert.ok(entry);
    const [run] = await children(api.regression);
    assert.match(String(api.regression.getTreeItem(run).description), /Regression · Finished/);
    const groups = await children(api.regression, run);
    assert.deepEqual(groups.map((g) => api.regression.getTreeItem(g).label), ['Builds', 'Tests']);
    const rows = await until('test attempts', async () => {
      const tests = await children(api.regression, groups[1]);
      return tests.length === 4 ? tests : undefined;
    });
    const failed = api.regression.getTreeItem(rows[1]);
    assert.equal(failed.label, 'counter / wrap · seed 23 · attempt 1');
    assert.equal(failed.contextValue, 'item.regressionLog.waveform');
    assert.equal(failed.description, 'known failure');
    assert.equal(api.regression.getTreeItem(rows[2]).description, 'pass · diagnostic rerun');
    assert.equal(api.regression.getTreeItem(rows[3]).description, 'skipped');
    const detail = await showDetails(rows[1]);
    assert.match(detail.getText(), /results.jsonl:3/);
    assert.match(detail.getText(), /known_issue = demo-1/);
    const directory = 'directory = tests/wrap-23';
    assert.ok(detail.getText().includes(directory));
    const edited = await editDocument(file, vscode.ViewColumn.Beside);
    await until('unsaved regression edit', () => detail.getText().includes('UNSAVED EDITS'));
    assert.ok(!detail.getText().includes(directory));
    assert.match(detail.getText(), /known_issue = demo-1/);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await until('restored attempt directory', () => !edited.isDirty && detail.getText().includes(directory));
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    const logPath = 'docs/example/regression/tests/wrap-23/output.log';
    const log = uri(logPath);
    const previewLog = async (index: number, expected: string) => {
      await vscode.commands.executeCommand('kirimasim.openRegressionLog', rows[index]);
      const doc = vscode.window.activeTextEditor?.document;
      assert.ok(doc && doc.uri.scheme === 'kirimasim-detail' && doc.getText().includes(expected));
      return doc;
    };
    const preview = await previewLog(1, 'synthetic log');
    assert.match(preview.getText(), /Origin: results.jsonl:3/);
    assert.match(preview.getText(), /Log provenance unverified/);
    assert.match(preview.getText(), /token=\*\*\*/);
    assert.doesNotMatch(preview.getText(), /private-value|command:|\]\(/);
    await vscode.window.showTextDocument(preview, { preview: false });
    const retry = await previewLog(2, 'rerun only');
    assert.match(retry.getText(), /Origin: results.jsonl:4/);
    await vscode.window.showTextDocument(retry, { preview: false });
    const disk = await vscode.workspace.openTextDocument(log);
    await vscode.window.showTextDocument(disk, { viewColumn: vscode.ViewColumn.Beside, preview: false });
    const edit = new vscode.WorkspaceEdit();
    edit.insert(log, new vscode.Position(0, 0), 'dirty\n');
    assert.ok(await vscode.workspace.applyEdit(edit));
    await until('withhold dirty attempt log', () => preview.getText().includes('preview expired'));
    assert.doesNotMatch(preview.getText(), /synthetic log/);
    await vscode.commands.executeCommand('kirimasim.openRegressionLog', rows[1]);
    assert.equal(vscode.window.activeTextEditor?.document, disk);
    assert.ok(disk.isDirty);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await until('log reverted', () => !disk.isDirty);
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    const linkFolder = uri('linked-logs');
    await vscode.workspace.fs.createDirectory(linkFolder);
    const linked = vscode.Uri.joinPath(linkFolder, 'another-log.txt');
    linkSync(log.fsPath, linked.fsPath);
    await changeFolders(1, 0, { uri: linkFolder, name: 'log edits' });
    const again = await previewLog(1, 'synthetic log');
    await vscode.window.showTextDocument(again, { preview: false });
    const otherLog = await editDocument(linked, vscode.ViewColumn.Beside);
    await until('hard-linked log edited', () => again.getText().includes('preview expired'));
    await vscode.commands.executeCommand('kirimasim.openRegressionLog', rows[1]);
    assert.equal(vscode.window.activeTextEditor?.document, otherLog);
    assert.match(retry.getText(), /rerun only/);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await until('hard-linked log reverted', () => !otherLog.isDirty);
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await changeFolders(1, 1);
    const restored = await previewLog(1, 'synthetic log');
    assert.notEqual(restored.uri.toString(), preview.uri.toString());
    await vscode.window.showTextDocument(restored, { preview: false });
    const reader = api.services.current(entry.rootKey);
    assert.ok(reader);
    const request = reader.request;
    try {
      reader.request = async () => {
        throw ServiceError.of('STALE_REFERENCE', 'file changed during preview', { path: logPath });
      };
      const failed = await previewLog(1, 'STALE_REFERENCE');
      assert.doesNotMatch(failed.getText(), /synthetic log/);
      await until('withhold stale attempt log before a file event', () => restored.getText().includes('preview expired'));
      assert.match(retry.getText(), /rerun only/);
      assert.equal(entry.state, 'open');
    } finally {
      reader.request = request;
    }
    const checked = await previewLog(1, 'synthetic log');
    await vscode.workspace.fs.writeFile(log, Buffer.from('new contents\n'));
    await until('withhold replaced log', () => checked.getText().includes('preview expired'));
    assert.doesNotMatch(checked.getText(), /synthetic log|new contents/);
    assert.match(retry.getText(), /rerun only/);
    assert.equal(entry.state, 'open');
    const fresh = await previewLog(1, 'new contents');
    await assert.rejects(api.compareKeys([{ runKey: entry.key, itemId: 'p3' }]));
    appendFileSync(file.fsPath, '{broken\n');
    await until('changed regression', () => entry.state === 'changed' ? true : undefined);
    await until('both logs withheld after edit', () => [fresh, retry].every((doc) => doc.getText().includes('Reopen it')));
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    assert.match(String(api.regression.getTreeItem(run).description), /Partially loaded/);
    assert.equal(entry.opened?.total, 5);
    const records = Buffer.from(await vscode.workspace.fs.readFile(file)).toString();
    const conflict = records.replace('tests/wrap-23-wave', 'tests/wrap-23');
    await vscode.workspace.fs.writeFile(file, Buffer.from(conflict));
    await until('shared directory', () => entry.state === 'changed');
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    const tests = (await children(api.regression, run))[1];
    const attempts = await until('updated test attempts', async () => {
      const page = await children(api.regression, tests);
      return page.length === 4 ? page.map((node) => api.regression.getTreeItem(node)) : undefined;
    });
    assert.equal(attempts[0].contextValue, 'item.regressionLog');
    assert.equal(attempts[1].contextValue, 'item.regression');
    assert.equal(attempts[2].contextValue, 'item.regression');
    assert.match(String(attempts[1].description), /known failure · invalid or shared log directory/);
    assert.match(String(attempts[2].description), /pass · diagnostic rerun · invalid or shared log directory/);
    const other = uri('docs/example/regression/tests/WRAP-23');
    const shared = existsSync(other.fsPath);
    if (!shared) {
      await vscode.workspace.fs.createDirectory(other);
      await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(other, 'output.log'), Buffer.from('separate retry'));
    }
    await vscode.workspace.fs.writeFile(file, Buffer.from(records.replace('tests/wrap-23-wave', 'tests/WRAP-23')));
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    const group = (await children(api.regression, run))[1];
    const variants = await children(api.regression, group);
    for (const index of [1, 2]) {
      assert.equal(api.regression.getTreeItem(variants[index]).contextValue, shared ? 'item.regression' : 'item.regressionLog.waveform');
    }
    assert.match(String(api.regression.getTreeItem(variants[1]).description), /known failure/);
    assert.match(String(api.regression.getTreeItem(variants[2]).description), /pass · diagnostic rerun/);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
    assert.deepEqual(await children(api.regression), []);
  });

  await step('T14 bin thresholds, distinct branch arms and unmeasured code', async () => {
    const entry = await api.open(uri('docs/example/coverage.json'));
    assert.ok(entry?.opened);
    const run = (await children(api.coverage)).find((r) => r.type === 'run' && r.entry === entry);
    assert.ok(run);
    const summary = () => Object.fromEntries(api.runs.getChildren(run)
      .flatMap((n) => n.type === 'field' ? [[n.label, n.value]] : []));
    assert.equal(summary()['Functional bins'], 'Threshold met 1 · below threshold 1 · default 1 · unmeasured 1');
    assert.equal(summary()['Line points'], 'Executed 9 · zero count 1 · unmeasured 1');
    assert.equal(summary()['Branch arms'], 'Executed 1 · zero count 1 · unmeasured 0');
    const groups = await lists(api.coverage, run);
    assert.deepEqual(groups.map((g) => api.coverage.getTreeItem(g).label), ['Functional bins', 'Code coverage']);
    const [bins, code] = groups;
    const points = await until('functional bins', async () => {
      const list = await children(api.coverage, bins);
      return list.length === 4 ? list : undefined;
    });
    const descriptions = points.map((p) => String(api.coverage.getTreeItem(p).description));
    assert.match(descriptions[0], /Hits 1 · threshold 2 · below threshold/);
    assert.match(descriptions[1], /Hits 2 · threshold 2 · threshold met/);
    assert.match(descriptions[2], /default bin excluded/);
    assert.match(descriptions[3], /Unmeasured \(no-bins\)/);
    const rows = await until('code points', async () => {
      const list = await children(api.coverage, code);
      return list.length === 13 ? list : undefined;
    });
    assert.equal(api.coverage.getTreeItem(bins).description, '4 shown of 4 matching, 4 in this group');
    assert.equal(api.coverage.getTreeItem(code).description, '13 shown of 13 matching, 13 in this group');
    assert.equal(api.coverage.getTreeItem(run).description, 'coverage file · 17 shown of 17 matching, 17 in the run');
    assert.equal(api.coverage.getTreeItem(rows[12]).description, 'Unmeasured (continuous)');
    assert.match((await showDetails(rows[12])).getText(), /Unmeasured \(continuous\)/);
    api.coverage.setFilter({ kind: 'branch', instance: 'coverage_demo' });
    const arms = await until('branch arms', async () => {
      const list = await children(api.coverage, code);
      return list.length === 2 ? list : undefined;
    });
    await until('no bins match the branch filter', async () => (await children(api.coverage, bins))[0]?.type === 'message');
    assert.equal(api.coverage.getTreeItem(bins).description, '0 shown of 0 matching, 4 in this group');
    assert.equal(api.coverage.getTreeItem(code).description, '2 shown of 2 matching, 13 in this group');
    assert.match(String(api.coverage.getTreeItem(run).description), /2 shown of 2 matching, 17 in the run/);
    assert.match(String(api.coverage.getTreeItem(arms[0]).label), /0:24:9 #0 · true/);
    assert.match(String(api.coverage.getTreeItem(arms[1]).label), /0:24:9 #1 · false/);
    assert.equal(api.coverage.getTreeItem(arms[1]).description, 'Count 0');
    const details = (await showDetails(arms[1])).getText();
    assert.match(details, /coverage.json#code.points\[5\]/);
    assert.match(details, /Coverage position \[0,24,9\] .*one-based UTF-8 byte column/);
    assert.equal(summary()['Line points'], 'Executed 9 · zero count 1 · unmeasured 1', 'Runs covers the entire file');
    await assert.rejects(api.compareKeys([{ runKey: entry.key, itemId: 'p1' }]));
    api.coverage.setFilter({});
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T14, T24 and T33 keep escaped instance counts across coverage pages', async () => {
    const file = uri('escaped-instances.json');
    const instance = 'demo.\\inst.with[0] ';
    const sibling = 'demo.\\inst.with[1] ';
    const points = Array.from({ length: 102 }, (_, i) => ({
      kind: 'line', instance: i === 101 ? sibling : instance, source: [0, i + 1, 1], ordinal: 0, arm: '', count: 1,
    }));
    const directives = [instance, sibling].map((name) => ({
      kind: 'cover-property', name: name + '.\\cp.a[1] ', source: [0, 5, 3], attempts: 1, successes: 1, vacuous: 0,
    }));
    await vscode.workspace.fs.writeFile(file, Buffer.from(JSON.stringify({
      schema: 'kirimasim.coverage/1', definitions: 'functional-1', design: 'example', directives,
      code: { definitions: 'code-1', kinds: ['line'], scopes: ['demo'], points, unmeasured: [] },
    })));
    const entry = await api.open(file);
    assert.ok(entry?.opened);
    const view = api.coverage;
    const run = (await children(view)).find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    view.setFilter({ instance });
    const [statements, code] = await lists(view, run);
    const statement = await until('one matching statement', async () => (await children(view, statements))[0]);
    assert.equal(view.getTreeItem(statement).label, instance + '.\\cp.a[1] ');
    const more = await until('first code page', async () => (await children(view, code)).find((n) => n.type === 'more'));
    const label = (node: Node) => view.getTreeItem(node).accessibilityInformation?.label ?? '';
    assert.match(label(statements), /Cover statements, 1 shown of 1 matching, 2 in this group/);
    assert.match(label(code), /Code coverage, 100 shown of 101 matching, 102 in this group/);
    assert.match(label(run), /101 shown of 102 matching, 104 in the run/);
    await vscode.commands.executeCommand('kirimasim.loadMore', more);
    const rows = await children(view, code);
    assert.equal(rows.length, 101);
    assert.ok(rows.every((n) => n.type === 'item' && n.item.instance === instance));
    assert.match(label(code), /101 shown of 101 matching, 102 in this group/);
    assert.match(label(run), /102 shown of 102 matching, 104 in the run/);
    view.setFilter({ instance: sibling.trimEnd() });
    assert.doesNotMatch(label(run), /102 matching/);
    await until('sibling statement', async () => (await children(view, statements))[0]?.type === 'item');
    const other = await until('sibling line', async () => (await children(view, code))[0]);
    assert.ok(other.type === 'item' && other.item.instance === sibling);
    assert.match(label(run), /2 shown of 2 matching, 104 in the run/);
    // A queued action from the first selection must not advance the new page, even after A → B → A.
    view.setFilter({ instance });
    const current = await until('fresh code page', async () => (await children(view, code)).find((n) => n.type === 'more'));
    const reader = api.services.current(entry.rootKey);
    assert.ok(reader);
    const request = reader.request;
    let advances = 0;
    try {
      reader.request = new Proxy(request, {
        apply(target, self, args) {
          if (args[0] === 'results.list' && args[1].runId === entry.runId && args[1].cursor) {
            advances++;
          }
          return Reflect.apply(target, self, args);
        },
      });
      assert.equal(view.getTreeItem(more).command, undefined);
      await vscode.commands.executeCommand('kirimasim.loadMore', more);
      assert.equal(advances, 0, 'the stale action sends no request');
      assert.match(label(code), /100 shown of 101 matching/);
      await Promise.all([current, current].map((n) => vscode.commands.executeCommand('kirimasim.loadMore', n)));
      assert.equal(advances, 1, 'only one request per displayed action');
      assert.match(label(code), /101 shown of 101 matching/);
    } finally {
      reader.request = request;
    }
    view.setFilter({});
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T14 keep line and branch counts and original source rows in a mixed code-2 file', async () => {
    const file = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(uri('docs/example/coverage.json'))).toString());
    file.code.definitions = 'code-2';
    file.code.kinds.push('toggle');
    const toggle = { kind: 'toggle', instance: 'coverage_demo', source: [0, 3, 15], ordinal: 0, arm: 'rise@0', count: 0 };
    file.code.points.unshift(toggle, { ...toggle, ordinal: 1, arm: 'fall@0' });
    const path = uri('mixed.json');
    await vscode.workspace.fs.writeFile(path, Buffer.from(JSON.stringify(file)));
    const entry = await api.open(path);
    assert.ok(entry?.opened);
    const run = (await children(api.coverage)).find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    const summary = Object.fromEntries(api.runs.getChildren(run)
      .flatMap((n) => n.type === 'field' ? [[n.label, n.value]] : []));
    assert.equal(summary['Line points'], 'Executed 9 · zero count 1 · unmeasured 1');
    assert.equal(summary['Branch arms'], 'Executed 1 · zero count 1 · unmeasured 0');
    assert.equal(summary['Rises and falls of bits'], 'Positive count 0 · zero count 2 · unmeasured 0');
    const groups = await lists(api.coverage, run);
    assert.deepEqual(groups.map((g) => api.coverage.getTreeItem(g).label), ['Functional bins', 'Code coverage', 'Toggle coverage']);
    const rows = await until('code-2 line and branch rows', async () => {
      const list = await children(api.coverage, groups[1]);
      return list.length === 13 ? list : undefined;
    });
    assert.match((await showDetails(rows[5])).getText(), /mixed.json#code.points\[7\]/);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T14 the instances sum up their measurements and lead to them', async () => {
    const entry = await api.open(uri('docs/example/toggle.json'));
    assert.ok(entry?.opened);
    assert.equal(entry.opened.total, 17);
    const run = (await children(api.coverage)).find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    const [group, ...others] = await children(api.coverage, run);
    assert.deepEqual([group, ...others].map((n) => api.coverage.getTreeItem(n).label), ['Instances', 'Code coverage', 'Toggle coverage']);
    assert.equal(api.coverage.getTreeItem(group).collapsibleState, vscode.TreeItemCollapsibleState.Collapsed);
    const [instance] = await children(api.coverage, group);
    const row = api.coverage.getTreeItem(instance);
    assert.deepEqual([row.label, row.description, row.contextValue], ['toggle_demo', 'line 7/7 · toggle 4/7', 'instance']);
    assert.match((await showDetails(instance)).getText(), /\ntoggle \| +4 \| +3 \| +2\n/);
    const inside = await children(api.coverage, instance);
    assert.deepEqual(inside.map((n) => api.coverage.getTreeItem(n).label), ['Code coverage', 'Toggle coverage']);
    const signals = await children(api.coverage, inside[1]);
    assert.equal(api.coverage.getTreeItem(inside[1]).description, '6 shown of 6 matching');
    // The same signals are listed below the run too. VS Code needs a different identity for each row.
    const same = await children(api.coverage, others[1]);
    assert.deepEqual(signals.map((n) => api.coverage.getTreeItem(n).label), same.map((n) => api.coverage.getTreeItem(n).label));
    assert.equal(new Set([...signals, ...same].map((n) => api.coverage.getTreeItem(n).id)).size, 12);
    // The sums do not count as items of the run, and a filter by kind leaves them alone.
    await children(api.coverage, others[0]);
    assert.match(String(api.coverage.getTreeItem(run).description), /17 shown of 17 matching, 17 in the run/);
    api.coverage.setFilter({ kind: 'toggle', instance: 'toggle_demo' });
    await until('the sums stay with another kind selected', async () => {
      const found = await children(api.coverage, group);
      return found.length === 1 && found[0].type === 'item' && found[0].kind === 'instances' || undefined;
    });
    api.coverage.setFilter({ instance: 'nowhere' });
    await until('no other instance', async () => (await children(api.coverage, group))[0]?.type === 'message' || undefined);
    // The dialog filters by state, for the instances and for the lists of one instance.
    const { showQuickPick, showInputBox } = vscode.window;
    const answers = ['', 'missed'];
    try {
      Object.assign(vscode.window, {
        showQuickPick: async (items: Array<{ value: string }>) => {
          const answer = answers.shift();
          return items.find(({ value }) => value === answer) ?? assert.fail(`no choice ${answer}`);
        },
        showInputBox: async () => '',
      });
      await vscode.commands.executeCommand('kirimasim.filterCoverage');
    } finally {
      Object.assign(vscode.window, { showQuickPick, showInputBox });
    }
    assert.deepEqual([answers, api.coverage.filter], [[], { state: 'missed' }]);
    const [found] = await until('the instance with something missed', async () => {
      const nodes = await children(api.coverage, group);
      return nodes[0]?.type === 'item' ? nodes : undefined;
    });
    const [none, partly] = await children(api.coverage, found);
    assert.equal((await children(api.coverage, none))[0].type, 'message', 'every line was reached');
    const signalsMissed = await children(api.coverage, partly);
    assert.ok(signalsMissed.length && signalsMissed.every((n) => n.type === 'item' && ['partial', 'zero'].includes(String(n.item.status))));
    api.coverage.setFilter({});
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T14 toggle coverage lists the signals and what each bit did', async () => {
    const entry = await api.open(uri('docs/example/toggle.json'));
    assert.ok(entry?.opened);
    const run = (await children(api.coverage)).find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    const group = (await lists(api.coverage, run)).find((n) => api.coverage.getTreeItem(n).label === 'Toggle coverage');
    assert.ok(group);
    const rows = await children(api.coverage, group);
    assert.deepEqual(rows.map((n) => [api.coverage.getTreeItem(n).label, api.coverage.getTreeItem(n).description]), [
      ['toggle toggle_demo · toggle.sv:3:9 #0', '1 of 1 bits rose and fell'], ['toggle toggle_demo · toggle.sv:4:15 #0', '2 of 4 bits rose and fell'],
      ['toggle toggle_demo · toggle.sv:5:9 #0', '1 of 1 bits rose and fell'], ['toggle toggle_demo · toggle.sv:6:9 #0', '0 of 1 bits rose and fell'],
      ['toggle toggle_demo · toggle.sv:7:15 #0', 'Unmeasured (unpacked)'], ['toggle toggle_demo · toggle.sv:8:8 #0', 'Unmeasured (non-integral)']]);
    const text = (await showDetails(rows[1])).getText();
    assert.match(text, /Never rose: 3\nNever fell: 3:2\n/);
    assert.match(text, /\n  2 \|    1 \|    0\n/);
    api.coverage.setFilter({ kind: 'toggle' });
    await until('only signals pass the filter', async () => {
      const [lines, signals] = await lists(api.coverage, run);
      return (await children(api.coverage, lines))[0]?.type === 'message' && (await children(api.coverage, signals)).length === 6 || undefined;
    });
    api.coverage.setFilter({});
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T14 keep supported measurements when the other definition is unknown', async () => {
    const uriCopy = uri('definitions.json');
    const file = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(uri('docs/example/coverage.json'))).toString());
    file.definitions = 'functional-99';
    await vscode.workspace.fs.writeFile(uriCopy, Buffer.from(JSON.stringify(file)));
    const entry = await api.open(uriCopy);
    assert.ok(entry?.opened);
    const run = (await children(api.coverage)).find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    const summary = () => Object.fromEntries(api.runs.getChildren(run)
      .flatMap((n) => n.type === 'field' ? [[n.label, n.value]] : []));
    assert.equal(summary()['Functional coverage'], 'Unsupported functional definitions (functional-99)');
    assert.equal(summary()['Line points'], 'Executed 9 · zero count 1 · unmeasured 1');
    const groups = await lists(api.coverage, run);
    assert.deepEqual(groups.map((g) => api.coverage.getTreeItem(g).label), ['Code coverage']);
    const rows = await until('supported code rows', async () => {
      const list = await children(api.coverage, groups[0]);
      return list.length === 13 ? list : undefined;
    });
    assert.match((await showDetails(rows[5])).getText(), /definitions.json#code.points\[5\]/);
    file.definitions = 'functional-1';
    file.code.definitions = 'code-99';
    await vscode.workspace.fs.writeFile(uriCopy, Buffer.from(JSON.stringify(file)));
    await until('updated definitions', () => entry.state === 'changed' ? true : undefined);
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    assert.equal(summary()['Code coverage'], 'Unsupported code definitions (code-99)');
    assert.equal(summary()['Line points'], undefined);
    assert.equal(summary()['Functional coverage'], undefined);
    const restored = await lists(api.coverage, run);
    assert.deepEqual(restored.map((g) => api.coverage.getTreeItem(g).label), ['Functional bins']);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T13 and T40 saved inspect output has a separate tree with typed instance details', async () => {
    const entry = await api.open(uri('docs/example/design.json'));
    assert.equal(entry?.opened?.kind, 'design');
    assert.ok(entry);
    const [run] = await children(api.design);
    assert.equal(run.type, 'run');
    const top = await until('design root', async () => (await children(api.design, run)).find((n) => n.type === 'item'));
    assert.equal(api.design.getTreeItem(top).label, 'demo');
    assert.equal(api.design.getTreeItem(top).collapsibleState, vscode.TreeItemCollapsibleState.Collapsed);
    const nodes = await until('children of demo', async () => {
      const items = await children(api.design, top);
      return items.length === 3 ? items : undefined;
    });
    assert.deepEqual(itemLabels(nodes), ['demo.link', 'demo.\\child.0 ', 'demo.h']);
    assert.equal(api.design.getTreeItem(nodes[1]).label, '\\child.0 ');
    assert.match(api.design.getTreeItem(nodes[1]).accessibilityInformation?.label ?? '', /module · leaf · 6 ports · 2 parameters/);
    const doc = await showDetails(nodes[1]);
    assert.match(doc.getText(), /packed \[31:16\]/);
    assert.match(doc.getText(), /packed \[0:7\]/);
    assert.match(doc.getText(), /packed \[2:0\]\[3:1\] · unpacked \[4:5\]/);
    assert.match(doc.getText(), /MASK = 4'b10xz/);
    assert.match(doc.getText(), /N = 32'b0+10000  \(16\)  ·  override=assignment/);
    await vscode.commands.executeCommand('kirimasim.goToSource', nodes[1]);
    assert.equal(vscode.window.activeTextEditor?.document, doc);
    await assert.rejects(api.compareKeys([{ runKey: entry.key, itemId: 'p3' }]));
    const holes = await showDetails(nodes[2]);
    assert.match(holes.getText(), /^#1  null$/m);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
    assert.deepEqual(await children(api.design), []);
    assert.deepEqual(await children(api.design, top), []);
  });

  await step('P14 M1 draw one hierarchy level at a time and follow a node to the recorded source', async () => {
    const source = uri('test/fixtures/schematic.sv');
    const original = await vscode.workspace.fs.readFile(source);
    const outputs: vscode.Uri[] = [];
    const notices: string[] = [];
    let top = 'accumulator';
    const jobs = new Jobs(api.services, async (output) => { outputs.push(output); }, {
      showOpenDialog: async () => [source],
      showInputBox: async () => top,
      showQuickPick: async (items, options) => {
        assert.equal(options.title, 'Select what to inspect');
        return items[1];
      },
      showWarningMessage: async (message, _options, ...buttons) => {
        notices.push(message);
        return buttons[0];
      },
    });
    const drawn = (work: () => unknown) => drawnBy(api, work);
    let entry: RunEntry | undefined;
    try {
      await jobs.launch('inspect');
      assert.equal(outputs.length, 1);
      entry = await api.open(outputs[0]);
      const run = (await children(api.design)).find((n) => n.type === 'run' && n.entry === entry);
      assert.ok(entry && run);
      const root = await until('schematic root', async () => (await children(api.design, run)).find((n) => n.type === 'item'));
      assert.equal(api.design.getTreeItem(root).contextValue, 'item.schematic');
      const first = await drawn(() => vscode.commands.executeCommand('kirimasim.openSchematic', root));
      assert.deepEqual([first.type, first.nodes, first.edges], ['drawn', 20, 24], first.reason);
      const graph = () => api.schematic.current?.data.graph.nodes ?? [];
      const index = (name: string) => graph().findIndex((n) => n.name === name);

      await api.schematic.receive({ type: 'source', node: graph().findIndex((n) => n.name === 'held' && n.kind === 'latch') });
      const editor = await until('source of the node', () => vscode.window.visibleTextEditors.find((e) =>
        e.document.uri.scheme === 'kirimasim-detail' && e.document.uri.path === '/test/fixtures/schematic.sv'));
      assert.equal(editor.document.getText(), Buffer.from(original).toString());
      assert.match(editor.document.lineAt(editor.selection.start.line).text, /always_latch/);

      // Revealing the panel again would take the focus from the element that has it in the page.
      const { panel } = api.schematic as unknown as { panel: vscode.WebviewPanel };
      const reveal = panel.reveal;
      let reveals = 0;
      panel.reveal = (...where) => {
        reveals++;
        reveal.apply(panel, where);
      };
      const second = await drawn(() => api.schematic.receive({ type: 'open', node: index('half[0].add') }));
      assert.equal(second.type, 'drawn');
      assert.deepEqual(api.schematic.current?.data.path.map((s) => s.label), ['accumulator', 'half[0].add']);
      const back = await drawn(() => api.schematic.receive({ type: 'up', index: 0 }));
      assert.deepEqual([back.type, back.itemId], ['drawn', first.itemId]);
      assert.equal(reveals, 0);
      await drawn(() => vscode.commands.executeCommand('kirimasim.openSchematic', root));
      assert.equal(reveals, 1);
      // Whatever the page sends, only nodes and steps of the drawing lead anywhere.
      for (const message of [undefined, 'open', { type: 'open', node: 999 }, { type: 'open', node: index('clk') },
        { type: 'up', index: -1 }, { type: 'source', node: 'clk' }, { type: 'drawn', request: -1 }]) {
        await api.schematic.receive(message);
      }
      assert.equal(api.schematic.current?.itemId, first.itemId);

      await vscode.workspace.fs.writeFile(source, Buffer.concat([original, Buffer.from('// changed\n')]));
      await until('changed RTL', () => entry?.state === 'changed' || undefined);
      const shown = api.schematic.current;
      await api.schematic.receive({ type: 'open', node: index('half[0].add') });
      assert.equal(api.schematic.current, shown);
      assert.notEqual(api.design.getTreeItem(root).contextValue, 'item.schematic');

      top = 'old';
      await jobs.launch('inspect');
      assert.equal(outputs.length, 1);
    } finally {
      jobs.dispose();
      await vscode.workspace.fs.writeFile(source, original);
      if (entry) {
        await vscode.commands.executeCommand('kirimasim.closeResults', { type: 'run', view: 'kirimasim.design', entry });
      }
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    }
    assert.equal(api.schematic.current, undefined);
  });

  await step('T12 a source whose name kirimasim takes as a pattern is refused before the confirmation', async () => {
    const source = uri('patterns/ga?e.sv');
    await vscode.workspace.fs.writeFile(source, Buffer.from('module gate; endmodule\n'));
    const [asked, warned]: string[][] = [[], []];
    const outputs: vscode.Uri[] = [];
    const jobs = new Jobs(api.services, async (output) => { outputs.push(output); }, {
      showOpenDialog: async () => [source],
      showInputBox: async () => 'gate',
      showQuickPick: async (items) => items[0],
      showWarningMessage: async (message, _options, ...buttons) => {
        asked.push(message);
        return buttons[0];
      },
    });
    const original = vscode.window.showWarningMessage;
    Object.assign(vscode.window, { showWarningMessage: async (message: string) => { warned.push(message); } });
    try {
      await jobs.launch('inspect');
      await jobs.launch('simulation');
    } finally {
      Object.assign(vscode.window, { showWarningMessage: original });
      jobs.dispose();
      await vscode.workspace.fs.delete(uri('patterns'), { recursive: true });
    }
    assert.deepEqual([asked, outputs], [[], []]);
    assert.equal(warned.length, 2);
    for (const message of warned) {
      assert.match(message, /^kirimasim takes patterns\/ga\?e\.sv as a pattern and would read other files\. Rename/);
    }
  });

  await step('SPICE-01–03, T45 and T51 draw a netlist, follow a selection both ways and update at each save', async () => {
    const { spice } = api;
    const [netlist, included] = [uri('spice/top.sp'), uri('spice/lib/buf.inc')];
    const originals = await Promise.all([netlist, included].map((file) => vscode.workspace.fs.readFile(file)));
    const drawn = (work: () => unknown) => new Promise<SpiceDrawn>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the netlist was not drawn')), 30_000);
      const done = spice.onDidEnd((result) => {
        clearTimeout(timer);
        done.dispose();
        resolve(result);
      });
      void work();
    });
    const trail = () => spice.current?.level?.trail.map((s) => s.name);
    const send = (message: object) => spice.receive({ request: spice.current?.request, ...message });
    const replace = async (file: vscode.Uri, from: string, to: string) => {
      const doc = await vscode.workspace.openTextDocument(file);
      const at = doc.positionAt(doc.getText().indexOf(from));
      const change = new vscode.WorkspaceEdit();
      change.replace(file, new vscode.Range(at, at.translate(0, from.length)), to);
      assert.ok(await vscode.workspace.applyEdit(change));
      return doc;
    };
    const { approve } = spice;
    const asked: string[] = [];
    let answer = false;
    spice.approve = async (_folder, plan) => {
      asked.push(plan.path);
      return answer;
    };
    try {
      const doc = await vscode.workspace.openTextDocument(netlist);
      assert.equal(doc.languageId, 'spice');
      await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One, preview: false });
      await vscode.commands.executeCommand('kirimasim.openSpiceSchematic', netlist);
      assert.deepEqual([asked, spice.current], [['spice/top.sp'], undefined], 'nothing is shown without the answer');
      answer = true;
      const first = await drawn(() => vscode.commands.executeCommand('kirimasim.openSpiceSchematic', netlist));
      assert.deepEqual([first.type, first.symbols], ['drawn', 4], first.reason);
      await drawn(() => vscode.commands.executeCommand('kirimasim.openSpiceSchematic', netlist));
      assert.equal(asked.length, 2, 'the answer is kept');

      const place = (text: string, more = 0) => doc.positionAt(doc.getText().indexOf(text) + more);
      const editor = await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One, preview: false });
      editor.selection = new vscode.Selection(place('X2 mid', 3), place('X2 mid', 3));
      await until('the terminal at the cursor', () => spice.current?.selection);
      assert.deepEqual(spice.current?.selection, { element: 2, terminal: 0 });
      await send({ type: 'select', selection: { net: 'out' } });
      assert.deepEqual(spice.current?.selection, { net: 'out' });
      // Whatever the page sends, only what is on the sheet can be selected or opened.
      const { current } = spice;
      for (const message of [undefined, 'select', { type: 'select', selection: { net: 'nowhere' } }, { type: 'select', selection: { element: 9 } },
        { type: 'select', selection: { element: 0 }, request: -1 }, { type: 'open', element: 0 }, { type: 'open', element: 'X1' }, { type: 'up', index: 0 }]) {
        await (typeof message === 'object' ? send(message) : spice.receive(message));
      }
      assert.deepEqual([spice.current, spice.current?.selection], [current, { net: 'out' }]);

      await drawn(() => send({ type: 'open', element: 1 }));
      assert.deepEqual(trail(), ['top.sp', 'X1']);
      await send({ type: 'select', selection: { element: 1 } });
      await send({ type: 'goto' });
      const body = await until('the included file', () => vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === included.toString()));
      assert.equal(body.document.lineAt(body.selection.active.line).text, 'C1 b 0 1p');

      const edited = await replace(included, 'C1 b 0 1p', 'C1 b 0 1p\nR2 b 0 1meg');
      assert.equal(spice.current?.level?.sheet.elements.length, 2, 'an edit that is not saved changes no drawing');
      const updated = await drawn(() => edited.save());
      assert.deepEqual([updated.type, trail(), spice.current?.level?.sheet.elements.length, spice.current?.selection],
        ['drawn', ['top.sp', 'X1'], 3, { element: 1 }]);

      await (await replace(included, 'R2 b 0 1meg', 'Z2 b 0 1meg')).save();
      const [problem] = await until('the problem', () => {
        const all = vscode.languages.getDiagnostics(included);
        return all.length ? all : undefined;
      });
      assert.deepEqual([problem.message, problem.range.start.line], ["cannot read 'Z2'", 3]);
      assert.equal(spice.current?.level?.sheet.elements.length, 3, 'the last good drawing stays');
      await replace(included, 'Z2 b 0 1meg', 'R2 b 0 1meg');
      await drawn(() => edited.save());
      assert.equal(vscode.languages.getDiagnostics(included).length, 0);

      // Another program is not started by a save.
      const program = vscode.Uri.file(vscode.workspace.getConfiguration('kirimasim').get<string>('spicePath')!);
      const bytes = await vscode.workspace.fs.readFile(program);
      await vscode.workspace.fs.writeFile(program, Buffer.concat([bytes, Buffer.from('# changed\n')]));
      try {
        await (await replace(included, '1meg', '2meg')).save();
        await until('the note on the program', () => (spice as unknown as { note?: string }).note);
        assert.equal(asked.length, 2);
        assert.equal(spice.current?.level?.circuit.elements[2].value?.text, '1meg');
      } finally {
        await vscode.workspace.fs.writeFile(program, bytes);
      }
    } finally {
      spice.approve = approve;
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await Promise.all([netlist, included].map((file, i) => vscode.workspace.fs.writeFile(file, originals[i])));
    }
    assert.equal(spice.current, undefined);
  });

  await step('SPICE-04, T41 and T51 show the waveforms of a result, and ask before a changed file is read again', async () => {
    const { waves } = api;
    const file = uri('spice/waves/step.raw');
    const original = await vscode.workspace.fs.readFile(file);
    // A panel can draw again when its size changes, so each wait names the panels that it does not mean.
    const drawn = (what: string, work: () => unknown, ...others: unknown[]) => new Promise<WavesDrawn>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`not drawn: ${what}`)), 30_000);
      const done = waves.onDidDraw((drawing) => {
        if (others.includes(drawing.panel)) { return; }
        clearTimeout(timer);
        done.dispose();
        resolve(drawing);
      });
      void work();
    });
    try {
      const first = await drawn('the file', () => vscode.commands.executeCommand('kirimasim.openSpiceWaveform', file));
      const { panel } = first;
      assert.deepEqual([first.plot, first.signals, first.begin, first.end], [0, ['v(in)', 'v(out)'], 0, 4e-3]);
      assert.deepEqual(panel.files.map((f) => [f.path, f.size]), [['spice/waves/step.raw', original.length]]);
      await vscode.commands.executeCommand('kirimasim.openSpiceWaveform', file);
      assert.deepEqual(waves.open, [panel], 'a file has one panel');
      const more = await drawn('one more signal', () => panel.add(['v(nowhere)'], ['I(V1)'], ['v(out)']));
      assert.deepEqual(more.signals, ['v(in)', 'v(out)', 'i(v1)']);

      // Whatever the page sends, it reads only signals of the files that the panel holds.
      const zero = Buffer.alloc(8).toString('base64');
      for (const message of [undefined, 'plot', { type: 'plot', plot: 7 }, { type: 'plot', plot: '0' }, { type: 'read', plot: 0, items: [['v(in)', 'value']], begin: zero, end: zero, columns: 9, log: false },
        { type: 'read', plot: 0, items: [[0, 'value']], begin: '../x', end: zero, columns: 9, log: false }, { type: 'at', plot: 0, cursor: 'A', signals: [-1], parts: ['value'], x: zero, branch: 0 },
        { type: 'plot', plot: 0, request: -1 }]) {
        await panel.receive(typeof message === 'object' ? { request: 1, ...message } : message);
      }
      assert.deepEqual(waves.open, [panel]);

      const text = Buffer.from(original).toString();
      await vscode.workspace.fs.writeFile(file, Buffer.from(text.slice(0, text.lastIndexOf(' 5\t')).replace(/v\(out\)/, 'v(end)')));
      await until('the note on the changed file', () => (panel as unknown as { stale?: string }).stale);
      const again = await drawn('the changed file', () => panel.load());
      assert.deepEqual([again.panel, again.signals, again.end], [panel, ['v(in)', 'i(v1)'], 3e-3], 'the signals that are still there stay');

      const table = await drawn('the table', () => vscode.commands.executeCommand('kirimasim.openSpiceWaveform', uri('spice/waves/pole_ac.csv')), panel);
      assert.deepEqual([table.signals, table.begin, table.end], [['v(in)', 'v(out)'], 1, 1e4]);
      assert.equal(waves.open.length, 2);
      // A file that is no result opens a panel with the reason.
      await vscode.commands.executeCommand('kirimasim.openSpiceWaveform', uri('spice/top.sp'));
      assert.ok((waves.open.at(-1) as unknown as { error?: string }).error);
    } finally {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await vscode.workspace.fs.writeFile(file, original);
    }
    await until('the panels are closed', () => !waves.open.length);
  });

  await step('SPICE-03, SPICE-05 and T51 run a netlist and lead from its waveforms to the schematic and back', async () => {
    const { spice, waves } = api;
    const [netlist, included] = [uri('spice/run.sp'), uri('spice/lib/buf.inc')];
    const original = await vscode.workspace.fs.readFile(included);
    const text = 'Two buffers\n.include lib/buf.inc\nV1 in 0 5\nX1 in mid buf\nX2 mid out buf\nR1 out 0 1k\n* write\n.op\n.tran 1m 4m\n.ac dec 1 1 100\n.end\n';
    await vscode.workspace.fs.writeFile(netlist, Buffer.from(text));
    const before = new Set(api.registry.all());
    const runs = () => api.registry.all().filter((entry) => !before.has(entry) && entry.opened?.operation === 'spice');
    const details: string[] = [];
    let answer = true;
    const jobs = new Jobs(api.services, async () => assert.fail('a run of kirimaspice has a record, but no result of kirimasim'), {
      showOpenDialog: async () => undefined, showInputBox: async () => undefined, showQuickPick: async () => undefined,
      showWarningMessage: async (message, options, ...items) => {
        details.push(`${message}\n${options.detail}`);
        return answer ? items.at(-1) : undefined;
      },
    });
    Object.assign(jobs, api.spiceRuns);
    const drawn = (what: string, work: () => unknown, ...others: unknown[]) => new Promise<WavesDrawn>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`not drawn: ${what}`)), 60_000);
      const done = waves.onDidDraw((drawing) => {
        if (others.includes(drawing.panel)) { return; }
        clearTimeout(timer);
        done.dispose();
        resolve(drawing);
      });
      void work();
    });
    const send = (message: object) => spice.receive({ request: spice.current?.request, ...message });
    const { approve } = spice;
    spice.approve = async () => true;
    const original_ = vscode.window.showWarningMessage;
    const warned: string[] = [];
    Object.assign(vscode.window, { showWarningMessage: async (message: string) => { warned.push(message); } });
    try {
      const doc = await vscode.workspace.openTextDocument(included);
      const edit = new vscode.WorkspaceEdit();
      edit.insert(included, new vscode.Position(0, 0), '* unsaved\n');
      assert.ok(await vscode.workspace.applyEdit(edit));
      answer = false;
      await jobs.runSpice(netlist);
      assert.match(details[0], /kirimaspice\?[^]*spice\/run\.sp[^]*--raw-binary-out=waves\.raw[^]*Unsaved edits in "?spice\/lib\/buf\.inc/, 'every unsaved file of the folder may be an included one');
      assert.deepEqual([runs(), waves.open], [[], []], 'nothing starts without the answer');
      await doc.save();
      answer = true;

      const first = await drawn('the run', () => jobs.runSpice(netlist));
      const [entry] = runs();
      const { result } = first.panel;
      assert.deepEqual([first.signals, first.end, result.netlist], [['v(in)', 'v(mid)', 'v(out)'], 4e-3, 'spice/run.sp'], 'the operating point comes first in the file, but has no axis');
      assert.deepEqual(result.paths, ['waves.raw', 'waves_ac.csv'].map((name) => `${entry.path}/${name}`));
      assert.deepEqual(Object.keys(result.read!), ['spice/run.sp', 'spice/lib/buf.inc']);
      assert.deepEqual([entry.opened?.state, entry.opened?.recordedExitCode, entry.opened?.sourcesVerified], ['finished', 0, true]);
      const names = (await vscode.workspace.fs.readDirectory(uri('spice'))).map(([name]) => name);
      assert.ok(!names.some((name) => /^(waves.*\.(raw|csv|ssf)|extra\.raw)$/.test(name)), 'nothing is written beside the netlist');

      // From a signal to the schematic, which is opened for it, and back
      await first.panel.receive({ request: 1, type: 'goto', plot: 1, name: 'v(mid)' });
      await until('the net in the schematic', () => spice.current?.selection);
      assert.deepEqual([spice.current?.path, spice.current?.selection], ['spice/run.sp', { net: 'mid' }]);
      await first.panel.receive({ request: 1, type: 'goto', plot: 1, name: 'v(nowhere)' });
      await until('the word on the unknown name', () => warned.find((message) => message.includes('v(nowhere)')));
      await send({ type: 'open', element: 1 });
      await send({ type: 'select', selection: { net: 'b' } });
      const back = await drawn('the port of the instance', () => send({ type: 'wave' }));
      assert.deepEqual([back.panel, back.signals], [first.panel, ['v(in)', 'v(mid)', 'v(out)']], 'the port b of X1 is the net mid');
      await first.panel.receive({ request: 1, type: 'goto', plot: 1, name: 'v(out)' });
      await until('the net of the top level', () => spice.current?.level?.trail.length === 1);
      assert.deepEqual(spice.current?.selection, { net: 'out' });

      // The values of the run on the schematic: those of the operating point, and then those at cursor A
      const valued = (what: string, work: () => unknown) => new Promise<SpiceDrawn>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`no values: ${what}`)), 60_000);
        const done = spice.onDidEnd((result) => {
          if (result.type !== 'valued') { return; }
          clearTimeout(timer);
          done.dispose();
          resolve(result);
        });
        void work();
      });
      const read = async () => {
        const { level } = spice.current!;
        const got = await spice.readValues(spice.current!, level!.quantities(), false);
        assert.ok(typeof got === 'object', String(got));
        const numbers = (value: string) => [...new Float64Array(Uint8Array.from(Buffer.from(value, 'base64')).buffer)];
        return { ...got, x: numbers(got.x)[0], nets: Object.fromEntries(got.nets.map(([net, value]) => [net, numbers(value)])) };
      };
      // What the file holds: v(in), v(mid) and v(out) behind the time, in the points of the second plot
      const raw = Buffer.from(await vscode.workspace.fs.readFile(uri(result.paths[0])));
      const points = raw.subarray(raw.lastIndexOf('Binary:\n') + 8);
      const held = (index: number) => Object.fromEntries(['in', 'mid', 'out'].map((net, k) => [net, [points.readDoubleLE(32 * index + 8 * (k + 1))]]));
      await send({ type: 'values', on: true });
      (spice as unknown as { panel: vscode.WebviewPanel }).panel.dispose();
      const start = await valued('the first ones', () => spice.open(netlist)); // A panel that is opened again goes on with them.
      assert.deepEqual([start.values, start.missing], [4, 0], 'three nets, of which the supply is named at two pins. The program of the test records no currents');
      const first_ = await read();
      assert.deepEqual([first_.plot, first_.axis, first_.cursor, Object.keys(first_.nets)], ['Operating Point', undefined, false, ['in', 'mid', 'out']]);
      const at = (x: number) => first.panel.receive({ request: 1, type: 'at', plot: 1, cursor: 'A', signals: [0], parts: ['value'], x: Buffer.from(Float64Array.of(x).buffer).toString('base64'), branch: 0 });
      for (const index of [3, 1]) {
        await valued(`point ${index}`, () => at(index * 1e-3));
        const { plot, x, cursor, nets } = await read();
        assert.deepEqual([plot, x, cursor, nets], ['Transient Analysis', points.readDoubleLE(32 * index), true, held(index)], 'every bit is that of the file');
      }
      // In the body of an instance the names are others, and the cursor stays.
      const inside = await valued('the body of X2', () => send({ type: 'open', element: 2 }));
      assert.ok(inside.values! > 0);
      assert.deepEqual((await read()).nets, { a: held(1).mid, b: held(1).out });
      await valued('without the cursor', () => first.panel.receive({ request: 1, type: 'left', plot: 1 }));
      assert.equal((await read()).plot, 'Operating Point');
      await send({ type: 'up', index: 0 });

      // After an edit the netlist is another one, and the old waveforms no longer belong to it.
      await vscode.workspace.fs.writeFile(included, Buffer.from('.subckt buf a b\nR1 a b 200\n.ends\n'));
      await spice.open(netlist);
      assert.match(String(await spice.readValues(spice.current!, spice.current!.level!.quantities(), false)), /changed since its last run/, 'and neither do its values');
      const count = warned.length;
      await send({ type: 'select', selection: { net: 'out' } });
      await send({ type: 'wave' });
      await first.panel.receive({ request: 1, type: 'goto', plot: 1, name: 'v(out)' });
      await until('two warnings', () => warned.length >= count + 2);
      assert.match(warned[count], /changed since its last run/);
      assert.match(warned[count + 1], /does not show the files that this run read/);

      // The new run has a panel of its own, and the record leads to it again.
      let second!: WavesDrawn;
      await valued('those of the second run', async () => { second = await drawn('the second run', () => jobs.runSpice(netlist), first.panel); });
      await until('the second run', () => second);
      assert.equal(waves.open.length, 2);
      second.panel.panel.dispose();
      const node = await until('the waveform of the record', async () => {
        const run = (await children(api.runs)).find((n) => n.type === 'run' && n.entry === runs()[1]);
        return run && (await children(api.runs, run)).find((n) => n.type === 'output' && !n.streamId);
      });
      const again = await drawn('the waveform of the record', () => vscode.commands.executeCommand('kirimasim.openRunOutput', node), first.panel);
      assert.deepEqual(again.signals, second.signals);

      // A file that is not the one of the record is not shown as its waveform.
      again.panel.panel.dispose();
      const wave = uri(`${runs()[1].path}/waves.raw`);
      await vscode.workspace.fs.writeFile(wave, await vscode.workspace.fs.readFile(uri('spice/waves/step.raw')));
      await vscode.commands.executeCommand('kirimasim.openRunOutput', node);
      assert.match((waves.open.at(-1) as unknown as { error?: string }).error ?? '', /is not the file that the run wrote/);
    } finally {
      Object.assign(vscode.window, { showWarningMessage: original_ });
      spice.approve = approve;
      await send({ type: 'values', on: false });
      jobs.dispose();
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await vscode.workspace.fs.writeFile(included, original);
      await vscode.workspace.fs.delete(netlist);
    }
    await until('the panels are closed', () => !waves.open.length && !spice.current);
  });

  await step('S5 a transistor leads to its operating value, and a confirmed new run records it', async () => {
    const { spice, waves } = api;
    const file = uri('spice/transistor.sp');
    const text = 'Transistor\n.model N NMOS\nM1 d g 0 0 N\n.op\n.ac dec 1 1 100\n.end\n';
    await vscode.workspace.fs.writeFile(file, Buffer.from(text));
    const details: string[] = [];
    const jobs = new Jobs(api.services, async () => assert.fail('a SPICE run opens its own record'), {
      showOpenDialog: async () => undefined, showInputBox: async () => undefined, showQuickPick: async () => undefined,
      showWarningMessage: async (_message, options, ...items) => { details.push(options.detail ?? ''); return items.at(-1); },
    });
    Object.assign(jobs, api.spiceRuns);
    const { approve, showWaveform } = spice;
    const { record } = waves;
    const send = (message: object) => spice.receive({ request: spice.current?.request, ...message });
    spice.approve = async () => true;
    try {
      await jobs.runSpice(file, false, undefined, ['@m1[gm]']);
      const panel = await until('the first transistor run', () => waves.open.find((p) => p.source && !p.result.live));
      await spice.open(file);
      await send({ type: 'values', on: true });
      await send({ type: 'select', selection: { element: 0 } });
      const read = async () => {
        const shown = spice.current!;
        const got = await spice.readValues(shown, shown.level!.quantities(shown.selection), false);
        assert.ok(typeof got === 'object', String(got));
        return Object.fromEntries(got.operating.map(({ parameter, value }) => [parameter, value && Buffer.from(value, 'base64').readDoubleLE()]));
      };
      assert.deepEqual([(await read()).gm, (await read()).vth], [12, undefined]);
      const asked: string[][][] = [];
      spice.showWaveform = async (shown, groups) => { asked.push(groups); await showWaveform(shown, groups); };
      await send({ type: 'operating', element: 1, parameter: 'gm' });
      await send({ type: 'operating', element: 0, parameter: 'gm] --set=bad' });
      await send({ type: 'operating', element: 0, parameter: 'vth' });
      assert.deepEqual(asked, [[['v(@m1[vth])']]]);
      await until('the operating point instead of the AC plot', () => panel.place?.plot === 0);
      waves.record = async (result, signal) => jobs.runSpice(file, false, result.set, [...result.probe ?? [], signal]);
      await panel.receive({ request: 1, type: 'record' });
      assert.match(details[1], /Also recorded  @m1\[gm\], @m1\[vth\]/);
      assert.deepEqual([(await read()).gm, (await read()).vth], [12, 16]);
      assert.equal(Buffer.from(await vscode.workspace.fs.readFile(file)).toString(), text);
    } finally {
      Object.assign(spice, { approve, showWaveform });
      waves.record = record;
      await send({ type: 'values', on: false });
      jobs.dispose();
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await vscode.workspace.fs.delete(file);
    }
    await until('the transistor panels are closed', () => !waves.open.length && !spice.current);
  });

  await step('SPICE-06, SPICE-07 and T47 pause a run, go on step by step, and keep its points after a stop', async () => {
    const { waves } = api;
    const netlist = uri('spice/paused.sp');
    await vscode.workspace.fs.writeFile(netlist, Buffer.from('RC\nV1 in 0 1\nR1 in out 1k\nC1 out 0 1u\n.op\n.tran 1m 4m\n.end\n'));
    const before = new Set(api.registry.all());
    const runs = () => api.registry.all().filter((entry) => !before.has(entry) && entry.opened?.operation === 'spice');
    const details: string[] = [];
    const inputs: vscode.InputBoxOptions[] = [];
    let typed: string | undefined;
    const jobs = new Jobs(api.services, async () => undefined, {
      showOpenDialog: async () => undefined, showQuickPick: async () => assert.fail('one run needs no choice'),
      showInputBox: async (options) => { inputs.push(options); return typed; },
      showWarningMessage: async (_message, options, ...items) => { details.push(options.detail ?? ''); return items.at(-1); },
    });
    Object.assign(jobs, api.spiceRuns);
    /** Waits for a drawing that fits. */
    const drawn = (what: string, work: () => unknown, fits: (drawing: WavesDrawn) => unknown = () => true) => new Promise<WavesDrawn>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`not drawn: ${what}`)), 60_000);
      const done = waves.onDidDraw((drawing) => {
        if (!fits(drawing)) { return; }
        clearTimeout(timer);
        done.dispose();
        resolve(drawing);
      });
      void work();
    });
    const points = ({ panel }: WavesDrawn) => panel.source?.opened.plots[1]?.points;
    /** What a click on the button of the page does. */
    const click = (panel: WavesDrawn['panel'], action: string) => panel.receive({ request: (panel as unknown as { request: number }).request, type: 'control', action });
    /** One step, with its point drawn and the run paused again: the point can be drawn before the word of the pause comes. */
    const stepped = async (panel: WavesDrawn['panel'], count: number) => {
      await drawn('one step', () => click(panel, 'step'), (drawing) => drawing.panel === panel && points(drawing) === count);
      await until('the pause after the step', () => panel.result.live?.control.state === 'paused' && panel.result.live.control.points === count);
    };
    try {
      await vscode.window.showTextDocument(netlist);
      let run!: Promise<void>;
      const first = await drawn('the first point', () => { run = jobs.runSpice(netlist, true); });
      const { panel } = first;
      assert.match(details[0], /pauses at the first point[^]*keeps the points/);
      assert.deepEqual([first.plot, first.begin, first.end, points(first)], [1, 0, 4e-3, 1], 'the panel has room for the whole transient');
      assert.deepEqual([panel.result.live?.control.state, panel.result.live?.control.reason, panel.panel.active, vscode.window.activeTextEditor?.document.uri.toString()],
        ['paused', 'start', false, netlist.toString()], 'and leaves the focus in the netlist');
      await stepped(panel, 2);
      typed = '3m';
      await drawn('up to 3 ms', () => click(panel, 'until'), (drawing) => points(drawing) === 4);
      await until('the pause at 3 ms', () => panel.result.live?.control.reason === 'until');
      const { validateInput, prompt } = inputs[0];
      assert.match(prompt!, /1 ms/, 'where the run stood');
      assert.deepEqual([await validateInput!('2m'), !!await validateInput!('1m'), !!await validateInput!('soon')], [undefined, true, true]);
      typed = '1m';
      await click(panel, 'pace');
      await until('the limit of the pace', () => panel.result.live?.control.pace === 1e-3);
      typed = '';
      await click(panel, 'pace');
      await until('no limit', () => panel.result.live?.control.pace === undefined);
      typed = undefined;
      await click(panel, 'until'); // The user leaves the question.
      assert.equal(panel.result.live?.control.points, 4);
      const last = await drawn('the end', () => click(panel, 'run'), ({ panel: { result } }) => !result.live);
      await run;
      assert.deepEqual([last.panel === panel, points(last), waves.open.length], [true, 5, 1], 'the panel stays the same');
      assert.deepEqual([Object.keys(panel.result.read ?? {}), Object.keys(panel.result.written ?? {}).length], [['spice/paused.sp'], 1], 'and has the links of the record now');

      const second = await drawn('the second run', () => { run = jobs.runSpice(netlist, true); }, (drawing) => drawing.panel !== panel);
      await stepped(second.panel, 2);
      await click(panel, 'run');
      await jobs.control('run', panel.result.run);
      assert.deepEqual([second.panel.result.live?.control.state, second.panel.result.live?.control.points], ['paused', 2], 'the panel of an ended run leaves this one alone');
      const stopped = await drawn('what the stop leaves', () => click(second.panel, 'stop'), ({ panel: { result } }) => result === second.panel.result && !result.live);
      await run;
      assert.deepEqual([points(stopped), stopped.end], [2, 1e-3]);
      assert.deepEqual([runs().at(-1)?.opened?.state, second.panel.result.paths], ['cancelled', [`${runs().at(-1)!.path}/waves.raw`]]);

      // Without the extension the program ends, and its points stay.
      const third = await drawn('the third run', () => { run = jobs.runSpice(netlist, true); }, (drawing) => ![panel, second.panel].includes(drawing.panel));
      await stepped(third.panel, 2);
      const { client } = third.panel.source!;
      jobs.dispose();
      await run;
      assert.deepEqual([third.panel.result.live, third.panel.source?.client === client], [undefined, true]);
      const record = uri(`${third.panel.result.run}/completion.json`);
      await until('the record', async () => vscode.workspace.fs.stat(record).then(() => true, () => false));
      const again = await drawn('the file', () => third.panel.receive({ request: (third.panel as unknown as { request: number }).request, type: 'reload' }), (drawing) => drawing.panel === third.panel);
      assert.equal(points(again), 2);
    } finally {
      jobs.dispose();
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await vscode.workspace.fs.delete(netlist);
    }
    await until('the panels are closed', () => !waves.open.length);
  });

  await step('SPICE-08, SPICE-09, T48 and T49 change settings during a run, show where, and run again with them', async () => {
    const { waves } = api;
    const netlist = uri('spice/settings.sp');
    await vscode.workspace.fs.writeFile(netlist, Buffer.from('RC\nV1 in 0 1\nR1 in out 1k\nC1 out 0 1u\n.tran 1m 4m\n.measure tran half 9.19e-07\n.measure tran none x\n.end\n'));
    const before = new Set(api.registry.all());
    const runs = () => api.registry.all().filter((entry) => !before.has(entry) && entry.opened?.operation === 'spice');
    const details: string[] = [];
    /** What the user picks and types, in this order. */
    let steps: Array<string | undefined> = [];
    const jobs = new Jobs(api.services, async () => undefined, {
      showOpenDialog: async () => undefined,
      showQuickPick: async (items) => {
        const step = steps.shift();
        const found = items.find(({ label }) => step !== undefined && label.includes(step));
        assert.ok(step === undefined || found, `${step} is not among ${items.map(({ label }) => label).join(', ')}`);
        return found;
      },
      showInputBox: async () => steps.shift(),
      showWarningMessage: async (_message, options, ...items) => { details.push(options.detail ?? ''); return items.at(-1); },
    });
    Object.assign(jobs, api.spiceRuns);
    const { again, copy } = waves;
    const drawn = (what: string, work: () => unknown, fits: (drawing: WavesDrawn) => unknown) => new Promise<WavesDrawn>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`not drawn: ${what}`)), 60_000);
      const done = waves.onDidDraw((drawing) => {
        if (!fits(drawing)) { return; }
        clearTimeout(timer);
        done.dispose();
        resolve(drawing);
      });
      void work();
    });
    const send = (panel: WavesDrawn['panel'], message: object) => panel.receive({ request: (panel as unknown as { request: number }).request, ...message });
    const changes = (panel: WavesDrawn['panel']) => panel.result.live?.control.changes ?? panel.result.changes;
    try {
      let run!: Promise<void>;
      const { panel } = await drawn('the first point', () => { run = jobs.runSpice(netlist, true); }, () => true);
      await drawn('one step', () => send(panel, { type: 'control', action: 'step' }), ({ panel: { source } }) => source?.opened.plots[0]?.points === 2);
      await until('the pause', () => panel.result.live?.control.state === 'paused' && panel.result.live.control.points === 2);
      assert.doesNotMatch(panel.panel.title, /changed/);
      steps = ['METHOD', 'gear2', 'RELTOL', '1e-4', 'Source or Resistor', 'V1', '2.5', 'Apply 3 Changes'];
      await send(panel, { type: 'control', action: 'set' });
      await until('the change', () => changes(panel)?.length === 1);
      assert.deepEqual(steps, []);
      assert.deepEqual([changes(panel)![0].time, changes(panel)![0].values.map((v) => [v.setting ?? v.element, v.old, v.new])],
        [1e-3, [['METHOD', 'auto', 'gear2'], ['RELTOL', 1e-3, 1e-4], ['V1', 1, 2.5]]]);
      await until('the title', () => /changed during the run/.test(panel.panel.title));
      // Escape changes nothing, and it cannot run again yet.
      steps = ['RELTOL', '1e-5', undefined];
      await send(panel, { type: 'control', action: 'set' });
      await send(panel, { type: 'again' });
      assert.deepEqual([changes(panel)!.length, details.length], [1, 1]);
      await drawn('the end', () => send(panel, { type: 'control', action: 'run' }), ({ panel: { result } }) => !result.live);
      await run;
      assert.equal(changes(panel)?.length, 1, 'the changes stay with the result');
      assert.deepEqual(panel.result.measures?.list.map(({ name, value, error }) => [name, value, error]), [['half', 9.19e-7, undefined], ['none', null, 'No crossing found matching criteria']], 'S5');
      assert.match(panel.panel.title, /changed during the run/);
      const [record] = runs();
      assert.deepEqual((record.opened!.control as { changes: unknown }).changes, changes(panel));
      const file = Buffer.from(await vscode.workspace.fs.readFile(uri(`${record.path}/changes.jsonl`))).toString();
      assert.deepEqual(file.trim().split('\n').map((line) => JSON.parse(line)), changes(panel));

      let copied = ''; // Not into the clipboard of whoever runs this
      waves.copy = async (text) => { copied = text; };
      await send(panel, { type: 'copy' });
      assert.equal(copied, '.options METHOD=gear2 RELTOL=0.0001\n* V1=2.5\n');

      waves.again = (result, given) => { run = jobs.runSpice(uri(result.netlist!), false, given); };
      const second = await drawn('the run with these values', () => send(panel, { type: 'again' }), (drawing) => drawing.panel !== panel && !drawing.panel.result.live);
      await run;
      assert.match(details[1], /METHOD = gear2, RELTOL = 0\.0001, V1 = 2\.5 V/, 'the confirmation names them');
      assert.deepEqual([second.panel.result.set, changes(second.panel)], [{ settings: { METHOD: 'gear2', RELTOL: 1e-4 }, elements: { V1: 2.5 } }, undefined]);
      assert.match(second.panel.panel.title, /other values than in the netlist/);

      // A current that this run lacks is recorded by another one, which keeps the values.
      const recorded = waves.record;
      waves.record = async (result, signal) => { run = jobs.runSpice(uri(result.netlist!), false, result.set, [signal]); };
      try {
        second.panel.add(['i(R1)']);
        const third = await drawn('the run with the current', () => send(second.panel, { type: 'record' }), (drawing) => ![panel, second.panel].includes(drawing.panel) && !drawing.panel.result.live);
        await run;
        assert.match(details[2], /Also recorded {2}i\(r1\)/, 'S5');
        assert.deepEqual([third.panel.result.probe, third.panel.result.set], [['i(r1)'], second.panel.result.set]);
        await drawn('the current', () => third.panel.add(['i(R1)']), ({ panel: shown, signals }) => shown === third.panel && signals.includes('i(r1)'));
      } finally {
        waves.record = recorded;
      }
      const latest = runs().find((entry) => entry !== record)!;
      assert.deepEqual(latest.opened!.set, second.panel.result.set);

      // Opened from their records, both say so again.
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await until('the panels are closed', () => !waves.open.length);
      const from = async (entry: typeof record) =>
        (await drawn('the record', () => api.spiceRuns.showSpice(vscode.workspace.workspaceFolders![0], { output: entry.path } as Preview, {} as Snapshot), ({ panel: { result } }) => result.run === entry.path)).panel;
      const [changed, given] = [await from(record), await from(latest)];
      assert.deepEqual([changes(changed)?.length, /changed during the run/.test(changed.panel.title), given.result.set, /other values/.test(given.panel.title)],
        [1, true, { settings: { METHOD: 'gear2', RELTOL: 1e-4 }, elements: { V1: 2.5 } }, true]);
    } finally {
      Object.assign(waves, { again, copy });
      jobs.dispose();
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await vscode.workspace.fs.delete(netlist);
    }
    await until('the panels are closed', () => !waves.open.length);
  });

  await step('T52 a brief gap in an external layout write keeps the drawing until the next read', async () => {
    const netlist = uri('spice/partial.sp');
    const name = netlist.fsPath + '.layout.json';
    const content = (x: number) => JSON.stringify({ schema: LAYOUT_SCHEMA, circuits: { '': { elements: { R1: { x, y: 0 } } } } });
    writeFileSync(name, content(1));
    const changes: (string | undefined)[] = [];
    const file: LayoutFile = new LayoutFile(netlist, () => changes.push(file.problem));
    try {
      await file.load();
      assert.equal(file.problem, undefined);
      // The watcher may see the empty file first, or coalesce the two writes.
      writeFileSync(name, '');
      await new Promise((resolve) => setTimeout(resolve, 140));
      writeFileSync(name, content(2));
      await until('the completed external layout', () => changes.length || undefined);
      assert.deepEqual(changes, [undefined]);
      assert.ok(file.exists);
      assert.equal(file.problem, undefined);
      writeFileSync(name, '{');
      await until('a persistent layout error', () => file.problem);
      assert.equal(readFileSync(name, 'utf8'), '{');
      unlinkSync(name);
      await until('the deletion of the layout', () => !file.exists || undefined);
      assert.equal(file.problem, undefined);
    } finally {
      file.dispose();
      rmSync(name, { force: true });
    }
  });

  await step('SPICE-12 and T52 keep the places of the symbols in a file beside the netlist, and undo each move', async () => {
    const { spice } = api;
    const [netlist, file] = [uri('spice/top.sp'), uri('spice/top.sp.layout.json')];
    const original = await vscode.workspace.fs.readFile(netlist);
    const drawn = (work: () => unknown) => new Promise<SpiceDrawn>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the netlist was not drawn')), 30_000);
      const done = spice.onDidEnd((result) => {
        clearTimeout(timer);
        done.dispose();
        resolve(result);
      });
      void work();
    });
    const text = async () => Promise.resolve(vscode.workspace.fs.readFile(file)).then((bytes) => Buffer.from(bytes).toString(), () => undefined);
    const line = async (name: string) => (await text())?.split('\n').find((l) => l.includes(`"${name}":`))?.trim();
    const at = (x: number, more: object = {}) => ({ x, y: 0, turn: 0, mirror: false, ...more });
    let step = 0;
    /** As the page sends it: the places of all symbols, with the first one somewhere. */
    const send = (type: string, x?: number) => {
      const { sheet } = spice.current!.level!;
      const places = x === undefined ? undefined : { elements: sheet.elements.map((_, i) => i ? at(100 + 20 * i) : at(x, { turn: 1, mirror: true })), ports: sheet.ports.map((_, i) => at(100 + 20 * i, { y: 30 })) };
      return spice.receive({ request: spice.current?.request, type, step: ++step, places });
    };
    const { approve, approveFile } = spice;
    const asked: string[] = [];
    let answer = false;
    spice.approve = async () => true;
    spice.approveFile = async (_folder, path, name) => {
      asked.push(`${path} ${name}`);
      return answer;
    };
    try {
      assert.equal((await drawn(() => vscode.commands.executeCommand('kirimasim.openSpiceSchematic', netlist))).placed, undefined);
      const [name] = spice.current!.level!.sheet.elements.map((e) => e.name);
      assert.equal((await drawn(() => send('moved', 5))).placed, undefined);
      assert.deepEqual([asked, await text()], [['spice/top.sp spice/top.sp.layout.json'], undefined], 'nothing is written without the answer');
      answer = true;
      await send('moved', 6);
      assert.equal(await line(name), `"${name}": {"x": 6, "y": 0, "turn": 90, "mirror": true},`);
      await send('moved', 7);
      assert.equal(asked.length, 2, 'the file is there, so nothing is asked');
      await send('moved', 0.5);
      assert.match((await line(name))!, /"x": 7,/, 'what is no place on the grid is not taken');
      assert.equal((await drawn(() => send('undo'))).placed, true);
      assert.match((await line(name))!, /"x": 6,/);
      assert.equal((await drawn(() => send('undo'))).placed, undefined);
      assert.equal(await text(), undefined, 'undoing the first move leaves no file');
      await drawn(() => send('redo'));
      await drawn(() => send('redo'));
      assert.match((await line(name))!, /"x": 7,/);

      // A subcircuit has places of its own, and undo leads back to the sheet of the step.
      await drawn(() => spice.receive({ request: spice.current?.request, type: 'open', element: 1 }));
      await send('moved', 9);
      assert.equal(spice.current?.level?.trail.length, 2);
      await drawn(() => spice.receive({ request: spice.current?.request, type: 'up', index: 0 }));
      assert.equal((await drawn(() => send('undo'))).placed, undefined);
      assert.equal(spice.current?.level?.trail.length, 2);
      await drawn(() => spice.receive({ request: spice.current?.request, type: 'up', index: 0 }));

      // Another program changes the file, and then breaks it.
      const kept = (await text())!;
      const outside = kept.replace('"x": 7,', '"x": 8,');
      assert.equal((await drawn(() => vscode.workspace.fs.writeFile(file, Buffer.from(outside)))).placed, true);
      assert.equal((await drawn(() => send('undo'))).placed, true);
      assert.equal(await text(), outside, 'a change from elsewhere is not undone here');
      assert.equal((await drawn(() => vscode.workspace.fs.writeFile(file, Buffer.from('{"schema": 1}')))).placed, undefined);
      assert.equal((await drawn(() => send('moved', 10))).placed, undefined);
      assert.equal(await text(), '{"schema": 1}', 'a file that cannot be read is never overwritten');
      assert.equal((await drawn(() => vscode.workspace.fs.writeFile(file, Buffer.from(kept)))).placed, true);
      await send('automatic');
      assert.equal(await text(), undefined);
      assert.deepEqual(await vscode.workspace.fs.readFile(netlist), original, 'the netlist is never changed');
    } finally {
      Object.assign(spice, { approve, approveFile });
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await Promise.resolve(vscode.workspace.fs.delete(file)).catch(() => undefined);
    }
    assert.equal(spice.current, undefined);
  });

  await step('SPICE-12 and T52 edit a netlist from its drawing, change only the lines concerned and undo every byte', async () => {
    const { spice } = api;
    const [netlist, file] = [uri('spice/edit.sp'), uri('spice/edit.sp.layout.json')];
    const original = 'Edits: 例\n* mid is the net between the inverters\n.include lib/buf.inc\nV1 in 0 5 ; supply\nM1 out in 0 0 NCH W=2u\n* between\n+ L=1u ; length\nX1 in mid inv\nX2 mid out inv\n'
      + 'R1 out 0 1k\n* the end\n.subckt inv a y\nR1 a y 1k ; body\nC1 y 0 1p\n.ends\n.model NCH NMOS(LEVEL=1)\n.print v(mid)\n.end\n';
    const drawn = (work: () => unknown) => new Promise<SpiceDrawn>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the netlist was not drawn')), 30_000);
      const done = spice.onDidEnd((result) => {
        clearTimeout(timer);
        done.dispose();
        resolve(result);
      });
      void work();
    });
    const exists = () => Promise.resolve(vscode.workspace.fs.stat(file)).then(() => true, () => false);
    const send = (message: object) => spice.receive({ request: spice.current?.request, ...message });
    const index = (name: string) => spice.current!.level!.circuit.elements.findIndex((e) => e.name === name);
    let step = 0;
    const { approve, approveFile, ask } = spice;
    const asked: string[] = [];
    let used = false;
    Object.assign(spice, { approve: async () => true, approveFile: async () => true, ask: { ...ask,
      element: async () => ({ kind: 'resistor', value: '2k' }), value: async () => value, net: async () => ({ net: 'mid' }),
      join: async (_element: unknown, _terminal: string, question: { kept: string }) => { asked.push(`join ${question.kept}`); return 'join'; },
      body: async (name: string, uses: number) => { asked.push(`${name} ${uses}`); return used; },
      leftovers: (text: string) => { asked.push(text); } } });
    let value = '';
    await vscode.workspace.fs.writeFile(netlist, Buffer.from(original));
    try {
      const doc = await vscode.workspace.openTextDocument(netlist);
      await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One, preview: false });
      await drawn(() => vscode.commands.executeCommand('kirimasim.openSpiceSchematic', netlist));
      const texts = [original];
      /** The whole text after an edit, so that nothing else can have changed. */
      const becomes = (from: string, to: string) => {
        assert.equal(texts.at(-1)!.split(from).length, 2, from);
        texts.push(texts.at(-1)!.replace(from, () => to));
        assert.equal(doc.getText(), texts.at(-1));
      };
      const edit = (op: string, more: object = {}) => drawn(() => send({ type: 'edit', op, ...more }));

      await edit('add');
      becomes('R1 out 0 1k\n', 'R1 out 0 1k\nR2 n1 n2 2k\n');
      assert.deepEqual(spice.current?.selection, { element: index('R2') }, 'what was added is selected');
      await edit('connect', { element: index('R2'), terminal: 0, to: { element: index('M1'), terminal: 0 } });
      becomes('R2 n1', 'R2 out');
      await edit('connect', { element: index('R2'), terminal: 1 });
      becomes('n2 2k', 'mid 2k');
      value = 'W=2u L=3u';
      await edit('value', { element: index('M1') });
      becomes('+ L=1u ;', '+ L=3u ;');

      // A move and an edit are undone in one order. The page before this one ended with a move that was not saved,
      // and the steps of this page count from the start.
      const { sheet } = spice.current!.level!;
      const places = { elements: sheet.elements.map((_, i) => ({ x: 20 * i, y: 0, turn: 0, mirror: false })), ports: [] };
      assert.equal(await exists(), false);
      await send({ type: 'moved', step: ++step, places });
      assert.equal(await exists(), true);
      const placed = await edit('delete', { element: index('X2'), places });
      assert.equal(placed.placed, true, 'the others stay where they are');
      becomes('X2 mid out inv\n', '');

      // A body that is used twice. X2 is back for this.
      await drawn(() => send({ type: 'undo', step: ++step }));
      texts.pop();
      assert.equal(doc.getText(), texts.at(-1));
      await drawn(() => send({ type: 'open', element: index('X1') }));
      value = '5k';
      await send({ type: 'edit', op: 'value', element: 0 });
      assert.deepEqual([asked.splice(0), doc.getText()], [['inv 2'], texts.at(-1)]);
      used = true;
      await edit('value', { element: 0 });
      becomes('R1 a y 1k ; body', 'R1 a y 5k ; body');
      await edit('disconnect', { element: index('C1'), terminal: 0 });
      becomes('C1 y 0', 'C1 n1 0');
      assert.deepEqual(asked.splice(0), ['inv 2'], 'the answer holds for the next edits');

      // What kirimaspice cannot read is not made, and neither is an edit over a text that is not drawn.
      value = '';
      await send({ type: 'edit', op: 'value', element: 0 });
      assert.equal(doc.getText(), texts.at(-1));
      await drawn(() => send({ type: 'up', index: 0 }));
      const typed = new vscode.WorkspaceEdit();
      typed.insert(netlist, new vscode.Position(1, 0), '* typed\n');
      assert.ok(await vscode.workspace.applyEdit(typed));
      await send({ type: 'edit', op: 'delete', element: 0 });
      assert.equal(doc.getText(), texts.at(-1)!.replace('* mid', '* typed\n* mid'));
      // The command `undo` goes to whatever has the focus, which in VS Code 1.151.1 was not this editor.
      const cleared = new vscode.WorkspaceEdit();
      cleared.delete(netlist, new vscode.Range(1, 0, 2, 0));
      assert.ok(await vscode.workspace.applyEdit(cleared));
      assert.equal(doc.getText(), texts.at(-1), 'the text without what was typed');

      // Two nets become one, and a line that is not an element still names the other.
      await edit('connect', { element: index('X1'), terminal: 1, to: { net: 'out' } });
      assert.equal(asked[0], 'join out');
      assert.match(asked[1], /^mid .* 18\b/);
      texts.push(texts.at(-1)!.replace('X1 in mid', 'X1 in out').replace('X2 mid', 'X2 out').replace('out mid 2k', 'out out 2k'));
      assert.equal(doc.getText(), texts.at(-1));

      assert.ok(doc.isDirty);
      assert.equal(Buffer.from(await vscode.workspace.fs.readFile(netlist)).toString(), original, 'the user saves the file');
      assert.ok(await doc.save());
      const back = texts.slice(0, -1).reverse();
      while (back.length) {
        const before = doc.getText();
        await send({ type: 'undo', step: ++step });
        if (doc.getText() !== before) { assert.equal(doc.getText(), back.shift()); }
      }
      assert.deepEqual([doc.getText(), await exists()], [original, false]);
      await send({ type: 'undo', step: ++step });
      assert.equal(doc.getText(), original, 'there is nothing left');
      for (let i = 0; i < texts.length; i++) { await send({ type: 'redo', step: ++step }); }
      assert.deepEqual([doc.getText(), await exists()], [texts.at(-1), true], 'with the move, one step more than there are texts after the first');
      const end = await drawn(() => vscode.commands.executeCommand('kirimasim.openSpiceSchematic', netlist));
      assert.deepEqual([end.type, end.placed], ['drawn', true], end.reason);
    } finally {
      Object.assign(spice, { approve, approveFile, ask });
      await vscode.commands.executeCommand('workbench.action.files.revert');
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      for (const target of [netlist, file]) { await Promise.resolve(vscode.workspace.fs.delete(target)).catch(() => undefined); }
    }
    assert.equal(spice.current, undefined);
  });

  await step('T13 keep a generate scope, escaped name and raw string bytes in 0.7.1', async () => {
    const entry = await api.open(uri('docs/example/byte-demo.json'));
    const run = (await children(api.design)).find(n => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    const rows = async (node: Node, count: number) => until('design children', async () => {
      const items = (await children(api.design, node)).filter(n => n.type === 'item');
      return items.length === count ? items : undefined;
    });
    try {
      const [top] = await rows(run, 1);
      const [nested, escaped] = await rows(top, 2);
      assert.equal(api.design.getTreeItem(escaped).label, '\\nested.raw ');
      const [raw, utf8] = await rows(nested, 2);
      assert.equal(api.design.getTreeItem(raw).label, 'group.raw');
      assert.equal(api.design.getTreeItem(utf8).label, 'group.utf8');
      const bytes = (await showDetails(raw)).getText();
      assert.ok(bytes.includes('Parent instance · byte_demo.nested'));
      assert.ok(bytes.includes('TEXT = "ÿ"  ·  Original bytes (hex) ff'));
      const text = (await showDetails(utf8)).getText();
      assert.ok(text.includes('TEXT = "ÿ"') && !text.includes('Original bytes'));
      assert.ok((await showDetails(escaped)).getText().includes('Parent instance · byte_demo\n'));
    } finally {
      await vscode.commands.executeCommand('kirimasim.closeResults', run);
    }
  });

  await step('T13 and T24 count roots and direct children independently across design pages', async () => {
    const view = api.design;
    const open = async (name: string, count: number) => {
      const entry = await api.open(uri(name));
      assert.equal(entry?.opened?.total, count);
      return until('paged design', async () => (await children(view)).find((n) => n.type === 'run' && n.entry === entry));
    };
    const page = (parent: Node, size: number) => until('design page', async () => {
      const nodes = await children(view, parent);
      return itemLabels(nodes).length === size ? nodes : undefined;
    });
    const label = (node: Node) => view.getTreeItem(node).accessibilityInformation?.label ?? '';
    const run = await open('many.json', 205);
    const [top] = await page(run, 1);
    const [a, b] = await page(top, 2);
    assert.ok(label(run).includes('205 instances · Roots loaded 1 / 1'));
    assert.ok(label(top).includes('Direct children loaded 2 / 2'));
    const more = (await page(a, 100)).find((n) => n.type === 'more');
    assert.ok(more);
    await page(b, 100);
    assert.ok(String(view.getTreeItem(a).tooltip).includes('Direct children loaded 100 / 101'));
    await vscode.commands.executeCommand('kirimasim.loadMore', more);
    const last = (await page(a, 101))[100];
    assert.equal(view.getTreeItem(last).label, 'g[100].\\u.x ');
    assert.ok(label(a).includes('Direct children loaded 101 / 101'));
    assert.ok(label(b).includes('Direct children loaded 100 / 101'));
    assert.ok(label(run).includes('Roots loaded 1 / 1'));
    assert.equal(view.getTreeItem(more).command, undefined);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);

    const subset = await open('subset.json', 202);
    for (const size of [100, 200, 202]) {
      const roots = await page(subset, size);
      assert.ok(label(subset).includes('Roots loaded ' + size + ' / 202'));
      const next = roots.find((n) => n.type === 'more');
      if (size < 202) {
        assert.ok(next);
        await vscode.commands.executeCommand('kirimasim.loadMore', next);
      } else {
        assert.equal(next, undefined);
        const expected = ['left', 'right'].flatMap((side) =>
          Array.from({ length: 101 }, (_, n) => `top.${side}.g[${n}].\\u.x `));
        assert.deepEqual(itemLabels(roots), expected);
      }
    }
    await vscode.commands.executeCommand('kirimasim.closeResults', subset);
  });

  await step('T40 distinguish signed and unsigned parameters and isolate a conflicting decimal', async () => {
    const entry = await api.open(uri('params.json'));
    assert.ok(entry?.opened);
    const [run] = await children(api.design);
    const top = await until('parameter example', async () => (await children(api.design, run)).find((n) => n.type === 'item'));
    const doc = await showDetails(top);
    assert.match(doc.getText(), /P0 = 4'b1101  \(-3\)/);
    assert.match(doc.getText(), /P1 = 4'b1101  \(13\)/);
    assert.match(doc.getText(), /P2 = .*Decimal value too long to verify against the bits/);
    assert.equal(await api.open(uri('bad-param.json')), undefined);
    const bad = api.registry.all().find((e) => e.path === 'bad-param.json');
    assert.ok(bad && bad.state === 'quarantined');
    assert.equal(bad.error?.code, 'INTEGRITY_ERROR');
    assert.equal(bad.error?.field, 'instances[0].parameters[0].value.dec');
    assert.equal(entry.state, 'open');
    await vscode.commands.executeCommand('kirimasim.closeResults', { type: 'run', view: 'kirimasim.runs', entry: bad });
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T13 and T40 large instances retain every port and reject a change between blocks', async () => {
    const source = uri('wide.json');
    const entry = await api.open(source);
    assert.ok(entry?.opened);
    const [run] = await children(api.design);
    const rows = await until('two wide instances', async () => {
      const items = await children(api.design, run);
      return items.length === 2 && items.every((n) => n.type === 'item') ? items : undefined;
    });
    const first = (await showDetails(rows[0])).getText();
    assert.match(first, /Ports \(4096\)/, entry.note);
    assert.match(first, /^#0  input  pin0 .*packed \[31:16\]/m);
    assert.match(first, /^#2048  null$/m);
    assert.match(first, /^#4095  input  pin4095 .*packed \[31:16\]/m);
    assert.match(first, /MASK = 4'b10xz/);
    const reader = api.services.current(entry.rootKey);
    assert.ok(reader);
    const request = reader.request;
    let replaced = false;
    try {
      reader.request = new Proxy(request, {
        apply(target, self, args) {
          if (!replaced && args[0] === 'results.detail' && args[1].runId === entry.runId
              && args[1].designBlock && args[1].offset > 0) {
            replaced = true;
            writeFileSync(source.fsPath, '{}');
          }
          return Reflect.apply(target, self, args);
        },
      });
      const interrupted = await showDetails(rows[1]);
      assert.ok(replaced, entry.note);
      await until('changed design', () => entry.state === 'changed' || undefined);
      assert.match(interrupted.getText(), /design details could not be verified/);
      assert.doesNotMatch(interrupted.getText(), /pin0|pin4095|Ports \(0\)/);
    } finally {
      reader.request = request;
      await vscode.commands.executeCommand('kirimasim.closeResults', run);
    }
  });

  await step('T38 scan a separate run and review unsaved indirect inputs in the editor', async () => {
    const read = async (rel: string) => Buffer.from(await vscode.workspace.fs.readFile(uri(rel)));
    let plan = uri('test/fixtures/unr/plan.json');
    const sim = JSON.parse((await read('docs/example/runs/example/idle-result.json')).toString());
    const plain = ['--top=tb', '--state=4', '--result=runs/example/result.json', '--coverage=runs/example/coverage.json',
      './test/fixtures/unr/gate.sv', './test/fixtures/unr/tb.sv'];
    sim.files.coverage = ['runs/example/coverage.json'];
    const resultPath = 'runs/example/result.json';
    const coveragePath = 'runs/example/coverage.json';
    await vscode.workspace.fs.createDirectory(uri('runs/example'));
    const initialRuns = await vscode.workspace.fs.readDirectory(uri('runs'));
    await vscode.workspace.fs.writeFile(uri(coveragePath), await read('docs/example/runs/example/idle.json'));
    const resultWith = (args: string[]) => Buffer.from(JSON.stringify({ ...sim, args }));
    const instrumented = resultWith([...plain, '--wave=waves.vcd', '--code-coverage=line,branch']);
    await vscode.workspace.fs.writeFile(uri(resultPath), instrumented);

    const prompts: Array<{ message: string; detail: string; options: string[] }> = [];
    const answers: Array<string | undefined> = [];
    const results: Array<{ manifest: vscode.Uri; hash: string; code: number | null }> = [];
    const jobs = new Jobs(api.services, async (manifest, hash, code) => {
      results.push({ manifest, hash, code });
    }, {
      showOpenDialog: async () => [plan],
      showInputBox: async () => undefined,
      showQuickPick: async () => undefined,
      showWarningMessage: async (message, options, ...items) => {
        prompts.push({ message, detail: options.detail ?? '', options: items });
        return answers.shift();
      },
    });
    const dirty = (rel: string) => editDocument(uri(rel));
    try {
      await jobs.launch('scan');
      assert.equal(prompts.length, 0);
      assert.deepEqual(await read(resultPath), instrumented);
      sim.files.coverage_sha256 = ['0'.repeat(64)];
      await vscode.workspace.fs.writeFile(uri(resultPath), resultWith(plain));
      await jobs.launch('scan');
      assert.equal(prompts.length, 0, 'a replaced measurement must not reach the run confirmation');
      delete sim.files.coverage_sha256;
      await vscode.workspace.fs.writeFile(uri(resultPath), resultWith(plain));
      const rtl = await dirty('test/fixtures/unr/gate.sv');
      await jobs.launch('scan'); // dismiss
      assert.ok(rtl.isDirty);
      assert.deepEqual(prompts[0].options, ['Save and Review Again', 'Run from Disk']);
      assert.match(prompts[0].detail, /Unsaved edits in .*gate\.sv/);
      assert.match(prompts[0].detail, /test scanner/);
      assert.match(prompts[0].detail, /association is unverified/);
      answers.push('Save and Review Again');
      await jobs.launch('scan'); // save, then dismiss the fresh preview
      assert.ok(!rtl.isDirty);
      assert.deepEqual(prompts[2].options, ['Run']);
      assert.notEqual(prompts[2].detail, prompts[1].detail);
      assert.equal(results.length, 0);
      assert.deepEqual(await vscode.workspace.fs.readDirectory(uri('runs')), initialRuns);

      const before = await read(coveragePath);
      sim.files.coverage_sha256 = [createHash('sha256').update(before).digest('hex')];
      await vscode.workspace.fs.writeFile(uri(resultPath), resultWith(plain));
      const variant = 'runs/example/COVERAGE.JSON';
      const coverage = await dirty(existsSync(uri(variant).fsPath) ? variant : coveragePath);
      answers.push('Run from Disk');
      await jobs.launch('scan');
      assert.deepEqual(prompts[3].options, ['Run from Disk']);
      assert.match(prompts[3].message, /kirimasim-unr U0/);
      assert.match(prompts[3].detail, /matches the SHA-256/);
      assert.match(prompts[3].detail, /Unsaved edits in .*coverage\.json/);
      assert.ok(coverage.isDirty);
      assert.deepEqual(await read(coveragePath), before);
      assert.deepEqual(await read(resultPath), resultWith(plain));
      await vscode.commands.executeCommand('workbench.action.files.revert');
      linkSync(uri(coveragePath).fsPath, uri('measurement.json').fsPath);
      const linked = await dirty('measurement.json');
      await jobs.launch('scan');
      assert.deepEqual(prompts[4].options, ['Run from Disk']);
      assert.match(prompts[4].detail, /"measurement\.json" is a hard link to "runs\/example\/coverage\.json"/);
      assert.ok(linked.isDirty);
      assert.deepEqual(await read(coveragePath), before);
      await vscode.commands.executeCommand('workbench.action.files.revert');
      assert.equal(results.length, 1);
      assert.equal(results[0].code, 0);
      const run = await api.open(results[0].manifest);
      assert.equal(run?.opened?.kind, 'unr');
      assert.deepEqual(run?.opened?.result, { path: run?.path, sha256: results[0].hash });

      // A valid manifest and completion digest alone cannot identify the confirmed inputs.
      const directory = vscode.Uri.joinPath(results[0].manifest, '..', '..');
      await changeRecordedRequest(directory, (recorded) => {
        assert.ok(recorded.inputs);
        recorded.inputs.coverage.sha256 = '0'.repeat(64);
      });
      const saved = await api.open(directory);
      const record = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === saved);
      assert.ok(record);
      const fields = () => api.runs.getChildren(record);
      assert.ok(fields().some((n) => n.type === 'field' && n.label === 'Coverage file' && n.value === coveragePath));
      const link = fields().find((n) => n.type === 'output' && !n.streamId);
      assert.ok(link);
      const count = api.registry.all().length;
      await vscode.commands.executeCommand('kirimasim.openRunOutput', link);
      assert.equal(api.registry.all().length, count);
      assert.equal(saved?.opened?.inputMismatch, true, `${saved?.state} ${saved?.note ?? ''}`);
      assert.equal(saved?.state, 'open');
      assert.ok(!fields().some((n) => n.type === 'output' && !n.streamId));
      assert.ok(fields().some((n) => n.type === 'field' && n.value.includes('does not match the confirmed inputs')));
      const log = await showRunLog(record, 'stderr.log');
      assert.match(log.getText(), /^stderr\.log/);
      assert.equal(run?.state, 'open', run?.note);

      // A nested workspace may contain this project's runs as well as unrelated files.
      await changeFolders(1, 0, { uri: uri('runs'), name: 'output files' });
      try {
        const countBefore = prompts.length;
        await jobs.launch('scan');
        assert.equal(prompts.length, countBefore, 'runs/example is a different workspace');
        const id = 'a'.repeat(32);
        const result = 'runs/' + id + '/result.json';
        const measurement = 'runs/' + id + '/coverage.json';
        const input = JSON.parse((await read('test/fixtures/unr/plan.json')).toString());
        input.formal.source = 'test/fixtures/unr/gate.sv';
        input.simulation.sources = [input.formal.source, 'test/fixtures/unr/tb.sv'];
        input.simulation.result = result;
        plan = uri('scan.json');
        await vscode.workspace.fs.createDirectory(uri('runs/' + id));
        const pair = async (path: string) => {
          await vscode.workspace.fs.writeFile(uri(path), before);
          sim.files.coverage = [path];
          input.simulation.coverage = path;
          await vscode.workspace.fs.writeFile(plan, Buffer.from(JSON.stringify(input)));
          await vscode.workspace.fs.writeFile(uri(result), resultWith([
            '--top=tb', '--state=4', '--result=' + result, '--coverage=' + path, ...input.simulation.sources,
          ]));
        };
        const other = 'runs/' + 'b'.repeat(32);
        await vscode.workspace.fs.createDirectory(uri(other));
        await pair(other + '/coverage.json');
        await jobs.launch('scan');
        assert.equal(prompts.length, countBefore, 'different run IDs cannot be paired across folders');
        await pair(measurement);
        await changeFolders(2, 0, { uri: uri('test/fixtures/unr'), name: 'other sources' });
        try {
          await jobs.launch('scan');
          assert.equal(prompts.length, countBefore, 'the sources still have to belong to the plan folder');
        } finally {
          await changeFolders(2, 1);
        }
        const original = await read(result);
        linkSync(uri(measurement).fsPath, uri('nested-coverage.json').fsPath);
        const alias = await dirty('nested-coverage.json');
        await jobs.launch('scan');
        const aliasPrompt = prompts.at(-1);
        assert.deepEqual(aliasPrompt?.options, ['Run from Disk']);
        assert.ok(aliasPrompt?.detail.includes('"nested-coverage.json" is a hard link to "' + measurement + '"'));
        assert.ok(alias.isDirty);
        await vscode.commands.executeCommand('workbench.action.files.revert');
        const docs = [await dirty(result), await dirty(measurement)];
        answers.push('Run from Disk');
        await jobs.launch('scan');
        assert.equal(prompts.length, countBefore + 2, 'paired measurements belong to the project');
        const prompt = prompts[countBefore + 1];
        assert.deepEqual(prompt.options, ['Run from Disk']);
        const unsaved = prompt.detail.split('\n').find((line) => line.startsWith('Unsaved edits in '));
        assert.ok(unsaved?.includes(result) && unsaved.includes(measurement));
        assert.equal(results.length, 2);
        assert.equal(results[1].code, 0);
        assert.deepEqual(await read(result), original);
        assert.deepEqual(await read(measurement), before);
        for (const doc of docs) {
          assert.ok(doc.isDirty);
          await vscode.window.showTextDocument(doc);
          await vscode.commands.executeCommand('workbench.action.files.revert');
        }
        // A plan input can also have an edited name inside the nested workspace.
        const dut = input.formal.source;
        linkSync(uri(dut).fsPath, uri('runs/alternate.sv').fsPath);
        const edited = await dirty('runs/alternate.sv');
        await jobs.launch('scan');
        assert.deepEqual(prompts.at(-1)?.options, ['Run from Disk']);
        assert.ok(prompts.at(-1)?.detail.includes('"runs/alternate.sv" is a hard link to "' + dut + '"'));
        assert.ok(edited.isDirty);
        assert.equal(results.length, 2);
        await vscode.commands.executeCommand('workbench.action.files.revert');
      } finally {
        await changeFolders(1, 1);
      }
    } finally {
      jobs.dispose();
    }
  });

  await step('T38 bind a new simulation to its sources and keep nested records read-only', async () => {
    const dut = uri('test/fixtures/unr/gate.sv');
    const bench = uri('test/fixtures/unr/tb.sv');
    const plan = uri('test/fixtures/unr/review.json');
    const outputs: vscode.Uri[] = [];
    const prompts: string[] = [];
    const jobs = new Jobs(api.services, async (file) => { outputs.push(file); }, {
      showOpenDialog: async () => outputs.length ? [plan] : [dut, bench],
      showQuickPick: async (items) => items[0],
      showInputBox: async () => 'tb',
      showWarningMessage: async (_message, options, ...items) => {
        if (!outputs.length) {
          return 'Run';
        }
        prompts.push(options.detail ?? '');
        assert.deepEqual(items, ['Run from Disk']);
        return undefined;
      },
    });
    try {
      await jobs.launch('simulation');
      assert.equal(outputs.length, 1);
      const directory = vscode.Uri.joinPath(outputs[0], '..');
      const base = '../../../runs/' + directory.path.split('/').at(-1);
      const doc = JSON.parse(readFileSync(uri('test/fixtures/unr/plan.json').fsPath, 'utf8'));
      Object.assign(doc.simulation, { result: base + '/result.json', coverage: base + '/coverage.json' });
      writeFileSync(plan.fsPath, JSON.stringify(doc));
      const original = readFileSync(bench.fsPath);
      try {
        appendFileSync(bench.fsPath, '\n');
        await jobs.launch('scan');
        assert.equal(prompts.length, 0);
      } finally {
        writeFileSync(bench.fsPath, original);
      }
      await changeFolders(1, 0, { uri: uri('runs'), name: 'simulation records' });
      try {
        const edited = await editDocument(vscode.Uri.joinPath(directory, 'completion.json'));
        await jobs.launch('scan');
        assert.equal(prompts.length, 1);
        assert.match(prompts[0], /Selected RTL matches the simulation request/);
        assert.match(prompts[0], /Unsaved edits in .*completion\.json/);
        assert.ok(edited.isDirty);
        await vscode.commands.executeCommand('workbench.action.files.revert');
      } finally {
        await changeFolders(1, 1);
      }
      assert.equal(outputs.length, 1);
    } finally {
      jobs.dispose();
    }
  });

  await viewerStep('V2 verify both waveform presets before offering Surfer', async () => {
    const output = uri('../viewer.log').fsPath;
    let expected = readFileSync(output, 'utf8');
    const config = vscode.workspace.getConfiguration('kirimasim');
    for (const [preset, format, asked] of [[1, 'vcd', true], [2, 'fst', true], [2, 'fst', false]] as const) {
      await config.update('waveformDigest', asked ? undefined : false, vscode.ConfigurationTarget.Global);
      const results: vscode.Uri[] = [];
      const jobs = new Jobs(api.services, async (file) => { results.push(file); }, {
        showOpenDialog: async () => [uri('test/fixtures/unr/gate.sv')],
        showInputBox: async () => 'gate',
        showQuickPick: async (items) => {
          assert.equal(!!items[preset].description, asked);
          return items[preset];
        },
        showWarningMessage: async (_message, options) => {
          assert.ok(options.detail?.includes('/waves.' + format));
          assert.equal(options.detail?.includes('--wave-digest=sha256'), asked);
          return 'Run';
        },
      });
      try {
        await jobs.launch('simulation');
        assert.equal(results.length, 1);
        const wave = vscode.Uri.joinPath(results[0], '..', 'waves.' + format);
        const bytes = readFileSync(wave.fsPath);
        const digest = createHash('sha256').update(bytes).digest('hex');
        writeFileSync(wave.fsPath, 'a different run');
        const sim = await api.open(results[0]);
        assert.equal(sim?.opened?.waveformSha256, digest);
        const node = () => api.runs.getChildren().find((n) => n.type === 'run' && n.entry === sim);
        const run = node();
        assert.ok(run && sim);
        let offered = false;
        await openWaveform(api.services, api.registry, run, async () => { offered = true; return true; });
        assert.equal(offered, false);
        assert.equal(readFileSync(output, 'utf8'), expected);
        writeFileSync(wave.fsPath, bytes);
        await vscode.commands.executeCommand('kirimasim.reopenResults', run);
        const restored = node();
        assert.ok(restored && sim.state === 'open', sim.note);
        await openWaveform(api.services, api.registry, restored, async (_, preview, origin) => {
          assert.equal(origin, asked ? 'simulator' : 'completion');
          assert.equal(preview.sha256, digest);
          offered = true;
          return true;
        });
        assert.ok(offered, sim.note);
        expected += bytes.toString();
        await until('the checked ' + format + ' snapshot', () => readFileSync(output, 'utf8') === expected || undefined);
        await vscode.commands.executeCommand('kirimasim.closeResults', restored);
      } finally {
        jobs.dispose();
        await config.update('waveformDigest', undefined, vscode.ConfigurationTarget.Global);
      }
    }
  });

  await step('V2 a kirimasim without the digest option leads to the setting', async () => {
    const shown: string[][] = [];
    const jobs = new Jobs(api.services, async () => {}, {
      showOpenDialog: async () => [uri('test/fixtures/unr/gate.sv')],
      showInputBox: async () => 'old',
      showQuickPick: async (items) => items[1],
      showWarningMessage: async () => 'Run',
    });
    const original = vscode.window.showWarningMessage;
    try {
      Object.assign(vscode.window, { showWarningMessage: async (...args: string[]) => { shown.push(args); return args[1]; } });
      await jobs.launch('simulation');
      assert.equal(shown.length, 1);
      assert.ok(shown[0][0].includes('turn off the setting kirimasim.waveformDigest'));
      assert.deepEqual(shown[0].slice(1), ['Open Setting', 'View Run Record']);
      await until('the settings editor', () => vscode.window.tabGroups.activeTabGroup.activeTab?.label === 'Settings');
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    } finally {
      Object.assign(vscode.window, { showWarningMessage: original });
      jobs.dispose();
    }
  });

  await viewerStep('V2 a waveform digest from the simulator identifies a standalone result', async () => {
    const output = uri('../viewer.log').fsPath;
    const wave = uri('viewer/written.vcd');
    const bytes = Buffer.from('written by the simulator\n');
    writeFileSync(wave.fsPath, bytes);
    const doc = JSON.parse(readFileSync(uri('viewer/sim.json').fsPath, 'utf8'));
    doc.args = ['--result=viewer/written.json', '--wave=viewer/written.vcd', '--wave-digest=sha256'];
    doc.files = { coverage: [], waveforms: ['viewer/written.vcd'],
      waveforms_sha256: [createHash('sha256').update(bytes).digest('hex')] };
    writeFileSync(uri('viewer/written.json').fsPath, JSON.stringify(doc));
    const sim = await api.open(uri('viewer/written.json'));
    const run = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === sim);
    assert.ok(run && sim);
    assert.ok(api.runs.getChildren(run).some((n) => n.type === 'field' && n.label === 'Waveform recorded by the simulator'
      && n.value === 'SHA-256 ' + doc.files.waveforms_sha256[0].slice(0, 12)));
    const before = readFileSync(output, 'utf8');
    const origins: unknown[] = [];
    const open = () => openWaveform(api.services, api.registry, run, async (_folder, _preview, origin) => {
      origins.push(origin);
      return true;
    });
    writeFileSync(wave.fsPath, 'a different run');
    await open();
    assert.deepEqual([origins, readFileSync(output, 'utf8')], [[], before], 'another file is refused before the confirmation');
    writeFileSync(wave.fsPath, bytes);
    await open();
    assert.deepEqual(origins, ['simulator']);
    await until('the identified snapshot', () => readFileSync(output, 'utf8') === before + bytes || undefined);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T07 and T26 keep simulation warnings and assertion failures visible at exit zero', async () => {
    const input = await vscode.workspace.fs.readFile(uri('docs/example/runs/example/idle-result.json'));
    const sim = JSON.parse(Buffer.from(input).toString());
    sim.files.coverage = [];
    for (const [name, reports, expected] of [
      ['clean', { info: 1 }, ''],
      ['warning', { warning: 1 }, 'Warning reported'],
      ['timing', { timing_violations: 2 }, 'Timing violations 2'],
      ['assert', { error: 1, assertion_failures: 1 }, 'Error reported · Assertion failures 1'],
      ['unknown', { error: 1, assertion_failures: null }, 'Error reported · Assertion failures unknown'],
    ] as const) {
      const file = uri(name + '-result.json');
      await vscode.workspace.fs.writeFile(file, Buffer.from(JSON.stringify({ ...sim, reports: { ...sim.reports, ...reports } })));
      const entry = await api.open(file);
      assert.ok(entry?.opened);
      assert.equal(entry.opened.exitCode, 0);
      for (const view of [api.runs, api.coverage]) {
        const run: Node | undefined = (await children(view)).find((node) => node.type === 'run' && node.entry === entry);
        assert.ok(run);
        const item: vscode.TreeItem = view.getTreeItem(run);
        for (const text of [item.description, item.tooltip, item.accessibilityInformation?.label]) {
          assert.ok(String(text).includes('finish 40 ns'));
          if (expected) {
            assert.ok(String(text).includes(expected), String(text));
            if (name === 'timing') {
              assert.doesNotMatch(String(text), /Error reported|Warning reported/);
            }
          } else {
            assert.doesNotMatch(String(text), /reported|Assertion failures|Timing violations/);
          }
        }
        assert.equal((item.iconPath as vscode.ThemeIcon).id === 'warning', !!expected);
      }
      const run = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === entry);
      assert.ok(run);
      await vscode.commands.executeCommand('kirimasim.closeResults', run);
    }
  });

  await step('T14 and UI-09 keep a cut-off visible when comparing two result.json files', async () => {
    const read = async (name: string) => JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(uri('docs/example/' + name))).toString());
    const sim = await read('runs/example/idle-result.json');
    const data = await read('coverage.json');
    data.directives = (await read('runs/example/idle.json')).directives;
    const bytes = Buffer.from(JSON.stringify(data));
    const view = api.coverage;
    const keys = [];
    const runs = [];
    for (const dir of ['cut', 'whole']) {
      const path = dir + '/result.json';
      const file = dir + '/coverage.json';
      await vscode.workspace.fs.createDirectory(uri(dir));
      await vscode.workspace.fs.writeFile(uri(file), bytes);
      sim.args = ['--result=' + path, '--coverage=' + file];
      sim.end.reason = dir === 'cut' ? 'time_limit' : 'finish';
      sim.files.coverage = [file];
      sim.files.coverage_sha256 = [createHash('sha256').update(bytes).digest('hex')];
      await vscode.workspace.fs.writeFile(uri(path), Buffer.from(JSON.stringify(sim)));
      const entry = await api.open(uri(path));
      assert.ok(entry?.opened);
      assert.equal(entry.opened.exitCode, 0);
      const run = (await children(view)).find((n) => n.type === 'run' && n.entry === entry);
      assert.ok(run);
      runs.push(run);
      assert.equal((view.getTreeItem(run).iconPath as vscode.ThemeIcon).id === 'warning', dir === 'cut');
      const groups = (await lists(view, run)).filter((n) => n.type === 'group');
      assert.equal(groups.length, 3);
      for (const group of groups) {
        const first = await until(group.group, async () => (await children(view, group)).find((n) => n.type === 'item'));
        const item = view.getTreeItem(first);
        for (const text of [item.description, item.tooltip, item.accessibilityInformation?.label]) {
          assert.equal(String(text).includes('Partial measurements (time_limit)'), dir === 'cut', String(text));
        }
        if (group.group === 'coverage') {
          keys.push({ runKey: entry.key, itemId: first.item.itemId });
        }
      }
    }
    await api.compareKeys(keys);
    const [section] = api.comparison.getChildren();
    const [pair] = api.comparison.getChildren(section);
    assert.equal(pair.type, 'row');
    const [cut, whole] = api.comparison.getChildren(pair).map((n) => String(api.comparison.getTreeItem(n).label));
    assert.ok(cut.startsWith(`cut/result.json (${api.registry.get(keys[0].runKey)?.runId})`));
    assert.match(cut, /Partial measurements \(time_limit\)/);
    assert.ok(whole.startsWith(`whole/result.json (${api.registry.get(keys[1].runKey)?.runId})`));
    assert.doesNotMatch(whole, /Partial measurements/);
    for (const run of runs) {
      await vscode.commands.executeCommand('kirimasim.closeResults', run);
    }
    assert.equal(api.comparison.comparison, undefined);
  });

  await step('T14 and T24 distinguish equal measurements from different files through filtering and comparison', async () => {
    const read = async (name: string) => JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(uri('docs/example/' + name))).toString());
    const result = 'multi/results/result.json';
    const names = ['a/coverage.json', 'missing.json', 'b/coverage.json'];
    const sim = await read('runs/example/idle-result.json');
    const data = await read('coverage.json');
    data.directives = (await read('runs/example/idle.json')).directives;
    const bytes = Buffer.from(JSON.stringify(data));
    for (const name of [names[0], names[2]]) {
      const target = uri('multi/' + name);
      await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(target, '..'));
      await vscode.workspace.fs.writeFile(target, bytes);
    }
    sim.args = ['--result=results/result.json'];
    sim.files.coverage = names;
    const digest = createHash('sha256').update(bytes).digest('hex');
    sim.files.coverage_sha256 = names.map(() => digest);
    await vscode.workspace.fs.createDirectory(uri('multi/results'));
    await vscode.workspace.fs.writeFile(uri(result), Buffer.from(JSON.stringify(sim)));
    const entry = await api.open(uri(result));
    assert.ok(entry?.opened);
    const view = api.coverage;
    const run = (await children(view)).find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    const groups = (await lists(view, run)).filter((n) => n.type === 'group');
    assert.equal(groups.length, 3);
    const items = async (group: Node, count: number) => until('expected measurement rows', async () => {
      const rows = (await children(view, group)).filter((n) => n.type === 'item');
      return rows.length === count ? rows : undefined;
    });
    const check = (row: Node, index: number) => {
      const item = view.getTreeItem(row);
      assert.doesNotMatch(String(item.description), /Partial measurements/);
      assert.ok(String(item.label).startsWith('[' + index + '] '), String(item.label));
      assert.ok(String(item.description).endsWith(' · ' + names[index]));
      const reference = `files.coverage[${index}] · ${names[index]}`;
      assert.ok(item.accessibilityInformation?.label.includes(reference));
      assert.ok(String(item.tooltip).includes(reference));
    };
    for (const [i, count] of [4, 8, 26].entries()) {
      const rows = await items(groups[i], count);
      check(rows[0], 0);
      check(rows[count / 2], 2);
    }
    view.setFilter({ kind: 'branch' });
    const arms = await items(groups[2], 4);
    check(arms[1], 0);
    check(arms[3], 2);
    const detail = await showDetails(arms[3]);
    assert.ok(detail.getText().includes('files.coverage[2] · b/coverage.json'));
    assert.match(detail.getText(), /multi\/b\/coverage\.json#code\.points\[5\]/);
    view.setFilter({});
    const selected = (await items(groups[0], 4))[2];
    const standalone = await api.open(uri('multi/' + names[0]));
    assert.ok(standalone?.opened);
    const single = (await children(view)).find((n) => n.type === 'run' && n.entry === standalone);
    assert.ok(single);
    const first = (await children(view, single)).find((n) => n.type === 'group' && n.group === 'coverage');
    assert.ok(first);
    const [other] = await items(first, 2);
    assert.equal(view.getTreeItem(other).label, 'tb.dut.cp_10');
    await api.compareKeys([{ runKey: entry.key, itemId: selected.item.itemId }, { runKey: standalone.key, itemId: other.item.itemId }]);
    const [section] = api.comparison.getChildren();
    const [pair] = api.comparison.getChildren(section);
    assert.equal(pair?.type, 'row');
    const [member] = api.comparison.getChildren(pair);
    assert.ok(String(api.comparison.getTreeItem(member).label).includes('files.coverage[2] · b/coverage.json'));
    await vscode.commands.executeCommand('kirimasim.clearComparison');
    await vscode.commands.executeCommand('kirimasim.closeResults', single);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T14 count coverage once across hard links and equivalent file names', async () => {
    const result = 'aliases/result.json';
    const first = 'aliases/Café.json';
    const hard = 'aliases/hard.json';
    const variant = 'aliases/CAFE\u0301.json';
    const copy = 'aliases/copy.json';
    const data = await vscode.workspace.fs.readFile(uri('docs/example/coverage.json'));
    const sim = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(uri('docs/example/runs/example/idle-result.json'))).toString());
    await vscode.workspace.fs.createDirectory(uri('aliases'));
    writeFileSync(uri(first).fsPath, data);
    linkSync(uri(first).fsPath, uri(hard).fsPath);
    const shared = existsSync(uri(variant).fsPath);
    if (!shared) {
      writeFileSync(uri(variant).fsPath, data);
    }
    writeFileSync(uri(copy).fsPath, data);
    sim.args = ['--result=' + result];
    sim.files.coverage = [first, hard, variant, copy];
    sim.files.coverage_sha256 = sim.files.coverage.map(() => createHash('sha256').update(data).digest('hex'));
    await vscode.workspace.fs.writeFile(uri(result), Buffer.from(JSON.stringify(sim)));
    const entry = await api.open(uri(result));
    assert.ok(entry?.opened);
    const files = shared ? 2 : 3;
    assert.deepEqual(entry.opened.viewCounts, { coverage: 0, bins: 4 * files, code: 13 * files, instances: files });
    const run = (await children(api.coverage)).find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    const rows = api.runs.getChildren(run);
    const fields = Object.fromEntries(rows.flatMap((n) => n.type === 'field' ? [[n.label, n.value]] : []));
    assert.match(fields['Coverage [1] ' + hard], /Same file as files\.coverage\[0\]/);
    assert.match(fields['Coverage [2] ' + variant], shared ? /Same file/ : /Matches the simulation result/);
    assert.match(fields['Coverage [3] ' + copy], /Matches the simulation result/);
    assert.ok(rows.some((n) => n.type === 'message' && n.label.includes('files.coverage[1] · Same file')));
    assert.doesNotMatch(String(api.coverage.getTreeItem(run).description), /Coverage counts withheld|Unreadable coverage file/);
    // The same instance is in every file. Each of its rows leads to the measurements of its own file only.
    const [sums] = await children(api.coverage, run);
    const instances = await children(api.coverage, sums);
    assert.equal(instances.length, files);
    const seen = new Set<string>();
    for (const instance of instances) {
      const [code] = await children(api.coverage, instance);
      seen.add(String(api.coverage.getTreeItem(code).id));
      const rows = await children(api.coverage, code);
      assert.equal(rows.length, 13);
      assert.ok(instance.type === 'item' && rows.every((n) => n.type === 'item' && n.item.file === instance.item.file));
    }
    assert.equal(seen.size, files);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T14 flag missing bins and keep the other coverage file visible', async () => {
    const good = 'docs/example/coverage.json';
    const broken = 'gap/incomplete.json';
    const result = 'gap/result.json';
    await vscode.workspace.fs.createDirectory(uri('gap'));
    const cov = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(uri(good))).toString());
    cov.points.shift();
    await vscode.workspace.fs.writeFile(uri(broken), Buffer.from(JSON.stringify(cov)));
    await api.open(uri(broken));
    const bad = api.registry.all().find((e) => e.path === broken);
    assert.ok(bad && bad.state === 'quarantined');
    assert.equal(bad.error?.code, 'INTEGRITY_ERROR');
    await vscode.commands.executeCommand('kirimasim.closeResults', { type: 'run', view: 'kirimasim.runs', entry: bad });
    const sim = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(uri('docs/example/runs/example/idle-result.json'))).toString());
    sim.args = ['--result=' + result];
    sim.files.coverage = [broken, good];
    await vscode.workspace.fs.writeFile(uri(result), Buffer.from(JSON.stringify(sim)));
    const entry = await api.open(uri(result));
    assert.ok(entry?.opened);
    assert.equal(entry.opened.exitCode, 0);
    assert.deepEqual(entry.opened.viewCounts, { coverage: 0, bins: 4, code: 13, instances: 1 });
    const run = (await children(api.coverage)).find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    assert.match(String(api.coverage.getTreeItem(run).description), /Unreadable coverage file/);
    const [warning, ...groups] = await lists(api.coverage, run);
    assert.ok(warning.type === 'message' && warning.label.includes('could not be read'));
    assert.deepEqual(groups.map((n) => api.coverage.getTreeItem(n).label), ['Functional bins', 'Code coverage']);
    assert.ok(api.runs.getChildren(run).some((n) => n.type === 'field' && n.label.includes(broken)
      && n.value.includes('point 0 in instances[0]')));
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T14 keep the run summary but withhold mismatched measurements until a verified reload', async () => {
    const file = uri('identity/coverage.json');
    const result = uri('identity/result.json');
    const original = await vscode.workspace.fs.readFile(uri('docs/example/coverage.json'));
    const sim = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(uri('docs/example/runs/example/idle-result.json'))).toString());
    sim.args = ['--result=identity/result.json', '--coverage=identity/coverage.json'];
    sim.files.coverage = ['identity/coverage.json'];
    sim.files.coverage_sha256 = [createHash('sha256').update(original).digest('hex')];
    await vscode.workspace.fs.createDirectory(uri('identity'));
    await vscode.workspace.fs.writeFile(result, Buffer.from(JSON.stringify(sim)));
    await vscode.workspace.fs.copy(uri('docs/example/runs/example/idle.json'), file);
    const entry = await api.open(result);
    assert.ok(entry?.opened);
    assert.equal(entry.state, 'open');
    assert.equal(entry.opened.exitCode, 0);
    assert.equal(entry.opened.total, 0);
    const run = (await children(api.coverage)).find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    assert.match(String(api.coverage.getTreeItem(run).description), /Coverage counts withheld/);
    const [warning] = await lists(api.coverage, run);
    assert.ok(warning.type === 'message' && warning.label.includes('file hashes'));
    assert.ok(api.runs.getChildren(run).some((n) => n.type === 'field' && n.value.includes('Counts withheld')));
    assert.ok(!api.runs.getChildren(run).some((n) => n.type === 'field' && n.label === 'Branch arms'));
    await vscode.workspace.fs.writeFile(file, original);
    await until('restored measurement', () => entry.state === 'changed' ? true : undefined);
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    assert.deepEqual(entry.opened.viewCounts, { coverage: 0, bins: 4, code: 13, instances: 1 });
    assert.ok(api.runs.getChildren(run).some((n) => n.type === 'field' && n.label === 'Branch arms'
      && n.value === 'Executed 1 · zero count 1 · unmeasured 0'));
    assert.ok(api.runs.getChildren(run).some((n) => n.type === 'field' && n.value.includes('Matches the simulation result')));
    const [bins] = await lists(api.coverage, run);
    const [bin] = await children(api.coverage, bins);
    assert.match((await showDetails(bin)).getText(), /matches the SHA-256/);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T14 withhold a different coverage path even when both hashes match', async () => {
    const dir = 'runs/' + 'c'.repeat(32);
    const result = dir + '/result.json';
    const expected = dir + '/coverage.json';
    const other = 'docs/example/coverage.json';
    const sim = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(uri('docs/example/runs/example/idle-result.json'))).toString());
    sim.args = ['--state=4', '--top=demo', '--result=' + result, '--coverage=' + expected, './test/fixtures/design.sv'];
    sim.files.coverage = [other];
    sim.files.coverage_sha256 = [createHash('sha256').update(await vscode.workspace.fs.readFile(uri(other))).digest('hex')];
    const bytes = Buffer.from(JSON.stringify(sim));
    await vscode.workspace.fs.createDirectory(uri(dir));
    await vscode.workspace.fs.writeFile(uri(result), bytes);
    await api.openCompleted(uri(result), createHash('sha256').update(bytes).digest('hex'), 0, folder);
    const entry = api.registry.all().at(-1);
    assert.equal(entry?.path, result);
    assert.equal(entry?.opened?.observedExitCode, 0);
    const run = (await children(api.coverage)).find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run && entry);
    for (const reopen of [false, true]) {
      if (reopen) {
        await vscode.commands.executeCommand('kirimasim.reopenResults', run);
      }
      assert.equal(entry.opened?.exitCode, 0);
      assert.equal(entry.opened?.total, 0);
      assert.ok(api.runs.getChildren(run).some((n) => n.type === 'field' && n.value.includes(expected)));
      const [warning] = await lists(api.coverage, run);
      assert.ok(warning.type === 'message' && warning.label.includes('paths'));
    }
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T08 and T32 a quarantined U0 completion keeps its original manifest hash on reload', async () => {
    const dir = 'runs/' + 'd'.repeat(32) + '/scan';
    await vscode.workspace.fs.copy(uri('docs/example/scan'), uri(dir));
    const manifest = uri(dir + '/manifest.json');
    const points = uri(dir + '/points.json');
    const original = await vscode.workspace.fs.readFile(manifest);
    const data = await vscode.workspace.fs.readFile(points);
    const digest = createHash('sha256').update(original).digest('hex');
    await vscode.workspace.fs.writeFile(points, Buffer.from('{}'));
    await api.openCompleted(manifest, digest, 0, folder);
    const entry = api.registry.all().at(-1);
    assert.ok(entry && entry.state === 'quarantined');
    assert.equal(entry.error?.code, 'INTEGRITY_ERROR');
    const run = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    await vscode.workspace.fs.writeFile(points, data);
    await vscode.workspace.fs.writeFile(manifest, Buffer.concat([original, Buffer.from('\n')]));
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    assert.equal(api.registry.get(entry.key), entry);
    assert.equal(entry.state, 'quarantined');
    assert.equal(entry.error?.code, 'STALE_REFERENCE');
    assert.match(entry.note ?? '', /STALE_REFERENCE/);
    await vscode.workspace.fs.writeFile(manifest, original);
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    assert.equal(entry.state, 'open');
    assert.equal(entry.opened?.kind, 'unr');
    assert.equal(entry.opened?.observedExitCode, 0);
    assert.equal(entry.error, undefined);
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T37 inspect from disk or save and review again without overwriting a prior run', async () => {
    const name = '設計 $d; [0] #1.sv';
    const source = uri(name);
    const directories = () => vscode.workspace.fs.readDirectory(uri('runs'));
    const before = await directories();
    const original = Buffer.from('module demo; endmodule\n');
    await vscode.workspace.fs.writeFile(source, original);
    const doc = await vscode.workspace.openTextDocument(source);
    await vscode.window.showTextDocument(doc, { preview: false });
    const change = new vscode.WorkspaceEdit();
    change.insert(source, new vscode.Position(0, 0), '// unsaved\n');
    assert.ok(await vscode.workspace.applyEdit(change));
    const prompts: Array<{ detail: string; buttons: string[] }> = [];
    const answers: Array<string | undefined> = [undefined, 'Run from Disk', 'Save and Review Again', 'Run'];
    const outputs: vscode.Uri[] = [];
    const jobs = new Jobs(api.services, async (output) => { outputs.push(output); }, {
      showOpenDialog: async () => [source],
      showInputBox: async () => 'demo',
      showQuickPick: async (items) => items[0],
      showWarningMessage: async (_, options, ...buttons) => {
        prompts.push({ detail: options.detail ?? '', buttons });
        return answers.shift();
      },
    });
    try {
      await jobs.launch('inspect');
      assert.ok(doc.isDirty);
      assert.equal(outputs.length, 0);
      assert.deepEqual(await directories(), before);
      assert.match(prompts[0].detail, /Unsaved edits in "設計 \$d; \[0\] #1\.sv"/);
      await jobs.launch('inspect');
      assert.ok(doc.isDirty);
      assert.deepEqual(Buffer.from(await vscode.workspace.fs.readFile(source)), original);
      assert.equal(outputs.length, 1);
      const first = await vscode.workspace.fs.readFile(outputs[0]);
      await jobs.launch('inspect');
      assert.equal(doc.isDirty, false);
      assert.equal(prompts.length, 4);
      assert.deepEqual(prompts[2].buttons, ['Save and Review Again', 'Run from Disk']);
      assert.deepEqual(prompts[3].buttons, ['Run']);
      assert.doesNotMatch(prompts[3].detail, /Unsaved edits/);
      assert.equal(outputs.length, 2);
      assert.notEqual(outputs[0].toString(), outputs[1].toString());
      assert.deepEqual(await vscode.workspace.fs.readFile(outputs[0]), first);
      const saved = await vscode.workspace.fs.readFile(source);
      assert.equal(Buffer.from(saved).toString(), doc.getText());
      for (const [index, output] of outputs.entries()) {
        const request = vscode.Uri.joinPath(output, '..', 'request.json');
        const plan = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(request)).toString());
        assert.equal(plan.sources[name], createHash('sha256').update(index === 0 ? original : saved).digest('hex'));
        const entry = await api.open(output);
        assert.equal(entry?.opened?.kind, 'design');
        assert.equal(entry?.opened?.total, 4);
        assert.ok(entry);
        const prefix = entry.path.split('/')[1].slice(0, 12);
        for (const tree of [api.runs, api.design]) {
          const node: Node | undefined = (await children(tree)).find((n) => n.type === 'run' && n.entry === entry);
          assert.ok(node);
          const item: vscode.TreeItem = tree.getTreeItem(node);
          assert.equal(item.label, 'design.json · ' + prefix);
          assert.ok(item.accessibilityInformation?.label.includes(prefix));
          assert.ok(String(item.tooltip).includes(entry.path));
        }
      }
    } finally {
      jobs.dispose();
    }
  });

  await step('T37 a replacement editor cannot inherit approval to save', async () => {
    const target = uri('reopened.sv');
    await vscode.workspace.fs.writeFile(target, Buffer.from('module demo; endmodule\n'));
    const replacement = Buffer.from('// on disk\nmodule demo; endmodule\n');
    const before = await vscode.workspace.fs.readDirectory(uri('runs'));
    const edit = async (text: string) => {
      const doc = await vscode.workspace.openTextDocument(target);
      await vscode.window.showTextDocument(doc, { preview: false });
      const change = new vscode.WorkspaceEdit();
      change.insert(target, new vscode.Position(0, 0), text);
      assert.ok(await vscode.workspace.applyEdit(change));
      return doc;
    };
    const first = await edit('// reviewed\n');
    const prompts: string[][] = [];
    let second: vscode.TextDocument | undefined;
    const jobs = new Jobs(api.services, async () => assert.fail('unexpected output'), {
      showOpenDialog: async () => [target],
      showInputBox: async () => 'demo',
      showQuickPick: async (items) => items[0],
      showWarningMessage: async (_, _options, ...items) => {
        prompts.push(items);
        if (prompts.length !== 1) {
          return undefined;
        }
        await vscode.commands.executeCommand('workbench.action.files.revert');
        const move = new vscode.WorkspaceEdit();
        move.renameFile(target, uri('previous.sv'));
        assert.ok(await vscode.workspace.applyEdit(move));
        await vscode.workspace.fs.writeFile(target, replacement);
        await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
        await until('original editor closed', () => first.isClosed);
        second = await edit('// unreviewed\n');
        return 'Save and Review Again';
      },
    });
    try {
      await jobs.launch('inspect');
      assert.ok(second && second !== first && second.isDirty);
      assert.match(second.getText(), /^\/\/ unreviewed/);
      const choices = ['Save and Review Again', 'Run from Disk'];
      assert.deepEqual(prompts, [choices, choices]);
      assert.deepEqual(Buffer.from(await vscode.workspace.fs.readFile(target)), replacement);
      assert.deepEqual(await vscode.workspace.fs.readDirectory(uri('runs')), before);
    } finally {
      jobs.dispose();
      await vscode.commands.executeCommand('workbench.action.files.revert');
    }
  });

  await step('T37 recheck hard links during confirmation and never save through an alternate name', async () => {
    const target = uri('chosen.sv');
    const alternate = uri('edited.sv');
    const original = Buffer.from('module demo; endmodule\n');
    for (const file of [target, alternate]) {
      await vscode.workspace.fs.writeFile(file, original);
    }
    const first = await editDocument(alternate);
    const prompts: string[][] = [];
    const outputs: vscode.Uri[] = [];
    const jobs = new Jobs(api.services, async (output) => { outputs.push(output); }, {
      showOpenDialog: async () => [target],
      showInputBox: async () => 'demo',
      showQuickPick: async (items) => items[0],
      showWarningMessage: async (_, options, ...items) => {
        prompts.push(items);
        if (prompts.length === 1) {
          // The copy gains an unsaved editor through a hard link while the prompt is open.
          unlinkSync(target.fsPath);
          linkSync(alternate.fsPath, target.fsPath);
          return 'Run';
        }
        assert.match(options.detail ?? '', /Unsaved edits in "chosen\.sv"/);
        assert.match(options.detail ?? '', /"edited\.sv" is a hard link/);
        return prompts.length === 3 ? 'Run from Disk' : undefined;
      },
    });
    try {
      await jobs.launch('inspect');
      assert.deepEqual(prompts, [['Run'], ['Run from Disk']]);
      assert.equal(outputs.length, 0);
      const second = await editDocument(target);
      await jobs.launch('inspect');
      assert.deepEqual(prompts[2], ['Run from Disk']);
      assert.equal(outputs.length, 1);
      assert.ok(first.isDirty && second.isDirty);
      for (const doc of [second, first]) {
        assert.deepEqual(Buffer.from(await vscode.workspace.fs.readFile(doc.uri)), original);
        await vscode.window.showTextDocument(doc);
        await vscode.commands.executeCommand('workbench.action.files.revert');
      }
    } finally {
      jobs.dispose();
    }
  });

  await step('T21 and T37 recheck edits through a hard link in a nested workspace before saving', async () => {
    const source = uri('parent.sv');
    const alias = uri('nested/child.sv');
    const original = Buffer.from('module demo; endmodule\n');
    await vscode.workspace.fs.createDirectory(uri('nested'));
    await vscode.workspace.fs.writeFile(source, original);
    linkSync(source.fsPath, alias.fsPath);
    await changeFolders(1, 0, { uri: uri('nested') });
    let other: vscode.TextDocument | undefined;
    const prompts: Array<{ options: string[]; detail: string }> = [];
    const jobs = new Jobs(api.services, async () => assert.fail('unexpected output'), {
      showOpenDialog: async () => [source],
      showInputBox: async () => 'demo',
      showQuickPick: async (items) => items[0],
      showWarningMessage: async (_, options, ...items) => {
        prompts.push({ options: items, detail: options.detail ?? '' });
        if (prompts.length === 1) {
          other = await editDocument(alias);
          return 'Save and Review Again';
        }
        return undefined;
      },
    });
    try {
      const first = await editDocument(source);
      await jobs.launch('inspect');
      assert.deepEqual(prompts.map((p) => p.options), [['Save and Review Again', 'Run from Disk'], ['Run from Disk']]);
      assert.ok(prompts[1].detail.includes('"nested/child.sv" is a hard link to "parent.sv"'));
      assert.ok(first.isDirty && other?.isDirty);
      for (const doc of [other, first]) {
        assert.deepEqual(Buffer.from(await vscode.workspace.fs.readFile(doc.uri)), original);
        await vscode.window.showTextDocument(doc);
        await vscode.commands.executeCommand('workbench.action.files.revert');
      }
    } finally {
      jobs.dispose();
      await changeFolders(1, 1);
    }
  });

  await step('T37 case and Unicode variants of dirty inputs follow the workspace file system', async () => {
    for (const [name, spelling] of [['Mixed.sv', 'mixed.sv'], ['café.sv', 'cafe\u0301.sv'],
      ['straße.sv', 'strasse.sv'], ['groẞ.sv', 'gross.sv'], ['σ.sv', 'ς.sv'], ['ı.sv', 'i.sv']]) {
      const file = uri(name);
      const selected = uri(spelling);
      const original = Buffer.from('module demo; endmodule\n');
      await vscode.workspace.fs.writeFile(file, original);
      const alias = existsSync(selected.fsPath);
      if (!alias) {
        // Equal bytes in two different files must not make them the same input.
        await vscode.workspace.fs.writeFile(selected, original);
      }
      const doc = await vscode.workspace.openTextDocument(file);
      await vscode.window.showTextDocument(doc, { preview: false });
      const change = new vscode.WorkspaceEdit();
      change.insert(doc.uri, new vscode.Position(0, 0), '// dirty\n');
      assert.ok(await vscode.workspace.applyEdit(change));
      const prompts: string[][] = [];
      const jobs = new Jobs(api.services, async () => assert.fail('unexpected output'), {
        showOpenDialog: async () => [selected],
        showInputBox: async () => 'demo',
        showQuickPick: async (items) => items[0],
        showWarningMessage: async (_, _options, ...items) => {
          prompts.push(items);
          return undefined;
        },
      });
      try {
        await jobs.launch('inspect');
        assert.deepEqual(prompts, [alias ? ['Save and Review Again', 'Run from Disk'] : ['Run']], name);
        if (alias) {
          const other = await vscode.workspace.openTextDocument(selected);
          if (other !== doc) {
            await vscode.window.showTextDocument(other, { preview: false });
            const extra = new vscode.WorkspaceEdit();
            extra.insert(other.uri, new vscode.Position(0, 0), '// another buffer\n');
            assert.ok(await vscode.workspace.applyEdit(extra));
            await jobs.launch('inspect');
            assert.deepEqual(prompts[1], ['Run from Disk']);
            assert.ok(other.isDirty);
            await vscode.commands.executeCommand('workbench.action.files.revert');
            await vscode.window.showTextDocument(doc, { preview: false });
          }
        }
        assert.ok(doc.isDirty);
        assert.deepEqual(Buffer.from(await vscode.workspace.fs.readFile(selected)), original);
      } finally {
        jobs.dispose();
        await vscode.commands.executeCommand('workbench.action.files.revert');
      }
    }
  });

  await step('T12 reorder sources and stop just one of two simulations of the same top', async () => {
    const names = ['+試験 $x; [1].sv', '-source #2.v'];
    for (const name of names) {
      await vscode.workspace.fs.writeFile(uri(name), Buffer.from('// synthetic\n'));
    }
    const outputs: vscode.Uri[] = [];
    const directories: string[] = [];
    let target: string | undefined;
    let stopOptions: vscode.QuickPickOptions | undefined;
    const jobs = new Jobs(api.services, async (output) => { outputs.push(output); }, {
      showOpenDialog: async (options) => options.canSelectMany ? names.map(uri) : undefined,
      showInputBox: async () => 'hold',
      showQuickPick: async (items, options) => {
        if (options.title === 'Select the run to stop') {
          stopOptions = options;
          assert.equal(items.length, 2);
          assert.ok(items.every((item) => item.label === 'hold' && item.description === folder.name));
          return items.find((item) => item.detail === target);
        }
        return options.title === 'Select measurements' ? items[0] : items[2];
      },
      showWarningMessage: async (_, options, ...buttons) => {
        const dir = options.detail?.match(/New output directory  (runs\/[a-f0-9]{32})/);
        if (dir) {
          directories.push(dir[1]);
        }
        return buttons[0];
      },
    });
    const ready = (index: number) => until('waiting simulator ' + index, async () => {
      if (!directories[index]) {
        return;
      }
      try {
        const log = await vscode.workspace.fs.readFile(uri(directories[index] + '/stdout.log'));
        return Buffer.from(log).toString().includes('waiting for release') ? directories[index] : undefined;
      } catch {
        return undefined;
      }
    });
    const pending: Promise<void>[] = [];
    try {
      pending.push(jobs.launch('simulation'));
      const first = await ready(0);
      pending.push(jobs.launch('simulation'));
      const second = await ready(1);
      assert.notEqual(first, second);
      await jobs.cancel(); // Dismiss the picker.
      target = second;
      await jobs.cancel();
      await jobs.cancel();
      assert.ok(stopOptions?.matchOnDetail && stopOptions.matchOnDescription);
      await pending[1];
      assert.equal(outputs.length, 0);
      const stopped = await api.open(uri(second));
      assert.equal(stopped?.opened?.state, 'cancelled');
      assert.equal(stopped?.opened?.stopReason, 'requested');
      assert.equal(stopped?.opened?.artifact, undefined);
      const record = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === stopped);
      assert.ok(record);
      const log = api.runs.getChildren(record).find((n) => n.type === 'output' && n.label.includes('stdout.log'));
      assert.ok(log);
      await vscode.commands.executeCommand('kirimasim.openRunOutput', log);
      assert.match(vscode.window.activeTextEditor?.document.getText() ?? '', /waiting for release/);
      await vscode.workspace.fs.writeFile(uri(first + '/release'), Buffer.alloc(0));
      await pending[0];
      assert.deepEqual(outputs.map((out) => out.toString()), [uri(first + '/result.json').toString()]);
      const result = await api.open(outputs[0]);
      assert.equal(result?.opened?.kind, 'simulation');
      const args = result?.opened?.args;
      assert.ok(Array.isArray(args));
      assert.deepEqual(args.slice(-2), ['./' + names[1], './' + names[0]]);
      assert.equal((await api.open(uri(first)))?.opened?.state, 'finished');

      // A late conflict can prevent recording an otherwise readable result.
      pending.push(jobs.launch('simulation'));
      const third = await ready(2);
      const completion = uri(third + '/completion.json');
      writeFileSync(completion.fsPath, 'keep', { flag: 'wx' });
      await vscode.workspace.fs.writeFile(uri(third + '/release'), Buffer.alloc(0));
      await pending[2];
      assert.equal(Buffer.from(await vscode.workspace.fs.readFile(completion)).toString(), 'keep');
      assert.ok(existsSync(uri(third + '/result.json').fsPath));
      assert.equal(outputs.length, 1, 'do not open results automatically when completion could not be saved');
    } finally {
      jobs.dispose();
      await Promise.allSettled(pending);
    }
  });

  await step('T37 partial logs after a timeout distinguish cancellation from an unconfirmed end', async () => {
    const request = { kind: 'simulation' as const, top: 'hold', sources: ['timeout.sv'], instrument: false };
    await vscode.workspace.fs.writeFile(uri(request.sources[0]), Buffer.from('module hold; endmodule\n'));
    const client = api.services.runner(folder, request);
    try {
      await client.start();
      const plan = await client.request<Preview>('runs.preview', { ...request, timeoutSeconds: 1 });
      const job = new Job(plan, client);
      const end = await job.run((state, reason) => {
        if (state === 'stopping') {
          assert.equal(reason, 'timeout');
          job.cancel();
        }
      });
      assert.equal(end.state, 'cancelled');
      assert.equal(end.stopReason, 'timeout');
      assert.equal(typeof end.exitCode, 'number');
      assert.equal(end.result, undefined);
      const saved = await api.open(uri(plan.output));
      assert.ok(saved);
      assert.equal(saved.opened?.recordedExitCode, end.exitCode);
      assert.equal(saved.opened?.observedExitCode, null);
      const run = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === saved);
      assert.ok(run);
      const rows = api.runs.getChildren(run);
      const fields = Object.fromEntries(rows.flatMap((n) => n.type === 'field' ? [[n.label, n.value]] : []));
      assert.equal(fields['Process state'], 'Cancelled');
      assert.equal(fields['Stop reason'], 'Time limit reached');
      const outputs = rows.filter((n) => n.type === 'output');
      assert.equal(outputs.length, 2);
      assert.ok(outputs.every((n) => n.streamId));

      // Model a leader that exited while the runner could not confirm the end of the group.
      const file = uri(plan.output + '/completion.json');
      const completion = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(file)).toString());
      completion.state = 'endUnconfirmed';
      await vscode.workspace.fs.writeFile(file, Buffer.from(JSON.stringify(completion)));
      await until('changed completion', () => saved.state === 'changed');
      await vscode.commands.executeCommand('kirimasim.reopenResults', run);
      assert.match(String(api.runs.getTreeItem(run).description), /End unconfirmed/);
      assert.ok(api.runs.getChildren(run).some((n) => n.type === 'field'
        && n.label === 'Last recorded' && n.value === completion.ended));
      assert.equal(saved.opened?.recordedExitCode, end.exitCode);
      const logs = () => api.runs.getChildren(run).filter((n) => n.type === 'output');
      const text = (await showRunLog(run, 'stdout.log')).getText();
      assert.match(text, /unconfirmed.*log may be incomplete/);
      assert.match(text, /waiting for release/);
      assert.doesNotMatch(text, /no hash|truncated/);
      await vscode.workspace.fs.writeFile(uri(plan.output + '/stdout.log'), Buffer.from('replaced'));
      await until('changed partial log', () => saved.state === 'changed');
      await vscode.commands.executeCommand('kirimasim.reopenResults', run);
      assert.ok(api.runs.getChildren(run).some((n) => n.type === 'message' && n.label.includes('SHA-256 of stdout.log')));
      assert.equal(logs().length, 1);
      assert.match(logs()[0].label, /stderr\.log/);
    } finally {
      client.dispose();
    }
  });

  await step('T37 disconnect after requesting a stop and recover only the saved outcome', async () => {
    const request = { kind: 'simulation' as const, top: 'hold', sources: ['disconnect.sv'], instrument: false };
    await vscode.workspace.fs.writeFile(uri(request.sources[0]), Buffer.from('module hold; endmodule\n'));
    const directories = async () => (await vscode.workspace.fs.readDirectory(uri('runs'))).map(([name]) => name).sort();
    const before = await directories();
    const client = api.services.runner(folder, request);
    try {
      await client.start();
      const unused = await client.request<Preview>('runs.preview', request);
      const preview = new Job(unused, client);
      preview.cancel();
      assert.ok((await preview.run(() => undefined)).cancelledBeforeLaunch);
      await assert.rejects(client.request('runs.start', { runId: unused.runId }), { code: 'REFUSED' });
      assert.deepEqual(await directories(), before);

      const plan = await client.request<Preview>('runs.preview', request);
      const job = new Job(plan, client);
      const pending = job.run((state) => {
        if (state === 'stopping') {
          client.dispose(); // Drop the connection before a final status can arrive.
        }
      });
      const log = uri(plan.output + '/stdout.log');
      await until('partial log before disconnect', async () => existsSync(log.fsPath)
        && Buffer.from(await vscode.workspace.fs.readFile(log)).toString().includes('waiting for release'));
      job.cancel();
      const outcome = await pending;
      assert.equal(outcome.state, 'endUnconfirmed');
      assert.equal(outcome.exitCode, undefined);
      assert.ok(client.closed);
      const completion = uri(plan.output + '/completion.json');
      await until('completion after disconnect', async () => existsSync(completion.fsPath)
        && (await vscode.workspace.fs.stat(completion)).size > 0);

      const fresh = api.services.runner(folder, request);
      try {
        await fresh.start();
        await assert.rejects(fresh.request('runs.cancel', { runId: plan.runId }), { code: 'STALE_REFERENCE' });
      } finally {
        fresh.dispose();
      }
      const saved = await api.open(uri(plan.output));
      assert.equal(saved?.opened?.state, 'cancelled');
      assert.equal(saved?.opened?.stopReason, 'requested');
      assert.equal(typeof saved?.opened?.recordedExitCode, 'number');
      assert.equal(saved?.opened?.observedExitCode, null);
      const run = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === saved);
      assert.ok(run);
      const stdout = api.runs.getChildren(run).find((n) => n.type === 'output' && n.label.includes('stdout.log'));
      assert.ok(stdout);
      await vscode.commands.executeCommand('kirimasim.openRunOutput', stdout);

      const visibleRun = () => new URLSearchParams(vscode.window.activeTextEditor?.document.uri.query).get('run');
      const oldLog = vscode.window.activeTextEditor?.document;
      const previous = saved.runId;
      assert.equal(visibleRun(), saved.key, 'the log belongs to the recovered run');
      assert.match(oldLog?.getText() ?? '', /waiting for release/);
      const requestFile = uri(plan.output + '/request.json');
      await rewriteSame(saved, requestFile);
      assert.match(oldLog?.getText() ?? '', /waiting for release/);
      const bytes = await vscode.workspace.fs.readFile(requestFile);
      await vscode.workspace.fs.writeFile(requestFile, Buffer.concat([bytes, Buffer.from('\n')]));
      await until('changed request after recovery', () => saved.state === 'changed');
      assert.match(saved.note ?? '', /^runs\/[0-9a-f]{32}\/request\.json no longer matches .*Reopen Results/);
      assert.ok(!api.runs.getChildren(run).some((n) => n.type === 'output'));
      await until('withheld partial log', () => oldLog?.getText().includes('Reopen the run'));
      await vscode.workspace.fs.writeFile(requestFile, bytes);
      await vscode.commands.executeCommand('kirimasim.reopenResults', run);
      assert.equal(saved.state, 'open');
      assert.notEqual(saved.runId, previous);
      assert.equal(saved.note, undefined);
      assert.equal(saved.opened?.state, 'cancelled');
      const restored = api.runs.getChildren(run).find((n) => n.type === 'output' && n.label.includes('stdout.log'));
      assert.ok(restored);
      await vscode.commands.executeCommand('kirimasim.openRunOutput', restored);
      assert.equal(visibleRun(), saved.key);
      assert.notEqual(vscode.window.activeTextEditor?.document, oldLog);
      assert.match(vscode.window.activeTextEditor?.document.getText() ?? '', /waiting for release/);
      assert.deepEqual(await directories(), [...before, plan.runId].sort());
    } finally {
      client.dispose();
    }
  });

  await step('T12 and T21 keep a run with its source folder when runs is also a workspace folder', async () => {
    const nested = uri('runs');
    const source = uri('test/fixtures/design.sv');
    await vscode.workspace.fs.createDirectory(nested);
    await changeFolders(1, 0, { uri: nested, name: 'output files' });
    const jobs = new Jobs(api.services, api.openCompleted, {
      showOpenDialog: async () => [source],
      showInputBox: async () => 'demo',
      showQuickPick: async (items) => items[0],
      showWarningMessage: async (_, _options, ...buttons) => buttons[0],
    });
    try {
      assert.equal(vscode.workspace.getWorkspaceFolder(uri('runs/example/report.json'))?.name, 'output files');
      const before = api.registry.all().length;
      await jobs.launch('simulation');
      assert.equal(api.registry.all().length, before + 1);
      const live = api.registry.all().at(-1);
      assert.equal(live?.rootKey, folder.uri.toString());
      assert.equal(live?.opened?.kind, 'simulation');
      assert.equal(live?.opened?.observedExitCode, 0);
      assert.ok(live);
      assert.match(live.path, /^runs\/[a-f0-9]{32}\/result\.json$/);
      const output = uri(live.path);
      const digest = createHash('sha256').update(await vscode.workspace.fs.readFile(output)).digest('hex');
      await api.openCompleted(output.with({ authority: 'other-host' }), digest, 0, folder);
      assert.equal(api.registry.all().length, before + 1, 'a completion cannot switch URI authorities');
      const directory = vscode.Uri.joinPath(output, '..');
      for (const name of ['request.json', 'completion.json']) {
        const entry = await api.open(vscode.Uri.joinPath(directory, name));
        assert.equal(entry?.opened?.kind, 'execution');
        assert.equal(entry?.connection, live.connection);
      }
      const saved = await api.open(directory);
      assert.equal(saved?.opened?.kind, 'execution');
      assert.equal(saved?.connection, live.connection);
      const record = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === saved);
      assert.ok(record);
      const outputs = api.runs.getChildren(record).filter((n) => n.type === 'output');
      const link = outputs.find((n) => !n.streamId);
      const stderr = outputs.find((n) => n.label.includes('stderr.log'));
      assert.ok(link);
      assert.ok(stderr);
      await vscode.commands.executeCommand('kirimasim.openRunOutput', link);
      const reopened = api.registry.all().at(-1);
      assert.equal(reopened?.opened?.recordedExitCode, 0);
      assert.equal(reopened?.connection, live.connection);
      assert.deepEqual(reopened?.opened?.result, live.opened?.result);
      const requestFile = vscode.Uri.joinPath(directory, 'request.json');
      await rewriteSame(saved, requestFile);
      const bytes = await vscode.workspace.fs.readFile(requestFile);
      await vscode.workspace.fs.writeFile(requestFile, Buffer.concat([bytes, Buffer.from('\n')]));
      await until('changed nested record', () => saved.state === 'changed');
      assert.match(saved.note ?? '', /^runs\/[0-9a-f]{32}\/request\.json no longer matches/);
      assert.ok(!api.runs.getChildren(record).some((n) => n.type === 'output'));
      await vscode.workspace.fs.writeFile(requestFile, bytes);
      await vscode.commands.executeCommand('kirimasim.reopenResults', record);
      assert.equal(saved.state, 'open');
      assert.notEqual(saved.runId, stderr.runId);
      assert.equal(saved.connection, live.connection);
      await vscode.commands.executeCommand('kirimasim.openRunOutput', stderr);
      assert.ok(!vscode.workspace.textDocuments.some((doc) => doc.uri.scheme === 'kirimasim-detail'
        && new URLSearchParams(doc.uri.query).get('run') === saved.key), 'a stale action cannot open a log');
      const preview = await showRunLog(record, 'stderr.log');
      assert.ok(preview.getText().startsWith('stderr.log'));
      const request = await vscode.workspace.openTextDocument(requestFile);
      await vscode.window.showTextDocument(request, { viewColumn: vscode.ViewColumn.Beside, preview: false });
      const edit = new vscode.WorkspaceEdit();
      edit.insert(request.uri, new vscode.Position(0, 0), ' ');
      assert.ok(await vscode.workspace.applyEdit(edit));
      await until('nested edit hides the log', () => preview.getText().includes('run record or log changed'));
      await vscode.commands.executeCommand('workbench.action.files.revert');
      await until('nested edit reverted', () => preview.getText().startsWith('stderr.log'));
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
      // The same result is open both as an observed completion and through its execution record.
      assert.ok(reopened);
      const oldConnection = live.connection;
      const observed = live.opened?.result;
      await vscode.commands.executeCommand('kirimasim.closeResults', record);
      api.services.release(live.rootKey);
      const count = api.registry.all().length;
      for (const entry of [reopened, live]) {
        assert.equal(entry.state, 'disconnected');
        const node = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === entry);
        assert.ok(node);
        await vscode.commands.executeCommand('kirimasim.reopenResults', node);
        assert.equal(entry.state, 'open');
        assert.equal(entry.rootKey, folder.uri.toString());
        assert.notEqual(entry.connection, oldConnection);
        assert.deepEqual(entry.opened?.result, observed);
      }
      assert.equal(api.registry.all().length, count);
      assert.equal(reopened.connection, live.connection);
      assert.equal(reopened.opened?.recordedExitCode, 0);
      assert.equal(reopened.opened?.observedExitCode, null);
      assert.equal(live.opened?.observedExitCode, 0);
      assert.equal(live.opened?.recordedExitCode, undefined);
      assert.equal(api.services.current(nested.toString()), undefined);
      const loose = vscode.Uri.joinPath(nested, 'report.json');
      await vscode.workspace.fs.copy(uri('docs/example/report.json'), loose);
      const unrelated = await api.open(loose);
      assert.equal(unrelated?.rootKey, nested.toString());
      assert.notEqual(unrelated?.connection, live.connection);
    } finally {
      jobs.dispose();
      await changeFolders(1, 1);
    }
    assert.equal(api.services.current(nested.toString()), undefined);
    assert.ok(api.services.current(folder.uri.toString()));
  });

  await step('T12 and IO-01: check a live result before display and keep exit codes distinct', async () => {
    const before = api.registry.all().length;
    const outputs: vscode.Uri[] = [];
    const jobs = new Jobs(api.services, async (output, digest, code, owner) => {
      if (!outputs.length) {
        // Replace the first file with valid JSON after the runner reported its hash.
        const raw = await vscode.workspace.fs.readFile(output);
        const replacement = { ...JSON.parse(Buffer.from(raw).toString()), seed: 123 };
        await vscode.workspace.fs.writeFile(output, Buffer.from(JSON.stringify(replacement)));
      }
      await api.openCompleted(output, digest, code, owner);
      outputs.push(output);
    }, {
      showOpenDialog: async () => [uri('test/fixtures/design.sv')],
      showInputBox: async () => 'wrong_exit',
      showQuickPick: async (items) => items[0],
      showWarningMessage: async (_, _options, ...buttons) => buttons[0],
    });
    try {
      await jobs.launch('simulation');
      assert.equal(outputs.length, 1);
      assert.equal(api.registry.all().length, before, 'a substituted result must never enter Runs');
      await jobs.launch('simulation');
      assert.equal(outputs.length, 2);
    } finally {
      jobs.dispose();
    }
    assert.equal(api.registry.all().length, before + 1);
    const live = api.registry.all().at(-1);
    assert.equal(live?.opened?.exitCode, 0);
    assert.equal(live?.opened?.observedExitCode, 2);
    assert.equal(live?.opened?.recordedExitCode, undefined);
    const run = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === live);
    assert.ok(run);
    assert.match(String(api.runs.getTreeItem(run).description), /Exit code mismatch/);
    const saved = await api.open(vscode.Uri.joinPath(outputs[1], '..'));
    assert.equal(saved?.opened?.exitMismatch, true);
    const record = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === saved);
    assert.ok(record);
    const follow = async () => {
      const link = api.runs.getChildren(record).find((n) => n.type === 'output' && !n.streamId);
      assert.ok(link);
      await vscode.commands.executeCommand('kirimasim.openRunOutput', link);
    };
    await follow();
    assert.equal(api.registry.all().length, before + 3);
    const reopened = api.registry.all().at(-1);
    assert.equal(reopened?.opened?.kind, 'simulation');
    assert.equal(reopened?.opened?.exitCode, 0);
    assert.equal(reopened?.opened?.recordedExitCode, 2);
    assert.equal(reopened?.opened?.observedExitCode, null);
    const result = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === reopened);
    assert.ok(result);
    assert.match(String(api.runs.getTreeItem(result).description), /Exit code mismatch/);
    assert.ok(api.runs.getChildren(result).some((n) => n.type === 'field' && n.value.includes('disagrees')));
    assert.ok(live && reopened && saved);
    const beforeReload = [live.runId, reopened.runId];
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    await vscode.commands.executeCommand('kirimasim.reopenResults', result);
    assert.notEqual(live.runId, beforeReload[0]);
    assert.notEqual(reopened.runId, beforeReload[1]);
    assert.deepEqual([live.opened?.observedExitCode, live.opened?.recordedExitCode,
      reopened.opened?.observedExitCode, reopened.opened?.recordedExitCode], [2, undefined, null, 2]);
    for (const node of [run, result]) {
      assert.match(String(api.runs.getTreeItem(node).description), /Exit code mismatch/);
    }
    const completion = vscode.Uri.joinPath(outputs[1], '..', 'completion.json');
    const original = await vscode.workspace.fs.readFile(completion);
    const modified = { ...JSON.parse(Buffer.from(original).toString()), exitCode: 0, exitMismatch: false };
    await vscode.workspace.fs.writeFile(completion, Buffer.from(JSON.stringify(modified)));
    await until('only linked record and result changed', () => saved?.state === 'changed' && reopened?.state === 'changed');
    assert.equal(live?.state, 'open');
    const old = reopened.runId;
    await vscode.commands.executeCommand('kirimasim.reopenResults', result);
    assert.equal(reopened.runId, old);
    assert.equal(reopened.state, 'changed');
    assert.equal(reopened.opened?.recordedExitCode, 2);
    assert.match(reopened.note ?? '', /Reopening failed/);
    await vscode.workspace.fs.writeFile(completion, original);
    await vscode.commands.executeCommand('kirimasim.closeResults', record);
    await vscode.commands.executeCommand('kirimasim.reopenResults', result);
    assert.notEqual(reopened.runId, old, 'a linked result can be rechecked after closing its record');
    assert.equal(reopened.opened?.recordedExitCode, 2);
    const liveId = live.runId;
    const bytes = await vscode.workspace.fs.readFile(outputs[1]);
    await vscode.workspace.fs.writeFile(outputs[1], Buffer.concat([bytes, Buffer.from('\n')]));
    await until('live result changed', () => live.state === 'changed');
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    assert.equal(live.runId, liveId);
    assert.equal(live.state, 'changed');
    assert.equal(live.opened?.observedExitCode, 2);
    assert.match(live.note ?? '', /Reopening failed/);
    const direct = await api.open(outputs[1]);
    assert.equal(direct?.opened?.kind, 'simulation');
    assert.equal(direct?.opened?.observedExitCode, null);
    assert.equal(direct?.opened?.recordedExitCode, undefined);
  });

  await step('T13 and T32 withhold a changed design even when the top and exit code match', async () => {
    const source = uri('pending-inspect.sv');
    await vscode.workspace.fs.writeFile(source, Buffer.from('module demo; endmodule\n'));
    const expected = await vscode.workspace.fs.readFile(uri('docs/example/design.json'));
    let directory: string | undefined;
    const opened: vscode.Uri[] = [];
    const jobs = new Jobs(api.services, async (output) => { opened.push(output); }, {
      showOpenDialog: async () => [source],
      showInputBox: async () => 'demo',
      showQuickPick: async (items) => items[0],
      showWarningMessage: async (_, options, ...buttons) => {
        directory = options.detail?.match(/New output directory  (runs\/[a-f0-9]{32})/)?.[1];
        return buttons[0];
      },
    });
    const pending = jobs.launch('inspect');
    try {
      const output = await until('full inspection before tool exit', async () => {
        if (directory) {
          const file = uri(directory + '/design.json');
          const stat = await vscode.workspace.fs.stat(file).then((s) => s, () => undefined);
          if (stat?.size === expected.length) {
            return file;
          }
        }
        return undefined;
      });
      const changed = Buffer.concat([expected, Buffer.from('\n')]);
      await vscode.workspace.fs.writeFile(output, changed);
      await vscode.workspace.fs.writeFile(uri('release-inspect'), Buffer.alloc(0));
      await pending;
      assert.deepEqual(opened, []);
      assert.deepEqual(Buffer.from(await vscode.workspace.fs.readFile(output)), changed);
      const entry = await api.open(vscode.Uri.joinPath(output, '..'));
      assert.ok(entry?.opened?.designChanged);
      assert.equal(entry.opened.recordedExitCode, 0);
      const run = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === entry);
      assert.ok(run);
      assert.match(api.runs.getTreeItem(run).accessibilityInformation?.label ?? '', /Finished.*Design output unverified/);
      const rows = api.runs.getChildren(run);
      assert.ok(rows.some((n) => n.type === 'field' && n.value.includes('Could not verify design.json')));
      const actions = rows.filter((n) => n.type === 'output');
      assert.equal(actions.length, 1);
      assert.match(actions[0].label, /stderr\.log/);
      const log = await showRunLog(run, 'stderr.log');
      assert.equal(api.runs.getChildren(run).filter((n) => n.type === 'output').length, 1);
      assert.match(log.getText(), /inspection written/);
      await vscode.commands.executeCommand('kirimasim.closeResults', run);
    } finally {
      jobs.dispose();
      await pending;
    }
  });

  await step('T13, UI-04 and T32: verify the inspected top and revoke stale definitions', async () => {
    const source = uri('test/fixtures/design.sv');
    const original = await vscode.workspace.fs.readFile(source);
    const outputs: vscode.Uri[] = [];
    const jobs = new Jobs(api.services, async (output) => { outputs.push(output); }, {
      showOpenDialog: async () => [source],
      showInputBox: async () => 'demo',
      showQuickPick: async (items) => items[0],
      showWarningMessage: async (_, _options, ...buttons) => buttons[0],
    });
    try {
      await jobs.launch('inspect');
    } finally {
      jobs.dispose();
    }
    assert.equal(outputs.length, 1);
    const entry = await api.open(outputs[0]);
    assert.ok(entry?.opened);
    const run = (await children(api.design)).find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    const [top] = await children(api.design, run);
    const [, leaf] = await children(api.design, top);
    assert.match((await showDetails(leaf)).getText(), /Go to Source checks the recorded SHA-256/);
    const go = () => vscode.commands.executeCommand('kirimasim.goToSource', leaf);
    await go();
    const checked = vscode.window.activeTextEditor;
    assert.ok(checked);
    assert.equal(checked.document.uri.scheme, 'kirimasim-detail');
    assert.equal(checked.document.uri.path, '/test/fixtures/design.sv');
    assert.equal(checked.selection.start.line, 4);
    assert.match(checked.document.lineAt(4).text, /^module leaf/);
    assert.equal(checked.document.getText(), Buffer.from(original).toString());

    const alternate = uri('test/fixtures/DESIGN.SV');
    const real = await vscode.workspace.openTextDocument(existsSync(alternate.fsPath) ? alternate : source);
    await vscode.window.showTextDocument(real, { viewColumn: vscode.ViewColumn.Beside, preview: false });
    const edit = new vscode.WorkspaceEdit();
    edit.insert(real.uri, new vscode.Position(0, 0), '// dirty\n');
    assert.ok(await vscode.workspace.applyEdit(edit));
    await until('source preview withheld', () => checked.document.getText().includes('Source preview expired'));
    await go();
    assert.equal(vscode.window.activeTextEditor?.document, real);
    assert.ok(real.isDirty);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await until('clean source', () => !real.isDirty);
    await go();
    const linkedPreview = vscode.window.activeTextEditor?.document;
    assert.equal(linkedPreview?.getText(), Buffer.from(original).toString());
    const alias = uri('second-name.sv');
    linkSync(source.fsPath, alias.fsPath);
    const linked = await editDocument(alias, vscode.ViewColumn.Beside);
    await until('hard-linked source edited', () => linkedPreview?.getText().includes('Source preview expired'));
    await go();
    assert.equal(vscode.window.activeTextEditor?.document, linked);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await until('hard-linked source reverted', () => !linked.isDirty);
    await go();
    const restored = vscode.window.activeTextEditor?.document;
    assert.equal(restored?.getText(), Buffer.from(original).toString());

    await vscode.workspace.fs.writeFile(source, Buffer.concat([Buffer.from('// changed\n'), original]));
    await until('design changed', () => entry.state === 'changed' && restored?.getText().includes('Source preview expired'));
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    const previous = vscode.window.activeTextEditor?.document;
    await go(); // A stale item cannot navigate after reopening.
    assert.equal(vscode.window.activeTextEditor?.document, previous);
    const [fresh] = await children(api.design, run);
    await vscode.commands.executeCommand('kirimasim.goToSource', fresh);
    assert.equal(vscode.window.activeTextEditor?.document, previous);
    assert.equal(entry.state, 'changed');
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
    await vscode.workspace.fs.writeFile(source, original);

    // A valid request hash and a valid design hash need not describe the same top.
    const directory = vscode.Uri.joinPath(outputs[0], '..');
    await changeRecordedRequest(directory, (request) => {
      request.top = 'other';
      request.args[1] = '--top=other';
    });
    const saved = await api.open(directory);
    const record = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === saved);
    assert.ok(record);
    const actions = () => api.runs.getChildren(record).filter((n) => n.type === 'output');
    const link = actions().find((n) => !n.streamId);
    assert.ok(link);
    const count = api.registry.all().length;
    await vscode.commands.executeCommand('kirimasim.openRunOutput', link);
    assert.equal(api.registry.all().length, count);
    assert.equal(saved?.state, 'open');
    assert.equal(saved?.opened?.inputMismatch, true);
    assert.equal(actions().length, 1);
    assert.match(actions()[0].label, /stderr\.log/);
    const log = await showRunLog(record, 'stderr.log');
    assert.match(log.getText(), /^stderr\.log/);
    const standalone = await api.open(outputs[0]);
    assert.equal(standalone?.opened?.total, 4);
    const tree = (await children(api.design)).find((n) => n.type === 'run' && n.entry === standalone);
    assert.ok(tree);
    const [root] = await children(api.design, tree);
    assert.ok(root.type === 'item' && !root.item.definitionSource);
  });

  await step('T14 run and filter expression and FSM coverage and follow the selected transition', async () => {
    const config = vscode.workspace.getConfiguration('kirimasim');
    const simulator = process.env.KIRIMASIM_TEST_SIMULATOR;
    const previous = config.inspect<string>('executablePath')?.globalValue;
    const outputs: vscode.Uri[] = [];
    const jobs = new Jobs(api.services, async output => { outputs.push(output); }, {
      showOpenDialog: async () => [uri('test/fixtures/control.sv')],
      showInputBox: async () => 'control',
      showQuickPick: async items => items.find(i => i.label === 'Line, branch, expression and FSM coverage'),
      showWarningMessage: async (_, options, ...buttons) => {
        assert.match(options.detail ?? '', /--code-coverage=line,branch,expression,fsm/);
        assert.doesNotMatch(options.detail ?? '', /--wave=/);
        return buttons[0];
      },
    });
    try {
      if (simulator) { await config.update('executablePath', simulator, vscode.ConfigurationTarget.Global); }
      await jobs.launch('simulation');
    } finally {
      jobs.dispose();
      if (simulator) { await config.update('executablePath', previous, vscode.ConfigurationTarget.Global); }
    }
    assert.equal(outputs.length, 1);
    const entry = await api.open(outputs[0]);
    assert.ok(entry?.opened);
    if (simulator) {
      const request = vscode.Uri.joinPath(outputs[0], '..', 'request.json');
      assert.equal(JSON.parse(readFileSync(request.fsPath, 'utf8')).executable, realpathSync(simulator));
      const tool = entry.opened.tool as { name: string; version: string; commit?: string };
      assert.equal(tool.name, 'kirimasim');
      assert.match(tool.version, /^\d+\.\d+\.\d+/);
      say(`T14 real kirimasim ${tool.version} ${tool.commit ?? ''}`);
    }
    const run = (await children(api.coverage)).find(n => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    try {
      const summary = Object.fromEntries(api.runs.getChildren(run)
        .flatMap(n => n.type === 'field' ? [[n.label, n.value]] : []));
      assert.equal(summary['Expression outcomes'], 'Positive count 6 · zero count 3 · unmeasured 0');
      assert.equal(summary['FSM states and transitions'], 'Positive count 5 · zero count 4 · unmeasured 0');
      const [group] = await lists(api.coverage, run);
      for (const [kind, arm, count, line, column] of [
        ['expression', 'skipped@1', 1, 9, 16], ['fsm', 'arc@2-0', 0, 5, 10],
      ] as const) {
        api.coverage.setFilter({ kind, instance: 'control' });
        const rows = await children(api.coverage, group);
        assert.equal(rows.length, 9);
        const row = rows.find(n => n.type === 'item' && n.item.arm === arm);
        assert.ok(row);
        assert.equal(api.coverage.getTreeItem(row).description, 'Count ' + count);
        assert.ok((await showDetails(row)).getText().includes(arm));
        await vscode.commands.executeCommand('kirimasim.goToSource', row);
        const active = vscode.window.activeTextEditor!;
        assert.equal(active.document.uri.path, '/test/fixtures/control.sv');
        assert.ok(active.selection.start.isEqual(new vscode.Position(line, column)));
      }
    } finally {
      api.coverage.setFilter({});
      await vscode.commands.executeCommand('kirimasim.closeResults', run);
    }
  });

  await step('T14 the preset with toggles leads from a signal to its declaration', async () => {
    const config = vscode.workspace.getConfiguration('kirimasim');
    const simulator = process.env.KIRIMASIM_TEST_SIMULATOR;
    const previous = config.inspect<string>('executablePath')?.globalValue;
    const outputs: vscode.Uri[] = [];
    const jobs = new Jobs(api.services, async output => { outputs.push(output); }, {
      showOpenDialog: async () => [uri('test/fixtures/toggle.sv')],
      showInputBox: async () => 'toggle_demo',
      showQuickPick: async items => items.find(i => i.label === 'Line, branch, toggle, expression and FSM coverage'),
      showWarningMessage: async (_, options, ...buttons) => {
        assert.match(options.detail ?? '', /--code-coverage=line,branch,toggle,expression,fsm/);
        assert.doesNotMatch(options.detail ?? '', /--wave=/);
        return buttons[0];
      },
    });
    try {
      if (simulator) { await config.update('executablePath', simulator, vscode.ConfigurationTarget.Global); }
      await jobs.launch('simulation');
    } finally {
      jobs.dispose();
      if (simulator) { await config.update('executablePath', previous, vscode.ConfigurationTarget.Global); }
    }
    assert.equal(outputs.length, 1);
    const entry = await api.open(outputs[0]);
    const run = (await children(api.coverage)).find(n => n.type === 'run' && n.entry === entry);
    assert.ok(entry?.opened && run);
    try {
      const group = (await lists(api.coverage, run)).find(n => api.coverage.getTreeItem(n).label === 'Toggle coverage');
      assert.ok(group);
      const rows = await children(api.coverage, group);
      assert.deepEqual(rows.map(n => api.coverage.getTreeItem(n).label), [3, 4, 5, 6, 7, 8].map(line =>
        `toggle toggle_demo · test/fixtures/toggle.sv:${line}:${[4, 7].includes(line) ? 15 : line === 8 ? 8 : 9} #0`));
      await vscode.commands.executeCommand('kirimasim.goToSource', rows[1]);
      const active = vscode.window.activeTextEditor!;
      assert.equal(active.document.uri.path, '/test/fixtures/toggle.sv');
      assert.ok(active.document.getText(new vscode.Range(active.selection.start, active.selection.start.translate(0, 5))) === 'count');
      // UI-06: the other lines of the preview have the counts of the same instance.
      const marks = Object.fromEntries((api.marks(active.document.uri) ?? []).map(({ line, status, text }) => [line, `${status}: ${text}`]));
      assert.deepEqual([3, 4, 6, 7, 15].map((line) => marks[line]), ['covered: toggle 1/1', 'partial: toggle_demo · toggle 2/4',
        'zero: toggle 0/1', 'neutral: toggle unmeasured', 'covered: line 5']);
      // A hidden preview keeps them for the next time it is shown.
      await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri('test/fixtures/control.sv')), { preview: false });
      await vscode.window.showTextDocument(active.document);
      assert.equal(api.marks(active.document.uri)?.length, Object.keys(marks).length);
      await vscode.commands.executeCommand('kirimasim.closeResults', run);
      assert.equal(api.marks(active.document.uri), undefined);
    } finally {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      if (api.registry.get(entry.key)) {
        await vscode.commands.executeCommand('kirimasim.closeResults', run);
      }
    }
  });

  await step('T09, T18 and T32: select coverage RTL by table index and revoke it on an unsaved edit', async () => {
    const source = uri('計測 [1].sv');
    const text = ['module coverage_position;', '  initial begin',
      '\t/*日本😀*/ a = 0; $display("again");', '  end', 'endmodule', ''].join('\r\n');
    await vscode.workspace.fs.writeFile(source, Buffer.from(text));
    const outputs: vscode.Uri[] = [];
    const jobs = new Jobs(api.services, async output => { outputs.push(output); }, {
      showOpenDialog: async () => [source],
      showInputBox: async () => 'coverage_position',
      showQuickPick: async items => items[1],
      showWarningMessage: async (_, _options, ...buttons) => buttons[0],
    });
    try {
      await jobs.launch('simulation');
    } finally {
      jobs.dispose();
    }
    assert.equal(outputs.length, 1);
    const entry = await api.open(outputs[0]);
    assert.ok(entry?.opened);
    const run = (await children(api.coverage)).find(n => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    const [group] = await lists(api.coverage, run);
    const [first, second] = await children(api.coverage, group);
    assert.match((await showDetails(first)).getText(), /Reported source 計測 \[1\].sv/);
    const go = (node: Node) => vscode.commands.executeCommand('kirimasim.goToSource', node);
    for (const [node, token] of [[first, 'a = 0'], [second, '$display']] as const) {
      await go(node);
      const preview = vscode.window.activeTextEditor!;
      assert.equal(preview.document.uri.scheme, 'kirimasim-detail');
      assert.equal(preview.document.uri.path, '/計測 [1].sv');
      assert.equal(preview.selection.start.line, 2);
      assert.equal(preview.selection.start.character, preview.document.lineAt(2).text.indexOf(token));
      assert.equal(vscode.languages.getDiagnostics(preview.document.uri).length, 0);
    }
    const checked = vscode.window.activeTextEditor!.document;
    assert.deepEqual(api.marks(checked.uri)?.map(({ line, text: label }) => [line, label]), [[3, 'coverage_position · line 1, 1']]);
    const edited = await editDocument(source, vscode.ViewColumn.Beside);
    try {
      await until('coverage preview revoked', () => checked.getText().includes('Source preview expired'));
      assert.equal(api.marks(checked.uri), undefined);
      await go(second);
      assert.equal(vscode.window.activeTextEditor?.document, edited);
    } finally {
      await vscode.window.showTextDocument(edited);
      await vscode.commands.executeCommand('workbench.action.files.revert');
      await vscode.commands.executeCommand('kirimasim.closeResults', run);
    }
  });

  await step('T18 and T32: navigate to a checked UTF-16 position and revoke its diagnostic', async () => {
    const source = uri('位置 [0].sv');
    const text = ['`include "diag.svh"', 'module error_demo;', '  initial begin',
      '\t/*日本😀*/ `FAIL; $display("again");', '  end', 'endmodule', ''].join('\r\n');
    await vscode.workspace.fs.writeFile(source, Buffer.from(text));
    const outputs: vscode.Uri[] = [];
    const jobs = new Jobs(api.services, async (output) => { outputs.push(output); }, {
      showOpenDialog: async () => [source],
      showInputBox: async () => 'error_demo',
      showQuickPick: async (items) => items[1],
      showWarningMessage: async (_, _options, ...buttons) => buttons[0],
    });
    try {
      await jobs.launch('simulation');
    } finally {
      jobs.dispose();
    }
    assert.equal(outputs.length, 1);
    const entry = await api.open(outputs[0], '.');
    assert.ok(entry?.opened);
    const run = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    assert.match(String(api.runs.getTreeItem(run).description), /Error reported/);
    const first = api.runs.getChildren(run).find((n) => n.type === 'firstError');
    assert.ok(first?.type === 'firstError');
    assert.doesNotMatch(first.value, /private/);
    assert.match(first.value, /位置 \[0\].sv, line 4, UTF-8 byte column 17/);
    const command = api.runs.getTreeItem(first).command;
    assert.ok(command?.command === 'kirimasim.goToSource');
    const go = () => vscode.commands.executeCommand(command.command, ...(command.arguments ?? []));
    await go();
    const preview = vscode.window.activeTextEditor;
    assert.ok(preview);
    const checked = preview.document.uri;
    assert.equal(checked.scheme, 'kirimasim-detail');
    assert.equal(checked.path, '/位置 [0].sv');
    assert.ok(preview.selection.start.isEqual(new vscode.Position(3, 10)));
    assert.equal(preview.document.lineAt(3).text.slice(10, 15), '`FAIL');
    const problem = await until('checked preview diagnostic', () =>
      vscode.languages.getDiagnostics(checked).find((d) => d.source === 'kirimasim'));
    assert.ok(problem.range.start.isEqual(preview.selection.start));
    assert.equal(problem.severity, vscode.DiagnosticSeverity.Error);
    assert.equal(problem.message, 'byte position token=***');
    assert.ok(!vscode.languages.getDiagnostics(source).some((d) => d.source === 'kirimasim'));
    // A second open of the same bytes has its own run, preview and diagnostic.
    await vscode.window.showTextDocument(preview.document, { preview: false });
    const second = await api.open(outputs[0]);
    const secondRun = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === second);
    assert.ok(secondRun);
    const secondError = api.runs.getChildren(secondRun).find((n) => n.type === 'firstError');
    assert.ok(secondError);
    await vscode.commands.executeCommand('kirimasim.goToSource', secondError);
    const another = vscode.window.activeTextEditor?.document.uri;
    assert.ok(another && another.toString() !== checked.toString());
    assert.equal(vscode.languages.getDiagnostics(another).length, 1);
    assert.ok(second);
    const reader = api.services.current(second.rootKey);
    assert.ok(reader);
    const request = reader.request;
    try {
      // A frame limit says nothing about the file. The source itself growing past its limit does.
      reader.request = async () => { throw ServiceError.of('LIMIT_EXCEEDED', 'Response too large'); };
      await vscode.commands.executeCommand('kirimasim.goToSource', secondError);
      assert.equal(second.state, 'open');
      assert.equal(vscode.languages.getDiagnostics(another).length, 1);
      reader.request = async () => {
        throw ServiceError.of('LIMIT_EXCEEDED', 'File too large', { path: '位置 [0].sv' });
      };
      await vscode.commands.executeCommand('kirimasim.goToSource', secondError);
      assert.equal(second.state, 'changed');
      assert.match(second.note ?? '', /kirimasim\.maxFileMegabytes/);
      assert.equal(vscode.languages.getDiagnostics(another).length, 0);
      await until('oversized source preview revoked', () =>
        vscode.window.activeTextEditor?.document.getText().includes('Source preview expired'));
      assert.equal(entry.state, 'open');
      assert.equal(vscode.languages.getDiagnostics(checked).length, 1);
    } finally {
      reader.request = request;
    }
    await vscode.commands.executeCommand('kirimasim.reopenResults', secondRun);
    const retry = api.runs.getChildren(secondRun).find((n) => n.type === 'firstError');
    assert.ok(retry);
    await vscode.commands.executeCommand('kirimasim.goToSource', retry);
    const recovered = vscode.window.activeTextEditor?.document.uri;
    assert.ok(recovered && recovered.toString() !== another.toString());
    assert.equal(vscode.languages.getDiagnostics(recovered).length, 1);
    await vscode.commands.executeCommand('kirimasim.closeResults', secondRun);
    assert.equal(vscode.languages.getDiagnostics(recovered).length, 0);
    assert.equal(vscode.languages.getDiagnostics(another).length, 0);
    assert.equal(vscode.languages.getDiagnostics(checked).length, 1);
    await vscode.window.showTextDocument(preview.document, { preview: false });
    const other = vscode.languages.createDiagnosticCollection('another-extension');
    try {
      other.set(checked, [new vscode.Diagnostic(problem.range, 'unrelated')]);
      await vscode.workspace.fs.writeFile(source, Buffer.from('// changed\n' + text));
      await until('first error preview revoked', () => entry.state === 'changed'
        && preview.document.getText().includes('Source preview expired'));
      assert.deepEqual(vscode.languages.getDiagnostics(checked).map((d) => d.message), ['unrelated']);
      assert.ok(!api.runs.getChildren(run).some((n) => n.type === 'firstError'));
      assert.ok(api.runs.getChildren(run).some((n) => n.type === 'field' && n.value.includes('UTF-8 byte column 17')));
      await go();
      assert.equal(vscode.window.activeTextEditor?.document, preview.document);
    } finally {
      other.dispose();
      await vscode.commands.executeCommand('kirimasim.closeResults', run);
    }
  });

  await step('T09, T18 and T32: open RTL from coverage and expire only its preview after an edit', async () => {
    const files = [uri('表 [1].sv'), uri('表 [2].sv')];
    const text = ['module source_table;', '  logic a;', '  // two points', '\t/*日本😀*/ c1: cover property (p); c2: cover property (q);',
      'endmodule', ''].join('\r\n');
    const write = (file: vscode.Uri, value: string) => vscode.workspace.fs.writeFile(file, Buffer.from(value));
    await write(files[0], text);
    await write(files[1], 'module other; endmodule\n');
    const simulate = async () => {
      const outputs: vscode.Uri[] = [];
      const jobs = new Jobs(api.services, async (output) => { outputs.push(output); }, {
        showOpenDialog: async () => files,
        showInputBox: async () => 'source_table',
        showQuickPick: async (items) => items[1],
        showWarningMessage: async (_, _options, ...buttons) => buttons[0],
      });
      try {
        await jobs.launch('simulation');
      } finally {
        jobs.dispose();
      }
      assert.equal(outputs.length, 1);
      const entry = await api.open(outputs[0]);
      assert.ok(entry?.opened);
      const run = (await children(api.coverage)).find((n) => n.type === 'run' && n.entry === entry);
      assert.ok(run);
      const items = (await lists(api.coverage, run)).filter((n) => n.type === 'item');
      assert.equal(items.length, 2);
      return { entry, run, items, go: (index: number) => vscode.commands.executeCommand('kirimasim.goToSource', items[index]) };
    };
    const { entry, run, items, go } = await simulate();
    assert.match((await showDetails(items[0])).getText(),
      /Reported source 表 \[1\]\.sv, line 4, byte column 17\nGo to Source checks/);
    const open = async (index: number, file: vscode.Uri, content: string, position: vscode.Position) => {
      await go(index);
      const editor = vscode.window.activeTextEditor;
      assert.ok(editor);
      assert.equal(editor.document.uri.scheme, 'kirimasim-detail');
      assert.equal(editor.document.uri.path, '/' + file.path.split('/').pop());
      assert.equal(editor.document.getText(), content);
      assert.ok(editor.selection.start.isEqual(position));
      return editor.document;
    };
    const expired = (doc: vscode.TextDocument) => doc.isClosed || doc.getText().includes('Source preview expired');
    const first = await open(0, files[0], text, new vscode.Position(3, 10));
    assert.equal(first.lineAt(3).text.slice(10, 13), 'c1:');
    // Column 0 leaves only the line. Keep both previews open for the edits below.
    await vscode.window.showTextDocument(first, { preview: false });
    const other = await open(1, files[1], 'module other; endmodule\n', new vscode.Position(0, 0));
    await vscode.window.showTextDocument(other, { preview: false });
    // Both cover statements belong to tb.dut, and each preview has only those of its own file.
    assert.deepEqual([first, other].map((doc) => api.marks(doc.uri)?.map((mark) => [mark.line, mark.status, mark.text])),
      [[[4, 'zero', 'tb.dut · cover 0']], [[1, 'zero', 'tb.dut · cover 0']]]);

    const dirty = await editDocument(files[0], vscode.ViewColumn.Beside);
    await until('edited source preview expired', () => expired(first));
    await go(0);
    assert.equal(vscode.window.activeTextEditor?.document, dirty);
    await vscode.commands.executeCommand('workbench.action.files.revert');
    await until('source edit reverted', () => !dirty.isDirty);
    assert.ok(!expired(other));
    const again = await open(0, files[0], text, new vscode.Position(3, 10));
    await vscode.window.showTextDocument(again, { preview: false });

    await write(files[0], '// changed\n' + text);
    await until('changed source preview expired', () => expired(again));
    const active = vscode.window.activeTextEditor?.document;
    await go(0);
    assert.equal(vscode.window.activeTextEditor?.document, active);
    // The counts belong to the run, so an RTL edit keeps the result and the other preview.
    assert.equal(entry.state, 'open');
    assert.ok(!expired(other));
    await write(files[0], text);
    await until('restored source reopened', async () => {
      // The notification for the write above can still arrive and expire the first attempt.
      await go(0);
      const doc = vscode.window.activeTextEditor?.document;
      return doc !== active && doc?.uri.scheme === 'kirimasim-detail' && doc.getText() === text;
    });
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
    await until('previews of a closed run expired', () => expired(other));

    // A `line directive in one input makes every reported name uncertain.
    await write(files[1], '`line 3 "表 [1].sv" 0\nmodule other; endmodule\n');
    const aliased = await simulate();
    const before = vscode.window.activeTextEditor?.document;
    await aliased.go(0);
    await aliased.go(1);
    assert.equal(vscode.window.activeTextEditor?.document, before);
    assert.equal(aliased.entry.state, 'open');
    await vscode.commands.executeCommand('kirimasim.closeResults', aliased.run);
  });

  await step('T09: a line directive in another input withholds first errors and definitions', async () => {
    const other = uri('別名 [2].sv');
    const plain = 'module other; endmodule\n';
    const errors = uri('位置 [0].sv');
    await vscode.workspace.fs.writeFile(errors, Buffer.from('module error_demo;\n\n\n\t/*日本😀*/ $error;\nendmodule\n'));
    for (const kind of ['simulation', 'inspect'] as const) {
      const launch = async (text: string) => {
        await vscode.workspace.fs.writeFile(other, Buffer.from(text));
        const outputs: vscode.Uri[] = [];
        const jobs = new Jobs(api.services, async (output) => { outputs.push(output); }, {
          showOpenDialog: async () => [other, kind === 'simulation' ? errors : uri('test/fixtures/design.sv')],
          showInputBox: async () => kind === 'simulation' ? 'error_demo' : 'demo',
          showQuickPick: async (items, options) => items[options.title === 'Select what to inspect' ? 0 : 1],
          showWarningMessage: async (_, _options, ...buttons) => buttons[0],
        });
        try {
          await jobs.launch(kind);
        } finally {
          jobs.dispose();
        }
        assert.equal(outputs.length, 1);
        const entry = await api.open(outputs[0]);
        assert.ok(entry?.opened);
        const view = kind === 'simulation' ? api.runs : api.design;
        const run = (await children(view)).find((n) => n.type === 'run' && n.entry === entry);
        assert.ok(run, `${kind}: ${entry.state} ${entry.note ?? ''}`);
        // The design loads its first page after the run appears.
        const node = await until(`${kind}: the first error or instance`, async () => (await children(view, run))
          .find((n) => n.type === (kind === 'simulation' ? 'firstError' : 'item')));
        const before = vscode.window.activeTextEditor?.document;
        const go = async () => {
          await vscode.commands.executeCommand('kirimasim.goToSource', node);
          return vscode.window.activeTextEditor?.document !== before;
        };
        return { entry, run, go };
      };
      const aliased = await launch('`line 3 "位置 [0].sv" 0\n' + plain);
      assert.equal(await aliased.go(), false);
      assert.equal(aliased.entry.state, 'open');
      await vscode.commands.executeCommand('kirimasim.closeResults', aliased.run);
      // The same directive in a file that the other input includes.
      const part = uri('部品 [3].svh');
      await vscode.workspace.fs.writeFile(part, Buffer.from('`line 3 "位置 [0].sv" 0\n'));
      const included = await launch(plain + '`include "部品 [3].svh"\n');
      assert.equal(await included.go(), false);
      await vscode.workspace.fs.writeFile(part, Buffer.from('// no directive\n'));
      assert.equal(await included.go(), true, `${kind}: ${included.entry.state} ${included.entry.note ?? ''}`);
      await vscode.commands.executeCommand('kirimasim.closeResults', included.run);
      // An edited input can no longer be searched. The result itself is still valid.
      const checked = await launch(plain);
      await vscode.workspace.fs.writeFile(other, Buffer.from('// edited\n' + plain));
      assert.equal(await checked.go(), false);
      assert.equal(checked.entry.state, 'open');
      await vscode.workspace.fs.writeFile(other, Buffer.from(plain));
      assert.equal(await checked.go(), true, `${kind}: ${checked.entry.state} ${checked.entry.note ?? ''}`);
      await vscode.commands.executeCommand('kirimasim.closeResults', checked.run);
    }
  });

  await step('IO-03 both formal methods use separate outputs and preserve their own evidence', async () => {
    const outputs = new Set<string>();
    for (const [backend, label] of [['native', 'Native'], ['informal', 'InFormal'], ['native', 'Native with antecedents']]) {
      const antecedents = label.includes('antecedents');
      const prompts: string[] = [];
      const answers = ['gate', '3'];
      const opened: Array<{ report: vscode.Uri; code: number | null }> = [];
      const jobs = new Jobs(api.services, async (report, _digest, code) => {
        opened.push({ report, code });
      }, {
        showOpenDialog: async (options) => options.canSelectMany ? undefined : [uri('test/fixtures/unr/gate.sv')],
        showInputBox: async () => answers.shift(),
        showQuickPick: async (choices) => choices.find((choice) => choice.label === label),
        showWarningMessage: async (_message, options, ...buttons) => {
          prompts.push(options.detail ?? '');
          return buttons[0];
        },
      });
      try {
        await jobs.launch('formal');
        assert.equal(prompts.length, 1);
        assert.match(prompts[0], /Depth  3 samples \(0 to 2\)/);
        assert.ok(prompts[0].includes('Checker  ' + backend));
        assert.equal(prompts[0].includes('Companion executable'), backend === 'informal');
        assert.equal(prompts[0].includes('--antecedents'), antecedents);
        assert.equal(opened.length, 1);
        assert.equal(opened[0].code, 0);
        const entry = await api.open(opened[0].report);
        assert.ok(entry?.runId);
        assert.equal(entry.opened?.backend, backend);
        assert.equal(entry.opened?.status, antecedents ? 'BOUNDED_SAFE' : 'COVERED');
        outputs.add(entry.path.split('/')[1]);
        const detail = await api.services.current(entry.rootKey)?.request<Record<string, unknown>>('results.detail',
          { runId: entry.runId, itemId: 'p1' });
        assert.ok(detail?.[backend === 'native' ? 'trace' : 'vcd']);
        if (antecedents) {
          const run = (await children(api.formal)).find((node) => node.type === 'run' && node.entry === entry);
          const [asserts] = await children(api.formal, run);
          const [idle] = await children(api.formal, asserts);
          assert.equal(api.formal.getTreeItem(idle).description, 'BOUNDED_SAFE · within depth 3 · never triggered');
          await vscode.commands.executeCommand('kirimasim.closeResults', run);
        }
      } finally {
        jobs.dispose();
      }
    }
    assert.equal(outputs.size, 3);
  });

  await step('IO-03 keep verified logs when a saved report has a different depth', async () => {
    const formal = api.registry.all().find((e) => e.path.startsWith('runs/') && e.opened?.backend === 'informal');
    assert.ok(formal);
    const directory = uri(formal.path.split('/').slice(0, 2).join('/'));
    await changeRecordedRequest(directory, (recorded) => {
      recorded.depth = 4;
      recorded.args[1] = '4';
    });
    const saved = await api.open(directory);
    assert.equal(saved?.opened?.depth, 4);
    const record = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === saved);
    assert.ok(record);
    const outputs = () => api.runs.getChildren(record).filter((n) => n.type === 'output');
    const link = outputs().find((n) => !n.streamId);
    assert.ok(link);
    const before = api.registry.all().length;
    await vscode.commands.executeCommand('kirimasim.openRunOutput', link);
    assert.equal(api.registry.all().length, before);
    assert.equal(saved?.state, 'open');
    assert.equal(saved?.opened?.inputMismatch, true);
    assert.equal(outputs().length, 2);
    assert.ok(outputs().every((n) => n.streamId));
    const log = await showRunLog(record, 'stdout.log');
    assert.match(log.getText(), /Synthetic output only/);
  });

  await step('T12 failed launch or capture never offers unrelated files', async () => {
    const runId = 'e'.repeat(32);
    const output = 'runs/' + runId;
    const directory = uri(output);
    const started = '2026-12-17T06:00:00+00:00';
    const request = Buffer.from(JSON.stringify({ runId, output, started, kind: 'simulation', top: 'demo',
      sources: { 'demo.sv': 'c'.repeat(64) }, executableSha256: 'b'.repeat(64), result: output + '/result.json' }));
    const completion = { runId, started, ended: started, seq: 1, state: 'failedToStart',
      requestSha256: createHash('sha256').update(request).digest('hex') };
    await vscode.workspace.fs.createDirectory(directory);
    await vscode.workspace.fs.writeFile(uri(output + '/request.json'), request);
    for (const file of ['stdout.log', 'result.json']) {
      await vscode.workspace.fs.writeFile(uri(output + '/' + file), Buffer.from('unrelated'));
    }
    for (const status of [completion, { ...completion, outputConflict: true }, { ...completion, inputsChanged: true },
      { ...completion, state: 'endUnconfirmed', seq: 2, logSha256: {} }]) {
      await vscode.workspace.fs.writeFile(uri(output + '/completion.json'), Buffer.from(JSON.stringify(status)));
      const entry = await api.open(directory);
      assert.ok(entry?.opened);
      assert.equal(entry.opened.state, status.state);
      assert.deepEqual(entry.opened.streams, []);
      const run = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === entry);
      assert.ok(run);
      const rows = api.runs.getChildren(run);
      const label = String(api.runs.getTreeItem(run).description);
      assert.match(label, status.state === 'failedToStart' ? /Failed to start/ : /End unconfirmed/);
      if ('outputConflict' in status) {
        assert.ok(rows.some((n) => n.type === 'field' && n.label === 'Warning' && n.value.includes('fresh directory')));
      }
      if ('inputsChanged' in status) {
        assert.ok(rows.some((n) => n.type === 'field' && n.label === 'Warning' && n.value.includes('new preview')));
      }
      if ('logSha256' in status) {
        assert.ok(rows.some((n) => n.type === 'message' && n.label.includes('Log capture could not start')));
      }
      assert.ok(!rows.some((n) => n.type === 'output'));
      await vscode.commands.executeCommand('kirimasim.closeResults', run);
    }
  });

  await step('T12 and T37 a missing completion cannot turn the request into a log', async () => {
    const runId = 'f'.repeat(32);
    const output = 'runs/' + runId;
    const directory = uri(output);
    const request = uri(output + '/request.json');
    const stderr = uri(output + '/stderr.log');
    const data = Buffer.from(await vscode.workspace.fs.readFile(request));
    const entry = await api.open(directory);
    assert.equal(entry?.opened?.state, 'endUnconfirmed');
    const run = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    const rows = api.runs.getChildren(run);
    assert.ok(rows.some((n) => n.type === 'message' && n.label.includes('Cannot show stderr.log')
      && n.label.includes('request.json')));
    assert.ok(!rows.some((n) => n.type === 'output' && n.label.includes('stderr.log')));
    assert.doesNotMatch(JSON.stringify(entry.opened), /private-argument/);
    const log = await showRunLog(run, 'stdout.log');
    assert.match(log.getText(), /partial output/);
    // Replace the link in one operation. With unlink followed by create, the deletion
    // could trigger a reload before the creation event invalidated the new preview.
    const replacement = uri(output + '/replacement.log');
    writeFileSync(replacement.fsPath, 'restored diagnostic', { flag: 'wx' });
    renameSync(replacement.fsPath, stderr.fsPath);
    await until('restored diagnostic', () => entry.state === 'changed');
    // This log could not be read at opening, so nothing shows that it is the same.
    assert.match(entry.note ?? '', /^VS Code reported .*\/stderr\.log/);
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    const restored = await showRunLog(run, 'stderr.log');
    assert.match(restored.getText(), /no hash[\s\S]*restored diagnostic/);
    assert.doesNotMatch(restored.getText(), /private-argument/);
    assert.ok(Buffer.from(await vscode.workspace.fs.readFile(request)).equals(data));
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('T32 a failed direct record check revokes output even before a file event', async () => {
    const formal = api.registry.all().find((e) => e.path.startsWith('runs/') && e.opened?.backend === 'native');
    assert.ok(formal);
    const directory = formal.path.split('/').slice(0, 2).join('/');
    const entry = await api.open(uri(directory));
    assert.ok(entry?.opened);
    const run = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    const actions = () => api.runs.getChildren(run).filter((n) => n.type === 'output');
    const log = actions().find((n) => n.label.includes('stdout.log'));
    assert.ok(log);
    await vscode.commands.executeCommand('kirimasim.openRunOutput', log);
    const pinned = vscode.window.activeTextEditor?.document;
    assert.ok(pinned && pinned.getText().includes('Synthetic output only'));
    await vscode.commands.executeCommand('workbench.action.keepEditor');
    const reader = api.services.current(entry.rootKey);
    assert.ok(reader);
    const request = reader.request;
    const snapshot = entry.opened;
    const reopen = () => vscode.commands.executeCommand('kirimasim.reopenResults', run);
    try {
      for (const code of ['TIMEOUT', 'LIMIT_EXCEEDED']) {
        reader.request = async () => { throw ServiceError.of(code, 'Synthetic IPC failure'); };
        await reopen();
        assert.equal(entry.state, 'open');
        assert.equal(actions().length, 3);
        assert.match(pinned.getText(), /Synthetic output only/);
      }
      reader.request = async () => {
        throw ServiceError.of('INTEGRITY_ERROR', 'Inconsistent record', { field: 'requestSha256' });
      };
      await reopen();
      assert.equal(entry.state, 'changed');
      assert.equal(entry.opened, snapshot);
      assert.equal(entry.opened.recordedExitCode, 0);
      assert.match(entry.note ?? '', /Reopening failed.*INTEGRITY_ERROR/);
      assert.equal(actions().length, 0);
      await until('withhold pinned log after a failed reload', () => pinned.getText().includes('Reopen the run'));
    } finally {
      reader.request = request;
    }
    await reopen();
    assert.equal(entry.state, 'open');
    assert.notEqual(entry.runId, snapshot.runId);
    assert.equal(actions().length, 3);
    const restored = await showRunLog(run, 'stdout.log');
    await vscode.commands.executeCommand('workbench.action.keepEditor');
    const stderr = actions().find((n) => n.label.includes('stderr.log'));
    assert.ok(stderr?.streamId);
    try {
      // A completion can arrive or change during the read, before any file event.
      reader.request = async <T>(method: string, params: Parameters<typeof request>[1]) => {
        assert.equal(method, 'results.detail');
        assert.equal(params.itemId, stderr.streamId);
        assert.equal(params.log, true);
        return { runId: entry.runId, itemId: stderr.streamId,
          changed: { path: directory + '/completion.json', reason: 'Completion changed during preview' } } as T;
      };
      await vscode.commands.executeCommand('kirimasim.openRunOutput', stderr);
      assert.equal(entry.state, 'changed');
      assert.equal(entry.note, 'Completion changed during preview');
      assert.equal(actions().length, 0);
      await until('revoke the other log of the same execution', () => restored.getText().includes('Reopen the run'));
    } finally {
      reader.request = request;
    }
    await vscode.commands.executeCommand('kirimasim.closeResults', run);
  });

  await step('UI-01 and UI-08 recover an execution record, read its logs and reopen a checked report', async () => {
    const formal = api.registry.all().find((e) => e.path.startsWith('runs/') && e.opened?.backend === 'native');
    assert.ok(formal);
    const directory = formal.path.split('/').slice(0, 2).join('/');
    const entry = await api.open(uri(directory));
    assert.ok(entry?.opened);
    assert.equal(entry.opened.kind, 'execution');
    assert.equal(entry.opened.state, 'finished');
    assert.equal(entry.opened.recordedExitCode, 0);
    assert.equal(entry.opened.observedExitCode, null);
    const run = (await children(api.runs)).find((n) => n.type === 'run' && n.entry === entry);
    assert.ok(run);
    assert.match(String(api.runs.getTreeItem(run).description), /formal · gate · Finished/);
    const actions = () => api.runs.getChildren(run).filter((n) => n.type === 'output');
    const [report, stdout, stderr] = actions();
    assert.equal(actions().length, 3);
    assert.match(report.label, /report.json/);
    assert.match(stdout.label, /stdout.log/);
    assert.match(stderr.label, /stderr.log/);
    assert.equal(api.runs.getTreeItem(stderr).command?.command, 'kirimasim.openRunOutput');
    await vscode.commands.executeCommand('kirimasim.openRunOutput', stderr);
    const doc = vscode.window.activeTextEditor?.document;
    assert.equal(doc?.uri.scheme, 'kirimasim-detail');
    assert.match(doc?.getText() ?? '', /試験/);
    assert.doesNotMatch(doc?.getText() ?? '', /fake-private-value|command:example/);
    await vscode.commands.executeCommand('kirimasim.openRunOutput', stdout);
    assert.match(vscode.window.activeTextEditor?.document.getText() ?? '', /Synthetic output only/);

    api.services.release(folder.uri.toString());
    assert.equal(entry.state, 'disconnected');
    assert.equal(actions().length, 0);
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    assert.equal(entry.state, 'open');
    const count = api.registry.all().length;
    await vscode.commands.executeCommand('kirimasim.openRunOutput', report);
    assert.equal(api.registry.all().length, count, 'old output action is stale');
    const reader = api.services.current(entry.rootKey);
    assert.ok(reader);
    const request = reader.request;
    try {
      reader.request = async () => { throw ServiceError.of('TIMEOUT', 'Synthetic timeout'); };
      await vscode.commands.executeCommand('kirimasim.openRunOutput', actions()[0]);
      assert.equal(entry.state, 'open', 'a timeout says nothing about the record on disk');
      assert.equal(api.registry.all().length, count);
    } finally {
      reader.request = request;
    }
    await vscode.commands.executeCommand('kirimasim.openRunOutput', actions()[0]);
    assert.equal(api.registry.all().length, count + 1);
    const reopened = api.registry.all().at(-1);
    assert.equal(reopened?.opened?.kind, 'formal');
    assert.equal(reopened?.opened?.observedExitCode, null);

    const freshLog = actions()[2];
    await vscode.commands.executeCommand('kirimasim.openRunOutput', freshLog);
    const original = vscode.window.activeTextEditor?.document;
    assert.ok(original && original.getText().includes('試験'));
    await vscode.commands.executeCommand('workbench.action.keepEditor');
    try {
      reader.request = async () => { throw ServiceError.of('TIMEOUT', 'Synthetic log timeout'); };
      await vscode.commands.executeCommand('kirimasim.openRunOutput', freshLog);
      const failed = vscode.window.activeTextEditor?.document;
      assert.match(failed?.getText() ?? '', /Synthetic log timeout/);
      assert.doesNotMatch(failed?.getText() ?? '', /試験/);
      assert.equal(entry.state, 'open', 'a timeout allows a retry');

      // The reader can detect a replacement before the workspace watcher reports it.
      reader.request = async () => {
        throw ServiceError.of('STALE_REFERENCE', 'file changed after opening', { path: directory + '/stderr.log' });
      };
      await vscode.commands.executeCommand('kirimasim.openRunOutput', freshLog);
      assert.equal(entry.state, 'changed');
      assert.equal(actions().length, 0);
      await until('withhold pinned log after a failed check', () => original.getText().includes('Reopen the run'));
    } finally {
      reader.request = request;
    }
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    await vscode.commands.executeCommand('kirimasim.openRunOutput', actions()[2]);
    const live = vscode.window.activeTextEditor?.document;
    assert.match(live?.getText() ?? '', /試験/);
    await vscode.workspace.fs.writeFile(uri(directory + '/stderr.log'), Buffer.from('replaced'));
    await until('changed execution record', () => entry.state === 'changed' ? true : undefined);
    await until('withheld log', () => live?.getText().includes('Reopen the run') ? true : undefined);
    assert.equal(actions().length, 0);
    await vscode.commands.executeCommand('kirimasim.reopenResults', run);
    assert.ok(api.runs.getChildren(run).some((n) => n.type === 'message' && n.label.includes('SHA-256 of stderr.log')));
    const remaining = actions();
    assert.equal(remaining.length, 2);
    assert.match(remaining[0].label, /report\.json/);
    assert.match(remaining[1].label, /stdout\.log/);
  });

  await step('T13 and T37 apply the new file limit on reopen without stopping a running tool', async () => {
    const config = vscode.workspace.getConfiguration('kirimasim', folder.uri);
    const original = config.inspect<number>('maxFileMegabytes')?.workspaceValue;
    const limit = (value?: number) => config.update('maxFileMegabytes', value, vscode.ConfigurationTarget.Workspace);
    const name = 'limit-design.json';
    const data = await vscode.workspace.fs.readFile(uri('docs/example/design.json'));
    await vscode.workspace.fs.writeFile(uri(name), Buffer.concat([data, Buffer.alloc(1024 * 1024, 32)]));
    const request = { kind: 'simulation' as const, top: 'hold', sources: ['limit.sv'], instrument: false };
    await vscode.workspace.fs.writeFile(uri('limit.sv'), Buffer.from('module hold; endmodule\n'));
    const client = api.services.runner(folder, request);
    try {
      const first = await api.open(uri(name));
      assert.ok(first?.opened);
      await limit(1);
      assert.equal(first.state, 'disconnected');
      assert.match(first.note ?? '', /file size limit changed/i);
      assert.equal(api.services.current(first.rootKey), undefined);
      await api.open(uri(name));
      const refused = api.registry.all().find((e) => e.path === name && e.state === 'quarantined');
      assert.equal(refused?.error?.code, 'LIMIT_EXCEEDED');
      const run = api.runs.getChildren().find((n) => n.type === 'run' && n.entry === refused);
      assert.ok(run && refused);

      await client.start();
      const plan = await client.request<Preview>('runs.preview', { ...request, timeoutSeconds: 20 });
      const pending = new Job(plan, client).run(() => undefined);
      await until('simulator ready', async () => {
        const log = uri(plan.output + '/stdout.log');
        const stat = await vscode.workspace.fs.stat(log).then((s) => s, () => undefined);
        return stat?.size ? true : undefined;
      });
      await limit(2);
      assert.equal(client.closed, undefined);
      assert.equal(api.services.current(first.rootKey), undefined);
      await vscode.commands.executeCommand('kirimasim.reopenResults', run);
      assert.equal(refused.state, 'open');
      assert.equal(refused.opened?.total, 4);
      assert.equal(refused.error, undefined);
      assert.notEqual(first.connection, refused.connection);
      assert.equal(first.state, 'disconnected');
      await vscode.workspace.fs.writeFile(uri(plan.output + '/release'), Buffer.alloc(0));
      const end = await pending;
      assert.equal(end.state, 'finished');
      assert.equal(end.exitCode, 0);
    } finally {
      client.dispose();
      await limit(original);
    }
  });

  await step('closing releases the runs', async () => {
    for (const entry of api.registry.all()) {
      const run: Node = { type: 'run', view: 'kirimasim.runs', entry };
      await vscode.commands.executeCommand('kirimasim.closeResults', run);
    }
    assert.equal(api.registry.all().length, 0);
  });
}

async function untrusted(api: Api, folder: vscode.WorkspaceFolder): Promise<void> {
  await step('T22 Restricted Mode starts neither Python nor a tool', async () => {
    assert.equal(vscode.workspace.isTrusted, false);
    await vscode.commands.executeCommand('kirimasim.openLintReport', vscode.Uri.joinPath(folder.uri, 'tb/report.en.json'));
    await vscode.commands.executeCommand('kirimasim.openLintGate', vscode.Uri.joinPath(folder.uri, 'project/en'));
    await assert.rejects(api.lint.open(vscode.Uri.joinPath(folder.uri, 'tb/report.en.json'),
      vscode.Uri.joinPath(folder.uri, 'tb/selected.json')), /trusted|信頼/);
    await vscode.commands.executeCommand('kirimasim.newUvmProject');
    await vscode.commands.executeCommand('kirimasim.openUvmProject');
    assert.throws(() => api.services.project(folder), /trusted|信頼/);
    await vscode.commands.executeCommand('kirimasim.openResults', vscode.Uri.joinPath(folder.uri, 'docs/example/report.json'));
    await vscode.commands.executeCommand('kirimasim.openResults', vscode.Uri.joinPath(folder.uri, 'docs/example/design.json'));
    await vscode.commands.executeCommand('kirimasim.openResults', vscode.Uri.joinPath(folder.uri, 'docs/example/regression'));
    await vscode.commands.executeCommand('kirimasim.openRegressionLog');
    await vscode.commands.executeCommand('kirimasim.openWaveform', vscode.Uri.joinPath(folder.uri, 'wave.vcd'));
    // The viewer rejects remote folders before checking trust on the local host.
    const refusal = vscode.env.remoteName ? vscode.l10n.t('Surfer requires a local workspace folder.')
      : vscode.l10n.t('The workspace is not trusted.');
    assert.throws(() => api.services.viewer(folder), { name: 'ServiceError', message: refusal });
    await vscode.commands.executeCommand('kirimasim.openRunOutput', { type: 'output' });
    await vscode.commands.executeCommand('kirimasim.goToSource', { type: 'item', kind: 'design', item: { definitionSource: {} } });
    await vscode.commands.executeCommand('kirimasim.openSchematic', { type: 'item', kind: 'design', item: { schematic: {} } });
    assert.equal(api.schematic.current, undefined);
    await vscode.commands.executeCommand('kirimasim.openSpiceSchematic', vscode.Uri.joinPath(folder.uri, 'spice/top.sp'));
    assert.equal(api.spice.current, undefined);
    await vscode.commands.executeCommand('kirimasim.openSpiceWaveform', vscode.Uri.joinPath(folder.uri, 'docs/example/report.json'));
    await vscode.commands.executeCommand('kirimasim.runSpice', vscode.Uri.joinPath(folder.uri, 'spice/top.sp'));
    await vscode.commands.executeCommand('kirimasim.startSpicePaused', vscode.Uri.joinPath(folder.uri, 'spice/top.sp'));
    await vscode.commands.executeCommand('kirimasim.resumeSpice');
    assert.equal(api.waves.open.length, 0);
    await vscode.commands.executeCommand('kirimasim.goToSource', { type: 'firstError' });
    const entry = await api.open(vscode.Uri.joinPath(folder.uri, 'docs/example/report.json'));
    assert.equal(entry, undefined);
    assert.equal(api.registry.all().length, 0);
    assert.equal(api.services.current(folder.uri.toString()), undefined);
    await vscode.commands.executeCommand('kirimasim.compareResults');
    await vscode.commands.executeCommand('kirimasim.filterFormal');
    await vscode.commands.executeCommand('kirimasim.filterCoverage');
    await vscode.commands.executeCommand('kirimasim.openFormalWithPlan');
    await vscode.commands.executeCommand('kirimasim.runSimulation');
    await vscode.commands.executeCommand('kirimasim.inspectDesign');
    await vscode.commands.executeCommand('kirimasim.runFormal');
    await vscode.commands.executeCommand('kirimasim.scanUnr');
    await vscode.commands.executeCommand('kirimasim.cancelRun');
    assert.throws(() => api.services.runner(folder, { kind: 'scan', plan: 'plan.json' }), /trusted|信頼/);
    assert.equal(api.services.current(folder.uri.toString()), undefined);
  });
  // Optional interactive step in the disposable profile. The suite cannot grant trust itself.
  if (process.env.KIRIMASIM_TEST_GRANT_TRUST === '1') {
    await step('T35 granting trust starts nothing until an explicit open', async () => {
      await vscode.commands.executeCommand('workbench.trust.manage');
      await until('Trust in the test workspace', () => vscode.workspace.isTrusted, 90_000);
      assert.equal(api.registry.all().length, 0);
      assert.equal(api.services.current(folder.uri.toString()), undefined);
      const opened = await api.open(vscode.Uri.joinPath(folder.uri, 'docs/example/report.json'));
      assert.equal(opened?.opened?.kind, 'formal');
    });
  }
}

export async function run(): Promise<void> {
  writeFileSync(report, `VS Code ${vscode.version}, mode ${process.env.KIRIMASIM_TEST_MODE}\n`);
  // The runner uses it to see that this process ended even if the window stays open.
  if (process.env.KIRIMASIM_TEST_REPORT) {
    writeFileSync(report + '.host', String(process.pid));
  }
  const ext = vscode.extensions.getExtension('kirimasim.kirimasim-vscode');
  assert.ok(ext, 'the extension is loaded');
  const api = (await ext.activate()) as Api;
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder, 'a workspace folder is open');
  if (process.env.KIRIMASIM_TEST_MODE === 'untrusted') {
    await untrusted(api, folder);
  } else if (process.env.KIRIMASIM_TEST_SCHEMATICS) {
    await drawAll(api, folder);
  } else {
    try {
      await trusted(api, folder);
    } catch (error) {
      // VS Code 1.90 does not start another watcher after a crash. The runner knows this line.
      await watched(folder, 10_000).catch(() => say(WATCHER_LOST));
      throw error;
    }
  }
  say('ALL PASSED');
}
