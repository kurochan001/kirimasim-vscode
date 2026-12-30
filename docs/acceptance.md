# Acceptance tests and data for checking

[日本語](acceptance.ja.md) · [README](../README.md) · [Specification](spec.md) · [Interfaces](interfaces.md) · [Glossary](glossary.md) · [FAQ](faq.md)

Draft specification 0.2 · Updated 2026-12-30

For each run record the host, tool versions, commit, input hashes, expected and observed results, and reasons for skipping any steps. The test IDs in section 2 identify requirements. One requirement can have several automated checks.

## Integration results

### Development build checked on 2026-12-30

The [desktop record](history.md#packaged-extension-saved-lint-reports-and-real-simulators-2026-12-30) covers a single VSIX built at `0943c4d`. The subsequent documentation commit `0de9dce` passed the following clean builds. Ubuntu reproduced the tested VSIX byte for byte.

| Check | macOS arm64 | Ubuntu 24.04 arm64 |
|---|---|---|
| `./check.sh` on each Python version | 3.12.14 and 3.14.7 | 3.12.3 and 3.14.7 |
| Tests per interpreter | 617 Python, 291 TypeScript | 617 Python, 291 TypeScript |
| Japanese localization | 1,269 messages and 79 package keys | 1,269 messages and 79 package keys |
| VS Code 1.90.0 and 1.151.1 | 122 steps each, including Restricted Mode | 122 steps each, including Restricted Mode |
| Real kirimaspice on each editor | `spice-values`, `spice-no-retry` and `spice-retry` passed | The same three suites passed |

The macOS kirima-lint CLI generated 720 cases. The reader on both hosts agreed on all findings, including 516 primary and 1,692 related ranges. This is separate from the 48 cases in `scripts/check-lint.py --current`.

The x86-64 Linux package of kirimasim 0.7.5 ran under emulation. Physical x86-64 Linux, WSL2 and Remote SSH remain open for the new checks. The desktop suite did not exercise manual notification clicks or keyboard navigation.

### Earlier acceptance checks

V0, V1 and V2 were accepted on 2026-12-23.

**Schematics from a real kirimasim, reruns and coverage views.** macOS and Ubuntu ran them at `a87ab79`, and WSL2 at `d6e101d`. Ubuntu first replaced WSL2, whose machine was broken. See the records of [Ubuntu](history.md#schematics-reruns-and-coverage-views-on-ubuntu-instead-of-wsl2-v3-run-01run-03-t14) and [WSL2](history.md#schematics-reruns-and-coverage-views-on-wsl2-v3-run-01run-03-t14).

| Check | macOS 27.3 arm64 | Ubuntu 24.04.5 arm64 in a virtual machine | Windows 11 with WSL2, Ubuntu 24.04.4 x64 |
|---|---|---|---|
| `./check.sh` | 433 Python and 140 TypeScript tests | Same counts in CI on x64 | 435 Python and 140 TypeScript tests |
| Desktop suite with VS Code 1.151.1 and 1.90.0 | 95 steps passed with kirimasim 0.7.2 and 0.7.1 | 95 steps passed with a build of `519e542a7` and a real kirimasim-regress | 88 steps passed with VS Code 1.151.1, a build of `2646d6dec` and a real kirimasim-regress. The 7 steps with Surfer were recorded as `skip` |
| [Schematics](#schematics-of-single-modules-p14-m1) from a real kirimasim | The four graphs of the example passed with a build of `8c3c62e21` | The four graphs and the steps by hand passed with a build of `519e542a7`. All 36 inspections were drawn | The four graphs and the steps by hand, done by a script, passed with a build of `2646d6dec`. All 36 inspections were drawn |

The steps with **Backspace** and the focus are newer than this table. They passed [on WSL2 and macOS](history.md#keyboard-focus-in-schematics-v3).

**kirimasim 0.7.4**, the first release with `--schematic`, passed the desktop suite and the checks of schematics on 2026-12-27, [on macOS](history.md#schematics-from-the-published-kirimasim-074-v3) and with its Linux archive [on WSL2](history.md#the-linux-archive-of-kirimasim-074-on-wsl2-v3). WSL2 recorded the 7 steps with Surfer as `skip`. The desktop suite and the steps for schematics also passed [over Remote SSH](history.md#the-word-specification-and-remote-ssh-from-windows-11-v2-v3-and-u3) from Windows 11, with the same 7 steps left out. **kirimasim 0.7.5** passed the same checks on 2026-12-28, [on macOS](history.md#kirimasim-075-and-the-names-of-bins-t14) and with its Linux archive [on Ubuntu](history.md#spice-schematics-and-kirimasim-075-on-ubuntu-s2-s7a-v3), where the archive for x86-64 ran in an emulator. WSL2 has not tried 0.7.5 yet.

**Surfer 0.7.0 with hidden windows.** macOS and Ubuntu passed [the waveform check](#local-waveforms-in-surfer-t16-t17-t39). Step 6 there passed on Ubuntu, and on macOS without the dialogs. All of this needs a [correction](history.md#hidden-surfer-windows-and-surfer-on-linux-t17-map-04) that is newer than `a87ab79`.

**Regression views and schematics at `0802ed4`.** These came after V2. The macOS runs used the same code, one commit earlier. See the [macOS record](history.md#schematics-of-single-modules-p14-m1-step-3) and [WSL2 record](history.md#wsl2-checks-of-the-regression-views-and-schematics).

| Check | macOS | Windows 11 with WSL2, Ubuntu 24.04.4 x64 |
|---|---|---|
| `./check.sh` | 400 Python and 129 TypeScript tests | Same counts with Python 3.14, and the Python tests also with 3.12. 678 messages and 53 package keys |
| VS Code 1.151.1 with kirimasim 0.7.1 | 87 steps and Restricted Mode passed, also with VS Code 1.90.0 | 79 trusted checks, the generated UVM project and Restricted Mode passed. The seven viewer steps were recorded as `skip` |
| [Schematics](#schematics-of-single-modules-p14-m1) from a real kirimasim | The four graphs of the example passed with a development build | Not run, because no release had `--schematic` then |
| [V1](../scripts/check-v1.py) and [U0](#reproducing-t38) with kirimasim 0.7.1 | Not repeated at this commit | Passed, U0 with kirimasim-unr `cf3d3e5` |
| [T21](#t21-on-the-workspace-host) | Not repeated | Passed on the `wsl` host |

**V2 at `e305ac5`.** See the [macOS record](history.md#acceptance-of-v2) and [WSL2 record](history.md#wsl2-checks-of-the-v2-features).

| Check | macOS 27.3 arm64 | Windows 11 with WSL2, Ubuntu 24.04.4 x64 |
|---|---|---|
| Unit tests and translations on Python 3.12 and 3.14 | 334 Python and 106 TypeScript tests per version, 560 messages and 51 package keys | Same counts |
| VS Code 1.151.1 with real tools for preset 4 and U3 | 79 trusted checks, the generated project and Restricted Mode passed | 74 trusted checks, the generated project and Restricted Mode passed. The five viewer steps were recorded as `skip` |
| [T16, T17 and T39](#local-waveforms-in-surfer-t16-t17-t39) with a real Surfer | Passed for VCD, FST and both UNR replays | Surfer unavailable on this host |
| [V1](../scripts/check-v1.py) and [U0](#reproducing-t38) with kirimasim 0.7.1 | Passed with kirimasim-unr `e03afd0` | Passed with kirimasim-unr `e03afd0` and `4864eca` |
| [T21](#t21-on-the-workspace-host) | Not repeated | Passed on the `wsl` host |

**V0 and V1 at the merge `4f28c43`.** See the [macOS record](history.md#macos-integration-checks) and [WSL2 record](history.md#wsl2-checks-after-the-integration) for versions and procedures.

| Check | macOS 27.3 arm64 | Windows 11 with WSL2, Ubuntu 24.04.4 x64 |
|---|---|---|
| `./check.sh` on Python 3.12 and 3.14 | 307 Python and 99 TypeScript tests per version | Same counts. Both hosts also checked 539 messages and 51 package keys |
| VS Code 1.151.1 with real tools for preset 4 and U3 | 74 trusted checks, opening the generated project and Restricted Mode passed | 72 trusted checks, the generated project and Restricted Mode passed. The two local Surfer steps were omitted |
| [T21](#t21-on-the-workspace-host) | Local rehearsal passed | The probe reported `wsl`, refused cross-root comparison and kept `cp_10` available after removing the other root. The launcher ran the probe without matching Windows copies |
| [V1](../scripts/check-v1.py) and [U0](#reproducing-t38) | kirimasim 0.7.1 with kirimasim-unr `22aa3ca` | kirimasim 0.7.1 and 0.7.0 with kirimasim-unr `a34e720`. Each scan on both hosts returned one HIT, one MISS and two NOT_RUN verdicts |
| [Formal checkers](#checking-v1-formal-runs) and [Surfer](#local-waveforms-in-surfer-t16-t17-t39) | Both checkers passed. Surfer acknowledged the signals and tick 5000 for VCD and FST | Tools unavailable on this host |

The [CI workflow](../.github/workflows/ci.yml) runs `./check.sh` outside VS Code. The desktop, real CLI and remote checks above are separate. [T16](#a-formal-sample-and-its-replay-t16), [T17 and T39](#local-waveforms-in-surfer-t16-t17-t39) were added after this merge.

## 1. Checking the first view

[report.json](example/report.json) is test data built along the lines of the [UNR FSM example (Japanese)](https://github.com/kurochan001/kirimasim-unr/blob/ac8f5778eed5cabc7def1dc2d8830afb3d315c60/docs/example/README.md). It uses the native checker's inline `trace`, so that it can be used in an environment without RTL or checkers. Open this file with `kirimasim.openResults`; `npm run test:vscode` does so in T01.

| View | Expected display |
|---|---|
| Runs | `native`, `fsm`, depth 3, overall `INCONCLUSIVE`. The actual process exit code is not obtained |
| Formal | 2 covers. `cp_10` is `COVERED` at sample 2. `cp_11` is `NOT_REACHED` at depth 3 |
| Trace | Selecting `cp_10` shows `{hi,lo}` as `00, 01, 10` in order. The rows are samples 0, 1 and 2 |
| Editor | This JSON alone does not determine a file name or position. No other RTL is opened by guessing |

The first two samples advance with `en=1`, and the upper and lower bits are never both 1. The `en=0` of the last sample does not change the `10` already observed at that sample. Even if `11` can be ruled out by an invariant in this example, the JSON the view receives contains no unbounded proof. Showing `UNREACHABLE` fails the test.

![The trace of the cp_10 witness in report.json has one row per sample: at samples 0, 1 and 2, en is 1, 1, 0, hi is 0, 0, 1 and lo is 0, 1, 0, so {hi,lo} is 00, 01, 10 and cp_10 holds at sample 2. The formal result has sample numbers only. A replay record of the original DUT can show the rising edges of clk at 5, 15 and 25 ns. Only when such a record exists and the observation points are confirmed to match is sample 2 linked to 25 ns. sample=2 is never read as 2 ns.](diagrams/samples-and-time.svg)

For T32 the [formal tests](../tests/test_reader_formal.py) replace a native report or the fork's VCD while `results.detail` checks the plan. The response must identify the replaced file in `changed.path` and keep `COVERED` without a trace or VCD reference. Reopen the stable files to recover the witness.

### Saved lint reports (P1)

Before opening any sources, load `rtl/report.en.json` and `rtl/selected.json` in one example folder and the Japanese pair in another. Check **Problems** for two independent `shift.sv` entries. Changing one selection clears only its entry. Open and close the other file. Its entry stays until the report is cleared or replaced (P5).

In the RTL example put the cursor in `sample[7:0]`. Choose the signed source in **Show Related Lint Locations…**. Only `sample` on the first line should be selected. If a declaration in another file changes while the picker is open, clear the finding without navigating.

In the testbench example use Quick Fix on `got != exp` to try both choices in the [comparison preview](lint.md#preview-a-comparison). Cancelling and previewing leave the source unchanged. Clearing the report expires the diff.

Open [the fixture folder](../test/fixtures/lint) and follow [the selection steps](lint.md#open-a-report) in both languages. Only `got != exp` at (2, 8)–(2, 18) and `sample[7:0]` at (3, 13)–(3, 24) receive marks, one report at a time. Check the controls, hover, keyboard navigation and Problems. Hide the summaries. The sources and diagnostics stay unchanged. Editing one root leaves the other alone. For the original CLI fixtures at `69acccd` run `python3 -I -B scripts/check-lint.py /path/to/kirima-lint`.

For a current trusted CLI run `python3 -I -B scripts/check-lint.py --current /path/to/kirima-lint`. This includes the project, argument, policy, mixed and header checks below. The range check compares saved reports, fresh JSON and SARIF for four examples in both languages, with and without BOM and with LF, CRLF and CR (48 cases). It uses the saved selections with digests of the generated inputs. The current testbench fingerprint changed in [kirima-lint `aa605bd`](https://github.com/kurochan001/kirima-lint/commit/aa605bd). The original full-report check above remains pinned.

With the mixed project at `50404d8` run `python3 -I -B scripts/check-lint.py --project --arguments --mixed --includes /path/to/kirima-lint`. Open the [mixed example](lint.md#open-a-report-with-its-recorded-exit-code). Check that the signed source is in the header and the comparison after the Japanese comment and emoji spans UTF-16 columns 20–30 (zero-based, exclusive end). Cross the English report with the Japanese selection. Expect a refusal and no previous marks.

Open two reports in separate workspace folders. Check the profile and digest prefix against each report. The palette action lists both sets of findings. The notification action lists only its own. Reopen the same report and check that the earlier notification no longer opens a list.

Add `--policy` to the `--project` check to compare ambiguous matches, unmatched debt and expired or unused waivers with `policyNotes` in both languages. A clean gate with an expired, unused waiver must report both counts and no editor marks.

Use **Show Lint Findings…** to find `fixture-only`. The waived item should show 2099-12-31 UTC. Select it and check the reason about `demonstrate_skip`. The waived comparison should have neither a mark nor a Quick Fix.

Run **Open Lint Gate…** on the `en` and `ja` directories of the mixed example. Each must report a failed policy, one new finding, one known debt and one waived finding. Point it at a copy without a receipt or append whitespace to one report. Neither is usable. Restricted Mode must start no service.

### Laying out the three kinds of saved results

Open the repository as the workspace, and try the [UI-09 comparison steps](spec.md#ui-09-comparison-steps-in-v0) with the inputs below. The results still hold their original relative paths. If asked for the working directory of the simulation, choose `docs/example`.

| Input | What to check |
|---|---|
| [Simulation result](example/runs/example/idle-result.json) and [measurements](example/runs/example/idle.json) | `+idle`, exit code 0, `finish`, 40 ns. `tb.dut.cp_10` and `tb.dut.cp_11` each have 4 attempts, 0 successes and 0 vacuous successes |
| The `docs/example/scan` directory with the [UNR completion record](example/scan/manifest.json) | The 2 [points](example/scan/points.json) and their [verdicts](example/scan/report.json) are both `MISS / NOT_RUN`, and there are 0 [candidates](example/scan/review-candidates.json). The hashes of the 2 input files match. The warning about the provenance of the RTL is kept |
| [Formal example from the native checker](example/report.json) | The witness of `cp_10` is shown alongside. Provenance is unverified, so it is not joined automatically. The simulation success count and the UNR verdict do not change |

The two simulation files are reconstructions of the [fixed inputs of UNR (Japanese)](https://github.com/kurochan001/kirimasim-unr/blob/ac8f5778eed5cabc7def1dc2d8830afb3d315c60/tests/fixtures/README.md). `scan` is the output of the same version of UNR processing those inputs. To generate it, `tests/fixtures/l0/idle*.json` was copied to `runs/example/` in a temporary copy of UNR, and `python3 -m kirimasim_unr scan docs/example/plan.json --out scan` was run from its root. The Python version is kept in the manifest. The plan and the RTL are not bundled. Do not search this repository automatically for the input paths in the manifest.

For the `drive` case of T05, `drive*.json` were also copied into the same temporary copy, the file names of `simulation.result` and `simulation.coverage` in a copy of the plan were changed to `drive-result.json` and `drive.json`, and the output was generated into another new output location, `scan-drive`. The [drive inputs](example/runs/example/drive-result.json) and the [`scan-drive` directory](example/scan-drive/manifest.json) are bundled. Regenerating `scan` the same way gives the same `points.json` and `report.json` as the bundled ones.

The [`analyze` directory](example/analyze/manifest.json) is for [T16](#a-formal-sample-and-its-replay-t16). It is the output of `kirimasim-unr analyze docs/example/plan.json --out analyze` at kirimasim-unr [`e03afd0`](https://github.com/kurochan001/kirimasim-unr/tree/e03afd0/docs/example), using its plan, its RTL and the bundled `idle` files. The tools were kirimasim 0.7.1, kirimasim-formal `2e6dd92` and kirimasim-formal-native `2d85e59`. The exit code is 4 because `state_11` stays undecided. One thing was edited by hand: the absolute tool paths in `conditions.executables` of the manifest were reduced to the file names. The manifest carries no hash of itself, and every file it lists is unchanged.

The [`analyze-code` directory](example/analyze-code/manifest.json) and the two `idle-code` files are for [points of code coverage](#lines-and-branches-of-a-unr-plan-ui-09). The RTL is that of the [example of kirimasim-unr](https://github.com/kurochan001/kirimasim-unr/tree/cf3d3e5/docs/example-u3) at `cf3d3e5`. The plan names three missed points and one that was hit, and only the native checker. The simulation used kirimasim 0.7.2 with `--code-coverage=line,branch` and `+idle`. The tool paths in the manifest were shortened in the same way.

To check the fixed data alone, run `python3 tests/test_examples.py` directly under the repository. It uses only the standard library of Python 3.12. Converting line endings also changes the hashes, so the bundled JSON is kept with LF.

For T28, open [the example](example/report.json) with [its plan](example/formal-plan.json). In a temporary copy of the report remove `cp_11` and set the overall status to `COVERED`. Reopen with the same plan. Runs and details must show the raw status, a plan mismatch and missing `cover cp_11`. Then change the plan and confirm that the previous evidence is withheld.

### Saved hierarchy (T13 and T40)

Open [design.json](example/design.json) through Open Results. Expand `demo` in Design. Expect `link`, `\child.0` and `h` in that order. In the second item, expect `[31:16]`, `[0:7]`, `[0:0]`, a scalar and separate packed `[2:0][3:1]` and unpacked `[4:5]` dimensions. Check the assignment to `N`, the four bits of `MASK` and the binding to `demo.link`. In `h` the null port stays at index 1. No source code is needed to open this saved example.

With kirimasim 0.7.1, follow the [two-string example](../README.md#viewing-a-saved-design-v1). Both `group.raw` and `group.utf8` have parent `byte_demo.nested` and display `ÿ`. Only the first shows the raw byte `ff`. Check that `\nested.raw` stays under `byte_demo`. Run [the CLI check](../scripts/check-v1.py) with `--check-extended`. In the export selected by `--instance=byte_demo.nested.group.raw --depth=0`, expect one root and `parentExported=false` with the original parent name. In a temporary copy of the full design, set that row's `parentPath` to `byte_demo` or change `ff` to `f`. Expect a field-specific integrity error in each case.

For T13 and T24, inspect [hierarchy.sv](../test/fixtures/hierarchy.sv) with top `top` and page size 100. Expect 205 instances, one root and two children of `top`. Expand both children. In the accessible labels and tooltips check that each bank has loaded 100 of its 101 direct children. Load the second page under `left`. Only `left` should reach 101 / 101. Its last label must keep the generate scope and the escaped dot in `g[100].\u.x `, including the terminating space. The [desktop test](../test/vscode/suite.ts) also opens a copy containing only the 202 leaves. Expect root counts of 100 / 202, 200 / 202 and 202 / 202, in file order.

Inspect [ports.sv](../test/fixtures/ports.sv) with top `ports_demo` and reopen the design through its run record. In `g` check the interface array `[2:3]`, modport `rd`, type assignment `K` with bounds `[4:3]`, `W=6` from `defparam` and `FLAG` with all eight bits `0x001z10`. In `u` expect two parts each for `concat` and `picked`, including the selections `c[3]` and `c[2:1]`. In a temporary JSON copy delete the final part of `concat` and open the copy directly. Expect `INTEGRITY_ERROR` at `ports[0].parts`. The [reader tests](../tests/test_reader_design.py) also omit a width and check a one-bit mismatch beyond the JavaScript safe integer range.

In `ports_demo` check that `NEG` and `POS` both retain `1101`, with `-3` and `13` respectively. Expect `MIN` to show `-18446744073709551616` and `MAX` to show `18446744073709551615`. Subtract one from the decimal string of `MAX` in a temporary copy. Expect `INTEGRITY_ERROR` at `parameters[3].value.dec` and the original design to remain open. The [desktop test](../test/vscode/suite.ts) checks that a 4,301-digit value still displays with a warning.

The [CLI check](../scripts/check-v1.py) generates a temporary module with 4,096 inputs and reopens its inspection through the saved run. Verify the complete port order, every `[31:16]` range and the four bits of `MASK` across multiple IPC frames. The check includes two 16,384-bit values. `FULL` retains 4,933 decimal digits with the warning. `NEG` retains the sign extension of `-3` and requires no warning. The [desktop suite](../test/vscode/suite.ts) also checks a null port at index 2048 and the final input at index 4095. During transfer of a second instance it replaces the design. The viewer must mark the design changed and show neither partial declarations nor a zero port count.

The [reader tests](../tests/test_reader_design.py) also cover a single parameter spanning five blocks. Only the first and last blocks should read the entire file. Replace a file during a hash check and expect `changed` without a block. The [extension tests](../test/design.test.ts) split a UTF-8 character between blocks and reject mismatched IDs, offsets, sizes or contents.

### Schematics of single modules (P14 M1)

Open [schematic.json](example/schematic.json) and choose **Open Schematic** on `accumulator`. Expect 20 nodes and 24 edges. `clk`, `clear`, `take` and `raw` enter on the left, and `low`, `high`, `held` and `busy` leave on the right. `held` is a latch with a blue frame. Open `half[0].add` with its arrow and go back with the path at the top. Repeat both with the keyboard: **Tab** to the arrow and **Enter** to go in, where the first node must have the focus, and **Backspace** to go back, where the arrow of `half[0].add` must have it. **Shift+Tab** to the path and **Enter** must go back too. Look at the drawing in a high contrast theme.

Then choose **Inspect Design…** on a copy of [schematic.sv](../test/fixtures/schematic.sv) with top `accumulator` and **Hierarchy and schematics**. A click on `held` must open the `always_latch` line of the recorded source. Edit the file on disk. The drawing must show that the inspection changed, and no node may open a source or another instance. Type `half` into **Find a node**. The count must read `1 / 4`, four nodes are marked, and **Enter** moves to the next one. Make the panel narrow, down to about 300 pixels. Every button above the drawing must stay in it, and a click on the drawing must not put a frame around it. With kirimasim 0.7.3 or earlier **Inspect Design…** must say that this version has no schematics.

| Check | Where |
| --- | --- |
| Fields, indices and types of a graph, transfer in blocks, sources and changed inputs | [Reader tests](../tests/test_reader_schematic.py) |
| Every edge is drawn, no node covers another, the same graph gives the same drawing | [Extension tests](../test/schematic.test.ts) |
| Where the focus goes after each level, after **Draw Anyway** and after a click, and keys that are held down | [Page tests](../test/page.test.ts) with a stand-in for the document |
| The real page draws, one level down and up, a node opens its source, a changed input, invalid messages of the page | [Desktop suite](../test/vscode/suite.ts) |
| Every module of a directory of inspections is drawn completely, with the times | `KIRIMASIM_TEST_SCHEMATICS=<directory> node out/test/vscode/run.js trusted` after `npm test` |
| The graphs of a real kirimasim equal the saved example, and all nodes lead to a source | [CLI check](../scripts/check-v1.py) with `--check-schematic` |

### Schematics of SPICE netlists (S2)

Use the [extension built from main](../README.md#building-and-testing) and kirimaspice v0.0.4 or later with `inspect`. Copy [the netlists of the fixtures](../test/fixtures/spice) with their folder `lib` into a trusted workspace, and open `opamp_two_stage.sp`. Choose **Open SPICE Schematic** and confirm the program. Expect 15 elements and 10 nets, `M3` and `M4` above `M1` and `M2`, and `M5` below them.

1. Select `M3`. Its name must be marked in the netlist, and the line at the bottom must read `d=x1 g=x1 s=vdd b=vdd`. Select the wire `x1`. Four places must be marked.
2. Put the cursor on `out` in the line of `M7`. The drawing must select that terminal.
3. Change `W=40u` of `M6` to `W=80u` without saving. The marks must disappear, and a bar must name the unsaved edits. Save. The drawing must show the new value without a question.
4. Write `M9 a b` on a line of its own and save. **Problems** must name that line, and the drawing must stay. Remove the line and save.
5. Open `devices.sp`, enter `X1` with its arrow and come back with **Backspace**. **Show in Netlist** on an element of the body must open `lib/stages.inc`.

For moving symbols (S7a), go on with `opamp_two_stage.sp`:

1. Drag `M5` to the right. Dashed lines must lead to its connections. After you let it go, a question must name `opamp_two_stage.sp.layout.json`. Cancel it. `M5` must go back, and no file may appear.
2. Drag `M5` again and choose **Create File**. Only `M5` and its wires may change. The netlist must not be marked as edited.
3. Press **R**, **X** and **Alt+→**. `M5` must turn clockwise, swap left and right and move by one step. Its name must stay level.
4. Press **Ctrl+Z**, on macOS **Cmd+Z**, four times. The automatic drawing must be back, and the file must be gone. Press **Ctrl+Shift+Z**, on macOS **Cmd+Shift+Z**, once. `M5` must be moved again.
5. Add `R9 out x1 1k` to the netlist and save. `R9` must appear near `out` or `x1`, and nothing else may move.
6. Write a letter in front of the first brace of the layout file and save. A bar must name the file and the error, and the drawing must be the automatic one. Remove the letter and save. The places must be back.

For editing (S7b), use kirimaspice v0.0.5 or later with `inspect --stdin` and a fresh copy of the same netlist.

1. Press **A** and choose **Resistor** and `10k`. The line `R1 n1 n2 10k` must stand after the last element, and `R1` must be selected. Drag from its upper terminal to the wire `out`. The line must read `R1 out n2 10k`. No other line may change.
2. Drag from the lower terminal of `R1` to a ground symbol. The line must read `R1 out 0 10k`.
3. Drag from the gate of `M1` to the wire `x1`. A question must name both nets. Cancel it. The netlist must stay as it is.
4. Double-click `M6`, write `W=80u L=0.5u` and press **Enter**. Only its width may change. Do the same with `W=80u L=` for a value that is not complete: a message must give the reason, and nothing may change.
5. Select `CC` and press **Delete**. A message must appear if a line still names the net `cz`.
6. Press **Ctrl+Z**, on macOS **Cmd+Z**, in the schematic until **Undo** is disabled. The text must be the original one.
7. Type a letter in the netlist and try to delete `RZ` in the schematic. (`R1` went away with step 6.) A message must say that the netlist has changes. Undo it in the editor. The edit must work again.
8. Open `editing.sp`, enter `X1` and change the value of `Rl`. A question must say that `inv` is used twice.

| ID | Case | Where |
| --- | --- | --- |
| T43 | A drawing with a wire moved or left out is refused | [Extension tests](../test/spice.test.ts) and [page tests](../test/spice-page.test.ts) |
| T44 | A subcircuit used twice, nested instances, continuation lines, `.INCLUDE`, CR LF, tabs and names in Japanese lead to the right place | [Extension tests](../test/spice.test.ts). kirimaspice tests the places that `inspect` reports |
| T45 | A netlist edited, saved or replaced while the schematic is open loses its marks until the next inspection | [Desktop suite](../test/vscode/suite.ts) |
| T51 | Restricted Mode starts nothing, a library outside the folder is not opened, and a message of the wrong form is refused | [Service tests](../tests/test_spice.py), [desktop suite](../test/vscode/suite.ts) |
| T52, moving | Move, turn, mirror and undo, in a subcircuit too. The file changes, breaks or goes away meanwhile. The netlist never changes | [Desktop suite](../test/vscode/suite.ts), [page tests](../test/spice-page.test.ts) and [tests of the file](../test/places.test.ts) |
| T52, editing | Place, wire, move, delete and undo in a netlist with comments, continuation lines and a subcircuit used twice. Only the lines concerned change, each step passes the read-back, and undoing everything restores the text byte for byte | [Desktop suite](../test/vscode/suite.ts), [tests of the edits](../test/edit.test.ts), [page tests](../test/spice-page.test.ts) and [service tests](../tests/test_spice.py) |
| — | Every drawing of the five fixtures agrees with its netlist, and nothing covers a symbol or a name | [Extension tests](../test/spice.test.ts) |
| — | The same after random moves, turns and mirrorings | [Placement tests](../test/spice-place.test.ts) |
| — | The fixtures equal the output of a real kirimaspice | `python3 scripts/check-spice.py --kirimaspice <path>` |

The desktop suite uses [a stand-in](../test/fixtures/fake_kirimaspice.py) for kirimaspice. The steps above passed on macOS and [on Ubuntu](history.md#spice-schematics-and-kirimasim-075-on-ubuntu-s2-s7a-v3). WSL2 and Remote SSH are still open. The history has all [checks of S2](history.md#the-schematic-of-a-spice-netlist-s2) and [of S7a](history.md#moving-the-symbols-of-a-spice-schematic-s7a).

### Runs and waveforms of SPICE netlists (S1)

For an automated check of the measurements and missing signals in steps 12–14, use a trusted kirimaspice v0.0.5 or later.

```sh
KIRIMASIM_TEST_SPICE=/path/to/kirimaspice npm run test:vscode -- spice-values
```

The [desktop check](../test/vscode/spiceReal.ts) uses two small circuits. It expects a 1 V peak and a reason why the input never reached 7 V. After a confirmed rerun the inductor has an initial current of 1 mA. With a level 1 MOS transistor the second run preserves `gm` of 300 µS and adds `vth` of 0.7 V. Both netlists must stay unchanged. Follow the manual steps for keyboard access and the appearance of the panels.

This needs kirimaspice 0.0.4 or later. Copy [the netlists of the fixtures](../test/fixtures/spice) with their folder `lib` into a trusted workspace, and open `opamp_two_stage.sp`.

1. Choose **Run SPICE Netlist…**. The dialog must name the netlist, the program and a new directory below `runs/`. Cancel it. No directory may appear.
2. Choose it again, and then **Run**. **Runs** must show the netlist with the state **Finished**, and a panel must show the AC analysis with signals in decibels over a logarithmic frequency axis. No file may appear beside the netlist.
3. Show only `v(out)` and click in the waveform where it crosses 0 dB. Cursor A must stand on the nearest point. The table must show its frequency, gain and phase. **Left** and **Right** must move it by one point.
4. Press **B** and click elsewhere. The table must show the difference as well. Mark a range with **Shift** and the mouse. The panel must zoom into it. Press `0`. The whole range must be back.
5. Choose the operating point at the top. A table must show the voltage of each node.
6. Click `v(x1)` in the table of values. The schematic must open and select the net `x1`. Select `out` there and press **W**. The panel must come to the front with `v(out)`.
7. Change a value in the netlist and save it. Press **W** in the schematic again. A message must say that the files have changed since the last run, with **Run…**.
8. Choose **Open SPICE Waveform** in Explorer for `runs/<id>/waves.raw`. The names of its signals must be no links.
9. Undo the change of step 7, add the line `.options savecurrents` before `.end`, save and run the netlist again. Press **O** in the schematic. The voltage at `out` and the current of `M6` must be those of the operating point in the panel.
10. Choose the AC analysis in the panel and click in the waveform. The values in the schematic must change to magnitudes and phases, and the line above the drawing must name the frequency of cursor A. Press **Left**. Both must follow.
11. Change a value in the netlist and save it. The values must disappear, and the line must say why.
12. For steps 12–14, use kirimaspice v0.0.5 or later with `--result` and `--probe`. First, run a copy of its example [rlc_step.sp](https://github.com/kurochan001/kirimaspice/blob/main/examples/rlc_step.sp) with the added line `.measure tran late WHEN v(out)=7`. Below the waveforms, **Measures** must list `vpeak` with the value in `stdout.log`, and `late` as failed with the reason.
13. Select `L1` in the schematic of the same netlist and press **W**. The panel must say that the plot has no `i(L1)`, with **Run Again and Record It…** beside it. Choose that. The dialog must name `i(l1)` as also recorded. After the run its panel must show this current, and the netlist must be unchanged.
14. Run `opamp_two_stage.sp`. With **Values** on, select the symbol of `M6` and choose `gm —`. The waveform panel must offer **Run Again and Record It…** at the operating point. Cancel once and check that no run starts. Then confirm a run with `@m6[gm]`. Compare `gm` in S with the new operating point and check that the netlist is unchanged.

| ID | Case | Where |
| --- | --- | --- |
| T41 | Raw files in ASCII and binary, several plots, a cut file, a header that promises more points: complete points are shown, and what is missing is named | [Service tests](../tests/test_waves.py), [desktop suite](../test/vscode/suite.ts) |
| T42 | 4 million points with a spike of one point: visible at every zoom level, and only the visible range is read | [Service tests](../tests/test_waves.py), [page tests](../test/spice-waves.test.ts) |
| T51 | Restricted Mode starts nothing and opens no file, and a message of the wrong form is refused | [Desktop suite](../test/vscode/suite.ts) |
| — | The values on the schematic are those of the file at the cursor, bit for bit. They cover nothing, follow the cursor and go after an edit | [Extension tests](../test/spice-values.test.ts), [page tests](../test/spice-page.test.ts), [desktop suite](../test/vscode/suite.ts) |
| — | The measures of a run, also of sweeps and more than 1,000 of them, a report that was changed or is missing, a program without `--result`, records from before it | [Service tests](../tests/test_spice_run.py), [extension tests](../test/spice-measures.test.ts), [page tests](../test/spice-waves.test.ts), [desktop suite](../test/vscode/suite.ts) |
| — | A current that a run lacks is offered, recorded by another run with the same values and shown. An older program starts nothing, and a list that does not fit its record is noticed | [Service tests](../tests/test_spice_run.py), [page tests](../test/spice-waves.test.ts), [desktop suite](../test/vscode/suite.ts) |
| — | A run with an included file, a stop, a timeout, a netlist that changes meanwhile, a program without `inspect`, a record that was edited | [Service tests](../tests/test_spice_run.py) |
| — | From a net, an element and a terminal to the signal and back, in a subcircuit too, and not after an edit | [Extension tests](../test/spice.test.ts), [desktop suite](../test/vscode/suite.ts) |

### Pausing and watching a SPICE run (S3)

This needs kirimaspice v0.0.5 or later, with `--control` in the output of `kirimaspice --help`. Copy [rlc_step.sp](https://github.com/kurochan001/kirimaspice/blob/main/examples/rlc_step.sp) into a trusted workspace and open it.

1. Choose **Run SPICE Netlist Paused…** from the Command Palette. The dialog must say that the run pauses at the first point and that a stop keeps the points. Choose **Run**.
2. A panel must open beside the netlist, with the state **Paused** at 0 s of 1 ms and an axis up to 1 ms. The cursor must still be in the netlist.
3. Press **Step** three times. The number of points must grow by one each time.
4. Choose **Run Until…** and enter `200u`. The run must pause there, with the waveforms up to 200 µs. Choose it again and enter `100u`. The input must refuse it.
5. Choose **Pace…** and enter `100u`. Press **Space**. The waveforms must grow, by about 100 µs in each second. Click in them. The cursor must stay where it is while they grow.
6. Press **Space**. The state must be **Paused**. Choose **Pace…**, clear the input and press **Space**. The run must end at once. The buttons must disappear, and the cursor must still be there.
7. Repeat steps 1 and 4 and press **Stop**. **Runs** must show **Cancelled** with the simulated time, and the waveforms up to 200 µs must stay. Close the panel and choose **Open Waveform** below the run. They must be there again.
8. Set `kirimasim.spicePath` to kirimaspice 0.0.4 and repeat step 1. A message must say that this version cannot pause, and nothing may be started. **Run SPICE Netlist…** must work.

| ID | Case | Where |
| --- | --- | --- |
| T46 | Pause at the start, during a long step, right before the end, twice in a row and after the end: one defined state each time and no lost point | `tests/test_spice_run.py`, and by hand with a mesh of 8,100 nodes |
| T47 | The extension or the service ends during a run: the program ends, and the complete points stay readable | `tests/test_spice_run.py`, `test/vscode/suite.ts` |
| T51, part of S3 | Messages and requests of the wrong form are refused. Restricted Mode starts nothing | `tests/test_spice_run.py`, `test/spice-control.test.ts`, `test/vscode/suite.ts` |

### Settings during a SPICE run (S4)

This needs kirimaspice v0.0.5 or later with `--set` in the output of `kirimaspice --help`. Begin with a copy of [rlc_step.sp](https://github.com/kurochan001/kirimaspice/blob/main/examples/rlc_step.sp) as above.

1. Choose **Run SPICE Netlist Paused…**, then **Run Until…** with `300u`.
2. Choose **Settings…**. The list must show the settings with their present values, such as `METHOD` with `auto`. Select **METHOD** and `gear2`, then **Source or Resistor…**, enter `R1` and `200`. The list must show both. Select **Apply 2 Changes**.
3. A line with the number 1 must appear at 300 µs, and below the waveforms an entry with `METHOD auto → gear2` and `R1 12.6491 Ω → 200 Ω`. The title of the panel must say **changed during the run**.
4. Choose **Settings…** again, enter `TSTOP` with `100u` and apply it. A message must give the reason of the refusal, and nothing may change. Press **Escape**.
5. Press **Space**. Behind the line, `v(out)` must settle without ringing. When the run has ended, **Runs** must show **changed during the run**. Click on the entry below the waveforms. The cursor must go to 300 µs.
6. Choose **Copy as .OPTIONS** and paste into an empty file. There must be an `.options` line with `METHOD=gear2` and a comment for `R1`.
7. Choose **Run Again from the Start…**. The dialog must list the two values and `--set=METHOD=gear2 --set=R1=200`. Choose **Run**. The new waveforms must rise without ringing from the start, and the title must say **other values than in the netlist**. The netlist must be unchanged.
8. Close all panels and choose **Open Waveform** below each of the two runs. The marks and the list must be there again.

| ID | Case | Where |
| --- | --- | --- |
| T48 | Each setting during a run and in a pause, an unknown name, a value out of range, a mixed group: applied completely or refused completely | `tests/test_spice_run.py`, `test/spice-settings.test.ts`, `test/vscode/suite.ts`, and every setting with [a real kirimaspice](history.md#settings-during-a-run-of-spice-netlists-s4) |
| T49 | `TSTOP` extended with a `PULSE` source that has no width or period: the source keeps its waveform | With a real kirimaspice, and in its own tests |
| T51, part of S4 | A message or a request of the wrong form is refused. A program without `--set` starts nothing | `tests/test_spice_run.py`, `test/spice-control.test.ts` |

### Retrying the same step (T50)

Run the [desktop check](../test/vscode/spiceReal.ts) in a disposable profile with the absolute path to a trusted binary. Each command opens a separate VS Code window and writes only synthetic circuits and test data to a temporary project. Run one at a time.

```sh
KIRIMASIM_TEST_SPICE=/path/to/retry-build/kirimaspice npm run test:vscode -- spice-retry
KIRIMASIM_TEST_SPICE=/path/to/v0.0.5/kirimaspice npm run test:vscode -- spice-no-retry
```

The retry check uses the extension's run and control functions. It verifies live points, failure IDs, the node names supplied to the drawing, settings and saved results. It also stops a paused run and checks that the waveform keeps all 13 points. The other check expects exit 1 with no retry prompt. Both checks supply answers to dialogs. Check keyboard navigation, visible marks and the notification buttons by hand.

For steps 1–4, use [kirimaspice with `retryStep/1`](https://github.com/kurochan001/kirimaspice/commit/60f1a7ae), built from `main` after v0.0.5. For step 5, switch to the [v0.0.5 release](https://github.com/kurochan001/kirimaspice/releases/tag/v0.0.5). Save this input in a temporary folder. Open the schematic and run it. Repeat with `adaptive_step=1` for adaptive steps.

```spice
T50
B1 0 a I=time>1n?1m:0
R1 a 0 100k
B3 a 0 I=1u*v(a)^3
.options itl4=1 adaptive_step=0
.tran 0.3n 3n
.end
```

1. With a build supporting `retryStep/1`, check that it pauses just before 1 ns with 13 stored points and marks node `a`.
2. Set `ITL4` to 2 and retry the same step. It must pause again with the same time and point count.
3. Set `ITL4` to 50 and retry. Check the pause at point 14 and that the mark is gone. Resume and expect exit 0.
4. Repeat with `.tran 0.3n 3n 2n`. Controls must work from the notification even with zero points. Stop keeps the accepted points.
5. Run the same input with v0.0.5. Expect exit 1 without waiting for a setting change.

### Inspecting a definition (UI-04, T09 and T32)

Inspect a temporary copy of [design.sv](../test/fixtures/design.sv) with top `demo`. **Go to Source** on `\child.0` must show the exact input in a read-only tab at line 5. Edit the original without saving. The preview must expire, and using the command again must leave the dirty editor alone. Revert the edit and try again. Replace the on-disk source, reopen the design and check that neither an old item nor a new one opens the changed source. The saved hierarchy stays readable.

[Reader tests](../tests/test_records.py) also cover a matching basename in another directory, a missing or altered record, a source or directory replaced by a link, and a change between blocks. The [CLI check](../scripts/check-v1.py) opens the result from its record and compares the definition bytes with the original input.

For T13 and T18, the [execution tests](../tests/test_execution.py) replace the first source while the runner hashes the second at completion. Test both identical bytes and an edit. Expect `sourcesVerified=false` on the live and saved records. The result and original exit code must still be available. With stable inputs, check that the definition or first error can be opened.

For T13, the CLI check also selects `top$1` from a file with multiple top candidates. Its four array elements have labels from `g[0].\u.x [0]` to `g[1].\u.x [1]`. Check those labels after reopening the record.

For T13 and T32, the [desktop suite](../test/vscode/suite.ts) appends a newline to the captured `design.json` before the test tool exits. Expect exit code 0 and **Design output unverified** in **Runs**. The verified `stderr.log` must open. The design must stay closed and have no result link. The [runner tests](../tests/test_execution.py) also remove the file, replace it with a symbolic link or change the version without changing the top. A separate test checks the file size limit. If only the last newline is lost, the JSON still parses but the run must report truncation and withhold the design.

In a disposable inspection of `demo`, change `top` and the corresponding argument in `request.json` to `other` and `--top=other`. Update `requestSha256` in `completion.json` and leave `design.json` untouched. Selecting the result must remove its link, keep the verified log accessible and add no design. Opening the JSON directly should still show four instances without source navigation. In another copy, change only `--depth=all` to `--depth=1` and update the request hash. Expect no result link when opening the record.

### Bin and code coverage (T14)

Open [coverage.json](example/coverage.json) and expect four functional rows and 13 code rows. The line points on line 24 have columns 9, 31 and 45. The two branch arms there have ordinals 0 and 1, with counts 1 and 0 respectively. The continuous assignment has a reason and no count. The reader tests also check a copy with maximum counters, duplicate points, a partial run, and files without code coverage.

Filter to `branch`. Expect 2 matches among 13 code rows, none among 4 functional rows and 2 among 17 rows for the run. The [desktop test](../test/vscode/suite.ts) also checks the accessible labels with an escaped instance name and the default page size of 100. Of 104 rows, 102 match. **Load more** increases the displayed count from 101 to 102. Switching to the sibling instance gives 2 matches.

For T33, switch back and invoke the first **Load more** action again. It must send no request. Invoking the current action twice in quick succession sends one request and loads the last row once. For the [control example](example/control-coverage.json), alternate `expression` and `fsm` ten times with the same instance and limit 3. Expect two distinct continuations. Check that a retry, including a different order of filter keys, reuses its own continuation. Another open of the same file must reject both cursors.

Open **Instances** in **Coverage / UNR**. Its only row is `coverage_demo` with `line 9/10 · branch 1/2`, and its details add one unmeasured line. Below it, **Code coverage** repeats the 13 rows, and the run still counts 17 items. In **Filter…**, choose **All kinds**, **Not reached** and no instance. **Code coverage** keeps the false branch on line 24 and the statement on line 25, and **Functional bins** the one below its threshold.

The [CLI check](../scripts/check-v1.py) filters by the inspected path of `demo.\child.0` with and without its final space. Both spellings select only the unmeasured continuous assignment in `leaf`.

In **Runs**, expect one functional row in each category (threshold met, below threshold, default and unmeasured). Expect 9 executed line points, one with a zero count and one unmeasured. One branch arm ran and one had a zero count. Filter **Coverage / UNR** to branches and verify that the line totals stay visible. The CLI check below runs [coverage.sv](../test/fixtures/coverage.sv) twice with top `coverage_demo` and reopens each saved result. The functional counts must agree. Only the instrumented run has line and branch counts. In **Runs** the plain run should say **No code section in this file**.

Run `python3 -I -B scripts/check-v1.py /path/to/kirimasim` with a trusted binary. If the simulator emits `files.coverage_sha256`, the script checks the digest, appends one newline to a temporary measurement and reopens the saved result through its execution record. Expect `finish`, a mismatch and no rows from that file. The desktop test replaces the file with a different valid JSON document, restores the original and reopens to recover all four bins and 13 code rows. Older results display an unverified association.

For a CLI that supports `toggle`, add `--check-toggle` to the command above. The extra run with `--code-coverage=line,branch,toggle` must give the same four functional rows, 11 line points and two branch arms. The script also compares the signals with the toggle rows of the file. For a desktop check, copy `coverage.sv` into an empty workspace folder and run these commands there.

```sh
mkdir mixed toggle
kirimasim --state=4 --top=coverage_demo --result=mixed/result.json --coverage=mixed/coverage.json --code-coverage=line,branch,toggle coverage.sv
kirimasim --state=4 --top=coverage_demo --result=toggle/result.json --coverage=toggle/coverage.json --code-coverage=toggle coverage.sv
```

Open `mixed/result.json` and check that **Runs** has **Rises and falls of bits** beside the line and branch summaries, and that **Coverage / UNR** has a group **Toggle coverage** with four signals. Open `toggle/result.json` and expect the same signals and four functional rows, with no line or branch summary. Then open [the saved example](example/toggle.json) and compare it with [its description](../README.md#toggle-coverage). Run `toggle.sv` with preset 5 too, and follow a signal to its declaration with **Go to Source**. The [desktop test](../test/vscode/suite.ts) inserts two toggle rows before the other points. Details of the false arm must still show its original position `mixed.json#code.points[7]`.

#### Expression and FSM coverage on 0.7.1

Run the following with an absolute path to a trusted kirimasim. The desktop test uses this binary only for the fourth preset in its temporary profile. Other simulator tests keep their fixtures.

```bash
python3 -I -B scripts/check-v1.py "$KIRIMASIM" --check-extended --check-toggle --check-timing --check-stop
KIRIMASIM_TEST_SIMULATOR="$KIRIMASIM" npm run test:vscode
```

1. Filter [the saved example](example/control-coverage.json) by `expression`, then `fsm`, with instance `control`. Expect 9 rows each. Verify 6 positive and 3 zero expression outcomes, 5 positive and 4 zero FSM counts. Check `skipped@1 = 1`, `true-masked@0 = 1`, `arc@2-0 = 0` and no source preview.
2. Simulate [control.sv](../test/fixtures/control.sv) as `control` with preset 4. Check the exact code option and absence of `--wave`. Verify the same rows after reopening. **Go to Source** must select the expression at line 10, column 17 and the state at line 6, column 11, both one-based. No diagnostic should appear.
3. The CLI check also mixes toggle with expression (`code-3`) and with both expression and FSM (`code-4`). The reader must retain the original ordinals and indices. In disposable copies, try an unknown kind, a repeated identity, a self arc and a contradictory version. Expect `INTEGRITY_ERROR` on supported malformed sections. A future version suppresses only its section.
4. With 0.6.2 or 0.7.0, approve preset 4 once. Expect exactly one run, exit 2, a readable result and two verified streams. Open `stderr.log` from the record and check the [unsupported option message](faq.md#why-did-the-expression-and-fsm-run-exit-with-code-2).

For T07, T26 and RUN-03, run a temporary `module top; initial begin $warning("test"); assert (0); $finish; end endmodule` with the four-state preset. With kirimasim 0.7.1 or 0.6.2 expect `finish`, exit 0, one error, one assertion failure and one warning. Check **Error reported**, **Assertion failures 1** and **Warning reported** on the simulation row in both **Runs** and **Coverage / UNR**, including its tooltip and accessible label. Open the result through its run record and check the same fields. The [desktop suite](../test/vscode/suite.ts) also checks results without `first_error`, an unknown failure count, two timing violations and an information-only run.

For a simulator that reports `timing_violations`, run `python3 -I -B scripts/check-v1.py /path/to/kirimasim --check-timing`. In [timing.sv](../test/fixtures/timing.sv) each data change precedes a rising clock edge by 1 ns. The setup requirement is 3 ns. Run the same file with top `top` and the four-state preset. Expect **Timing violations 2** and a warning icon on both views. Expand the result and check that `$warning`, `$error` and the exit code are all zero. Reopen through the saved record and check again.

For T07 and T14 the CLI check runs [cutoff.sv](../test/fixtures/cutoff.sv) twice. With `--max-time=4ns --max-time-ok`, expect two attempts and zero successes for `cutoff.cp_active`. Without these options it finishes at 8 ns with four attempts and one success. Both exit codes are zero.

To keep the two results for a desktop check, copy `cutoff.sv` into an empty workspace folder. Run these commands there with a trusted kirimasim on `PATH`.

```sh
mkdir cut whole
kirimasim --state=4 --top=cutoff --result=cut/result.json --coverage=cut/coverage.json --code-coverage=line,branch --max-time=4ns --max-time-ok cutoff.sv
kirimasim --state=4 --top=cutoff --result=whole/result.json --coverage=whole/coverage.json --code-coverage=line,branch cutoff.sv
```

Open both `result.json` files. In **Compare Results…**, select `cutoff.cp_active` from each run. Only the first member should show **Partial measurements (time_limit)**. Check the same marker on the bins and code rows and their accessible labels. Open `cut/coverage.json` alone and expect no marker. The [desktop test](../test/vscode/suite.ts) keeps both files’ counts identical to check that the marker follows the simulation result.

In a disposable V1 simulation, leave the arguments intact and point `files.coverage[0]` at a different workspace file, such as [coverage.json](example/coverage.json). Set `files.coverage_sha256[0]` to its exact SHA-256 and update `resultSha256` in `completion.json`. Open the result through the record and directly. Expect the run summary, the original output path in **Runs** and no counts from the other file. **Reopen Results** must keep the warning. The [reader tests](../tests/test_records.py) also check a changed working directory and a symbolic link.

In a temporary copy of [coverage.json](example/coverage.json), change only `definitions` to the synthetic value `functional-99`. Expect **Runs** to name it and **Coverage / UNR** to show 13 code rows, including both branch arms. Restore `functional-1`, change `code.definitions` to `code-99` and reopen. Expect only the four functional rows. The [reader tests](../tests/test_reader_simulation.py) also cover two unsupported definitions and an invalid counter in a supported section.

For T14 and T24, the [desktop test](../test/vscode/suite.ts) puts identical copies of `coverage.json` with two cover statements each at indices 0 and 2. The file at index 1 is missing. Check the labels, paths, tooltips and accessible text for all three groups. Filter to `branch` and open the last of four rows. Its details must show the recorded reference `files.coverage[2] · b/coverage.json` and the origin `multi/b/coverage.json#code.points[5]` relative to the workspace folder. Compare the first cover statement from `[2]` with the same statement in the standalone copy from `[0]`. The simulation member must still identify `[2]` and its path. To check the picker, type `b/coverage.json` in **Compare Results…**. Only the two cover statements from `[2]` should remain.

The [CLI check](../scripts/check-v1.py) samples one of two covergroup instances. Expect 3 regular bins at threshold, 13 below, 6 defaults and 2 unmeasured items. Remove every zero-hit row from a copy. Expect `INTEGRITY_ERROR`. The [desktop test](../test/vscode/suite.ts) removes just the first bin from a copy of [coverage.json](example/coverage.json). Open a simulation referencing that copy and the intact file. Expect **Unreadable coverage file**, exit 0, 4 functional rows and 13 code rows. **Runs** identifies point 0 in `instances[0]`. The [U0 test](../tests/test_scan.py) checks that a matching SHA-256 cannot admit an incomplete file or create a run directory.

The same CLI check runs a macro containing two `if` statements, a `repeat` loop and a `case` without an explicit default. All eight branch rows refer to the macro call. Expect 3 executed arms, 4 with zero hits and 1 unmeasured loop at ordinal 2. In the [reader tests](../tests/test_reader_simulation.py), reversing the measured rows preserves the counts. Removing one side of a decision or supplying the opposite arm from a folded expression must fail with `INTEGRITY_ERROR`.

For a result that accepts multiple coverage files, run the [desktop test](../test/vscode/suite.ts) with a temporary copy of [coverage.json](example/coverage.json), a hard link, another spelling of the name and an independent copy. Check **Runs** for a reference to `files.coverage[0]` on the hard link. Expect 8 bins and 26 code rows if the spelling refers to the original, or 12 and 39 if it names a separate file. The [reader tests](../tests/test_reader_simulation.py) also pair an incorrect hash on the first name with the correct hash on the hard link. Expect `finish` with no measurements from that file.

### Source coordinates (T14, T18 and T31)

With the 0.7.1 source table, the CLI checks all four bins and thirteen code rows from `coverage.sv`. Check a directive in [gate.sv](../test/fixtures/unr/gate.sv) with [the U0 test](../scripts/check-unr.py). The DUT is first on the command line and second in the table. Both covers must point to the DUT. Test an empty entry, an unselected include, a missing digest, a changed record and a dirty UTF-8 editor. No stale preview may appear. A malformed name or out-of-range index must also stop the U0 preview.

The same CLI check defines a macro that deliberately calls `$error` in a temporary include file. Its invocation follows a tab and a comment containing Japanese text and an emoji. Expect the first error at `pos.sv` line 4, byte column 17 (UTF-16 offset 10). Code coverage must distinguish `[0,4,17]` from the next statement at `[0,4,24]`. The desktop suite compares two copies of a directive at `[0,12,0]`. Expect no shared row, an unverified column and the original triple in Details. File number 0 is valid. The CLI check also reopens both the macro result (exit 0) and an elaboration error in a CRLF source (exit 2) through their execution records. Verify the reported path, line, byte column and complete source bytes.

In **Runs**, select **First error** on a simulation of the macro example. Expect the read-only cursor at zero-based line 3, character 10. A diagnostic appears on the preview. Open the result a second time, navigate again and close the second run. The first diagnostic must stay. Change the source on disk. The first preview expires, its diagnostic disappears, unrelated diagnostics remain and Runs still shows byte column 17. The desktop suite uses a synthetic CLI for these steps.

For T13 and T37 the [desktop suite](../test/vscode/suite.ts) pads a design to just over 1 MiB. Open it, lower `kirimasim.maxFileMegabytes` to 1 and expect the original entry to disconnect. A second open must report `LIMIT_EXCEEDED`. While a simulation is running, raise the limit to 2. Reopen the quarantined entry and check all four instances. The original entry stays disconnected. The simulation must finish normally.

For T32, set `kirimasim.maxFileMegabytes` to 1 in a disposable profile and open the macro diagnostic. Grow `pos.sv` to 1,048,577 bytes just before the next source request. Expect `LIMIT_EXCEEDED` with that path, an expired preview and no diagnostic for it. Restore the bytes, reopen the result and navigate again. The [reader tests](../tests/test_records.py) also replace the input or execution log with a file of the same size during a read. Expect `STALE_REFERENCE` for both full and partial reads.

### Opening RTL from coverage (T09, T18 and T32)

Simulate two sources with kirimasim 0.7.1 or later. Put a tab, a comment with Japanese text and an emoji, and two cover properties on one line. In **Coverage / UNR**, **Go to Source** on each row must open a read-only tab at that statement. Edit the source without saving. The tab must expire, and using the command again must leave the dirty editor alone. Revert the edit and try again. Then change the file on disk. The tab expires, but the run stays open and a tab for the other source stays valid.

Put a `` `line `` directive in one of the sources and simulate again. No row may open a file. Repeat this with **First error** and with a definition in **Design**, placing the directive in a source other than the reported one. Neither may open a file, and the result must stay open. Then move the directive to a file that this source includes, with the same outcome. The [desktop suite](../test/vscode/suite.ts) covers these steps with a synthetic CLI.

Simulate [control.sv](../test/fixtures/control.sv) with preset 4 and use **Go to Source** on an expression row. Each measured line must have [its counts](../README.md#opening-rtl-from-coverage), and line 10 the instance `control`. Switch to another tab and back, and to a high-contrast theme. The counts must stay. Close the result. The tab must expire without them. In a design with two instances of a module, rows of different instances must open the same file with different counts.

The [reader tests](../tests/test_source_table.py) also cover a line without a column, an included file, a name outside the coverage root, a name that differs only in case, a repeated name, a missing or altered record, a file replaced by a link, and malformed tables. The [CLI check](../scripts/check-v1.py) opens the source of every code row in the macro example. With kirimasim 0.7.0 or earlier it reports that there is no source table.

### Error locations in a simulation and an attempt (IO-02, IO-06)

Run `python3 -I -B scripts/check-v1.py /path/to/kirimasim --check-error-places` with a trusted build containing [#471](https://github.com/kurochan001/kirimasim/issues/471). The five counts are 3, 1, 1, 2 and 1. The fourth row opens line 8 and suggests tick 6000 in VCD and FST. Expand a failed attempt and check its UVM message separately. A diagnostic rerun must keep the selected location's time. Replace the result and check that the old selection is refused.

With the same build, run `python3 -I -B scripts/check-waveforms.py /path/to/kirimasim /path/to/surfer --check-error-places`. After the regular viewer checks, this opens one more window per format. Surfer must acknowledge tick 6000 for the second error and tick 1000 for the first in the same window. This checks the WCP responses. Check the position on screen separately.

### Regression attempts (T15 and T36)

Open [the synthetic regression](example/regression). Expect one build and four test attempts, two tests outside the selected scope, a known failure of `wrap` with seed 23, a separate diagnostic pass with that seed, and a skipped `stall`. In a temporary copy, append a duplicate of line 3 and one truncated JSON row. Reopen and expect three accepted rows, three rejected rows and line numbers for the errors. Change `finished` to false and keep only the passing rows. The run remains unfinished.

In a fresh copy, keep only lines 2 and 4 of `results.jsonl`. Both rows passed. **Runs** must show **Finished** and **Diagnostic reruns without original results (1)**. Only seed 23 has a warning. Check its accessible label, details and log preview. For the preview, the [desktop test](../test/vscode/suite.ts) supplies a synthetic `tests/wrap-23-wave/output.log`. Restore all five rows and reopen. The warning clears. Duplicating line 3 instead excludes both copies of that line and restores the warning on the diagnostic pass.

For the evidence of an attempt, open [the second synthetic regression](example/regression-evidence). Its rows come from kirimasim-regress `b5c0c29` and a runner that writes fixed values. Only the recorded commands were replaced.

| Attempt | Expected in the details |
|---|---|
| `perf_copy`, seed 1 | Four measurements that pass, and one without a rule that is only observed |
| `perf_copy`, seed 2 | `!` before `latency` (131 of at most 100 cycles) and `stalls` (6 of at most 4), and none before the other three |
| `formal_arbiter`, seed 1 | `grant/onehot` is `bounded` at depth 24 with its least depth of 20, and a note that this is no proof. `!` before `grant/fair`, which should be proven but is violated |

Choose **Open Waveform in Surfer…** on `formal_arbiter`. It offers the traces of `grant/both` and `grant/fair`, and the dialog states that no hash was recorded. The [reader tests](../tests/test_reader_evidence.py) replace each field with malformed values. The verdict must stay, with `FIELD_OMITTED` for that field alone. They also check that the first example gives the same details as before, that failed values survive the limit on their number, and that traces outside the attempt's directory are never offered.

For a regression of kirimasim-uvm-template, open [its example](example/uvm-regression), once as a directory and once as `summary.json`. Both show the parts `sim`, `evidence` and `formal` with 4, 1 and 1 attempts. **Runs** has `FIFO-01` under **Items · fail** and shows **Uncommitted changes on** the commit. In a copy, delete `evidence` and open it again. The other two parts stay, and **Runs** names the missing one. Change `jobs` in the copy of `summary.json`. **Conflicting summary** appears with both numbers. The [reader tests](../tests/test_reader_uvm_regression.py) change each compared field in each part.

For the output of `triage`, `diff` and `bisect`, open [the three files](example/analyses) before their regressions. `triage.json` has groups with 5 and 1 failures and asks for the regression `later`. Open `earlier`. The message changes, because that is another run of the same plan. Select the failure with seed 3 and see its recorded message and log. Open `later`. The message disappears, and the same failure now opens its attempt, line 3 of `results.jsonl`. `diff.json` has six **Newly failing** tests and one **Fixed**, whose two sides open one attempt each. `coverage-diff.json` has three coverage goals that are no longer reached and one rerun that passed. The directory opens as a bisection that ended at `1d8acec9a776`. The [reader tests](../tests/test_reader_analyses.py) refuse each contradiction in these files.

For the files of an attempt, open [the example with a waveform](example/attempt/nightly). It comes from kirimasim 0.7.1 and kirimasim-regress `b5c0c29`, and its FIFO loses an entry with seed 2. Only the recorded commands were replaced, and `regression.json` was shortened.

| Action on `t_fifo`, seed 2, attempt 1 | Expected |
|---|---|
| **Preview Attempt Log** | `output.log` with `FAIL`, then `out/run.log` with `UVM_ERROR tb/fifo_tb.sv(19) @ 405000`. Editing either file expires the preview |
| **Go to Source** | Line 19 of `fifo_tb (provenance unverified).sv`. In a copy, put another `tb/fifo_tb.sv` into `nightly`. The extension then asks which one was used |
| **Open Attempt Result** | **Runs** shows `finish 420 ns` with **judged fail in the regression** and a warning icon, also after **Reopen Results** |
| **Open Waveform in Surfer…** | The waveform of attempt 2. The dialog names 405 ns, attempt 2 and the text of a UVM message as the source. **Open in Surfer** puts the cursor at tick 405000 |

The attempt with seed 1 passed and offers only its log and result. No attempt of this example offers **Rerun Failed Attempt…**, because the example has no `plan.json`. The [reader tests](../tests/test_reader_attempt_files.py) cover the known forms of positions and times, time units of VCD and FST files, reruns that passed, links, files outside the root and `` `line `` directives.

**Running a regression (RUN-01–RUN-03, IO-06).** Copy [test/fixtures/rerun](../test/fixtures/rerun) to a disposable workspace folder. It needs kirimasim-regress and no simulator. Set `kirimasim.regressPath`.

| Step | Expected |
|---|---|
| Choose **▶ Run Regression…** in **Regression**, `plan.toml`, **All Tests** and the selected option, and dismiss the dialog | It names the plan, two tests, three runs, `tb/run.py`, the root and the whole command with `--wave-rerun`. No `runs/` appears |
| The same with **Run** | The notification counts the runs. A regression opens with `order` seed 1 and `level` as `pass`, and two attempts of `order` seed 7 as `fail` |
| **Tests with the Tag quick**, without an option | One attempt of `level`, and the message that everything passed |
| **Choose Tests…** and only `order` | Seeds 1 and 7 and nothing else |
| Move `plan.toml` to a new folder `vplan` and choose it there | The dialog still names the folder that contains `tb` as the root |
| Rename `tb` and choose the plan again | The extension asks where the files of the plan are. The dialog names `tb/run.py` as not found |
| Create the file `slow`, run the plan and choose **Cancel** | **Unfinished** and **Interrupted**. The process whose number is in the file `pid` has ended |
| Make a workbook with `kirimasim-regress plan export plan.toml --xlsx plan.xlsx` and run it | No choice of tests. The dialog says that their names are unknown. The verdicts are the same |
| Choose a CSV plan with `defaults.csv` beside it. Change `defaults.csv` while the dialog is open, then **Run** | The dialog names both files. Nothing starts, and a new confirmation is needed |

The [desktop test](../test/vscode/suite.ts) does most of these steps, and the [service tests](../tests/test_regress_plan.py) add malformed plans, links, a changed plan, another selection in the result and saved records.

**The regression of a UVM project (RUN-01–RUN-03, U8).** Copy [test/fixtures/uvm_run](../test/fixtures/uvm_run) to a disposable folder, put [fake_regress.py](../test/fixtures/fake_regress.py) into its `scripts`, and open that folder. It needs no other tool.

| Step | Expected |
|---|---|
| Choose **▶ Run UVM Regression…** in **Project** | `smoke` with 1 test, `functional` with 2, and `nightly` with 4 |
| `functional`, the selected option and **Judge the items that rest on assertions and coverage**. Dismiss the dialog | It names `vplan/demo_items.toml`, 3 of 4 tests, 4 runs and the whole command with `--wave-rerun` and `--evidence`. No `runs/` appears |
| The same with **Run** | A regression opens with `functional` and `evidence` in its row. `sim` holds `order` seed 7 twice as `fail` and two attempts as `pass`, `evidence` holds one as `pass` |
| Create the file `slow`, run `functional` and choose **Cancel** | The message names `runs/<id>/regression/sim`, which opens as **Unfinished** and **Interrupted**. The process whose number is in the file `pid` has ended |
| Delete `slow`, create the file `absent` and run again | **dv.py ended before its summary. Check stderr.log.** The run record has the exit code 3 |
| Open the folder above the project and choose the command | The message asks for the folder of the project itself |

With a real [template project](uvm.md), run `smoke` here and in a terminal, and compare `results.jsonl` of both parts `sim`: the same tests, seeds and verdicts. The [desktop test](../test/vscode/suite.ts) does the steps up to the missing tool except the stop, and the [service tests](../tests/test_uvm_run.py) add the stop, other item tables, links, malformed tables, changed files and saved records.

**Running a failed attempt again (RUN-01–RUN-03, IO-06).** Copy [test/fixtures/rerun](../test/fixtures/rerun) to a disposable workspace folder. It needs kirimasim-regress and no simulator. Make the regression in a terminal there with `kirimasim-regress run plan.toml --out nightly`, which exits with 1, set `kirimasim.regressPath` and open `nightly`.

| Step | Expected |
|---|---|
| Point at the attempts | Only `order` with seed 7 offers **Rerun Failed Attempt…** |
| Choose it and dismiss the dialog | It names `nightly`, `order`, seed 7, `tb/run.py` and the whole command. No `runs/` appears |
| Edit `tb/run.py` without saving and choose it again | The dialog names the file and offers to save it |
| Revert the edit, then **Run** | A second regression with attempts 1 and 2 of seed 7, both `fail`. The details of attempt 2 with `waves.vcd` open. `nightly` is unchanged and still shows its failure |
| Compare with `kirimasim-regress run --rerun nightly --root . --test order --wave-rerun --out byhand` | The same verdicts, reasons and first errors, and exit code 1 |
| Create the file `fixed` and run it again | Attempt 1 passes. There is no second attempt and no waveform |
| Create the file `slow`, run it again and choose **Cancel** | **Unfinished** and **Interrupted**, and the attempt is `not run`. The process whose number is in the file `pid` has ended |

The [desktop test](../test/vscode/suite.ts) does the same with [a synthetic tool](../test/fixtures/fake_regress.py), or with the real one if `KIRIMASIM_TEST_REGRESS` names it. The [service tests](../tests/test_rerun.py) add a changed regression, a plan of another run, links, a tool that ignores the stop, a full disk and saved records.

Set `finished=false` and `cleanup_error=true` in a copy of `regression.json`. Expect **Unfinished** and **Cleanup failed**. Set `finished=true` with the same cleanup error. Expect **Conflicting completion flags (finished=true)** and the cleanup failure. The attempt counts stay unchanged.

For a replay, the [desktop test](../test/vscode/suite.ts) selects `counter/wrap` with seeds 23 and 42 and `counter/stall` without a seed. Expect **Replay selections with results** to show 2 of 3. Both attempts with seed 23 appear. The build and the skipped test bring the total to four rows. Line 2 (seed 17) is excluded with `REPLAY_MISMATCH`. Check for both **Missing replay results** and **Partially loaded**. The [reader tests](../tests/test_reader_regression.py) also cover an unfinished replay, a duplicate and a completed replay with only a build.

In a fresh copy, append line 2 with `class` set to `"fail"` and `first_error` set to `null`. Then append line 3 with `seed` set to `77` and `wave` set to the number `1`. Expect **Finished** and **Partially loaded**, four accepted rows and three rejected rows. **Runs** identifies the duplicate on lines 2 and 6 and the invalid fields on lines 6 and 7. Seed 17 disappears. Seed 23 keeps both verdicts, and only the diagnostic rerun can preview its log. Restore the five original lines and reopen. Check that the warnings disappear, seed 17 returns and both seed 23 log actions are available.

Create two temporary copies with different plan digests and seeds. In the first copy replace `results.jsonl` with a symbolic link to the second copy's file. Open the directory and each member in turn. Expect `REFUSED` identifying the link and no attempts. Restore the original and repeat with `regression.json`. The [desktop test](../test/vscode/suite.ts) restores the original rows and reopens the quarantined entry. Expect seed 23 again. The [reader tests](../tests/test_reader_regression.py) also check that redirecting a member after opening withholds the log.

The reader tests replace the entire run after reading the plan, retarget a directory link and create or edit rows while opening an unfinished run. Expect `STALE_REFERENCE` with the affected path and no run ID. Reopen the stable files and verify the new plan and seed together. During a log read, edit either input or retarget the directory link. Expect `changed` with the affected path and no log.

For T15 and T32, view the details of the known failure and edit `results.jsonl` without saving. Check that `known_issue = demo-1` remains and `directory = tests/wrap-23` disappears until you revert. The [reader test](../tests/test_reader_regression.py) replaces the plan while hashing the rows. Expect the same omission and `changed.path` pointing to the plan.

For T15 and T32, create both a hard link to `results.jsonl` and a separate copy before opening a temporary regression. Leave all detail tabs closed. Insert a space at the start of the copy and save it in VS Code. The run must stay open. Repeat through the hard link. If both paths still identify the same file after saving, expect **changed** even without a notification for the original path. If the save broke the link, save the original to trigger the change. Reopen and check all five attempts under a new viewing ID.

For RUN-05 and T32, a file notification without a change must leave the result alone. Open `report.json` and show the trace of `cp_10`. Write the same bytes to the file, then replace it with another file of the same content. The result, its viewing ID, the trace and a comparison must stay. Append a newline. Expect **changed**, no trace and no comparison.

| Case | Expected | Automated check |
|---|---|---|
| Same content in any watched file of a bundled example, a run record, its log or its RTL | Stays open | [Reader](../tests/test_reader_ipc.py) and [record tests](../tests/test_records.py), which repeat each case with a changed and a deleted file |
| A log that was missing or did not match at opening | **changed** after any notification, because there is nothing to compare | The record tests and the [desktop suite](../test/vscode/suite.ts) |
| The check fails or times out, or the result is reopened during it | **changed** after a failure. A reopened result is checked again | [Notification tests](../test/reports.test.ts) |

In a disposable regression, make the first seed 23 log a hard link to the diagnostic rerun’s log. **Preview Attempt Log** must explain the conflict for both attempts without showing log text. Keep the known failure and diagnostic pass visible. Restore the original files separately and preview both again. The [reader tests](../tests/test_reader_regression.py) also cover links to the two inputs and to a rejected attempt’s log, and a directory containing an existing link that moves into place during a read.

Use `npm run test:vscode` to check two different `output.log` files for seed 23. The first preview masks a synthetic token and breaks a command link. Edit the first file without saving. Only its preview expires. Revert, preview again and replace that file on disk. The original text must disappear and the rerun must stay readable. Choose **Preview Attempt Log** again to see the new text. Changing `results.jsonl` invalidates both attempts.

During the single prefix read, overwrite the log with the same number of bytes and a new modification time, replace it, move its parent and recreate the path, substitute a link to the retry, or delete it. In each case the [reader tests](../tests/test_reader_regression.py) expect an error and no preview text. The desktop suite simulates a stale file response before any watcher event. The earlier preview must expire and the retry must remain readable.

The reader tests also put both attempts in the same recorded directory. Expect both verdicts and no log action. A link to another attempt's directory or log must fail. Place a three-byte UTF-8 character across the 96 KiB boundary and check that the preview stops before it. A file above the configured size limit must still be refused.

Repeat with `tests/wrap-23` and `tests/WRAP-23`, then with the composed and decomposed spellings of `tests/café`. If both names refer to one directory, neither attempt may preview its log. If the directories are distinct, check that each preview shows its own text. The reader tests create these directories both before and after opening the results.

## 2. List of tests

The stage of each test is given in the second column. V0 runs T01–T11, T18, T21–T24 and T26–T35. From V1 on, the tests of that stage and of all earlier stages are run again. Broken data are always made in a temporary copy, and the hashes of the original artifacts are confirmed to match before and after the test. When only a contradiction in content is tested for UNR, the hashes in the manifest of the temporary copy are also updated.

| Stage | Tests | Count |
|---|---|---:|
| V0 | T01–T11, T18, T21–T24, T26–T35 | 26 |
| V1 | T12–T15, T36–T38, T40 | 8 |
| V2 | T16, T17, T39 | 3 |
| V3 | T19, T25 | 2 |
| V4 | T20 | 1 |
| S2 | T43–T45, T51 | 4, [listed separately](#schematics-of-spice-netlists-s2) |
| S7a, S7b | T52 | 1, [listed there too](#schematics-of-spice-netlists-s2) |
| S1 | T41, T42 | 2, [listed separately](#runs-and-waveforms-of-spice-netlists-s1) |
| S3 | T46, T47 | 2, [listed separately](#pausing-and-watching-a-spice-run-s3) |
| S4 | T48, T49 | 2, [listed separately](#settings-during-a-spice-run-s4) |

| ID | Stage and requirement | Input or operation | Expected result |
|---|---|---|---|
| T01 | V0 · IO-03 | Open `docs/example/report.json` | Matches the first table of section 1. No checker is started |
| T02 | V0 · IO-03 | With the fork, an overall exit code 4 and a VCD for an individual `COVERED` | Undecided and the witness are shown together. In a copy with the VCD removed, the missing evidence is stated |
| T03 | V0 · IO-03 | One each of `BOUNDED_SAFE`, `INCONSISTENT` and `FAILED`, plus a separate bad-input exit code 2 | Safe within the depth, inconsistent assumptions, counterexample and input error are told apart |
| T04 | V0 · IO-03 | Separately: change the sample to 3, duplicate a label, zero targets | The inconsistency is reported. No wrong navigation to evidence |
| T05 | V0 · IO-04 | Open the complete U0 outputs for `idle` and `drive` of the example | The former has 2 missed points; the latter 1 hit and 1 missed. In both, reachability not run and 0 candidates |
| T06 | V0 · IO-04 | Separately: missing manifest, `complete=false`, a changed output file, mismatched IDs | Incomplete and inconsistent are told apart. The merged view is withheld |
| T07 | V0 · IO-02 | Failure before simulation, assertion failure with exit code 0, end at the run limit | None is counted as a normal pass. Missing time is not filled in |
| T08 | V0 · IO-01 | Unknown schema, duplicate key, truncated JSON, a different kind of file with the same name | Only the faulty input is quarantined. Results already shown stay |
| T09 | V0 · MAP-01 | Another instance with the same label, a position with only a file number, a reference after the RTL changed | No guessed join; the original position and the reason are shown |
| T10 | V0 · IPC-01 | 501 items, switching to another run while page 2 is requested, an old response received later | The count and order of the list are kept. Details of another run are not overwritten |
| T11 | V0 · IPC-01 | Unsupported protocol version, the service exiting while reading | The error is shown. A reconnect negotiates again and starts no past run |
| T12 | V1 · RUN-01–03 | Paths with spaces, Japanese and shell symbols, an existing output location, stopping twice | Arguments are kept and old output is unchanged. Only the target's child processes end |
| T13 | V1 · IO-05 | `[31:16]`, an ascending range, width 1, a parameter override, an escaped name | Declared direction and width are kept, and the hierarchy is not split wrongly |
| T14 | V1 · IO-05 | Statements on one line, both directions of a branch, unmeasured, no `code` field, the maximum 64-bit counter | Each is identified. The value `18446744073709551615` is not rounded. Unmeasured is not treated as missed |
| T15 | V1 · IO-06 | Tests with the same name, different seeds, skips, interruption, a broken line in JSONL | Attempts are kept apart. Partial loading is shown, and the plan is not reported as all passed |
| T16 | V2 · MAP-03 | Information with sample 2 only, and a replay record confirming rising edges at 5, 15 and 25 ns | The former shows only the sample number. The latter shows 25 ns after the correspondence of observation points is confirmed |
| T17 | V2 · MAP-04 | Surfer not installed, WCP disconnected, reconnecting | The result lists stay usable, and no old value remains |
| T18 | V0 · MAP-02 | Japanese in UTF-8, characters outside the BMP, macro expansion, several positions on one line | Navigates to the position in UTF-16 columns. If the position is uncertain, shows only the line or the original coordinates |
| T19 | V3 · MAP-05 | Measure modules and cones of 3, 5 and 10 levels on the 25 fixed circuits and Ibex | Record node and edge counts, the median and 95th percentile of layout time, the frame rate while operating on 500 nodes, and the source mapping rate. Check against P14 M0 |
| T20 | V4 · MAP-04 | Pause a run and resume it. Values of the previous run arrive after switching to another run | Stop points and signal values match, and no old annotation remains |
| T21 | V0 · ENV-01–02 | Files with the same basename in 2 roots, also checked on WSL and SSH | Only the specified root and host are read. A local file with the same name is not opened |
| T22 | V0 · ENV-03 | Invoke a command directly in an untrusted folder | Description and text viewing only. Neither Python nor an external CLI is started |
| T23 | V0 · ENV-04–06 | Python missing, an invalid reference, a link outside the allowed scope, data containing a command URI | The reason is stated. A missing interpreter sends no `hello` and leaves no pending request on reader, runner, viewer or project connections. The text can be checked without executing or sending the reference |
| T24 | V0 · UI-01–03 | Keyboard only, high contrast, details after filtering | States can be read as text, and the count shown matches the total of targets |
| T25 | V3 · ENV-07 | Invalid Webview messages, signal names containing HTML, a huge graph | Invalid operations are refused. Signal names are shown as text, and drawing can be cancelled |
| T26 | V0 · IO-02 | `assertion_failures=null` with 1 error; 1 failure with 1 error; a timing violation treated as a warning; a cut-off under `--max-time-ok` | Unknown and 0 are told apart. Failures are not counted twice. Warnings and cut-offs are shown even with exit code 0 |
| T27 | V0 · IO-03 | Depths 1, 2, 256 and 257, `sample=true`, missing rows, a trace that loses a signal partway, a vector without its `signals` entry or with a wrong number of digits, a VCD for another label, each kind of choice that the evidence of the native checker can need, and a broken or unknown condition | Only depths 2 and 256 are valid. A Boolean is not taken as an integer. Each choice is named below the trace, and a condition that cannot be read gives a warning. No navigation to broken evidence, and the other sound results are kept |
| T28 | V0 · IO-03 | `INCONSISTENT` with an early counterexample, the fork's `assumption_depth_raw=0`, overall `COVERED` with an individual `NOT_REACHED`, a target missing from the plan | The counterexample is kept. Legality at the start is not concluded. The contradiction and the missing target are not reported as all succeeded |
| T29 | V0 · IO-04 | Complete outputs with `NO_ATTEMPT`, `UNSUPPORTED`, `MAPPING_ERROR`, a mix of the last two, and bad input with no output | Results are shown with exit codes 4, 4, 2 and 2 in that order. Missing counters are unknown. The last has exit code 2 but no result |
| T30 | V0 · IO-04–05 | 4 attempts, 0 successes and 4 vacuous; an output with only the per-class counts swapped; different exit codes in manifest and report | The first is a `MISS` with a warning. The other 2 are inconsistent. Totals alone are not accepted |
| T31 | V0 · UI-09 · RUN-04 | Compare the three kinds from section 1. Then try different content at the same path, another instance, and a pair with matching grounds | Provenance unverified and mismatch are told apart. Only the pair with grounds is shown in the same row. The original values are unchanged after clearing |
| T32 | V0 · RUN-05 · ENV-06 | After opening, edit the RTL without saving, replace evidence with a link to the outside, and fail a reload | Old decorations and navigation are invalidated. Nothing outside is read. The old result shows the change, and other runs stay |
| T33 | V0 · IPC-01 | The two pages of the [exchange example](interfaces.md#v0-exchange-example), A → B → A, a filter change, an old cursor after release and reconnect | The 2 items are shown in order, once each. The late first A is discarded, and the stale cursor gets `STALE_REFERENCE` |
| T34 | V0 · IPC-01 | A frame exactly at the configured limit and one byte over, a cut connection, an expired response deadline, a raised deadline on the same connection, two responses with the same ID | Within the limit it succeeds. Over the limit, a cut connection and an expired deadline are told apart, and no request is left pending. The raised deadline applies to the next request. A response is applied only once |
| T35 | V0 · ENV-03 · 08–09 | Granting trust, a virtual root, deleting a root while reading, arguments and log lines imitating secret values | Granting trust alone starts nothing. Only the target root is released. The fake secrets do not appear in diagnostic logs or log previews |
| T36 | V1 · IO-06 | All lines pass with `finished=false`, a duplicate of the same attempt, a known failure, a selective run, a cleanup failure | The number read and the completion state are kept apart. Duplicates show their line numbers, and none is reported as the whole plan passed |
| T37 | V1 · RUN-01–03 | Unsaved targets, a race between natural end and cancellation, a disconnect right after a stop request, another process with the same PID | Nothing is saved without asking. Cancellation is not complete before the end is confirmed. Nothing is stopped or rerun right after reconnecting |
| T38 | V1 · IO-04 | Specify a run with waveforms and code instrumentation, and a run for U0, separately | The former shows the arguments that are not accepted, and only the latter is scanned. Saved arguments are unchanged |
| T39 | V2 · MAP-04 | The same Surfer in use by another root or another client | On a conflict, no setting or existing connection is changed. Result viewing continues |
| T40 | V1 · IO-05 | Empty ports, interfaces, scalars, `[0:0]`, multidimensional packed / unpacked, parameters containing X/Z | Empty ports keep their position too. No missing width is filled in, and declared shapes, bit strings and override sources are kept |

### Reproducing T12 and T37

Run `./check.sh` on a POSIX host. [Service tests](../tests/test_execution.py) use disposable executables and real process groups. [Extension tests](../test/execution.test.ts) exercise consent, late responses and the separate runner and reader connections. Run `npm run test:vscode` to check direct invocations in Restricted Mode. The [opt-in CLI check](../scripts/check-v1.py) runs the bundled design and the source position example in a temporary folder.

For an interactive check, copy [design.sv](../test/fixtures/design.sv) to a trusted disposable folder. Add an unsaved comment and request **Inspect Design** with top `demo`. Dismiss, then repeat with **Run from Disk**. The buffer must remain dirty both times. Repeat with **Save and Review Again**. Check for a second preview before any execution, a fresh directory, a hierarchy of four instances and unchanged earlier output.

The [desktop suite](../test/vscode/suite.ts) uses a [test executable](../test/fixtures/fake_kirimasim.py) in its disposable profile. It checks the source SHA-256 before and after saving and distinguishes both `design.json` entries by directory. It selects two sources in reverse order, including spaces, Japanese and shell characters. Two simultaneous simulations of the same top wait for separate signals from the test. Dismissing the picker leaves both running. Stopping the second twice must leave its partial log readable and the first free to finish with the chosen source order.

For T12, T37 and T38, change a selected source, remove the DUT, or replace the executable or its companion with an identical copy while the runner creates `request.json`. Repeat with the U0 plan, result, coverage and source. The [execution](../tests/test_execution.py) and [scan tests](../tests/test_scan.py) check that no process starts. Expect `failedToStart` with `inputsChanged=true`. Open the record in **Runs** and check for a warning and no output actions. A stop accepted during the final input check must give **Cancelled before launch**. Confirm a fresh preview with stable files and check that only the new run starts.

For T12, use the [execution tests](../tests/test_execution.py) and [scan test](../tests/test_scan.py) to occupy a planned output after directory creation. Include a dangling waveform link, both checker directories and a scan directory containing a manifest. Also replace the run directory, its parent or the request. Expect zero launches and unchanged existing files. The desktop suite opens a saved conflict beside an unrelated log and result. Expect **Failed to start**, a warning and no output actions.

For T12, T32 and T37, use a disposable copy of a simulation run. Remove `completion.json` and replace `stderr.log` with a hard link to `request.json`. Expect **End unconfirmed**, `LOG_SHARED` naming both files, no action to open `stderr.log` and a readable `stdout.log`. Restore the original log as an independent file and reopen. Its preview must flag the missing hash. The [record tests](../tests/test_records.py) also check shared streams, links created during reading and conflicts on the first, middle and last blocks. The [T38 tests](../tests/test_scan.py) repeat the check with the U0 manifest and all three outputs.

For T12 and UI-08, use an executable with a missing interpreter. Place `stderr.log` in the directory after the launch fails. The reader must skip the file. Next, occupy a log name between launch and the runner's exclusive file creation. Expect **End unconfirmed**, `LOG_CAPTURE_FAILED` and no output actions. The intervening file must keep its contents. In a separate run let a write to `stdout.log` return only seven bytes. Reopen and verify the hash of those seven bytes.

For a conflict after launch, create `completion.json` while the test simulator waits for release. Let it finish. The file must stay intact and the result must stay unopened. The service tests also replace the directory before reading the result or replace the request during that read. Expect the observed exit code without a result link, tool version or new completion record.

For T37, pause the worker while it writes the request. A stop or connection close must prevent launch and leave only the two records. The [service tests](../tests/test_execution.py) also hold result collection after a natural exit. A late stop must preserve that result and exit code. The desktop suite cancels an unused preview, starts a fresh one and disconnects immediately after `stopping`. Expect **End unconfirmed** until the saved cancellation is checked. A fresh runner must refuse the old ID. The partial log must open without creating another run.

For the timeout race, the service test pauses the worker just after sending TERM to a tool that ignores it. Expect `stopping` and `stopReason=timeout`. Request another stop and check that the sequence number and reason stay unchanged. Release the worker. Expect one TERM, one KILL and a saved cancellation with exit −9. The extension test checks that no `runs.cancel` follows a reported timeout. The desktop suite reopens the record in **Runs** and checks **Time limit reached** and both log entries.

For T12 and T37 the [client tests](../test/execution.test.ts) supply a completion without an exit code, a result for a different path and a `running` reply after `stopping`. Expect **End unconfirmed**, no result, no further status request and no second launch. A natural finish with exit 2 and a valid result after `stopping` must still retain both. In a disposable desktop session, change only the final reply and leave the saved records intact. **View Run Record** should still show the recorded exit and open the checked result.

For T37 and UI-08, let the leader exit with code 0 and simulate a group that remains present. Check the recorded hashes of the retained logs, including a size-limited `stdout.log`. Inspection must hash only `stderr.log` as a log. Expect **End unconfirmed**, **Last recorded** and no result link. In a disposable copy of the timeout record, set `state` to `endUnconfirmed` and reopen it. The log preview must warn of possible incomplete output even with a matching hash. Replace `stdout.log` and reopen again. Only `stderr.log` should remain available.

To interrupt a real simulator, run `python3 -I -B scripts/check-v1.py --check-stop /path/to/kirimasim`. This optional check runs `hold` twice in separate output directories. The first run requests a stop after the startup diagnostic appears in `stderr.log`. The second lets the one-second time limit expire. In each case request another stop during `stopping` and close the runner. Check that the pending snapshot stays unchanged and the saved reason matches the first trigger. Both records must have an exit code, two verified log hashes and no linked result. The check fails if the simulator finishes before the stop can be observed.

For T37 the desktop suite replaces an edited document while the scripted confirmation is pending. It moves the original file aside and opens a different document at the same path. Choosing **Save and Review Again** for the old document must leave the replacement dirty. Dismiss the new preview and verify that neither the file on disk nor the run directory list changed. The unit tests also reuse the version number before starting and between two saves.

The desktop suite tries `Mixed.sv` and `mixed.sv`, then composed and decomposed spellings of `café.sv`. It also checks `straße.sv` and `strasse.sv`, `groẞ.sv` and `gross.sv`, `σ.sv` and `ς.sv`, and dotless `ı.sv` and `i.sv`. If both spellings refer to the same regular file, a dirty document must appear in the preview. If the file system permits two separate files, identical contents must not cause the extension to offer to save the other file. Where the editor can open two dirty documents for one input, expect only **Run from Disk** and dismissal.

In the disposable workspace, edit `edited.sv` without saving and select a separate copy, `chosen.sv`. While the preview is open, replace the copy with a hard link to the edited file. Choosing **Run** must open another preview with both names and only **Run from Disk** or dismissal. Dismiss it, edit both names and run from disk. Check that both edits remain unsaved and the original bytes are intact. T21 keeps links in unrelated workspace folders separate. T32 and T15 also edit hard links to an inspected definition and an attempt log. Only the affected previews expire.

For T21 and T37, add `nested/` as another workspace folder inside the project. Create `nested/child.sv` as a hard link to `parent.sv`. Edit `parent.sv` and start **Inspect Design…** on it. In the [desktop test](../test/vscode/suite.ts), edit `nested/child.sv` while the confirmation is pending and choose **Save and Review Again**. Expect a new preview with both names and only **Run from Disk** or dismissal. Both edits must remain unsaved and the bytes on disk must stay unchanged.

To check the picker interactively, start two long simulations with the same top in a disposable workspace. In **Cancel Run…**, type part of the second output directory name. Check that only that path matches, stop it and open its log. Let the first simulation finish and check the arguments in its saved result.

For UI-01, UI-08 and ENV-05, choose **View Run Record** and open `stderr.log` in **Runs**. Close and reopen the workspace. Use **Open Results…** on the same run directory. Check the recorded exit code and open the design from that entry. No new directory or process should appear. In a disposable copy, omit `completion.json`, check for **End unconfirmed**, then restore the file and choose **Reopen Results**. Replacing the log must hide its contents.

[Record tests](../tests/test_records.py) cover missing, late and conflicting records, links, size limits and changes between log blocks. [Extension tests](../test/records.test.ts) check split UTF-8, masking and interrupted reads. The desktop suite checks disconnect, stale actions, a simulated timeout, both output streams and reload in a real editor. The opt-in CLI checks also reopen the saved records and follow their result references.

For UI-08 and T32, read the first two 512 KiB blocks of a three-block log. Overwrite one byte in the first block without changing the size, then request the last block. Expect `STALE_REFERENCE` with and without a recorded log hash. In VS Code, pin an execution log and select it again. A simulated timeout must show the error and permit a retry. A reported file change must hide the pinned text and disable output actions. After replacing `stderr.log`, reopen the record. Expect a hash warning for that log, with the report and `stdout.log` still available.

The desktop test for T12 and IO-01 replaces a finished simulation result with valid JSON containing a different seed before the reader sees it. Expect no new Runs entry. The next simulation exits with 2 and records 0 in its result. Expect **Exit code mismatch**, with 2 as the observed process code. Open the result through its saved execution record. Expect 2 as the recorded code and no observed code. Changing the completion record must invalidate the linked view while leaving the independently observed result open.

For T13, T18, T32 and T37, run the [record tests](../tests/test_records.py). Replace `request.json` or `completion.json` during a log read, even with identical bytes. Also let a missing completion arrive during the read. For **Go to Source** and **First error**, replace either record or the corresponding result while reading the RTL. Expect `changed.path` to identify the affected file and no preview bytes. The [desktop test](../test/vscode/suite.ts) pins `stdout.log` and reports a changed completion while opening `stderr.log`. Both previews must be withheld.

For T12, T13, T14, T32 and T37, the [record tests](../tests/test_records.py) replace an execution record while indexing logs or opening a linked design. They also let a missing completion arrive and replace a result or a coverage file during opening. The [formal](../tests/test_reader_formal.py) and [UNR](../tests/test_reader_unr.py) tests replace a member of a report and plan or scan while another file is being read. Expect retryable `STALE_REFERENCE` with the changed path, even for a replacement with the same bytes. No new viewing ID is issued. Retry with stable, matching files and check the new view.

For a direct record reload, open `runs/<id>/` and pin `stdout.log`. Append a newline to `request.json` in the temporary workspace. Choose **Reopen Results**. Expect the previous exit code, an integrity error, no output links and no pinned log text. Restore the exact request bytes and retry. Expect a new viewing ID and the original outputs. The [desktop suite](../test/vscode/suite.ts) delivers the integrity error before any file event. It also checks that a timeout or an IPC frame limit leaves a valid record usable.

For T32, use **Reopen Results** on both views. Expect the mismatch to remain in each, with the same source of the exit code. Change the recorded exit to 0 in a temporary copy. Reloading the linked result must fail and leave the previous code visible. Restore the exact bytes, close the execution view and retry. The linked result must recover. Adding a newline to `result.json` must also block reloading the automatically opened result. Opening the file separately shows the exit code in the result alone.

For T08, corrupt `points.json` in a disposable U0 scan before automatic opening. Restore the points and append a newline to `manifest.json`. **Reopen Results** must keep the same entry quarantined until the original manifest is restored. The next reload must show the scan and its observed exit code.

The service tests also reverse two source arguments and check that the run keeps its logs without a result link. For U0, a process exit of 2 with consistent scan data for exit 0 must keep the scan readable. The reader opens the manifest only once per request.

### T21 on the workspace host

Open the checkout in a trusted WSL2 or Remote SSH development window. Install the development dependencies there with `npm ci`. In **Run and Debug**, choose **Check T21 on the Workspace Host** and press F5. [The preparation task](../test/vscode/prepareT21.ts) regenerates only test fixtures under `out/test/vscode/t21/` after compilation. Review any trust prompt. The [probe](../test/vscode/t21.ts) requires a trusted folder and starts readers on demand. It runs no simulator.

Expect the Debug Console to report `wsl` or `ssh-remote`, the host platform and kernel, two different tops (`remote_a`, `remote_b`), a refused cross-root comparison and `cp_10` after removing `b`. A local launch reports `local` and counts only as a rehearsal. Record the Windows and WSL versions separately for WSL2. To check client isolation, also place unmodified [report.json](example/report.json) copies in separate client-side `a` and `b` folders at the corresponding paths. The client copies must keep top `fsm`. Never use folders shared across the two hosts for this check.

### Multiple workspace folders and Remote SSH (T12, T21, T35 and T37)

1. In a disposable remote workspace, open folders `a` and `b`. Put [design.sv](../test/fixtures/design.sv) and [coverage.sv](../test/fixtures/coverage.sv) in each. Append a different comment to each `design.sv`. On the client, put different versions of `design.sv` at the same absolute paths. Configure a trusted kirimasim on the remote host.
2. Add `a/runs` as a third workspace folder. Inspect `demo` and simulate `coverage_demo` with line and branch instrumentation separately in each project. Check the remote hostname, working directory, argument order and output in each preview. Confirm that no client copy changes and no client output appears.
3. Open each `runs/<id>/`, `request.json` and `completion.json`. Follow the result link. The live and saved views must agree on the project, result hash and exit code. Verify the definition on line 5 against the selected remote input and check the coverage digest. The [desktop suite](../test/vscode/suite.ts) also checks a different URI authority, a directly opened report in the nested folder and a log hidden while the request has unsaved edits. Close the execution view and disconnect the project reader. Reopen both result views. They must share the new project connection and keep their respective exit codes. The nested reader must stay idle.
4. Make an unsaved edit to `b/design.sv`. Selecting both projects' sources together must stop before confirmation. Inspect each separately. Only `b` should offer **Run from Disk**. Choose it and check both input hashes and the dirty editor, then revert.
5. Run the [stop example](../scripts/check-v1.py) in both projects. Select `b` by its output path. Check that `a` is still running before stopping it separately. Verify both cancellation records and log hashes. Remove `b` and confirm that `a` can still reopen its record without reconnecting.

For T12 and T21, keep `a/runs` open as a workspace folder. Keep the action for `stderr.log` from a saved run and follow the result link. Write the same bytes back to `request.json`. The record must stay open and keep its output actions. Then append a newline and wait for **changed**, which hides the output actions. Restore the original bytes. After **Reopen Results**, invoking the old action must open no log. The new action must open a fresh tab for the same project connection, the current viewing ID and the selected stream. Edit the request without saving and verify that the log disappears until you revert.

For T37, use a dedicated test connection. Start the stop example and disconnect only that SSH session as soon as the runner returns `stopping`. Check whether the remote extension host still has its connection to the runner. If it receives the final status, compare it with the saved cancellation. If the runner connection also drops, expect **End unconfirmed** until the record is checked. Verify one start, one stop request and one new run directory. A late file notification must hide the log until **Reopen Results** verifies the record again. The desktop suite can trigger this check by writing back identical request bytes. Check the run key in the preview URI after reopening. Two cancelled runs can have identical partial logs.

For the [formal cases](#checking-v1-formal-runs) and [U0](#reproducing-t38), keep `a/runs` open. Set the checker and scanner paths on the remote host. Use the [sample files](../test/fixtures/unr) under `a`. Check the remote host and working directory in each preview. Open each saved report or manifest through its execution record. The project, hash and exit code must match the live result. No output should appear on the client.

### Checking V1 formal runs

Run `python3 -I -B scripts/check-formal.py /path/to/kirimasim-formal-native /path/to/kirimasim-formal` with trusted tools. Keep `informal` beside the fork. The script runs each checker at depth 3 on four temporary copies of [gate.sv](../test/fixtures/unr/gate.sv). Reopen all eight reports through their records and check the Native traces and InFormal VCD references. A ninth and tenth report come from [budget.sv](../test/fixtures/formal/budget.sv) at depth 6. There the Native trace must contain the vector `total` with ten binary digits, above 600 for `ap_limit` and equal to 600 for `cp_exact`. The last report is the native one for [bus_port.sv](../test/fixtures/formal/bus_port.sv) at depth 3. Its three conditions, the position of the assert without a label and the choices behind two traces must be read without a warning. Then the native checker runs twice on [refresh.sv](../test/fixtures/formal/refresh.sv) at depth 6. Only the run with antecedents may doubt an assertion, and only `ap_late`. This test does not replay traces.

| Change to the DUT | Overall verdict | Exit | Expected properties and evidence |
|---|---|---|---|
| None | COVERED | 0 | Both covers have witnesses |
| Assert that `enable` is high on every sample | FAILED | 1 | Both witnesses and a counterexample for `ap_enabled` |
| Assume that `enable` is high on every sample | INCONCLUSIVE | 4 | `cp_enabled` retains its witness. For `cp_disabled`, Native reports NOT_REACHED and InFormal reports INCONCLUSIVE |
| Assume both high and low on every sample | INCONSISTENT | 2 | Both covers are INCONCLUSIVE. Neither has a witness |

[Service tests](../tests/test_formal_execution.py) check depth limits, a replaced companion executable, report identity and exit disagreements. They also check that inconsistent arguments suppress the result link and a mismatched report causes no VCD reads. A consistent saved result still opens after removing the DUT.

The desktop suite uses scripted choices and test executables. In a disposable InFormal run, change the requested depth and its argument from 3 to 4, then update the request hash in the completion record. Keep the original report and its hash. Open the report through the record. Expect the link to disappear, the run to remain open and both logs to remain available. Follow the [manual procedure](../README.md#running-formal-verification-v1) to exercise real dialogs.

### Reproducing T38

For a successful simulation launched by the extension, append a newline to the DUT and then, separately, to the testbench. The preview must refuse both before starting the scanner. Restore the original bytes. Check that a missing request, a missing completion or a changed result also blocks scanning. With neither record, expect an unverified source warning. Replacing either record after confirmation must prevent launch.

Use two trusted executables with `python3 -I -B scripts/check-unr.py /path/to/kirimasim /path/to/kirimasim-unr`. kirimasim 0.7.1 needs kirimasim-unr [`c78d672`](https://github.com/kurochan001/kirimasim-unr/commit/c78d67236ace326afd115703ecf23e79f2bbff1e) or later. The script copies the [sample](../test/fixtures/unr) to a temporary directory, prints its input hashes and simulates it twice. The first preview must identify both `--wave` and `--code-coverage` and start no scanner. For the second run, if a coverage digest is present, adding a newline must block the preview before launch. Restore the original bytes, let the scanner create a fresh directory, reopen the manifest and show one HIT, one MISS, two NOT_RUN verdicts and zero candidates. Neither result file may change.

[Automated cases](../tests/test_scan.py) also change one input at a time after confirmation, alter a manifest hash and try incompatible options, run states and paths. They accept the source table of kirimasim 0.7.1 in design order and refuse malformed names or any other additional field. The desktop suite supplies scripted dialog responses and a test scanner in a disposable profile. It checks unsaved RTL, a second confirmation after saving, an edited coverage file that must stay unsaved, and opening the resulting manifest. The [manual procedure](../README.md#scanning-a-unr-plan-v1) uses real dialogs.

Add `runs/` as a workspace folder while keeping the project open. Edit both `result.json` and `coverage.json` of the plain simulation without saving. Expect both names in the preview and only **Run from Disk** or dismissal. Check the saved bytes and both editors after scanning. Repeat the preview after editing a hard link to the measurement in the parent project. The dialog must identify both names and keep the measurement read-only. Then edit a hard link under `runs/` to the plan’s DUT in the parent project. Expect both names and only **Run from Disk** or dismissal. In the desktop suite, a nonstandard directory, two different run IDs and sources under a separate root each block confirmation.

Reopen the scan through its [run record](../README.md#reviewing-a-run-v1). Check the four input paths and the recorded exit code. In a disposable copy, change `inputs.coverage.sha256` in `request.json` and update `requestSha256` in `completion.json` to match the edited file. Leave the manifest intact. Selecting the result must show a warning, remove its link and leave `stderr.log` readable. Opening the manifest separately must still work. With the original records restored, removing the plan, simulation inputs and scanner must not prevent reopening the saved scan.

### Local waveforms in Surfer (T16, T17, T39)

Run `python3 -I -B scripts/check-waveforms.py /path/to/kirimasim /path/to/surfer` on a trusted local desktop. This [opt-in check](../scripts/check-waveforms.py) creates VCD and FST runs, checks the original hashes on three opening paths and starts eight temporary Surfer windows, two of them for the replays of T16 and one with only a cursor at the first error of an attempt. It checks the WCP responses and that the first process stays alive. It sends a second selection to a linked window, loads another file there, closes another window and starts one with a shared port in disposable settings. It then closes its own viewers. Check the displayed cursor and the contents of the first window separately. No window may be covered completely, because [Surfer then does not answer](interfaces.md#surfer-viewer). With Xvfb, use a screen of 8000 by 5000 pixels and start a window manager such as Openbox before the test so that the windows spread out.

In a disposable workspace, replace each waveform before opening its result. **Open Waveform in Surfer…** must warn without launching. Restore the original bytes and retry. A null or malformed digest in the completion record blocks the action. Older runs with no digest field still offer an unverified preview.

With a kirimasim that has `--wave-digest`, the check also runs the simulator alone. The digests in its results must identify the VCD and the FST. A dump cut off by `$dumplimit` and a run without the option must stay unverified. With kirimasim 0.7.1 the script prints `SKIPPED` for this part. The first runs ask for the digest as presets 2 and 3 do, and **Runs** must then name the simulator as its source. On a host without Surfer, use `scripts/check-v1.py` with `--check-digest`. It also accepts kirimasim 0.7.1, whose refusal must be recognized. [Automated cases](../tests/test_viewer.py) cover malformed digests, several waveforms and results whose digest differs from the completion record.

1. Follow [the Surfer example](../README.md#opening-a-waveform-in-surfer-v2) with the second simulation preset. Cancel once and check that no window opens. Open the file alone, then separately add `top.clk` and `top.data` at tick 5000. Check the two signals and the cursor at the 5 ns edge in the viewer. Repeat with an unknown signal. A partial selection must report a warning.
2. Set `kirimasim.surferPath` to an absent executable in a disposable profile. Check that the results stay usable. Restore the setting and confirm a new preview. Replace the waveform during another confirmation and expect no launch. In Restricted Mode, WSL2 or Remote SSH, direct invocation must start no viewer.
3. Leave a VCD window open with only `top.data` at tick 10000. Repeat the two-signal selection at tick 5000 with FST from the third preset. Use **Shift+F** in Surfer 0.7.0 to fit the time range if needed. Expect the first rising clock edge with both signals high in the FST window and no change to the VCD window. The [WCP tests](../tests/test_wcp.py) cover a different file in the load event, a disconnected peer, missing IDs, oversized replies and a fresh selection. [Viewer tests](../tests/test_viewer.py) check file limits, links, cancellation and snapshot cleanup. No test requires a shared endpoint.
4. Reopen the Native `cp_10` evidence. Expect sample 2 and no derived time. The user-entered tick in step 1 is independent of that sample. The replayed case is [below](#a-formal-sample-and-its-replay-t16). The extension does not implement shared connections or automatic reconnection.
5. Open the VCD with `top.clk` at tick 5000, then open it again and choose **Select Signals…** with `top.clk, top.data` at tick 11000. Choose **Use the Open Window**. Expect one window with two signals and the cursor on the second edge. Repeat with `top.dat`. Expect a warning that names it and an unchanged cursor. While the last dialog is open again, close the window or load another VCD in it, then choose **Use the Open Window**. Expect a warning and no new window. The next time, only **Open in Surfer** is offered. Open the same file from a second workspace folder. Expect no offer of the first window.
6. Open the VCD with `top.clk` at tick 5000 and cover the Surfer window completely with VS Code. Open the VCD again, choose **Select Signals…** with `top.clk, top.data` at tick 11000 and then **Use the Open Window**. Expect a notification that asks for the window. Bring Surfer to the front. Expect both signals, the cursor at the new place and no more notification. Repeat with the window hidden and choose **Cancel**. Expect no change when the window is shown, and no offer of it the next time.

| Case | Automated check |
|---|---|
| T17, Surfer missing or closed, a wrong signal, a reload by the user, a silent window | [WCP](../tests/test_wcp.py) and [viewer tests](../tests/test_viewer.py). The desktop suite closes the window while the confirmation is open |
| T39, another root, another client, another file in the window, a shared port in the settings | The same tests. The desktop suite opens the same bytes under the same relative path in two folders. The waveform check covers the shared port |

### A formal sample and its replay (T16)

Open [`docs/example/analyze`](example/analyze/manifest.json) and the separate [formal report](example/report.json) in the same workspace folder. No checker is needed. The [reader tests](../tests/test_reader_analyze.py) and the desktop suite cover the same cases.

| Step | Expected result |
|---|---|
| Select `cp_10` in **Formal** | Sample 2 and its trace, with no time |
| Find `state_10` in **Coverage / UNR** | `REACHABLE` and sample 2 at 25 ns in the replay |
| Open its details | One table for each checker. Samples 0, 1 and 2 are at 5, 15 and 25 ns, and `{hi,lo}` is `00, 01, 10`. In the last row `en` is 1 for `informal` and 0 for `native`, since the two witnesses differ |
| Find `state_11` | `INCONCLUSIVE`, with no time and no waveform action |
| Choose **Open Waveform in Surfer…** on `state_10`, then a checker and **Select Signals…** | The clock, `en`, `hi`, `lo` and tick 24 are filled in. Surfer shows `hi=1` and `lo=0` at tick 24. In the `informal` replay `hi` is 0 at tick 25 |
| In a disposable copy, append a newline to the `native` `wave.vcd` while the run is open | The times are withheld. After **Reopen Results** the verdict stays and only the `informal` replay has a time. The point also shows **replay unverified**, and the details say that the `native` file does not match the manifest |

The reader tests also edit the evidence and update its hashes in the manifest. A different sample, value, edge time, clock, DUT or checker report leaves the verdict in place and marks the point `REPLAY_UNVERIFIED`. To open both replays in a real Surfer, run the [waveform check](#local-waveforms-in-surfer-t16-t17-t39).

### Lines and branches of a UNR plan (UI-09)

Open [`docs/example/analyze-code`](example/analyze-code/manifest.json) and [`idle-code-result.json`](example/runs/example/idle-code-result.json) in the same workspace folder. No tool is needed. The [scan tests](../tests/test_reader_unr.py), the [analysis tests](../tests/test_reader_analyze.py), the [comparison tests](../test/compare.test.ts) and the desktop suite cover these cases.

| Step | Expected result |
|---|---|
| Find `seen10_branch` in **Coverage / UNR** | `branch tb.dut · docs/example/fsm_seen.sv:12:5 #0 · true`, `MISS`, `REACHABLE`, sample 2 at 25 ns in the replay and **Count 0** |
| Open its details | The instance, the number, the arm, the cover `unr_t_if_10_true` with its condition, and the table of the replay |
| Find `idle_branch` | `HIT`, `NOT_RUN` and **Count 4** |
| Choose **Compare Results…** | The simulation offers only its lines and branches in `tb.dut` |
| Compare `seen10_branch` with the same branch of the simulation | One row, with the grounds. The other arm on line 12 is a mismatch |
| Close the analysis and choose **Compare Results…** again | No line or branch is offered |

### UVM project integration

Use the [template's B-01 to B-11](https://github.com/kurochan001/kirimasim-uvm-template/blob/main/docs/integration/acceptance.md#on-the-side-of-kirimasim-vscode). The [guide](uvm.md) gives the button sequence. The normal suites use the [pinned schema and eight answers](../test/fixtures/uvm/schemas) and a disposable CLI. To include the real CLI, explicitly supply a trusted local clone on the workspace host. The commands use temporary outputs and never fetch a template.

```bash
./check.sh
export KIRIMASIM_UVM_TEMPLATE=/absolute/path/to/kirimasim-uvm-template
python3 -I -B scripts/check-uvm.py "$KIRIMASIM_UVM_TEMPLATE"
npm run test:vscode
```

| Check | Procedure and pass criteria |
| --- | --- |
| B-01, B-02, B-08 | On macOS and Linux choose the second root, a location with blanks and Japanese characters, and `my_dma`. Inspect all preview fields and warnings. Without confirmation no output appears. After approval a new window opens on the generated directory. Verify the five guide links. Repeat with Git on and a copyright line. Check that the new repository is empty of refs, staged files and remotes |
| B-01, T21, T35 | Create `shared_dma` in roots `a` and `b`. Check both sets of five links and open each README at the path shown on hover. Create `next_dma` in `b`, then remove and re-add `b`. The links for `a` still work and old actions for `b` do nothing. Add `b/next_dma` itself as a folder. Its links return without starting a helper or running the template |
| B-03, B-04 | Try `1bad`, a reserved name, an invalid copyright line, an existing folder with a sentinel and a link outside the root. Expect the relevant field or reason and the original values on correction. Verify the sentinel and the link target. Hold a preview open and request the same destination again. The second operation cannot start |
| B-05 | Use an obsolete plan ID in the [real CLI test](../scripts/check-uvm.py). Expect `TEMPLATE_CHANGED` and no project. In the [VS Code test](../test/vscode/projects.ts), simulate the same reply and require a fresh review. Never bypass the ID. Repeat manually after a commit in a disposable template clone |
| B-06 | Dismiss both dialogs independently. Cancel while running and verify that the service waits for the CLI. Test the race with a finished publish. Keep any completed project. Check for stderr flooding, invalid JSON, unexpected version, status, revision, destination, entry point, process exit or timeout in [the service tests](../tests/test_uvm.py) |
| B-07 | Remove the template setting, try an older clone, a missing interpreter, an older Python and a host without Git. Expect folder selection or a diagnostic for the missing prerequisite. Verify the workspace cannot set the template path. No fallback to `init` |
| B-09, B-10, B-11 | Repeat on WSL2 and Remote SSH with different local and remote roots. Check host, URI and output on the remote side, then remove a root. In Restricted Mode invoke both commands directly. Neither starts Python. With no folder, a virtual root or native Windows, no project is created. Repeat locally offline |

Record the SHA printed by the real tests, host and results in [history](history.md). The VS Code suite uses scripted responses to standard dialogs, records the new-window request, then opens the actual project in a separate test window. Without `KIRIMASIM_UVM_TEMPLATE` the real desktop check is omitted.

## 3. Overall judgment

A stage fails if there is even one case of navigating to the wrong design or time, showing an undecided result as proven, starting a run without permission, overwriting an input, or reading a file without authority. Dependencies not installed and environments not tested are stated explicitly as unconfirmed. Display tests of the UI and integration tests on real machines are recorded separately.
