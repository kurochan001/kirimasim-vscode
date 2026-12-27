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

### Result on WSL2, 2026-12-27

[results/wsl2.jsonl](results/wsl2.jsonl) holds all 876 results: 438 graphs with both placements. `times.py` prints the full table from it. Times are in milliseconds.

| Inputs | Signals or modules | Most nodes | Brandes–Köpf: median | 95 % | Maximum | Network simplex: 95 % | Failed graphs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Ibex modules, assignment level | 3 | 131 | 63.6 | 148 | 148 | 1,256 | 0 |
| Ibex modules, operator level | 4 | 143 | 70.1 | 151 | 151 | 888 | 0 |
| Ibex cones of 10 levels, assignment level | 38 | 683 | 1,339 | 2,532 | 3,318 | 52,686 | 20 |
| Ibex cones of 10 levels, operator level | 39 | 1,377 | 349 | 1,806 | 2,750 | 15,187 | 3 |
| Every job | 578 | 1,538 | 3.8 | 891 | 3,318 | 4,978 | 23 |

- **Failures.** Only network simplex failed. 22 graphs reached the limit of 60 s, and one exceeded the call stack. The percentiles leave them out.
- **Against macOS.** The names in the inputs are removed, so only graphs with a unique size could be compared with the times from Chrome on the Apple M5 Max. For the 170 of them that took at least 5 ms there with Brandes–Köpf, WSL2 needed 1.8 times as long in the median. The middle 90 % lie between 1.35 and 2.15. With network simplex the median is also 1.8.
- **Host.** AMD Ryzen 9 7950X with 32 logical processors, Windows 11, Ubuntu 24.04.4 in WSL2 with kernel 6.18.58.1, Node.js 25.2.1 and elkjs 0.12.2.
- **Load.** Other programs in WSL2 used at most 0.3 cores. The whole computer was 9.5 % busy in the median and 13.9 % at most, including the measurement itself. About 6 % of this was there beforehand, from programs on the Windows side.
- **Order.** The graphs ran in 16 interleaved parts, one after another, each in a process of its own with the usual warm-up. The file has the order of a single run.
