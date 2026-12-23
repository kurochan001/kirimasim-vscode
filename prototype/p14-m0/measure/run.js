// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// node measure/run.js layout|draw|svg <directory of prepare.py> <result.jsonl> [part/parts]
'use strict';
const { spawnSync } = require('node:child_process');
const { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

const [, , mode, input, output, share = '0/1'] = process.argv;
const [part, parts] = share.split('/').map(Number);
const binary = [process.env.VSCODE_BINARY, '/Applications/Visual Studio Code.app/Contents/MacOS/Code',
  '/Applications/Visual Studio Code.app/Contents/MacOS/Electron', '/usr/share/code/code'].find((p) => p && existsSync(p));
const tmp = mkdtempSync(path.join(tmpdir(), 'kirimasim-p14-m0-'));
try {
  mkdirSync(path.join(tmp, 'user', 'User'), { recursive: true });
  writeFileSync(path.join(tmp, 'user', 'User', 'settings.json'), JSON.stringify({
    'security.workspace.trust.enabled': false, 'workbench.startupEditor': 'none', 'update.mode': 'none',
    'telemetry.telemetryLevel': 'off', 'extensions.autoUpdate': false, 'window.restoreWindows': 'none' }));
  const root = path.resolve(__dirname, '..');
  const { status, signal, error } = spawnSync(binary, [
    '--new-window', '--disable-extensions', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes',
    '--disable-telemetry', '--locale=en', `--user-data-dir=${path.join(tmp, 'user')}`,
    `--extensions-dir=${path.join(tmp, 'extensions')}`, `--extensionDevelopmentPath=${root}`,
    `--extensionTestsPath=${path.join(__dirname, 'suite.js')}`,
  ], { stdio: ['ignore', 'ignore', 'inherit'], timeout: 1_800_000, killSignal: 'SIGKILL', env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined,
    KIRIMASIM_P14_MEASURE: JSON.stringify({ mode, input: path.resolve(input), output: path.resolve(output),
      runs: mode === 'layout' ? 10 : 3, part, parts, seconds: 10 }) } });
  const complete = existsSync(output) && readFileSync(output, 'utf8').trimEnd().endsWith('{"done":true}');
  console.log(complete ? 'complete' : `incomplete: ${error?.message ?? signal ?? `exit ${status}`}`);
  process.exitCode = complete ? 0 : 1;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
