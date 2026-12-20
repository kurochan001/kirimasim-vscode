// New UVM Project. Only the template knows which files to write and how to generate them.
import { createHash } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { hostname } from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { ServiceClient } from './client';
import { ServiceError } from './protocol';
import { folderPath, rootKey, Services } from './services';
import { noLinks, quote } from './text';

const t = vscode.l10n.t;
type Folder = vscode.WorkspaceFolder;
type Note = { code: string; message: string };
type Points = { readme: string; specification: string; guide: string };
type Project = { name: string; output: string };
type Prepared = { token: string; python: string; script: string; scriptSha256: string; args: string[];
  template: string; output: string };
type Plan = { project: Project; template: { revision: string }; summary: { files: number; directories: number };
  planId: string; entryPoints: Points; warnings: Note[] };
type Outcome = { status: 'running' } | { status: 'cancelled'; timeout?: boolean; warnings?: Note[] }
  | { status: 'failed'; reason: string; schema?: string } | { status: 'error'; errors: Note[]; warnings: Note[] }
  | (Plan & { status: 'preview'; token: string }) | (Plan & { status: 'created'; stopRequested: boolean });
type Form = { name: string; location: vscode.Uri; template: string; copyright: string; gitInit: boolean; newWindow: boolean };
type Topic = { root: string; label: string; file: string; step?: number };
type Guide = { folder: Folder; uri: vscode.Uri; topics: Topic[] };
type Memory = Pick<vscode.Memento, 'get' | 'update'>;
type Option = keyof Form | 'preview';

export interface ProjectDialogs {
  showOpenDialog(options: vscode.OpenDialogOptions): Thenable<vscode.Uri[] | undefined>;
  showInputBox(options: vscode.InputBoxOptions): Thenable<string | undefined>;
  showQuickPick<T extends vscode.QuickPickItem>(items: readonly T[], options: vscode.QuickPickOptions): Thenable<T | undefined>;
  showWarningMessage(message: string, options: vscode.MessageOptions, ...items: string[]): Thenable<string | undefined>;
  notify(message: string): void;
  openFolder(uri: vscode.Uri): Thenable<unknown>;
}

const dialogs: ProjectDialogs = {
  showOpenDialog: o => vscode.window.showOpenDialog(o),
  showInputBox: o => vscode.window.showInputBox(o),
  showQuickPick: (items, o) => vscode.window.showQuickPick(items, o),
  showWarningMessage: (message, options, ...items) => vscode.window.showWarningMessage(message, options, ...items),
  notify: message => { void vscode.window.showInformationMessage(noLinks(message)); },
  openFolder: uri => vscode.commands.executeCommand('vscode.openFolder', uri, true),
};

function belongs(folder: Folder, uri: vscode.Uri): boolean {
  return vscode.workspace.isTrusted && !!folderPath(folder) && folder.uri.scheme === uri.scheme
    && folder.uri.authority === uri.authority && !uri.query && !uri.fragment
    && vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() === rootKey(folder);
}

function templatePath(): string {
  return vscode.workspace.getConfiguration('kirimasim').inspect<string>('uvmTemplate.path')?.globalValue ?? '';
}

function relative(folder: Folder, uri: vscode.Uri): string {
  return path.relative(folder.uri.fsPath, uri.fsPath) || '.';
}

// Remember only the last set of entry points on this extension host. No absolute project path is stored.
function projectKey(uri: vscode.Uri): string {
  return createHash('sha256').update(JSON.stringify([hostname(), vscode.env.remoteName, uri.scheme,
    uri.authority, realpathSync.native(uri.fsPath)])).digest('hex');
}

function available(folder: Folder, base: vscode.Uri, file: string): vscode.Uri | undefined {
  if (!belongs(folder, base) || !file || file.split('/').some(p => !p || p === '.' || p === '..')) {
    return;
  }
  try {
    const uri = vscode.Uri.joinPath(base, file);
    const root = realpathSync.native(folder.uri.fsPath);
    const actual = path.join(root, relative(folder, uri));
    if (belongs(folder, uri) && realpathSync.native(uri.fsPath) === actual) {
      const info = lstatSync(actual);
      if (info.isFile() && info.nlink === 1) { return uri; }
    }
  } catch { /* A project may have moved or the file may have been replaced. */ }
  return;
}

function notes(items: Note[]): string {
  return items.map(n => n.code + '  ' + quote(n.message)).join('\n');
}

