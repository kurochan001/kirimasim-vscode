// V2 file handoff. Neither a report nor an external command argument can approve a launch.
import * as path from 'node:path';
import * as vscode from 'vscode';
import { placePath } from './errorPlaces';
import type { ServiceClient } from './client';
import { DetailResult, isObject, Json, ServiceError } from './protocol';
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

/** The time of the first error of an attempt. Neither the regression nor a hash confirms it. */
export interface Moment {
  time: string;
  by: 'simulator' | 'uvm' | 'place';
  attempt?: string;
  /** Absent when the time unit of the waveform is unknown or cannot express the time. */
  tick?: string;
}

interface Evidence {
  path: string;
  sha256: string | null;
  /** The simulator hashed its own output. Otherwise the origin of the selection applies. */
  recordedBy?: 'simulator';
  focus?: Observation | Moment;
}

interface Selection {
  folder: vscode.WorkspaceFolder;
  origin?: 'formal' | 'completion' | 'replay' | 'simulator' | 'attempt';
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
  if (target.type !== 'run' && target.type !== 'item' && target.type !== 'place') {
    return;
  }
  const { entry, runId, connection } = target;
  const folder = vscode.workspace.workspaceFolders?.find((f) => rootKey(f) === entry?.rootKey);
  const reader = folder && services.current(entry.rootKey);
  const result = folder && target.type === 'place' ? vscode.Uri.joinPath(folder.uri, placePath(target)) : undefined;
  const current = () => (!result || (!!folder && vscode.workspace.getWorkspaceFolder(result)?.uri.toString() === entry.rootKey
    && !vscode.workspace.textDocuments.some((doc) => doc.isDirty && matchEditor(doc.uri, folder)(result)))) && registry.get(entry.key) === entry && entry.state === 'open' && entry.runId === runId
    && entry.connection === connection && services.current(entry.rootKey) === reader;
  if (!folder || !reader || !runId || reader.connection !== connection || !current()) {
    return warn(stale());
  }
  const params: Record<string, Json> = { runId };
  if (target.type === 'place') {
    params.place = target.place;
  }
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
  } else if ((target.type === 'item' && target.kind === 'regression' && (target.item?.waveforms || target.item?.rerun))
      || (target.type === 'place' && target.item)) {
    const { itemId } = target.item!;
    const { files } = await reader.request<DetailResult>('results.detail', { runId, itemId, files: true });
    if (!current()) {
      return warn(stale());
    }
    const waveforms = isObject(files) && Array.isArray(files.waveforms) ? files.waveforms.filter(isObject) : [];
    if (!waveforms.length) {
      return warn(t('No waveform was found for this attempt or its diagnostic rerun.'));
    }
    const index = await pick(waveforms.map((w) => [w.check, w.attempt && t('diagnostic rerun, attempt {0}', String(w.attempt)),
      quote(String(w.path))].filter(Boolean).join(' · ')));
    if (index === undefined) {
      return;
    }
    params.itemId = itemId;
    params.path = String(waveforms[index].path);
    origin = 'attempt';
  } else if ((target.type === 'run' || target.type === 'place') && waveformNames(entry).length) {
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

/** `linked` sends the selection to the window that is already open instead of a new one. */
type Focus = { signals: string[]; tick: string | null; linked?: boolean };

interface Focused {
  focused?: boolean;
  /** The window still answers and shows the approved file. */
  linked?: boolean;
  missing?: string[];
  /** The window did not answer, which it never does while it is hidden. */
  timedOut?: boolean;
}

/** The service waits up to 60 s for a hidden window (ANSWER in wcp.py) and then says so itself. */
const HIDDEN_MS = 70_000;

/**
 * Send a selection. Surfer 0.7.0 answers only while its window is visible, so say after a moment
 * what to do. Cancelling ends the link and gives no result.
 */
async function sendFocus(client: ServiceClient, method: 'viewer.open' | 'viewer.focus',
  params: { [key: string]: Json }): Promise<Focused | undefined> {
  const reply = client.request<Focused>(method, params, client.deadline() + HIDDEN_MS);
  let timer: NodeJS.Timeout | undefined;
  const slow = new Promise<true>((resolve) => { timer = setTimeout(() => resolve(true), 1500); });
  try {
    if (await Promise.race([reply, slow]) !== true) {
      return await reply;
    }
  } finally {
    clearTimeout(timer);
  }
  return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, cancellable: true,
    title: t('Waiting for Surfer. It answers only while its window is visible. Bring the window to the front.') },
  async (_, cancel) => {
    const listener = cancel.onCancellationRequested(() => client.dispose());
    try {
      return await reply;
    } catch (error) {
      if (cancel.isCancellationRequested) {
        return undefined;
      }
      throw error;
    } finally {
      listener.dispose();
    }
  });
}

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

