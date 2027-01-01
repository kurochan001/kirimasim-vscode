# Approved open-source tools and uses for kirimasim-vscode

[日本語](OPEN_SOURCE_TOOLS.ja.md) · [README](../README.md) · [AI policy](../AI_POLICY.md)

The extension launches commands and displays their results. Trace every verdict to the original run. Check workspace trust, command arguments and data destinations before execution.

The table distinguishes minimum requirements (≥), pinned versions and examples of tested configurations. Use each tool only for the purpose shown.

| Tool | Approved use | Conditions and limits | Evidence |
| --- | --- | --- | --- |
| kirimasim, kirimaspice | Inspect designs, draw schematics and launch simulations. | Distinguish `kirimaspice inspect` from a solver run. Record the executable and inputs. | [Reference](reference.md) |
| kirimasim-formal, kirimasim-formal-native, kirimasim-unr | Launch formal checks or a U0 scan and display reports. | Retain checker assumptions and depth. A coverage scan alone cannot establish unreachability. | [Reference](reference.md) |
| kirimasim-regress, kirimasim-uvm-template, Surfer | Run plans and UVM tasks and open VCD or FST files. | Confirm commands against the selected project and match the waveform to the original attempt. | [Reference](reference.md) |
| Node.js, npm, TypeScript, Python ≥ 3.12 | Compile the extension and run checks with sample designs. | Use the Node.js ranges declared by the package. Keep private workspaces out of test fixtures and screenshots. | [package.json](../package.json) · [check-macos.sh](../scripts/check-macos.sh) |

## Other uses and source access

For an unlisted tool or a different use, [ask the maintainers](https://github.com/kurochan001/kirimasim-vscode/issues/new/choose) first. Include the name, version, purpose and proposed evidence. Prior use in CI does not qualify a result as an expected value.

Running a tool grants no permission to inspect or port its source. Keep GPL or LGPL source out of implementation sessions. Follow the [commercial EDA restrictions and approval process](../AI_POLICY.md).
