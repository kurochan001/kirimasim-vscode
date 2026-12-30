// Runs the integration suite in a real VS Code: once trusted, once in Restricted Mode.
// Usage: npm run test:vscode   (VSCODE_BINARY selects the VS Code executable)
// Each run uses a new user data directory and two temporary copies of docs/example.
// KIRIMASIM_TEST_REGRESS=<file> takes the real kirimasim-regress for the rerun of a failed attempt.
// KIRIMASIM_TEST_VSIX=<file> tests the files of that package instead of those of the repository.
// KIRIMASIM_TEST_SPICE=<absolute path> with spice-values (S5), spice-retry or spice-no-retry (T50).
// KIRIMASIM_TEST_SCHEMATICS=<directory> only draws the inspections in that directory and reports the times.

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, cpSync, existsSync, linkSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { WATCHER_LOST } from './watcher';

const ROOT = path.resolve(__dirname, '..', '..', '..');
const REGRESS = process.env.KIRIMASIM_TEST_REGRESS;
const CANDIDATES = [
  process.env.VSCODE_BINARY,
  '/Applications/Visual Studio Code.app/Contents/MacOS/Code',
  '/Applications/Visual Studio Code.app/Contents/MacOS/Electron',
  '/usr/share/code/code',
  '/usr/bin/code',
].filter((p): p is string => !!p);

function binary(): string {
  const found = CANDIDATES.find((p) => existsSync(p));
  if (!found) {
    throw new Error(`VS Code was not found; set VSCODE_BINARY (tried ${CANDIDATES.join(', ')})`);
  }
  return found;
}

/** The extension to test: the repository, or an unpacked package with the compiled tests beside its own files. */
function prepareExtension(): string {
  const vsix = process.env.KIRIMASIM_TEST_VSIX;
  if (!vsix) {
    return ROOT;
  }
  const to = mkdtempSync(path.join(tmpdir(), 'kirimasim-vscode-package-'));
  const unpacked = spawnSync('python3', ['-I', '-m', 'zipfile', '-e', vsix, to], { encoding: 'utf8' });
  if (unpacked.status !== 0) {
    rmSync(to, { recursive: true, force: true });
    throw new Error(`${vsix} was not unpacked: ${unpacked.stderr || unpacked.error}`);
  }
  const root = path.join(to, 'extension');
  cpSync(path.join(ROOT, 'out', 'test'), path.join(root, 'out', 'test'), { recursive: true });
  console.log(`Testing ${path.basename(vsix)}, SHA-256 ${createHash('sha256').update(readFileSync(vsix)).digest('hex')}`);
  return root;
}

const EXTENSION = prepareExtension();

