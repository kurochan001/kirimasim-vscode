# kirimasim for VS Code

[日本語](extension-page.ja.md) · [Full guide](../README.md) · [Troubleshooting](troubleshooting.md) · [FAQ](faq.md) · [Changelog](../CHANGELOG.md)

Run SystemVerilog simulations with [kirimasim](https://github.com/kurochan001/kirimasim) and look into the results without leaving VS Code. Compare what simulation missed with what formal verification reached, open the RTL behind a count, and draw a module as a schematic.

**Review saved SystemVerilog lint results.** In the development build, choose **Open Lint Report…** for a report and an independent selection, or **Open Lint Gate…** for a [pre-regression gate folder](lint.md#open-a-pre-regression-lint-gate). **Problems** also covers unopened files. **Show Lint Findings…** includes waiver details. No lint installation is required. The v0.1.0 release predates these commands.

For analog circuits, use [kirimaspice v0.0.5](https://github.com/kurochan001/kirimaspice/releases/tag/v0.0.5). [Build it from source](https://github.com/kurochan001/kirimaspice/blob/v0.0.5/README.md#building) on the workspace host and set `kirimasim.spicePath` to its executable. Open a trusted `.sp` file, then choose **Open SPICE Schematic** or **Run SPICE Netlist…**. The first [extension release, v0.1.0](https://github.com/kurochan001/kirimasim-vscode/releases/tag/v0.1.0), predates these commands. [Build the extension from main](../README.md#building-and-testing) to try them.

The extension compares results only after it has checked that they come from the same design. It never shows an undecided result as proven. Saved results are read-only, and each run writes to a new directory.

![A schematic beside the Design view, which lists the module accumulator with its children link, front, half[0].add and half[1].add. The ports take, raw, clk and clear enter on the left, and busy, held, high and low leave on the right.](images/v3-schematic.png)

## What you can do

| Task | Also needs |
| --- | --- |
| [Open and compare saved results](../README.md#using-v0) of simulation, formal verification, UNR and regressions | Nothing |
| [Show saved lint findings](lint.md) in editable SystemVerilog source | A kirima-lint report and an independent selection |
| [Check a pre-regression lint decision](lint.md#open-a-pre-regression-lint-gate) | A folder with `report.json` and `selected.json` containing the report digest and exit code |
| [Run a simulation](../README.md#running-kirimasim-v1), view its coverage and open the RTL behind a count | kirimasim |
| [Inspect a design](../README.md#viewing-a-saved-design-v1) and [draw schematics](../README.md#drawing-a-schematic-v3) | kirimasim 0.7.4 or later |
| [Draw the circuit of a SPICE netlist](../README.md#drawing-a-spice-netlist-s2) beside the text | [kirimaspice](https://github.com/kurochan001/kirimaspice) 0.0.4 or later |
| [Run a SPICE netlist](../README.md#running-a-spice-netlist-s1) and look at its waveforms | kirimaspice 0.0.4 or later |
| [Edit the netlist](../README.md#editing-the-netlist-s7b), [pause](../README.md#pausing-and-watching-a-run-s3) or [change settings](../README.md#changing-settings-during-a-run-s4) during a transient | kirimaspice 0.0.5 or later |
| View measures and [transistor operating values](../README.md#values-on-the-schematic-s5), record missing signals or locate unsettled nodes after a failure | kirimaspice 0.0.5 or later |
| [Retry the same step](../README.md#retrying-a-failed-step-t50) after changing a Newton setting | A build of kirimaspice with `retryStep/1`, added after v0.0.5 |
| [Open a waveform](../README.md#opening-a-waveform-in-surfer-v2) at a signal and a time | Surfer 0.7.0 and a local folder |
| [Create a UVM project](../README.md#new-uvm-project) | Git and a clone of [kirimasim-uvm-template](https://github.com/kurochan001/kirimasim-uvm-template) |
| [Run formal verification](../README.md#running-formal-verification-v1) | [kirimasim-formal-native](https://github.com/kurochan001/kirimasim-formal-native) or [kirimasim-formal](https://github.com/kurochan001/kirimasim-formal) |
| [Scan a UNR plan](../README.md#scanning-a-unr-plan-v1) | [kirimasim-unr](https://github.com/kurochan001/kirimasim-unr) |
| [Run a regression](../README.md#running-a-regression) from a verification plan, and [repeat a failed attempt](../README.md#running-a-failed-attempt-again) | [kirimasim-regress](https://github.com/kurochan001/kirimasim-regress) |
| [Run the regression of a UVM project](../README.md#running-the-regression-of-a-uvm-project), with merged coverage | The tools that the project names, kirimasim and kirimasim-regress among them |

The formal checkers, kirimasim-unr and kirimasim-regress have no releases yet. Follow the instructions in their repositories.

## Requirements

- Desktop VS Code 1.90 or later.
- Linux, macOS, or Windows with WSL2. Native Windows and VS Code in a browser are [not supported](faq.md#where-can-i-use-it).
- Python 3.12 or later on the host of the files. Set `kirimasim.pythonPath` if `python3` on `PATH` is older.

## First steps

1. Open a folder you trust. In Restricted Mode the extension starts neither Python nor any tool.
2. Open **Kirimasim** in the Activity Bar.
3. Choose **Open Results…** in **Runs** and select a saved result. The [example files](example) in the repository need no simulator.
4. To run simulations, set `kirimasim.executablePath` in the user settings to a [kirimasim](https://github.com/kurochan001/kirimasim/releases) that you trust, and choose **▶ Run Simulation…**.

A package installed from a file is not updated automatically. New versions appear on the [releases page](https://github.com/kurochan001/kirimasim-vscode/releases).

## License

Apache License 2.0 with LLVM Exceptions. The package contains [elkjs](https://github.com/kieler/elkjs/tree/0.12.2) 0.12.2, unmodified and in its own files, under the Eclipse Public License 2.0. Its source code is available from the linked repository. See [the full text about licenses](../README.md#license).
