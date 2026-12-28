// One reader service per trusted workspace folder, started only when needed (ENV-02, ENV-03).

import { lstatSync, realpathSync } from 'node:fs';
import * as vscode from 'vscode';
import { ServiceClient } from './client';
import type { RunRequest } from './execution';
import { CLIENT_CODES, logCode, ServiceError } from './protocol';
import { boundedInteger, boundedNumber } from './settings';

export const MAX_FRAME_BYTES = 1024 * 1024;

export function surferPath(): string {
  return vscode.workspace.getConfiguration('kirimasim').inspect<string>('surferPath')?.globalValue ?? '';
}

/** The local path of a folder, or undefined when it is not real files on this host (ENV-08). */
export function folderPath(folder: vscode.WorkspaceFolder): string | undefined {
  const { scheme } = folder.uri;
  if (scheme === 'file' || (scheme === 'vscode-remote' && vscode.env.remoteName)) {
    return folder.uri.fsPath;
  }
  return undefined;
}

export function rootKey(folder: vscode.WorkspaceFolder): string {
  return folder.uri.toString();
}

function fileLimit(config: vscode.WorkspaceConfiguration): number {
  return boundedInteger(config.get<number>('maxFileMegabytes'), 64, 1, 4096) * 1024 * 1024;
}

// This only filters candidates for the file system check. Uppercasing after
// lowercasing catches both forms of sharp S and the two lowercase sigmas.
function candidatePath(path: string): string {
  return path.normalize('NFD').toLowerCase().toUpperCase().normalize('NFD');
}

/** Match editor paths on the workspace host. Spelling alone cannot establish an alias. */
export function sameFile(a: vscode.Uri, b: vscode.Uri): boolean {
  if (a.scheme !== b.scheme || a.authority !== b.authority) {
    return false;
  }
  if (a.fsPath === b.fsPath) {
    return true;
  }
  // Only probe metadata for case or Unicode variants. They can be distinct files on Linux.
  if (!vscode.workspace.isTrusted || candidatePath(a.fsPath) !== candidatePath(b.fsPath)) {
    return false;
  }
  try {
    return lstatSync(a.fsPath).isFile() && lstatSync(b.fsPath).isFile()
      && realpathSync.native(a.fsPath) === realpathSync.native(b.fsPath);
  } catch {
    return false;
  }
}

/** A different hard link to a file can be replaced independently when saving. */
function linkId(uri: vscode.Uri): string | null {
  try {
    const info = lstatSync(uri.fsPath, { bigint: true });
    return info.isFile() && info.nlink > 1n && info.ino !== 0n ? `${info.dev}:${info.ino}` : null;
  } catch {
    return null;
  }
}

/** For one synchronous check only. Recreate after a dialog, a save or any other await. */
export function matchEditor(editor: vscode.Uri, folder: vscode.WorkspaceFolder):
    (target: vscode.Uri) => 'path' | 'hardLink' | undefined {
  // A project's runs/ directory can itself be open as a nested workspace folder.
  const base = folderPath(folder) && folder.uri.scheme === editor.scheme && folder.uri.authority === editor.authority
    ? folder.uri.path.replace(/\/?$/, '/') : undefined;
  let id: string | null | undefined;
  return (target) => {
    if (sameFile(editor, target)) {
      return 'path';
    }
    if (!base || !vscode.workspace.isTrusted || editor.scheme !== target.scheme || editor.authority !== target.authority
        || !editor.path.startsWith(base) || !target.path.startsWith(base)) {
      return;
    }
    // Most editors have only one name. In that case avoid probing every input of a large run.
    if (id === undefined) {
      id = linkId(editor);
    }
    return id && id === linkId(target) ? 'hardLink' : undefined;
  };
}

/** A Surfer window that this extension started and can still address over its own connection (MAP-04). */
interface LinkedWindow {
  rootKey: string;
  path: string;
  sha256: string;
  client: ServiceClient;
}

export class Services implements vscode.Disposable {
  private readonly clients = new Map<string, ServiceClient>();
  private windows: LinkedWindow[] = [];

  constructor(
    private readonly script: string,
    private readonly log: vscode.LogOutputChannel,
    private readonly onClosed: (rootKey: string, connection: number, reason: ServiceError) => void,
  ) {}

  private make(folder: vscode.WorkspaceFolder, tool?: { runner: string } | { viewer: string } | { uvm: string }
    | { spice: { path: string; libraries: string[] } } | { waves: true }): ServiceClient {
    if (!vscode.workspace.isTrusted) {
      throw ServiceError.of(CLIENT_CODES.unavailable, vscode.l10n.t('The workspace is not trusted.'));
    }
    const root = folderPath(folder);
    if (!root) {
      throw ServiceError.of(CLIENT_CODES.unavailable,
        vscode.l10n.t('{0} is not a folder of files on this host.', folder.name));
    }
    if (process.platform === 'win32') {
      // The reader needs directory descriptors (ENV-06). Without this check every file would look faulty.
      throw ServiceError.of(CLIENT_CODES.unavailable,
        vscode.l10n.t('Native Windows is not supported. Open the folder in WSL2 to use Kirimasim.'));
    }
    const config = vscode.workspace.getConfiguration('kirimasim', folder.uri);
    const python = (tool && 'uvm' in tool ? config.inspect<string>('pythonPath')?.globalValue
      : config.get<string>('pythonPath'))?.trim() || 'python3';
    return new ServiceClient({
      python, ...tool,
      script: this.script,
      root,
      maxFrameBytes: MAX_FRAME_BYTES,
      maxFileBytes: fileLimit(config),
      // Read again for each request. After a TIMEOUT a higher limit applies without a new connection.
      timeoutMs: () => boundedNumber(vscode.workspace.getConfiguration('kirimasim', folder.uri)
        .get<number>('requestTimeoutSeconds'), 30, 1, 600) * 1000,
      log: (line) => this.log.info(line),
    });
  }