/** Whether the extension host, which leaves its process number beside the report, has ended. */
function hostEnded(report: string): boolean {
  try {
    process.kill(Number(readFileSync(report + '.host', 'utf8')), 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

/**
 * Starts VS Code, waits until it exits and returns the reason if it failed. On macOS its main process
 * can stay in the shutdown of Electron after the extension host has ended. By then the report is
 * complete, so 20 seconds later that process is stopped, and the report decides. It belongs to the
 * disposable profile. A window whose extension host still runs at the limit is always a failure.
 */
async function launch(args: string[], report: string, env: NodeJS.ProcessEnv, limit: number): Promise<string | undefined> {
  const child = spawn(binary(), args, { stdio: 'inherit',
    env: { ...process.env, ...env, KIRIMASIM_TEST_REPORT: report, ELECTRON_RUN_AS_NODE: undefined } });
  const started = Date.now();
  let ended: number | undefined;
  let stopped: string | undefined;
  // An Electron that hangs in its shutdown can ignore SIGTERM.
  const timer = setInterval(() => {
    ended ??= hostEnded(report) ? Date.now() : undefined;
    if (ended !== undefined && Date.now() - ended > 20_000) {
      stopped ??= '';
      child.kill('SIGKILL');
    } else if (Date.now() - started > limit) {
      stopped ??= `no exit within ${limit / 1000} seconds`;
      child.kill('SIGKILL');
    }
  }, 500);
  try {
    const [code, signal] = await once(child, 'exit');
    if (stopped === '') {
      console.log('VS Code stayed open after its extension host had ended, so it was stopped. The report below is complete.');
    }
    return stopped ?? signal ?? (code === 0 ? undefined : `exit ${code}`);
  } catch (error) {
    return (error as Error).message;
  } finally {
    clearInterval(timer);
  }
}

/** Exercise a real kirimaspice only on the synthetic netlists in a fresh trusted window. */
async function runRealSpice(mode: string): Promise<boolean> {
  const requested = process.env.KIRIMASIM_TEST_SPICE;
  if (!requested || !path.isAbsolute(requested)) {
    throw new Error('Set KIRIMASIM_TEST_SPICE to the absolute path of a trusted kirimaspice executable.');
  }
  const spice = realpathSync(requested);
  const tmp = mkdtempSync(path.join(tmpdir(), 'kirimasim-vscode-spice-'));
  try {
    const project = path.join(tmp, 'test project');
    const user = path.join(tmp, 'user');
    const report = path.join(tmp, 'report.txt');
    mkdirSync(project);
    mkdirSync(path.join(user, 'User'), { recursive: true });
    writeFileSync(path.join(user, 'User', 'settings.json'), JSON.stringify({
      'kirimasim.spicePath': spice, 'workbench.startupEditor': 'none', 'window.restoreWindows': 'none',
      'update.mode': 'none', 'extensions.autoUpdate': false, 'telemetry.telemetryLevel': 'off',
    }));
    if (mode === 'spice-values') {
      writeFileSync(path.join(project, 'branch.sp'), [
        'S5 RL test', 'V1 in 0 DC 1', 'R1 in mid 1k', 'L1 mid 0 1m', '.tran 1n 10n',
        '.measure tran peak MAX v(in)', '.measure tran late WHEN v(in)=7', '.end', '',
      ].join('\n'));
      writeFileSync(path.join(project, 'mos.sp'), [
        'S5 MOS test', 'VDD d 0 1.8', 'VIN g 0 1.0', 'M1 d g 0 0 NCH W=10u L=1u',
        '.model NCH NMOS(LEVEL=1 VTO=0.7 KP=100u LAMBDA=0)', '.op', '.end', '',
      ].join('\n'));
    } else {
      const cases = [['fixed.sp', 0, ''], ['adaptive.sp', 1, ''],
        ['fixed-delayed.sp', 0, ' 2n'], ['adaptive-delayed.sp', 1, ' 2n']] as const;
      for (const [file, adaptive, start] of cases) {
        writeFileSync(path.join(project, file), [
          'T50', 'B1 0 a I=time>1n?1m:0', 'R1 a 0 100k', 'B3 a 0 I=1u*v(a)^3',
          '.options itl4=1 adaptive_step=' + adaptive, '.tran 0.3n 3n' + start, '.end', '',
        ].join('\n'));
      }
    }
    const reason = await launch([
      project, '--user-data-dir=' + user, '--extensions-dir=' + path.join(tmp, 'extensions'),
      '--extensionDevelopmentPath=' + EXTENSION,
      '--extensionTestsPath=' + path.join(EXTENSION, 'out', 'test', 'vscode', 'spiceReal.js'),
      '--disable-extensions', '--new-window', '--skip-welcome', '--skip-release-notes', '--disable-telemetry',
      '--disable-workspace-trust', '--locale=en',
    ], report, { KIRIMASIM_TEST_PROJECT: project, KIRIMASIM_TEST_SPICE: spice, KIRIMASIM_TEST_MODE: mode }, 180_000);
    const text = existsSync(report) ? readFileSync(report, 'utf8') : '(no report)';
    process.stdout.write(text);
    if (reason) {
      console.error('VS Code (' + mode + ') failed to exit cleanly: ' + reason);
    }
    return !reason && text.includes('ALL PASSED');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

async function openGenerated(tmp: string, user: string): Promise<boolean> {
  const project = path.join(tmp, 'b', "検証 ' space", 'real_dma');
  const report = path.join(tmp, 'opened.txt');
  const reason = await launch([
    project, '--new-window', '--disable-extensions', '--skip-welcome', '--skip-release-notes', '--disable-telemetry',
    '--user-data-dir=' + user, '--extensions-dir=' + path.join(tmp, 'extensions'),
    '--extensionDevelopmentPath=' + EXTENSION,
    '--extensionTestsPath=' + path.join(EXTENSION, 'out', 'test', 'vscode', 'openProject.js'),
  ], report, { KIRIMASIM_TEST_PROJECT: project }, 60_000);
  const text = existsSync(report) ? readFileSync(report, 'utf8') : '';
  process.stdout.write(text);
  if (reason || !text) {
    console.error(`VS Code (generated project) failed: ${reason || 'no report'}`);
    return false;
  }
  return true;
}

/** A regression with one failure. KIRIMASIM_TEST_REGRESS=<file> makes and repeats it with the real kirimasim-regress. */
function prepareRerun(root: string): void {
  cpSync(path.join(ROOT, 'test', 'fixtures', 'rerun'), root, { recursive: true });
  if (REGRESS) {
    const made = spawnSync(REGRESS, ['run', 'plan.toml', '--out', 'nightly'], { cwd: root, encoding: 'utf8' });
    if (made.status !== 1) {
      throw new Error(`kirimasim-regress ended with ${made.status}: ${made.stderr}`);
    }
    return;
  }
  const source = path.join(root, 'nightly');
  const tests = [{ name: 'order', script: 'tb/run.py', seeds: [1, 7] }, { name: 'level', script: 'tb/run.py', seeds: [1] }];
  const plan = JSON.stringify({ schema: 'kirimasim-regress.plan/1', item: [{ id: 'ORDER-1', test: tests }] });
  const row = (test: string, seed: number, verdict: string) => {
    const directory = `runs/${test}/${seed}/attempt-1`;
    mkdirSync(path.join(source, directory), { recursive: true });
    writeFileSync(path.join(source, directory, 'output.log'), 'UVM_ERROR @ 5: entry 2 left before entry 1\n');
    return JSON.stringify({ schema: 'kirimasim-regress.results/1', kind: 'test', item: 'ORDER-1', test, seed, attempt: 1,
      command: ['recorded'], class: verdict, reason: verdict === 'fail' ? 'exit code 1' : '', exit_code: verdict === 'fail' ? 1 : 0,
      first_error: verdict === 'fail' ? 'UVM_ERROR @ 5: entry 2 left before entry 1' : '', directory, wave: false, known: false }) + '\n';
  };
  const lines = [row('order', 1, 'pass'), row('order', 7, 'fail'), row('level', 1, 'pass')].join('');
  writeFileSync(path.join(source, 'plan.json'), plan);
  writeFileSync(path.join(source, 'results.jsonl'), lines);
  writeFileSync(path.join(source, 'regression.json'), JSON.stringify({
    schema: 'kirimasim-regress.regression/1', tool: 'fake', plan: { digest: createHash('sha256').update(plan).digest('hex') },
    selection: { items: [], tests: [], tags: [], priority: null, not_selected: 0 },
    places: { root: realpathSync(root), out: '/elsewhere', home: null }, finished: true, interrupted: false, cleanup_error: false }));
}

async function runMode(mode: 'trusted' | 'untrusted', repeated = false): Promise<boolean> {
  const tmp = mkdtempSync(path.join(tmpdir(), `kirimasim-vscode-${mode}-`));
  try {
    // Two roots holding the same files (T21), opened as one multi-root workspace.
    const workspace = path.join(tmp, 'kirimasim.code-workspace');
    cpSync(path.join(ROOT, 'test', 'fixtures', 'uvm'), path.join(tmp, 'ひな 形'), { recursive: true });
    for (const name of ['a', 'b']) {
      cpSync(path.join(ROOT, 'test', 'fixtures', 'lint'), path.join(tmp, name), { recursive: true });
      cpSync(path.join(ROOT, 'docs', 'example'), path.join(tmp, name, 'docs', 'example'), { recursive: true });
    }
    cpSync(path.join(ROOT, 'test', 'fixtures', 'lint', 'project'), path.join(tmp, 'lint-project'), { recursive: true });
    writeFileSync(workspace, JSON.stringify({ folders: [{ path: 'a' }, { path: 'b' }] }));
    const viewer = path.join(tmp, 'test viewer');
    cpSync(path.join(ROOT, 'test', 'fixtures', 'fake_surfer.py'), viewer);
    chmodSync(viewer, 0o700);
    if (mode === 'trusted') {
      if (process.env.KIRIMASIM_TEST_SCHEMATICS) {
        cpSync(process.env.KIRIMASIM_TEST_SCHEMATICS, path.join(tmp, 'a', 'schematics'), { recursive: true });
      }
      const simulation = JSON.parse(readFileSync(path.join(tmp, 'a', 'docs/example/runs/example/idle-result.json'), 'utf8'));
      simulation.args = ['--result=viewer/sim.json', '--wave=viewer/a 1.vcd'];
      simulation.files = { coverage: [], waveforms: ['viewer/a 1.vcd'] };
      const proof = { schema: 'kirimasim-formal/1', backend: 'informal', top: 'fsm', depth: 3, status: 'COVERED',
        assumptions: [], properties: [{ id: 'cp_10', kind: 'cover', status: 'COVERED', sample: 2, vcd: 'work/fsm.cp_10.vcd' }] };
      const data = path.join(tmp, 'a', 'viewer');
      mkdirSync(path.join(data, 'work'), { recursive: true });
      writeFileSync(path.join(data, 'sim.json'), JSON.stringify(simulation));
      writeFileSync(path.join(data, 'a 1.vcd'), 'simulation\n');
      writeFileSync(path.join(data, 'report.json'), JSON.stringify(proof));
      writeFileSync(path.join(data, 'work/fsm.cp_10.vcd'), 'formal\n');
      // Create both names before watching the regression, so only the save can trigger a change.
      const pair = path.join(tmp, 'a', 'saved');
      cpSync(path.join(tmp, 'a', 'docs/example/regression'), pair, { recursive: true });
      linkSync(path.join(pair, 'results.jsonl'), path.join(tmp, 'a', 'alternate.jsonl'));
      cpSync(path.join(pair, 'results.jsonl'), path.join(tmp, 'a', 'copy.jsonl'));
      const linked = path.join(tmp, 'a', 'linked-attempts');
      cpSync(pair, linked, { recursive: true });
      const first = path.join(linked, 'tests/wrap-23');
      const retry = path.join(linked, 'tests/wrap-23-wave');
      mkdirSync(first, { recursive: true });
      mkdirSync(retry);
      writeFileSync(path.join(retry, 'output.log'), 'rerun only');
      linkSync(path.join(retry, 'output.log'), path.join(first, 'output.log'));
      const coverage = JSON.parse(readFileSync(path.join(tmp, 'a', 'docs/example/runs/example/idle.json'), 'utf8'));
      coverage.directives[0].source = [0, 12, 0];
      for (const name of ['idle-no-column.json', 'copy-no-column.json']) {
        writeFileSync(path.join(tmp, 'a', name), JSON.stringify(coverage), { flag: 'wx' });
      }
      // Create the large designs before any workspace file watchers start.
      const sample = JSON.parse(readFileSync(path.join(tmp, 'a', 'docs/example/design.json'), 'utf8'));
      const make = (name: string, definition: string) => ({ ...sample.instances[0], path: name, definition, ports: [], parameters: [] });
      const leaves = (side: string) => Array.from({ length: 101 }, (_, n) => make(side + '.g[' + n + '].\\u.x ', 'leaf'));
      const left = leaves('top.left');
      const right = leaves('top.right');
      const instances = [make('top', 'top'), make('top.left', 'bank'), ...left, make('top.right', 'bank'), ...right];
      writeFileSync(path.join(tmp, 'a', 'many.json'), JSON.stringify({ ...sample, instances }), { flag: 'wx' });
      writeFileSync(path.join(tmp, 'a', 'subset.json'), JSON.stringify({ ...sample, instances: [...left, ...right] }), { flag: 'wx' });
      const leaf = sample.instances[2];
      const ports = Array.from({ length: 4096 }, (_, index) => ({ ...leaf.ports[0], index, name: 'pin' + index }));
      ports[2048] = { index: 2048, kind: 'null' };
      sample.instances = ['first', 'second'].map((name) => ({ ...leaf, path: name, ports }));
      writeFileSync(path.join(tmp, 'a', 'wide.json'), JSON.stringify(sample), { flag: 'wx' });

      // Prepare the initial T40 and T12/T37 inputs before the workspace opens.
      const design = JSON.parse(readFileSync(path.join(tmp, 'a', 'docs/example/design.json'), 'utf8'));
      const wide = 10n ** 4300n;
      const params = [
        { bin: '1101', dec: '-3' }, { bin: '1101', dec: '13' }, { bin: wide.toString(2), dec: wide.toString() },
      ].map((value, i) => ({ ...design.instances[2].parameters[0], name: 'P' + i, value }));
      design.instances[0].parameters = params;
      writeFileSync(path.join(tmp, 'a', 'params.json'), JSON.stringify(design), { flag: 'wx' });
      params[0].value.dec = '-2';
      writeFileSync(path.join(tmp, 'a', 'bad-param.json'), JSON.stringify(design), { flag: 'wx' });

      prepareRerun(path.join(tmp, 'a', 'rerun'));
      // Only the second root is a UVM project, so the command does not ask which one.
      cpSync(path.join(ROOT, 'test', 'fixtures', 'uvm_run'), path.join(tmp, 'b'), { recursive: true });
      cpSync(path.join(ROOT, 'test', 'fixtures', 'fake_regress.py'), path.join(tmp, 'b', 'scripts', 'fake_regress.py'));
      const runId = 'f'.repeat(32);
      const output = 'runs/' + runId;
      const incomplete = path.join(tmp, 'a', output);
      mkdirSync(incomplete, { recursive: true });
      const request = path.join(incomplete, 'request.json');
      writeFileSync(request, JSON.stringify({ runId, output, started: '2026-12-17T06:00:00+00:00',
        kind: 'simulation', top: 'demo', result: output + '/result.json', args: ['private-argument'],
        sources: { 'demo.sv': 'c'.repeat(64) }, executableSha256: 'b'.repeat(64) }), { flag: 'wx' });
      writeFileSync(path.join(incomplete, 'stdout.log'), 'partial output', { flag: 'wx' });
      linkSync(request, path.join(incomplete, 'stderr.log'));
    }
    for (const [name, text] of [
      ['wrap-23', 'synthetic log\ntoken=private-value\n[label](command:kirimasim.cancelRun)\n'],
      ['wrap-23-wave', 'rerun only\n'],
    ]) {
      const directory = path.join(tmp, 'a', 'docs/example/regression/tests', name);
      mkdirSync(directory, { recursive: true });
      writeFileSync(path.join(directory, 'output.log'), text);
    }
    const simulator = path.join(tmp, 'test simulator');
    cpSync(path.join(ROOT, 'test', 'fixtures', 'fake_kirimasim.py'), simulator);
    chmodSync(simulator, 0o700);
    const scanner = path.join(tmp, 'test scanner');
    cpSync(path.join(ROOT, 'test', 'fixtures', 'fake_scan.py'), scanner);
    chmodSync(scanner, 0o700);
    const regress = path.join(tmp, 'test regress');
    cpSync(path.join(ROOT, 'test', 'fixtures', 'fake_regress.py'), regress);
    chmodSync(regress, 0o700);
    const spice = path.join(tmp, 'test kirimaspice');
    cpSync(path.join(ROOT, 'test', 'fixtures', 'fake_kirimaspice.py'), spice);
    chmodSync(spice, 0o700);
    mkdirSync(path.join(tmp, 'a', 'spice', 'lib'), { recursive: true });
    writeFileSync(path.join(tmp, 'a', 'spice', 'top.sp'), 'Two buffers\n.include lib/buf.inc\nV1 in 0 5\nX1 in mid buf\nX2 mid out buf\nR1 out 0 1k\n.op\n.end\n');
    cpSync(path.join(ROOT, 'test', 'fixtures', 'waves'), path.join(tmp, 'a', 'spice', 'waves'), { recursive: true });
    writeFileSync(path.join(tmp, 'a', 'spice', 'lib', 'buf.inc'), '.subckt buf a b\nR1 a b 100\nC1 b 0 1p\n.ends\n');
    cpSync(path.join(ROOT, 'test', 'fixtures', 'unr'), path.join(tmp, 'a', 'test', 'fixtures', 'unr'), { recursive: true });
    for (const name of ['design.sv', 'control.sv', 'toggle.sv', 'schematic.sv']) {
      cpSync(path.join(ROOT, 'test', 'fixtures', name), path.join(tmp, 'a', 'test', 'fixtures', name));
    }
    const native = path.join(tmp, 'kirimasim-formal-native');
    const fork = path.join(tmp, 'kirimasim-formal');
    for (const tool of [native, fork, path.join(tmp, 'informal')]) {
      cpSync(path.join(ROOT, 'test', 'fixtures', 'fake_formal.py'), tool);
      chmodSync(tool, 0o700);
    }
    const user = path.join(tmp, 'user');
    mkdirSync(path.join(user, 'User'), { recursive: true });
    const settings = mode === 'trusted'
      ? { 'security.workspace.trust.enabled': false }
      : { 'security.workspace.trust.enabled': true, 'security.workspace.trust.startupPrompt': 'never', 'security.workspace.trust.emptyWindow': false };
    writeFileSync(path.join(user, 'User', 'settings.json'), JSON.stringify({
      ...settings, 'kirimasim.executablePath': simulator, 'kirimasim.unrPath': scanner,
      'kirimasim.formalNativePath': native, 'kirimasim.formalPath': fork, 'kirimasim.surferPath': viewer,
      'kirimasim.regressPath': REGRESS ?? regress, 'kirimasim.spicePath': spice,
      'window.restoreWindows': 'none', 'workbench.startupEditor': 'none', 'update.mode': 'none',
      'workbench.colorTheme': 'Default High Contrast', 'window.autoDetectHighContrast': false,
      'extensions.autoUpdate': false, 'telemetry.telemetryLevel': 'off',
    }));
    const report = path.join(tmp, 'report.txt');
    const reason = await launch([
      workspace,
      `--user-data-dir=${user}`,
      `--extensions-dir=${path.join(tmp, 'extensions')}`,
      `--extensionDevelopmentPath=${EXTENSION}`,
      `--extensionTestsPath=${path.join(EXTENSION, 'out', 'test', 'vscode', 'suite.js')}`,
      '--disable-extensions', '--new-window', '--skip-welcome', '--skip-release-notes', '--disable-telemetry', '--locale=en',
      ...(mode === 'trusted' ? ['--disable-workspace-trust'] : []),
    ], report, { KIRIMASIM_TEST_MODE: mode }, 600_000);
    const text = existsSync(report) ? readFileSync(report, 'utf8') : '(no report)';
    process.stdout.write(`--- ${mode} ---\n${text}\n`);
    if (reason) {
      console.error(`VS Code (${mode}) failed to exit cleanly: ${reason}`);
    }
    if (repeated || !text.includes(WATCHER_LOST)) {
      return !reason && text.includes('ALL PASSED') &&
        (mode !== 'trusted' || !process.env.KIRIMASIM_UVM_TEMPLATE || await openGenerated(tmp, user));
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`REPEATED: VS Code lost its file watcher, so the ${mode} suite runs once more.`);
  return runMode(mode, true);
}

const modes = (process.argv[2] ? [process.argv[2]] : ['trusted', 'untrusted']) as Array<'trusted' | 'untrusted'>;
(async () => {
  let ok = true;
  try {
    if (['spice-values', 'spice-retry', 'spice-no-retry'].includes(process.argv[2])) {
      ok = await runRealSpice(process.argv[2]);
    } else {
      for (const mode of modes) {
        ok = await runMode(mode) && ok;
      }
    }
  } finally {
    if (EXTENSION !== ROOT) {
      rmSync(path.dirname(EXTENSION), { recursive: true, force: true });
    }
  }
  process.exit(ok ? 0 : 1);
})();
