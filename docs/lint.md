# Show saved lint findings in SystemVerilog source

[日本語](lint.ja.md) · [README](../README.md) · [Extension specification](spec.md) · [kirima-lint roadmap](https://github.com/kurochan001/kirima-lint/blob/main/docs/PLAN.md#vscode-plan)

**Use a development build of the extension.** The v0.1.0 release predates lint support. You can read a saved `kirima-lint.report/1` report without installing or running the CLI. The P numbers below refer to kirima-lint. The extension uses V0–V4.

| Available now | Still open |
|---|---|
| P1 saved reports, P2 [declarations and macro arguments](#macro-arguments-and-randomization) | P2 automatic lint on save requires a decision on RUN-01 |
| P3 [read-only comparison previews](#preview-a-comparison) and [review checks](#verify-review-decisions) | Applying a fix and rerunning lint |
| P5 diagnostics in unopened files and [opening a lint gate folder](#open-a-pre-regression-lint-gate) | Opening the corresponding report directly from a kirimasim-regress run record |

## Open a report

1. Open the trusted folder where kirima-lint ran. To try the [fixed examples](../test/fixtures/lint), open that directory as the workspace folder. Open `tb/check.sv` in the editor.
2. Run **Kirimasim: Open Lint Report…**. Choose `tb/report.en.json` or `tb/report.ja.json` and then `tb/selected.json`. Keep the tool, profile, effective configuration and inputs from the selected run independently, including roles and any `setupFiles` for TOML and file lists. See the [reader contract](interfaces.md#saved-lint-reports-p1). Copying the report to make the selection defeats the check. File hashes check consistency only.
3. Look in **Problems** and hover over the comparison. **Show Lint Findings…** also lists reasons for locations that cannot be marked. Choose a verified finding to open its source. Use the keyboard to show the hover at the cursor. A gate of `fail` with a complete analysis still has findings. An incomplete analysis gives a warning.
4. **Toggle Lint Summaries** hides or shows the text after each line without changing any code or diagnostic. **Clear Lint Reports** closes all selections. To replace just this folder's selection, open `rtl/report.en.json` with `rtl/selected.json` and inspect `rtl/shift.sv`.

![In tb/check.sv, VS Code underlines got != exp on line 3 and adds a warning at the end of the line. Problems lists KL-TB-001 with two declarations on line 2.](images/lint-editor.png)

This is step 3 with `tb/report.en.json`. Only line 3 has a warning. [Hover over the underline](#in-the-editor) to see why, then [preview the same check used on line 7](#preview-a-comparison).

One selection is active per workspace folder. **Problems** lists findings with verified ranges across the selected inputs, including unopened files. Opening a report does not open source tabs. Closing a tab keeps its diagnostics. Hovers and line-end summaries appear after the editor text matches the saved source. A change to the report, selection, policy or any input invalidates that selection. Reopen it after checking the files. Rerun kirima-lint separately after changing search settings or when a waiver expires. This version reads up to 256 input, setup and policy files, 2,000 findings and 64 MiB in total, subject to the reader's file and message limits. It does not run on save or apply fixes.

## Identify the selected configuration

The notification and **Show Lint Findings…** include the profile and the first 12 digits of `configSha256`. Compare these with the report when tops or defines differ. The label omits define values. The reader verifies the full configuration and digest.

Use the notification to list only that report's findings. Replacing or clearing the report disables its old action, even if the next report uses the same settings. Run the command from the palette to search across all selected folders by name, position or configuration.

## Project diagnostics in Problems

With all source tabs closed, open a saved report and its selection. Choose a **kirima-lint** entry in **Problems** to open that file. A matching diagnostic from the language service takes precedence even before you open the file. The finding stays in **Show Lint Findings…** and its hover remains available. A new selection replaces the previous diagnostics in that folder only. **Clear Lint Reports** also clears unopened files. No project scan or regression starts.

## Open a pre-regression lint gate

In the trusted project where lint ran, choose **Kirimasim: Open Lint Gate…** and select the output directory of [kirima-lint’s gate](https://github.com/kurochan001/kirima-lint/blob/main/docs/GATE.md). Keep that directory under the project root. The command reads only the fixed pair `report.json` and `selected.json` and the inputs they identify. It never starts lint or DUT tests. Use a trusted copy of the pair. Replacing both files can defeat a consistency check.

To try it locally, open the [mixed project](../test/fixtures/lint/project) as your workspace and choose `en` or `ja`. The expected result is a failed lint gate with one new finding, one known debt and one waiver. Use **Show Lint Findings…** for details.

![With all source tabs closed, the list shows known lint debt, a new finding and a waived finding. Problems shows one warning each in rtl/check.sv and tb/check.sv.](images/lint-findings.png)

**The list has three findings and Problems has two.** The waiver covers line 10 of `tb/check.sv`. The third entry in the list shows who reviewed it and when it expires.

A completed run with exit 0 passes and may still have findings. Exit 1 fails the lint policy. Exits 2 and 3 are incomplete and cannot supply a decision. The gate contains no DUT execution status. Check the regression record before concluding that a DUT test ran, failed or was skipped. Direct links from kirimasim-regress await a recorded reference.

## Open a report with its recorded exit code

Open the [mixed project](../test/fixtures/lint/project) itself as the workspace folder. Choose `en/report.json` followed by `en/selected.json`. For Japanese use both files under `ja`. Each selection includes the CLI exit code and the SHA-256 of the exact report bytes. Changing languages, reformatting the JSON or changing line endings changes the digest.

The results include known debt in `rtl/check.sv`, a new comparison in `tb/check.sv` and one waived comparison. Follow the RTL finding to `rtl/sample.svh`. Only the new comparison offers previews. The waived one stays in the list without a mark. For the original examples above, the single selection per profile remains valid in both languages.

## Verify review decisions

The reader compares each rule ID and fingerprint with the selected baseline and waivers. One approval can cover exactly one finding. When the same pair occurs more than once, every occurrence stays new. A waiver applies through the end of its expiry date in UTC. A known debt or waiver can leave the gate passing with findings.

The opening notification also lists nonzero review counts. An ambiguous match counts one repeated rule and fingerprint pair. Unmatched debt and unused waivers have no corresponding finding. An expired waiver can also be unused or ambiguous. These counts can overlap and do not change the recorded gate. An unmatched entry alone does not establish that the issue is fixed. Check `policyNotes` in the report and review the selected baseline and waivers.

In **Show Lint Findings…**, find a waived item by reviewer or expiry date. Select it to read the reason. The first applied waiver to expire invalidates the selection, including its diagnostics and comparison previews. The reader checks the UTC date even if no file changed. An unused waiver has no effect on the display.

If a report disagrees with its policies, check for duplicate entries, overlapping approvals or an expired waiver. Review the occurrences and rerun kirima-lint. Editing the status in the report breaks the check.

## Check the header search order

For projects with headers, generate both files with a kirima-lint build that records the name and resolved path of each include in `inputs[].includes`. The reader traces every input from the sources and checks the including directory before the ordered `includeDirs`. A new match at an earlier location invalidates the report even if the old header is unchanged.

The search checks up to 4,096 candidates in total. Use workspace-relative paths and literal search directories. The reader declines system headers, symbolic links, `sourceAliases`, `directoryAliases` and older reports with inputs it cannot trace to a source.

In a mixed project the most specific entry in `roleDirs` determines the role of each input. An enclosing `externalDirs` entry takes precedence. Check that all of these directories exist inside the workspace without links. A mixed report without directory assignments cannot provide a verified comparison preview.

## Follow a related location

Select `sample[7:0]` in `rtl/shift.sv` from **Show Lint Findings…** or put the cursor inside it. Run **Kirimasim: Show Related Lint Locations…** and choose **signed source** in the English example. The editor selects `sample` in the declaration on the first line. **Problems** also links locations in this same document. The hover lists all related positions for this finding.

For another file, the command checks the report, selection and all inputs before opening the target. It compares the open document with the checked source and selects just the verified range. If the file changes while you choose, reopen the report after checking the inputs. Unmapped macros, positions outside the input set and external sources have a reason in place of a link.

## Macro arguments and randomization

Open `macro/report.en.json` with `macro/selected.json` from the [examples](../test/fixtures/lint). Two calls through nested macros share an expansion position. Choose **Show Lint Findings…**. The related coordinates distinguish the two findings. Select either finding, then the caller’s `?` or its `%s` format specifier. **Show Details** keeps the explanation available. The expansion itself has no underline, source link or fix. An argument must have an independently checked physical range to be selectable.

Open `random/report.en.json` with `random/selected.json`. In `random/stimulus.sv` the first warning marks `tr.randomize()` and links to `assert`. On `==` use **Show Related Lint Locations…** to distinguish the two `addr` operands from the class member and the caller’s variable. The explicit `this.addr == local::addr` is a control. Both examples have a `report.ja.json` with the same positions.

## In the editor

In the [first example](#open-a-report), hover over `got != exp` on line 3 of `tb/check.sv`.

![The top of the hover shows inputs that make the comparison return X and skip the error branch, with links to the declarations of got and exp.](images/lint-hover.png)

- **Squiggle and line end.** Underline `got != exp` and show “⚠ An X result skips the error branch.” after the line. Turning the annotation off leaves the code intact. For several findings on one line, show the most severe one and a count of the others.
- **Hover.** With the example inputs `got = 8'b0000000x` and `exp = 8'b00000000`, the comparison returns X and the branch skips `$error`. Follow `check.sv(2, 42)` to the declaration of `got` or `check.sv(2, 47)` to the declaration of `exp`.
- **Problems.** List findings with a verified range and severity, showing the source, rule ID and severity. Keep other findings in the report with the reason. Even with line-end text turned off, users should be able to reach each expression and read the details from the keyboard.

## Preview a comparison

In `tb/check.sv` keep the selection from **Show Lint Findings…** or put the cursor inside `got != exp`. From **Quick Fix** or the Command Palette choose **Kirimasim: Preview Lint Comparison…** and pick how to handle X and Z. You can cancel without changing the file.

![The comparison picker offers Reject any X or Z and Accept matching X and Z bits and explains the effect of each choice.](images/lint-choices.png)

| Intent | Expression in the preview | Effect |
|---|---|---|
| Reject any X or Z | `$isunknown({got, exp}) \|\| (got !== exp)` | Even matching unknown bits trigger the error branch |
| Accept matching X and Z bits | `got !== exp` | Identical uninitialized values can pass |

Choose **Reject any X or Z** to see the original expression on the left and the proposed change on the right.

![The KL-TB-001 diff for line 3 shows got != exp on the left. On the right, $isunknown checks both operands before the !== comparison.](images/lint-diff.png)

Both sides of the diff are read-only. It shows just the comparison. A change of report or inputs invalidates the preview. The command never edits the source or reruns the CLI. Applying a fix and rechecking it remain future work.

Only a new `KL-TB-001` warning in a project testbench with two simple names on one line and a verified suggestion qualifies. A comment, complex operand or unsupported replacement leaves the explanation available in the hover. **Show Lint Findings…** distinguishes new findings, known debt and waived findings.

## Order of work and completion criteria

| Phase | User action | Acceptance check |
|---|---|---|
| P1 | Open a selected JSON report and see squiggles, line-end summaries, hovers and Problems together | Without the CLI, two fixed examples for RTL and a testbench mark the intended expressions. The controls stay silent. Toggling the display leaves the files unchanged. |
| P2 | Opt into automatic lint on save for a selected configuration and follow links to related declarations | Coalesce consecutive saves. A late result from an older run cannot replace the latest one. Changing the declaration invalidates the old link. |
| P3 | Preview Quick Fix diffs by intent and distinguish new findings, known debt and reviewed waivers | Cancel leaves no edits. Apply only the chosen change and check it again with the same configuration. Never waive known debt automatically. |
| P5 | Check the whole project and open the corresponding lint report from a kirimasim-regress run record | Include unopened files in Problems. Keep results with different tops or defines separate and distinguish a run skipped by lint from a DUT failure. |

## Responsibilities

1. **kirima-lint** records ranges, evidence, inputs and configuration in the [report format](https://github.com/kurochan001/kirima-lint/blob/main/docs/PLAN.md#lint-report) `kirima-lint.report/1`. The extension does not parse SystemVerilog again.
2. **The existing Python service** checks the report version, required fields, paths, input hashes and configuration on the workspace host. For P1, pin a complete test report and its reference configuration together. The proposed automatic part of P2 would run the CLI there too. Restricted Mode starts neither the service nor the CLI. Lint on save defaults to off. RUN-01 requires confirmation for each run. The P2 proposal would allow automatic runs on subsequent saves only for the session, folder, executable and configuration the user approved. Stop on any change to that scope. Keep asking on each run until the specification covers this exception.
3. **The TypeScript extension** uses a dedicated `DiagnosticCollection` for verified editable documents, `TextEditor.setDecorations` with `after.contentText` for summaries, hovers for details and code actions for fixes. Reuse the rendering approach of [coverage marks](../src/details.ts). Leave the read-only previews of UI-06 and diagnostics from other extensions intact. When a language diagnostic has the same original ID, location and cause, avoid a duplicate and retain the extra context in the hover.

Render report messages as plain text. Verify `relatedLocations` before opening declarations. Of the suggestions in `remedies`, preview edits only for rules that the extension supports. Never execute commands or follow links supplied in messages.

## Examples to check in both repositories

Line 3 of [the testbench](../test/fixtures/lint/tb/check.sv) includes four leading spaces.

```systemverilog
    if (got != exp) $error("mismatch");
```

- **Range.** On line 3, the example above starts its comparison at column 9 and ends just before column 19 in one-based UTF-8 bytes. Converting both ends with the [column helper](../src/records.ts) gives zero-based UTF-16 offsets 8 and 18 on line 2 in VS Code. Test comments with Japanese text and emoji before the expression, a leading BOM and CRLF as well.
- **RTL.** For `KL-RTL-001`, mark the part-select in `sample[7:0] >>> 1`. When the low byte is `8'h80`, the result is `8'h40`. The control `$signed(sample[7:0]) >>> 1` gives `8'hc0` without this warning. Follow the link to the original signed declaration.
- **Invalidation.** Unsaved edits, dependency changes, configuration switches and folder removal clear only the affected lint marks and fixes. Recheck inputs and document versions just before an edit. For references outside the root, ambiguous macro expansions or columns inside a character, show the reported coordinates and reason without navigation or edits.
- **Analysis status.** Display findings when analysis completes and the policy gate fails. Explain incomplete, damaged and unsupported reports without reporting zero warnings. Repeat with identically named files in separate roots.