  project(folder: vscode.WorkspaceFolder, template = ''): ServiceClient {
    return this.make(folder, { uvm: template });
  }

  /** The caller owns this connection. It cannot serve results or control another job. */
  runner(folder: vscode.WorkspaceFolder, request: RunRequest): ServiceClient {
    const setting = request.kind === 'scan' ? 'unrPath' : request.kind === 'spice' ? 'spicePath'
      : request.kind === 'rerun' || request.kind === 'regression' ? 'regressPath' : request.kind === 'formal' ? (request.backend === 'native' ? 'formalNativePath' : 'formalPath')
      : 'executablePath';
    const config = vscode.workspace.getConfiguration('kirimasim', folder.uri);
    // As for the other scripts of a UVM project, only the user chooses the Python.
    const binary = request.kind === 'uvmRegression' ? config.inspect<string>('pythonPath')?.globalValue?.trim() : config.get<string>(setting);
    return this.make(folder, { runner: binary ?? '' });
  }

  /** One inspection of a netlist by kirimaspice. The caller ends the connection. */
  spice(folder: vscode.WorkspaceFolder): ServiceClient {
    const config = vscode.workspace.getConfiguration('kirimasim', folder.uri);
    const libraries = config.get<unknown>('spiceLibraryFolders');
    return this.make(folder, { spice: { path: config.get<string>('spicePath') ?? '',
      libraries: Array.isArray(libraries) ? libraries.filter((path): path is string => typeof path === 'string' && path !== '') : [] } });
  }

  /** The waveforms of one SPICE result. The panel ends the connection. */
  waves(folder: vscode.WorkspaceFolder): ServiceClient {
    return this.make(folder, { waves: true });
  }

  viewer(folder: vscode.WorkspaceFolder): ServiceClient {
    if (vscode.env.remoteName || folder.uri.scheme !== 'file' || folder.uri.authority) {
      throw ServiceError.of(CLIENT_CODES.unavailable, vscode.l10n.t('Surfer requires a local workspace folder.'));
    }
    return this.make(folder, { viewer: surferPath() });
  }

  /** Keep the connection of a window that accepted a selection. It ends with the window. */
  linkViewer(folder: vscode.WorkspaceFolder, path: string, sha256: string, client: ServiceClient): void {
    const window: LinkedWindow = { rootKey: rootKey(folder), path, sha256, client };
    client.onClose(() => {
      this.windows = this.windows.filter((w) => w !== window);
    });
    if (!client.closed) {
      this.windows.push(window);
    }
  }

  /** The latest window of this folder that still shows exactly these bytes. Other folders never share one. */
  async linkedViewer(folder: vscode.WorkspaceFolder, path: string, sha256: string): Promise<ServiceClient | undefined> {
    const key = rootKey(folder);
    for (const { client } of this.windows.filter((w) => w.rootKey === key && w.path === path && w.sha256 === sha256).reverse()) {
      if (client.awaits('viewer.focus')) {
        continue; // An earlier selection still waits for this window to be shown.
      }
      // Ask every time. The user may have closed the window or loaded another file in it.
      const state = await client.request<{ linked?: boolean }>('viewer.status', {}).catch(() => undefined);
      if (state?.linked === true && !client.closed) {
        return client;
      }
      client.dispose();
    }
    return undefined;
  }

  /** The reader gets its file limit at startup. Dedicated runners keep their own settings. */
  checkFileLimit(folder: vscode.WorkspaceFolder): void {
    const reader = this.current(rootKey(folder));
    if (reader && reader.maxFileBytes !== fileLimit(vscode.workspace.getConfiguration('kirimasim', folder.uri))) {
      reader.dispose(ServiceError.of(CLIENT_CODES.disconnected,
        vscode.l10n.t('The file size limit changed. Reopen the results to use the new limit.'),
        { field: 'kirimasim.maxFileMegabytes', retryable: true }));
    }
  }

  /** The running service of a folder, started on demand. */
  async get(folder: vscode.WorkspaceFolder): Promise<ServiceClient> {
    this.checkFileLimit(folder);
    const key = rootKey(folder);
    const existing = this.clients.get(key);
    if (existing && !existing.closed && vscode.workspace.isTrusted) {
      await existing.start();
      return existing;
    }
    const client = this.make(folder);
    this.clients.set(key, client);
    client.onClose((reason) => {
      this.log.warn(`[service ${client.connection}] closed: ${logCode(reason.code)}`);
      if (this.clients.get(key) === client) {
        this.clients.delete(key);
      }
      this.onClosed(key, client.connection, reason);
    });
    this.log.info(`[service ${client.connection}] starting for folder ${folder.index}`);
    await client.start();
    return client;
  }

  /** The current connection of a folder, without starting one. */
  current(key: string): ServiceClient | undefined {
    const client = this.clients.get(key);
    return client && !client.closed ? client : undefined;
  }

  release(key: string): void {
    const client = this.clients.get(key);
    this.clients.delete(key);
    client?.dispose();
    // Only the links end. The windows belong to the user and stay open.
    for (const window of this.windows.filter((w) => w.rootKey === key)) {
      window.client.dispose();
    }
  }

  dispose(): void {
    for (const key of new Set([...this.clients.keys(), ...this.windows.map((w) => w.rootKey)])) {
      this.release(key);
    }
  }
}
