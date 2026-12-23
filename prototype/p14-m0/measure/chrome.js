// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// The layout times of the page in a Chrome without a window, which disturbs nobody at the machine:
//     node measure/chrome.js <layout-jobs.json> <result.jsonl> [runs] [every n-th job] [the first job]
// It loads the files that the webview loads. Only the messages take another way than in VS Code.
'use strict';
const { spawn } = require('node:child_process');
const { existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeSync } = require('node:fs');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const FILES = { '/elk-api.js': 'node_modules/elkjs/lib/elk-api.js', '/elk-worker.min.js': 'node_modules/elkjs/lib/elk-worker.min.js',
  '/elkgraph.js': 'web/elkgraph.js', '/page.js': 'web/page.js' };
const [, , input, output, runs = '10', step = '1', first = '0'] = process.argv;
const jobs = JSON.parse(readFileSync(input, 'utf8')).filter((_, k) => k % Number(step) === Number(first));
const PLACEMENTS = ['bk', 'ns'];
const small = jobs.filter((j) => j.graph.nodes.length < 300);
const queue = [...small.filter((_, k) => k % Math.ceil(small.length / 60) === 0).map((j) => [j, 'bk', 3, false]),
  ...jobs.flatMap((j) => PLACEMENTS.map((p) => [j, p, Number(runs), true]))];
const out = openSync(output, 'w');

// Stands in for VS Code: takes the answers of page.js and asks for the next layout.
function drive() {
  let answer;
  self.acquireVsCodeApi = () => ({ postMessage: (m) => answer(m) });
  const wait = () => new Promise((resolve) => { answer = resolve; });
  const ready = wait();
  addEventListener('load', async () => {
    let last = await ready;
    for (let id = 0; ; id++) {
      const next = await (await fetch('/next', { method: 'POST', body: JSON.stringify(last) })).json();
      if (!next) { return; }
      const done = wait();
      postMessage({ id, type: 'layout', ...next });
      last = await done;
    }
  });
}

const page = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>P14 M0</title></head>
<body data-worker="/elk-worker.min.js"><svg id="schematic"></svg><script>(${drive})()</script>
<script src="/elk-api.js"></script><script src="/elkgraph.js"></script><script src="/page.js"></script></body></html>`;

let asked = -1;
let chrome;
const server = createServer(async (request, response) => {
  if (request.method === 'GET') {
    const file = FILES[request.url];
    response.writeHead(file || request.url === '/' ? 200 : 404, { 'content-type': file ? 'text/javascript' : 'text/html' });
    response.end(file ? readFileSync(path.join(ROOT, file)) : request.url === '/' ? page : '');
    return;
  }
  let body = '';
  for await (const part of request) { body += part; }
  const { ms, error } = JSON.parse(body);
  if (asked < 0 && error) { throw new Error(error); }
  if (asked >= 0 && queue[asked][3]) {
    const [{ graph, ...job }, placement] = queue[asked];
    writeSync(out, JSON.stringify({ ...job, placement, nodes: graph.nodes.length, edges: graph.edges.length, ms, error }) + '\n');
  }
  const next = queue[++asked];
  response.end(JSON.stringify(next ? { graph: next[0].graph, placement: next[1], runs: next[2] } : null));
  if (!next) { writeSync(out, '{"done":true}\n'); chrome.kill(); }
}).listen(0, '127.0.0.1', () => {
  const binary = [process.env.CHROME_BINARY, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome']
    .find((p) => p && existsSync(p));
  const profile = mkdtempSync(path.join(tmpdir(), 'kirimasim-p14-m0-'));
  chrome = spawn(binary, ['--headless=new', '--no-first-run', '--disable-extensions', '--disable-sync', '--disable-background-networking',
    `--user-data-dir=${profile}`, `http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore' });
  chrome.on('exit', () => {
    server.close();
    server.closeAllConnections();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    const complete = asked === queue.length;
    console.log(complete ? 'complete' : 'incomplete');
    process.exitCode = complete ? 0 : 1;
  });
});
