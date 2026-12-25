# SPICE S0 prototype

[日本語](README.ja.md)

This prototype draws schematics and live waveforms of [kirimaspice](https://github.com/kurochan001/kirimaspice) circuits and measures how long that takes. The [plan](https://github.com/kurochan001/kirimasim-vscode/blob/main/docs/spice.md) says why, and the [result note](https://github.com/kurochan001/kirimasim-vscode/blob/main/docs/spice-s0.md) gives the conclusions. It stays on the branch `spice-s0`, is not merged, and is not part of the extension.

| Part | Contents |
|---|---|
| `exporter/` | Stands in for K1. Writes the circuits of netlists as JSON with the parser of kirimaspice |
| `netlists/` | Circuits written for this prototype. `repeat.py` writes the ring oscillators and memory arrays |
| `web/` | The page. `sheet.js`, `layout.js` and `arrange.js` place a circuit, `check.js` reads the drawing back, `svg.js` draws it, and `waves.js` draws waveforms |
| `live/` | `sim.py` stands in for K2 and K3 by driving `libkirimaspice_c`. `service.py` relays commands and thins the waveform |
| `measure/` | The measurements in Node.js and in a Chrome without a window. `circuits.jsonl.br` holds the 87 exported netlists, `summary.py` prints the tables |
| `results/` | The raw results behind the note |
| `tests/` | The rules of the layout, the check, the waveforms and the pauses |

elkjs 0.12.2 is used under the EPL-2.0. It is installed from npm, unmodified, and is not stored here.

## Tests

```bash
npm ci --ignore-scripts
node --test tests/*.js
python3 tests/test_live.py <kirimaspice> <libkirimaspice_c> <kirimaspice checkout>/examples
```

The last one needs a build of kirimaspice with the shared library. `tests/test_exporter.py` compares an export with a second, simple reading of the same netlists.

## Measurements

Leave the machine alone meanwhile. `CHROME_BINARY` names a Chrome that is not in the usual place.

```bash
node measure/layout.js measure/circuits.jsonl.br results/layout-node.jsonl 5
node measure/schematics.js measure/circuits.jsonl.br results/layout-chrome.jsonl 10
node measure/live.js <libkirimaspice_c> results/live.jsonl 100
node measure/paint.js > results/paint.json
python3 measure/waves.py <raw file> > results/file.json
python3 measure/summary.py
```

The first took about six minutes, and the second and third less than three minutes each. The raw file was `netlists/live_rlc.sp` with `.tran 10n 40m`, which gives 4 million points. A folder as the fourth argument of `layout.js` receives the drawings.

## Exporting other netlists

The exporter uses headers inside kirimaspice, so it needs a checkout at `8fab150` and a build of it. `INC` and `LIBS` stand for the include paths and libraries of that build.

```bash
g++ -std=c++23 -O1 -I<checkout>/src/parser $INC -DSPDLOG_FMT_EXTERNAL -fopenmp exporter/circuit.cpp $LIBS -o circuit
./circuit a.sp b.sp > circuits.jsonl
```

It refuses `.IF`. Behind an `.INCLUDE` its line numbers count the included lines, as the messages of kirimaspice do.
