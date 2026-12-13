# kirimasim-vscode requirements and behavior specification

[日本語](spec.ja.md) · [README](../README.md) · [Interfaces](interfaces.md) · [Acceptance tests](acceptance.md) · [Development handoff](../HANDOFF.md) · [Glossary](glossary.md) · [FAQ](faq.md)

Draft specification 0.2 · 2026-12-14

## 1. Purpose and design decisions

The users are SystemVerilog designers and verification engineers. When a check fails, they should be able to follow the run conditions, the relevant source, and the inputs and waveform of the counterexample as belonging to one and the same design. When coverage is missed, the extension shows the grounds for deciding whether an additional test, a revised constraint or an investigation of the RTL is needed.

A VS Code extension is the common entry point. Source editing, search, diffs, the terminal and remote connections use the editor's own features. Only the schematic, which needs dedicated drawing, is an initial Webview candidate. InFormal's property list and its linking of counterexamples to the source serve as references for the interaction design. There is no need to embed Tauri windows or verification sessions in the extension. Differences between checkers are absorbed by the code that reads their results.

The initial targets are desktop VS Code with workspaces on local Linux, on macOS, and on WSL2 opened from Windows 11. Remote SSH is tested with the execution side and the display side on different hosts. Whether each tool works natively on Windows is confirmed tool by tool. Running in a browser alone, sending designs outside, approving exclusions automatically and developing a waveform viewer of our own are out of scope.

## 2. Usage example and the expected judgment

