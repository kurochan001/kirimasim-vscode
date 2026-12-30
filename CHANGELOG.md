# Changelog

[日本語](CHANGELOG.ja.md) · [README](README.md) · [Development history](docs/history.md)

## Unreleased

- Lint notifications include ambiguous matches, unmatched debt, and unused or expired waivers even when a report contains no findings.

- Lint notifications now open only the report they refer to. Search all active reports from the command palette by profile and configuration digest prefix.

- **Show Lint Findings…** shows a waiver’s reviewer, reason and last valid UTC date. An expired waiver clears its report even if the files stay unchanged.

- Fixed a false lint pass when multiple findings could use a single review decision. The reader now checks all baseline entries and waivers and rejects inconsistent statuses.

- **Open Lint Gate…** reads the selected gate output folder, verifies the receipt and reports new findings, known debt and waivers without running tests.

- Saved lint reports now populate **Problems** for verified files throughout the project, including unopened files. Closing an editor keeps its diagnostics.

- **Show Lint Findings…** now follows verified macro arguments even when the expansion has no physical range. The bilingual examples also cover constrained randomization.

- Mixed lint reports check input roles against their directories. Only verified testbench warnings offer comparison previews.

- **Open Lint Report…** checks the exact report bytes and CLI exit code when the selection includes a gate receipt.

- A selection opened by **Show Lint Findings…** now works directly with related locations and comparison previews.

- Saved lint reports now check header search order. Regenerate older reports and selections that have headers without include records.

- **Preview Lint Comparison…** offers a read-only diff for supported `KL-TB-001` comparisons. Findings distinguish new issues, known debt and reviewed waivers.

- **Show Related Lint Locations…** opens declarations checked against the saved inputs. The hover lists related ranges and **Problems** links to those in the same document.

- When an external editor briefly empties or replaces a valid SPICE layout file, the schematic checks it again before discarding the saved positions.

- When rereading a saved SPICE waveform, the reader checks the bytes even if the file size and timestamps stayed the same. This prevents mixing values from different runs.

