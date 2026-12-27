// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Moves, turns and mirrors symbols of a drawing, with the pointer or a step at a time. While the pointer
// holds a symbol, it already stands where it would be put down: on the grid, beside the others. The first
// move of an automatic drawing keeps every other symbol where it is, on the nearest point of the grid.
// A symbol is meant by its number: the elements of the sheet first, then the ports.
(function (root) {
  'use strict';

  const node = typeof module === 'object';
  const { GRID, quarter, flip } = node ? require('./symbols.js') : root.spiceSymbols;
  const { plan } = node ? require('./layout.js') : root.spiceLayout;
  const { shapes, placesOf, nearest, free, REACH } = node ? require('./place.js') : root.spicePlace;

  /** `put` gets the new places of all symbols and the one that was moved. `canvas` tells where the pointer is. */
  function mover({ canvas, put, make }) {
    let shown; // the sheet with its drawing, and what is on the page for it
    let held; // by the pointer
    let moved = false; // since the pointer was pressed

    /** The shapes and the places of all symbols, once they are needed. */
    function scene() {
      if (!shown.places) {
        const { sheet, drawing } = shown;
        shown.places = placesOf(drawing, sheet);
        shown.all = shapes(sheet, shown.places, plan(sheet), new Set(drawing.lost));
        shown.flat = [...shown.places.elements, ...shown.places.ports];
      }
      return shown;
    }

    const others = (i) => {
      const { all, flat } = scene();
      return all.flatMap((shape, k) => shape && k !== i ? [{ shape, place: flat[k] }] : []);
    };

    /** The shape of a symbol that stands another way. */
    function standing(i, place) {
      const { sheet, places } = scene();
      const count = sheet.elements.length;
      const at = i < count ? { ...places, elements: places.elements.with(i, place) } : { ...places, ports: places.ports.with(i - count, place) };
      return { at, shape: shapes(sheet, at, plan(sheet), new Set(shown.drawing.lost))[i] };
    }

    function commit(i, place) {
      const old = scene().flat[i];
      if (old.x !== place.x || old.y !== place.y || old.turn !== place.turn || old.mirror !== place.mirror) { put(standing(i, place).at, i); }
    }

    function end() {
      if (!held) { return undefined; }
      const { g, guides, nets, place, i } = held;
      held = undefined;
      g.removeAttribute('transform');
      g.classList.remove('held');
      guides?.remove();
      nets.forEach((part) => part.classList.remove('waiting'));
      return { i, place };
    }

    /** Straight lines from the pins to the nearest pins of their nets show what stays connected. */
    function guide(dx, dy) {
      const { drawing, scene: parent } = shown;
      const own = held.symbol;
      held.guides?.remove();
      held.guides = make('g', { class: 'guides' }, parent);
      for (const pin of own.pins) {
        if (pin.flag) { continue; }
        const [x, y] = [pin.at[0] + dx, pin.at[1] + dy];
        const far = ([a, b]) => Math.abs(a - x) + Math.abs(b - y);
        const ends = drawing.symbols.flatMap((s) => s === own ? [] : s.pins.filter((p) => !p.flag && p.net === pin.net).map((p) => p.at));
        if (ends.length) {
          const [a, b] = ends.reduce((p, q) => far(q) < far(p) ? q : p);
          make('path', { d: `M${x} ${y}L${a} ${b}` }, held.guides);
        }
      }
    }

    addEventListener('pointermove', (event) => {
      if (!held || !event.buttons) { return; }
      const [x, y] = canvas.point(event);
      const [dx, dy] = [x - held.from[0], y - held.from[1]];
      if (!moved && Math.abs(event.clientX - held.press[0]) + Math.abs(event.clientY - held.press[1]) < 5) { return; }
      if (!moved) {
        moved = true;
        held.others = others(held.i);
        held.start = scene().flat[held.i];
        held.nets = held.symbol.pins.filter((p) => !p.flag).flatMap((p) => shown.wires(p.net));
        held.nets.forEach((part) => part.classList.add('waiting'));
        held.g.classList.add('held');
      }
      const { start, symbol, others: rest } = held;
      const wanted = { ...start, x: start.x + Math.round(dx / GRID), y: start.y + Math.round(dy / GRID) };
      if (held.wanted?.x === wanted.x && held.wanted?.y === wanted.y) { return; }
      held.wanted = wanted;
      held.place = nearest(scene().all[held.i], wanted, rest);
      const shift = [held.place.x * GRID - symbol.x, held.place.y * GRID - symbol.y];
      held.g.setAttribute('transform', `translate(${shift.join(' ')})`);
      guide(...shift);
    });
    addEventListener('pointerup', () => {
      const last = end();
      if (last?.place) { commit(last.i, last.place); }
    });
    addEventListener('pointercancel', end);

    return {
      /** Take a new drawing, or none. `wires` gives what is on the page for a net. */
      take: (next) => {
        end();
        shown = next;
      },
      /** The pointer was pressed on a symbol. */
      press: (event, i, g, symbol) => {
        moved = false;
        if (event.button !== 0 || !shown) { return; }
        event.preventDefault(); // so that the drawing does not move
        held = { i, g, symbol, from: canvas.point(event), press: [event.clientX, event.clientY], nets: [] };
      },
      /** Leave the symbol where it was. Whether one was held. */
      cancel: () => {
        const was = moved && held !== undefined;
        end();
        return was;
      },
      rest: () => { moved = false; },
      dragged: () => moved,
      /** One quarter clockwise, or mirrored from left to right. */
      turn: (i, mirror) => {
        const place = scene().flat[i];
        const next = { ...place, ...(mirror ? flip : quarter)(place) };
        commit(i, nearest(standing(i, next).shape, next, others(i)));
      },
      /** To the next free place in a direction. */
      nudge: (i, dx, dy) => {
        const { flat, all } = scene();
        const rest = others(i);
        for (let k = 1; k <= REACH; k++) {
          const next = { ...flat[i], x: flat[i].x + k * dx, y: flat[i].y + k * dy };
          if (free(all[i], next, rest)) { return commit(i, next); }
        }
        return undefined;
      },
      has: (i) => i !== undefined && !!shown && !!scene().flat[i],
    };
  }

  if (node) { module.exports = mover; } else { root.spiceMover = mover; }
})(typeof self === 'object' ? self : this);
