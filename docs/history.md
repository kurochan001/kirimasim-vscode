# kirimasim-vscode development history

[日本語](history.ja.md) · [README](../README.md) · [Development handoff](../HANDOFF.md) · [Specification](spec.md) · [Interfaces](interfaces.md) · [Acceptance tests](acceptance.md) · [Glossary](glossary.md) · [FAQ](faq.md)

The original plan and the verification record of each change, oldest first. Each section describes the revision it names. The current status, the open checks and the steps to resume are in the [development handoff](../HANDOFF.md). Add the record of a new change at the end of this file.

## First work

The first goal of V0 is to open the [formal example](example/report.json) with `kirimasim.openResults` and show the overall undecided result together with the witness of `cp_10`. This can be started without a schematic or a checker.

1. Run `python3 tests/test_examples.py` at the root and confirm that the inputs, the UNR hashes and the exchange example are consistent. Prototype a TypeScript Workspace Extension and a result reader service that runs on the Python 3.12 standard library. Record why the minimum VS Code version and the Python version were chosen.
2. Confirm the features with `hello`, and implement `results.open`, `results.list`, `results.detail` and `results.close`. Automate T01, T04, T08, T11, T22, T23, T27 and T33 first. Reproduce the IPC-01 exchange example against the service, taking run IDs and cursors from the responses.
3. Add Runs and Formal to the Tree View. Do not guess exit codes or source positions that the results do not contain. Show `trace` as a table of samples.
4. Extend to simulation results and `directives`, the fork's VCD references, and UNR's completion record with its three files. Use UI-09 to lay the three kinds side by side, and confirm that `MISS` and a witness can coexist and that missing evidence or provenance is not filled in.
5. Run the V0 tests that apply, and record the OS, tool versions, procedure and unconfirmed points in the README and in the [handoff](../HANDOFF.md). Present as available only the features that can actually be provided.

The eight tests to automate first in step 2:

| Test | Requirement | What it checks |
|---|---|---|
| T01 | IO-03 | Opening `docs/example/report.json` gives the expected Runs and Formal views, and no checker is started |
| T04 | IO-03 | Sample 3, a duplicate label and zero targets are each reported as inconsistent |
| T08 | IO-01 | An unknown schema, a duplicate key, truncated JSON and a same-name file of another kind are quarantined |
| T11 | IPC-01 | An unsupported protocol version and a service exit while reading; a reconnect negotiates again |
| T22 | ENV-03 | In an untrusted folder, a command invoked directly starts neither Python nor a CLI |
| T23 | ENV-04–06 | Missing Python, invalid references, links outside the allowed scope and command URIs |
| T27 | IO-03 | Depths 1, 2, 256 and 257, a Boolean `sample`, broken traces and a VCD of another label |
| T33 | IPC-01 | The two pages of the exchange example, A → B → A, a filter change and a stale cursor |

## V0 implementation

The `drive` run of T05 is bundled as `docs/example/runs/example/drive-*.json` and `docs/example/scan-drive/`, made with the same version of kirimasim-unr as the `idle` scan under Python 3.12.14. Making the `idle` scan again reproduced the bundled `points.json` and `report.json` exactly.

![The VS Code window shows four tree views, Runs, Formal, Coverage / UNR and Comparison; read-only details tabs, with the trace as a table of samples; and the commands and settings. In the extension host, the TypeScript files in src/ are extension.ts for commands, trust checks, file watchers and RUN-05; views.ts, details.ts and format.ts for tree items, details and the trace table; compare.ts and names.ts for UI-09; runs.ts for the opened runs of each root; services.ts, which starts one service per trusted root on demand; and client.ts, framing.ts and generation.ts for the IPC-01 connection. The connection is JSON lines over standard input and output, without a listening port, to python3 -I -B service/main.py with the folder as --root. In the reader service, on the Python 3.12 standard library, main.py refuses an older Python; server.py, runs.py and errors.py handle hello, the results methods, limits and cursors; strictjson.py and check.py read JSON strictly; the readers formal.py, simulation.py and unr.py return summaries, views and item details; and paths.py keeps every read inside the root, with no links out. The workspace folder holds the result files, which are only read.](diagrams/v0-code-map.svg)

On 2026-12-17, the working tree based on `6221d99` passed `./check.sh` (68 Python tests, 28 TypeScript tests and the translation check) and `npm run test:vscode` (trusted and Restricted Mode). The integration suite uses a disposable profile in English with Default High Contrast.

| Host | Python | Node.js | Desktop VS Code |
|---|---|---|---|
| macOS 27.2.1 arm64 | 3.12.14, 3.14.7 | 26.13.1 | 1.151.0 |
| Ubuntu 24.04 arm64, Xvfb | 3.12.3 | 24.12.0 | 1.90.0 |

T28 now checks the optional [formal plan](example/formal-plan.json). The extension records missing and extra targets and assumptions separately from the checker verdict. An edited plan invalidates evidence. UI-03 supports an exact instance path with the kind filter, including escaped identifiers and pagination.

| Test input | SHA-256 |
|---|---|
| `docs/example/report.json` | `765db751a11a225473d4b6dbc4911e1c4c354d6f858153581a21205e314f51ec` |
| `docs/example/formal-plan.json` | `77620d1feed96ac13d27141a8592c374078b6368ce7a19473b3c4c36b0c64ace` |
| `test/fixtures/design.sv` | `4713a3a0d32c0d1641c8eb899a1f493147bce1bf8c8e9871ce2551b3ebf00918` |

### Performance and the V1 CLI check

Run `python3 -B scripts/benchmark-reader.py` in a fresh process. On macOS 27.2.1 arm64, Python 3.14.7, the script generates 580,000 directives (64,737,878 bytes). Medians of three alternating runs against `6221d99` and the working tree:

| Measurement | Before | After |
|---|---:|---:|
| Open | 6.485 s | 5.230 s |
| First ten unfiltered pages of 500, reader only | 2,796.13 ms | 1.50 ms |
| Peak process RSS | 1,431.1 MiB | 939.9 MiB |

The benchmark excludes IPC encoding and VS Code rendering. Item IDs come from the original order. Each view caches only its last filtered index. The initial read still parses the whole document.

Run `python3 -I -B scripts/check-v1.py /path/to/kirimasim` with a trusted executable. This opt-in developer check uses [synthetic RTL](../test/fixtures/design.sv) in a temporary directory. It calls `inspect` and checks the paths, declared bounds, port positions and parameter overrides of T13 and T40. It then runs a separate simulation and reopens its result and coverage. It passed on macOS with kirimasim 0.6.2 (`4d6d229a5d5d`). The check also opens the CLI's JSON through the service.

## V1 implementation

### V1 progress

The first V1 feature is the Design view for saved `kirimasim.introspect/1` output. Open [design.json](example/design.json) with Open Results. The service pages through each instance's direct children in declaration order. Selecting an instance shows its ports, parameters and definition location. The snapshot cannot establish source identity, so there is no source navigation or live value display.

T13 and T40 passed on macOS with Python 3.12.14, Node.js 26.13.1 and VS Code 1.151.0 in the working tree based on `c15ca4c`. The complete check passed 72 Python and 30 TypeScript tests and both desktop modes. The saved example's SHA-256 is `d36e31efa219d73a4fcb445a3f40cb3be29d659b654e1ab8cef6534bb806ed98`. It was pretty-printed from kirimasim 0.6.2 with the command in the README. The reader tests cover partial exports and invalid data. The desktop suite checks the escaped instance, bounds, null port, X/Z and override origin.

T14 passed in the working tree based on `38cc5b1` with the same macOS tools. The checks passed 77 Python and 32 TypeScript tests, translations and both desktop modes. To reproduce [coverage.json](example/coverage.json) (SHA-256 `093bdebab01bed72727c414f2982a0bc3a777cbae3982a0948fee4e79c205533`), copy [coverage.sv](../test/fixtures/coverage.sv) to a fresh temporary directory and run `kirimasim --state=4 --top=coverage_demo --result=result.json --coverage=coverage.json --code-coverage=line,branch coverage.sv` there with kirimasim 0.6.2 (`f49ffb9c1485`). The desktop suite verifies bin thresholds and both branch arms. The reader tests also cover unsigned 64-bit counts, an interrupted run and the case with only default bins. At that revision the reader skipped all code definitions after `code-1`.

T15 and T36 cover the new Regression view and the [synthetic pair](example/regression). Tests on macOS based on `b617e30` passed with 86 Python tests, 34 TypeScript tests, translations and both desktop modes. The summary treats completion, scope and partial loading separately. The reader drops all occurrences of a repeated identity. It exposes a bounded preview of an attempt's log on request. The example contains no logs.

| Input | SHA-256 |
|---|---|
| `docs/example/regression/regression.json` | `6454a01a82f1eddea0f2360429f966d0f9b7b5f80a734086c79f8eaff4bb976b` |
| `docs/example/regression/results.jsonl` | `7380cd14e3940ec56948635eb918f3355a1e5f0473c2e6af160584d3a98c937f` |

The reader was also checked against kirimasim-regress 0.1.0.dev0 (`d0baa336`) with Python 3.14.7 and openpyxl 3.1.5 in a temporary copy of that project. Run its `test_the_junit_check_at_one_and_four_places` with `KIRIMASIM_REGRESS_JUNIT_ARTIFACTS` set to a fresh directory. Open `out-1` and `out-4`. Each had a pass for seed 1, a failure for seed 2 and a separate passing diagnostic attempt for seed 2. Both failed-attempt log previews showed the expected seed. This check adds no dependency to the extension.

During one repeat of the macOS suite, the disposable VS Code process stayed alive after its extension host exited successfully. Both modes passed again in fresh profiles. The runner now terminates its own disposable process at the 180-second timeout and reports an error. A successful test report still requires a clean exit. A simulated exit code 77 and a shortened timeout with an unresponsive test process both failed as intended.

