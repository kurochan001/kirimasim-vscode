// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception
'use strict';

const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const vscode = require('vscode');

/** Opens the schematic page and returns a function that asks it to do something. */
async function openPage(context) {
  const root = context.extensionUri;
  const panel = vscode.window.createWebviewPanel('kirimasimP14M0', 'P14 M0 schematic', vscode.ViewColumn.One, {
    enableScripts: true, retainContextWhenHidden: true,
    localResourceRoots: [vscode.Uri.joinPath(root, 'web'), vscode.Uri.joinPath(root, 'node_modules', 'elkjs', 'lib')],
  });
  const uri = (...parts) => panel.webview.asWebviewUri(vscode.Uri.joinPath(root, ...parts));
  const nonce = randomBytes(16).toString('hex');
  const waiting = new Map();
  const reply = (id) => new Promise((resolve) => waiting.set(id, resolve));
  panel.webview.onDidReceiveMessage((m) => { waiting.get(m.id)?.(m); waiting.delete(m.id); });
  const ready = reply('ready');
  panel.webview.html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>P14 M0 schematic</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; worker-src blob:; connect-src ${panel.webview.cspSource}; style-src ${panel.webview.cspSource};">
<link rel="stylesheet" href="${uri('web', 'page.css')}"></head>
<body data-worker="${uri('node_modules', 'elkjs', 'lib', 'elk-worker.min.js')}">
<svg id="schematic" role="img" aria-label="Schematic"></svg>
<script nonce="${nonce}" src="${uri('node_modules', 'elkjs', 'lib', 'elk-api.js')}"></script>
<script nonce="${nonce}" src="${uri('web', 'elkgraph.js')}"></script>
<script nonce="${nonce}" src="${uri('web', 'page.js')}"></script>
</body></html>`;
  const first = await ready;
  if (first.error) { throw new Error(first.error); }
  let count = 0;
  return { panel, ask: (type, more) => {
    const id = ++count;
    const done = reply(id);
    void panel.webview.postMessage({ id, type, ...more });
    return done;
  } };
}

function activate(context) {
  context.subscriptions.push(vscode.commands.registerCommand('kirimasimP14M0.open', async () => {
    const [file] = await vscode.window.showOpenDialog({ filters: { 'Exported graphs': ['json'] } }) ?? [];
    if (!file) { return; }
    const { graphs } = JSON.parse(readFileSync(file.fsPath, 'utf8'));
    const items = Object.entries(graphs).flatMap(([level, list]) => list.map((graph) => ({
      label: graph.definition, description: `${level}, ${graph.nodes.length} nodes`, graph })));
    const item = await vscode.window.showQuickPick(items);
    if (item) { await (await openPage(context)).ask('draw', { graph: item.graph, placement: 'bk' }); }
  }));
  return { openPage: () => openPage(context) };
}

module.exports = { activate };
