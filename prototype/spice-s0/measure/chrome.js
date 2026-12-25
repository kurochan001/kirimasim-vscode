// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Serves a page of the prototype to a Chrome without a window. The page asks for work with `ask` and is
// told news with `onNews`. In VS Code, messages between the extension and the panel take their place.
'use strict';
const { spawn } = require('node:child_process');
const { existsSync, mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const LIBRARY = { '/elk-api.js': 'elkjs/lib/elk-api.js', '/elk-worker.min.js': 'elkjs/lib/elk-worker.min.js' };

const HELP = `const ask = async (message) => (await fetch('/ask', { method: 'POST', body: JSON.stringify(message) })).json();
new EventSource('/news').onmessage = (e) => self.onNews?.(JSON.parse(e.data));`;

/** Other processes of Chrome can write to the profile for a moment after the first has ended. */
function remove(folder, tries) {
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch (error) {
    if (!tries) { throw error; }
    setTimeout(remove, 200, folder, tries - 1);
  }
}

/** Runs `main` of the page and calls `answer` for each question. Gives what `main` returns. */
function browse({ scripts, body, main, answer, size = [1600, 900], screenshot }) {
  return new Promise((resolve, reject) => {
    const page = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>S0</title><style>body{margin:0}</style></head><body>${body}
<script>${HELP}</script>${scripts.map((s) => `<script src="${s}"></script>`).join('')}
<script>(${main})().then((result) => ask({ end: result ?? null }), (error) => ask({ error: String(error?.stack ?? error) }));</script></body></html>`;
    const listeners = new Set();
    const tell = (news) => { for (const l of listeners) { l.write(`data: ${JSON.stringify(news)}\n\n`); } };
    let chrome;
    let done;
    const server = createServer(async (request, response) => {
      if (request.method === 'GET') {
        if (request.url === '/news') {
          response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
          response.write(':\n\n');
          listeners.add(response);
          request.on('close', () => listeners.delete(response));
          return;
        }
        const file = LIBRARY[request.url] ? require.resolve(LIBRARY[request.url]) : /^\/[\w.]+\.js$/.test(request.url) ? path.join(ROOT, 'web', request.url) : undefined;
        response.writeHead(file && existsSync(file) || request.url === '/' ? 200 : 404, { 'content-type': file ? 'text/javascript' : 'text/html' });
        response.end(file && existsSync(file) ? readFileSync(file) : request.url === '/' ? page : '');
        return;
      }
      const parts = [];
      for await (const part of request) { parts.push(part); }
      const message = JSON.parse(Buffer.concat(parts).toString());
      if ('end' in message || message.error) {
        done = message;
        response.end('null');
        if (!screenshot) { chrome.kill(); }
        return;
      }
      response.end(JSON.stringify(await answer(message, tell) ?? null));
    }).listen(0, '127.0.0.1', () => {
      const binary = [process.env.CHROME_BINARY, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((p) => p && existsSync(p));
      process.on('exit', () => chrome?.kill());
      const profile = mkdtempSync(path.join(tmpdir(), 'kirimasim-spice-s0-'));
      chrome = spawn(binary, ['--headless=new', '--no-first-run', '--disable-extensions', '--disable-sync', '--disable-background-networking',
        ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--window-size=${size.join()}`, ...(screenshot ? [`--screenshot=${screenshot}`, '--virtual-time-budget=8000'] : []),
        `--user-data-dir=${profile}`, `http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore' });
      chrome.on('exit', () => {
        server.close();
        server.closeAllConnections();
        remove(profile, 20);
        if (!done || done.error) { reject(new Error(done?.error ?? 'Chrome ended early')); } else { resolve(done.end); }
      });
    });
  });
}

module.exports = { browse };
