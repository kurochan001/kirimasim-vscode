// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// The schematic page: elkjs in a worker, and an SVG drawing with pan and zoom.
// Every name comes from the design. It is only ever set as text.
'use strict';
/* global acquireVsCodeApi, ELK, schematicGraph */
(() => {
  const vscode = acquireVsCodeApi();
  const NS = 'http://www.w3.org/2000/svg';
  const TIME_LIMIT = 60_000;
  const at = (id) => document.getElementById(id);
  const svg = at('drawing');
  let workerUrl;
  let elk;
  let stop; // ends the layout that is running
  let shown; // the last message of the extension
  let scene;
  let size = { width: 1, height: 1 };
  let moved = false; // by the user, since everything was shown
  const view = { x: 0, y: 0, k: 1 };

  // A webview starts a worker only from a blob: address, so the unmodified file of elkjs is fetched.
  async function start() {
    workerUrl ??= URL.createObjectURL(await (await fetch(document.body.dataset.worker)).blob());
    elk = new ELK({ workerFactory: () => new Worker(workerUrl) });
  }

  /** The placed graph, or the word for why there is none. */
  async function place(graph) {
    if (!elk) { await start(); }
    let timer;
    const ended = new Promise((resolve) => {
      stop = resolve;
      timer = setTimeout(() => resolve('timeout'), TIME_LIMIT);
    });
    try {
      const result = await Promise.race([elk.layout(schematicGraph.convert(graph)), ended]);
      if (typeof result === 'string') {
        elk.terminateWorker();
        elk = undefined;
      }
      return result;
    } finally {
      clearTimeout(timer);
      stop = undefined;
    }
  }

  function make(name, attributes, parent, text) {
    const element = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attributes)) { element.setAttribute(key, value); }
    if (text !== undefined) { element.textContent = text; }
    parent.appendChild(element);
    return element;
  }

  function apply(byUser = true) {
    moved = byUser;
    scene.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`;
  }

  function fit() {
    const box = svg.getBoundingClientRect();
    view.k = Math.min(1, (box.width - 24) / size.width, (box.height - 24) / size.height);
    view.x = Math.max(12, (box.width - size.width * view.k) / 2);
    view.y = Math.max(12, (box.height - size.height * view.k) / 2);
    apply(false);
  }

  function zoom(factor, x = svg.clientWidth / 2, y = svg.clientHeight / 2) {
    const k = Math.min(8, Math.max(0.02, view.k * factor));
    view.x = x - (x - view.x) * k / view.k;
    view.y = y - (y - view.y) * k / view.k;
    view.k = k;
    apply();
  }

  /** A click or Enter. Dragging the drawing over a node is neither. */
  function onPress(element, action) {
    element.addEventListener('click', (event) => {
      event.stopPropagation();
      if (!drag?.moved) { action(); }
    });
    element.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        action();
      }
    });
  }

  function draw(graph, placed, texts) {
    svg.replaceChildren();
    scene = make('g', { class: 'scene' }, svg);
    size = { width: placed.width || 1, height: placed.height || 1 };
    const wires = make('g', { class: 'wires' }, scene);
    const near = graph.nodes.map(() => []);
    placed.edges.forEach((edge, index) => {
      const { from, to, signal, select = '', width } = graph.edges[index];
      const wire = make('g', { class: Number(width) > 1 || !width ? 'wire bus' : 'wire' }, wires);
      make('title', {}, wire, signal + select + (width ? ` · ${width} ${texts.bits}` : ''));
      for (const section of edge.sections ?? []) {
        const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint]
          .map((p) => `${p.x},${p.y}`).join(' ');
        make('polyline', { points, class: 'touch' }, wire);
        make('polyline', { points }, wire);
      }
      for (const p of edge.junctionPoints ?? []) { make('circle', { cx: p.x, cy: p.y, r: 2 }, wire); }
      near[from].push(wire);
      if (to !== from) { near[to].push(wire); }
    });
    for (const box of placed.children) {
      const index = Number(box.id);
      const node = graph.nodes[index];
      const place = node.location ? `${node.location.file}:${node.location.line}` : texts.noPosition;
      const what = [node.kind, node.direction, node.definition].filter(Boolean).join(' ');
      const notes = [`${node.name} · ${what}`, ...(node.value ? [node.value] : []),
        ...(node.incomplete ? [texts.incomplete] : []), place];
      const g = make('g', { class: `node ${node.incomplete ? 'incomplete ' : ''}`, transform: `translate(${box.x},${box.y})`,
        tabindex: 0, role: 'button', 'aria-label': notes.join(', '), 'data-kind': node.kind }, scene);
      make('title', {}, g, notes.join('\n'));
      const top = -(box.labels?.[0].height ?? 0); // see graph.js
      make('rect', { class: 'body', y: top, width: box.width, height: box.height - top,
        rx: node.kind === 'port' || node.kind === 'interface' ? 11 : 2 }, g);
      const [first, second] = schematicGraph.lines(node);
      const middle = (box.width - (node.itemId ? 20 : 0)) / 2;
      make('text', { x: middle, y: top + 15 }, g, first);
      if (second) { make('text', { x: middle, y: top + 29, class: 'second' }, g, second); }
      for (const port of box.ports ?? []) {
        if (!port.pin) { continue; }
        if (port.pin === 'event') {
          make('path', { class: 'clock', d: `M${port.x - 4},${box.height}l4,-6l4,6` }, g);
          continue;
        }
        const west = port.x < box.width / 2;
        make('text', { class: west ? 'pin' : 'pin out', x: west ? 4 : box.width - 4, y: port.y + 3 }, g,
          schematicGraph.short(port.pin, schematicGraph.PIN_TEXT));
      }
      const light = (on) => [g, ...near[index]].forEach((element) => element.classList.toggle('lit', on));
      g.addEventListener('focus', () => light(true));
      g.addEventListener('blur', () => light(false));
      onPress(g, () => { g.focus(); vscode.postMessage({ type: 'source', node: index }); });
      if (node.itemId) {
        const open = () => vscode.postMessage({ type: 'open', node: index });
        g.addEventListener('dblclick', open);
        const button = make('g', { class: 'open', tabindex: 0, role: 'button', 'aria-label': `${texts.open}: ${node.name}`,
          transform: `translate(${box.width - 20},${top + 4})` }, g);
        make('title', {}, button, texts.open);
        make('rect', { width: 16, height: 16, rx: 2 }, button);
        make('path', { d: 'M5,11L11,5M6,5H11V10' }, button);
        onPress(button, open);
      }
    }
    fit();
  }

  /** Replace the drawing by a sentence, with a button when something can be done. */
  function notice(text, label, action) {
    at('notice').hidden = !text;
    at('text').textContent = text ?? '';
    const button = at('action');
    button.hidden = !label;
    button.textContent = label ?? '';
    button.onclick = action ?? null;
  }

  async function run(message, anyway) {
    const { graph, texts, request } = message;
    const current = () => shown === message;
    if (!graph.nodes.length) {
      notice(texts.empty);
      vscode.postMessage({ type: 'empty', request });
      return;
    }
    if (texts.large && !anyway) {
      notice(texts.large, texts.drawAnyway, () => run(message, true));
      vscode.postMessage({ type: 'asked', request });
      return;
    }
    notice(texts.placing, texts.cancel, () => stop?.('cancelled'));
    const begin = performance.now();
    let placed;
    try {
      placed = await place(graph);
    } catch (error) {
      if (current()) {
        notice();
        vscode.postMessage({ type: 'failed', request, reason: String(error?.message ?? error).slice(0, 300) });
      }
      return;
    }
    if (!current()) { return; }
    if (typeof placed === 'string') {
      notice(texts[placed], texts.drawAgain, () => run(message, true));
      vscode.postMessage({ type: placed, request });
      return;
    }
    notice();
    draw(graph, placed, texts);
    vscode.postMessage({ type: 'drawn', request, nodes: svg.querySelectorAll('.node').length,
      edges: svg.querySelectorAll('.wire').length, ms: Math.round(performance.now() - begin) });
  }

  function show(message) {
    stop?.('replaced');
    shown = message;
    svg.replaceChildren();
    scene = undefined;
    at('stale').hidden = true;
    const path = at('path');
    path.replaceChildren();
    message.path.forEach((label, index) => {
      const last = index === message.path.length - 1;
      const step = document.createElement(last ? 'span' : 'button');
      step.textContent = label;
      if (last) { step.setAttribute('aria-current', 'page'); } else {
        step.onclick = () => vscode.postMessage({ type: 'up', index });
      }
      path.append(step);
    });
    at('counts').textContent = message.texts.counts;
    at('counts').title = message.texts.omitted ?? '';
    void run(message, false);
  }

  let drag;
  svg.addEventListener('pointerdown', (event) => {
    if (event.button === 0) { drag = { x: event.clientX, y: event.clientY, moved: false }; }
  });
  addEventListener('pointermove', (event) => {
    if (!drag || !event.buttons || !scene) { return; }
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) { return; }
    drag = { x: event.clientX, y: event.clientY, moved: true };
    view.x += dx;
    view.y += dy;
    apply();
  });
  svg.addEventListener('wheel', (event) => {
    if (!scene) { return; }
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      zoom(Math.exp(-event.deltaY / 200), event.offsetX, event.offsetY);
    } else {
      view.x -= event.deltaX;
      view.y -= event.deltaY;
      apply();
    }
  }, { passive: false });
  addEventListener('keydown', (event) => {
    if (!scene || event.ctrlKey || event.metaKey || event.altKey) { return; }
    const step = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[event.key];
    if (step) {
      view.x += step[0];
      view.y += step[1];
      apply();
    } else if (event.key === '+' || event.key === '=') { zoom(1.25); } else if (event.key === '-') { zoom(0.8); } else if (event.key === '0') { fit(); } else { return; }
    event.preventDefault();
  });
  // Bring a node into view when Tab moves to it.
  svg.addEventListener('focusin', (event) => {
    if (!event.target.matches(':focus-visible')) { return; }
    const box = svg.getBoundingClientRect();
    const node = event.target.getBoundingClientRect();
    if (node.left < box.left || node.right > box.right) { view.x += box.left + box.width / 2 - node.left; }
    if (node.top < box.top || node.bottom > box.bottom) { view.y += box.top + box.height / 2 - node.top; }
    apply();
  });
  // Opening a source beside the drawing changes its width.
  new ResizeObserver(() => { if (scene && !moved) { fit(); } }).observe(svg);
  at('in').onclick = () => scene && zoom(1.25);
  at('out').onclick = () => scene && zoom(0.8);
  at('fit').onclick = () => scene && fit();

  addEventListener('message', ({ data }) => {
    if (data.type === 'show') { show(data); } else if (data.type === 'notice') { notice(data.text); } else if (data.type === 'stale') {
      at('stale').hidden = false;
      at('stale').textContent = data.text;
    }
  });
  vscode.postMessage({ type: 'ready' });
})();
