// package.json against the source. VS Code ignores a wrong scope or a loose menu condition without an error.

import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { boundedInteger, boundedNumber } from '../src/settings';

const ROOT = path.resolve(__dirname, '..', '..');
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const contributes = manifest.contributes;
const source = readdirSync(path.join(ROOT, 'src')).map((name) => readFileSync(path.join(ROOT, 'src', name), 'utf8')).join('\n');
const settings: Record<string, { scope?: string }> = contributes.configuration.properties;

test('every command in the manifest has a handler, and every handler but Load more is in the manifest', () => {
  const declared = contributes.commands.map((c: { command: string }) => c.command).sort();
  const registered = [...source.matchAll(/\bregister\('(kirimasim\.\w+)'/g)].map((m) => m[1]);
  assert.deepEqual(registered.filter((id) => id !== 'kirimasim.loadMore').sort(), declared);
});

test('ENV-02: settings read for a folder can be set for that folder', () => {
  // The default scope, window, is ignored in the settings of a folder in a multi-root workspace.
  for (const name of ['runTimeoutSeconds', 'requestTimeoutSeconds', 'maxFileMegabytes']) {
    assert.equal(settings[`kirimasim.${name}`].scope, 'resource', name);
  }
  assert.equal(settings['kirimasim.pythonPath'].scope, 'machine-overridable');
});

test('ENV-03: a workspace cannot choose an executable, and Restricted Mode ignores each path', () => {
  const paths = Object.keys(settings).filter((name) => name.endsWith('Path') || name.endsWith('.path')).sort();
  assert.deepEqual([...manifest.capabilities.untrustedWorkspaces.restrictedConfigurations].sort(), paths);
  for (const name of paths.filter((p) => p !== 'kirimasim.pythonPath')) {
    assert.equal(settings[name].scope, 'machine', name);
  }
});

test('item actions appear only in the views of this extension', () => {
  // view/item/context applies to the trees of every extension. Each alternative must name our view.
  for (const { command, when } of contributes.menus['view/item/context'] as Array<{ command: string; when: string }>) {
    for (const alternative of when.split('||')) {
      assert.match(alternative, /\bview (?:== kirimasim\.|=~ \/\^kirimasim\\\.)/, `${command}: ${when}`);
    }
  }
  const views = contributes.views.kirimasim.map((v: { id: string }) => v.id);
  const entries = (contributes.menus['view/item/context'] as Array<{ command: string; when: string }>)
    .filter((m) => m.command === 'kirimasim.goToSource').map((m) => m.when);
  const when = entries.find((entry) => entry.includes('view =~ /'))!;
  const pattern = new RegExp(/view =~ \/(.+?)\/ /.exec(when)![1]);
  assert.deepEqual(views.filter((id: string) => pattern.test(id)), ['kirimasim.formal', 'kirimasim.coverage', 'kirimasim.design']);
  // An attempt offers the jump only when its first error names a file and a line in a known form.
  const attempt = new RegExp(/viewItem =~ \/(.+)\/$/.exec(entries.find((entry) => entry.includes('kirimasim.regression'))!)![1]);
  assert.deepEqual(['item.regression', 'item.regressionLog', 'item.regressionLog.waveform', 'item.regression.source',
    'item.regressionLog.source', 'item.regressionLog.source.waveform'].map((value) => attempt.test(value)), [false, false, false, true, true, true]);
});

test('IO-06 only a failed attempt offers the rerun, in every form of its row', () => {
  const entry = contributes.menus['view/item/context'].find((m: { command: string }) => m.command === 'kirimasim.rerunAttempt');
  assert.match(entry.when, /^isWorkspaceTrusted && view == kirimasim\.regression && /);
  const offered = new RegExp(/viewItem =~ \/(.+)\/$/.exec(entry.when)![1]);
  const waveform = contributes.menus['view/item/context'].find((m: { command: string }) => m.command === 'kirimasim.openWaveform').when;
  const viewable = new RegExp(/kirimasim\.regression && viewItem =~ \/(.+?)\/\)/.exec(waveform)![1]);
  for (const value of ['item.regression.repeatable', 'item.regressionLog.repeatable', 'item.regressionLog.source.repeatable']) {
    assert.ok(offered.test(value) && offered.test(value + '.waveform'), value);
  }
  assert.ok(viewable.test('item.regressionLog.source.repeatable.waveform'));
  for (const value of ['item.regression', 'item.regressionLog.source.waveform', 'item.triage', 'run.open']) {
    assert.ok(!offered.test(value), value);
  }
});

