# kirimasim-vscode development handoff

[日本語](HANDOFF.ja.md) · [README](README.md) · [Specification](docs/spec.md) · [Development history](docs/history.md) · [Glossary](docs/glossary.md) · [FAQ](docs/faq.md)

## V1 with kirimasim 0.7.1 · 2026-12-22

The fourth [simulation preset](README.md#expression-and-fsm-coverage) collects line, branch, expression and FSM counts. Keep preset 1 for U0 and presets 2–3 for VCD/FST. [The saved example](docs/example/control-coverage.json) works offline. From an extension run, **Go to Source** now checks the coverage name table against selected inputs and hashes. Keep the [reader](service/kirimasim_reader/measurements.py), [record validation](service/kirimasim_reader/records.py) and [test cases](docs/acceptance.md#expression-and-fsm-coverage-on-071) together when changing the preset.

[Design](README.md#viewing-a-saved-design-v1) now preserves `parentPath` and `valueHex`. Run `python3 -I -B scripts/check-v1.py "$KIRIMASIM" --check-extended --check-timing --check-toggle --check-stop` against 0.7.1. Include [the byte example](docs/example/byte-demo.json) when checking hierarchy or string rendering. The older [design example](docs/example/design.json) still exercises files without parent links.

**Next acceptance check** is [T21 on Windows 11 with WSL2](docs/acceptance.md#t21-on-the-workspace-host). Launch **Check T21 on the Workspace Host** in the WSL development window. The same test passed locally on macOS and Ubuntu and over Remote SSH. The [remote tests](docs/history.md#remote-ssh-with-kirimasim-071-and-the-uvm-template) also covered coverage navigation, UVM creation and Restricted Mode.

## New UVM Project · 2026-12-20

The independent [UVM plan and operator guide](docs/uvm.md) cover the U0 contract consumer, U2 Project view and U3 integration checks. V0–V4 and the UNR plans are unchanged. The [template](https://github.com/kurochan001/kirimasim-uvm-template) owns U1 and the contract. Test against a trusted local Git clone. The [initial contract checks](docs/history.md#new-uvm-project-u0-u2-u3) used `c2036e2`. The [illustrated walkthrough](docs/history.md#uvm-project-walkthrough) used `78a6571`.

Start at [the Project controller](src/projects.ts), [dedicated helper](service/kirimasim_reader/uvm.py) and [response checks](service/kirimasim_reader/uvm_contract.py). No template code runs on activation. Keep the two approvals and the required `--expect-plan-id`. The schema and examples in [the fixture](test/fixtures/uvm/NOTICE) are pinned for tests. Compare any update with the upstream compatibility rules.

[Multi-root navigation and U3 desktop checks](docs/history.md#uvm-projects-in-multiple-roots-t21-t35) passed on macOS and Ubuntu 24.04 with `78a6571`. Repeat [the U3 checks](docs/acceptance.md#uvm-project-integration) on Windows 11 with WSL2 and Remote SSH. On macOS the helper refused a changed Git revision before publication. See [the U3 results](docs/history.md#new-uvm-project-u0-u2-u3). Template acquisition, the wizard, DUT-specific generation, inspect, smoke tests, regression and sign-off are future work.

## V1 and V2 handoff for 2026-12-20

**Resume on `main`. The next acceptance test is T21 on Windows 11 with WSL2.** The main V1 features run from source. Acceptance across the V0 and V1 environments is still open pending the WSL2 check with multiple workspace folders. There is no VSIX or Marketplace release.

`development/v1-design-and-runs` was merged in `eb02a64`. The changes between `9f2d0e7` and `6a8381c` covered documentation and images. Commit `e58ad6c` added seven [screenshots](docs/images) per language. Commit `6a8381c` added [simulation instructions](README.md#running-kirimasim-v1) and a [FAQ entry](docs/faq.md).

A review of `aaa409e` on 2026-12-18 fixed per-folder settings, item menus, log masking and CI. See [the changes and what remains to be checked](docs/history.md#per-folder-limits-item-menus-and-log-masking-env-02-env-09-t21-t34-and-t35).

V1 now checks simulation records and selected RTL before a U0 scan. The [V2 desktop preview](README.md#opening-a-waveform-in-surfer-v2) offers VCD and FST and checks the waveform against the extension’s completion hash. The [desktop check](docs/acceptance.md#local-waveform-preview-t16-t17-t39) uses trusted kirimasim and Surfer paths. On Linux, the FST cursor matched the first rising edge at 5 ns and the existing VCD window [stayed unchanged](docs/history.md#fst-output-and-waveform-checks-before-surfer-opens-t17-t39).

For T16, a formal sample still needs replay evidence before it can identify a time. Replace the small [WCP adapter](service/kirimasim_reader/wcp.py) when P13 provides a compatible client.

### Check the working setup

The [build](README.md#building-and-testing) needs Python 3.12+, Node.js 21+, npm and desktop VS Code 1.90+. Run these commands from the repository root.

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
| Formal verification and U0 (T38) | Both covers in [gate.sv](test/fixtures/unr/gate.sv) are reachable at depth 3. For the [U0 scan](README.md#scanning-a-unr-plan-v1), use a separate simulation without waveforms or code coverage. Expect one HIT, one MISS and two NOT_RUN reachability verdicts. | [Formal](service/kirimasim_reader/formal.py) · [Scan](service/kirimasim_reader/scan.py) |
| Saved regression (T15, T36) | Open the [saved example](docs/example/regression). For `wrap` at seed 23, the first attempt is a known failure and the diagnostic rerun passed. The extension does not launch regressions. | [Reader](service/kirimasim_reader/regression.py) · [Views](src/views.ts) |

### Open checks and pass criteria

1. **Set up T21 on WSL2.** Connect from Windows 11 to WSL2 and verify that the extension and Python run in WSL. Copy [report.json](docs/example/report.json) into temporary WSL folders `a` and `b`. Change `top` only in those copies to `remote_a` and `remote_b` respectively. Keep Windows copies with the same names and the original `fsm` top.
2. **Verify isolation.** Open both roots in one WSL window and read both reports with **Open Results…**. Use **Kirimasim: Show Log** to verify that [each root started its own service](src/services.ts). Check that `remote_a` and `remote_b` appear, a cross-root comparison is refused and `cp_10` in `a` still opens after removing `b`. Record the commit, Windows, WSL, VS Code and Python versions and each outcome in the [development history](docs/history.md), in both languages. The [previous SSH check](#v0-completion-and-remaining-work) used loopback.
3. **Check both CI jobs.** In the runs for `6a8381c` and `aaa409e`, GitHub never assigned a runner to the macOS job with Python 3.12 and cancelled it before any test. [CI](.github/workflows/ci.yml) now checks both Python versions in one job per OS, and [both jobs passed at `1be311b`](https://github.com/kurochan001/kirimasim-vscode/actions/runs/50316597648). If the macOS job is cancelled without a runner, rerun it. Run the VS Code suite separately.
4. **Desktop retest complete.** The [Runs button and fixture changes](docs/history.md#runs-button-and-desktop-retest) passed on macOS and Ubuntu. Repeat the suite after changes to the views or file watchers.

**Integration limits.** RTL navigation is limited to verified positions. Files without a table or selected input hashes retain their coordinates. Track column units in [kirimasim #279](https://github.com/kurochan001/kirimasim/issues/279) and coverage hashes in [#280](https://github.com/kurochan001/kirimasim/issues/280). The association remains unverified for older results without a hash. The [V2 preview](README.md#opening-a-waveform-in-surfer-v2) opens local snapshots and optionally sends a one-way selection to a new Surfer window. Track simulation waveform identity in [#314](https://github.com/kurochan001/kirimasim/issues/314).

### Verification record

At `6a8381c`, `./check.sh` passed on macOS arm64 with Python 3.12.14 and Node.js 26.13.1 (250 Python tests, 81 TypeScript tests and translations for 419 messages and 42 package keys). The check below also passed with kirimasim 0.6.2 (`3d3d350c480e`). Set `KIRIMASIM` to the absolute path of a trusted executable.

```bash
python3 scripts/check-v1.py "$KIRIMASIM" --check-stop --check-toggle --check-timing
```

The table records the checks at `9f2d0e7`. All 64 desktop checks also passed on [Ubuntu 24.04.5 with VS Code 1.90.0](docs/history.md#simulation-issues-at-exit-zero-t07-t26-and-run-03). The original 13 example files are unchanged. Five new files cover the formal plan, design, coverage and regression.

| Final check on macOS arm64 | Result |
|---|---|
| Fresh archive of `9f2d0e7`, offline npm install from the lockfile, Python 3.12.14, Node.js 26.13.1, VS Code 1.151.0 | 250 Python tests, 81 TypeScript tests and Japanese translations for 419 messages and 42 package keys passed. VS Code passed 63 checks in a trusted workspace and one in Restricted Mode. All 18 example files retained their hashes |
| [Simulation and inspection](scripts/check-v1.py) with `--check-stop --check-toggle --check-timing`, kirimasim 0.6.2 (`00e538d1f030`) | Verified manual and timed stops with both log hashes, the 4,096-port design, mixed line and branch data with toggle enabled and two timing violations at exit 0 |
| [Formal checks](scripts/check-formal.py) with Native and InFormal at depth 3 | Each checker returned COVERED, FAILED, INCONCLUSIVE and INCONSISTENT with exits 0, 1, 4 and 2. All eight reports reopened. The macOS Native 0.1.0 binary for this run had SHA-256 `b09f3bd22d9abfc800cdfd3ee80213d6f0ced3dafe897527cc5551c8a3b3d5a6` |
| [U0 scan](scripts/check-unr.py) with kirimasim-unr `ac8f5778` | Rejected instrumented input and modified coverage before launch. The plain simulation yielded one HIT, one MISS and two NOT_RUN verdicts |

---

The [development history](docs/history.md) holds the original plan and the evidence, versions and hashes for each change. Open it only to check or reproduce a past result. See also the [interfaces](docs/interfaces.md) and the [acceptance tests](docs/acceptance.md#2-list-of-tests).

## Progress

2026-12-17. Steps 1 to 4 of the [first work](docs/history.md#first-work) are implemented, and step 5 is partly done. V0 is available from source. There is no VSIX or Marketplace release.

- [`service/`](service) is the reader service on the Python 3.12 standard library. It implements `hello`, `results.open`, `results.list`, `results.detail` and `results.close` for the reports of both formal checkers, simulation results with the `directives` of their coverage, and UNR U0 run directories. It reproduces the [exchange example](docs/interfaces.md#v0-exchange-example) exactly.
- [`src/`](src) is the Workspace Extension: the Runs, Formal, Coverage / UNR and Comparison views; details as read-only text, with `trace` as a table of samples; the UI-09 comparison with its grounds; Restricted Mode, which starts neither Python nor a tool; messages in English and Japanese.

| Choice | Reason |
|---|---|
| VS Code `^1.90.0` | The code compiles against `@types/vscode` 1.90, and every API it uses is older: workspace trust (1.57), `vscode.l10n` (1.73), tree views, text document content providers and file system watchers. The lower bound was tested on Ubuntu 24.04 |
| Python 3.12 or later | The specification names Python 3.12, and kirimasim-unr, which wrote the UNR data, runs on it. The service uses only the standard library. `service/main.py` refuses an older Python with exit code 3 and a one-line message, which the extension shows as `UNAVAILABLE`. Tried with 3.12.14 and 3.14.7 |
| No runtime npm package | Only the development packages listed in the [README](README.md#license) are used. `@vscode/test-electron` is not taken in: `npm run test:vscode` starts the installed VS Code |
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
| T08 | Automated | `test_reader_unr`, `test_reader_ipc`, the VS Code suite |
| T10 | Automated | `test_reader_ipc` (501 items), `client.test` (A → B → A) |
| T11, T33, T34 | Automated | `test_reader_ipc`, `client.test` |
| T22 | Automated | The VS Code suite in Restricted Mode |
| T23 | Automated | `test_reader_ipc` (references and a command URI), `client.test` (Python missing or too old), `compare.test` (a label shaped like a command link stays text in notifications) |
| T31 | Automated | `compare.test`, the VS Code suite |
| T09 | Partly | File numbers alone never open RTL. [V1 definition tests](docs/acceptance.md#inspecting-a-definition-ui-04-t09-and-t32) check identical basenames and changed RTL. 0.7.1 coverage links only to exact recorded inputs |
| T32 | Partly | A changed, deleted or unsaved input, a name with glob characters, and a link to the outside withhold the evidence; a details tab is read again when shown or when an input gains or loses unsaved edits, and never shows another item after a reconnect (`test_reader_ipc`, the VS Code suite). V1 also revokes definition, error and coverage previews and removes the affected diagnostic. Value decorations remain unimplemented |
| T35 | Automated and interactive | Removing a root while reading and a virtual root (the VS Code suite). The argument display masks likely secrets. Diagnostic logs omit raw stderr, exception text and unexpected response IDs (`compare.test`, `client.test`, `test_reader_ipc`). See the trust test above |
| T18 | Partly | The [position tests](docs/acceptance.md#source-coordinates-t14-t18-and-t31) cover UTF-8 byte columns, macro calls and unknown coordinates. V1 reaches the UTF-16 offset for a checked first error or coverage row. Coverage without a source table keeps the original coordinates |
| T21 | Partly | Two local roots holding the same files each use their own service (the VS Code suite). The SSH check below passed. WSL2 is outstanding |
| T24 | Automated and keyboard check | The suite checks high contrast, filtered counts and accessible labels. Under Xvfb, keyboard input selected cover-property and `tb.dut`, then opened `cp_11` with End and Enter in Formal. Its details showed `NOT_REACHED` |

### V0 completion and remaining work

The local examples satisfy the viewing criteria in [section 7](docs/spec.md#7-implementation-order-and-completion-criteria). Keep V0 in progress pending T21 on WSL2. From Windows 11, open two remote roots containing the same paths, verify the remote service and file identities, and confirm that removing one root leaves the other usable.

T21 passed with Remote SSH 0.128.0 in VS Code 1.151.0 on macOS connected to Ubuntu 24.04.5 arm64. The Linux workspace extension host reported `remoteName=ssh-remote` and `file` URIs. Both machines had `a/report.json` and `b/report.json` under the same absolute directory. The Mac copies used the original `fsm` top. Only the Linux copies had their top changed to `remote_a` and `remote_b`. Both remote tops were read using separate services. A comparison across roots was refused. Removing b released its service and a still returned `cp_10`.

- No Windows 11 host was available for the WSL2 test.
- The [CI workflow](.github/workflows/ci.yml) runs the checks outside VS Code. The desktop runs above were local.
- The activity bar icon `media/kirimasim.svg` is provisional, and nothing is packaged as a VSIX.
- The reader handles one request at a time. Opening a large file still takes seconds and can delay other requests.
- The comparison picker lists up to 5,000 items per run and warns on truncation. The tree views continue to page through the full list.

## Boundaries and future work

- The initial version concentrates on viewing existing reports. Starting the service never runs simulation, formal verification or UNR analysis.
- From V1, the scope extends to running, hierarchy, bin and code coverage, and regression. For the versions in which static queries of P8 M1 and lines and branches of P12 are available in the main project, see the [versions referred to](docs/interfaces.md#1-versions-referred-to). Keep runs for U0 scan separate from runs for waveform and code instrumentation.
- P13 is the Surfer integration and P14 the integrated debugging proposal. V0 of this repository and M0 of P14 in the main project are separate pieces of work. Do not assume that the design DB or the Python service described in P14 already exist.
- Do not put non-public RTL, users' absolute paths, credentials, or logs and waveforms from real projects into test data. The license is `Apache-2.0 WITH LLVM-exception`, the same as kirimasim; check that every dependency is compatible with it before taking it in. The [README](README.md#license) lists the development dependencies. Packaging the extension is a separate decision.
- Every document comes in English (`X.md`) and Japanese (`X.ja.md`), and the English version is authoritative. Change both in the same commit, and follow the [glossary](docs/glossary.md) for terms. `tests/test_examples.py` checks that the IPC-01 exchange example is identical in both versions of the interfaces.
- This file is read at the start of every Claude Code session through `CLAUDE.md`. Keep only the current status and open checks here. Add the verification record of each change to the end of the [development history](docs/history.md).
