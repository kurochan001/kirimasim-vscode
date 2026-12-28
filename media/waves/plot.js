// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Draws panes of traces over one axis on a canvas. The answers of the service hold every computed point of
// the range, or the first, smallest, largest and last value of each column of pixels.
(function (root) {
  'use strict';

  const { ticks, logTicks, labels } = typeof module === 'object' ? require('./scale.js') : root.waveScale;
  const LEFT = 76;
  const RIGHT = 12;
  const BOTTOM = 22;
  const HEAD = 20; // of a pane, with its names
  const DECADES = 15; // below the largest value, on a logarithmic axis of values
  const SHAPES = ['circle', 'square', 'up', 'diamond', 'down', 'cross', 'plus', 'bar'];

  /** From the axis to pixels and back. */
  function across(view, width) {
    const { begin, end, log } = view;
    const plot = Math.max(1, width - LEFT - RIGHT);
    const of = log ? Math.log : (v) => v;
    const [a, b] = [of(begin), of(end)];
    return { plot, left: LEFT, right: LEFT + plot,
      x: (value) => LEFT + (of(value) - a) / (b - a) * plot,
      value: (x) => { const v = a + (x - LEFT) / plot * (b - a); return log ? Math.exp(v) : v; } };
  }

  /** What is drawn of a value on a logarithmic axis: its size, whatever its sign. */
  const sizes = (low, high) => low > 0 || high < 0 ? [Math.min(Math.abs(low), Math.abs(high)), Math.max(Math.abs(low), Math.abs(high))]
    : [0, Math.max(-low, high)];

  /** The smallest and largest value that is seen. A line that leaves the range counts up to its edge. */
  function extent(trace, view, log) {
    let [low, high, least] = [Infinity, -Infinity, Infinity];
    const take = (a, b) => {
      if (!(a <= b)) { return; } // No numbers
      const [p, q] = log ? sizes(a, b) : [a, b];
      low = Math.min(low, p);
      high = Math.max(high, q);
      if (p > 0) { least = Math.min(least, p); } else if (log && q > 0) { least = Math.min(least, q); }
    };
    const of = view.log ? Math.log : (v) => v;
    const inside = (v) => v >= view.begin && v <= view.end;
    for (const { exact, x, values } of trace.branches) {
      if (!exact) {
        for (let i = 1; i < values.length; i += 4) { take(values[i], values[i + 1]); }
        continue;
      }
      for (let i = 0; i < x.length; i++) {
        if (inside(x[i])) { take(values[i], values[i]); }
        if (i && Number.isFinite(values[i] - values[i - 1]) && x[i] !== x[i - 1]) {
          for (const edge of [view.begin, view.end]) {
            if ((x[i - 1] - edge) * (x[i] - edge) < 0) {
              const v = values[i - 1] + (values[i] - values[i - 1]) * (of(edge) - of(x[i - 1])) / (of(x[i]) - of(x[i - 1]));
              take(v, v);
            }
          }
        }
      }
    }
    return { low, high, least };
  }

  /** The range of a pane, with some room. */
  function range(traces, view, log) {
    const all = traces.map((trace) => extent(trace, view, log));
    let low = Math.min(...all.map((e) => e.low));
    let high = Math.max(...all.map((e) => e.high));
    if (!(low <= high)) { return log ? [0.1, 1] : [-1, 1]; }
    if (log) {
      if (!(high > 0)) { return [0.1, 1]; }
      low = Math.max(Math.min(...all.map((e) => e.least)), high * 10 ** -DECADES);
      const room = Math.max((high / low) ** 0.06, 1.05);
      return [low / room, high * room];
    }
    // Values that only differ by rounding are a flat line, which does not fill the pane.
    const size = Math.max(Math.abs(low), Math.abs(high));
    const room = (high - low > size * 1e-9 ? (high - low) * 0.06 : size * 0.05) || 1;
    return [low - room, high + room];
  }

  function mark(g, shape, x, y, size = 4) {
    g.beginPath();
    const corners = { square: [[-1, -1], [1, -1], [1, 1], [-1, 1]], up: [[0, -1.2], [1.1, 0.9], [-1.1, 0.9]], down: [[0, 1.2], [1.1, -0.9], [-1.1, -0.9]],
      diamond: [[0, -1.3], [1.3, 0], [0, 1.3], [-1.3, 0]], bar: [[-1.4, -0.6], [1.4, -0.6], [1.4, 0.6], [-1.4, 0.6]],
      plus: [[-0.4, -1.3], [0.4, -1.3], [0.4, -0.4], [1.3, -0.4], [1.3, 0.4], [0.4, 0.4], [0.4, 1.3], [-0.4, 1.3], [-0.4, 0.4], [-1.3, 0.4], [-1.3, -0.4], [-0.4, -0.4]] };
    corners.cross = corners.plus.map(([a, b]) => [(a - b) * 0.75, (a + b) * 0.75]);
    if (shape === 'circle') { g.arc(x, y, size, 0, 2 * Math.PI); } else {
      corners[shape].forEach(([a, b], i) => i ? g.lineTo(x + a * size, y + b * size) : g.moveTo(x + a * size, y + b * size));
      g.closePath();
    }
  }

  /** One trace in its pane. `x` and `y` lead to pixels, `y` to undefined where there is no value. */
  function line(g, trace, x, y, { left, right, top, bottom, color, surface, shape, lit, offset }) {
    g.save();
    g.beginPath();
    g.rect(left, top, right - left, bottom - top);
    g.clip();
    g.strokeStyle = g.fillStyle = color;
    g.lineJoin = 'round';
    const spots = [];
    for (const { branch, exact, x: at, values } of trace.branches) {
      const wide = lit === undefined || trace.branches.length === 1 || branch === lit;
      g.lineWidth = wide ? 2 : 1;
      g.globalAlpha = wide ? 1 : 0.6;
      let next = left + offset;
      const spot = (px, py) => {
        if (px >= next && py !== undefined && (lit === undefined || branch === lit || trace.branches.length === 1)) {
          spots.push([px, py]);
          next = px + 170;
        }
      };
      g.beginPath();
      if (exact) {
        let open = false;
        const dots = at.length > 1 && (right - left) / at.length > 14;
        for (let i = 0; i < at.length; i++) {
          const v = y(values[i]);
          const px = x(at[i]);
          if (v === undefined) { open = false; continue; }
          if (open) { g.lineTo(px, v); } else { g.moveTo(px, v); }
          if (!open && (i + 1 === at.length || y(values[i + 1]) === undefined)) { g.rect(px - 1, v - 1, 2, 2); } // A point on its own
          if (dots) { g.moveTo(px + 1.5, v); g.arc(px, v, 1.5, 0, 2 * Math.PI); g.moveTo(px, v); }
          open = true;
          spot(px, v);
        }
        g.stroke();
      } else {
        // One bar for each column, from its smallest to its largest value and to where the column before ended.
        const half = g.lineWidth / 2;
        let before;
        for (let c = 0; c < at.length / 2; c++) {
          const [from, to] = [Math.min(x(at[2 * c]), x(at[2 * c + 1])), Math.max(x(at[2 * c]), x(at[2 * c + 1]))];
          const [first, lowest, highest, last] = [0, 1, 2, 3].map((k) => values[4 * c + k]);
          let [upper, lower] = y.span(lowest, highest);
          if (upper === undefined) { before = undefined; continue; }
          const start = y(first);
          if (before && start !== undefined) {
            if (Math.abs(from - before.px) <= 1.5) {
              upper = Math.min(upper, before.y);
              lower = Math.max(lower, before.y);
            } else {
              g.moveTo(before.px, before.y);
              g.lineTo(from, start);
            }
          }
          g.fillRect(from - half, upper - half, to - from + 2 * half, lower - upper + 2 * half); // As thick as a line, also where it is steep
          const finish = y(last);
          before = finish === undefined ? undefined : { px: to, y: finish };
          spot(to, finish);
        }
        g.stroke();
      }
    }
    g.globalAlpha = 1;
    g.lineWidth = 2;
    for (const [px, py] of spots) { // A ring in the colour of the surface keeps a mark apart from what it lies on.
      mark(g, shape, px, py);
      g.strokeStyle = surface;
      g.stroke();
      g.fill();
    }
    g.restore();
  }

  /** The place of a value in a pane. */
  function upward([low, high], top, bottom, log) {
    const of = log ? Math.log : (v) => v;
    const [a, b] = [of(low), of(high)];
    const place = (v) => bottom - (of(v) - a) / (b - a) * (bottom - top);
    const y = (v) => {
      if (!Number.isFinite(v)) { return undefined; }
      if (!log) { return place(v); }
      return v ? place(Math.abs(v)) : undefined;
    };
    y.span = (lowest, highest) => {
      if (!(lowest <= highest)) { return [undefined, undefined]; }
      if (!log) { return [place(highest), place(lowest)]; }
      const [p, q] = sizes(lowest, highest);
      return q ? [place(q), p ? place(p) : bottom] : [undefined, undefined];
    };
    return y;
  }

  /** `panes` hold traces with a name, a slot for colour and shape, and their branches. Returns the place of each pane. */
  function draw(canvas, { width, height, ratio, view, unit, panes, cursors, changes = [], style, branch }) {
    const g = canvas.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.fillStyle = style.surface;
    g.fillRect(0, 0, width, height);
    g.font = style.font;
    g.textBaseline = 'middle';
    const { x, left, right } = across(view, width);
    const each = (height - BOTTOM) / Math.max(1, panes.length);
    const marks = (view.log ? logTicks : ticks)(view.begin, view.end, Math.max(2, Math.floor((right - left) / 95)));
    const places = panes.map(({ traces, unit: own, log, title }, i) => {
      const [top, bottom] = [i * each + HEAD, (i + 1) * each - 6];
      const [low, high] = range(traces, view, log);
      const y = upward([low, high], top, bottom, log);
      const rows = (log ? logTicks : ticks)(low, high, Math.max(2, Math.floor((bottom - top) / 34)));
      g.strokeStyle = style.grid;
      g.lineWidth = 1;
      g.beginPath();
      for (const v of marks) { const px = Math.round(x(v)) + 0.5; g.moveTo(px, top); g.lineTo(px, bottom); }
      for (const v of rows) { const py = Math.round(y(v)) + 0.5; g.moveTo(left, py); g.lineTo(right, py); }
      g.stroke();
      g.fillStyle = style.secondary;
      g.textAlign = 'right';
      labels(rows, own).forEach((text, k) => g.fillText(text, left - 6, Math.min(bottom - 2, Math.max(top + 4, y(rows[k]))), left - 8));
      traces.forEach((trace, k) => line(g, trace, x, y, { left, right, top, bottom, color: style.colors[trace.slot], surface: style.surface,
        shape: SHAPES[trace.slot], lit: branch, offset: 30 + (k * 170 / traces.length) }));
      // The names stand over the pane, each with its mark. They wear the colour of text.
      g.textAlign = 'left';
      let px = left;
      if (title) {
        g.fillStyle = style.secondary;
        g.fillText(title, px, top - HEAD / 2);
        px += g.measureText(title).width + 14;
      }
      for (const { name, slot } of traces) {
        const wide = g.measureText(name).width + 28;
        if (px + wide > right && px > left) { g.fillStyle = style.text; g.fillText('…', px, top - HEAD / 2); break; }
        g.fillStyle = style.colors[slot];
        mark(g, SHAPES[slot], px + 5, top - HEAD / 2);
        g.fill();
        g.fillStyle = style.text;
        g.fillText(name, px + 14, top - HEAD / 2);
        px += wide;
      }
      return { top, bottom, y };
    });
    g.fillStyle = style.secondary;
    g.textAlign = 'center';
    labels(marks, unit).forEach((text, k) => {
      const room = g.measureText(text).width / 2;
      g.fillText(text, Math.min(width - room - 2, Math.max(left - 20, x(marks[k]))), height - BOTTOM / 2);
    });
    // Where something was changed during the run: a line of dots and dashes, and its number above the names of the cursors.
    let free = -Infinity;
    for (const { name, value } of changes) {
      const px = x(value);
      if (!(px >= left - 1 && px <= right + 1)) { continue; }
      g.strokeStyle = style.text;
      g.lineWidth = 1;
      g.setLineDash([8, 3, 2, 3]);
      g.beginPath();
      g.moveTo(px, 0);
      g.lineTo(px, height - BOTTOM);
      g.stroke();
      g.setLineDash([]);
      const half = g.measureText(name).width / 2 + 4;
      if (px - half < free) { continue; } // The list has the numbers that find no room.
      g.fillStyle = style.surface;
      g.fillRect(px - half, height - BOTTOM - 34, 2 * half, 14);
      g.strokeRect(px - half, height - BOTTOM - 34, 2 * half, 14);
      g.fillStyle = style.text;
      g.fillText(name, px, height - BOTTOM - 26.5);
      free = px + half + 2;
    }
    for (const { name, value, active, faint } of cursors) {
      const px = x(value);
      if (!(px >= left - 1 && px <= right + 1)) { continue; }
      g.strokeStyle = active ? style.focus : style.secondary;
      g.lineWidth = active ? 1.5 : 1;
      g.setLineDash(faint ? [2, 3] : name === 'B' ? [6, 3] : []);
      g.beginPath();
      g.moveTo(px, 0);
      g.lineTo(px, height - BOTTOM);
      g.stroke();
      g.setLineDash([]);
      if (name) {
        g.fillStyle = active ? style.focus : style.secondary;
        g.fillRect(px - 7, height - BOTTOM - 16, 14, 14);
        g.fillStyle = style.surface;
        g.fillText(name, px, height - BOTTOM - 8.5);
      }
    }
    return places;
  }

  const api = { draw, across, extent, range, upward, mark, SHAPES, LEFT, RIGHT, BOTTOM };
  if (typeof module === 'object') { module.exports = api; } else { root.wavePlot = api; }
})(typeof self === 'object' ? self : this);