/** Where the time of a first error comes from, and whether the cursor can go there. */
export function momentText({ time, by, attempt, tick }: Moment): string[] {
  return [
    by === 'place' ? (attempt ? t('First report here at {0} in attempt {1}.', time, attempt)
      : t('First report at this location at {0}.', time))
      : by === 'simulator' ? t('First error of attempt {0} at {1}, from the result of the simulator.', attempt ?? '', time)
      : t('First error of attempt {0} at {1}, read from the text of a UVM message.', attempt ?? '', time),
    tick === undefined ? t('This waveform has no tick for that time, or its time unit is unknown. The cursor stays.')
      : t('Surfer puts the cursor at tick {0}. WCP over local loopback reaches this window only.', tick),
  ];
}

async function confirm(folder: vscode.WorkspaceFolder, plan: Preview, origin: Selection['origin'],
  focus?: Observation | Moment, linked = false): Promise<boolean | Focus> {
  const observation = focus && 'sample' in focus ? focus : undefined;
  const moment = focus && !('sample' in focus) ? focus : undefined;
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
      : origin === 'simulator' ? t('The waveform matches the SHA-256 that the simulator recorded in the result.')
      : origin === 'completion' ? t('The waveform matches the bytes the extension read when the simulation ended.')
      : origin === 'attempt' ? t('The regression records no hash of this waveform. The file may have changed since the attempt.')
      : t('The hash identifies the current file. Its contents at simulation time are unverified.'),
    ...(observation ? [t('Formal sample {0} is the rising edge at {1} in this replay (tick {2}).',
      observation.sample, observation.time, observation.tick)] : []),
    ...(moment ? momentText(moment) : []),
    t('Surfer will open a temporary local copy. Close the viewer to remove it.'),
  ].join('\n');
  const message = t('Open this waveform in Surfer?');
  const hint = linked ? '\n\n' + t('A linked Surfer window already shows this waveform. To use it, choose {0}', select) : '';
  const choice = await vscode.window.showWarningMessage(message, { modal: true, detail: noLinks(detail + hint) }, open, select);
  if (choice !== select) {
    return choice === open && (moment?.tick === undefined || { signals: [], tick: moment.tick });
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
    title: t('Cursor position in waveform ticks (optional)'), value: observation?.before ?? moment?.tick,
    prompt: observation ? t('Sample {0} is the edge at tick {1}. Tick {2} still shows its values, because the waveform changes at the edge.',
      observation.sample, observation.tick, observation.before)
      : moment?.by === 'place' && moment.tick !== undefined ? t('This error was reported at {0}, tick {1} of this waveform.', moment.time, moment.tick)
      : moment?.tick !== undefined ? t('The first error is at {0}, tick {1} of this waveform.', moment.time, moment.tick)
      : t('Use the time unit of the file. Formal sample numbers cannot specify a time.'),
    validateInput: (value) => !value || (/^(0|[1-9][0-9]{0,19})$/.test(value) && BigInt(value) < 1n << 64n)
      ? undefined : t('Enter a nonnegative 64-bit integer or leave the field empty.'),
  });
  if (tick === undefined) {
    return false;
  }
  const signals = paths(names);
  const review = [detail, '', t('WCP over local loopback reaches this Surfer window only. The link ends when the window closes or loads another file.'),
    t('Signals  {0}', signals.map(quote).join(', ')), tick ? t('Cursor  {0} ticks', tick) : t('Keep the current cursor')];
  const [reuse, fresh] = [t('Use the Open Window'), t('Open in New Window')];
  const target = await vscode.window.showWarningMessage(message, { modal: true, detail: noLinks(review.join('\n')) },
    ...(linked ? [reuse, fresh] : [open]));
  return target !== undefined && { signals, tick: tick || null, linked: target === reuse };
}

