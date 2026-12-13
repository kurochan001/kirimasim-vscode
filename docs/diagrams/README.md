# SVG diagrams

[日本語](README.ja.md) · [README](../../README.md) · [Specification](../spec.md) · [Interfaces](../interfaces.md)

These diagrams explain the specification of kirimasim-vscode. The SVG files are the editable sources. They use text, paths and shapes, with their own styles and a white background, so they display without a Mermaid renderer, external fonts or scripts. They show what the specification proposes, not existing behavior; where a figure and its text differ, the text holds.

| Diagram | What it shows | Used in |
|---|---|---|
| [The example FSM](fsm-example.svg) | The states of the UNR example, the witness of cp_10, and what each saved result says about cp_10 and cp_11 | [README](../../README.md#what-the-bundled-example-shows), [specification section 2](../spec.md#2-usage-example-and-the-expected-judgment) |
| [Samples and replay time](samples-and-time.svg) | The `trace` rows of the cp_10 witness, and when sample 2 may be linked to 25 ns | [Interfaces MAP-03](../interfaces.md#5-mapping-sources-signals-and-time), [acceptance tests section 1](../acceptance.md#1-checking-the-first-view), [FAQ](../faq.md#how-many-ns-is-sample-2) |
| [Structure](architecture.svg) | The extension, the Python service and what they reach, with the stage each part arrives in | [Specification section 3](../spec.md#3-structure-and-responsibilities) |
| [Comparison (UI-09)](compare-flow.svg) | The steps of a comparison and its three outcomes | [Specification section 2](../spec.md#ui-09-comparison-steps-in-v0) |
| [IPC-01 exchange](ipc-sequence.svg) | The V0 exchange between the extension and the reader service | [Interfaces section 4](../interfaces.md#v0-exchange-example) |
| [UNR scan checks](unr-scan-check.svg) | The order of checks when a scan run directory is opened, and the incomplete and inconsistent outcomes | [Interfaces IO-04](../interfaces.md#io-04-unr) |
| [Run states](run-states.svg) | The run states of V1 and their transitions | [Specification section 5](../spec.md#5-running-and-storing) |
| [Stages](roadmap.svg) | V0–V4 and what each depends on | [README](../../README.md#development-status), [specification section 7](../spec.md#7-implementation-order-and-completion-criteria) |
| [Related repositories](related-repositories.svg) | The files the extension reads from each repository of the series | [README](../../README.md#the-kirimasim-series) |

Maintain the `.svg` and `.ja.svg` versions together, in the same commit. Keep the same layout, connections and `viewBox` in both languages, and keep the `<desc>` of each file identical to the alternative text of the image in the documents; `tests/test_examples.py` checks both. After editing, check the displayed text and edges in a browser, including the Japanese font fallback.
