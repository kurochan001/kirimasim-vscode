// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// The schematic page: elkjs in a worker, an SVG drawing with pan and zoom, and the measurements of both.
'use strict';
/* global acquireVsCodeApi, ELK, elkGraph */
(() => {
  const vscode = acquireVsCodeApi();
  const LIMIT = 60_000; // a layout that takes longer is stopped and reported
  const svg = document.getElementById('schematic');
  const NS = 'http://www.w3.org/2000/svg';
  let workerUrl;
  let elk;

  // A webview starts a worker only from a blob: or data: address, so the file of elkjs is fetched, unmodified.
  async function start() {
    workerUrl ??= URL.createObjectURL(await (await fetch(document.body.dataset.worker)).blob());
    elk = new ELK({ workerFactory: () => new Worker(workerUrl) });
    await elk.layout({ id: 'root', children: [{ id: 'a', width: 1, height: 1 }] });
  }

  async function layout(graph, placement) {
    const input = elkGraph.convert(graph, placement);
    let timer;
    const begin = performance.now();
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), LIMIT); });
    try {
      const result = await Promise.race([elk.layout(input), late]);
      return { ms: performance.now() - begin, result };
    } catch (e) {
      if (e.message === 'timeout') { elk.terminateWorker(); await start(); }
      return { error: String(e.message || e) };
    } finally {
      clearTimeout(timer);
    }
  }

  function make(name, attributes, parent, text) {
    const element = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attributes)) { element.setAttribute(k, v); }
    if (text !== undefined) { element.textContent = text; }
    parent.appendChild(element);
    return element;
  }

  let scene;
  const view = { x: 0, y: 0, k: 1 };
  const apply = () => { scene.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`; };

  function draw(graph, placed) {
    svg.replaceChildren();
    scene = make('g', { class: 'scene' }, svg);
    const wires = make('g', { class: 'wires' }, scene);
    for (const e of placed.edges) {
      for (const s of e.sections ?? []) {
        const points = [s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map((p) => `${p.x},${p.y}`).join(' ');
        make('polyline', { points }, wires);
      }
      for (const j of e.junctionPoints ?? []) { make('circle', { cx: j.x, cy: j.y, r: 2 }, wires); }
    }
    const byId = new Map(graph.nodes.map((n) => [String(n.id), n]));
    for (const c of placed.children) {
      const n = byId.get(c.id);
      const g = make('g', { class: 'node ' + n.kind, transform: `translate(${c.x},${c.y})` }, scene);
      make('rect', { width: c.width, height: c.height, rx: n.kind === 'port' ? 10 : 2 }, g);
      const label = make('text', { x: c.width / 2, y: 15 }, g, n.label);
      if (n.loc) { make('title', {}, label, `${n.loc.file}:${n.loc.line}`); }
      if (n.kind === 'instance') { make('text', { x: c.width / 2, y: 31, class: 'definition' }, g, n.definition); }
      for (const p of c.ports) {
        const name = p.id.slice(p.id.indexOf('/') + 3, p.id.indexOf('|'));
        if (name && n.kind !== 'op') {
          const west = p.x < c.width / 2;
          make('text', { x: west ? p.x + 3 : p.x - 3, y: p.y + 3, class: west ? 'pin' : 'pin out' }, g, name);
        }
      }
    }
    const box = svg.getBoundingClientRect();
    view.k = Math.min(1, box.width / placed.width, box.height / placed.height);
    view.x = view.y = 0;
    apply();
    return svg.querySelectorAll('*').length;
  }

  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const k = Math.min(8, Math.max(0.02, view.k * Math.exp(-e.deltaY / 200)));
      view.x = e.offsetX - (e.offsetX - view.x) * k / view.k;
      view.y = e.offsetY - (e.offsetY - view.y) * k / view.k;
      view.k = k;
    } else { view.x -= e.deltaX; view.y -= e.deltaY; }
    apply();
  }, { passive: false });

  /** Moves along a fixed path for some seconds and returns the time between frames. */
  function move(seconds, placed) {
    const box = svg.getBoundingClientRect();
    const fit = Math.min(box.width / placed.width, box.height / placed.height);
    return new Promise((resolve) => {
      const frames = [];
      let first; let last;
      const step = (now) => {
        first ??= now;
        if (last !== undefined) { frames.push(now - last); }
        last = now;
        const t = (now - first) / 1000;
        if (t >= seconds) { resolve(frames); return; }
        // Zoom between the whole drawing and three times its size, twice, while circling over it.
        view.k = fit * (2 - Math.cos(t / seconds * 4 * Math.PI));
        const w = placed.width * view.k - box.width;
        const h = placed.height * view.k - box.height;
        view.x = -w * (0.5 + 0.5 * Math.sin(t / seconds * 6 * Math.PI));
        view.y = -h * (0.5 + 0.5 * Math.cos(t / seconds * 6 * Math.PI));
        apply();
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  const actions = {
    async layout({ graph, placement, runs }) {
      const out = [];
      while (!elkGraph.enough(out, runs)) {
        const r = await layout(graph, placement);
        if (r.error) { return { error: r.error, ms: out }; }
        out.push(r.ms);
      }
      return { ms: out };
    },
    async draw({ graph, placement, keep }) {
      const r = await layout(graph, placement);
      if (r.error) { return r; }
      const begin = performance.now();
      const elements = draw(graph, r.result);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return { ms: r.ms, drawMs: performance.now() - begin, elements, width: r.result.width, height: r.result.height,
        svg: keep ? svg.outerHTML : undefined };
    },
    async pan({ graph, placement, seconds }) {
      const r = await layout(graph, placement);
      if (r.error) { return r; }
      const elements = draw(graph, r.result);
      const visible = document.visibilityState;
      const frames = await move(seconds, r.result);
      return { frames, elements, visible, window: [innerWidth, innerHeight, devicePixelRatio] };
    },
  };
  addEventListener('message', async ({ data }) => {
    let reply;
    try { reply = await actions[data.type](data); } catch (e) { reply = { error: String(e.stack || e) }; }
    vscode.postMessage({ id: data.id, ...reply });
  });
  start().then(() => vscode.postMessage({ id: 'ready' }),
    (e) => vscode.postMessage({ id: 'ready', error: String(e.stack || e) }));
})();
