# kirimasim-vscode FAQ

[README](../README.md) · [Reference](reference.md) · [Troubleshooting](troubleshooting.md) · [Glossary](glossary.md) · [Specification](spec.md) · [Interfaces](interfaces.md) · [Acceptance tests](acceptance.md) · [日本語](faq.ja.md)

Before using a result as evidence, check the conditions in [open-source tools and approved uses](OPEN_SOURCE_TOOLS.md).

Draft specification 0.2 · Updated 2026-12-30

Answers to common questions. The grounds are in the specification; where this FAQ disagrees with it, the specification holds. The [glossary](glossary.md) explains the terms.

[In general](#in-general) · [Lint](#saved-lint-reports) · [UVM projects](#uvm-projects) · [Reading the display and verdicts](#reading-the-display-and-verdicts) · [Input files](#input-files) · [Environments and safety](#environments-and-safety) · [Contributing](#contributing)

## In general

### Can I install it now?

Yes. [Download the VSIX and install it](../README.md#installing). The extension is not on the Marketplace, so VS Code does not find it in a search and does not update it. You can also [build it from source](../README.md#building-and-testing).

### What can I do now?

V0, V1 and V2 are accepted. Compare a simulation miss with a formal witness in the [bundled example](../README.md#what-the-bundled-example-shows), or [run a simulation](../README.md#running-kirimasim-v1) and open [verified RTL from coverage](../README.md#opening-rtl-from-coverage). You can also inspect a design, run formal verification, scan a UNR plan, review saved regressions and [create a UVM project](uvm.md).

[V2](../README.md#opening-a-waveform-in-surfer-v2) opens local VCD and FST files in Surfer. The [schematic screenshot](../README.md#fsm-waveforms-and-schematic) uses an externally generated SVG. [Schematics of your own design](#can-i-see-a-schematic-of-my-design) are the first part of [V3](spec.md#7-implementation-order-and-completion-criteria), which is in progress.

### Why are the SPICE commands missing?

The published extension v0.1.0 predates SPICE support. [Build the extension from `main`](../README.md#building-and-testing), install that VSIX on the workspace host and open a trusted folder with a `.sp`, `.cir`, `.ckt` or `.spice` file. Set `kirimasim.spicePath` to the executable built from [kirimaspice v0.0.5 source](https://github.com/kurochan001/kirimaspice/releases/tag/v0.0.5). No simulator is needed to open saved waveform files.

### Why does a failed step end the run instead of pausing?

[These two features have different requirements](../README.md#spice-versions). kirimaspice v0.0.5 reports unsettled nodes after a failure. To change settings and retry a failed transient step in the same run, use a later build with `retryStep/1`. A failure at initial bias cannot be retried this way.

### Can I see a schematic of my design?

Yes, one module at a time, with kirimasim 0.7.4 or later. Choose **Inspect Design…**, then **Hierarchy and schematics**, and **Open Schematic** on an instance in **Design**. The [README](../README.md#drawing-a-schematic-v3) shows it with a saved example that needs no kirimasim. Links to waveforms and tracing across modules come [later](spec.md#7-implementation-order-and-completion-criteria). A prototype drew the picture below from the `fsm.sv` of the [bundled example](../README.md#what-the-bundled-example-shows) and [measured](https://github.com/kurochan001/kirimasim/blob/main/docs/notes/p14-m0-measurements.md) that the layout is fast enough. It showed every operator. The extension shows one node for each assigned signal instead.

![A schematic drawn by the prototype from fsm.sv. The port clk drives the registers lo and hi on the left. Their outputs pass through logic operators to two multiplexers on the right. The port en selects between the new and the old value, and each result returns to its register.](images/p14-m0-schematic.png)

### Where is the button to start a simulation?

Open a trusted folder and click **▶** in the **Runs** title bar of the Kirimasim sidebar. You can also open the Command Palette and choose **Kirimasim: Run Simulation…**. After you select the sources, enter the top module name and choose the measurements, the confirmation dialog shows the **Run** button. See the [sample steps and results screenshot](../README.md#running-kirimasim-v1).

### Why is there no waveform after the sample run?

Presets 1, 4 and 5 produce no waveform. Choose the [VCD or FST preset](../README.md#run-options-and-cancellation) for a new run, then open the waveform from its `result.json`. See [the two setup violations](../README.md#reading-the-timing-violations) for the clock edges to check.

### Which measurement preset should I choose?

| I need | Preset | Waveform | Code coverage | Input for a [UNR scan](../README.md#scanning-a-unr-plan-v1) |
| --- | --- | --- | --- | --- |
| The outcome and the cover counts only | 1 | — | — | Yes |
| A waveform that most viewers can read | 2 | VCD | Line and branch | No |
| A waveform in a compact format | 3 | FST | Line and branch | No |
| Expression and FSM counts, with kirimasim 0.7.1 | 4 | — | Line, branch, expression and FSM | No |

Each run uses one preset. Run again with another one if you need both. The [reference](reference.md#files-of-a-run) lists the arguments and files.

### Where are the files of a run, and may I delete them?

They are in `runs/<id>/` of the workspace folder. The extension never deletes them. To remove a run, choose **Close Results** and delete the whole directory. Add `runs/` to the `.gitignore` of your project, because the files contain paths and arguments. See [the files of each operation](reference.md#files-of-a-run).

### Why did the expression and FSM run exit with code 2?

Choose **View Run Record** and open `stderr.log`. If the message for `--code-coverage` lists only line, branch and toggle, the selected executable predates expression and FSM coverage. We reproduced this with 0.6.2 and 0.7.0. Set `kirimasim.executablePath` on the workspace host to a trusted kirimasim 0.7.1 and [run preset 4](../README.md#expression-and-fsm-coverage) again. The extension keeps the failed run and never silently switches presets. Other errors can also return 2, so check the message first.

### Does it replace the CLIs of kirimasim and the checkers?

No. Simulation, verification, replay and regression verdicts are the responsibility of each CLI, and the CLIs can still be used on their own. The extension is an entry point that reads and lays out their results. V0 starts no checker. V1 checks the settings, builds an argument array and asks for confirmation. It never executes command strings from reports.

### How does it differ from P14 (integrated debugging) of the main project?

They are separate pieces of work. V0–V4 are this repository's proposed stages, and M0–M5 of P14 are a plan of the main project. V0 handles only viewing saved results, and does not assume that the design DB described in P14 already exists. P14 extends the extension and the Python service of this repository, so no feature is implemented twice.

### Why a VS Code extension rather than a separate application?

Because source editing, search, diffs, the terminal and remote connections can be left to the editor. You can investigate the RTL in the same window while looking at verification results. Only the schematic, which needs dedicated drawing, is a Webview.

### Why put a Python service in between?

To keep checking results apart from the display code. Values that could lose precision, such as counters, seeds and time in steps, are checked as integers on the Python side and passed to the views as decimal strings. In V1 the service also starts and stops processes. P14 of the main project extends the same service. Communication goes over standard input and output, and no listening port is opened.

## Saved lint reports

### Why are there no lint commands in my installation?

The published v0.1.0 predates lint support. A [development VSIX](../README.md#installing) may also show 0.1.0. Check the package source and install it on the workspace host. Open the trusted project folder where lint ran. You can [try the saved examples](lint.md#open-a-report) without the CLI.

### Which command opens my report?

Use **Open Lint Report…** to select the report and the configuration and inputs saved separately for that run. Use **Open Lint Gate…** for a [gate folder](lint.md#open-a-pre-regression-lint-gate) containing `report.json` and `selected.json` with a matching digest and exit code. The report language and exact file bytes matter. **Open Results…** is for other result formats.

### How can lint pass with findings?

A completed check fails when it has a new warning or error. Advice, known debt and verified waivers can remain on a pass. **Show Lint Findings…** lists [waiver details](lint.md#verify-review-decisions). A waiver is valid through the stated UTC date. A lint pass says nothing about whether DUT tests ran.

### Why does the findings list differ from Problems?

The list includes waived findings and locations that cannot be marked. **Problems** includes verified ranges even in unopened files and avoids duplicating matching language diagnostics. A notification opens just its report. The palette searches [all active selections](lint.md#identify-the-selected-configuration).

## UVM projects

### Which folder should I select?

For **New UVM Project**, choose the existing parent as **Location** and the Git clone as **Template Path**. For **Open UVM Project**, choose the generated folder containing `project.toml`. The [folder diagram](uvm.md#before-you-start) shows all three for `my_dma`.

### Why do I need two confirmations?

**Run Preview** executes Python from the selected template. Review its origin first. **Create Project** writes the proposed files. A [plan ID](glossary.md#uvm-projects) ties creation to the proposal. If the template changes or the operation stops, [check the destination before retrying](uvm.md#troubleshooting).

### Where did the two project buttons go?

After creation, [the first documents](uvm.md#getting-started) replace the welcome buttons. Hover over the **Project** heading to find the new-folder and open-folder icons. Both commands also remain in the Command Palette.

### Does the Runs button start a UVM regression?

The **▶** button runs a simulation from selected source files. Creating a project does not start any tests. **▶ Run Regression…** in **Regression** [runs a plan of kirimasim-regress](../README.md#running-a-regression), also the simulations of a UVM project. For `dv.py regress` itself, with merged coverage, evidence and formal checks, open the project and choose [**▶ Run UVM Regression…**](../README.md#running-the-regression-of-a-uvm-project) in **Project**. A failed attempt can [run again](../README.md#running-a-failed-attempt-again).

## Reading the display and verdicts

What each display says, and what it does not:

| Display | What it says | What it does not say |
|---|---|---|
| Simulation: attempts, 0 successes | The stimulus never made the point hold | That the point cannot be reached |
| Formal `COVERED` (per property) | A witness exists within the given depth | That the simulation hit the point |
| `NOT_REACHED`, `INCONCLUSIVE` | Nothing was decided within the given depth | That the point is unreachable |
| `BOUNDED_SAFE` | No violation within the given depth | Safety beyond that depth |
| UNR `MISS / NOT_RUN` | The simulation missed the point; reachability was not checked | Whether the point can be reached |
| UNR `REACHABLE`, sample 2 at 25 ns in the replay | A witness was replayed on the original DUT, and the cover first held at that edge | That the simulation that missed the point reached it, or that 25 ns is a time in that simulation |
| Exit code 0 | The process ended with 0 | That the run passed |
| Provenance unverified | A person selected the pair | That the results come from the same design |

### The simulation missed a point, but formal verification says `COVERED`. Which is right?

Both are, under different conditions. The example simulation holds the input with `+idle`, so it never reaches `cp_10`. Formal verification left the input `en` free and searched for an input sequence that advances to `10`. The extension shows the two side by side, but reading the formal `COVERED` leaves the simulation's success count at 0. The next step is to replay the witness on the original DUT and add it to the tests.

### Why is `cp_11` not shown as unreachable?

Because there is no proof of unreachability. The native checker's `NOT_REACHED` means "no witness was found up to depth 3" and says nothing about longer behavior. The fork's `INCONCLUSIVE` is the same. The extension never reinterprets a checker's output as `UNREACHABLE` or `PROVEN`; in the acceptance tests, showing that is a failure.

### There is a formal witness, but UNR still says `MISS / NOT_RUN`

Because U0 `scan` does not check reachability. `NOT_RUN` means the reachability verdict was not run, and the reason is `SCAN_ONLY`. A formal result opened separately never rewrites UNR's verdict. UNR itself searches for witnesses with `analyze`, from U1a on. You can [open its saved output](../README.md#reviewing-a-saved-unr-analysis-v2) to see the verdicts and replays.

### It says "provenance unverified". What is missing?

Grounds showing that the two results came from the same design. The extension checks input hashes, the kind, full name and coordinates of the point, the mapping between DUT and instance, initial values, assumptions and so on, and puts a pair in the same row only when the grounds are complete. The bundled formal example has no DUT hash, so even a pair that a person selects is provenance unverified. Such a pair goes in a separate box, without merged counts, without automatic navigation to the counterpart's RTL, and without reuse for exclusions.

### How many ns is sample 2?

The formal result alone does not say. A sample is the number of an observation point at a clock, not a time. Only when a replayed waveform records rising edges at 5, 15 and 25 ns, and the correspondence of observation points is also confirmed, is sample 2 linked to 25 ns (MAP-03).

A saved `kirimasim-unr analyze` output can hold such a replay. Open [the bundled one](../README.md#reviewing-a-saved-unr-analysis-v2) to see sample 2 at 25 ns. The time applies only to that replay. It is not added to a formal report opened separately, even for the same cover.

### Why does Surfer show different values at the time of the sample?

The sample holds the values just before the clock edge, and the waveform changes at the edge. Place the cursor one tick earlier. The extension suggests that tick when you open the waveform of a replay.

### Surfer opens my waveform, but its contents are unverified. Can I fix that?

The extension then has no record of which bytes the simulation wrote. Launch the simulation from the extension, or run kirimasim 0.7.2 or later with `--result` and `--wave-digest=sha256`. Both record a SHA-256 to compare. A hash cannot be added to an old result afterwards. See [Waveform hashes](interfaces.md#waveform-hashes).

### Can I move the cursor in the Surfer window that is already open?

Yes, if you selected signals when you opened it. Open the same waveform again, choose **Select Signals…**, and then **Use the Open Window**. The window is not offered if it was opened without signals, was closed, now shows another file or belongs to another workspace folder. See [what ends the link](../README.md#using-the-same-window-again).

### What does "replay unverified" mean?

kirimasim-unr recorded a replay, but the extension could not confirm that its samples match the waveform. The details give the reason, such as a different value or clock edge. The verdict of kirimasim-unr stays as recorded, and the sample gets no time. Run `analyze` again into a new directory to get fresh evidence.

![The trace of the cp_10 witness in report.json has one row per sample: at samples 0, 1 and 2, en is 1, 1, 0, hi is 0, 0, 1 and lo is 0, 1, 0, so {hi,lo} is 00, 01, 10 and cp_10 holds at sample 2. The formal result has sample numbers only. A replay record of the original DUT can show the rising edges of clk at 5, 15 and 25 ns. Only when such a record exists and the observation points are confirmed to match is sample 2 linked to 25 ns. sample=2 is never read as 2 ns.](diagrams/samples-and-time.svg)

### The exit code is 0, but it is not shown as passed

Because the process exit code and the verification result are different things. For example, a run with `--max-time-ok` that ends at its time limit exits with 0, yet the simulation was cut off partway. A run that ended after analysis alone also exits with 0 without having simulated. The extension checks the end reason, the diagnostics and the verdicts before showing a result.

### A count is shown as "unknown"

Because the original file recorded it as unknown, or the value is missing. For example, `assertion_failures=null` means the count is unknown because it includes a `$error` of unknown origin. The extension never fills in missing values with 0; 0, `null` and not obtained are each shown distinctly.

### What does a code such as `STALE_REFERENCE` mean?

The [reference](reference.md#messages) lists the codes with their cause and the next step. For the other texts in **Runs** and in notifications, see [Troubleshooting](troubleshooting.md).

### I cannot jump to the source

The file number in `source=[file,line,column]` indexes the producer’s table. It can differ from the position in your source selection. For a formal result, a matching label alone cannot identify the instance.

For a simulation with kirimasim 0.7.1 or later, expand **Coverage / UNR** under the simulation result. Opening `coverage.json` alone cannot establish which RTL was used. Keep `request.json`, `completion.json`, `result.json` and `coverage.json` together. The extension checks the recorded arguments, hashes and source name. Save or revert changes and rerun if the input has changed. A missing table, empty name, unselected include or zero line leaves only the reported coordinates. See [the example](../README.md#expression-and-fsm-coverage).

Before the first preview, all selected sources must match their recorded hashes. A `` `line `` directive can change the reported file name, so even a comment containing it blocks navigation. The same applies to included files. See [Opening RTL from coverage](../README.md#opening-rtl-from-coverage).

In **Design**, use **Go to Source** on the result of [Inspect Design](../README.md#viewing-a-saved-design-v1). Keep `request.json`, `completion.json` and `design.json` together in their original run directory. The preview requires the selected source at its original path with the same bytes. A matching basename in another directory is insufficient. If a preview expires, revert unsaved changes and try the command again. If the files on disk changed, reopen the restored design or run a new inspection.

In **Runs**, expand a simulation result. **First error** can open the file when the result names an exact input that the extension checked before and after the run. If only the coordinates appear, check that the original `result.json` is beside both execution records. An include file that was never selected has no input hash. A macro can still point at its invocation in a checked source.

### Why does the column look different in VS Code?

Kirimasim counts UTF-8 bytes from one. VS Code's API counts UTF-16 code units from zero. A Japanese character such as `日` takes three UTF-8 bytes and one UTF-16 unit. The emoji `😀` takes four bytes and two units. A zero line or column in coverage means the coordinate is unknown. Comparing two such points leaves their correspondence unverified even if both show zero.

## Input files

### Which file should I open?

| Result | What to open |
|---|---|
| Simulation | The file kirimasim wrote with `--result` (`kirimasim.result/1`). Coverage is followed from `files.coverage` |
| Formal verification | The checker's `report.json` (`kirimasim-formal/1`) |
| Lint | Use the [lint commands](#saved-lint-reports) with a separate selection or a gate folder. The report schema is `kirima-lint.report/1` |
| UNR | The run directory of `scan`, or its `manifest.json`. `report.json` alone is never judged complete |
| Coverage alone | The file kirimasim wrote with `--coverage` (`kirimasim.coverage/1`). It shows the points without a result |
| Design hierarchy | The `design.json` written by `kirimasim inspect` (`kirimasim.introspect/1`). See [Viewing a saved design](../README.md#viewing-a-saved-design-v1) |
| Regression | The kirimasim-regress output directory, its `regression.json` or its `results.jsonl`, or the output directory of `dv.py regress` with its `summary.json`. Also the JSON output of `triage` and `diff`, and `bisect.json` or its directory. See [Viewing a saved regression](../README.md#viewing-a-saved-regression-v1) |
| A run started from the extension | Its directory `runs/<id>/`, its `request.json` or its `completion.json`. See [Reviewing a run](../README.md#reviewing-a-run-v1) |

The [bundled results](example) are used in [section 1 of the acceptance tests](acceptance.md#1-checking-the-first-view). The [saved lint examples](../test/fixtures/lint) have their own project roots.

### Every file is called `report.json`. How are they told apart?

Read the `schema` field. Formal verification uses `kirimasim-formal/1`, UNR uses `kirimasim-unr.report/1` and lint uses `kirima-lint.report/1`. Use [the lint commands](#saved-lint-reports) to verify the selection. If the new lint report fails verification, its folder loses the previous selection. Other folders retain their reports.

### Why is a skipped expression counted?

Each term has its own counters. In `ready && valid`, when `ready` is false, short-circuiting increments `skipped@1` without evaluating `valid`. With `ready` true and `valid` false, `true-masked@0` increments because `ready` did not determine the result. See [the four clock edges](../README.md#expression-and-fsm-coverage). These counts do not establish MC/DC or prove that a transition is unreachable.

### Why are coverage counts missing from a completed simulation?

Check the coverage entry in **Runs**. `COVERAGE_HASH_MISMATCH` means that the bytes on disk differ from the simulator's record. Even a line ending change matters. `COVERAGE_HASH_INVALID` means the digest or the list of digests is malformed. Restore the original result and coverage files together, then choose **Reopen Results**. If the originals are unavailable, run the simulation again in a fresh directory. Editing or removing the recorded digest loses the evidence needed to check the association.

### The UNR output is shown as "incomplete"

Because `manifest.json` is missing, or it says `complete=false`. `scan` writes its three outputs and then, last, the completion record. If a file changes after the completion record, or a hash does not match, the output is shown separately as "inconsistent". In neither case is it merged with other results. The order of the checks is shown in the [figure in the interfaces](interfaces.md#io-04-unr).

### What happens if I edit the RTL or a result file after opening it?

V0 keeps the content as of opening. Just before evidence or RTL is opened, it checks the reference, the content and any unsaved edits again. When it finds a change, it invalidates the affected comparisons, navigation, decorations and diagnostics, and shows "changed". Saving a file with the same content does not count as a change. Reloading checks the file under a new `runId`; even if that fails, the earlier result and its invalidation stay visible.

![Open Results… starts Reading: results.open checks the file, inside the workspace folder only. If the file is at fault, for example INVALID_INPUT, INCOMPLETE, INTEGRITY_ERROR or REFUSED, the run is Quarantined and shown with its reason. If the service failed instead, with UNAVAILABLE, TIMEOUT or DISCONNECTED, nothing is added and only the error is shown. A file read and checked is Open, with a runId such as r1 for that connection, and its pages and details are read on demand. While an input has unsaved edits, the evidence is withheld: no trace or VCD, and the comparison is cleared; reverting returns to Open, and saving makes the run Changed. When an input changes, is deleted or is replaced on disk, the run is Changed: trace and VCD are withheld, comparisons are cleared, and the earlier result stays readable. When the service exits or the connection is lost, an Open or Changed run is Disconnected, and nothing is rerun. Reopen Results reads a Quarantined, Changed or Disconnected run again under a new runId; if that fails, the earlier result and its note stay. Close Results releases a run in any state, and no file is deleted.](diagrams/v0-run-states.svg)

### Does the extension rewrite result files or apply exclusions?

No. Raw results, coverage and review records are read-only. A comparison creates no new verification result, and `kirimasim.closeResults` deletes no files. Applying coverage exclusions is the responsibility of kirimasim-regress, and UNR's review candidates are distinct from approvals.

## Environments and safety

### Where can I use it?

Use desktop VS Code 1.90+ and Python 3.12+ on the workspace host. The [development VSIX](acceptance.md#integration-results) passed 122 steps in both VS Code 1.90.0 and 1.151.1 on macOS and Ubuntu. The table also includes earlier runs. Lint and SPICE still need checks on WSL2 and Remote SSH.

| Environment | Verified by 2026-12-30 |
|---|---|
| macOS 27.3 arm64 | [VS Code 1.151.1](history.md#acceptance-of-v2), including UVM creation and waveforms in Surfer. [Both formal checkers](history.md#macos-integration-checks) passed earlier |
| Local Linux | [Ubuntu 24.04.5 arm64](history.md#schematics-reruns-and-coverage-views-on-ubuntu-instead-of-wsl2-v3-run-01run-03-t14) with VS Code 1.151.1 and 1.90.0 under Xvfb, including preset 4, UVM creation, schematics and [waveforms in Surfer](history.md#hidden-surfer-windows-and-surfer-on-linux-t17-map-04) |
| Windows 11 with WSL2 | [VS Code 1.151.1 with Remote-WSL](history.md#wsl2-checks-of-the-v2-features) on Ubuntu 24.04.4 x64, including multi-root, UVM, V1, U0 and [schematics, reruns and coverage views](history.md#schematics-reruns-and-coverage-views-on-wsl2-v3-run-01run-03-t14). The formal checkers were not run |
| Remote SSH | [VS Code 1.151.1 from macOS to Ubuntu](history.md#remote-ssh-with-kirimasim-071-and-the-uvm-template), including multi-root, coverage navigation, UVM creation and Restricted Mode. [From Windows 11 to Ubuntu 24.04.4 x64](history.md#the-word-specification-and-remote-ssh-from-windows-11-v2-v3-and-u3) also with schematics and reruns |
| VS Code 1.90, the declared lower bound | The desktop suite ran with 1.90.0 on macOS and Ubuntu. For SPICE, see [features by host](reference.md#features-by-host) |
| Native Windows, without WSL2 | Not supported. The reader depends on POSIX directory handling, so the extension asks you to open the folder in WSL2 |
| Browser only, virtual workspaces | Out of scope. A virtual folder is never read |

### On WSL or an SSH host, where does the extension run?

Install Python, kirimasim, the checkers you use and any UVM template on the workspace host. Select paths in that host’s user settings. [Opening a waveform in Surfer](../README.md#opening-a-waveform-in-surfer-v2) requires a local folder on macOS or Linux. WSL2 and SSH windows do not launch Surfer or copy waveforms to the desktop.

![Three ways of working, side by side. On local Linux or macOS, the VS Code window, the extension, the Python service, the tools, the RTL and Surfer are all on one machine. On Windows 11 with WSL2, only the VS Code window is on Windows. The extension, the Python service, the tools and the RTL are in the Linux distribution. With Remote SSH, the window is on your machine and the rest is on the connected host. WSL2 and Remote SSH do not open Surfer. Set tool paths in the user settings for a local folder, in the remote settings of the distribution for WSL2, and in the remote settings of the host for Remote SSH.](diagrams/hosts.svg)

### How do I check a run after losing the connection?

Reconnect to the same workspace and [open the run record](../README.md#reviewing-a-run-v1). If only `request.json` exists, the process may still be running or may have ended without writing its status. **Reopen Results** checks again. The reader ignores saved PIDs and command lines. A recorded exit code describes the earlier process. Check the report for the verification verdict.

### What happens if I open a folder I do not trust?

In Restricted Mode, only the extension's description and ordinary text display are allowed. The Python service, external tools, Webview scripts and execution paths set by the workspace are all disabled. Even a command invoked directly checks trust and the root at its entry point. Granting trust later never starts a held operation by itself.

### Are designs or logs ever sent outside?

V0 communicates with the bundled reader over standard input and output. The extension has no telemetry or upload feature. The reader refuses external URLs, command URIs and references outside the workspace root. The Kirimasim log omits raw standard error and exception messages.

The Runs view masks likely secrets in command arguments. The original JSON and the reader’s responses still contain the original arguments. Review any text or screenshot before sharing it. Use the [bundled example](example) to report problems.

### What happens without Python?

Only the features that use the service are disabled, and the original text can still be opened. Saved results can be read even without a checker (ENV-04). The reader service runs on the Python 3.12 or later standard library; with no Python, or one that is too old, the extension says so and starts nothing else. The setting `kirimasim.pythonPath` chooses the interpreter, and is ignored in Restricted Mode. The service is part of the installed extension.

## Contributing

### How do I run the check of the fixed data?

Run the following directly under the repository. It uses only the Python 3.12 standard library and needs neither VS Code, kirimasim nor a checker.

```bash
python3 tests/test_examples.py
```

It checks the hashes of the UNR completion record, the consistency of the simulation result with the scan, the witness of the formal example, and the exchange example in the [interfaces](interfaces.md). It also confirms that the exchange example is the same in the English and Japanese versions, and that every [diagram](diagrams/README.md) exists in both languages with one `viewBox` and alternative text equal to its description.

`./check.sh` runs this check together with the tests of the reader service and, after `npm ci`, those of the extension. How to run the tests inside VS Code is in the [README](../README.md#building-and-testing).

### May I reformat the JSON of the fixed data?

Do not reformat the UNR fixtures. `manifest.json` holds the SHA-256 of the raw bytes of each file, so changing whitespace or line endings alone breaks the hashes. Line endings stay LF, as `.gitattributes` also specifies. Tests with broken data use a temporary copy.

### What must not go into test data?

Non-public RTL, users' absolute paths, credentials, and logs or waveforms from real projects.

### Are there rules for editing the documents?

Change the English version (`X.md`) and the Japanese version (`X.ja.md`) in the same commit. The English version is authoritative; where the two differ, follow it. Identifiers, JSON field names, state names and exchange examples are written the same way in both. Translations of terms follow the [glossary](glossary.md).

### What is the license?

The Apache License 2.0 with LLVM Exceptions (`Apache-2.0 WITH LLVM-exception`), the same as kirimasim. The canonical text is [LICENSE](../LICENSE). Before any dependency is taken in, its license is checked for compatibility and the notices to display are confirmed. The [README](../README.md#license) lists the development dependencies.
