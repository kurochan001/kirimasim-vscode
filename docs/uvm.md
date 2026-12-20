# New UVM Project

[日本語](uvm.ja.md) · [README](../README.md) · [Requirements](spec.md#uvm-projects) · [Interfaces](interfaces.md#uvm-create1) · [Acceptance](acceptance.md#uvm-project-integration)

## Before you start

Open a trusted **parent folder** in desktop VS Code. For example, open `/work/verification` and create `my_dma` below it. Keep the template in a separate Git clone such as `/tools/kirimasim-uvm-template`. No simulator, waveform viewer or network connection is needed to create the project.

Use Python 3.12 or later and Git on the workspace host. Install a trusted [template](https://github.com/kurochan001/kirimasim-uvm-template) with `scripts/dv.py create` and `schemas/create-1.schema.json`. The generator reads committed files from Git. Review the code in the working tree too, since that is the Python code you run. The extension never downloads or updates a template.

In **User Settings** on that host, you can set the following paths. Use **Remote** settings in a WSL2 or Remote SSH window. The default Python is `python3` on the host PATH. Leave the template path blank to select the clone in the form. Project commands ignore paths in workspace and folder settings.

```json
{
  "kirimasim.uvmTemplate.path": "/tools/kirimasim-uvm-template",
  "kirimasim.pythonPath": "/usr/bin/python3"
}
```

## Create and open

1. In **Kirimasim → Project**, choose **New UVM Project**. The same command is in the Command Palette. In a multi-root window, choose the root first.
2. Enter **Project Name** such as `my_dma` and choose the existing **Location** inside that root. Start with a lowercase ASCII letter, then use lowercase letters, digits or underscores. The template checks additional restrictions. Select **Template Path** if prompted. After success, the location is remembered per root and the selected clone is reused in this workspace when no user path is set.
3. To accept the defaults, select **Review Preview Command**. To change an option, select its row first. **Copyright** is an optional single line. **Initialize Git Repository** defaults to off. Turn it on for a new repository if the project's checks will need Git. The generator does not stage, commit or push. **Open in New Window** defaults to on.
4. Verify the host, workspace, template, interpreter, script and arguments before choosing **Run Preview**. Even the preview executes code from the clone. Close the dialog to cancel.
5. Read **Template Revision**, the output, file and directory counts, warnings and options. The revision comes from the template and is read-only. Select **Create Project** only if these match your intent. If the plan changes, review a new preview. If the destination exists, change the name or location.
6. During either call, use **Cancel** on the progress notification. Wait for the outcome. If publication finished first, the project remains available. After a lost connection or forced stop inspect the location before retrying. The extension never deletes the output or leftover temporary folders.

To revisit a project, choose **Open UVM Project** and select its directory in the chosen root. The extension reads `project.toml` and opens the folder in a new window. A template or an unrelated folder is refused. Opening a folder grants no trust and starts no simulation, regression or setup.

## Getting Started

The Project view in the creating window links to the following files. It can restore the last project's links in a trusted window opened on that project. Links are checked against the generated files. The two title buttons remain available.

| Action | Where to start |
| --- | --- |
| README | Review the generated project instructions |
| DUT specification (Word) | Fill in the specification. On a local host the command opens the system application. On a remote host it reveals the file in Explorer |
| Build the verification environment | Follow the guide returned by the template |
| Write the verification plan | Step 5 of that guide |
| Prepare the verification item table | Step 4 of that guide |

If a step heading changes, open the guide and use its table of contents. The project view does not generate a plan or a workbook.

## UVM integration plan

This track leaves V0–V4 and UNR U0 unchanged. The [template plan](https://github.com/kurochan001/kirimasim-uvm-template/blob/main/docs/integration/PLAN.md) and its [CLI contract](https://github.com/kurochan001/kirimasim-uvm-template/blob/main/docs/integration/vscode.md) govern the integration. Each repository owns its own approvals.

| Step | Work | Scope here |
| --- | --- | --- |
| U0 | CLI and JSON interface | Consume and test version 1 |
| U1 | Implement `dv.py create` | Template repository |
| U2 | VS Code New UVM Project and Open UVM Project | Implemented in source |
| U3 | Integration with a real template | Opt-in tests, environment checks remain |
| U4 | Manage template versions | Future |
| U5 | UVM Project Wizard | Future |
| U6 | Generate DUT-specific UVM code | Future |
| U7 | Integrate kirimasim inspect | Future |
| U8 | Run smoke tests and regressions from the GUI | Future |
| U9 | Connect verification plans, coverage and sign-off | Future |
