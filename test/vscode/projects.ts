import { strict as assert } from 'node:assert';
import { existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { Api } from '../../src/extension';
import { ProjectDialogs, Projects } from '../../src/projects';

type ChangeFolders = (start: number, remove: number, ...add: { uri: vscode.Uri }[]) => Promise<void>;

function testMemory() {
  const values = new Map<string, unknown>();
  return {
    values,
    get: <T>(key: string, fallback?: T) => (values.get(key) ?? fallback) as T,
    update: async (key: string, value: unknown) => { values.set(key, value); },
  };
}

export async function checkProjectRoots(api: Api, changeFolders: ChangeFolders): Promise<void> {
  const [a, b] = vscode.workspace.workspaceFolders!;
  const template = vscode.Uri.joinPath(b.uri, '../ひな 形');
  const data = testMemory();
  let target = a;
  let name = 'shared_dma';
  let approvals = 0;
  const messages: string[] = [];
  const controller = new Projects(api.services, data, { info: () => undefined }, {
    showInputBox: async () => name,
    showOpenDialog: async o => [o.openLabel === 'Select Template Path' ? template : target.uri],
    showQuickPick: async items => 'folder' in items[0] ? items[target.index] : items[0],
    showWarningMessage: async (_, _options, ...actions) => {
      assert.ok(++approvals <= 6, 'no extra preview or creation');
      return actions[0];
    },
    openFolder: async () => undefined,
    notify: message => { messages.push(message); },
  }, data);
  const readmes = () => controller.getChildren().filter(t => t.label === 'README');
  const activeDocument = () => vscode.window.activeTextEditor?.document.uri.toString();
  let visible = 0;
  const subscription = controller.onDidChangeTreeData(() => { visible = readmes().length; });
  try {
    await controller.create();
    const [original] = readmes();
    assert.ok(original, messages.join('\n'));
    target = b;
    await controller.create();
    assert.equal(controller.getChildren().length, 10, messages.join('\n'));
    const [first, second] = readmes();
    assert.equal(first, original);
    assert.equal(controller.getTreeItem(first).description, 'a / shared_dma');
    assert.equal(controller.getTreeItem(second).description, 'b / shared_dma');
    for (const [topic, folder] of [[first, a], [second, b]] as const) {
      const readme = vscode.Uri.joinPath(folder.uri, name, 'README.md');
      assert.equal(controller.getTreeItem(topic).tooltip, readme.fsPath);
      await controller.document(topic);
      assert.equal(activeDocument(), readme.toString());
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    }

    name = 'next_dma';
    await controller.create();
    assert.equal(controller.getChildren().length, 10);
    assert.equal(readmes()[0], original);
    const current = readmes()[1];
    assert.notEqual(current, second);
    assert.equal(controller.getTreeItem(second).command, undefined);
    await controller.document(second);
    assert.equal(activeDocument(), undefined, 'a replaced link must be inert');
    await changeFolders(1, 1);
    assert.equal(visible, 1);
    assert.deepEqual(readmes(), [original]);
    await controller.document(original);
    assert.equal(activeDocument(), vscode.Uri.joinPath(a.uri, 'shared_dma', 'README.md').toString());
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await changeFolders(1, 0, { uri: b.uri });
    await controller.document(current);
    assert.equal(activeDocument(), undefined, 'removing and adding a root must retire old actions');
    assert.deepEqual(readmes(), [original]);

    // Adding the generated project itself restores the last guide without running the template again.
    const project = vscode.Uri.joinPath(b.uri, name);
    await changeFolders(2, 0, { uri: project });
    assert.equal(visible, 2);
    const restored = readmes()[1];
    assert.ok(restored && restored !== current);
    assert.equal(api.services.current(project.toString()), undefined);
    await controller.document(restored);
    assert.equal(activeDocument(), vscode.Uri.joinPath(project, 'README.md').toString());
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    await changeFolders(2, 1);
    assert.equal(visible, 1);
    assert.deepEqual(readmes(), [original]);
    assert.equal(approvals, 6);
  } finally {
    subscription.dispose();
    controller.dispose();
    if (vscode.workspace.workspaceFolders?.length === 3) { await changeFolders(2, 1); }
    if (vscode.workspace.workspaceFolders?.length === 1) { await changeFolders(1, 0, { uri: b.uri }); }
  }
}

export async function checkProjects(api: Api): Promise<void> {
  const [a, b] = vscode.workspace.workspaceFolders!;
  const location = vscode.Uri.joinPath(b.uri, "検証 ' space");
  mkdirSync(location.fsPath);
  const template = vscode.Uri.joinPath(b.uri, '../ひな 形');
  const commands = await vscode.commands.getCommands(true);
  for (const id of ['kirimasim.newUvmProject', 'kirimasim.openUvmProject', 'kirimasim.project.focus']) {
    assert.ok(commands.includes(id), id);
  }
  await vscode.commands.executeCommand('kirimasim.project.focus');
  const config = vscode.workspace.getConfiguration('kirimasim');
  const workspace = vscode.ConfigurationTarget.Workspace;
  const user = vscode.ConfigurationTarget.Global;
  const data = testMemory();
  const output = vscode.Uri.joinPath(location, 'my_dma');
  const messages: string[] = [];
  const logs: string[] = [];
  const answers: string[] = [];
  const opened: vscode.Uri[] = [];
  let chooseTemplate = 0;
  let opening = false;
  let pickCount = 0;
  let accept = 0;
  let name = 'my_dma';
  let root = b;
  let concurrent = false;
  const choices: string[] = [];
  const ui: ProjectDialogs = {
    showInputBox: async o => {
      if (o.title === 'Copyright (optional)') { return 'Copyright 例'; }
      for (const bad of ['A', '0a', '_p', 'a b', 'a/b', '日本']) { assert.ok(o.validateInput?.(bad)); }
      assert.equal(o.validateInput?.(name), undefined);
      return name;
    },
    showOpenDialog: async o => {
      if (opening) { return [output]; }
      if (o.openLabel === 'Select Template Path') {
        chooseTemplate++;
        return [template];
      }
      if (data.values.size && root === b) {
        assert.equal(o.defaultUri?.fsPath, location.fsPath);
      }
      return [location];
    },
    showQuickPick: async items => {
      if (++pickCount > 40) { assert.fail('unexpected prompt loop'); }
      if ('folder' in items[0]) { return items[root.index]; }
      const choice = choices.shift() ?? 'Review Preview Command';
      return items.find(i => i.label === choice);
    },
    showWarningMessage: async (_, options, ...buttons) => {
      answers.push(options.detail!);
      if (concurrent) {
        concurrent = false;
        await controller.create();
        assert.match(messages.at(-1)!, /Another project creation/);
      }
      return answers.length <= accept ? buttons[0] : undefined;
    },
    notify: m => { messages.push(m); },
    openFolder: async uri => { opened.push(uri); },
  };
  const controller = new Projects(api.services, data, { info: m => logs.push(m) }, ui, data);
  try {
    await assert.rejects(async () => config.update('uvmTemplate.path', '/must/not/run', workspace));
    // A workspace cannot choose the template. Denying the first dialog cannot start dv.py.
    await controller.create();
    assert.equal(chooseTemplate, 1);
    assert.equal(answers.length, 1);
    assert.ok(answers[0].includes(realpathSync(template.fsPath)));
    assert.deepEqual(logs, []);
    assert.equal(existsSync(output.fsPath), false);

    answers.length = 0;
    accept = 1;
    await controller.create();
    assert.equal(answers.length, 2);
    assert.ok(answers[1].includes('TEMPLATE_HAS_LOCAL_CHANGES'));
    assert.ok(answers[1].includes('Initialize Git Repository  Off'));
    assert.ok(answers[1].includes('Open in New Window  On'));
    assert.ok(answers[1].includes('--expect-plan-id sha256:'));
    assert.equal(existsSync(output.fsPath), false);

    answers.length = 0;
    accept = 2;
    concurrent = true;
    choices.push('Initialize Git Repository', 'Copyright (optional)');
    await controller.create();
    assert.equal(opened[0]?.fsPath, output.fsPath, messages.join('\n'));
    assert.ok(answers[0].includes('--git-init') && answers[0].includes('Copyright 例'));
    assert.equal(existsSync(path.join(output.fsPath, '.git')), true);
    assert.equal(controller.getChildren().length, 5);
    await controller.document(controller.getChildren()[3]);
    assert.equal(vscode.window.activeTextEditor?.selection.start.line, 1);
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
    assert.ok(!logs.join('').includes('private-uvm-diagnostic'));
    opening = true;
    await controller.open();
    opening = false;
    assert.equal(opened[1]?.fsPath, output.fsPath);

    // Keep the previous location and template. A collision returns to the form without writing.
    const keep = path.join(output.fsPath, 'keep');
    writeFileSync(keep, 'untouched');
    const picks = chooseTemplate;
    choices.push('Review Preview Command', 'dismiss');
    await controller.create();
    assert.equal(readFileSync(keep, 'utf8'), 'untouched');
    assert.equal(chooseTemplate, picks);
    assert.ok(messages.at(-1)?.includes('already exists'));
    const previous = controller.getChildren()[0];
    const readme = path.join(output.fsPath, 'README.md');
    unlinkSync(readme);
    symlinkSync(keep, readme);
    await controller.document(previous);
    assert.ok(messages.at(-1)?.includes('no longer safe'));
    assert.equal(controller.getChildren().length, 4);

    answers.length = 0;
    root = a;
    await controller.create();
    assert.equal(answers.length, 0);
    assert.ok(messages.at(-1)?.includes('selected workspace'));
    root = b;
    name = 'second';
    choices.push('Open in New Window');
    await controller.create();
    assert.ok(existsSync(path.join(location.fsPath, name, 'project.toml')));
    assert.equal(opened.length, 2);

    const real = process.env.KIRIMASIM_UVM_TEMPLATE;
    if (real) {
      await config.update('uvmTemplate.path', real, user);
      name = 'real_dma';
      answers.length = 0;
      await controller.create();
      assert.equal(answers.length, 2, messages.at(-1));
      const revision = /Template Revision  ([0-9a-f]{40,64})/.exec(answers[1])?.[1];
      assert.ok(revision && answers[1].includes('--expect-plan-id sha256:'));
      const project = vscode.Uri.joinPath(location, name);
      assert.equal(opened[2]?.fsPath, project.fsPath, messages.at(-1));
      assert.ok(!existsSync(path.join(project.fsPath, '.git')));
      // Carry the test Memento across the disposable desktop launches.
      writeFileSync(path.join(b.uri.fsPath, '..', 'recent.json'), JSON.stringify(data.values.get('uvm.lastProject')));
      await controller.document(controller.getChildren()[0]);
      assert.equal(vscode.window.activeTextEditor?.document.uri.fsPath, vscode.Uri.joinPath(project, 'README.md').fsPath);
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
      await controller.document(controller.getChildren()[4]);
      const editor = vscode.window.activeTextEditor!;
      assert.match(editor.document.lineAt(editor.selection.start).text, /^## Step 4:/);
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
      await config.update('uvmTemplate.path', undefined, user);
      console.log('U3 real template ' + revision);
    }

    name = 'reserved';
    answers.length = 0;
    choices.push('Review Preview Command', 'dismiss');
    await controller.create();
    assert.match(messages.at(-1)!, /Project Name.*Reserved name/);
    assert.equal(answers.length, 1);

    name = 'changed';
    answers.length = 0;
    choices.push('Review Preview Command', 'dismiss');
    await controller.create();
    assert.match(messages.at(-1)!, /TEMPLATE_CHANGED/);
    assert.equal(answers.length, 2);
    assert.ok(!existsSync(path.join(location.fsPath, name)));

    await config.update('pythonPath', '/missing/uvm-python', user);
    await controller.create();
    assert.ok(messages.at(-1)?.includes('pythonPath'), messages.at(-1));
  } finally {
    controller.dispose();
    await config.update('pythonPath', undefined, user);
    await config.update('uvmTemplate.path', undefined, user);
  }
}