The [V1 commands](../README.md#running-kirimasim-v1) now run simulation and static inspection and stop an owned job (T12, T37). [Execution](../service/kirimasim_reader/execution.py) is available only on a separate, single-run connection. Keep the default reader independent. [Jobs](../src/jobs.ts) handles the dialog and progress. The client polls for state changes and never retries after disconnect.

On 2026-12-17 the working tree based on `853d4d3` passed 96 Python and 39 TypeScript tests with Python 3.12.14 and 3.14.7 and Node.js 26.13.1 on macOS 27.2.1 arm64. Both VS Code 1.151.0 modes passed with Python 3.12.14, including direct calls to the new commands in Restricted Mode. The opt-in check with kirimasim 0.6.2 (`f49ffb9c1485`) reopened both outputs, found four instances and checked simulation arguments and code coverage. Input SHA-256 for `design.sv` was `4713a3a0d32c0d1641c8eb899a1f493147bce1bf8c8e9871ce2551b3ebf00918`.

[Tests for T12 and T37](acceptance.md#reproducing-t12-and-t37) cover the decision logic, actual POSIX child termination, a simulated PID reuse, the independent client connections and loss of contact. The desktop checks below also cover the dialog flow on Ubuntu. Version metadata comes from a recognized result when present. A run without a readable result still records the executable hash.

[Scan UNR Plan (U0)](../README.md#scanning-a-unr-plan-v1) implements T38. The [preflight](../service/kirimasim_reader/scan.py) follows the pinned U0 contract. It reports incompatible options before invoking the tool and matches the scan manifest against the confirmed inputs before opening. The scanner owns its new `scan/` child. Newer plan extensions and `analyze` are outside this command.

On 2026-12-17, in the working tree based on `8916453`, 104 Python tests, 40 TypeScript tests and translations passed with both Python versions above. VS Code 1.151.0 passed both modes on macOS. The trusted desktop test uses real dirty documents, scripted dialog choices and a synthetic scanner. The Ubuntu check below also exercises the actual confirmation dialog.

The [T38 CLI check](acceptance.md#reproducing-t38) passed with Python 3.12.14, kirimasim 0.6.2 (`f49ffb9c1485`) and temporary copies of kirimasim-unr 0.1.0.dev0 at `ac8f5778` and `56fec6f`. Both rejected the instrumented input at extension preflight. The plain run produced one HIT, one MISS, two NOT_RUN verdicts and no candidates. The original results stayed unchanged.

| T38 input under `test/fixtures/unr` | SHA-256 before substituting the new run directory |
|---|---|
| `gate.sv` | `a877bf7fed012f3817448af138f805ad3b118c5fb903c840b5d6abcccec8de98` |
| `tb.sv` | `544c280cc1ceaea3bc4c0795e6765d233ca1dd19efe13e223d805ea954a693e3` |
| `plan.json` | `401d9afa86f1bf6bd638d6ce4e7c01326db033fc7d9c2c7420aea2443e183fe4` |

[Run Formal Verification](../README.md#running-formal-verification-v1) supports Native and InFormal as separate confirmed runs. The runner checks the fork's companion binary too. It withholds a report with a mismatched top, depth or backend, and reports a disagreement between the verdict and the process exit code separately. Formal `results.open` now includes the report path and hash. Both IPC-01 examples and the replay test cover that field.

The working tree based on `3606e98` passed 108 Python tests and 40 TypeScript tests with Python 3.12.14 and 3.14.7 on the same Mac. The desktop suite passed both modes using scripted responses and temporary executables. The [two-checker test](acceptance.md#checking-v1-formal-runs) also passed with the local Mac binaries below, independently of the desktop test. Native reported 0.1.0, slang 12.2.0+0 and Z3 5.3.3.0. The fork checkout was `2e6dd92`. The hashes identify the tested binaries. The four-argument reports did not identify their builds.

| File | SHA-256 |
|---|---|
| `kirimasim-formal-native` | `abac994f6cb07c6ac79cfd79159f3c7b49dfbff2af45649e8d748ddcf214f03c` |
| `kirimasim-formal` | `fcc299877a6a6a2ccc2a5f60393c8cd73386c9c950d918d3014f712bcbe5fab7` |
| `informal` | `8fc3ad55b4453ce3df1a5e4a211684457290269f72d103e7f5d549d587996a2d` |
| Temporary failing variant of `gate.sv` | `1c31fd022d0409ae029a32fbee3ead36e7553c9f0c92155ad01064dcca571e35` |

Both methods agreed at depth 3. The original T38 DUT produced COVERED and exit 0. With the added assertion both returned FAILED and exit 1, retaining both cover witnesses and the counterexample. Native traces and InFormal VCD references reopened successfully. Replay and proof beyond the bound were not tested.

The [run record viewer](../README.md#reviewing-a-run-v1) covers UI-01, UI-08 and the post-disconnect part of T37 and ENV-05. [Record reading](../service/kirimasim_reader/records.py) uses only the reader connection. A manual reopen checks the completion again. The recorded exit code stays separate from any observation during a live run. Log blocks are checked before display. Masking is best effort and the original files remain private.

On 2026-12-17 the working tree based on `4f17501` passed 121 Python and 44 TypeScript tests on macOS arm64 with Python 3.12.14 and 3.14.7 and Node.js 26.13.1. Both VS Code 1.151.0 modes passed with Python 3.12.14. The desktop suite read both logs, rejected stale actions after reconnecting, retried after a simulated timeout and withheld a replaced log. The process tests exercised a real stdio disconnect and checked that reading the saved cancellation sent no signal.

The three opt-in checks reopened saved outputs through their records with kirimasim 0.6.2 (`00e538d1f030`), kirimasim-unr 0.1.0.dev0 (`ac8f5778`) and the same three formal executables listed above. Both formal methods retained the expected witnesses and counterexamples.

### V1 desktop checks on two hosts

On 2026-12-17, the working tree based on `5d88957` passed `./check.sh` (121 Python and 44 TypeScript tests plus translations) and `npm run test:vscode` in trusted and Restricted Mode on both hosts below.

| Host | Python | Node.js | VS Code |
|---|---|---|---|
| macOS 27.2.1 arm64 | 3.12.14 | 26.13.1 | 1.151.0 |
| Ubuntu 24.04.5 arm64, disposable container with Xvfb | 3.12.3 | 24.11.1 | 1.90.0 |

The [T12 and T37 desktop tests](acceptance.md#reproducing-t12-and-t37) use scripted dialog choices with real editors and process groups. The tests check source hashes across a save, different tree labels for repeated inspections, reordered sources, two simulations with the same top and access to a cancelled run's partial output.

In a separate Ubuntu profile, keyboard and mouse input drove the actual dialogs with test executables. Cancelling the preview created no output. **Run from Disk** left the editor dirty. **Save and Review Again** required a second confirmation and kept the previous output hashes intact. Both designs showed four instances. Filtering **Cancel Run…** by the second output path stopped only that simulation. Its partial log opened, and the first finished with the selected file order. Formal rejected depth 1 and opened separate Native and InFormal reports at depth 3. U0 opened the manifest and left both input files unchanged.

These checks used local extension hosts. The real CLI checks above ran on macOS. The Linux regression, simulator, U0 scanner and formal checker results are recorded below. The V1 Remote SSH checks below cover inspection, simulation, cancellation, both formal checkers and U0. Windows 11 with WSL2 remains untested. Keep opening saved files independent of tool execution.

### Checking coverage against the simulator (T14 and T38)

On 2026-12-17 the working tree based on `2331b1d` passed `./check.sh` (125 Python tests, 45 TypeScript tests and translations) on macOS 27.2.1 arm64 with Python 3.12.14 and 3.14.7 and Node.js 26.13.1. Both desktop modes passed with Python 3.12.14 and VS Code 1.151.0.

With a local kirimasim 0.6.2 build at `00e538d1f030` ([#280](https://github.com/kurochan001/kirimasim/issues/280)), [check-v1.py](../scripts/check-v1.py) verified the recorded digest and rejected a measurement with one extra newline while retaining the run summary. [check-unr.py](../scripts/check-unr.py) blocked the changed file before launch. With the original bytes restored, kirimasim-unr 0.1.0.dev0 (`ac8f5778`) produced one HIT, one MISS and two NOT_RUN verdicts. The reader also accepts older results without digests and labels the association unverified.

### Coverage positions (T14, T18 and T31)

On 2026-12-17 the working tree based on `b5650c1` passed the same macOS checks (126 Python tests, 46 TypeScript tests, translations and both VS Code modes). With kirimasim `00e538d1f030`, [check-v1.py](../scripts/check-v1.py) confirmed the first error at the macro invocation and two code points at UTF-8 byte columns 17 and 24 on the same line. Under [#279](https://github.com/kurochan001/kirimasim/issues/279), file number zero is valid and a zero line or column means unknown. The desktop suite confirms that two missing columns leave the comparison unverified.

### Go to Source in Design (UI-04, T09, T13 and T32)

On 2026-12-17 the working tree based on `1d86364` passed `./check.sh` (132 Python tests, 47 TypeScript tests and translations) with Python 3.12.14 and 3.14.7 and Node.js 26.13.1 on macOS 27.2.1 arm64. Both VS Code 1.151.0 modes passed with Python 3.12.14. The Python suite also passed in a temporary directory on Ubuntu 24.04.4 arm64 with Python 3.12.3.

For a separate desktop check with kirimasim 0.6.2 (`00e538d1f030`), split [design.sv](../test/fixtures/design.sv) immediately before `module demo;`. Use the same basename in two directories, append a UTF-8 comment longer than 1 MiB to the first file, select the files in order and inspect `demo`. In a disposable profile with scripted choices, opening the design through its execution record reached `demo` on line 1 of the second input and `leaf` on line 5 of the first. The read-only previews matched all 290 and 1,120,458 bytes respectively. Replacing the first file with a symlink to a copy outside the workspace revoked the preview and blocked navigation.

The [reader](../service/kirimasim_reader/design.py) uses only exact paths from checked inspection records. Older or standalone designs remain readable without navigation. The preview checks the selected file again on demand. It cannot supply a source table for coverage points.

### First error in Runs (IO-02, UI-06, T18 and T32)

On 2026-12-17 the working tree based on `cfed128` passed `./check.sh` (136 Python tests, 49 TypeScript tests and translations) with Python 3.12.14 and 3.14.7 and Node.js 26.13.1 on macOS 27.2.1 arm64. Both VS Code 1.151.0 modes passed with Python 3.12.14. The Python suite also passed on Ubuntu 24.04.4 arm64 with Python 3.12.3. The [CLI check](../scripts/check-v1.py), both formal methods and U0 scan passed on the Mac.

With kirimasim 0.6.2 (`00e538d1f030`) and a disposable VS Code profile, open each simulation through its execution record. The [macro invocation and elaboration error](acceptance.md#source-coordinates-t14-t18-and-t31), a `$fatal` and a CRLF example all reached UTF-16 offset 10 from byte column 17. A first line starting with a UTF-8 BOM reached offset 34 from column 42. Only `error` and `fatal` with a checked position and message appeared in Problems. The desktop suite verifies that closing one run or changing its input leaves unrelated diagnostics intact. Unselected includes and coverage file numbers still have no checked mapping.

### Checking completed outputs (IO-01, T12, T37 and T38)

On 2026-12-17 the working tree based on `5592727` passed `./check.sh` (144 Python tests, 50 TypeScript tests and translations) with Python 3.12.14 and 3.14.7 and Node.js 26.13.1 on macOS 27.2.1 arm64. Both VS Code 1.151.0 modes passed with Python 3.12.14. The Python suite also passed on Ubuntu 24.04.4 arm64 with Python 3.12.3. The Mac CLI checks covered opening results at completion and from saved records for inspection, simulation, both formal methods and U0 scan.

The [desktop tests](acceptance.md#reproducing-t12-and-t37) distinguish the observed process exit from the saved exit and the result's own code. In a separate VS Code check with kirimasim 0.6.2 (`00e538d1f030`), substituting valid JSON after completion left no new Runs entry. Restoring the original bytes triggered a delayed change notification that disabled the old source action. Selecting the result again from the run record restored the macro preview and its diagnostic. All five first-error cases above passed after reopening.

### Regression log previews (T15, T36, RUN-05 and ENV-09)

On 2026-12-17 the working tree based on `5e46e0c` passed `./check.sh` (148 Python tests, 51 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The Python 3.14.7 check also passed on macOS. One Mac desktop process took about 79 seconds to exit after the trusted extension host finished. It and the repeat in a fresh profile both exited successfully within the 180-second limit.

In addition to the [log preview tests](acceptance.md#regression-attempts-t15-and-t36), repeat the kirimasim-regress JUnit procedure above at `d0baa336` with openpyxl 3.1.5, using Python 3.14.7 on macOS and 3.12.3 on Ubuntu. In each VS Code host open both outputs and select the three attempt logs in each. The seed 1 pass, seed 2 failure and seed 2 diagnostic pass each showed the correct path, JSONL line, unverified provenance and original log text. All input hashes stayed unchanged. Generated files include run-specific metadata. The SHA-256 values below identify this check.

| Host and output | `regression.json` | `results.jsonl` |
|---|---|---|
| macOS · `out-1` | `ceea5d98ad97b921cb1aa24c56a10ddc47611a0ae8880991060663f3c463f5d3` | `e5953e094decd03d7bcc3d83177cc893a284c8021b5fc05f1b0fb0d1ed08ede4` |
| macOS · `out-4` | `0931c649b08f5946f9599b67bb9b024c4c2f8866e1cb2bc174e097953272f114` | `283df3a302ebb525d3b48143761a4bc4892f2e47828c1b85475cc070d8e07151` |
| Ubuntu · `out-1` | `b310933787f9db8384c189d72eb85d16dc6482812ab2a0446c717397ff78245b` | `3166cd94335111fa8c92b4058ab220f9ae1204bdffb1f25a7dadf036bf0dc934` |
| Ubuntu · `out-4` | `73d8f078cb22df524e59cfc0d3f637142c15bab83b9ab375f3d66c2d78021474` | `db7a036d0d57411686697d3719fcc2aa08822b75b3154ba6b42b953c7bbfbbbe` |

### Unsaved inputs during confirmation (T37, T38 and RUN-05)

On 2026-12-17 the working tree based on `766fd5a` passed `./check.sh` (148 Python tests, 54 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed on macOS with Python 3.14.7. See the [T37 procedure](acceptance.md#reproducing-t12-and-t37).

The Mac reproduced two different dirty documents at the same path and version 2. Before the fix, confirming a save for the first wrote the second to disk. The replacement now stays dirty, the saved file stays intact and a new preview asks again. Confirmation checks the document object, name, version and save permission. Unsaved text and document versions stay in the editor.

For case and Unicode spelling variants, [sameFile](../src/services.ts) checks regular files and their native real paths on the workspace host. Ubuntu kept distinct files with identical contents separate. The Mac identified both spellings of the same file, including two separately edited documents for the composed and decomposed names. The latter offered only **Run from Disk** or dismissal. The same check protects raw U0 inputs and invalidates previews after edits.

In a disposable Mac VS Code profile, inspect `module demo; endmodule` followed by LF with kirimasim 0.6.2 (`00e538d1f030`). Edit `Case.sv` and select `case.sv`, then repeat with both spellings of `é.sv`. With an unsaved `// unsaved` line prepended, **Run from Disk** recorded SHA-256 `81498e92eff938991d8aac106e6a7000fd8b46e4ef134d2c690791d3a071e47f`. **Save and Review Again** followed by **Run** recorded `87c6b462572df42d7cafcd9c05fab077fb15c3010e4eb0402f202c3ad9a5fb38`. All four runs kept the selected spelling, exited with 0 and reopened with one instance.

### Reopening a saved U0 scan (T38 and IO-04)

On 2026-12-17 the working tree based on `f3f4386` passed `./check.sh` (152 Python tests, 55 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed on macOS with Python 3.14.7. The [T38 tests](acceptance.md#reproducing-t38) cover a manifest that matches the completion hash but disagrees with the request. The reader rejects the link before reading the scan outputs and keeps the logs accessible.

The [CLI check](../scripts/check-unr.py) passed on macOS with kirimasim 0.6.2 (`00e538d1f030`) and kirimasim-unr `ac8f5778` and `522121b`. For Ubuntu, the Mac simulator ran [the sample](../test/fixtures/unr) with `--state=4 --top=tb --result=runs/example/result.json --coverage=runs/example/coverage.json ./test/fixtures/unr/gate.sv ./test/fixtures/unr/tb.sv`. A second run under `runs/other/` added `--code-coverage=line,branch` and `--wave=runs/other/waves.vcd`. Copy the inputs and both outputs with their relative paths intact. Use a separate plan pointing at the second run.

In a temporary Ubuntu VS Code profile with scripted dialog choices, the second plan stopped before confirmation. The first ran kirimasim-unr 0.1.0.dev0 (`ac8f5778` and `522121b`) on Linux. Both returned exit 0, one HIT, one MISS, two NOT_RUN verdicts and zero candidates. Reopening through Runs preserved the manifest hash and showed the recorded exit. The source, plan, result and coverage hashes stayed unchanged. The Mac simulation data for the plain run had SHA-256 `5d0b7c77bd8ee0a1843ad653b7f24261755f645869cbfa76f80d1b4d6cdd19fd` for `result.json` and `7ae0bf526016452b1d8e8df9f09ffa8864cc3a68592bed44903358b047631417` for `coverage.json`.

### Cancellation before launch and after disconnect (T37 and RUN-03)

On 2026-12-17 the working tree based on `cd041bf` passed `./check.sh` (156 Python tests, 57 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed on macOS with Python 3.14.7. [T37](acceptance.md#reproducing-t12-and-t37) reproduced a launch after a stop or disconnect during the request write. Both cases now skip launch. A stop after a natural exit preserved the result and exit code 7 of the test tool.

On the Mac, [check-v1.py](../scripts/check-v1.py) with `--check-stop` passed with Python 3.12.14 and 3.14.7 and kirimasim 0.6.2 (`00e538d1f030`). In a disposable VS Code profile, scripted choices ran the same `hold.sv` (SHA-256 `14e81d1d8638b617f56fa3f0b1e7b94b1e7ce6ac2fe79028cd0a14845ce02846`). Wait for the startup diagnostic on stderr. Select the job twice for cancellation, first with the connection intact, then on a new run with the runner connection closed immediately after `stopping`. Each run sent one stop request. Both saved records showed cancellation, exit −15 and two verified logs. The disconnected client had no final process status. The desktop suite also checks this flow with the test executable on Ubuntu.

### Coverage summaries and Linux simulation (T14, T37 and T38)

On 2026-12-17 the working tree based on `94cfad9` passed `./check.sh` (157 Python tests, 58 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS. [Runs](../README.md#viewing-coverage-v1) counts functional rows, line points and branch arms by status in each file. The [T14 checks](acceptance.md#bin-and-code-coverage-t14) distinguish missing code instrumentation from a selected kind with no sites, zero executions and unmeasured items.

The Ubuntu check used kirimasim 0.6.2 built from a local archive of `00e538d1f0302aa57aabc996401124dbfff8221a` with pinned dependencies including slang `6a300f10`. The archive omitted Git metadata, so `--version` reported `commit unknown`. The executable SHA-256 was `1eebad43f931bdcf355a28826e01d66f2527d01ce729cd60cca32213f8e910ab`. This was a test build with Clang 18.1.3, libc++ 18, lld 18, Ninja and CMake Release flags `-O0 -DNDEBUG`. We disabled `KIRIMASIM_WITH_Z3`, `KIRIMASIM_WITH_DPI` and `SLANG_USE_MIMALLOC`. Optimized builds and those options remain untested here.

[check-v1.py](../scripts/check-v1.py) with `--check-stop` and [check-unr.py](../scripts/check-unr.py) with kirimasim-unr 0.1.0.dev0 (`ac8f5778`) passed on both hosts. They checked hierarchy, the definition of `leaf`, byte column 17 in both diagnostics, coverage replacement and cancellation. In a disposable Ubuntu VS Code profile, repeating the [stop test](acceptance.md#reproducing-t12-and-t37) with the real simulator sent one stop per run. Both the connected and disconnected cases recorded exit −15 and two verified logs.

Scripted dialog choices in VS Code on each host inspected [design.sv](../test/fixtures/design.sv) and ran both [coverage.sv](../test/fixtures/coverage.sv) and the [T38 sources](../test/fixtures/unr) with each preset. For each T38 run, we updated both paths in a copy of [plan.json](../test/fixtures/unr/plan.json) and tried U0. The reopened design showed four instances and the definition on line 5. Both `coverage.sv` runs matched their coverage hashes. Only the instrumented run showed line and branch counts. U0 rejected the instrumented simulation before confirmation. The plain scan reopened with one HIT, one MISS, two NOT_RUN verdicts and no candidates. The reopened outputs retained the live hashes and recorded exit 0.

### Reopening formal reports on macOS and Linux (T02, IO-03 and RUN-02)

On 2026-12-17 the working tree based on `23b02eb` passed `./check.sh` (159 Python tests, 58 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS. The reader now verifies the four arguments in the saved request before offering the report. It checks backend, top and depth before following any VCD reference.

The [four cases](acceptance.md#checking-v1-formal-runs) passed on both hosts with [check-formal.py](../scripts/check-formal.py) and in separate VS Code profiles with scripted dialog choices and the real tools. Each host produced eight distinct runs per check. Opening the reports through the records preserved all hashes and exit codes (0, 1, 4 and 2). With exit 4, `cp_enabled` retained a witness in both tools. Changing only the requested depth and corresponding argument in a temporary InFormal run and updating the request hash removed the result link on opening and kept both logs. The tests did not replay traces or check beyond depth 3.

For Ubuntu arm64 we built Native 0.1.0 at `c52e401d8386` with slang 12.2.0+0 (`1340a98f4ff8`), Z3 5.3.3.0, Clang 18.1.3, libc++ 18 and `-O0 -DNDEBUG`. The fork at `2e6dd928f2a9` used Rust 1.100.0, locked dependencies and standalone CaDiCaL 3.0.1 (`c6073042`). Its Release profile had optimization and LTO off, with 16 codegen units. Bitwuzla was disabled. These binaries were built for the integration tests.

| Ubuntu executable | SHA-256 |
|---|---|
| `kirimasim-formal-native` | `257454d1de8801cda4b363549699cd4fdebb4e7f8636b43a2162d30ba3626b6b` |
| `kirimasim-formal` | `1b749ded7af7e6ec4681a8d8ddb54a5cf2eb34ebc470ffdb742f8394d99816c5` |
| `informal` | `0ac7e54e902b075bc08de4a65904020137a0749de6cda9a144c54dff78c3d95a` |

The macOS fork and its companion matched the earlier hashes. The macOS Native executable reported the same versions as Ubuntu and had SHA-256 `8192842355d0e3664be91b2d24793cb2bfaafe9386043396bcc3bdc10c947c86` for this check.

### V1 runs over Remote SSH (T12, T21, T35 and T37)

On 2026-12-17 the working tree based on `e0052db` passed `./check.sh` (159 Python tests, 58 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed on macOS with Python 3.14.7. With `a/runs` open as a nested workspace folder, the previous code sent completed results from `a` to the nested reader. It lost the `runs/` prefix and quarantined valid output. The [desktop regression test](../test/vscode/suite.ts) checks the originating connection, the three record entry points, unsaved edits and the separate handling of a directly selected report.

The [multi-root procedure](acceptance.md#multiple-workspace-folders-and-remote-ssh-t12-t21-t35-and-t37) passed with VS Code 1.151.0 and Remote SSH 0.128.0 on macOS 27.2.1 arm64 connected to a disposable Ubuntu 24.04.5 arm64 container over loopback SSH. The remote extension host reported `ssh-remote` with `file` URIs. It used Python 3.12.3 and the same [Linux simulator build](#coverage-summaries-and-linux-simulation-t14-t37-and-t38). Dialog choices were scripted. The Mac copies of `design.sv` stayed unchanged and the Mac had no run output.

In each project, the saved design reopened with four instances and the verified `leaf` definition on line 5. Instrumented simulation showed nine executed line points. Selecting files across roots was refused. An unsaved edit in `b` only affected its own confirmation. Stopping `b` left `a` running at the next poll. Stopping `a` separately gave two cancellations with exit −15 and two verified logs each. Removing `b` released its reader and kept the original connection for `a`. The next check covers remote formal verification and U0.

### Formal verification and U0 over Remote SSH (T02, T21 and T38)

On 2026-12-17 the working tree based on `3ac1acf` passed `./check.sh` (159 Python tests, 58 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS.

We repeated the [Remote SSH setup](#v1-runs-over-remote-ssh-t12-t21-t35-and-t37) with `a/runs` open. Before the fix the reader verified the plain simulation and its coverage, but VS Code refused the scan before confirmation. After the fix, [T38](acceptance.md#reproducing-t38) passed with the same Linux simulator and kirimasim-unr `ac8f5778`. Both unsaved files appeared in the preview. Running from disk preserved all five input hashes and both edits. The instrumented run was refused. The plain scan reopened with one HIT, one MISS, two NOT_RUN verdicts and zero candidates.

The [four formal cases](acceptance.md#checking-v1-formal-runs) passed with both checkers at depth 3. All eight reports reopened in `a` with matching hashes and exit codes. The mismatched depth test withheld the report and kept both logs. The Linux checker builds matched the versions above. The rebuilt `informal` companion had SHA-256 `ab4fe06a870fad6f3f6795759c5db5b9ecb0b72b8150fd95a953f71d9339a66b`. Dialog choices were scripted. No output appeared on the client.

### SSH reconnection after a stop request (T37 and ENV-05)

On 2026-12-17 the working tree based on `faaf765` passed `./check.sh` (159 Python tests, 58 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed on macOS with Python 3.14.7.

Using the same [Remote SSH setup](#v1-runs-over-remote-ssh-t12-t21-t35-and-t37), we interrupted the disposable SSH session immediately after `stopping` in two runs of the [stop example](../scripts/check-v1.py). In both, the remote extension host stayed connected to its runner and confirmed cancellation with exit −15. Each had one start, one stop request, one new directory and two verified logs. Reopening the record after reconnection showed the recorded exit code and the partial log.

During the first reconnection, a late creation event for `request.json` invalidated a newly opened record. The previous message claimed the file had been replaced after opening. The extension now reports the event and offers instructions for rechecking the result. On the second connection, rewriting the same bytes after reconnection triggered the check. [T37](acceptance.md#multiple-workspace-folders-and-remote-ssh-t12-t21-t35-and-t37) also covers loss of the runner connection separately. The SSH test used loopback and did not simulate a prolonged network outage.

A repeated desktop check timed out while waiting for a log to be hidden. Two consecutive cancellations can leave identical text in different editors. The test now checks the preview URI and handles a notification that prevents the new editor from opening. Five consecutive trusted runs passed on macOS and three on Ubuntu.

### Checking the top of a full inspection (T13, UI-04 and RUN-02)

On 2026-12-17 the working tree based on `57eac7a` passed `./check.sh` (162 Python tests, 58 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS.

An inspection could previously link a different hierarchy even with a valid completion hash. The runner and reader now check the requested top, and the reader reconstructs the ordered command before offering a result link. The [reader tests](../tests/test_records.py) retain direct access to partial exports. The [CLI check](../scripts/check-v1.py) with `--check-stop` passed on macOS and Ubuntu with kirimasim 0.6.2 at `00e538d1f030` and the [Linux build settings](#coverage-summaries-and-linux-simulation-t14-t37-and-t38) above.

In disposable VS Code profiles with scripted dialog choices and the real simulator on both hosts, we selected `top$1`, `other` and `top$1` in sequence from the same source. The three records reopened with five, one and five instances, respectively. The input and result hashes matched, including for the escaped array elements. The [top and depth mismatch checks](acceptance.md#inspecting-a-definition-ui-04-t09-and-t32) withheld both links and kept the logs readable. The hierarchy alone cannot identify the RTL used to produce it.

### Checking the coverage output path (T14)

On 2026-12-17 the working tree based on `1c9b546` passed `./check.sh` (164 Python tests, 58 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS. [check-v1.py](../scripts/check-v1.py) with `--check-stop` passed with the same two simulator builds as above.

Previously a matching digest could associate another run's measurements with a V1 result. On each host we ran [coverage.sv](../test/fixtures/coverage.sv) with both presets. Each run had four bins. Only the instrumented run had 13 code rows. We exchanged the references and their hashes in the temporary results and updated both completion hashes as in [T14](acceptance.md#bin-and-code-coverage-t14). Opening automatically, directly and through history retained `finish` and withheld all redirected measurements. The reader checks the output location and contents. These checks cannot authenticate a replacement of the entire run.

### Keeping exit codes on reload (T08, T12, T21 and T32)

On 2026-12-17 the working tree based on `5167a62` passed `./check.sh` (166 Python tests, 59 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS. The [desktop suite](../test/vscode/suite.ts) reproduced a lost exit mismatch on reload and a quarantined scan accepting a different manifest. The [reload checks](acceptance.md#reproducing-t12-and-t37) now cover both cases.

In a disposable macOS VS Code workspace containing the project and its `runs/` folder, scripted choices ran kirimasim 0.6.2 (`00e538d1f030`). We inspected [design.sv](../test/fixtures/design.sv), simulated [coverage.sv](../test/fixtures/coverage.sv) with instrumentation and ran the CRLF error case from [check-v1.py](../scripts/check-v1.py). We opened each result through its record too, closed the record views and disconnected the reader twice. All six results reopened after each disconnect. The two views of each result kept their separate observed and recorded exits (0, 0 and 2 across the three runs). The definition at line 5, four bins, 13 code rows and byte column 17 remained available.

Appending one newline separately to each of `request.json`, `completion.json` and `result.json` blocked the linked reload. The automatically opened coverage result required only the original result bytes. Each restoration recovered all counts. No additional run directory appeared. This test restarted the reader within the same extension session. After a full window restart, reopen the saved record to review its recorded exit.

### Shared regression log directories (T15 and T36)

On 2026-12-17 the working tree based on `cdd25f2` passed `./check.sh` (168 Python tests, 59 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS.

In the [regression tests](acceptance.md#regression-attempts-t15-and-t36), two spellings of the same directory previously showed the diagnostic retry's log for the original failure too. Both the case and Unicode variants shared a directory on the tested Mac volume. Both log actions were withheld for the case pair in VS Code. The [reader tests](../tests/test_reader_regression.py) also refused both pairs when the directories appeared after opening. On the Ubuntu volume the directories were distinct and each attempt retained its own text. The host file system determines which outcome to expect.

### Preserving the reason for a stop (RUN-03 and T37)

On 2026-12-17 the working tree based on `83b8fa8` passed `./check.sh` (169 Python tests, 61 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS.

Before the fix, a manual stop during the timeout signal changed the saved reason to `requested`. The [T37 test](acceptance.md#reproducing-t12-and-t37) now verifies that the runner publishes `stopping` with `timeout` before TERM. The test tool ignored TERM and exited on KILL with code −9. A natural exit can still take precedence.

The [CLI check](../scripts/check-v1.py) with `--check-stop` passed on macOS with kirimasim 0.6.2 (`00e538d1f030`). In a disposable VS Code profile with scripted choices, the same simulator ran `hold` three times with a one-second limit. We let the first and last runs time out and stopped the middle one manually. Selecting Cancel again during each stop left the counts of `runs.cancel` at zero, one and zero. Each record reopened with the correct reason, exit −15, two verified logs and no result link.

### Unsaved inputs with different Unicode spellings (RUN-01 and T37)

On 2026-12-17 the working tree based on `320516b` passed `./check.sh` (169 Python tests, 61 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS.

Before the fix, selecting `strasse.sv` missed unsaved edits in `straße.sv` on the tested Mac volume. Five of the [six pairs](acceptance.md#reproducing-t12-and-t37) shared a file there. The dotless and dotted i filenames remained distinct. On Ubuntu all six pairs were distinct. [The extension](../src/services.ts) checks the regular files and resolved paths before treating two spellings as the same input.

With kirimasim 0.6.2 (`00e538d1f030`) in a disposable macOS profile, scripted choices inspected a copy of [design.sv](../test/fixtures/design.sv) through `strasse.sv` twice. **Run from Disk** kept the dirty editor and used the original hash. **Save and Review Again** produced a new preview, and the second inspection recorded the edited hash. Both returned four instances.

### Rechecking execution logs (UI-08 and T32)

On 2026-12-17 the working tree based on `b889add` passed `./check.sh` (170 Python tests, 62 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS.

The [reader tests](../tests/test_records.py) reproduced a change to an earlier block that the last read missed. The [desktop suite](../test/vscode/suite.ts) also showed cached text after a simulated timeout. Each log selection now waits for a fresh read. A failed file check hides pinned output even before a watcher event. The [acceptance procedure](acceptance.md#reproducing-t12-and-t37) covers both cases.

In a temporary macOS VS Code profile with scripted choices, kirimasim 0.6.2 (`00e538d1f030`) wrote 1,425,022 bytes to `stdout.log`. We pinned the log, selected it again and changed its first byte just before requesting offset 1,048,576. The reader returned `STALE_REFERENCE`. Reopening the record kept the result and `stderr.log` available. Restoring the original bytes and reopening recovered the full log without another simulation.

### Changes during an attempt log preview (T15 and T36)

On 2026-12-17 the working tree based on `162f6d1` passed `./check.sh` (171 Python tests, 62 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS.

Previously, a same-size edit or replacement during a read returned the old text. The [reader tests](../tests/test_reader_regression.py) now cover five changes during a single bounded read. The reader rechecks the path and file metadata before returning text. In the [desktop test](acceptance.md#regression-attempts-t15-and-t36), the reader reported a change before any file event. Only the affected attempt's earlier previews expired. The diagnostic rerun and both verdicts remained available. The publisher provides no log digest, so provenance remains unverified.

### Repeated coverage references (T14)

On 2026-12-17 the working tree based on `06bf4f0` passed `./check.sh` (173 Python tests, 62 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS.

A hard link previously doubled all rows. The [desktop test](acceptance.md#bin-and-code-coverage-t14) keeps independent copies separate on both hosts. In a disposable macOS profile, we ran [coverage.sv](../test/fixtures/coverage.sv) with kirimasim 0.6.2 (`00e538d1f030`) and edited a copy of the result. A hard link and a second Unicode spelling added no rows. With only those names and the original, changing the first digest hid all counts. Restoring it and reopening recovered four bins and 13 code rows without another simulation.

### Independent coverage definitions (T14)

On 2026-12-17 the working tree based on `c1d61a9` passed `./check.sh` (174 Python tests, 63 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS.

An unknown functional definition used to hide all code rows. The [reader](../service/kirimasim_reader/simulation.py) now checks each section separately. On macOS we changed the definitions in a temporary copy of kirimasim 0.6.2 (`00e538d1f030`) output as in [T14](acceptance.md#bin-and-code-coverage-t14). A stale digest withheld all counts. With matching digests the four combinations gave 13 code rows only, four functional rows only, neither, then both. The unsupported names were synthetic.

### File changes during source and log previews (T13, T18 and T32)

On 2026-12-17 the working tree based on `2d955d6` passed `./check.sh` (176 Python tests, 63 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS.

The [reader tests](../tests/test_records.py) replaced a source or execution log while its descriptor was open. The old descriptor could still supply the original bytes and pass the digest check. The reader now verifies the path again before returning a block. In a temporary macOS profile with kirimasim 0.6.2 (`00e538d1f030`), the [source limit test](acceptance.md#source-coordinates-t14-t18-and-t31) removed the diagnostic and kept byte column 17 in Runs. Restoring the input and reopening returned the diagnostic at UTF-16 offset 10 with a single simulation overall.

### Failed reloads before a file notification (T32 and UI-08)

On 2026-12-17 the working tree based on `0b4dd28` passed `./check.sh` (176 Python tests, 63 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS.

Previously a directly opened execution record stayed open after a failed integrity check until the watcher fired. In the [reload test](acceptance.md#reproducing-t12-and-t37) on macOS, we appended a newline to a temporary `request.json` from kirimasim 0.6.2 (`00e538d1f030`). The reader returned `INTEGRITY_ERROR` on `requestSha256` while the entry was still open. The extension hid the pinned log and disabled all three output actions. Restoring the original request and reopening recovered both logs and the result with no new process.

### Keeping a regression plan and its attempts together (T15 and T36)

On 2026-12-17 the working tree based on `61a70b1` passed `./check.sh` (180 Python tests, 63 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS.

A link in place of `results.jsonl` previously displayed seed 1234 from another run alongside the log for seed 23. [T15 and T36](acceptance.md#regression-attempts-t15-and-t36) now cover links in place of either file. In a disposable macOS profile we used the JUnit test outputs from kirimasim-regress (`d0baa336ffc5`, one and four parallel jobs). All six selections of the altered copies gave `REFUSED`. After each restore we waited for the file event and reopened. The seed 1 pass, seed 2 failure and diagnostic pass each showed their own log. Both original outputs retained their hashes.

On the same day, the working tree based on `c8b1375` passed the same checks with 184 Python tests. In a temporary macOS profile we used a test wrapper to swap copies of the two JUnit outputs between the plan and row reads. VS Code quarantined the selection with `STALE_REFERENCE` and showed no attempts. Reopening recovered all three attempts and their logs. Editing either input during a log read returned `changed` without log text and invalidated both pinned previews. A malformed last line still allowed a partial reload. The original outputs retained their hashes.

### Filtering coverage by an escaped instance (T14 and T24)

On 2026-12-17 the working tree based on `f44e936` passed `./check.sh` (185 Python tests, 63 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The check also passed with Python 3.14.7 on macOS.

The [CLI check](../scripts/check-v1.py) passed with kirimasim 0.6.2 (`00e538d1f030`). A path copied from inspect previously matched no rows when it ended with the space terminating an escaped name. In disposable macOS profiles we checked the accessible labels in English and Japanese using the high contrast theme. Each of two sibling paths selected one cover statement and six code rows out of 19 in both the simulation result and the standalone file. The [desktop test](acceptance.md#bin-and-code-coverage-t14) also checks the separate group and run counts across pages.

The working tree based on `95ca8ba` also passed both desktop suites and `./check.sh`. For T33 we set the page size to three in a temporary Japanese profile. After switching between those paths and reopening the file, stale **Load more** actions left four of seven matches visible. Two simultaneous invocations of the current action loaded the remaining three rows once. The automated desktop test also counts requests.

### Output conflicts after directory creation (T12)

On 2026-12-17 the working tree based on `3a6d512` passed `./check.sh` (191 Python tests, 64 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS.

The [T12 tests](acceptance.md#reproducing-t12-and-t37) cover files that appear after reservation and changes to the directory or request. Previously the test simulator could overwrite an intervening result. With kirimasim 0.6.2 (`00e538d1f030`) configured on macOS, inserting a coverage file prevented launch. A fresh run exited with code 0 and two verified logs, leaving the first file intact. The [CLI check](../scripts/check-v1.py) with `--check-stop` also passed.

In a temporary Japanese VS Code profile a test wrapper occupied `stderr.log` or `completion.json` before launch. Both files kept their original contents. The saved log conflict showed a warning and no output actions. Only the subsequent successful run opened a result. These checks do not lock the output directory against changes while the tool runs.

### Viewing a large design instance (T13 and T40)

On 2026-12-17 the working tree based on `038b8d7` passed `./check.sh` (195 Python tests, 66 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed on macOS with Python 3.14.7. The [desktop test](acceptance.md#saved-hierarchy-t13-and-t40) replaces a design between blocks. It confirms that a partial port list never appears.

The [CLI check](../scripts/check-v1.py) with `--check-stop` passed on macOS with kirimasim 0.6.2 (`00e538d1f030`). In a temporary Japanese VS Code profile with a 1 MiB file limit, the 4,096-port inspection produced a 1,029,219-byte design. Its normalized detail exceeded the 1 MiB frame limit. Both the live and reopened results showed every port after three blocks, and **Go to Source** opened line 1. With a synthetic 16 MiB parameter, the 33 block requests read the full file twice. The ordinary request before block transfer has its own input check.

### Regression conflicts involving a rejected line (T15 and T36)

On 2026-12-17 the working tree based on `8ef42a6` passed `./check.sh` (201 Python tests, 67 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed on macOS with Python 3.14.7. Previously a malformed failure with the same identity as a pass left the pass in the counts. [T15 and T36](acceptance.md#regression-attempts-t15-and-t36) now cover the two line orders, the 50-warning limit and recovery after reopening corrected data.

On each host we ran the kirimasim-regress JUnit test (`d0baa336ffc5`, openpyxl 3.1.5) with one and four workers. In temporary copies we added a conflicting record for seed 1 with `first_error=null` and an invalid row sharing the first log directory of seed 2. VS Code in Japanese on macOS and English on Ubuntu identified the duplicate lines and both invalid fields. Seed 2 kept the failure and the diagnostic pass. Only the rerun offered a log. We verified that the original outputs kept their hashes.

### Unsaved edits through hard links (T37 and T38)

On 2026-12-17 the working tree based on `d7055fb` passed `./check.sh` (201 Python tests, 68 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed on macOS with Python 3.14.7. [T37](acceptance.md#reproducing-t12-and-t37) previously missed an edited hard link even when the selected file became linked during confirmation. [T38](acceptance.md#reproducing-t38) now includes a measurement under a nested `runs/` workspace folder with its edited link in the parent project. The desktop suite also verifies that editing another name for a source or an attempt log expires the affected preview.

In a temporary Japanese VS Code profile on macOS, both names of a copy of [design.sv](../test/fixtures/design.sv) had unsaved edits. **Run from Disk** with kirimasim 0.6.2 (`00e538d1f030`) left both editors dirty, recorded the original input hash and opened four instances. After reverting both edits we could open the checked definition again. The [CLI check](../scripts/check-v1.py) with `--check-stop` passed too. The link check uses file system metadata at review time and does not lock either name.

### Identifying measurements from multiple coverage files (T14 and T24)

On 2026-12-17 the working tree based on `c49cf5c` passed `./check.sh` (201 Python tests, 69 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed on macOS with Python 3.14.7. Before the fix, identical points in separate files had the same visible and accessible labels. The [desktop test](acceptance.md#bin-and-code-coverage-t14) now checks the original reference index, the recorded path and the workspace-relative origin after filtering.

On macOS, a Japanese VS Code profile showed 8 bins and 26 code points from two copies of the output of [coverage.sv](../test/fixtures/coverage.sv) with kirimasim 0.6.2 (`00e538d1f030`). We used a temporary result with a missing file between the two references. The [CLI check](../scripts/check-v1.py) with `--check-stop` passed. In a separate test with synthetic cover statements, Ubuntu's high contrast comparison picker narrowed six choices to two when we typed `example/b/coverage.json`. Selecting `tb.dut.cp_10` retained `files.coverage[2]` in the comparison on both hosts.

### Verifying the captured inspection (T13, T32 and T40)

On 2026-12-17 the working tree based on `bf79002` passed `./check.sh` (204 Python tests, 70 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed on macOS with Python 3.14.7. The [desktop suite](acceptance.md#inspecting-a-definition-ui-04-t09-and-t32) changes a complete design before the tool exits. The runner tests include a valid JSON document missing only its final newline at the capture limit.

On macOS we ran kirimasim 0.6.2 (`00e538d1f030`) on a temporary copy of [design.sv](../test/fixtures/design.sv) and removed one of four instances from the JSON between capture and collection. The original runner accepted the edited hierarchy and verified the inputs. With the fix, a Japanese VS Code profile showed exit code 0, a warning and a verified log. Direct opening showed three instances without navigation. A fresh inspection restored four instances and opened the definition of `demo` on line 16. The edited copy remained unchanged. The [CLI check](../scripts/check-v1.py) with `--check-stop` passed.

### Applying a changed file limit (T13, T32 and T37)

On 2026-12-17 the working tree based on `d161938` passed `./check.sh` (204 Python tests, 70 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed on macOS with Python 3.14.7. The [desktop suite](../test/vscode/suite.ts) lowers the limit while viewing a design, raises it while a simulation runs and reopens only the selected result. The simulation finishes normally. The inspection log check now waits for the matching editor and reopens the record if a late file event invalidates the first action.

In a temporary Japanese profile we used kirimasim 0.6.2 (`00e538d1f030`) on a generated design with 4,300 ports. At 1 MiB the capture was truncated. After raising the limit to 2 MiB, a new inspection wrote 1,080,627 bytes. Previously the existing reader returned `LIMIT_EXCEEDED` even on explicit reopen. The new reader opened the complete design automatically. The original record stayed disconnected until an explicit reopen.

### Logs when the process group may still be running (T37 and UI-08)

On 2026-12-17 the working tree based on `9690de1` passed `./check.sh` (205 Python tests, 71 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed on macOS with Python 3.14.7. The [desktop suite](acceptance.md#reproducing-t12-and-t37) checks which log remains available after a change. After an Ubuntu run read the previous editor in the formal depth test, we made the test wait for the run, viewing ID and log item in the editor URI.

In a temporary macOS profile, a wrapper around kirimasim 0.6.2 (`00e538d1f030`) exited with code 0 while a child held both pipes open past a shortened wait. A same-size edit to the 185-byte log previously went undetected on reopen. The Japanese UI showed **End unconfirmed**, the last observation time and a warning in the verified preview. On startup a file notification could be missed. Selecting the log again immediately revoked the old text. Reopening reported `LOG_CHANGED`, and restoring the bytes recovered the log without a result link. The [CLI check](../scripts/check-v1.py) with `--check-stop` passed.

### Log ownership at launch (T12, T37 and UI-08)

On 2026-12-17 the working tree based on `19856e3` passed `./check.sh` (209 Python tests, 72 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed on macOS with Python 3.14.7. The [tests](acceptance.md#reproducing-t12-and-t37) cover a launch failure, a collision after launch and an interrupted write. Previously a later file and an intervening file both opened as unverified logs.

In a temporary Japanese macOS profile, a missing interpreter produced **Failed to start**. With kirimasim 0.6.2 (`00e538d1f030`), occupying `stderr.log` just before capture produced **End unconfirmed** and `LOG_CAPTURE_FAILED`. Neither record offered or watched unrelated files. In a separate inspection we limited a write to seven bytes. The reader verified those bytes and withheld a replacement of the same length. The [CLI check](../scripts/check-v1.py) with `--check-stop` passed. With the group check forced to fail after disconnect, both manual and timed stops kept the original reason, exit code −15 and both verified logs. See the [protocol](interfaces.md#4-proposed-internal-protocol-between-the-extension-and-the-python-service) for older records without hashes.

### Run inputs changing during a log or source preview (T13, T18, T32 and T37)

On 2026-12-17 the working tree based on `ded0555` passed `./check.sh` (212 Python tests, 72 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed on macOS with Python 3.14.7. The [record tests](acceptance.md#reproducing-t12-and-t37) previously returned preview bytes even when the completion arrived or a related input was replaced during the read.

In a disposable Japanese profile on macOS we opened a saved inspection from kirimasim 0.6.2. A test wrapper replaced `completion.json` with an identical copy during the 185-byte log read. The service identified the changed path and withheld the block. The pinned preview expired. Reopening restored access without another inspection.

### Changes while opening a result (T12, T13, T14, T32 and T37)

On 2026-12-17 the working tree based on `2ec4c59` passed `./check.sh` (217 Python tests, 72 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed on macOS with Python 3.14.7. The [opening tests](acceptance.md#reproducing-t12-and-t37) cover replacements before the reader assigns a viewing ID.

The macOS CLI check with kirimasim 0.6.2 passed, including both stop cases. In a disposable Japanese profile we replaced `completion.json` with an identical copy while reading a linked `design.json`. The saved entry remained, the link expired and no result appeared. Reopening the record and following the link again showed four instances, recorded exit 0 and no observed exit code.

### Evidence in item details (T02, T15 and T32)

On 2026-12-17 the working tree based on `cb926a9` passed `./check.sh` (219 Python tests, 72 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed on macOS with Python 3.14.7. An unsaved edit to the [regression rows](acceptance.md#regression-attempts-t15-and-t36) hid the attempt directory until revert. The known issue remained visible.

In a disposable macOS profile, replacing the report during the detail check kept `cp_10` at COVERED and hid the trace until reopen. The [four formal cases](acceptance.md#checking-v1-formal-runs) passed with both checkers using the macOS binaries recorded above for `23b02eb`. The kirimasim 0.6.2 CLI check passed, including the 4,096-port instance and both stop cases.

### Input changes before launch (T12, T37 and T38)

On 2026-12-17 the working tree based on `2ceee55` passed `./check.sh` (223 Python tests, 73 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS. The [launch tests](acceptance.md#reproducing-t12-and-t37) previously reached process creation in all eight cases. The runner now checks the versions of the inputs and tools again after writing the request.

In a disposable Japanese profile on macOS, a test wrapper appended a newline to the selected RTL during request creation. The failed inspection kept only its request and completion. **Runs** explained the input change. A fresh confirmation launched the tool once and returned four instances. The CLI checks passed with kirimasim 0.6.2 (`00e538d1f030`), kirimasim-unr (`ac8f5778`) and the two macOS checkers used for `23b02eb`.

### Saving a regression through a hard link (T15 and T32)

On 2026-12-17 the working tree based on `cb7e3e2` passed `./check.sh` (223 Python tests, 73 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). Before the fix, the [save test](acceptance.md#regression-attempts-t15-and-t36) timed out on Ubuntu with the run still open. Both hosts now invalidate the run on the save event even when the clean-buffer event arrives first. Saving an independent copy left the run open. Explicitly reopening the changed file restored all five attempts. On macOS the Japanese **Runs** label showed **回帰テスト · 完了 · 変更あり** after saving. Reopening cleared **変更あり**.

### Checking the selected sources at completion (T13 and T18)

On 2026-12-17 the working tree based on `1e3cd16` passed `./check.sh` (224 Python tests, 73 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS. Previously both [replacement cases](../tests/test_execution.py) incorrectly set `sourcesVerified=true`.

On macOS with kirimasim 0.6.2 (`00e538d1f030`), we replaced the first input with identical bytes while hashing a second source at completion. Reopening retained the four instances and exit 0 for inspection, and the first error and exit 2 for simulation. Neither result offered source navigation. Both stable runs did. The CLI check also passed with both stop cases.

### Missing functional coverage rows (T14 and T38)

On 2026-12-17 the working tree based on `e0022c4` passed `./check.sh` (228 Python tests, 73 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS. The [CLI check](../scripts/check-v1.py) with kirimasim 0.6.2 (`00e538d1f030`) passed with both stop cases, as did the U0 check with kirimasim-unr (`ac8f5778`).

Dropping zero-hit rows from a temporary copy previously reduced the number of bins below threshold from 13 to 0. The [coverage checks](acceptance.md#bin-and-code-coverage-t14) now reject that copy. In a Japanese VS Code profile on macOS, the simulation with one broken file retained 4 functional rows and 13 code rows. Restoring the file and explicitly reopening cleared the warning and showed 8 and 26 rows.

### Incomplete branch coverage (T14)

On 2026-12-17 the working tree based on `bee4ae8` passed `./check.sh` (230 Python tests, 73 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS. The [CLI check](../scripts/check-v1.py) passed with kirimasim 0.6.2 (`00e538d1f030`) and both stop cases.

The reader previously accepted copies with every false arm or every default removed. In a Japanese macOS profile the [macro test](acceptance.md#bin-and-code-coverage-t14) showed 3 executed arms, 4 with zero hits and 1 unmeasured loop. Removing the implicit default and updating the recorded SHA-256 left exit 0 visible with a warning and no counts from that file. The intact run kept all eight rows. In a separate reader check, we listed the false arms at 25,000 positions before all their true arms. The reader counted 50,000 rows and rejected a copy missing the last false arm.

### Shared regression log files (T15 and T36)

On 2026-12-17 the working tree based on `468e129` passed `./check.sh` (233 Python tests, 73 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS. Before the fix, distinct directories could show the diagnostic rerun’s log under the failed attempt’s line number.

In a Japanese VS Code profile on macOS we used temporary copies of the JUnit outputs from kirimasim-regress (`d0baa336ffc5`, openpyxl 3.1.5). For seed 2 we linked the first log to the rerun’s log in `out-1` and to `results.jsonl` in `out-4`. Both [preview checks](acceptance.md#regression-attempts-t15-and-t36) identified the conflict. The seed 1 log stayed available. Restoring the original logs recovered both previews without reopening. All 28 original output files retained their hashes.

### Matching replay selections to attempts (T15 and T36)

On 2026-12-17 the working tree based on `9e553c7` passed `./check.sh` (235 Python tests, 74 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS. On Ubuntu the [log test](acceptance.md#regression-attempts-t15-and-t36) had sometimes read the previous tab during a file event. The test now sets up both links before VS Code starts and checks the selected attempt ID in the fresh preview.

With kirimasim-regress `d0baa336ffc5` and openpyxl 3.1.5, run `test_saved_random_seeds_and_an_unseeded_error_replay_as_exact_pairs` in a temporary copy. In a Japanese macOS profile we opened its replay of two generated seeds and one unseeded test. Changing one seed in a copy previously left all three passes in the summary. It now shows 2 of 3 selections and the excluded line. Removing a row instead showed 2 of 3 without a rejected line. Restoring the original rows and reopening cleared both warnings.

On an extra Ubuntu run, the T12 and T21 check failed once when opening `stderr.log` under a nested workspace folder. Both subsequent trusted runs passed and showed the correct preview. The cause is unconfirmed.

### Late file notifications in a nested workspace (T12 and T21)

On 2026-12-17 the working tree based on `a9ef0c5` passed `./check.sh` (235 Python tests, 74 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts).

On Ubuntu, 12 isolated runs of the original check passed. Writing back identical request bytes between listing and invoking the log action reproduced the failure above. The record was marked changed and the editor had no matching log. We cannot tell which notification arrived in the original failure. The [nested workspace test](acceptance.md#multiple-workspace-folders-and-remote-ssh-t12-t21-t35-and-t37) now checks that the old action stays invalid after reopening and waits for the correct new preview. It passed 20 consecutive iterations on Ubuntu. The extension still requires an explicit reload.

### Contradictory runner replies (T12 and T37)

On 2026-12-17 the working tree based on `c6fc7de` passed `./check.sh` (235 Python tests, 76 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS. The [CLI check](../scripts/check-v1.py) passed with kirimasim 0.6.2 (`00e538d1f030`) and both stop cases.

The client had accepted a finish without an exit code and a transition from stopping back to running. In a Japanese VS Code profile on macOS, we inspected [design.sv](../test/fixtures/design.sv) four times. In three runs we changed just the final [reply](acceptance.md#reproducing-t12-and-t37) by removing the exit code, substituting a different path or supplying an unknown state. Each showed an unconfirmed end and left the result unopened. The original reply opened one result automatically. All four saved records reopened with recorded exit 0 and four instances. There were four starts and no stop requests.

### Concatenated ports and parameter overrides (T13 and T40)

On 2026-12-17 the working tree based on `8c33766` passed `./check.sh` (236 Python tests, 76 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS. The [CLI check](../scripts/check-v1.py) now exercises [ports.sv](../test/fixtures/ports.sv). It passed with kirimasim 0.6.2 (`00e538d1f030`) and both stop cases.

In a Japanese macOS profile we [reopened the inspection](acceptance.md#saved-hierarchy-t13-and-t40) with recorded exit 0. We saw two parts for each concatenation, both slices, the interface array binding and all three override sources. The reader previously accepted the eight-bit port with only three bits of parts left. It now quarantined the copy at `instances[4].ports[0].parts` and kept the original open and unchanged.

### Hard links in saved logs (T12, T32, T37 and T38)

On 2026-12-17 the working tree based on `9e411a3` passed `./check.sh` (243 Python tests, 76 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS. The [CLI check](../scripts/check-v1.py) passed both stop cases and [both formal checkers](../scripts/check-formal.py) agreed on four verdicts.

Without a completion record, the reader used to display a hard link to `request.json` as a log, including the command arguments. In Japanese VS Code on macOS we [tested a copy](acceptance.md#reproducing-t12-and-t37) of an inspection from kirimasim 0.6.2 (`00e538d1f030`). Runs named both files and hid the log. Restoring the separate log and completion recovered verified standard error, recorded exit 0 and four instances. With [kirimasim-unr](acceptance.md#reproducing-t38) at `ac8f5778` we repeated the conflict for the manifest and each of the three outputs. Standard output stayed available. After restoration both logs verified, all files matched the originals and the scan still showed one HIT and one MISS.

### Decimal values of integral parameters (T13 and T40)

On 2026-12-17 the working tree based on `a6e7bcb` passed `./check.sh` (246 Python tests, 77 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS. The [CLI check](../scripts/check-v1.py) passed with kirimasim 0.6.2 (`00e538d1f030`) including both stop cases and a 1,099,901-byte design detail.

In Japanese VS Code on macOS, [ports_demo](acceptance.md#saved-hierarchy-t13-and-t40) showed both `-3` and `13` for `1101`. Decreasing the unsigned maximum by one in a copy while keeping all 64 bits set caused `INTEGRITY_ERROR` at `instances[0].parameters[3].value.dec`. The original design stayed open and unchanged. A 4,301-digit value kept both strings and showed a warning. A separate check of all bit patterns at widths 1–8 and decimal values from −2ⁿ to 2ⁿ inclusive passed all 175,270 cases.

### Partial measurements in comparisons (T07, T14 and UI-09)

On 2026-12-17 the working tree based on `326adda` passed `./check.sh` (246 Python tests, 78 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS. The [CLI check](../scripts/check-v1.py) passed with kirimasim 0.6.2 (`00e538d1f030`) including both stop cases.

In Japanese VS Code on macOS we compared the [two runs of cutoff.sv](acceptance.md#bin-and-code-coverage-t14). Both had exit code 0 and appeared as `result.json` without any indication of the cut-off beside their counts. The view now distinguishes the relative paths and viewing IDs. Only the 4 ns run showed `time_limit` beside the cover statement, bins and line counts, in accessible text and in the comparison. The 8 ns run and the standalone file showed no such marker. The cover statement had zero successes in two attempts at 4 ns and one in four at 8 ns.

### Lines and branches in code-2 files (T14)

On 2026-12-17 the working tree based on `f01a191` passed `./check.sh` (248 Python tests, 79 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS. The [CLI check](../scripts/check-v1.py) passed with kirimasim 0.6.2 (`00e538d1f030`) and `--check-stop --check-toggle`.

Adding `toggle` to the [coverage.sv run](acceptance.md#bin-and-code-coverage-t14) switched the file to `code-2` and used to hide 13 line and branch rows. We compared the raw line and branch records with the `code-1` output and opened all four `code-2` selections in Japanese VS Code on macOS. The mixed file showed 11 line points and two branch arms. Selecting either kind alongside `toggle` kept just that kind. With `toggle` alone, only the four functional rows remained. **Runs** explains the omission. V1 simulation presets and U0 scan inputs are unchanged.

### Diagnostic reruns and interrupted regressions (T15 and T36)

On 2026-12-17 the working tree based on `b612a6d` passed `./check.sh` (250 Python tests, 80 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS.

With kirimasim-regress `d0baa336ffc5` and openpyxl 3.1.5, we ran the JUnit test with one and four workers and the interrupt test in a temporary copy. In Japanese VS Code on macOS the original seed 2 failure and diagnostic pass stayed separate. Removing the failure from a copy previously left **Finished** and two passes. After [removal or duplication](acceptance.md#regression-attempts-t15-and-t36), the summary, row, accessible label, details and log preview identified the missing original. Both SIGINT and SIGTERM outputs showed **Unfinished** and **Interrupted**. Cleanup failures and contradictory flags used edited copies. A separate check of 768 row combinations covered duplicates, malformed rows, null and zero seeds, row order and the largest unsigned 64-bit attempt number.

### Paging a design hierarchy (T13 and T24)

On 2026-12-17 the working tree based on `a5b1101` passed `./check.sh` (250 Python tests, 80 TypeScript tests and translations) and both VS Code modes on the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS. The [CLI check](../scripts/check-v1.py) passed with kirimasim 0.6.2 (`00e538d1f030`) and `--check-stop --check-toggle`.

In Japanese VS Code on macOS the [205-instance design](acceptance.md#saved-hierarchy-t13-and-t40) used to say one instance was shown even after loading both branches. The view now identifies that count as one root. Loading the final direct child on the left kept the right branch at 100 / 101. With only leaves in a copy of the export, the root count advanced from 100 to 200 to 202.

Two Ubuntu desktop checks each failed once when a file became stale during the test. The [test setup](../test/vscode/run.ts) now prepares the T18/T31 pair before starting VS Code. T12/T37 replaces the hard link with a separate log in one rename. Each check then passed 20 isolated iterations. No file watcher behavior changed.

### Unsaved edits in a nested workspace (T21, T37 and T38)

On 2026-12-17 the working tree based on `ac0a9e4` passed `./check.sh` (250 Python tests, 80 TypeScript tests and translations) and 63 VS Code checks across both modes on each of the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS. The [CLI check](../scripts/check-v1.py) passed with `--check-stop --check-toggle`.

In a temporary Japanese VS Code profile on macOS, we edited a hard link in a nested workspace while reviewing the parent’s [inspection](acceptance.md#reproducing-t12-and-t37). **Save and Review Again** used to save the selected source despite the new edit. The fresh preview now lists both names and leaves both edits unsaved. **Run from Disk** with kirimasim 0.6.2 (`00e538d1f030`) recorded the original digest and opened four instances. An independent copy in the nested folder and a hard link outside the project did not affect confirmation. The [scan test](acceptance.md#reproducing-t38) also caught a missed edit to the DUT through a link under `runs/`.

### Simulation issues at exit zero (T07, T26 and RUN-03)

On 2026-12-17 the working tree based on `07df684` passed `./check.sh` (250 Python tests, 81 TypeScript tests and translations) and 64 VS Code checks across both modes on each of the [two desktop hosts](#v1-desktop-checks-on-two-hosts). The checks also passed with Python 3.14.7 on macOS. The [CLI check](../scripts/check-v1.py) passed with kirimasim 0.6.2 (`00e538d1f030`) and `--check-timing --check-stop --check-toggle`.

The simulation row previously showed only `finish` and the time for a warning without `first_error`. In Japanese VS Code on macOS we ran [timing.sv](../test/fixtures/timing.sv) and five temporary designs with information, a warning, an error, a failed assertion or both a warning and a failed assertion. All six returned 0. In **Runs** and **Coverage / UNR**, the labels, tooltips and accessible names agreed on each automatic open and after reopening through the record. The timing case finished at 12 ns with two violations and no `$warning` or `$error`. The [unknown assertion count](acceptance.md#bin-and-code-coverage-t14) used an edited copy.

### Per-folder limits, item menus and log masking (ENV-02, ENV-09, T21, T34 and T35)

On 2026-12-18 the working tree based on `aaa409e` passed `./check.sh` (250 Python tests, 89 TypeScript tests and translations for 419 messages and 42 package keys) on Ubuntu 24.04.5 x86_64 with Python 3.13.18 and Node.js 22.23.5. A review of the whole repository found these faults.

| Before | Now |
|---|---|
| `maxFileMegabytes`, `requestTimeoutSeconds` and `runTimeoutSeconds` had the default scope `window`. VS Code ignored a value set for one folder of a multi-root workspace | The scope is `resource`. Changing the file limit of one root leaves the other reader connected |
| A higher `requestTimeoutSeconds` had no effect on an open reader, even after `TIMEOUT` | The client reads the setting for each request |
| **Show Details** and **Go to Source** appeared on items of other extensions with a `contextValue` starting with `item` | Each menu condition names the Kirimasim views |
| Log previews showed the values of fields such as `AWS_SECRET_ACCESS_KEY` and `accessToken`, and passwords in URLs | These values are masked. Signals such as `token_valid = 1` stay readable |
| The Japanese heading of the trace table did not line up with its rows | The heading is the field name `sample` in every language. The Japanese screenshots still show the old heading |
| A fraction or a string in a numeric setting could stop the reader at startup | The extension keeps the value inside the declared range |
| Read from the code, native Windows would have quarantined every result as unreadable | The extension refuses to start the reader and points to WSL2. This message has not been tried on Windows |

[The manifest test](../test/manifest.test.ts) checks scopes, commands and menu conditions. The new tests for the first five rows failed on the previous code.

Desktop VS Code was not available on this host. The unchanged [runner](../test/vscode/run.ts) started code-server 4.117.0 (VS Code 1.117.0) with headless Chrome through `VSCODE_BINARY`. Ten of twelve trusted runs passed all 64 checks, and the Restricted Mode check passed. Each of the other two runs stopped at one step, T40 or T12 and T37, when the creation event of a file written just before opening arrived late. The same suite without the new step had also failed intermittently on the previous code, at the diagnostic rerun step of T15 and T36. That step now reopens the regression after a late event. No simulator or checker was run in this review.

### Runs button and desktop retest

On 2026-12-20, the Runs title gained a play button for the existing simulation command in trusted workspaces. The desktop runner now prepares the parameter and interrupted-run files before VS Code starts watching the folders. T40 and T12/T37 still check conflicting values, partial logs and hard links.

Starting from `19292db`, `./check.sh` passed on macOS arm64 and Ubuntu 24.04 arm64 (250 Python tests, 90 TypeScript tests, 419 translated messages and 42 package keys). All 64 trusted and one Restricted Mode check passed in desktop VS Code 1.151.0 on macOS and twice in 1.90.0 on Ubuntu under Xvfb. T21 on Windows 11 with WSL2 remains open.

### Delayed notifications during T38 and T12

Repeated desktop checks on 2026-12-20 exposed two more races after a new run. A late creation event can invalidate a scan while the test checks its execution record, or expire the result action while the reader opens it. In those cases the test explicitly reopens the affected entry once, checks the original manifest hash or artifact and follows a fresh action. The extension still invalidates the original action. The real V1 check with kirimasim 0.6.2 (`18f613a5e677`) passed with `--check-stop --check-toggle --check-timing`.

### Local Surfer preview and one-way WCP

On 2026-12-20 the extension gained [local waveform opening](../README.md#opening-a-waveform-in-surfer-v2) from Runs, Formal, Explorer and the Command Palette. The default reader only resolves evidence. A separate helper checks the preview, launches a new window and removes the snapshot on exit. The [WCP exchange](interfaces.md#5-mapping-sources-signals-and-time) is optional. This is a preview pending the P13 client.

- `./check.sh` passed on macOS arm64 and Ubuntu 24.04 arm64 (262 Python tests, 91 TypeScript tests, 442 translated messages and 44 package keys). Desktop VS Code 1.151.0 on macOS and 1.90.0 on Ubuntu under Xvfb passed 65 trusted checks and one Restricted Mode check. The suite used a stand-in for Surfer, including an exact tick of 9007199254740993.
- On macOS, kirimasim 0.6.2 (`18f613a5e677`) generated VCD and FST files from [timing.sv](../test/fixtures/timing.sv). For both files the Python service obtained two item IDs and a cursor acknowledgement at tick 5000 from Surfer 0.7.0. It also confirmed a single signal without a cursor and detected an incomplete selection with a missing signal. The temporary files disappeared after exit. The final screen position was not visually verified. GHW was tested only with a stand-in file.
- Two synthetic simulations that reused one VCD path retained different transitions at ticks 2 and 5 in succession. Both result files named the same path. The preview shows the current hash and warns that the association is unverified. [kirimasim #314](https://github.com/kurochan001/kirimasim/issues/314) proposes recording waveform identity at generation time.

### Surfer and schematic screenshots

On 2026-12-20, kirimasim 0.6.2 (`18f613a5e677`) generated two VCDs on macOS. On Ubuntu 24.04 under Xvfb the Python viewer helper from `8195c21` opened each file in Surfer 0.7.0 and selected the signals and cursor. After adjusting the visible time range, we checked the [first rising edge at 5000 ps](../README.md#opening-a-waveform-in-surfer-v2) and [`hi=1`, `lo=0` at 20 ns](../README.md#fsm-waveforms-and-schematic) on screen.

The two source hashes for the new `+drive` run match the [bundled manifest](example/scan-drive/manifest.json). The VS Code 1.90.0 screenshot pairs the original RTL with an external SVG from Yosys and netlistsvg. Only the synthesis copy omitted the covers and exposed the two state bits.

### Check simulation sources before U0 scans (T38)

On 2026-12-20 at `1a072af`, adding a newline to the DUT after simulation still allowed a scan preview. The runner now checks the selected sources at successful simulation completion. Preflight checks both records, the original inputs and the saved result before using the measurements. Standalone results and older records without a completion check show a warning.

On macOS arm64, `./check.sh` passed 265 Python and 91 TypeScript tests. VS Code 1.151.0 passed 66 trusted checks and one in Restricted Mode. The real CLI checks with kirimasim 0.6.2 (`18f613a5e677`) and kirimasim-unr `ac8f5778` rejected changes to either RTL file and to coverage. The restored inputs gave one HIT, one MISS and two NOT_RUN verdicts. The V1 stop, toggle and timing checks passed. T21 on WSL2 remains open.

### FST output and waveform checks before Surfer opens (T17, T39)

On 2026-12-20 we added FST as the third measurement preset. The first two choices remain compatible with the existing U0 and VCD instructions. New runs record the SHA-256 of the waveform the extension read at completion. This check cannot establish which bytes the simulator wrote before the extension read them ([#314](https://github.com/kurochan001/kirimasim/issues/314)).

On macOS arm64, `./check.sh` passed 268 Python and 92 TypeScript tests. VS Code 1.151.0 passed 67 trusted checks and one in Restricted Mode. With test executables, replacing either waveform blocked the launch before confirmation and restoring it allowed the viewer to open.

The [desktop check](../scripts/check-waveforms.py) used kirimasim 0.6.2 (`18f613a5e677`) and Surfer 0.7.0. VCD and FST hashes matched immediately after execution, through the saved record and on opening the result directly. WCP acknowledged `top.clk`, `top.data` and tick 5000 in separate viewers. A missing signal produced an incomplete selection. The first process stayed alive and the temporary copies were removed on exit.

On Ubuntu 24.04 under Xvfb we opened fresh VCD and FST files generated on macOS from [timing.sv](../test/fixtures/timing.sv) through the Python viewer in Surfer 0.7.0. The VCD window showed only `top.data` at 10000 ps. We opened the FST in a second window and used **Shift+F** to fit the time range. The cursor crossed the first rising clock edge at 5000 ps with `clk=1` and `data=1`. Comparing the first window before and after the second launch gave zero changed pixels at 1190 × 720.

### New UVM Project (U0, U2, U3)

On 2026-12-20 the working tree based on `5e87b68` passed [the project checks](acceptance.md#uvm-project-integration) on macOS 27.2.1 arm64. The template was [c2036e273670b5ef156a6b8e0b79f19397642d74](https://github.com/kurochan001/kirimasim-uvm-template/tree/c2036e273670b5ef156a6b8e0b79f19397642d74). The SHA-256 of its create/1 schema was `332d4487b72206a389327411705b329e0a0e896692eb743d47f41e03aeb252d0`. Its eight examples passed both the pinned schema validator and the runtime reader.

- Python 3.12.14 and 3.14.7 each passed 284 tests. Node.js 26.13.1 passed 93 tests. Japanese translations covered 508 messages and 51 package keys.
- Desktop VS Code 1.151.0 passed 68 trusted checks, one generated-project window check and one Restricted Mode check. The automated dialogs used both a stand-in and the actual template. The test captured the window request and launched a separate desktop on that folder. The guide opened at Step 4. The suite also checked a replaced document, simultaneous requests for one output and a workspace setting that VS Code refused to write.
- With network access denied to the CLI test, the real preview reported 260 files and 47 directories. Applying the plan produced a valid Word package and project marker. Git 2.55.0 initialized an empty repository on request. A collision left a sentinel intact. Missing Git gave `TOOL_MISSING` and Python 3.9.6 exited before the helper could launch a tool.
- For B-05 a disposable fixture used the template's existing Git objects with read-only access. Switching its HEAD from `b8b57bccc9cb78861a8806e5b9dbcd1c1525b310` to `c2036e2` between the two service calls gave `TEMPLATE_CHANGED` and left the parent empty. A new preview and approval succeeded. Cancellation and late publication were exercised with the stand-in.
- Linux desktop, WSL2 and Remote SSH UVM trials remain open. The offline check covered the CLI, and opening Word in the system application was not tested.

### UVM project walkthrough

On 2026-12-20, we used the extension at `3ad7f33` and [template revision `78a6571addd3654e99273e132e74ce52552499f8`](https://github.com/kurochan001/kirimasim-uvm-template/tree/78a6571addd3654e99273e132e74ce52552499f8) on macOS arm64. The [guide](uvm.md) shows the Project buttons and options, the lower part of the creation dialog and the generated guide at Step 4. We captured both languages in VS Code 1.151.0 using disposable profiles and a temporary workspace. After capturing the defaults, we turned off **Open in New Window**. Both runs produced identical project files. The CLI preview reported 259 files in 47 subdirectories.

The CLI integration check passed. The desktop suite passed 70 checks including the real template, a separate window on the generated project and Restricted Mode. `./check.sh` passed 284 Python tests, 93 TypeScript tests and the translation checks.

For the [timing diagram](../README.md#reading-the-timing-violations), we ran [timing.sv](../test/fixtures/timing.sv) with all three simulation presets using kirimasim 0.6.2 (`18f613a5e677`). All three finished at 12 ns with exit code 0 and two timing violations. The VCD has a 1 ps tick, data changes at ticks 4000 and 10000, and rising clock edges at ticks 5000 and 11000.

### UVM projects in multiple roots (T21, T35)

On 2026-12-20 we started from `2263ad1`. In a workspace with two roots, creating `b/shared_dma` replaced the links for `a/shared_dma` even though both projects existed. The [desktop regression test](../test/vscode/projects.ts) reproduced this with a stand-in CLI. With the fix, both sets of five links appeared and each README opened at the expected path. Replacing the second project and removing its root left the first usable. Adding the last generated folder itself restored its links without another preview or creation.

| Desktop on arm64 | VS Code | Python | Node.js | Results |
| --- | --- | --- | --- | --- |
| macOS 27.2.1 | 1.151.0 | 3.14.7 | 26.13.1 | 284 Python, 93 TypeScript and 71 desktop checks passed |
| Ubuntu 24.04.5 in an offline container with Xvfb | 1.90.0 | 3.12.3 | 24.12.0 | Same checks passed |

Both runs of `./check.sh` verified 508 messages and 51 package keys in Japanese. Both desktop suites used [template `78a6571addd3654e99273e132e74ce52552499f8`](https://github.com/kurochan001/kirimasim-uvm-template/tree/78a6571addd3654e99273e132e74ce52552499f8) for the separate U3 case. Scripted dialogs approved creation, and a second VS Code window opened the generated folder and README. Restricted Mode was tested separately. On Ubuntu, [the CLI check](../scripts/check-uvm.py) verified the preview (259 files, 47 subdirectories), refusal of a different plan ID, the marker, Word file, empty Git repository and refusal of an existing destination.

On Ubuntu, VS Code logged `Unexpected SIGPIPE` before and after the fix. The trusted extension host exited with code 0. The cause remains undetermined. UVM on WSL2 and Remote SSH, and opening Word in the system application, remain untested.

On macOS, [the V1 checks](../scripts/check-v1.py) passed with kirimasim 0.7.0 (`954ba4bb6bd9`) and `--check-stop --check-toggle --check-timing`. They covered inspection of 4,096 ports, reopening results, rejection of changed coverage, two timing violations at exit 0 and both log hashes after manual and timed stops. The Windows 11 and WSL2 part of T21 remains open.

### kirimasim 0.7.1 and coverage navigation

On 2026-12-22 we started from `1ee631735ce7`. The [0.7.1 tag](https://github.com/kurochan001/kirimasim/commit/e7a1e0c8ec14e071816d09c5d89eeeda22cd0157) was built in separate directories with AppleClang 21 and Clang 18.1.3, using the pinned slang revision `79e5421f`. The [fourth measurement preset](../README.md#expression-and-fsm-coverage) uses P12 M4/M5. Earlier presets retain their command lines. To reproduce the [saved counters](example/control-coverage.json), copy [control.sv](../test/fixtures/control.sv) to the same relative path in a disposable directory and run there.

```bash
kirimasim --state=4 --top=control --result=result.json --coverage=control-coverage.json --code-coverage=line,branch,expression,fsm ./test/fixtures/control.sv
```

| Check | Result |
|---|---|
| [V1](../scripts/check-v1.py) with `--check-extended --check-toggle --check-timing --check-stop` on both hosts | Reopened a 4,096-port design, 4 bins, 13 line/branch rows and 9 rows each for expression and FSM. Checked macro byte columns, two timing violations at exit 0, stop and timeout with both log hashes |
| [U0](../scripts/check-unr.py) with kirimasim-unr `22aa3ca122c3b5b45b9cd4cf3998257bdcb09066` | The old preflight rejected the added `sources` field. Both hosts now resolve both cover statements to the second name in the table, the first CLI input. One HIT, one MISS and two NOT_RUN. Changed inputs, changed coverage and waveform runs were refused |
| [Desktop](../test/vscode/suite.ts) with real CLI and [UVM template](https://github.com/kurochan001/kirimasim-uvm-template/commit/78a6571addd3654e99273e132e74ce52552499f8) | 73 checks passed on macOS 27.3 arm64 with VS Code 1.151.1 and Ubuntu 24.04.5 arm64 with VS Code 1.90.0 under Xvfb in an offline container. Verified the actual simulator path and commit for preset 4. [U3](../scripts/check-uvm.py) checked 259 files and 47 directories. A new window opened the generated README |
| [Formal](../scripts/check-formal.py) and [waveforms](../scripts/check-waveforms.py) on macOS | Native and InFormal each returned COVERED, FAILED, INCONCLUSIVE and INCONSISTENT. Surfer 0.7.0 acknowledged both signals at tick 5000 in separate VCD and FST windows. The first viewer remained open |

We also collected 148 distinct coverage outputs from 11 CLI test scripts at the tag. The reader paged through all 38,815 displayed rows, including 18,837 expression outcomes and 226 FSM rows. Toggle rows remain excluded. The [reader tests](../tests/test_reader_simulation.py) reject incomplete groups while accepting multiple expansions at a single macro position.

The [T21 launch configuration](acceptance.md#t21-on-the-workspace-host) passed locally on both hosts. Windows 11 with WSL2 remains open. U3 still needs WSL2 and a check in Word.

**T23.** During the missing-Python step, the client wrote `hello` to the failed child's pipe before learning that the interpreter was missing. A diagnostic run on Ubuntu reproduced `Unexpected SIGPIPE` immediately after that write. [The client](../src/client.ts) now waits for the spawn event. [The regression test](../test/client.test.ts) counts zero writes for all four roles. Both ordinary desktop suites passed without the signal. A separate instrumented Ubuntu run lost the VS Code 1.90 file watcher while removing a root and timed out waiting for a restored regression file. Three further Ubuntu runs with fresh profiles and ordinary logging each passed all 73 steps. The cause of the watcher failure remains unknown.

### Remote SSH with kirimasim 0.7.1 and the UVM template

On 2026-12-22, VS Code 1.151.1 and Remote SSH 0.128.0 on macOS connected to a disposable Ubuntu 24.04 arm64 container over SSH. The guest used Python 3.12.3, a loopback-only SSH listener and no external network. The workspace host reported `ssh-remote` and `file` URIs. We scripted dialog choices in test windows.

- [T21](acceptance.md#t21-on-the-workspace-host) passed twice, including with identical absolute paths on both hosts. The guest returned `remote_a` and `remote_b`, refused comparison across roots and kept `cp_10` available after removing b. Both client copies retained their original SHA-256.
- With the [control example](../test/fixtures/control.sv) at different offsets in two copies of `制御 回路.sv`, the fourth preset ran four times. Eight rounds of switching between expression and FSM filters showed the expected line and column in the correct copy. Twice we changed b, verified that its preview expired, removed b, added it back and reran the simulation. The connection to a stayed open.
- [U3](acceptance.md#uvm-project-integration) used template `78a6571addd3654e99273e132e74ce52552499f8`. Both confirmation dialogs identified the remote host. Dismissing either left the destination absent. The approved commands used the plan ID. Creation under a Japanese name with spaces worked with Git off and on. The new repository had no refs, staged files or remotes. [Same-name projects](../test/vscode/projects.ts) retained separate links across roots. We captured the requested URI and launched [a second window](../test/vscode/openProject.ts) on that folder. The five links and README returned without launching a reader or simulation. We tested the Word link only as a file on disk.
- In [Restricted Mode](../test/vscode/suite.ts), direct commands for projects, reports, execution and waveforms left the configured Python wrapper unused. The test now expects the remote viewer's local-folder requirement. On a local host it expects the trust refusal.

### Compatibility checks and repeated paging on 2026-12-22

[The V1 checks](../scripts/check-v1.py) with `--check-stop --check-timing --check-toggle` and [U0](../scripts/check-unr.py) also passed on macOS with [0.6.2](https://github.com/kurochan001/kirimasim/commit/e5be7a7c9d8d8797bce68a61c6c311992b898bc2) and [0.7.0](https://github.com/kurochan001/kirimasim/commit/2171f3d256e4306b1ca9483a030ffec7d1b45700). Both rejected preset 4 with exit 2. VS Code recorded one execution, opened the result and showed the [diagnostic in the verified stderr log](faq.md#why-did-the-expression-and-fsm-run-exit-with-code-2). With 0.7.1 both desktop hosts reproduced all 5,011 bytes of [the example](example/control-coverage.json).

| Check | Hosts and results |
|---|---|
| [check.sh](../check.sh) | macOS with Python 3.12.14 and 3.14.7, Ubuntu with 3.12.3. Each passed 297 Python tests, 98 TypeScript tests, 527 messages and 51 package keys |
| [VS Code suite](../test/vscode/run.ts) | 73 steps on each host by default, 74 each with the real simulator for the fourth preset and the real template for U3. Both trusted and restricted workspaces passed |
| [Repeated paging](acceptance.md#bin-and-code-coverage-t14) | Alternating `expression` and `fsm` on instance `control` with a limit of 3 for 20,000 first-page requests left 2 cursor entries, down from 20,000. On macOS, live allocations traced from the first list call fell from 7,777 KiB to under 1 KiB. This excludes opening the file and the rest of the service |
| [Large standalone file](../scripts/benchmark-reader.py) | A single macOS run with 580,000 directives took 5.605 s to open, peaked at 940.2 MiB and took 1.37 ms for ten pages. Adding a one-name source table to the same generator gave 5.604 s, 940.4 MiB and 1.43 ms. These observations do not establish a performance bound |

### Parent paths and original string bytes in 0.7.1

On 2026-12-22 we captured 16 distinct JSON designs from the [0.7.1 inspect tests](https://github.com/kurochan001/kirimasim/blob/e7a1e0c8ec14e071816d09c5d89eeeda22cd0157/tests/cli/run_inspect_tests.py). The [reader](../service/kirimasim_reader/design.py) returned 82 instances in order, including 7 with a parent outside the export. It retained all 22 `valueHex` fields along with the display strings. We left the [0.6.2 example](example/design.json) available for checking files without parent links.

The [new example](example/byte-demo.json) came from `kirimasim inspect --top=byte_demo test/fixtures/byte_demo.sv --depth=all --format=json` with two-space JSON indentation. macOS and Ubuntu produced identical examples. In [the desktop suite](../test/vscode/suite.ts) the two cells displayed the same string and the raw byte was visible only on `group.raw`. On both platforms `--check-extended` also checked a filtered export and a simulation ending in `finish` with exit 0, one warning, one error and one assertion failure on both direct and linked opens.

### Long sessions with two roots on 2026-12-22

We used disposable test drivers with [control.sv](../test/fixtures/control.sv) under the same Japanese filename in two roots. An extra line in b distinguished the positions. Each driver ran against the working copy at its start. The desktop run covered successful launches. We checked the later missing-Python fix and inspect changes separately in the final desktop suites.

| Host | Duration and workload | Checks |
|---|---|---|
| macOS reader before cursor reuse | 153 min, 206 rounds, 21 replacements in b | Two connections paged through nine rows in groups of three, alternating expression and FSM filters. Each checked the source digest and bytes. A cursor from the other connection, a changed source, a closed run and a retired cursor after reopening were all rejected |
| macOS reader with cursor reuse | 139 min, 279 rounds, 28 replacements in b | The same checks passed. Repeating the first page in a and switching back to a previous filter returned the same continuation |
| Ubuntu, VS Code 1.90.0 | 127 min, 64 rounds, 15 simulations | Revisited `skipped@1` and `arc@2-0` in both roots, checking file contents and selection. On 13 changes to b, its preview expired. Removing b, restoring it and rerunning preserved the connection and correct source selection in a |

[Reader tests](../tests/test_reader_ipc.py) and [desktop tests](../test/vscode/suite.ts) cover the individual operations without the delays. These observations apply to local hosts. Windows 11 with WSL2 remains open.

### Windows 11 with WSL2 (T12, T21, T37, T38 and U3)

On 2026-12-23 we tested `1ee6317` without source changes. VS Code 1.151.1 on Windows 11 Pro (build 26300) opened Ubuntu 24.04.4 on x64 in WSL 3.0.5.0 (kernel 6.18.58.1) through the WSL extension 1.104.7. The extension host reported `remoteName=wsl` and `linux`, with `file` URIs. The reader ran on Python 3.14.0 inside WSL. Each window used a disposable Windows profile. T21 used the existing VS Code Server data in WSL, and the runs reported in the other rows used a disposable server data directory. Dialog choices were scripted.

| Check | Result |
| --- | --- |
| T21 with `report.json` in `a` and `b` | Activation started no reader. **Open Results…** showed `remote_a` and `remote_b` through two Python processes in WSL. A comparison across roots was refused. Removing `b` ended only its process, and `cp_10` in `a` opened on the original connection. Windows copies at the same absolute paths kept the `fsm` top. They never appeared and their hashes did not change |
| [Multi-root procedure](acceptance.md#multiple-workspace-folders-and-remote-ssh-t12-t21-t35-and-t37) with `a/runs` open, using the published kirimasim 0.7.0 (`2171f3d256e4`) | Both projects were inspected and simulated from their own sources. Live and saved results agreed, also after a reconnect, and the nested reader stayed idle. Sources across roots were refused. An unsaved edit in `b` changed only its own confirmation. Stopping `b` left `a` running. Both cancellations recorded exit −15 and two verified logs |
| T38 in the same window with kirimasim-unr `ac8f5778` | The instrumented run was refused. The plain run gave one HIT, one MISS and two NOT_RUN verdicts |
| [Desktop suite](../test/vscode/suite.ts) with [template `78a6571`](https://github.com/kurochan001/kirimasim-uvm-template/tree/78a6571addd3654e99273e132e74ce52552499f8) | 67 trusted checks, the generated project in a second window and Restricted Mode passed |
| `./check.sh` with Python 3.12.3 and 3.14.0, Node.js 25.2.1 | 284 Python and 93 TypeScript tests passed, with 508 messages and 51 package keys translated |
| [UVM CLI check](../scripts/check-uvm.py) with Python 3.12.3 and 3.14.0 | Preview (259 files, 47 subdirectories), refusal of another plan ID, creation and refusal of an existing destination passed |

A temporary launcher outside the repository passed the suite to Windows VS Code. It left out the two Surfer steps, since the preview requires a local folder. In Restricted Mode the viewer gave that reason before the trust message, so the launcher adjusted this one expectation. Everything else in the suite ran unchanged. When both modes started at once, the Restricted Mode window failed before its checks. It passed when run alone.

The maintainer accepted V0 and V1 on the basis of these scripted checks on the same day.

**kirimasim 0.7.1.** With the published release (`e7a1e0c8ec14`) and a later build (`4a2ea6648b75`), [the V1 checks](../scripts/check-v1.py) passed with `--check-stop --check-toggle --check-timing`. The U0 scan did not start. Coverage now has a top-level `sources` array, and [the preflight](../service/kirimasim_reader/scan.py) accepts only the earlier set of fields. It answers `REFUSED` at `simulation.coverage`, and [the U0 check](../scripts/check-unr.py) stops with `unexpected RTL preflight failure`. Run directly on the files of a plain simulation, kirimasim-unr `ac8f5778` refused `sources` with exit 2 and `a34e720` finished with exit 0. No code was changed for this.

The formal checkers, UVM over Remote SSH and opening Word in the system application were not tested here.

### U0 scan with kirimasim 0.7.1 (T38)

On 2026-12-23 [the preflight](../service/kirimasim_reader/scan.py) began to accept the `sources` array that kirimasim 0.7.1 adds to its coverage. It checks the form of each name. It does not open the files or compare the list with the plan, because the simulator writes the names in design order. In the sample, `tb.sv` comes before `gate.sv`, the reverse of the arguments. Any other additional field is still refused, and so are `--coverage-root`, `--code-coverage` and `--wave`. The files in `docs/example` are unchanged.

We ran [the U0 check](../scripts/check-unr.py) with the published Linux x64 releases of kirimasim.

| kirimasim-unr | kirimasim 0.7.0 (`2171f3d256e4`) | kirimasim 0.7.1 (`e7a1e0c8ec14`) |
| --- | --- | --- |
| `ac8f5778` | One HIT, one MISS, two NOT_RUN | Scanner exit 2. `stderr.log` names `sources` |
| [`c78d672`](https://github.com/kurochan001/kirimasim-unr/commit/c78d67236ace326afd115703ecf23e79f2bbff1e) | One HIT, one MISS, two NOT_RUN | One HIT, one MISS, two NOT_RUN |
| [`a34e720`](https://github.com/kurochan001/kirimasim-unr/commit/a34e720897bd37dc67fb26634644b2dc38128abc) | One HIT, one MISS, two NOT_RUN | One HIT, one MISS, two NOT_RUN |

`c78d672` is the first kirimasim-unr that reads this array. Its parent `a3044d8` refused the same file. All of them report version 0.1.0.dev0.

The [multi-root procedure](acceptance.md#multiple-workspace-folders-and-remote-ssh-t12-t21-t35-and-t37) then passed in full from Windows 11 to WSL2 with kirimasim 0.7.1 and kirimasim-unr `a34e720`. It covered T38, both cancellations and removal of a root. The setup was the same as in the previous entry, with disposable server data and scripted dialogs. In the desktop suite, 67 trusted checks, the generated project and Restricted Mode passed with the same two Surfer steps left out. `./check.sh` passed on Python 3.12.3 and 3.14.0 with 286 Python tests, 93 TypeScript tests, 508 messages and 51 package keys.

### Go to Source from coverage (T09, T18 and T32)

On 2026-12-23 **Go to Source** began to open RTL from coverage rows, using the `sources` table of kirimasim 0.7.1. See [the conditions](interfaces.md#5-mapping-sources-signals-and-time). Code coverage labels and the details of every row show the file name instead of the file number. The [U0 preflight](../service/kirimasim_reader/scan.py) now shares the check of the table, so it also refuses a file number without an entry. The files in `docs/example` are unchanged.

We measured the published kirimasim 0.7.1 (`e7a1e0c8ec14`, Linux x64) before choosing the conditions.

| Input | `sources` and positions |
| --- | --- |
| Cover properties, covergroups and assignments from macros, including nested macros and macros from an included file | The position is the outermost macro call. The selected file has one entry |
| One file included by two modules | Two entries with the same name. The points are in the included file |
| `` `line 7 "rtl/dut.sv" `` in another selected source | A second entry `rtl/dut.sv`. A point in the other source is reported at line 8 of `rtl/dut.sv` |
| The same directive in an included file, naming a selected source without points | One entry with the wrong name. The records cannot reveal this |

A repeated name or a `` `line `` in any selected input therefore opens nothing. The last row remains a known limit. **First error** and the definitions in **Design** have no such guard yet. With `` `line 2 "rtl/dut.sv" `` at the top of `err.sv`, the reader offered `rtl/dut.sv` for both.

| Check | Result |
| --- | --- |
| Three sources with kirimasim 0.7.1, including a UTF-8 BOM, tabs, Japanese text, emoji, macros, a covergroup and an included file | Each row outside the included file opened the recorded bytes at the start of its statement or macro call. The three rows in the included file opened nothing |
| [V1 checks](../scripts/check-v1.py) with `--check-stop --check-toggle --check-timing` | Passed with 0.7.1 and with 0.7.0 (`2171f3d256e4`), which has no source table |
| [Desktop suite](../test/vscode/suite.ts) on Windows 11 with WSL2, as in the previous entry | 68 trusted checks, the generated project and Restricted Mode passed. The two Surfer steps were left out |
| [U0 check](../scripts/check-unr.py) with kirimasim-unr `a34e720` | One HIT, one MISS and two NOT_RUN verdicts with both 0.7.1 and 0.7.0 |
| `./check.sh` with Python 3.12 and 3.14 | 293 Python tests, 94 TypeScript tests, 521 messages and 51 package keys passed |

For the subsequent macOS run, see [the integration checks](#macos-integration-checks).

### Line directives in first errors and definitions (T09)

On 2026-12-23 the search for `` `line `` moved into [the shared RTL block reader](../service/kirimasim_reader/records.py), so it now also covers **First error** and the definitions in **Design**. Before this change both could open a verified input that does not contain the reported position. See [the rule](interfaces.md#5-mapping-sources-signals-and-time).

With kirimasim 0.7.1 (`e7a1e0c8ec14`), `rtl/err.sv` began with `` `line 2 "rtl/dut.sv" 0 ``. The simulator reported the error at `rtl/dut.sv:3` and `inspect` reported the definition at `rtl/dut.sv:2`. The reader now refuses both and names `rtl/err.sv`.

If another selected source changed since the run, its original text cannot be searched. The first navigation then opens nothing and keeps the result. Previously, only the reported source had to be unchanged.

| Check | Result |
| --- | --- |
| [V1 checks](../scripts/check-v1.py) with `--check-stop --check-toggle --check-timing` | Passed with kirimasim 0.7.1 and 0.7.0 |
| [Desktop suite](../test/vscode/suite.ts) on Windows 11 with WSL2 | 69 trusted checks, the generated project and Restricted Mode passed. The two Surfer steps were left out |
| `./check.sh` with Python 3.12 and 3.14 | 294 Python tests, 94 TypeScript tests, 521 messages and 51 package keys passed |

One Restricted Mode window failed before its test when it started within seconds of another window. The temporary launcher had found the previous window's server still running and stopped the run. Waiting for that server to exit gave three passes in a row.

For the subsequent macOS run, see [the integration checks](#macos-integration-checks).

### macOS integration checks

On 2026-12-23 we combined `773a906` and `672b700` in a separate worktree and tested it on macOS 27.3 arm64 with VS Code 1.151.1 and Node.js 26.13.1. We built kirimasim from the release tag `v0.7.1` (`e7a1e0c8ec14`).

| Check | Result |
|---|---|
| `./check.sh` with Python 3.12.14 and 3.14.7 | Each passed 307 Python and 99 TypeScript tests. All 539 messages and 51 package keys have Japanese translations |
| [Desktop suite](../test/vscode/suite.ts) and [T21](acceptance.md#t21-on-the-workspace-host) | 74 trusted checks and one in Restricted Mode passed. The run with the real simulator for preset 4 and the real UVM template also opened the generated README in a new window. T21 separately verified root isolation and access after removing one root |
| [V1](../scripts/check-v1.py) with `--check-stop --check-toggle --check-timing --check-extended` | Opened RTL for 3 macro rows and verified the locations of 4 bins and 13 code rows. Verified expression and FSM counts, parent paths, string bytes, timing violations and both stops |
| [U0](../scripts/check-unr.py) with kirimasim-unr `22aa3ca122c3` | Verified the two DUT positions. One HIT, one MISS and two NOT_RUN verdicts |
| [Formal](../scripts/check-formal.py) and [Surfer](../scripts/check-waveforms.py) | Native and InFormal each returned COVERED, FAILED, INCONCLUSIVE and INCONSISTENT. Surfer acknowledged two signals and tick 5000 for both VCD and FST |
| [U3](../scripts/check-uvm.py) with template `78a6571addd3654e99273e132e74ce52552499f8` | Previewed 259 files in 47 directories, rejected a mismatched plan, verified the project marker, Word file and empty Git repository, and refused an existing destination |

The merged tree keeps the stricter checks for `` `line `` across selected inputs. A later edit to an RTL file used only for coverage expires its preview and preserves the measurements. The [WSL2 tests](#windows-11-with-wsl2-t12-t21-t37-t38-and-u3) preceded this integration. We did not rerun them on the merged tree or launch Word.

See also the later [WSL2 checks after the integration](#wsl2-checks-after-the-integration).

### WSL2 checks after the integration

On 2026-12-23 the merged tree at `4f28c43` was tested from Windows 11 (build 26300) with VS Code 1.151.1 and Remote-WSL 1.104.7 on Ubuntu 24.04.4 x64 under WSL2. The published kirimasim 0.7.1 binary (`e7a1e0c8ec14`) was used. The temporary launcher and its disposable server data were the same as in the [first WSL2 checks](#windows-11-with-wsl2-t12-t21-t37-t38-and-u3).

| Check | Result |
|---|---|
| [Desktop suite](../test/vscode/suite.ts) over Remote-WSL | 72 trusted checks, the generated project from template `78a6571addd3` and Restricted Mode passed. Preset 4 used the real simulator. The two Surfer steps were left out, since the preview requires a local folder |
| [T21 probe](acceptance.md#t21-on-the-workspace-host) | Reported `wsl` and passed with `remote_a` and `remote_b`, a refused comparison and `cp_10` after removing `b`. The launcher started it instead of F5. No client copies were placed at the same paths this time |
| `./check.sh` with Python 3.12 and 3.14 | 307 Python tests, 99 TypeScript tests, 539 messages and 51 package keys passed on each |
| [V1](../scripts/check-v1.py) with `--check-stop --check-toggle --check-timing` | Passed with kirimasim 0.7.1 and 0.7.0. The 0.7.1 run also used `--check-extended` |
| [U0](../scripts/check-unr.py) with kirimasim-unr `a34e720` | One HIT, one MISS and two NOT_RUN with kirimasim 0.7.1 and 0.7.0 |
| [`` `line `` in a selected source](#line-directives-in-first-errors-and-definitions-t09) with kirimasim 0.7.1 | The first error and the definition were both still refused |

Restricted Mode now expects the remote refusal itself, so the launcher no longer adjusts it. The formal checkers and Surfer were not available on this host.

### Documentation after the WSL2 reply

On 2026-12-23 we updated the [handoff](../HANDOFF.md) and [integration results](acceptance.md#integration-results) to reflect the WSL2 reply at `31d02d5`. The [earlier verification record](https://github.com/kurochan001/kirimasim-vscode/blob/31d02d5421c74b1e6d1c81a15ae01382b9ac02db/HANDOFF.md#verification-record) preserves the checks of `9f2d0e7` and `6a8381c` with kirimasim 0.6.2.

In the CI runs for [`672b700`](https://github.com/kurochan001/kirimasim-vscode/actions/runs/51110337461) and [`4f28c43`](https://github.com/kurochan001/kirimasim-vscode/actions/runs/51114134744), Ubuntu passed. GitHub cancelled the macOS jobs before assigning a runner. The [local macOS checks](#macos-integration-checks) covered the merge.

### Desktop suite with a newer UVM template

On 2026-12-23 `30564ec` was tested on macOS 27.3 arm64 with VS Code 1.151.1, Python 3.14.7 and Node.js 26.13.1 after `npm ci`. Preset 4 used the published kirimasim 0.7.1 binary for macOS arm64 (`e7a1e0c8ec14`). U3 used a disposable clone of [template `63202a3b9f37`](https://github.com/kurochan001/kirimasim-uvm-template/tree/63202a3b9f37ddd02de600563b202ee2b0198dde), 59 commits after `78a6571`.

| Run | Result |
|---|---|
| Without real tools | 74 trusted checks and Restricted Mode passed |
| First run with real tools | 74 trusted checks, U3 creation with the real template and Restricted Mode passed. In the window that opens the generated project, the extension host exited with code 0 within two seconds, but VS Code itself did not exit within 60 seconds. The Restricted Mode window then did not exit within 180 seconds. Both were killed, and the suite failed |
| Second run with real tools | 74 trusted checks, the generated project and README in a new window, and Restricted Mode passed. Every window exited within seconds |
| Third run with real tools, after the change below | Same as the second run |

When the new window failed, [the runner](../test/vscode/run.ts) printed nothing about it. It now prints that window's report and the reason, such as a timeout or an exit code. No process was left behind after any run. `./check.sh` passed with 307 Python tests, 99 TypeScript tests, 539 messages and 51 package keys. The formal checkers, Surfer and the V1 and U0 scripts were not run this time.

### WSL2 checks with the newer UVM template

On 2026-12-23 `2918221` was tested from Windows 11 (build 26300) with VS Code 1.151.1 and Remote-WSL 1.104.7 on Ubuntu 24.04.4 x64 under WSL2. The clones and outputs were disposable. The template was [`63202a3b9f37`](https://github.com/kurochan001/kirimasim-uvm-template/tree/63202a3b9f37ddd02de600563b202ee2b0198dde), the revision used in the [macOS run above](#desktop-suite-with-a-newer-uvm-template). Its `create.py` and the schemas are the same as at `78a6571`.

| Check | Result |
|---|---|
| [U3](../scripts/check-uvm.py) with Python 3.12.3 and 3.14.0 | Previewed 298 files in 51 directories, rejected a mismatched plan, verified the project marker, Word file and empty Git repository, and refused an existing destination |
| U3 with [`8c6c966ca78b`](https://github.com/kurochan001/kirimasim-uvm-template/tree/8c6c966ca78be94bdbbe7f2c09ecb6b6caaad212), five commits later, and Python 3.14.0 | Same result |
| [Desktop suite](../test/vscode/suite.ts) over Remote-WSL with kirimasim 0.7.1 (`e7a1e0c8ec14`) for preset 4 | 72 trusted checks, the generated project and its README in a new window, and Restricted Mode passed on the first run. Every window exited normally. The two Surfer steps were left out as before |
| [T21 probe](acceptance.md#t21-on-the-workspace-host) | Passed on the `wsl` host |
| `./check.sh` with Python 3.12 and 3.14 | 307 Python tests, 99 TypeScript tests, 539 messages and 51 package keys passed on each |

The desktop suite was not run with `8c6c966`. The generated specification was not opened in Word, and the V1 and U0 scripts were not run this time.

### Screenshots and diagrams for the current views

On 2026-12-23 every README screenshot that predated the Project view was retaken on macOS with VS Code 1.151.1, built from `2918221`, in English and Japanese. [The overview](../README.md#quick-start) and [the comparison](../README.md#what-the-bundled-example-shows) now show all seven views. [The sample simulation](../README.md#run-the-sample-simulation) records kirimasim 0.7.1 instead of 0.6.2. Two new screenshots show [expression coverage](../README.md#expression-and-fsm-coverage) from the saved example and [Go to Source](../README.md#opening-rtl-from-coverage) after a preset 4 run with kirimasim 0.7.1. The [design](../README.md#viewing-a-saved-design-v1), [coverage](../README.md#viewing-coverage-v1) and [regression](../README.md#viewing-a-saved-regression-v1) screenshots use the saved examples. Those for [formal verification](../README.md#running-formal-verification-v1), [the U0 confirmation](../README.md#scanning-a-unr-plan-v1) and [the scan log](../README.md#reviewing-a-run-v1) come from new runs of `gate.sv` and `tb.sv` with kirimasim 0.7.1, kirimasim-unr [`1adaa75`](https://github.com/kurochan001/kirimasim-unr/commit/1adaa7524ce3ed00237ba23f1aab303aa858743a) and a local build of kirimasim-formal-native 0.1.0. VS Code refuses modal dialogs in extension test mode, so a separate helper extension opened the confirmation. Every window used a temporary profile with workspace trust disabled. The confirmation shows the temporary folder and the host name. No other image shows an absolute path.

[The architecture](spec.md#3-structure-and-responsibilities) and [the related repositories](../README.md#the-kirimasim-series) diagrams no longer say that V2 reaches Surfer through the WCP client of P13, and the run box no longer lists regressions. The second diagram now includes kirimasim-uvm-template.

### Times of formal samples from UNR replays (T16)

On 2026-12-23 the reader learned to open a saved `kirimasim-unr analyze` output and to give a formal sample a time when its replay is confirmed. [MAP-03](interfaces.md#5-mapping-sources-signals-and-time) lists the checks and [IO-04](interfaces.md#io-04-unr) the rules for the output. The [bundled example](acceptance.md#laying-out-the-three-kinds-of-saved-results) is a real output for the FSM of the UNR example. In both replays sample 2 of `cp_10` is the edge at 25 ns. The separate formal report still shows sample 2 without a time.

Work on `2edcc76` was tested on macOS 27.3 arm64 with VS Code 1.151.1, Node.js 26.13.1 and kirimasim 0.7.1.

| Check | Result |
|---|---|
| `./check.sh` with Python 3.14.7 | 316 Python tests, 101 TypeScript tests, 551 messages and 51 package keys passed. The Python tests also passed with 3.12.14 |
| [Desktop suite](../test/vscode/suite.ts) without real tools | 76 trusted checks passed in each of four runs. Restricted Mode passed separately. Four runs of `2edcc76` at the same time passed their 74 checks |
| Desktop suite with kirimasim 0.7.1 and the UVM template `63202a3` | In the last three runs, 76 trusted checks and the generated project passed. Restricted Mode passed in an earlier run of the same code |
| [Waveform check](../scripts/check-waveforms.py) with Surfer 0.7.0 | Both replays acknowledged the clock, the three signals and tick 24, besides the earlier VCD and FST cases. The screen was not captured |
| [U0](../scripts/check-unr.py) and [V1](../scripts/check-v1.py) scripts | Passed with kirimasim 0.7.1. U0 used kirimasim-unr `e03afd0` and returned one HIT, one MISS and two NOT_RUN verdicts |
| Other saved `analyze` outputs | Every replayed witness in four outputs kept by kirimasim-unr was confirmed, including data from kirimasim 0.6.1, vectors and unknown initial values. New runs covered a 1 ps time unit and a witness at sample 0 whose replay needs an initial state. The latter correctly gets no time |

Three desktop steps failed on the way.

- The first version of the T16 steps edited a waveform, restored it and opened the same output again. A late file event then marked the new entry as changed, which is the intended safe side. It failed in all three runs with that order. The step that edits evidence now comes last.
- `T09: a line directive in another input…` failed once in the real-tool runs: **Go to Source** did not open the RTL just after an edited input had been restored. It passed in every later run that reached it.
- `T38 scan a separate run…` failed once without real tools: a scan record opened just after its `request.json` had been edited did not report the input mismatch. It passed in the next four runs.

The last two look like the late file events recorded [earlier](#delayed-notifications-during-t38-and-t12), but neither could be reproduced and the cause is not confirmed. Another job was loading the machine at the time. Both assertions now print the state of the result.

WSL2 and Remote SSH were not tested. Surfer needs a local folder, so the desktop suite now records its three viewer steps as `skip` on a remote host.

### Linked Surfer windows (T17, T39)

On 2026-12-23 a Surfer window that took a selection became reusable for the next one. The [interface](interfaces.md#surfer-viewer) describes the link and what ends it. The plan was to wait for the WCP client of P13. That client has not been started, and MAP-04 places the client in this service, so the extension keeps its own.

Surfer 0.7.0 was probed first, with its [source](https://gitlab.com/surfer-project/surfer/-/tree/v0.7.0) as a guide. No code was copied.

| Observation in Surfer 0.7.0 | Consequence |
|---|---|
| A `--wcp-initiate` connection still worked after six idle seconds, and a reload kept the item IDs | One connection serves several selections |
| After opening the same file again, ID 1 belonged to another signal | Every known ID is dropped after a load that the service did not request |
| Loading another file sends an event with its name | The link ends |
| With `autostart = true` in the user's settings, the window took the shared port and never connected to the service | **Selecting signals always failed with such settings, also in the earlier preview.** A setting next to the private copy now keeps the port free |

Work on `0102dca` was tested on macOS 27.3 arm64 with VS Code 1.151.1, Node.js 26.13.1, kirimasim 0.7.1 and Surfer 0.7.0.

| Check | Result |
|---|---|
| `./check.sh` with Python 3.14.7 | 328 Python tests, 101 TypeScript tests, 555 messages and 51 package keys passed. The Python tests also passed with 3.12.14 |
| [Desktop suite](../test/vscode/suite.ts) without real tools | 77 trusted checks and Restricted Mode passed in each of three final runs |
| Desktop suite with kirimasim 0.7.1 and the UVM template `63202a3` | 77 trusted checks, the generated project and Restricted Mode passed in each of three final runs |
| [Waveform check](../scripts/check-waveforms.py) with Surfer 0.7.0 | A second selection in one window, a missing signal, another file, a closed window and a shared port in disposable settings passed, besides the earlier cases |
| Real dialogs with real Surfer, in English and Japanese | The second selection kept one Surfer process. Closing it during the confirmation gave the warning and no new window |
| Eleven seeded defects | All were caught. Sharing a window between folders was missed at first, because the two test files had different relative paths |
| [U0](../scripts/check-unr.py) and [V1](../scripts/check-v1.py) scripts | Passed with kirimasim 0.7.1. U0 used kirimasim-unr `e03afd0` |

**The cause of the unstable T09 step.** `T09: a line directive in another input…` failed again, and then `T13, UI-04 and T32…` once. In 24 runs of a probe, VS Code reported the creation of `completion.json` 102 ms after the result was open in one case, and the extension marked that result as changed. In the other 23 the report came first and the result stayed open. The suite now waits for that report before it opens a fresh result. It then passed twice with a load average above 70. The [T38 failure](#times-of-formal-samples-from-unr-replays-t16) fits the same cause, but this was not shown. The extension itself is unchanged, so on a busy host a result can still ask to be reopened just after its run.

WSL2, Remote SSH and Surfer on Linux were not tested.

### File notifications are checked before a result counts as changed (RUN-05, T32)

On 2026-12-23 a file notification stopped marking a result as changed by itself. As [recorded above](#linked-surfer-windows-t17-t39), VS Code can report the last file of a run after its result is open. The extension now sends [`results.check`](interfaces.md#v0-exchange-example), and the reader compares the content.

Some watched files are not inputs that the reader already rechecked: the logs of a run record, and the RTL of a definition or a first error. Rechecking the inputs alone would have hidden a real change to them. They are now compared too. A file without a known hash, such as a log that was missing at opening, still marks the result after any notification.

Work on `a291806` was tested on macOS 27.3 arm64 with VS Code 1.151.1, Node.js 26.13.1 and kirimasim 0.7.1.

| Check | Result |
|---|---|
| Python 3.12.14 and 3.14.7 | 332 tests passed with each. For every watched file of ten bundled results, a run record, a design and a first error, the same bytes left the result open, and a changed or deleted file was reported |
| TypeScript tests and translations | 106 tests, 556 messages and 51 package keys passed |
| Desktop suite without real tools | 78 trusted checks and Restricted Mode passed in each of three runs |
| Desktop suite with kirimasim 0.7.1 and the UVM template `63202a3` | 78 trusted checks, the generated project and Restricted Mode passed in each of two runs |
| [U0](../scripts/check-unr.py) and [V1](../scripts/check-v1.py) scripts | Passed with kirimasim 0.7.1. U0 used kirimasim-unr `e03afd0` |
| Twelve seeded defects | Eleven were caught. The missed one ignores a save through a hard link. macOS reports such a save under both names, so the watcher finds the change anyway. The previous commit gives the same result |

The desktop suite no longer waits for late notifications, and one helper and two steps no longer reopen a result because of one. Two steps that expected **changed** after writing identical bytes now expect the result to stay open, and then change a byte. The late notification itself was not reproduced with the new code. Writing identical bytes to an open result stands in for it.

WSL2 and Remote SSH were not tested.

### Waveforms identified by the simulator (V2)

On 2026-12-23 the reader began to use `files.waveforms_sha256`, the digests that kirimasim after 0.7.1 records with `--wave-digest=sha256`. The [interface](interfaces.md#waveform-hashes) gives the precedence and the refused forms. Results without the array behave as before.

The option was reviewed first with the release 0.7.1 (`e7a1e0c8ec14`) and a development build (`1ec6d8bbd213`).

| Observation | Consequence |
|---|---|
| 0.7.1 ends with `unknown option` and exit code 2 | The simulation presets do not request the digest |
| The development build also reports version 0.7.1 | The version cannot decide whether to request it |
| VCD and FST digests matched the files. A dump cut off by `$dumplimit` had `null` | A digest identifies the file, and `null` leaves it unverified |

Work on `4bc0615` was tested on macOS 27.3 arm64 with VS Code 1.151.1, Node.js 26.13.1 and Surfer 0.7.0.

| Check | Result |
|---|---|
| Python 3.12.14 and 3.14.7 | 334 tests passed with each |
| TypeScript tests and translations | 106 tests, 560 messages and 51 package keys passed |
| Desktop suite without real tools | 79 trusted checks and Restricted Mode passed in each of two runs |
| Desktop suite with kirimasim 0.7.1 and the UVM template `63202a3` | 79 trusted checks, the generated project and Restricted Mode passed |
| [Waveform check](../scripts/check-waveforms.py) with real Surfer | Passed with both builds. The digests of the simulator were checked with the development build and reported as `SKIPPED` with 0.7.1 |
| [V1 script](../scripts/check-v1.py) | Passed with both builds |
| Twelve seeded defects | All were caught |

WSL2, Remote SSH and Surfer on Linux were not tested.

### WSL2 checks of the V2 features

On 2026-12-23 `e305ac5` was tested from Windows 11 (build 26300) with VS Code 1.151.1 and Remote-WSL 1.104.7 on Ubuntu 24.04.4 x64 under WSL2, with the release kirimasim 0.7.1 (`e7a1e0c8ec14`). The clones and outputs were disposable. This covers T16, T17 and T39, the [comparison after a file notification](#file-notifications-are-checked-before-a-result-counts-as-changed-run-05-t32) and the [waveform digests](#waveforms-identified-by-the-simulator-v2), as far as they work without Surfer.

| Check | Result |
|---|---|
| Python 3.12.3 and 3.14.0 | 334 tests passed with each |
| TypeScript tests and translations | 106 tests, 560 messages and 51 package keys passed |
| [Desktop suite](../test/vscode/suite.ts) with kirimasim 0.7.1 and the UVM template `63202a3` | 74 trusted checks, the generated project in a new window and Restricted Mode passed on the first run. The suite recorded the five viewer steps as `skip` |
| Desktop suite without real tools, trusted mode only | 74 trusted checks passed, with the same five steps as `skip` |
| [T21 probe](acceptance.md#t21-on-the-workspace-host) | Passed on the `wsl` host |
| [V1 script](../scripts/check-v1.py) with Python 3.12 and 3.14 | Passed with the extended, timing, toggle and stop checks |
| [U0 script](../scripts/check-unr.py) with kirimasim-unr `e03afd0` and `4864eca` | One HIT, one MISS and two NOT_RUN verdicts with each |
| [U3](../scripts/check-uvm.py) with the templates `63202a3` and `33d0495` | 298 files in 51 directories with each |
| One seeded defect: ignore a save through a hard link | Caught by `T15 and T32 saving a hard link to the rows…`. After the save, the result stayed open until the step timed out |

All T09, T12 and T32 steps passed in both runs of the desktop suite. The RUN-05 step waits until the reader has compared the files, so the notifications for identical bytes and for a replaced file did arrive on this host. The suite ran unmodified. Earlier WSL2 runs left out the Surfer steps in the launcher, which is no longer necessary.

**macOS does not reveal the hard link defect.** It was rebuilt from the description of the one that the [macOS suite missed](#file-notifications-are-checked-before-a-result-counts-as-changed-run-05-t32). On WSL2 the watcher did not report the save for the original name, so the result depends on the save event that the extension handles itself.

Surfer and the formal checkers are not installed on this host. The desktop suite was not run with the template `33d0495`, and the generated specification was not opened in Word. Remote SSH was not tested.

### Acceptance of V2

The maintainer accepted V2 on 2026-12-23. The accepted code is `e305ac5`. The later `d263e8c` changes only documents, and the scripts below were repeated there on macOS 27.3 arm64 with kirimasim 0.7.1 and Surfer 0.7.0.

| Basis | Result |
|---|---|
| [T16](#times-of-formal-samples-from-unr-replays-t16), [T17 and T39](#linked-surfer-windows-t17-t39), [waveform digests](#waveforms-identified-by-the-simulator-v2) | Passed on macOS when they were added |
| [Waveform check](../scripts/check-waveforms.py) with a real Surfer | Passed again for VCD, FST and both UNR replays, also with the development build `1ec6d8bbd213` |
| [V1](../scripts/check-v1.py) and [U0](../scripts/check-unr.py) scripts, with kirimasim-unr `e03afd0` | Passed again |
| [WSL2](#wsl2-checks-of-the-v2-features) | Passed without Surfer, so V0 and V1 do not depend on it |
| [CI for `e305ac5`](https://github.com/kurochan001/kirimasim-vscode/actions/runs/51225024897) | Passed on Ubuntu and macOS |

Surfer on Linux and V2 over Remote SSH are untested. Two items stay open after the acceptance: [requesting the digest](interfaces.md#waveform-hashes) from a later kirimasim release, and comparing the extension's WCP client with the one planned in P13.

### Reference and five diagrams

On 2026-12-23, in the working tree based on `2907719`, we added the [reference](reference.md) and five diagrams in both languages. No code changed.

| Addition | Place |
| --- | --- |
| Commands, settings, files, checks, messages and features by host | [Reference](reference.md) |
| [Workflow](diagrams/workflow.svg), [Go to Source](diagrams/go-to-source.svg) and [where the code runs](diagrams/code-map.svg) | [README](../README.md) |
| [Files of a run](diagrams/run-directory.svg) and [checks around a run](diagrams/run-checks.svg) | [Reference](reference.md) |
| Schematics, choosing a preset, the files of a run and the meaning of codes | [FAQ](faq.md) |
| Run record, preset and waveform digest | [Glossary](glossary.md) |

The V0 code map now appears only in [the V0 record](#v0-implementation). A script compared the reference with `package.json`. All 23 command titles and the defaults and ranges of all 11 settings agree in both languages. Another script found no broken link or anchor. The figures were rendered in Chrome in both languages, and no text left its box. `./check.sh` passed with 334 Python tests, 106 TypeScript tests and the translation check. The desktop suite was not repeated.

### Troubleshooting page and three diagrams

On 2026-12-23, in the working tree based on `7767ecd`, we added a page that starts from the text on the screen. It complements the codes in the [reference](reference.md#messages). No code changed.

| Addition | Place |
| --- | --- |
| Marks in **Runs**, failed runs, missing counts, waveforms, formal, UNR and regressions | [Troubleshooting](troubleshooting.md) |
| [File notifications](diagrams/change-check.svg) and [hashes of a run](diagrams/run-hashes.svg) | [Troubleshooting](troubleshooting.md#after-a-file-changed) |
| [Where each part runs](diagrams/hosts.svg), and the results at `e305ac5` in the table of environments | [FAQ](faq.md#where-can-i-use-it) |

A script compared every quoted label with the translations in both languages. Another found no broken link or anchor in the documents. The figures were rendered with `rsvg-convert` in both languages and checked by eye. `./check.sh` passed on WSL2 with 334 Python tests, 106 TypeScript tests and the translation check. The desktop suite was not repeated.

### Measurements and formal checks of an attempt (IO-06)

On 2026-12-24, in the working tree based on `cbd4c20`, the details of a regression attempt gained what its row records beside the verdict ([issue 7](https://github.com/kurochan001/kirimasim-vscode/issues/7)). The reader used to drop these fields without a note. The pin of kirimasim-regress moved from `d0baa33` to `b5c0c29`, which adds `formal`, `simulator_error` and `first_error_case` to the rows. The last two are not shown yet.

| Part | Change |
|---|---|
| [Reader](../service/kirimasim_reader/evidence.py) | Checks measurements, formal checks, identity, settings and times. A field that it cannot read is left out with `FIELD_OMITTED`, and the attempt keeps its verdict |
| [Details](../src/evidence.ts) | Two tables in the words of kirimasim-regress, with `!` before each failed row |
| [Waveforms](../src/waveform.ts) | An attempt offers its recorded waveform and the traces of its formal checks. The dialog says that no hash was recorded |
| [Example](example/regression-evidence) | Made with kirimasim-regress `b5c0c29` and a runner that writes fixed values |

| Check on macOS | Result |
|---|---|
| `./check.sh` | 345 Python tests, 111 TypeScript tests and the translation check passed. 26 malformed forms of the fields leave the verdict and the other fields as they were |
| Desktop suite with VS Code 1.151.1 | 81 trusted checks passed. The trace of a formal check reached the review with a test viewer |
| The first example | Same rows and details as before |
| Saved regressions of kirimasim-uvm-template `1c39c8a` | 39 regressions with 1,060 attempts opened, and no field was left out. 24 attempts have measurements, 3 of them outside a limit, and 32 have formal checks |

A real Surfer was not started for this change, and the WSL2 side has not run it.

### Regressions of the UVM template (IO-06, U9)

On 2026-12-24, in the working tree based on `d5d4dcc`, the directory that `dv.py regress` of kirimasim-uvm-template writes became one result ([issue 3](https://github.com/kurochan001/kirimasim-vscode/issues/3)). It was taken for an unfinished UNR scan before. The format is that of `1c39c8a`.

| Part | Change |
|---|---|
| [Reader](../service/kirimasim_reader/uvm_regression.py) | Reads each part with the reader of a single regression, and compares `summary.json` with what the parts say. Differences and missing parts are reported and change nothing |
| [Views](../src/views.ts) | **Regression** groups the attempts by part. **Runs** shows the items by verdict, each part, the commit, the master seed and the tools |
| Directories without a result | The error names the four kinds that can be opened. For an interrupted regression it names the parts that open alone |
| [Example](example/uvm-regression) | Three parts from kirimasim-regress `b5c0c29` with synthetic tests. The code of the template wrote `summary.json` |

| Check on macOS | Result |
|---|---|
| `./check.sh` | 360 Python tests, 114 TypeScript tests and the translation check passed. Every compared field was changed in each part, and 24 malformed summaries were refused with the field at fault |
| Desktop suite with VS Code 1.151.1 | 82 trusted checks passed |
| Regressions of the template saved on this Mac | Three with one or three parts opened without a difference. They hold 252, 252 and 11 attempts and 117 items. One that was interrupted before its summary named its three parts |

A real `dv.py regress` was not started for this change, and the WSL2 side has not run it. The coverage totals, the counts of simulations and the list of failures in `summary.json` are not shown yet.

### Failure groups, comparisons and bisections (IO-06)

On 2026-12-24, in the working tree based on `6a5b3f1`, the output of `kirimasim-regress triage`, `diff` and `bisect` opened in **Regression** for the first time ([issue 5](https://github.com/kurochan001/kirimasim-vscode/issues/5)). The formats are those of kirimasim-regress `b5c0c29`.

| Part | Change |
|---|---|
| [Reader](../service/kirimasim_reader/analyses.py) | Checks the form of the three files and refuses contradictions. It groups and compares nothing, and it opens no path that a file names |
| [Matching](../src/analyses.ts) | A failure or a changed verdict opens its attempt only in an open regression whose `results.jsonl` has the recorded hash. Older files without a hash need one single fit and give a notice |
| [Views](../src/views.ts) | Groups with their failures, changes sorted into newly failing, fixed and other, and the tried commits. A message names the regression that is still to be opened |
| [Example](example/analyses) | Two regressions of one synthetic plan and the three files, all written by the real tool. The recorded commands were replaced before the analyses ran. Afterwards `regression.json` was shortened, and the repository path in `bisect.json` was replaced |

| Check on macOS | Result |
|---|---|
| `./check.sh` | 372 Python tests, 120 TypeScript tests and the translation check passed |
| Desktop suite with VS Code 1.151.1 | 83 trusted checks passed. One of them opens the files before, beside and after the wrong and the right regression |
| Regressions of kirimasim-uvm-template saved on this Mac | `triage` ran on all 39. Each file named the hash that the reader computes, and each of the 21 failures selected exactly one attempt. 32 comparisons of runs with the same plan opened, with 1,463 changed verdicts |
| The first version of `triage` and `diff` (`6793974`) | Its files open. They have neither a hash nor positions |

The WSL2 side has not run this change. The rows of `diagnostics` and `coverage` in a comparison are counted and not shown. The regression of a single trial of a bisection opens only by hand.

### Logs, results, waveforms and sources of an attempt (IO-06)

On 2026-12-24, in the working tree based on `5bc3247`, an attempt of a regression began to open the files that it left ([issue 4](https://github.com/kurochan001/kirimasim-vscode/issues/4)). Before, only `output.log` and recorded waveforms could be opened. The change starts no tool except Surfer, and Surfer only after its dialog.

| Part | Change |
|---|---|
| [Reader](../service/kirimasim_reader/attempt_files.py) | Lists the files below the directory of the attempt on request, finds the source and the time of the first error, and says which of the two it cannot tell. A waveform of an attempt is now chosen by `path` instead of `index` |
| [Views](../src/views.ts) and [details](../src/details.ts) | One preview shows `output.log` and a log of the simulation. **Go to Source** opens the current file, marked `provenance unverified`. **Open Attempt Result** keeps the verdict of the regression with the result, also when it is reopened |
| [Waveforms](../src/waveform.ts) | A failed attempt offers the waveform of its diagnostic rerun. **Open in Surfer** also sends the tick of the first error, for which the [WCP client](../service/kirimasim_reader/wcp.py) accepts a cursor without signals |
| [Example](example/attempt/nightly) | A FIFO with a planted bug, run by kirimasim 0.7.1 under kirimasim-regress `b5c0c29` with `--wave-rerun`. The recorded commands were replaced, and `regression.json` was shortened |

| Check on macOS | Result |
|---|---|
| `./check.sh` | 392 Python tests, 122 TypeScript tests and the translation check passed |
| Desktop suite with VS Code 1.151.1 | 85 trusted checks passed. The step for T09 now waits for the first page of a design, which it had missed once on a busy machine |
| Regressions of kirimasim-uvm-template saved on this Mac | All 21 failed attempts in 39 regressions listed `output.log`, `out/run.log` and `out/result.json`. 9 name a file and a line, and each offered the modified copy first and the original second. The other 12 have no position in a known form and offer no jump. None has a waveform |
| Surfer 0.7.0 | One window acknowledged tick 405000 of the example without a signal. The other steps of the opt-in check were not repeated |

The WSL2 side has not run this change. A testbench that prints times in a unit of its own without a suffix gives a wrong cursor position, which the dialog can only hint at by naming the source of the time.

### Results of P14 M0 and approval of M1

On 2026-12-24 the maintainer approved the main project's [proposal of P14 M1](https://github.com/kurochan001/kirimasim/blob/main/docs/notes/p14-m1-proposal.md) and chose the placement and the limit of one view from the [results of M0](https://github.com/kurochan001/kirimasim/blob/main/docs/notes/p14-m0-measurements.md). [HANDOFF](../HANDOFF.md#next-work) and the [FAQ](faq.md#can-i-see-a-schematic-of-my-design) now say so. No code changed. `./check.sh` passed on macOS with 392 Python tests, 122 TypeScript tests and the translation check.

### Schematics of single modules (P14 M1, step 3)

On 2026-12-24 the branch `p14-m1-schematic`, now based on `fcfb55b`, added the first part of V3. It reads the graphs of `kirimasim inspect --schematic`, whose specification text was still a draft at that time.

| Part | Place |
| --- | --- |
| Checks of the graphs, transfer in blocks and the source behind a node | [Reader](../service/kirimasim_reader/schematic.py) and [design](../service/kirimasim_reader/design.py) |
| The option in the runner, and the answer of an older kirimasim | [Execution](../service/kirimasim_reader/execution.py) |
| **Open Schematic** and the choice in **Inspect Design…** | [Schematic view](../src/schematic.ts) and [jobs](../src/jobs.ts) |
| Placement with elkjs and the drawing | [The page](../media/schematic) |

**With real tools on macOS.** A development build of kirimasim passed `scripts/check-v1.py` with `--check-schematic --check-extended --check-timing --check-toggle`. Its four graphs equal [the saved example](example/schematic.json), and all 38 nodes led to a checked source. The released 0.7.1 passed the same script with `--check-stop` and without `--check-schematic`.

**Every module in VS Code.** The optional check draws the graphs of a directory in the real view and compares the numbers of nodes and edges. The times cover the placement and the drawing, while other work kept the computer busy.

| Designs | Drawn | Nothing to draw | Over the limit | Median | 95th percentile | Longest |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 25 circuits and Ibex of [M0](https://github.com/kurochan001/kirimasim/blob/main/docs/notes/p14-m0-measurements.md), VS Code 1.151.1 | 40 | 13 | 0 | 29 ms | 467 ms | 696 ms |
| The same in VS Code 1.90.0 | 40 | 13 | 0 | 35 ms | 506 ms | 769 ms |
| CVA6, VS Code 1.151.1 | 143 | 0 | 4 | 11 ms | 389 ms | 1,027 ms |

In the first design set all 2,125 nodes have a position, and the line of each port, instance and undriven signal contains its name.

**Findings about elkjs.** It spreads the pins of a node over its whole side, so names covered pins. The name is now a label above the box, and the drawing extends the box around it. A label without text reserves no space. A running layout can only be ended with its worker. In a first version, a module opened during another layout went to the worker that was about to end and stayed blank until the time limit. [Each replaced layout](../media/schematic/layout.js) now ends its worker at once.

`./check.sh` passed with 342 Python tests, 112 TypeScript tests and the translation check. On macOS the desktop suite passed its 80 trusted checks and the one in Restricted Mode with VS Code 1.151.1 and 1.90.0, both with kirimasim 0.7.1. After the last correction of the layouts, only the trusted checks in 1.151.1 ran again, without a real simulator, and passed. After each run the test window stayed open and had to be stopped, which the runner reports as a failure ([known limitation](../HANDOFF.md#known-limitations)). The suite without this change did the same on that day. The generated UVM project, which the runner opens after a clean end, was therefore not opened. WSL2 was not tested.

The branch then moved onto the regression features of `d11b44a`. There `./check.sh` passed with 400 Python tests and 128 TypeScript tests, and the desktop suite passed 86 trusted checks with VS Code 1.151.1 and closed by itself.

**After the rework of the graphs.** On the same day kirimasim's draft changed how it follows processes, nets and connections, and the time to make a graph no longer grows with the square of the cells on one bus. The 25 circuits and Ibex now have 2,115 nodes, all with a position. The panel explains the new count `switch` of the switches that pass signals both ways. In [the example](example/schematic.json) only the order of the edges changed. VS Code 1.151.1 drew the 40 modules with a 95th percentile of 321 ms and at most 665 ms. Of CVA6 it drew 142 modules, with 204 and 599 ms, and asked before the 3 above the limit. `./check.sh` passed with 400 Python and 128 TypeScript tests. The desktop suite with kirimasim 0.7.1 and the UVM template passed 86 trusted checks, the generated project and Restricted Mode, and all windows closed by themselves.

**Search in a schematic.** In the whole drawing of a large module no name can be read, for example at 13 % of the size for the 199 nodes of `ibex_id_stage`. The maintainer therefore asked for a search on 2026-12-24. It covers the names of nodes, modules, pins and signals, because a wire between two instances has a signal but no node. [The order of the matches](../media/schematic/graph.js) has a test in `test/schematic.test.ts`. The keys were tried in headless Chrome on the example and on `hpdcache_ctrl` of CVA6 with 317 nodes, and `/`, **Cmd+F** and **Escape** also in VS Code 1.151.1 on macOS. An instance larger than the panel is shown from its name on. **Ctrl+F** on Linux was not tried. The messages now ask for a kirimasim newer than 0.7.3, which has no `--schematic` either. `./check.sh` passed with 400 Python tests and 129 TypeScript tests, and the desktop suite passed its 87 trusted checks and the one in Restricted Mode with VS Code 1.151.1 and 1.90.0, both with kirimasim 0.7.1. With the build of the final `--schematic`, `scripts/check-v1.py` found the four graphs of the example unchanged.

### WSL2 checks of the regression views and schematics

On 2026-12-24 `0802ed4` was tested from Windows 11 (build 26300) with VS Code 1.151.1 and Remote-WSL 1.104.7 on Ubuntu 24.04.4 x64 under WSL2, with the release kirimasim 0.7.1 (`e7a1e0c8ec14`). The clones and outputs were disposable. This covers issues [7](#measurements-and-formal-checks-of-an-attempt-io-06), [3](#regressions-of-the-uvm-template-io-06-u9), [5](#failure-groups-comparisons-and-bisections-io-06) and [4](#logs-results-waveforms-and-sources-of-an-attempt-io-06) and the [schematic view](#schematics-of-single-modules-p14-m1-step-3), as far as they work without Surfer and without a kirimasim that has `--schematic`. Everything passed on the first run, although other work kept the computer busy.

| Check | Result |
|---|---|
| `./check.sh` with Python 3.14.0 and Node.js 25.2.1 | 400 Python tests, 129 TypeScript tests, 678 messages and 53 package keys passed |
| The Python tests with 3.12.3 | 400 tests passed |
| [Desktop suite](../test/vscode/suite.ts) with kirimasim 0.7.1 for preset 4 and the UVM template `35cda4d` | 79 trusted checks, the generated project in a new window and Restricted Mode passed. The suite recorded seven viewer steps as `skip` |
| [T21 probe](acceptance.md#t21-on-the-workspace-host) | Passed on the `wsl` host |
| [V1 script](../scripts/check-v1.py) with Python 3.12 and 3.14 | Passed with the extended, timing, toggle and stop checks |
| [U0 script](../scripts/check-unr.py) with kirimasim-unr `cf3d3e5` | One HIT, one MISS and two NOT_RUN verdicts |
| [U3](../scripts/check-uvm.py) with the templates `35cda4d` and `63202a3` | 355 files in 53 directories, and 298 files in 51 directories |

Two of the skipped steps belong to the regression views. They open the trace of a formal check and the waveform of a diagnostic rerun in Surfer, which needs a local folder.

**Not covered here.** The schematic step of the suite uses the test simulator, so no graph on this host came from a real kirimasim, and `scripts/check-v1.py` ran without `--check-schematic`. The drawing times were not measured, and **Ctrl+F** in a schematic was not tried by hand. No regression saved by `dv.py regress` was opened.

### README screenshots of the schematic view

On 2026-12-25 [the start of the README](../README.md#quick-start) gained the schematic of `accumulator` and a table row that leads to it. [Drawing a schematic](../README.md#drawing-a-schematic-v3) now shows the search for `half` instead, with one selected node and three other matches. Both new screenshots, in English and Japanese, come from macOS with VS Code 1.151.1, built from `9bb85a0`, and use the bundled [schematic.json](example/schematic.json). `./check.sh` passed with 400 Python and 129 TypeScript tests.

### Running a failed attempt again (RUN-01–RUN-03, IO-06)

On 2026-12-25 [issue 6](https://github.com/kurochan001/kirimasim-vscode/issues/6) added **Rerun Failed Attempt…** to the [Regression view](../README.md#running-a-failed-attempt-again). It starts `kirimasim-regress run --rerun` with [arguments built from the attempt](interfaces.md#io-06-regression-tests). These points shaped it.

| Observation | Consequence |
|---|---|
| `kirimasim-regress` runs each job in a session of its own and ends them one after the other after a signal | A stop waits for the tool itself, up to 10 seconds plus the grace period and 6 seconds for each running job. If the tool had to be killed, the end stays unconfirmed |
| It prints its progress while it ends the jobs | The runner keeps both pipes open, also after an error in writing the logs. Closing them first would have left jobs behind |
| A stopped rerun still records the attempts that ended | Unlike other runs, a cancelled one opens its result, marked **Interrupted** |
| `regression.json` names no hash of `results.jsonl` | The completion record adds `attemptsSha256` |
| The SHA-256 of `plan.json` is the digest of the plan | A plan of another run is refused before the dialog |
| The scripts of a plan start in its root, and the rerun can lie outside it | **Go to Source** also looks there |
| Every rerun writes a directory named `regression` | The view adds the first 12 characters of the run and **repeats …** |

**With the real tools on macOS.** All runs used kirimasim-regress and kirimasim 0.7.1 and left the first regression unchanged.

| Regression | Result |
|---|---|
| [A plan without a simulator](../test/fixtures/rerun), kirimasim-regress `33024fa` | The failure of seed 7 came back in attempts 1 and 2, the second with a waveform. A stop ended in about 0.4 seconds with exit code 130 and left no process |
| The FIFO of [the example](example/attempt) with a failing setting, two seeds, simulated by kirimasim | Verdicts, reasons, first errors and waveform names equal those of the command in a terminal |
| The smoke tests of kirimasim-uvm-template `30ee8b0` with a planted fault in the address check, kirimasim-regress `ee3f6af` for the regression and `33024fa` for the rerun | Both seeds of `t_bad_cmd` failed again in 81 seconds, including one build. A stop after 6 seconds ended within a second. There is no waveform before [the change in the template](https://github.com/kurochan001/kirimasim-uvm-template/issues/1). This regression records no root, so the extension asks for it |

In a first test a child process outlived the stop. `kirimasim-regress` finds the processes of a job by a variable in their environment, and macOS does not show the environment of its own programs such as `sleep`. A child in another session that runs such a program therefore survives a stop on macOS. That is a limit of the tool. The test now uses a Python process.

**A review before the merge found seven problems.** Each was reproduced or read in the code, corrected and given a test that fails without the correction. The first three could leave jobs running after a stop.

| Problem | Correction |
|---|---|
| The wait took the grace period from the saved regression. A longer one set later was cut off after 26 seconds | A stop also reads the settings that the tool writes into the new `regression.json`. A grace period of 40 seconds now ends after 40.6 seconds without a kill |
| The wait counted at most as many jobs as the host has processors | It counts the jobs of the tool |
| The signal went to the process group and could end the `ps` with which the tool looks for the rest of a job. In 4 of 16 stops a job stayed | Only the tool gets the signal |
| A crash of the tool looked like a failed attempt | A warning says that jobs may still be running (`jobsMayRemain`) |
| A `design.json` beside the record of a rerun ended with an internal error | The operation is compared first |
| With the directory of the regression as the workspace folder, the new run went into it | The preview is refused |
| The new regression opened without a check of its `results.jsonl` | Its hash is compared too |

`./check.sh` passed with 420 Python tests, 132 TypeScript tests, 706 messages and 55 package keys. The desktop suite passed 87 trusted checks, the generated UVM project and Restricted Mode with VS Code 1.151.1 and 1.90.0, kirimasim 0.7.1 and the UVM template, once more with the real kirimasim-regress. WSL2 and Remote SSH were not tested.

### Presets 2 and 3 ask for the digest of the simulator (V2)

kirimasim [0.7.2](https://github.com/kurochan001/kirimasim/releases/tag/v0.7.2) is the first release with `--wave-digest=sha256`. On 2026-12-25 [presets 2 and 3](reference.md#files-of-a-run) began to request it, so the simulator itself identifies the waveform. Before, only the extension read its hash, after the simulator had ended.

| Point | Decision |
|---|---|
| kirimasim 0.7.1 ends with `unknown option` | The setting `kirimasim.waveformDigest`, on by default, turns the request off. After a refusal the notification offers **Open Setting** |
| The version of the tool is known only from its result | The extension does not start the tool just to ask. The dialog keeps showing the exact arguments |
| Runs recorded without the option | They open as before, with the hash read at completion |
| The option in another place, or twice | The record does not match a run of the extension. Its result stays closed |

**With the real tools on macOS.** [The V1 check](../scripts/check-v1.py) has a new option `--check-digest`, which needs no Surfer.

| Check | Result |
|---|---|
| V1 with `--check-extended --check-timing --check-toggle --check-stop`, kirimasim 0.7.2 (`6b29ebac3f8b`) | Passed. This was the first check of the extension with 0.7.2 |
| `--check-digest` with kirimasim 0.7.1, 0.7.2 and a build after 0.7.3 | 0.7.1 was recognized as too old. The other two identified their VCD and FST |
| [Waveforms in Surfer](../scripts/check-waveforms.py) 0.7.0 with kirimasim 0.7.1 and 0.7.2 | Passed with both, eight windows each |
| [U0](../scripts/check-unr.py) with kirimasim 0.7.2 and kirimasim-unr `d7987d8` | One HIT, one MISS and two NOT_RUN verdicts |

`./check.sh` passed with 422 Python tests, 132 TypeScript tests, 708 messages and 56 package keys. The desktop suite passed its 89 steps with VS Code 1.151.1 and kirimasim 0.7.2, and with VS Code 1.90.0 and kirimasim 0.7.1. A first run with 1.151.1 passed every check, but its window [stayed open](../HANDOFF.md#known-limitations). WSL2 and Remote SSH were not tested.

### Line directives in included files (T09)

Until 2026-12-25 the reader searched only the selected sources for `` `line ``. With kirimasim 0.7.1 and 0.7.2, a file starting with `` `line 4 "alias.sv" 0 `` and included by `alias.sv` gave its `$error` the position `alias.sv` line 4. **First error** then opened an unrelated `$finish`. [The search](interfaces.md#5-mapping-sources-signals-and-time) now follows the include files of every selected source, and also those of a file named by the first error of a regression.

| Observed with kirimasim 0.7.2 | Rule of the reader |
|---|---|
| A quoted name is searched only beside the file that contains the `` `include ``, not in the working directory | The same |
| If that file is a symbolic link, the directory of the real file counts | The same |
| An absolute name works | Followed inside the workspace folder |
| A macro can supply the name | Not followed, and [documented](../README.md#opening-rtl-from-coverage) |

The run record does not list the included files, so they are searched as they are when you open the first source.

[The V1 check](../scripts/check-v1.py) runs the example above and expects the refusal. It passed with 0.7.1 and 0.7.2, and failed with the earlier reader. The new cases of the [reader tests](../tests/test_source_table.py) cover nested includes, a cycle, a missing file, a directory, a name that is not UTF-8, a file outside the folder and a macro name. The [desktop suite](../test/vscode/suite.ts) repeats the refusal for a first error and a definition.

`./check.sh` passed with 424 Python tests and 132 TypeScript tests. The desktop suite passed its 89 steps with VS Code 1.151.1 and kirimasim 0.7.2, and with VS Code 1.90.0 and kirimasim 0.7.1. All of this ran on macOS only.

### Many small designs through the path of the extension

On 2026-12-25 every third `.sv` file of kirimasim's own tests went through the [runner](../service/kirimasim_reader/execution.py) and the [reader](../service/kirimasim_reader/server.py) on macOS. The simulator was a local development build based on [`98338a64a`](https://github.com/kurochan001/kirimasim/commit/98338a64a). VS Code itself was not started, and no code changed.

| Step | Result |
|---|---|
| 9,038 files | 8,533 could be inspected alone. The others need other files, hold no module or contain intended errors |
| One inspection with schematics and three simulations for each, with presets 1, 2 or 3, and 4 | All records, results, logs and simulator digests matched. Simulations that ended with an error, at a limit or after the timeout of 10 seconds opened with that end |
| Every row of coverage and hierarchy | Each offered position lies in its source |
| Refusals | Two files with a `` `line `` directive, as intended, and one whose top module has an escaped name, which the extension [does not accept](../README.md#run-options-and-cancellation) |
| 1,104 distinct schematics from every fifth file | 56 exceed the limit of the view. elkjs placed the other 1,048 without an overlap or a missing line |

The slowest layout took 4.5 seconds on a busy machine, for 28 nodes with 672 edges. It runs beside the page and can be cancelled.

### Vectors in the traces of the native checker (T27)

The native checker now writes a signal wider than one bit as a string of binary digits and lists the ranges in `signals`. The reader accepted only the integers 0 and 1. For any design with a vector it therefore showed **evidence unverified** and no trace, even for its own runs. The verdicts were never affected.

| Entry of the report | Now |
|---|---|
| `signals` with `trace` | [Checked against each other](interfaces.md#io-03-formal-verification). The table of samples shows the declared ranges, and values wider than eight bits in hexadecimal |
| `reset_pulses`, `unknown_reads` | Named below the table. A faulty entry marks the evidence as unverified |
| `antecedent` | Shown in the details. If it was not reached, a bounded pass gets the warning `ANTECEDENT_NOT_REACHED` |
| `reason`, `checked_samples`, `clock`, `clocks`, `stop_reason` | Shown in the details or in **Runs** |
| A trace above 512 KiB | Left out with `TRACE_OMITTED`. Before, the details of an item above 1 MiB did not open |

All of this ran on macOS on 2026-12-25 with a build of kirimasim-formal-native from the same day (SHA-256 `136c8e3a…`).

- The checker's own tests wrote 852 reports. The reader opened all of them and showed all 7,750 witnesses.
- [The check with real tools](../scripts/check-formal.py) has a new design with vectors, [budget.sv](../test/fixtures/formal/budget.sv). Both checkers reach the same samples in it. [formal-vectors.json](example/formal-vectors.json) is its native report.
- `kirimasim-unr analyze` ran once on a small design with a vector as input and as state. Both checkers reached the point at sample 2, and the reader confirmed both replays at 25 ns with kirimasim 0.7.2.
- `./check.sh` passed with 426 Python tests and 133 TypeScript tests. The desktop suite passed its 90 steps with VS Code 1.151.1 and kirimasim 0.7.2, and with VS Code 1.90.0 and kirimasim 0.7.1. The machine was very busy, and no window closed by itself after its checks had passed. The runner stopped them after three minutes, reported a failure and did not open the generated UVM project. [The next change](#names-of-properties-in-generate-blocks-ui-09) repeated both runs.

### Names of properties in generate blocks (UI-09)

The native checker names a property in a generate block or an instance by its path below the formal top, for example `slot[0].cp_goal`. The comparison looked only at the last part of the simulator's name, here `cp_goal`, and reported a mismatch between the two. The full name now has to [end with the label](interfaces.md#4-proposed-internal-protocol-between-the-extension-and-the-python-service), part by part. `slot[1].cp_goal` and `my_slot[0].cp_goal` still differ from `slot[0].cp_goal`, and such a pair stays "provenance unverified" as before.

`kirimasim-unr analyze` ran on such a design with kirimasim 0.7.2. The reader confirmed the replays of the native checker for both properties. InFormal does not accept them, and `analyze` recorded that as an error of this checker.

**The test runner.** On a busy Mac the main process of VS Code stayed for minutes after the extension host had ended with code 0. A sample of the process shows its main thread in the shutdown of Electron, waiting for an answer of the system. The [runner](../test/vscode/run.ts) waited three minutes, failed and skipped the window of the generated UVM project. It now stops such a process 20 seconds after the extension host has ended and takes the result from the report.

| Check on macOS, 2026-12-25 | Result |
|---|---|
| Restricted Mode six times | Passed. The process stayed each time, and a run took 23 seconds |
| A suite that fails | The runner fails |
| VS Code 1.151.1 with kirimasim 0.7.2, and 1.90.0 with 0.7.1 | 90 steps passed in each, and the generated project of UVM template `30ee8b0` opened in its own window |
| `npm test` | 133 tests passed |

### Lines, branches and toggles of UNR plans (IO-04, UI-09)

kirimasim-unr accepts points of code coverage in its plans. Such a point has `label: null` and one `count` instead of attempts and successes. The reader refused every output that contained one. It now [checks and shows them](interfaces.md#io-04-unr), confirms their replays by the count of the point itself, and compares them with the lines and branches of the simulation. The rules for cover properties are unchanged, and the scan that the extension starts still refuses a run with code coverage.

The comparison had one more gap. It refused all lines and branches of a simulation. It now accepts them, and its list offers those that an open UNR result can match.

| Check on macOS, 2026-12-25 | Result |
|---|---|
| All 18 plans in the documents of kirimasim-unr `cf3d3e5`, each with `scan` and with `analyze` but without proofs, using kirimasim 0.7.2 | Every output opens, and all replays are confirmed. Before, the ten outputs with code coverage were refused |
| A scan with an unmeasured line, a line that does not exist and an expression that was not collected | Opens with `UNSUPPORTED` and `MAPPING_ERROR` and without counts |
| `./check.sh` | 428 Python tests and 135 TypeScript tests passed |
| Desktop suite with VS Code 1.151.1 and kirimasim 0.7.2, and with 1.90.0 and 0.7.1 | 92 steps passed in each, with a new one for this comparison |
| [The U0 check](../scripts/check-unr.py) with the same kirimasim-unr | Passed as before |

Outputs with proofs were not tried, since the proof tools are not installed here. The reader refuses `UNREACHABLE` points until V4.

### Signals with toggle coverage (IO-05, T14)

V1 checked the toggle rows of a coverage file and left them out. The file has two rows for each bit, so a list of them would bury the lines and branches. The reader now makes [one item of each declared signal](interfaces.md#io-05-hierarchy-and-coverage) in a list of its own. [Toggle coverage](../README.md#toggle-coverage) shows what it looks like. A rise or fall in a UNR result can also be compared with the bit of its signal.

| Check on macOS, 2026-12-25 | Result |
|---|---|
| 2,237 designs of kirimasim's own tests and benchmarks with all kinds of code coverage, kirimasim 0.7.2 | 1,697 wrote a coverage file, and all of them open. The 404,546 toggle rows became 16,802 signals, and each row can be rebuilt from its signal |
| A file of 48 MB with 500,000 toggle rows | Opens in 3.6 s of CPU time instead of 3.0 s, with 441 MiB instead of 423 MiB |
| The toggle, line and branch points of four analyses by kirimasim-unr | Each of the 17 points matches exactly one measurement of its simulation |
| `./check.sh`, `check-v1.py` with `--check-toggle`, `--check-extended` and `--check-timing`, and the desktop suite | 430 Python and 137 TypeScript tests passed. The check passed with kirimasim 0.7.1 and 0.7.2, and all 93 steps with VS Code 1.90.0 and 0.7.1 and with VS Code 1.151.1 and 0.7.2 |

### A preset with toggle coverage (RUN-01, T14)

The fifth simulation preset runs with `--code-coverage=line,branch,toggle,expression,fsm` and without a waveform. The first four keep their places and arguments. Toggles are separate because of the size of the file: with 500,000 toggle rows, that is 250,000 bits, it already has 48 MB, and the reader stops at 64 MiB unless `kirimasim.maxFileMegabytes` allows more. A run record is accepted only with exactly this list of kinds.

| Check on macOS, 2026-12-25 | Result |
|---|---|
| Twelve benchmarks of kirimasim with presets 4 and 5, one run each on a busy machine | 0.40 to 12.1 s of CPU time with preset 4. Preset 5 needed 24% and 17% more for `comb_chain` and `mem_rw`, and at most 5% more for the others |
| `./check.sh`, `check-v1.py` and the desktop suite | 430 Python and 137 TypeScript tests passed. The checker ran the preset with kirimasim 0.7.1 and 0.7.2. All 94 steps passed with VS Code 1.90.0 and 0.7.1 and with VS Code 1.151.1 and 0.7.2 |

### Counts beside the lines of a covered source (UI-06, T09)

**Go to Source** on a coverage row now also shows [the counts of that instance](../README.md#opening-rtl-from-coverage) beside every line of the file. They exist only in the read-only tab whose bytes match the hash of the run, and expire with it. The editable file never gets them.

| Decision | Reason |
|---|---|
| One instance, named on the selected line | Two instances of a module have different counts. A sum over them would hide the instance that missed a line |
| Outcomes of expressions and FSM states do not color the bar | Some of them should never occur, such as a masked operand or an illegal state |
| The first 10,000 measurements in each list of the instance, with a message if there are more | A generated source can have far more, and the views still have all of them |

| Check on macOS, 2026-12-25 | Result |
|---|---|
| Two instances of a module with different parameters, one with the escaped name `\b.x`, kirimasim 0.7.2 | The rows of each instance opened the same file with its own counts |
| A source with 12,000 statements and 24,002 measurements | Opened with counts on 5,000 lines in 0.3 s, with the message about the limit |
| `./check.sh` and the desktop suite | 430 Python and 139 TypeScript tests passed. All 94 steps passed with VS Code 1.90.0 and kirimasim 0.7.1 and with VS Code 1.151.1 and 0.7.2 |

kirimasim 0.7.2 also counts a line for each concurrent assertion and cover property, always with 0, so their declarations look unreached. Its `main` no longer does at `98338a64a`.

### Sums of each instance in the coverage view (UI-03, T14)

A design with many instances has far too many code points for one flat list. **Coverage / UNR** now starts with [a list of the instances](../README.md#viewing-coverage-v1) and what each one reached. Opening a row lists only the measurements of that instance. The list is closed at first and reads nothing until it is opened.

| Check on macOS, 2026-12-25 | Result |
|---|---|
| 1,697 coverage files from kirimasim's own tests | The sums of all 2,606 instances equal a separate count of the raw rows. The largest file has 223 instances |
| 500,000 line points in 500 instances | The sums take 0.15 s of CPU time |
| README pictures of the coverage view | Retaken in both languages with VS Code 1.151.1 and kirimasim 0.7.2 |
| One instance in several coverage files | Each file has its own row, and opening it lists the measurements of that file only |
| `./check.sh`, `check-v1.py` and the desktop suite | 431 Python and 140 TypeScript tests passed, and the CLI check with kirimasim 0.7.1 and 0.7.2. All 95 steps passed with VS Code 1.90.0 and kirimasim 0.7.1 and with VS Code 1.151.1 and 0.7.2 |
| A cover statement of an unknown kind beside code coverage | At first the sums stopped such a file from opening. No released kirimasim writes one. It now counts as unmeasured, as its counts are not read |

### Filtering coverage by what was reached (UI-03)

After the sums of the instances, the next question is what is missing. **Filter…** in **Coverage / UNR** now asks for [the state too](../README.md#viewing-coverage-v1), and **Not reached** leaves only the points that still need work. The [interfaces](interfaces.md) define it for each kind of row.

| Check on macOS, 2026-12-25 | Result |
|---|---|
| 1,697 coverage files from kirimasim's own tests | Each of the 108,402 rows has exactly one state, except default bins. The states of the code points add up to the sums of the instances |
| `./check.sh`, `check-v1.py` and the desktop suite | 432 Python and 140 TypeScript tests passed, and the CLI check with kirimasim 0.7.1 and 0.7.2. All 95 steps passed with VS Code 1.90.0 and kirimasim 0.7.1 and with VS Code 1.151.1 and 0.7.2 |

### Every place of the examples damaged once (T08)

The first version of the sums above had a defect that no test noticed, because no example had cover statements beside code coverage. [test_reader_mutations](../tests/test_reader_mutations.py) now takes the bundled examples, removes one value after another or gives it another type or an unknown word, and corrects the recorded digests. The reader may refuse the result but must not fail.

| Check on macOS, 2026-12-25 | Result |
|---|---|
| The reader of `dc0c3a3` | The test finds the unknown kind of a cover statement, and one older defect. A formal report whose trace has no objects made the whole UNR result unreadable. Now only the replay of that point stays unconfirmed |
| Random damage of several places, with 1.18 million requests over the examples and 15 real run records | No internal error with the corrected reader |
| 14,900 calls of the formatting code with answers for damaged files | No exception |
| `./check.sh` and the desktop suite | 433 Python and 140 TypeScript tests passed, and all 93 trusted steps without a UVM template, with VS Code 1.151.1 and kirimasim 0.7.2 |

### Schematics, reruns and coverage views on Ubuntu instead of WSL2 (V3, RUN-01–RUN-03, T14)

The WSL2 machine broke down on 2026-12-26, before it had answered the request in the handoff. The steps of the request ran in a container with Ubuntu 24.04.5 arm64 instead, in a virtual machine on the Mac with 6 processors, under Xvfb. The kernel was 6.8.0, with Python 3.12.3 and Node.js 24.12.0. GCC 13.3 built kirimasim's `main` at `519e542a7` there with the `release` preset. The extension was at `4236fe6`, whose code is that of `a87ab79`.

| Check, 2026-12-26 | Result |
|---|---|
| `check-v1.py` with `--check-schematic` and `--check-digest`, and with `--check-extended`, `--check-timing`, `--check-toggle` and `--check-stop` | Passed. The 4 graphs equal the saved ones, and the simulator identified its VCD and FST |
| 36 inspections with schematics | Only `holdout_waveform.sv` is refused, as expected. Apart from the paths of the files and the version of the tool, the output equals that of a macOS build at `8c3c62e21` |
| Drawing them with VS Code 1.151.1 and 1.90.0 | All 34 modules with contents are complete. The 95th percentile is 0.37 and 0.38 s, the longest 0.66 and 0.57 s |
| Desktop suite with this kirimasim, kirimasim-regress `33024fa` and UVM template `30ee8b0` | All 95 steps passed with each version. Of these, 93 are trusted, one opens the generated project in its own window and one is in Restricted Mode |
| [The steps by hand](acceptance.md#schematics-of-single-modules-p14-m1) in VS Code 1.151.1 | As described, from **Inspect Design…** to the warning after an edit on disk. **Ctrl+F** opens the search. **Tab** and **Enter** alone lead into `half[0].add` and back, and the high contrast theme shows every node and edge. Only the frame around the selected step of the path was cut off, which is corrected |

A container needs `seccomp=unconfined`, `apparmor=unconfined` and, on the host, `kernel.apparmor_restrict_unprivileged_userns=0` for the sandbox of VS Code. A build of kirimasim at the same time slowed the suite beyond its limit of 180 seconds. On its own it took about a minute.

**Not covered:** a VS Code on Windows that is connected to WSL2, and the view on x64. CI runs `./check.sh` here and all tests of kirimasim on Ubuntu 24.04 x64.

**kirimasim on Linux.** The request allowed any `main` from `138dbb2fa`. That commit needs a newer C++ library than Ubuntu 24.04 has, and several others after it do not build on Linux either. Use `c65e4384d` or later.

**On macOS.** `8c3c62e21` passed `check-v1.py --check-schematic --check-digest`, and its 36 graphs equal those of `98338a64a`, which VS Code had drawn. At `a87ab79` all 95 steps of the desktop suite passed with VS Code 1.151.1 and kirimasim 0.7.2 and with VS Code 1.90.0 and 0.7.1. The five records above that give 93 to 95 steps first called all of them trusted. That was corrected.

### Hidden Surfer windows, and Surfer on Linux (T17, MAP-04)

Surfer had never been tried with this extension on Linux. Homebrew's build of Surfer 0.7.0 for Linux arm64 now ran in the container of the previous record, with its loader path changed for Ubuntu and OpenGL in software. The first waveform check there failed at the second selection for one window. The cause affects macOS too.

**The defect.** Surfer 0.7.0 handles no message while its window is minimized or completely covered. The service gave up after five seconds, ended the link and said that the window was closed or showed another file. This happened with **Use the Open Window** whenever VS Code covered the whole Surfer window. The tests missed it, because their stand-in always answered and the windows of the waveform check did not cover each other completely on macOS.

**The correction.** The service waits for up to 60 seconds, and the extension asks after 1.5 seconds to [bring the window to the front](../README.md#using-the-same-window-again). The selection then takes effect and the link stays. Without an answer the message now gives the real reason. The [interfaces](interfaces.md#surfer-viewer) describe the rules.

| Check, 2026-12-26 | Result |
|---|---|
| [Waveform check](../scripts/check-waveforms.py) with Surfer 0.7.0 | Passed on macOS with kirimasim 0.7.2 and on Ubuntu with a build of `519e542a7`. The windows on Ubuntu had a screen of 8000 by 5000 pixels under Xvfb |
| A real Surfer hidden for about seven seconds during a second selection, without VS Code | Covered on macOS, and covered and minimized on Ubuntu. Before, the link ended after five seconds. Now the selection took effect as soon as the window was shown |
| [Step 6 by hand](acceptance.md#local-waveforms-in-surfer-t16-t17-t39) in VS Code 1.151.1 on Ubuntu | The notification, the selection and **Cancel** work as described |
| Desktop suite with real tools | All 95 steps passed on macOS with VS Code 1.151.1 and kirimasim 0.7.2 and with 1.90.0 and 0.7.1, and on Ubuntu with both versions and a build of `519e542a7` |
| `./check.sh` | 435 Python and 140 TypeScript tests, 752 messages and 56 package keys |

The stand-in can now hide its window, and the suite found two mistakes in the first version of the correction. A selection that was cancelled just before the window was shown still took effect. The service now looks before every message whether the extension is still there. The other mistake opened a new window when two dialogs asked for the linked one at the same moment.

With both suites on Ubuntu at once and a load above 60 on the Mac, one step of T16 with VS Code 1.90.0 once ran into its time limit. On its own the suite passed.

### Schematics, reruns and coverage views on WSL2 (V3, RUN-01–RUN-03, T14)

On 2026-12-26 the WSL2 machine ran again and repeated the checks that [Ubuntu had taken over](#schematics-reruns-and-coverage-views-on-ubuntu-instead-of-wsl2-v3-run-01run-03-t14). VS Code 1.151.1 on Windows 11 (build 26300) was connected with Remote-WSL 1.104.7 to Ubuntu 24.04.4 x64 under WSL2, with kernel 6.18.58.1, Python 3.12.3 and 3.14.0 and Node.js 25.2.1. Clang 20.1.8 built kirimasim's `main` at `2646d6dec` there with the `release` preset. The extension was at `d6e101d`.

| Check, 2026-12-26 | Result |
|---|---|
| Unit tests | 435 Python tests with each Python version, 140 TypeScript tests, 752 messages and 56 package keys passed |
| `check-v1.py` with `--check-schematic` and `--check-digest`, and with `--check-extended`, `--check-timing`, `--check-toggle` and `--check-stop` | Passed with each Python version. The 4 graphs equal the saved ones, all 38 nodes lead to a checked source, and the simulator identified its VCD and FST |
| Inspections with schematics, with kirimasim-tests `31fe0bc3b` | 36 succeeded. Only `holdout_waveform.sv` is refused, as expected |
| Drawing them | All 34 modules with contents are complete. The median is 11 ms, the 95th percentile 0.72 s and the longest 0.99 s, for `event_fanout` |
| Desktop suite with this kirimasim, kirimasim-regress `33024fa` and UVM template `30ee8b0` | 88 of the 95 steps passed: 86 trusted ones, the one that opens the generated project in its own window and the one in Restricted Mode. The other 7 were recorded as `skip` |
| [T21 probe](acceptance.md#t21-on-the-workspace-host) | Passed on the `wsl` host |
| [The steps by hand](acceptance.md#schematics-of-single-modules-p14-m1), done by a script | As described, with the saved example, this kirimasim and the published 0.7.3. The way back with the keyboard is long, as noted below |

The rerun of a failed attempt and the coverage views ran on WSL2 for the first time. Everything passed on the first run.

**The skipped steps** all need Surfer, which opens only from a local folder:

- V2 open only the confirmed simulation file or formal VCD in a separate viewer
- V2 verify both waveform presets before offering Surfer
- V2 a waveform digest from the simulator identifies a standalone result
- T17 and T39 reuse only the linked window of the same folder and file
- T16 review a replay at the tick of its last sample
- IO-06 the trace of a formal check opens as unverified evidence of its attempt
- IO-06 a failed attempt offers the waveform of its rerun at the first error

**The times are not those of a calm machine.** Other work used about two thirds of the processor while the modules were drawn, and nearly all of it during the desktop suite. The suite still stayed within its limits.

**The steps by hand** were not done by a person. A script sent mouse and key events through the debugging port of a separate VS Code window that was connected to WSL2, read the page and took screenshots, and Claude checked the main ones. The window had its own profile and server directory, and it used the dialogs of VS Code instead of those of Windows. A click on `held` opened line 48 of `schematic.sv`, the `always_latch`. After an edit on disk the drawing showed the warning, the source preview expired, and neither `held` nor the arrow of `half[0].add` opened anything. **Ctrl+F** opened the search, and four times **Enter** led through the four nodes and back to the first. The high contrast theme showed every node and edge. The published 0.7.3 ended with exit code 2 and the message that it has no schematics.

**Going back with the keyboard** takes longer than going in. After `half[0].add` is drawn, no element of the page has the focus. From there **Shift+Tab** reaches the path in 6 presses. **Tab** alone took 40: 6 for the nodes, 33 for the rest of the VS Code window and one for the path. Since then [**Backspace** goes back in one press](#keyboard-focus-in-schematics-v3). The frame around the selected step of the path is complete.

**Not covered then:** the [drawing times on a calm machine](#the-linux-archive-of-kirimasim-074-on-wsl2-v3) and the [layout times of P14 M0](#layout-times-of-p14-m0-on-wsl2). Both followed on 2026-12-27. VS Code 1.90 was not connected to WSL2.

**A correction.** The [record of `0802ed4`](#wsl2-checks-of-the-regression-views-and-schematics) first gave 80 trusted checks on WSL2. That number included the step in the window of the generated project, so 79 were trusted.

### Keyboard focus in schematics (V3)

On 2026-12-26 the maintainer asked for a shorter way back with the keyboard, after [the check on WSL2](#schematics-reruns-and-coverage-views-on-wsl2-v3-run-01run-03-t14) had needed 40 presses of **Tab**.

**Cause.** Each new level replaces the drawing, and the element with the focus went with it. The extension also revealed its panel again before each level, which took the focus off the page even earlier.

**Change.**

- **Backspace** goes back up one level. In the search field it still edits the text.
- After going in with the keyboard, the first node has the focus. After going back, the arrow of the instance that was left has it. If the user has moved on while the level is drawn, the focus stays where it is.
- A key that is held down counts once, so it cannot go through several levels or open the source of the node that gets the focus.
- After a click with the mouse no node gets the focus, as before.
- The extension reveals the panel only when the schematic is opened from **Design**.

| Check on WSL2, 2026-12-26 | Result |
|---|---|
| A separate VS Code 1.151.1 window with a build of kirimasim `2646d6dec`, driven by a script with mouse and key events | All 18 points passed, among them held keys, the search field, the mouse and moving to the side bar or to **Cancel** while a level is drawn |
| Unit tests | 435 Python and 141 TypeScript tests passed |
| Desktop suite with the same kirimasim, kirimasim-regress `33024fa` and UVM template `30ee8b0` | 88 of the 95 steps passed, among them the one in Restricted Mode. The 7 steps with Surfer were recorded as `skip` |

The first version changed only the page. The script showed that the focus was still lost, which led to the reveal in the extension.

**Unchanged.** The path at the top is still 6 presses of **Shift+Tab** away. **Tab** alone still goes through the rest of the VS Code window first.

**Not covered:** macOS and local Linux, where VS Code can report the focus in another order, VS Code 1.90, and a module that is large enough for **Draw Anyway**. The tests of this repository cover only the choice of the node that gets the focus. The rest was checked by the script, which is not part of the repository. The checks below closed these gaps, except for local Linux.

**On macOS** the same change passed on the same day, at `c872d40`. The macOS side had started a correction of its own, which moved the focus to the path at the top. It was dropped, because **Backspace** is shorter and the way back ends at the instance that was left.

| Check on macOS 27.3, 2026-12-26 | Result |
|---|---|
| Real windows of VS Code 1.151.1 and 1.90.0 with the saved example, driven by a separate script | Going in and back with **Enter**, **Backspace** and the path, a held **Enter**, the search field and the mouse behave as described |
| The same with a level of 516 nodes in VS Code 1.151.1 | After **Draw Anyway** the first node has the focus, and **Backspace** leads back to the arrow |
| Desktop suite | All 95 steps passed with VS Code 1.151.1 and kirimasim 0.7.2 and with VS Code 1.90.0 and 0.7.1. The step for schematics now also counts how often the panel is revealed |
| Unit tests | 435 Python and 145 TypeScript tests passed |

Four of the TypeScript tests are new. They run the real page with [a stand-in for the document](../test/page.test.ts), and three of them fail with the page before the correction.

### Schematics from the published kirimasim 0.7.4 (V3)

kirimasim [0.7.4](https://github.com/kurochan001/kirimasim/releases/tag/v0.7.4), published on 2026-12-27 from commit `52b90da9e`, is the first release with `inspect --schematic`. Until then schematics from a real kirimasim had only been checked with development builds.

**Change.** The choice in **Inspect Design…**, the message for an older kirimasim and the documents asked for a version newer than 0.7.3. They now ask for 0.7.4 or later. The README also names 0.7.4 for trying every simulation preset. It had named 0.7.1, which rejects the digest option of presets 2 and 3.

| Check on macOS 27.3 arm64, 2026-12-27, with the published archive | Result |
|---|---|
| SHA-256 of the archive | Equal to the published one, `a440bfe0eb2d…` |
| [`check-v1.py`](../scripts/check-v1.py) with all its options | Passed. The four graphs of the example equal the saved ones, and 38 nodes lead to the right source |
| Inspections with schematics of the benchmark circuits | 36 succeeded. Only `holdout_waveform.sv` is refused, as expected. Apart from the paths of the files and the version of the tool, the output equals that of the earlier development build |
| Drawing all modules of these inspections in VS Code 1.151.1 | 34 graphs drawn, and 18 modules are empty. Median 4 ms, 95th percentile 247 ms, longest 370 ms |
| Real windows of VS Code 1.151.1 and 1.90.0, driven by a script | **Inspect Design…** led to the schematic with 20 nodes and 24 edges, and `held` to its `always_latch`. After an edit on disk the schematic was withdrawn. The published 0.7.3 led to the new message |
| Desktop suite with UVM template `30ee8b0` | All 95 steps passed with VS Code 1.151.1 and with 1.90.0 |
| [`check-unr.py`](../scripts/check-unr.py) with kirimasim-unr `d7987d8` | Passed with one HIT, one MISS and two NOT_RUN reachability verdicts |
| Unit tests | 435 Python and 145 TypeScript tests passed |

**Late file notifications.** The desktop suite needed a fourth run. In the first three macOS reported file changes late, in the third by more than 39 seconds, also to a small script without the extension. Steps that wait 15 seconds for a change therefore failed, or the window reached its limit of 180 seconds. The system process `fseventsd` was using a whole processor core. After it was restarted, notifications took at most 17 ms and all steps passed.

**Not covered:** the Linux archive of 0.7.4, and with it Ubuntu and WSL2. [WSL2 followed the same day](#the-linux-archive-of-kirimasim-074-on-wsl2-v3). Both had passed with [earlier](#schematics-reruns-and-coverage-views-on-ubuntu-instead-of-wsl2-v3-run-01run-03-t14) [builds](#schematics-reruns-and-coverage-views-on-wsl2-v3-run-01run-03-t14). The script for the real windows is not part of the repository.

### The Linux archive of kirimasim 0.7.4 on WSL2 (V3)

On 2026-12-27 WSL2 repeated the checks of schematics with the published Linux archive of kirimasim 0.7.4, after [macOS had passed them](#schematics-from-the-published-kirimasim-074-v3) with its own archive. VS Code 1.151.1 on Windows 11 was connected with Remote-WSL 1.104.7 to Ubuntu 24.04.4 x64. The extension was at `1a6b6d2`. Every check passed on the first run.

| Check on WSL2, 2026-12-27, with the published archive | Result |
|---|---|
| SHA-256 and version of the archive | Equal to the published one, `202fbcab8cb9…`. It reports `kirimasim 0.7.4 (commit 52b90da9e71d)`, built with GNU 13.3.0 |
| Unit tests | 435 Python tests with Python 3.14.0 and 145 TypeScript tests passed |
| [`check-v1.py`](../scripts/check-v1.py) with all its options | Passed with Python 3.12.3 and 3.14.0. The 4 graphs equal the saved ones, 38 nodes lead to a checked source, and the simulator identified its VCD and FST |
| [`check-unr.py`](../scripts/check-unr.py) with kirimasim-unr `cf3d3e5` | Passed with both Python versions: one HIT, one MISS and two NOT_RUN reachability verdicts |
| Inspections with schematics, with kirimasim-tests `2f12e8b` | 36 succeeded. Only `holdout_waveform.sv` is refused, as expected. Apart from the paths of the files and the version of the tool, the output equals that of the [build of `2646d6dec`](#schematics-reruns-and-coverage-views-on-wsl2-v3-run-01run-03-t14) |
| Drawing all modules of these inspections | All 34 modules with contents are complete, and 18 are empty |
| Desktop suite with kirimasim-regress `33024fa` and UVM template `30ee8b0` | 88 of the 95 steps passed, and the 7 steps with Surfer were recorded as `skip` |
| [The steps for schematics](acceptance.md#schematics-of-single-modules-p14-m1), done by a script in a window connected to WSL2 | As described. In the English display, **Inspect Design…** offers schematics with `kirimasim 0.7.4 or later`, and the published 0.7.3 leads to `Use 0.7.4 or later, or inspect the hierarchy only.` The 18 checks of the keyboard passed too |

The script could not read which line a click on `held` had opened. The screenshot shows line 48, the `always_latch`.

**Drawing times.** Between 72 and 80 % of the processor was in use while these modules were drawn. The median was 12 ms, the 95th percentile 700 ms and the longest 736 ms, for `event_fanout`. Earlier that morning the same graphs, from the inspections of the build of `2646d6dec`, took 6, 360 and 544 ms. WSL2 was idle then, but the load on the Windows side was not recorded. A sample half a minute later showed 5 to 13 % for the whole computer, which includes the next measurement and the sampling itself. That run is therefore preliminary.

**Drawing times on a calm machine.** On the afternoon of 2026-12-27 the graphs of 0.7.4 were drawn four more times, with the extension at `93bfc29`. The load of the whole computer, an AMD Ryzen 9 7950X with 32 logical processors, was sampled every second. Before each run it was about 6 %, nearly all of it from programs on the Windows side. Each run drew all 34 modules, and `event_fanout` took longest.

| Run | Highest load in one second | Median | 95th percentile | Longest |
|---|---|---|---|---|
| 1 | 30.5 % | 7 ms | 355 ms | 567 ms |
| 2 | 33.5 % | 6 ms | 345 ms | 550 ms |
| 3 | 26.0 % | 6 ms | 336 ms | 557 ms |
| 4 | 26.1 % | 7 ms | 345 ms | 558 ms |

The four runs agree with each other and with the preliminary one. A limit of 30 %, set beforehand to detect other work, was exceeded in runs 1 and 2. In every run the highest load came six to seven seconds after the start, so it very likely comes from the test window itself. All four are therefore given here.

**Not covered:** Ubuntu with 0.7.4, and VS Code 1.90 connected to WSL2. The script for the real window is not part of the repository.

### The package of 0.1.0

On 2026-12-27 the maintainer decided to publish the first release, 0.1.0, as a VSIX on GitHub only. The Marketplace waits for a publisher account and a final icon.

**How it is built.** `npm run package` compiles the extension and runs [package.py](../scripts/package.py), which writes the archive and its manifest with Python's standard library. The official tool `vsce` is not a dependency: its package `@vscode/vsce-sign` is under a proprietary license of Microsoft. The script names every file it takes in. It refuses a package in which the versions differ, a file named by `package.json` is missing or a path of a home directory occurs. `check.sh` builds and checks the package in memory, so CI does it on every push. The entries carry no time, so equal sources give the same digest of the contents on every host.

**What it contains.** The compiled extension, the Python service, the translations, the page of schematics, four files of elkjs with its license text, a [short page](extension-page.md) for the extension view and the [changelog](../CHANGELOG.md). Their links lead to the files of the tag `v0.1.0`. VS Code shows no SVG images from such a page, so the README itself cannot be used.

| Check on macOS 27.3 arm64, 2026-12-27 | Result |
|---|---|
| Comparison with a package that `vsce` 4.1.1 made from the same files, outside the repository | The manifest and the content types have the same elements. The files are equal, apart from those of elkjs, which that run left out |
| Desktop suite against the unpacked package, with kirimasim 0.7.4 and UVM template `30ee8b0` | All 95 steps passed with VS Code 1.151.1 and with 1.90.0 |
| The package installed with `code --install-extension` into a profile of its own, driven by a script | In both versions **Inspect Design…** with kirimasim 0.7.4 led to a schematic and to its source. The published 0.7.3 led to the message that names 0.7.4 |
| Desktop suite from the sources, first run | All 95 steps passed with 1.151.1. With 1.90.0 the step for the inspected top failed, as described below |
| Desktop suite after the correction of its helper, against the package and from the sources | All 95 steps passed in all four runs, with 1.151.1 and 1.90.0 |
| Unit tests | 435 Python and 145 TypeScript tests passed |

**The failed step.** The suite expected the details of a definition and read "This run was closed or opened again." instead. Its helper took whichever details tab was active, without checking that it belonged to the requested item. The step before leaves a closed log with exactly this text. In the extension only two commands of the user open a result again, and the step uses neither. An earlier tab is therefore the likely cause, but it was not observed: the two steps passed 60 times in each version, and the whole trusted part passed five times with 1.90.0. The helper now waits for the tab of the requested item, so a wrong text from the extension itself would still fail.

`KIRIMASIM_TEST_VSIX=<file>` lets the desktop suite test the files of a package. The compiled tests are copied beside them, and nothing else of the repository is.

**The package on WSL2.** The same day VS Code 1.151.1 on Windows 11, connected with Remote-WSL 1.104.7 to Ubuntu 24.04.4 x64, repeated the checks at `59c7fcb`. All of them passed.

| Check on Windows 11 with WSL2, 2026-12-27 | Result |
|---|---|
| `npm ci` and `./check.sh` | 435 Python tests with Python 3.14.0 and 145 TypeScript tests passed |
| `npm run package` | 74 files with contents SHA-256 `28150a0114c6…`, the same as on macOS. The file has 761,011 bytes and SHA-256 `5f22136d0e26…` |
| Desktop suite against the unpacked package, with kirimasim 0.7.4, kirimasim-regress `33024fa` and UVM template `30ee8b0` | 88 of the 95 steps passed, and the 7 steps with Surfer were recorded as `skip` |
| **Extensions → … → Install from VSIX…** in a window with a profile and server data of its own, driven by a script | The package is listed under **WSL** and enabled there, and nothing was installed on the Windows side. **Kirimasim** appeared in the Activity Bar without a reload |
| Use of the installed package | `report.json` opened with `cp_10` COVERED at sample 2 and `cp_11` NOT_REACHED. **Inspect Design…** with **Hierarchy and schematics** led to a schematic with 20 nodes and 24 edges. A click on `held` opened line 48 of `schematic.sv` |

**A first run out of time.** The trusted part of the suite first stopped at its limit of 180 s. 72 steps had passed and none had failed. The next one, the T14 run with expression and FSM coverage, had not finished. Two later runs of this part passed. One took 123 s while other builds kept the computer 93 to 100 % busy, and one took 77 s at 30 to 43 %. In the first run it was 96 to 99 % busy. The load slows the suite down, but it does not fully explain the first run, and the cause was not found. Another attempt between the two ended before its window had started. Shortly afterwards the disk of WSL2 was full, which may be the reason.

**The picture on the extension page** is missing until the tag `v0.1.0` exists, because its address names that tag. The same address with `main` returns the picture, and every file that the page and the changelog link to is in the repository.

**The package through Remote SSH.** Later that day the package was installed on an SSH host. It was the file built at `59c7fcb`, and its contents are the same at `a3c42a1`. The release did not exist yet, so its download was not tested. VS Code 1.151.1 on Windows 11 connected with Remote SSH 0.128.0 to WSL2 on the same computer, with [a server, a key and a profile made only for this check](#the-word-specification-and-remote-ssh-from-windows-11-v2-v3-and-u3). A script did the steps, and all of them passed.

| Check over Remote SSH | Result |
|---|---|
| **Install from VSIX…** with the file on the Windows side | The dialog starts with the files of the host. **Show Local** leads to those of Windows. The extension was installed on the host and is listed under **SSH**. Nothing was installed on the Windows side, and **Kirimasim** appeared in the Activity Bar without a reload |
| Use of the installed package with kirimasim 0.7.4 | `report.json` opened. **Inspect Design…** led to the schematic with 20 nodes and 24 edges, and a click on `held` to line 48 of `schematic.sv` |
| Closing the window and opening it again | The extension was still there and opened `report.json` |
| Uninstalling, then a reload | **Kirimasim** was gone |
| `code --install-extension` in the terminal of the host, with the file on the host | The extension was installed on the host and worked at once |

With the default settings of VS Code, a window connected to WSL2 shows the same dialog with **Show Local**. There too the package was installed with `code --install-extension` in the terminal of WSL2. In the SSH window, the setting `files.simpleDialog.enable` let the script use the dialog for Windows files. By default that second dialog should be the one of Windows, which was not opened.

Such a window can also open a terminal of Windows, marked **Local**. The `code` there is not the one of the host.

**Published.** [Release 0.1.0](https://github.com/kurochan001/kirimasim-vscode/releases/tag/v0.1.0) followed on 2026-12-27 at 13:02 Japan time, after CI had passed on Ubuntu and macOS. The tag `v0.1.0` names `4330615`. The VSIX is the file tested on macOS, with 759,209 bytes and SHA-256 `80f95d817b8a…`. A package built from the tag is identical to it.

| Check of the published files on macOS, without signing in | Result |
|---|---|
| Download of both files | `kirimasim-vscode-0.1.0-SHA256SUMS` matches the VSIX |
| The downloaded package installed in VS Code 1.151.1 and 1.90.0 and driven by a script with kirimasim 0.7.4 | **Inspect Design…** led to the schematic and to its source in both |
| The 20 addresses in the extension page, the changelog and the release notes | All of them answer. The picture of the extension page is there now |

**The published file on WSL2 and over Remote SSH.** On the same afternoon the downloaded VSIX was installed from Windows 11 in a window connected to WSL2 and in one over Remote SSH. VS Code, both extensions for the connection and the SSH host on the same computer were those named above. Each window had a profile and server data of its own, and a script did the steps with kirimasim 0.7.4. All of them passed in both windows.

| Check of the published file from Windows 11, over WSL2 and over Remote SSH | Result |
|---|---|
| Download with `curl`, once on Windows and once in WSL2, without signing in | Both copies match `kirimasim-vscode-0.1.0-SHA256SUMS`. The copy on Windows then got the mark `ZoneId=3`, which browsers leave on a download |
| Comparison with the package built on WSL2 | All 74 files in it are the same. Only the compressed size differs |
| **Install from VSIX…**, then **Show Local** and the copy on Windows | The extension was installed on the side of WSL2 or SSH and not on Windows. **Kirimasim** appeared without a reload |
| Use of the installed extension | `report.json` opened. **Inspect Design…** led to the schematic with 20 nodes and 24 edges, and a click on `held` to line 48 of `schematic.sv` |
| Uninstalling, then a reload | **Kirimasim** was gone |
| `code --install-extension` with the other copy, in the terminal of WSL2 or of the SSH host | The extension worked at once and opened `report.json`. The installed files equal those of the package, except for the entry `__metadata` that VS Code adds to `package.json` |

As before, `files.simpleDialog.enable` let the script select the file on Windows.

**Not covered yet:** a download with a browser, the file dialog of Windows, and an SSH host on another computer.

### The Word specification and Remote SSH from Windows 11 (V2, V3 and U3)

On 2026-12-27 two checks that had stayed open were done at `db511af`, on Windows 11 with WSL2. No source was changed.

**The specification in Word.** The project came from UVM template `3d81400`, and `30ee8b0` gives the same file: 23,883 bytes, SHA-256 `a04ada6ce831…`. Word for Microsoft 365, version 16.0.20729, opened it on Windows 11.

| Check | Result |
|---|---|
| Word driven by a script, with repair and messages turned off | It opened the file, both from the disk of Windows and from WSL2 through `\\wsl.localhost`. The path contained Japanese characters, a space and an apostrophe |
| Three damaged copies, opened in the same way | Word refused each one, so this check can fail |
| All four pages, exported by Word as a PDF | The headings, the table of contents, the page numbers and all nine tables are there. In the register table the heading `Access` breaks into two lines, because its column is narrow |
| The file in WSL2 opened from Windows as with a double-click | Word shows it in Protected View and offers no repair. After **Enable Editing**, here done by a script, a sentence was added and saved. The file in WSL2 contained it |
| **New UVM Project**, then **DUT specification (Word)** in **Project**, in a window over WSL2 and in one over Remote SSH | Explorer selects `my_dma_spec.docx`. No tab opens and no message appears. Both files equal the one above |

**V2 and the schematics over Remote SSH.** VS Code 1.151.1 on Windows 11 connected with Remote SSH 0.128.0 to Ubuntu 24.04.4 x64. That was WSL2 on the same computer, over loopback. The SSH server, its key, the server files of VS Code and the profile existed only for this check, and the usual SSH files were the same before and after. The extension host reported `ssh-remote`. kirimasim was the published Linux archive of 0.7.4.

| Check over Remote SSH | Result |
|---|---|
| Desktop suite with kirimasim-regress `33024fa` and UVM template `30ee8b0` | 88 of the 95 steps passed, among them Restricted Mode and the generated project. The 7 steps with Surfer were recorded as `skip` |
| [T21](acceptance.md#t21-on-the-workspace-host) | Passed with `remote_a` and `remote_b` |
| Drawing all modules of the 36 inspections with schematics | All 34 modules with contents are complete, and 18 are empty |
| [The steps for schematics](acceptance.md#schematics-of-single-modules-p14-m1), done by a script | As described, including the message for the published 0.7.3. The 18 checks of the keyboard passed too |

Here too the script could not read which line a click on `held` had opened. The screenshot shows line 48, the `always_latch`.

**Restricted Mode needed another connection setting.** Its test window did not connect at first, with a limit of 17 s and again with 92 s. On Windows, Remote SSH opens its connection in a terminal by default. The log of the window shows that VS Code asked whether to trust the folder at that moment, and test windows refuse every dialog. With `remote.SSH.useLocalServer` set to `true`, which needs no terminal, the step passed. The extension had not started in the windows that failed.

**Not covered:** a second computer, a connection that drops, the formal checkers and a scan with a real kirimasim-unr over Remote SSH. The suite uses stand-ins for the last two. Earlier records cover [dropped connections](#ssh-reconnection-after-a-stop-request-t37-and-env-05) and [the real tools](#formal-verification-and-u0-over-remote-ssh-t02-t21-and-t38). In a local window **DUT specification (Word)** opens the application of the system, and that click has not been tried. The times of drawing are not given, because other builds were running.

### Layout times of P14 M0 on WSL2

On 2026-12-27 WSL2 measured the layout times that P14 M0 asks of a second host. The prototype was that of the branch `p14-m0` at `68d136c`, with Node.js 25.2.1 and elkjs 0.12.2 on an AMD Ryzen 9 7950X. Every fifth graph of the prepared inputs was laid out, 438 in all.

| Times in milliseconds | Median | 95th percentile | Maximum | Failed graphs |
|---|---:|---:|---:|---:|
| Brandes–Köpf, every job | 3.8 | 891 | 3,318 | 0 |
| Network simplex, every job | 3.7 | 4,978 | 52,686 | 23 |

The 7 modules of Ibex among them took at most 151 ms each with Brandes–Köpf, the placement in use. Of the 23 failures 22 reached the limit of 60 s, and one exceeded the call stack. On graphs that can be identified on both hosts, WSL2 needed about 1.8 times as long as Chrome on the Apple M5 Max. The targets of M0 were decided on macOS, so this result does not change them.

The graphs ran in 16 parts, and none had to be repeated because of other work. The whole computer was at most 13.9 % busy, including the measurement and about 6 % that programs on the Windows side used beforehand. The [table and the conditions](https://github.com/kurochan001/kirimasim-vscode/blob/p14-m0/prototype/p14-m0/README.md#result-on-wsl2-2026-12-27) and the raw numbers are on that branch. The [note of kirimasim](https://github.com/kurochan001/kirimasim/blob/main/docs/notes/p14-m0-measurements.md#on-wsl2) holds the summary since [`a6631cf26`](https://github.com/kurochan001/kirimasim/commit/a6631cf26429c9c03a4b57982497c934baa89bfd).

### The schematic of a SPICE netlist (S2)

On 2026-12-27 the maintainer approved the specification of [S2](spice.md#stages), after K1 had added `kirimaspice inspect`. The extension now [draws the circuit of a netlist](../README.md#drawing-a-spice-netlist-s2). The placement is that of the [prototype S0](spice-s0.md#schematics), written anew for the page of the extension.

**Two points differ from the plan of 2026-12-25.** The answer of `inspect` is not stored in `runs/`, because nothing refers to it later. And a bulk that is tied to the wrong rail is drawn. The first rule left out every bulk at a supply or ground, which hid such mistakes.

| Check on macOS 27.3 with an Apple M5 Max | Result |
|---|---|
| `npm test` with Node.js 26.13.1 | 170 tests passed, 25 of them new |
| Python tests with Python 3.14.7 | 449 tests passed, 14 of them new |
| `scripts/check-spice.py` with a kirimaspice built at `97380e4` | The five fixtures equal its output |
| All netlists of the examples and tests of kirimaspice and of this repository, 89 files | 91 levels with 2,895 elements drawn, and every one agrees with its netlist. Nothing covers a symbol or a wire. A wire crosses a name once. The median layout took 6 ms, the 95th percentile 322 ms and the longest 1.0 s |
| Left out of these | Two meshes of 926 and 2,966 elements, for which the extension asks first, and one template that is no netlist |
| The page in Chrome 159 without a window, with the real service and kirimaspice, in English and Japanese and in light, dark and high contrast colors | Opening, refusing the program, selections in both directions, the table, a body and back, unsaved edits, updates at a save, an error and its correction, a change on disk, a library outside the folder, an old kirimaspice, CR LF, a byte order mark, names in Japanese and 1,401 elements after the question, all as specified |
| Desktop suite with VS Code 1.151.1 and a stand-in for kirimaspice, on 2026-12-28 | All 95 steps passed, among them the new step for SPICE netlists and Restricted Mode |
| The highlighting, with the tokenizer of VS Code | A netlist with quoted expressions, comments, continuation lines and a `.control` block is colored as intended |

**A real kirimaspice inside VS Code, on 2026-12-28.** The program was version 0.0.4, built from its tag. A script worked with the mouse and the keyboard in ordinary windows of VS Code 1.151.1 and 1.90.0 on the same Mac, in a folder with a blank and Japanese letters in its name.

| Check in both versions of VS Code | Result |
|---|---|
| [The five steps](acceptance.md#schematics-of-spice-netlists-s2) | Passed. After a save the new drawing was there within 0.8 s |
| The question before the first start | It names the folder, the netlist, the program, its SHA-256 and the arguments. **Cancel** draws nothing. Later netlists and saves of the same folder ask no more |
| `kirimasim.spicePath` | An empty setting finds the program in `PATH`. Without one there, with a wrong path and with version 0.0.3, a message says what to do |
| Libraries | A `.lib` inside the folder opens. One outside is only named, and opens after its folder is in `kirimasim.spiceLibraryFolders` |
| Circuits with 294, 494 and 604 elements | Drawn 0.8 to 2.2 s after the command. The extension asks before the last one. While zooming and moving, the median frame took 16.7 ms |
| Desktop suite with the stand-in | All 95 steps and Restricted Mode passed |

**Two defects were found and corrected.** The header of the page did not wrap, so in a panel of 545 pixels or less buttons lay outside it. The schematic of RTL had the same defect at 290 pixels, but not at 390. And a click on the drawing put a frame around it. Every button can now be reached from 1,090 down to 290 pixels.

**Not run:** the desktop suite on Linux and WSL2 and over Remote SSH, and other SPICE extensions beside this one.

### Moving the symbols of a SPICE schematic (S7a)

On 2026-12-28 the maintainer approved the specification of [S7](spice.md#drawing-a-circuit). Its first part lets you [move, rotate and mirror the symbols](../README.md#moving-the-symbols-s7a) of a schematic. The places are in [a file beside the netlist](interfaces.md#spice-netlists).

**The wires come from a router of our own.** elkjs places symbols and wires together and cannot route around symbols that have to stay where they are. The [new router](../media/spice/route.js) looks for the shortest way on the grid and counts bends, crossings and closeness to other wires as extra length. It stops after a fixed amount of work and not after a time, so the same places always give the same drawing. The automatic drawing still comes from elkjs.

| Check on macOS 27.3, Apple M5 Max | Result |
|---|---|
| `npm test` with Node.js 26.13.1 | 191 tests passed, 21 of them new |
| Python tests with Python 3.14.7 | 449 passed |
| The 91 levels of the check of [S2](#the-schematic-of-a-spice-netlist-s2), drawn from the places of the automatic drawing | All agree with their netlists, and nothing covers a symbol. 834 crossings, against 782 of elkjs. 14 of 1,443 nets are named instead of wired |
| The same levels after 910 random moves, turns and mirrorings | All agree with their netlists, and nothing covers a symbol. 166 of 14,430 nets are named, and wires strike through 6 of 14,156 names. The time was 1 ms in the median and 2.4 s at most, for a mesh of 182 elements |
| The page in Chrome 159 without a window, with the real service and kirimaspice 0.0.4 | Dragging, the keys, undo and redo, a refused and an accepted question, subcircuits, ports, a new element, a file that cannot be written and one replaced by a link behaved as specified. With 482 elements, a step took 0.16 to 0.27 s. All buttons can be reached from 1,090 down to 290 pixels |
| Desktop suite with VS Code 1.151.1 and a stand-in for kirimaspice | All 96 steps passed, among them the new one for moving, and Restricted Mode |

**One existing test was changed.** The placement test of S2 read the position of a symbol from its corner. A symbol is now described from its middle, so that it can be turned, and the test reads that. What it expects is the same.

**Not run:** the [steps for moving](acceptance.md#schematics-of-spice-netlists-s2) by hand inside VS Code, VS Code 1.90, Linux, WSL2 and Remote SSH.

### Waveforms and figures of UVM template regressions (IO-06)

On 2026-12-28 the extension was tried with a real `dv.py regress --wave-rerun`. The template can do this since [`364f9b1`](https://github.com/kurochan001/kirimasim-uvm-template/commit/364f9b1), after [its issue 1](https://github.com/kurochan001/kirimasim-uvm-template/issues/1). The option runs each failed simulation job again with waveforms and counts it once.

**The extension reported a conflict that did not exist.** It counted both runs of a job, found 20 where `summary.json` says 11, and showed **Conflicting summary**. It now counts the first runs only.

| Also new | Content |
|---|---|
| **Runs** | The simulations that passed, the answers of the formal checks and the coverage of each build, as `summary.json` gives them. No row repeats these figures, so they are not checked |
| Order of the items | Failed ones stand first, and those that a tag does not select stand last. In the real regression 108 names stood before the four failures |
| Details of a failed attempt | Each simulation that failed, with the reason and the command that repeats it. A job can run several tests |

| Check on macOS, with template `7343582`, kirimasim-regress `ee3f6af` and a planted fault in the CRC | Result |
|---|---|
| The tag `smoke` with `--wave-rerun` | 20 attempts open without a conflict: 2 passed, and 9 failed twice. All 9 waveforms are offered on both attempts, with the time of the first error |
| **Rerun Failed Attempt…** on `t_bad_cmd` in a window of VS Code 1.151.1, with kirimasim 0.7.5 | Both seeds failed again after 136 s on a busy machine, and the new second attempts have their `waves.fst`. This regression names no root, so the extension asked for it |
| Four older regressions of the template, with 11 to 252 attempts | Open without a conflict, now with their figures |

**Not covered:** a second run that passes, except in the reader tests, and the waveforms in a real Surfer.

### kirimasim 0.7.5 and the names of bins (T14)

kirimasim [0.7.5](https://github.com/kurochan001/kirimasim/releases/tag/v0.7.5) was published on 2026-12-28 from commit `632a8c0b9`. Its coverage file names every bin, for example `mid[4]`, `there_back[READ=>WRITE]` or `<low,auto[IDLE]>` for a pair in a cross. **Coverage / UNR** now shows the name before the number. Files of earlier versions show the number alone, as before.

| Check on macOS 27.3 arm64 with the published archive | Result |
|---|---|
| SHA-256 of the archive | Equal to the published one, `e32866cd3041…` |
| [`check-v1.py`](../scripts/check-v1.py) with all its options | Passed. It also compares the names of 11 bins now. With 0.7.4 it passes without them |
| A covergroup that extends another one, replaces a coverpoint and crosses the rest, and one without a point | All 61 bins open with their names |
| Inspections with schematics of the benchmark circuits | 36 succeeded and equal those of 0.7.4, apart from the paths and the version. `holdout_waveform.sv` is refused as before. All 34 modules with contents were drawn |
| Real windows of VS Code 1.151.1 and 1.90.0, driven by a script | The steps for schematics passed, as with 0.7.4 |
| Desktop suite with UVM template `30ee8b0` | All 95 steps and Restricted Mode passed with VS Code 1.151.1 and with 1.90.0 |
| [`check-unr.py`](../scripts/check-unr.py) with kirimasim-unr `d7987d8` | Passed with one HIT, one MISS and two NOT_RUN reachability verdicts |

**Not covered:** the Linux archive of 0.7.5, and with it Ubuntu and WSL2.

### Coverage goals and reruns in a comparison (IO-06)

On 2026-12-28 **Regression** began to list the rows of `coverage` and `diagnostics` in the output of `kirimasim-regress diff`. They were only counted since [issue 5](#failure-groups-comparisons-and-bisections-io-06). The format is that of kirimasim-regress `33024fa`. Files from before `bd6f010` have no `sources` in a code goal and open as well.

| Part | Change |
|---|---|
| [Reader](../service/kirimasim_reader/analyses.py) | Two more lists, `diffGoals` and `diffReruns`. It sorts a goal by its two recorded states and takes over the judgement on comparability |
| [Views](../src/analyses.ts) | One group for each sort of goal and rerun. The details show both sides in a table. A rerun opens its attempt in the open regression |
| [Example](example/analyses/coverage-diff.json) | The unchanged output of the tool for two regressions of a small FIFO. kirimasim 0.7.5 measured the coverage. Only the test with the rerun is a script without a simulator |

| Check on macOS | Result |
|---|---|
| Reader tests | Every sort of goal and rerun, percentages with decimals, two simulators for one goal, and nine contradictions and wrong types that are refused with the field at fault |
| Desktop suite with kirimasim 0.7.5, on VS Code 1.151.1 and 1.90.0 | Passed with the new steps for the example |
| Both regressions of the example in a real window | All 7 goals agree with the text that `kirimasim-regress diff` prints. The rerun opened attempt 2 in the regression `later` |

**Not covered:** Ubuntu and WSL2, and a comparison from a real project.

### SPICE schematics and kirimasim 0.7.5 on Ubuntu (S2, S7a, V3)

On 2026-12-28 the checks that Linux still lacked ran on Ubuntu 24.04.5 (arm64) in a container on a Mac, in windows of VS Code 1.151.1 and 1.90.0 under Xvfb. Nothing in the extension had to change.

| Program | Origin |
|---|---|
| kirimaspice 0.0.4 | Built from its tag `v0.0.4` with GCC 13.3.0, as its release has no binaries |
| kirimasim 0.7.5 | The published Linux archive, SHA-256 `062862099d38…`. It exists for x86-64 only and ran in the emulator QEMU |
| UVM template and kirimasim-regress | `30ee8b0` and `33024fa` |

| Check | Result |
|---|---|
| `check-spice.py` with the real kirimaspice | The output for every fixture is the one in the repository |
| [Steps of S2](acceptance.md#schematics-of-spice-netlists-s2), with real clicks on the buttons and the drawing | Passed in both versions of VS Code. Also passed: a Japanese file name with a blank, `.lib` inside and outside the folder, and an empty and a wrong path to kirimaspice |
| Steps of S7a, with the pointer and the keys | Passed in both versions. They passed on macOS as well, which had been open since [the implementation](#moving-the-symbols-of-a-spice-schematic-s7a) |
| [`check-v1.py`](../scripts/check-v1.py) with all its options, on Ubuntu 24.04 for x86-64 | Passed |
| Desktop suite | All 96 steps and Restricted Mode passed in both versions, and none was skipped. For Surfer the suite uses a stand-in |

**An early drag can be dropped.** On the busy machine the answer to **Cancel** once took longer than 0.7 seconds. A symbol dragged again before the first one was back returned to its place without a question. No file was written. A repetition on macOS with a delayed answer behaved the same, and the drag after it asked again. This follows from the rule that a refusal also covers what was moved while the question was open.

**Not covered:** a real computer with an x86-64 processor for the archive of 0.7.5, WSL2 and Remote SSH.

### Editing a netlist in its schematic (S7b)

The second part of [S7](spice.md#drawing-a-circuit) followed on 2026-12-28. Elements can be [added, connected, disconnected and deleted](../README.md#editing-the-netlist-s7b) in the drawing and their values edited. The changes go into the open netlist, and only into the lines concerned.

**The extension still parses no netlist.** kirimaspice reports where each name, value and element stands, and since [`1e692a9`](https://github.com/kurochan001/kirimaspice/commit/1e692a9) also where it ends. [The edits](../src/edit.ts) are made at these places. Then kirimaspice reads the changed text, and the document is edited only if its circuit is the one that was meant. A mistake of the extension or an unusual line of the netlist therefore ends with a message and not with a wrong circuit.

| Check on macOS 27.3, Apple M5 Max | Result |
|---|---|
| `npm test` with Node.js 26.13.1 | 210 tests passed, 15 of them for editing |
| Python tests with Python 3.14.7 | 458 passed |
| 7,743 random edits in 88 netlists of kirimaspice and of this repository and in 9 written for this check, with conditions, tabs, comments between continuation lines or no `.end`. The real kirimaspice read each result | Every circuit was the intended one, no comment was lost, and undoing all steps restored each text byte for byte. kirimaspice itself refused 23 further ones, for example the removal of an inductor that a `K` line still names |
| Three circuits drawn from a title and analysis lines alone: an RC low-pass filter, a CMOS inverter and an amplifier with a bipolar transistor | The transient, DC and operating point results equal those of the same netlists written by hand, to the last digit of the raw files |
| The page in Chrome 159 without a window, with the real service and kirimaspice | The [steps for editing](acceptance.md#schematics-of-spice-netlists-s2) behaved as described. So did CR LF, a byte order mark, another encoding, text typed meanwhile, undo in the editor, an edit that VS Code refuses and a kirimaspice without `--stdin`. An edit took 0.17 to 0.35 s. All buttons can be reached down to 290 pixels |
| Desktop suite with VS Code 1.151.1 and a stand-in for kirimaspice | All 97 steps passed, among them the new one for editing and the one for Restricted Mode |
| Its new step with the real kirimaspice inside VS Code 1.151.1 | Passed |

**A mistake of S7a was found and corrected.** After a move that was not saved, the first moves in a new panel were shown and not saved. The extension had kept the number of the last step of the old panel.

**Not run:** the [steps for editing](acceptance.md#schematics-of-spice-netlists-s2) by hand inside VS Code, VS Code 1.90, Linux, WSL2 and Remote SSH.

### Reports of the current native checker (IO-03, T27)

kirimasim-formal-native has changed since [the last comparison](#vectors-in-the-traces-of-the-native-checker-t27) on 2026-12-25. On 2026-12-28 the reader was brought up to its version `87a0a30`. The schema is still `kirimasim-formal/1`.

| Entry of the report | Before | Now |
|---|---|---|
| Eleven new kinds of `unknown_reads`, such as `held`, `call` or `last_writer` | The whole trace counted as unverified | A sentence of its own below the trace for each kind |
| `z` in the value of an `inout` port | The same | Shown in the trace |
| Words of a large memory that only other traces use | The same | Accepted |
| `may_be_canceled`, `high_clocks`, `balanced_clocks`, `simulation_ends`, and the `bit` of a reset pulse | Not shown | Shown below the trace |
| `skipped`, `free`, `stable`, `periods`, `imported`, `incomplete`, `delays` | Not shown, although a verdict covers less because of them | [Conditions](interfaces.md#io-03-formal-verification) in **Runs** and beside each verdict. A comparison with another result asks for them too |
| `unlabelled`, `versions` | Not shown | The position beside the property, and the versions in **Runs** |
| An entry that the reader does not know | Ignored | The warning `UNKNOWN_ENTRY` |

| Check on macOS | Result |
|---|---|
| 908 reports that the tests of the checker wrote, with 4,707 witnesses | All open, and all witnesses are shown. Before, 1,090 of them counted as unverified. No report has an unknown entry |
| [`check-formal.py`](../scripts/check-formal.py) with kirimasim-formal-native `87a0a30` and kirimasim-formal | Passed. The new design [bus_port.sv](../test/fixtures/formal/bus_port.sv) has three conditions and two kinds of choices |
| New [example](example/formal-conditions.json) | The native report of this design at depth 3, as the checker wrote it |
| Automated tests | 460 Python tests and 197 TypeScript tests passed |
| Desktop suite with kirimasim 0.7.5 | All 97 steps and Restricted Mode passed in VS Code 1.151.1 and 1.90.0, without a skipped step |

**Not covered:** `before_start`, which none of these reports has, except in the reader tests. The proofs of the checker, `induction.json`, `k-induction.json` and `invariant.json`, have formats of their own, and the extension does not open them.

### Assertions that nothing triggers (IO-03, RUN-01)

On 2026-12-28 formal runs got a third choice, [**Native with antecedents**](../README.md#running-formal-verification-v1). It passes `--antecedents` to kirimasim-formal-native. A bounded pass whose antecedent never holds within the depth is now marked **never triggered** in the list. Until now such an assertion looked like any other pass, and the extension could show the difference only for reports made on the command line.

| Check on macOS | Result |
|---|---|
| [`check-formal.py`](../scripts/check-formal.py) with kirimasim-formal-native `87a0a30` | In the new design [refresh.sv](../test/fixtures/formal/refresh.sv) only `ap_late` is marked, and only with the new choice |
| A design with two clocks | The checker refuses the option with exit code 2, and the notification suggests **Native** |
| Saved runs | A record opens only if `--antecedents` follows the four arguments. Another option or order is a mismatch, and InFormal never gets the option |
| Automated tests | 463 Python tests and 212 TypeScript tests passed |
| Desktop suite with kirimasim 0.7.5 | All 98 steps and Restricted Mode passed in VS Code 1.151.1 and 1.90.0, without a skipped step |

**The step for editing a netlist (T52) had failed in VS Code 1.151.1**, four times in four runs of the suite, also at `d11303d` without this change. It took back a typed line with the command `undo`, which did not reach the netlist in a window that was not in front. VS Code sends this command to whatever has the focus. What received it here is not known. The step now deletes the line with an edit of its own. The extension never uses this command, so its own **Undo** was not affected.

### Editing a netlist inside VS Code on macOS and Ubuntu (S7b)

On 2026-12-28 the [steps for editing](acceptance.md#schematics-of-spice-netlists-s2) ran inside VS Code, which [the first record](#editing-a-netlist-in-its-schematic-s7b) still lacked. A script sent mouse and key events to the window and answered the questions, as a user would. kirimaspice was built from its `main` at `0b2ae43`. The hosts were macOS 27.3 and Ubuntu 24.04.5 (arm64) in a container on the same Mac.

| Check | VS Code 1.151.1 and 1.90.0 on macOS | The same versions on Ubuntu |
|---|---|---|
| The eight steps for editing (S7b) | Passed | Passed |
| The steps for moving symbols (S7a) and for the drawing (S2), again with the changed code | Passed | Passed, without the two points that need kirimaspice 0.0.3 |
| Desktop suite with kirimasim 0.7.5, at `f08dda5` | [Passed](#assertions-that-nothing-triggers-io-03-run-01) | All 98 steps and Restricted Mode passed, without a skipped step |
| `check-spice.py` | All six netlists are the same | Not run |

- **Undo in the editor works with the keys**, also in 1.151.1. Only the command `undo` of the desktop suite had missed the netlist.
- **Step 5 showed no message.** In this netlist no line besides the elements names `cz`, so that is right.
- **Step 7 named `R1`**, which step 6 had just taken away. It now names `RZ`.
- **One run on Ubuntu stopped after 80 steps.** It had reached the time limit of 180 seconds while a build ran beside it. Without the build, all steps passed in less than two minutes.

WSL2 and Remote SSH are still open.

### Runs and waveforms of SPICE netlists (S1)

[S1](spice.md#waveforms) followed on 2026-12-28. **Run SPICE Netlist…** simulates a netlist with kirimaspice and keeps a record in **Runs**. [The panel](../README.md#running-a-spice-netlist-s1) shows its waveforms, and a selection leads from the schematic to the waveform and back.

**The panel is our own code on a Canvas**, without a chart library. The [service](../service/kirimasim_reader/waves.py) sends at most four values for each column of pixels, so a drawing takes about the same time for a thousand points and for a million.

**kirimaspice starts in `runs/<id>/`**, not beside the netlist. A `write` command of a netlist can therefore not replace a file of the project. The waveforms are linked to a schematic only if both come from the same files, which `inspect` names before and after the run.

| Check on macOS 27.3, Apple M5 Max | Result |
|---|---|
| `npm test` with Node.js 26.13.1 | 228 tests passed |
| Python tests with Python 3.14.7 | 498 passed, among them 4 million points with a spike of one point |
| The 20 example netlists of kirimaspice through the new runner, with a real kirimaspice `78fa4c7` | All finished, and nothing was written beside them. 18 gave waveforms. `rc_noise.sp` only prints, and `lowpass_sparam.sp` writes a Touchstone file |
| 721,925 values in 19 files of these runs, read by the service and by a separate program | All equal. 21 long signals, which came in columns, had the same extremes, and 2,850 values at cursors were those of the file |
| The page in Chrome 159 without a window, with the real service | A file of 128 MB with 4 million points opened in 2.9 s. Zooming and moving took 28 to 218 ms while other programs kept the computer busy |
| Desktop suite with VS Code 1.151.1 and a stand-in for kirimaspice | All 99 steps and Restricted Mode passed, among them the two new ones for waveforms and runs |

**Not run then:** the [steps by hand](acceptance.md#runs-and-waveforms-of-spice-netlists-s1), VS Code 1.90 and Linux, which [followed on the same day](#waveforms-of-spice-netlists-inside-vs-code-on-macos-and-ubuntu-s1), WSL2 and Remote SSH.

### UNR analyses with the current tools (IO-04, T16)

On 2026-12-28 all 18 plans in the documents of kirimasim-unr `cf3d3e5` ran again on macOS, each with `scan` and with `analyze` but without proofs. The tools were kirimasim 0.7.5, kirimasim-formal-native `87a0a30` and InFormal. The [last such run](#lines-branches-and-toggles-of-unr-plans-io-04-ui-09) used kirimasim 0.7.2 and an older native checker.

| Check | Result |
|---|---|
| Opening the 36 outputs, with 160 points | All open. The only warning is the usual one that a later change of the sources cannot be detected |
| The 61 witnesses that kirimasim-unr replayed | The reader confirms every replay and gives its samples times |
| The nine native reports inside the outputs, with 88 properties | All open without a warning, and no evidence stays unverified |
| [The U0 check](../scripts/check-unr.py) | Passed as before |

Nothing in the extension had to change.

### Faster reading of large files (IO-01)

The reader answers one request at a time, so opening a large file keeps every other view waiting. Half of that time went into work without any use for a correct file, and it is gone:

- The checks built the full name of every field, such as `code.points[7].count`, before they looked at its value. They now build it only for a failure.
- Python's garbage collector walked over the growing result again and again. It now rests while a result is read. An opened result has no reference cycles, and closing it frees everything without the collector.
- The search for a lone surrogate runs only in files with an escape that could be one, and the nesting limit is checked level by level.

| CPU time on macOS, 2026-12-28 | Before | Now |
|---|---|---|
| A coverage file of 55 MB from kirimasim 0.7.5 with 546,027 rows, 492,018 of them toggles, Python 3.14.7 | 4.7 s | 2.3 s |
| The same file with Python 3.12.14 | 5.0 s | 2.1 s |
| An `inspect` file of 8 MB with 6,001 instances, Python 3.14.7 | 0.51 s | 0.24 s |

The largest memory use stays the same within 2 %.

| Check | Result |
|---|---|
| 34,000 files made from the examples and fixtures by random changes, opened by the old and the new reader | The same answers and the same errors. In 24 files with both a lone surrogate and too many levels, the other of the two errors may be named |
| 978 real files: 908 formal reports, 70 files of kirimasim-unr and its simulations, and the two files above with the result | Every page is the same, and so are the compared details |
| Python tests | 499 passed |

### Values of a run on the schematic (S5)

The first part of [S5](spice.md#waveforms) followed on 2026-12-28. The schematic of a netlist can show [the voltages and currents of its last run](../README.md#values-on-the-schematic-s5), at cursor A of the waveform panel or at the operating point. This needs nothing new from kirimaspice.

**The drawing stays as it is, and the values take what room is left.** Placing the symbols again with room for every value would have moved the circuit under the eyes of its reader. A current keeps a distance from other elements, because one that stood above the name of a neighbor could be read as belonging to it.

| Check on macOS 27.3, Apple M5 Max | Result |
|---|---|
| 1,521 values at 82 points of 26 netlists, from a real kirimaspice `78fa4c7`: its examples, the fixtures and a netlist with the kinds of sources and transistors that they lack. A separate program read the files | All equal, bit for bit |
| 349 sums of the currents at a net, taken as the arrows show them | 344 are zero. Three are those of one global net, whose elements are on three drawings. Two are at time 0 at nets that `.ic` holds, which supplies a current of its own |
| Room in 91 drawings with 2,895 elements and 1,603 nets, for made-up values of the usual length | Nothing is covered. 222 currents (8 %) and 12 voltages (1 %) found no place. Placing took at most 75 ms while other programs kept the computer busy |
| `npm test` with Node.js 26.13.1 | 233 tests passed |
| Python tests with Python 3.14.7 | 502 passed |
| Desktop suite with VS Code 1.151.1 and a stand-in for kirimaspice | All 99 steps and Restricted Mode passed, without a skipped step |

**Two faults of S1 are corrected.** The desktop suite of S1 stopped in most runs, because the panel gave no answer when all the signals that the schematic asked for were shown already. And if several points shared the time at the edge of the visible range, as after a jump at time 0, only one of them was drawn.

**Not run:** the new [steps by hand](acceptance.md#runs-and-waveforms-of-spice-netlists-s1), VS Code 1.90, Linux, WSL2 and Remote SSH.

### Measures and missing currents of a SPICE run (S5)

On 2026-12-28 the [table of measures](../README.md#running-a-spice-netlist-s1) of [S5](spice.md#stages) followed. kirimaspice has had [`--result`](https://github.com/kurochan001/kirimaspice/blob/main/docs/RUN_RESULT.md) (K5) since `b8125f5` on the same day. The service has the program write this report into the directory of the run and records its hash. Nothing is read from the text on standard output.

A current that a run has not recorded can be [recorded by another run](../README.md#running-a-spice-netlist-s1), with [`--probe`](https://github.com/kurochan001/kirimaspice/blob/main/docs/REFERENCE_MANUAL.md#further-signals-in-the-output-files) (K6, since `b6ebc63`).

| Check on macOS 27.3, Apple M5 Max | Result |
|---|---|
| The 7 examples of kirimaspice with `.measure`, run through the service with a real kirimaspice `b8125f5` | All 25 measures in the records have the values that the program printed |
| The table with measures from this kirimaspice, one of them failed, drawn in a browser in English and Japanese | Looked at. The reason of a failure then moved from the value to the details, and small numbers got an exponent |
| Six currents of a transistor, a resistor and a capacitor, two of these elements in a subcircuit, recorded by `--probe` through the service at the operating point and in a transient | Equal, bit for bit, to those of the same netlist with `.options savecurrents`. The other signals differ from the run without them by up to 0.04 µV, as they do with `savecurrents`. That is within the tolerances of the simulation |
| `npm test` with Node.js 26.13.1 | 267 tests passed |
| Python tests with Python 3.14.7 | 563 passed |
| Desktop suite with VS Code 1.151.1 and a stand-in for kirimaspice | All steps and Restricted Mode passed |

**Not run:** steps 12 and 13 of the [steps by hand](acceptance.md#runs-and-waveforms-of-spice-netlists-s1), VS Code 1.90, Linux, WSL2 and Remote SSH.

### Waveforms of SPICE netlists inside VS Code on macOS and Ubuntu (S1)

On 2026-12-28 the [steps for runs and waveforms](acceptance.md#runs-and-waveforms-of-spice-netlists-s1) ran inside VS Code, which [the first record](#runs-and-waveforms-of-spice-netlists-s1) still lacked. A script sent mouse and key events to the window, as for [the editing of a netlist](#editing-a-netlist-inside-vs-code-on-macos-and-ubuntu-s7b), with the same hosts and the same kirimaspice `0b2ae43`.

| Check | Result |
|---|---|
| The eight steps, looked at in 18 points, with VS Code 1.151.1 and 1.90.0 | Passed on macOS and on Ubuntu |
| 6,000 raw files with random values and damage, read by the service and compared with a separate program | No crash. The 5,874 ranges compared had the right values |

The checks found two faults, which are corrected:

- **A step at the edge of the whole view was not drawn.** Of several points with the same time, the service gave only one if that time was the first or the last of the view. `5e5c7c6` gives all of them.
- **The desktop suite waited in vain** in three of four runs at `4e88796`. A signal that the panel already shows is not drawn again, but the step waited for that. It passed only when the panel changed its size at that moment. The panel answers now in any case (`5e93254`).

WSL2 and Remote SSH are still open.

### Options of a template regression in its reruns (IO-06, RUN-01)

Up to [`acbef59`](https://github.com/kurochan001/kirimasim-uvm-template/commit/acbef59ddd4769abb7bdedf8687a0715ff66a409) `dv.py regress` of the UVM template learned to choose Kirima UVM with `--uvm` and random synchronizer depths with `--sync-random`. It hands both to its jobs in environment variables, and no file of kirimasim-regress keeps them. **Rerun Failed Attempt…** therefore repeated such a failure with the Accellera UVM and fixed synchronizers, without a word. The failure could vanish for that reason alone.

The reader now takes the options from the `run.json` of a simulation in the regression. The dialog and the record name them, and the rerun gets them.

| Check on macOS with kirimasim 0.7.5, kirimasim-regress `ee3f6af` and a bug put into a copy of the template | Result |
|---|---|
| Two failures of a regression with `--uvm kirima --sync-random`, repeated before the change | `run.json` of the new attempts says `accellera` and `sync_random: false` |
| The same two after the change | `kirima` and `true`, with the same seeds |
| Three failures of a design with 12 synchronizers, one of a test without a seed | All 12 depths are the same as in the first run, also in the attempts with waveforms |
| [The contract check](../scripts/check-uvm.py) with the template at `acbef59` | Passed |
| Python and TypeScript tests, after merging with the values on the schematic | 505 and 233 passed |
| Desktop suite with VS Code 1.151.1 and 1.90.0 on macOS and on Ubuntu | All 101 steps and Restricted Mode passed in each of the four runs, without a skipped step |

**Two runs on Ubuntu stopped after 38 steps first.** The `tar` of macOS had added a `._` file for each file of the copied sources. Without them all steps passed. The suite now has 300 seconds for each mode, because 180 were not always enough on a busy computer.

A rerun of a rerun has no master seed, because kirimasim-regress records none for it. A test without a seed then stops with the message of the template that it needs one.

### Running a plan from the view Regression (RUN-01–RUN-03, IO-06)

[**Run Regression…**](../README.md#running-a-regression) runs a plan of kirimasim-regress, as a whole, by tests or by a tag. Until now the extension could only repeat a failed attempt. The maintainer had approved the recommended choices in advance on 2026-12-28. These were taken:

- **The reader lists the tests itself**, from TOML and JSON. No program starts before the confirmation, as RUN-01 requires. Workbooks and CSV files need the packages and mapping files of kirimasim-regress, so their tests have no names before the run.
- **The root is the nearest folder with all scripts of the plan.** The first version took the folder of the plan, like kirimasim-regress. The plan of the UVM template is in `vplan/`, but its scripts start from the project.
- **The result is bound to the confirmed plan** by the SHA-256 of the file and by the selection.
- **A time limit of its own** of four hours, because the ten minutes of single runs are too short.

| Check with kirimasim-regress `33024fa` | Result |
|---|---|
| The [sample plan](../test/fixtures/rerun/plan.toml) as a whole, one test of it from a plan in a subfolder, as a workbook, with new seeds, and with coverage but without goals | Expected verdicts and exit codes. Each result was bound to its plan |
| A stop after three seconds | Cancelled with exit code 130 after 4.5 seconds. No job was left |
| The list of tests, compared with the plan as kirimasim-regress reads it | Equal for the plan of the UVM template with 147 tests and 252 runs, and for the sample. The 23 malformed plans of its tests are refused by both |
| The tag `smoke` of the UVM template `acbef59` with kirimasim 0.7.5, started from its plan in `vplan/` | The project was found as the root. All 11 runs of 7 tests passed |
| The tag `formal` and a test of the runner `evidence.py`, in the same way | The formal checks ran. The evidence failed, because only `dv.py regress` prepares the merged coverage |
| Python and TypeScript tests | 522 and 236 passed |
| Desktop suite with VS Code 1.151.1 and 1.90.0 on macOS and on Ubuntu | All 102 steps and Restricted Mode passed in each combination, without a skipped step. On Ubuntu with 1.151.1 only in the second run |

**The first run on Ubuntu with 1.151.1 stopped after 37 steps.** A step that this change does not touch, the choice of a formal trace, waited 15 seconds in vain for its list. The computer had a load average above 200 at that time. The same code passed in the second run. The cause was not examined further.

**Two corrections followed after `7b97851`.** kirimasim-regress reads the tags of a test also from text such as `"smoke; fast"` and from a number. The reader ignored these, so the dialog could name fewer tests than the tag selects. And the rows of several regressions from `runs/` could not be told apart. They now name the plan and the selection. The lists were compared again, this time with the tags, and are equal. The pickers, the notification, **Cancel** and the question for the root were also used in a window on macOS, driven by a script with mouse and key events.

With these corrections all four desktop runs passed at the first attempt, with 102 steps each, and so did the 522 and 236 tests.

Two of the formal checks of the template failed. One found that kirimasim-formal-native now takes a block that the template expects it to refuse, and one reached its time limit. **Not run:** WSL2, Remote SSH and the [steps by hand](acceptance.md#regression-attempts-t15-and-t36).

### Pausing and watching runs of SPICE netlists (S3)

[S3](spice.md#running) followed on 2026-12-28, after K2 and K3 in kirimaspice. [The waveform panel](../README.md#pausing-and-watching-a-run-s3) shows a transient while it is computed and controls it. The maintainer had approved the recommended choices in advance. [The plan](spice.md#running) lists the rules that were added.

**The points come from the file, not from messages.** kirimaspice reports how many are complete, and the [service](../service/kirimasim_reader/waves.py) reads the raw file up to there. A long run therefore sends no more over the connection than a short one.

| Check on macOS 27.3, Apple M5 Max, with kirimaspice `bc2f94c` | Result |
|---|---|
| 130 pauses at random points through the service, in each of four runs: a ring oscillator with fixed steps and a rectifier with adaptive steps, each with the trapezoidal rule and with Gear | Each finished file was that of a run without a pause, byte for byte except for its date. What was read while it grew was the same as well |
| The 20 example netlists of kirimaspice through the service, with this program and with the older `78fa4c7`, which takes no requests | All finished with both, and 18 gave waveforms. The files of the program are the same with and without `--control`, except for the date |
| A stop at a random point in each of the four | The record named the waveform, and its points were the first ones of the whole run |
| Pauses at the start, twice in a row, in long steps of a mesh with 8,100 nodes, at the last point and after the end | One defined state each time. The longest pause took 0.10 s |
| The service killed during a run and in a pause | The program ended within a second, and its points could be read |
| `npm test` with Node.js 26.13.1, after merging with **Run Regression…** | 246 tests passed |
| Python tests with Python 3.14.7 | 533 passed |
| Desktop suite with VS Code 1.151.1 and a stand-in for kirimaspice | All 101 steps and Restricted Mode passed, among them the new one for pauses |

**Three faults came up on the way.** An answer to a request could overwrite a newer state of the run, so that a finished pause was shown as requested. In Japanese the time was shown with the word for a number of items. And with two runs at a time, a button in the panel of the one that had just ended could reach the other.

**Not run:** the [steps by hand](acceptance.md#pausing-and-watching-a-spice-run-s3), VS Code 1.90, Linux, WSL2 and Remote SSH.

### The regression of a UVM project from the extension (U8, RUN-01–RUN-03)

[**Run UVM Regression…**](../README.md#running-the-regression-of-a-uvm-project) runs `dv.py regress` of a project made from the UVM template, by a tag of its item table. The [plan of U8](uvm.md#u8-regressions-from-the-extension) lists the choices. The maintainer had approved the recommended ones in advance on 2026-12-28. The most important:

- **The script of the project does the work**, with the arguments of a terminal. Only it merges the coverage and judges the evidence.
- **Nothing starts before the confirmation.** The reader takes the tags and the number of runs from the TOML copy of the item table.
- **The result is bound to the confirmed table.** `summary.json` holds no hash of its parts. So the reader checks the plan of each part and records one hash over the files of all parts.
- **Python is that of the user setting**, as for the other scripts of a project.

| Check on macOS with the template `acbef59`, kirimasim 0.7.5 and kirimasim-regress `33024fa` | Result |
|---|---|
| `smoke` with `--wave-rerun` through the service, and the same command in a terminal | Both ended with exit code 0. The 11 runs have the same tests, seeds and verdicts. The summaries differ only in the name and times of the run |
| A stop during the build, once by **Cancel** after 40 seconds and once by the time limit | Cancelled with exit code −15. No process was left |
| A stop of `functional` after 5 of 217 runs | Cancelled after 1.5 seconds more. No process was left. The part `sim` opens as interrupted, with 5 `pass` and 212 `not run` |
| Python and TypeScript tests, after merging with S3 of the SPICE support | 545 and 249 passed |
| Desktop suite with VS Code 1.151.1 and 1.90.0 on macOS and on Ubuntu | All 104 steps and Restricted Mode passed in each combination, without a skipped step. On macOS with 1.90.0 only in the second run |

The button in **Project**, both lists, the dialog, **Cancel** and a missing tool were also used in a window on macOS, driven by a script with mouse and key events. A stop during the build named a directory that did not exist yet. The message now names it only when it is there.

**Two steps of the desktop suite could stop without a defect in the extension.** In an earlier round Ubuntu with 1.90.0 waited in vain for the notification of a changed waveform. Its log shows that the process of VS Code that watches files had crashed when a workspace folder was removed. In a separate experiment on Ubuntu this process was crashed on purpose. Both versions of VS Code then lost a change written directly after it and reported changes again within about three seconds. For 1.90.0 that experiment had stopped another process, and [the result is different](#a-review-of-the-readers-io-03-io-06-ui-09). The suite now waits for the watcher after each removed folder. The extension checks a file [once more](spec.md#5-running-and-storing) before it opens the evidence, so such a loss leaves only the lists out of date. And the step that chooses a formal trace opens its list again if the list has closed. That step once stopped [an earlier run](#running-a-plan-from-the-view-regression-run-01run-03-io-06).

The first run on macOS with 1.90.0 stopped at the step that pauses a SPICE run, which this change does not touch. The step had passed there in the round before. These rounds also ran that step for the first time with 1.90.0 and on Ubuntu, with the stand-in for kirimaspice.

The first version of the desktop step failed in all four runs, because an earlier step had removed the second workspace folder. The step now adds the folder itself.

[check-v1.py](../scripts/check-v1.py) also passed on macOS with a build of kirimasim's `main` at `c89090dba`, with all its options. The format of the schematics is unchanged. A complete run of `functional` with the evidence and the formal checks, 252 runs, [ended later](#a-review-of-the-regression-runs-run-01run-03-io-06-u8). **Not run:** WSL2, Remote SSH, a regression with `--uvm kirima` or `--sync-random`, which the command does not offer, and the [steps by hand](acceptance.md#regression-attempts-t15-and-t36).

### Designs without a clock in native reports (IO-03)

kirimasim-formal-native changed again on 2026-12-28, from `87a0a30` to `9a999e5`. It now accepts immediate checks in combinational blocks, designs without any clock, and signals inside the design for `--stable`. The reader follows.

| Entry of the report | Before | Now |
|---|---|---|
| `combinational`, the labels of checks in combinational blocks | The warning `UNKNOWN_ENTRY` | A [condition](interfaces.md#io-03-formal-verification) of the verdicts: **Checked at the samples only, not between them** |
| An empty `clocks` | Not shown | **Samples at** says that there is no clock |
| Signals of the kind `fixed` | Shown | The same. The [README](../README.md#running-formal-verification-v1) says what a verdict covers for them |

| Check on macOS | Result |
|---|---|
| 465 reports that the tests of `9a999e5` for these features wrote, with 1,177 witnesses | All open without a warning, and all witnesses are shown. Before, 52 of them had the warning |
| The [908 reports](#reports-of-the-current-native-checker-io-03-t27) of `87a0a30` | As before |
| [`check-formal.py`](../scripts/check-formal.py) with `9a999e5` and kirimasim-formal | Passed. In the new design [priority_pick.sv](../test/fixtures/formal/priority_pick.sv) `as_lowest` fails at sample 0 |
| Python and TypeScript tests | 545 and 249 passed |

The desktop suite ran on macOS with VS Code 1.151.1 only. All 104 steps and Restricted Mode passed.

34 of the new reports have `before_start` among their choices, which no report had before.

The [18 plans of kirimasim-unr](#unr-analyses-with-the-current-tools-io-04-t16) ran again with this checker and gave the same numbers: 36 outputs with 160 points, 61 replays, and nine native reports without a warning.

### A review of the regression runs (RUN-01–RUN-03, IO-06, U8)

On 2026-12-28 the code behind [**Run Regression…**](../README.md#running-a-regression) and [**Run UVM Regression…**](../README.md#running-the-regression-of-a-uvm-project) was reviewed once more, by a second reader without the arguments of the first. No released version contains these faults.

| Fault | Now |
|---|---|
| After a stop of a UVM regression, nothing said that jobs may still run, because `dv.py` writes its summary last | The reader looks at each part, so the warning needs no summary |
| Of a CSV plan only the file itself was hashed and shown. kirimasim-regress reads `builds.csv` and four more files beside it | They are named in the dialog and hashed. A change after the preview, or a new one of them, asks for a new confirmation |
| `nightly` was offered for a table without tests for the evidence or the formal checks. `dv.py` then leaves that part out, and the result was withheld as one of another table | `nightly` and the two options need tests of their own |
| When `dv.py` died by itself, the tools below it kept running, and **Cancel** no longer reached them | The group gets one signal after 3 seconds, and the runner waits for the jobs to end |
| Plans with a number as a name, or with a repeated key in JSON, were refused | They are read as kirimasim-regress reads them |
| A plan with very long lists of tags could not be run, and above 2,000 tests the dialog did not name what starts | The dialog names the first 20 scripts and simulators in every case, and says when the tests cannot be chosen |
| The `interpreter` of a script was not shown | It stands before the script |

| Check | Result |
|---|---|
| A CSV plan with `defaults.csv` and `about.csv`, run with kirimasim-regress `33024fa` on macOS | All nine runs passed, and the record names the three files |
| `dv.py` of the real template killed after the first of 217 runs of `functional` | 4.5 seconds later the run had ended with exit code −9 and no process was left. The part `sim` opens as interrupted, with 1 `pass` and 216 `not run` |
| The complete run of `functional` with `--wave-rerun`, the evidence and the formal checks, with the template `acbef59` | 252 runs in 95 minutes on a busy machine. It opens without a warning. `f_acc_02` failed in the formal part. `t_sq_wrap_4sq` ran into its limit of 25 minutes, and so did its diagnostic rerun |
| **Rerun Failed Attempt…** for `t_sq_wrap_4sq` through the service, at first on an idle machine | Passed after 17 minutes, so the load is the likely cause of the timeout. The rerun took the options of the template from the saved run |
| [`check-formal.py`](../scripts/check-formal.py) with kirimasim-formal `7f1b31b`. The builds before were older | Passed |
| Python and TypeScript tests | 551 and 249 passed |
| Desktop suite with VS Code 1.151.1 and 1.90.0 on macOS and on Ubuntu | All 104 steps and Restricted Mode passed in each combination, on macOS with 1.90.0 after a correction of the suite |

On macOS with 1.90.0 one of two runs stopped at the step that pauses a SPICE run, as [once before](#the-regression-of-a-uvm-project-from-the-extension-u8-run-01run-03). The number of points can arrive before the pause, and the step did not wait for the pause. With the wait it passed three times in a row.

**Not run:** WSL2, Remote SSH and a plan above the limits with the real tools.

### Settings during a run of SPICE netlists (S4)

[S4](spice.md#running) followed on 2026-12-28, after K4 in kirimaspice. [Settings, sources and resistors](../README.md#changing-settings-during-a-run-s4) change in the middle of a transient, and a run can start with other values than those of the netlist. The maintainer had approved the recommended choices in advance. [The plan](spice.md#running) lists the rules that were added.

| Check on macOS 27.3, Apple M5 Max, with kirimaspice `62bae09` | Result |
|---|---|
| T48: 20 changes through the service, which cover all 16 settings and one group of three, each in a pause and while the run went on, in an RC circuit with a sine source | The points before the change were those of the unchanged run, bit for bit. The error against the exact solution stayed below 0.04 mV of 1 V, and with backward Euler below 1.5 mV |
| The same with an unknown name, a negative tolerance or an end in the past added to each group | All refused, and no setting had changed |
| T49: `TSTOP` doubled with `PULSE(0 1 0.2m 1u 1u)` | The waveform of a source that has the old defaults written out |
| A run with the settings of an earlier one | Finished with the values that the record names, and opened without a mismatch |
| `npm test` with Node.js 26.13.1 | 261 tests passed |
| Python tests with Python 3.14.7 | 554 passed |
| Desktop suite with VS Code 1.151.1 and a stand-in for kirimaspice | All 103 steps and Restricted Mode passed, among them the new one for settings |

**Not run:** the [steps by hand](acceptance.md#settings-during-a-spice-run-s4), VS Code 1.90, Linux, WSL2 and Remote SSH.

### A review of the readers (IO-03, IO-06, UI-09)

On 2026-12-28 a second reader also reviewed what was added after 0.1.0 to read reports of the native checker, comparisons of regressions and summaries of the UVM template. It worked with kirimasim-formal-native `9a999e5`.

| Fault | In 0.1.0 | Now |
|---|---|---|
| A valid native report was refused when every target was decided and the search for a path of the full depth ran out of time. Its witnesses were lost | Yes | It opens with all verdicts and witnesses, as [IO-03](interfaces.md#io-03-formal-verification) asks, and the warning `LEGAL_PATH_UNDECIDED` |
| A bounded pass whose antecedent the checker could not decide looked like a clean one | Yes | The row says **trigger undecided**. The details name the reason and the samples checked |
| Unknown entries of a single target were dropped without a word | Yes | The target gets `UNKNOWN_ENTRY` and a warning sign |
| The warnings about conditions that cannot be read stood only among the fields of the run | No | The row of the run says **conditions unclear**. The details of each verdict and comparisons name them too |
| If one of several clocks could not be read, the others looked like all of them | Yes | None is shown then |
| A line break in a name or message of a result file could look like a line of its own in the details, for example a second verdict | Yes | What follows stands behind a bar |
| A coverage goal that is reached only because the plan asks for less had a green check mark | No | The row names both values and has a warning sign. A goal that got worse although the plan asks for less keeps its red mark |
| A diagnostic rerun without a recorded first run was listed as one with the same verdict | No | It stands in a list of its own |
| A summary of the UVM template with a formal status named `shares` could not be opened | No | It opens |

| Check | Result |
|---|---|
| 3,193 reports of the native checker with 10,942 witnesses: the [908](#reports-of-the-current-native-checker-io-03-t27) and [465](#designs-without-a-clock-in-native-reports-io-03) from before, and 1,820 that 26 of its test scripts wrote | All open, without a new warning, and all witnesses are shown |
| Two designs whose multiplication the checker cannot solve in 2 seconds, one for each of the first two faults | They open as described |
| Python and TypeScript tests | 556 and 261 passed |
| Desktop suite with VS Code 1.151.1 and 1.90.0 on macOS and on Ubuntu | All 106 steps and Restricted Mode passed in each combination, on Ubuntu with 1.90.0 in the second of two runs |

The review also compared the faster reading of large files with the way of 0.1.0, on about 150,000 random texts. Both gave the same results.

In the first of these two runs the process of VS Code that watches files had crashed, as [once before](#the-regression-of-a-uvm-project-from-the-extension-u8-run-01run-03). 16 seconds later the step that changes a waveform waited in vain for the notification, although the suite had waited for the watcher after the removed folder.

**VS Code 1.90.0 does not always start another watcher.** In copies of the suite on Ubuntu the watching process alone was crashed on purpose, right after the folder was removed.

| VS Code | Result |
|---|---|
| 1.90.0 | Lost in eight of eleven runs. The log then has only the line `crashed` for this process. In the other three the line `terminated unexpectedly` came first, VS Code started the process again, and changes were reported |
| 1.151.1 | Started again in all four runs |

After such a loss the window reports no change until it is reloaded. The extension compares the files of a result again before it shows evidence, so old evidence does not appear, but the lists stay as they were. When a step fails, the suite now checks whether VS Code still reports changes. If not, it says so, and the runner repeats the suite once and prints `REPEATED`. This was tried with a crash in the first round: the second round passed.

With this change the suite ran again on both hosts and versions. Three combinations passed at once. On Ubuntu 1.151.1 stopped after 103 steps without a failed one, because the runner allowed a window 300 seconds and the computer was busy with other work. A repeat with the time of each step passed all 106. Its trusted part took 264 seconds, and no step took longer than 27. The runner now allows 600 seconds, and the limits within the steps are unchanged.

**Native checker `e0c0b80`.** On the same day the checker gained faster proofs about large designs and paths through 20,000 assignments. The form of its reports did not change. Ten of its test scripts wrote 1,339 reports with 2,990 witnesses. All open without a warning, and all witnesses are shown. The largest has values of 65,536 bits. A trace of more than 512 KiB is left out with `TRACE_OMITTED`, as before. [`check-formal.py`](../scripts/check-formal.py) passed with this version and kirimasim-formal.

**The package.** `npm run package` at `579392b` gave a file of 109 files with contents SHA-256 `0896335e90d7…`. The desktop suite ran against [its unpacked files](#the-package-of-010) on macOS with VS Code 1.151.1 and 1.90.0. All 106 steps and Restricted Mode passed with both. This was the first such run with SPICE and with the runs of regressions.

**Not run:** WSL2 and Remote SSH.

### Sources whose paths kirimasim takes as patterns (T09, T12)

A review of the changes in kirimasim after 0.7.5 on 2026-12-28 led to this fault, which 0.1.0 has too. kirimasim expands patterns in the paths of its command line. A selected file named `a*.sv` therefore brought in `ab.sv` beside it, which was neither shown in the confirmation nor hashed. The run then counted as one with verified sources.

| Path given as `./…` to kirimasim 0.7.5 and to a build of `463ff9f63` | Files read |
|---|---|
| `a*.sv`, `b?.sv`, `p*/i.sv` | The chosen file and every file that matches |
| `.../h.sv`, `..../d.sv` | The chosen file and files of the same name in other folders |
| `...a/h.sv`, `...c.sv` | Other files instead of the chosen one |
| `$X.sv`, `f...g.sv`, `b.../h.sv`, `j[ab].sv`, `l{a,b}.sv` | Only the chosen file |

The extension now refuses the first three kinds before the confirmation, for simulations and inspections. A U0 scan refuses a simulation that recorded such a source. A saved run with one no longer leads to the RTL. Neither formal checker expands patterns, so nothing changes there.

kirimasim after 0.7.5 also runs commands of the host with `$system`, but only with `--allow-system`. The extension never passes this option, and a call without it ended the run with an error.

| Check | Result |
|---|---|
| Python and TypeScript tests | 559 and 261 passed |
| `check-v1.py` with all options and kirimasim `463ff9f63` | Passed. Apart from hashes and the commit, its output is the same as with `c89090dba` |
| `check-unr.py` with kirimasim `463ff9f63` and kirimasim-unr `cf3d3e5` | Passed with one HIT, one MISS and two NOT_RUN reachability verdicts |
| Desktop suite on macOS: VS Code 1.151.1 with kirimasim `463ff9f63`, and 1.90.0 with 0.7.5 | All 107 steps and Restricted Mode passed with both. One step is new and chooses a file named `ga?e.sv` |
| Desktop suite on Ubuntu: both versions with 0.7.5 | All 107 steps and Restricted Mode passed with both |

**Not run:** WSL2 and Remote SSH.

### Checking a commit on a Mac before a push

On 2026-12-28, nine [CI](../.github/workflows/ci.yml) runs after `07a9e0a` still lacked a macOS result. Pushes and fork pull requests now run on Ubuntu 24.04. The [local hook](../scripts/pre-push) checks the commits being pushed on the Mac. A manual run on GitHub checks macOS 26 before a release.

| Check on macOS 27.3 arm64 | Result |
|---|---|
| [Local script](../scripts/check-macos.sh) on `4bd8ad4`, Node.js 24.24.0, Python 3.12.14 and 3.14.7 | Each passed 563 Python and 267 TypeScript tests, the translations and the VSIX check. Editing the script during this first run caused a shell parse error after the two passes |
| Pushes to a temporary local Git repository with stand-ins for npm and the test suite | Two commits and a tag for one of them gave two checks. Local edits stayed out. A failure for either Python stopped the push and both versions ran. Node.js 26 and missing dependencies each stopped a push. Deletion and a linked worktree skipped the checks |
| Workflow, shell scripts and documentation | actionlint and ShellCheck passed. All local links resolved |

The desktop and external tool suites were not run for this change to CI. The manual macOS 26 run is for release time.

### Operating values of transistors (S5)

On 2026-12-28 the maintainer approved [showing operating values on the schematic](../README.md#values-on-the-schematic-s5) and asking before recording a missing parameter in another run. The schematic reads only the selected transistor's parameters alongside the usual voltages and currents. A dash marks a missing column. Zero has a value and a unit.

| Check on macOS 27.3 arm64 | Result |
|---|---|
| `./check.sh` with Python 3.14.7 and Node.js 24.24.0 | 564 Python and 271 TypeScript tests passed, including a parameter in column 201. Japanese translations and the VSIX passed |
| [Six fixtures](../scripts/check-spice.py) with kirimaspice built at `47b9ee23` | All six circuits matched |
| A temporary circuit inspected and run with that build through the service | The extension named 52 parameters of a MOSFET, another inside an instance, a power MOSFET, a JFET, a MESFET and a bipolar transistor. All led back to the right device. The names and units matched the columns at the first and last points of a DC sweep, operating point and transient. The record kept all 52 requests and the input was unchanged |
| [Two-stage amplifier](../test/fixtures/spice/opamp_two_stage.sp) with the same build | `@m6[gm]` gave 461.124 µS at the operating point |
| Desktop suite with VS Code 1.151.1 and 1.90.0, kirimasim 0.7.5 and a stand-in for kirimaspice | Both passed all 108 steps including Restricted Mode. With an AC plot and an operating point, a second confirmed run kept `gm`, added `vth` and left the netlist unchanged |

The first run with 1.151.1 timed out while selecting an existing terminal in the netlist. The test now returns to the editor after opening the schematic before moving the cursor. The next runs passed.

The [steps by hand](acceptance.md#runs-and-waveforms-of-spice-netlists-s1), Linux desktop, WSL2 and Remote SSH remain open.

## Nodes that did not converge and operating values (S5)

2026-12-28 · macOS arm64. The two changes start from kirimaspice `47b9ee2` and this extension at `f4660c0`. The check used a local build of the simulator with the new optional `nonconvergence` field. The [plan](spice.md) leaves pausing and retrying a failed step of T50 open.

- `./check.sh` passed 567 Python tests on 3.14.7 and 274 TypeScript tests on Node.js 24.24.0, the translations and the package check. The desktop suite passed 108 steps with VS Code 1.151.1 and kirimasim 0.7.5, including the generated UVM project and Restricted Mode.
- With the actual simulator, all six saved inspections matched. In a separate VS Code run the failed bias of a subcircuit produced no waveform. Its name in the list led to node `b` in `x1`. An unsaved change to an included file cleared the mark, and so did a change to the report. The service also read the last accepted time of a failed transient step. A warning followed by recovery and a singular matrix both gave no marks.
- In the same VS Code check the MOS amplifier gave 319.8044 µS for `gm`, 0.7 V for `vth`, zero for `cgs` and no value for the unrecorded `gds`. Cancelling the preview made no new record. The service read ASCII and binary files, including two different transistors named `m1` in separate instances.
- The webview check covered the wire, the table, a name with no known location and a late message about the previous drawing. This change has not been checked by hand, with VS Code 1.90, on Linux, WSL2 or Remote SSH.

## Retrying a failed transient step (T50, 2026-12-29)

Local development builds based on kirimaspice `b77303b9` and this extension at `4657700` were checked on macOS arm64.

- The simulator passed 2,555 CTest tests. A second failed trial left identical binary waveform data in fixed and adaptive runs with an RC circuit, delay line, switch and random source. The six saved inspections matched.
- `./check.sh` passed 572 Python tests on 3.14.7, 277 TypeScript tests on Node.js 24, the translations and the package check. The VS Code 1.151.1 suite passed 108 checks.
- In separate VS Code runs, the [T50 circuit](acceptance.md#retrying-the-same-step-t50) paused with node `a` marked. Changing `ITL4` from 1 to 2 failed again. Raising it to 50 accepted one step and cleared the mark. Resume ran to completion. This worked with 13 stored points for fixed steps and zero before recording for adaptive steps.
- With a build from the published v0.0.5 archive, the new service kept the original exit 1 in all four combinations of step mode and recording start. Linux, WSL2, Remote SSH, VS Code 1.90 and a manual keyboard-only pass remain unchecked for this change.

## SPICE versions and help in VS Code (2026-12-29)

We compared the four SPICE options for control, settings, probes and results with kirimaspice v0.0.5 and `60f1a7ae`. Only the latter advertises `retryStep/1`. In both languages, the specification and reference matched the IDs and titles of all 11 SPICE commands and the reference covered both settings.

- On macOS 27.3 arm64, `./check.sh` passed with Python 3.12.14 and 3.14.7. Each run passed 574 Python tests and 277 TypeScript tests on Node.js 24.24.0, checked 1,201 translated messages and 72 package keys, and built the VSIX.
- New tests ran `service/main.py --help` and checked the links for development and release packages. All 33 repository links in the packaged extension description and changelog pointed to `main` for this development build. The local document check found no broken links.
- With kirimasim 0.7.5, the UVM template and a stand-in for kirimaspice, the desktop suite passed all 108 steps including Restricted Mode on VS Code 1.90.0 and 1.151.1 from source and on 1.151.1 with the VSIX installed.
- We checked the text and links without a manual review of the VS Code panels. We did not rerun simulations with kirimaspice or test this change on Linux, WSL2 or Remote SSH.

## SystemVerilog lint integration plan (2026-12-30)

The [editor plan](lint.md) follows the [kirima-lint proposal](https://github.com/kurochan001/kirima-lint/blob/fc370d1b704da2764d9b0fd1e8a93e674222e430/docs/PLAN.md#vscode-plan). The first step uses saved reports. This change updates documentation only.

- Checked the English and Japanese examples, the testbench file hash and the links added in both repositories. The existing `utf16Column` helper selected the intended expressions in 64 cases covering the two rules, both languages, four prefixes, LF or CRLF and columns with or without a BOM. It rejected two offsets inside multibyte characters.
- On Linux, `./check.sh` passed with Python 3.12.16 and 3.14.11. Each run passed 574 Python and 277 TypeScript tests with Node.js 24.24.0, checked Japanese translations for 1,201 messages and 72 package keys and verified the VSIX. We did not run the desktop suite or a lint CLI. The proposed integration has no runtime test yet.

## Error locations in Runs and Regression (IO-02, IO-06, 2026-12-30)

[Issue 8](https://github.com/kurochan001/kirimasim-vscode/issues/8) uses [kirimasim CLI 2.8 at 41245c269](https://github.com/kurochan001/kirimasim/blob/41245c269/docs/spec/CLI.md). The tests use synthetic examples. The count past 100 locations is a count of reports.

- On macOS arm64, `./check.sh` passed 580 Python tests on 3.14.7 and 279 TypeScript tests on Node.js 24.24.0, translations and packaging. The checks included a changed attempt result, a later source distinct from the first, missing and malformed lists, exact ticks, long messages and paths outside the root. The local document links and AI policy check passed.
- With kirimasim `9f103dfb2474`, `scripts/check-v1.py --check-error-places` found all five locations. The fourth gave the checked source at line 8 and tick 6000 in VCD and FST. Digest, extended, timing, toggle, schematic and stop checks also passed.
- VS Code 1.151.1 with that build and 1.90.0 with released kirimasim 0.7.5 passed 109 steps each, including a separate UVM message and the selected time in the preview of a diagnostic rerun. An initial UVM matching failure and three menu checks led to fixes in the extension. The final menu and source checks were rerun on 1.151.1.
- No real Surfer cursor check, Linux, WSL2 or Remote SSH run for this change.

## Saved lint reports in editable source files (P1, 2026-12-30)

- The [examples](../test/fixtures/lint) come from kirima-lint `69acccd`. With the trusted 0.1.0-dev CLI, `scripts/check-lint.py --mixed` matched the English and Japanese reports for RTL and the testbench, including their UTF-16 ranges. The mixed run checked roles and the TOML file as specified at `39eb703`. Editing a comment in the file invalidated the selection.
- On macOS arm64, `./check.sh` passed 590 Python tests on 3.14.7, 282 TypeScript tests on Node.js 24, translation checks and packaging. Tests cover byte boundaries, changes to settings and inputs, expiry, duplicate diagnostics and unmapped locations. The local link check passed.
- On macOS and Ubuntu 24.04 arm64, VS Code 1.151.1 and 1.90.0 each passed 110 steps including independent folders, a dirty source, a changed selection and Restricted Mode. Ubuntu used the emulated x86-64 kirimasim 0.7.5. On Ubuntu 1.90.0, T52 missed an external change to layout on the first run and passed on repeat. These runs preceded the extra checks of setup files, policy and gate consistency.
- Ubuntu `./check.sh` found a separate failure in the existing raw waveform test. In 89 of 100 immediate rewrites the size, mtime and ctime stayed the same and the reader accepted the changed bytes. No WSL2, Remote SSH, physical x86-64 or manual keyboard check.

## Detecting overwrites of saved SPICE waveforms (T41, T42, 2026-12-30)

- Files overwritten in the same filesystem timestamp interval could supply different values for a second signal. The original scan now records the SHA-256 of each 128 KiB block. A later read checks the blocks covering the bytes it will return. Cached traces keep their original values. The live reader still follows the point count during a run.
- On Ubuntu 24.04 arm64 the reader rejected all 100 immediate rewrites, including 89 where both timestamps matched. Two new tests hold the version check constant and cover a partial last block and a read across a block boundary. The original overwrite test is unchanged.
- On macOS and Ubuntu, `./check.sh` passed 592 Python and 282 TypeScript tests, translations and packaging. With real kirimaspice (Ubuntu build at `60f1a7ae`), a 1 V source and two equal series resistors gave 0.5 V at the midpoint in five-point ASCII and binary raw plots. A one-byte overwrite invalidated the binary file. `scripts/check-spice.py` also matched the saved inspections.
- The desktop suite passed 110 steps on macOS with VS Code 1.151.1 and on Ubuntu with 1.90.0, including T52. WSL2 and Remote SSH were not run.

## Desktop checks of kirimaspice retry and stop (T50, 2026-12-30)

- The [opt-in checks](acceptance.md#retrying-the-same-step-t50) create synthetic netlists in a disposable workspace. They leave the netlist bytes unchanged and do not alter the user's settings. The normal desktop suite keeps its test program.
- With real kirimaspice supporting `retryStep/1` (Ubuntu source `60f1a7ae`), VS Code 1.90.0 and 1.151.1 passed on both macOS and Ubuntu 24.04 arm64. Fixed and adaptive steps were checked with recording from the beginning and from 2 ns. At `ITL4=2` a new failure had the same time and point count. At 50 one step succeeded, node `a` cleared, and resuming gave exit 0. Stopping a separate fixed-step run kept its 13 points.
- On both Ubuntu editors, the v0.0.5 tag (`b77303b9`) returned 1 without a retry pause in all four cases. The new no-retry desktop command was not run on macOS. `./check.sh` on macOS passed 592 Python and 282 TypeScript tests, translation checks and packaging.
- The checks exercise the extension's control functions with test answers to dialogs. Keyboard-only use, visible notification buttons and marks, WSL2 and Remote SSH remain open.

## External edits of the SPICE layout (T52, 2026-12-30)

- On Ubuntu 24.04 with VS Code 1.90.0, truncating a valid layout and writing its replacement 140 ms later could send a JSON error to the drawing before the new positions arrived. This reproduces a transient loss of placement. The exact timing of the earlier T52 failure is unknown.
- The watcher rechecks a missing or unreadable replacement once after 150 ms. Checks immediately before a write still read the current file. With write gaps of 5, 20, 40, 65, 90 and 140 ms the drawing received only the finished positions. A persistent syntax error still disabled writes.
- `./check.sh` passed with 592 Python and 282 TypeScript tests, translations and packaging on macOS. VS Code 1.151.1 on macOS and 1.90.0 on Ubuntu each passed 111 steps, including the new test for interrupted writes, persistent errors and deletion. No WSL2 or Remote SSH run.

## Following related lint locations (part of P2, 2026-12-30)

- The [P2 command](lint.md#follow-a-related-location) follows verified `relatedLocations`. It uses the same input hashes and range checks as P1. For a different document, the command checks all inputs again before opening the declaration. Automatic lint on save remains a proposal under RUN-01.
- `./check.sh` on macOS and Ubuntu passed 594 Python and 283 TypeScript tests, translations and packaging. The checks cover UTF-8 byte boundaries in an include, external sources, invalid ranges and macro expansion. `scripts/check-lint.py --mixed` matched the pinned reports and detected a changed configuration.
- VS Code 1.151.1 on macOS and 1.90.0 on Ubuntu passed 112 steps each. In the RTL example the declaration of `sample` was selected. A change to a different target while choosing cancelled navigation and cleared the stale report. No WSL2 or Remote SSH run.

## Real measurements and extra signals (S5, 2026-12-30)

- The [opt-in desktop check](acceptance.md#runs-and-waveforms-of-spice-netlists-s1) passed with VS Code 1.90.0 and 1.151.1 on macOS and Ubuntu arm64. Ubuntu used the kirimaspice v0.0.5 tag. A 1 V source gave a peak of 1 V and no crossing of 7 V, with a reason for that failure. Recording the current on a second run gave 1 mA through the inductor in series with 1 kΩ.
- The level 1 MOS circuit has 0.3 V of gate overdrive, a width-to-length ratio of 10 and `KP=100u`. The first run gave 300 µS for `gm`. Requesting `vth` from the schematic and rerunning kept `gm` and returned 0.7 V. Both netlists stayed byte-identical. The T50 modes also passed again on Ubuntu with VS Code 1.90.0.
- `./check.sh` on macOS passed 594 Python and 283 TypeScript tests, translations and packaging. No manual keyboard or visual check, WSL2 or Remote SSH run.

## Read-only comparison previews (part of P3, 2026-12-30)

- The [two intents](lint.md#preview-a-comparison) follow the editor examples at kirima-lint `69acccd`. The service validates suggestions, then sends only intent IDs and the SHA-256 of the original expression. The editor checks its text and reconstructs the diff from those two names. Applying edits and running lint are outside this check.
- `./check.sh` passed on macOS and Ubuntu with 596 Python and 285 TypeScript tests, translations and packaging. `scripts/check-lint.py --mixed` matched the reports. Tests reject different originals, repeated or unknown choices, changed replacements and complex expressions.
- VS Code 1.151.1 on macOS and 1.90.0 on Ubuntu passed 113 steps each. The test reacquires the active editor after returning from a diff. It covers Quick Fix, both choices, cancellation, clearing the report, expiry and unchanged source bytes. No WSL2, Remote SSH or manual visual inspection.

## Include information in synthetic lint inputs (2026-12-30)

The synthetic reports for included files now name the header and its path in `inputs[].includes`, following kirima-lint `5c043b7`. The selected inputs have the same information. All previous assertions are unchanged. Before changing the reader, the fixture update passed `./check.sh` on Ubuntu with 596 Python and 285 TypeScript tests, translations and packaging. No desktop or remote test of this fixture-only revision.

## Checking the search order for lint headers (2026-12-30)

- The [reader](lint.md) follows the include edges from the selected sources. It checks the including file's directory and the ordered include directories, and tracks missing candidates up to the chosen file. A new header earlier in this order invalidates the result even if its bytes match. The service rejects unreachable inputs and searches it cannot reproduce.
- On macOS and Ubuntu, `./check.sh` passed 599 Python and 285 TypeScript tests, translations and packaging. `scripts/check-lint.py --mixed --includes` on macOS checked the examples with kirima-lint, a modified configuration and both cases of a new header shadowing an old one.
- VS Code 1.151.1 on macOS and 1.90.0 on Ubuntu passed 114 steps each, including creating an earlier header and reopening after its removal. No WSL2 or Remote SSH run.

## WCP cursor movement between errors (IO-02, 2026-12-30)

- The [optional viewer check](acceptance.md) passed on macOS with kirimasim `9f103dfb2474` and Surfer 0.7.0. After checking digests, replays and the first error of a failed attempt, `--check-error-places` selected the second error at tick 6000 and returned to tick 1000 in one linked window per format.
- On Ubuntu arm64 the ordinary check used kirimasim 0.7.5 for x86-64 under emulation. With a small Xvfb screen a hidden window stopped answering. With Openbox and 8000 × 5000 pixels it passed. In a separate check, the reader and Surfer on Ubuntu also acknowledged both positions in the VCD and FST generated on macOS by the newer simulator.
- On macOS `./check.sh` passed 599 Python and 285 TypeScript tests, translations and packaging. The WCP replies do not check the visible cursor. No manual inspection, native x86-64 Linux, WSL2 or Remote SSH test.

## Selecting a whole lint finding (P2 and P3, 2026-12-30)

- In VS Code 1.151.1, the selection made by **Show Lint Findings…** opened neither picker when the active end was just after the mark. Reversing the selection worked. Both commands and Quick Fix now require the entire selection to fit within the finding. A cursor just after it remains outside.
- `./check.sh` on Ubuntu passed 599 Python and 285 TypeScript tests, translations and packaging. VS Code 1.151.1 on macOS and 1.90.0 on Ubuntu passed 115 steps each, including both selection directions, a selection extending past the mark and a hover at the exclusive end. No WSL2 or Remote SSH test.

## Opening the exact lint report from a gate receipt (P1, 2026-12-30)

- The [mixed fixture](../test/fixtures/lint/project) is from kirima-lint `50404d8`. Its selections contain `reportSha256` and `exitCode` in addition to the configuration and input list. Opening them previously failed. The reader now checks both fields together and rejects mismatched languages, changed whitespace, malformed digests and non-integer or inconsistent exit codes.
- The CLI changed the testbench fingerprint in both languages with declaration-aware fingerprints (`aa605bd`). The original P1 comparison against `69acccd` detects this difference and remains intact. With the newer CLI, `scripts/check-lint.py --project --mixed --includes` passed on macOS. The English and Japanese reports matched their receipts, including the baseline, new comparison, waiver and header.
- `./check.sh` passed on macOS and Ubuntu with 601 Python and 285 TypeScript tests, translations and packaging. VS Code 1.151.1 on macOS and 1.90.0 on Ubuntu passed 116 steps each. The mixed fixture is a temporary workspace folder only for its own test. Two files called `check.sv` have different marks and only the new testbench finding offers a preview. No WSL2 or Remote SSH run.

## Lint input roles and preview eligibility (2026-12-30)

- In a synthetic mixed run a comparison still offered a preview after assigning its testbench directory to RTL. A reversed role on the finding and a severity of error could also offer a preview. Following the editor contract at kirima-lint `50404d8`, the [reader](lint.md) checks the most specific role and the precedence of external directories. It refuses directory aliases and checks the mapped findings against the selected roles. Only a project testbench warning can offer the two choices.
- `./check.sh` on macOS and Ubuntu passed 604 Python and 285 TypeScript tests, translations and packaging. The VSIX contents hashes matched. VS Code 1.151.1 on macOS passed 116 steps from the package, including the bilingual project. No WSL2, Remote SSH or physical x86-64 Linux run.
- On macOS `scripts/check-lint.py --project --mixed --includes` passed with the trusted CLI, the six circuits from `scripts/check-spice.py` matched, and all optional `scripts/check-v1.py` checks passed with kirimasim `9f103dfb2474`, including both waveform formats and cancellation.

## Development package on macOS and Ubuntu (2026-12-30)

- At `defd621` the same VSIX passed 116 steps per combination on macOS and Ubuntu arm64 with VS Code 1.90.0 and 1.151.1. Each included Restricted Mode. The package contains 117 files, 1,253 translated messages and 78 package keys. Its SHA-256 was `423d0dc1237a41ec0d29e4f9649e75e57abbf59b03701cf21e802a80286ac314`. The manifest still says 0.1.0. This is a development build only.
- The package also passed ten real kirimaspice suites. Both editors on both hosts passed `spice-values` and `spice-retry`. Both Ubuntu editors passed `spice-no-retry` with v0.0.5. The six circuits in `scripts/check-spice.py` matched both that tag and `60f1a7ae` on Ubuntu.
- On Ubuntu, a clean archive and `npm ci` passed `./check.sh` with Python 3.14.7 as well as the earlier 3.12.3 run. Both passed 604 Python and 285 TypeScript tests. The x86-64 Linux release of kirimasim 0.7.5 under emulation passed `scripts/check-v1.py` with every option except `--check-error-places`, which requires a later build. On macOS `scripts/check-uvm.py` (template `30ee8b0`), `scripts/check-formal.py` and `scripts/check-unr.py` passed, including one HIT, one MISS and two NOT_RUN verdicts.
- GitHub CI on Ubuntu and the AI policy check passed at `a296db6`. The checks above ran locally. No WSL2, Remote SSH, physical x86-64 Linux or manual visual or keyboard test. No release.

## Macro argument and randomization links (P2, 2026-12-30)

- The reader dropped all links when the primary range came from a macro. Following kirima-lint `f4df0ce`, the [list](lint.md#macro-arguments-and-randomization) now keeps checked physical arguments without marking the expansion or offering edits. The nested macro example is synthetic. The constrained randomization example comes from kirima-lint `b095743`.
- `scripts/check-lint.py --project --arguments --mixed --includes` passed on macOS with the trusted CLI. Both languages located two distinct pairs of `?` and `%s` after non-ASCII text, the randomization call, both operands and both declarations. Cancellation, clearing, invalid coordinates and links outside the input list were checked.
- `./check.sh` passed on macOS and Ubuntu with 607 Python and 286 TypeScript tests, translations and packaging. VS Code 1.151.1 on macOS and 1.90.0 on Ubuntu passed 118 steps each. WSL2 and Remote SSH were not run.

## Lint diagnostics for unopened project files (part of P5, 2026-12-30)

- The [Problems collection](lint.md#project-diagnostics-in-problems) now belongs to the verified report. It keeps diagnostics through editor closes and releases them on changes to the selection or inputs. Matching language diagnostics take precedence even when the file is closed. Opening a report opens no source tabs.
- `./check.sh` passed on macOS and Ubuntu with 607 Python and 286 TypeScript tests, translations and packaging. VS Code 1.151.1 on macOS and 1.90.0 on Ubuntu passed 119 steps each. Two unopened files with the same relative path in different roots have independent lifetimes. The check also covered opening and closing, a language diagnostic arriving and disappearing, and switching reports. No WSL2 or Remote SSH run.

## Opening a pre-regression lint gate (part of P5, 2026-12-30)

- The folder command requires `report.json` and a selection with a matching report digest and exit code. A passed check with findings stays distinct from a clean pass, a failed check and an incomplete check. No state is inferred for the subsequent regression.
- On macOS `scripts/check-lint.py --project --arguments --mixed --includes` and a separate run of kirima-lint's `tools/lint_gate.py` passed with trusted tools. Both languages showed one new finding, one known debt and one waiver on exit 1. A clean run passed on exit 0. A run with invalid input exited 2 and could not be opened as a complete gate.
- `./check.sh` passed on macOS and Ubuntu with 608 Python and 287 TypeScript tests, translations and packaging. VS Code 1.151.1 on macOS and 1.90.0 on Ubuntu passed 120 steps each. No WSL2, Remote SSH or automatic link from kirimasim-regress.

## One lint approval per finding (P3, 2026-12-30)

- Reproduced a false pass with a single baseline entry and two findings sharing a rule and fingerprint. Following the [producer's matching rules](https://github.com/kurochan001/kirima-lint/blob/3e73694/docs/POLICY.md), the reader checks the status of every occurrence. New tests cover overlapping files, unused entries, a missing match, expired and malformed waivers, and identical fingerprints under different rules.
- `./check.sh` passed on macOS and Ubuntu with 613 Python and 287 TypeScript tests, translations and packaging. VS Code 1.151.1 on macOS and 1.90.0 on Ubuntu passed 120 steps each. On macOS `scripts/check-lint.py --project --arguments --mixed --includes` and the separate gate runs (exits 0, 1 and 2) passed. No WSL2 or Remote SSH run.

## Reading and expiring reviewed waivers (P3, 2026-12-30)

- A verified waived item exposes its reason, reviewer and inclusive UTC date. The reader and extension recheck the first applicable deadline. Tests with a fixed clock cover the day boundary, unused entries, multiple waivers and long delays. They did not change the host clock or wait through real midnight.
- `./check.sh` passed on macOS and Ubuntu with 615 Python and 289 TypeScript tests, translations and packaging. VS Code 1.151.1 on macOS and 1.90.0 on Ubuntu passed 120 steps each, including the two-language waiver picker. The CLI project, argument, mixed and header checks passed on macOS.
- A separate macOS check used the [kirima-lint generator at `256d41f`](https://github.com/kurochan001/kirima-lint/blob/256d41f/tests/range_matrix.py). For each of 720 cases, an earlier CLI invocation supplied the selection. The reader's 516 primary and 1,692 related UTF-16 ranges matched the CLI's SARIF locations, including file names with Japanese and emoji, LF, CR, CRLF, BOM, headers and macros. No WSL2 or Remote SSH run.

## Scope lint notifications to their selection (P5, 2026-12-30)

- Both open commands now identify the checked profile and configuration digest prefix. The notification follows a single live selection. The palette lists all active reports. A test uses two roots with the same file name, different tops and defines and a second open with identical settings. It checks that define values stay hidden and an old notification cannot open the replacement.
- `./check.sh` passed on macOS and Ubuntu with 615 Python and 290 TypeScript tests, translations and packaging. VS Code 1.151.1 on macOS and 1.90.0 on Ubuntu passed 121 steps each. The suite called the picker with each selection token. Manual notification clicks, WSL2 and Remote SSH were not tested.

## Review counts on clean and failing lint gates (P3, 2026-12-30)

- The reader counts ambiguous keys and unused, unmatched and expired entries independently. A passing gate with no findings can still need policy review. `scripts/check-lint.py --project --arguments --policy --mixed --includes` matched the trusted CLI on macOS in both languages. The native notes and independent counts agreed for all four cases, including an expired waiver that was also unused.
- `./check.sh` passed on macOS and Ubuntu with 617 Python and 291 TypeScript tests, translations and packaging. VS Code 1.151.1 on macOS and 1.90.0 on Ubuntu passed 122 steps each, including a clean gate with no diagnostics and both waiver counts. No WSL2 or Remote SSH run.

## A repeatable range check with a current kirima-lint (2026-12-30)

- `scripts/check-lint.py --current` on macOS checked both languages, three newline conventions and optional BOMs on the four editor examples. The saved and fresh reports and SARIF agreed on 48 primary and 156 related ranges in 48 cases. Separate negative checks shifted each kind of range by one column in memory and the script detected both. The project, macro, randomization, policy, mixed and header checks also passed. The original strict check for `69acccd` is unchanged and was not run with that older build.
- `./check.sh` passed on macOS and Ubuntu with 617 Python and 291 TypeScript tests, translations and packaging. The script and acceptance notes do not change the extension or service. The real lint CLI ran on macOS only. No separate desktop, WSL2 or Remote SSH run for this script.

## Packaged extension, saved lint reports and real simulators (2026-12-30)

- Built the development VSIX from `0943c4d`. The package SHA-256 was `c0fd5bfb0d90112b79d7f2490ae80e2f6d0820e2f109374c63065b8f2306b1f8`. The manifest retains 0.1.0. Both VS Code 1.90.0 and 1.151.1 on macOS and Ubuntu 24.04 arm64 ran the files unpacked from this same VSIX and passed 122 steps each, including Restricted Mode.
- On Ubuntu, the packaged reader on Python 3.12.3 and 3.14.7 returned the same findings, gates and editor digests as macOS in all 720 generated cases. These checks used files produced by the macOS kirima-lint CLI. They included 516 primary ranges and 1,692 related ranges.
- On macOS, `scripts/check-v1.py` with every option passed against kirimasim `9f103dfb2474`. Both VCD and FST placed checker A at tick 6000 among five error sites. On Ubuntu, the x86-64 Linux package of 0.7.5 passed under emulation with every option except `--check-error-places`, which requires a later build.
- The same VSIX passed the three real kirimaspice suites on both editors and both systems. `spice-values` and `spice-no-retry` used builds from v0.0.5 (`b77303b9`). The four failure cases exited 1 without a retry pause. `spice-retry` used a local macOS binary advertising `retryStep/1` and an Ubuntu build from `60f1a7ae`. A failed retry left the step available, advancing after a setting change succeeded, and stopping kept thirteen accepted points. Both builds on each system matched all six `scripts/check-spice.py` circuits.
- The hosted CI and AI policy checks still refer to `a296db6`. No WSL2, Remote SSH, physical x86-64 Linux, manual keyboard or notification checks. No push or release.

## Documentation and packaged help (2026-12-30)

- The [integration results](acceptance.md#integration-results) now distinguish the accepted versions from the development VSIX. Clean builds of `0de9dce` passed on macOS and Ubuntu with Python 3.12 and 3.14. The Ubuntu package matched the tested VSIX from `0943c4d` byte for byte.
- For this documentation update, the English and Japanese references matched all 46 command titles and 16 settings in the manifest. The specification lists all 46 command IDs. All seven lint commands matched their guides. Local links in 46 Markdown files passed, as did `git diff --check`.
- On macOS, `./check.sh` passed 617 Python and 291 TypeScript tests, 1,269 translations and 79 package keys, and packaging. `scripts/check-lint.py --current` passed with the trusted CLI. Compared with the tested package, only `extension/readme.md` changed. No new desktop, Ubuntu, WSL2 or Remote SSH run for the documentation update.

## Lint screenshots in VS Code (2026-12-30)

- Captured the [editor and Problems](../README.md#saved-lint-reports), [hover](lint.md#in-the-editor), [mixed project](lint.md#open-a-pre-regression-lint-gate), [comparison choices and diff](lint.md#preview-a-comparison) in English and Japanese on macOS. VS Code 1.151.1 loaded the extension from the development VSIX used for the documentation update above. The temporary profiles used the grammar from SystemVerilog 0.15.0 for syntax highlighting.
- With copies of the [saved examples](../test/fixtures/lint), the desktop script checked the diagnostic span on `got != exp`, the proposed expression and the two diagnostics remaining after all source tabs closed. The list retained the third, waived finding. The fixture copies matched the originals after capture. No new CLI run, full desktop suite, Ubuntu, WSL2 or Remote SSH check for these screenshots.
- VS Code’s Markdown renderer produced one lint image in each README and five in each guide, all with matching language, existing paths and alt text. All ten PNG files passed integrity checks. Local links in 46 Markdown files and `git diff --check` passed. On macOS, `./check.sh` passed 617 Python and 291 TypeScript tests, translation checks and packaging.