function reason(field?: string, schema?: string): string {
  switch (field) {
    case 'exists': return t('The output already exists. Pick another project name or location.');
    case 'location': return t('Choose an existing location inside the selected workspace folder, outside the template and without links.');
    case 'project': return t('Select a project folder with a valid project.toml and role project.');
    case 'template': return t('Select a trusted template with scripts/dv.py and the create/1 schema.');
    case 'changed': return t('The template or Python changed. Review a fresh preview.');
    case 'LIMIT_EXCEEDED': return t('The template output exceeded the size limit.');
    case 'UNSUPPORTED_SCHEMA': return t('Unsupported template schema {0}. Check the extension version.', quote(schema ?? ''));
    case 'process': return t('The template exited without a usable response. Check Python and the template.');
    case 'unconfirmed': case 'DISCONNECTED': case 'TIMEOUT':
      return t('The end of creation is unconfirmed. Check the destination before retrying.');
    case 'UNAVAILABLE': return t('Check Python 3.12 or later in the user setting kirimasim.pythonPath or on PATH.');
    default: return t('The template response or generated files did not match the approved request. Check the destination.');
  }
}

function validateName(name: string): string | undefined {
  return /^[a-z][a-z0-9_]*$/.test(name) ? undefined : t('Use a lowercase letter first, then lowercase letters, digits or underscores.');
}

export class Projects implements vscode.TreeDataProvider<Topic>, vscode.Disposable {
  private readonly change = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.change.event;
  private readonly active = new Map<ServiceClient, string>();
  private readonly reserved = new Set<string>();
  private readonly guides = new Map<string, Guide>();
  private readonly listeners: vscode.Disposable[];

  constructor(private readonly services: Services, private readonly memory: Memory,
    private readonly log: Pick<vscode.LogOutputChannel, 'info'>, private readonly ui: ProjectDialogs = dialogs,
    private readonly recent?: Memory) {
    this.listeners = [
      vscode.workspace.onDidChangeWorkspaceFolders(({ removed, added }) => {
        const hadGuides = this.guides.size > 0;
        for (const folder of removed) { this.release(rootKey(folder)); }
        this.restore(added);
        // A nested folder can take ownership of a project or its documents.
        if (hadGuides || this.guides.size) { this.change.fire(); }
      }),
      vscode.workspace.onDidGrantWorkspaceTrust(() => {
        this.restore(vscode.workspace.workspaceFolders);
        if (this.guides.size) { this.change.fire(); }
      }),
    ];
    this.restore(vscode.workspace.workspaceFolders);
  }

  // Only the last created project is remembered across windows. Restoring its links
  // never starts a helper or displaces an active guide in a different root.
  private restore(folders: readonly Folder[] = []): void {
    if (!vscode.workspace.isTrusted || !folders.length) { return; }
    const last = this.recent?.get<{ key: string; points: Points }>('uvm.lastProject');
    if (!last) { return; }
    for (const folder of folders) {
      try {
        if (folderPath(folder) && projectKey(folder.uri) === last.key && available(folder, folder.uri, 'project.toml')) {
          this.setGuide(folder, folder.uri, last.points);
          return;
        }
      } catch { /* A missing root cannot restore a guide. */ }
    }
  }

  private setGuide(folder: Folder, uri: vscode.Uri, points: Points): void {
    const root = rootKey(folder);
    this.guides.set(root, { folder, uri, topics: [
      { root, label: 'README', file: points.readme },
      { root, label: t('DUT specification (Word)'), file: points.specification },
      { root, label: t('Build the verification environment'), file: points.guide },
      { root, label: t('Write the verification plan'), file: points.guide, step: 5 },
      { root, label: t('Prepare the verification item table'), file: points.guide, step: 4 },
    ] });
  }

  getChildren(): Topic[] {
    return (vscode.workspace.workspaceFolders ?? []).flatMap(folder => {
      const guide = this.guides.get(rootKey(folder));
      return guide?.topics.filter(topic => available(folder, guide.uri, topic.file)) ?? [];
    });
  }