In the [UNR FSM example (Japanese)](https://github.com/kurochan001/kirimasim-unr/blob/ac8f5778eed5cabc7def1dc2d8830afb3d315c60/docs/example/README.md), the state advances `00 → 01 → 10 → 00` while the input is enabled. In a run with the input held, both `10` and `11` are missed. When the user opens the results of a bounded search of the same DUT, the extension lays them out as follows. This is an example of the display.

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

The bundled formal example has no DUT hash, so it can be used to try the "provenance unverified" case of step 4. Clearing the comparison returns to the display of each run.

## 3. Structure and responsibilities

```mermaid
flowchart TD
    Editor["VS Code editor"] <--> Extension["TypeScript extension"]
    Views["Result and hierarchy trees"] <--> Extension
    Graph["Schematic Webview"] <--> Extension
    Extension <-->|"JSON over stdio"| Service["Python service"]
    Service --> Reports["Saved reports"]
    Service --> Runner["Run and stop"]
    Runner --> Sim["kirimasim"]
    Runner --> Formal["Both formal checkers"]
    Runner --> Other["UNR and regression"]
    Service <-->|"P13 WCP client"| Surfer["Surfer"]
    Service <-->|"P8, P9, P14"| Design["Design queries and run control"]
```

- **Extension**　Written in TypeScript, it handles the views, the selection state, the commands, and the conversion between URIs and source positions. It runs on the workspace side as a VS Code Workspace Extension.
- **Python service**　It checks reports, reads them page by page, and starts and stops processes. It starts as a minimal reader inside this repository. `kirimasim.debug` in P14 of the main project is a tentative name. Functions are delegated to it as they become available, so that design queries and waveform analysis are not implemented twice.
- **Each CLI**　Simulation, verification, replay and regression verdicts belong to the CLIs. The meaning of output formats and exit codes follows each publisher's specification.
- **Waveforms and schematics**　Waveforms are handed to an external Surfer. For schematics, the proposal is to receive a connection graph derived from SIR and lay it out with elkjs in a Web Worker. The extension does not parse the RTL again.

## 4. Views and operations

A `Kirimasim` entry goes in the activity bar, and the main views are split as below. When a list is filtered, the number shown is given together with the total. States are told apart by a combination of color, icon and text, and everything can be operated with the keyboard alone.

| Requirement ID | View | Display and operation |
|---|---|---|
| UI-01 | Runs | Workspace, run ID, kind, top, state, exit code, input source and tool version. Past runs can be selected again |
| UI-02 | Formal | Asserts and covers are separated. Shows label, checker, verdict, depth, sample, assumptions and evidence. Navigation per property |
| UI-03 | Coverage / UNR | Filter by kind and instance. Separate columns for measured counts, scan class, reachability, warnings and review state |
| UI-04 | Design | Hierarchy, modules, parameters, port directions and declared ranges. Opens the corresponding source |
| UI-05 | Regression | Regressions and tests are told apart. Shows failures, skips, interruptions, reproduction conditions and links to logs |
| UI-06 | Editor / Problems | Highlights only positions backed by grounds. Current values are added as decorations; the source text is not edited. Diagnostics without a position or severity are kept in Output |
| UI-07 | Waveform / Schematic | Hands the given signal and time to Surfer. Follows signals, drivers, loads and sources from a selection in the schematic |
| UI-08 | Output | Presents the standard output and error, the end reason and the related files of each run. Long logs are opened as files |

### Command contract

The identifiers are proposals. They are invoked from the Command Palette and from the context menus of the relevant views. When a precondition is missing, the reason is shown.

| Command ID | Input and result |
|---|---|
| `kirimasim.openResults` | Checks the selected file or run directory and adds it to Runs. It only reads and does not start the DUT |
| `kirimasim.compareResults` | Lays out the selected runs and targets, and shows the grounds for the mapping and the differences in conditions. Clearing the comparison keeps the original results |
| `kirimasim.closeResults` | Clears the comparison and the selection, and releases the named results and their cache. It deletes no files and stops no running job |
| `kirimasim.goToSource` | Determines the target URI and range from the selected item and the mapping table, and opens the editor. If they cannot be determined, shows the original information |
| `kirimasim.runSimulation` | Confirms the selected run configuration and runs a simulation into a new output location |
| `kirimasim.inspectDesign` | Gets the hierarchy from the top and the source list. Does not start a simulation |
| `kirimasim.runFormal` | Takes the top, depth, DUT and checker. When both methods are compared, the runs and their evidence are stored separately |
| `kirimasim.scanUnr` | Runs `scan` with the given plan. A future `analyze` will be a separate operation |
| `kirimasim.cancelRun` | Stops only the selected run, and only if this extension started it |
| `kirimasim.openWaveform` | Opens the selected evidence and signals. A trace that has not been converted is shown as a table |
| `kirimasim.showSchematic` | Shows the schematic starting from a module or a signal. The depth, the direction and the node limit can be chosen |

## 5. Running and storing

**RUN-01**　Before a V1 run, preview the workspace, the execution host, the resolved executable, the top, the source order, the options and the output location. If target files have unsaved changes, the user chooses between saving and retrying, and running with the version on disk. Nothing is saved without asking.

**RUN-02**　Each run gets a unique `runId` and a new output location. Where the checker's contract is that it creates the directory itself, only the parent is created. Argument arrays are used, and command strings left in reports are never executed again. The working directory at start, the version run, the time, input fingerprints and references to the results are recorded.

**RUN-03**　Waiting, running, stop requested, finished, cancelled and failed to start are distinguished. The process state and the verification result are independent. Even with exit code 0, check for cut-offs, diagnostics and verdicts. On an interruption, confirm that the child processes have also ended, and keep the partial logs. A notification that arrives late never updates the view of a different run.

If a natural end is confirmed before the stop, the finished result takes precedence. Accepting a stop request alone does not complete the cancellation. When the end cannot be confirmed, for example after a disconnect, the run is marked "end unconfirmed", and after reconnecting nothing is stopped or rerun on the basis of a PID alone.

**RUN-04**　Data that differ in source version, assumptions, initial values or meaning are never merged automatically. A reference that has become stale is marked "changed", and one whose identity at run time cannot be proven is marked "provenance unverified". Checking a target again is an explicit operation. Raw results, coverage and review records are read-only.

**RUN-05**　In V0, the content as of opening is kept. Just before evidence or RTL is opened, the reference, its content and any unsaved edits are checked again. When a replacement, deletion or edit is detected, the affected comparisons, navigation, decorations and diagnostics are invalidated. Diagnostics of other runs and of other extensions are not removed. A reload is checked under a new `runId`; even if it fails, the earlier result and its invalidation stay visible.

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

The proposal is to set `extensionKind` to `["workspace"]` and `capabilities.untrustedWorkspaces.supported` to `"limited"` in the extension's `package.json`. Execution paths and similar settings go in `restrictedConfigurations`. Hiding menus still leaves direct invocation open, so the entry point of each handler also checks `workspace.isTrusted` and the target root. Granting trust alone does not start an operation that was held back.

Even in a trusted root, result data are external input. The same allowed scope is applied at the first selection, when the Python side reads, and just before evidence is opened. References to another root or to a different host are refused. Inside a run directory, only regular files are read. If the real file cannot be confirmed, only the path is shown. Python or a CLI is never chosen from a path written in a report.

The extension and the Python service communicate over standard input and output, and no listening port is opened. Surfer and a future pause integration use separate channels. The initial waveform integration is limited to local connections in the same environment. Remote waveforms are not transferred to the local machine automatically. When something cannot be shown, the extension tells where it is stored and why.

## 7. Implementation order and completion criteria

V0–V4 in the table below are this repository's proposal. M0–M5 of P14 are a separate plan of the main project. Report viewing, which can be implemented first, is kept apart from integrated debugging, which uses features of the main project.

| Stage | Features and prerequisites | Completion criteria |
|---|---|---|
| V0 | Viewing and comparing saved simulation results with their cover statements, results of both formal methods, and UNR U0 | Missed points and witnesses side by side, with conditions and provenance shown. Broken input identified. No checker needs to be started |
| V1 | Running and stopping, `inspect`, coverage including lines and branches, saved regression results. The supported version is confirmed for each CLI | Every generated result can be opened again. Stops and failures are distinguished, and hierarchy and ranges are preserved |
| V2 | Integration with P13. Opening files and cursor control through WCP are verified separately | In supported environments, signals and times are matched. V0 and V1 work without Surfer |
| V3 | Schematic measured in P14 M0. M1–M3 depend on the contracts for the design DB, connectivity and waveform queries | The correspondence between the RTL, schematic and waveform of a selected signal is reproduced. Nothing is annotated when the correspondence cannot be established |
| V4 | Paused values and tracing over time, once P9 and P14 M4–M5 are in place. Displaying UNR proofs depends separately on U2 | Stop points and values are matched, and old values are cleared on resume. The conditions and grounds of a proof can be traced |

The measurement plan for P14 M0 can be studied in parallel with the implementation of V0. Completing V0 requires no schematic, no Surfer and no new feature of the native checker. How each stage is judged is defined in the [acceptance tests](acceptance.md).

## 8. Open design decisions

- The minimum supported VS Code version, how Python is distributed, and the search order for executables in each environment are decided while prototyping on local machines and WSL.
- As P14 proposes, the extension is under the same license as kirimasim, `Apache-2.0 WITH LLVM-exception`. The version of elkjs and the notices to display for its EPL-2.0 license are checked before any dependency is taken in. At present there is no distribution and no dependency package.
- How far Surfer's cursor changes can be received, support for multiple clients, and safe waveform integration with another host are settled after measurement.
- AI integration and public distribution of the extension are considered separately.
