// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// The page of a SPICE schematic: elkjs in a worker, an SVG drawing with the symbols of the elements, and
// the table of connections. A drawing whose connections differ from the netlist is never shown (SPICE-02).
// Every name comes from the netlist. It is only ever set as text.
'use strict';
/* global acquireVsCodeApi, ELK, schematicCanvas, schematicLayouts, spiceArrange, spiceCheck, spiceLayout, spiceSheet */
(() => {
  const vscode = acquireVsCodeApi();
  const NS = 'http://www.w3.org/2000/svg';
  const TIME_LIMIT = 60_000;
  const { GROUND } = spiceSheet;
  const at = (id) => document.getElementById(id);
  const svg = at('drawing');
  const canvas = schematicCanvas(svg);
  let workerUrl;
  let shown; // the last sheet of the extension
  let drawn = false; // whether its drawing is on the page
  let ending; // stops the present layout with a word
  let agreed = false; // to draw a large circuit
  let keyed = false; // whether the keyboard was used last, and not the pointer
  let next; // the element that takes the focus after the drawing, and whether its button does
  let selected; // by the user, here or in the netlist
  let lit = []; // the parts of the drawing and the table that show the selection
  let parts = { elements: [], nets: new Map(), pins: new Map() }; // of the drawing, by what they stand for
  let rows = new Map(); // of the table, by net
  let cells = new Map(); // of the table, by terminal
  let found = { spots: [], at: 0 }; // by the search

  // A webview starts a worker only from a blob: address, so the unmodified file of elkjs is fetched.
  async function load() {
    workerUrl ??= URL.createObjectURL(await (await fetch(document.body.dataset.worker)).blob());
  }
  const layouts = schematicLayouts(() => new ELK({ workerFactory: () => new Worker(workerUrl) }), TIME_LIMIT);

  const post = (type, more) => vscode.postMessage({ type, request: shown?.request, ...more });
  const fill = (text, ...values) => text.replace(/\{(\d)\}/g, (_, i) => values[i]);

  function make(name, attributes, parent, text) {
    const element = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attributes)) { if (value !== undefined) { element.setAttribute(key, value); } }
    if (text !== undefined) { element.textContent = text; }
    parent.appendChild(element);
    return element;
  }

  function tag(name, parent, text, attributes = {}) {
    const element = document.createElement(name);
    for (const [key, value] of Object.entries(attributes)) { element.setAttribute(key, value); }
    if (text !== undefined) { element.textContent = text; }
    parent.append(element);
    return element;
  }

  // What the names mean

  const pinName = (element, terminal) => `${shown.sheet.elements[element].name}:${shown.sheet.elements[element].terminals[terminal].name}`;
  const fullName = (net) => shown.names.get(net) ?? net;

  function describe(selection) {
    if (!selection) { return ''; }
    const { elements } = shown.sheet;
    if (selection.net !== undefined) {
      const net = selection.net;
      return [net === GROUND ? shown.texts.ground : net, ...(fullName(net) === net ? [] : [`${shown.texts.resultName}: ${fullName(net)}`]), ...(shown.rails.has(net) ? [`${shown.rails.get(net)} V`] : []),
        shown.pins.get(net)?.map(([e, t]) => pinName(e, t)).join(', ')].filter(Boolean).join(' · ');
    }
    const element = elements[selection.element];
    if (selection.terminal !== undefined) {
      return `${pinName(selection.element, selection.terminal)} → ${element.terminals[selection.terminal].net}`;
    }
    return [element.name, element.kind.replaceAll('_', ' '), element.circuit, element.model, element.controls?.join(' '), element.value,
      element.terminals.map((t) => `${t.name}=${t.net}`).join(' ')].filter(Boolean).join(' · ');
  }

  // The selection, which the extension shares between the drawing and the netlist

  function light() {
    lit.forEach((element) => element.classList.remove('lit'));
    lit = [];
    if (selected) {
      const { element, terminal } = selected;
      const net = selected.net ?? (terminal === undefined ? undefined : shown.sheet.elements[element].terminals[terminal].net);
      lit = [...(net === undefined || net === GROUND && terminal !== undefined ? [] : [...parts.nets.get(net) ?? [], rows.get(net)]),
        ...(element === undefined ? [] : terminal !== undefined ? [parts.pins.get(`${element}:${terminal}`), cells.get(`${element}:${terminal}`)]
          : [parts.elements[element]?.g, ...shown.sheet.elements[element].terminals.map((_, i) => cells.get(`${element}:${i}`))])].filter(Boolean);
      lit.forEach((part) => part.classList.add('lit'));
    }
    at('selected').textContent = shown ? describe(selected) : '';
    at('goto').disabled = !selected;
  }

  function select(selection, reveal) {
    selected = selection;
    light();
    if (reveal && selection && drawn) {
      const spot = selection.element === undefined ? parts.nets.get(selection.net)?.[0]?.spot : parts.elements[selection.element];
      if (spot) { canvas.reveal(spot); }
    }
  }

  /** The user chose something on this page. */
  function choose(selection) {
    select(selection, false);
    post('select', { selection: selection ?? null });
  }

  /** A click, Enter or the space bar. Dragging is none of them, and a key that is held down counts once. */
  function onPress(element, action, keys = false) {
    const sheet = shown; // While an update is placed, the old drawing stays without effect.
    element.addEventListener('click', (event) => {
      event.stopPropagation();
      if (!canvas.dragged() && shown === sheet) { action(); }
    });
    if (keys) {
      element.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat && shown === sheet) { action(); }
        }
      });
    }
  }

  // The drawing

  const TURN = { WEST: [-1, 0], EAST: [1, 0], NORTH: [0, -1], SOUTH: [0, 1] };

  /** The sign at a pin that is not wired: ground, a supply, or the name of the net. */
  function flag(pin, parent) {
    const [x, y] = pin.at;
    const [dx, dy] = TURN[pin.side];
    const kind = pin.net === GROUND ? 'ground' : shown.rails.has(pin.net) ? 'rail' : 'label';
    const g = make('g', { class: `net ${kind}` }, parent);
    if (kind === 'ground') {
      const [ex, way] = dy ? [x, dy] : [x + 8 * dx, 1];
      const ey = dy ? y + 8 * dy : y + 8;
      make('path', { d: `M${x} ${y}L${ex} ${dy ? ey : y}L${ex} ${ey}M${ex - 9} ${ey}h18M${ex - 6} ${ey + 4 * way}h12M${ex - 2} ${ey + 8 * way}h4` }, g);
      make('rect', { class: 'touch', x: ex - 9, y: Math.min(y, ey + 8 * way), width: 18, height: Math.abs(ey + 8 * way - y) }, g);
    } else if (dy) {
      make('path', { d: `M${x} ${y}v${8 * dy}M${x - 9} ${y + 8 * dy}h18` }, g);
      make('text', { x, y: dy < 0 ? y - 12 : y + 20, class: 'middle' }, g, pin.text);
    } else {
      make('path', { d: `M${x} ${y}h${6 * dx}` }, g);
      make('text', { x: x + 9 * dx, y: y + 4, class: dx < 0 ? 'end' : '' }, g, pin.text);
    }
    return g;
  }

  function draw(drawing, keep) {
    const { sheet, texts } = shown;
    svg.replaceChildren();
    parts = { elements: [], nets: new Map(), pins: new Map() };
    const scene = make('g', { class: 'scene' }, svg);
    const wires = make('g', {}, scene);
    /** Everything that shows a net can be chosen for it. */
    const belongs = (element, net, spot) => {
      element.spot = spot;
      if (!parts.nets.has(net)) { parts.nets.set(net, []); }
      parts.nets.get(net).push(element);
      make('title', {}, element, net === GROUND ? texts.ground : fullName(net));
      onPress(element, () => choose({ net }));
    };
    for (const { net, points } of drawing.wires) {
      const g = make('g', { class: 'net wire' }, wires);
      const line = points.map((p) => p.join()).join(' ');
      make('polyline', { points: line, class: 'touch' }, g);
      make('polyline', { points: line }, g);
      belongs(g, net, { x: points[0][0], y: points[0][1], width: 1, height: 1 });
    }
    for (const { net, x, y } of drawing.dots) { belongs(make('circle', { class: 'net dot', cx: x, cy: y, r: 2.6 }, wires), net, { x, y, width: 1, height: 1 }); }
    for (const { net, text, x, y, width, height } of drawing.names) {
      belongs(make('text', { class: 'net', x, y: y + 10 }, wires, text), net, { x, y, width, height });
    }
    for (const symbol of drawing.symbols) {
      const { x, y, size: [width, height] } = symbol;
      const spot = { x, y, width, height };
      const element = sheet.elements[symbol.element];
      const g = make('g', element ? { class: 'element', tabindex: 0, role: 'button', 'aria-label': describe({ element: symbol.element }) } : { class: 'port' }, scene);
      if (element) {
        make('title', {}, g, describe({ element: symbol.element }));
        parts.elements[symbol.element] = { g, ...spot };
      }
      const body = make('g', { class: element ? '' : 'net' }, g);
      const [left, top] = [x + symbol.at[0], y + symbol.at[1]];
      make('rect', { class: 'touch', x: left, y: top, width: symbol.symbol[0], height: symbol.symbol[1] }, body);
      make('path', { class: symbol.box ? 'body box' : 'body', d: symbol.path,
        transform: `translate(${left} ${top})${symbol.lying ? ` translate(0 ${symbol.lying}) rotate(-90)` : ''}` }, body);
      if (symbol.leads) { make('path', { class: 'body', d: symbol.leads, transform: `translate(${x} ${y})` }, body); }
      for (const text of symbol.texts) {
        const written = make('text', { x: x + text.at[0], y: y + text.at[1],
          class: [text.net !== undefined && element ? 'net' : '', text.name ? 'name' : '', text.pin ? 'pin' : '', text.end ? 'end' : ''].join(' ') }, body, text.text);
        if (text.net !== undefined && element) { belongs(written, text.net, spot); }
      }
      if (element) {
        onPress(g, () => { g.focus(); choose({ element: symbol.element }); }, true);
        if (element.opens) {
          const open = () => post('open', { element: symbol.element });
          g.addEventListener('dblclick', () => { if (shown?.sheet === sheet) { open(); } });
          const button = make('g', { class: 'open', tabindex: 0, role: 'button', 'aria-label': `${texts.open}: ${element.name}`,
            transform: `translate(${left + symbol.symbol[0] - 19},${top + 3})` }, g);
          make('title', {}, button, texts.open);
          make('rect', { width: 16, height: 16, rx: 2 }, button);
          make('path', { d: 'M5,11L11,5M6,5H11V10' }, button);
          onPress(button, open, true);
        }
      } else {
        belongs(body, symbol.port, spot);
      }
      for (const pin of symbol.pins) {
        if (pin.flag && element) { belongs(flag(pin, g), pin.net, { x: pin.at[0], y: pin.at[1], width: 1, height: 1 }); }
        if (!element) { continue; }
        const { index } = pin;
        const dot = make('circle', { class: 'terminal', cx: pin.at[0], cy: pin.at[1], r: 5 }, g);
        make('title', {}, dot, describe({ element: symbol.element, terminal: index }));
        onPress(dot, () => choose({ element: symbol.element, terminal: index }));
        parts.pins.set(`${symbol.element}:${index}`, dot);
      }
    }
    for (const { element, text, at: [x, y] } of drawing.notes) {
      const g = make('g', { class: 'element', tabindex: 0, role: 'button', 'aria-label': describe({ element }) }, scene);
      make('text', { x, y }, g, text);
      parts.elements[element] = { g, x, y: y - 10, width: 100, height: 13 };
      onPress(g, () => { g.focus(); choose({ element }); }, true);
    }
    drawn = true;
    canvas.show(scene, drawing, keep);
    at('find').disabled = false;
    search(false);
    light();
    refocus();
  }

  /** Where the keyboard goes on: at the same element after an update, at the first one in a body that was
      opened, and at the X element of the body that was left. */
  function arrival(message) {
    const active = document.activeElement;
    const inside = svg.contains(active);
    if (!shown || !inside && !at('path').contains(active)) { return undefined; }
    const { elements } = message.sheet;
    if (message.keep) {
      const old = inside ? parts.elements.findIndex((part) => part?.g.contains(active)) : -1;
      const element = old < 0 ? -1 : elements.findIndex(({ name }) => name === shown.sheet.elements[old].name);
      return element < 0 ? undefined : { element, button: active !== parts.elements[old].g };
    }
    if (!keyed) { return undefined; }
    const left = shown.path[message.path.length];
    const element = left === undefined ? 0 : elements.findIndex(({ name, circuit }) => circuit !== undefined && (left === name || left === `${name} (${circuit})`));
    return { element: Math.max(0, element), button: element >= 0 && left !== undefined };
  }

  /** The new drawing took the focus away with the old one. Leave it alone if the user has moved on. */
  function refocus() {
    const active = document.activeElement;
    const g = next && parts.elements[next.element]?.g;
    if (g && document.hasFocus() && (active === document.body || at('notice').contains(active))) {
      (next.button && g.querySelector('.open') || g).focus({ preventScroll: true });
    }
    next = undefined;
  }

  // The search by the name of an element, a model or a net

  function matches(text) {
    const wanted = text.trim().toLowerCase();
    if (!wanted || !drawn) { return []; }
    const has = (...words) => words.some((word) => word?.toLowerCase().includes(wanted));
    return [...shown.sheet.elements.flatMap((e, element) => has(e.name, e.model, e.circuit) ? [{ element }] : []),
      ...[...parts.nets.keys()].filter((net) => net !== GROUND && has(net, fullName(net))).map((net) => ({ net }))];
  }

  function visit(step) {
    const { spots } = found;
    if (spots.length) { found.at = (found.at + step + spots.length) % spots.length; }
    at('found').textContent = spots.length ? `${found.at + 1} / ${spots.length}` : at('find').value.trim() && drawn ? shown.texts.noMatch : '';
    if (spots.length) {
      select(spots[found.at], true);
      post('select', { selection: spots[found.at] });
    }
  }

  function search(go = true) {
    found = { spots: matches(at('find').value), at: 0 };
    if (go) { visit(0); } else { at('found').textContent = ''; }
  }

  // The table of connections

  function table() {
    const body = at('nets');
    const { texts } = shown;
    body.replaceChildren();
    rows = new Map();
    cells = new Map();
    const head = tag('tr', tag('thead', body));
    for (const title of [texts.net, texts.resultName, texts.terminals]) { tag('th', head, title, { scope: 'col' }); }
    const list = tag('tbody', body);
    for (const [net, pins] of shown.pins) {
      const row = tag('tr', list);
      rows.set(net, row);
      const name = tag('button', tag('th', row, undefined, { scope: 'row' }), net === GROUND ? `0 (${texts.ground})` : net);
      name.onclick = () => choose({ net });
      tag('td', row, [fullName(net), ...(shown.rails.has(net) ? [`${shown.rails.get(net)} V`] : [])].join(' · '));
      const cell = tag('td', row);
      if (shown.sheet.ports.includes(net)) { tag('span', cell, texts.port); }
      for (const [element, terminal] of pins) {
        const button = tag('button', cell, pinName(element, terminal));
        button.onclick = () => choose({ element, terminal });
        cells.set(`${element}:${terminal}`, button);
      }
    }
    light();
  }

  /** `problems` keep the drawing away, so there the table cannot be left. */
  function showTable(on, problems = []) {
    const { texts } = shown;
    at('table').hidden = !on;
    svg.toggleAttribute('hidden', on);
    at('connections').setAttribute('aria-pressed', String(on));
    at('connections').disabled = problems.length > 0;
    const list = at('problems');
    list.replaceChildren();
    list.hidden = !problems.length;
    if (problems.length) {
      tag('p', list, texts.different);
      const items = tag('ul', list);
      const pin = (p) => p.port !== undefined ? `${texts.port} ${p.port}` : pinName(p.element, p.terminal);
      for (const p of problems.slice(0, 50)) {
        tag('li', items, p.type === 'element' ? fill(texts.notDrawn, shown.sheet.elements[p.element].name)
          : p.type === 'terminal' ? fill(texts.notDrawn, pinName(p.element, p.terminal))
          : p.type === 'port' ? fill(texts.notDrawn, pin(p))
          : p.type === 'split' ? fill(texts.split, p.net, p.pins.map(pin).join(', '))
          : fill(texts.joined, p.nets[0], p.nets[1]));
      }
    }
    if (on && !rows.size) { table(); }
  }

  // From a message of the extension to a drawing

  /** Replace the drawing by a sentence, with a button when something can be done. */
  function notice(text, label, action) {
    at('notice').hidden = !text;
    at('text').textContent = text ?? '';
    at('choices').replaceChildren();
    const button = at('action');
    button.hidden = !label;
    button.textContent = label ?? '';
    button.onclick = action ?? null;
  }

  function clear() {
    ending?.('replaced');
    svg.replaceChildren();
    canvas.clear();
    drawn = false;
    lit = [];
    parts = { elements: [], nets: new Map(), pins: new Map() };
    at('find').disabled = true;
    at('found').textContent = '';
  }

  /** One layout after another, all within the same time. */
  async function place(sheet) {
    let over;
    const end = ending = (word) => { over ??= word; layouts.stop(word); };
    const timer = setTimeout(() => end('timeout'), TIME_LIMIT);
    try {
      await load();
      const result = await spiceArrange.arrange(sheet, async (graph) => over ?? layouts.place(graph));
      return over ?? result;
    } finally {
      clearTimeout(timer);
      if (ending === end) { ending = undefined; }
    }
  }

  async function run(message, anyway) {
    const { sheet, texts } = message;
    const current = () => shown === message;
    if (!sheet.elements.length) {
      clear();
      notice(texts.empty);
      post('empty');
      return;
    }
    const wires = spiceLayout.convert(sheet).graph.edges.length;
    if ((sheet.elements.length > message.limit.nodes || wires > message.limit.edges) && !anyway) {
      clear();
      notice(fill(texts.large, sheet.elements.length, wires), texts.drawAnyway, () => { agreed = true; void run(message, true); });
      post('asked');
      return;
    }
    const begin = performance.now();
    // An update keeps the drawing until the new one is ready.
    if (!drawn) { notice(texts.placing, texts.cancel, () => ending?.('cancelled')); }
    let drawing;
    let problems;
    try {
      drawing = await place(sheet);
      if (!current()) { return; }
      if (typeof drawing !== 'string') { problems = spiceCheck.compare(drawing, sheet); }
    } catch (error) {
      if (current()) {
        clear();
        notice(texts.failed);
        post('failed', { reason: String(error?.message ?? error).slice(0, 300) });
      }
      return;
    }
    if (typeof drawing === 'string') {
      clear();
      notice(texts[drawing], texts.drawAgain, () => run(message, true));
      post(drawing);
      return;
    }
    notice();
    if (problems.length) {
      clear();
      showTable(true, problems);
      post('different', { problems: problems.length });
      return;
    }
    draw(drawing, message.keep);
    post('drawn', { symbols: drawing.symbols.length, wires: drawing.wires.length, ms: Math.round(performance.now() - begin) });
  }

  function crumbs(names) {
    const path = at('path');
    path.replaceChildren();
    names.forEach((label, index) => {
      const last = index === names.length - 1;
      const step = tag(last ? 'span' : 'button', path, label);
      if (last) { step.setAttribute('aria-current', 'page'); } else {
        step.onclick = () => post('up', { index });
        if (index === names.length - 2) {
          step.title = 'Backspace';
          step.setAttribute('aria-keyshortcuts', 'Backspace');
        }
      }
    });
  }

  function show(message) {
    ending?.('replaced');
    const names = new Map(message.sheet.names);
    const pins = new Map();
    message.sheet.elements.forEach((element, e) => element.terminals.forEach(({ net }, t) => {
      if (!pins.has(net)) { pins.set(net, []); }
      pins.get(net).push([e, t]);
    }));
    for (const port of message.sheet.ports) { if (!pins.has(port)) { pins.set(port, []); } }
    const tabular = message.keep && !at('table').hidden;
    next = arrival(message);
    if (message.keep) { parts = { elements: [], nets: new Map(), pins: new Map() }; } else {
      clear();
      agreed = false;
    }
    shown = Object.assign(message, { names, pins, rails: new Map(message.sheet.rails) });
    selected = message.selection ?? undefined;
    rows = new Map();
    cells = new Map();
    if (!message.keep) { at('find').value = ''; }
    crumbs(message.path);
    at('counts').textContent = message.texts.counts;
    showTable(tabular);
    light();
    void run(message, agreed);
  }

  /** Something that is no drawing: a list of subcircuits, or what is wrong with the netlist. */
  function say(message) {
    clear();
    shown = undefined;
    at('find').value = '';
    select(undefined, false);
    crumbs(message.path);
    at('counts').textContent = '';
    at('table').hidden = true;
    svg.toggleAttribute('hidden', true);
    at('connections').disabled = true;
    notice(message.text);
    for (const { name, label } of message.choices ?? []) {
      tag('button', at('choices'), label).onclick = () => vscode.postMessage({ type: 'choose', request: message.request, name });
    }
  }

  addEventListener('keydown', () => { keyed = true; }, true);
  addEventListener('pointerdown', () => { keyed = false; }, true);
  svg.addEventListener('click', () => { if (shown && !canvas.dragged()) { choose(undefined); } });
  addEventListener('keydown', (event) => {
    if (event.target === at('find')) { return; }
    const plainKey = !event.ctrlKey && !event.metaKey && !event.altKey;
    if (event.key === 'Backspace' && plainKey && shown?.path.length > 1) {
      if (!event.repeat) { post('up', { index: shown.path.length - 2 }); }
    } else if (event.key === 'Escape' && plainKey && selected) {
      choose(undefined);
    } else if (drawn && (event.key === '/' || (event.ctrlKey || event.metaKey) && event.key === 'f')) {
      at('find').select();
    } else if (!at('table').hidden || !canvas.key(event)) { return; }
    event.preventDefault();
  });
  at('find').addEventListener('input', () => search());
  at('find').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) { visit(event.shiftKey ? -1 : 1); } else if (event.key === 'Escape') {
      const spot = parts.elements[found.spots[found.at]?.element];
      at('find').value = '';
      search(false);
      (spot?.g ?? at('find')).focus();
    } else { return; }
    event.preventDefault();
    event.stopPropagation();
  });
  at('in').onclick = () => canvas.zoom(1.25);
  at('out').onclick = () => canvas.zoom(0.8);
  at('fit').onclick = () => canvas.fit();
  at('goto').onclick = () => post('goto');
  at('connections').onclick = () => shown && showTable(at('table').hidden);

  addEventListener('message', ({ data }) => {
    if (data.type === 'show') { show(data); } else if (data.type === 'say') { say(data); } else if (data.type === 'select') {
      if (shown?.request === data.request) { select(data.selection ?? undefined, true); }
    } else if (data.type === 'stale') {
      at('stale').hidden = !data.text;
      at('stale').textContent = data.text ?? '';
    }
  });
  vscode.postMessage({ type: 'ready' });
})();
