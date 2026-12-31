# kirimasim-vscode development handoff

[日本語](HANDOFF.ja.md) · [README](README.md) · [Reference](docs/reference.md) · [Specification](docs/spec.md) · [Development history](docs/history.md) · [Glossary](docs/glossary.md) · [FAQ](docs/faq.md)

## Current status · 2026-12-30

**V0, V1 and V2 are accepted. Resume on `main`.** The [acceptance record of V2](docs/history.md#acceptance-of-v2) names the checks behind it, and no retest is outstanding on macOS or WSL2. V2 opens waveforms in Surfer, sends later selections to [the same window](docs/history.md#linked-surfer-windows-t17-t39), gives a formal sample a time from [a confirmed UNR replay](docs/history.md#times-of-formal-samples-from-unr-replays-t16) and uses [waveform digests from the simulator](docs/history.md#waveforms-identified-by-the-simulator-v2). [Build from source](README.md#building-and-testing). Version 0.1.0 is [published as a VSIX on GitHub](https://github.com/kurochan001/kirimasim-vscode/releases/tag/v0.1.0), after [checks on macOS and WSL2](docs/history.md#the-package-of-010).

| Verified at `e305ac5` | Scope |
|---|---|
| [Reader and extension](docs/acceptance.md#integration-results) | 334 Python tests and 106 TypeScript tests on each host with both Python 3.12 and 3.14 |
| [Desktop and T21](docs/acceptance.md#t21-on-the-workspace-host) | 79 trusted checks on macOS and 74 on WSL2, plus the generated UVM project and Restricted Mode on each. WSL2 recorded the five viewer steps as `skip`. T21 passed separately on WSL2 |
| Real tools | Both hosts passed V1 and U0 with kirimasim 0.7.1. Only macOS has Surfer and the formal checkers. The formal checkers passed at the earlier merge `4f28c43`, and [again on 2026-12-28](docs/history.md#reports-of-the-current-native-checker-io-03-t27) with kirimasim-formal-native `87a0a30`. [`9a999e5`](docs/history.md#designs-without-a-clock-in-native-reports-io-03) and [`e0c0b80`](docs/history.md#a-review-of-the-readers-io-03-io-06-ui-09) passed too |

**Development build.** The [T50 checks](docs/history.md#retrying-a-failed-transient-step-t50-2026-12-29) include a real kirimaspice and a comparison with v0.0.5. Clean builds of `0de9dce` passed `./check.sh` on macOS and Ubuntu under both Python 3.12 and 3.14, with 617 Python and 291 TypeScript tests per run. Ubuntu reproduced the [tested VSIX](docs/acceptance.md#integration-results) from `0943c4d` byte for byte. The package passed 122 steps on each host in each of VS Code 1.90.0 and 1.151.1, including the [saved lint reports](docs/lint.md). Ubuntu used the x86-64 simulator under emulation on arm64. Start at [AGENTS.md](AGENTS.md).

| Item | Status and next check |
|---|---|
| CI | [`a296db6`](https://github.com/kurochan001/kirimasim-vscode/actions/runs/52731176488) passed on Ubuntu, and [AI policy](https://github.com/kurochan001/kirimasim-vscode/actions/runs/52731176421) passed for the same revision. The Mac checks commits before a push. Use `gh run list` for later runs and run the hosted macOS workflow manually before a release |
| A release after 0.1.0 | The maintainer has not decided yet. [CHANGELOG.md](CHANGELOG.md) lists what is new. 0.1.0 still has two faults that `main` corrects: it [reads files that were not chosen](docs/history.md#sources-whose-paths-kirimasim-takes-as-patterns-t09-t12) and [refuses some valid native reports](docs/history.md#a-review-of-the-readers-io-03-io-06-ui-09). WSL2 should run the desktop suite first |
| WSL2 and Remote SSH | What was added after 0.1.0 has not been tested there, see item 3 |
| Lint | [Saved reports](docs/lint.md) and [gate folders](docs/lint.md#open-a-pre-regression-lint-gate) include unopened files in **Problems**. Keep the gate receipt with the exact report and language. P2 follows verified macro arguments and declarations. P3 previews comparisons, checks unique approvals and clears expired waivers. Test current output with `python3 -I -B scripts/check-lint.py --current /path/to/kirima-lint`. Automatic lint on save needs a RUN-01 decision. Applying fixes and following gate references from kirimasim-regress remain open |
| SPICE | The extension's `main` includes S1–S5 and S7. The v0.1.0 extension lacks SPICE commands. See item 5 for simulator versions and open checks |

## Next work

1. **The first part of V3, P14 M1, is complete.** The maintainer accepted it on 2026-12-26, with Ubuntu in place of WSL2. Its [proposal](https://github.com/kurochan001/kirimasim/blob/main/docs/notes/p14-m1-proposal.md) was approved on 2026-12-24. Step 1, the positions of ports and instances in `inspect`, is on kirimasim's `main` since [`081b89723`](https://github.com/kurochan001/kirimasim/commit/081b89723522cd43ee29433fe58b6d82e68ce480). Step 2, `--schematic`, followed on 2026-12-25 with [`138dbb2fa`](https://github.com/kurochan001/kirimasim/commit/138dbb2fac58c2066e3db9e6a9ae463952d52f7d). The [schematic view](README.md#drawing-a-schematic-v3) (step 3) is on `main` here. kirimasim 0.7.4 is the first release with the option. After a change of the format, regenerate [schematic.json](docs/example/schematic.json) and run `scripts/check-v1.py` with `--check-schematic`. [The checks](docs/acceptance.md#schematics-of-single-modules-p14-m1) of step 4 passed on macOS and [on Ubuntu](docs/history.md#schematics-reruns-and-coverage-views-on-ubuntu-instead-of-wsl2-v3-run-01run-03-t14). [WSL2](docs/history.md#schematics-reruns-and-coverage-views-on-wsl2-v3-run-01run-03-t14) passed too, where a script did the steps by hand, and again with [the Linux archive of 0.7.4](docs/history.md#the-linux-archive-of-kirimasim-074-on-wsl2-v3). P14 M2 needs its own proposal and comes after P13 M2. The rest of V3 and V4 wait for [their contracts](docs/spec.md#7-implementation-order-and-completion-criteria).
2. **kirimasim 0.7.2.** Presets 2 and 3 now [ask the simulator for the digest](docs/history.md#presets-2-and-3-ask-for-the-digest-of-the-simulator-v2) of its waveform. 0.7.1 rejects that option, so turn off `kirimasim.waveformDigest` in the user settings when you try these presets with it. macOS passed with 0.7.2, 0.7.4 and [0.7.5](docs/history.md#kirimasim-075-and-the-names-of-bins-t14), and Ubuntu with a build of `519e542a7` and with [the Linux archive of 0.7.5](docs/history.md#spice-schematics-and-kirimasim-075-on-ubuntu-s2-s7a-v3). On WSL2 [`check-v1.py --check-digest`](docs/history.md#the-linux-archive-of-kirimasim-074-on-wsl2-v3) passed with a build of `2646d6dec` and with 0.7.4. The steps of the desktop suite for these presets need Surfer. A build of `463ff9f63`, which is newer than 0.7.5, passed [the V1 and U0 checks](docs/history.md#sources-whose-paths-kirimasim-takes-as-patterns-t09-t12) on macOS.
3. **Checks still open.** In a local window, the click on **DUT specification (Word)** that opens the application of the system. [Word itself opens the file, and V2 passed over Remote SSH](docs/history.md#the-word-specification-and-remote-ssh-from-windows-11-v2-v3-and-u3) on 2026-12-27. For [the package of 0.1.0](docs/history.md#the-package-of-010): a download with a browser, the file dialog of Windows and an SSH host on another computer. On WSL2: the Linux archive of kirimasim 0.7.5 and the desktop suite with everything added after 0.1.0. On a real x86-64 Linux machine: the archive of kirimasim 0.7.5.
4. **Saved regressions.** [Issue 7](docs/history.md#measurements-and-formal-checks-of-an-attempt-io-06), [issue 3](docs/history.md#regressions-of-the-uvm-template-io-06-u9), [issue 5](docs/history.md#failure-groups-comparisons-and-bisections-io-06) and [issue 4](docs/history.md#logs-results-waveforms-and-sources-of-an-attempt-io-06) are implemented. They [passed on WSL2](docs/history.md#wsl2-checks-of-the-regression-views-and-schematics) at `0802ed4`, except for the steps with Surfer. [Issue 6](docs/history.md#running-a-failed-attempt-again-run-01run-03-io-06), the rerun of a failed attempt, passed on macOS, Ubuntu and [WSL2](docs/history.md#schematics-reruns-and-coverage-views-on-wsl2-v3-run-01run-03-t14), and all five issues are closed. [Running a plan](docs/history.md#running-a-plan-from-the-view-regression-run-01run-03-io-06) from the view passed on macOS and Ubuntu, and so did [the regression of a UVM project](docs/history.md#the-regression-of-a-uvm-project-from-the-extension-u8-run-01run-03) through its `dv.py` (U8). WSL2 is open for both, by [these steps](docs/acceptance.md#regression-attempts-t15-and-t36). Waveforms of the UVM template [work on macOS](docs/history.md#waveforms-and-figures-of-uvm-template-regressions-io-06) with a template from `364f9b1` on.
   - [Issue 8](https://github.com/kurochan001/kirimasim-vscode/issues/8) uses `error_places` from [kirimasim](https://github.com/kurochan001/kirimasim/commit/41245c269). Check a compatible build with `scripts/check-v1.py --check-error-places`. With Surfer, `scripts/check-waveforms.py --check-error-places` also checks cursor movement in VCD and FST.
5. **SPICE support.** See the [plan](docs/spice.md), [version table](README.md#spice-versions) and [acceptance steps](docs/acceptance.md#schematics-of-spice-netlists-s2). S6 awaits its own decision.
   - **Released simulator.** [kirimaspice v0.0.5](https://github.com/kurochan001/kirimaspice/releases/tag/v0.0.5) ships as source only. It includes K1–K7. Drawing and moving symbols and running a netlist with waveform links also work with v0.0.4. Use v0.0.5 for editing, live waveforms, pauses, settings, measures, extra signals and the names of unsettled nodes after failure.
   - **Retrying a failed step.** The extension at [`a7979e7`](https://github.com/kurochan001/kirimasim-vscode/commit/a7979e7) can negotiate `retryStep/1` with [kirimaspice at `60f1a7ae`](https://github.com/kurochan001/kirimaspice/commit/60f1a7ae) or a compatible build. The released simulator v0.0.5 still exits with code 1 in the [T50 test](docs/acceptance.md#retrying-the-same-step-t50).
   - **Checks.** S1, S2 and S7 passed on macOS and Ubuntu. See [the development history](docs/history.md) for S3–S5. Use [`spice-values`](docs/acceptance.md#runs-and-waveforms-of-spice-netlists-s1) to check measures and extra signals. The [T50 desktop checks](docs/acceptance.md#retrying-the-same-step-t50) with a real simulator passed on macOS and Ubuntu in VS Code 1.90.0 and 1.151.1. Both editors on both systems also passed `spice-no-retry` with builds from the v0.0.5 tag. Check the negotiated features on a controlled run. The help text at `60f1a7ae` does not mention `retryStep/1`. WSL2, Remote SSH and the manual keyboard and notification checks remain.
   - **Fixtures.** Run `scripts/check-spice.py` with a trusted tool to compare the six saved circuits. Use `--write` only for an intentional fixture update after a format change.

   Do not start a stage before [the approvals that it needs](docs/spice.md#approvals). The prototype of S0 stays on the branch `spice-s0`, which is not merged.

**Test saves on Linux too.** After a change to `editorChanged` in [the extension](src/extension.ts), run the desktop suite on WSL2 or Ubuntu as well. macOS [does not reveal](docs/history.md#wsl2-checks-of-the-v2-features) a save through a hard link that the extension ignores.

**A file notification no longer marks a result by itself.** The [reader compares the content](docs/history.md#file-notifications-are-checked-before-a-result-counts-as-changed-run-05-t32) first. When a view watches another file, add it to the reader's inputs or to `shown_file` in the [records](service/kirimasim_reader/records.py). Otherwise every notification for it marks the result as changed.

**T16 is done, and its limits stay.** Only [the replay checks](service/kirimasim_reader/replay.py) may give a sample a time. A plain formal report never gets one. The reader opens saved `analyze` outputs, also [with lines, branches and toggles](docs/history.md#lines-branches-and-toggles-of-unr-plans-io-04-ui-09), and does not start `analyze`. The scan of the extension still refuses runs with code coverage. It refuses `UNREACHABLE` points and review candidates until V4 can show their conditions and grounds. Try [the bundled output](README.md#reviewing-a-saved-unr-analysis-v2).

**T17 and T39 are done with the extension's own WCP client.** The `kirimasim.viewer` client of P13 M2 has not been started. When it exists, compare it with [the current client](service/kirimasim_reader/wcp.py) before replacing anything. Keep [the rules of a linked window](docs/interfaces.md#surfer-viewer): one folder, one file, no reuse after another load, and no change to the user's Surfer settings. [Test the viewer](docs/acceptance.md#local-waveforms-in-surfer-t16-t17-t39) with a real Surfer, separately from the desktop suite. A Surfer window that is covered or minimized [does not answer](docs/history.md#hidden-surfer-windows-and-surfer-on-linux-t17-map-04), so keep every window of that check partly in view.

## V1 with kirimasim 0.7.1

The fourth [simulation preset](README.md#expression-and-fsm-coverage) collects line, branch, expression and FSM counts, and the fifth adds [toggles](README.md#toggle-coverage). Keep preset 1 for U0 and presets 2–3 for VCD/FST. [The saved example](docs/example/control-coverage.json) works offline. From an extension run, **Go to Source** now checks the coverage name table against selected inputs and hashes. Keep the [reader](service/kirimasim_reader/measurements.py), [record validation](service/kirimasim_reader/records.py) and [test cases](docs/acceptance.md#expression-and-fsm-coverage-on-071) together when changing the preset.

[Design](README.md#viewing-a-saved-design-v1) now preserves `parentPath` and `valueHex`. Run `python3 -I -B scripts/check-v1.py "$KIRIMASIM" --check-extended --check-timing --check-toggle --check-stop` against 0.7.1. Include [the byte example](docs/example/byte-demo.json) when checking hierarchy or string rendering. The older [design example](docs/example/design.json) still exercises files without parent links.

**Opening RTL.** The first navigation checks every selected source against its recorded hash. A `` `line `` in any selected source, even in a comment, blocks navigation from definitions, first errors and coverage. [Included files are searched too](docs/history.md#line-directives-in-included-files-t09), as they are now. A name from a macro and a file outside the folder are not followed. See also [the first test record](docs/history.md#line-directives-in-first-errors-and-definitions-t09).

## New UVM Project

The independent [UVM plan and operator guide](docs/uvm.md) cover the U0 contract consumer, U2 Project view and U3 integration checks. V0–V4 and the UNR plans are unchanged. The [template](https://github.com/kurochan001/kirimasim-uvm-template) owns U1 and the contract. Test against a trusted local Git clone. The [initial contract checks](docs/history.md#new-uvm-project-u0-u2-u3) used `c2036e2`. The [illustrated walkthrough](docs/history.md#uvm-project-walkthrough) used `78a6571`.

Start at [the Project controller](src/projects.ts), [dedicated helper](service/kirimasim_reader/uvm.py) and [response checks](service/kirimasim_reader/uvm_contract.py). No template code runs on activation. Keep the two approvals and the required `--expect-plan-id`. The schema and examples in [the fixture](test/fixtures/uvm/NOTICE) are pinned for tests. Compare any update with the upstream compatibility rules.

[U3](docs/uvm.md#uvm-integration-plan) used template `78a6571` on macOS and WSL2. The newer `63202a3` also passed on [macOS](docs/history.md#desktop-suite-with-a-newer-uvm-template) and [WSL2](docs/history.md#wsl2-checks-with-the-newer-uvm-template). Earlier checks covered [local Ubuntu](docs/history.md#uvm-projects-in-multiple-roots-t21-t35) and [Remote SSH](docs/history.md#remote-ssh-with-kirimasim-071-and-the-uvm-template). [Word opens the generated specification](docs/history.md#the-word-specification-and-remote-ssh-from-windows-11-v2-v3-and-u3), from WSL2 in Protected View. [U8](docs/uvm.md#u8-regressions-from-the-extension) starts regressions of a project. U4–U7 and U9 are future work.

## Check the working setup

The [build](README.md#building-and-testing) needs Python 3.12+, Node.js (22.24.0+ on 22.x, 24.24.0+ on 24.x, or 26.15.0+), npm and desktop VS Code 1.90+. Run these commands from the repository root.

```bash
git status --short --branch
npm ci
./check.sh
npm run test:vscode
```

Launch **Run Extension** with F5. Add a trusted temporary folder containing copies of the sample files to the new window. Saved results open without a CLI. For simulation and inspection, select a trusted kirimasim via the extension host's user setting `kirimasim.executablePath` or its `PATH`.

| Check | Action and expected result | Main implementation |
|---|---|---|
| Saved results (V0) | Check `cp_10` in the [bundled example](README.md#what-the-bundled-example-shows). Expect zero successes in four simulation attempts, a U0 MISS and a formal COVERED verdict at sample 2. | [Commands](src/extension.ts) · [Comparison](src/compare.ts) · [Reader](service/kirimasim_reader/server.py) |
| Simulation, cancellation and records (T12, T37) | In the Command Palette, choose **Kirimasim: Run Simulation…**, [timing.sv](test/fixtures/timing.sv), top `top` and the first preset. Click **Run** in the confirmation dialog. The **▶** button in **Runs** starts the same workflow. Expect a finish at 12 ns, exit 0 and two timing violations. Reopen the result and logs from the [run record](README.md#reviewing-a-run-v1). | [Launch and stop](src/jobs.ts) · [Runner](service/kirimasim_reader/execution.py) · [Records](service/kirimasim_reader/records.py) |
| Hierarchy and measurements (T13, T14, T40) | Inspect [design.sv](test/fixtures/design.sv) with top `demo` for four instances. In [coverage.json](docs/example/coverage.json), the branch on [line 24 of coverage.sv](test/fixtures/coverage.sv#L24-L25) has one true hit and zero false hits. | [Design](service/kirimasim_reader/design.py) · [Measurements](service/kirimasim_reader/measurements.py) |
| Formal verification and U0 (T38) | Both covers in [gate.sv](test/fixtures/unr/gate.sv) are reachable at depth 3. For the [U0 scan](README.md#scanning-a-unr-plan-v1), use a separate simulation without waveforms or code coverage. Expect one HIT, one MISS and two NOT_RUN reachability verdicts. With kirimasim 0.7.1, use kirimasim-unr `c78d672` or later. | [Formal](service/kirimasim_reader/formal.py) · [Scan](service/kirimasim_reader/scan.py) |
| Formal sample and replay (T16) | Open [the saved analysis](docs/example/analyze/manifest.json). `state_10` shows sample 2 at 25 ns in the replay, and `state_11` stays INCONCLUSIVE. `cp_10` in the separate formal report shows sample 2 only. See [the steps](docs/acceptance.md#a-formal-sample-and-its-replay-t16). | [Replay checks](service/kirimasim_reader/replay.py) · [UNR](service/kirimasim_reader/unr.py) · [Viewer](src/waveform.ts) |
| Saved regression (T15, T36) | Open the [saved example](docs/example/regression). For `wrap` at seed 23, the first attempt is a known failure and the diagnostic rerun passed. In [the one with a waveform](docs/example/attempt/nightly), **Go to Source** on the failed attempt opens line 19 of `fifo_tb.sv`. [Running a plan](docs/acceptance.md#regression-attempts-t15-and-t36) and repeating a failed attempt both start kirimasim-regress. | [Reader](service/kirimasim_reader/regression.py) · [Views](src/views.ts) |

### CI and integration checks

Before a push from macOS, the [local check](README.md#building-and-testing) runs `./check.sh` on the commit with Node.js 24 and Python 3.12 and 3.14. The hook is local to a clone. In a linked worktree or without the hook, run `./scripts/check-macos.sh HEAD` after the final rebase.

[GitHub Actions](.github/workflows/ci.yml) runs the same checks on Ubuntu 24.04 for pushes and fork pull requests. Before a release, also run `gh workflow run ci.yml --ref main` for macOS 26 and verify both results for the release commit. The VS Code suite is separate.

[Integration results](docs/acceptance.md#integration-results) list the latest tested combinations. For the real desktop checks set `KIRIMASIM_TEST_SIMULATOR` to the absolute path of a trusted kirimasim 0.7.1, 0.7.2, 0.7.4 or 0.7.5 executable and `KIRIMASIM_UVM_TEMPLATE` to a trusted local template clone before running `npm run test:vscode`. See [U3](docs/acceptance.md#uvm-project-integration) and [U0 compatibility](docs/history.md#u0-scan-with-kirimasim-071-t38).

## Progress

- [`service/`](service) contains the Python reader, runner, viewer and UVM helper. The reader implements [IPC-01](docs/interfaces.md#v0-exchange-example) and handles saved results without a simulator.
- [`src/`](src) implements Project, Runs, Formal, Coverage / UNR, Design, Regression, Comparison and the [schematic view](src/schematic.ts), whose page is in [`media/schematic/`](media/schematic). Restricted Mode starts neither Python nor external tools.

| Choice | Reason |
|---|---|
| VS Code `^1.90.0` | The code compiles against `@types/vscode` 1.90, and every API it uses is older: workspace trust (1.57), `vscode.l10n` (1.73), tree views, text document content providers and file system watchers. The lower bound was tested on macOS and Ubuntu 24.04 |
| Python 3.12 or later | The specification names Python 3.12, and kirimasim-unr, which wrote the UNR data, runs on it. The service uses only the standard library. `service/main.py` refuses an older Python with exit code 3 and a one-line message, which the extension shows as `UNAVAILABLE`. Tried with 3.12.14 and 3.14.7 |
| One runtime npm package | [elkjs](README.md#license) 0.12.2 places the nodes of schematics. It is pinned, unmodified and loaded from its own files, only in the worker of [the page](media/schematic/page.js). Everything else is for development. `@vscode/test-electron` is not taken in: `npm run test:vscode` starts the installed VS Code |
| One service per root | The service starts at the first open in a workspace folder, with that folder as `--root`, and every reference is resolved inside it (ENV-06). Removing the folder stops only its service |
| Limits | 1 MiB a line, 64 MiB a file, a JSON depth of 64 and 500 items a page. The file limit follows the setting `kirimasim.maxFileMegabytes`. The [table of limits](docs/interfaces.md#handling-failures) gives the setting or service option behind each |

For T35 run `KIRIMASIM_TEST_GRANT_TRUST=1 npm run test:vscode`. In the temporary Restricted Mode window, select Trust within 90 seconds. Granting trust alone leaves the service stopped. The first explicit open starts it. This interactive check passed on Ubuntu.

| V0 test | Status | Where |
|---|---|---|
| T01 | Automated | `test_reader_formal`, the VS Code suite |
| T02, T03, T04, T27, T28 | Automated | `test_reader_formal` |
| T05 | Automated | `test_reader_unr`, the VS Code suite |
| T06, T29, T30 | Automated | `test_reader_unr` |
| T07, T26 | Automated | `test_reader_simulation` |
| T08 | Automated | `test_reader_unr`, `test_reader_ipc`, `test_reader_mutations`, the VS Code suite |
| T10 | Automated | `test_reader_ipc` (501 items), `client.test` (A → B → A) |
| T11, T33, T34 | Automated | `test_reader_ipc`, `client.test` |
| T22 | Automated | The VS Code suite in Restricted Mode |
| T23 | Automated | `test_reader_ipc` (references and a command URI), `client.test` (Python missing or too old), `compare.test` (a label shaped like a command link stays text in notifications) |
| T31 | Automated | `compare.test`, the VS Code suite |
| T09 | Partly | File numbers alone never open RTL. [V1 definition tests](docs/acceptance.md#inspecting-a-definition-ui-04-t09-and-t32) check identical basenames and changed RTL. [Coverage](docs/acceptance.md#opening-rtl-from-coverage-t09-t18-and-t32) opens only checked inputs named in its source table. A `` `line `` directive in a selected source or a file that it includes blocks all RTL navigation. The included files are not in the record, so one that changed after the run, lies outside the folder or is named by a macro can hide a directive |
| T32 | Partly | A changed, deleted or unsaved input, a name with glob characters, and a link to the outside withhold the evidence; a details tab is read again when shown or when an input gains or loses unsaved edits, and never shows another item after a reconnect (`test_reader_ipc`, the VS Code suite). V1 also revokes definition, error and coverage previews and removes the affected diagnostic. Value decorations remain unimplemented |
| T35 | Automated and interactive | Removing a root while reading and a virtual root (the VS Code suite). The argument display masks likely secrets. Diagnostic logs omit raw stderr, exception text and unexpected response IDs (`compare.test`, `client.test`, `test_reader_ipc`). See the trust test above |
| T18 | Automated | The [position tests](docs/acceptance.md#source-coordinates-t14-t18-and-t31) cover UTF-8 byte columns, macro calls and unknown coordinates. V1 reaches the UTF-16 offset for a checked first error and for coverage with a source table. Without a table, the original coordinates remain |
| T21 | Automated and remote checks | [WSL2](docs/history.md#wsl2-checks-after-the-integration) and [Remote SSH](docs/history.md#remote-ssh-with-kirimasim-071-and-the-uvm-template) isolated the roots and kept the remaining reader usable |
| T24 | Automated and keyboard check | The suite checks high contrast, filtered counts and accessible labels. Under Xvfb, keyboard input selected cover-property and `tb.dut`, then opened `cp_11` with End and Enter in Formal. Its details showed `NOT_REACHED` |

### Known limitations

- T09 and T32 retain the limits in the table above. See [the acceptance criteria](docs/acceptance.md#3-overall-judgment).
- The activity bar icon `media/kirimasim.svg` is provisional. The Marketplace also needs a PNG icon.
- The reader handles one request at a time. Opening a large file takes seconds, [about two for 55 MB](docs/history.md#faster-reading-of-large-files-io-01), and can delay other requests.
- The comparison picker lists up to 5,000 items per run and warns on truncation. The tree views continue to page through the full list.
- On macOS the main process of a test window can stay for minutes after its checks, mostly on a busy machine. The runner stops it 20 seconds after the extension host has ended, says so and takes the result from the report. A window whose extension host does not end still fails.
- VS Code 1.90 on Linux can [lose its file watcher](docs/history.md#a-review-of-the-readers-io-03-io-06-ui-09) when a workspace folder is removed, and then reports no change until the window is reloaded. If a step of the desktop suite fails because of this, the runner prints `REPEATED` and runs the suite once more.
- A log or coverage file that could not be read at opening has nothing to compare with. Any notification for it marks the result as changed, even if the file is the same. **Reopen Results** clears it.

## Boundaries and future work

- Starting the service runs no simulation, checker or scan. Keep plain U0 inputs separate from instrumented runs. Saved regression results are read-only. A rerun writes a new regression below `runs/`. Never kill `kirimasim-regress` before its grace period ends, because its jobs run in sessions of their own.
- P13 is the Surfer integration and P14 the integrated debugging plan. V0–V4 of this repository and M0–M5 of P14 are numbered separately. P14 extends the Python service here and makes no second one. Do not assume that the design DB described in P14 already exists.
- Do not put non-public RTL, users' absolute paths, credentials, or logs and waveforms from real projects into test data. The license is `Apache-2.0 WITH LLVM-exception`, the same as kirimasim; check that every dependency is compatible with it before taking it in. The [README](README.md#license) lists the development dependencies. The VSIX is built by [package.py](scripts/package.py) without further packages, because a part of the official tool `vsce` is under a proprietary license. A release on the Marketplace is a separate decision.
- Every document comes in English (`X.md`) and Japanese (`X.ja.md`), and the English version is authoritative. Change both in the same commit, and follow the [glossary](docs/glossary.md) for terms. After a change to a command, setting, preset or message, update the [reference](docs/reference.md) and [troubleshooting](docs/troubleshooting.md) too. `tests/test_examples.py` checks that the IPC-01 exchange example is identical in both versions of the interfaces.
- This file is read at the start of every Claude Code session through `CLAUDE.md`. Keep only the current status and open checks here. Add the verification record of each change to the end of the [development history](docs/history.md).
