// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// A drawing as SVG text.
(function (root) {
  'use strict';

  const node = typeof module === 'object';
  const { GROUND } = node ? require('./sheet.js') : root.spiceSheet;
  const { short } = node ? require('./layout.js') : root.spiceLayout;
  const safe = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const n = (value) => Number(value.toFixed(1));

  function flag({ net, at: [x, y], side }, rails) {
    if (net === GROUND) {
      if (side === 'NORTH') { return `<path class="f" d="M${n(x)} ${n(y)}v-8M${n(x - 9)} ${n(y - 8)}h18M${n(x - 6)} ${n(y - 12)}h12M${n(x - 2)} ${n(y - 16)}h4"/>`; }
      const dx = side === 'WEST' ? -8 : side === 'EAST' ? 8 : 0;
      return `<path class="f" d="M${n(x)} ${n(y)}h${dx}v8M${n(x + dx - 9)} ${n(y + 8)}h18M${n(x + dx - 6)} ${n(y + 12)}h12M${n(x + dx - 2)} ${n(y + 16)}h4"/>`;
    }
    const name = safe(short(net));
    const kind = rails.has(net) ? 'r' : 'l';
    if (side === 'NORTH') { return `<path class="${kind}" d="M${n(x)} ${n(y)}v-8M${n(x - 9)} ${n(y - 8)}h18"/><text class="${kind}" x="${n(x)}" y="${n(y - 12)}" text-anchor="middle">${name}</text>`; }
    if (side === 'SOUTH') { return `<path class="${kind}" d="M${n(x)} ${n(y)}v8M${n(x - 9)} ${n(y + 8)}h18"/><text class="${kind}" x="${n(x)}" y="${n(y + 20)}" text-anchor="middle">${name}</text>`; }
    const sign = side === 'WEST' ? -1 : 1;
    return `<path class="${kind}" d="M${n(x)} ${n(y)}h${sign * 6}"/><text class="${kind}" x="${n(x + sign * 9)}" y="${n(y + 4)}" text-anchor="${sign < 0 ? 'end' : 'start'}">${name}</text>`;
  }

  const STYLE = 'path,polyline{fill:none;stroke:#1b2f3c;stroke-width:1.5}.w{stroke:#2f66b0}.r{stroke:#b3402f}.l{stroke:#2f66b0}'
    + 'text{font:11px system-ui,"Noto Sans CJK JP",sans-serif;fill:#1b2f3c;stroke:none}text.r{fill:#b3402f;stroke:none}text.l{fill:#2f66b0;stroke:none}circle{fill:#2f66b0}.v{fill:#5b6f7c}';

  function svg(drawing, rails) {
    const parts = [];
    for (const { points } of drawing.wires) { parts.push(`<polyline class="w" points="${points.map((p) => p.map(n).join()).join(' ')}"/>`); }
    for (const { x, y } of drawing.joints) { parts.push(`<circle cx="${n(x)}" cy="${n(y)}" r="2.6"/>`); }
    for (const s of drawing.symbols) {
      const turn = s.lying ? ` translate(0 ${s.lying}) rotate(-90)` : '';
      parts.push(`<path transform="translate(${n(s.x + s.at[0])} ${n(s.y + s.at[1])})${turn}" d="${s.path}"/>`);
      if (s.leads) { parts.push(`<path transform="translate(${n(s.x)} ${n(s.y)})" d="${s.leads}"/>`); }
      s.texts.forEach(({ text, at }, i) => parts.push(`<text${i ? ' class="v"' : ''} x="${n(s.x + at[0])}" y="${n(s.y + at[1])}">${safe(text)}</text>`));
      if (s.kind === 'box') {
        for (const p of s.pins) { parts.push(`<text class="v" x="${n(s.x + (p.side === 'WEST' ? s.inner[0] + 4 : s.inner[1] - 4))}" y="${n(p.at[1] + 4)}" text-anchor="${p.side === 'WEST' ? 'start' : 'end'}">${safe(short(p.name))}</text>`); }
      }
      for (const p of s.pins) { if (p.flag && s.kind !== 'port') { parts.push(flag(p, rails)); } }
    }
    drawing.notes.forEach(({ text }, i) => parts.push(`<text x="0" y="${n(drawing.height - (drawing.notes.length - 1 - i) * 14)}">${safe(text)}</text>`));
    const [w, h] = [Math.ceil(drawing.width) + 40, Math.ceil(drawing.height) + 40];
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -20 ${w} ${h}" width="${w}" height="${h}"><style>${STYLE}</style><rect x="-20" y="-20" width="${w}" height="${h}" fill="#fff"/>${parts.join('\n')}</svg>`;
  }

  if (node) { module.exports = { svg, flag }; } else { root.spiceSvg = { svg, flag }; }
})(typeof self === 'object' ? self : this);
