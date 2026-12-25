// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// How long Chrome needs to paint three dense waveforms, as one line and as bars: node measure/paint.js
'use strict';
const { browse } = require('./chrome.js');

async function main() {
  const canvas = document.querySelector('canvas');
  const g = canvas.getContext('2d');
  const painted = () => new Promise((go) => requestAnimationFrame(() => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => go(performance.now()); port2.postMessage(0); }));
  const [low, high] = [(c) => 60 + 50 * Math.sin(c * 0.37), (c) => 150 + 40 * Math.cos(c * 0.23)];
  const ways = {
    line(top) {
      g.beginPath();
      for (let c = 0; c < 1328; c++) { for (const [x, y] of [[0, 100], [0.5, high(c)], [0.5, low(c)], [1, 100]]) { g.lineTo(64 + c + x, top + y); } }
      g.stroke();
    },
    bars(top) { for (let c = 0; c < 1328; c++) { g.fillRect(64 + c, top + low(c), 1, high(c) - low(c)); } },
  };
  const result = {};
  for (const [name, way] of Object.entries(ways)) {
    const times = [];
    for (let i = 0; i < 30; i++) {
      const start = await painted();
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.strokeStyle = g.fillStyle = '#2f66b0';
      g.lineWidth = 1.4;
      for (const top of [0, 230, 460]) { way(top); }
      await painted();
      times.push(+(await painted() - start).toFixed(1)); // A slow paint delays the frame after it.
    }
    result[name] = times;
  }
  return result;
}

browse({ body: '<canvas width="1400" height="700"></canvas>', scripts: [], main, answer: () => null }).then((result) => console.log(JSON.stringify(result)));
