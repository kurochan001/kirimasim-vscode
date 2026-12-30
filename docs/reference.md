# kirimasim-vscode reference

[日本語](reference.ja.md) · [README](../README.md) · [FAQ](faq.md) · [Glossary](glossary.md) · [Specification](spec.md) · [Interfaces](interfaces.md)

Updated 2026-12-30

Look up commands, settings, files and messages here. The [README](../README.md) shows each workflow step by step. Where this page disagrees with the [specification](spec.md), the specification holds.

[Commands](#commands) · [Settings](#settings) · [What starts a program](#what-starts-a-program) · [Files of a run](#files-of-a-run) · [Checks around a run](#checks-around-a-run) · [Messages](#messages) · [Features by host](#features-by-host) · [Developer checks](#developer-checks)

## Commands

Type `Kirimasim` in the Command Palette. The **Palette** column shows which commands are available there and when they can be used. Commands marked **—** act on an item in a view.

**Starting and controlling tools.** Launches require confirmation as described below. Pausing, resuming and retrying a SPICE step send requests to the existing process.

| Command | Palette | In the views | Program or action |
| --- | --- | --- | --- |
| [Run Simulation…](../README.md#run-the-sample-simulation) | Yes | **▶** in the title of **Runs** | kirimasim |
| [Inspect Design…](../README.md#viewing-a-saved-design-v1) | Yes | — | `kirimasim inspect` |
| [Run Formal Verification…](../README.md#running-formal-verification-v1) | Yes | — | `kirimasim-formal-native`, or `kirimasim-formal` with its sibling `informal` |
| [Scan UNR Plan (U0)…](../README.md#scanning-a-unr-plan-v1) | Yes | — | `kirimasim-unr scan` |
| [Run Regression…](../README.md#running-a-regression) | Yes | **▶** in the title of **Regression** | `kirimasim-regress run` with a plan |
| [Run UVM Regression…](../README.md#running-the-regression-of-a-uvm-project) | Yes | **▶** in the title of **Project** | `scripts/dv.py regress` of the UVM project that is open |
| [Rerun Failed Attempt…](../README.md#running-a-failed-attempt-again) | — | A failed attempt in **Regression** | `kirimasim-regress run --rerun` |
| [Open SPICE Schematic](../README.md#drawing-a-spice-netlist-s2) | Yes | Title bar of a netlist, a `.sp`, `.cir`, `.ckt` or `.spice` file in Explorer | `kirimaspice inspect`, which simulates nothing. Asks once for each program and folder |
| [Run SPICE Netlist…](../README.md#running-a-spice-netlist-s1) | Yes | Title bar of a netlist, a `.sp`, `.cir`, `.ckt` or `.spice` file in Explorer | `kirimaspice` once, and `kirimaspice inspect` before and after it |
| [Run SPICE Netlist Paused…](../README.md#pausing-and-watching-a-run-s3) | Yes | — | The same, but the run waits at the first point of its transient |
| [Pause SPICE Simulation](../README.md#pausing-and-watching-a-run-s3) | During a controlled run | **Pause** in the waveform panel | Pause after the current point |
| Resume SPICE Simulation | During a controlled run | **Resume** | Continue from an ordinary pause |
| Step SPICE Simulation | During a controlled run | **Step** | Compute one more point |
| Run SPICE Simulation Until… | During a controlled run | **Run Until…** | Continue to the first point at or after the specified time |
| Set Pace of SPICE Simulation… | During a controlled run | **Pace…** | Limit how much simulated time passes per second |
| [Change Settings of SPICE Simulation…](../README.md#changing-settings-during-a-run-s4) | During a controlled run | **Settings…** in the waveform panel or **Change Settings…** in the notification | Changes settings in the current process. **Run Again from the Start…** starts a new run after confirmation |
| [Retry the Same SPICE Step](../README.md#retrying-a-failed-step-t50) | Only after a setting change is confirmed at the current failed step | **Retry the Same Step** in the waveform panel or notification | Sends `retry` to the running process. Requires `retryStep/1`, added after kirimaspice v0.0.5 |
| [Open Waveform in Surfer…](../README.md#opening-a-waveform-in-surfer-v2) | Yes | A simulation with a waveform in **Runs**, an item with a VCD in **Formal** or **Coverage / UNR**, an attempt with a waveform, a trace or a diagnostic rerun in **Regression**, a `.vcd`, `.fst` or `.ghw` file in Explorer | Surfer |
| [New UVM Project](uvm.md#create-and-open) | Yes | Title of **Project** | `dv.py create` of the chosen template |

**Commands that open or compare results.** They read files and start no simulator, checker or viewer.

| Command | Palette | In the views | What it does |
| --- | --- | --- | --- |
| [Open Lint Report…](lint.md) | Yes | — | Verify the selection and list diagnostics in **Problems** for both open and unopened files. No CLI runs |
| [Open Lint Gate…](lint.md#open-a-pre-regression-lint-gate) | Yes | — | Verify a trusted gate output folder. Show the lint decision and review counts, separately from DUT test status |
| Show Lint Findings… | Yes | — | Select a checked expression, follow [verified macro arguments](lint.md#macro-arguments-and-randomization) or read [waiver details](lint.md#verify-review-decisions) and reasons for missing marks |
| Show Related Lint Locations… | Yes | — | From a selected finding or the one at the cursor, visit verified declarations or see why navigation is unavailable |
| [Preview Lint Comparison…](lint.md#preview-a-comparison) | Yes | Quick Fix | Select a `KL-TB-001` testbench warning or put the cursor on it. Choose how to handle X and Z and view a read-only diff |
| Toggle Lint Summaries | Yes | — | Hide or show end-of-line text in this window |
| Clear Lint Reports | Yes | — | Clear lint selections for every folder in this window |
| [Open Results…](faq.md#which-file-should-i-open) | Yes | Title of **Runs**, a folder, a `.json` file or `results.jsonl` in Explorer | Checks the files and adds the result to **Runs** |
| [Open Formal Report with Plan…](../README.md#using-v0) | Yes | A `.json` file in Explorer | Shows which targets and assumptions of the plan are missing or extra |
| [Compare Results…](../README.md#using-v0) | Yes | Title of **Runs** and **Comparison** | Lays the same point of several results side by side |
| [Open SPICE Waveform](../README.md#running-a-spice-netlist-s1) | Yes | A `.raw`, `…_ac.csv` or `…_disto.csv` file in Explorer. **Open Waveform** below a SPICE run in **Runs** | Shows the signals of a SPICE result in a panel |
| Show Details | — | Any item | Opens its details as read-only text |
| [Open Schematic](../README.md#drawing-a-schematic-v3) | — | An instance in **Design**, if the inspection wrote schematics | Draws the ports, instances and logic of its module |
| [Go to Source](#when-the-rtl-does-not-open) | — | Items in **Formal**, **Coverage / UNR** and **Design**, **First error** in **Runs**, a reported error location, and an attempt in **Regression** whose first error names a file and line | Opens checked RTL, or says why not. For an attempt it opens the current file, marked `provenance unverified` |
| Open as Text | — | A result in **Runs** | Opens the original file, or reveals the directory |
| Open Run Output | — | Results and logs listed under a run record | Opens the recorded output after checking its hash |
| [Preview Attempt Log](../README.md#viewing-a-saved-regression-v1) | — | An attempt in **Regression** | Shows up to the first 96 KiB of `output.log` and of one log of the simulation |
| [Open Attempt Result](../README.md#viewing-a-saved-regression-v1) | — | An attempt in **Regression** | Opens a `result.json` below the attempt's directory in **Runs**, with the verdict of the regression |
| [Open UVM Project](uvm.md#open-an-existing-project) | Yes | Title of **Project** | Checks `project.toml` and opens a new window |
| [Open UVM Project Document](uvm.md#getting-started) | — | The links in **Project** | Opens the document. A local Word file opens in the system application |

**Commands that manage the views.** None of them deletes a file.

| Command | Palette | In the views | What it does |
| --- | --- | --- | --- |
| Reopen Results | — | A result in **Runs** | Reads the same files again under a new `runId` |
| Close Results | Yes | A result in **Runs** | Removes it from the views |
| Clear Comparison | Yes | Title of **Comparison** | Removes the comparison and keeps the results |
| Filter… for **Formal** | Yes | Title of **Formal** | Filters by verdict |
| Filter… for **Coverage / UNR** | — | Title of **Coverage / UNR** | Filters by kind, by whether the points were reached, and by instance |
| Cancel Run… | Yes | **Cancel** in the progress notification | Stops a run that this window started |
| Show Log | Yes | — | Shows events and codes, without parameters or raw error text |

## Settings

The extension runs on the host of the workspace. For WSL2 and Remote SSH, **User** in the table therefore means the **Remote** tab of the settings.

| Setting | Default | Range | Where | A change applies |
| --- | --- | --- | --- | --- |
| `kirimasim.pythonPath` | empty: `python3` on `PATH` | Python 3.12 or later | User, or a trusted workspace. UVM projects read only User | When the next service starts |
| `kirimasim.executablePath` | empty: `kirimasim` on `PATH` | Absolute path | User | From the next confirmation dialog |
| `kirimasim.formalNativePath` | empty: `kirimasim-formal-native` on `PATH` | Absolute path | User | From the next confirmation dialog |
| `kirimasim.formalPath` | empty: `kirimasim-formal` on `PATH` | Absolute path, with `informal` in the same directory | User | From the next confirmation dialog |
| `kirimasim.unrPath` | empty: `kirimasim-unr` on `PATH` | Absolute path | User | From the next confirmation dialog |
| `kirimasim.regressPath` | empty: `kirimasim-regress` on `PATH` | Absolute path | User | From the next confirmation dialog |
| `kirimasim.surferPath` | empty: `surfer` on `PATH` | Absolute path | User | From the next confirmation dialog |
| `kirimasim.spicePath` | empty, search `PATH` for `kirimaspice` | Absolute path to the executable on the workspace host. [Version requirements](../README.md#spice-versions) include v0.0.4 for drawing, v0.0.5 for editing, control and extra signals, and a later build for retry | User | Next drawing or run. A different executable needs confirmation |
| `kirimasim.spiceLibraryFolders` | none | Absolute paths of folders | User | From the next drawing |
| `kirimasim.uvmTemplate.path` | empty: choose a folder | Absolute path of a Git clone | User | From the next project |
| `kirimasim.runTimeoutSeconds` | 600 | 1–86400 seconds | User, workspace or folder | From the next run |
| `kirimasim.regressionTimeoutSeconds` | 14400 | 1–86400 seconds, for a whole regression of **Run Regression…** or **Run UVM Regression…** | User, workspace or folder | From the next regression |
| `kirimasim.requestTimeoutSeconds` | 30 | 1–600 seconds | User, workspace or folder | From the next request |
| `kirimasim.pageSize` | 100 | 1–500 items | User or workspace | At once. The lists start again at the first page |
| `kirimasim.waveformDigest` | on | On or off. On needs kirimasim 0.7.2 or later for presets 2 and 3 | User | From the next run |
| `kirimasim.maxFileMegabytes` | 64 | 1–4096 MiB | User, workspace or folder | At once. [Reopen the results](../README.md#using-v0) of that folder |

A `PATH` search looks only in absolute directories, except for Python. Restricted Mode ignores workspace values of all settings that name a program or a template.

An example for the host's user settings. Replace the paths with your own.

```json
{
  "kirimasim.executablePath": "/tools/kirimasim/bin/kirimasim",
  "kirimasim.surferPath": "/tools/surfer/surfer",
  "kirimasim.runTimeoutSeconds": 1800
}
```

## What starts a program

| What you do | Process | Confirmation |
| --- | --- | --- |
| Open a folder, grant trust or reconnect | None | — |
| Open the first result of a folder | One Python reader for that folder. It ends when you remove the folder or close the window | None |
| Choose a command that runs a tool | One Python process that hashes the files for the dialog. It creates nothing | None |
| **Run** in the dialog | The tool, once | Host, executable, inputs, arguments and new directory |
| **Run** in the dialog of **Run Regression…** | `kirimasim-regress`, once. It starts what the plan names for the selected tests | Host, executable, plan, tests, number of runs, scripts and simulators, root of the plan, arguments and new directory |
| **Run** in the dialog of **Run UVM Regression…** | `dv.py regress` of the project, once. It builds, starts kirimasim-regress for each part and merges the coverage | Host, Python, item table, tag, number of runs, arguments and new directory |
| **Run** in the dialog of **Rerun Failed Attempt…** | `kirimasim-regress`, once. It starts what the saved plan names, for every failed seed of the test | Host, executable, regression, test, seeds, script or build, environment variables of a template regression, arguments and new directory |
| **Open in Surfer** in the dialog | One Surfer window with a private copy of the file | File, size, hashes and executable |
| **Run Preview**, then **Create Project** | `dv.py` of the template, once each | [Two dialogs](uvm.md#2-review-the-two-confirmations) |
| **Open SPICE Schematic**, and later each save of a drawn netlist | One Python process, and in it `kirimaspice inspect`, once. It writes no file | Host, executable, netlist and arguments, the first time for each program and folder |
| **Run** in the dialog of **Run SPICE Netlist…** | `kirimaspice` once, and `kirimaspice inspect` before and after it | Host, executable, netlist, arguments, hashes and new directory |
| **Open SPICE Waveform** | One Python process for each panel, which reads the file | None |
| **Values** in a SPICE schematic | One Python process, which reads the files of the run, unless its waveform panel is open | None. Without a run of the shown netlist, a message offers **Run…** |
| **Operating values** of a selected transistor | Uses the same point as **Values**. Selecting a parameter opens the waveform panel | **Run Again and Record It…** asks for confirmation with the extra signal and the previous settings and signals. Up to 64 extra signals per run |
| **Did not converge** above the schematic | Lists up to three nodes with the largest voltage changes still outside tolerance in the final Newton iteration. The changes do not establish the cause | Select a name or use Tab and Enter to show its net. Unresolved names are text only. Available even with **Values** off |
| Move, rotate or mirror a symbol of a SPICE schematic | None. The extension writes [`<netlist>.layout.json`](interfaces.md#spice-netlists) itself | Netlist and file, before the file is created |
| [Edit a netlist](../README.md#editing-the-netlist-s7b) in its schematic, and undo that | The same as for a save, with `--stdin` and the changed text. The extension then edits the open document and saves nothing | Only before two nets are joined, and once for a subcircuit used several times |
| Anything in Restricted Mode | None | — |

Programs start without a shell, from a list of arguments that the extension builds. The extension never runs a command line or a path found in a result file. In a rerun, `kirimasim-regress` itself follows the saved plan.

## Files of a run

Each run gets a new directory `runs/<id>/` in the workspace folder. `<id>` has 32 hexadecimal digits.

![Files appear in three phases. Before the launch, the runner of the extension creates the new directory and writes request.json with the inputs, their hashes and the arguments. While the tool runs, the runner captures standard output in stdout.log, or in design.json for an inspection, and standard error in stderr.log. The tool writes its own files: a simulation writes result.json, coverage.json and with presets 2 and 3 waves.vcd or waves.fst; a formal run writes report.json into native/ or informal/, with VCD files under informal/work/; a UNR scan writes points.json, report.json, review-candidates.json and last manifest.json into scan/. After the end, the runner writes completion.json with the exit code, the times and the hashes of the result, the logs and the waveform. The extension never deletes any of these files.](diagrams/run-directory.svg)

| File | Inspect | Preset 1 | Preset 2 | Preset 3 | Preset 4 | Preset 5 | Formal | UNR scan |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `request.json`, `completion.json`, `stderr.log` | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `stdout.log` | — | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| `design.json` | Yes | — | — | — | — | — | — | — |
| `result.json`, `coverage.json` | — | Yes | Yes | Yes | Yes | Yes | — | — |
| `waves.vcd` | — | — | Yes | — | — | — | — | — |
| `waves.fst` | — | — | — | Yes | — | — | — | — |
| `native/report.json` or `informal/report.json` | — | — | — | — | — | — | Yes | — |
| `scan/manifest.json` and three more files | — | — | — | — | — | — | — | Yes |

A SPICE run keeps `request.json`, `completion.json` and the logs. Depending on the analysis and program it can also produce `waves.raw`, `waves.ssf`, `waves_ac.csv`, `waves_disto.csv` and files requested by the netlist. kirimaspice v0.0.5 and later write `kirimaspice.json` with measures and, for a final Newton failure with known nodes, `nonconvergence`. Confirmed [settings changes](../README.md#changing-settings-during-a-run-s4) go to `changes.jsonl`.

A rerun writes `request.json`, `completion.json` and both logs, and `kirimasim-regress` fills `regression/` with `regression.json`, `results.jsonl`, `plan.json` and the directories of the attempts.

The regression of a UVM project fills `regression/` with one such directory for each part, `sim`, `evidence` and `formal`, with `coverage/`, and at the end with `summary.json`, `summary.md` and `junit.xml`. `dv.py` also builds into `build/` of the project.

The arguments are fixed for each operation, and the dialog shows them in full.

```text
inspect    inspect --top=<top> ./<source>… --depth=all --format=json
schematics … --depth=all --format=json --schematic
preset 1   --state=4 --top=<top> --result=runs/<id>/result.json --coverage=runs/<id>/coverage.json ./<source>…
preset 2   … --code-coverage=line,branch --wave=runs/<id>/waves.vcd --wave-digest=sha256 ./<source>…
preset 3   … --code-coverage=line,branch --wave=runs/<id>/waves.fst --wave-digest=sha256 ./<source>…
preset 4   … --code-coverage=line,branch,expression,fsm ./<source>…
preset 5   … --code-coverage=line,branch,toggle,expression,fsm ./<source>…
formal     <top> <depth> ./<dut> runs/<id>/native        (or runs/<id>/informal)
UNR scan   scan ./<plan> --out runs/<id>/scan
SPICE run  --control=stdio --log-level=warning --raw-binary-out=waves.raw -o waves.ssf --result=kirimaspice.json [--set=<name>=<value> …] [--probe=<signal> …] ../../<netlist>   (in runs/<id>/)
regression run ./<plan> --root ./<root> [--test <test> …] [--tag <tag>] [--random-seeds] [--coverage] [--wave-rerun] --out runs/<id>/regression
UVM        scripts/dv.py regress --tag <tag> [--wave-rerun] [--evidence] [--formal] --out runs/<id>/regression        (started with Python)
rerun      run --rerun ./<regression> --root ./<root> --test <test> --wave-rerun --out runs/<id>/regression
```

The SPICE example shows v0.0.5. After confirmation the service checks `kirimaspice --help` and omits unsupported `--control` and `--result` options. A request to pause on startup, override settings or record extra signals requires the corresponding option. [Retry support](interfaces.md#spice-netlists) is checked separately with `hello`.

| Question | Answer |
| --- | --- |
| May I delete a run? | Yes, by hand. Close its results first, then delete the whole directory. The extension never deletes one |
| May I delete or move single files? | Better not. **Go to Source** and the hash checks need `request.json`, `completion.json` and the result together |
| Should I commit `runs/`? | No. Add `runs/` to the `.gitignore` of your project. The files contain paths and arguments, and possibly a copy of the DUT |
| Who can read it? | Only your user. The directory is created with mode 0700 |

## Checks around a run

![Six moments from the preview to a later look at the result. 1, Preview: the sources and the executable are read and hashed, and nothing is created; with unsaved edits, save and review again or run from disk. 2, Run: everything is hashed again and compared with the preview, and the new directory is reserved; a difference needs a new preview. 3, Just before the launch: the files, the directory and the free output names are checked; otherwise the run fails to start and no tool runs. 4, End: the arguments in the result, the exit code and the sources are compared and the waveform is hashed; a result of other inputs is not opened, and changed sources disable Go to Source. 5, Opening the result: its path and SHA-256 must equal the completion record; otherwise it stays closed and the record and logs remain. 6, Looking closer: RTL, logs and waveforms are hashed again; a difference withholds them and marks the run as changed, while the earlier summary stays.](diagrams/run-checks.svg)

**Which hash identifies a waveform.** The dialog of **Open Waveform in Surfer…** says what the file was compared with.

| Line in the dialog | Compared with | Typical source |
| --- | --- | --- |
| The waveform matches the SHA-256 that the simulator recorded in the result. | `result.json` | Presets 2 and 3, or a run of your own with [`--wave-digest=sha256`](interfaces.md#waveform-hashes) |
| The waveform matches the bytes the extension read when the simulation ended. | `completion.json` | A run started from the extension with `kirimasim.waveformDigest` off, or by an earlier version of it |
| The VCD matches the copy read with the formal report. | The file as read with the report | An InFormal report |
| The VCD matches the SHA-256 in the UNR manifest. | `manifest.json` | A replay of `kirimasim-unr analyze` |
| The regression records no hash of this waveform. The file may have changed since the attempt. | Nothing | A waveform or a formal trace of an attempt or its diagnostic rerun in **Regression** |
| The hash identifies the current file. Its contents at simulation time are unverified. | Nothing | A file from Explorer or an older result |

If the file differs from its record, Surfer does not start. Restore the original file or run the simulation again.

**Error locations.** Select a location in **Runs** or expand a failed attempt in **Regression** to read the first message for each location. Use **Go to Source** on a row with a file and line. On a row with a time and waveform, **Open Waveform in Surfer…** proposes the first report there. If the time is between ticks or the scale is unknown, the cursor stays in place. The first 100 locations keep counting even when additional reports are omitted.

**The time of a first error.** For an attempt, two more lines can follow. They say when it failed, where that time comes from and what the cursor does.

| Line in the dialog | Meaning |
| --- | --- |
| First error of attempt … at …, from the result of the simulator. | kirimasim recorded the time, for example of a failed assertion or `$error` |
| First error of attempt … at …, read from the text of a UVM message. | The number after `@` in the message. Without a unit it is read in the simulator's precision |
| Surfer puts the cursor at tick …. WCP over local loopback reaches this window only. | **Open in Surfer** also moves the cursor |
| This waveform has no tick for that time, or its time unit is unknown. The cursor stays. | Only the file opens. Enter a tick yourself with **Select Signals…** |

## Messages

### Saved lint findings

Both lint commands that open a report include [review counts](lint.md#verify-review-decisions) when an approval is unmatched, unused or expired, or several findings share a key. These counts can appear even on a clean pass.

The notification for a verified report opens only [that selection](lint.md#identify-the-selected-configuration). **Show Lint Findings…** in the palette includes all active reports. Search by folder name or the first 12 digits of the configuration digest.

**Cannot verify the lint report** means no editor marks were set. Check the run selection, input hashes, supported schema and whether analysis completed. A finding with a missing or invalid range, a macro expansion, an external file or a waiver remains in **Show Lint Findings…** with the reason. Only a matching language diagnostic with the same original ID, origin, range and message suppresses a duplicate. Hover information remains available.

### When the RTL does not open

The [figure in the README](../README.md#opening-rtl-from-coverage) shows the order of the checks. These are the messages.

| Message | Cause | Next step |
| --- | --- | --- |
| The result has no source table… | Coverage from kirimasim 0.7.0 or earlier | Run again with 0.7.1 or later |
| The source file is outside the coverage root… | kirimasim gives no name for such a file | Keep the source inside the workspace folder and run again |
| The source table uses this name more than once… | Two files have the same name in the result | Open the file yourself |
| The result gives no line… | The position is recorded as unknown | Use the reported name only |
| This file is not a checked input of the recorded run… | An included or unselected file, or missing or different run records | Keep the records beside the result, or select the file and run again |
| Inputs changed or could not be checked after the run… | A source was edited while the tool ran | Run again |
| … differs from the file used for this run… | The source was edited later | Restore it, or run again |
| … contains a `` `line `` directive… | Positions can carry the name of another file | Open the file yourself |
| Source preview expired… | An unsaved edit or a change on disk | Undo the edit and choose **Go to Source** again |
| The report gives no file or position for … | Formal reports hold only the labels of properties | Search for the label in the RTL |
| The first error of this attempt names no file and line… | The runner wrote the error in another form | Choose **Preview Attempt Log**, or **Open Attempt Result** and its **First error** |
| The first error names a file outside the workspace folder… | The simulation used a file that this folder does not contain | Open a folder that contains it |
| The file of the first error was not found… | The file was moved, or the name starts at a directory that is not above the attempt | Open the file yourself |

### When a regression cannot run

| Message | Cause | Next step |
| --- | --- | --- |
| `INVALID_INPUT` with not a TOML file… or a message that starts with item[…] | The plan cannot be read, or a test has no name or the name of another one | List all problems with their lines by `kirimasim-regress plan validate <plan>` |
| kirimasim-regress refused the request… | Exit code 2, for example for an error in the plan, or without the package openpyxl that reads workbooks | Read `stderr.log` of the run |
| Not everything passed… | A test failed, ended with an error or a timeout, or was skipped, or a coverage goal was missed | See the attempts in **Regression** and the state of the whole in **Runs** |
| The regression names another plan or selection than the confirmed one… | The plan changed between the confirmation and the moment when the tool read it | Start again |
| Open the folder of a UVM project itself… | No workspace folder has `scripts/dv.py` and `vplan/` | Open the project with **Open UVM Project** |
| dv.py ended before its summary… | A tool or package is missing, the copy of the item table is out of date, or a build failed | Read the last line of `stderr.log` of the run |
| dv.py writes its summary last… | The run was stopped | Open the directory that the message names |
| The summary or one of its parts does not belong to the confirmed item table and tags… | The item table changed during the run | Run it again |
| Time limit reached | The whole took longer than `kirimasim.regressionTimeoutSeconds` | Raise the setting, or run fewer tests |

### When a failed attempt does not run again

| Message | Cause | Next step |
| --- | --- | --- |
| This regression keeps no plan.json… | The file was deleted, or was not copied with the regression | Restore it, or start `kirimasim-regress` yourself with the plan |
| The regression changed after it was opened… | `results.jsonl` differs from what the view shows | Choose **Reopen Results**, then the attempt again |
| `REFUSED` with … is not the plan of this regression | `plan.json` belongs to another run or was edited | Restore the original file |
| `REFUSED` with … has lines that cannot be read… | Some lines of `results.jsonl` were rejected, so the failed seeds are not certain | Restore the original file |
| The root of the plan must be inside the same workspace folder. | You chose a folder outside it | Open the folder that contains both the regression and the files of its plan |
| kirimasim-regress refused the request… | Exit code 2, for example for an error in the settings file of the project | Read `stderr.log` of the run |
| The new regression does not hold the confirmed attempts… | The regression changed between the confirmation and the start of the tool | Reopen the regression and start again |
| The new run would be written into this regression… | The workspace folder is the directory of the regression | Open the folder above it |
| kirimasim-regress ended with an error of its own or could not end a job… | For example a script that cannot be started, or a job that ignores every signal | Read `stderr.log` of the run and check whether a job is still running |

### When a schematic is not drawn

| Message | Cause | Next step |
| --- | --- | --- |
| This kirimasim has no schematics… | kirimasim is older than 0.7.4 | Use 0.7.4 or later, or inspect the hierarchy only |
| kirimasim could not prepare the design for schematics… | kirimasim cannot simulate the design, or the RTL has an error | Read `stderr.log`, or inspect the hierarchy only |
| This module has … nodes and … edges… | More than 500 nodes or 1,200 edges | Choose **Draw Anyway**, or open one of its instances instead |
| The layout took longer than 60 seconds and was stopped. | The module is too large to place | Open one of its instances instead |
| The inspection changed or was closed… | A file changed after it was opened | Choose **Reopen Results**, then **Open Schematic** |
| … is not one of the checked inputs of this inspection… | A saved file without its run records, or an included file | Run **Inspect Design…** yourself with that file selected |
| … has no position in the source. | kirimasim recorded none | Use the name only |

### When a SPICE netlist is not drawn

| Message | Cause | Next step |
| --- | --- | --- |
| This kirimaspice cannot report the circuit of a netlist… | The program is 0.0.3 or older | Build kirimaspice 0.0.4 or later, and check `kirimasim.spicePath` |
| kirimaspice could not be started… | No such program, or not an absolute path | Correct `kirimasim.spicePath` in the user settings |
| kirimaspice is another program than the one that you confirmed… | It was rebuilt or replaced | Choose **Open SPICE Schematic** and confirm it |
| The netlist cannot be read… | kirimaspice reported an error | Correct the line that **Problems** names, and save |
| This circuit has … elements and … wires… | More than 500 elements or 1,200 wires | Choose **Draw Anyway**, or use **Connections** |
| The layout took longer than 60 seconds and was stopped. | The circuit is too large to place | Use **Connections**, or move a part into a subcircuit |
| The drawing does not agree with the netlist, so it is not shown… | A fault of the extension, found by its check | Use the table, which is right, and [report the netlist](troubleshooting.md#reporting-a-problem) |
| … has unsaved edits… | The drawing shows the saved netlist | Save it |
| … changed on disk… | Another program wrote the file | Choose **Open SPICE Schematic** |
| … is outside the workspace folder… | A library that only the netlist names | Add its folder to `kirimasim.spiceLibraryFolders` in the user settings |
| … cannot be used, so the symbols are placed automatically… | The [file with the places](interfaces.md#spice-netlists) has an error or is a link | Correct what the message names, or delete the file |
| Another program changed …. The drawing now shows the places in it… | The file was written between two steps, for example by Git | Repeat your last step if you still want it |
| … could not be written… | The folder or the file is write-protected, or the disk is full | Remove the cause and repeat the step |
| No wire fits: … | The symbols leave no way for a wire, so the net is named at its pins | Move the symbols apart |

### When SPICE waveforms are missing

| Message | Cause | Next step |
| --- | --- | --- |
| kirimaspice reported a failure. Check stderr.log. | An error in the netlist, or no convergence | Open `stderr.log` below the run in **Runs**. It names the line |
| The run wrote no waveform… | Its analyses only print values, for example a transfer function, or it has none | Read `stdout.log`, or add an analysis such as `.tran` |
| This plot has no …. With .options savecurrents… | The current of this element was not recorded | Add `.options savecurrents` and run again, or show the voltage of a net |
| The files of this netlist have changed since its last run… | You saved an edit after the run | Choose **Run…** in the message |
| No run of this netlist is open… | The run is not in **Runs** | Run it, or open the directory of the run with **Open Results…** |
| The schematic does not show the files that this run read… | The drawing shows a newer text than the waveform | Save the netlist and run it again |
| A file that the netlist uses changed during the run… | Another program or an edit wrote it meanwhile | Run it again |
| … is not the file that the run wrote… | Its SHA-256 differs from the record | Run the netlist again |
| This is a raw file of LTspice… | Its format is another one | Export the data there in another format. The panel reads what kirimaspice and ngspice write |
| This kirimaspice cannot pause… | The program lacks `--control stdio` | Use kirimaspice v0.0.5 or later, or run without pausing |
| There is no simulation that can be paused… | The run has ended, or its kirimaspice is version 0.0.4 or older | Start it with **Run SPICE Netlist Paused…** |
| This kirimaspice cannot change settings during a run… | The program does not offer `set` | Use kirimaspice v0.0.5 or later |
| This kirimaspice does not support --set… | The program cannot start a new run with the chosen values | Use kirimaspice v0.0.5 or later, or use **Copy as .OPTIONS** and edit the netlist |
| This kirimaspice does not support --probe… | The program cannot record additional signals on request | Use kirimaspice v0.0.5 or later and confirm the extra signals in the new run |
| The run ended without a complete record… | The service or the program ended early | The points in the panel are complete. Run it again for the rest |
| the header promises … the rest is missing | The program ended while it wrote the file | Use the complete points, or run it again |

### When a SPICE netlist is not edited

Nothing has changed after any of these messages, except the last one.

| Message | Cause | Next step |
| --- | --- | --- |
| Editing needs kirimaspice 0.0.5 or later… | The program lacks `inspect --stdin` | [Build kirimaspice v0.0.5 or later](../README.md#spice-versions) and check `kirimasim.spicePath` |
| Nothing was changed, because kirimaspice could not read the netlist after this edit… | The value is not complete, or an inductor was deleted that a `K` line still names | Correct the value, or delete the other element first |
| Nothing was changed, because the circuit would differ from what you asked for… | The edit would change more than intended, for example a value that contains a comment sign | Edit the line in the netlist |
| This is written in …, or This subcircuit is defined in … | It stands in an included file | Open that file by itself |
| The netlist has changes that the drawing does not show… | You typed in the editor, or another program wrote the file | Save it, or undo it in the editor |
| This changes several lines of … at once… | The value is spread over continuation lines, and words were added or removed on more than one of them | Change one line after another |
| kirimaspice reported no place in the netlist for this… | The element comes from a construct such as a condition or a library without a place | Edit the netlist |
| Only a netlist in UTF-8 can be edited here. | The file has another encoding | Save it with the encoding UTF-8 |
| The netlist is too large to be edited here. | It has more than about 1 MB | Edit the netlist, or move a part into an included file |
| … no longer exists here, but the netlist still names it in line … | A line such as `.print` or `.ic` names a net or an element that is gone. The edit was made | Choose **Show Line** and correct the line |

### Error codes

A code appears when a file or a request fails. The [interfaces](interfaces.md#handling-failures) define each one. For UVM projects see [Troubleshooting](uvm.md#troubleshooting).

| Code | Usual cause | Next step |
| --- | --- | --- |
| `INVALID_INPUT` | A field is missing or malformed. The message names the file and the field | Write the file again with its tool. Do not repair it by hand |
| `UNSUPPORTED_SCHEMA` | The file comes from a version that the extension does not know | Compare it with the [versions referred to](interfaces.md#1-versions-referred-to) |
| `INCOMPLETE` | The completion record is missing, for example because the tool was interrupted | Wait for the end, or run again into a new directory |
| `INTEGRITY_ERROR` | Files contradict each other or their recorded hashes | Restore the original files, or run again |
| `UNRESOLVED_SOURCE` | The position cannot be tied to a checked source | See [the table above](#when-the-rtl-does-not-open) |
| `STALE_REFERENCE` | Something changed after it was opened or previewed | Choose **Reopen Results**, or start the command again |
| `LIMIT_EXCEEDED` | The file is larger than `kirimasim.maxFileMegabytes`, or nested too deeply | Raise the setting, then choose **Reopen Results**. The nesting limit of 64 is fixed |
| `TIMEOUT` | No answer within `kirimasim.requestTimeoutSeconds` | Try again. For large files raise the setting |
| `UNAVAILABLE` | Python or a tool is missing or too old, or the folder is not trusted | Check the path settings on the workspace host |
| `UNSUPPORTED_PROTOCOL` | The extension and its Python service come from different versions | Build again and reload the window |
| `REFUSED` | A link, a path outside the folder, or something other than a regular file | Copy the real files into the workspace folder |
| `INTERNAL_ERROR` | A fault of the extension | Choose **Show Log** and [report it](../README.md#building-and-testing) with the bundled example |
| `DISCONNECTED` | The Python service ended | Choose **Reopen Results**. It starts a new one |

### Warnings on a simulation

They appear under the result in **Runs**. The result stays readable.

| Code | Meaning | What to check |
| --- | --- | --- |
| `NOT_SIMULATED` | The run ended before simulation, for example after analysis | The stage and the diagnostics |
| `CUT_OFF` | A time or resource limit or an interruption ended the run, whatever the exit code | Counts are partial, so a zero proves little |
| `ERROR_END`, `NONZERO_EXIT` | The run ended with an error or a nonzero exit code | **First error** and `stderr.log` |
| `ERRORS_REPORTED`, `ASSERTION_FAILURES` | The design reported `$error` or `$fatal`, or an assertion failed | The counts and the first error |
| `ASSERTION_FAILURES_UNKNOWN` | The number of assertion failures was recorded as unknown | The log. Do not read it as 0 |
| `TIMING_VIOLATIONS` | Timing checks such as `$setup` were violated | The [waveform around the edge](../README.md#reading-the-timing-violations) |
| `VACUOUS_SUCCESSES_ONLY` | A cover succeeded only because its antecedent never held | The property. It does not count as a hit |
| `BASE_UNKNOWN` | The working directory of the run is unknown | Choose it when the extension asks |
| `COVERAGE_HASH_MISMATCH`, `COVERAGE_HASH_INVALID` | The coverage file differs from the record of the simulator, or the record is malformed | Restore both files. [More](faq.md#why-are-coverage-counts-missing-from-a-completed-simulation) |
| `COVERAGE_PATH_MISMATCH`, `COVERAGE_UNREADABLE` | The coverage file is not where the run wrote it, or cannot be read | The path and the reason in **Runs** |
| `WAVEFORM_REPLACED`, `WAVEFORM_HASH_INVALID` | The waveform is not the one the simulator wrote, or its recorded hash is malformed | Simulate again to view it |

### Other warnings

| Where | Code | Meaning |
| --- | --- | --- |
| Formal | `EVIDENCE_UNVERIFIED` | The verdict stays, but its trace or VCD cannot be used |
| Formal | `TRACE_OMITTED` | The trace is too large for the details. Open the report as text to read it |
| Formal | `ANTECEDENT_NOT_REACHED` | The assertion was never triggered and completed within the depth, so `BOUNDED_SAFE` may have tested nothing. The row says **never triggered** |
| Formal | `ANTECEDENT_UNDECIDED` | The search for a path that triggers the assertion stopped early, so `BOUNDED_SAFE` may have tested nothing. The row says **trigger undecided**, and the details give the reason |
| Formal | `LEGAL_PATH_UNDECIDED` | Every target is decided, and the overall verdict is still `INCONCLUSIVE`. The native checker stopped before it knew whether the assumptions allow a path of the full depth. The verdicts and witnesses stay |
| Formal | `CONDITION_UNREADABLE` | A condition of the verdicts, such as `free`, has an unexpected form. They may cover less than it seems. **Runs** says **conditions unclear** |
| Formal | `UNKNOWN_ENTRY` | The report of the native checker has entries newer than the extension, which may limit what the verdicts cover. **Runs** says **conditions unclear**, or the row of a single target says **unknown entries** |
| Formal | `PLAN_MISMATCH` | The report and the plan name different targets or assumptions |
| UNR | `REPLAY_UNVERIFIED` | A replay does not match its waveform, so the sample gets [no time](faq.md#what-does-replay-unverified-mean) |
| UNR | `SOURCE_CHANGE_NOT_DETECTABLE` | U0 cannot tell whether the RTL changed after the simulation |
| UNR | `SOURCE_FILE_NUMBER_CHANGED` | The plan and the coverage give the same source different file numbers |
| UNR | `AMBIGUOUS_INPUT` | The manifest lists several results or coverage files, so the provenance of the points is unconfirmed |
| Regression | `DUPLICATE_ATTEMPT` | Two lines name the same attempt. Both are excluded |
| Regression | `REPLAY_MISMATCH` | A line lies outside the selection of the replay and is excluded |
| Regression | `FIELD_OMITTED` | A recorded value beside the verdict is malformed or too large. The attempt stays without it |
| Regression | `PART_MISSING`, `PART_UNREADABLE` | A part that `summary.json` of the UVM template names is absent or cannot be read. The others stay |
| Regression | `PART_NOT_LISTED`, `SUMMARY_MISMATCH` | `summary.json` and the parts differ. The attempts come from the parts |
| Regression | `FIGURE_OMITTED` | A figure of `summary.json` is malformed or too large. Only that figure is missing |
| Run record | `LOG_CHANGED`, `LOG_UNAVAILABLE` | The log differs from its recorded hash, or cannot be read |
| Run record | `LOG_SHARED` | The log is the same file as another output, so it is hidden |
| Run record | `LOG_CAPTURE_FAILED` | The log files could not be created. Check the directory before the next run |
| Any | `UNKNOWN_STAGE`, `UNKNOWN_END_REASON`, `UNKNOWN_KIND`, `UNKNOWN_STATUS` | A value newer than the extension. It is shown as written |

## Features by host

**Tested** means the feature passed a recorded check. **Earlier** marks a check with an older combination of tools. See [integration results](acceptance.md#integration-results) for versions and scope. The lint row covers opening saved reports. The CLI that generated the reports ran on macOS.

| Feature | macOS | Linux | Windows 11 with WSL2 | Remote SSH to Linux | Restricted Mode |
| --- | --- | --- | --- | --- | --- |
| Open and compare saved results | Tested | Tested | Tested | Tested | No |
| [Review saved lint reports and pre-regression gates](lint.md) | Tested | Tested | Not tested | Not tested | No |
| Simulate, inspect and open RTL from coverage | Tested | Tested | Tested | Tested | No |
| Draw a schematic | Tested | Tested | Tested | Tested | No |
| Draw a SPICE netlist and move its symbols | Tested | Tested | Not tested | Not tested | No |
| Edit a SPICE netlist in its schematic | Tested | Tested | Not tested | Not tested | No |
| Run a SPICE netlist and show its waveforms | Tested | Tested | Not tested | Not tested | No |
| Pause a SPICE transient, change settings and read live waveforms | Tested | Tested | Not tested | Not tested | No |
| Read SPICE measures and operating values, request extra signals and mark unsettled nodes | Tested | Tested | Not tested | Not tested | No |
| [Retry a failed transient step](../README.md#retrying-a-failed-step-t50) with `retryStep/1` | Tested | Tested | Not tested | Not tested | No |
| Run formal verification | Tested | Earlier | Not tested | Earlier | No |
| Scan a UNR plan | Tested | Earlier | Tested | Earlier | No |
| Run a regression | Tested | Tested | Not tested | Not tested | No |
| Run a failed attempt again | Tested | Tested | Tested | Tested | No |
| Create a UVM project | Tested | Tested | Tested | Tested | No |
| Open a waveform in Surfer | Tested | Tested | Not available | Not available | No |
| Open a file as text | Yes | Yes | Yes | Yes | Yes |

Native Windows, the browser version of VS Code and virtual workspaces are [not supported](faq.md#where-can-i-use-it).

## Developer checks

| Command at the repository root | What it checks |
|---|---|
| `./check.sh` | The working tree with the selected Python. Run `npm ci` first to include the extension |
| `python3 -I -B scripts/check-lint.py --current /path/to/kirima-lint` | Check a current trusted CLI against [48 range cases](acceptance.md#saved-lint-reports-p1), saved examples and SARIF. Includes `--project --arguments --policy --mixed --includes` |
| `python3 -I -B scripts/check-lint.py /path/to/kirima-lint` | Compare all fields of the original four P1 reports at `69acccd`. For the mixed gate receipts alone, add `--project`. For approval counts add `--policy` to `--project` |
| `./scripts/check-macos.sh [revision]` | The committed tree, by default `HEAD`, on a local Mac with Node.js 24 and Python 3.12 and 3.14. See [hook setup](../README.md#building-and-testing) |
| `gh workflow run ci.yml --ref main` | Starts the macOS 26 release check on GitHub for the remote `main`. Pushes run on Ubuntu 24.04 |
