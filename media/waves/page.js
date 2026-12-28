// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// The waveform panel of a SPICE result (SPICE-04). It shows what the service read from the file and asks the
// extension for signals, ranges and values. It knows no path and opens nothing itself.
(function () {
  'use strict';

  const { numbers, packed, written, unitOf } = waveScale;
  const { draw, across, SHAPES, mark, BOTTOM } = wavePlot;
  const vscode = acquireVsCodeApi();
  const $ = (id) => document.getElementById(id);
  const canvas = $('plot');
  const MOST = SHAPES.length; // Signals at once: one colour and shape for each
  const MOST_ROWS = 200; // Rows of an operating point
  const LISTED = 500;
  const PANE = 90; // The least height
  const PARTS = { db: ['db', 'phase'], mag: ['mag', 'phase'], real: ['real', 'imag'] };

  let file; // What the extension opened: its plots and the texts of the page
  let request = 0;
  let plot; // The plot that is shown, with its signals
  let chosen = []; // { name, slot }, in the order of choice
  let view; // { begin, end, log }
  let whole; // The range that shows everything
  let split = false;
  let logY = false;
  let form = 'db';
  const traces = new Map(); // `signal part` -> the last answer
  const cursors = {}; // A, B and pointer: { x, branch, values }
  let active = 'A';
  let round; // The reading that is under way
  let again = false;
  const wanted = {}; // The latest place of each cursor that is still to be asked for
  const gone = {}; // Whether a cursor was taken away while its place was asked for
  const asking = {};
  let painting = false;
  let run; // The state of the run that is still writing the file: { state, plot, stop, text }
  let changes = []; // What was changed during the run: { plot, time, at, text, restart }
  let stay; // What stays when the file is read again: { plot, view, active, cursors }

  const fill = (text, ...values) => text.replace(/\{(\d)\}/g, (_, i) => values[i]);
  const parts = () => plot?.complex ? PARTS[form] : ['value'];
  const indexOf = (name) => plot.index.get(name.toLowerCase());
  const post = (message) => vscode.postMessage({ request, ...message });
  const unit = (signal, part) => part === 'db' ? 'dB' : part === 'phase' ? '°' : unitOf(plot.signals[signal]);
  const element = (kind, text, className) => {
    const node = document.createElement(kind);
    if (text !== undefined) { node.textContent = text; }
    if (className) { node.className = className; }
    return node;
  };

  // The panes

  function style() {
    const css = getComputedStyle(document.body);
    const of = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
    return { surface: of('--vscode-editor-background', '#ffffff'), text: of('--vscode-editor-foreground', '#1f1f1f'),
      secondary: of('--vscode-descriptionForeground', '#616161'), grid: of('--grid', '#e5e5e5'), focus: of('--vscode-focusBorder', '#005fb8'),
      font: `11px ${of('--vscode-editor-font-family', 'monospace')}`, colors: SHAPES.map((_, i) => of(`--line-${i + 1}`, '#257de0')) };
  }

  /** One pane for each unit, or for each signal. Voltages and currents never share an axis. */
  function panes() {
    const out = [];
    for (const part of parts()) {
      const groups = new Map();
      for (const { name, slot } of chosen) {
        const signal = indexOf(name);
        const trace = traces.get(`${signal} ${part}`);
        const own = unit(signal, part);
        const key = split ? name : part === 'phase' ? '' : unitOf(plot.signals[signal]);
        if (!groups.has(key)) {
          groups.set(key, { traces: [], unit: own, log: logY && part !== 'phase' && part !== 'db', title: file.texts.parts[part] });
        }
        groups.get(key).traces.push({ name, slot, branches: trace?.branches ?? [] });
      }
      out.push(...groups.values());
    }
    return out;
  }

  function paint() {
    painting = false;
    if (!plot || !view || !chosen.length || plot.lone) { return; }
    const box = $('view').getBoundingClientRect();
    const shown = panes();
    const width = Math.floor(box.width);
    const height = Math.max(Math.floor(box.height), shown.length * PANE + BOTTOM);
    if (width < 120 || box.height < 40) { return; } // Hidden, or too small for an axis
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    draw(canvas, { width, height, ratio, view, unit: unitOf(plot.axis), panes: shown, style: style(),
      changes: changes.flatMap((change, i) => change.plot === plot.plot ? [{ name: String(i + 1), value: change.time }] : []),
      branch: plot.branches > 1 ? (cursors[active] ?? cursors.A ?? cursors.B)?.branch : undefined,
      cursors: ['pointer', 'A', 'B'].flatMap((name) => cursors[name]?.x === undefined ? []
        : [{ name: name === 'pointer' ? '' : name, value: cursors[name].x, active: name === active, faint: name === 'pointer' }]) });
  }

  function repaint() {
    if (!painting) {
      painting = true;
      requestAnimationFrame(paint);
    }
  }

  // Reading

  /** Ask for what the range needs. While an answer is under way, the last request wins. */
  function read() {
    repaint();
    if (!plot || !view || plot.lone || !plot.points) { return; }
    if (round) { again = true; return; }
    const items = chosen.flatMap(({ name }) => parts().map((part) => [indexOf(name), part]));
    if (!items.length) { return; }
    again = false;
    const columns = Math.min(8192, Math.max(16, Math.round(across(view, $('view').clientWidth).plot * (window.devicePixelRatio || 1))));
    round = { id: (round?.id ?? 0) + 1, more: 0 };
    post({ type: 'read', plot: plot.plot, items, begin: packed(view.begin), end: packed(view.end), columns, log: view.log });
  }

  function take({ signal, part, branches, more }) {
    traces.set(`${signal} ${part}`, { branches: branches.map((b) => ({ ...b, x: numbers(b.x), values: numbers(b.values) })) });
    if (round) { round.more = Math.max(round.more, more ?? 0); }
    repaint();
  }

  function done() {
    const more = round?.more ?? 0;
    round = undefined;
    $('more').textContent = more ? fill(file.texts.curves, more) : '';
    if (again) { read(); return; }
    paint();
    report();
  }

  const report = () => post({ type: 'drawn', plot: plot.plot, signals: chosen.map(({ name }) => name), begin: view.begin, end: view.end });

  // The range

  function show(begin, end) {
    const { log } = view;
    const of = log ? Math.log : (v) => v;
    const back = log ? Math.exp : (v) => v;
    let [a, b] = [of(begin), of(end)];
    const [low, high] = [of(whole.begin), of(whole.end)];
    const size = Math.min(b - a, high - low);
    // Closer than this, neighbouring points would have the same place as numbers.
    const least = log ? 1e-12 : Math.max(Math.abs(whole.begin), Math.abs(whole.end)) * 1e-14;
    if (!(size > least)) { return; }
    if (a < low) { [a, b] = [low, low + size]; }
    if (b > high) { [a, b] = [high - size, high]; }
    view = { begin: a <= low ? whole.begin : back(a), end: b >= high ? whole.end : back(b), log };
    read();
  }

  /** `at` is the place that stays, as a part of the width. */
  function zoom(factor, at) {
    if (!view) { return; }
    const { x, value, left, plot: width } = across(view, canvas.clientWidth);
    const cursor = cursors[active] && x(cursors[active].x);
    const middle = at ?? (cursor >= left && cursor <= left + width ? cursor : left + width / 2);
    show(value(middle - (middle - left) / factor), value(middle + (left + width - middle) / factor));
  }

  function pan(pixels) {
    if (view) {
      const { value, left, right } = across(view, canvas.clientWidth);
      show(value(left + pixels), value(right + pixels));
    }
  }

  function everything() {
    const log = $('logx').getAttribute('aria-pressed') === 'true';
    let [begin, end] = [plot.low, plot.high];
    if (run?.plot === plot.plot && run.stop > begin) { end = Math.max(end, run.stop); } // The lines grow into their place.
    if (log) { begin = begin > 0 ? begin : plot.positive; }
    if (!(begin < end)) { // One place on the axis
      const room = Math.abs(begin) / 2 || 1;
      [begin, end] = log ? [begin / 2, begin * 2] : [begin - room, begin + room];
    }
    whole = { begin, end };
    view = { ...whole, log };
  }

  // Cursors

  /** Put a cursor on the computed point nearest to `x`. With `past` it leaves that point. */
  function place(name, x, { branch = cursors[name]?.branch ?? 0, past } = {}) {
    if (!plot?.points) { return; }
    wanted[name] = { x, branch, past };
    ask(name);
  }

  function ask(name) {
    if (asking[name] || !wanted[name]) { return; }
    const { x, branch, past } = wanted[name];
    delete wanted[name];
    asking[name] = true;
    post({ type: 'at', cursor: name, plot: plot.plot, signals: chosen.map((c) => indexOf(c.name)), parts: parts(), x: packed(x), branch,
      ...(past === undefined ? {} : { past }) });
  }

  function placed({ cursor, index, branch, x, values, signals }) {
    asking[cursor] = false;
    if (gone[cursor]) {
      gone[cursor] = false;
      if (cursor === 'A') { post({ type: 'left', plot: plot.plot }); }
    } else if (index !== undefined && !(cursor === 'pointer' && !hovering)) {
      cursors[cursor] = { index, branch, x: numbers(x)[0], values: new Map(signals.map((signal, i) => [signal, values.map((v) => numbers(v)[i])])) };
      table();
      repaint();
      if (cursor !== 'pointer') { say(cursor); }
    }
    ask(cursor);
  }

  function again_() { // The values of the cursors for the signals that are shown now
    for (const name of ['A', 'B']) {
      if (cursors[name]) { place(name, cursors[name].x); }
    }
  }

  /** Take a cursor away. The schematic shows the values at cursor A, so the extension has to know. */
  function leave(name) {
    gone[name] = !!asking[name];
    if (name === 'A' && cursors.A && !gone.A) { post({ type: 'left', plot: plot.plot }); }
    delete cursors[name];
    delete wanted[name];
  }

  function toggle(name) {
    if (cursors[name] && active === name) {
      leave(name);
      active = name === 'A' && cursors.B ? 'B' : 'A';
      table();
      repaint();
    } else {
      active = name;
      if (!cursors[name] && view) {
        const { value, left, plot: width } = across(view, canvas.clientWidth);
        place(name, value(left + width * (name === 'A' ? 1 / 3 : 2 / 3)));
      }
      repaint();
    }
    pressed();
  }

  function step(direction, many) {
    const at = cursors[active];
    if (!at) { toggle(active); return; }
    const { x, value } = across(view, canvas.clientWidth);
    const to = x(at.x) + direction * (many ? 10 : 1);
    const target = value(to);
    place(active, target, { past: at.index });
    if (target < view.begin || target > view.end) { pan(direction * canvas.clientWidth / 4); }
  }

  const pair = (values, signal) => values.map((v, i) => written(v, unit(signal, parts()[i]))).join(' · ');

  /** The values at the cursors, which also name the lines. */
  function table() {
    const { texts } = file;
    const body = $('values');
    body.replaceChildren();
    const shown = ['A', 'B'].filter((name) => cursors[name]);
    const both = cursors.A && cursors.B;
    const head = element('tr');
    head.append(element('th', plot.lone ? texts.signal : plot.axis.name));
    if (plot.lone) { head.append(element('th', texts.value)); }
    const axis = unitOf(plot.axis);
    const place = (name, label) => {
      const curve = plot.branches > 1 ? ` · ${fill(texts.curve, cursors[name].branch + 1, plot.branches)}` : '';
      head.append(element('th', `${label}: ${written(cursors[name].x, axis, 9)}${curve}`));
    };
    shown.forEach((name) => place(name, name));
    if (both) {
      const apart = cursors.B.x - cursors.A.x;
      const rate = axis === 's' && apart ? ` (${written(1 / Math.abs(apart), 'Hz')})` : '';
      head.append(element('th', `B − A: ${written(apart, axis, 9)}${rate}`));
    }
    if (cursors.pointer) { place('pointer', texts.pointer); } // Last, so that the others stay where they are
    const top = element('thead');
    top.append(head);
    const rows = element('tbody');
    for (const { name, slot } of chosen) {
      const signal = indexOf(name);
      const row = element('tr');
      const cell = element('th');
      if (slot !== undefined) { cell.append(swatch(slot)); }
      const link = element(file.linked ? 'button' : 'span', name);
      if (file.linked) {
        link.title = texts.schematic;
        link.onclick = () => post({ type: 'goto', plot: plot.plot, name });
      }
      cell.append(link);
      row.append(cell);
      const read = (at) => {
        const values = cursors[at].values.get(signal);
        const td = element('td', values ? pair(values, signal) : '');
        if (values) { td.title = values.map(String).join(' · '); }
        row.append(td);
      };
      shown.forEach(read);
      if (both) {
        const [a, b] = [cursors.A.values.get(signal), cursors.B.values.get(signal)];
        row.append(element('td', a && b ? pair(b.map((v, i) => v - a[i]), signal) : ''));
      }
      if (cursors.pointer) { read('pointer'); }
      rows.append(row);
    }
    body.append(top, rows);
  }

  function say(name) {
    const { x, values } = cursors[name];
    $('said').textContent = `${name}: ${written(x, unitOf(plot.axis), 9)}. ${chosen.map((c) => {
      const signal = indexOf(c.name);
      return values.has(signal) ? `${c.name} ${pair(values.get(signal), signal)}` : '';
    }).filter(Boolean).join(', ')}`;
  }

  /** The mark of a signal in its colour, as it lies on its line. */
  function swatch(slot) {
    const sign = element('canvas', undefined, 'sign');
    const ratio = window.devicePixelRatio || 1;
    sign.width = 22 * ratio;
    sign.height = 12 * ratio;
    const g = sign.getContext('2d');
    g.scale(ratio, ratio);
    g.fillStyle = g.strokeStyle = style().colors[slot];
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(1, 6);
    g.lineTo(21, 6);
    g.stroke();
    mark(g, SHAPES[slot], 11, 6);
    g.fill();
    sign.setAttribute('aria-hidden', 'true');
    return sign;
  }

  // What the run measured

  function measures({ rows, cut = '' }) {
    $('measures').hidden = !rows.length;
    $('cut').textContent = cut;
    $('results').className = rows.some(({ of }) => of) ? '' : 'plain'; // Without a sweep there is no condition.
    $('rows').replaceChildren();
    $('rows').append(...rows.map(({ name, value, exact, analysis, of, more }) => {
      const row = element('tr');
      const head = element('th', name);
      head.scope = 'row';
      const number = element('td', value);
      if (exact !== undefined) { number.title = exact; }
      row.append(head, number, ...[analysis, of, more].map((text) => element('td', text)));
      return row;
    }));
  }

  // What was changed during the run

  function log({ changes: told, fresh, given, again }) {
    const news = fresh ? told.slice(changes.length) : [];
    changes = told;
    $('changes').hidden = !given && !changes.length;
    $('changed').hidden = !changes.length;
    $('copy').hidden = !given;
    $('again').hidden = !given || !again;
    logged();
    if (news.length) { $('said').textContent = news.map(({ at, text }) => `${at}: ${text}`).join('. '); }
    if (plot) { repaint(); }
  }

  /** The numbers are those of the marks in the panes. A change of this plot leads to its place. */
  function logged() {
    const box = $('log');
    box.replaceChildren();
    box.append(...changes.map(({ plot: number, time, at, text, restart }) => {
      const here = number === plot?.plot && !plot.lone;
      const words = [`${at}: ${text}`, ...(restart ? [file.texts.restarted] : []), ...(here || number === undefined ? [] : [fill(file.texts.elsewhere, number + 1)])].join(' · ');
      const row = element('li');
      const link = element(here ? 'button' : 'span', words);
      if (here) {
        link.title = file.texts.show;
        link.onclick = () => {
          const half = (view.end - view.begin) / 2;
          if (time < view.begin || time > view.end) { show(time - half, time + half); }
          place(active, time);
          pressed();
        };
      }
      row.append(link);
      return row;
    }));
  }

  // The list of signals

  function list() {
    const words = $('find').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const found = plot.signals.filter(({ name }) => words.every((word) => name.toLowerCase().includes(word)));
    const box = $('list');
    box.replaceChildren();
    for (const { name } of found.slice(0, LISTED)) {
      const slot = chosen.find((c) => c.name === name)?.slot;
      const label = element('label');
      const check = element('input');
      check.type = 'checkbox';
      check.checked = slot !== undefined;
      check.onchange = () => { if (!choose(name, check.checked)) { check.checked = false; } };
      label.append(check, element('span', name));
      label.title = name;
      box.append(label);
    }
    $('found').textContent = !found.length ? file.texts.noMatch
      : found.length > LISTED ? fill(file.texts.listed, LISTED, found.length) : '';
  }

  /** Show or hide a signal. Its colour belongs to it as long as it is shown. */
  function choose(name, on) {
    const at = chosen.findIndex((c) => c.name === name);
    if (on === at >= 0) { return true; }
    if (on) {
      const slot = SHAPES.findIndex((_, i) => !chosen.some((c) => c.slot === i));
      if (slot < 0) {
        note(fill(file.texts.most, MOST));
        return false;
      }
      chosen.push({ name, slot });
    } else {
      chosen.splice(at, 1);
    }
    refresh();
    return true;
  }

  /** A remark on the last request. With `record` another run can fulfil it. */
  function note(text, record = false) {
    $('note').textContent = text;
    $('record').hidden = !record;
    if (text) { $('said').textContent = text; }
  }

  function refresh() {
    const nothing = !plot.points ? file.texts.noPoints : !chosen.length && !plot.lone ? file.texts.none : '';
    $('notice').hidden = !nothing;
    $('notice').textContent = nothing;
    canvas.hidden = !!nothing || plot.lone;
    $('more').textContent = '';
    note('');
    table();
    again_();
    read();
  }

  // Plots

  /** Signals by the names that the netlist gives them: the first group of which the plot has one. */
  function add({ groups, record }) {
    note('');
    const known = groups.map((names) => names.filter((name) => indexOf(name) !== undefined)).find((names) => names.length) ?? [];
    if (plot.lone && known.length) {
      // A requested parameter can come after the first 200 signals.
      const first = known.map((name) => plot.signals[indexOf(name)].name);
      chosen = [...new Set([...first, ...chosen.map((c) => c.name)])].slice(0, MOST_ROWS).map((name) => ({ name }));
      table();
      values();
      $('bottom').scrollTop = 0;
    } else if (!plot.lone) {
      known.forEach((name) => choose(plot.signals[indexOf(name)].name, true));
    }
    list();
    if (known.length && view && !round) { report(); } // All of them were shown already.
    if (!known.length && groups.length) {
      const [name] = groups[0];
      note(fill(name.startsWith('i(') ? file.texts.unrecorded : file.texts.missing, name), record && !plot.complex);
    }
  }

  function pressed() {
    for (const name of ['A', 'B']) {
      const button = $(name === 'A' ? 'cursorA' : 'cursorB');
      button.setAttribute('aria-pressed', String(!!(cursors[name] || wanted[name] || asking[name] && !gone[name])));
      if (name === active) { button.setAttribute('data-active', ''); } else { button.removeAttribute('data-active'); }
    }
  }

  /** The buttons for a run that goes on, and where it stands. */
  function control({ state, plot: number, stop, text, failureId, canRetry }) {
    const before = run?.state;
    const all = view && view.begin === whole.begin && view.end === whole.end;
    const moved = state && run && plot?.points && !plot.lone && number === plot.plot && number === run.plot && stop !== run.stop;
    run = state && { state, plot: number, stop, text, failureId, canRetry };
    if (moved) { // Another TSTOP
      const { begin, end } = view;
      everything();
      if (!all && begin < whole.end) { view = { ...view, begin, end: Math.min(end, whole.end) }; }
      read();
    }
    $('run').hidden = !run;
    if (!run) { return; }
    const still = state === 'paused';
    const focus = document.activeElement;
    $('resume').hidden = !still;
    $('pause').hidden = still;
    if (focus === $(still ? 'pause' : 'resume')) { $(still ? 'resume' : 'pause').focus(); } // One takes the place of the other.
    $('resume').disabled = !!failureId;
    $('retry').hidden = !failureId;
    $('retry').disabled = !canRetry;
    $('pause').disabled = state !== 'running';
    for (const id of ['step', 'until', 'pace', 'set', 'stop']) { $(id).disabled = state === 'ended' || (!!failureId && (id === 'step' || id === 'until')); }
    $('state').textContent = text;
    if (state !== before) { $('said').textContent = text; }
  }

  const order = (action) => {
    if (run?.failureId && ['run', 'step', 'until', 'pause'].includes(action)) { return; }
    if (action === 'retry' && !run?.canRetry) { return; }
    post({ type: 'control', action, ...(run?.failureId ? { failureId: run.failureId } : {}) });
  };

  /** The run has computed more points, or has begun another analysis. */
  function grow(plots) {
    const last = plot && plot.plot === file.plots.length - 1;
    for (const { plot: number, ...info } of plots) { file.plots[number] = info; }
    options();
    const mine = plots.find((p) => p.plot === plot?.plot);
    if (mine) {
      plot.points = mine.points;
      counts();
      read();
    }
    // The panel goes along with the run unless something is being looked at in this plot.
    const next = plots.at(-1);
    if (last && next.plot > plot.plot && next.axis && !cursors.A && !cursors.B && view?.begin === whole?.begin && view?.end === whole?.end) {
      post({ type: 'plot', plot: next.plot });
    }
  }

  function counts() {
    const rest = plot.promised === undefined ? '' : ` · ${plot.promised ? fill(file.texts.cut, plot.promised) : file.texts.unfinished}`;
    $('counts').textContent = (plot.lone ? fill(file.texts.signals, plot.total) : fill(file.texts.counts, plot.points, plot.total)) + rest;
  }

  /** The choice of plots */
  function options() {
    const box = $('plots');
    file.plots.forEach(({ name, points, axis }, i) => {
      const option = box.children[i] ?? box.appendChild(element('option'));
      option.value = String(i);
      option.textContent = `${i + 1} · ${name}${axis ? ` · ${fill(file.texts.points, points)}` : ''}`;
    });
    box.disabled = file.plots.length < 2;
  }

  function open(answer) {
    plot = { ...file.plots[answer.plot], ...answer, axis: file.plots[answer.plot].axis ?? { name: '', kind: '' }, lone: !file.plots[answer.plot].axis };
    for (const key of ['low', 'high', 'positive']) { plot[key] = answer[key] === undefined ? undefined : numbers(answer[key])[0]; }
    plot.index = new Map(plot.signals.map(({ name }, i) => [name.toLowerCase(), i]));
    traces.clear();
    for (const name of ['A', 'B', 'pointer']) { delete cursors[name]; delete wanted[name]; asking[name] = gone[name] = false; }
    round = undefined;
    active = 'A';
    $('plots').value = String(plot.plot);
    counts();
    $('logx').setAttribute('aria-pressed', String(!!plot.log));
    $('form').hidden = !plot.complex;
    for (const id of ['cursorA', 'cursorB', 'in', 'out', 'fit', 'split', 'logy']) { $(id).disabled = plot.lone || !plot.points; }
    $('logx').disabled = !!run || plot.lone || !plot.points || !(plot.low > 0 || plot.positive > 0);
    const kept = chosen.filter(({ name }) => indexOf(name) !== undefined);
    chosen = kept;
    if (plot.lone) {
      chosen = plot.signals.slice(0, MOST_ROWS).map(({ name }) => ({ name }));
    } else {
      chosen = chosen.filter(({ slot }) => slot !== undefined);
      if (!chosen.length) {
        const first = plot.signals.filter(({ kind }) => kind === 'voltage');
        chosen = (first.length ? first : plot.signals).slice(0, 4).map(({ name }, slot) => ({ name, slot }));
      }
      if (plot.points) { everything(); }
    }
    $('main').hidden = plot.lone && plot.points;
    if (plot.lone && plot.points) { $('bottom').classList.add('alone'); } else { $('bottom').classList.remove('alone'); }
    $('signals').hidden = plot.lone;
    const before = stay?.plot === plot.plot && !plot.lone && plot.points ? stay : undefined;
    stay = undefined;
    if (before?.view) {
      const [begin, end] = [Math.max(whole.begin, before.view.begin), Math.min(whole.end, before.view.end)];
      if (begin < end) { view = { ...view, begin, end }; } // Otherwise the run ended before this range.
    }
    list();
    logged();
    pressed();
    refresh();
    if (before) {
      active = before.active;
      before.cursors.forEach(({ name, x, branch }) => place(name, x, { branch }));
      pressed();
    }
    if (plot.lone) { values(); }
  }

  /** The values of an operating point, which has no axis. */
  function values() {
    if (!plot.points) { return; }
    const all = chosen.map((c) => indexOf(c.name));
    for (let i = 0; i < all.length; i += 64) {
      post({ type: 'at', cursor: 'point', plot: plot.plot, signals: all.slice(i, i + 64), parts: parts(), x: packed(0), branch: 0 });
    }
  }

  function point({ signals, values: found }) {
    const rows = $('values').children[1].children;
    signals.forEach((signal, i) => {
      const row = rows[chosen.findIndex((c) => indexOf(c.name) === signal)];
      if (!row || row.children.length > 1) { return; } // Another selection can rebuild the table during a read.
      const own = found.map((v) => numbers(v)[i]);
      const td = element('td', pair(own, signal));
      td.title = own.map(String).join(' · ');
      row.append(td);
    });
    post({ type: 'drawn', plot: plot.plot, signals: signals.map((s) => plot.signals[s].name) });
  }

  function start(message) {
    stay = message.keep && plot && view ? { plot: plot.plot, active, view: view.begin === whole.begin && view.end === whole.end ? undefined : view,
      cursors: ['A', 'B'].filter((name) => cursors[name]).map((name) => ({ name, x: cursors[name].x, branch: cursors[name].branch })) } : undefined;
    file = message;
    request = message.request;
    plot = undefined;
    if (message.fresh) { chosen = []; }
    $('plots').replaceChildren();
    options();
    $('notes').hidden = !file.notes.length;
    $('notes').textContent = file.notes.join(' ');
    canvas.hidden = true;
    $('header').hidden = !file.plots.length;
    $('main').hidden = $('notice').hidden = false;
    $('notice').textContent = file.error ?? (file.plots.length ? file.texts.reading : file.texts.noPlots);
    for (const id of ['signals', 'bottom']) { $(id).hidden = !file.plots.length; }
    for (const button of document.querySelectorAll('.tools button')) { button.disabled = true; }
    if (file.plots.length) { post({ type: 'plot', plot: Math.min(message.plot ?? 0, file.plots.length - 1) }); }
  }

  // Events

  addEventListener('message', ({ data }) => {
    if (data.type === 'show') { start(data); return; }
    if (data.type === 'stale') {
      $('stale').hidden = !data.text;
      $('why').textContent = data.text ?? '';
      return;
    }
    if (data.request !== request) { return; }
    if (data.type === 'run') { control(data); return; }
    if (data.type === 'changes') { log(data); return; }
    if (data.type === 'measures') { measures(data); return; }
    if (data.type === 'grow') { grow(data.plots); return; }
    if (data.type === 'plot') { open(data); }
    if (data.type === 'failed') {
      $('stale').hidden = false;
      $('why').textContent = data.text;
      round = undefined;
      for (const name of Object.keys(asking)) { asking[name] = gone[name] = false; }
    }
    if (!plot || data.plot !== plot.plot) { return; }
    if (data.type === 'data') { take(data); }
    if (data.type === 'done') { done(); }
    if (data.type === 'at') { if (data.cursor === 'point') { point(data); } else { placed(data); pressed(); } }
    if (data.type === 'add') { add(data); }
  });

  let drag;
  let hovering = false;
  const inside = (event) => {
    const box = canvas.getBoundingClientRect();
    const { left, right } = across(view, box.width);
    return Math.min(right, Math.max(left, event.clientX - box.left));
  };
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !view) { return; }
    canvas.setPointerCapture(event.pointerId);
    drag = { x: inside(event), last: inside(event), moved: false, choose: event.shiftKey };
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!view) { return; }
    const x = inside(event);
    if (!drag) {
      hovering = true;
      place('pointer', across(view, canvas.clientWidth).value(x), { branch: cursors[active]?.branch ?? 0 });
      return;
    }
    if (!drag.moved && Math.abs(x - drag.x) < 4) { return; }
    drag.moved = true;
    if (drag.choose) {
      const band = $('band');
      band.hidden = false;
      band.style.left = `${Math.min(x, drag.x)}px`;
      band.style.width = `${Math.abs(x - drag.x)}px`;
    } else {
      pan(drag.last - x);
    }
    drag.last = x;
  });
  canvas.addEventListener('pointerup', (event) => {
    if (!drag) { return; }
    const { value } = across(view, canvas.clientWidth);
    const x = inside(event);
    if (!drag.moved) { place(active, value(x)); } else if (drag.choose) { show(value(Math.min(x, drag.x)), value(Math.max(x, drag.x))); }
    $('band').hidden = true;
    drag = undefined;
  });
  canvas.addEventListener('pointercancel', () => { drag = undefined; $('band').hidden = true; });
  canvas.addEventListener('pointerleave', () => {
    hovering = false;
    delete wanted.pointer;
    if (cursors.pointer) { delete cursors.pointer; table(); repaint(); }
  });
  canvas.addEventListener('wheel', (event) => {
    if (!view) { return; }
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      zoom(Math.exp(-event.deltaY / 200), inside(event));
    } else if (event.deltaX || event.shiftKey) { // The other way scrolls the panes, if they are higher than the panel.
      event.preventDefault();
      pan(event.deltaX || event.deltaY);
    }
  }, { passive: false });
  canvas.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || !view) { return; }
    const width = canvas.clientWidth;
    const act = {
      ArrowLeft: () => step(-1, event.shiftKey), ArrowRight: () => step(1, event.shiftKey),
      ArrowUp: () => curve(-1), ArrowDown: () => curve(1),
      Home: () => place(active, -Infinity), End: () => place(active, Infinity),
      PageUp: () => pan(-width / 2), PageDown: () => pan(width / 2),
      '+': () => zoom(1.5), '=': () => zoom(1.5), '-': () => zoom(1 / 1.5), 0: () => show(whole.begin, whole.end),
      a: () => toggle('A'), b: () => toggle('B'),
      ...(run ? { ' ': () => order(run.state === 'paused' ? 'run' : 'pause'), s: () => order('step') } : {}),
      Escape: () => { leave('A'); leave('B'); active = 'A'; table(); pressed(); repaint(); },
    }[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (act) {
      event.preventDefault();
      act();
    }
  });
  /** Of a nested sweep. */
  function curve(by) {
    const at = cursors[active];
    if (at && plot.branches > 1) { place(active, at.x, { branch: Math.min(plot.branches - 1, Math.max(0, at.branch + by)) }); }
  }

  const flip = (id) => {
    const on = $(id).getAttribute('aria-pressed') !== 'true';
    $(id).setAttribute('aria-pressed', String(on));
    return on;
  };
  for (const [id, action] of [['resume', 'run'], ['retry', 'retry'], ['pause', 'pause'], ['step', 'step'], ['until', 'until'], ['pace', 'pace'], ['set', 'set'], ['stop', 'stop']]) {
    $(id).onclick = () => order(action);
  }
  $('plots').onchange = () => post({ type: 'plot', plot: Number($('plots').value) });
  $('find').addEventListener('input', () => { if (plot) { list(); } });
  $('cursorA').onclick = () => { if (plot) { toggle('A'); } };
  $('cursorB').onclick = () => { if (plot) { toggle('B'); } };
  $('in').onclick = () => zoom(1.5);
  $('out').onclick = () => zoom(1 / 1.5);
  $('fit').onclick = () => { if (view) { show(whole.begin, whole.end); } };
  $('split').onclick = () => { split = flip('split'); repaint(); };
  $('logy').onclick = () => { logY = flip('logy'); repaint(); };
  $('logx').onclick = () => {
    flip('logx');
    if (plot?.points) { everything(); read(); }
  };
  $('form').onchange = () => { form = $('form').value; traces.clear(); refresh(); };
  $('again').onclick = () => post({ type: 'again' });
  $('record').onclick = () => post({ type: 'record' });
  $('copy').onclick = () => post({ type: 'copy' });
  $('reload').onclick = () => post({ type: 'reload' });
  let size;
  new ResizeObserver(() => {
    const { width, height } = $('view').getBoundingClientRect();
    if (size?.width !== width) { size = { width, height }; read(); } else if (size.height !== height) { size.height = height; repaint(); }
  }).observe($('view'));
  // Another colour theme
  new MutationObserver(() => { if (plot) { table(); repaint(); if (plot.lone) { values(); } } }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

  vscode.postMessage({ type: 'ready' });
})();
