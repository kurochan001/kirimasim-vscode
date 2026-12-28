// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Pan and zoom of an SVG drawing with the pointer, the wheel and the keyboard. It knows nothing of what
// is drawn, and the pages of the RTL and the SPICE schematics share it.
(function (root) {
  'use strict';

  function canvas(svg) {
    const view = { x: 0, y: 0, k: 1 };
    let scene; // the group that holds the drawing
    let size = { x: 0, y: 0, width: 1, height: 1 };
    let moved = false; // by the user, since everything was shown
    let drag;

    function apply(byUser = true) {
      moved = byUser;
      scene.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`;
    }

    function fit() {
      const box = svg.getBoundingClientRect();
      if (!box.width || !box.height) { return; } // Hidden. The observer below fits it when it is shown.
      view.k = Math.min(1, (box.width - 24) / size.width, (box.height - 24) / size.height);
      view.x = Math.max(12, (box.width - size.width * view.k) / 2) - size.x * view.k;
      view.y = Math.max(12, (box.height - size.height * view.k) / 2) - size.y * view.k;
      apply(false);
    }

    function zoom(factor, x = svg.clientWidth / 2, y = svg.clientHeight / 2) {
      const k = Math.min(8, Math.max(0.02, view.k * factor));
      view.x = x - (x - view.x) * k / view.k;
      view.y = y - (y - view.y) * k / view.k;
      view.k = k;
      apply();
    }

    /** Take a new drawing. With `keep` the user goes on at the place and size of the last one, and with `hold`
        also if everything was shown until now, so that nothing moves under the pointer. */
    function show(group, extent, keep = false, hold = false) {
      scene = group;
      size = { x: 0, y: 0, ...extent };
      if (keep && (moved || hold)) { apply(); } else {
        moved = false;
        fit();
      }
    }

    /** The drawing takes more or less room than before. */
    function resize(extent) {
      size = { x: 0, y: 0, ...extent };
      if (scene && !moved) { fit(); }
    }

    /** Bring a part of the drawing into view and to a readable size. */
    function reveal({ x, y, width, height }) {
      const area = svg.getBoundingClientRect();
      const left = view.x + x * view.k;
      const top = view.y + y * view.k;
      if (view.k >= 0.8 && left >= 0 && top >= 0 && left + width * view.k <= area.width && top + height * view.k <= area.height) { return; }
      view.k = Math.max(view.k, 1);
      // In the middle, or from its name on when it is larger than the panel.
      view.x = Math.max(12, (area.width - width * view.k) / 2) - x * view.k;
      view.y = Math.max(12, (area.height - height * view.k) / 2) - y * view.k;
      apply();
    }

    /** Whether a key moved or scaled the drawing. */
    function key(event) {
      if (!scene || event.ctrlKey || event.metaKey || event.altKey) { return false; }
      const step = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[event.key];
      if (step) {
        view.x += step[0];
        view.y += step[1];
        apply();
      } else if (event.key === '+' || event.key === '=') { zoom(1.25); } else if (event.key === '-') { zoom(0.8); } else if (event.key === '0') { fit(); } else { return false; }
      return true;
    }

    svg.addEventListener('pointerdown', (event) => {
      // Something in the drawing that takes the press for itself prevents the default.
      if (event.button === 0) { drag = { x: event.clientX, y: event.clientY, moved: false, taken: event.defaultPrevented }; }
    });
    addEventListener('pointermove', (event) => {
      if (!drag || drag.taken || !event.buttons || !scene) { return; }
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) { return; }
      drag = { x: event.clientX, y: event.clientY, moved: true };
      view.x += dx;
      view.y += dy;
      apply();
    });
    svg.addEventListener('wheel', (event) => {
      if (!scene) { return; }
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        zoom(Math.exp(-event.deltaY / 200), event.offsetX, event.offsetY);
      } else {
        view.x -= event.deltaX;
        view.y -= event.deltaY;
        apply();
      }
    }, { passive: false });
    // Bring an element into view when Tab moves to it.
    svg.addEventListener('focusin', (event) => {
      if (!scene || !event.target.matches(':focus-visible')) { return; }
      const box = svg.getBoundingClientRect();
      const node = event.target.getBoundingClientRect();
      const [aside, above] = [node.left < box.left || node.right > box.right, node.top < box.top || node.bottom > box.bottom];
      if (aside) { view.x += box.left + box.width / 2 - node.left; }
      if (above) { view.y += box.top + box.height / 2 - node.top; }
      if (aside || above) { apply(); }
    });
    // Opening a source beside the drawing changes its width.
    new ResizeObserver(() => { if (scene && !moved) { fit(); } }).observe(svg);

    return {
      show, resize, reveal, key,
      clear: () => { scene = undefined; },
      fit: () => { if (scene) { fit(); } },
      zoom: (factor) => { if (scene) { zoom(factor); } },
      /** Where the pointer is in the drawing. */
      point: ({ clientX, clientY }) => {
        const box = svg.getBoundingClientRect();
        return [(clientX - box.left - view.x) / view.k, (clientY - box.top - view.y) / view.k];
      },
      /** The middle of what the user sees, in the drawing. */
      middle: () => {
        const box = svg.getBoundingClientRect();
        return [(box.width / 2 - view.x) / view.k, (box.height / 2 - view.y) / view.k];
      },
      /** Whether the pointer has moved the drawing since it was pressed. Then a click is none. */
      dragged: () => drag?.moved === true,
    };
  }

  if (typeof module === 'object') { module.exports = canvas; } else { root.schematicCanvas = canvas; }
})(typeof self === 'object' ? self : this);
