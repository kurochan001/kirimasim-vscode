# kirimasim-vscode glossary

[日本語](glossary.ja.md) · [README](../README.md) · [Reference](reference.md) · [FAQ](faq.md) · [Specification](spec.md) · [Interfaces](interfaces.md) · [Acceptance tests](acceptance.md)

Draft specification 0.2 · Updated 2026-12-30

Short explanations of the terms used in the documents of this extension. The exact definitions are in the [specification](spec.md) and the [interfaces](interfaces.md); where this glossary disagrees with them, the specification holds. Examples are taken from the bundled [formal example](example/report.json), [simulation result](example/runs/example/idle-result.json) and [UNR scan](example/scan/report.json).

[Position and stages](#position-and-stages) · [VS Code terms](#vs-code-terms) · [UVM projects](#uvm-projects) · [Reader service and protocol](#reader-service-and-protocol) · [Handling results](#handling-results) · [Lint](#lint) · [Simulation and coverage](#simulation-and-coverage) · [Formal verification](#formal-verification) · [UNR](#unr) · [Regression tests](#regression-tests) · [Waveforms and future integration](#waveforms-and-future-integration) · [Requirement and test IDs](#requirement-and-test-ids)

## Position and stages

| Term | Meaning |
|---|---|
| kirimasim series | The repositories built around the SystemVerilog simulator kirimasim. This extension reads the results that each tool saved and lays them side by side |
| Main project | The repository of the simulator kirimasim. Plan numbers such as P8, P9 and P12–P14 refer to its plans |
| Fork | kirimasim-formal, the fork of InFormal. Its reports say `backend=informal`. It writes witnesses and counterexamples as VCD |
| Native checker | kirimasim-formal-native, implemented independently with slang and Z3. Its reports say `backend=native`. It writes witnesses and counterexamples as a `trace` inside the report |
| Both formal methods | The two checkers, the fork and the native checker. Their result format follows the [shared specification of kirimasim-formal-tests (Japanese)](https://github.com/kurochan001/kirimasim-formal-tests/blob/bd45d8b208ee0324d142b922406e3f6812475fd2/docs/spec.ja.md) |
| V0–V4 | The [stages of this extension](spec.md#7-implementation-order-and-completion-criteria). V0 covers saved results, V1 adds execution and inspection, and V2 opens local waveforms. All three are accepted. V3 adds schematics and is in progress. V4 plans the tracing of paused values |
| P13, P14 | Plans of the main project. P13 is the waveform integration with Surfer and P14 the integrated debugging. Both plans are approved. M0–M5 of P14 are a separate plan from V0–V4 |
| P8, P9, P12 | Plans of the main project. P8 covers design inspection, P9 controls paused execution and P12 covers code measurements. V1 uses P8 static queries and P12 line, branch, expression and FSM data |
| UVM | Universal Verification Methodology. [New UVM Project](uvm.md) prepares a verification project from a local template |
| UVM U0–U9 | [Project integration stages](uvm.md#uvm-integration-plan). U0 defines the CLI and JSON contract, U1 provides the generator, U2 adds the VS Code commands and U3 tests the two together |
| SPICE S0–S7 | [Stages of SPICE support](spice.md#stages). S0 is the prototype. S1–S5 cover runs, schematics, live control, settings, measurements and diagnostics. S7 adds layout and editing. S6 is future work. K1–K7 identify simulator features |
| Netlist | The text that describes a circuit for a SPICE simulator, with one line for each element and the names of the nets at its terminals |
| UNR U0–U2 | Stages of kirimasim-unr. U0 is `scan`; U1a and U1b search for witnesses and compare with the native checker; U2 checks proofs. The extension runs U0 and opens saved U1 results. Proofs from U2 are not displayed yet |

## VS Code terms

| Term | Meaning |
|---|---|
| Workspace Extension | An extension that runs on the workspace side, including WSL and SSH hosts. The `package.json` of this extension sets `extensionKind` to `["workspace"]`, so that processing happens in the same environment as the files and tools |
| Activity bar and views | `Kirimasim` sits in the icon column on the left edge of VS Code, with views including Project, Runs, Formal, Coverage / UNR and Comparison |
| Tree View | VS Code's tree list. The Kirimasim sidebar uses seven views, including Project, Design and Regression |
| Webview | A panel in which the extension draws HTML. Only the schematics of [RTL](../README.md#drawing-a-schematic-v3) and [SPICE netlists](../README.md#drawing-a-spice-netlist-s2) use one, with a CSP and checks of messages |
| Workspace Trust, Restricted Mode | VS Code opens untrusted folders in Restricted Mode. There, this extension allows only its description and text display, and starts neither the service nor external tools |
| Root (workspace folder) | One folder added to the workspace. Settings, the service and caches are kept per root. Files that a result may refer to are limited to allowed roots |
| Remote (WSL2, Remote SSH) | A setup in which the files and tools are in another environment. The scheme and authority of URIs are kept, and remote paths are never replaced with local ones |
| Virtual workspace | A file system that cannot be handled as real files on the same host. Only text viewing is allowed |

## UVM projects

| Term | Meaning |
| --- | --- |
| Template Revision | Git commit that supplies the source files for the project. The preview reports it so you can check which revision will be used |
| `planId` | Identifier for the proposed creation. The extension passes it back with `--expect-plan-id` so the CLI can reject a changed plan |
| `entryPoints` | Paths within the project returned by the template for the README, Word specification and guide. The extension checks these before showing links |
| `project.toml` | Project metadata. [Open UVM Project](uvm.md#open-an-existing-project) checks the schema, role and name without running project code |

## Reader service and protocol

| Term | Meaning |
|---|---|
| Reader service (Python service) | A process on Python 3.12 or later that checks result files and reads them page by page. It runs on the standard library alone. In V0 it never starts a checker |
| Runner | A separate process of the same Python program that starts, watches and stops one confirmed run. It writes to `runs/<id>/`. See [what starts a program](reference.md#what-starts-a-program) |
| IPC-01 | The protocol between the extension and the reader service, proposed by this repository: one UTF-8 JSON message per line over standard input and output, with no listening port. V0 implements `hello` and the `results` methods |
| `hello` and `capabilities` | The capability negotiation done first on a connection. The service returns the list of operations it provides, and the extension enables only those |
| `runId` | An ID that the service assigns every time results are opened. Reading the same file again gives a new ID. In V1 one is also assigned to every run |
| `itemId` | The ID of an item (a property or a point) within a run. It is distinct from labels and from displayed row numbers |
| Cursor (`cursor`) | A value for getting the next page of a list. It is bound to the connection, the root, the `runId`, the view, the filter and the order; when any of them changes, after it is released, or after a reconnect, it gets `STALE_REFERENCE` |
| Generation | A number the extension advances every time the selection changes. Responses for an old generation are not applied to the view |
| `observedExitCode` | The process exit code that the extension actually observed. When a saved file was only opened, it is `null` (not obtained) |
| Error codes | `INVALID_INPUT` (malformed input), `UNSUPPORTED_SCHEMA` (unknown version), `INCOMPLETE` (output not complete), `INTEGRITY_ERROR` (inconsistent output), `UNRESOLVED_SOURCE` (source position not determined), `STALE_REFERENCE` (stale reference), `LIMIT_EXCEEDED` (over a limit), `TIMEOUT` (response deadline passed), `UNAVAILABLE` (feature not present), `UNSUPPORTED_PROTOCOL` (protocol version not supported), `REFUSED` (reference outside the allowed scope), `INTERNAL_ERROR` (fault of the reader). `TIMEOUT` and `DISCONNECTED` (connection lost) come from the extension alone; [interfaces section 4](interfaces.md#handling-failures) says which side sends each code |
| Exchange example | The V0 transcript in [interfaces section 4](interfaces.md#v0-exchange-example). The reader service reproduces it exactly, and `tests/test_examples.py` checks that both languages show the same lines |

## Handling results

| Term | Meaning |
|---|---|
| Saved results | Files that a checker or another tool has already written. V0 only reads them and never rewrites them |
| `schema` | The field that gives the kind and version of a JSON file, for example `kirimasim-formal/1`. Kinds are told apart by this field, not by file names |
| Run record | `request.json` and `completion.json` in `runs/<id>/`. They hold the inputs, arguments, exit code and hashes of a run started from the extension. [Files of a run](reference.md#files-of-a-run) |
| Quarantine | Keeping a broken input, or an input of an unknown version, apart from the other results. The file name, the field at fault and the reason are shown |
| Not obtained, `null`, 0 | "No value was obtained", "recorded as unknown" and "it happened zero times" mean different things. Missing values are never filled in with 0 |
| Provenance | The record of which design, tool version, inputs and conditions a result came from |
| Provenance unverified | The state in which it cannot be shown with grounds that results belong to the same design. A pair that a person merely selected goes in a separate box, without merged counts or automatic navigation to the counterpart |
| Changed | The state in which a referenced file was replaced, edited or deleted after it was opened |
| Disconnected | The state of a run whose service exited or lost its connection. Nothing is rerun; reopening reads it again under a new `runId` |
| Invalidation | Disabling comparisons, navigation, decorations and diagnostics that have become stale. The original result and the fact that it was invalidated stay visible |
| Evidence | Data that back a counterexample or a witness: the native checker's `trace` or the fork's VCD |
| Replay | A witness run again on the original DUT in the simulator. If every value and clock edge matches, each sample gets the time of its edge in that replay (MAP-03). Otherwise the point shows "replay unverified" |
| Evidence unverified | The state in which evidence cannot be used, for example because it is missing, has the wrong number of rows, or refers to another target. The verdict is kept, and navigation to and replay of the evidence are disabled |
| Origin (`origin`) | Where in the original file a displayed value came from, for example `properties[0]` |
| Comparison (UI-09) | Laying out the same point from separate runs. It creates no new verification result, and clearing it returns to the display of each run |
| Fixed data, bundled example | The files under `docs/example`, which the tests and the examples of the documents use. The UNR completion record holds hashes of their raw bytes, so they keep LF line endings and are never reformatted |

## Lint

| Term | Meaning |
|---|---|
| [Selection](lint.md#open-a-report) | A separate record of the tool, profile, configuration and input hashes for a run. The reader checks the report against it |
| [Gate](lint.md#open-a-pre-regression-lint-gate) | The lint decision before a regression. Exit 0 means pass, 1 means fail, and 2 or 3 means incomplete. A pass can have findings. The gate does not report whether DUT tests ran |
| Receipt | The pair `reportSha256` and `exitCode` in `selected.json`. It binds a selection to the exact report bytes and recorded exit code |
| Configuration digest | `configSha256` identifies the tool, profile and configuration. Only the first 12 digits appear in the list. The reader checks the full digest |
| Fingerprint | The value paired with `ruleId` to match a finding to a review. If the pair occurs more than once, all occurrences stay new |
| Known debt | A finding acknowledged in the baseline. It remains visible and does not by itself fail the gate |
| [Waiver](lint.md#verify-review-decisions) | A reviewed exception with a reason, reviewer and inclusive UTC expiry date. Waived findings remain in the list without editor marks |

## Simulation and coverage

| Term | Meaning |
|---|---|
| DUT, RTL | The design under test, and its register-transfer-level source in SystemVerilog. In the example, the DUT `fsm` is instantiated as `tb.dut` |
| `kirimasim.result/1` | The run result that kirimasim writes with `--result`. It holds the stage reached, the exit code, the end reason, counts and related files |
| `kirimasim.coverage/1` | The measurements that kirimasim writes with `--coverage`. V0 reads `directives`; V1 extends to bins and code instrumentation (`code`) |
| `directives` | The records of `kirimasim.coverage/1` for cover statements: the kind, full name and source of each, with `attempts`, `successes` and `vacuous` for a `cover-property`, and `attempts` and `matches` for a `cover-sequence` |
| `kirimaspice.inspect/1` | The circuit of a netlist that `kirimaspice inspect` writes to standard output. [Its page](https://github.com/kurochan001/kirimaspice/blob/main/docs/INSPECT.md) defines it. Handled in S2 |
| `kirimaspice.result/1` | The JSON report written by `--result`. It can contain measures and `nonconvergence.nodes` when a Newton solve finally fails |
| `kirimaspice.control/1` | The protocol for controlling a running simulation over standard input and output. Available in kirimaspice v0.0.5 |
| `retryStep/1` | Optional extension of the control protocol after v0.0.5. A transient can pause on a failed step and retry it after a settings change (T50) |
| `kirimasim.introspect/1` | Static information about the design that `kirimasim inspect` writes to standard output: hierarchy, ports and parameters. Handled in V1. With `--schematic` it also holds the graphs of V3 |
| `stage` and `end.reason` | How far the run progressed, and how the simulation ended. `finish`, `quiescent`, `stop`, `time_limit` and others are distinguished |
| Preset | One of the four fixed sets of measurements for **Run Simulation…**. It decides whether a waveform and code coverage are recorded. [How to choose](faq.md#which-measurement-preset-should-i-choose) |
| Cut-off | The simulation stopped partway, for example at a time limit. Under `--max-time-ok` it is still shown as a cut-off even with exit code 0 |
| `assertion_failures` | The number of failures of assert / assume without `else`. `null` means the count is unknown, which is different from 0 |
| Cover statement (`cover property`) | An SVA statement that counts whether a situation occurred. In the example, `cp_10` counts entering state `10` |
| Attempts, successes, vacuous successes | `attempts`, `successes` and `vacuous`. A vacuous success is one in which the antecedent never held; it does not count as a real hit |
| Full hierarchical name | The name formed by joining instance names from the top module, for example `tb.dut.cp_10` |
| plusarg | A run-time argument such as `+idle`. In the example, `+idle` selects a stimulus that holds the input |
| `source=[file,line,column]` | In kirimasim coverage, the zero-based file index followed by a one-based line and UTF-8 byte column. A zero line or column is unknown |
| Source table | In kirimasim 0.7.1, `sources[file]` names the source relative to the coverage root. An empty name denotes a file outside that root. Navigation also requires a verified simulation input (MAP-01) |
| Code coverage | Counters for lines, branches, toggles, expressions and finite state machines (FSM) in `code-1` through `code-4` |
| Toggle coverage | How often each bit of a signal changed from 0 to 1 (rise) and from 1 to 0 (fall). [Example](../README.md#toggle-coverage) |
| Expression outcome | A term may determine the result, be masked, be unknown or be skipped by short-circuit evaluation. [Example](../README.md#expression-and-fsm-coverage) |
| FSM arc | A transition between two states. In `arc@0-1`, 0 is the previous state and 1 the new state. Holding a value adds no arc |

## Formal verification

| Term | Meaning |
|---|---|
| BMC (bounded model checking) | A method that unrolls the circuit in time up to a given length and searches for counterexamples and witnesses. It guarantees nothing beyond that length |
| Conditions of a verdict | What a verdict of the native checker depends on besides the assumptions, or leaves out, for example `--free` signals or C functions. See [the README](../README.md#running-formal-verification-v1) |
| Depth and sample | A sample is an observation point at each clock, numbered from 0. Depth N examines samples 0 to N−1. A sample number is not a time in ns |
| assert, assume, cover | An assert is a property that must hold, an assume is an assumption that narrows the search, and a cover is a situation you want to know can happen |
| Counterexample, witness | A counterexample is an input sequence that breaks an assert; a witness is an input sequence that reaches a cover |
| `trace` | The table of signal values that the native checker writes directly into the report. It has `sample + 1` rows, and every row has the same set of signals. A signal wider than one bit has its binary digits as a string, and the `signals` object of the report gives its range |
| VCD | A waveform file format. The fork writes evidence to `work/<top>.<id>.vcd` |
| Overall and individual verdicts | The report's overall `status` and each property's `properties[].status` are separate fields |
| `BOUNDED_SAFE` | Asserts exist and no violation was found up to the given depth. It says nothing about safety beyond that depth |
| `COVERED` | Overall: only covers were checked and all were reached. Individually: a witness was found for that cover |
| `FAILED` | A counterexample was found |
| `INCONSISTENT` | Under the assumptions, no path of the required length exists. Shorter counterexamples are kept |
| `INCONCLUSIVE` | Undecided: some item could be neither reached nor violated. Not a proof of unreachability |
| `NOT_REACHED` | The native checker found no witness for the cover within the given depth. Not a proof of unreachability |
| `UNREACHABLE`, `PROVEN` | Labels that mean proven. The extension never produces them unless a checker's output contains them |
| `first_illegal`, `assumption_depth_raw` | The first sample at which no legal path remains (native checker), and the related raw value (fork) |

## UNR

| Term | Meaning |
|---|---|
| UNR | Short for unreachability. kirimasim-unr is a tool that sorts the coverage points a simulation missed into points with a witness, points proven unreachable, and undecided points |
| U0 `scan` | The stage that only reads simulation results and classifies the points named in a plan. It does not check reachability |
| Plan (`plan.json`) | The input of `kirimasim-unr scan` that names the simulation result, its coverage and the points to classify. It is not bundled with the example. A formal plan, when there is one, lists the targets and assumptions (IO-03) |
| Run directory | The output location of `scan`. It receives `points.json`, `report.json`, `review-candidates.json` and, last, `manifest.json` |
| `manifest.json` (completion record) | The file that declares the output complete. It holds `complete=true` and the SHA-256 of each output and input. Without it, the output is incomplete |
| `HIT`, `MISS`, `NO_ATTEMPT`, `UNSUPPORTED`, `MAPPING_ERROR` | The classes of `scan`: hit; attempted but 0 successes; 0 attempts; outside U0; matching failed |
| `NOT_RUN` and `SCAN_ONLY` | The reachability verdict was not run, and the reason: only a scan was done |
| Review candidate | A point judged unreachable, put forward so that a person can decide whether to exclude it. Always 0 in U0, and distinct from an approval |
| `SOURCE_CHANGE_NOT_DETECTABLE` | A warning that U0 cannot detect RTL rewritten after the simulation |

## Regression tests

| Term | Meaning |
|---|---|
| kirimasim-regress | The regression tool that reruns tests along a verification plan. The extension reads its results from V1, and starts it to [run a plan](../README.md#running-a-regression) or [a failed attempt again](../README.md#running-a-failed-attempt-again) |
| Verification plan, root of the plan | The file that names the tests of a regression with their seeds and rules, as TOML, JSON, a workbook or CSV. The paths in it start from its root |
| `regression.json` and `results.jsonl` | The record of a regression run, and the per-test results, one per line. The two are read as a pair |
| Attempt (`attempt`) | Which run of the same test it is. Results are identified by the tuple `kind, item, test, seed, attempt` |
| Measurement, formal check of an attempt | Values that a runner recorded and kirimasim-regress judged by the rules of the plan. [The details](../README.md#viewing-a-saved-regression-v1) of an attempt list them |
| Part of a template regression | `sim`, `evidence` or `formal` in the output of `dv.py regress`. Each is a regression of its own, and `summary.json` adds them up. The extension [starts it](../README.md#running-the-regression-of-a-uvm-project) in the folder of a project |
| Failure group | Failures whose first error is the same once numbers, times and paths are replaced. `kirimasim-regress triage` makes the groups. A group is a symptom, not a cause |
| Coverage goal | What a plan of kirimasim-regress requires of the coverage, such as every bin of a covergroup or 100 % of the branches of a file. A comparison lists [the goals](../README.md#coverage-goals-in-a-comparison) whose state changed |
| Newly failing, fixed | How the extension sorts the changed verdicts of `kirimasim-regress diff`. [The rule](interfaces.md#io-06-regression-tests) uses both recorded verdicts |
| Bisection | The search of `kirimasim-regress bisect` for the first commit at which one attempt fails |
| Known failure, skip | A fail with `known=true`, and a result with `class="not run"` whose reason starts with `skipped:` |

## Waveforms and future integration

| Term | Meaning |
|---|---|
| Surfer | External waveform viewer. [V2](../README.md#opening-a-waveform-in-surfer-v2) opens a local VCD or FST in a new window |
| Linked window | A Surfer window that took a signal selection from this extension and still shows the same file. [Later selections](../README.md#using-the-same-window-again) can use it |
| WCP | Waveform Control Protocol. The extension can send signal paths and a tick to Surfer. File-only opening uses no WCP connection |
| Waveform digest | The SHA-256 that identifies a waveform file. The simulator or the extension records it, and the extension compares it before Surfer opens. [Who recorded it](reference.md#checks-around-a-run) |
| Tick | One unit of the waveform’s time scale. A [formal sample](interfaces.md#5-mapping-sources-signals-and-time) is an observation number and requires a replay record to map it to time |
| SIR | kirimasim's intermediate representation. kirimasim derives the graphs of schematics from it (V3) |
| elkjs | The library that places the nodes of schematics. The only npm package that the extension needs at run time. [License](../README.md#license) |
| Schematic, node, edge | The drawing of one module. A node is a port, a child instance, an assigned signal or its process. An edge leads from a driver to what depends on it |
| `kirimasim.debug` | The name of a separate debugging service in the first P14 proposal. The approved plan extends the Python service of this repository instead and makes no second one |

## Requirement and test IDs

| Prefix | Where it is defined |
|---|---|
| UI-xx | Requirements for views and operations, [specification section 4](spec.md#4-views-and-operations). UI-09 is the comparison procedure of V0 |
| RUN-xx | Requirements for running and storing, [specification section 5](spec.md#5-running-and-storing) |
| ENV-xx | Requirements for environments and failures, [specification section 6](spec.md#6-execution-environments-and-behavior-on-failure) |
| IO-xx | Rules for reading reports, [interfaces section 2](interfaces.md#2-rules-for-reading-reports) |
| IPC-01 | Protocol between the extension and the service, [interfaces section 4](interfaces.md#4-proposed-internal-protocol-between-the-extension-and-the-python-service) |
| MAP-xx | Mapping sources, signals and time, [interfaces section 5](interfaces.md#5-mapping-sources-signals-and-time) |
| Txx | Acceptance tests, [acceptance tests section 2](acceptance.md#2-list-of-tests). The second column gives the stage and the requirement ID |
| UVM-xx | Requirements for UVM projects, [specification section 4](spec.md#uvm-projects) |
| B-xx | The template's integration checks for this extension, run as described in [UVM project integration](acceptance.md#uvm-project-integration) |
