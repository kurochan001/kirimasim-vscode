// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Wires between symbols that the user placed. elkjs cannot route around fixed symbols, so each net is
// laid here on a grid, by the A* search with a price for each bend and each crossing. Nets may cross.
// They never touch otherwise, so that check.js and a reader can tell them apart. The same places always
// give the same wires: the work is limited by a count and not by a clock.
(function (root) {
  'use strict';

  const BEND = 3; // in steps of the grid
  const CROSS = 6;
  const BESIDE = 1; // for each step right beside another net, where no name fits between the two
  const EDGE = 6; // free steps around the drawing
  const TRIES = 6;
  /** Places visited for one drawing. A net for which nothing is left is named at its pins. */
  const LIMIT = 4_000_000;
  const REACH = 250_000; // places for one pin, so that a pin that is shut in does not use up everything
  const PATIENCE = 1_000_000; // the places after which no further try begins
  const SLICE = 12; // ms between two pauses, so that the page stays alive

  const DIRECTION = { EAST: 0, SOUTH: 1, WEST: 2, NORTH: 3 };

  /** States by their estimate, which is a small whole number and never falls during a search. Of equal ones the
      last comes first: it is the one that goes straight on. */
  class Queue {
    lists = [];
    at = 0;
    count = 0;

    clear() {
      for (let i = this.at; this.count; i++) { this.count -= this.lists[i].length; this.lists[i].length = 0; }
      this.at = Infinity;
    }

    push(estimate, state) {
      const { lists } = this;
      while (lists.length <= estimate) { lists.push([]); }
      lists[estimate].push(state);
      this.at = Math.min(this.at, estimate);
      this.count++;
    }

    pop() {
      while (!this.lists[this.at].length) { this.at++; }
      this.count--;
      return this.lists[this.at].pop();
    }
  }

  /**
   * `rects` are to be left free, and `nets` have the `pins` to join: their places `at` and the side that
   * each faces. Both are in steps of the grid, and pins lie on it. Gives for each net its lines, or
   * undefined where it found no way, and the work that it took.
   */
  async function route(rects, nets, { limit = LIMIT, pause = async () => {} } = {}) {
    if (!nets.length) { return { lines: [], work: 0 }; }
    const all = [...rects, ...nets.flatMap(({ pins }) => pins.map(({ at: [x, y] }) => [x, y, x, y]))];
    const left = Math.floor(Math.min(...all.map((r) => r[0]))) - EDGE;
    const top = Math.floor(Math.min(...all.map((r) => r[1]))) - EDGE;
    const width = Math.ceil(Math.max(...all.map((r) => r[2]))) + EDGE - left + 1;
    const size = width * (Math.ceil(Math.max(...all.map((r) => r[3]))) + EDGE - top + 1);
    const step = [1, width, -1, -width];
    const place = ([x, y]) => (y - top) * width + x - left;

    const blocked = new Uint8Array(size);
    for (const [x0, y0, x1, y1] of rects) {
      for (let y = Math.ceil(y0); y <= y1; y++) { blocked.fill(1, place([Math.ceil(x0), y]), place([Math.floor(x1), y]) + 1); }
    }
    for (let k = 0; k < size; k++) { if (k < width || k >= size - width || k % width === 0 || k % width === width - 1) { blocked[k] = 1; } } // the frame
    const facing = new Int8Array(size).fill(-1); // of the pin at a place
    for (const { pins } of nets) { for (const { at, side } of pins) { facing[place(at)] = DIRECTION[side]; } }

    // What is laid, as the number of the net and one: lines from left to right, lines up and down, and bends and ends
    const [level, upright, corner] = [new Int32Array(size), new Int32Array(size), new Int32Array(size)];
    // Of the search. A state is a place with the direction in which it was entered.
    const cost = new Float64Array(size * 4);
    const from = new Int32Array(size * 4);
    const seen = new Int32Array(size * 4);
    const done = new Int32Array(size * 4);
    const wanted = new Int32Array(size); // the pins that are still to be reached
    const reached = new Int32Array(size); // the pins and wires of the net so far
    const queue = new Queue();
    let round = 0;
    let work = 0;
    let begin = performance.now();

    /** The way from what is reached to the next pin, as states. */
    function search(tree, targets, mine) {
      round++;
      queue.clear();
      const end = Math.min(limit, work + REACH);
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const k of targets) {
        const [x, y] = [k % width, Math.floor(k / width)];
        [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
        wanted[k] = round;
      }
      const rest = (k) => {
        const [x, y] = [k % width, (k / width) | 0];
        return (x < x0 ? x0 - x : x > x1 ? x - x1 : 0) + (y < y0 ? y0 - y : y > y1 ? y - y1 : 0);
      };
      for (const k of tree) {
        reached[k] = round;
        for (let d = 0; d < 4; d++) {
          if (facing[k] >= 0 && facing[k] !== d) { continue; } // A wire leaves a pin on its side.
          const state = k * 4 + d;
          cost[state] = 0;
          from[state] = -1;
          seen[state] = round;
          queue.push(rest(k), state);
        }
      }
      while (queue.count) {
        const state = queue.pop();
        if (done[state] === round) { continue; }
        done[state] = round;
        if (++work > end) { return undefined; }
        const k = state >> 2;
        const d = state & 3;
        if (wanted[k] === round) { return state; }
        const start = from[state] < 0;
        const others = (level[k] && level[k] !== mine) || (upright[k] && upright[k] !== mine);
        for (let e = 0; e < 4; e++) {
          if (e === (d ^ 2) || (e !== d && (start || others))) { continue; } // No bend on another net
          const next = k + step[e];
          if (reached[next] === round || (corner[next] && corner[next] !== mine)) { continue; }
          if (facing[next] >= 0 ? wanted[next] !== round || (facing[next] ^ 2) !== e : blocked[next]) { continue; }
          const [along, across] = e & 1 ? [upright, level] : [level, upright];
          if ((along[next] && along[next] !== mine) || (along[k] && along[k] !== mine)) { continue; }
          let price = cost[state] + 1 + (e === d ? 0 : BEND) + (across[next] && across[next] !== mine ? CROSS : 0);
          for (const side of [next + step[e ^ 1], next - step[e ^ 1]]) { if (along[side] && along[side] !== mine) { price += BESIDE; } }
          const to = next * 4 + e;
          if (seen[to] !== round || price < cost[to]) {
            seen[to] = round;
            cost[to] = price;
            from[to] = state;
            queue.push(price + rest(next), to);
          }
        }
      }
      return undefined;
    }

    /** Join the pins of a net, beginning in their middle and with the nearest pin next. */
    function lay(net) {
      const pins = nets[net].pins.map(({ at }) => place(at));
      const mean = (of) => pins.reduce((sum, k) => sum + of(k), 0) / pins.length;
      const [mx, my] = [mean((k) => k % width), mean((k) => Math.floor(k / width))];
      const off = (k) => Math.abs(k % width - mx) + Math.abs(Math.floor(k / width) - my);
      const first = pins.reduce((a, b) => off(b) < off(a) ? b : a);
      const tree = new Set([first]);
      const targets = new Set(pins.filter((k) => k !== first));
      const lines = [];
      while (targets.size) {
        const end = search(tree, targets, net + 1);
        if (end === undefined) {
          for (const k of tree) { for (const laid of [level, upright, corner]) { if (laid[k] === net + 1) { laid[k] = 0; } } }
          return undefined;
        }
        const way = [];
        for (let state = end; state >= 0; state = from[state]) { way.push(state >> 2); }
        way.reverse();
        way.forEach((k, i) => {
          tree.add(k);
          const [before, after] = [i ? k - way[i - 1] : 0, i < way.length - 1 ? way[i + 1] - k : 0];
          for (const move of [before, after]) { if (move) { (Math.abs(move) === 1 ? level : upright)[k] = net + 1; } }
          if (before !== after) { corner[k] = net + 1; }
        });
        targets.delete(way[way.length - 1]);
        lines.push(way.filter((k, i) => !i || i === way.length - 1 || k - way[i - 1] !== way[i + 1] - k)
          .map((k) => [k % width + left, Math.floor(k / width) + top]));
      }
      return lines;
    }

    // Short nets first. A net that found no way goes first in the next try. One that finds none even while
    // nothing is laid is shut in by the symbols, and is not tried again.
    const extent = ({ pins }) => {
      const [xs, ys] = [pins.map((p) => p.at[0]), pins.map((p) => p.at[1])];
      return Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys);
    };
    const extents = nets.map(extent);
    let order = nets.map((_, i) => i).sort((a, b) => extents[a] - extents[b] || a - b);
    const shut = new Set();
    let best;
    let fewest = Infinity;
    for (let attempt = 0; attempt < TRIES && fewest && work <= Math.min(limit, PATIENCE); attempt++) {
      [level, upright, corner].forEach((a) => a.fill(0));
      const lines = new Array(nets.length).fill(undefined);
      const failed = [];
      let laid = 0;
      for (const net of order) {
        if (performance.now() - begin > SLICE) {
          await pause();
          begin = performance.now();
        }
        lines[net] = lay(net);
        if (lines[net]) { laid++; } else if (laid) { failed.push(net); } else { shut.add(net); }
      }
      if (failed.length < fewest) { best = lines; fewest = failed.length; }
      order = [...failed, ...order.filter((net) => !failed.includes(net) && !shut.has(net))];
    }
    return { lines: best, work };
  }

  const api = { route, LIMIT };
  if (typeof module === 'object') { module.exports = api; } else { root.spiceRoute = api; }
})(typeof self === 'object' ? self : this);