/** Say what the window confirmed. A selection that was not confirmed never counts as shown. */
function report(result: Focused, reused: boolean): void {
  if (result.focused) {
    return;
  }
  if (result.missing?.length) {
    return warn(t('Surfer did not find {0}. The cursor was not moved. Check the signal paths.',
      result.missing.map(quote).join(', ')));
  }
  if (result.timedOut) {
    return warn(t('Surfer did not answer in time. It answers only while its window is visible. Open the waveform again and keep the window in view.'));
  }
  warn(reused
    ? t('The linked Surfer window was closed or shows another file. Open the waveform in a new window.')
    : t('Surfer started, but WCP could not confirm the selection. Check the file, signal paths and cursor in Surfer.'));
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
    // Without a recorded hash, only an attempt still says where its waveform comes from.
    const origin = evidence.sha256 === null && selection.origin !== 'attempt' ? undefined : evidence.recordedBy ?? selection.origin;
    const uri = vscode.Uri.joinPath(folder.uri, source);
    const binary = surferPath();
    const current = () => vscode.workspace.isTrusted && selection.current() && surferPath() === binary
      && vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() === rootKey(folder)
      && !vscode.workspace.textDocuments.some((doc) => doc.isDirty && matchEditor(doc.uri, folder)(uri));
    if (!current()) {
      return warn(stale());
    }
    const viewer = services.viewer(folder);
    let keep = false;
    try {
      await viewer.start();
      const plan = await viewer.request<Preview>('viewer.preview', { path: source });
      if (!current() || plan.path !== source) {
        return warn(stale());
      }
      if (evidence.sha256 !== null && plan.sha256 !== evidence.sha256) {
        return warn(origin === 'simulator'
          ? t('The waveform differs from the one that the simulator recorded. Restore the original file or run the simulation again.')
          : origin === 'completion'
          ? t('The waveform differs from the completion record. Restore the original file or run the simulation again.')
          : stale());
      }
      const linked = await services.linkedViewer(folder, source, plan.sha256);
      const choice = await approve(folder, plan, origin, evidence.focus, linked !== undefined);
      if (!choice) {
        return;
      }
      if (!current()) {
        return warn(stale());
      }
      const checked = await selection.resolve();
      if (!current() || checked.path !== source || checked.sha256 !== evidence.sha256
          || JSON.stringify(checked.focus) !== JSON.stringify(evidence.focus)) {
        return warn(stale());
      }
      if (choice === true) {
        await viewer.request('viewer.open', { token: plan.token });
        return;
      }
      const focus = { signals: choice.signals, tick: choice.tick };
      if (choice.linked) {
        // A lost window is reported, not replaced. Another launch needs its own confirmation.
        const result = linked ? await sendFocus(linked, 'viewer.focus', focus).catch(() => ({})) : {};
        return result && report(result, true);
      }
      const result = await sendFocus(viewer, 'viewer.open', { token: plan.token, focus });
      if (!result) {
        return;
      }
      if (result.linked && current()) {
        services.linkViewer(folder, source, plan.sha256, viewer);
        keep = true;
      }
      report(result, false);
    } finally {
      if (!keep) {
        viewer.dispose();
      }
    }
  } catch (error) {
    if (error instanceof ServiceError && error.body.field === 'waveformSha256') {
      return warn(t('Cannot verify the waveform at completion. Check the run records or run the simulation again.'));
    }
    if (error instanceof ServiceError && error.body.field === 'files.waveforms_sha256') {
      return warn(t('Cannot open waveform {0}. {1}', quote(source), t('Invalid digest information in {0}.', error.body.field)));
    }
    if (error instanceof ServiceError && error.body.field === 'executable') {
      return warn(t('Cannot use Surfer for {0}. Check kirimasim.surferPath in User Settings.', quote(source)));
    }
    const reason = error instanceof ServiceError ? error.body.message : t('Surfer requires a local workspace folder.');
    warn(t('Cannot open waveform {0}. {1}', quote(source), reason));
  }
}
