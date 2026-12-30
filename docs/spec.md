# kirimasim-vscode requirements and behavior specification

[日本語](spec.ja.md) · [README](../README.md) · [Interfaces](interfaces.md) · [Acceptance tests](acceptance.md) · [Development handoff](../HANDOFF.md) · [Glossary](glossary.md) · [FAQ](faq.md)

Draft specification 0.2 · Updated 2026-12-30

## 1. Purpose and design decisions

The users are SystemVerilog designers and verification engineers. When a check fails, they should be able to follow the run conditions, the relevant source, and the inputs and waveform of the counterexample as belonging to one and the same design. When coverage is missed, the extension shows the grounds for deciding whether an additional test, a revised constraint or an investigation of the RTL is needed.

A VS Code extension is the common entry point. Source editing, search, diffs, the terminal and remote connections use the editor's own features. Only the schematic, which needs dedicated drawing, is an initial Webview candidate. InFormal's property list and its linking of counterexamples to the source serve as references for the interaction design. There is no need to embed Tauri windows or verification sessions in the extension. Differences between checkers are absorbed by the code that reads their results.

The extension runs on the desktop workspace host. Use local Linux, macOS, WSL2 from Windows 11 or Remote SSH. The [tested environments](faq.md#where-can-i-use-it) vary by feature. Opening Surfer requires a local macOS or Linux folder. Native Windows, browser-only use, sending designs outside the workspace, automatically approving exclusions and building a separate waveform viewer are outside the current scope. The one exception, approved on 2026-12-25, is a panel for the [results of SPICE runs](spice.md#waveforms).

## 2. Usage example and the expected judgment

In the [UNR FSM example (Japanese)](https://github.com/kurochan001/kirimasim-unr/blob/ac8f5778eed5cabc7def1dc2d8830afb3d315c60/docs/example/README.md), the state advances `00 → 01 → 10 → 00` while the input is enabled. In a run with the input held, both `10` and `11` are missed. When the user opens the results of a bounded search of the same DUT, the extension lays them out as follows. This is an example of the display.

![The states {hi,lo} of fsm.sv in the UNR example. Both registers start at 0. With en=1 the state moves from 00 to 01, from 01 to 10 and from 10 to 00; from 11 it moves to 00; with en=0 every state stays. No transition enters 11. The witness of cp_10 (state 10) takes en=1 twice and reaches 10 at sample 2. The simulation with +idle holds en at 0, so both cp_10 and cp_11 have 4 attempts and 0 successes. The formal check at depth 3 with en free reports cp_10 COVERED at sample 2 and cp_11 NOT_REACHED, and the overall result is INCONCLUSIVE. UNR scan records both points as MISS / NOT_RUN. No result contains an unbounded proof, so the extension shows cp_11 as undecided and never as UNREACHABLE.](diagrams/fsm-example.svg)

| Point | Simulation | Formal, depth 3 | UNR scan | Next step |
|---|---|---|---|---|
| `tb.dut.cp_10` | 0 successes, 4 attempts | `COVERED`, sample 2 | `MISS / NOT_RUN` | Open the witness and replay it on the original DUT |
| `tb.dut.cp_11` | 0 successes, 4 attempts | No witness in the bounded search | `MISS / NOT_RUN` | Check the initial values and assumptions, and find out whether a proof exists |

`+idle` in the simulation is a stimulus that holds the input. The formal check leaves `en` free and searches for an input sequence that advances to `10`. Reading `COVERED` does not change the success count of the original simulation. `scan` does not check reachability, so it stays `NOT_RUN` even when an independent formal result exists.

### UI-09 Comparison steps in V0

1. In Runs, open the simulation result and check where its coverage is referenced. Also open the UNR run directory and the formal result. Each run gets its own `runId`.
2. With `kirimasim.compareResults`, select runs and targets in the same workspace folder. In the example they are `tb.dut.cp_10`, UNR's `id=state_10`, and the formal `top=fsm, kind=cover, id=cp_10`. The extension shows the source of the comparison, its counterpart, the conditions and the grounds.
3. Check UNR's input hashes against the actual result and coverage files, and check the kind, full name and coordinates of the point. On the formal side, check the records of the DUT-to-instance mapping, the initial values, the assumptions and the sample conditions. Do not convert `+idle` into a checker assumption.
4. When the grounds are complete, show the corresponding points in the same row. A pair that a person merely selected goes in a separate box as "provenance unverified": its counts are not merged, it does not jump automatically to the counterpart's RTL, and it is not reused for exclusions. An obvious mismatch is shown where it occurs, and the mapping is refused.

![Step 1: open the simulation result, the UNR run directory and the formal report; each gets its own runId. Step 2: choose the same point in each, in the example tb.dut.cp_10, UNR id=state_10 and formal top=fsm, kind=cover, id=cp_10. Step 3: check the grounds: UNR input hashes against the actual result and coverage files; the kind, full name and coordinates of the point; and on the formal side the DUT-to-instance mapping, initial values, assumptions and sample conditions, without turning +idle into an assumption. If the grounds are complete, the points are shown in the same row. A pair only selected by a person goes in a separate box marked provenance unverified, with no merged counts, no jump to the counterpart's RTL and no reuse for exclusions. An obvious mismatch is shown where it occurs and the mapping is refused. The bundled formal report has no DUT hash, so with the example it lands in the separate box. Clearing the comparison returns to each run's own display.](diagrams/compare-flow.svg)

The bundled formal example has no DUT hash, so it can be used to try the "provenance unverified" case of step 4. Clearing the comparison returns to the display of each run.

## 3. Structure and responsibilities

![The VS Code window holds the editor and the tree views, both from V0, and a schematic Webview from V3. They talk to the TypeScript extension, a Workspace Extension that runs on the workspace side: locally, on WSL2 or on an SSH host. The extension talks to the Python reader service with JSON lines over standard input and output, without a listening port. The service reads saved reports from V0, runs and stops kirimasim, both formal checkers and the UNR scan from V1, opens a local Surfer through its own viewer helper from V2 until the WCP client of P13 arrives, and reaches the design queries and run control of P8, P9 and P14 from V3 and V4. V0 needs only the extension, the reader service and saved reports.](diagrams/architecture.svg)

- **Extension**　Written in TypeScript, it handles the views, the selection state, the commands, and the conversion between URIs and source positions. It runs on the workspace side as a VS Code Workspace Extension.
- **Python service**　It checks reports, reads them page by page, and starts and stops processes. It starts as a minimal reader inside this repository. P14 of the main project extends this service and makes no second one. Design queries and waveform analysis use what the main project provides as it becomes available, so that they are not implemented twice.
- **Each CLI**　Simulation, verification, replay and regression verdicts belong to the CLIs. The meaning of output formats and exit codes follows each publisher's specification.
- **Waveforms and schematics**　Waveforms are handed to an external Surfer. For schematics, the extension receives a connection graph derived from SIR and lays it out with elkjs in a Web Worker. The extension does not parse the RTL again.

## 4. Views and operations

A `Kirimasim` entry goes in the activity bar, and the main views are split as below. When a list is filtered, the number shown is given together with the total. States are told apart by a combination of color, icon and text, and everything can be operated with the keyboard alone.

| Requirement ID | View | Display and operation |
|---|---|---|
| UI-01 | Runs | Workspace, run ID, kind, top, state, exit code, input source and tool version. Past runs can be selected again |
| UI-02 | Formal | Asserts and covers are separated. Shows label, checker, verdict, depth, sample, assumptions and evidence. Navigation per property |
| UI-03 | Coverage / UNR | Filter by kind, state (reached, not reached, unmeasured) and instance, including expression outcomes and FSM states and transitions. Sum up each instance. Separate columns for measured counts, scan class, reachability, warnings and review state |
| UI-04 | Design | Show the hierarchy, module definitions, parameters, port directions and declared ranges. Keep the reported parent even outside the export. Show original bytes when a string has `valueHex`. Open a verified definition |
| UI-05 | Regression | Regressions and tests are told apart. Shows failures, skips, interruptions, reproduction conditions and links to logs |
| UI-06 | Editor / Problems | Highlight verified positions in read-only previews, with the counts of the selected instance beside the lines of a covered source. Keep diagnostics without a position or severity in Output. Showing current values as decorations is planned |
| UI-07 | Waveform / Schematic | V2 sends a signal selection and tick to a local Surfer window that it opened. V3 plans to follow signals, drivers, loads and sources from a schematic selection |
| UI-08 | Output | Presents the standard output and error, the end reason and the related files of each run. Long logs are opened as files |

### Command contract

The extension implements the V0, V1 and [V2](../README.md#opening-a-waveform-in-surfer-v2) commands. Of V3, only `kirimasim.openSchematic` exists. The other V3 identifiers are proposals. They are invoked from the Command Palette, from the buttons and context menus of the relevant views, and from the Explorer context menu. When a precondition is missing, the reason is shown.

| Command ID | Stage | Input and result |
|---|---|---|
| `kirimasim.openLintReport` | P1 | Verify a saved lint report and a separate run selection in the same trusted folder |
| `kirimasim.openLintGate` | P5 | Check a selected gate folder against its saved receipt. No lint or regression process is started |
| `kirimasim.showLintFindings` | P1 | List findings and open only checked source ranges |
| `kirimasim.showRelatedLintLocations` | P2 | Choose a related range for the finding at the cursor and recheck inputs before navigation |
| `kirimasim.previewLintComparison` | P3 | Open a read-only comparison of the verified `KL-TB-001` expression and a chosen alternative |
| `kirimasim.toggleLintSummaries` | P1 | Switch line-end annotations without changing diagnostics |
| `kirimasim.clearLintReports` | P1 | Remove all lint selections and their annotations |
| `kirimasim.openResults` | V0 | Checks the selected file or run directory and adds it to Runs. It only reads and does not start the DUT |
| `kirimasim.compareResults` | V0 | Lays out the selected runs and targets, and shows the grounds for the mapping and the differences in conditions. Clearing the comparison keeps the original results |
| `kirimasim.closeResults` | V0 | Releases the named results and their cache, and clears a comparison that involves them. It deletes no files and stops no running job |
| `kirimasim.goToSource` | V0 | Determines the target URI and range from the selected item and the mapping table, and opens the editor. If they cannot be determined, shows the original information |
| `kirimasim.runSimulation` | V1 | Confirms the selected run configuration and runs a simulation into a new output location |
| `kirimasim.inspectDesign` | V1 | Gets the hierarchy from the top and the source list. Does not start a simulation |
| `kirimasim.runFormal` | V1 | Takes the top, depth, DUT and checker. When both methods are compared, the runs and their evidence are stored separately |
| `kirimasim.scanUnr` | V1 | Runs `scan` with the given plan. Starting `analyze` remains a separate, future operation. Its saved output opens with `kirimasim.openResults` |
| `kirimasim.cancelRun` | V1 | Stops only the selected run, and only if this extension started it |
| `kirimasim.openWaveform` | V2 | Opens a local waveform, a verified VCD or the waveform of a confirmed UNR replay in a new Surfer window. The user can send signal paths and a waveform tick through WCP, later also to the same window. A replay suggests both, and a failed regression attempt suggests the tick of its first error. Selecting a location in a simulation or attempt uses the first report there. Inline traces stay in the details table |
| `kirimasim.openSchematic` | V3 | Shows the [schematic of one instance](../README.md#drawing-a-schematic-v3). Asks before it draws more than 500 nodes or 1,200 edges. Starting from a signal, with a depth and a direction, belongs to P14 M2 |

V0 also provides `kirimasim.openFormalWithPlan`, `kirimasim.clearComparison`, `kirimasim.showDetails`, `kirimasim.reopenResults`, `kirimasim.filterFormal`, `kirimasim.filterCoverage`, `kirimasim.openAsText` and `kirimasim.showLog`. Those that act on an item of a view appear only in its menus. The [README](../README.md#using-v0) lists what each does. V1 adds `kirimasim.openRunOutput`, which opens a log or the run directory listed under a run in Runs, and `kirimasim.openRegressionLog` and `kirimasim.openAttemptResult`, which preview the logs of a regression attempt and open the result that its simulator wrote. `kirimasim.rerunAttempt` came after V2. It repeats the failed seeds of one test through `kirimasim-regress`. `kirimasim.runRegression` followed. It runs a verification plan through the same tool, as a whole, by tests or by a tag. `kirimasim.runUvmRegression` runs `dv.py regress` of a UVM project ([U8](uvm.md#u8-regressions-from-the-extension)).

### UVM projects

![Project runs on the workspace host. The user confirms the template preview, checks the returned revision and counts, then approves creation with the same planId. Only a verified new folder and its documents can be opened.](diagrams/uvm-project.svg)

**UVM-01**　The Project view offers `kirimasim.newUvmProject` and `kirimasim.openUvmProject` from buttons and the palette. The document links of a project use `kirimasim.openUvmDocument`. The [UVM plan](uvm.md#uvm-integration-plan) is independent of V0–V4. U0 consumes the template contract, U2 supplies native controls and U3 tests the integration. The template owns U1. U8 starts [regressions of a project](uvm.md#u8-regressions-from-the-extension) through its `dv.py`. U4–U7 and U9 require separate decisions.

**UVM-02**　Use the [form defaults and workflow](uvm.md#create-and-open). Require separate confirmation to execute the template for preview and to apply the displayed plan. A name must match `[a-z][a-z0-9_]*` in full. The template decides which names are reserved and owns all transformations. Hold the canonical destination during review and creation. Recheck the parent, Python and script before launch. The CLI publishes exclusively. If a stop races publication, a verified created project takes precedence. Never clean up a user's directory.

**UVM-03**　ENV-01–04, ENV-06, ENV-08 and ENV-09 apply to commands even when called directly. Require a trusted workspace and a real folder on the extension host. Choose the root explicitly when several are available. Keep document links separate by root. Replacing a project or removing a root must invalidate its old links and leave other roots usable. The trusted template may be outside that root, but all destinations and opened documents stay inside it. Use user-level executable settings. Never infer trust, launch verification on open or send project data to a server. A folderless mode would require revising ENV-08 to authorize a parent, establish trust and host identity and define cleanup before starting any helper. This version keeps ENV-08 unchanged.

### SPICE netlists

[The SPICE support plan](spice.md) defines S0–S7. The extension's `main` implements S1–S5 and S7. The published v0.1.0 VSIX predates these commands. See [SPICE versions](../README.md#spice-versions) for the simulator needed by each operation. S5 includes measures, operating values and marking nodes after a failed solve with kirimaspice v0.0.5. [SPICE-10](spice.md#running) also supports retry on builds with `retryStep/1`. Each stage needs its own approval. The exception in [section 1](#1-purpose-and-design-decisions) was approved.

| Command ID | Stage | Input and result |
|---|---|---|
| `kirimasim.openSpiceSchematic` | S2 | Asks once for each program and workspace folder, runs `kirimaspice inspect` on a netlist and [draws its circuit](../README.md#drawing-a-spice-netlist-s2). Draws it again when one of its files is saved, as long as the executable has the same path and SHA-256. Refuses to show a drawing whose connections differ from the netlist |
| `kirimasim.runSpice` | S1 | After a confirmation for each run (RUN-01), runs `kirimaspice` once with `runs/<id>/` as its working directory, and before and after it `kirimaspice inspect`. Opens the [waveforms](../README.md#running-a-spice-netlist-s1) that the run wrote, or those of a transient [while it is computed](../README.md#pausing-and-watching-a-run-s3) |
| `kirimasim.startSpicePaused` | S3 | Like `kirimasim.runSpice`, but the program waits at the first point of its transient. Starts nothing if the program cannot wait |
| `kirimasim.pauseSpice` · `kirimasim.resumeSpice` · `kirimasim.stepSpice` · `kirimasim.runSpiceUntil` · `kirimasim.paceSpice` | S3 | Send one request to a run of this window that takes requests: that of the active waveform panel, or else the only one, or else the one that the user selects. Start no program. `kirimasim.cancelRun` ends such a run and keeps its points |
| `kirimasim.changeSpiceSettings` | S4 | Asks for new values of settings, sources and resistors and sends them as one request to a run chosen as above. Starts no program. Afterwards the panel offers a new run from the start with these values, after its own confirmation, and a copy as lines for the netlist, which is never changed |
| `kirimasim.retrySpice` | S5 · T50 | Retries the failed transient step from the last accepted point, once a setting change has been confirmed for this failure. A successful retry pauses after one accepted step. Requires `retryStep/1` in the running process |
| `kirimasim.openSpiceWaveform` | S1 | Opens a SPICE3 raw file or a kirimaspice AC or distortion CSV file in the [waveform panel](../README.md#running-a-spice-netlist-s1). Starts no simulator |

This one confirmation is an exception to RUN-01, which asks before every run. It covers `inspect` only, which solves nothing and writes no file. No run record is made, and the answer stays in memory.

Moving a symbol writes one file, `<netlist>.layout.json`, beside the netlist. The extension asks before it creates that file, and writes it only over the text that it has read itself. It never writes the netlist.

## 5. Running and storing

**RUN-01**　Before a V1 run, preview the workspace, the execution host, the resolved executable, the top, the source order, the options and the output location. If target files have unsaved changes, the user chooses between saving and retrying, and running with the version on disk. Nothing is saved without asking.

For kirimasim 0.7.1, a fourth simulation preset requests line, branch, expression and FSM measurements together without a waveform. The first three presets retain their order and options. Use the first for UNR U0. A fifth preset adds the toggles, which need two rows for each bit of a signal. A rejected option ends that attempt. A retry with other options requires a new preview and approval.

UI-03 keeps positive, zero and unmeasured rows separate, including short-circuited terms. UI-06 opens a read-only preview on request from an eligible cover, bin or code row. Resolve the file through the [recorded input checks](interfaces.md#5-mapping-sources-signals-and-time). Invalidate the preview on an input change. A coverage count alone never creates a diagnostic.

The choice applies to the same open documents at their reviewed versions. Recheck them before starting and check each target again before saving it. Closing and reopening a document can reuse a version number. If two unsaved documents point to one input, offer only the disk version or cancellation. Results and measurements stay read-only.

For a dirty document under a different hard link to an input, show both names and allow only the disk version or cancellation. On the workspace host, compare the device and inode of regular files with multiple links inside the project. Repeat this check after confirmation. An edit through such a link also invalidates the affected evidence under RUN-05.

**RUN-02**　Each run gets a unique `runId` and a new output location. Where the checker's contract is that it creates the directory itself, only the parent is created. Argument arrays are used, and command strings left in reports are never executed again. For a failed regression attempt the arguments come from its identity, and kirimasim-regress follows the plan that was saved with the regression. For a new regression they come from the plan and the selection that the user confirmed. The extension lists the tests of a TOML or JSON plan and leaves its rules and verdicts to kirimasim-regress. The regression of a UVM project is started through its own `dv.py`, with the arguments of a terminal, because that script merges the coverage and judges the evidence. The working directory at start, the version run, the time, input fingerprints and references to the results are recorded.

**RUN-03**　Waiting, running, stop requested, finished, cancelled and failed to start are distinguished. The process state and the verification result are independent. Even with exit code 0, check for cut-offs, diagnostics and verdicts. On an interruption, confirm that the child processes have also ended, and keep the partial logs. kirimasim-regress runs its jobs in sessions of their own, so give it the time to end them after the signal. A notification that arrives late never updates the view of a different run.

If the runner accepts a stop or detects a disconnect while saving the request, it must skip tool launch. The saved cancellation identifies that no process started. Once a process has started, a cancellation requires confirmation that its group has ended.

If a natural end is confirmed before the stop, the finished result takes precedence. Accepting a stop request alone does not complete the cancellation. When the end cannot be confirmed, for example after a disconnect, the run is marked "end unconfirmed", and after reconnecting nothing is stopped or rerun on the basis of a PID alone.

![A run starts Waiting and becomes Running when it starts, or Failed to start. From Running it becomes Finished when the end is confirmed, or Stop requested. From Stop requested it becomes Cancelled when the end is confirmed; if a natural end is confirmed first, Finished takes precedence. If the connection is lost while Running or Stop requested, the state is End unconfirmed: after reconnecting the completion record is checked again, and nothing is stopped or rerun on a PID alone. The process state is independent of the verification result: a run finished with exit code 0 still has its cut-offs, diagnostics and verdicts checked, and a late notification never updates another run.](diagrams/run-states.svg)

In V1, open a [saved run record](../README.md#reviewing-a-run-v1) to check the completion after reconnecting. The reader keeps the viewing ID separate from the execution ID. The recorded exit code remains distinct from an exit observed by the current session. A missing completion never implies success or a running process. Displaying saved output sends no command to a runner.

**RUN-04**　Data that differ in source version, assumptions, initial values or meaning are never merged automatically. A reference that has become stale is marked "changed", and one whose identity at run time cannot be proven is marked "provenance unverified". Checking a target again is an explicit operation. Raw results, coverage and review records are read-only.

**RUN-05**　In V0, the content as of opening is kept. Just before evidence or RTL is opened, the reference, its content and any unsaved edits are checked again. A file notification from VS Code only starts this check. It can arrive late and does not show a change by itself. A file that cannot be compared counts as changed. When a replacement, deletion or edit is detected, the affected comparisons, navigation, decorations and diagnostics are invalidated. Diagnostics of other runs and of other extensions are not removed. A reload is checked under a new `runId`; even if it fails, the earlier result and its invalidation stay visible.

![Open Results… starts Reading: results.open checks the file, inside the workspace folder only. If the file is at fault, for example INVALID_INPUT, INCOMPLETE, INTEGRITY_ERROR or REFUSED, the run is Quarantined and shown with its reason. If the service failed instead, with UNAVAILABLE, TIMEOUT or DISCONNECTED, nothing is added and only the error is shown. A file read and checked is Open, with a runId such as r1 for that connection, and its pages and details are read on demand. While an input has unsaved edits, the evidence is withheld: no trace or VCD, and the comparison is cleared; reverting returns to Open, and saving makes the run Changed. When an input changes, is deleted or is replaced on disk, the run is Changed: trace and VCD are withheld, comparisons are cleared, and the earlier result stays readable. When the service exits or the connection is lost, an Open or Changed run is Disconnected, and nothing is rerun. Reopen Results reads a Quarantined, Changed or Disconnected run again under a new runId; if that fails, the earlier result and its note stay. Close Results releases a run in any state, and no file is deleted.](diagrams/v0-run-states.svg)

In V0, while an input has unsaved edits, the evidence is withheld and the comparison is cleared. Reverting the edit shows the evidence again, and saving it marks the run changed. A failure of the service itself, such as `TIMEOUT`, quarantines no file.

## 6. Execution environments and behavior on failure

| Requirement ID | Condition | Behavior |
|---|---|---|
| ENV-01 | Local, WSL2, Remote SSH | Start the service and the CLIs in the same environment as the workspace. Keep the scheme and authority of URIs, and never replace a remote path with a path of the local OS |
| ENV-02 | Multiple roots | Keep settings, processes and result caches separate per folder. If the target is ambiguous, ask for the root |
| ENV-03 | Untrusted workspace | In Restricted Mode, allow only the extension's description and the default text display. Disable the service, external tools, Webview scripts and execution paths set by the workspace |
| ENV-04 | Python, a tool or Surfer is missing | Disable only the features that need it. Without Python, the original text can still be opened. Without a checker, saved results can still be read |
| ENV-05 | Large output, or a lost connection | Keep the summary separate from the pages. After a disconnect, never rerun a job of unknown origin automatically. Check the completion record again after reconnecting |
| ENV-06 | External input | A file referenced from a result is allowed only if it lies inside an allowed root after normalization and resolution to the real path. External URLs, command URIs, escapes to a parent and departures through links are refused |
| ENV-07 | Webview | Load only assets inside the extension, and apply a CSP and checks of message types and target IDs. Handle RTL and logs as strings. Use no external CDN and no external telemetry |
| ENV-08 | No folder open, a virtual file system, a deleted folder | If no root can be handled as real files on the same host, offer text viewing only. Release the pending requests, watchers, decorations and reader service of a deleted root |
| ENV-09 | Arguments, environment variables, logs, result strings | Never copy the whole environment or raw arguments into diagnostic logs. Mask secret values by default. Treat labels and links in logs as strings; clicking them never runs a command |

The extension's `package.json` sets `extensionKind` to `["workspace"]`, `capabilities.untrustedWorkspaces.supported` to `"limited"` and `capabilities.virtualWorkspaces.supported` to `false`. The settings that name an executable or a template, `kirimasim.pythonPath`, `executablePath`, `unrPath`, `formalNativePath`, `formalPath`, `regressPath`, `surferPath` and `uvmTemplate.path`, go in `restrictedConfigurations`. Hiding menus still leaves direct invocation open, so the entry point of each handler also checks `workspace.isTrusted` and the target root. Granting trust alone does not start an operation that was held back.

| Feature | Untrusted folder (Restricted Mode) | Trusted root |
|---|---|---|
| Extension description, ordinary text display | Available | Available |
| Python service | Disabled | Started on demand for each root |
| External tools (CLIs) | Disabled | From V1, after the preview and the user's confirmation |
| Webview scripts | Disabled | With a CSP and checks of messages |
| Execution paths set by the workspace | Disabled (`restrictedConfigurations`) | Used |
| References in result data | Not followed; text display only | Only inside the allowed roots, checked at the first selection, when Python reads and just before evidence is opened |

Even in a trusted root, result data are external input. The same allowed scope is applied at the first selection, when the Python side reads, and just before evidence is opened. References to another root or to a different host are refused. Inside a run directory, only regular files are read. If the real file cannot be confirmed, only the path is shown. Python or a CLI is never chosen from a path written in a report.

The extension and the Python service communicate over standard input and output, and no listening port is opened. Surfer and a future pause integration use separate channels. The initial waveform integration is limited to local connections in the same environment. Remote waveforms are not transferred to the local machine automatically. When something cannot be shown, the extension tells where it is stored and why.

## 7. Implementation order and completion criteria

V0, V1 and V2 were accepted on 2026-12-23. [Integration results](acceptance.md#integration-results) distinguish the accepted versions from later development builds. V3 is in progress. P14 M1 provides single-module schematics with kirimasim 0.7.4 or later. Linking signals to waveforms is pending. V4 has not started. The main project's P14 milestones and the [UVM integration plan](uvm.md#uvm-integration-plan) are tracked separately.

The [saved lint reader](lint.md) checks one selection per workspace folder. Its diagnostics include unopened files and are separate from UI-06 previews. P2 follows verified declarations and macro arguments. P3 checks review decisions and previews supported comparisons without editing. P5 reads a selected gate directory without starting tests. RUN-01 still applies to proposed P2 runs on save.

| Stage | Features and prerequisites | Completion criteria |
|---|---|---|
| V0 | Viewing and comparing saved simulation results with their cover statements, results of both formal methods, and UNR U0 | Missed points and witnesses side by side, with conditions and provenance shown. Broken input identified. No checker needs to be started |
| V1 | Running and stopping, `inspect`, coverage including lines, branches, expressions and FSMs, saved regression results. The supported version is confirmed for each CLI | Every generated result can be opened again. Stops and failures are distinguished, and hierarchy and ranges are preserved |
| V2 | Opening local waveforms in Surfer. Opening files and cursor control through WCP are verified separately. The P13 client is compared once it exists | In supported environments, signals and times are matched. V0 and V1 work without Surfer |
| V3 | P14 M1 single-module schematics are available. Later stages depend on connectivity and waveform contracts | The correspondence between the RTL, schematic and waveform of a selected signal is reproduced. Nothing is annotated when the correspondence cannot be established |
| V4 | Paused values and tracing over time, once P9 and P14 M4–M5 are in place. Displaying UNR proofs depends separately on U2 | Stop points and values are matched, and old values are cleared on resume. The conditions and grounds of a proof can be traced |

![Five stages from left to right. V0 views and compares saved simulation, formal and UNR U0 results. V1 adds execution, stopping, hierarchy, line, branch, expression and FSM coverage and saved regression results. V2 opens local VCD and FST files in Surfer and can select signals and a tick. All three are accepted. P13 integration remains open. V3 plans to link RTL, schematics and waveforms. V4 plans to trace paused values and display UNR proofs.](diagrams/roadmap.svg)

[V2](acceptance.md#local-waveforms-in-surfer-t16-t17-t39) opens a separate Surfer window and can send signals and a user-entered tick. For T16, only a UNR replay confirmed under [MAP-03](interfaces.md#5-mapping-sources-signals-and-time) gives a formal sample a time. T17 and T39 cover disconnection and conflicting clients. The extension uses its own [WCP client](interfaces.md#surfer-viewer), because the client planned in P13 does not exist yet. V0 and V1 remain usable without a viewer.

## 8. Open design decisions

- The current minimum versions are VS Code 1.90 and Python 3.12. The workspace host uses `python3` on `PATH` unless `kirimasim.pythonPath` is set. [Tested configurations](../HANDOFF.md#progress) use a separately installed Python. Since 0.1.0 the extension is distributed as a [VSIX on GitHub](../README.md#installing), built without further packages. Its Marketplace release remains open.
- As P14 proposes, the extension is under the same license as kirimasim, `Apache-2.0 WITH LLVM-exception`. elkjs 0.12.2 is the only runtime dependency. It is used unmodified under EPL-2.0, in files of its own and with its license text. The [README](../README.md#license) names it, the place of its source code and the development packages. The VSIX contains elkjs with its license text.
- Surfer 0.7.0 serves one WCP client per window and reports no cursor changes. Receiving them, several clients in one window, and safe waveform integration with another host wait for a later version.
- AI integration is considered separately.
