# SVG diagrams

[日本語](README.ja.md) · [README](../../README.md) · [Specification](../spec.md) · [Interfaces](../interfaces.md)

These diagrams explain the specification of kirimasim-vscode. The SVG files are the editable sources. They use text, paths and shapes, with their own styles and a white background, so they display without a Mermaid renderer, external fonts or scripts. The operator guides illustrate working features. The roadmap also covers proposed stages. Where a figure and its text differ, the text holds.

| Diagram | What it shows | Used in |
|---|---|---|
| [Workflow](workflow.svg) | The operations, the files they write and the views that show them | [README](../../README.md#quick-start) |
| [Files of a run](run-directory.svg) | Who writes each file in `runs/<id>/`, and in which order | [Reference](../reference.md#files-of-a-run) |
| [Checks around a run](run-checks.svg) | The six moments at which files are compared, and what a difference causes | [Reference](../reference.md#checks-around-a-run) |
| [Go to Source](go-to-source.svg) | The conditions for opening RTL from a result, in order | [README](../../README.md#opening-rtl-from-coverage) |
| [Where the code runs](code-map.svg) | The source files of V0 to V2 in the extension host and the four kinds of Python process | [README](../../README.md#building-and-testing) |
| [UVM folders](uvm-folders.svg) | The clone, the existing parent and the new folder to reopen | [UVM setup](../uvm.md#before-you-start) |
| [Setup violations](timing-setup.svg) | The two data changes inside the 3 ns setup intervals in `timing.sv` | [Sample simulation](../../README.md#reading-the-timing-violations) |
| [Expression and FSM coverage](control-coverage.svg) | Short circuits and state transitions at the first four rising edges of `control.sv` | [Preset 4](../../README.md#expression-and-fsm-coverage) |
| [New UVM Project](uvm-project.svg) | Workspace host, preview, approved creation and verified documents | [UVM requirements](../spec.md#uvm-projects) |
| [The example FSM](fsm-example.svg) | The states of the UNR example, the witness of cp_10, and what each saved result says about cp_10 and cp_11 | [README](../../README.md#what-the-bundled-example-shows), [specification section 2](../spec.md#2-usage-example-and-the-expected-judgment) |
| [Samples and replay time](samples-and-time.svg) | The `trace` rows of the cp_10 witness, and when sample 2 may be linked to 25 ns | [Interfaces MAP-03](../interfaces.md#5-mapping-sources-signals-and-time), [acceptance tests section 1](../acceptance.md#1-checking-the-first-view), [FAQ](../faq.md#how-many-ns-is-sample-2) |
| [Structure](architecture.svg) | The extension, the Python service and what they reach, with the stage each part arrives in | [Specification section 3](../spec.md#3-structure-and-responsibilities) |
| [Comparison (UI-09)](compare-flow.svg) | The steps of a comparison and its three outcomes | [Specification section 2](../spec.md#ui-09-comparison-steps-in-v0) |
| [IPC-01 exchange](ipc-sequence.svg) | The V0 exchange between the extension and the reader service | [Interfaces section 4](../interfaces.md#v0-exchange-example) |
| [UNR scan checks](unr-scan-check.svg) | The order of checks when a scan run directory is opened, and the incomplete and inconsistent outcomes | [Interfaces IO-04](../interfaces.md#io-04-unr) |
| [Run states in V0](v0-run-states.svg) | How an opened result becomes open, quarantined, changed or disconnected, and what reopening and closing do | [Specification section 5](../spec.md#5-running-and-storing), [FAQ](../faq.md#what-happens-if-i-edit-the-rtl-or-a-result-file-after-opening-it) |
| [Run states in V1](run-states.svg) | The run states of V1 and their transitions | [Specification section 5](../spec.md#5-running-and-storing) |
| [Stages](roadmap.svg) | V0–V4 and what each depends on | [README](../../README.md#development-status), [specification section 7](../spec.md#7-implementation-order-and-completion-criteria) |
| [Related repositories](related-repositories.svg) | The files the extension reads from each repository of the series | [README](../../README.md#the-kirimasim-series) |
| [Where each part runs](hosts.svg) | The window, the extension, the tools and Surfer on a local machine, with WSL2 and with Remote SSH | [FAQ](../faq.md#on-wsl-or-an-ssh-host-where-does-the-extension-run) |
| [File notifications (RUN-05)](change-check.svg) | How the reader decides whether a reported file counts as changed | [Troubleshooting](../troubleshooting.md#after-a-file-changed) |
| [Hashes of a run](run-hashes.svg) | Which file of a simulation run records the SHA-256 of which other file, and what a change hides | [Troubleshooting](../troubleshooting.md#after-a-file-changed) |
| [Where the V0 code runs](v0-code-map.svg) | The files of the extension and the reader service, and the connection between them | [Development history](../history.md#v0-implementation) |
| [SPICE structure](spice-structure.svg) | The panels, services and files, with the stage of each. Those of S2 are implemented | [SPICE support plan](../spice.md#decisions) |
| [Trial layouts](spice-layout-trial.svg) | The same amplifier placed by elkjs alone and with rows from the current paths | [SPICE support plan](../spice.md#decisions) |
| [States of a SPICE run](spice-run-states.svg) | Starting, pausing, resuming and stopping in the proposal | [SPICE support plan](../spice.md#running) |
| [Regulator from its netlist](spice-s0-ldo.svg) | A schematic that the prototype S0 drew without positions given by hand | [Result of S0](../spice-s0.md#schematics) |

Maintain the `.svg` and `.ja.svg` versions together, in the same commit. Keep the same layout, connections and `viewBox` in both languages, and keep the `<desc>` of each file identical to the alternative text of the image in the documents; `tests/test_examples.py` checks both. After editing, check the displayed text and edges in a browser, including the Japanese font fallback.
