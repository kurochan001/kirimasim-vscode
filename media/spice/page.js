// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// The page of a SPICE schematic: elkjs in a worker, an SVG drawing with the symbols of the elements, and
// the table of connections. A drawing whose connections differ from the netlist is never shown (SPICE-02).
// Once the user moved a symbol, all places are given, and elkjs is not asked. An edit of the netlist is only
// asked for here. The drawing changes when the extension sends the edited circuit (SPICE-12).
// Every name comes from the netlist. It is only ever set as text.
'use strict';
/* global acquireVsCodeApi, ELK, schematicCanvas, schematicLayouts, spiceArrange, spiceCheck, spiceLayout, spiceMover, spicePlace, spiceSheet, spiceValues, spiceWirer, waveScale */
(() => {
  const vscode = acquireVsCodeApi();
  const NS = 'http://www.w3.org/2000/svg';
  const TIME_LIMIT = 60_000;
  const KEYS = { a: 'add', c: 'connect', d: 'disconnect', v: 'value', Delete: 'delete' };
  const { GROUND } = spiceSheet;
  const EDITS = ['add', 'connect', 'disconnect', 'value', 'delete'];
  const at = (id) => document.getElementById(id);
  const svg = at('drawing');
  const canvas = schematicCanvas(svg);
  const mover = spiceMover({ canvas, make, put: putDown });
  const wirer = spiceWirer({ canvas, make, connect: (pin, to) => edit('connect', { ...pin, to }) });
  let workerUrl;
  let shown; // the last sheet of the extension
  let drawn = false; // whether a drawing is on the page: of that sheet, or of the one before until the new one is ready
  let drawing; // the one of that sheet, as soon as it is on the page
  let spots = new Map(); // where the elements stand by their names, if the user placed the symbols
  let ending; // stops the present layout with a word
  let agreed = false; // to draw a large circuit
  let keyed = false; // whether the keyboard was used last, and not the pointer
  let next; // the element that takes the focus after the drawing, and whether its button does
  let selected; // by the user, here or in the netlist
  let held; // the number of the symbol that the keys and buttons move: an element or, after the elements, a port
  let runs = 0; // counts the drawings that were begun
  let step = 0; // counts what the user moved, turned or undid
  let busy = false; // while the extension makes an edit: nothing else is edited, moved or undone
  let reveal = false; // whether the selection of the next drawing is brought into view
  let lit = []; // the parts of the drawing and the table that show the selection
  let parts = { elements: [], nets: new Map(), pins: new Map() }; // of the drawing, by what they stand for
  let rows = new Map(); // of the table, by net
  let cells = new Map(); // of the table, by terminal
  let found = { spots: [], at: 0 }; // by the search
  let valued; // whether the user wants to see the values of the last run. The first sheet says how it was before.
  let failed = []; // verified diagnostic names and their exact nets on this sheet
  let marked = [];
  let values; // of that run for this sheet: what the extension sent, and the numbers by net, element and terminal
  let scene; // the group with the drawing
  const labels = {}; // of the buttons for edits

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

  /** With six digits, like the table of the waveform panel. */
  function valueOf({ net, element, terminal }) {
    if (!values) { return undefined; }
    if (net !== undefined) { return net === GROUND ? undefined : phrase(values.nets.get(net), 'V'); }
    if (terminal !== undefined) {
      const own = phrase(values.pins.get(`${element}:${terminal}`), 'A');
      const voltage = valueOf({ net: shown.sheet.elements[element].terminals[terminal].net });
      return [voltage, own].filter(Boolean).join(' · ') || undefined;
    }
    const { terminals } = shown.sheet.elements[element];
    const whole = phrase(values.elements.get(element), 'A');
    return whole ?? (terminals.map((t, i) => [t.name, phrase(values.pins.get(`${element}:${i}`), 'A')]).filter(([, text]) => text)
      .map(([name, text]) => `i(${name}) ${text}`).join(', ') || undefined);
  }

  /** A number, or the magnitude and phase of a complex one. */
  function phrase(numbers, unit, digits = 6) {
    if (!numbers) { return undefined; }
    const [real, imag] = numbers;
    return imag === undefined ? waveScale.written(real, unit, digits)
      : `${waveScale.written(Math.hypot(real, imag), unit, digits)} ∠${waveScale.written(Math.atan2(imag, real) * 180 / Math.PI, '°', digits)}`;
  }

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
    at('selected').textContent = shown ? [describe(selected), selected && valueOf(selected)].filter(Boolean).join(' · ') : '';
    operating();
    at('goto').disabled = at('wave').disabled = !selected;
  }

  /** Keep the list usable before the layout finishes and when only the table is available. */
  function failures(nodes) {
    failed = nodes;
    const line = at('unsettled');
    line.hidden = !nodes.length;
    line.replaceChildren();
    if (nodes.length) {
      tag('strong', line, `⚠ ${shown.texts.unsettled}`);
      nodes.forEach(({ name, known }, index) => {
        const item = tag(known ? 'button' : 'span', line, name);
        if (known) { item.onclick = () => post('unsettled', { index, name }); }
      });
    }
    markFailures();
  }

  function markFailures() {
    marked.forEach((part) => part.classList.remove('unsettled'));
    marked = [];
    svg.querySelector('.diagnostics')?.remove();
    if (!failed.length) { return; }
    const layer = drawing && make('g', { class: 'diagnostics', 'pointer-events': 'none' }, scene);
    for (const { nets, name } of failed) {
      for (const net of nets) {
        const pieces = parts.nets.get(net) ?? [];
        marked.push(...pieces);
        if (rows.has(net)) { marked.push(rows.get(net)); }
        if (!layer || !pieces.length) { continue; }
        const { x, y } = pieces[0].spot;
        const badge = make('g', { transform: `translate(${x} ${y})` }, layer);
        make('title', {}, badge, `${shown.texts.unsettled} · ${name}`);
        make('circle', { r: 7 }, badge);
        make('text', { y: 4, 'text-anchor': 'middle' }, badge, '!');
      }
    }
    marked.forEach((part) => part.classList.add('unsettled'));
  }

  /** Keep the parameters off the wires, even on a dense drawing. */
  function operating() {
    const line = at('operating');
    const focus = document.activeElement?.dataset?.parameter;
    const entries = shown && valued && !at('stale').textContent && selected?.terminal === undefined
      ? values?.operating?.filter((v) => v.element === selected?.element) : undefined;
    line.replaceChildren();
    line.hidden = !entries?.length;
    if (line.hidden) { return; }
    tag('span', line, shown.texts.operating);
    for (const { element, parameter, unit, value } of entries) {
      const measured = value !== undefined;
      const label = measured ? phrase(waveScale.numbers(value), unit) : '—';
      const title = fill(measured ? shown.texts.recorded : shown.texts.missing, parameter);
      const button = tag('button', line, `${parameter} ${label}`, { title, 'aria-label': `${parameter} ${label}. ${title}` });
      button.dataset.parameter = parameter;
      button.onclick = () => post('operating', { element, parameter });
      if (focus === parameter) { button.focus({ preventScroll: true }); }
    }
  }

  function select(selection, reveal) {
    selected = selection;
    hold(selection?.element);
    light();
    if (reveal && selection && drawn) {
      const spot = selection.element === undefined ? parts.nets.get(selection.net)?.[0]?.spot : parts.elements[selection.element];
      if (spot) { canvas.reveal(spot); }
    }
  }

  /** The symbol that the next key or button moves. */
  function hold(symbol) {
    held = symbol;
    buttons();
  }

  function buttons() {
    const fixed = !shown || shown.fixed;
    const none = fixed || busy || !drawing || !mover.has(held);
    const whole = !editing() || busy;
    const element = whole || selected?.element === undefined;
    for (const [id, off] of Object.entries({ turn: none, mirror: none, undo: !shown?.undo || busy, redo: !shown?.redo || busy, automatic: fixed || busy || !shown.places,
      add: whole, connect: element, disconnect: element, value: element, delete: element || selected.terminal !== undefined })) {
      at(id).disabled = off;
    }
    // Why nothing can be edited here
    for (const id of EDITS) {
      labels[id] ??= at(id).title;
      at(id).title = typeof shown?.edits === 'string' ? shown.edits : labels[id];
    }
  }

  /** The user chose something on this page. */
  function choose(selection) {
    select(selection, false);
    post('select', { selection: selection ?? null });
  }

  const dragged = () => canvas.dragged() || mover.dragged() || wirer.dragged();

  /** A click, Enter or the space bar. Dragging is none of them, and a key that is held down counts once. */
  function onPress(element, action, keys = false) {
    const sheet = shown; // While an update is placed, the old drawing stays without effect.
    element.addEventListener('click', (event) => {
      event.stopPropagation();
      if (!dragged() && shown === sheet) { action(); }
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
    } else if (dy && pin.tall) {
      make('path', { d: `M${x} ${y}v${6 * dy}` }, g);
      make('text', { transform: `translate(${x + 4} ${y + 9 * dy}) rotate(-90)`, class: dy > 0 ? 'end' : '' }, g, pin.text);
    } else if (dy) {
      make('path', { d: `M${x} ${y}v${8 * dy}M${x - 9} ${y + 8 * dy}h18` }, g);
      make('text', { x, y: dy < 0 ? y - 12 : y + 20, class: 'middle' }, g, pin.text);
    } else {
      make('path', { d: `M${x} ${y}h${6 * dx}` }, g);
      make('text', { x: x + 9 * dx, y: y + 4, class: dx < 0 ? 'end' : '' }, g, pin.text);
    }
    return g;
  }

  function draw(next, keep, still) {
    drawing = next;
    const { sheet, texts } = shown;
    const { elements } = spicePlace.placesOf(drawing, sheet);
    spots = new Map(shown.places ? sheet.elements.map(({ name }, i) => [name.toLowerCase(), elements[i]]) : []);
    svg.replaceChildren();
    parts = { elements: [], nets: new Map(), pins: new Map() };
    scene = make('g', { class: 'scene' }, svg);
    const wires = make('g', {}, scene);
    wirer.take(scene);
    /** Everything that shows a net can be chosen for it, and a wire can end there. */
    const belongs = (element, net, spot, then, pin) => {
      element.spot = spot;
      wirer.stands(element, pin ?? { net });
      if (!parts.nets.has(net)) { parts.nets.set(net, []); }
      parts.nets.get(net).push(element);
      make('title', {}, element, net === GROUND ? texts.ground : fullName(net));
      onPress(element, () => { choose({ net }); then?.(); });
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
      const { x, y, way, body: [left, top, right, bottom] } = symbol;
      const edge = (k) => symbol.rects.map((r) => r[k]);
      const [x0, y0] = [Math.min(...edge(0)), Math.min(...edge(1))];
      const spot = { x: x + x0, y: y + y0, width: Math.max(...edge(2)) - x0, height: Math.max(...edge(3)) - y0 };
      const number = symbol.element ?? sheet.elements.length + sheet.ports.indexOf(symbol.port);
      const element = sheet.elements[symbol.element];
      const g = make('g', element ? { class: 'element', tabindex: 0, role: 'button', 'aria-label': describe({ element: symbol.element }) } : { class: 'port' }, scene);
      if (element) {
        make('title', {}, g, describe({ element: symbol.element }));
        parts.elements[symbol.element] = { g, ...spot };
      }
      const body = make('g', { class: element ? '' : 'net' }, g);
      make('rect', { class: 'touch', x: x + left, y: y + top, width: right - left, height: bottom - top }, body);
      make('path', { class: symbol.box ? 'body box' : 'body', d: symbol.path,
        transform: `translate(${x} ${y})${way.turn ? ` rotate(${90 * way.turn})` : ''}${way.mirror ? ' scale(-1 1)' : ''} translate(${-symbol.from[0]} ${-symbol.from[1]})` }, body);
      if (symbol.leads?.length) { make('path', { class: 'body', d: symbol.leads.map(([a, b]) => `M${a.join(' ')}L${b.join(' ')}`).join(''), transform: `translate(${x} ${y})` }, body); }
      for (const text of symbol.texts) {
        const [tx, ty] = [x + text.at[0], y + text.at[1]];
        const written = make('text', { ...(text.tall ? { transform: `translate(${tx} ${ty}) rotate(-90)` } : { x: tx, y: ty }),
          class: [text.net !== undefined && element ? 'net' : '', ...['name', 'pin', 'end', 'middle'].filter((name) => text[name])].join(' ') }, body, text.text);
        if (text.net !== undefined && element) { belongs(written, text.net, spot, undefined, text.index === undefined ? undefined : { element: symbol.element, terminal: text.index }); }
      }
      if (element) {
        onPress(g, () => { g.focus(); choose({ element: symbol.element }); }, true);
        g.addEventListener('focusin', () => hold(number));
        if (element.opens) {
          const open = () => post('open', { element: symbol.element });
          g.addEventListener('dblclick', () => { if (shown?.sheet === sheet) { open(); } });
          const button = make('g', { class: 'open', tabindex: 0, role: 'button', 'aria-label': `${texts.open}: ${element.name}`,
            transform: `translate(${x + symbol.open[0] - 8},${y + symbol.open[1] - 8})` }, g);
          make('title', {}, button, texts.open);
          make('rect', { width: 16, height: 16, rx: 2 }, button);
          make('path', { d: 'M5,11L11,5M6,5H11V10' }, button);
          onPress(button, open, true);
        } else {
          g.addEventListener('dblclick', () => { if (shown?.sheet === sheet) { act('value'); } });
        }
      } else {
        belongs(body, symbol.port, spot, () => hold(number));
      }
      if (!shown.fixed) { g.addEventListener('pointerdown', (event) => { if (shown?.sheet === sheet && !busy && !event.defaultPrevented) { mover.press(event, number, g, symbol); } }); }
      for (const pin of symbol.pins) {
        const { index } = pin;
        const terminal = { element: symbol.element, terminal: index };
        if (pin.flag && element) { belongs(flag(pin, g), pin.net, { x: pin.at[0], y: pin.at[1], width: 1, height: 1 }, undefined, terminal); }
        if (!element) { continue; }
        const dot = make('circle', { class: editing() ? 'terminal wirable' : 'terminal', cx: pin.at[0], cy: pin.at[1], r: 5 }, g);
        wirer.stands(dot, terminal);
        if (editing()) { dot.addEventListener('pointerdown', (event) => { if (shown?.sheet === sheet && !busy) { wirer.press(event, terminal, pin.at); } }); }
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
    mover.take({ sheet, drawing, scene, wires: (net) => (parts.nets.get(net) ?? []).filter((part) => wires.contains(part)) });
    canvas.show(scene, drawing, keep || still, still);
    writeValues();
    markFailures();
    const { lost = [] } = drawing;
    at('counts').textContent = [texts.counts, ...(lost.length ? [fill(texts.named, lost.slice(0, 3).join(', ') + (lost.length > 3 ? '…' : ''))] : [])].join(' · ');
    at('counts').title = lost.join(', ');
    at('find').disabled = false;
    search(false);
    light();
    buttons();
    refocus();
    const part = reveal && selected && parts.elements[selected.element];
    if (part) {
      canvas.reveal(part);
      if (document.hasFocus()) { part.g.focus({ preventScroll: true }); } // The keyboard goes on at what was added.
    }
    reveal = false;
  }

  // The values of the last run

  /** What the drawing says about a current: how much, and an arrow for its way. The terminal is the first one of
      a transistor, its drain or collector. */
  function current(symbol) {
    const { element } = symbol;
    const numbers = values.elements.get(element) ?? values.pins.get(`${element}:0`);
    if (!numbers) { return undefined; }
    const arrow = numbers.length === 1 ? spiceValues.arrow(symbol, numbers[0]) : undefined;
    return arrow ? `${arrow} ${phrase([Math.abs(numbers[0])], 'A', 3)}` : phrase(numbers, 'A', 3);
  }

  /** The room of a drawing with its values. */
  function extent({ x = 0, y = 0, width, height }, boxes) {
    const [left, top] = [Math.min(x, ...boxes.map((b) => b.x)), Math.min(y, ...boxes.map((b) => b.y))];
    return { x: left, y: top, width: Math.max(x + width, ...boxes.map((b) => b.x + b.width)) - left, height: Math.max(y + height, ...boxes.map((b) => b.y + b.height)) - top };
  }

  /** Write the values where the drawing leaves room for them. */
  function writeValues() {
    svg.querySelector('.values')?.remove();
    placeText();
    if (drawing) { canvas.resize(drawing); }
    if (!values || values.reason !== undefined || !drawing) { return; }
    const { sheet } = shown;
    const voltages = new Map([...values.nets].map(([net, numbers]) => [net, phrase(numbers, 'V', 4)]));
    const currents = new Map(drawing.symbols.filter((s) => s.element !== undefined).map((s) => [s.element, current(s)]).filter(([, text]) => text));
    const { placed, missing } = spiceValues.values(drawing, voltages, currents);
    const layer = make('g', { class: 'values' }, scene);
    for (const { net, element, text, x, y, width, height } of placed) {
      const what = net === undefined ? { element } : { net };
      const g = make('g', { class: net === undefined ? 'value current' : 'value' }, layer);
      make('title', {}, g, `${net === undefined ? sheet.elements[element].name : fullName(net)}: ${valueOf(what)}`);
      make('rect', { x, y, width, height, rx: 2 }, g);
      make('text', { x: x + 3, y: y + 10 }, g, text);
      onPress(g, () => choose(what));
    }
    placeText(missing.length);
    if (placed.length) { canvas.resize(extent(drawing, placed)); }
    post('valued', { values: placed.length, missing: missing.length });
  }

  /** Where the values are from, or why there are none. */
  function placeText(missing = 0) {
    const line = at('place');
    line.hidden = !valued;
    if (!valued || !shown) { return; }
    const { texts } = shown;
    const { reason, plot, axis, x, cursor, title, origin = [] } = values ?? { reason: texts.reading };
    line.textContent = reason ?? [plot, ...(axis ? [`${axis.name} = ${waveScale.written(waveScale.numbers(x)[0], waveScale.unitOf(axis))}`, cursor ? texts.cursor : texts.first] : []),
      ...origin, ...(missing ? [fill(texts.noRoom, missing)] : [])].join(' · ');
    line.title = title ?? '';
  }

  /** The extension sends the values of this sheet, or a reason why there are none. */
  function take(message) {
    const { numbers } = waveScale;
    const each = (list, key) => new Map(list.map((item) => [key(item), [...numbers(item.at(-1))]]));
    values = message.reason !== undefined ? { reason: message.reason, nets: new Map(), elements: new Map(), pins: new Map() } : { ...message,
      nets: each(message.nets, ([net]) => net), elements: each(message.currents.filter((c) => c[1] < 0), ([element]) => element),
      pins: each(message.currents.filter((c) => c[1] >= 0), ([element, terminal]) => `${element}:${terminal}`) };
    refresh();
  }

  function refresh() {
    if (rows.size) { table(); }
    light();
    writeValues();
  }

  function toggleValues() {
    if (at('values').disabled) { return; }
    valued = !valued;
    at('values').setAttribute('aria-pressed', String(valued));
    values = undefined;
    refresh();
    post('values', { on: valued });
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

  /** The element that has the focus keeps it in the drawing of the same sheet that comes next. */
  function stay() {
    const active = document.activeElement;
    const element = svg.contains(active) ? parts.elements.findIndex((part) => part?.g.contains(active)) : -1;
    if (element >= 0) { next = { element, button: active !== parts.elements[element].g }; }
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
    const own = values?.nets.size > 0; // A column for the voltages
    for (const title of [texts.net, texts.resultName, ...(own ? [texts.value] : []), texts.terminals]) { tag('th', head, title, { scope: 'col' }); }
    const list = tag('tbody', body);
    for (const [net, pins] of shown.pins) {
      const row = tag('tr', list);
      rows.set(net, row);
      const name = tag('button', tag('th', row, undefined, { scope: 'row' }), net === GROUND ? `0 (${texts.ground})` : net);
      name.onclick = () => choose({ net });
      tag('td', row, [fullName(net), ...(shown.rails.has(net) ? [`${shown.rails.get(net)} V`] : [])].join(' · '));
      if (own) { tag('td', row, valueOf({ net }) ?? ''); }
      const cell = tag('td', row);
      if (shown.sheet.ports.includes(net)) { tag('span', cell, texts.port); }
      for (const [element, terminal] of pins) {
        const button = tag('button', cell, pinName(element, terminal));
        button.onclick = () => choose({ element, terminal });
        cells.set(`${element}:${terminal}`, button);
      }
    }
    markFailures();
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
    scene = undefined;
    canvas.clear();
    mover.take(undefined);
    wirer.take(undefined);
    drawn = false;
    drawing = undefined;
    spots = new Map();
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

  /** With `still` the view stays where it is, under the pointer that moved something. */
  async function run(message, anyway, still = false) {
    const { sheet, texts, places } = message;
    const number = ++runs;
    const current = () => shown === message && number === runs;
    if (!sheet.elements.length) {
      clear();
      notice(texts.empty);
      post('empty');
      return;
    }
    const wires = places ? 0 : spiceLayout.convert(sheet).graph.edges.length;
    if (!places && (sheet.elements.length > message.limit.nodes || wires > message.limit.edges) && !anyway) {
      clear();
      notice(fill(texts.large, sheet.elements.length, wires), texts.drawAnyway, () => { agreed = true; void run(message, true); });
      post('asked');
      return;
    }
    const begin = performance.now();
    // An update keeps the drawing until the new one is ready.
    if (!drawn) { if (places) { notice(texts.placing); } else { notice(texts.placing, texts.cancel, () => ending?.('cancelled')); } }
    const pause = async () => {
      await new Promise((done) => { setTimeout(done); });
      if (!current()) { throw new Error('replaced'); }
    };
    let result;
    let problems;
    try {
      result = await (places ? spicePlace.draw(sheet, places, { pause, near: drawn ? canvas.middle() : undefined }) : place(sheet));
      if (!current()) { return; }
      if (typeof result !== 'string') { problems = spiceCheck.compare(result, sheet); }
    } catch (error) {
      if (current()) {
        clear();
        notice(texts.failed);
        post('failed', { reason: String(error?.message ?? error).slice(0, 300) });
      }
      return;
    }
    if (typeof result === 'string') {
      clear();
      notice(texts[result], texts.drawAgain, () => run(message, true));
      post(result);
      return;
    }
    notice();
    if (problems.length) {
      clear();
      showTable(true, problems);
      post('different', { problems: problems.length });
      return;
    }
    draw(result, message.keep, still);
    post('drawn', { symbols: result.symbols.length, wires: result.wires.length, ms: Math.round(performance.now() - begin),
      ...(places ? { placed: true, named: result.lost.length } : {}) });
  }

  // What the user moves. The extension keeps the places and what can be undone.

  /** Draw other places, or let elkjs place everything. */
  function redraw(places) {
    stay();
    ending?.('replaced');
    shown.places = places;
    showTable(!at('table').hidden && !at('connections').disabled); // Other places can end a difference.
    void run(shown, agreed, !!places);
  }

  function rearrange(type, places) {
    post(type, { step: ++step, places });
    redraw(places ?? null);
  }

  /** What was moved stays selected, so that the next key turns or moves it. */
  function putDown(places, number) {
    if (number >= shown.sheet.elements.length) { hold(number); } else if (selected?.element !== number || selected.terminal !== undefined) { choose({ element: number }); }
    rearrange('moved', places);
  }

  // What the user edits. The drawing stays as it is until the extension sends the edited circuit.

  const editing = () => shown?.edits === true;

  /** The places of the drawing go along, so that everything stays where it is. */
  function edit(op, more) {
    if (busy || !editing()) { return; }
    busy = true;
    buttons();
    post('edit', { op, ...more, places: shown.places && drawing ? spicePlace.placesOf(drawing, shown.sheet) : null });
  }

  /** A button or its key: an edit of what is selected. */
  function act(op) {
    if (at(op).disabled) { return; }
    edit(op, op === 'add' ? {} : { element: selected.element, ...(selected.terminal === undefined || op === 'value' ? {} : { terminal: selected.terminal }) });
  }

  const trace = (type) => {
    if (at(type).disabled) { return; }
    post(type, { step: ++step });
  };
  const turn = (id) => { if (!at(id).disabled) { mover.turn(held, id === 'mirror'); } };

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

  /** A symbol that was only just added has no saved place yet. It stays where the last drawing had it. */
  function remember({ sheet, places }) {
    sheet.elements.forEach(({ name }, i) => { places.elements[i] ??= spots.get(name.toLowerCase()) ?? null; });
  }

  function show(message) {
    failures([]);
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
    if (message.keep && message.places) { remember(message); }
    drawing = undefined;
    values = undefined; // The extension sends those of this sheet.
    busy = false;
    reveal = message.reveal === true;
    shown = Object.assign(message, { names, pins, rails: new Map(message.sheet.rails) });
    selected = message.selection ?? undefined;
    rows = new Map();
    cells = new Map();
    if (!message.keep) { at('find').value = ''; }
    crumbs(message.path);
    at('counts').textContent = message.texts.counts;
    valued ??= message.values === true;
    at('values').setAttribute('aria-pressed', String(valued));
    at('values').disabled = false;
    showTable(tabular);
    placeText();
    light();
    buttons();
    void run(message, agreed);
  }

  /** Something that is no drawing: a list of subcircuits, or what is wrong with the netlist. */
  function say(message) {
    failures([]);
    clear();
    shown = undefined;
    at('find').value = '';
    select(undefined, false);
    crumbs(message.path);
    at('counts').textContent = '';
    at('table').hidden = true;
    svg.toggleAttribute('hidden', true);
    at('connections').disabled = at('values').disabled = true;
    at('place').hidden = true;
    notice(message.text);
    for (const { name, label } of message.choices ?? []) {
      tag('button', at('choices'), label).onclick = () => vscode.postMessage({ type: 'choose', request: message.request, name });
    }
  }

  addEventListener('keydown', () => { keyed = true; }, true);
  addEventListener('pointerdown', () => { keyed = false; }, true);
  svg.addEventListener('pointerdown', () => { mover.rest(); wirer.rest(); }, true);
  svg.addEventListener('click', () => { if (shown && !dragged()) { choose(undefined); } });
  addEventListener('keydown', (event) => {
    if (event.target === at('find')) { return; }
    const plainKey = !event.ctrlKey && !event.metaKey && !event.altKey;
    const letter = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[letter];
    if (event.key === 'Backspace' && plainKey && shown?.path.length > 1) {
      if (!event.repeat) { post('up', { index: shown.path.length - 2 }); }
    } else if (event.key === 'Escape' && plainKey && (mover.cancel() || wirer.cancel())) {
      // The symbol is back at its place, or the wire is gone.
    } else if (event.key === 'Escape' && plainKey && selected) {
      choose(undefined);
    } else if ((event.ctrlKey || event.metaKey) && !event.altKey && (letter === 'z' || letter === 'y')) {
      trace(letter === 'y' || event.shiftKey ? 'redo' : 'undo');
    } else if (plainKey && !event.repeat && (letter === 'r' || letter === 'x') && at('table').hidden) {
      turn(letter === 'r' ? 'turn' : 'mirror');
    } else if (plainKey && !event.shiftKey && !event.repeat && KEYS[letter]) {
      act(KEYS[letter]);
    } else if (plainKey && !event.shiftKey && !event.repeat && letter === 'w' && selected) {
      post('wave');
    } else if (plainKey && !event.shiftKey && !event.repeat && letter === 'o') {
      toggleValues();
    } else if (arrow && event.altKey && !event.ctrlKey && !event.metaKey && at('table').hidden) {
      if (!at('turn').disabled) { mover.nudge(held, ...arrow); }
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
  for (const id of ['goto', 'wave']) { at(id).onclick = () => post(id); }
  for (const id of EDITS) { at(id).onclick = () => act(id); }
  for (const id of ['turn', 'mirror']) { at(id).onclick = () => turn(id); }
  for (const id of ['undo', 'redo']) { at(id).onclick = () => trace(id); }
  at('automatic').onclick = () => rearrange('automatic');
  at('values').onclick = toggleValues;
  at('connections').onclick = () => shown && showTable(at('table').hidden);

  addEventListener('message', ({ data }) => {
    if (data.type === 'show') { show(data); } else if (data.type === 'say') { say(data); } else if (data.type === 'select') {
      if (shown?.request === data.request) { select(data.selection ?? undefined, true); }
    } else if (data.type === 'placed') {
      // An answer to an earlier step changes nothing: a later one is on its way.
      if (shown?.request !== data.request || data.step < step) { return; }
      Object.assign(shown, { fixed: data.fixed, undo: data.undo, redo: data.redo });
      if (data.places !== undefined) { redraw(data.places); }
      buttons();
    } else if (data.type === 'edited') {
      // Nothing was edited, or the edited circuit is on its way.
      if (shown?.request === data.request) {
        busy = false;
        buttons();
      }
    } else if (data.type === 'unsettled') {
      if (shown?.request === data.request && !at('stale').textContent) { failures(data.nodes); }
    } else if (data.type === 'values') {
      if (valued && shown?.request === data.request) { take(data); }
    } else if (data.type === 'stale') {
      if (data.text) { failures([]); }
      at('stale').hidden = !data.text;
      at('stale').textContent = data.text ?? '';
      operating();
    }
  });
  vscode.postMessage({ type: 'ready' });
})();
