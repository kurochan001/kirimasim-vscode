// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Draws the answer of the service on a canvas: one pane for each signal over one axis of time.
(function (root) {
  'use strict';

  const LEFT = 64;
  const BOTTOM = 20;
  const COLORS = ['#2f66b0', '#b3402f', '#3c7a4a', '#8a5a00'];

  const numbers = (text) => {
    const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    return new Float64Array(bytes.buffer);
  };

  /** Round steps for an axis: 1, 2 or 5 times a power of ten. */
  function ticks(low, high, count) {
    const raw = (high - low) / count;
    if (!(raw > 0)) { return [low]; }
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].find((m) => m * power >= raw) * power;
    const first = Math.ceil(low / step);
    return Array.from({ length: Math.max(0, Math.floor(high / step + 1e-9) - first + 1) }, (_, i) => (first + i) * step);
  }

  const UNITS = [[1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p'], [1e-15, 'f']];
  function label(value, unit) {
    if (value === 0) { return '0'; }
    const [scale, prefix] = UNITS.find(([s]) => Math.abs(value) >= s * 0.9999) ?? UNITS.at(-1);
    return `${+(value / scale).toPrecision(4)} ${prefix}${unit}`;
  }

  function draw(canvas, answer, signals) {
    const g = canvas.getContext('2d');
    const { width, height } = canvas;
    const { begin, end, exact } = answer;
    const time = numbers(answer.time);
    const plot = width - LEFT - 8;
    const x = (t) => LEFT + (t - begin) / (end - begin || 1) * plot;
    const pane = (height - BOTTOM) / signals.length;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, width, height);
    g.font = '11px system-ui';
    const extremes = signals.map((name, s) => {
      const values = numbers(answer.values[s]);
      let [low, high] = [Infinity, -Infinity];
      for (const v of values) { if (v < low) { low = v; } if (v > high) { high = v; } }
      // A signal that only differs by rounding is a flat line. Its axis then covers a millionth of the value.
      const room = Math.max((high - low) * 0.06, Math.abs(high) * 1e-6) || 0.06;
      const [bottom, top] = [low - room, high + room];
      const y = (v) => s * pane + 6 + (top - v) / (top - bottom) * (pane - 12);
      g.strokeStyle = '#e3e9ed';
      g.fillStyle = '#5b6f7c';
      g.lineWidth = 1;
      g.beginPath();
      for (const v of ticks(bottom, top, 4)) {
        g.moveTo(LEFT, Math.round(y(v)) + 0.5);
        g.lineTo(width - 8, Math.round(y(v)) + 0.5);
        g.fillText(label(v, name[0] === 'i' ? 'A' : 'V'), 4, y(v) + 4);
      }
      g.stroke();
      g.save();
      g.beginPath();
      g.rect(LEFT, s * pane, plot, pane);
      g.clip();
      g.strokeStyle = COLORS[s % COLORS.length];
      g.lineWidth = 1.4;
      g.beginPath();
      if (exact) {
        for (let i = 0; i < time.length; i++) { g.lineTo(x(time[i]), y(values[i])); }
      } else {
        // One bar for each column, from its smallest to its largest value and to the last value of the column before.
        // A line through the same values took four times as long to paint without a graphics processor.
        g.fillStyle = COLORS[s % COLORS.length];
        for (let c = 0, before; c < time.length / 2; c++) {
          const px = Math.floor(x(time[2 * c]));
          let [top, bottom] = [y(values[4 * c + 2]), y(values[4 * c + 1])];
          if (before && px <= before.px + 1) {
            [top, bottom] = [Math.min(top, before.y), Math.max(bottom, before.y)];
          } else if (before) {
            g.moveTo(before.px + 0.5, before.y);
            g.lineTo(px + 0.5, y(values[4 * c]));
          }
          g.fillRect(px, top - 0.7, 1, bottom - top + 1.4);
          before = { px: Math.floor(x(time[2 * c + 1])), y: y(values[4 * c + 3]) };
          if (before.px > px + 1) { g.fillRect(px, top - 0.7, before.px - px, bottom - top + 1.4); }
        }
      }
      g.stroke();
      g.restore();
      g.fillStyle = COLORS[s % COLORS.length];
      g.fillText(name, LEFT + 6, s * pane + 16);
      return [low, high];
    });
    g.fillStyle = '#5b6f7c';
    for (const t of ticks(begin, end, 8)) { g.fillText(label(t, 's'), x(t) - 12, height - 5); }
    return extremes;
  }

  /** The number of columns that a canvas shows. */
  const columns = (canvas) => canvas.width - LEFT - 8;

  const api = { draw, columns, ticks, label, numbers };
  if (typeof module === 'object') { module.exports = api; } else { root.spiceWaves = api; }
})(typeof self === 'object' ? self : this);
