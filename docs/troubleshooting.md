# kirimasim-vscode troubleshooting

[日本語](troubleshooting.ja.md) · [README](../README.md) · [Reference](reference.md) · [FAQ](faq.md) · [Glossary](glossary.md)

Draft specification 0.2 · Updated 2026-12-30

Find the text you see on the screen, then follow the last column. Nothing here requires you to edit a result file. Editing one removes the evidence that the extension checks.

The reference explains the messages in capital letters and those of **Go to Source**: [error codes](reference.md#error-codes), [warnings on a simulation](reference.md#warnings-on-a-simulation) and [when the RTL does not open](reference.md#when-the-rtl-does-not-open).

[Three things to try first](#three-things-to-try-first) · [Results do not open](#results-do-not-open) · [Marks in Runs](#marks-in-runs) · [After a file changed](#after-a-file-changed) · [Runs do not start or end as expected](#runs-do-not-start-or-end-as-expected) · [Counts are missing](#counts-are-missing) · [Schematics](#schematics) · [SPICE schematics](#spice-schematics) · [Waveforms and Surfer](#waveforms-and-surfer) · [Formal verification and UNR](#formal-verification-and-unr) · [Regressions](#regressions) · [UVM projects](#uvm-projects) · [A push from a Mac stopped](#a-push-from-a-mac-stopped) · [Reporting a problem](#reporting-a-problem)

## Three things to try first

1. Expand the entry in **Runs**. Warnings name the file and the reason.
2. For a run started from the extension, choose **View Run Record** in the notification, or open the directory `runs/<id>/`. Then read `stderr.log`.
3. If a file was restored or has finished updating, choose **Reopen Results**. This reads the files again and runs nothing.

## Lint marks are missing

- If the commands are missing, check the VSIX you installed. The published v0.1.0 has no lint commands. A [development build](../README.md#installing) can show the same version. Install it on the workspace host and open a trusted folder.
- Use [Open Lint Report…](lint.md) in the trusted folder where the CLI ran. Select a separate `selected.json` for the same run. An incomplete or unsupported report opens only as text.
- **Open Lint Gate…** requires the same run’s `report.json` and `selected.json` with both `reportSha256` and `exitCode`. If analysis is incomplete, inspect the diagnostics and `stderr.txt` if present. A lint failure alone gives no DUT test status. For a legacy selection use **Open Lint Report…**.
- If `selected.json` includes `reportSha256` and `exitCode`, use the original report from that run, in the same language, with no whitespace changes. A mismatch calls for the correct pair or a fresh run. Keep both fields.
- In a mixed project, check the closest `roleDirs` assignment and any enclosing `externalDirs` entry. Use actual directories inside the workspace. Only verified testbench warnings offer comparison previews.
- [Review the matching rules](lint.md#verify-review-decisions) if a previously accepted gate fails to open. A repeated rule ID and fingerprint must stay new on every occurrence. Check the UTC date of any waiver and rerun lint.
- If diagnostics disappear at UTC midnight and a waiver expiry warning appears, run lint again and open the new report and its selection. To check a waiver in advance, select the waived item in **Show Lint Findings…**.
- A pass with zero findings can still mention unmatched debt or unused waivers. Check the selected top, defines, sources and `policyNotes` before retiring an approval. One unused waiver may also be expired.
- A notification stops opening findings when the original selection is replaced or cleared. Use **Show Lint Findings…** from the palette and search for the [configuration digest prefix](lint.md#identify-the-selected-configuration).
- If an older report with headers fails verification, check its [include records and search order](lint.md#check-the-header-search-order). Rerun lint if a higher-priority file now has the same name.
- Closing the source tab leaves the project diagnostics in **Problems**. Use **Clear Lint Reports** to remove them. A matching language diagnostic may already cover the same finding. Check **Show Lint Findings…**. A location outside the checked inputs, an ambiguous range and a waived finding have no editor mark. If only line-end text is missing, use **Toggle Lint Summaries**.
- Keep the selection from **Show Lint Findings…** or put the cursor inside the marked expression. A selection that extends past the mark or a cursor just after it does not activate the commands.
- For **Show Related Lint Locations…**, check the target file. A declaration in another file must belong to the same verified input set. External locations and macro expansions have no direct link. For a macro, use **Show Lint Findings…** to check for a verified argument spelling. If there is none, only the details are available.
- **Preview Lint Comparison…** needs a new `KL-TB-001` finding and a verified simple comparison. If the choice is missing or the preview expired, check the saved inputs and report. Both sides are read-only.
- After an edit or a change to the configuration, verify the inputs and reopen the report. If the inputs have changed, regenerate the report and its reference selection.

## Results do not open

A result that cannot be read stays in **Runs** as **quarantined** with an [error code](reference.md#error-codes). Other results are not affected. In the cases below no entry appears, or the command stops with a message.

| What you see | Cause | What to do |
|---|---|---|
| No **Kirimasim** in the Activity Bar of a window connected to WSL2 or SSH | The extension is installed on another side | [Install the VSIX](../README.md#installing) in that window |
| A message that results are read only in a trusted workspace | Restricted Mode | Check the folder first. Trust it only if you know its contents |
| `Python was not found`, or `Python 3.12 or later is required` | Python is missing or too old on the host of the files | Run `python3 --version` in a VS Code terminal, then set `kirimasim.pythonPath` |
| **Native Windows is not supported. Open the folder in WSL2 to use Kirimasim.** | The folder is open directly in Windows | Reopen the folder with Remote-WSL |
| A message that the file is not inside a workspace folder | The file is outside every open folder | Use **File → Add Folder to Workspace…** |
| `TIMEOUT` | No answer within `kirimasim.requestTimeoutSeconds` | Try again. For a large file, raise the setting |

## Marks in Runs

| Mark | Meaning | What to do |
|---|---|---|
| **changed** | A file differs from the one that was opened, or could not be compared | Choose **Reopen Results** once the file is stable. See [After a file changed](#after-a-file-changed) |
| **disconnected** | The reader service ended, or the file limit changed | Choose **Reopen Results**. Nothing is run again |
| **End unconfirmed** | There is no completion record, or the end of the process could not be confirmed | The tool may still be running. Choose **Reopen Results** later and read the logs |
| **Failed to start** | The tool did not run | See the [next section](#runs-do-not-start-or-end-as-expected) |
| **Exit code mismatch** | The process ended with another code than its result file states | Read the logs. The verdict in the result file stays visible |
| **Input mismatch** | The result does not belong to the confirmed command | Read the logs, then run again. The link to the result stays hidden |
| **Design output unverified** | `design.json` is truncated or no longer the output of the inspection | Choose **Inspect Design…** again |
| **Unreadable coverage file** | A coverage file is missing, broken or refused | Restore it, then choose **Reopen Results** |
| **Coverage counts withheld** | A coverage file differs from the recorded hash or path | See [Counts are missing](#counts-are-missing) |
| **Partial measurements** | The simulation was cut short, for example at its time limit | Do not read a count of 0 as "never happens". Run longer if needed |
| **plan mismatch** | Targets or assumptions of the report differ from the plan | Compare the list in the details with your plan |
| **Partially loaded** | Some lines of `results.jsonl` were rejected | Expand the entry to see the line numbers |

## After a file changed

The extension watches the files of every open result. A result is not marked **changed** only because a tool touched a file.

![When VS Code reports that a file of an open result was changed, created, deleted or saved, the extension sends results.check, and the reader compares the current content with the hashes known at opening. If the content is the same, the result stays open, and its comparison and tabs remain. If the content differs or cannot be read, the result is marked changed. If there is no known hash, or the check does not finish, it is also marked changed. Reopen Results reads a changed result again under a new runId. Unsaved edits are separate: they hide the evidence at once and clear comparisons with that result, and reverting them shows the evidence again.](diagrams/change-check.svg)

| What happened | What **Runs** shows | What to do |
|---|---|---|
| A file was saved or copied again with the same content | No change | Nothing |
| A file was edited, replaced or deleted | **changed** | Wait until the file is stable, then choose **Reopen Results** |
| A file changed, but VS Code did not report it, for example because the setting `files.watcherExclude` covers its folder. VS Code 1.90 on Linux can also lose its file watcher when a workspace folder is removed. Then it reports nothing until the window is reloaded | No change at first. The next evidence that you open from the result is compared again and marks it **changed** | Choose **Reopen Results** |
| A file that could not be read at opening was reported | **changed**, because there is nothing to compare | Choose **Reopen Results** |
| A changed file was restored | **changed** stays | Choose **Reopen Results** |
| You have unsaved edits to a file of the result | The evidence is hidden | Revert the edits, or save and reopen the result |

**What a change hides.** The files of a run record each other's hashes. Only what depends on the changed file is withheld.

![Each arrow starts at the file that records the SHA-256 of the file it points to. The runner writes request.json before launch, with the SHA-256 of every selected source. It writes completion.json last, with the SHA-256 of request.json, both logs, result.json and the waveform. kirimasim writes result.json, with the SHA-256 of coverage.json and, from 0.7.2 on, of the waveform. Only presets 2 and 3 write a waveform. If a log changed, only that log is withheld. If the coverage file changed, only its counts are withheld. If a source changed, no RTL opens. If the two records do not agree, the output links disappear.](diagrams/run-hashes.svg)

## Runs do not start or end as expected

| What you see | Cause | What to do |
|---|---|---|
| `kirimasim is unavailable on this host`, or the same for another tool | The tool is not on `PATH`, and its setting is empty | Enter the absolute path in the [setting of the tool](reference.md#settings), on the host of the files |
| `… is not an executable file` | The setting points to a directory or a file without permission to run | Point to the executable itself |
| **Failed to start**, and an input or executable changed | A file changed after you confirmed the preview | Start again and check the new preview |
| **Failed to start**, and the output location is in use | Something else changed or used the new directory | Leave the files there and start again. The next run gets another directory |
| The dialog offers **Run from Disk** but not **Save and Review Again** | The extension cannot safely save this edit for you | Save the file in the editor yourself, then start again |
| Exit code 2 with preset 4 or 5 | kirimasim is older than 0.7.1 | Read `stderr.log`, then [update the executable](faq.md#why-did-the-expression-and-fsm-run-exit-with-code-2) |
| **Time limit reached** | The run took longer than `kirimasim.runTimeoutSeconds`, or a regression longer than `kirimasim.regressionTimeoutSeconds` | Raise the setting, or shorten the simulation |
| **The checker refused the design or the check of antecedents…** | The design has several clocks or a gated one, or it has an error | Read `stderr.log`. Without antecedents, choose **Native** |
| **No readable result. Check stderr.log.** | The tool ended without a result file | Read `stderr.log` for the reason, for example a compile error |
| **Could not write completion.json** | The record could not be saved, for example because the disk is full | Fix the cause, then run again. This run cannot be verified later |

A run that ends with exit code 0 can still contain errors, assertion failures or timing violations. Check its row in **Runs**.

## Counts are missing

For a code such as `COVERAGE_HASH_MISMATCH`, see the [warnings on a simulation](reference.md#warnings-on-a-simulation). Restore the original file or simulate again.

Do not edit or remove a recorded hash to make the counts appear. The link between simulation and coverage would then be lost for good.

| What you see | Meaning |
|---|---|
| **unknown** instead of a number | The tool recorded that it does not know the number. It is not 0 |
| **The instance has too many measurements…** after **Go to Source** | The tab shows the counts of the first 10,000 measurements in each list of the instance. The views have all of them |
| **The counts of the lines could not be read…** after **Go to Source** | The source is checked and open, but the reader refused the list. Choose **Reopen Results** |
| **No code section in this file** | The simulation ran without code coverage. Use a preset other than 1 |
| **The simulation result has no coverage hash. The association is unverified.** | The result comes from an older kirimasim. The counts are readable, but nothing proves that they belong to this run |

## Schematics

| What you see | Cause | What to do |
|---|---|---|
| **Open Schematic** is missing in **Design** | The inspection wrote the hierarchy only, or its files changed | Choose **Inspect Design…** and then **Hierarchy and schematics**, or **Reopen Results** |
| **This kirimasim has no schematics…** | kirimasim is older than 0.7.4 | Use 0.7.4 or later, or inspect the hierarchy only |
| **kirimasim could not prepare the design for schematics…** | kirimasim cannot simulate the design, or the RTL has an error | Read `stderr.log` of the run. The hierarchy alone may still work |
| The names of a large module are too small to read | The whole drawing is fitted to the panel | Type a name into **Find a node**, or zoom with **Ctrl** or **Cmd** and the wheel |
| A signal ends at a dashed node | Nothing in this module drives it. It can come from a package, an `initial` block or a hierarchical reference | Select the node to see its declaration |
| An `initial` block or a `$display` process is missing | Processes without an effect on the drawing are only counted | Point at **Not drawn** at the top right to see the reasons |
| Two signals joined by a `tran` have no line between them | A switch that passes signals both ways has no direction to draw. **Not drawn** counts it as `switch` | Open the source of the module |
| A click opens no source | The file is not a recorded input of the inspection | Inspect the design yourself. See [the messages](reference.md#when-a-schematic-is-not-drawn) |

## SPICE schematics

| What you see | Cause | What to do |
|---|---|---|
| No SPICE commands in the Command Palette | The v0.1.0 extension was installed, or the development VSIX was installed on another host | [Build the extension from main](../README.md#building-and-testing) and install that VSIX in the workspace window. Check Workspace Trust |
| A transient ends with exit code 1 instead of pausing on failure | kirimaspice v0.0.5 can report nodes after a failure but has no `retryStep/1` | To retry, point `kirimasim.spicePath` at [a build with retry support](../README.md#spice-versions) and start a new run. A saved run cannot be resumed |
| No button **Open SPICE Schematic** in the editor | The workspace is not trusted, or the file has another ending than `.sp`, `.cir`, `.ckt` and `.spice` | Trust the workspace, or set the language of the file to **SPICE netlist** |
| **This kirimaspice cannot report the circuit…** | Version 0.0.3 and older have no command `inspect` | Build kirimaspice 0.0.4 or later |
| The drawing shows an old state | The netlist has unsaved edits, or kirimaspice cannot read it | Save it, or correct the line named in **Problems** |
| A net has no wire, only its name at several places | It has more than eight pins, or no wire fits between the symbols that you moved | Select the name to mark all of them, or move the symbols apart |
| The layout file is being replaced | A file watcher can briefly see a missing or incomplete file | The extension waits 150 ms and checks again before removing valid positions. A persistent error still blocks writes |
| A symbol cannot be dragged, and the view moves instead | The file with the places has an error, which the bar at the top names | Correct or delete `<netlist>.layout.json` |
| **Add…**, **Connect…** and the other buttons for edits are disabled | Nothing is selected, or kirimaspice lacks `inspect --stdin` (v0.0.5 or later), the text is not UTF-8, or the subcircuit stands in an included file | Select an element or a terminal. Otherwise hold the pointer over the button, which says why |
| The symbols jump after an edit | The circuit is placed automatically | Move one symbol. From then on all of them stay |
| **Undo** does not take back an edit of the netlist | You typed in the netlist and saved it after that edit | Use the undo of the editor |
| **Undo** is disabled although you moved a symbol | Another program wrote the file, or the panel was closed since then | Move the symbol back, or choose **Auto** |
| The bulk of a MOSFET is missing | It is tied to the source or to the rail that you expect | Select the transistor. The line at the bottom names all its nets |
| No **Operating values** | The selection is a terminal, the subcircuit has no instance, or the analysis has no operating values | Turn on **Values**, open an instance and select the transistor symbol. Use an operating point, DC sweep or transient analysis |
| A saved waveform changed after opening | Rereading a block can detect an overwrite even when the size and timestamps match | Reopen the waveform after the writer finishes. If the file differs from the run record, run the netlist again |
| No **Did not converge** marks | The run recovered, the failure was of another kind, the program omitted the names, or the inputs or report no longer match | Check the log and the exit code. Save the inputs and run again with kirimaspice v0.0.5 or later (`--result`). An old report can still be opened |
| **Retry the Same Step** is unavailable | An older simulator, unchanged settings or a failure outside a transient step, such as initial bias | Use a build with `retryStep/1` after v0.0.5. At a failed step choose **Change Settings…** and change a value such as `ITL4`. The notification works even without a waveform. |
| `gm` or another value shows **—** | The plot has no such signal | Select it and use **Run Again and Record It…** with kirimaspice v0.0.5 or later (`--probe`). If already requested, check `stderr.log` for unsupported parameters |
| A net has another name in the results than in the drawing | It belongs to a subcircuit. The drawing uses the names of the body | Read **Name in the results** in **Connections** |
| **Show in Netlist** refuses a library | The file is outside the workspace folder | Add its folder to `kirimasim.spiceLibraryFolders` |

More messages are in the reference, for [drawing](reference.md#when-a-spice-netlist-is-not-drawn) and for [editing](reference.md#when-a-spice-netlist-is-not-edited).

## Waveforms and Surfer

| What you see | Cause | What to do |
|---|---|---|
| The run has no waveform | Presets 1, 4 and 5 write none | Run again with preset 2 (VCD) or 3 (FST) |
| **This kirimasim cannot record the SHA-256 of a waveform…** | Presets 2 and 3 use an option that kirimasim 0.7.1 rejects | Use 0.7.2 or later, or choose **Open Setting** and turn off `kirimasim.waveformDigest` |
| **Surfer requires a local workspace folder.** | The window is connected to WSL2 or an SSH host | Copy the waveform to your machine yourself and open it there |
| A message that Surfer cannot be used for the file | Surfer is missing, or the setting is wrong | Set `kirimasim.surferPath` to the absolute path of Surfer |
| **The waveform differs from the completion record. Restore the original file or run the simulation again.** | The waveform was overwritten or edited | Restore it, or simulate again |
| The hash is shown, but the association is unverified | No record says which bytes the simulation wrote | See [the FAQ](faq.md#surfer-opens-my-waveform-but-its-contents-are-unverified-can-i-fix-that) |
| A message that Surfer did not find a signal | The path is misspelled or incomplete | Enter the full path, such as `top.clk`. The cursor has not moved |
| **Waiting for Surfer. It answers only while its window is visible…** | Another window covers Surfer completely, or it is minimized | Bring the Surfer window to the front. The selection then takes effect |
| **Surfer did not answer in time…** | The window stayed hidden for a minute | Open the waveform again and leave part of the Surfer window in view |
| Surfer started, but the selection is not confirmed | Surfer did not answer the extension | Check the signals and the cursor in Surfer, or open the file without selecting signals |
| **Use the Open Window** is not offered | The window was opened without signals, was closed, shows another file, did not answer in time or still waits for an earlier selection | Choose **Open in New Window** |
| The values at the sample look one step ahead | The waveform changes at the clock edge itself | Place the cursor [one tick earlier](faq.md#why-does-surfer-show-different-values-at-the-time-of-the-sample) |

## Formal verification and UNR

| What you see | Meaning | What to do |
|---|---|---|
| `INCONCLUSIVE` or `NOT_REACHED` | Nothing was found within the depth. This is no proof that the point is unreachable | Increase the depth, or use the other checker |
| `INCONCLUSIVE` although every target is decided (`LEGAL_PATH_UNDECIDED`) | The native checker stopped before it found a path of the full depth that satisfies the assumptions | Use the witnesses as they are. For the overall verdict run the checker again on the command line with a longer `--query-timeout-ms`, or simplify the assumptions |
| **trigger undecided** | The search for a path that triggers the assertion stopped early | Run the checker on the command line with `--antecedents` and a longer `--query-timeout-ms`. Until then the assertion may have tested nothing |
| **evidence unverified** | The witness is missing or does not fit the report | Run the checker again. The verdict stays as recorded |
| **conditions unclear** or **unknown entries**, with `CONDITION_UNREADABLE` or `UNKNOWN_ENTRY` | The report comes from a native checker newer than the extension | Update the extension. Until then read the named entries in the report itself |
| `TRACE_OMITTED` | The trace is larger than 512 KiB | Open the report as text, or check a smaller design or depth |
| **replay unverified** | The samples of a replay do not match its waveform | Run `kirimasim-unr analyze` again into a new directory |
| `NOT_RUN` after a U0 scan | A scan classifies counts and decides no reachability | Run formal verification for the point |
| **Provenance unverified: counts are not merged** | Nothing proves that both results come from the same design | Read the missing grounds in the comparison. See [the FAQ](faq.md#it-says-provenance-unverified-what-is-missing) |
| **kirimasim takes … as a pattern and would read other files. …** | The path of a source contains `*` or `?`, or a file or folder in it starts with `...` | Rename the file or folder. For a U0 scan, simulate again afterwards |
| A message that U0 scan cannot use an option | The simulation recorded a waveform or code coverage | Run a separate simulation with preset 1 and put its paths in the plan |
| The scan exits with code 2, and `stderr.log` names `sources` | kirimasim-unr is too old for kirimasim 0.7.1 | [Update kirimasim-unr](../README.md#scanning-a-unr-plan-v1) |
| A message that the RTL changed since simulation | The sources of the plan are no longer those of the simulation | Simulate again and update both paths in the plan |
| An `analyze` output does not open | It contains `UNREACHABLE` points or review candidates | The extension cannot show proofs yet. Use the output of `kirimasim-unr` |

## Regressions

| What you see | Meaning | What to do |
|---|---|---|
| **Missing replay results** | Some selected tests of a replay have no result | Check that `regression.json` and `results.jsonl` come from the same run |
| **Diagnostic reruns without original results** | The first attempt of a rerun test is missing | Restore the original `results.jsonl`. A passing rerun does not replace the first attempt |
| **Cannot show … from line … of results.jsonl. It is malformed or too large.** | A measurement, formal check or other recorded field cannot be read | The verdict stays. Read that line in `results.jsonl` |
| **… has no summary.json yet. Open a part alone: …** | `dv.py regress` of the UVM template did not finish, or still runs | Open `sim`, `evidence` or `formal` alone, or wait for the end |
| **Missing or unreadable part** | `summary.json` names a part that is absent or damaged | **Runs** names the part and the reason. Restore its directory and choose **Reopen Results** |
| **Conflicting summary** | `summary.json` and the results of a part differ, for example because one of them comes from another run | **Runs** shows both values. The attempts come from the parts |
| **Open the regression with these results first. …** | A failure group or comparison names a regression that is not open | Open the regression that the message names. If the directory has moved, open it at its new place. The hash decides |
| **An open regression has the same plan but other results. …** | Another run of the plan is open, or `results.jsonl` changed after the file was made | Open the original run, or run `triage` or `diff` again |
| **Several open regressions fit, and this older file has no hash of the results. …** | The file was written before kirimasim-regress `5133ed7` | Close the others, or make the file again with a newer version |
| **invalid or shared log directory** | Two attempts name the same log, or the directory cannot be used | The verdicts stay. Restore separate logs to preview them |
| **Attempt log preview expired. Check the file and choose Preview Attempt Log again.** | A log in the preview changed or was edited | Choose **Preview Attempt Log** again |
| No error list was recorded | An older result or a missing result file | Check the first error. For a list, use a [build after kirimasim v0.7.5](../README.md#error-places) that writes `error_places` and run again |
| The error list is malformed or cannot be read | Invalid fields, a shared directory or a changed result | Check the selected `result.json` and reopen the attempt. The first error remains usable |
| A location has no cursor or source | No exact waveform tick or no permitted source | Check the time unit and the selected inputs. For a diagnostic rerun confirm the original attempt number |
| An attempt has no **Go to Source** | Its first error names no file and line in a known form | Read the [log or the result](../README.md#viewing-a-saved-regression-v1) of the attempt |
| **Several files fit the name in the first error. Which one was used?** | The name fits the original and, for example, a modified copy beside the attempt | Choose the file that the simulation used. The path nearest to the attempt comes first |
| **No waveform was found for this attempt or its diagnostic rerun.** | The rerun left no VCD, FST or GHW file below its directory, or it was deleted | Check the directory in the details, or [run the attempt again](../README.md#running-a-failed-attempt-again) with waveforms |
| **Run Regression…** offers no tests to choose | The plan is a workbook or a CSV file, has only one test, or has more than 2,000 | Make a TOML copy of a workbook or CSV file with `kirimasim-regress plan export` and choose that. Select from a very long plan in a terminal |
| **Run UVM Regression…** does not offer `nightly` | The item table has no test with one of the tags `functional`, `evidence` and `formal`. `dv.py` would fail at the empty part | Choose `functional`, and the options that are offered |
| **Open the folder of a UVM project itself, the one with scripts/dv.py and vplan/.** | The workspace folder lies above or below the project | Open the project with [**Open UVM Project**](uvm.md#open-an-existing-project) |
| **dv.py ended before its summary. Check stderr.log.** | A tool or package is missing, the TOML copy of the item table is out of date, or a build failed | Read the last line of `stderr.log` in the run record. `python3 scripts/dv.py doctor` lists the tools, and `python3 scripts/dv.py vplan export` writes the copy again |
| `dv.py` does not find a tool that it finds in a terminal | VS Code was started without `KIRIMASIM`, `KIRIMA_TOOLS` or the entry of `PATH` | Set them in the profile of the shell on the workspace host, and restart VS Code. For WSL2 and Remote SSH, restart the server too |
| **The summary or one of its parts does not belong to the confirmed item table and tags. It was left unopened.** | The item table changed while `dv.py` ran, or another version of `dv.py` names other parts | Run it again without editing the table. To look at the result all the same, open its directory |
| Every test of a regression fails at once, and its log says that no simulator was found | The jobs do not get `kirimasim.executablePath` | Set `command` under `[simulator.kirimasim]` in `kirimasim-regress.toml`. For a plan with scripts of its own, put the simulator on the `PATH` of the shell that starts VS Code |
| Every test of a regression fails at once, and the first error says that a file cannot be opened | The root of the plan is not the folder that contains its files | Check the root in the dialog. For a workbook, choose another folder when the extension asks |
| A failed attempt has no **Rerun Failed Attempt…** | The regression has no `plan.json`, or the attempt belongs to the part `evidence` of the UVM template | Start `kirimasim-regress` or `dv.py` yourself |
| **Where Are the Files That the Plan Names?** | The regression records no root in this folder. It comes from another host, or from kirimasim-regress before `84029e6`, which kirimasim-uvm-template pinned on 2026-12-25 | Choose the folder in which `kirimasim-regress` or `dv.py` was started, usually the one with `plan.toml` or `project.toml` |
| The rerun fails at once, and its first error says that kirimasim was not found | The runner looks for the simulator on `PATH` or in a variable such as `KIRIMASIM`. `kirimasim.executablePath` does not reach it | Set the variable where VS Code starts, or put kirimasim on `PATH`, and restart VS Code |
| The rerun fails at once, and its first error says that a file cannot be opened | The root of the plan is not the folder that contains the scripts and sources of the plan | Open the regression at its original place, or choose the other folder when the extension asks |
| The rerun passes, but nothing was fixed | The RTL, the scripts or the tools on disk differ from those of the first run | Compare the commit and the tools in the details of both attempts |
| **Cancel** takes long | `kirimasim-regress` ends its jobs one after the other, each with its grace period | Wait. Ending it by hand can leave simulations running |
| The run is **End unconfirmed** after **Cancel** | `kirimasim-regress` did not finish in time and was ended. Its simulations may still run | Look for them on the host of the files, and end them yourself |

## UVM projects

The [UVM guide](uvm.md#troubleshooting) has its own table for project creation.

## A push from a Mac stopped

If the [local hook](../README.md#building-and-testing) stopped a push, run `./scripts/check-macos.sh` with the commit printed after `macOS: checking`. Check that the shell running Git can find Node.js 24, npm and both Python 3.12 and 3.14. If you fixed a test in the working tree, commit the fix before trying the push again.

## Reporting a problem

Try to reproduce it with the [bundled example](example) or the [sample sources](../test/fixtures) first. These may be shared freely.

| Include | Leave out |
|---|---|
| The exact text and code of the message | RTL, logs and waveforms of your own project |
| The versions of VS Code, Python, the extension and the tool | User names, host names and absolute paths |
| Whether the folder is local, in WSL2 or on an SSH host | `request.json`, which contains your paths |
| The lines of **Kirimasim: Show Log** around the failure | Screenshots that show file names of your project |

The extension masks common passwords and keys on the screen, but not every secret. Read the text before you send it.