- [Saved lint reports](docs/lint.md) now mark verified SystemVerilog expressions in editable files, with optional summaries, hovers and Problems. No lint CLI runs.
- [Error locations](https://github.com/kurochan001/kirimasim-vscode/issues/8) in **Runs** and **Regression** now show counts and first messages. Each location can lead to its source and its first time in a waveform.
- The [SPICE version table](README.md#spice-versions), VS Code settings and reader help now distinguish kirimaspice v0.0.5 from builds with step retry. The development VSIX links to the guides on `main`. Release packages keep links to the matching tag.
- An interactive transient can now pause after a Newton failure. Change a Newton setting and choose **Retry the Same Step** to try the failed width again. This requires a kirimaspice build with `retryStep/1` after v0.0.5.

- **SPICE netlists (S2):** draw the circuit of a netlist beside its text with **Open SPICE Schematic**. A selection is marked on both sides, and the drawing follows each save. Its connections are compared with the netlist before it is shown. This needs [kirimaspice](https://github.com/kurochan001/kirimaspice) 0.0.4 or later.
- **Moving symbols (S7a):** drag, rotate and mirror the symbols of a SPICE schematic, with undo. The places are kept in `<netlist>.layout.json` beside the netlist, which itself is not changed.
- **Editing in the schematic (S7b):** add, connect, disconnect and delete elements and edit their values in the drawing. Each step changes only the lines concerned in the open netlist and can be undone. kirimaspice reads the changed text first, and nothing is changed if the circuit would differ from what was asked for. This needs kirimaspice v0.0.5 or later.
- **Running SPICE netlists (S1):** simulate a netlist with **Run SPICE Netlist…** and look at the waveforms in a panel with zoom, two cursors, logarithmic axes, and decibels with phase for AC. A net or an element of the schematic leads to its waveform and back. The run has a record like the others, and nothing is written beside the netlist. **Open SPICE Waveform** opens saved raw files and AC tables.
- **Values on the schematic (S5):** the voltages and currents of the last run appear in the circuit, at the point of cursor A or at the operating point. They never cover anything.
- **Measures of a SPICE run (S5):** a table below the waveforms shows what the `.measure` lines of the netlist gave, and why one failed. This needs kirimaspice v0.0.5 or later.
- **Missing currents (S5):** where a run has not recorded the current of an element, the waveform panel offers to run again with it. The netlist stays as it is. This needs kirimaspice v0.0.5 or later.
- **Transistor operating values (S5)** appear below the schematic for the selected transistor. Select a missing value to request it in a new run after confirmation. This uses `--probe` in kirimaspice v0.0.5 or later.
- **Did not converge (S5)** marks up to three nets after an operating point or transient fails, even before the first waveform point. This requires kirimaspice v0.0.5 or later with `nonconvergence` in `--result`. A recovered warning leaves no mark.
- **Pausing SPICE runs (S3):** the waveforms of a longer transient appear while it is computed. Pause, resume, go on point by point or until a time, and limit the pace, in the waveform panel or by command. A stopped run keeps its points, and a pause changes no result. This needs kirimaspice v0.0.5 or later.
- **Settings during a SPICE run (S4):** change the integration method, the steps, the tolerances, a source or a resistor in the middle of a transient. The waveforms and the record show where. Afterwards run again from the start with these values, or copy them for the netlist. This needs kirimaspice v0.0.5 or later.
- Files with `.sp`, `.cir`, `.ckt` and `.spice` are highlighted as SPICE netlists.
- **Coverage:** bins are shown with their names, which kirimasim 0.7.5 or later writes.
- **Reports of kirimasim-formal-native:** the details show what a verdict depends on besides the assumptions, such as `--free` or a C function. They also name more kinds of choices that the evidence needs. A trace with one of these was shown as **evidence unverified** before. Designs without a clock and checks in an `always_comb`, which its version `acc26b4` accepts, are named as such.
- **Native with antecedents:** a new choice for formal runs finds assertions that pass only because nothing triggers them. They are marked **never triggered**, or **trigger undecided** if the checker ran out of time.
- **Comparisons of two regressions:** the coverage goals of the plan are listed, those no longer reached first, and the diagnostic reruns with the verdict of their first run.
- **Regressions of the UVM template:** **Runs** also shows the number of simulations that passed, the answers of the formal checks and the coverage of each build. The details of a failed attempt name each simulation that failed and the command that repeats it.
- **Running a regression:** **Run Regression…** runs a verification plan with kirimasim-regress, as a whole, by tests or by a tag. It shows the progress, can be stopped and opens the result.
- **The regression of a UVM project (U8):** **Run UVM Regression…** starts `dv.py regress` of a project made from the UVM template, by a tag of its item table, and opens the summary with the merged coverage. The evidence and the formal checks can be included.
- **Large files** open in about half the time. A coverage file of 55 MB takes about two seconds.
- **Correction:** a regression of `dv.py regress --wave-rerun` was shown with **Conflicting summary**, because the second runs were counted as jobs.
- **Correction:** a rerun of a failed attempt keeps the options `--uvm` and `--sync-random` of a regression of the UVM template. It ran with the Accellera UVM and fixed synchronizers before. **Runs** also shows how many simulations reported random synchronizer depths.
- **Correction:** a report of kirimasim-formal-native could be refused although it was valid. This happened when every target was decided but the search for a path of the full depth ran out of time. It now opens with its witnesses and a warning.
- **Correction:** kirimasim takes a source whose path contains `*` or `?`, or a name that starts with `...`, as a pattern. A run then read files that were not chosen. The extension now refuses such a source before the confirmation.
- **Correction:** a line break inside a name or message of a result file could look like a line of its own in the details. The text after it now stands behind a bar.
- **Correction:** in a narrow panel, the buttons above a schematic could lie outside it. They now move to a line of their own. A click on the drawing no longer puts a frame around it.
- **Development**　[Check the commit on a local Mac](README.md#building-and-testing) before pushing. GitHub checks pushes and fork pull requests on Ubuntu and runs macOS checks on request before a release.

## 0.1.0 (2026-12-27)

The first release, as a VSIX on GitHub. It covers the stages V0 to V2 and the first part of V3.

- **Saved results (V0):** open results of simulation, formal verification and UNR scans, and compare the same cover point across them. The extension compares only results that it has matched to the same design.
- **Runs (V1):** simulate with five presets, inspect a design, run formal verification and scan a UNR plan. Each run asks first, writes to a new directory under `runs/` and can be stopped.
- **Coverage (V1):** line, branch, expression, FSM and toggle counts and cover points, with the way to the RTL if it is unchanged.
- **Regressions (V1):** results of kirimasim-regress with attempts, logs, measurements and comparisons. A failed attempt can be repeated.
- **Waveforms (V2):** open VCD and FST files in Surfer at a signal and a time, also in the window that is already open. A sample of a formal witness gets a time only from a confirmed UNR replay.
- **Schematics (V3, first part):** draw one module at a time, search its nodes and open their RTL. This needs kirimasim 0.7.4 or later.
- **UVM projects:** preview and create a project from kirimasim-uvm-template.

The display is in English and Japanese.

### Known limits

- The extension needs desktop VS Code 1.90 or later and Python 3.12 or later on Linux, macOS or WSL2. Native Windows is not supported.
- Surfer opens only from a local folder, not over WSL2 or Remote SSH.
- With kirimasim 0.7.1, turn off `kirimasim.waveformDigest` for presets 2 and 3.
- The formal checkers, kirimasim-unr and kirimasim-regress have no releases yet and have to be installed from their repositories.
- The icon is provisional.
