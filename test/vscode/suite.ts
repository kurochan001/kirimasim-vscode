// The integration suite, run inside VS Code by test/vscode/run.ts. It writes a report file,
// and throws on the first failure so that VS Code exits with a nonzero code.

import { strict as assert } from 'node:assert';
import { appendFileSync, writeFileSync } from 'node:fs';
import * as vscode from 'vscode';
import type { Api } from '../../src/extension';
import type { Node } from '../../src/views';

const report = process.env.KIRIMASIM_TEST_REPORT ?? '/dev/null';
const say = (line: string) => appendFileSync(report, line + '\n');

async function children(provider: vscode.TreeDataProvider<Node>, node?: Node): Promise<Node[]> {
  return (await provider.getChildren(node)) ?? [];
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

function itemLabels(nodes: Node[]): string[] {
  return nodes.filter((n) => n.type === 'item').map((n) => (n.type === 'item' ? String(n.item.id ?? n.item.name) : ''));
}

async function trusted(api: Api, folder: vscode.WorkspaceFolder): Promise<void> {
  const uri = (rel: string) => vscode.Uri.joinPath(folder.uri, rel);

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

  await step('ENV-06 a file outside the workspace folder is refused', async () => {
    const before = api.registry.all().length;
    await api.open(vscode.Uri.file('/etc/hosts'));
    assert.equal(api.registry.all().length, before);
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
    await vscode.commands.executeCommand('kirimasim.openResults', vscode.Uri.joinPath(folder.uri, 'docs/example/report.json'));
    const entry = await api.open(vscode.Uri.joinPath(folder.uri, 'docs/example/report.json'));
    assert.equal(entry, undefined);
    assert.equal(api.registry.all().length, 0);
    assert.equal(api.services.current(folder.uri.toString()), undefined);
    await vscode.commands.executeCommand('kirimasim.compareResults');
    await vscode.commands.executeCommand('kirimasim.filterFormal');
    assert.equal(api.services.current(folder.uri.toString()), undefined);
  });
}

export async function run(): Promise<void> {
  writeFileSync(report, `VS Code ${vscode.version}, mode ${process.env.KIRIMASIM_TEST_MODE}\n`);
  const ext = vscode.extensions.getExtension('kirimasim.kirimasim-vscode');
  assert.ok(ext, 'the extension is loaded');
  const api = (await ext.activate()) as Api;
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder, 'a workspace folder is open');
  if (process.env.KIRIMASIM_TEST_MODE === 'untrusted') {
    await untrusted(api, folder);
  } else {
    await trusted(api, folder);
  }
  say('ALL PASSED');
}
