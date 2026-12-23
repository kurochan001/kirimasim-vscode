# P14 M0 prototype

[日本語](README.ja.md)

This prototype measures schematics made from SIR. The [approved proposal](https://github.com/kurochan001/kirimasim/blob/main/docs/notes/p14-m0-proposal.md) says what is measured and why. It stays on the branch `p14-m0`, is not merged, and is not part of the extension.

| Part | Contents |
|---|---|
| `exporter/` | Reads `kirimasim --dump-sir=1` and `kirimasim inspect`, and writes one graph per module |
| `web/`, `extension.js` | The page in VS Code that places a graph with elkjs and draws it as SVG |
| `measure/` | Prepares the inputs, runs the measurements in VS Code (`run.js`), in a Chrome without a window (`chrome.js`) or in Node.js (`node.js`), and prints the layout times |
| `tests/` | Graphs written by hand for a small design, and the rule that only lines of one driver meet |

elkjs 0.12.2 is used under the EPL-2.0. It is installed from npm, unmodified, and is not stored here.

## Tests

```bash
npm ci --ignore-scripts
python3 -I tests/test_exporter.py
node --test tests/test_elkgraph.js
```

## Layout times on another host

This needs Node.js 21 or later and Python 3.12 or later, but neither kirimasim nor RTL. `layout-jobs.json.br` holds the graphs without names. elkjs gets the same sizes and lines from it as from the full graphs. The command takes every fifth graph and runs each layout up to ten times, fewer when it is slow. It stops a layout after 60 seconds. Leave the machine alone meanwhile, because other work makes the times useless.

```bash
npm ci --ignore-scripts
node measure/node.js measure/layout-jobs.json.br wsl2.jsonl 10 5
python3 -I measure/times.py wsl2.jsonl
```

Some large graphs fail with network simplex (`ns`), either at this limit or with `Maximum call stack size exceeded`. The same happens in VS Code. `times.py` counts them in its last line and then ends with exit code 1, so report the number and go on.

Report the table, the versions of Node.js and of the system, and the model of the processor. Keep `wsl2.jsonl`, because the result note stores the raw numbers.
