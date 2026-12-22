// T21 in a dedicated extension test host. Only the generated workspace may lose a folder.
import { strict as assert } from 'node:assert';
import { release } from 'node:os';
import { join } from 'node:path';
import * as vscode from 'vscode';
import type { Api } from '../../src/extension';
import type { DetailResult } from '../../src/protocol';

/** Change the workspace folders and wait for the change, before any further change is allowed. */
export async function changeFolders(start: number, deleteCount: number, ...add: Array<{ uri: vscode.Uri; name?: string }>): Promise<void> {
  const changed = new Promise<void>((resolve) => {
    const sub = vscode.workspace.onDidChangeWorkspaceFolders(() => {
      sub.dispose();
      resolve();
    });
  });
  assert.ok(vscode.workspace.updateWorkspaceFolders(start, deleteCount, ...add), 'the folder change is accepted');
  await Promise.race([changed, new Promise((_, reject) => setTimeout(() => reject(new Error('no folder change')), 15_000))]);
}

export async function run(): Promise<void> {
  const ext = vscode.extensions.getExtension<Api>('kirimasim.kirimasim-vscode');
  assert.ok(ext);
  const host = vscode.env.remoteName ?? 'local';
  console.log(`T21 VS Code ${vscode.version} · ${host} · ${process.platform} ${release()}`);
  if (host === 'wsl') {
    assert.equal(process.platform, 'linux');
  }
  assert.ok(vscode.workspace.isTrusted, 'T21 requires a trusted development workspace');
  const api = await ext.activate();
  const root = join(__dirname, 't21');
  const roots = vscode.workspace.workspaceFolders;
  const checkWorkspace = () => {
    assert.equal(vscode.workspace.workspaceFile?.fsPath, join(root, 't21.code-workspace'));
    assert.deepEqual(vscode.workspace.workspaceFolders?.map(f => f.uri.fsPath), ['a', 'b'].map(name => join(root, name)));
  };
  assert.ok(roots);
  checkWorkspace();
  const [a, b] = await Promise.all(roots.map(async ({ name, uri }) => {
    const entry = await api.open(vscode.Uri.joinPath(uri, 'report.json'));
    assert.ok(entry?.runId && entry.opened);
    assert.equal(entry.rootKey, uri.toString());
    assert.equal(entry.opened.top, 'remote_' + name);
    const client = api.services.current(entry.rootKey);
    assert.ok(client && client.connection === entry.connection);
    return { entry, client, runId: entry.runId };
  }));
  assert.notEqual(a.client.connection, b.client.connection);
  await assert.rejects(api.compareKeys([a, b].map(r => ({ runKey: r.entry.key, itemId: 'p1' }))),
    { code: 'INVALID_INPUT' });
  checkWorkspace();
  await changeFolders(1, 1);
  assert.equal(api.services.current(b.entry.rootKey), undefined);
  assert.equal(api.services.current(a.entry.rootKey), a.client);
  const detail = await a.client.request<DetailResult>('results.detail', { runId: a.runId, itemId: 'p1' });
  assert.equal(detail.id, 'cp_10');
  assert.equal(detail.status, 'COVERED');
  assert.ok(detail.trace && !detail.changed);
  console.log(`T21 passed (${host}) · remote_a / remote_b · comparison refused · cp_10 after removing b`);
}