test('RUN-01 a regression starts from its view or the palette, with a time limit of its own', () => {
  const id = 'kirimasim.runRegression';
  assert.match(contributes.commands.find((c: { command: string }) => c.command === id).enablement, /isWorkspaceTrusted/);
  assert.match(contributes.menus['view/title'].find((m: { command: string }) => m.command === id).when, /^view == kirimasim\.regression && isWorkspaceTrusted/);
  const limit = contributes.configuration.properties['kirimasim.regressionTimeoutSeconds'];
  assert.deepEqual([limit.scope, limit.default, limit.minimum, limit.maximum], ['resource', 14400, 1, 86400]);
});

test('U8 the regression of a UVM project starts from the view Project or the palette', () => {
  const id = 'kirimasim.runUvmRegression';
  assert.match(contributes.commands.find((c: { command: string }) => c.command === id).enablement, /isWorkspaceTrusted/);
  assert.match(contributes.menus['view/title'].find((m: { command: string }) => m.command === id).when, /^view == kirimasim\.project && isWorkspaceTrusted/);
  assert.ok(!contributes.menus.commandPalette.some((m: { command: string }) => m.command === id));
});

test('Runs uses the same trusted simulation command for its play button and the palette', () => {
  const id = 'kirimasim.runSimulation';
  const command = contributes.commands.find((c: { command: string }) => c.command === id);
  assert.equal(command.icon, '$(play)');
  assert.equal(command.enablement, 'isWorkspaceTrusted');
  const buttons = contributes.menus['view/title'].filter((c: { command: string }) => c.command === id);
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].when, 'view == kirimasim.runs && isWorkspaceTrusted && workspaceFolderCount > 0');
  assert.match(buttons[0].group, /^navigation@/);
});

test('UVM U2 Project buttons and palette commands require trust and a workspace', () => {
  assert.ok(contributes.views.kirimasim.some((v: { id: string }) => v.id === 'kirimasim.project'));
  const when = 'isWorkspaceTrusted && workspaceFolderCount > 0';
  const welcome = contributes.viewsWelcome.find((v: { view: string; when: string }) =>
    v.view === 'kirimasim.project' && v.when === when);
  assert.equal(welcome.contents, '%welcome.project%');
  assert.equal(settings['kirimasim.uvmTemplate.path'].scope, 'machine');
  for (const command of ['kirimasim.newUvmProject', 'kirimasim.openUvmProject']) {
    const find = (entry: { command: string }) => entry.command === command;
    assert.equal(contributes.commands.find(find).enablement, when);
    assert.equal(contributes.menus['view/title'].find(find).when, 'view == kirimasim.project && ' + when);
    assert.ok(!contributes.menus.commandPalette.some(find));
    for (const lang of ['', '.ja']) {
      const labels = JSON.parse(readFileSync(path.join(ROOT, 'package.nls' + lang + '.json'), 'utf8'));
      assert.ok(labels['welcome.project'].includes('(command:' + command + ')'));
    }
  }
});

test('Surfer actions require local trust and target only waveform files or evidence', () => {
  const id = 'kirimasim.openWaveform';
  const command = contributes.commands.find((c: { command: string }) => c.command === id);
  const action = (menu: string) => contributes.menus[menu].find((c: { command: string }) => c.command === id);
  const tree = action('view/item/context').when;
  const explorer = action('explorer/context').when;
  for (const when of [command.enablement, tree, explorer]) {
    assert.match(when, /^isWorkspaceTrusted && !remoteName && !isWindows/);
  }
  assert.match(tree, /view == kirimasim\.runs && viewItem == run\.waveform/);
  const evidence = /view =~ \/(.+?)\/ && viewItem == item\.waveform/.exec(tree);
  assert.ok(evidence);
  const views = Object.values<{ id: string }[]>(contributes.views).flat().map((v) => v.id);
  assert.deepEqual(views.filter((v) => new RegExp(evidence[1]).test(v)), ['kirimasim.formal', 'kirimasim.coverage']);
  assert.match(explorer, /resourceScheme == file/);
  assert.ok(explorer.includes('(vcd|fst|ghw)'));
});

test('a number outside its declared range never reaches the reader', () => {
  assert.equal(boundedInteger(1.9, 64, 1, 4096), 1);
  assert.equal(boundedInteger(0, 64, 1, 4096), 1);
  assert.equal(boundedInteger(1e9, 64, 1, 4096), 4096);
  for (const value of [undefined, null, '128', NaN, Infinity, {}]) {
    assert.equal(boundedInteger(value, 64, 1, 4096), 64);
  }
  assert.equal(boundedNumber(1.5, 30, 1, 600), 1.5);
});
