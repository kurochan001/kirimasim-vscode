// One reader service per trusted workspace folder, started only when needed (ENV-02, ENV-03).

import * as vscode from 'vscode';
import { ServiceClient } from './client';
import type { RunRequest } from './execution';
import { CLIENT_CODES, logCode, ServiceError } from './protocol';

export const MAX_FRAME_BYTES = 1024 * 1024;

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

export class Services implements vscode.Disposable {
  private readonly clients = new Map<string, ServiceClient>();

  constructor(
    private readonly script: string,
    private readonly log: vscode.LogOutputChannel,
    private readonly onClosed: (rootKey: string, connection: number, reason: ServiceError) => void,
  ) {}

  private make(folder: vscode.WorkspaceFolder, runner?: string): ServiceClient {
    if (!vscode.workspace.isTrusted) {
      throw ServiceError.of(CLIENT_CODES.unavailable, vscode.l10n.t('The workspace is not trusted.'));
    }
    const root = folderPath(folder);
    if (!root) {
      throw ServiceError.of(CLIENT_CODES.unavailable,
        vscode.l10n.t('{0} is not a folder of files on this host.', folder.name));
    }
    const config = vscode.workspace.getConfiguration('kirimasim', folder.uri);
    const python = config.get<string>('pythonPath')?.trim() || 'python3';
    return new ServiceClient({
      python, runner,
      script: this.script,
      root,
      maxFrameBytes: MAX_FRAME_BYTES,
      maxFileBytes: Math.max(1, config.get<number>('maxFileMegabytes') ?? 64) * 1024 * 1024,
      timeoutMs: Math.max(1, config.get<number>('requestTimeoutSeconds') ?? 30) * 1000,
      log: (line) => this.log.info(line),
    });
  }

  /** The caller owns this connection. It cannot serve results or control another job. */
  runner(folder: vscode.WorkspaceFolder, request: RunRequest): ServiceClient {
    const setting = request.kind === 'scan' ? 'unrPath'
      : request.kind === 'formal' ? (request.backend === 'native' ? 'formalNativePath' : 'formalPath')
      : 'executablePath';
    const binary = vscode.workspace.getConfiguration('kirimasim', folder.uri).get<string>(setting) ?? '';
    return this.make(folder, binary);
  }

  /** The running service of a folder, started on demand. */
  async get(folder: vscode.WorkspaceFolder): Promise<ServiceClient> {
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
  }

  dispose(): void {
    for (const key of [...this.clients.keys()]) {
      this.release(key);
    }
  }
}
