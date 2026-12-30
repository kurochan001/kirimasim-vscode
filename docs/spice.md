# SPICE support plan

[日本語](spice.ja.md) · [README](../README.md) · [Specification](spec.md) · [Interfaces](interfaces.md) · [UVM plan](uvm.md#uvm-integration-plan) · [Glossary](glossary.md)

**Status on 2026-12-30.** The [S0 prototype](spice-s0.md) is complete. The extension's `main` implements S1–S5 and S7. S6 remains open. [Version requirements](../README.md#spice-versions) distinguish the released simulator from the optional retry protocol. See [stages](#stages) and [approvals](#approvals).

[kirimaspice](https://github.com/kurochan001/kirimaspice) reads and runs the circuit. The extension links the netlist, schematic and waveforms, edits the netlist and controls a running transient. S0–S7 are separate from V0–V4, U0–U9 and the UNR stages.

| Wanted | Proposal | Stage | Needs from kirimaspice |
| --- | --- | --- | --- |
| Analog waveforms | A waveform panel in VS Code for SPICE results. Surfer stays the viewer for digital waveforms | S1 | Nothing |
| Schematic | Drawn from the circuit that kirimaspice read, with SPICE symbols | S2 | [K1](#what-kirimaspice-has-to-add) |
| Cross-probing | One selection, shown in the netlist, the schematic and the waveform | S2, and with the waveform S1 | K1 |
| Draw a circuit | Place and wire symbols. The netlist holds the circuit and a file beside it holds the positions | S7 | K1, plus K7 for editing |
| Start, stop | Batch runs with today's program | S1 | Nothing |
| Pause, resume, live waveforms | A control mode of the program | S3 | K2, K3 |
| Change the method and other settings during a run | Applied at the next accepted time point and recorded | S4 | K4 |
| Added by this plan | Values on the schematic, currents of any terminal, the nodes that did not converge, a table of measures | S5 | K5, K6 |
| Retry a failed transient step | Pause at the last accepted point, change a setting and try the step again | S5 · T50 | `retryStep/1` after v0.0.5 |

[Example](#an-example-session) · [Findings](#what-was-checked-first) · [Decisions](#decisions) · [Requirements](#requirements) · [Additions to kirimaspice](#what-kirimaspice-has-to-add) · [Stages](#stages) · [Tests](#tests) · [Approvals](#approvals)

## An example session

With [cmos_inverter.sp](https://github.com/kurochan001/kirimaspice/blob/9c83e8f771616a05eee833efcd3d651ab6d5ff01/examples/cmos_inverter.sp), once S4 is done:

1. **Open Schematic** on the netlist shows `MP` above `MN`, the load `CL` at `out`, a supply symbol for `vdd` and ground symbols.
2. A click on `MP` selects line 5 of the netlist. A click on the wire `out` marks every terminal of that net and offers **Show in Waveform**.
3. **Start Paused** on the `.tran` line solves the point at time 0. **Run Until** `1 ns` advances to the moment when the input starts to rise, and the panel draws `v(out)` as it goes.
4. In **Settings**, change `METHOD` from `trap` to `gear2` and halve the step. The panel marks the time of the change.
5. Set **Pace** to 1 ns per second, or the rest is over at once. **Resume**, then **Stop** when the output has fallen. The waveform up to that point stays.
6. **Run Again from the Start** repeats the whole transient with the new settings. Only this second result counts as a normal run.

## What was checked first

kirimaspice already has most of the numerical side. What it lacks is a way for another program to watch and steer a run.

| Topic | Today | Consequence |
| --- | --- | --- |
| Result files | Written after the analysis ends. A run interrupted with SIGINT left no raw file | No live waveform, and stopping loses the waveform until K2. With K2 the points are written as they are computed |
| Transient session | The C interface advances one step at a time, commits it or rolls it back. Four examples gave the same values as the program, bit for bit | Stopping between steps does not change a result |
| | It takes fixed steps only. `buck_converter.sp`, which sets `adaptive_step=1`, is refused | The session alone is not enough for power circuits |
| Settings | Read once from `.OPTIONS`. Only the voltage of a constant source and the bridge inputs can change during a session | K4 |
| Positions | An error names a line, but the lines of an `.INCLUDE` are counted in its place | No reliable way back to the file, so K1. `inspect` names the file and the line since then |
| Currents | A raw file holds the currents of voltage sources and of the terminals that the netlist names | K6 for the others |

Measured on 2026-12-25 on a virtual machine with two cores (Intel Xeon, Ubuntu 24.04.5), with GCC 13.3.0 and a Release build, Python 3.13.18, Node.js 22.24.0 and elkjs 0.12.2. Each figure is a single run and only shows the order of magnitude.

| Measurement | Result |
| --- | --- |
| `rlc_step.sp`, whole program | 2,002 points in 0.01 s |
| `buck_converter.sp`, whole program | 96,096 points with 19 variables, 14.6 MB, in 1.3 s |
| The same RLC circuit with `.tran 0.5n 2m` | 4,000,001 points, 160 MB, in 3.8 s |
| Thinning one signal of those 4,000,001 points to 2,000 columns, Python standard library | 0.13 s. A tenth of the range takes 0.013 s |
| `rlc_step.sp`, method changed at 0.2 ms in a modified copy of the session. Largest error of `v(out)` against the exact solution after 0.21 ms | Unchanged `trap` 38 µV · to `tr_bdf2` 34 µV · to `gear2` 89 µV · to backward Euler 4.0 mV |
| Trial layout of a 15-element amplifier with elkjs | Below 0.2 s |

Two conclusions shape the plan. **Small circuits end before anyone can press Pause**, so a run needs to start paused, run until a time, and slow down on request. And **waveforms are too large for JSON messages**, so they travel through a file.

## Decisions

![The structure, of which the parts of S1 to S4 are implemented. In the VS Code window, the netlist editor and the schematic panel came in S2, the waveform panel in S1 and the run controls in S3 for pausing and stepping and in S4 for changing settings. Editor and panels share one selection: an element, a net or a terminal. The TypeScript extension holds the views and commands and does not interpret netlists. It talks to a Python service, one process per inspection, run or waveform view, with JSON lines over standard input and output and without a listening port. The service relays run, pause, step, set and finish to kirimaspice, which reads the netlist, solves it and decides where to pause. kirimaspice appends each accepted point to waves.raw below runs/<id>/, and the service reads that file in ranges and thins it for the screen. The service writes changes.jsonl into the same folder, which will also hold result.json. The answer of inspect is not stored. kirimaspice needs the additions K1 to K7, of which K1 to K4 and K7 are done.](diagrams/spice-structure.svg)

**1. One extension.** SPICE support joins this extension instead of a second one. It shares the trust checks, the run records, the schematic page and the Python service, and mixed-signal work needs both sides in one window.

**2. kirimaspice decides what a netlist means.** Neither the extension nor the Python service parses netlists. Models, parameters, `.INCLUDE`, `.IF` and subcircuits would otherwise be interpreted twice, and the drawing could differ from the simulated circuit.

**3. Control through a protocol of the program.** kirimaspice takes commands on standard input and answers on standard output, one JSON object a line. The message form and the names follow [P9](https://github.com/kurochan001/kirimasim/blob/98338a64a3edaad3926a43c55766490096c40026/docs/notes/p9-simulation-control-plan.md), so that one client can later serve both simulators. P9 uses a socket because the standard output of kirimasim belongs to the design. kirimaspice can write its results to files instead.

| Alternative | Why not |
| --- | --- |
| Stop the process with `SIGSTOP` | No waveform while it is stopped, no change of settings |
| Load `libkirimaspice_c` into the Python service | Works today and serves as the prototype in S0. But it takes fixed steps only, and a crash ends the service too |
| Debug Adapter Protocol | It brings pause and stop buttons, but its breakpoints and steps mean source lines, which a SPICE run does not execute. It could be added on top later |

**4. Waveforms through a growing file.** kirimaspice appends every accepted point to a binary raw file and reports how many points are complete. The service reads whole points only, in the visible range. The same file is the saved result afterwards.

**5. A waveform panel of our own.** [Section 1 of the specification](spec.md#1-purpose-and-design-decisions) excludes a separate waveform viewer. On 2026-12-25 the maintainer allowed one exception, limited to SPICE results. Surfer [reads VCD, FST and GHW](https://link.springer.com/chapter/10.1007/978-3-031-98685-7_19), and [support for `.raw` was requested](https://gitlab.com/surfer-project/surfer/-/issues/391) but is not confirmed. A growing file, logarithmic axes, decibels and phase are needed as well. The panel would also work over Remote SSH and WSL2, where V2 cannot open Surfer. Digital waveforms stay in Surfer.

**6. Rows from the current paths, the rest by elkjs.** A netlist holds no positions. Left alone, elkjs draws a correct but unfamiliar picture. In a trial, the rows were taken from the paths between supply and ground, and elkjs chose the columns and wires. S0 then measured where this helps, and S2 follows its result: rows from the current paths up to 150 wires, with the best of eight starts, and elkjs alone above that. A net with more than eight pins is named at each pin instead of wired. A circuit without a transistor or supply runs from left to right.

![Two trial layouts of the same 15-element two-stage amplifier, drawn with elkjs 0.12.2 and the same symbols. On the left elkjs chose the rows by itself. M1 and M2 of the input pair, and M3 and M4 of the current mirror, stand at different heights. On the right the rows were taken from the current paths between supply and ground, and elkjs placed the columns and wires. M3, M4, M6 and the current source IB are in the top row, M1 and M2 in the middle, and M5, M7 and M8 in the bottom row, so the input pair and the mirror are visible. Both were drawn from a hand-written element list, not yet from a netlist.](diagrams/spice-layout-trial.svg)

The trial also shows what is missing: a wire crosses the ground symbol of `VP`, because the symbols of supplies and ground had no room reserved. [Weave](https://arxiv.org/abs/2607.03835), a published converter from SPICE to schematics, uses elkjs too, draws ground and supplies as local symbols, and compares the finished drawing with the netlist. S2 has adopted the last two ideas from the paper. Its code was not read.

**7. A change during a run is an event of the simulation.** It takes effect at one accepted point, is written down with that time, and never touches the points before it.

**8. A drawn circuit is a netlist.** Placing a symbol adds a line to the netlist, and wiring a pin changes a node name on its line. Only the positions of the symbols go into a file of their own beside it. So a netlist written by hand can be edited as a drawing and the other way round, a diff in Git shows what changed in the circuit, and kirimaspice needs no second input format.

| Alternative | Why not |
| --- | --- |
| A schematic file as the source, with the netlist exported from it | A netlist written by hand would first have to be converted, and the two files could disagree |
| An existing editor such as XSCHEM or KiCad | It would stand outside the shared selection of S2. It can still be a way in for people who use one. Whether they work with kirimaspice is not confirmed |
| An editor inside kirimaspice | The program is a thin command line over its library, and a graphical interface would bring large dependencies |

## Requirements

### Schematic and cross-probing

**SPICE-01 Opening a netlist**　An explicit command starts `kirimaspice inspect` after the [usual confirmation](spec.md#5-running-and-storing). It solves nothing and writes no file, and the extension does not store its answer. While the executable and its hash stay the same, each save of a file that the netlist consists of draws the circuit again without another question. The answer lists every file that kirimaspice read, with its SHA-256. A model library outside the workspace folder is named but not opened, unless its folder is in the user setting `kirimasim.spiceLibraryFolders`. A netlist that kirimaspice cannot read is reported in **Problems** with its file and line.

**SPICE-02 Drawing**

- One level at a time: the top circuit or the body of one subcircuit. An `X` element is a block that opens its body.
- Ground is always a symbol. A net is drawn as a supply if a constant voltage source holds it against ground. Names such as `vdd` play no role.
- Two-terminal elements stand upright in a current path. The gate or base is on the side. The bulk is left out only where a reader expects it: at the source, or at the lowest voltage of the drawing, or at the highest for a p-type MOSFET. A bulk at the wrong rail is drawn, because it is usually a mistake.
- Controlled sources show their controlling nets as labels, and `K` names its inductors. An element without a symbol of its own becomes a labelled box and is never left out.
- **Before it is shown, the drawing is read back.** The nets that follow from the wires, symbols and labels must equal the nets that kirimaspice reported. Otherwise the panel names the difference and shows a table of connections.
- Net names, and the model, `W=` and `L=` of a MOSFET, are shown as the netlist writes them.
- Above 500 elements or 1,200 wires the extension asks first, and a layout ends after 60 seconds, as for [RTL schematics](../README.md#drawing-a-schematic-v3).

**SPICE-03 One selection**　The three views share one selection, held by the extension.

| Selected | Netlist | Schematic | Waveform |
| --- | --- | --- | --- |
| Element, `x1.M3` | Its line. In a subcircuit the line in the body, with the instance named | Its symbol | Offers its terminal currents |
| Net, `x1.n1` | Every terminal in the file that connects to it | Its wires and labels | `v(x1.n1)` |
| Terminal, `x1.M3:d` | The node name on the line | The pin | `i(x1.m3:d)`, if recorded |

- One line of a `.SUBCKT` body stands for all of its instances. The path at the top names the instance that is shown. The others open through their own `X` elements. For a port inside an instance, the table of connections names the net outside.
- A selection does not jump to another editor by itself. It highlights what is visible, and **Show in Netlist** goes there. The cursor in the netlist selects what the drawing shows at that place.
- **Waveform** in the schematic, or the key `W`, adds the signals of the selection to the last run that read the same files. An element without a recorded current of its own offers the currents of its terminals, and a terminal without one the voltage of its net. A click on a signal in the panel selects it in the schematic.
- Links hold only between files of one run: the paths and SHA-256 of all files that the program read must agree. After an edit, the marks in the netlist disappear until the netlist has been inspected again. A raw file opened alone shows its signals without links. This follows [RUN-04 and RUN-05](spec.md#5-running-and-storing).

### Drawing a circuit

**SPICE-12 Editing in the schematic (S7)**　The maintainer approved this specification on 2026-12-28. S7a and S7b are implemented.

**S7a, moving symbols.** It never changes the netlist.

- Elements and ports are dragged, moved by a key, turned by quarters and mirrored. They stand on a grid and never cover each other.
- The places are kept in [`<netlist>.layout.json`](interfaces.md#spice-netlists) beside the netlist, by the names of the circuits, elements and ports. The extension asks before it creates the file and then saves each step at once.
- Without places for a circuit, it is placed automatically as in S2. With them, a router of our own draws the wires, always in the same way for the same places. A net for which it finds no wire is named at its pins.
- Every drawing passes the read-back of SPICE-02 before it is shown.
- Each step can be undone. A file changed by another program is never overwritten.

**S7b, editing the netlist.**

- Elements can be added, connected, disconnected and deleted, and their values edited. [The README](../README.md#editing-the-netlist-s7b) shows how.
- Each step changes only the lines concerned, at the places that `inspect` reported. Comments, the order of the lines and their layout stay. It is an edit of the open document, which you save yourself. Undo in the schematic covers moves and edits in one order.
- Connecting a terminal writes the name of the other net at its place. If that joins two nets which both have more terminals, the extension asks first and then writes one name everywhere. Ground comes first, then a port, a supply, a name from the netlist and a generated one. Disconnecting writes a new name, `n1`, `n2` and so on.
- A new element becomes one line after the last element of the circuit. A new transistor needs a model card: you choose one of the netlist, or a new one is written.
- Lines such as `.print v(mid)` are not changed. If they name a net that no longer exists, the extension says so.
- **kirimaspice reads the changed text before it is applied.** The edit is made only if the circuit then differs in exactly the intended way. The extension still parses no netlist.
- Only circuits written in the opened netlist can be edited, not those of an included file. Before a subcircuit that is used more than once is edited, the extension says how often and asks, once for each netlist.

### Waveforms

**SPICE-04 Waveform panel**

- Reads the plots of a SPICE3 raw file, ASCII or binary, and the AC table of kirimaspice.
- Up to eight signals at once, with one pane for each unit or for each signal. Several panes over one axis, with zoom, pan, two cursors and their difference, linear and logarithmic axes, and magnitude in decibels with phase in degrees for AC.
- Every pixel column is drawn from its first, last, smallest and largest value, so that a narrow spike is never lost.
- A cursor stands on a computed point, never between two. The phase is continuous. A logarithmic axis shows the magnitude of a value.
- The points of a nested sweep are curves of one signal. An operating point is a table. A raw file of LTspice is refused by name.
- Everything works with the keyboard, and lines differ by more than color.
- Fourier analysis, eye diagrams, waveform arithmetic and overlays of several runs are left for later.

**SPICE-13 Values on the schematic (S5)**

- The schematic shows voltages at its nets and currents at its elements, from the last run that read the same files. After an edit it shows none.
- All of them belong to one computed point: that at cursor A of the waveform panel, or else the operating point, or else the first point of the first analysis. The page names the analysis and the point.
- The doubles come unchanged from the file. Only the text is rounded, and a click leads to more digits.
- The drawing does not change for the values, and no value covers anything. Those without room are counted, and they can be read by selecting their net or element.
- A current has its magnitude and an arrow in the direction in which it flows. A complex value has its magnitude and phase.
- Selecting a transistor in an instance shows its operating values at that point for an operating point, DC sweep or transient analysis. Missing parameters show a dash. A confirmed run with K6 records the requested parameter without editing the netlist.

**SPICE-13 Transistor operating values**

Selecting a transistor shows the recorded conductances, terminal voltages and capacitances of its model
at the same point as the net voltages. Keep the sign and unit. A missing column is distinct from a zero.
Terminal currents keep their own display. Changing the selection or editing an input clears stale values.

The extension derives each name from the chosen instance and parameter. For example,
`--probe=@x1.m1[vth]` records `v(@x1.m1[vth])` in volts, while `@x1.m1[gm]` is in siemens
and `@x1.m1[cgs]` in farads. The waveform panel opens a recorded column. If it is missing,
offer a preview of a new run with that probe only if the signal can be requested and was not already requested.
A new run requires confirmation. It leaves the netlist and previous run intact.

### Running

![A SPICE run starts in Preparing while the point at time 0 is solved. It then becomes Running, or Paused if it was started that way. A running simulation pauses on request, at a chosen time, after a single step or when a step does not converge. A paused one resumes or takes one step. It becomes Finished once it has reached TSTOP and the end of the process is confirmed. Stop leads from Running or Paused to Cancelled and keeps the points computed so far. The simulation pauses only at accepted points, so a pause changes no result. The rules of RUN-03 stay: a stop counts only once the end of the process is confirmed.](diagrams/spice-run-states.svg)

**SPICE-05 Start**　The preview shows the executable, the netlist, the output folder and, from S2 on, the analyses and the included files. **Start Paused** stops at time 0. A run needs a new `runs/<id>/`, and the netlist is never edited.

In S1, kirimaspice starts in `runs/<id>/` and not beside the netlist. The files that commands such as `write` make stay there, as the program refuses to write outside the folder where it started. `inspect` runs before and after the simulation. The record then names every file that was read, with its SHA-256, and says whether one of them changed meanwhile. A program without `inspect` still runs, but its waveforms have no link to the schematic.

**SPICE-06 Pause, resume, step**　The program pauses after the point that it is solving. No point is added for a pause: **Run Until** stops at the first ordinary point at or after the given time. A run that was paused and resumed any number of times without a change therefore writes the same values as one without a pause. **Pace** limits how much simulated time passes per second. While a pause has been requested but not reached, the panel says so.

These rules were added with S3:

- **The panel opens by itself** at the first pause or after half a second of a transient. If the user closes it, the run goes on without it. Its axis reaches to `TSTOP` from the start.
- **It follows the run** to the next transient of the netlist, unless a cursor is set or a part is zoomed. Both stay when the run has ended.
- **The time spent in pauses** does not count towards the time limit of a run.
- **The program is asked** with `--help` whether it takes requests, and only after the confirmation, as nothing starts before it (RUN-01). An older kirimaspice runs as in S1. **Start Paused** does not start with one, because the run would not wait.
- **The links to the schematic** need the record and come with it, at the end of the run.

**SPICE-07 Stop**　The program finishes the current point, completes the raw file and exits. If it does not answer within the grace period, the rules of [RUN-03](spec.md#5-running-and-storing) apply, and the complete points in the file stay readable. A stopped run is recorded as **Cancelled**, with its waveform and the time that it reached. The confirmation says that a program up to 0.0.4 discards the waveform.

**SPICE-08 Settings during a run**

| Setting | During a run | Notes |
| --- | --- | --- |
| `METHOD`, `MAXORD` | At the next accepted point | Integration restarts there with the [startup steps](https://github.com/kurochan001/kirimaspice/blob/9c83e8f771616a05eee833efcd3d651ab6d5ff01/docs/TRANSIENT_ANALYSIS.md#integration-methods) that follow a corner of a source, and the history builds up again |
| Step size, `ADAPTIVE_STEP`, `TRTOL`, `LTE_RELTOL`, `LTE_ABSTOL`, `CHGTOL`, `ERROR_EST` | At the next accepted point | Integration restarts there too |
| `RELTOL`, `ABSTOL`, `VNTOL`, `ITL4`, `ITL5` | At the next accepted point | No restart |
| `TSTOP` | Any time after the present one | Defaults that a source took from `TSTEP` or `TSTOP` keep their values, or the waveform before the change would no longer fit |
| DC value of a source without a waveform, resistance | At the next accepted point | Integration restarts there |
| `TEMP`, `GMIN`, `UIC`, `.IC`, `TSTART`, capacitance, inductance, model parameters, connections | **Next run only** | Whether a changed capacitor keeps its charge or its voltage would first need a rule |

- A group of changes applies completely or not at all. A value equal to the present one changes nothing and causes no restart.
- The answer names the time, the number of the point and the old and new values. The waveform panel shows a mark there.
- Settings may be changed while running or paused. The rule is the same.

Rules added with S4:

- **The program names the settings,** their kinds and their present values. The extension keeps no list of its own, only descriptions.
- **Elements are entered by name,** and the present value appears before the new one is asked for. The schematic does not offer them yet.
- **A group has up to 100 values,** and one run takes up to 1,000.
- **Marks are numbered** in the order of the changes, and the list below the waveforms explains them. After a change of `TSTOP`, the axis of the run ends at the new time.

**SPICE-09 Origin of a result**　`changes.jsonl` holds every change with its time. Such a run is marked **changed during the run** wherever it appears, and it is not compared with others as an equal. **Run Again from the Start** and **Copy as .OPTIONS** turn the last settings into a normal run.

- **`changes.jsonl` is written at once,** so that a change is known even if the end of the run is not. The record of the end holds the changes too.
- **Run Again from the Start** is offered when the run has ended. It is a new run with its own confirmation, which lists the values. kirimaspice gets them as `--set=<name>=<value>` and computes as if they stood in the netlist. Such a run is marked **other values than in the netlist**. A program without `--set` starts nothing.
- **Copy as .OPTIONS** writes an `.options` line. What belongs to the `.tran` line or to an element is in comments, because the extension does not interpret the netlist.

**SPICE-10 A step that does not converge**　The run pauses instead of ending. The message names the nodes that did not settle, and the schematic marks them. The user can change settings and try the step again, or stop. In a batch run it still ends with exit code 1.

The first part of S5 shows the nodes **after a failed run**. It takes `nonconvergence.nodes` from a verified
`kirimaspice.result/1` report when both exit codes are 1 and the inputs still match the drawing.
Mark the exact nets of the instance by name and symbol. Keep the list accessible without a waveform or a mouse.
Do not read names from warnings. Clear the marks on an edit or a new run. Older reports still open.

**Retrying a step (T50)**　Use the `retryStep/1` extension of
[run control](https://github.com/kurochan001/kirimaspice/blob/main/docs/RUN_CONTROL.md). Version 0.0.5 does not have it.

The [packaged desktop checks](acceptance.md#integration-results) covered fixed and adaptive time steps on both macOS and Ubuntu. Builds from the v0.0.5 tag exited 1 in all four failure cases. The post-release build at `60f1a7ae` supports retry even though `--help` does not list `retryStep/1`. The service confirms support through the control protocol before enabling retry.

- Between the extension and service, add an optional `features` array to the service's `hello` reply.
  Only if it includes `spice.retryStep/1` may the new extension send `retryStep:true` with `runs.start`.
  Without this request the service does not opt in. Older combinations retain their previous controls.
- Opt in only for an interactive run after confirmation. Keep the `--help` check for control.
  If available, the service sends a plain `hello` before the first `run`. Only if advertised, enable the extension
  with `hello` and check the answer. Honor a paused start. If the extension is absent, continue as before.
  Keep reading events during negotiation. Never start with an uncertain opt-in. Always allow stopping.
  On an uncertain opt-in reply check again with a plain `hello`. If still unknown, explain and stop without relaunching.
- For a `paused` event with reason `nonconvergence`, show the pause, last accepted time, failed width and nodes.
  No failed point enters the waveform. Make the list and actions available even with zero points or a closed panel.
  Exclude time paused from the run timeout.
- Only after negotiation may the service and extension accept this reason. Check the run, analysis, failure identifier
  and notification order. Match the paths and hashes of every input from inspection, the actual `files` and the current
  drawing, with no unsaved edits, before applying the existing instance matching rules for marks.
  Never open a path from an event. Never guess missing names. Even if the list cannot be verified, keep settings,
  retry and stop available. Clear live marks on edits, changed inputs, acceptance of a retry, termination or another run.
- Offer keyboard access to “Change settings”, “Retry the same step” and “Stop”. Disable ordinary run and single step.
  Take the list of settings from the program. Never loosen tolerances automatically. Send `set` and `retry` through
  `runs.control` with the same `runId` and current `params.failureId`. Enable retry only after confirmation
  of an effective difference. Record each confirmed change exactly once under SPICE-09.
- Serialize changes and retries. On a delayed reply, reconcile with `status` and events without resending.
  Show computation in progress on acceptance. Return to an ordinary pause on the first accepted step.
  Another failure replaces the diagnostic. Refuse malformed notifications. If recovery is impossible, show
  the reason and keep Stop available. Use SPICE-07 to stop. Verify final results separately from live marks.
  A saved record cannot retry a step.

**SPICE-11 Safety**　[ENV-01 to ENV-09](spec.md#6-execution-environments-and-behavior-on-failure) apply unchanged: nothing starts in Restricted Mode, nothing listens on a port, and the panels load no script from outside. The new settings `kirimasim.spicePath` and `kirimasim.spiceLibraryFolders` are user settings that a workspace cannot override.

### Commands

| Command | Stage | Effect |
| --- | --- | --- |
| Kirimasim: Run SPICE Netlist… | S1, implemented | Preview, confirmation, batch run. Also in the title bar of the editor and in Explorer |
| Kirimasim: Open SPICE Waveform | S1, implemented | Opens a raw file or an AC table. The waveforms of a run open by themselves, and again from **Runs** |
| Kirimasim: Open SPICE Schematic | S2, implemented | Inspects the netlist and draws it. Also in the title bar of the editor and in Explorer |
| Show in Netlist | S2, implemented | A button of the schematic. Goes to the selection in the file |
| Rotate, Mirror, Undo, Redo, Auto | S7a, implemented | Buttons of the schematic. [Move the symbols](../README.md#moving-the-symbols-s7a) |
| Add…, Connect…, Disconnect, Value…, Delete | S7b, implemented | Buttons of the schematic. [Edit the netlist](../README.md#editing-the-netlist-s7b) |
| Show in Schematic, Show in Waveform | S1, implemented | A click on a signal in the panel, and a button of the schematic. They go to the selection in the other view |
| Kirimasim: Run SPICE Netlist Paused… | S3, implemented | Like **Run SPICE Netlist…**, but waits at the first point of the transient |
| Pause, Resume, Step, Run Until…, Pace…, Stop | S3, implemented | [Buttons of the waveform panel](../README.md#pausing-and-watching-a-run-s3). All but **Stop** are commands too, and for that one there is **Cancel Run…** |
| Settings…, Run Again from the Start…, Copy as .OPTIONS | S4, implemented | [Buttons of the waveform panel](../README.md#changing-settings-during-a-run-s4). The first is also the command **Change Settings of SPICE Simulation…** |

S2 also registers the language `spice` for `.sp`, `.cir`, `.ckt` and `.spice`, with a small highlighting grammar of our own. How it gets along with other SPICE extensions is not confirmed. If two of them claim the same file, `files.associations` in the settings decides.

## What kirimaspice has to add

[kirimaspice v0.0.5](https://github.com/kurochan001/kirimaspice/releases/tag/v0.0.5) includes K1–K7. K1 was already available in v0.0.4. T50 also needs the optional [`retryStep/1` protocol](https://github.com/kurochan001/kirimaspice/blob/60f1a7ae68b1ca6879e889c8c4edcfb6e6bd3490/docs/RUN_CONTROL.md) added after v0.0.5.

| | Addition | Used by |
| --- | --- | --- |
| K1, [done](https://github.com/kurochan001/kirimaspice/blob/main/docs/INSPECT.md) | `kirimaspice inspect --format=json <netlist>`: circuits, instances, terminals, nets, values, and the file, line and column of each element and node name | S2, S7 |
| K2, [done](https://github.com/kurochan001/kirimaspice/blob/main/docs/RUN_CONTROL.md) | A binary raw file that grows with every accepted point. The number of points in its header is brought up to date at each pause and at the end | S3 |
| K3, [done](https://github.com/kurochan001/kirimaspice/blob/main/docs/RUN_CONTROL.md) | `--control=stdio` with `run`, `pause`, `step`, `pace`, `finish` and events, for fixed and adaptive steps | S3 |
| K4, [done](https://github.com/kurochan001/kirimaspice/blob/main/docs/RUN_CONTROL.md#settings-during-a-run) | One function of the transient solver that changes settings at an accepted point, used by `get` and `set` and later by the C interface. For a run from the start, [`--set`](https://github.com/kurochan001/kirimaspice/blob/main/docs/REFERENCE_MANUAL.md#other-values-than-in-the-netlist) gives the same settings in place of those of the netlist | S4 |
| K5, [done](https://github.com/kurochan001/kirimaspice/blob/main/docs/RUN_RESULT.md) | `--result=<file>` with the version, arguments, exit code, hashes of the files read, measures and the reason of a failure | S5 |
| K6, [done](https://github.com/kurochan001/kirimaspice/blob/main/docs/REFERENCE_MANUAL.md#further-signals-in-the-output-files) | `--probe=<signal>` to record further voltages, currents and operating values without editing the netlist | S5 |
| K7, [done](https://github.com/kurochan001/kirimaspice/blob/v0.0.5/docs/INSPECT.md) | `inspect --stdin`, which reads the text of a netlist that is not saved yet, a list of the model cards with their places, and the end of every element, added in [`1e692a9`](https://github.com/kurochan001/kirimaspice/commit/1e692a9) | S7b |

K1 came with [`b0b1e20`](https://github.com/kurochan001/kirimaspice/commit/b0b1e20) and is in version 0.0.4 of kirimaspice. [Its page](https://github.com/kurochan001/kirimaspice/blob/main/docs/INSPECT.md) defines the format. Shortened, with one element of [cmos_inverter.sp](https://github.com/kurochan001/kirimaspice/blob/main/examples/cmos_inverter.sp), it looks as follows. Every element of the circuit appears, and `files` lists what was read. Lines and columns count from 1, and columns count bytes, as in kirimasim.

```json
{"schema": "kirimaspice.inspect/1",
 "tool": {"name": "kirimaspice", "version": "0.0.4"},
 "files": [{"path": "cmos_inverter.sp", "sha256": "…"}],
 "circuits": [{"name": "", "ports": [], "elements": [
   {"name": "MP", "kind": "pmos", "location": {"file": 0, "line": 5, "column": 1},
    "terminals": [{"name": "d", "net": "out", "location": {"file": 0, "line": 5, "column": 4}}],
    "model": {"name": "PCH", "location": {"file": 0, "line": 5, "column": 19}},
    "value": {"text": "W=5u L=1u", "location": {"file": 0, "line": 5, "column": 23},
              "end": {"file": 0, "line": 5, "column": 32}}}]}],
 "instances": [], "supplies": [{"net": "vdd", "source": "VDD", "volts": 1.8}], "globals": []}
```

K3 came with [`bc2f94c`](https://github.com/kurochan001/kirimaspice/commit/bc2f94c) and is available in v0.0.5. [Its page](https://github.com/kurochan001/kirimaspice/blob/main/docs/RUN_CONTROL.md) defines the messages. Requests carry an `id`, and events do not. `points` tells the reader how much of the raw file is complete. Shortened, a run looks as follows. `get` and `set` came with K4 in [`49cb2dd`](https://github.com/kurochan001/kirimaspice/commit/49cb2dd), and the option `--set` in [`8bd87fa`](https://github.com/kurochan001/kirimaspice/commit/8bd87fa).

```text
→ {"id":1,"method":"hello"}
← {"id":1,"result":{"schema":"kirimaspice.control/1",…}}
← {"event":"started","analysis":"tran","plot":0,"start":0,"stop":0.001,…}
← {"event":"paused","reason":"start","time":0,"points":1,…}
→ {"id":2,"method":"run","params":{"until":2e-4}}
← {"id":2,"result":{"state":"running"}}
← {"event":"progress","time":1.1e-4,"points":222,"step":5e-7,…}
← {"event":"paused","reason":"until","time":2e-4,"points":402,…}
→ {"id":3,"method":"set","params":{"settings":{"METHOD":"gear2"},"elements":{"R1":200}}}
← {"id":3,"result":{"time":2e-4,"points":402,"restart":true,"changes":[{"setting":"METHOD","old":"auto","new":"gear2"},…]}}
→ {"id":4,"method":"finish"}
← {"id":4,"result":{}}
← {"event":"finished","reason":"request",…}
```

Between the extension and the service, S2 has added [`spice.preview`, `spice.inspect` and `spice.read`](interfaces.md#spice-netlists). Since S3 the runner has [`runs.control`](interfaces.md#spice-netlists) for these requests, and `runs.settings` for the present settings since S4. A waveform connection offers [`waves.open`, `waves.plot`, `waves.read` and `waves.at`](interfaces.md#spice-netlists) since S1, and `waves.grow` since S3. One reply holds one signal, a range and a width in pixels, and stays below the 1 MiB frame limit.

| File in `runs/<id>/` | Written by | Stage |
| --- | --- | --- |
| `request.json`, `completion.json`, logs | The runner, [as today](reference.md#files-of-a-run) | S1 |
| `waves.raw`, AC table | kirimaspice | S1 |
| `changes.jsonl` | The runner, from the answers to `set` | S4 |
| `kirimaspice.json` | kirimaspice | S5 |

## Stages

| Stage | Content | Complete when |
| --- | --- | --- |
| S0, [done](spice-s0.md) | Prototype on a branch. Layout of all examples of kirimaspice and of larger subcircuits. Live drawing with the C interface as a stand-in for K3 | A note records layout time, crossings and overlaps, the delay from an accepted point to the screen, and the delay of a pause. It confirms or changes decisions 3, 5 and 6 and the limits |
| S1, implemented | Batch runs, run records, the waveform panel and its links to the schematic | Every example of kirimaspice that writes a raw file or an AC table can be run and shown. Every value read equals the file. Works on macOS, Linux, WSL2 and over Remote SSH. [Checked so far](history.md#runs-and-waveforms-of-spice-netlists-s1): macOS |
| S2, implemented | K1, the schematic, cross-probing with the netlist, the language `spice` | Every element of every example is drawn, and every drawing passes the read-back. Every element and node name leads to its place, also in included files and subcircuits. Works on the systems named for S1. Checked so far: [macOS](history.md#the-schematic-of-a-spice-netlist-s2) and [Ubuntu](history.md#spice-schematics-and-kirimasim-075-on-ubuntu-s2-s7a-v3) |
| S3, implemented | K2, K3, pause, resume, step, pace, live waveforms, stopping without loss | 100 pauses at random points leave the values identical, bit for bit, for fixed and adaptive steps. A stopped run can be opened. [Checked](history.md#pausing-and-watching-runs-of-spice-netlists-s3) on macOS |
| S4, implemented | K4, settings during a run, `changes.jsonl` | For every setting of SPICE-08, the points before the change are identical to those of the unchanged run, and the error against an exact solution stays within the limit set in the proposal. Refused values change nothing. [Checked](history.md#settings-during-a-run-of-spice-netlists-s4) on macOS |
| S5, including marks after failure and retry in T50 | K5, K6, operating values and [cursor values on the schematic](#waveforms), marks for nodes that did not converge, measures as a table | Every value on the schematic equals the value in the file at that point. [Checked](history.md#values-of-a-run-on-the-schematic-s5) on macOS, and so is [the table of measures](history.md#measures-and-missing-currents-of-a-spice-run-s5) with the missing currents |
| S6 | Later, each with its own decision: comparing two methods from the same pause, mixed-signal runs through [kirimasim-ams](https://github.com/kurochan001/kirimasim-ams) | Set in its proposal |
| S7a, implemented | [Moving symbols](#drawing-a-circuit): drag, rotate, mirror, the file with the places | Every drawing from places passes the read-back, whatever was moved. The netlist never changes. Checked so far: [macOS](history.md#moving-the-symbols-of-a-spice-schematic-s7a) and [Ubuntu](history.md#spice-schematics-and-kirimasim-075-on-ubuntu-s2-s7a-v3) |
| S7b, implemented | K7, [editing the netlist](#drawing-a-circuit): adding, connecting and deleting elements, editing values | Every step passes the read-back and leaves all other lines of the netlist as they were. A drawn circuit gives the same result as the same netlist written by hand. [Checked so far](history.md#editing-a-netlist-in-its-schematic-s7b): macOS |

**Order, decided on 2026-12-27: K1, then S2, then S7.** The numbers are names and not the order.

1. **K1**, done, is work in kirimaspice. Showing a circuit and drawing one both need it.
2. **S2**, implemented, shows the circuit of a netlist, placed as [S0](spice-s0.md#schematics) tried it. S1 then links it to the waveforms.
3. **S7** adds drawing to the page of S2. **S7a** moves the symbols, and **S7b** edits the netlist with the help of **K7** in kirimaspice. All three are implemented.

**S1** followed on 2026-12-28. It needs nothing from kirimaspice beyond K1. The same holds for the **values on the schematic**, the first part of S5, which followed on the same day. **S3**, with K2 and K3, came next, then **S4** with K4, and then the **table of measures** and the **missing currents** of S5 with K5 and K6, all also on 2026-12-28. K6 also supplies the operating values of the selected transistor. On 2026-12-29 the extension also supported retry after a failed transient step. S6 awaits a separate decision. S7 and P14 M2 do not touch the same page: the SPICE schematic has one of its own.

## Tests

The numbers continue those of the [acceptance tests](acceptance.md) and move there with each stage. T43–T45, T52 and the part of T51 for S2 are [there](acceptance.md#schematics-of-spice-netlists-s2), T41 and T42 [below them](acceptance.md#runs-and-waveforms-of-spice-netlists-s1), T46, T47 and the part of T51 for S3 [after those](acceptance.md#pausing-and-watching-a-spice-run-s3), and T48, T49 and the part of T51 for S4 [behind them](acceptance.md#settings-during-a-spice-run-s4).

| ID | Stage | Case | Expected |
| --- | --- | --- | --- |
| T50 | S5 | A step that does not converge | For fixed and adaptive steps, pause at the accepted point and mark the matching drawing. Change settings, retry at the failed width and accept just one step. Check repeated failure, cancellation and legacy termination too |
| T51 | S5 and later | Restricted Mode, a library outside the folder, control messages of the wrong form | Nothing starts, nothing outside is opened, and the message is refused |
| T52 | S7b | Place, wire, move, delete and undo in a netlist with comments, continuation lines and a subcircuit used twice | Only the lines concerned change, each step passes the read-back, and undoing everything restores the text byte for byte |

## Risks

- **Large analog blocks may stay hard to read.** The Weave paper reports that deep cascades become long chains. The hierarchy of subcircuits limits the size of one drawing, and [moving the symbols](../README.md#moving-the-symbols-s7a) helps where the automatic placement does not.
- **A change of method can make a result worse.** Backward Euler raised the error about a hundredfold in the measurement above. This is why such runs are marked and can be repeated from the start.
- **A long step delays a pause.** In [S0](spice-s0.md#live-waveforms-and-pauses), a step took 67 ms in a mesh of 40,000 circuit nodes, and the longest pause 139 ms. K3 waits for the end of the step. A stop does not: after three seconds without an answer the program is ended, and the complete points stay.
- **kirimaspice is at an early stage.** Its [known issues](https://github.com/kurochan001/kirimaspice/blob/main/KNOWN_ISSUES.md) apply to every result shown here.
- **Not confirmed:** raw files of other simulators in the panel, and Windows without WSL2, which stays out of scope.

## Out of scope

Running other SPICE simulators, language features such as completion, and digital waveforms in the new panel.

## Approvals

The maintainer decided the first two on 2026-12-25, numbers 4, 5 and 7 on 2026-12-27 and numbers 3, 6, 8 and 9 on 2026-12-28. Of the four changes proposed by the [result of S0](spice-s0.md#what-should-change-in-the-plan), K1 contains the third, S2 the first, S1 the second and K3 the fourth.

1. This plan and the names S0–S7 and K1–K7. **S0–S4, S7, K1–K4 and K7 were approved**, S3, S4 and K2–K4 under the maintainer's advance approval of recommended choices on 2026-12-28. Every other stage and addition starts after its own approval.
2. An exception for SPICE results to the exclusion of a waveform viewer in the specification. **Approved.** [Section 1](spec.md#1-purpose-and-design-decisions) names it.
3. Control through standard input and output with the form of P9. **Decided on 2026-12-28: yes**, as recommended, under the same advance approval. [Its page](https://github.com/kurochan001/kirimaspice/blob/main/docs/RUN_CONTROL.md) in kirimaspice defines the messages.
4. `nlohmann/json`, which kirimaspice today uses in its tests only, or a small reader of its own for K1 and K3. **Decided on 2026-12-27: `nlohmann/json`**, under kirimaspice's rules for dependencies.
5. Fewer confirmations: after the first confirmation of a netlist, inspecting it again when it is saved needs no further one while the executable and its hash stay the same. **Decided on 2026-12-27: yes, for `inspect` only.** Runs keep their confirmation.
6. The drawing of waveforms with our own Canvas code. **Decided on 2026-12-28: yes**, as recommended. No chart library was examined, and one would be a second runtime dependency.
7. The order K1, S2, S7, and with it drawing a circuit, which this plan had left out of scope. **Decided on 2026-12-27.**
8. The specification of S7 as [SPICE-12](#drawing-a-circuit) states it, in the order S7a, K7, S7b. **Approved on 2026-12-28.** The page asks once per netlist before it creates the file with the places.
9. The values on the schematic as [SPICE-13](#waveforms) states them, as a first part of S5. **Decided on 2026-12-28**, under the maintainer's advance approval of recommended choices. They need nothing new from kirimaspice.
10. Show the operating values of the selected transistor below the schematic. Offer a new run with the missing signal and ask before starting it. Keep the netlist intact. **Approved on 2026-12-28** for this part of S5.
11. Mark nodes after a failed run as described under SPICE-10. **Approved on 2026-12-28.** Pausing and retrying that step are outside this approval.

The later [T50 implementation and tests](history.md#retrying-a-failed-transient-step-t50-2026-12-29) cover pausing and retrying at a failed transient step with `retryStep/1`.

## Sources

- kirimaspice at `9c83e8f`: [transient.h](https://github.com/kurochan001/kirimaspice/blob/9c83e8f771616a05eee833efcd3d651ab6d5ff01/include/kirimaspice/transient.h), [transient session](https://github.com/kurochan001/kirimaspice/blob/9c83e8f771616a05eee833efcd3d651ab6d5ff01/src/solvers/transient_session.cpp), [output formats and options](https://github.com/kurochan001/kirimaspice/blob/9c83e8f771616a05eee833efcd3d651ab6d5ff01/docs/REFERENCE_MANUAL.md#output-formats), [transient guide](https://github.com/kurochan001/kirimaspice/blob/9c83e8f771616a05eee833efcd3d651ab6d5ff01/docs/TRANSIENT_ANALYSIS.md)
- Main project: [P9](https://github.com/kurochan001/kirimasim/blob/98338a64a3edaad3926a43c55766490096c40026/docs/notes/p9-simulation-control-plan.md), [P14](https://github.com/kurochan001/kirimasim/blob/98338a64a3edaad3926a43c55766490096c40026/docs/notes/p14-integrated-debug-plan.md)
- "Weave: Verified Netlist-to-Schematic Conversion via Layered Graph Layout", [arXiv:2607.03835](https://arxiv.org/abs/2607.03835)
- F. Skarman et al., ["Surfer — An Extensible Waveform Viewer"](https://link.springer.com/chapter/10.1007/978-3-031-98685-7_19), CAV 2025, and [Surfer issue 391](https://gitlab.com/surfer-project/surfer/-/issues/391)
- Earlier simulators with such controls: the [ngspice manual](https://ngspice.sourceforge.io/docs/ngspice-html-manual/manual.xhtml) lists `resume`, `alter` and `option`, and the [PSpice User Guide](https://resources.pcb.cadence.com/i/1180526/466) describes changing tolerances in a paused run and pausing when a step does not converge. Only the manuals were read
