# New UVM Project

[日本語](uvm.ja.md) · [README](../README.md) · [Requirements](spec.md#uvm-projects) · [Interfaces](interfaces.md#uvm-create1) · [Acceptance](acceptance.md#uvm-project-integration)

Create `my_dma` from a local template, check the proposed output, then open the generated guide. You can do this without a simulator or a network connection. If you already have a project, skip to [reopening it](#open-an-existing-project).

[Preparation](#before-you-start) · [Create](#create-and-open) · [First documents](#getting-started) · [Troubleshooting](#troubleshooting) · [U0–U9](#uvm-integration-plan)

## Before you start

If you are [running from source](../README.md#building-and-testing), press **F5** to launch **Run Extension**. The new window opens `docs/example`. In **that window**, use **File → Add Folder to Workspace…** to add a separate parent folder you trust, such as `/work/verification`. Select this root when prompted. Leave `my_dma` for the extension to create.

![Choose the existing clone /tools/kirimasim-uvm-template as Template Path and the trusted parent /work/verification as Location. With Project Name my_dma, creation adds /work/verification/my_dma. Select this new folder to reopen the project.](diagrams/uvm-folders.svg)

Use **desktop VS Code**, Python 3.12 or later, Git and a trusted [kirimasim-uvm-template](https://github.com/kurochan001/kirimasim-uvm-template) Git clone with `scripts/dv.py create` and `schemas/create-1.schema.json`. The generator reads project files from the Git commit. Review the working tree as well, since the preview executes its Python code. The extension never downloads or updates a template.

| Window | Where to put Python, Git, the clone and the destination | Where to set paths |
| --- | --- | --- |
| Local Linux or macOS | On the machine running VS Code | User settings |
| Windows 11 with WSL2 | In the Linux distribution opened in VS Code | Remote settings for that distribution |
| Remote SSH | On the connected host | Remote settings for that host |

The [integration checks](acceptance.md#uvm-project-integration) used template `78a6571addd3654e99273e132e74ce52552499f8` on [macOS](history.md#macos-integration-checks) and [Windows 11 with WSL2](history.md#wsl2-checks-after-the-integration). Earlier checks covered [local Ubuntu](history.md#uvm-projects-in-multiple-roots-t21-t35) and [Remote SSH](history.md#remote-ssh-with-kirimasim-071-and-the-uvm-template). This revision identifies the test data. The preview shows the revision of your clone. Open a real folder on one of the hosts above. Native Windows, virtual workspaces and empty windows cannot create a project.

**Optional settings.** Leave the template path empty to choose the clone on first use. Python defaults to `python3` on the workspace host's PATH. Set an absolute path if that command selects an older Python. Replace these example paths with your own. Project commands ignore workspace and folder overrides.

```json
{
  "kirimasim.uvmTemplate.path": "/tools/kirimasim-uvm-template",
  "kirimasim.pythonPath": "/opt/python/bin/python3"
}
```

## Create and open

### 1. Choose a name and location

In the Activity Bar, open **Kirimasim → Project → New UVM Project**. You can also run **Kirimasim: New UVM Project** from the Command Palette. If several workspace folders are open, choose one. Enter the name, pick the existing parent, then select the clone if prompted.

![The Kirimasim Project view shows New UVM Project and Open UVM Project. With my_dma selected, the first row shows the destination ending in verification/my_dma. Git initialization is off and opening a new window is on.](images/uvm-project.png)

*The screenshot uses a temporary workspace. The first row shows the full destination. Select any other row to edit it or toggle its value.*

| Setting | Example or default | What to check |
| --- | --- | --- |
| Project Name | `my_dma` | Match `[a-z][a-z0-9_]*`. Start with a lowercase ASCII letter. Avoid `MyDMA`, `2dma` and `my-dma`. The template also checks reserved names |
| Location | `/work/verification` | Choose an existing folder in the selected root, outside the clone and without symlinks. The extension appends `/my_dma` |
| Template Path | `/tools/kirimasim-uvm-template` | Select the clone root containing `scripts/` and `schemas/` |
| Copyright | Empty | If supplied, use a single line without backquotes |
| Initialize Git Repository | Off | Enable this to create an empty Git repository in the new project. Nothing is staged, committed or pushed |
| Open in New Window | On | Turn it off to stay in the parent window, as in the confirmation below |
| Template Revision | Read-only | Appears after the preview. It identifies the template commit used to prepare the project |

After successful creation, the folder picker starts at the last location for that root. With no user path set, the extension can reuse a clone selected in this workspace.

### 2. Review the two confirmations

Select **Review Preview Command**. Check the following before accepting each dialog. Closing either dialog cancels the operation.

| Button | Check before clicking | What happens |
| --- | --- | --- |
| **Run Preview** | Host, workspace folder, clone, Python, script path, script SHA-256 and arguments | Runs the clone's `dv.py create --json` to calculate the plan. The project folder is created only after the next confirmation |
| **Create Project** | Project name, absolute destination, revision, counts, options and warnings | Runs the approved command with `--apply --expect-plan-id` and the returned plan ID. A different plan requires another preview |

![Bottom of the creation dialog with template revision 78a6571, 259 files, 47 subdirectories, both switches off, no warnings, the plan ID, Cancel and Create Project.](images/uvm-preview.png)

*Lower part of the second dialog. The [tested revision](history.md#uvm-project-walkthrough) produced 259 files in 47 subdirectories. Counts can change between revisions. In this example we switched off **Open in New Window** to keep the parent in view.*

Use **Cancel** on the progress notification to stop a running preview or creation. Wait for the outcome. If creation finished first, the project remains available. The extension never deletes existing files or leftover temporary folders.

## Getting Started

In the window where you created the project, **Project** lists the documents for the latest project in each workspace folder. If you create `shared_dma` in both `a` and `b`, look for `a / shared_dma` and `b / shared_dma`. Hover over a link to check the full file path. Creating another project in `b` or removing `b` leaves the links for `a` in place.

Only the most recently created project can restore its links across windows. On the same host, open the generated folder itself or add it as a workspace folder. The links appear once the workspace is trusted. Restoring them does not run the template.

![The five Project links for my_dma. Selecting Prepare the verification item table opens the heading Step 4 in building.md.](images/uvm-guide.png)

| Action in Project | Example for `my_dma` | What to do |
| --- | --- | --- |
| README | `README.md` | Check the setup instructions |
| DUT specification (Word) | `docs/dut/my_dma_spec.docx` | Fill in the specification. Locally this opens the system application. A remote window reveals the file in Explorer. If you open a file in WSL2 from Windows, choose **Enable Editing** in Word first |
| Build the verification environment | `docs/guide/building.md` | Follow the guide from the beginning |
| Prepare the verification item table | Step 4 of the guide | List the checks derived from the DUT specification |
| Write the verification plan | Step 5 of the guide | Plan how to verify those items |

The screenshot shows the English guide. For the Japanese version, follow **日本語** at the top of the guide or open `docs/guide/building.ja.md` in the generated project. Look for 段階 4 or 段階 5.

These paths are examples. The extension uses the files reported by the template and checks that each one exists. If a heading changes, use the guide's table of contents. The last two commands open instructions. Generating a plan or workbook is a separate task.

## Open an existing project

Choose **Kirimasim → Project → Open UVM Project** and select `/work/verification/my_dma` inside the chosen workspace root. Select the folder containing `project.toml`. The extension checks the project schema, name and `role = "project"`, then opens a new window. The template itself cannot be opened as a project.

When the welcome buttons have been replaced by links, point to the **Project** title and use the folder icon, or run **Kirimasim: Open UVM Project** from the Command Palette. Opening the folder grants no trust and starts no simulation, regression or setup.

## Troubleshooting

| Symptom | Next step |
| --- | --- |
| The command is disabled or only a trust message appears | Open a real folder on a supported host. Review its contents before granting trust |
| Python or Git is missing | Check `python3 --version` and `git --version` in a terminal on the workspace host. Check the Python path in the first dialog |
| The template or schema is rejected | Check the clone root, Git metadata and support for `kirimasim-uvm-template.create/1`. A ZIP export lacks the Git history |
| The destination exists or is in use | If this is your project, reopen it. Otherwise choose another name or parent. Do not delete the existing folder to retry |
| `TEMPLATE_CHANGED` | Check what changed in the clone, request another preview and review the revision and destination again |
| Creation timed out or the connection was lost | Inspect the destination before retrying. If creation finished, use **Open UVM Project**. Preserve partial output for inspection |

## UVM integration plan

This track leaves V0–V4 and UNR U0 unchanged. The [template plan](https://github.com/kurochan001/kirimasim-uvm-template/blob/main/docs/integration/PLAN.md) and its [CLI contract](https://github.com/kurochan001/kirimasim-uvm-template/blob/main/docs/integration/vscode.md) govern the integration. Each repository owns its own approvals.

| Step | Work | Status and owner |
| --- | --- | --- |
| U0 | CLI and JSON interface | The extension validates the [create/1 contract](interfaces.md#uvm-create1) |
| U1 | Implement `dv.py create` | Template repository |
| U2 | VS Code New UVM Project and Open UVM Project | Implemented in source |
| U3 | Integration with a real template | Creation tested on all four target environments. [Word opens the generated file](history.md#the-word-specification-and-remote-ssh-from-windows-11-v2-v3-and-u3). The click that opens it from a local window remains unverified |
| U4 | Manage template versions | Future |
| U5 | UVM Project Wizard | Future |
| U6 | Generate DUT-specific UVM code | Future |
| U7 | Integrate kirimasim inspect | Future |
| U8 | Run smoke tests and regressions from the GUI | Started. The simulations of the item table [can run](../README.md#running-a-regression), as a whole, by tests or by a tag such as `smoke`. `dv.py regress` itself runs with [**Run UVM Regression…**](../README.md#running-the-regression-of-a-uvm-project), also with the evidence from merged coverage and the formal checks. A failed attempt of the parts `sim` and `formal` can [run again](../README.md#running-a-failed-attempt-again). [The design](#u8-regressions-from-the-extension) names what is left to the terminal |
| U9 | Connect verification plans, coverage and sign-off | Started. [Saved regressions of `dv.py regress`](../README.md#viewing-a-saved-regression-v1) can be opened. The rest is future work |

### U8: regressions from the extension

The template asks for a proposal before the work on U8. This one was written and implemented on 2026-12-28, after U0–U3 and M8 of the template, which the work depends on. The maintainer had approved the recommended choices in advance on that day. It changes only this repository. The acceptance criterion of the template applies: a run from the extension gives the same verdict as the same command in a terminal.

![Three rows. In the first, the extension reads the item table and lists its tags, asks for one tag and the options, and shows the command until Run is chosen. In the second, scripts/dv.py regress builds the testbenches, runs the part sim, merges its coverage, runs the parts evidence and formal if they were chosen, and writes summary.json. In the third, the extension checks that the summary has the confirmed parts and tags and that each part names the confirmed item table, and opens the result in Regression and Runs. A stop ends the running jobs; then there is no summary, and the parts that had begun can be opened alone.](diagrams/uvm-regression-run.svg)

| Question | Choice | Reason |
| --- | --- | --- |
| What is started | `python3 scripts/dv.py regress` of the project, with the arguments of a terminal | Only this command builds, merges the coverage and judges the evidence. A second implementation in the extension could differ from it |
| Which Python | The user setting `kirimasim.pythonPath`, or `python3` on `PATH` | The other scripts of a project already use it. A workspace cannot choose it. A virtual environment with openpyxl keeps its own path |
| Which tools | Those that `dv.py` finds through `PATH`, `KIRIMASIM` and `KIRIMA_TOOLS` | As in a terminal. Paths from the settings would make another run of it |
| What can be chosen | One tag of the item table or `nightly`, `--wave-rerun`, `--evidence` and `--formal` | These decide what is tested. `--jobs`, `--master-seed`, `--uvm` and `--sync-random` remain for the terminal |
| When something starts | After the confirmation. Before it, the extension only reads the item table | The same rule as for all runs |
| How the result is tied to the run | `summary.json` has exactly the confirmed parts and tags, and each part names the SHA-256 of the confirmed item table | The summary holds no hash of its parts, so the run record keeps one |
| What a stop leaves | The parts that had begun. There is no `summary.json`, because `dv.py` writes it last | They open as separate regressions |

The extension accepts only a workspace folder that is the project itself, because `dv.py` finds the item table by the relative path `vplan/`. [**Open UVM Project**](#open-an-existing-project) opens it that way.
