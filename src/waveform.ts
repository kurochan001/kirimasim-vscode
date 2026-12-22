// V2 file handoff. Neither a report nor an external command argument can approve a launch.
import * as path from 'node:path';
import * as vscode from 'vscode';
import { Json, ServiceError } from './protocol';
import { RunRegistry, waveformNames } from './runs';
import { matchEditor, rootKey, Services, surferPath } from './services';
import { noLinks, quote } from './text';
import type { Node } from './views';

const t = vscode.l10n.t;
const warn = (message: string) => void vscode.window.showWarningMessage(noLinks(message));
const stale = () => t('The selection, settings or file changed. Select the waveform again.');

/** The confirmed observation point of a UNR replay (MAP-03). No other evidence gives a sample a tick. */
interface Observation {
  sample: number;
  tick: string;
  time: string;
  /** The last tick before the edge. The waveform still has the sampled values there. */
  before: string;
  signals: string[];
}

interface Evidence {
  path: string;
  sha256: string | null;
  focus?: Observation;
}

interface Selection {
  folder: vscode.WorkspaceFolder;
  origin?: 'formal' | 'completion' | 'replay';
  resolve(): Promise<Evidence>;
  current(): boolean;
}

interface Preview extends Evidence {
  token: string;
  bytes: number;
  sha256: string;
  executable: string;
  executableSha256: string;
}

async function select(services: Services, registry: RunRegistry, target?: Node | vscode.Uri): Promise<Selection | undefined> {
  if (!target) {
    const picked = await vscode.window.showOpenDialog({
      canSelectMany: false, filters: { [t('Waveforms')]: ['vcd', 'fst', 'ghw'] },
      openLabel: t('Review Waveform'),
    });
    if (!picked?.length) {
      return;
    }
    target = picked[0];
  }
  if (target instanceof vscode.Uri) {
    const folder = vscode.workspace.getWorkspaceFolder(target);
    if (!folder || target.scheme !== 'file' || target.authority || target.query || target.fragment) {
      return warn(t('Surfer requires a local workspace folder.'));
    }
    const rel = path.relative(folder.uri.fsPath, target.fsPath);
    return { folder, current: () => true, resolve: async () => ({ path: rel, sha256: null }) };
  }
  if (target.type !== 'run' && target.type !== 'item') {
    return;
  }
  const { entry, runId, connection } = target;
  const folder = vscode.workspace.workspaceFolders?.find((f) => rootKey(f) === entry?.rootKey);
  const reader = folder && services.current(entry.rootKey);
  const current = () => registry.get(entry.key) === entry && entry.state === 'open' && entry.runId === runId
    && entry.connection === connection && services.current(entry.rootKey) === reader;
  if (!folder || !reader || !runId || reader.connection !== connection || !current()) {
    return warn(stale());
  }
  const params: Record<string, Json> = { runId };
  const pick = async (labels: string[]) => labels.length === 1 ? 0 : (await vscode.window.showQuickPick(
    labels.map((label, index) => ({ label, index })), { title: t('Review Waveform') }))?.index;
  let origin: Selection['origin'] = target.type === 'item' ? 'formal' : 'completion';
  if (target.type === 'item' && target.kind === 'formal' && typeof target.item?.vcd === 'string') {
    params.itemId = target.item.itemId;
  } else if (target.type === 'item' && target.kind === 'unr' && Array.isArray(target.item?.replays)) {
    const index = await pick(target.item.replays.map((r) => String(r.backend)));
    if (index === undefined) {
      return;
    }
    params.itemId = target.item.itemId;
    params.index = index;
    origin = 'replay';
  } else if (target.type === 'run' && waveformNames(entry).length) {
    const index = await pick(waveformNames(entry).map(quote));
    if (index === undefined) {
      return;
    }
    params.index = index;
    if (!entry.opened?.base) {
      const [dir] = await vscode.window.showOpenDialog({ defaultUri: folder.uri, canSelectFiles: false,
        canSelectFolders: true, canSelectMany: false, openLabel: t('Use as Working Directory') }) ?? [];
      if (!dir) {
        return;
      }
      if (vscode.workspace.getWorkspaceFolder(dir)?.uri.toString() !== entry.rootKey) {
        return warn(t('The working directory must be inside the same workspace folder.'));
      }
      params.cwd = path.relative(folder.uri.fsPath, dir.fsPath) || '.';
    }
  } else {
    return;
  }
  return { folder, current, origin,
    resolve: () => reader.request<Evidence>('results.waveform', params) };
}

type Focus = { signals: string[]; tick: string | null };

function selectable(signals: string[]): boolean {
  return signals.length <= 32 && new Set(signals).size === signals.length && Buffer.byteLength(signals.join('')) <= 4096
    && signals.every((s) => s && !/[\s\x00-\x1f]/.test(s) && s.length <= 256);
}

/** The signals of the witness that the viewer can take, clock first. */
export function suggested(observation?: { signals: string[] }): string[] {
  const out: string[] = [];
  for (const signal of observation?.signals ?? []) {
    if (!signal.includes(',') && selectable([...out, signal])) {
      out.push(signal);
    }
  }
  return out;
}

