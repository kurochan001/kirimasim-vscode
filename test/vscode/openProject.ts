// Optional second desktop window. The trusted suite generated this project in a disposable root.
import { strict as assert } from 'node:assert';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { Api } from '../../src/extension';
import { Projects } from '../../src/projects';

export async function run(): Promise<void> {
  writeFileSync(process.env.KIRIMASIM_TEST_REPORT! + '.host', String(process.pid));
  const [folder] = vscode.workspace.workspaceFolders!;
  assert.equal(realpathSync(folder.uri.fsPath), realpathSync(process.env.KIRIMASIM_TEST_PROJECT!));
  const extension = vscode.extensions.getExtension<Api>('kirimasim.kirimasim-vscode')!;
  const api = await extension.activate();
  assert.equal(api.services.current(folder.uri.toString()), undefined);
  assert.equal(api.runs.getChildren().length, 0);
  const recent = JSON.parse(readFileSync(path.join(path.dirname(process.env.KIRIMASIM_TEST_REPORT!), 'recent.json'), 'utf8'));
  const memory = { get: () => recent, update: async () => undefined };
  const projects = new Projects(api.services, memory, { info: () => undefined }, undefined, memory);
  assert.equal(projects.getChildren().length, 5);
  await projects.document(projects.getChildren()[0]);
  assert.ok(vscode.window.activeTextEditor?.document.getText().includes('real_dma'));
  projects.dispose();
  assert.ok(!existsSync(vscode.Uri.joinPath(folder.uri, 'runs').fsPath));
  writeFileSync(process.env.KIRIMASIM_TEST_REPORT!, 'ok   U3 generated folder and README in a new VS Code window\n');
}
