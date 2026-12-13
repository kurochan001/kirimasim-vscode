# kirimasim-vscode development handoff

[日本語](HANDOFF.ja.md) · [README](README.md) · [Specification](docs/spec.md) · [Glossary](docs/glossary.md) · [FAQ](docs/faq.md)

2026-12-14 · For Claude Code

Start by reading the [specification](docs/spec.md), the [interfaces](docs/interfaces.md) and the [acceptance tests](docs/acceptance.md). Draft specification 0.2 comes with fixed simulation, formal and UNR data and a [Python check](tests/test_examples.py). The extension and the reader service are not implemented yet.

## First work

The first goal of V0 is to open the [formal example](docs/example/report.json) with `kirimasim.openResults` and show the overall undecided result together with the witness of `cp_10`. This can be started without a schematic or a checker.

1. Run `python3 tests/test_examples.py` at the root and confirm that the inputs, the UNR hashes and the exchange example are consistent. Prototype a TypeScript Workspace Extension and a result reader service that runs on the Python 3.12 standard library. Record why the minimum VS Code version and the Python version were chosen.
2. Confirm the features with `hello`, and implement `results.open`, `results.list`, `results.detail` and `results.close`. Automate T01, T04, T08, T11, T22, T23, T27 and T33 first. Reproduce the IPC-01 exchange example against the service, taking run IDs and cursors from the responses.
3. Add Runs and Formal to the Tree View. Do not guess exit codes or source positions that the results do not contain. Show `trace` as a table of samples.
4. Extend to simulation results and `directives`, the fork's VCD references, and UNR's completion record with its three files. Use UI-09 to lay the three kinds side by side, and confirm that `MISS` and a witness can coexist and that missing evidence or provenance is not filled in.
5. Run the V0 tests that apply, and record the OS, tool versions, procedure and unconfirmed points in the README and in this file. Present as available only the features that can actually be provided.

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

## Boundaries and future work

- The initial version concentrates on viewing existing reports. Starting the service never runs simulation, formal verification or UNR analysis.
- From V1, the scope extends to running, hierarchy, bin and code coverage, and regression. For the versions in which static queries of P8 M1 and lines and branches of P12 are available in the main project, see the [versions referred to](docs/interfaces.md#1-versions-referred-to). Keep runs for U0 scan separate from runs for waveform and code instrumentation.
- P13 is the Surfer integration and P14 the integrated debugging proposal. V0 of this repository and M0 of P14 in the main project are separate pieces of work. Do not assume that the design DB or the Python service described in P14 already exist.
- Do not put non-public RTL, users' absolute paths, credentials, or logs and waveforms from real projects into test data. The license is `Apache-2.0 WITH LLVM-exception`, the same as kirimasim; check that every dependency is compatible with it before taking it in. Publication and the choice of dependency packages are not decided yet.
- Every document comes in English (`X.md`) and Japanese (`X.ja.md`), and the English version is authoritative. Change both in the same commit, and follow the [glossary](docs/glossary.md) for terms. `tests/test_examples.py` checks that the IPC-01 exchange example is identical in both versions of the interfaces.
