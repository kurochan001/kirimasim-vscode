import { randomUUID } from 'node:crypto';
import * as vscode from 'vscode';
import type { Comparison } from './lintComparison';

const t = vscode.l10n.t;
const scheme = 'kirimasim-lint-preview';

/** One read-only expression diff per folder. Neither side is the editable document. */
export class LintDiff implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.changed.event;
  private readonly provider = vscode.workspace.registerTextDocumentContentProvider(scheme, this);
  private readonly pairs = new Map<string, vscode.Uri[]>();
  private readonly text = new Map<string, string>();

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.text.get(uri.toString()) ?? t('This lint comparison has expired.');
  }

  async show(key: string, line: number, choice: Comparison): Promise<void> {
    this.expire(key);
    const id = randomUUID();
    const [before, after] = ['before.sv', 'after.sv'].map((name) => vscode.Uri.from({ scheme, path: '/' + id + '/' + name }));
    this.pairs.set(key, [before, after]);
    this.text.set(before.toString(), choice.original);
    this.text.set(after.toString(), choice.replacement);
    await vscode.commands.executeCommand('vscode.diff', before, after,
      t('KL-TB-001 at line {0} · {1}', line + 1, choice.label), { preview: true });
  }

  expire(key: string): void {
    for (const uri of this.pairs.get(key) ?? []) {
      this.text.delete(uri.toString());
      this.changed.fire(uri);
    }
    this.pairs.delete(key);
  }

  dispose(): void {
    this.provider.dispose();
    this.changed.dispose();
    this.pairs.clear();
    this.text.clear();
  }
}