async function confirm(folder: vscode.WorkspaceFolder, plan: Preview, origin: Selection['origin'],
  observation?: Observation): Promise<boolean | Focus> {
  const open = t('Open in Surfer');
  const select = t('Select Signals…');
  const detail = [
    t('Workspace folder  {0}', quote(folder.uri.fsPath)),
    t('Waveform  {0} ({1} bytes)', quote(plan.path), plan.bytes),
    'SHA-256  ' + plan.sha256,
    t('Executable  {0}', quote(plan.executable)),
    'SHA-256  ' + plan.executableSha256,
    origin === 'formal' ? t('The VCD matches the copy read with the formal report.')
      : origin === 'replay' ? t('The VCD matches the SHA-256 in the UNR manifest.')
      : origin === 'completion' ? t('The waveform matches the bytes the extension read when the simulation ended.')
      : t('The hash identifies the current file. Its contents at simulation time are unverified.'),
    ...(observation ? [t('Formal sample {0} is the rising edge at {1} in this replay (tick {2}).',
      observation.sample, observation.time, observation.tick)] : []),
    t('Surfer will open a temporary local copy. Close the viewer to remove it.'),
  ].join('\n');
  const message = t('Open this waveform in Surfer?');
  const choice = await vscode.window.showWarningMessage(message, { modal: true, detail: noLinks(detail) }, open, select);
  if (choice !== select) {
    return choice === open;
  }
  const paths = (value: string) => value.split(',').map((name) => name.trim());
  const names = await vscode.window.showInputBox({
    title: select, prompt: t('Enter full signal paths from this waveform, separated by commas.'),
    placeHolder: 'top.clk, top.data', value: suggested(observation).join(', '),
    validateInput: (value) => selectable(paths(value)) ? undefined
      : t('Enter 1 to 32 distinct paths without spaces, up to 256 characters each and 4096 bytes in total.'),
  });
  if (!names) {
    return false;
  }
  const tick = await vscode.window.showInputBox({
    title: t('Cursor position in waveform ticks (optional)'), value: observation?.before,
    prompt: observation ? t('Sample {0} is the edge at tick {1}. Tick {2} still shows its values, because the waveform changes at the edge.',
      observation.sample, observation.tick, observation.before)
      : t('Use the time unit of the file. Formal sample numbers cannot specify a time.'),
    validateInput: (value) => !value || (/^(0|[1-9][0-9]{0,19})$/.test(value) && BigInt(value) < 1n << 64n)
      ? undefined : t('Enter a nonnegative 64-bit integer or leave the field empty.'),
  });
  if (tick === undefined) {
    return false;
  }
  const signals = paths(names);
  const review = [detail, '', t('Use WCP over local loopback for this new Surfer window only.'),
    t('Signals  {0}', signals.map(quote).join(', ')), tick ? t('Cursor  {0} ticks', tick) : t('Keep the current cursor')];
  return await vscode.window.showWarningMessage(message, { modal: true, detail: noLinks(review.join('\n')) }, open) === open
    && { signals, tick: tick || null };
}

export async function openWaveform(services: Services, registry: RunRegistry, target?: Node | vscode.Uri,
  approve = confirm): Promise<void> {
  if (!vscode.workspace.isTrusted || vscode.env.remoteName || process.platform === 'win32') {
    return warn(t('Surfer requires a local workspace folder.'));
  }
  let source = '';
  try {
    const selection = await select(services, registry, target);
    if (!selection || !selection.current() || !vscode.workspace.isTrusted) {
      return;
    }
    const { folder } = selection;
    const evidence = await selection.resolve();
    source = evidence.path;
    const uri = vscode.Uri.joinPath(folder.uri, source);
    const binary = surferPath();
    const current = () => vscode.workspace.isTrusted && selection.current() && surferPath() === binary
      && vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() === rootKey(folder)
      && !vscode.workspace.textDocuments.some((doc) => doc.isDirty && matchEditor(doc.uri, folder)(uri));
    if (!current()) {
      return warn(stale());
    }
    const viewer = services.viewer(folder);
    try {
      await viewer.start();
      const plan = await viewer.request<Preview>('viewer.preview', { path: source });
      if (!current() || plan.path !== source) {
        return warn(stale());
      }
      if (evidence.sha256 !== null && plan.sha256 !== evidence.sha256) {
        return warn(selection.origin === 'completion'
          ? t('The waveform differs from the completion record. Restore the original file or run the simulation again.')
          : stale());
      }
      const choice = await approve(folder, plan, evidence.sha256 === null ? undefined : selection.origin, evidence.focus);
      if (!choice) {
        return;
      }
      if (!current()) {
        return warn(stale());
      }
      const checked = await selection.resolve();
      if (!current() || checked.path !== source || checked.sha256 !== evidence.sha256) {
        return warn(stale());
      }
      const result = await viewer.request<{ focused?: boolean }>('viewer.open',
        choice === true ? { token: plan.token } : { token: plan.token, focus: choice });
      if (choice !== true && !result.focused) {
        warn(t('Surfer started, but WCP could not confirm the selection. Check the file, signal paths and cursor in Surfer.'));
      }
    } finally {
      viewer.dispose();
    }
  } catch (error) {
    if (error instanceof ServiceError && error.body.field === 'waveformSha256') {
      return warn(t('Cannot verify the waveform at completion. Check the run records or run the simulation again.'));
    }
    if (error instanceof ServiceError && error.body.field === 'executable') {
      return warn(t('Cannot use Surfer for {0}. Check kirimasim.surferPath in User Settings.', quote(source)));
    }
    const reason = error instanceof ServiceError ? error.body.message : t('Surfer requires a local workspace folder.');
    warn(t('Cannot open waveform {0}. {1}', quote(source), reason));
  }
}
