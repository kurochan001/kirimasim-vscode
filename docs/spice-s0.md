# Result of the SPICE prototype S0

[日本語](spice-s0.ja.md) · [SPICE support plan](spice.md) · [Prototype and raw results](https://github.com/kurochan001/kirimasim-vscode/tree/spice-s0/prototype/spice-s0) · [Glossary](glossary.md)

Measured on 2026-12-25 · **S0 is complete. The decisions at the end are open, and S1 to S6 have not started.**

S0 asked whether three decisions of the plan hold: control through standard input and output (3), a waveform panel of our own (5), and rows from the current paths (6). All three hold. Four details should change.

| Question | Result | Recommendation |
| --- | --- | --- |
| Decision 3, control | A pause took 8 to 17 ms in the median for steps of up to 7 ms, and 36 ms for steps of 67 ms. 100 pauses in each of four circuits changed no bit of the result | Keep |
| Decision 5, own panel | A new point was on the screen after 28 to 51 ms in the median. Every part tried of a file with 4 million points was ready for drawing within 23 ms | Keep. Draw dense parts as bars, not as a line |
| Decision 6, rows | All 460 drawings passed the read-back. Rows bring matched transistors side by side, but cost crossings on large circuits without subcircuits | Keep up to 150 wires. Above that, elkjs chooses the rows. Place small circuits eight times |
| Limits | 1,407 nodes took 2.1 seconds. 4,484 nodes failed in Chrome | Keep the question at 500 nodes or 1,200 wires and the end after 60 seconds. Report a failed layout |

## What was measured

The prototype read 87 netlists: all 20 examples of kirimaspice, 47 of its tests and 20 written for S0, up to a ring oscillator of 500 elements. They gave 92 drawings, one for each circuit or subcircuit. A second, simple reading of the 6,783 element lines found the same names and nets as the exporter.

The machine was a virtual one with two cores of an Intel Xeon and no graphics processor. It ran Ubuntu 24.04.5, kirimaspice at `8fab150` (GCC 13.3.0, Release), Node.js 22.24.0, Python 3.13.18, elkjs 0.12.2 and Chrome 159 without a window. **Nothing was measured in VS Code.** There, the extension passes the messages on, as a small web server did here, and the picture still has to reach a monitor.

## Schematics

![A schematic that the prototype drew from the netlist of a low-dropout regulator with 18 elements, without any position given by hand. The top row holds the bias source IB, the mirror M3 and M4, the source follower MSF and the output transistor MP, all at the supply vin. The row below holds the input pair M1 and M2 side by side, the feedback resistor RF1 and the capacitors, and the bottom row holds the tail transistor MT, RF2 and RESR. Ground and the supplies vin and vref are drawn as symbols. Three wires cross.](diagrams/spice-s0-ldo.svg)

**Every drawing was correct.** The read-back takes only positions and names from the finished drawing. It found the nets of the netlist in all 92 circuits, in each of five ways to place them. No wire ran over a symbol or a name, and no symbols overlapped. In three circuits, each wire was left out once and moved once. The read-back refused all of these drawings.

| Way of placing | Crossings, 82 circuits up to 150 wires | Matched pairs side by side | Crossings, 6 transistor arrays above 150 wires, without subcircuits |
| --- | --- | --- | --- |
| Rows from the current paths, best of eight starts | 248 | 9 of 9 | |
| The same, one start | 329 | 9 of 9 | 2,004 |
| The same, one start, every net as wires | 704 | 9 of 9 | 12,649 |
| elkjs alone, best of eight starts or one start above 150 wires | 100 | 4 of 9 | 369 |

- **Rows cost crossings and buy familiarity.** elkjs alone crosses fewer wires, but it puts matched transistors, such as an input pair, at different heights in five of nine cases. Up to 150 wires, the familiar picture is worth more. In a flat ring oscillator or memory array, rows pull the parts of one cell far apart, so elkjs should choose there.
- **Nets with more than eight pins get a name at each pin** instead of wires. This halves the crossings.
- **Filters and other circuits without a transistor or supply run from left to right.** They have no current path to stack.
- **Large flat circuits stay hard to read** in every way that was tried. Subcircuits remain the remedy.

| Elements | Circuits | Median time | Longest |
| --- | --- | --- | --- |
| Up to 14 | 63 | 2 ms | 0.1 s |
| 15 to 60 | 17 | 95 ms | 0.3 s |
| 61 to 200 | 6 | 0.2 s | 0.9 s |
| 210 to 926 | 5 | 0.6 s | 2.1 s |

These are medians of up to ten runs in Chrome, from the list of elements to the SVG in the page, with the read-back included. The largest circuit, a resistor mesh of 2,966 elements and 4,484 nodes, stopped with `Maximum call stack size exceeded` in Chrome, while Node.js placed it in ten seconds. A node here is a symbol or a junction of wires.

## Live waveforms and pauses

A stand-in for kirimaspice's control mode drove the C interface, wrote every accepted point to a raw file and took commands from standard input. The page showed three signals from the start of the run to the newest point, on 1,328 columns. Each value is the median, followed by the 95th percentile.

| Circuit | One step | From an accepted point to the screen | From the request to the pause | Speed with the panel |
| --- | --- | --- | --- | --- |
| Resonant circuit, 4 elements | 0.004 ms | 51 / 96 ms | 14 / 33 ms | 88 % |
| Ring oscillator, 50 elements | 0.04 ms | 51 / 80 ms | 17 / 33 ms | 84 % |
| Ring oscillator, 500 elements | 0.5 ms | 37 / 53 ms | 8 / 22 ms | 88 % |
| Memory array, 426 elements | 0.4 ms | 37 / 53 ms | 9 / 20 ms | 94 % |
| RC mesh, 10,000 circuit nodes | 7 ms | 28 / 47 ms | 10 / 23 ms | 96 % |
| RC mesh, 40,000 circuit nodes | 67 ms | 43 / 73 ms | 36 / 97 ms | No loss seen |

- **A pause waits for the step in progress.** The longest of the 600 pauses took 139 ms, in the circuit whose steps take 67 ms on average. Interrupting Newton iterations is not needed for circuits of this size.
- **A pause changes nothing.** The raw files of four examples, each paused at 100 random points, equalled those of the unpaused program bit for bit. The C interface takes fixed steps only, so adaptive steps remain to be tested with K3.
- **A line through dense points is slow to paint.** Three dense signals took 83 ms as a line and 33 ms as one bar for each column of pixels, which is the shortest time this measurement can show. The bars show the same smallest and largest values.
- **Saved files are fast enough in Python.** From a file of 160 MB with 4 million points, one signal was loaded in 0.13 seconds. Each loaded signal keeps 8 bytes a point in memory.

## What should change in the plan

1. **Decision 6 and SPICE-02:** rows from the current paths up to 150 wires, with the best of eight starts. Above that, elkjs chooses the rows. Nets with more than eight pins are named instead of wired. Circuits without a transistor or supply run from left to right.
2. **Decision 5:** dense parts are drawn as one bar for each column.
3. **K1:** terminals and nets must come from the element lines, not from the devices that the solver gets. One line of a power transistor becomes several devices there, and the level 1 MOSFET loses its bulk.
4. **K3:** standard output must carry the protocol alone. Tables of results and the log need another place.

## Not covered

VS Code itself, macOS, WSL2 and Remote SSH, adaptive steps, a change of settings during a run (S4), circuits of 61 to 200 elements other than arrays and a mesh, and the judgment of other readers on how familiar the drawings look.

## Decisions needed

1. The four changes above. **Recommended: yes.**
2. The start of S1, with batch runs and the waveform panel, and with it [approval 6](spice.md#approvals), our own Canvas code. **Recommended: yes.** S1 needs nothing from kirimaspice.
3. [Approval 3](spice.md#approvals), control through standard input and output, so that the proposals for K1, K2 and K3 can be written in kirimaspice. **Recommended: yes.**

Approvals 4 and 5 can wait for the proposal of K1 and for S2.

**Added on 2026-12-27:** the maintainer put K1 and S2 first, followed by the new stage S7 for drawing a circuit. S1 comes later. [Approvals](spice.md#approvals) names the stage that needs each open decision.
