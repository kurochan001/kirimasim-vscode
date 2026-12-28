// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Numbers of the waveform panel: how they arrive, the marks of an axis, and how a value is written.
(function (root) {
  'use strict';

  /** Doubles as the service sends them, without a detour through text. */
  function numbers(text) {
    const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    return new Float64Array(bytes.buffer);
  }

  const packed = (value) => btoa(String.fromCharCode(...new Uint8Array(new Float64Array([value]).buffer)));

  /** Round steps for an axis: 1, 2 or 5 times a power of ten. */
  function ticks(low, high, count) {
    const raw = (high - low) / count;
    if (!(raw > 0) || !Number.isFinite(raw)) { return [low]; }
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].find((m) => m * power >= raw * (1 - 1e-9)) * power;
    const first = Math.ceil(low / step - 1e-9);
    const marks = Array.from({ length: Math.max(0, Math.floor(high / step + 1e-9) - first + 1) }, (_, i) => (first + i) * step);
    return marks.length ? marks : [low];
  }

  /** Powers of ten, with 2 and 5 between them where there is room. */
  function logTicks(low, high, count) {
    const decades = Math.log10(high / low);
    if (!(decades > 0)) { return [low]; }
    if (decades < 1) { return ticks(low, high, count).filter((v) => v > 0); }
    const every = Math.max(1, Math.ceil(decades / count));
    const between = decades * 3 <= count ? [1, 2, 5] : [1];
    const marks = [];
    for (let e = Math.floor(Math.log10(low)); e <= Math.ceil(Math.log10(high)); e++) {
      if (e % every === 0) { marks.push(...between.map((m) => m * 10 ** e)); }
    }
    return marks.filter((v) => v >= low * (1 - 1e-9) && v <= high * (1 + 1e-9));
  }

  const PREFIXES = { '-18': 'a', '-15': 'f', '-12': 'p', '-9': 'n', '-6': 'µ', '-3': 'm', 0: '', 3: 'k', 6: 'M', 9: 'G', 12: 'T' };
  /** Units that take a prefix. Decibels and degrees do not. */
  const SCALED = new Set(['s', 'Hz', 'V', 'A', 'S', 'F']);

  /** A value with a prefix, such as `1.25 mV`, and as many digits as asked for. */
  function written(value, unit, digits = 6) {
    if (Number.isNaN(value)) { return '–'; }
    if (!Number.isFinite(value)) { return `${value < 0 ? '−' : ''}∞`; }
    const sign = value < 0 ? '−' : '';
    const size = Math.abs(value);
    const behind = unit === '' ? '' : unit === '°' ? unit : ` ${unit}`;
    if (!size) { return `0${behind}`; }
    if (!SCALED.has(unit)) {
      const text = +size.toPrecision(digits);
      return sign + (text >= 1e6 || text < 1e-4 ? text.toExponential().replace('e+', 'e').replace('e-', 'e−') : String(text)) + behind;
    }
    let power = Math.min(12, Math.max(-18, 3 * Math.floor(Math.log10(size) / 3 + 1e-12)));
    let text = +(size / 10 ** power).toPrecision(digits);
    if (text >= 1000 && power < 12) { // Rounding went up to the next prefix.
      power += 3;
      text = +(size / 10 ** power).toPrecision(digits);
    }
    return `${sign}${text >= 1e6 || text < 1e-4 ? text.toExponential().replace('e+', 'e').replace('e-', 'e−') : text} ${PREFIXES[power]}${unit}`;
  }

  /** The marks of an axis with one prefix and just enough digits to tell neighbours apart. */
  function labels(marks, unit) {
    const largest = Math.max(...marks.map(Math.abs));
    const step = marks.length > 1 ? Math.min(...marks.slice(1).map((v, i) => Math.abs(v - marks[i]))) : largest;
    const digits = step > 0 ? Math.min(15, Math.max(1, Math.ceil(Math.log10(largest / step) + 1e-9) + 1)) : 3;
    return marks.map((v) => written(Math.abs(v) < step * 1e-6 ? 0 : v, unit, marks.length > 1 ? digits : 4));
  }

  const UNITS = { time: 's', frequency: 'Hz', voltage: 'V', current: 'A', admittance: 'S', capacitance: 'F' };
  /** ngspice and kirimaspice name the kind of a variable. A sweep has the unit of its source. */
  function unitOf({ name, kind }) {
    return UNITS[kind.toLowerCase()] ?? (/^(v|v\(.*\)|v-sweep)$/i.test(name) || /^v/i.test(name) && /sweep/i.test(kind) ? 'V'
      : /^i/i.test(name) && /sweep/i.test(kind) ? 'A' : '');
  }

  const api = { numbers, packed, ticks, logTicks, written, labels, unitOf };
  if (typeof module === 'object') { module.exports = api; } else { root.waveScale = api; }
})(typeof self === 'object' ? self : this);
