// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// Runs one layout at a time and can end it. Used by the page and by the tests.
(function (root) {
  'use strict';

  /** `create` makes an elkjs object with a worker of its own. */
  function layouts(create, limit) {
    let engine;
    let running;

    /** Ends the running layout, which then gives `word`. */
    function stop(word) {
      if (!running) { return; }
      const { end, timer } = running;
      running = undefined;
      clearTimeout(timer);
      // elkjs cannot give up a layout, so its worker ends at once. The next layout, which can
      // start before anyone hears of the end of this one, gets a new worker.
      engine.terminateWorker();
      engine = undefined;
      end(word);
    }

    /** The placed graph, or the word that ended the layout. A new layout replaces a running one. */
    async function place(graph) {
      stop('replaced');
      engine ??= create();
      const own = running = {};
      const ended = new Promise((resolve) => { own.end = resolve; });
      own.timer = setTimeout(() => stop('timeout'), limit);
      try {
        return await Promise.race([engine.layout(graph), ended]);
      } finally {
        clearTimeout(own.timer);
        if (running === own) { running = undefined; }
      }
    }

    return { place, stop };
  }

  if (typeof module === 'object') { module.exports = layouts; } else { root.schematicLayouts = layouts; }
})(typeof self === 'object' ? self : this);