  getTreeItem(topic: Topic): vscode.TreeItem {
    const item = new vscode.TreeItem(topic.label);
    item.iconPath = new vscode.ThemeIcon('book');
    const guide = this.guides.get(topic.root);
    if (guide?.topics.includes(topic)) {
      const project = path.basename(guide.uri.path);
      item.description = this.guides.size > 1 && guide.uri.toString() !== topic.root
        ? `${guide.folder.name} / ${project}` : project;
      item.tooltip = vscode.Uri.joinPath(guide.uri, topic.file).fsPath;
      item.command = { command: 'kirimasim.openUvmDocument', title: topic.label, arguments: [topic] };
    }
    return item;
  }

  async document(topic: Topic): Promise<void> {
    const group = topic && this.guides.get(topic.root);
    if (!group?.topics.includes(topic) || !belongs(group.folder, group.uri)) {
      return;
    }
    try {
      const uri = available(group.folder, group.uri, topic.file);
      if (!uri) {
        this.change.fire();
        throw new Error();
      }
      if (topic.file.toLowerCase().endsWith('.docx')) {
        if (vscode.env.remoteName || uri.scheme !== 'file') {
          await vscode.commands.executeCommand('revealInExplorer', uri);
        } else {
          await vscode.env.openExternal(uri);
        }
        return;
      }
      const editor = await vscode.window.showTextDocument(uri, { preview: true });
      if (topic.step) {
        const heading = new RegExp('^## Step ' + topic.step + '\\b');
        const line = editor.document.getText().split('\n').findIndex(s => heading.test(s));
        if (line >= 0) {
          const range = editor.document.lineAt(line).range;
          editor.selection = new vscode.Selection(range.start, range.start);
          editor.revealRange(range, vscode.TextEditorRevealType.AtTop);
        }
      }
    } catch {
      this.ui.notify(t('The project document is missing or no longer safe to open.'));
    }
  }

  private async root(): Promise<Folder | undefined> {
    if (!vscode.workspace.isTrusted) {
      return;
    }
    const folders = (vscode.workspace.workspaceFolders ?? []).filter(folderPath);
    if (!folders.length || process.platform === 'win32') {
      this.ui.notify(t('Open a trusted folder on Linux, macOS, WSL2 or Remote SSH.'));
      return;
    }
    return vscode.workspace.workspaceFolders?.length === 1 ? folders[0] : (await this.ui.showQuickPick(
      folders.map(folder => ({ label: folder.name, description: folder.uri.fsPath, folder })),
      { title: t('Choose the workspace folder for the UVM project') }))?.folder;
  }

  private async directory(folder: Folder, label: string, start: vscode.Uri, external = false): Promise<vscode.Uri | undefined> {
    const [dir] = await this.ui.showOpenDialog({ defaultUri: start, openLabel: label,
      canSelectFiles: false, canSelectFolders: true, canSelectMany: false }) ?? [];
    if (dir && (dir.scheme !== folder.uri.scheme || dir.authority !== folder.uri.authority
        || dir.fragment || dir.query || (!external && !belongs(folder, dir)))) {
      this.ui.notify(reason('location'));
      return;
    }
    return dir;
  }

  async open(): Promise<void> {
    const folder = await this.root();
    if (!folder) { return; }
    const uri = await this.directory(folder, t('Open UVM Project'), folder.uri);
    if (!uri || !belongs(folder, uri)) { return; }
    const client = this.services.project(folder);
    this.active.set(client, rootKey(folder));
    try {
      await client.start();
      const project = await client.request<Project>('uvm.open', { path: relative(folder, uri) });
      if (belongs(folder, uri) && realpathSync.native(uri.fsPath) === project.output && !client.closed) {
        await this.ui.openFolder(uri);
      }
    } catch (e) {
      this.ui.notify(this.failure(e));
    } finally {
      this.active.delete(client);
      client.dispose();
    }
  }

  private failure(e: unknown): string {
    return reason(e instanceof ServiceError ? e.body.field ?? e.code : 'project');
  }

  private async edit(folder: Folder, form: Form, field: Option): Promise<boolean> {
    if (field === 'name' || field === 'copyright') {
      const value = await this.ui.showInputBox({ title: field === 'name' ? t('Project Name') : t('Copyright (optional)'),
        value: form[field], validateInput: field === 'name' ? validateName :
          line => /[\x00-\x1f\x60]/.test(line) ? t('Enter one line without backquotes.') : undefined });
      if (value === undefined || (field === 'name' && validateName(value))) { return false; }
      form[field] = value.trim();
    } else if (field === 'location' || field === 'template') {
      const template = field === 'template';
      const uri = await this.directory(folder, template ? t('Select Template Path') : t('Select Location'),
        template ? folder.uri : form.location, template);
      if (!uri) { return false; }
      if (template) { form.template = uri.fsPath; } else { form.location = uri; }
    } else if (field === 'gitInit' || field === 'newWindow') {
      form[field] = !form[field];
    }
    return true;
  }

