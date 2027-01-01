# kirimasim-vscode

We use AI to assist development. People decide specifications and acceptance. [AI policy](AI_POLICY.md)

[日本語](README.ja.md)

[Install](#installing) · [Quick start](#quick-start) · [SPICE](#spice-versions) · [New UVM Project](#new-uvm-project) · [Build and test](#building-and-testing) · [Development status](#development-status) · [Lint](docs/lint.md) · [Documents](#documents) · [The kirimasim series](#the-kirimasim-series) · [Reference](docs/reference.md) · [Troubleshooting](docs/troubleshooting.md) · [FAQ](docs/faq.md)

[![Specification: 0.2 draft](https://img.shields.io/badge/spec-0.2%20draft-875400)](docs/spec.md)
[![Extension: V2 accepted](https://img.shields.io/badge/extension-V2%20accepted-2E7D32)](#development-status)
[![Target: VS Code 1.90+ desktop](https://img.shields.io/badge/VS%20Code-1.90%2B%20desktop-007ACC)](docs/spec.md#1-purpose-and-design-decisions)
[![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](#building-and-testing)
[![Python 3.12+](https://img.shields.io/badge/Python-3.12%2B-326487?logo=python&logoColor=white)](#checking-the-fixed-data)
[![Target platforms: Linux, macOS and WSL2](https://img.shields.io/badge/target-Linux%20%2F%20macOS%20%2F%20WSL2-40556B)](docs/spec.md#1-purpose-and-design-decisions)
[![License: Apache-2.0 WITH LLVM-exception](https://img.shields.io/badge/license-Apache--2.0%20WITH%20LLVM--exception-blue)](LICENSE)

### Use of commercial simulators and other commercial EDA tools

Commercial software licenses may restrict reverse engineering, use of a product to develop competing products, and publication of comparisons and evaluation results.

To avoid license violations, keep development independent and make verification reproducible, this project prohibits the following activities regardless of the license terms of any individual product.

- Running commercial simulators or other commercial electronic design automation (EDA) tools for the purpose of development, investigation, comparison, or verification within this project
- Comparing behavior, performance or results with those of these products
- Reverse engineering these products or investigating how they work internally
- Asking a third party to perform any of the above activities
- Using or posting output or diagnostics from these products

This prohibition also covers third-party results, anonymized excerpts and summaries. Sharing this material through file attachments or external links is also prohibited.

Base implementation and verification on published standards and specifications, minimal examples you create to reproduce the behavior, analytical solutions, independent reference models and [open-source tools approved by the project](docs/OPEN_SOURCE_TOOLS.md).

## Project overview

Use kirimasim-vscode to create a UVM verification project, run a simulation or compare saved results in VS Code. For example, select a cover point that simulation missed and check whether formal verification found a sequence of inputs that reaches it.

The extension checks that simulation, formal verification and UNR results come from the same design before comparing them. It never fills in missing provenance or evidence by guessing, and never shows an undecided result as proven. Saved results are read-only. Each simulation or verification run writes to a fresh directory. [kirimasim simulator](https://github.com/kurochan001/kirimasim) · [Specification](docs/spec.md)

## Installing

The extension needs desktop VS Code 1.90 or later and Python 3.12 or later, on Linux, macOS or Windows with WSL2.

**For lint and SPICE, build the development VSIX.** The published [v0.1.0](https://github.com/kurochan001/kirimasim-vscode/releases/tag/v0.1.0) predates both command sets. In a checkout with these features, run `npm ci` and `npm run package` with [the build requirements](#building-and-testing). Install that file using steps 2 and 3 below. The development build still uses version 0.1.0, so check where the VSIX came from. See [saved lint reports](#saved-lint-reports) and [SPICE versions](#spice-versions).

1. Download `kirimasim-vscode-0.1.0.vsix` from the [releases](https://github.com/kurochan001/kirimasim-vscode/releases).
2. For files in WSL2 or on an SSH host, first open a folder there, so that the extension is installed on that side.
3. In the **Extensions** view choose **…** → **Install from VSIX…** and select the file. In a window connected to WSL2 or SSH, the dialog lists the files of that side. **Show Local** leads to a file that you downloaded to your computer. In a terminal, `code --install-extension kirimasim-vscode-0.1.0.vsix` does the same. For WSL2 or SSH, use the terminal of that window and a copy of the file on that side.

VS Code does not update an extension that was installed from a file. Install a newer VSIX over it. The [changelog](CHANGELOG.md) lists the changes. To work on the extension itself, [build it from source](#building-and-testing).

## Quick start

For the bundled example, get the repository or the source archive of the [release](https://github.com/kurochan001/kirimasim-vscode/releases) and open its folder `docs/example`. Open **Kirimasim** in the Activity Bar or search for `Kirimasim` in the Command Palette. Use a trusted workspace and Python 3.12 or later.

| I want to… | Start here | What to have ready |
| --- | --- | --- |
| [Explore the bundled example](#first-use-case) | **Runs → Open Results** | [`report.json`](docs/example/report.json) in the folder `docs/example`. No simulator required |
| [Compare a miss with a witness](#what-the-bundled-example-shows) | **Comparison → Compare Results** | [Open the simulation, formal and scan results](#using-v0) in the same workspace folder |
| [Create a UVM project](#new-uvm-project) | **Project → New UVM Project** | Git, a trusted template clone and a parent folder |
| [See a schematic](#drawing-a-schematic-v3) | **Design → Open Schematic** | The bundled [`schematic.json`](docs/example/schematic.json), opened with **Runs → Open Results**. No simulator required |
| [Run a simulation](#run-the-sample-simulation) | **Runs → ▶ Run Simulation…** | kirimasim, [`timing.sv`](test/fixtures/timing.sv) and top `top` |
| [Draw a SPICE circuit](#drawing-a-spice-netlist-s2) and [run it](#running-a-spice-netlist-s1) | **Open SPICE Schematic** and **Run SPICE Netlist…** in the editor | The [development extension and kirimaspice](#spice-versions), plus a copy of [opamp_two_stage.sp](test/fixtures/spice/opamp_two_stage.sp) |
| [See the waveform](#opening-a-waveform-in-surfer-v2) | **Runs → result.json → Open Waveform in Surfer…** | A VCD or FST run and local Surfer |
| [Run formal verification](#running-formal-verification-v1) | **Command Palette → Kirimasim: Run Formal Verification…** | One standalone DUT and a supported checker |
| [Run a regression](#running-a-regression) | **Regression → ▶ Run Regression…** | kirimasim-regress and a verification plan |
| [Run the regression of a UVM project](#running-the-regression-of-a-uvm-project) | **Project → ▶ Run UVM Regression…** | The tools of the UVM template |
| [Scan a UNR plan](#scanning-a-unr-plan-v1) | **Command Palette → Kirimasim: Scan UNR Plan (U0)…** | kirimasim-unr and a plan with matching simulation inputs |
| [See when a witness happens](#reviewing-a-saved-unr-analysis-v2) | **Runs → Open Results** | The bundled [`analyze`](docs/example/analyze) directory. No checker required |

The diagram shows how the operations fit together. The [reference](docs/reference.md) lists the commands, settings, output files and messages.

![Four operations start from the RTL and one from saved files. Inspect Design writes design.json, which the Design view shows as hierarchy, ports and parameters. Run Simulation writes result.json, coverage.json and, with presets 2 and 3, a waveform; Runs and Coverage / UNR show them. Scan UNR Plan reads a saved plan and the result and coverage of a preset 1 simulation, and writes a scan directory; Coverage / UNR shows HIT and MISS. Run Formal Verification writes report.json with witnesses and counterexamples; Formal shows them. Open Results reads files that already exist, including regressions and analyze outputs, and starts none of these tools. From any view, three operations look closer: Compare Results lays the same point of several results side by side, Go to Source opens checked RTL, and Open Waveform in Surfer shows a local waveform. Every step can be used on its own.](docs/diagrams/workflow.svg)

For the [FSM waveforms and schematic](#fsm-waveforms-and-schematic), [design hierarchy](#viewing-a-saved-design-v1), [coverage](#viewing-coverage-v1) and [regression results](#viewing-a-saved-regression-v1), follow the linked examples. The [glossary](docs/glossary.md) explains the terms.

![VS Code with the Kirimasim side bar open on the bundled example. It lists seven views: Project, Runs, Formal, Coverage / UNR, Design, Regression and Comparison. The Runs view lists report.json (formal, fsm, INCONCLUSIVE), idle-result.json (simulation, finish 40 ns) and scan (UNR scan, exit code 0). The Formal view shows no asserts, cp_10 COVERED at sample 2 and cp_11 NOT_REACHED within depth 3. The Coverage / UNR view shows tb.dut.cp_10 and tb.dut.cp_11 with 4 attempts and 0 successes each, and the scan points state_10 and state_11 as MISS with reachability NOT_RUN. The editor shows the read-only details of cp_10: kind cover, verdict COVERED, sample 2, and its trace as a table of samples 0 to 2 for en, hi and lo.](docs/images/v0-formal.png)

*Built from source and running in VS Code 1.151.1 on macOS, with the [bundled example](docs/example) open. More in [Using V0](#using-v0).*

![A schematic beside the Design view, which lists the module accumulator with its children link, front, half[0].add and half[1].add. The ports take, raw, clk and clear enter on the left. The instances front, link, half[1].add and half[0].add are in the middle, and busy, held, high and low leave on the right. Only held, a latch, has a blue frame.](docs/images/v3-schematic.png)

*The schematic of `accumulator` from the bundled [schematic.json](docs/example/schematic.json). More in [Drawing a schematic](#drawing-a-schematic-v3).*

## Development status

**Development build · 2026-12-30.** The [tested VSIX](docs/acceptance.md#integration-results) passed 122 steps in each combination of macOS and Ubuntu with VS Code 1.90.0 and 1.151.1. It includes [lint review](#saved-lint-reports), [SPICE](#spice-versions) and navigation to [individual error locations](#error-places). Checks of these additions on WSL2 and Remote SSH are pending.

**2026-12-27 · [0.1.0](CHANGELOG.md) is the first release.** It is a VSIX on GitHub and not on the Marketplace. The package [passed on macOS and WSL2](docs/history.md#the-package-of-010). V0, V1 and V2 were accepted on 2026-12-23, including [New UVM Project](#new-uvm-project) and [waveforms in Surfer](#opening-a-waveform-in-surfer-v2). The code at `e305ac5` passed on [macOS](docs/history.md#acceptance-of-v2) and, except for Surfer, on [Windows 11 with WSL2](docs/history.md#wsl2-checks-of-the-v2-features) with kirimasim 0.7.1.

| Stage | Scope | Status |
| --- | --- | --- |
| V0 | Open and compare saved simulation, formal and UNR U0 results | Accepted. [Try the bundled example](#what-the-bundled-example-shows) without running a checker |
| V1 | [Run and stop simulations](#running-kirimasim-v1), [inspect designs](#viewing-a-saved-design-v1), [run formal verification](#running-formal-verification-v1) and [scan UNR plans](#scanning-a-unr-plan-v1) | Accepted. Review [coverage](#viewing-coverage-v1), [saved regressions](#viewing-a-saved-regression-v1) and [run records](#reviewing-a-run-v1). Added later: [run a failed attempt again](#running-a-failed-attempt-again). With 0.7.1, try [expression and FSM coverage](#expression-and-fsm-coverage) |
| V2 | [Open VCD or FST in Surfer](#opening-a-waveform-in-surfer-v2) and optionally select signals and a cursor position | Accepted for local folders. Tested with Surfer on macOS and [Ubuntu](docs/history.md#hidden-surfer-windows-and-surfer-on-linux-t17-map-04). A confirmed [UNR replay](#reviewing-a-saved-unr-analysis-v2) gives formal samples a time. Later selections can use the [same window](#using-the-same-window-again). P13 integration remains open |
| V3 | Schematics based on P14 of the main project, and their correspondence with RTL and waveforms | In progress. [Schematics of single modules](#drawing-a-schematic-v3) need kirimasim 0.7.4 or later. Links to waveforms are not started |
| V4 | Values of a paused run and tracing over time, display of UNR proofs | Not started |

![Five stages from left to right. V0 views and compares saved simulation, formal and UNR U0 results. V1 adds execution, stopping, hierarchy, line, branch, expression and FSM coverage and saved regression results. V2 opens local VCD and FST files in Surfer and can select signals and a tick. All three are accepted. P13 integration remains open. V3 plans to link RTL, schematics and waveforms. V4 plans to trace paused values and display UNR proofs.](docs/diagrams/roadmap.svg)

See the [completion criteria](docs/spec.md#7-implementation-order-and-completion-criteria) and [tested environments](docs/faq.md#where-can-i-use-it). The [UVM plan](docs/uvm.md#uvm-integration-plan) and [SPICE plan](docs/spice.md) have their own stages. The extension's `main` now implements S1–S5 and S7. S6 remains open.

### SPICE versions

[**kirimaspice v0.0.5**](https://github.com/kurochan001/kirimaspice/releases/tag/v0.0.5) was released on 2026-12-28 as source only. [Build it on Linux or macOS](https://github.com/kurochan001/kirimaspice/blob/v0.0.5/README.md#building) on the workspace host. Set `kirimasim.spicePath` to the executable, then open a trusted folder with a netlist.

| What you want to do | kirimaspice needed |
|---|---|
| [Open a saved waveform](#running-a-spice-netlist-s1) from a raw or CSV file | None |
| [Draw a circuit](#drawing-a-spice-netlist-s2), [move symbols](#moving-the-symbols-s7a) or [run a netlist](#running-a-spice-netlist-s1) and follow the signals | v0.0.4 or later |
| [Edit the netlist in the schematic](#editing-the-netlist-s7b), [pause a transient](#pausing-and-watching-a-run-s3) or [change settings](#changing-settings-during-a-run-s4) | v0.0.5 or later |
| Read measures, [record missing currents and operating values](#values-on-the-schematic-s5) or locate unsettled nodes after a failed run | v0.0.5 or later |
| [Pause on a failed transient step and retry it](#retrying-a-failed-step-t50) | A build with `retryStep/1`, added to [kirimaspice main](https://github.com/kurochan001/kirimaspice/commit/60f1a7ae) after v0.0.5 |

## Saved lint reports

Open the trusted workspace folder where kirima-lint ran. You can review saved output without installing the CLI. [Try the bundled examples](docs/lint.md#open-a-report).

![VS Code underlines got != exp on line 3 of tb/check.sv, adds a warning at the end of the line and lists one KL-TB-001 warning in Problems.](docs/images/lint-editor.png)

On line 3, an X result skips `$error`. Hover over the underline for [example inputs and links to both declarations](docs/lint.md#in-the-editor). Line 7 checks both operands with `$isunknown`, so it gets no such warning.

| What you have | Command |
|---|---|
| A report and an independent record of the configuration and inputs | **Kirimasim: Open Lint Report…**. Choose the report, then the selection. If it includes a digest and exit code, use the [exact report from the same run and language](docs/lint.md#open-a-report-with-its-recorded-exit-code) |
| A folder containing `report.json` and `selected.json` with `reportSha256` and `exitCode` | **Kirimasim: Open Lint Gate…**. Choose the [gate folder](docs/lint.md#open-a-pre-regression-lint-gate). The result describes lint only. Check the regression record for DUT test status |

**Problems** includes checked ranges in unopened files. **Show Lint Findings…** lists all active reports, including [reviewed waivers](docs/lint.md#verify-review-decisions) and [macro arguments](docs/lint.md#macro-arguments-and-randomization). The notification opens only its own report. Use **Show Related Lint Locations…** on a marked expression to follow a declaration. For `KL-TB-001`, **Preview Lint Comparison…** [compares ways of handling X and Z](docs/lint.md#preview-a-comparison). Lint review leaves the source unchanged. Running lint on save remains a proposal.

## New UVM Project

Use **Kirimasim → Project → New UVM Project** or the Command Palette to create a verification project. Open a trusted parent folder, enter a name such as `my_dma`, and select its location. Select a trusted local [template clone](https://github.com/kurochan001/kirimasim-uvm-template) once or set `kirimasim.uvmTemplate.path` in User Settings on the workspace host. Python 3.12+ and Git are required.

![The Kirimasim Project view shows New UVM Project and Open UVM Project. With my_dma selected, the first row shows the destination ending in verification/my_dma. Git initialization is off and opening a new window is on.](docs/images/uvm-project.png)

*Choose the parent folder for **Location**. Check the path ending in `/my_dma` on the first row, then select **Review Preview Command**.*

Confirm the preview command first. Then check the revision, file count, warnings and destination before choosing **Create Project**. Git initialization defaults to off and opening a new window defaults to on. **Open UVM Project** recognizes existing projects by `project.toml`. In a multi-root workspace, **Project** keeps the latest document links for each workspace folder.

See the [illustrated guide](docs/uvm.md), [first documents](docs/uvm.md#getting-started), [troubleshooting](docs/uvm.md#troubleshooting), [U0–U9 plan](docs/uvm.md#uvm-integration-plan) and [integration checks](docs/acceptance.md#uvm-project-integration). This version creates the project and links to its documents. Running UVM tests from the GUI is planned for U8.

## First use case

1. Choose saved results of simulation, formal verification and UNR.
2. Lay the points the simulation missed beside the witnesses the checkers found.
3. Check the original source coordinates, if present. These sample files lack a source table, so **Go to Source** explains why the extension cannot open the RTL.

Try this with [the bundled FSM](#what-the-bundled-example-shows). You can [check the fixed data](#checking-the-fixed-data) independently of the extension.

## What the bundled example shows

In the [simulation](docs/example/runs/example/idle-result.json), `cp_10` has 4 attempts and 0 successes. The [UNR scan](docs/example/scan/report.json) records this point as "missed, reachability not checked". In the [formal example](docs/example/report.json), with the input left free, it is reached at sample 2. The other point, `cp_11`, has no witness at depth 3, so the overall result is undecided.

![The states {hi,lo} of fsm.sv in the UNR example. Both registers start at 0. With en=1 the state moves from 00 to 01, from 01 to 10 and from 10 to 00; from 11 it moves to 00; with en=0 every state stays. No transition enters 11. The witness of cp_10 (state 10) takes en=1 twice and reaches 10 at sample 2. The simulation with +idle holds en at 0, so both cp_10 and cp_11 have 4 attempts and 0 successes. The formal check at depth 3 with en free reports cp_10 COVERED at sample 2 and cp_11 NOT_REACHED, and the overall result is INCONCLUSIVE. UNR scan records both points as MISS / NOT_RUN. No result contains an unbounded proof, so the extension shows cp_11 as undecided and never as UNREACHABLE.](docs/diagrams/fsm-example.svg)

| Point | Simulation | Formal, depth 3 | UNR scan |
| --- | --- | --- | --- |
| `tb.dut.cp_10` | 0 successes, 4 attempts | `COVERED`, sample 2 | `MISS / NOT_RUN` |
| `tb.dut.cp_11` | 0 successes, 4 attempts | `NOT_REACHED` | `MISS / NOT_RUN` |

The [acceptance tests](docs/acceptance.md) describe the display when the three are laid side by side, and what happens when they cannot be confirmed to come from the same design.

For a second comparison, open [drive](docs/example/runs/example/drive-result.json) alongside `idle` and `scan`. Select `tb.dut.cp_10` in both simulations and `state_10` in the scan. The simulations share a design, but only `idle` supplied the files for this scan. The comparison shows two confirmed pairs and flags the mismatch between `drive` and `scan`.

### FSM waveforms and schematic

**Surfer.** A fresh run of the [example RTL and testbench](https://github.com/kurochan001/kirimasim-unr/tree/ac8f5778eed5cabc7def1dc2d8830afb3d315c60/docs/example) with `+drive` and VCD output shows how the FSM reaches the state that satisfies `cp_10`. With `en` high, `{hi, lo}` changes to `10` at 15 ns and returns to `00` at 25 ns. At the red cursor (20 ns), Surfer shows `hi=1` and `lo=0`.

![Surfer shows tb.clk, tb.en, tb.dut.hi and tb.dut.lo from 0 to 40 ns. At 20 ns the values are 0, 1, 1 and 0.](docs/images/fsm-waveform.png)

**External schematic.** In VS Code, compare the assignments on lines 7–8 of `fsm.sv` with the two blue flip-flops in the SVG preview. We generated the diagram with Yosys and [netlistsvg](https://github.com/nturley/netlistsvg), omitting the two `cover property` statements and exposing `hi` and `lo` as outputs for this diagram only. The extension’s own schematic view is planned for V3.

![VS Code shows fsm.sv on the left and fsm.svg on the right. The upper flip-flop stores hi and the lower one stores lo. Both share clk and use en to select the next state.](docs/images/fsm-schematic.png)

## Checking the fixed data

The check runs on the Python 3.12+ standard library alone, without VS Code, kirimasim or a checker. Run it directly under the repository:

```bash
python3 tests/test_examples.py
```

The tests check the UNR record hashes, the consistency of the simulation and scan, and the formal witness. They compare the English and Japanese [IPC examples](docs/interfaces.md#v0-exchange-example) and verify that both versions of each [diagram](docs/diagrams/README.md) have matching `viewBox` values and alternative text equal to the corresponding description.

The UNR fixtures carry hashes of their raw bytes, so keep their line endings LF and do not reformat them.

## Building and testing

The extension targets desktop VS Code 1.90 or later. The reader requires Python 3.12 or later. Building requires npm and a supported Node.js release (22.24.0+ on 22.x, 24.24.0+ on 24.x, or 26.15.0+). Run the following commands at the root of the repository.

```bash
npm ci                 # install elkjs and the development packages
./check.sh             # the reader service, the fixed data, then the extension
npm run test:vscode    # the tests that need VS Code, trusted and in Restricted Mode
```

| Command | What it does | Needs |
| --- | --- | --- |
| `npm ci` | Installs elkjs and the development packages listed under [License](#license) | Node.js and npm |
| `./check.sh` | Runs the Python tests of the fixed data, the readers and the protocol, then `npm test`. Without `node_modules` it checks only the Python side and says so. `PYTHON` chooses the interpreter | Python 3.12 or later |
| `npm test` | Compiles the TypeScript code, tests the client and the comparison, and checks that every message has a Japanese translation | `npm ci` |
| `npm run test:vscode` | Starts the installed VS Code with a new profile, opens two temporary copies of `docs/example` as two workspace folders, and runs [the suite](test/vscode/suite.ts) trusted and in Restricted Mode. It does not download VS Code | VS Code. Set `VSCODE_BINARY` if it is not in its usual place |
| `npm run package` | Compiles the extension and writes `kirimasim-vscode-<version>.vsix` with [package.py](scripts/package.py). `check.sh` builds the same package in memory and checks it. To run the suite against a package, set `KIRIMASIM_TEST_VSIX` to its absolute path | `npm ci`, Python 3.12 or later |
| [`./scripts/check-macos.sh`](scripts/check-macos.sh) | Checks the latest commit (`HEAD`) before a push. Give a revision as the argument to check another commit | macOS, Node.js 24, npm, Python 3.12 and 3.14 |
| [CI](.github/workflows/ci.yml) | Pushes and pull requests from forks run on Ubuntu 24.04. **Run workflow** runs on macOS 26 before a release. Both use Node.js 24 and run `./check.sh` with Python 3.12 and 3.14 | — |

The VSIX links to the guides and images on `main` while the [changelog](CHANGELOG.md) has unreleased changes. Release packages link to the matching version tag.

**Before pushing from a Mac**　In a trusted clone with the default Git hooks directory and no existing `pre-push` hook, run `cp -n scripts/pre-push .git/hooks/pre-push` once from the main worktree. The [hook](scripts/pre-push) checks each distinct commit at the tip of a branch or tag being pushed. It skips deletions and linked worktrees. Each check runs `npm ci` and both passes of `./check.sh` in a temporary copy of the commit. Local edits and installed packages stay in place. A failed check stops the push. Run the VS Code suite separately.

The script uses Node.js 24 from `work/node24/bin` if present, otherwise from `PATH`. It looks for `python3.12` and `python3.14` on `PATH`, then asks `uv` for installed interpreters offline. For the separate release check, select the release branch in **Actions → CI → Run workflow** or run `gh workflow run ci.yml --ref main` for `main`.

To try the extension, open the repository in VS Code and start **Run Extension** (F5). The development window opens `docs/example`, where **Kirimasim: Open Results…** reads `report.json`, `runs/example/idle-result.json` or the folder `scan`. The reader service can also be used alone, one JSON request per line on its standard input:

```bash
printf '%s\n' '{"v":1,"id":"q1","method":"results.open","params":{"path":"report.json"}}' \
  | python3 -I -B service/main.py --root docs/example
```

For [the integration checks](docs/acceptance.md#integration-results), the desktop suite used a real kirimasim 0.7.1 executable for preset 4 and a local UVM template. The [T21 multi-root check](docs/acceptance.md#t21-on-the-workspace-host) runs separately on WSL2 or Remote SSH. See the [development handoff](HANDOFF.md) for the open checks.

**Reporting a problem**　Reproduce it with [the bundled example](docs/example) or synthetic data. Include the steps, expected and actual results, OS and tool versions. Check screenshots and logs for paths, arguments and design names before sharing. Keep private RTL, credentials, waveforms and original project reports out of public issues and pull requests.

The diagram shows which process runs each source file. The table lists the directories of the repository.

![The extension host runs the TypeScript files of src/. extension.ts registers the commands. views.ts, details.ts, format.ts and design.ts make the tree items and the read-only details; compare.ts and names.ts the comparison; runs.ts, records.ts and reports.ts keep the opened runs. jobs.ts and execution.ts start and stop confirmed runs, projects.ts creates UVM projects and waveform.ts opens waveforms. services.ts, client.ts, framing.ts, generation.ts and protocol.ts hold the connections. Each connection is a separate process of service/main.py on the Python standard library, reached with JSON lines over standard input and output, without a listening port. There are four kinds. The reader, one per workspace folder, checks and reads saved files with formal.py, simulation.py, measurements.py, design.py, unr.py, replay.py, regression.py and records.py. The runner, one per run, starts kirimasim, a formal checker or kirimasim-unr with execution.py and scan.py. The UVM helper, uvm.py and uvm_contract.py, runs dv.py of the template. The viewer helper, viewer.py and wcp.py, opens one Surfer window. All four share server.py, strictjson.py, check.py and paths.py, and stay inside the workspace folder.](docs/diagrams/code-map.svg)

| Path | Contents |
| --- | --- |
| [`service/`](service) | Python readers, path and response checks, execution and UVM project services, the local Surfer viewer helper, and IPC-01 |
| [`src/`](src) | VS Code commands, views, service client, run controls and [UVM project actions](src/projects.ts) |
| [`tests/`](tests) | Python tests of the fixed data, the readers and the protocol |
| [`test/`](test) | TypeScript tests of the client, the comparison, the displayed text and the manifest, and the suite that runs inside VS Code |
| [`l10n/`](l10n), `package.nls*.json` | Japanese translations of the messages and of the contributions |
| [`scripts/`](scripts) | The translation check that `npm test` runs, the [packaging](scripts/package.py), the opt-in checks with real tools (`check-v1.py`, `check-formal.py`, `check-unr.py`, `check-waveforms.py`, `check-spice.py` and [`check-uvm.py`](scripts/check-uvm.py)) and the reader benchmark |
| [`check.sh`](check.sh), [`.github/workflows/`](.github/workflows) | The check to run before a push, and CI |
| [`docs/`](docs) | The documents, the [diagrams](docs/diagrams/README.md), the screenshots in [`docs/images/`](docs/images) and the [bundled example](docs/example) |
| [`media/`](media) | The pages of [RTL](media/schematic) and [SPICE](media/spice) schematics and of [SPICE waveforms](media/waves) and the activity bar icon, which is provisional |
| [`syntaxes/`](syntaxes) | The highlighting of SPICE netlists |

## Using V0

V0 only reads files. Open a result with **Kirimasim: Open Results…**, and the other commands act on the runs it adds. In Restricted Mode, the commands that read results start nothing and say why.

The tables cover the commands and settings for reading results. The [reference](docs/reference.md#commands) adds where each command appears, the [remaining settings](docs/reference.md#settings) and the [messages](docs/reference.md#messages).

| Command | What it does |
| --- | --- |
| Open Results… | Reads a formal `report.json`, a simulation result of `kirimasim --result`, a coverage file, or the run directory of `kirimasim-unr scan` or its `manifest.json`, and adds it to Runs |
| Open Formal Report with Plan… | Choose [report.json](docs/example/report.json) and then [formal-plan.json](docs/example/formal-plan.json) in the same workspace folder. Runs and details show missing and extra targets and assumptions beside the original verdict |
| Compare Results… | Lays out the same point of two or more runs in one workspace folder, with the grounds of the mapping (UI-09) |
| Clear Comparison | Clears the comparison. The runs stay |
| Close Results | Releases the chosen runs in the service. It deletes no file, and clears the comparison only if it involves them |
| Reopen Results | Reads a changed, disconnected or quarantined run again under a new `runId` |
| Show Details | Opens the details of an item as read-only text, with the `trace` as a table of samples |
| Go to Source | Opens a checked RTL preview for a design definition, first error or [coverage row](#opening-rtl-from-coverage). Otherwise explains what is missing |
| Filter… | Filter Formal by status. In Coverage / UNR choose a kind, then whether the points were reached, and enter the exact instance path (e.g. `tb.dut`). Leave it blank for all instances. The view shows the displayed, matching and total counts |
| Open as Text | Opens the original file, or reveals the run directory |
| Show Log | Shows the Kirimasim log. It records codes and events, not parameters or raw error text |

Show Details, Go to Source, Reopen Results, Open as Text and the filter of Coverage / UNR act on an item in a view. They appear in its menus, not in the Command Palette.

| Setting | Default | Meaning |
| --- | --- | --- |
| `kirimasim.pythonPath` | empty | Python 3.12 or later that runs the reader service. Empty means `python3` on the `PATH`. Ignored in Restricted Mode |
| `kirimasim.requestTimeoutSeconds` | 30 | How long to wait for each answer, from 1 to 600 seconds. An expired request is released as `TIMEOUT`. A change applies from the next request |
| `kirimasim.pageSize` | 100 | Items read per page, from 1 to 500 |
| `kirimasim.maxFileMegabytes` | 64 | The largest result file read, from 1 to 4096 MiB. A larger file gets `LIMIT_EXCEEDED` |

In a workspace with several folders, you can set `kirimasim.maxFileMegabytes`, `kirimasim.requestTimeoutSeconds` and `kirimasim.runTimeoutSeconds` separately for each folder.

Changing `kirimasim.maxFileMegabytes` disconnects readers using the previous limit and clears comparisons involving their results. Choose **Reopen Results** in **Runs** to read a file with the new limit. A running tool keeps its original limit. If `design.json` was already truncated, run **Inspect Design…** again to produce a complete file.

Comparing the simulation result, the UNR scan and the formal report of the bundled example gives the view below. The simulation and the scan share a row, because the UNR manifest records the SHA-256 of both input files. The formal report carries no hash of the design, so each of its pairs stays apart as provenance unverified, with the missing grounds listed and no counts merged.

![The Comparison view and the details of the scan point state_10. Under "Same row: the grounds are complete", tb.dut.cp_10 joins the simulation result, 4 attempts and 0 successes, with the scan point state_10, MISS with reachability NOT_RUN. Its grounds are the same kind, full name and position at line 12, column 3, and the SHA-256 of the result and coverage files matching the UNR manifest. Under "Provenance unverified: counts are not merged", the simulation and the scan are each paired with cp_10 of report.json, COVERED at sample 2. The missing grounds of each pair are a hash of the DUT in the formal report, a record of which instance the formal top fsm is, the initial values and assumptions of both sides, and how formal samples relate to simulation time. No pair is a mismatch. The editor shows the details of state_10 with its counters, positions, origin and provenance hashes.](docs/images/v0-comparison.png)

What moves an opened run between open, changed, disconnected and quarantined is shown in [section 5 of the specification](docs/spec.md#5-running-and-storing).

## Running kirimasim (V1)

Use **kirimasim 0.7.4 or later** on the extension host to try every simulation preset and [schematics](#drawing-a-schematic-v3). Open a trusted workspace. Set `kirimasim.executablePath` in that host’s user settings to the absolute path of a trusted executable. Leave it empty to search absolute directories on `PATH`. We also checked [earlier presets with 0.6.2 and 0.7.0](docs/history.md#compatibility-checks-and-repeated-paging-on-2026-12-22). Opening saved files requires no CLI.

### Run the sample simulation

If you are [running from source](#building-and-testing), run `npm ci` in the repository root and launch **Run Extension** with F5. Use the new Extension Development Host window for the steps below. It opens `docs/example` by default.

1. Copy [timing.sv](test/fixtures/timing.sv) into a new folder. Use **File → Add Folder to Workspace…** to add that folder to the trusted workspace.
2. In the Kirimasim sidebar, click **▶ Run Simulation…** in the **Runs** title bar. Alternatively, open the Command Palette with `Cmd+Shift+P` on macOS or `Ctrl+Shift+P` on Windows or Linux. Type `Kirimasim` and choose **Kirimasim: Run Simulation…**.
3. Select the copy of `timing.sv` and click **Select Sources**.
4. Enter `top` for **Top module name** and press Enter.
5. Under **Select measurements**, choose **Four-state simulation and coverage**.
6. Check the host, working directory, executable, top, sources, arguments, time limit and new output directory. Click **Run** to start the simulation. Dismiss the dialog to cancel.
7. When the simulation finishes, expand `result.json` in **Runs**. To inspect the logs, choose **View Run Record** in the completion notification.

Expect `finish` at 12 ns, exit code 0 and **Timing violations 2**. At 4 ns and 10 ns, `data` changes just 1 ns before a rising clock edge. The highlighted `$setup` check requires 3 ns.

![Runs expands result.json of a simulation that finished at 12 ns with exit code 0. Its fields include the tool kirimasim 0.7.1, the arguments, zero assertion failures and two timing violations, with a TIMING_VIOLATIONS warning at the end. The editor highlights the setup check on line 5 of timing.sv.](docs/images/v1-simulation.png)

### Reading the timing violations

![In timing.sv, data changes at 4 and 10 ns. The rising clock edges at 5 and 11 ns each follow just 1 ns later. Both changes fall within the required 3 ns of stable data, so both violate the setup check. The simulation finishes at 12 ns.](docs/diagrams/timing-setup.svg)

The shaded intervals start at 2 ns and 8 ns. The red dots mark the changes to `data` inside those intervals. To inspect both edges in [Surfer](#opening-a-waveform-in-surfer-v2), choose a waveform preset in step 5. In this example each tick is 1 ps, so the two rising edges are at ticks **5000** and **11000**.

### Run options and cancellation

- **Sources.** Select one or more regular `.sv` or `.v` files in one workspace folder, without symlinks. For multiple files, choose their order before entering the top module name as a simple identifier. The path may not contain `*` or `?`, and no file or folder in it may start with `...`. kirimasim takes such a path as a pattern and would also read files that you did not choose.
- **Measurements.** Choose a preset from the table below. If you need both a UNR scan and a waveform, run the simulation twice and keep the outputs separate.
- **Static hierarchy.** Choose **Kirimasim: Inspect Design…** in the Command Palette. Try [design.sv](test/fixtures/design.sv) with top `demo`. The extension skips the measurement step.
- **Unsaved edits.** The confirmation dialog can offer **Save and Review Again** or **Run from Disk**. Changed files or a changed executable invalidate the preview.

| Step 5 preset | Extra measurements | What to open next |
| --- | --- | --- |
| 1 · Four-state simulation and coverage | No waveform | `result.json` and `coverage.json` for a matching [UNR U0 scan](#scanning-a-unr-plan-v1) |
| 2 · VCD | Line and branch coverage, `waves.vcd`. kirimasim 0.7.2 or later, [or change a setting](#opening-a-waveform-in-surfer-v2) | [Surfer](#opening-a-waveform-in-surfer-v2) or [coverage](#viewing-coverage-v1) |
| 3 · FST | Line and branch coverage, `waves.fst`. The same versions as for VCD | [Surfer](#opening-a-waveform-in-surfer-v2) or [coverage](#viewing-coverage-v1) |
| 4 · Line, branch, expression and FSM coverage | kirimasim 0.7.1 or later, no waveform | [Inspect short circuits and state transitions](#expression-and-fsm-coverage). Use preset 1 separately for U0 |
| 5 · Line, branch, toggle, expression and FSM coverage | As preset 4, with two counts for each bit of a signal | [Find bits that never changed](#toggle-coverage). A large design can exceed [the file limit](docs/reference.md#settings) |

Stop from the progress notification or **Kirimasim: Cancel Run…**. Filter by top, workspace folder or part of the output path. If two runs share a top, check the full output path before choosing one. `kirimasim.runTimeoutSeconds` defaults to 600 seconds (1–86400). At the time limit, the runner starts stopping the process group. The progress notification shows **Time limit reached** while it waits for the group to end. A lost connection can leave the end unconfirmed. The extension never retries a run automatically.

A choice about unsaved edits applies only to the documents you reviewed. If an editor is replaced during confirmation, review the new preview. The extension checks whether different spellings, such as `straße.sv` and `strasse.sv`, refer to the same file on the workspace host. If both documents have unsaved edits to that file, you can **Run from Disk** or dismiss the dialog and reconcile the edits yourself. Neither document is saved by the extension.

If you edited an input through a different hard link, the preview shows both names. This includes links in a project subdirectory that you also opened as a workspace folder. Saving the other name can leave the selected file unchanged, so the extension offers **Run from Disk** or dismissal. To use your edits, review and save them in the editor, check the selected file and start a new preview. Editing a hard link to a source or attempt log also expires its preview. After reverting the edits, choose **Go to Source** or **Preview Attempt Log** again.

When you save through a hard link in VS Code, **Runs** marks the affected run as changed if both names still refer to the same input. Use **Reopen Results** to read it again. If saving replaced only the other name, the original input remains unchanged.

Each execution creates `runs/<id>/` in the workspace folder. Keep its request, completion record, logs, results and waveforms private. Inspect writes standard output to `design.json`. Simulation writes `stdout.log` and can produce `result.json`, `coverage.json` and either `waves.vcd` or `waves.fst`. Both capture `stderr.log`. Each log retains up to 8 MiB. Selected inputs and inspect JSON use the file limit. The CLI runs with the host user's permissions. Only run designs and tools you trust.

If **Failed to start** reports that an input or executable changed before launch, check the files and start a new preview. The tool did not run. **View Run Record** shows the failed start without logs or a process exit code. A new confirmation uses a separate run directory.

If **Failed to start** reports that the output location changed or is in use, leave the existing files in place. Start a new run and check the new directory in the preview. The runner creates tool logs only after launch. If log capture cannot start, **Runs** warns you and leaves files with those names unopened. If writing stops partway through a log, you can still read the bytes that match the recorded hash. If the extension cannot save `completion.json`, it skips automatic opening and omits **View Run Record** from the notification.

A finished run can open its result even on a nonzero exit. Before a result enters **Runs**, the reader checks the original path, file type and SHA-256 from completion. The simulator's arguments must also match the preview in order. If the inputs disagree, check the run record and logs. Closing a result never stops another job.

If **Runs** warns that inputs changed or could not be checked at completion, you can still read the result and exit code. Even a replacement with identical contents can disable source navigation. Once the files are stable, start a new inspection or simulation to get verified locations. Reopening the old record preserves its original warning.

Even with exit code 0 and `finish`, check the simulation row in **Runs** or **Coverage / UNR** for errors, warnings, assertion failures and timing violations. Expand **Runs** for the separate report and diagnostic counts. Assertion failures are already included in `$error`. An unknown failure count stays unknown.

When the simulator reports a first error, expand the result in **Runs**. Select **First error** with the file icon to open a read-only preview of the checked input. The original byte column stays visible in Runs. If only the line is certain, the cursor goes to its start. A verified `error` or `fatal` with a message and column also appears in **Problems** for the preview.

### Error places

**Find a later error.** Expand a simulation in **Runs** or a failed attempt in **Regression**. Each location shows its count, first time, file, line, scope and first message, in order of first report. Select a row for the full message. **Go to Source** opens the checked input for a simulation or the current file marked *provenance unverified* for an attempt. **Open Waveform in Surfer…** suggests the first time at that location, even when the waveform comes from a diagnostic rerun. Check the attempt number before accepting.

The extension shows the first error for results from kirimasim v0.7.5. The full list needs a later simulator result with [`error_places`](https://github.com/kurochan001/kirimasim/commit/41245c269). The simulator lists up to 100 locations and counts further **reports**, including repeats. Older results still show the first error. A UVM runner message stays separate. If the attempt contains several results, expand the desired `result.json`.

Keep `result.json`, `request.json` and `completion.json` together in the original run directory. Changes or unsaved edits invalidate the preview and its diagnostic. Older results and locations outside the selected inputs keep their reported coordinates.

If any source selected for the run, or a file that it includes, contains `` `line ``, **First error** and **Go to Source** open nothing, because the reported file name can be wrong. A message names the file with the directive. [Some include files are not searched](#opening-rtl-from-coverage), so check them if the opened line looks unrelated. The first time you open a source from a result, every selected source must still match its recorded SHA-256.

If **First error** or **Go to Source** reports that the source exceeds `kirimasim.maxFileMegabytes`, check the size and the selected file. Restore the original input if it changed. Once it fits the limit, navigate again. If **Runs** marks the result as changed, choose **Reopen Results** first. The saved coordinates remain available while the preview and its diagnostic are hidden.

## Reviewing a run (V1)

Choose **View Run Record** in the notification, or use **Open Results…** on `runs/<id>/`, its `request.json` or its `completion.json`. Expand the entry in **Runs**. To distinguish results with the same filename, the tree also shows the first 12 characters of the run directory name. The tooltip gives the full path relative to the workspace folder. Check the sources, process state, stop reason and recorded exit code. A result link opens the saved design, simulation, formal report or UNR scan after checking its path and SHA-256. Opening a record never starts or stops a tool.

If `runs/` is also a workspace folder, keep the original project folder open. Results opened at completion and their saved execution records stay with the project that launched the tool. For example, with `a/` and `a/runs/` open, choose `a/runs/<id>/` to review a run from `a/`. Opening an individual report directly uses the nearest workspace folder. With Remote SSH, set the executable path on the remote host and check the host and working directory in the preview.

For a [U0 scan](#scanning-a-unr-plan-v1), **Runs** lists the recorded plan, simulation result, coverage file and formal source. Select **Open manifest.json** to check the manifest against the recorded inputs. This works even if the original inputs have moved. If the inputs disagree, the link disappears and the saved logs remain available.

The result opened at completion shows the observed process exit code. Opening it from a saved record shows the recorded code instead. **Exit code mismatch** means that this code differs from the simulation result, the scan manifest or the code expected for a formal verdict. Check the logs and diagnostics. The original verdict remains visible.

Use **Reopen Results** on a result to check the same output again, even after reconnecting. For an automatically opened result, the extension checks the original path and SHA-256 before showing the observed exit code again. For a result opened from a run record, it also checks the original `request.json` and `completion.json`. If a file check fails, **Runs** keeps the earlier summary and explains the failure. An inconsistent execution record disables its output links and hides its pinned logs until you restore the records and reopen them. To inspect a different version, open it separately with **Open Results…**.

A file notification alone does not mark a result as changed. The reader first compares the files with the versions it read at opening. Files with the same content leave the result open. If the content differs or cannot be compared, **Runs** marks the result as changed. Restoring the file does not clear that mark. Once the file is stable, choose **Reopen Results**.

**Cancelled before launch** means the tool never started. A cancelled preview creates no directory. If the runner already reserved the directory, it keeps the request and completion records. There is no process exit code, result or tool log. For a running tool, both manual and automatic stops remain provisional until the runner confirms that the process group has ended. **Stop reason** shows **Time limit reached** if the timer triggered the stop, even if you also clicked Cancel.

**End unconfirmed** can mean that the runner could not confirm that the whole process group ended or that the reader has no completion record. If a live status contradicts an earlier update or reports completion without an exit code, the extension also shows **End unconfirmed** and skips automatic opening. Use **View Run Record** to check the saved outcome. Even with exit code 0, a child might still have been running. **Last recorded** shows when the runner stopped monitoring. The log preview warns that output may be incomplete, even when every saved byte matches its hash. If the completion record arrives later, choose **Reopen Results**. Keep the original directory name and both records together.

Remote SSH can reconnect while the remote runner continues to work. After reconnecting, choose **Reopen Results** on the record. This checks the saved state and logs without sending another start or stop request.

Select a log to read it in a read-only editor. Each selection checks the file again, even if a tab is pinned. After a timeout, select the log again. If the reader reports a change, choose **Reopen Results** on the record. **Runs** explains which log is unavailable or differs from its recorded SHA-256. Other verified output remains available after reopening.

In the [U0 scan example](#scanning-a-unr-plan-v1), select **Open stdout.log**. The scanner reports one HIT and one MISS in Japanese. **Coverage / UNR** identifies the two points.

![Runs expands the execution record of a finished scan with exit code 0. It offers manifest.json, stdout.log (234 bytes) and stderr.log (0 bytes), then lists the input, run and execution IDs, operation, top, process state, start and end times and the recorded exit code. The editor shows the read-only stdout.log, where the scanner reports in Japanese one HIT and one MISS among two points. Coverage / UNR lists enabled (tb.dut.cp_enabled) as MISS and disabled (tb.dut.cp_disabled) as HIT, both with reachability NOT_RUN.](docs/images/v1-run-log.png)

If a log is a hard link to a record or a result file in the same run, **Runs** names both files and hides the log. When `stdout.log` and `stderr.log` point to one file, you can open each stream whose own recorded hash matches. Restore the original files separately and choose **Reopen Results**.

The log header flags truncated output and missing log hashes. The viewer masks common credential assignments, including longer field names such as `AWS_SECRET_ACCESS_KEY`, and passwords in URLs. Other sensitive text may remain, and the files on disk retain the original bytes. Keep both the files and displayed text private.

## Opening a waveform in Surfer (V2)

Use a trusted local workspace on macOS or Linux. Install Surfer separately. In **User Settings**, set `kirimasim.surferPath` to the absolute path of a trusted executable, or leave it empty to search absolute directories on `PATH`. Simulation, formal verification and saved results work without Surfer.

1. Follow [the sample simulation](#run-the-sample-simulation) with `timing.sv`, top `top`. In step 5 choose the **second** preset for VCD or the **third** for FST. Both include line and branch coverage.
2. In **Runs**, point to the simulation result `result.json` and choose **Open Waveform in Surfer…**. The file is `waves.vcd` or `waves.fst` under `runs/<id>/`. For older results, select the original working directory or a waveform if asked.
3. Check the folder, file, size, executable and hashes. Choose **Open in Surfer** to open just the file. Dismiss the dialog to cancel.
4. To display signals immediately, choose **Select Signals…** in step 3. Enter `top.clk, top.data`, then `5000` for the cursor or leave it empty. Review and confirm. In this example one tick is 1 ps, so 5000 ticks puts the cursor on the first rising edge at 5 ns. Check the timescale of your own file before entering a tick count.

![Surfer shows top.data rising at 4000 ps and the red cursor on the first rising edge of top.clk at 5000 ps.](docs/images/v2-surfer.png)

*In [timing.sv](test/fixtures/timing.sv), `top.data` rises just 1 ns before `top.clk`. The required setup time is 3 ns, so this is the first timing violation.*

You can also use the action on a verified InFormal VCD in **Formal**, right-click a local VCD, FST or GHW in Explorer, or run **Kirimasim: Open Waveform in Surfer…** from the Command Palette. Native traces remain in the details table. A formal sample number alone gives no waveform time. A [confirmed UNR replay](#reviewing-a-saved-unr-analysis-v2) does, and its waveform opens from **Coverage / UNR**. An attempt in **Regression** offers [its waveforms, those of its diagnostic rerun and the traces of its formal checks](#viewing-a-saved-regression-v1).

**File checks.** Save any edits first. The file must be a nonempty regular file in the same workspace folder, without links, within `kirimasim.maxFileMegabytes` (64 MiB by default). A private temporary copy keeps the approved bytes stable until Surfer exits.

**Waveform at completion.** Keep `request.json` and `completion.json` with the result. New runs record the SHA-256 of the waveform the extension read when the simulator exited. **Runs** shows the first 12 digits and checks the full hash before offering to launch Surfer. If the file changed, restore the original or simulate again. The result and coverage remain readable.

**Waveform recorded by the simulator.** kirimasim 0.7.2 and later can hash the waveform that they write. Presets 2 and 3 ask for it with `--wave-digest=sha256`. **Runs** shows that hash and uses it for the same check, and it takes precedence over the hash read at completion. It also works for a run of your own with `--result`, without a run record. kirimasim 0.7.1 rejects the option. For that version, turn off `kirimasim.waveformDigest` in the user settings. See [Waveform hashes](docs/interfaces.md#waveform-hashes).

Results without either hash and files opened directly from Explorer show the current file hash with an unverified association. Use a fresh directory per run. The [reference](docs/reference.md#checks-around-a-run) explains each line that the dialog can show.

**Signal control.** Tested with Surfer 0.7.0 on macOS and Ubuntu 24.04. Use full paths without spaces or embedded commas. The Waveform Control Protocol (WCP) exchange uses a loopback connection between the new window and this extension only. It takes place when you select signals, and when the waveform of a failed attempt opens at its first error. It never attaches to a window that someone else opened. If your Surfer settings start a shared WCP port with `autostart`, the windows opened here leave that port free for other tools. Your settings file is not changed. If the selection fails, check the displayed signals and cursor in Surfer. You can reopen the file without selecting signals. Remote SSH and WSL workspaces do not transfer waveforms to the desktop.

### Using the same window again

A window that took a selection stays linked. To look at another point, open the same waveform again and choose **Select Signals…**. In the last dialog, **Use the Open Window** adds the signals that are not there yet and moves the cursor. Your own items and their order stay. **Open in New Window** leaves the first window as it is.

![The last confirmation lists the waveform, its hash, four signals and cursor tick 24. The buttons are Open in New Window, Cancel and Use the Open Window.](docs/images/v2-linked-window.png)

| What you do | What happens to the link |
|---|---|
| Open the file without selecting signals | The window is never linked |
| Reload the file in Surfer | The link stays. The next selection adds its signals again |
| Mistype a signal | The extension names it. The cursor and the link stay, so you can correct it in the same window |
| Cover the window completely or minimize it | The link stays, but Surfer answers only while its window is visible. After a moment a notification asks you to bring the window to the front. Then the selection takes effect. **Cancel** or a minute without an answer ends the link |
| Close the window or load another file in it | The link ends and the window is no longer offered. If this happens while the last dialog is open, a warning appears and nothing opens by itself |
| Simulate again | The new waveform is another file and gets its own window |
| Remove the workspace folder or close VS Code | The link ends. The window stays open |

Each workspace folder has its own links. A window opened from one folder is never offered in another.

## Running formal verification (V1)

Choose **Kirimasim: Run Formal Verification…** in a trusted workspace. Select a single self-contained DUT, enter the top and depth (2–256 samples, numbered from zero) and pick one checker. Repeat for the other method to keep separate outputs and evidence. Each execution needs confirmation. In the host's user settings, specify trusted absolute paths or leave the settings empty to search absolute directories on `PATH`.

| Checker | Setting | Executables | Evidence |
|---|---|---|---|
| Native | `kirimasim.formalNativePath` | `kirimasim-formal-native` | Signal values in the report's `trace` |
| InFormal | `kirimasim.formalPath` | `kirimasim-formal` and its sibling `informal` | A VCD under the checker's `work/` directory |

Try [gate.sv](test/fixtures/unr/gate.sv), top `gate`, depth 3. Both covers are reachable with a free input. These witnesses leave the measured simulation counts unchanged. The checker creates `runs/<id>/native/` or `runs/<id>/informal/`. Keep the entire directory private. It may contain a copy of the DUT.

Select `cp_enabled` in **Formal**. The Native trace shows `enable = 1` at sample 0. The [U0 scan](#scanning-a-unr-plan-v1) of the simulation still shows a MISS for `tb.dut.cp_enabled`.

A trace can contain vectors. Open the saved native report [formal-vectors.json](docs/example/formal-vectors.json) of [budget.sv](test/fixtures/formal/budget.sv) and select `ap_limit`. The headings give the declared ranges. Values wider than eight bits are hexadecimal. At sample 3 `total` is 609 and exceeds the limit of 600:

```text
sample | en | rst_n | step[8:0] | seen | total[9:0]
-------+----+-------+-----------+------+-----------
     0 |  0 |     0 |     'h000 |    0 |      'h000
     1 |  1 |     1 |     'h161 |    1 |      'h000
     2 |  1 |     1 |     'h100 |    1 |      'h161
     3 |  0 |     1 |     'h000 |    1 |      'h261
```

Below the table the details name what the evidence needs besides these values. That can be an input that changes for a moment between samples, such as an asynchronous reset, or a value that the checker had to choose, for example for X bits or for a C function. A VCD of InFormal is not shown as a table.

**Assertions that nothing triggers.** An assertion such as `a |-> b` also passes if `a` never holds. Choose **Native with antecedents** as the checker to find these cases. It adds `--antecedents`, which works only for designs with a single clock. Try [refresh.sv](test/fixtures/formal/refresh.sv), top `refresh`, depth 6:

| Property | Native | Native with antecedents |
|---|---|---|
| `ap_request` | `BOUNDED_SAFE` | `BOUNDED_SAFE`, and the antecedent is `REACHED` at sample 2 |
| `ap_retry` | `BOUNDED_SAFE` | `BOUNDED_SAFE`, and the antecedent is `REACHED` at sample 2 |
| `ap_late` | `BOUNDED_SAFE` | `BOUNDED_SAFE` with a warning sign and **never triggered**. The counter goes from 0 to 2, and the assertion waits for 3 |

A larger depth can still reach the antecedent. At depth 3 `ap_retry` counts as never triggered too, because its last sample would be sample 3. If the search for the antecedent runs out of time, the row says **trigger undecided** instead.

**Designs without a clock.** Since its version `acc26b4` the native checker also takes combinational designs. Put the checks into an `always_comb`. One sample is then one set of input values, and **Runs** says so in **Samples at**. Try [priority_pick.sv](test/fixtures/formal/priority_pick.sv), top `priority_pick`, depth 2. `as_lowest` fails at sample 0, because request 1 is served before request 0. An older checker stops with `missing input clk`.

**Conditions of a verdict.** A verdict of the native checker can depend on more than the assumptions, or leave something out. The details of the run and of each property then list it. The extension passes no option except `--antecedents`, so its own runs can only have the last four.

| Shown as | Cause |
|---|---|
| **Not checked** | Asserts and covers left out with `--skip` |
| **Can have any value** | Signals without a driver that `--free` allows. If one of them lacks its driver by mistake, the verdict is about another design |
| **Keep one value for the whole run** | Inputs, or signals inside the design, named with `--stable`. For a signal inside the design the verdict also covers values that the design never gives it |
| **Fixed clock periods** | Periods given with `--period` |
| **C functions whose code was not read** | Functions that the design imports. They can return any value |
| **Keep their value on some path of an always_comb** | Signals that such a block does not assign on every path |
| **Checked at the samples only, not between them** | Immediate checks in a block such as `always_comb`. A simulation also runs them while the signals still change |
| **Delays in the RTL** | Delays such as `#1`, which the checker ignores |

Try it with the saved report [formal-conditions.json](docs/example/formal-conditions.json) of [bus_port.sv](test/fixtures/formal/bus_port.sv). `cp_found` is only covered because the checker let the C function `lookup` return 9:

![Formal shows the four properties of bus_port. ap_view is FAILED at sample 0. The assert without a label has the name _assert_1 and its position bus_port.sv:25:3, and is BOUNDED_SAFE within depth 3. cp_turn and cp_found are COVERED at sample 1. The details of cp_found list the C function lookup, the signal view that an always_comb does not always assign, and the ignored delays. Below the trace they say that lookup, called at bus_port.sv:19:47 after sample 0, has to return hexadecimal 9.](docs/images/v1-formal-conditions.png)

![Runs lists the scan manifest and the formal report for top gate. Formal shows both covers as COVERED at sample 0. The trace for cp_enabled shows enable set to 1, while Coverage / UNR shows the scan point enabled as MISS with zero successes in four simulation attempts.](docs/images/v1-formal.png)

A matched `report.json` opens even when the checker exits with a counterexample or an undecided verdict. Check the process exit code, overall verdict and each property separately. With no report, inspect the run's `stderr.log`. A target list can be compared separately with **Open Formal Report with Plan…**.

When you [review a saved run](#reviewing-a-run-v1), **Runs** checks the recorded arguments before offering the report. Before reading any VCDs, it compares the report's backend, top and depth with the request. If the request and report disagree, the result link disappears. You can still read the logs. The [four test cases](docs/acceptance.md#checking-v1-formal-runs) include an undecided result with a usable witness.

## Scanning a UNR plan (V1)

**Kirimasim: Scan UNR Plan (U0)…** accepts a saved `kirimasim-unr.plan/1` in a trusted workspace. Set `kirimasim.unrPath` on the extension host to the absolute path of a trusted `kirimasim-unr`. An empty setting searches absolute directories on `PATH`. The extension follows the [U0 input contract](docs/interfaces.md#3-proposed-cli-invocations) even if a newer scanner supports other options.

For simulations from kirimasim 0.7.1, use kirimasim-unr [`c78d672`](https://github.com/kurochan001/kirimasim-unr/commit/c78d67236ace326afd115703ecf23e79f2bbff1e) or later. If the scan ends with exit code 2 and `stderr.log` names `sources`, update the scanner.

To try it, copy [the sample files](test/fixtures/unr) to `test/fixtures/unr/` under a disposable workspace root and open that root in VS Code.

1. Run a simulation with `gate.sv` then `tb.sv`, top `tb`, and the first measurement preset. Use a separate run for waveforms or code coverage.
2. In the copy of `plan.json`, replace `example` in both output paths with the simulation's new directory name under `runs/`. Save the plan and select it in **Scan UNR Plan (U0)…**.
3. Check the executable, source order, plan, simulation result and coverage file. Unsaved results and coverage can only be used as stored on disk. The confirmation covers the inputs named by the saved plan.
4. The scanner creates `runs/<id>/scan/`. The example gives a HIT for `cp_disabled` and a MISS for `cp_enabled`. Both have verdict `NOT_RUN`. A scan classifies observations and makes no reachability decision.

![The U0 confirmation dialog over plan.json lists the workspace folder, the host, the scanner executable, top tb, gate.sv before tb.sv, the arguments, the new output directory, a time limit of 600 s, the plan and both simulation files. It confirms that the coverage file matches the SHA-256 in the simulation result and that the selected RTL matches the simulation request and completion checks.](docs/images/v1-unr-preview.png)

If `runs/` is also open as a workspace folder, keep the plan and all sources in the original project. Use `result.json` and `coverage.json` from the same `runs/<id>/` directory. The preview lists unsaved edits to either file even when its editor belongs to the nested folder.

Keep the simulation’s `request.json` and `completion.json` beside its result. The preview checks the selected RTL against that run. If you edited the DUT or testbench since simulation, run the simulation again and update both paths in the plan. If just one record is missing, restore it before scanning.

With standalone results or older records that lack the final source check, the preview flags the RTL at simulation completion as unverified. The scan manifest identifies the files read at scan time. A changed input invalidates confirmation. If the manifest describes different inputs, the extension warns and skips automatic opening.

## Reviewing a saved UNR analysis (V2)

`kirimasim-unr analyze` asks the formal checkers about each missed point and replays every witness on the original DUT. The extension reads its saved output and never starts it. To try it, choose **Runs → Open Results** and select the [`docs/example/analyze`](docs/example/analyze) directory.

1. In **Coverage / UNR**, `state_10` shows `REACHABLE · sample 2 at 25 ns in the replay`. `state_11` stays `INCONCLUSIVE`, since neither checker found a witness within the depth.
2. Select `state_10`. The details list the answer of each checker and one table per replay, with the sample, its time and tick, and the recorded values.
3. On macOS or Linux, right-click `state_10`, choose **Open Waveform in Surfer…** and pick a checker. **Select Signals…** suggests the clock, the signals of the witness and tick 24.

![Coverage / UNR shows the analysis with state_10 as REACHABLE at sample 2, 25 ns in the replay, and state_11 as INCONCLUSIVE. The details of state_10 give the answers of both checkers and a table for each replay. In both, samples 0, 1 and 2 are the rising edges at 5, 15 and 25 ns, and hi and lo are 0 0, 0 1 and 1 0.](docs/images/v2-replay.png)

**Lines, branches and toggles.** A plan can also name points of code coverage. Open [`docs/example/analyze-code`](docs/example/analyze-code) for four of them. Such a point has no label. Its row shows the kind, the instance, the position, the number at that position, the arm and a single count.

| Point | Place in `fsm_seen.sv` | Count | Reachability |
|---|---|---|---|
| `seen10_branch` | Line 12, the `true` arm of `if (hi && !lo)` | 0 | `REACHABLE`, sample 2 at 25 ns |
| `seen10_line` | Line 12, the statement after that `if` | 0 | `REACHABLE`, sample 2 at 25 ns |
| `seen11_branch` | Line 13, the `true` arm of `if (hi && lo)` | 0 | `INCONCLUSIVE` within depth 3 |
| `idle_branch` | Line 8, the `false` arm of `if (en)` | 4 | Not asked, since the simulation reached it |

The details of a searched point name the cover that kirimasim-unr put into a copy of the DUT, here `hi && !lo`. The replay runs the original DUT and counts the branch itself. To see such a point beside its count, also open [`idle-code-result.json`](docs/example/runs/example/idle-code-result.json) and choose **Compare Results…**. The list offers the lines, branches and signals of the instances and kinds that the plan names.

**Read the values just before the edge.** Each row holds what the clock edge sampled. A waveform changes at the edge itself. In the `informal` replay `en` is 1 at sample 2, so at 25 ns Surfer already shows `hi=0`. One tick earlier it still shows `hi=1` and `lo=0`, the state that satisfies `cp_10`.

**Where the time applies.** The 25 ns belongs to this replay. The simulation that missed `cp_10` never reached it, and a formal report opened separately still shows only sample 2.

**When a replay cannot be confirmed.** The reader checks the [hashes, values and clock edges](docs/interfaces.md#5-mapping-sources-signals-and-time) of each replay. If a check fails, that replay gives no time and the point shows **replay unverified**, with the reason in its details. The verdict and sample number stay. An analysis that contains `UNREACHABLE` points or review candidates does not open yet. Displaying proofs is planned for V4.

## Viewing a saved design (V1)

Use **Kirimasim: Open Results…** on [design.json](docs/example/design.json). In **Design**, expand `demo` and select `\child.0`. Its details show the declared ranges of the ports, the interface binding and the parameters. For example, `single` is a one-bit vector, `scalar` is a scalar and `MASK` retains all four bits of `10xz`. Select `h` to see the empty port at index 1.

![Design shows all three children of demo. The selected leaf instance has six ports and two parameters. Its details show the interface connection to demo.link, N set to 16 and MASK set to 10xz.](docs/images/v1-design.png)

**Design** shows the total number of instances and how many roots are loaded. Each parent shows its own count of loaded direct children. With the default page size, expand `top`, `left` and `right` in an inspection of [hierarchy.sv](test/fixtures/hierarchy.sv). Choose **Load more** under `left`. Its count advances to 101 / 101 while `right` stays at 100 / 101. Collapsing a parent retains the loaded page.

The example comes from `kirimasim inspect --top=demo test/fixtures/design.sv --depth=all --format=json` with kirimasim 0.6.2. Opening saved JSON starts no CLI. The file contains no source fingerprints, so the reported definition location is text only. A static design is excluded from verification comparisons.

**Compare two strings in kirimasim 0.7.1.** Open [byte-demo.json](docs/example/byte-demo.json) or inspect [byte_demo.sv](test/fixtures/byte_demo.sv) with top `byte_demo`. Expand `byte_demo → nested`. Select `group.raw` and then `group.utf8`. Both show `TEXT = "ÿ"`. The first also shows **Original bytes (hex) ff**. The second contains the UTF-8 bytes `c3bf`. The parent of both cells is `byte_demo.nested`. The escaped name `\nested.raw` is a separate child of `byte_demo`.

For a concatenated port, **Port parts** shows how many entries follow. Read the indented entries in declaration order. For example, inspect [ports.sv](test/fixtures/ports.sv) with top `ports_demo` and open `u`. The eight-bit port `concat` contains `a[3:1]` and `b[7:3]`. The port `picked` contains two selections from `c`.

Select `ports_demo` itself to compare `NEG` and `POS`. Both have the bits `1101`. The reported decimal values are `-3` and `13`. If the decimal value conflicts with the bits, **Runs** quarantines the design and identifies `value.dec`. For a decimal too long to check, **Design** shows both original strings with a warning.

Select an instance as usual even if it has thousands of ports. The extension retrieves large details in blocks and displays them together after verification. If the design changes during transfer, choose **Reopen Results**, then select the instance again. The size limit for `design.json` still applies.

If **Runs** says **Design output unverified**, the extension could not confirm that `design.json` still contained the exact output from `inspect`. The exit code and available logs stay visible. Choose **Inspect Design…** again to get a new result with source navigation. If the warning says `design.json` was truncated, check `kirimasim.maxFileMegabytes` before retrying.

When opening an inspection through **Runs**, the extension checks the recorded command and the selected top. A different top or an extra root hides the result link. You can still read `stderr.log` and open `design.json` directly to inspect the hierarchy. A partial export can also be opened directly.

To open the definition, run **Inspect Design…** on [design.sv](test/fixtures/design.sv) with top `demo`. In **Design**, right-click `\child.0` and choose **Go to Source**. A read-only tab opens at line 5 of the inspected input. The same action works after reopening the generated `runs/<id>/design.json` with both execution records in place.

The extension checks the exact input path and SHA-256. A changed input or unsaved edit invalidates the preview. After reverting an edit, choose **Go to Source** again. After a disk change, restore the original bytes and reopen the design, or inspect the revised design again. Definitions in unrecorded includes and older results without these checks remain text only. The rule for [`` `line ``](#run-options-and-cancellation) applies here too.

## Drawing a schematic (V3)

**A schematic shows one module at a time.** It has the ports, the child instances and the logic between them, with an edge from each driver to what depends on it. kirimasim derives the graph from the design that it would simulate. The extension only places and draws it.

1. Choose **Kirimasim: Open Results…** on [schematic.json](docs/example/schematic.json), which kirimasim wrote from [schematic.sv](test/fixtures/schematic.sv).
2. In **Design**, select `accumulator` and choose **Open Schematic** at the right end of its row.
3. Point at an edge to read its signal and width. Select the arrow on `half[0].add` to open that instance. The path at the top leads back.

![The schematic of accumulator after typing half into the search field, which counts 1 / 4. The best match, the instance half[0].add, has a blue frame, and so do its edges. The instance half[1].add and the two nodes half[0].add.value and half[1].add.value have yellow frames.](docs/images/v3-schematic-search.png)

*The same drawing as [at the top](#quick-start), with `half` typed into **Find a node**.*

For your own design, choose **Kirimasim: Inspect Design…** and then **Hierarchy and schematics**. A click on a node then opens the recorded source at that line, with the same checks as [Go to Source](#opening-rtl-from-coverage). The saved example holds no hashes of its inputs, so there a click only names the position.

| Frame | Node |
| --- | --- |
| Green, rounded | A port. A thick frame marks an interface port |
| Purple | A child instance. The arrow opens its own schematic |
| Blue | A register or latch. A small triangle at the bottom marks what its event list waits for, such as a clock or a reset |
| Orange | A combinational process |
| Plain | A continuous assignment, a gate, or a net with several drivers |
| Dashed | Another kind of process, or a value that nothing in this drawing drives. Also a process that uses class objects, whose inputs can be incomplete |

Drag to move the drawing. Hold **Ctrl** or **Cmd** and scroll to zoom. With the keyboard, **Tab** goes from node to node, and **Enter** opens the source, or the instance if its arrow is selected. **Backspace** goes back up one level. The arrow keys move, and `+`, `-` and `0` zoom.

**Finding a node.** Press `/`, **Ctrl+F** or **Cmd+F**, or select **Find a node** at the top. Then type a part of a name, a module, a pin or a signal. The drawing moves to the best match and marks the others in yellow. For a signal it shows the node that drives it. **Enter** goes to the next match and **Shift+Enter** to the previous one. **Escape** ends the search and keeps the node selected, so that **Enter** opens its source.

**Large modules.** Above 500 nodes or 1,200 edges the extension asks before it draws. **Cancel** ends the placement at any time, and it stops by itself after 60 seconds.

**What it needs.** kirimasim 0.7.4 or later. The `kirimasim inspect` of earlier versions writes no schematics. A design that kirimasim cannot simulate has no graph either, so choose **Hierarchy, ports and parameters** for it. Following a signal across modules and links to waveforms belong to later parts of V3.

## Drawing a SPICE netlist (S2)

**The schematic of a netlist**, drawn from the circuit that [kirimaspice](https://github.com/kurochan001/kirimaspice) read, beside the text. The extension places the symbols and wires. It does not interpret the netlist itself.

1. Set `kirimasim.spicePath` to the absolute path of a trusted kirimaspice or leave it empty to search `PATH`. The schematic needs `inspect` (v0.0.4 or later). See [SPICE versions](#spice-versions).
2. Open a netlist with `.sp`, `.cir`, `.ckt` or `.spice` in a trusted workspace, for example a copy of [opamp_two_stage.sp](test/fixtures/spice/opamp_two_stage.sp). Choose **Open SPICE Schematic** at the top right of the editor.
3. Confirm the program once. From then on the drawing follows each save, as long as the program stays the same.

![The schematic of opamp_two_stage.sp with 15 elements and 10 nets. The load M3 and M4 stands above the input pair M1 and M2, and the tail current source M5 below them. M3 is selected and drawn in bold blue. The line at the bottom reads M3, pmos, PCH, W=10u L=1u, d=x1 g=x1 s=vdd b=vdd.](docs/images/spice-schematic.png)

*The page of the extension with the output of kirimaspice, captured in a browser and not in VS Code.*

| Do this | Result |
| --- | --- |
| Select an element, a wire or a terminal | Its place is marked in the open netlist, and the line at the bottom describes it. For a net, every terminal is marked |
| Put the cursor on a line of the netlist | The element or terminal is selected in the drawing, if the shown level holds it |
| Choose **Show in Netlist** | Opens the file at the selection, also an included one |
| Double-click an `X` block, or select its arrow | Opens the body of that subcircuit. The path at the top leads back |
| Choose **Connections** | Shows a table of every terminal with its net and the name of the net in the results |

The keyboard works as in the [RTL schematic](#drawing-a-schematic-v3): **Tab**, **Enter**, **Backspace**, the arrow keys, `+`, `-`, `0` and `/` for the search. **Escape** ends the selection, and **W** shows its [waveform](#running-a-spice-netlist-s1). More keys [move the symbols](#moving-the-symbols-s7a) and [edit the netlist](#editing-the-netlist-s7b).

**Reading the drawing.** Current flows from top to bottom. A net that a constant voltage source holds against ground gets a supply symbol, whatever its name. A net with many pins is named at each pin instead of wired. The model, `W=` and `L=` stand as the netlist writes them. The bulk of a MOSFET is left out where you expect it: at the source, or at the lowest voltage of the drawing for the n-type and the highest for the p-type. A bulk at the wrong rail is drawn.

**The drawing is checked before you see it.** The extension reads the connections back from the finished wires, symbols and labels and compares them with the netlist. If they differ, it shows the differences and the table instead.

**While you type in the netlist**, the marks disappear and a bar says that the drawing shows the saved netlist. If kirimaspice cannot read the saved file, **Problems** names the file and line, and the last drawing stays.

**Large circuits.** Above 500 elements or 1,200 wires the extension asks first. **Cancel** ends the placement at any time, and it stops by itself after 60 seconds.

**Libraries outside the workspace** are named but not opened. To let **Show in Netlist** open them, add their folder to `kirimasim.spiceLibraryFolders` in the user settings.

### Moving the symbols (S7a)

**Put the symbols where you want them.** The netlist stays as it is. The places are kept in a file beside it, and the extension draws the wires again after each step.

![The amplifier while the capacitor CC is dragged up and to the right. Dashed lines lead from its two pins to RZ and to M7, which it is connected to. The wires of these two nets are dimmed, and everything else stays as it was.](docs/images/spice-move.png)

*Captured in a browser, like the picture above.*

| Do this | Result |
| --- | --- |
| Drag an element or a port | It moves on a grid, and nothing else does. While you hold it, dashed lines show what it is connected to. **Escape** puts it back |
| **R**, or **Rotate** | Turns what you selected clockwise by a quarter |
| **X**, or **Mirror** | Swaps left and right |
| **Alt** and an arrow key | Moves it by one step of the grid |
| **Ctrl+Z** or **Cmd+Z**, or **Undo** | Takes back the last step, be it a move or an [edit](#editing-the-netlist-s7b), also one in another subcircuit. **Redo**, **Ctrl+Y** or **Shift** with the same keys repeats it |
| **Auto** | Forgets the places of the shown circuit and places it automatically again |

**One file per netlist.** Before the first move, the extension asks whether it may create `<netlist>.layout.json` beside the netlist. From then on, each step is saved at once. The file has one line for each symbol, so it can be kept under version control. When no place is left in it, it is deleted.

- **The places belong to the names of the elements.** They stay when you edit the netlist or change the order of its lines. A new element appears near what it is connected to. After you rename an element, it counts as a new one.
- **A subcircuit has its places once.** All of its instances show them.
- **Symbols never cover each other.** A symbol goes to the free place nearest to the pointer.
- **If no wire fits**, the net is named at each of its pins instead, and the line at the bottom says so. The [check against the netlist](#drawing-a-spice-netlist-s2) applies to these drawings too.
- **Another program may write the file.** The drawing follows it, and the steps before that can no longer be undone here. A file that the extension cannot read is never overwritten. A bar names the error, and the circuit is placed automatically until the file is correct.

### Editing the netlist (S7b)

**Change the circuit in its drawing.** The extension writes each change into the open netlist and touches only the lines concerned. Comments, the order of the lines and their layout stay. You save the file yourself.

Editing needs `inspect --stdin`, available in [kirimaspice v0.0.5](#spice-versions) and later. With v0.0.4 you can still draw the circuit and move symbols.

![The amplifier with a new resistor R1 of 10k below its output, connected to nothing but the new nets n1 and n2. A straight line is being pulled from its upper terminal to the upper terminal of the capacitor CL, which is marked with a circle.](docs/images/spice-edit.png)

*Captured in a browser, like the pictures above. After the button is let go, the netlist has the line `R1 out n2 10k`.*

| Do this | Result |
| --- | --- |
| **A**, or **Add…** | Asks for the kind, the model and the value, and writes one line after the last element of the circuit. A subcircuit of the netlist can be added too |
| Drag from a terminal to another terminal, a wire, the name of a net or a port | Connects them. **Escape** gives it up |
| **C**, or **Connect…** | The same with a menu of all nets and ground |
| **D**, or **Disconnect** | Gives the terminal a net of its own, called `n1`, `n2` and so on |
| **V**, **Value…** or a double-click on an element | Edits what stands behind its nets and its model |
| **Delete** | Removes the element with its continuation lines. On a keyboard without this key, use **Fn+Backspace** or the button |

Select an element or a terminal first. If you chose the element, a menu asks for the terminal.

**kirimaspice checks every change before it is made.** It reads the changed text, and the netlist is edited only if the circuit then differs in exactly the way you asked for. Otherwise a message gives the reason, and nothing changes.

- **Joining two nets asks first**, if both are connected to something else. **Join the Nets** gives both one name everywhere. Ground comes before a port, then a supply, a name from the netlist and a generated one. **Move Only …** takes this one terminal to the other net.
- **A transistor or a diode needs a model.** Choose one of the netlist, or let the extension write a new `.model` line.
- **A subcircuit that is used several times** changes in all these places. The extension says how many there are and asks once.
- **Other lines stay as they are.** If a line such as `.print v(mid)` names something that no longer exists, a message leads to it.
- **Included files are not edited.** Open such a file by itself for that.
- **Text that you type comes first.** While the netlist holds text that is not drawn, the drawing cannot be edited. Save it, or undo it in the editor. The drawing's own **Undo** ends at such a text.
- **Once you have moved a symbol, everything stays where it is.** A new element then appears in the middle of the view. A circuit without places is placed again after each edit, so its symbols can jump.

## Running a SPICE netlist (S1)

**Simulate a netlist with kirimaspice and look at its waveforms** in a panel that knows the schematic.

1. Open a netlist in a trusted workspace, for example a copy of [opamp_two_stage.sp](test/fixtures/spice/opamp_two_stage.sp). Choose **Run SPICE Netlist…**, the ▷ at the top right of the editor.
2. Check the netlist, the program and the new directory in the dialog, and choose **Run**.
3. The run appears in **Runs**, and its waveforms open beside the netlist. To see them again later, choose **Open Waveform** below the run.

![The waveform panel with the AC analysis of the amplifier. The upper pane shows the magnitude of v(out) in decibels, the lower one its phase. Cursor A stands where the gain has fallen to about 0 dB, and the table at the bottom gives frequency, gain and phase there.](docs/images/spice-waveform.png)

*Captured in a browser, like the pictures above.*

| Do this | Result |
| --- | --- |
| Check a signal in the list | Shows it, up to eight at once. Type part of a name to shorten the list |
| Choose a plot at the top | Shows another analysis of the run. An operating point is a table of values |
| Click in a waveform | Puts the cursor on the nearest computed point. The table below has the values of all shown signals there |
| **A** and **B**, by key or button | Two cursors. With both, the table also has the difference, and for a time axis its frequency |
| **Left** and **Right**, with **Shift** for bigger steps | Moves the cursor from point to point. **Home** and **End** go to the first and last point. In a nested sweep, **Up** and **Down** choose the curve |
| Drag, or **Page Up** and **Page Down** | Moves along the axis |
| Drag with **Shift** | Zooms into the marked range. `+`, `-`, `0` and **Ctrl** or **Cmd** with the mouse wheel zoom as well |
| **Log X**, **Log Y**, **Split** | Logarithmic axes, and one pane for each signal |

**Between waveform and schematic.** Select a net, an element or a terminal in the [schematic](#drawing-a-spice-netlist-s2) and press **W** or **Waveform** to add its signal: the voltage of a net, or the current of an element. A click on the name of a signal in the table of the panel leads back, also into a subcircuit. This works as long as the netlist is the one that was run. After an edit, run it again.

- **Every value is one that kirimaspice computed.** A cursor never stands between two points. A peak of a single point stays visible at every zoom level.
- **Voltages and currents never share an axis**, and lines differ by the shape of their marks as well as by color. Values that a logarithmic axis cannot show are drawn by their magnitude.
- **Element currents** can be recorded with `.options savecurrents`. To request just one missing current, press **W** on the element, choose **Run Again and Record It…** and confirm. This uses `--probe` in kirimaspice v0.0.5 or later and keeps the netlist unchanged, including for elements in subcircuits.
- **Nothing is written beside the netlist.** kirimaspice starts in the directory of the run, so files of a `write` command go there too.
- **Stopping a run keeps the points already computed** with kirimaspice v0.0.5 or later. Earlier versions write the file only at the end, so stopping discards the waveform.
- **A saved file** opens with **Open SPICE Waveform** from Explorer: a SPICE3 raw file in ASCII or binary form (`.raw`), or a table of kirimaspice (`…_ac.csv`, `…_disto.csv`). It has no link to a schematic. Raw files of LTspice have another format and are refused.

**Measures.** With kirimaspice v0.0.5 or later, `--result` supplies the `.measure` table below the waveforms when the run ends. It shows the analysis, sweep conditions, value and time, or the reason a measure failed. Hover over a value for all digits. With an older version, read `stdout.log`.

Transfer function, pole-zero and sensitivity results are in `stdout.log`. Noise results are in the raw file from kirimaspice v0.0.5 onward and in `stdout.log` on earlier versions.

### Pausing and watching a run (S3)

**The waveforms of a longer transient appear while it is computed.** The panel opens by itself after half a second, and the buttons above the waveforms control the run.

![The waveform panel with a run that is paused at 420 µs of 1 ms. The step response of an RLC circuit fills the left part of the axis, and the rest is still empty. The buttons Resume, Step, Run Until, Pace, Settings and Stop are above it, and cursor A reads v(out) at 48.5 µs.](docs/images/spice-live.png)

*The example [rlc_step.sp](https://github.com/kurochan001/kirimaspice/blob/main/examples/rlc_step.sp) of kirimaspice. Captured in a browser.*

| Button | Effect |
| --- | --- |
| **Pause** and **Resume**, or **Space** | Stops after the point that is being computed, and goes on from there |
| **Step**, or **S** | Computes one more point |
| **Run Until…** | Goes on to the first computed point at or after a time such as `1.5m` or `20us` |
| **Pace…** | Limits the simulated time that passes in one second |
| **Settings…** | [Changes the rest of the transient](#changing-settings-during-a-run-s4) |
| **Retry the Same Step** | During a [pause for nonconvergence](#retrying-a-failed-step-t50), retries after a settings change has been confirmed |
| **Stop** | Ends the run and keeps its points |

A small circuit is done before you can press **Pause**. For such a one choose **Run SPICE Netlist Paused…** from the Command Palette. The run then waits at the first point of its transient. All these actions are commands too, so you can give them keys of your own.

- **A pause changes no result.** No point is added for it, and the file is the same as without a pause. A pause does not count towards `kirimasim.runTimeoutSeconds` either.
- **Cursors and zoom work during the run.** The panel stays with what you look at. Without a cursor or a zoom it goes on to the next transient of the netlist.
- **The links to the schematic** come at the end of the run, when it is known which files were read.
- **Pausing and live waveforms need kirimaspice v0.0.5 or later** with `--control stdio`. Older versions show the waveforms when the run finishes.

### Changing settings during a run (S4)

**Change the integration method, the time step, the tolerances, a source or a resistor in the middle of a transient.** The points computed so far stay, and the rest follows with the new values.

![The waveform panel with a run that is paused at 720 µs of 1 ms. Two numbered dashed lines cross the waveforms at 150 µs and 300 µs. Up to the second one v(out) rings around 1 V, and behind it settles slowly without ringing. The list below the values reads: 150 µs: METHOD auto → gear2, RELTOL 0.001 → 0.00001, and 300 µs: R1 12.6491 Ω → 200 Ω. Beside its heading is the button Copy as .OPTIONS.](docs/images/spice-settings.png)

*The same example. At 300 µs, R1 was raised to 200 Ω. Captured in a browser.*

1. Choose **Settings…** above the waveforms, while the run goes on or during a pause.
2. The list shows each setting with its present value. Select one and choose or enter the new value. For a source without a waveform or a resistor, select **Source or Resistor…** and enter its name in the netlist, such as `R1` or `X1.R1`.
3. Add as many as you want, then select **Apply … Changes**. They apply together at the next computed point. If kirimaspice refuses one of them, none applies, and a message gives the reason.

A numbered line marks each change in the waveforms. The list below them gives the old and new values, and a click on an entry moves the cursor there.

- **The run is marked** as **changed during the run** in **Runs**, in the title of the panel and on the schematic, because the netlist alone does not give this result. The file `changes.jsonl` in the directory of the run keeps every change.
- **To keep the values,** choose **Copy as .OPTIONS** and paste the lines into the netlist. Values of elements and of `.tran` are in comments, for you to enter in their places.
- **To see the whole transient with them,** choose **Run Again from the Start…** when the run has ended. The confirmation shows the values. The netlist stays as it is, and the new run is marked **other values than in the netlist**.
- **Everything else needs a new run:** the temperature, capacitors, inductors, model parameters and connections. Edit the netlist for these.
- **Changing settings needs kirimaspice v0.0.5 or later.** A new run with the chosen values uses `--set`.

### Retrying a failed step (T50)

Use a kirimaspice build with `retryStep/1` after v0.0.5. When a transient reaches the Newton limit even after automatic recovery, the run pauses at its last accepted point. The notification shows the time there and the failed width. The schematic marks the unsettled nodes when the inputs match.

1. Choose **Change Settings…** in the notification or **Settings…** in the waveform panel. Apply a change, for example to the iteration limit `ITL4`. The simulator supplies the settings available at this pause.
2. Choose **Retry the Same Step**. The first trial uses the failed width. The run pauses again after one accepted step. Check the waveform before resuming.
3. If it fails again, change settings or choose **Stop**. The notification works even before the first point is recorded.

There is no accepted point to return to at initial bias. With v0.0.5 the marks are available only after failure. [Try a small circuit](docs/acceptance.md#retrying-the-same-step-t50)

### Values on the schematic (S5)

**Read the voltages and currents of a run in the circuit itself.** Press **O**, or **Values**, in the schematic. The voltage of each net appears beside its name, and the current of each element beside its symbol.

![The amplifier at its operating point. Boxes with a blue frame beside the names of the nets give the voltages, such as 1.728 V at out. Boxes with an orange frame beside the symbols give the currents, with an arrow for their direction. M6 is selected, and the line at the bottom gives the current of each of its four terminals.](docs/images/spice-values.png)

*Captured in a browser, like the pictures above. The netlist has `.options savecurrents` added.*

- **The values follow cursor A** of the waveform panel of this run. Without a cursor they are those of the operating point or, if the run has none, of its first point. The line above the drawing always names the analysis and the place.
- **An arrow shows which way a current flows** through its symbol. For a transistor it is the current of the drain or collector. In an AC analysis, a value has a magnitude and a phase instead.
- **Nothing is covered and nothing moves.** A value without room is left out, and the line above the drawing says how many there are. Select a net, an element or a terminal to read its value at the bottom. **Connections** lists the voltages of all nets.
- **The boxes are rounded**, voltages to four digits and currents to three. Everywhere else a value has six digits.
- **After an edit there are no values** until you run the netlist again. Currents of elements need `.options savecurrents`, as in the panel.

**Select a transistor symbol** with **Values** on. **Operating values** at the bottom shows quantities such as transconductance (`gm` in S), threshold voltage (`vth` in V) and capacitance (`cgs` in F). They follow the same point as the voltages in an operating point, DC sweep or transient analysis. Select a value to see it in the waveform panel. For a terminal current, select the terminal and press **W**.

**A dash (—) means the plot has no value for that parameter.** Select the dash and choose **Run Again and Record It…** in the waveform panel. Check the additional signal, such as `@m1[gm]`, and confirm the run. It keeps earlier requests and leaves the netlist alone. This uses `--probe` in kirimaspice v0.0.5 or later. The parameters available depend on the model.

## Viewing coverage (V1)

Open [coverage.json](docs/example/coverage.json) with **Open Results…**. In **Coverage / UNR**, expand **Functional bins** to see the two counts for `value` against a threshold of 2. A default bin has a count but contributes nothing to the score. The `unused` item has no regular bins. With kirimasim 0.7.5 or later each bin also has its name, such as `mid[4]` or `<low,auto[IDLE]>`. In **Code coverage**, filter by `branch` and `coverage_demo` to see both arms on line 24. The false arm has count 0. The continuous assignment on line 6 is unmeasured.

To see the branch counts alongside the line counts, clear the filter and open [coverage.sv](test/fixtures/coverage.sv#L24-L25). The `else` on line 25 and the false branch on line 24 both have a count of zero.

![Coverage / UNR shows the instance coverage_demo with line 9/10 and branch 1/2, four functional entries and thirteen code coverage entries. The highlighted if on line 24 took the true branch once and never ran the else on line 25.](docs/images/v1-coverage.png)

**Finding the instance to look at.** **Instances** has one row for each instance with code coverage or cover statements, such as `line 9/10 · branch 1/2` for `coverage_demo`. The first number counts the points that were reached, the second those that were measured. Open the row to see only the measurements of that instance. Points in the instances below it are not included. A bit of a signal is reached if it rose and fell. To see only what is missing, choose **Not reached** in **Filter…**. It applies to the instances and to the lists inside them.

Each group shows how many rows you have loaded, how many match and how many it contains. Once each group has loaded its first page, the run also shows the combined counts. With the branch filter, 2 of the 13 code rows match. Across both groups, 2 of 17 rows match. For an escaped instance such as `demo.\child.0`, keep the backslash and the dots. The final space is optional.

**Runs** summarizes each file even when you filter **Coverage / UNR**. In this example one regular bin meets its threshold and one falls short. A default bin and an unmeasured item appear separately. **Line points** counts each statement position, including all three on line 24. Nine points ran, one had a count of zero and one was unmeasured. **Branch arms** counts each direction separately. If you run [coverage.sv](test/fixtures/coverage.sv) with top `coverage_demo` and leave code instrumentation off, **Runs** shows **No code section in this file**.

If **Coverage / UNR** shows **Unreadable coverage file**, check **Runs** for the file and reason. A missing bin or branch arm can hide a missed target, even when its hit count was zero. The reader excludes the affected file and keeps the simulation summary and other readable files. Restore the original output and choose **Reopen Results**.

The reader supports `functional-1` bins and the line, branch, [toggle](#toggle-coverage), [expression and FSM](#expression-and-fsm-coverage) points of `code-1` through `code-4`.

If one definition is unsupported, **Runs** names it and keeps the measurements from the supported section. **Compare Results…** uses the cover statements of coverage files, and [the lines, branches and toggles that an open UNR result names](#reviewing-a-saved-unr-analysis-v2). Open `result.json` to check whether the simulation was cut short. A standalone `coverage.json` cannot establish that.

For example, **Partial measurements (time_limit)** means the simulator reached its time limit, even with exit code 0. Check the marker beside each count in **Coverage / UNR** and in **Compare Results…** before interpreting a zero. In **Comparison**, results with the same short name show the path relative to the workspace folder and the viewing ID.

For a simulation launched here, **Runs** expects `coverage.json` beside `result.json` in the same `runs/<id>/` directory. If a reference points elsewhere or uses a symbolic link, check the expected path in **Runs**. The run summary stays visible. Restore the original pair and choose **Reopen Results**.

When you open a simulation result, **Runs** shows whether each coverage file matches the SHA-256 recorded by the simulator. A mismatch or an invalid digest hides the affected counts and blocks U0 scan. Restore the original bytes, including line endings, then choose **Reopen Results** in **Runs**. Older results without `files.coverage_sha256` remain readable and the association is marked unverified.

When a saved simulation lists several coverage files, **Coverage / UNR** shows the reference index before each measurement and the recorded path after its counts. For example, `[2]` identifies the third entry in `files.coverage`. Look up the same index in **Runs**. The number stays the same if an earlier file is missing or you filter the list. In **Compare Results…**, type part of the path to find cover statements from that file.

If a result lists the same coverage file more than once, **Runs** points to the first reference, such as `files.coverage[0]`. A hard link or a different spelling of the same file adds no measurements. Separate copies count independently, even when their hashes match.

### Toggle coverage

Open [toggle.json](docs/example/toggle.json), a run of [toggle.sv](test/fixtures/toggle.sv) with `--code-coverage=line,toggle`. **Coverage / UNR** has a group **Toggle coverage** with one row for each declared signal. The coverage file gives the position of the declaration, not the name.

| Line of `toggle.sv` | Row | Meaning |
|---|---|---|
| 3, `clk` | 1 of 1 bits rose and fell | It changed in both directions |
| 4, `count[7:4]` | 2 of 4 bits rose and fell | Counting to 5 never set bit 3, and never cleared bit 2 |
| 6, `quiet` | 0 of 1 bits rose and fell | It kept its first value |
| 7, `memory` | Unmeasured (unpacked) | kirimasim counts packed integral signals only |

The details of `count` list **Never rose: 3** and **Never fell: 3:2**, followed by both counts of each bit. Bit 0 is the least significant bit, so bit 3 is `count[7]` here. Changes from or to X and Z do not count, as in the first change of `odd`.

**Run it from the extension.** Choose [toggle.sv](test/fixtures/toggle.sv), top `toggle_demo` and preset 5. **Go to Source** then leads from a signal to its declaration. In one run each of twelve benchmarks with kirimasim 0.7.2, preset 5 took up to 24% more CPU time than preset 4, and at most 5% more in ten of them.

### Expression and FSM coverage

**Try it without a CLI.** Open [control-coverage.json](docs/example/control-coverage.json) from kirimasim 0.7.1. In **Coverage / UNR → Filter…**, select `expression`, then **Reached and not reached**, and enter `control` as the instance. Open `skipped@1` in **Code coverage**. The term numbers in `ready && valid` start at 0, so the count of 1 means that short-circuiting skipped `valid` once. Switch the filter to `fsm` to inspect `arc@2-0`.

![Runs lists the counts of control-coverage.json: 24 executed lines, 4 executed branch arms, 6 of 9 expression outcomes and 5 of 9 FSM states and transitions with a positive count. Coverage / UNR is filtered to the expression points of the instance control and shows nine rows for line 10, column 17 of control.sv, three of them with a count of 0. The editor shows the details of skipped@1: count 1, which counts short circuits that skipped term 1. Because the file was opened on its own, the details say the source is not opened.](docs/images/v1-expression.png)

![The first four rising edges of control.sv occur at 1, 3, 5 and 7 ns. The first skips valid, the second masks the true value of ready, and the last two change the state from IDLE to BUSY to DONE. The run ends at 8 ns before a return to IDLE.](docs/diagrams/control-coverage.svg)

**Runs** shows a positive count for 6 of 9 expression outcomes and 5 of 9 FSM states and transitions. A state held over multiple samples does not accumulate visits. The zero for `arc@2-0` means this run never took that transition. Its reachability is still unknown.

**Run the example and open the RTL.** Repeat the [simulation steps](#run-the-sample-simulation) with [control.sv](test/fixtures/control.sv), top `control` and preset 4. Check `--code-coverage=line,branch,expression,fsm` before selecting **Run**. In the resulting simulation, right-click a row and choose **Go to Source**. The expression points to line 10 and the FSM to the state declaration on line 6.

Keep the result, coverage and both execution records in their original run directory. Navigation requires a matching coverage hash, a source name in the table and unchanged RTL selected for that run. A standalone coverage file shows the reported coordinates and name only.

### Opening RTL from coverage

With kirimasim 0.7.1 or later, the labels in **Code coverage** and the details of every coverage row show the source file name. Right-click a row in **Coverage / UNR** and choose **Go to Source**. A read-only tab opens at the reported line and column. This works for a simulation started from the extension while `request.json` and `completion.json` are still in its run directory. Rows of a UNR scan and of a `coverage.json` opened on its own never open RTL.

![A simulation of control.sv started from the extension with preset 4. Coverage / UNR lists its nine expression rows, labelled control.sv:10:17 with the term outcome and count. After Go to Source on skipped@1, control.sv is open with the cursor at line 10, column 17, on ready in the condition of if (ready && valid). A bar and a count stand beside each measured line: green for line 8, yellow for the case on line 9 whose branches 2 and default have a count of 0, red for the unreached lines 12 and 13. Line 10 also names the instance control.](docs/images/v1-coverage-source.png)

*The second half of [Expression and FSM coverage](#expression-and-fsm-coverage), run with kirimasim 0.7.2. Compare the labels with the standalone file above, which keeps the path reported by the simulator.*

**Counts beside the lines.** The tab shows the counts of the selected row's instance on every line of the file. The selected line names that instance, since another instance of the same module has counts of its own. Point at a line to see each measurement with its column.

| Text after the line | Meaning |
|---|---|
| `line 3, 1` | Two statements ran three times and once |
| `branch true: 1, false: 0` | How often each arm was taken. The arms of a `case` have numbers from 0, and `default` |
| `toggle 2/4` | Two of the four bits rose and fell |
| `cover 0` | The successes of a cover property, or the matches of a cover sequence |
| `expression 6/9`, `fsm 5/9` | Outcomes, or states and transitions, with a positive count |

The bar is green if everything was reached, yellow if something on the line was missed and red if nothing was reached. Outcomes and states do not affect it, because some of them should never occur. A line without text has no measurement.

The tab expires if you edit that source. The measurements stay valid, because they belong to the recorded run. To open the source again, undo the edit or run the simulation again.

**Order of the checks.** The first condition that fails keeps the file closed. The [reference](docs/reference.md#when-the-rtl-does-not-open) gives the next step for each message.

![Go to Source applies to a definition in Design, the first error in Runs and a coverage row of a simulation. Six questions follow in order, and one no is enough to keep the file closed. 1, was the run started from the extension, with request.json and completion.json still beside the result? If not, only the reported coordinates are shown; this always applies to formal items, UNR rows and a coverage.json opened on its own. 2, did the sources stay the same until the end of the run, and do the arguments and exit code agree? If not, run it again. 3, does the result name the file and line without ambiguity? kirimasim 0.7.0 and earlier have no source table for coverage. If not, the reason is shown. 4, is the file one of the sources selected for the run? An included file is not. 5, are the selected sources and the files they include free of `line directives? 6, does the file still have its recorded SHA-256, without unsaved edits? Then a read-only tab opens at the reported line and column.](docs/diagrams/go-to-source.svg)

In the following cases no file opens, and a message gives the reason.

- The point is in an included file, in a file outside the workspace folder, or in a file you did not select for the run.
- The result has no source table (kirimasim 0.7.0 or earlier), or its records are missing or do not match.
- The source table names the file more than once.
- A selected source or a file that it includes contains `` `line ``, even in a comment. That directive can give a point the name and line of another file.

The run record does not list included files, so the extension searches them as they are now. It does not search an include file whose name comes from a macro, that lies outside the workspace folder or that exceeds the size limit. If the opened line does not match the measurement, check these files.

## Viewing a saved regression (V1)

Use **Open Results…** on [the regression directory](docs/example/regression), its `regression.json` or its `results.jsonl`. Expand **Regression** and then **Tests**. The example has a known failure of `wrap` with seed 23. A diagnostic rerun passed. Both attempts remain visible. In **Runs**, check the plan digest, the selection and the number of attempts read. **Finished** describes the run's completion. The extension never infers a verdict for the whole plan.

![Regression shows both attempts for wrap with seed 23. The first attempt reports a counter mismatch and exit code 1. The diagnostic rerun passed.](docs/images/v1-regression.png)

If **Runs** reports **Diagnostic reruns without original results**, check `results.jsonl` for an earlier test attempt with the same item, test and seed. A passing diagnostic rerun cannot tell you how the original attempt ended. The warning stays with the rerun in **Regression**, its details and its log preview. Restore the original files and choose **Reopen Results**.

For a saved replay, **Runs** shows how many selected combinations of item, test and seed have results. A diagnostic rerun counts as another attempt for the same selection. Builds do not advance this count. If you see **Missing replay results** after completion, check that both files came from the same run. **Runs** lists the lines excluded because they fell outside the selection.

If you see **Partially loaded**, expand **Runs** to find the affected lines in `results.jsonl`. If two lines identify the same attempt, both are excluded from the counts even when one has an invalid result field. A rejected line can also name another attempt's log directory. In that case you can still see the other attempt's verdict, but its log preview is unavailable.

**Measurements and formal checks.** When the runner of a test records them, the details of the attempt list every value with its unit, limits and status, and every check with its verdict, depth and rule. A `!` marks what failed. Open [the second example](docs/example/regression-evidence) and choose the attempt of `perf_copy` with seed 2, which misses two limits. The details also give the simulator, the design fingerprint, parameters, settings files and times, where the regression recorded them.

![The details of an attempt that failed. A table lists five measurements with status, value, unit and limits. A mark stands before latency, 131 cycles with a maximum of 100, and stalls, 6 cycles with a maximum of 4.](docs/images/v1-regression-evidence.png)

kirimasim-regress judged these values, and the extension shows its words. `observed` means that the plan has no rule for the value. A check that is `bounded` holds up to its depth and is no proof. If a check left a trace, or the attempt a recorded waveform, choose **Open Waveform in Surfer…** on the attempt. The regression records no hash of these files, and the dialog says so.

**A regression of the UVM template.** `dv.py regress` of kirimasim-uvm-template writes up to three regressions, `sim`, `evidence` and `formal`, and adds them up in `summary.json`. Open that directory or its `summary.json`. [The third example](docs/example/uvm-regression) has all three parts and one failure.

![Regression lists the parts sim, evidence and formal, and sim holds a failed attempt. Runs shows the items by their verdict, the failed one first, each part with its counts, 3 of 4 simulations passed and the answers of the formal checks. The details name the simulation that failed and the command that repeats it.](docs/images/v1-uvm-regression.png)

**Runs** shows what `summary.json` says about the items, the commit, the master seed and the tools. It also gives the number of simulations that passed, the answers of the formal checks and the coverage of each build. The attempts come from the parts. When the two differ, both values are shown with **Conflicting summary**. A part that is missing or cannot be read is named, and the others stay usable. An interrupted regression has no `summary.json` yet. Open one of its parts alone.

`dv.py regress --wave-rerun` runs each failed simulation job a second time and writes its waveforms. The second run is a diagnostic rerun below the same part, and **Open Waveform in Surfer…** on the failed attempt offers its files. The first result stands, so neither `summary.json` nor the comparison counts the second one. The details of a failed attempt name each of its simulations that failed, with the reason and the command that repeats it.

**Failure groups, comparisons and bisections.** `kirimasim-regress` can group the failures of a saved regression (`triage`), compare two regressions (`diff`) and search for the first failing commit (`bisect`). Save the output of the first two with `--json` in the workspace folder and open it with **Open Results…**. For a bisection, open its `bisect.json`. [The example](docs/example/analyses) has two regressions and all three files. Its `coverage-diff.json` compares two others that also measured coverage.

![Regression lists the failure groups of triage.json, the larger one with five failures, and below them the newly failing tests of diff.json. A selected failure shows the attempt with its seed, first error and exit code.](docs/images/v1-regression-analyses.png)

| File | What **Regression** shows |
|---|---|
| `triage.json` | The groups with their failures. Failures with the same first error stand together once numbers, times and paths are replaced. A group is a symptom, so it can have several causes |
| `diff.json` | **Newly failing**, **Fixed** and **Other changes**. Each row has both verdicts and says whether the two experiments were the same. Below them are the diagnostic reruns and the [coverage goals](#coverage-goals-in-a-comparison) |
| `bisect.json` | The tried commits with their outcomes. **Runs** names the first failing commit, or the candidates when the search ended without one |

Select a failure, or one side of a change, to open that attempt. Its regression must be open in the same workspace folder, and `results.jsonl` must have the hash that the file recorded. Otherwise a message says which regression to open, and a failure still shows what the file recorded. Files from before kirimasim-regress `5133ed7` have no hash. For them the start time or the plan has to fit exactly one open regression, and a message points this out.

<a id="coverage-goals-in-a-comparison"></a>**Coverage goals in a comparison.** If the regressions ran with `--coverage`, `diff.json` also compares the goals of the plan. **Coverage goals no longer reached** stand first.

![Regression shows coverage-diff.json. A diagnostic rerun passed where the first run failed. Three coverage goals are no longer reached, one is newly reached, one has fewer hits and two are unchanged. The details of the goal tb.levels show 3 of 3 bins before and 2 of 3 now, with 100 % required.](docs/images/v1-regression-goals.png)

| Text in a row | Meaning |
|---|---|
| **comparable** | kirimasim-regress found the same design, simulator version, points and exclusions on both sides |
| **not comparable** | One of these differs, and the row names it. A lower number then need not mean a loss |
| **comparability unverified** | One of them is not recorded, such as the design for a goal that is counted from a log |
| **required 90 % → 50 %** | The plan asks for another value than before. If that alone can explain a new state of the goal, the row has a warning sign |

A diagnostic rerun is listed with the verdict of its first run. Reruns without a recorded first run have a list of their own. Select it to open the rerun in the open regression. A failure that passes when it is repeated with waveforms can depend on timing or on the order of events.

Keep `regression.json` and `results.jsonl` together in the original run directory. The reader refuses a symbolic link in place of either file because it could associate another run's attempts with the wrong logs. You can select a link to the entire directory inside the same workspace folder. If you see `STALE_REFERENCE` while opening a regression, wait for the files to finish updating and choose **Reopen Results**.

**From a failed attempt to its cause.** Point to an attempt in **Regression**. [This example](docs/example/attempt/nightly) has a test that fails with seed 2 and a diagnostic rerun that wrote a waveform.

| Action | What opens |
|---|---|
| **Preview Attempt Log** | `output.log`, which holds the words of the runner, and below it the log of the simulation, such as `out/run.log`. If there are several, choose one |
| **Go to Source** | The line that the first error names. The action appears when the error has the form `UVM_ERROR file(line) @ time:` or `file:line:`, or when the regression recorded a file and line from the simulator |
| **Open Attempt Result** | The `result.json` that kirimasim wrote for the attempt. **Runs** shows the verdict of the regression with it, because a simulator does not count the errors that a testbench only prints |
| **Open Waveform in Surfer…** | A waveform of the attempt or of its diagnostic rerun, with the cursor at the first error if its time is known |
| **Rerun Failed Attempt…** | A new regression that [repeats the failure](#running-a-failed-attempt-again) with the same seed and with waveforms |

![Regression lists three attempts of t_fifo, and seed 2 failed twice. Runs shows the result.json of the first failure with the words judged fail in the regression. In the log preview, output.log says FAIL and quotes the first UVM_ERROR message. Below it, run.log shows the messages of the simulation, with the error at line 19 of tb/fifo_tb.sv and time 405000.](docs/images/v1-attempt-files.png)

The regression records no hash of these files, so they show the current state. A source opens in a read-only tab marked `provenance unverified`, and its line may have moved since the attempt. If several files fit the name, such as the original and a modified copy, choose the one that was used. A file outside the workspace folder is not opened.

For a waveform, the dialog shows the time of the first error, the attempt that reported it, and whether it comes from the simulator or from the text of a UVM message. **Open in Surfer** moves the cursor there, and **Select Signals…** suggests the same tick. If the time or the time unit is unknown, only the file opens.

A log preview shows up to the first 96 KiB of each file in a read-only tab. The reader requires a unique directory inside the regression and a regular file within the size limit. It refuses symbolic links. Check the line number in `results.jsonl` above the preview. The extension cannot confirm that a log still contains the original output. The first example omits logs.

Two attempts can share a directory even when their paths differ in case or Unicode spelling. If the host resolves both names to one directory, **Regression** keeps both verdicts and withholds the ambiguous log.

If **Preview Attempt Log** reports a shared file, check whether the named log is a hard link to another attempt’s log, `regression.json` or `results.jsonl`. The verdicts stay visible. Restore each attempt’s original log as a separate file and preview it again.

Editing or replacing a log expires its previews. If the reader detects a change during a read, it also withholds the new preview. Other attempts stay available. Once the file is stable and you have saved or reverted any edits, choose **Preview Attempt Log** again. If either regression input changes, reopen the regression. Common credential assignments and passwords in URLs are masked for display. Other private information may remain. Recorded commands are for display only.

### Running a regression

**▶ Run Regression…** in the title of **Regression** runs a verification plan with `kirimasim-regress` and opens the result. The command is also in the Command Palette. Set `kirimasim.regressPath` on the workspace host to the absolute path of a trusted executable, or leave it empty to search absolute directories on `PATH`.

![The confirmation before a regression runs. It names the workspace folder, the host, the executable, the plan plan.toml, all 2 tests with 3 runs, the script tb/run.py, the root of the plan, the arguments with --wave-rerun, the new output directory and the time limit of 14400 seconds. Behind it, the view Regression shows an earlier regression.](docs/images/v1-regression-run.png)

The folder, the host and the executable in this picture are examples.

1. Select the plan, a `.toml`, `.json`, `.xlsx` or `.csv` file in the workspace folder. To try it without a simulator, use [plan.toml](test/fixtures/rerun/plan.toml) with its folder `tb`.
2. Choose **All Tests**, the tests with one tag, such as `smoke`, or **Choose Tests…**.
3. Choose the options. **Repeat each failure once with waveforms** is already selected.
4. Check the dialog. It names the plan, the tests, the number of runs, the scripts and simulators, the root of the plan and the full command. Then choose **Run**.

The notification counts the runs that have ended and those that did not pass. The regression opens from `runs/<id>/regression/` at the end, and also after **Cancel**, with the attempts that ended before. Its row in **Regression** names the plan and the selected tests or tag. From a failure, continue [to its cause](#viewing-a-saved-regression-v1) or [run it again](#running-a-failed-attempt-again).

| Option | Argument of kirimasim-regress |
|---|---|
| Repeat each failure once with waveforms | `--wave-rerun`. The plan says with `wave_arg` how a test writes them |
| Collect coverage and check the goals of the plan | `--coverage` |
| Draw new seeds for tests with a number of seeds | `--random-seeds`. The result records them, so a failure can be repeated |

- **The root of the plan** is the folder that its paths start from. The extension takes the nearest folder, from the plan upwards, that has all scripts of the plan. If there is none, it asks. The dialog names the scripts that are missing.
- **Workbooks and CSV files** are read by kirimasim-regress only. The extension shows no names of tests for them and runs all tests. For a CSV plan the dialog also names the files beside it that kirimasim-regress reads with it, such as `builds.csv`. For a choice, make a TOML copy with `kirimasim-regress plan export`. If the workbook is not directly in the workspace folder, the extension asks for the root.
- The plan decides which programs start, and they run with your permissions. Run only plans that you trust. The configuration files of kirimasim-regress apply too.
- The jobs find their simulator as they do in a terminal, by the plan, those configuration files and the environment of VS Code. `kirimasim.executablePath` is not handed to them.
- `kirimasim.regressionTimeoutSeconds` limits the whole regression, to four hours by default. The time limit of each test is in the plan.
- **In a project of the UVM template**, the plan `vplan/<name>_items.toml` can run its simulations this way, for example those with the tag `smoke`. Fetch the UVM release first with `python3 scripts/dv.py fetch-uvm`. The tests of the runner `evidence.py` need merged coverage. For them, and for the summary of the template, [run the regression of the project](#running-the-regression-of-a-uvm-project) instead.

### Running the regression of a UVM project

**▶ Run UVM Regression…** in the title of **Project** runs `scripts/dv.py regress` of a project made from the [UVM template](docs/uvm.md), and opens its summary. The command is also in the Command Palette. It is the same command as in a terminal, so the verdicts are the same.

1. Open the project itself as the workspace folder, the folder that contains `scripts/dv.py` and `vplan/`. [**Open UVM Project**](docs/uvm.md#open-an-existing-project) does this.
2. Choose the tests by a tag of the item table. `smoke` comes first. `nightly` stands for the functional tests with new seeds, followed by the evidence and the formal checks. It is offered if the table has tests for all three.
3. Choose the options. **Repeat each failure once with waveforms** is already selected if the item table says how a test writes them.
4. Check the dialog. It names the item table, the tag, the number of runs, the scripts and simulators, and the full command. Then choose **Run**.

| Option | Argument of `dv.py regress` |
|---|---|
| Repeat each failure once with waveforms | `--wave-rerun`, for the simulations |
| Judge the items that rest on assertions and coverage | `--evidence`. It needs the runs of every functional test, so choose the tag `functional` |
| Judge the items that rest on formal checks | `--formal`. It needs kirimasim-formal-native and kirimasim-formal |

`dv.py` first builds the testbenches in `build/`. The notification then counts the runs that have ended in all parts and those that did not pass. At the end, `runs/<id>/regression/` opens with its parts `sim`, `evidence` and `formal`, and **Runs** shows the verdicts of the items and the merged coverage. From a failure, continue [to its cause](#viewing-a-saved-regression-v1).

- **The tools** are those that `dv.py` finds: `KIRIMASIM` or `kirimasim` on `PATH`, and the other repositories in the folder that `KIRIMA_TOOLS` names. Set these variables in the profile of your shell and restart VS Code. The paths in the settings of the extension do not apply.
- **Python** is the one of the user setting `kirimasim.pythonPath`, or `python3` on `PATH`. It needs the packages in `requirements.txt` of the project. The Python of a virtual environment works.
- Before the first run, fetch the UVM release with `python3 scripts/dv.py fetch-uvm`. `python3 scripts/dv.py doctor` names what is missing.
- **Cancel** ends the running simulations. `dv.py` writes its summary last, so none is opened then. Open `runs/<id>/regression/sim` to see what had ended.
- `dv.py` and the item table decide which programs start, and they run with your permissions. Run only projects that you trust.
- `kirimasim.regressionTimeoutSeconds` limits the whole run, to four hours by default.
- `--jobs`, `--master-seed`, `--uvm` and `--sync-random` are left to the terminal. The [result opens](#viewing-a-saved-regression-v1) here all the same.

### Running a failed attempt again

**Rerun Failed Attempt…** on an attempt in **Regression** repeats a failure with the same seed and, if it fails again, once more with waveforms. After a fix, the same action shows whether the test passes. The extension starts `kirimasim-regress` for this. Set `kirimasim.regressPath` on the workspace host to the absolute path of a trusted executable, or leave it empty to search absolute directories on `PATH`.

![Regression shows two regressions. In nightly, order with seed 7 failed, and the last of the four icons on this row repeats it. Below, the new regression is described as repeats nightly. It has two failed attempts of seed 7, and the second is a diagnostic rerun. Its log shows the same UVM_ERROR message.](docs/images/v1-regression-rerun.png)

1. Point to a failed attempt and choose **Rerun Failed Attempt…**. The action appears when the test failed, ended with an error or a timeout, or was interrupted, and the regression still has its `plan.json`.
2. Check the dialog. It names the regression, the test, the seeds, the script or build that the plan starts, and the full command. If the regression does not say where the files of its plan are, choose that folder first.
3. Choose **Run**. The result opens as a new regression in `runs/<id>/regression/`, and the details of the attempt with waveforms open too. The first regression does not change and stays in the view.

| Result | What you see |
|---|---|
| The failure came back | Attempts 1 and 2 of the seed. Attempt 2 was started with waveforms. Continue with **Open Waveform in Surfer…** |
| The test passes now | Attempt 1 only. There is no waveform, because nothing failed |
| You stopped the run | **Unfinished** and **Interrupted**, with the attempts that ended before |

- `kirimasim-regress` has no option for a single seed, so **every failed seed of the test runs again**. The dialog lists them.
- The plan saved with the regression applies, not the plan file of today. The RTL, the scripts and the settings files are those on disk now.
- The plan decides which programs start, and they run with your permissions. Repeat only regressions that you trust.
- A regression of the UVM template with `--uvm kirima` or `--sync-random` runs again with the same options. The dialog shows them as environment variables. They come from the `run.json` of a simulation in that regression.
- `kirimasim.runTimeoutSeconds` covers the whole rerun. Raise it for long tests.
- After **Cancel**, `kirimasim-regress` ends its jobs one after the other, each with a grace period of 10 seconds by default. Wait for the notification.
- In a regression of the UVM template, the attempts of the part `evidence` cannot run again this way. The reruns of `sim` write waveforms if the field `wave_arg` of the item table is `--waves`, as in templates from [`364f9b1`](https://github.com/kurochan001/kirimasim-uvm-template/commit/364f9b1) on.

## Documents

[Open-source tools and approved uses](docs/OPEN_SOURCE_TOOLS.md)

Every document is in English and Japanese. The English version is authoritative; where the two differ, follow the English version.

| Document | Contents |
| --- | --- |
| [Reference](docs/reference.md) | Commands, settings, output files, messages and the features by host |
| [Troubleshooting](docs/troubleshooting.md) | What the marks and messages on the screen mean, and what to do next |
| [Changelog](CHANGELOG.md) | What each release contains |
| [Page in VS Code](docs/extension-page.md) | The short description that the installed extension shows |
| [UVM project guide](docs/uvm.md) | Folder selection, preview, creation, reopening and the separate U0–U9 plan |
| [Lint in SystemVerilog source](docs/lint.md) | Check a saved report and see the expression, evidence and examples in the editor |
| [SPICE support plan](docs/spice.md) | Analog schematics, cross-probing, drawing, waveforms and run control with kirimaspice, in the stages S0–S7, and which of them are done |
| [Result of S0](docs/spice-s0.md) | What the SPICE prototype measured: drawings, live waveforms and pauses |
| [Requirements and behavior specification](docs/spec.md) | Use cases, views, commands, structure, development order |
| [Interfaces and integration specification](docs/interfaces.md) | Versions referred to, how to read the JSON, the protocol with the Python service, mapping of signals and time |
| [Acceptance tests](docs/acceptance.md) | The FSM example, normal and abnormal cases, tests on WSL and SSH |
| [Glossary](docs/glossary.md) | Terms for stages, VS Code, the protocol, provenance, simulation, formal verification, UNR and regression tests |
| [FAQ](docs/faq.md) | Reading verdicts, input files, environments and safety, contributing |
| [Diagrams](docs/diagrams/README.md) | The SVG figures used in these documents, and how to maintain them |
| [Development handoff](HANDOFF.md) | Current branch, verification results, open tasks and known limitations |
| [Development history](docs/history.md) | The original plan and the verification record of each change |

## The kirimasim series

The extension uses the files and commands published by each project. Each project maintains its own contracts.

![The repositories on the left write the files in the middle, which the extension on the right reads. From kirimasim it reads kirimasim.result/1 and kirimasim.coverage/1 in V0, and kirimasim.introspect/1 from inspect in V1. From kirimasim-formal it reads kirimasim-formal/1 with VCD evidence, and from kirimasim-formal-native kirimasim-formal/1 with an inline trace, both in V0; kirimasim-formal-tests defines the shared result format of the two checkers. From kirimasim-unr it reads the scan run directory, manifest.json and three files, in V0, and a saved analyze run directory with its evidence in V2. From kirimasim-regress it reads regression.json and results.jsonl in V1. From kirimasim-uvm-template it reads the create/1 preview and result of New UVM Project, in U2. In V2 the extension opens a local Surfer through its own viewer helper; the WCP client of P13 comes later. The extension only reads these files and never rewrites them.](docs/diagrams/related-repositories.svg)

| Repository | Relation to this extension |
| --- | --- |
| [kirimasim](https://github.com/kurochan001/kirimasim) | The SystemVerilog simulator. V0 reads its result file (`--result`) and coverage (`--coverage`); from V1 the extension also handles `inspect` and runs |
| [kirimasim-formal](https://github.com/kurochan001/kirimasim-formal) | A fork of InFormal. The extension reads its verdicts and the witnesses and counterexamples in VCD |
| [kirimasim-formal-native](https://github.com/kurochan001/kirimasim-formal-native) | A separate checker built on slang and Z3. The extension reads its verdicts and the `trace` inside its report |
| [kirimasim-formal-tests](https://github.com/kurochan001/kirimasim-formal-tests) | The shared specification and tests of the two checkers. The format of formal results follows it |
| [kirimasim-unr](https://github.com/kurochan001/kirimasim-unr) | Classifies missed coverage points. The extension opens saved U0 scans and runs [`scan` on a matching plan](#scanning-a-unr-plan-v1) |
| [kirimasim-uvm-template](https://github.com/kurochan001/kirimasim-uvm-template) | Owns `dv.py create` and the `create/1` contract for [New UVM Project](#new-uvm-project) |
| [kirimasim-regress](https://github.com/kurochan001/kirimasim-regress) | The regression tool. From V1 the extension reads saved regression results |
| [kirimaspice](https://github.com/kurochan001/kirimaspice) | The SPICE simulator. Its command `inspect` reports the circuit for the [schematic of a netlist](#drawing-a-spice-netlist-s2). The [SPICE support plan](docs/spice.md) covers the rest |

The documents refer to the [P13 waveform integration plan](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/notes/p13-waveform-viewer-plan.md) and the [P14 integrated debugging plan](https://github.com/kurochan001/kirimasim/blob/bfe2f374c50ce29c0481895ee8991ff6bfa343af/docs/notes/p14-integrated-debug-plan.md) of the main project. The versions referred to for each repository are listed in [section 1 of the interfaces](docs/interfaces.md#1-versions-referred-to).

## License

kirimasim-vscode is licensed under the Apache License 2.0 with LLVM Exceptions (`Apache-2.0 WITH LLVM-exception`), the same license as kirimasim, as P14 of the main project proposes. See the [canonical LICENSE](LICENSE), the [reading copy](LICENSE.md) and the [Japanese reference translation](LICENSE.ja.md). Files without a separate notice are under this license.

The reader service uses only the Python standard library. The extension needs one npm package at run time, [elkjs](https://github.com/kieler/elkjs) 0.12.2, which places the nodes of schematics. It is used unmodified under the Eclipse Public License 2.0 (EPL-2.0) and stays in its own files under `node_modules/elkjs`, together with its license text. Its source code is available from the linked repository. The development packages used for building and testing are TypeScript 5.9 (Apache-2.0), `@types/vscode` 1.90 and `@types/node` 20 (MIT), and `undici-types`, required by `@types/node` (MIT).
