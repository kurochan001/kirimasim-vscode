// S5 and T50. Only run in the disposable window created for a named, trusted kirimaspice binary.
import { strict as assert } from 'node:assert';
import * as path from 'node:path';
import { appendFileSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import * as vscode from 'vscode';
import type { Api } from '../../src/extension';
import type { Snapshot } from '../../src/execution';
import { Jobs } from '../../src/jobs';
import type { Control } from '../../src/spiceControl';

const report = process.env.KIRIMASIM_TEST_REPORT!;
const log = (line: string) => appendFileSync(report, line + '\n');

async function waitFor(what: string, ready: () => boolean): Promise<void> {
  const end = Date.now() + 30_000;
  while (!ready()) {
    if (Date.now() > end) {
      throw new Error('Timed out waiting for ' + what);
    }
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
}

async function check(api: Api, file: vscode.Uri, action: 'retry' | 'stop' | 'legacy'): Promise<void> {
  const name = path.posix.basename(file.path);
  const beforeStart = name.endsWith('-delayed.sp');
  const { spice } = api;
  const original = readFileSync(file.fsPath);
  let limit = 2;
  const jobs = new Jobs(api.services, async () => assert.fail('SPICE uses its own run record'), {
    showOpenDialog: async () => assert.fail('no other input is needed'),
    showInputBox: async () => String(limit),
    showQuickPick: async (items) => {
      const apply = items.find((item) => 'apply' in item && item.apply);
      if (apply) { return apply; }
      const settings = items.flatMap((item) => 'setting' in item ? [item.setting] : []);
      assert.deepEqual(settings.sort(), ['ABSTOL', 'ITL4', 'RELTOL', 'VNTOL']);
      return items.find((item) => 'setting' in item && item.setting === 'ITL4');
    },
    showWarningMessage: async (_message, _options, ...buttons) => buttons.at(-1),
  });
  Object.assign(jobs, api.spiceRuns);
  const states: Control[] = [];
  const results: Snapshot[] = [];
  jobs.followSpice = (folder, plan, control, act) => {
    states.push(control);
    api.spiceRuns.followSpice(folder, plan, control, act);
  };
  jobs.showSpice = async (folder, plan, result) => {
    results.push(result);
    await api.spiceRuns.showSpice(folder, plan, result);
  };
  const latest = () => states.at(-1);
  const marks = () => spice.current && spice.unsettled(spice.current);
  const drawings: { live: boolean; points?: number }[] = [];
  const drawn = api.waves.onDidDraw(({ panel, plot }) => {
    if (panel.result.netlist === name) {
      drawings.push({ live: !!panel.result.live, points: panel.source?.opened.plots[plot]?.points });
    }
  });
  let running: Promise<void> | undefined;
  let ended = false;
  try {
    await spice.open(file);
    await waitFor('the inspected netlist', () => spice.current?.path === name && !!spice.current?.level);
    running = jobs.runSpice(file).finally(() => { ended = true; });
    const wait = async (what: string, ready: () => boolean) => {
      await waitFor(what, () => ended || ready());
      assert.ok(!ended, 'simulation ended before ' + what + ' (requires retryStep/1 after v0.0.5)');
    };
    if (action === 'legacy') {
      await waitFor('exit without retryStep/1', () => ended || !!latest()?.failure);
      assert.ok(ended, 'v0.0.5 must not pause for retry');
      await running;
      assert.equal(states.some((state) => state.failure), false);
      assert.equal(results[0]?.exitCode, 1);
      assert.deepEqual(readFileSync(file.fsPath), original);
      log('ok   T50 ' + name + ' — exit 1 without waiting for a retry');
      return;
    }
    await wait('a failed step', () => !!latest()?.failure);
    const first = latest()!;
    assert.equal(first.reason, 'nonconvergence');
    assert.equal(first.failure?.canRetry, false);
    assert.deepEqual(first.failure?.nodes, ['a']);
    assert.equal(first.points, beforeStart ? 0 : 13);
    assert.deepEqual(marks(), ['a']);
    if (!beforeStart) {
      await wait('the live waveform', () => drawings.some((d) => d.live && d.points === first.points));
    }
    if (action === 'stop') {
      await jobs.control('stop');
      await running;
      assert.equal(results[0]?.state, 'cancelled');
      await waitFor('the saved points after Stop', () => drawings.some((d) => !d.live && d.points === first.points));
      assert.deepEqual(readFileSync(file.fsPath), original);
      log('ok   T50 ' + name + ' — stopping a failed step preserved the thirteen accepted points');
      return;
    }
    for (limit of [2, 50]) {
      const id = latest()!.failure!.failureId;
      await jobs.control('set');
      await wait('ITL4 = ' + limit, () => !!latest()?.failure?.canRetry);
      assert.equal(latest()?.changes?.at(-1)?.values[0].new, limit);
      await jobs.control('retry', undefined, id);
      await wait('the result of retry', () => latest()?.state === 'paused' && latest()?.failure?.failureId !== id);
      if (limit === 2) {
        assert.equal(latest()?.failure?.canRetry, false);
        assert.equal(latest()?.points, first.points);
        assert.equal(latest()?.time, first.time);
        assert.deepEqual(marks(), ['a']);
      }
    }
    assert.equal(latest()?.failure, undefined);
    assert.equal(latest()?.reason, 'step');
    assert.equal(latest()?.points, beforeStart ? 0 : 14);
    assert.deepEqual(marks(), []);
    await jobs.control('run');
    await running;
    assert.equal(results.length, 1);
    assert.equal(results[0].state, 'finished');
    assert.equal(results[0].exitCode, 0);
    assert.deepEqual(readFileSync(file.fsPath), original);
    log('ok   T50 ' + name + (beforeStart ? ' before the first saved point' : ' after thirteen saved points') +
      ' — ITL4 2 failed again, 50 advanced one step and cleared the mark, then finished');
  } finally {
    if (running && !ended) {
      await jobs.control('stop');
      await running;
    }
    drawn.dispose();
    jobs.dispose();
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  }
}

/** S5. Inspect the saved results of small circuits, then request an extra signal from the schematic. */
async function values(api: Api, file: vscode.Uri, element: 'L1' | 'M1'): Promise<void> {
  const { waves, spice } = api;
  const before = readFileSync(file.fsPath);
  const name = path.posix.basename(file.path);
  const previews: string[] = [];
  const jobs = new Jobs(api.services, async () => assert.fail('SPICE uses its own run record'), {
    showOpenDialog: async () => undefined, showInputBox: async () => undefined, showQuickPick: async () => undefined,
    showWarningMessage: async (_message, options, ...buttons) => {
      previews.push(options.detail ?? '');
      return buttons.at(-1);
    },
  });
  Object.assign(jobs, api.spiceRuns);
  const { record } = waves;
  const seen = () => waves.open.filter((p) => p.result.netlist === name && !p.result.live && p.source);
  const signal = element === 'L1' ? 'i(l1)' : '@m1[vth]';
  const send = (message: object) => spice.receive({ request: spice.current?.request, ...message });
  const current = async () => {
    const source = seen().at(-1)!.source!;
    const plot = source.opened.plots.findIndex((plot) => plot.axis);
    const answer = await source.client.request<{ found: number[]; values: string }>('waves.point',
      { plot, index: 0, names: ['i(l1)'] });
    return answer.found.length ? Buffer.from(answer.values, 'base64').readDoubleLE() : undefined;
  };
  const operating = async () => {
    const shown = spice.current!;
    const got = await spice.readValues(shown, shown.level!.quantities(shown.selection), false);
    assert.ok(typeof got === 'object', String(got));
    return Object.fromEntries(got.operating.map(({ parameter, value }) =>
      [parameter, value && Buffer.from(value, 'base64').readDoubleLE()]));
  };
  try {
    await jobs.runSpice(file, false, undefined, element === 'M1' ? ['@m1[gm]'] : undefined);
    await waitFor('the first ' + name + ' waveform', () => seen().length === 1);
    const [first] = seen();
    await spice.open(file);
    await waitFor('the inspected ' + name, () => spice.current?.path === name && !!spice.current?.level);
    const which = spice.current!.level!.sheet.elements.findIndex((item) => item.name.toUpperCase() === element);
    assert.ok(which >= 0);
    await send({ type: 'values', on: true });
    await send({ type: 'select', selection: { element: which } });
    if (element === 'L1') {
      const measures = first.result.measures?.list ?? [];
      assert.equal(measures.find((item) => item.name === 'peak')?.value, 1);
      const late = measures.find((item) => item.name === 'late');
      assert.equal(late?.value, null);
      assert.ok(late?.error);
      assert.equal(await current(), undefined);
      await send({ type: 'wave' });
    } else {
      const point = await operating();
      assert.ok(Math.abs(Number(point.gm) - 300e-6) < 1e-10, 'gm = 300 µS');
      assert.equal(point.vth, undefined);
      await send({ type: 'operating', element: which, parameter: 'vth' });
    }
    waves.record = async (result, requested) => {
      assert.equal(requested, signal);
      await jobs.runSpice(file, false, result.set, [...result.probe ?? [], requested]);
    };
    await first.receive({ request: 1, type: 'record' });
    assert.ok(previews.at(-1)?.includes(signal), 'the second confirmation names the extra signal');
    await waitFor('the new waveform with ' + signal, () => seen().some((panel) => panel !== first));
    if (element === 'L1') {
      assert.ok(Math.abs(Number(await current()) - 1e-3) < 1e-10, 'the inductor starts at 1 mA');
      log('ok   S5 peak = 1 V, late failed with a reason, the second run added i(l1) = 1 mA');
    } else {
      const point = await operating();
      assert.ok(Math.abs(Number(point.gm) - 300e-6) < 1e-10);
      assert.ok(Math.abs(Number(point.vth) - 0.7) < 1e-10);
      log('ok   S5 the second run kept gm = 300 µS and added vth = 0.7 V');
    }
    assert.deepEqual(readFileSync(file.fsPath), before);
  } finally {
    waves.record = record;
    jobs.dispose();
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  }
}

export async function run(): Promise<void> {
  writeFileSync(report + '.host', String(process.pid));
  const [folder] = vscode.workspace.workspaceFolders!;
  assert.equal(realpathSync(folder.uri.fsPath), realpathSync(process.env.KIRIMASIM_TEST_PROJECT!));
  assert.equal(vscode.workspace.isTrusted, true);
  assert.equal(vscode.workspace.getConfiguration('kirimasim').get('spicePath'), process.env.KIRIMASIM_TEST_SPICE);
  const api = await vscode.extensions.getExtension<Api>('kirimasim.kirimasim-vscode')!.activate();
  const { approve } = api.spice;
  api.spice.approve = async () => true;
  try {
    log('VS Code ' + vscode.version + ', real kirimaspice');
    if (process.env.KIRIMASIM_TEST_MODE === 'spice-values') {
      await values(api, vscode.Uri.joinPath(folder.uri, 'branch.sp'), 'L1');
      await values(api, vscode.Uri.joinPath(folder.uri, 'mos.sp'), 'M1');
      log('ALL PASSED');
      return;
    }
    const legacy = process.env.KIRIMASIM_TEST_MODE === 'spice-no-retry';
    for (const name of ['fixed.sp', 'adaptive.sp', 'fixed-delayed.sp', 'adaptive-delayed.sp']) {
      await check(api, vscode.Uri.joinPath(folder.uri, name), legacy ? 'legacy' : 'retry');
    }
    if (!legacy) {
      await check(api, vscode.Uri.joinPath(folder.uri, 'fixed.sp'), 'stop');
    }
    log('ALL PASSED');
  } catch (error) {
    log(String(error instanceof Error ? error.stack : error));
    throw error;
  } finally {
    api.spice.approve = approve;
  }
}