  private async options(folder: Folder, form: Form): Promise<boolean> {
    const toggle = (on: boolean) => on ? t('On') : t('Off');
    while (belongs(folder, form.location)) {
      const choices: (vscode.QuickPickItem & { key: Option })[] = [
        { key: 'preview', label: t('Review Preview Command'), detail: path.join(form.location.fsPath, form.name) },
        { key: 'name', label: t('Project Name'), description: form.name },
        { key: 'location', label: t('Location'), detail: form.location.fsPath },
        { key: 'template', label: t('Template Path'), detail: form.template },
        { key: 'copyright', label: t('Copyright (optional)'), description: form.copyright },
        { key: 'gitInit', label: t('Initialize Git Repository'), description: toggle(form.gitInit) },
        { key: 'newWindow', label: t('Open in New Window'), description: toggle(form.newWindow) },
      ];
      const choice = await this.ui.showQuickPick(choices, { title: t('New UVM Project') });
      if (!choice) { return false; }
      if (choice.key === 'preview') { return true; }
      if (!await this.edit(folder, form, choice.key)) { return false; }
    }
    return false;
  }

  private async run(client: ServiceClient, token: string, apply: boolean): Promise<Outcome> {
    return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, cancellable: true,
      title: apply ? t('Creating UVM project') : t('Previewing UVM project') }, async (_, cancel) => {
      if (!vscode.workspace.isTrusted || cancel.isCancellationRequested || client.closed) {
        return { status: 'cancelled' } as const;
      }
      const started = client.request('uvm.start', { token });
      const listener = cancel.onCancellationRequested(() => {
        void client.request('uvm.cancel', {}).catch(() => client.dispose());
      });
      try {
        await started;
        for (;;) {
          const state = await client.request<Outcome & { diagnosticBytes?: number }>('uvm.status', {});
          if (state.status !== 'running') {
            this.log.info('[uvm] ' + state.status + ' (stderr bytes: ' + (state.diagnosticBytes ?? 0) + ')');
            return state;
          }
          await new Promise(resolve => setTimeout(resolve, 80));
        }
      } finally {
        listener.dispose();
      }
    });
  }

  private async confirm(title: string, detail: string[], action: string): Promise<boolean> {
    return await this.ui.showWarningMessage(title, { modal: true, detail: noLinks(detail.join('\n')) }, action) === action;
  }

  async create(): Promise<void> {
    const folder = await this.root();
    if (!folder) { return; }
    const key = 'uvm.location.' + rootKey(folder);
    const saved = this.memory.get<string>(key);
    const last = saved ? vscode.Uri.joinPath(folder.uri, saved) : folder.uri;
    const configured = templatePath();
    const form: Form = { name: '', location: belongs(folder, last) ? last : folder.uri,
      template: configured || this.memory.get<string>('uvm.template') || '',
      copyright: '', gitInit: false, newWindow: true };
    if (!await this.edit(folder, form, 'name') || !await this.edit(folder, form, 'location')
        || (!form.template && !await this.edit(folder, form, 'template'))) { return; }
    while (await this.options(folder, form)) {
      if (!belongs(folder, form.location)) { return; }
      const client = this.services.project(folder, form.template);
      this.active.set(client, rootKey(folder));
      let reserved: string | undefined;
      try {
        await client.start();
        const location = relative(folder, form.location);
        const plan = await client.request<Prepared>('uvm.prepare', {
          location, name: form.name, copyright: form.copyright, gitInit: form.gitInit,
        });
        if (this.reserved.has(plan.output)) {
          this.ui.notify(t('Another project creation is using this destination.'));
          return;
        }
        this.reserved.add(plan.output);
        reserved = plan.output;
        const host = [
          t('Host  {0} ({1})', quote(hostname()), vscode.env.remoteName || t('local')),
          t('Workspace folder  {0}', quote(folder.uri.fsPath)),
          t('Template Path  {0}', quote(plan.template)),
          t('Python  {0}', quote(plan.python)),
          t('Script  {0}', quote(plan.script)),
        ];
        if (!await this.confirm(t('Run this template to preview the project?'), [...host,
          'SHA-256  ' + plan.scriptSha256, t('Arguments  {0}', plan.args.map(quote).join(', ')),
          t('Continue only if you trust this template and its Python code.')], t('Run Preview'))) { return; }
        if (!belongs(folder, form.location) || client.closed) { return; }
        let result = await this.run(client, plan.token, false);
        if (result.status === 'preview') {
          const preview = result;
          if (!await this.confirm(t('Create this UVM project?'), [
            t('Project Name  {0}', form.name), t('New output directory  {0}', quote(plan.output)), ...host,
            t('Template Revision  {0}', preview.template.revision),
            t('{0} files in {1} subdirectories', preview.summary.files, preview.summary.directories),
            t('Copyright  {0}', quote(form.copyright)), t('Initialize Git Repository  {0}', form.gitInit ? t('On') : t('Off')),
            t('Open in New Window  {0}', form.newWindow ? t('On') : t('Off')),
            t('Warnings  {0}', notes(preview.warnings) || t('None')),
            '--apply --expect-plan-id ' + preview.planId,
          ], t('Create Project'))) { return; }
          if (!belongs(folder, form.location) || client.closed) { return; }
          result = await this.run(client, preview.token, true);
        }
        if (result.status === 'created') {
          const project = vscode.Uri.joinPath(form.location, form.name);
          if (!belongs(folder, project) || client.closed || realpathSync.native(project.fsPath) !== plan.output) { return; }
          const points = result.entryPoints;
          this.setGuide(folder, project, points);
          this.change.fire();
          await this.recent?.update('uvm.lastProject', { key: projectKey(project), points });
          await this.memory.update(key, location);
          // Removing a User setting must not silently turn that value into a remembered selection.
          if (form.template !== configured) { await this.memory.update('uvm.template', form.template); }
          this.ui.notify([result.stopRequested ? t('The project was created before the stop took effect.') :
            t('Created {0}. See Project for Getting Started.', form.name), notes(result.warnings)].filter(Boolean).join('\n'));
          if (form.newWindow && belongs(folder, project) && !client.closed && realpathSync.native(project.fsPath) === plan.output) {
            await this.ui.openFolder(project);
          }
          return;
        }
        if (result.status === 'cancelled') {
          this.ui.notify([result.timeout ? t('Project creation timed out.') : t('Project creation cancelled.'),
            notes(result.warnings ?? [])].filter(Boolean).join('\n'));
          return;
        }
        if (result.status === 'failed') {
          this.ui.notify(reason(result.reason, result.schema));
          if (!['exists', 'location', 'changed'].includes(result.reason)) { return; }
        } else if (result.status === 'error') {
          const fields: Record<string, string> = { INVALID_PROJECT_NAME: t('Project Name'), INVALID_COPYRIGHT: t('Copyright (optional)'),
            INVALID_OUTPUT_PATH: t('Location'), PERMISSION_DENIED: t('Location'), OUTPUT_ALREADY_EXISTS: t('Location') };
          const errors = result.errors.map(n => (Object.hasOwn(fields, n.code) ? fields[n.code] : n.code)
            + '  ' + quote(n.message));
          if (result.errors.some(e => e.code === 'TEMPLATE_CHANGED')) {
            errors.push(t('The template or Python changed. Review a fresh preview.'));
          }
          if (result.errors.some(e => e.code === 'TOOL_MISSING')) {
            errors.push(t('Check Git and Python on the workspace host.'));
          }
          this.ui.notify([...errors, notes(result.warnings)].filter(Boolean).join('\n'));
          if (!result.errors.some(e => Object.hasOwn(fields, e.code) || e.code === 'TEMPLATE_CHANGED')) { return; }
        } else { return; }
      } catch (e) {
        this.ui.notify(this.failure(e));
        if (!(e instanceof ServiceError && ['location', 'exists', 'template'].includes(e.body.field ?? ''))) { return; }
      } finally {
        if (reserved) { this.reserved.delete(reserved); }
        this.active.delete(client);
        client.dispose();
      }
    }
  }

  private release(key: string): void {
    for (const [client, owner] of this.active) {
      if (owner === key) { client.dispose(); }
    }
    this.guides.delete(key);
  }

  dispose(): void {
    for (const listener of this.listeners) { listener.dispose(); }
    for (const client of this.active.keys()) { client.dispose(); }
    this.guides.clear();
    this.change.dispose();
  }
}
