// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Runs circuits with live waveforms in Chrome, pauses them a hundred times at random moments and writes
// the delays:
//     node measure/live.js <libkirimaspice_c> <result.jsonl> [pauses] [case]
'use strict';
const { spawn } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { browse } = require('./chrome.js');

const NETLISTS = path.resolve(__dirname, '../netlists');
const file = (name, tran) => readFileSync(path.join(NETLISTS, name), 'utf8').replace(/^\.tran .*$/m, `.tran ${tran}`);

/** A sheet of resistors with a capacitor at every node, driven at a corner: a linear circuit with long steps. */
function mesh(n, tran) {
  const out = [`* ${n} by ${n} nodes`, 'V1 n0_0 0 PULSE(0 1 0 1n 1n 50n 100n)'];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (c + 1 < n) { out.push(`RH${r}_${c} n${r}_${c} n${r}_${c + 1} 100`); }
      if (r + 1 < n) { out.push(`RV${r}_${c} n${r}_${c} n${r + 1}_${c} 100`); }
      out.push(`C${r}_${c} n${r}_${c} 0 0.1p`);
    }
  }
  return [...out, `.tran ${tran}`, '.end', ''].join('\n');
}

// The end lies far behind what a measurement reaches.
const CASES = {
  rlc: { netlist: () => file('live_rlc.sp', '10n 1'), signals: ['v(in)', 'v(out)', 'i(v1)'] },
  ring_9: { netlist: () => file('ring_9.sp', '20p 1m'), signals: ['v(n0)', 'v(n1)', 'v(n2)'] },
  ring_99: { netlist: () => file('ring_99.sp', '20p 1m'), signals: ['v(n0)', 'v(n1)', 'v(n2)'] },
  sram_8x8: { netlist: () => file('sram_8x8.sp', '10p 1m'), signals: ['v(bl0)', 'v(wl0)', 'v(q0_0)'] },
  mesh_100: { netlist: () => mesh(100, '1n 1'), signals: ['v(n0_1)', 'v(n10_10)', 'v(n30_30)'] },
  mesh_200: { netlist: () => mesh(200, '1n 1'), signals: ['v(n0_1)', 'v(n10_10)', 'v(n30_30)'] },
};

async function main() {
  const canvas = document.querySelector('canvas');
  const wall = () => performance.timeOrigin + performance.now();
  const painted = () => new Promise((go) => requestAnimationFrame(() => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => go(wall()); port2.postMessage(0); }));
  const sleep = (ms) => new Promise((go) => setTimeout(go, ms));
  const { signals, pauses } = await ask({ start: true });
  let state = { event: 'none' };
  let waiting = [];
  const until = (...events) => events.includes(state.event) ? Promise.resolve(state) : new Promise((go) => waiting.push([events, go]));
  const news = [];
  self.onNews = (message) => {
    message.seen = wall();
    state = message;
    if (message.event === 'progress') { news.push([message.points, message.accepted * 1000]); }
    waiting = waiting.filter(([events, go]) => !events.includes(message.event) || go(message));
  };
  const frames = [];
  let live = true;
  let drawn = 0;
  const show = (async () => {
    while (live) {
      if ((state.points ?? 0) <= drawn) { await sleep(1); continue; }
      const asked = wall();
      const answer = await ask({ method: 'read', params: { signals, begin: 0, columns: spiceWaves.columns(canvas) } });
      const got = wall();
      spiceWaves.draw(canvas, answer, signals);
      const done = wall();
      drawn = answer.points;
      frames.push({ points: answer.points, screen: await painted(), read: got - asked, inside: answer.growMs + answer.readMs, draw: done - got });
    }
  })();
  // A fixed series of numbers, so that every run pauses after the same times.
  let seed = 7;
  const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  const stops = [];
  await ask({ method: 'run' });
  await until('progress');
  await sleep(3000);
  for (let i = 0; i < pauses; i++) {
    const at = wall();
    await ask({ method: 'pause', params: { asked: at } });
    const paused = await until('paused', 'finished');
    stops.push({ ms: paused.seen - at, points: paused.points, time: paused.time });
    state = { ...state, event: 'waiting' };
    await sleep(20);
    await ask({ method: 'run' });
    await until('progress');
    await sleep(20 + 180 * random());
  }
  await ask({ method: 'pause', params: {} });
  const last = await until('paused', 'finished');
  live = false;
  await show;
  // What it costs to look at another part of the finished waveform
  const views = [];
  for (let i = 0; i < 20; i++) {
    const width = last.time / 10 ** (1 + 2 * random());
    const begin = random() * (last.time - width);
    const at = wall();
    const answer = await ask({ method: 'read', params: { signals, begin, end: begin + width, columns: spiceWaves.columns(canvas) } });
    spiceWaves.draw(canvas, answer, signals);
    views.push({ ms: await painted() - at, inside: answer.growMs + answer.readMs });
  }
  return { news, frames, stops, views, last };
}

function start(library, name) {
  const folder = mkdtempSync(path.join(tmpdir(), 'spice-live-'));
  const source = path.join(folder, `${name}.sp`);
  writeFileSync(source, CASES[name].netlist());
  const service = spawn(process.env.PYTHON ?? 'python3', [path.resolve(__dirname, '../live/service.py'), library, source, path.join(folder, 'out.raw')], { stdio: ['pipe', 'pipe', 'inherit'] });
  const asked = new Map();
  let next = 0;
  service.on('exit', (code) => { if (code || asked.size) { throw new Error(`The service ended with ${code}`); } });
  let tell = () => {};
  let ready;
  const started = new Promise((go) => { ready = go; });
  createInterface(service.stdout).on('line', (line) => {
    const message = JSON.parse(line);
    if (message.id) { asked.get(message.id)(message.result); asked.delete(message.id); return; }
    if (message.event === 'paused') { ready(); }
    tell(message);
  });
  const send = async (message, speak) => {
    tell = speak;
    if (message.method !== 'read') { service.stdin.write(JSON.stringify(message) + '\n'); return null; }
    const id = ++next;
    const reply = new Promise((go) => asked.set(id, go));
    service.stdin.write(JSON.stringify({ id, ...message }) + '\n');
    return reply;
  };
  const end = async () => {
    service.stdin.end();
    await new Promise((go) => service.exitCode === null ? service.once('exit', go) : go());
    rmSync(folder, { recursive: true, force: true });
  };
  return { started, send, end };
}

/** Points a second without anything that looks at them */
async function alone(library, name) {
  const { started, send, end } = start(library, name);
  await started;
  const at = performance.now();
  const paused = new Promise((go) => {
    const hear = (message) => { if (message.event === 'paused') { go(message); } };
    send({ method: 'run' }, hear);
    setTimeout(send, 5000, { method: 'pause' }, hear);
  });
  const { points } = await paused;
  const seconds = (performance.now() - at) / 1000;
  await end();
  return points / seconds;
}

function run(library, name, pauses) {
  const { started, send, end } = start(library, name);
  const answer = async (message, speak) => {
    if (message.start) { await started; return { signals: CASES[name].signals, pauses }; }
    return send(message, speak);
  };
  return browse({ scripts: ['/waves.js'], body: '<canvas width="1400" height="700"></canvas>', main, answer }).finally(end);
}

(async () => {
  const [, , library, output, pauses = '100', only] = process.argv;
  const rows = [];
  for (const name of only ? [only] : Object.keys(CASES)) { rows.push({ case: name, alone: await alone(path.resolve(library), name), ...await run(path.resolve(library), name, Number(pauses)) }); }
  writeFileSync(output, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
})();
