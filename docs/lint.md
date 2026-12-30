# Plan for showing lint findings in SystemVerilog source

[日本語](lint.ja.md) · [README](../README.md) · [Extension specification](spec.md) · [kirima-lint roadmap](https://github.com/kurochan001/kirima-lint/blob/main/docs/PLAN.md#vscode-plan)

**This feature is planned. The current extension does not provide it.** The first goal is to open a saved JSON report and see which expression deserves attention and which inputs expose the problem in the source being edited. The P numbers belong to kirima-lint. The extension keeps its V0–V4 milestones.

## In the editor

Consider this line in a testbench.

```systemverilog
    if (got != exp) $error("mismatch");
```

- **Squiggle and line end.** Underline `got != exp` and show “⚠ X/Z can hide a mismatch” after the line. Turning the annotation off leaves the code intact. For several findings on one line, show the most severe one and a count of the others.
- **Hover.** Pointing at the expression brings up the evidence and an example for `KL-TB-001`. With `got = 8'b0000_000x` and `exp = 8'b0000_0000`, the comparison returns X and the branch skips `$error`. Label the values as illustrative.
- **Problems.** List findings with a verified range and severity, showing the source, rule ID and severity. Keep other findings in the report with the reason. Even with line-end text turned off, users should be able to reach each expression and read the details from the keyboard.

## Order of work and completion criteria

| Phase | User action | Acceptance check |
|---|---|---|
| P1 | Open a selected JSON report and see squiggles, line-end summaries, hovers and Problems together | Without the CLI, two fixed examples for RTL and a testbench mark the intended expressions. The controls stay silent. Toggling the display leaves the files unchanged. |
| P2 | Opt into automatic lint on save for a selected configuration and follow links to related declarations | Coalesce consecutive saves. A late result from an older run cannot replace the latest one. Changing the declaration invalidates the old link. |
| P3 | Preview Quick Fix diffs by intent and distinguish new findings, known debt and reviewed waivers | Cancel leaves no edits. Apply only the chosen change and check it again with the same configuration. Never waive known debt automatically. |
| P5 | Check the whole project and open the corresponding lint report from a kirimasim-regress run record | Include unopened files in Problems. Keep results with different tops or defines separate and distinguish a run skipped by lint from a DUT failure. |

For the comparison above, P3 would offer `got !== exp` when matching X or Z values in the same positions are allowed. When any X or Z must fail, offer `$isunknown({got, exp}) || (got !== exp)`. Let the user choose the intent. If the mask is unclear, provide an explanation only.

## Responsibilities

1. **kirima-lint** records ranges, evidence, inputs and configuration in the [proposed report format](https://github.com/kurochan001/kirima-lint/blob/main/docs/PLAN.md#lint-report) `kirima-lint.report/1`. The extension does not parse SystemVerilog again.
2. **The existing Python service** checks the report version, required fields, paths, input hashes and configuration on the workspace host. For P1, pin a complete test report and its reference configuration together. From P2 the service runs the CLI there too. Restricted Mode starts neither the service nor the CLI. Lint on save defaults to off. RUN-01 requires confirmation for each run. The P2 proposal would allow automatic runs on subsequent saves only for the session, folder, executable and configuration the user approved. Stop on any change to that scope. Keep asking on each run until the specification covers this exception.
3. **The TypeScript extension** uses a dedicated `DiagnosticCollection` for verified editable documents, `TextEditor.setDecorations` with `after.contentText` for summaries, hovers for details and code actions for fixes. Reuse the rendering approach of [coverage marks](../src/details.ts). Leave the read-only previews of UI-06 and diagnostics from other extensions intact. When a language diagnostic has the same original ID, location and cause, avoid a duplicate and retain the extra context in the hover.

Render report messages as plain text. Verify `relatedLocations` before opening declarations. Of the suggestions in `remedies`, preview edits only for rules that the extension supports. Never execute commands or follow links supplied in messages.

## Examples to check in both repositories

- **Range.** On line 3, the example above starts its comparison at column 9 and ends just before column 19 in one-based UTF-8 bytes. Converting both ends with the [column helper](../src/records.ts) gives zero-based UTF-16 offsets 8 and 18 on line 2 in VS Code. Test comments with Japanese text and emoji before the expression, a leading BOM and CRLF as well.
- **RTL.** For `KL-RTL-001`, mark the part-select in `sample[7:0] >>> 1`. When the low byte is `8'h80`, the result is `8'h40`. The control `$signed(sample[7:0]) >>> 1` gives `8'hc0` without this warning. In P2 follow the link to the original signed declaration.
- **Invalidation.** Unsaved edits, dependency changes, configuration switches and folder removal clear only the affected lint marks and fixes. Recheck inputs and document versions just before an edit. For references outside the root, ambiguous macro expansions or columns inside a character, show the reported coordinates and reason without navigation or edits.
- **Analysis status.** Display findings when analysis completes and the policy gate fails. Explain incomplete, damaged and unsupported reports without reporting zero warnings. Repeat with identically named files in separate roots.
