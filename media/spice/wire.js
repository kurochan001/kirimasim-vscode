// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Draws a wire with the pointer, from a terminal to whatever shows a net: another terminal, a wire, the
// name of a net or the symbol of a port. The page only says which terminal goes where. What that means for
// the netlist is decided by the extension.
(function (root) {
  'use strict';

  /** `connect` gets the terminal and the target. `make` adds a part to the drawing. */
  function wirer({ canvas, make, connect }) {
    let targets = new WeakMap(); // what a part of the drawing stands for
    let scene;
    let held; // the terminal that the pointer pulls a wire from
    let moved = false; // since the pointer was pressed

    const same = (a, b) => a.net === b.net && a.element === b.element && a.terminal === b.terminal;

    /** What is under the pointer, or undefined over nothing and over the terminal itself. */
    function under({ clientX, clientY }) {
      for (let part = document.elementFromPoint(clientX, clientY); part && part !== scene; part = part.parentNode) {
        const target = targets.get(part);
        if (target) { return same(target, held.pin) ? undefined : { part, target }; }
      }
      return undefined;
    }

    function light(part) {
      if (held.over !== part) {
        held.over?.classList.remove('aim');
        part?.classList.add('aim');
        held.over = part;
      }
    }

    function end() {
      if (held) {
        light(undefined);
        held.line?.remove();
      }
      held = undefined;
    }

    addEventListener('pointermove', (event) => {
      if (!held || !event.buttons) { return; }
      if (!moved && Math.abs(event.clientX - held.press[0]) + Math.abs(event.clientY - held.press[1]) < 5) { return; }
      moved = true;
      held.line ??= make('path', { class: 'pulled' }, scene);
      const [x, y] = canvas.point(event);
      held.line.setAttribute('d', `M${held.at.join(' ')}L${x} ${y}`);
      light(under(event)?.part);
    });
    addEventListener('pointerup', (event) => {
      const [pin, found] = held && moved ? [held.pin, under(event)] : [];
      end();
      if (found) { connect(pin, found.target); }
    });
    addEventListener('pointercancel', end);

    return {
      /** Take a new drawing, or none. */
      take: (next) => {
        end();
        scene = next;
        targets = new WeakMap();
      },
      /** A part of the drawing shows a net: `{ net }`, or that of a terminal, `{ element, terminal }`. */
      stands: (part, target) => targets.set(part, target),
      /** The pointer was pressed on a terminal at a place of the drawing. */
      press: (event, pin, at) => {
        if (event.button !== 0 || !scene) { return; }
        event.preventDefault(); // so that neither the drawing nor the symbol moves
        held = { pin, at, press: [event.clientX, event.clientY] };
      },
      /** Leave everything as it is. Whether a wire was being drawn. */
      cancel: () => {
        const was = moved && held !== undefined;
        end();
        return was;
      },
      rest: () => { moved = false; },
      dragged: () => moved,
    };
  }

  if (typeof module === 'object') { module.exports = wirer; } else { root.spiceWirer = wirer; }
})(typeof self === 'object' ? self : this);
