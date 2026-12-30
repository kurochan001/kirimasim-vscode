# Interfaces and integration specification

[日本語](interfaces.ja.md) · [README](../README.md) · [Specification](spec.md) · [Acceptance tests](acceptance.md) · [Glossary](glossary.md) · [FAQ](faq.md)

Draft specification 0.2 · Updated 2026-12-30

## 1. Versions referred to

The table lists the contracts the extension reads and the plans it tracks. These links identify specific revisions. See [integration results](acceptance.md#integration-results) for the tools used in the tests. The extension does not fetch these repositories.

| Provider | Contracts checked |
|---|---|
| kirimasim | [CLI](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/spec/CLI.md), [design introspection](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/spec/INTROSPECTION_SPEC.md), [coverage](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/spec/ASSERTION_COVERAGE_SPEC.md) |
| kirimasim 0.7.1 | [P8 instance parents and string bytes](https://github.com/kurochan001/kirimasim/blob/e7a1e0c8ec14e071816d09c5d89eeeda22cd0157/docs/spec/INTROSPECTION_SPEC.md), [P12 source names, K1, M4 and M5](https://github.com/kurochan001/kirimasim/blob/e7a1e0c8ec14e071816d09c5d89eeeda22cd0157/docs/spec/ASSERTION_COVERAGE_SPEC.md) and [counter semantics](https://github.com/kurochan001/kirimasim/blob/e7a1e0c8ec14e071816d09c5d89eeeda22cd0157/docs/spec/VALUE_SEMANTICS.md) |
| kirimasim-formal | [CLI added by the InFormal fork (Japanese)](https://github.com/kurochan001/kirimasim-formal/blob/2e6dd928f2a91f3792948bd2de36adc9cdc6eb3f/kirima/README.ja.md), [output of verdicts and VCD references](https://github.com/kurochan001/kirimasim-formal/blob/2e6dd928f2a91f3792948bd2de36adc9cdc6eb3f/crates/informal-cli/src/bin/kirimasim-formal.rs) |
| kirimasim-formal-native | [slang + Z3 checker](https://github.com/kurochan001/kirimasim-formal-native/blob/71b5a55335dda0256ff2bb2434da3f0ba2bc34e4/README.md), [output of verdicts and traces](https://github.com/kurochan001/kirimasim-formal-native/blob/71b5a55335dda0256ff2bb2434da3f0ba2bc34e4/src/main.cpp) |
| kirimasim-formal-tests | [Shared specification of both checkers (Japanese)](https://github.com/kurochan001/kirimasim-formal-tests/blob/bd45d8b208ee0324d142b922406e3f6812475fd2/docs/spec.ja.md) |
| kirimasim-unr | [Specification 0.2 (Japanese)](https://github.com/kurochan001/kirimasim-unr/blob/ac8f5778eed5cabc7def1dc2d8830afb3d315c60/docs/spec.ja.md), [per-point output](https://github.com/kurochan001/kirimasim-unr/blob/ac8f5778eed5cabc7def1dc2d8830afb3d315c60/kirimasim_unr/scan.py), [publishing the completion record](https://github.com/kurochan001/kirimasim-unr/blob/ac8f5778eed5cabc7def1dc2d8830afb3d315c60/kirimasim_unr/report.py), [reading source names](https://github.com/kurochan001/kirimasim-unr/blob/a34e720897bd37dc67fb26634644b2dc38128abc/kirimasim_unr/coverage.py) |
| kirimasim-uvm-template | [create/1 and preview confirmation](#uvm-create1), [tested template](https://github.com/kurochan001/kirimasim-uvm-template/commit/78a6571addd3654e99273e132e74ce52552499f8), [summary of a regression](https://github.com/kurochan001/kirimasim-uvm-template/blob/1c39c8a3f1a06a0536f8687148ea11093521e854/docs/manual/REFERENCE.md#summary-of-a-regression) and [its writer](https://github.com/kurochan001/kirimasim-uvm-template/blob/1c39c8a3f1a06a0536f8687148ea11093521e854/scripts/regression.py) |
| kirimasim-regress | [Regression output](https://github.com/kurochan001/kirimasim-regress/blob/b5c0c29892ec4a790e5c259677bd9227fb30e53c/README.md), [records](https://github.com/kurochan001/kirimasim-regress/blob/b5c0c29892ec4a790e5c259677bd9227fb30e53c/src/kirimasim_regress/run/regression.py), [reading and identifying attempts](https://github.com/kurochan001/kirimasim-regress/blob/b5c0c29892ec4a790e5c259677bd9227fb30e53c/src/kirimasim_regress/report.py), [failure groups](https://github.com/kurochan001/kirimasim-regress/blob/b5c0c29892ec4a790e5c259677bd9227fb30e53c/src/kirimasim_regress/failure_signatures.py), [comparisons](https://github.com/kurochan001/kirimasim-regress/blob/b5c0c29892ec4a790e5c259677bd9227fb30e53c/src/kirimasim_regress/history.py), [bisections](https://github.com/kurochan001/kirimasim-regress/blob/b5c0c29892ec4a790e5c259677bd9227fb30e53c/src/kirimasim_regress/bisecting.py) |
| Future plans of the main project | [P13 waveform integration](https://github.com/kurochan001/kirimasim/blob/e346357ceae6a465df6c5b267039b09a81aa8012/docs/notes/p13-waveform-viewer-plan.md): plan approved. [P14 integrated debugging](https://github.com/kurochan001/kirimasim/blob/bfe2f374c50ce29c0481895ee8991ff6bfa343af/docs/notes/p14-integrated-debug-plan.md): plan approved |

## 2. Rules for reading reports

**IO-01 Common**　JSON is UTF-8, and inputs are identified by `schema` even when they share the file name `report.json`. Unknown fields added within a known version may be ignored. A missing required field, a wrong type, a duplicate key, an unknown version or broken JSON quarantines that input, and the file name, the field at fault and the reason are shown. An unknown state name is shown as written and never treated as success. If loading a new directory finds several candidates, the user chooses. Existing run results are not removed.

Integer fields reject `true`, `false` and fractions. `NaN` and `Infinity` are not accepted either. Values that could lose precision, such as counters, seeds and time in steps, are checked on the Python side and sent as decimal strings. Not obtained, `null` and zero are distinguished. When the measured exit code, the exit code in the file and the value expected by the specification disagree, their sources are shown side by side and the run is not counted as a pass.

### Saved lint reports (P1)

The [editor examples](../test/fixtures/lint) pair `kirima-lint.report/1` with an independently retained selection. Send `results.open` with `path` and `lintSelection` relative to the workspace root. For **Open Lint Gate…**, use `report.json` and `selected.json` from the chosen directory and add `lintGate: true` to require both receipt fields. Otherwise omit the flag. The selection contains `tool`, `profile`, `configuration`, `inputs` and any `setupFiles`. A [gate receipt](lint.md#open-a-report-with-its-recorded-exit-code) also has both `reportSha256` (64 lowercase hexadecimal digits for the raw report) and `exitCode` (the integer observed by the caller). Each must match the selected report. Supplying just one is invalid. Retain the order and roles of inputs. Each setup file (TOML or a file list) has a `path` and `sha256`. The reader compares the identities, recomputes `configSha256` over the first three fields as compact, recursively key-sorted UTF-8 JSON and checks the exact bytes of sources, dependencies, setup and policy files. Counts, analysis status and the gate must agree with the selected checks and findings. Known debt needs a baseline entry and a waiver needs a matching entry valid on the UTC date of opening. No links are followed. Exit 1 with complete analysis has findings. Exit 2 or 3 is incomplete.

The result has `kind=lint`. Read `results.list` with `view=lint`. Each finding keeps its reported coordinates. A verified `range` holds zero-based start line and UTF-16 column followed by the exclusive end line and column. The editor compares the digest of its own text after newline normalization with `editors[].textSha256`. A missing range has a reason. The `related` array, when present, applies the same checks to each `relatedLocations` entry and preserves the order and optional message. `results.check` rechecks the original bytes of the full set in `watchedPaths`. `results.close` releases the selection.

The reader checks the entire baseline and waiver files, including unused entries. A `(ruleId, fingerprint)` pair must be unique across both. It recomputes `new`, `known-debt` and `waived` from occurrence counts, policy entries and UTC dates. Only a waived finding can carry a `waiver` and the record must match exactly. An expired approval still marked as waived returns `STALE_REFERENCE`. Conflicting decisions return `INVALID_INPUT`.

The `policyCounts` object in `results.open` counts repeated keys (`ambiguous`), unused baseline entries (`unmatched`), unused waivers (`unused`) and expired waivers (`expired`). The reader recomputes the four counts from checked inputs at open time, independently of `policyNotes` text and the number of findings. Categories can overlap.

For a verified waiver, `results.list` returns `waiver.reason`, `waiver.reviewer` and `waiver.expires`. After the last valid UTC date of any applied waiver, `results.check` returns `changed` with the waiver file path, even for an empty `paths` array. The extension schedules this check and also checks the deadline when the window regains focus.

For mixed projects with `roleDirs`, compare each role to the closest matching parent directory. A matching `externalDirs` takes precedence at any depth. Check each mapped finding against the input role and scope before making links. Up to 4,096 classification directories are allowed. Refuse directory and source aliases.

Each entry in `inputs[].includes` has a `name` and a `path`. The response includes earlier missing header candidates in `watchedPaths`. `results.check` confirms that these paths are still absent. Each file in a cycle is visited once.

When a project finding has `unmappedReason=macro`, retain its independently checked `relatedLocations` for navigation from the list. There is no source range, diagnostic or edit for the expansion itself. Reject links from locations outside the selected inputs, external sources and waived findings.

For a supported `KL-TB-001` suggestion the reader sends `comparison.intents` and `comparison.originalSha256`. It verifies the proposed changes for `reject-unknown` or `match-unknown` and withholds the report’s `remedies`. The editor checks the actual expression against the hash before constructing the diff.

### IO-02 Simulation

From `kirimasim.result/1`, read `tool`, `stage`, `exit_code`, `args`, `seed`, `files` and `timing`. Show `diagnostics` and `first_error` when present. Never decide that a test passed or failed from the process exit code alone.

| Input | Handling in Runs |
|---|---|
| `stage` is not `simulation` | Show the stage reached and the end reason. Analysis alone with exit code 0 still means no simulation was run. Do not require `end` or `reports` |
| `stage=simulation` | Check `end.reason`, `end.time` and `reports`. Distinguish `finish`, `quiescent` and `stop`. A `time_limit` with exit code 0 under `--max-time-ok` is still a cut-off |
| `reports.assertion_failures=null` | Includes a `$error` of unknown origin, so the count is unknown. Keep the error count. Do not treat it as zero or as broken |
| `reports.assertion_failures` is an integer | The number of failures of assert / assume without `else`. They are already included in `reports.error`, so do not add them again. Zero does not mean every assertion succeeded |
| `reports.timing_violations` | Show the count separately when present. It is a warning, and the exit code may be 0. If an older version lacks the field, it is not obtained |

Relative paths in `files.waveforms` and `files.coverage` are resolved from the directory of the run. If the base cannot be recovered uniquely from the history alone, ask the user to choose. Never match by the last component of a file name alone. Keep the decimal string of `end.time.steps` and its precision.

The reader recognizes a V1 `runs/<id>/result.json` by its location and the fixed `--state=4`, `--top=`, `--result=` and `--coverage=` argument prefix. The output options must name the original pair in that directory. Each `files.coverage` entry must then name `runs/<id>/coverage.json` relative to the workspace root without symbolic links. For a different reference, working directory or link to another file inside the root, return `COVERAGE_PATH_MISMATCH`, state `unexpected` and `expectedPath` before reading that file. An empty list is valid. Other simulation results still support multiple coverage files.

For results with `files.coverage_sha256` ([kirimasim #280](https://github.com/kurochan001/kirimasim/issues/280), checked at `00e538d1f030`), pair entries by index with `files.coverage`. Compare each 64-digit lowercase hexadecimal SHA-256 with the exact bytes to be parsed, including the final newline. Keep the simulation summary and any unaffected measurements.

| Recorded hash | Reader response |
|---|---|
| Matches | `coverage[i].verified=true` on load. Measurement details include `provenance.coverage.verified=true` |
| Field absent | Load with both flags false. Standalone coverage has no simulation association |
| Differs | `COVERAGE_HASH_MISMATCH`, state `mismatch`, `expectedSha256` and observed `sha256`. Skip this file before parsing |
| Invalid | `COVERAGE_HASH_INVALID`, state `invalid`. Skip the affected entry, or all entries if the field is not an array of the required length |

For a simulation with several coverage references, keep the zero-based `files.coverage` index in **Runs**, measurement labels and the comparison picker. Use `file` from a `results.list` item or `provenance.coverage.path` from `results.detail`. Look up that path in the `coverage` array returned by `results.open`, matching the `path` field of a `loaded` entry. Display its recorded `reference`, which can be relative to the run directory. Missing and duplicate entries keep their positions. The index is independent of the source file number in a measurement's coordinates.

Within one result, the reader tracks the resolved path and the device and inode of each regular file it opens for coverage. A repeated path or file is skipped before reading its bytes. The `unreadable` entry and `COVERAGE_UNREADABLE` warning both carry `duplicateOf`, the first field name (for example `files.coverage[0]`). This also applies when the first read found a hash mismatch. Independent files with identical bytes retain their own measurements.

U0 preflight rejects invalid or mismatched hashes. Its preview returns `coverageVerified` for the simulation association. The UNR manifest separately identifies the bytes read at scan time. Matching those hashes in UI-09 cannot establish what an older simulator wrote.

**First error (MAP-02, UI-06)**　For a simulation that emits `first_error`, the V1 runner compares the selected inputs with their pre-launch SHA-256 values at completion, including on nonzero exits. After hashing the last source, the runner checks the identity, size and timestamps of all selected sources against their values at launch. A change or failed check sets `sourcesVerified=false`. The runner retains the result and exit code but the reader withholds `firstErrorSource`.

For an unlinked `runs/<id>/result.json`, the reader checks the request and result hashes, the original workspace and working directory, the tool name and version, the exit code, and the exact argument list including source order and measurement options. With `sourcesVerified=true`, a positive line and an exact match between `first_error.file` and a selected input, `results.open` returns `firstErrorSource` with `path`, `sha256`, one-based `line` and optional byte `column`. Both coordinates are decimal strings. No coverage row is created.

For the first error, only an explicit `results.detail` request with `runId`, `itemId="firstError"`, `source=true` and a byte `offset` starting at 0 requests RTL. The rule for [line directives](#5-mapping-sources-signals-and-time) applies. The response uses the same checked blocks as the definition preview in IO-05, under `firstErrorSource`. The extension retains the original coordinates in Runs. For an exact column, a nonempty message and kind `error` or `fatal`, it adds one error to Problems for the run's latest preview. Editing an input, closing the run or losing the connection clears only the affected diagnostic.

**Error locations (IO-02, IO-06).** [CLI 2.8](https://github.com/kurochan001/kirimasim/blob/41245c269/docs/spec/CLI.md#28-the-result-file-approved-2026-11-29) adds optional `error_places` to `kirimasim.result/1`. Preserve first-report order for up to 100 distinct combinations of kind, file, line, column and scope. Keep positive counts and `error_reports_omitted` as decimal strings. The latter counts reports at other locations. Never scan the log. A malformed list leaves `first_error` available.

`results.open` returns the simulation's `errorPlaces` with short previews. For a regression expand the attempt, list its files, then request `results.detail` with `places=true` and the listed `result` name. For either kind send `place={index,sha256}` with the zero-based index and result digest, adding `result` inside `place` for an attempt. Use `itemId="errorPlaces"` for simulation details or the attempt ID for regression details. Follow `errorPlace.next` as the next message offset in Unicode code points until null. Request `sources=true` before `source=true` with byte offsets for the preview. Recheck the selected result and the usual source restrictions. For `results.waveform` add the same `place` to the normal waveform selection. Use only the selected first time with an exactly representable tick, including on a diagnostic rerun. The first error of an attempt is still available separately.

### IO-03 Formal verification

`backend` in `kirimasim-formal/1` is `informal` or `native`. Read `top`, `depth`, `assumptions`, the overall `status` and `properties[]`. In the version referred to, the depth N is an integer from 2 to 256, and `sample` runs from 0 to N−1. Within a run, a property is identified by its top and label, and `kind` is also checked. The same label is not repeated even across asserts, covers and assumptions. Zero targets, duplicates and an out-of-range `sample` are inconsistencies. If a plan exists, check the sets of targets and assumptions against it and show missing and extra items. Without a plan, whether the targets are complete is unconfirmed.

**Optional V0 plan.** [formal-plan.json](example/formal-plan.json) uses the extension's own `kirimasim-vscode.formal-plan/1` format. Supply its root-relative path as `plan` in `results.open` along with a formal report. There is no automatic search. The plan requires the same `top`, an array of assumption labels in `assumptions`, and a nonempty `targets` array of objects with an `id` and a `kind` of `assert` or `cover`. Labels are nonempty and unique across the plan. A malformed plan or different top prevents opening the pair.

The response's `plan` contains `path`, `sha256`, `matches`, `missing` and `extra`. Each difference has an `id` and `kind` (including `assume`). A changed kind produces a missing and an extra entry. A mismatch raises a `PLAN_MISMATCH` warning and leaves the original verdict intact. Matching the sets establishes neither a passing verdict nor common DUT provenance. Changes to the plan invalidate evidence just like report changes.

| Overall verdict | Exit code of the run | Notes for display |
|---|---:|---|
| `BOUNDED_SAFE` | 0 | Asserts exist and none is violated within the given depth. Every required cover is reached. Show the depth with it |
| `COVERED` | 0 | Only covers were checked, and all were reached |
| `FAILED` | 1 | A counterexample exists. Open the target and its evidence |
| `INCONSISTENT` | 2 | Under the assumptions there is no path of the required length. Any short counterexample is also kept |
| Bad input, no target | 2 | There may be no report. Present the diagnostics |
| Run error | 3 | State missing output or broken evidence explicitly |
| `INCONCLUSIVE` | 4 | Undecided. Show the witnesses that were confirmed individually |

- `properties[].status` and the overall `status` are separate fields. For asserts the values are `FAILED / BOUNDED_SAFE / INCONCLUSIVE`; for covers they are `COVERED / INCONCLUSIVE` and, in the native checker, `NOT_REACHED`. For example, an overall `COVERED` mixed with an individual `NOT_REACHED` is an inconsistency. An overall `INCONSISTENT` mixed with an early counterexample is valid. The native checker also looks for a path of the full depth under the assumptions. If that search stops early, the overall verdict is `INCONCLUSIVE` although every target is decided. The reader keeps all verdicts and witnesses and adds the warning `LEGAL_PATH_UNDECIDED`. From the fork the same is an inconsistency.
- The native checker's `first_illegal` is the first sample at which no legal path remains. The fork's `assumption_depth_raw` keeps the raw value; from 0, neither "impossible from the start" nor "legal only at the start" is concluded.
- A counterexample or witness needs a `sample` and evidence matching its checker. The native checker's `trace` has `sample + 1` rows, every row has the same set of signals. The fork's `vcd` is checked against `work/<top>.<id>.vcd` relative to the report's directory, and an empty file is also detected. No physical time is derived from a sample number.
- Without a `signals` object in the native report, every value of a `trace` is the integer 0 or 1. With it, a row has exactly the signals listed there, except that a trace can lack words of the memories in `large_memories`. A signal of one bit still has the integer 0 or 1. A wider one has a string of `width` binary digits, and the leftmost declared bit comes first. A bit of an `inout` port that the design itself drives is `z`, also in a string for a single bit. An entry of `signals` needs `signed` and a `width` equal to `abs(left - right) + 1`. Otherwise all witnesses of the report are unverified.
- `skipped`, `free`, `stable`, `periods`, `imported`, `incomplete`, `combinational` and `delays` in a native report say what its verdicts leave out or depend on besides the assumptions. The response has them in `conditions`, and each verdict is shown with them. An entry with an unexpected form gets the warning `CONDITION_UNREADABLE` and one that the reader does not know gets `UNKNOWN_ENTRY`, because without it a verdict seems to cover more. **Runs**, the details of each verdict and comparisons show these warnings. An unknown entry of a single target, or in its `reset_pulses`, `unknown_reads` or `simulation_ends`, gives that target the issue `UNKNOWN_ENTRY`. `unlabelled` gives a property without a label its `place`. It is shown as written and opens no file.
- `reset_pulses`, `unknown_reads`, `high_clocks`, `may_be_canceled`, `balanced_clocks` and `simulation_ends` beside a `trace` belong to the evidence. An entry of `unknown_reads` names exactly one of the kinds that the [reader](../service/kirimasim_reader/formal.py) knows. A faulty entry marks the witness as unverified. `reason`, `checked_samples`, `antecedent`, `clock`, `clocks` and `stop_reason` only describe the search. If one has an unexpected form, the reader leaves it out and keeps the verdict and the evidence. `clocks` is left out as a whole if one of its entries cannot be read. An empty one means that the design has no clock. A `BOUNDED_SAFE` whose `antecedent` is `NOT_REACHED` gets the issue `ANTECEDENT_NOT_REACHED`. With any other `antecedent` than `REACHED` it gets `ANTECEDENT_UNDECIDED`.
- A trace that would need more than 512 KiB in one response, together with `signals`, is left out with the issue `TRACE_OMITTED`. The verdict and the sample stay, and the evidence does not count as unverified.
- Missing evidence, a wrong number of rows, or a reference to another target marks that item "evidence unverified" with the reason. The raw verdict and the other sound items are kept, and navigation to and replay of the faulty evidence are disabled. A format check alone does not mean the transitions or the violation were recomputed.
- The original text of the native checker's `NOT_REACHED` and the fork's `INCONCLUSIVE` is stored. Neither can be used as a proof of unreachability. The output of a checker is never converted to `PROVEN` or `UNREACHABLE` on our own judgment.
- Comparing two formal results as checks under the same conditions requires the same unrolling conditions, initial values, assumptions, `conditions`, targets and range of samples. An undecided BMC result and a reach by another method can both hold. Claiming that an independent recomputation or replay was done requires a record of it.

### IO-04 UNR

The input for U0 is the run directory of `scan`. `report.json` alone is never judged complete. A missing `manifest.json` or `complete=false` means incomplete. Check `schema=kirimasim-unr.manifest/1`, `complete=true` and `command=scan`, and check that `outputs` lists each of the three files below, directly in the directory, exactly once. Parse exactly the raw bytes whose SHA-256 was computed. A file that is missing, duplicated or replaced after completion was declared, or a mismatch of hash or content, is an inconsistency. Neither an incomplete nor an inconsistent output is shown in the merged view.

![The checks applied in order when a scan run directory is opened. 1: manifest.json exists and says complete=true; otherwise the output is incomplete. 2: the manifest has schema kirimasim-unr.manifest/1 and command=scan, and outputs lists points.json, report.json and review-candidates.json directly in the directory, once each. 3: the SHA-256 of the raw bytes matches, and exactly those bytes are parsed. 4: each file's schema, report.mode=scan, unique IDs, results joined by ID, and per-class counts recounted against selected. 5: the exit code is 2 if any point is MAPPING_ERROR, else 4 if any is NO_ATTEMPT or UNSUPPORTED, else 0, and the manifest and the report agree with it. A failure in steps 2 to 5 makes the output inconsistent. Incomplete and inconsistent outputs are not merged with other results. A complete, consistent output shows every row, even with exit code 2 or 4; missing counters stay unknown and U0 has no review candidates.](diagrams/unr-scan-check.svg)

| File | schema | Main checks |
|---|---|---|
| `points.json` | `kirimasim-unr.points/1` | Point ID, `name`, `label`, `source.plan` and `source.coverage`, `counters`, each key and the warnings |
| `report.json` | `kirimasim-unr.report/1` | Join `results` by ID. The counts per scan class and per verdict each match `selected`, and the set of target IDs and the class of each point also match |
| `review-candidates.json` | `kirimasim-unr.review/1` | In U0, `candidates` is empty. Never confuse candidates with approvals |

Check `report.mode=scan`, detect duplicate IDs, and then check each row. Recount `scan_counts` and `verdict_counts` per class. `points[].reason` and `results[].reason` mean different things; for an ordinary miss, for example, the former is `null` and the latter `SCAN_ONLY`.

| `scan` | Meaning | `results[].verdict` | `results[].reason` |
|---|---|---|---|
| `HIT` | At least one non-vacuous success | `NOT_RUN` | `SCAN_ONLY` |
| `MISS` | Attempts, but 0 successes. If there were only vacuous successes, show a warning | `NOT_RUN` | `SCAN_ONLY` |
| `NO_ATTEMPT` | 0 attempts. Check the clock and the disabling condition | `NOT_RUN` | `NO_ATTEMPT` |
| `UNSUPPORTED` | Outside U0, for example a cover sequence | `UNSUPPORTED` | `UNSUPPORTED_KIND` |
| `MAPPING_ERROR` | The point could not be matched | `MAPPING_ERROR` | `NOT_FOUND`, `SOURCE_MISMATCH` and others |

**Keep completion and exit code apart.** If there is even one `MAPPING_ERROR`, the exit code is 2; otherwise it is 4 if there is a `NO_ATTEMPT` or `UNSUPPORTED`, and 0 in all other cases. Check the `exit_code` of the manifest and the report in this order. Even with 2 or 4, a complete and consistent output shows every row. If bad input left no complete output, show only the diagnostics. Distinguish a row that failed to match from an inconsistency of the output files themselves.

| Order | Condition | Exit code |
|---|---|---:|
| 1 | At least one point is `MAPPING_ERROR` | 2 |
| 2 | Otherwise, at least one point is `NO_ATTEMPT` or `UNSUPPORTED` | 4 |
| 3 | Otherwise, every point is `HIT` or `MISS` | 0 |

When there is no matching row, `source.coverage`, `counters`, `point_key` and `run_key` may be `null`. Counts are not filled in as 0. Keep `SOURCE_FILE_NUMBER_CHANGED`, `VACUOUS_SUCCESSES_ONLY`, `SOURCE_CHANGE_NOT_DETECTABLE` and the like. The input hashes at the time of `scan` do not guarantee that the RTL is the same as at simulation time.

When U0 finds a matching `cover-sequence`, it still reports `UNSUPPORTED`. Its counters are `attempts` and `matches`. One attempt can have several matches, but zero attempts require zero matches. Keep the point warnings from `points.json` and show each warning code once even when `report.json` repeats it.

**Analyze (U1).** The reader also opens a saved `analyze` output from U1a (InFormal integration) and U1b (comparison with the native checker). The extension never starts `analyze`. The checks above apply with the differences below. The repository includes [an example with cover properties](example/analyze/report.json) and [one with branches and a line](example/analyze-code/report.json).

| Item | Rule for `command=analyze` |
|---|---|
| Files | `outputs` lists the three files directly in the directory, and each evidence file by its path inside it |
| Verdict | A `HIT` is `NOT_RUN / ALREADY_HIT`. A `MISS` keeps the verdict and reason of the publisher and is never `NOT_RUN`. `REACHABLE` needs a checker with `witness=REPLAYED` |
| Exit code | The first of 3, 2, 4 and 0 that applies to a point: 3 for `DISAGREEMENT` and `ERROR`, 2 for `INCONSISTENT` and `MAPPING_ERROR`, 4 for `INCONCLUSIVE`, `UNSUPPORTED` and `NO_ATTEMPT`. Only a point with `notices` about another checker can make it worse |
| Replay | Confirmed as in [MAP-03](#5-mapping-sources-signals-and-time). If that fails, including on a hash of an evidence file, that replay gives no time and the point shows `REPLAY_UNVERIFIED` with the checker and the reason. The verdict and any other replay stay |
| Proofs (U2) | An output with an `UNREACHABLE` point or a review candidate is refused with `UNSUPPORTED_SCHEMA`, since the reader cannot show the conditions and grounds yet |

**Points of code coverage.** `scan` and `analyze` also accept points of kind `line`, `branch`, `toggle`, `expression` and `fsm`. The reader checks them as below. The [scan of the extension itself](#3-proposed-cli-invocations) keeps to runs without code coverage.

| Field | Rule for a point of code coverage |
|---|---|
| `name`, `label` | The path of the instance, and `null` |
| `ordinal`, `arm` | Both are required. They have the meaning of [IO-05](#io-05-hierarchy-and-coverage) |
| `counters` | `count` alone. A `HIT` needs a count above zero and a `MISS` a count of zero. `NO_ATTEMPT` does not exist |
| Unmeasured or unmatched point | `counters` is `null`, with `UNSUPPORTED` or `MAPPING_ERROR` |
| `generated_target` of a result | The label and the condition of the cover that kirimasim-unr added to a copy of the DUT for the search. The checker report and `check.json` use this label. The replay runs the DUT without that cover |

A point that U0 merely reported as missed never becomes an exclusion candidate.

### IO-05 Hierarchy and coverage

For [saved inspect output](example/design.json), `results.open` returns `kind=design`. In `results.list` with `view=design`, use `filter={}` for all instances in file order, `{"parent":""}` for the roots, or `{"parent":"p1"}` for the direct children of item `p1`. This filter is used alone. Each page uses the nearest ancestor present in the file. A generate scope omitted from the instance list stays in the child's label. The full path remains in `name`. The reader reports widths, range bounds and definition line numbers as decimal strings. A standalone file supplies no source identity, so locations remain text.

**Instance details in 0.7.1.** When present, `parentPath` names the direct enclosing instance. `parentExported` reports whether it occurs in the file. For a partial export the reader keeps an omitted parent in the detail and groups the row under the nearest exported ancestor, or at the root. A full `--depth=all` run must contain each named parent. A conflicting link within the file raises `INTEGRITY_ERROR`. Earlier files without parent links keep their existing tree. The reader compares complete names, including the space that terminates an escaped identifier.

For string parameters the reader preserves the display `value` and any `valueHex` with two lowercase hexadecimal digits per byte. When present, use the complete `valueHex` for the original bytes. With a 0.7.1 file without this field, encode the display value as UTF-8. Older files can lose the distinction shown in [the string example](example/byte-demo.json).

With a `parent` filter, `total` counts the entire exported design and `matched` counts only the roots or the specified parent’s direct children. The extension reports the number of loaded roots against `matched` and the number of children loaded for each instance against that row’s `children`. Each count uses the pages for that parent in the current view.

**Large instances (T13, T40)**　If a design detail exceeds the 1 MiB frame limit, the extension retries `results.detail` with the same `runId` and `itemId`, `designBlock=true` and byte `offset=0`. Use only these fields. The reply includes the IDs, `origin` and a `designBlock` with `path`, `size`, `sha256`, `offset`, `next` and `base64`. The path identifies the design file. The byte count and SHA-256 cover the complete UTF-8 JSON of the ordinary detail result, including both IDs. Follow `next` until it is `null`. Each block holds up to 512 KiB before base64 encoding. The extension verifies the IDs, path, offsets, total size and digest before decoding the assembled bytes. A single parameter can cross block boundaries.

The reader retains at most one encoded instance per open design during transfer. It can reconstruct any block from the opened design. It checks the hashes of the design and associated records on the first and last blocks and on a cache miss. It checks link targets and file versions for each block, including after the hash checks. If the inputs change, the reply carries `changed` and omits the block. No RTL is read. A file size error or a timeout does not trigger a block request.

**Inspection output (T13, T32)**　The runner hashes the bytes of `inspect` standard output as it writes `design.json`. After a confirmed finish, it reads the file without following links and compares the SHA-256 before parsing it. If the file is unavailable or differs, the final status and `completion.json` carry `designChanged=true`. The reader keeps the exit code and logs and exposes no design link. A capture cut short by the size limit lists `design.json` in `truncated` instead. Neither condition permits a result path, result hash, tool version or source verification from that file. The check applies to new runs. It cannot retroactively verify the output stream of an older inspection.

**Definition preview (UI-04)**　On successful inspection the runner compares every selected source with its pre-launch SHA-256 again and records `sourcesVerified` in `completion.json`. The runner also checks file identity, size and timestamps as for **First error**. A replacement with identical bytes can therefore disable navigation. The checks cannot establish the identity of unlisted include files or rule out all temporary changes between checks.

For `runs/<id>/design.json` opened without following links, the reader checks the adjacent `request.json` and `completion.json` before offering navigation. It requires a successful inspect with `sourcesVerified=true`, matching request and result hashes, working directory, top and ordered arguments. A positive definition line and an exact match of `location.file` to a selected input give the list row a `definitionSource` with `path`, `line` and `sha256`. Opening and listing read no RTL. An absent or inconsistent association still permits reading the hierarchy.

For **Go to Source**, send `results.detail` with `runId`, `itemId`, `definition=true` and byte `offset` starting at 0. The reader chooses the file from the recorded item. It checks the design and records again, opens the RTL without following links and verifies the bytes against the input hash. The rule for [line directives](#5-mapping-sources-signals-and-time) applies. The response's `definitionSource` uses the log block format with the one-based `line` added. Blocks are at most 512 KiB. The file limit applies. The extension checks the assembled SHA-256 before opening UTF-8 text in a read-only tab at the reported line. A stale item, unsaved edit, file change or disconnect invalidates navigation. Reopening a tab by URI alone never requests RTL.

For source and execution log previews, the reader opens the recorded path again without following links after each read, while the first descriptor is still open. It compares the file identity, size, modification time and change time. A discrepancy returns `STALE_REFERENCE` without preview bytes. If `LIMIT_EXCEEDED` identifies the selected source path, the extension expires that run’s source previews and diagnostic. A frame limit without a path leaves them intact.

`kirimasim.introspect/1` is taken from the standard output of `inspect`. It is limited to the static information of P8 M1. Keep the full paths of instances, the declaration order and direction of ports, `packed` and `unpacked` of types, `left` and `right` of ranges, and value and type parameters with their override sources. Do not show the 16-bit `[31:16]` as `[15:0]`. Do not use dots or brackets inside escaped identifiers as hierarchy separators.

For a port with `kind=multi`, preserve the order and local indices of `parts`. Count repeated signals and slices separately. When the port and every part report a width in `size` or `type.size`, the sum must match the port width. A mismatch gives `INTEGRITY_ERROR` at the port’s `parts` field. If any width is absent from both fields, skip this sum and leave the missing width unspecified.

Keep empty ports at their original `index` too, and do not fill in a bit width or direction for interface ports or empty ports. Distinguish a scalar from `[0:0]`, and keep every bound of multidimensional types. For parameters, keep whether they were overridden (`override`), the width of `value.bin`, and X/Z. Do not show a value without `dec` as 0.

For integral parameters, `value.dec` is optional decimal text. The export omits signedness, so the reader accepts either the unsigned value of `value.bin` or its two’s complement interpretation at the recorded width. A mismatch or decimal text accompanying X/Z gives `INTEGRITY_ERROR` at `value.dec`. The reader ignores leading decimal zeros for the comparison and preserves both strings. Above Python’s default integer conversion limit (4,300 digits), or a lower active limit, the reader skips the full numeric comparison and returns `value.decimalUnchecked=true`. The extension marks the decimal as unverified.

`kirimasim.coverage/1` is read with functional coverage and code instrumentation kept apart. V0 reads the `directives` of `definitions=functional-1`, and V1 extends this to bins and code instrumentation. Measurements from an interrupted run are marked as partial.

For `functional-1`, each constructed instance must account for all `items` (coverpoints and crosses). Within each point, regular bin numbers start at zero and cover all `bins` entries, including zero hits. Default bins follow with consecutive numbers. A point with zero regular bins needs an `unmeasured` row even when it has default bins. The reader checks the rows in any order. The file does not declare the number of default bins, so these checks alone cannot detect missing defaults at the end of a point.

Missing rows cause `INTEGRITY_ERROR` on a standalone open or U0 scan preview, even with a matching digest. A simulation instead reports `COVERAGE_UNREADABLE` and marks only that file `unreadable`. No measurements from it enter the lists or counts.

Select a nonempty subset of `line`, `branch`, `toggle`, `expression`, `fsm` in that order without repeats. The last kind determines `code.definitions`. Use `code-1` for line or branch, `code-2` for toggle, `code-3` for expression and `code-4` for FSM. Preserve the selection in `coverage[i].codeKinds`. The other rows keep their original indices.

| Kind | Meaning of `arm` in [control-coverage.json](example/control-coverage.json) and other 0.7.1 files |
|---|---|
| `toggle` | `rise@i` and `fall@i` count the changes of bit i from 0 to 1 and from 1 to 0, where bit 0 is the least significant one. The position is the declaration. An unmeasured signal has an empty arm and the reason `automatic`, `unpacked`, `non-integral`, `no-storage` or `no-instance` |
| `expression` | Zero-based term in `true@i`, `false@i`, `true-masked@i`, `false-masked@i`, `unknown@i` or `skipped@i`. A constant term has only the term number and reason `constant`. The position is the root expression. No MC/DC inference |
| `fsm` | `state@v` and `arc@v-w` use unsigned decimal values of arbitrary width. Preserve `state@unknown`, `state@other` and `arc@other`. The position is the register declaration. Holding the value adds no state count or arc |

For all four versions, at each instance and source triple, branch ordinals start at zero and span both measured and unmeasured rows. Rows may arrive out of order. Check measured arms and each unmeasured reason separately. Every `true` needs a `false`. A `case` contributes consecutive decimal item numbers from zero and a `default`, even when implicit. Several decisions can share a macro invocation. At that position, item 0 can occur at most as often as `default`, and each successive item at most as often as its predecessor. A loop has an empty arm and no count. A row outside an instance has an empty instance path and reason `no-instance`. These checks cannot detect a missing decision that leaves no gap or unmatched arms.

**Signals.** The rows of a declared signal follow each other: `rise@0`, `fall@0`, `rise@1` and so on. The reader makes one item of them in a list of its own, `view=toggle`, which `viewCounts` names only if the file has such rows. Several signals can share the position of a macro invocation. A gap, a rise without its fall or bits out of order invalidate the file.

| Field of a signal | Meaning |
|---|---|
| `ordinal` | The number of its first row. The rise of bit i is row `ordinal + 2i`, and its fall is the next one |
| `width`, `rises`, `falls`, `both` | The bits, and how many of them rose, fell and did both |
| `status` | `covered` if every bit did both, `zero` if none changed, otherwise `partial`. `unmeasured` comes with `reason` |
| `bits` in `results.detail` | The two counts of each bit as decimal strings. A signal wider than 16,384 bits has `bitsOmitted=true` instead |

**Instances.** With code points or signals, `view=instances` lists each `instance` of a coverage file once. `counts` holds three numbers for each kind: the reached, missed and unmeasured points of this instance alone. `cover` stands for cover statements, and `toggle` counts bits, with an unmeasured signal as one. `status` is `covered`, `partial`, `zero` or `unmeasured`. Expression outcomes and FSM states do not affect it. The list repeats other items, so `total` leaves it out.

Expression and FSM ordinals also start at zero without gaps at each site, including unmeasured rows. Check the four required outcomes of each measured term, accounting for repeated term numbers at a macro. Every FSM must have at least two distinct states, known endpoints for each listed arc and a final `arc@other`. These checks cannot infer a missing optional outcome from counters alone.

Within this schema the reader checks `definitions` and `code.definitions` independently. An unsupported functional definition suppresses directives and bins. An unsupported code definition suppresses code points. `coverage[i].note` names all unsupported definitions in that file. Required fields and the rows of each supported section still undergo validation. A malformed supported row invalidates the file.

| Location | Meaning and notes |
|---|---|
| `directives` | `attempts`, `successes` and `vacuous` of `cover-property` are separate values. Do not mix them with `matches` of `cover-sequence` |
| `points` and `unmeasured` | Identify by `instance`, `point` and `bin`, return the `name` that kirimasim 0.7.5 or later gives a bin as `binName`, and show `hits`, `at_least` and the reason a point was not measured. Default bins are not included in the achievement rate |
| `code.points` | Lines, branches, expressions and FSMs in `code-1` through `code-4`. Identify each by kind, instance, source position and `ordinal`. Show `arm` and `count` |
| `code.unmeasured` | Show `reason`. Distinguish it from a measured point executed zero times |

For the [coverage example](example/coverage.json), `results.open` reports `viewCounts` for three independent lists, a fourth for signals with toggle counts and a fifth for the instances. In `results.list`, `view=coverage` returns only directives, `view=bins` returns functional bins and unmeasured items, and `view=code` returns supported code measurements and unmeasured sites. Bins do not participate in UI-09. For bins, use the five-number ID as text with no spaces in `filter.instance`, for example `[0,1,0,1,0]`. For code, use the RTL path. A point with only default bins can report both default hits and `no-bins` for its regular bins. The reader retains both. If the simulation result reports a cut-off or an error end, `coveragePartial` is true. No completion state is inferred from a coverage file alone.

When `coveragePartial=true`, the extension displays `end.reason` with the partial counts in the measurement list, accessible labels, details, comparison picker and comparison members. This applies to cut-offs and error ends independently of the process exit code. For UI-09, the status belongs to each member. If short run labels coincide, use the workspace-relative paths and viewing IDs to distinguish them. Neither label nor completion state determines whether two points correspond.

In the `results.open` response, each loaded file in `coverage` can have two summaries. If functional rows exist, `binCounts` counts regular bins meeting their own threshold (`covered`), regular bins below it (`below`), default bins (`default`) and unmeasured items (`unmeasured`). `codeCounts` has one object per selected kind. Each object counts sites with a positive count (`executed`), a zero count (`zero`) or a reason for missing measurement (`unmeasured`). Each branch arm, expression outcome, state or arc counts separately, and so does each rise and fall of a bit. An unmeasured signal counts once.

A selected and displayed kind with no sites has three zeroes. An absent or unsupported `code` section has no `codeCounts`. Files whose counts are withheld have neither summary. These counts cover the entire file and stay independent of filters, paging and the run's `viewCounts`.

In older versions, or with instrumentation disabled, the absence of `code` is normal. The extension does not turn code points with zero counts into targets of UNR U0. Several statements on one line, and the directions of a branch, are not collapsed into one. 64-bit counters are read as integers in Python and passed to the views as decimal strings.

### IO-06 Regression tests

The following two files of a run directory are read as a pair. `summary.md`, `junit.xml` and the individual logs are supplementary material.

- In `regression.json` (`kirimasim-regress.regression/1`), check `finished`, `interrupted`, `cleanup_error`, the plan's `digest` and the selected scope. Distinguish interrupted, cleanup failed, unfinished and missing completion information. A selective run or a rerun shows its scope.
- `results.jsonl` (each line `kirimasim-regress.results/1`) is identified by the tuple `kind, item, test, seed, attempt`, with builds and tests kept apart. `attempt` is 1 or greater. A duplicate of the same tuple, or a broken line, is reported with its line number, and only the sound lines are shown as "partially loaded". A fail with `known=true` is a known failure, and one with `class="not run"` and a reason that starts with `skipped:` is a skip.

For all three entry points, resolve the run directory and open its two fixed filenames without following symbolic links. A link in place of either member gives `REFUSED`. If the user selects `regression.json` directly, reuse its parsed document and SHA-256 from schema detection. Each member is read at most once per open. A link to the directory itself may resolve inside the workspace root.

Before registering a regression, check the directory link target and both files again. Compare the device, inode, size, modification time and status change time without rereading the contents. If these values differ, the link target changes or `results.jsonl` first appears during parsing, return a retryable `STALE_REFERENCE`. On a log request, check the hashes before reading the log and recheck the target and file metadata after reading it. If either input changed, `results.detail` returns `changed` and withholds the log. These checks cannot guarantee an atomic snapshot.

Distinguish an unfinished run that has no lines yet from a run whose results are missing after completion was declared. Even if every line read is a pass, do not show the whole plan as passed. Re-evaluating pass and fail, regenerating Excel, and applying coverage exclusions are the regression tool's responsibility.

With all three completion flags present, show `finished=false` as **Unfinished** alongside any interruption and cleanup failure. If `finished=true` accompanies `interrupted=true` or `cleanup_error=true`, flag the conflict and show the cause. Keep the accepted attempts available.

For each accepted test with `wave=true`, look for an accepted test with `wave=false`, the same `(item, test, seed)` and a smaller `attempt`. File order does not matter. If none exists, set `originalMissing=true` on the list row, the attempt detail and the requested `log` object. `results.open` counts these reruns in `rerunsWithoutOriginal` when positive. Keep their recorded verdicts, log checks and selection counts. A missing original alone does not set `partial` or change `finished`.

A row may also hold what its runner recorded. The publisher judged these values, and the reader adds them to `results.detail` with their recorded words. It never judges them again.

| Field of the row | In the details |
| --- | --- |
| `measurements` | `manifest`, `error` and `observations` with `name`, `unit`, `value`, `status`, `detail` and, for a value with a rule, `rule` with its `unit` and `min`, `max`, `target` or `tolerance`. Values and limits stay decimal strings |
| `formal` | `manifest`, `error`, `tools` and `observations` with `name`, `kind`, `mode`, `status`, `depth`, `engine`, `seconds`, `trace`, `replay`, `verdict`, `detail` and, for a check with a rule, `rule` with `expect` and `min_depth`. Numbers arrive as decimal strings |
| `simulator`, `simulator_version`, `design_fingerprint`, `experiment_error` | As recorded: what the attempt ran on, or why that is unknown |
| `params`, `inputs` | Each parameter as text, and the `path` and `sha256` of each settings file |
| `start`, `end`, `waveform` | As recorded |

All of them are optional, and an absent or null field adds nothing. A field with an unexpected form, or with more than 64 KiB outside its observations, is left out with the issue `FIELD_OMITTED` on the row and its details. The attempt keeps its verdict, because that does not depend on these fields. At most 500 observations and 256 KiB of them are returned for each of `measurements` and `formal`. Those with `fail` or `error` take precedence, and `omitted` counts the others. The measurements, the checks and the waveforms are withheld once an input of the regression changed.

The details list as `waveforms` the recorded `waveform` and each `trace` of a formal check, which its runner names from `out/` in the attempt's directory. Only VCD, FST and GHW files below that directory count, and only when the directory belongs to this attempt alone. `results.list` gives their number. The regression has no hash of them, so `results.waveform` returns a null `sha256`. Other waveforms are found [on request](#files-of-an-attempt).

The summary returns `plan.file` as `planFile` if the regression names it. It is shown as written and opens no file. The row of a regression in `runs/<id>/regression` shows its last part, and the selected tests and tags.

For a replay, `replay.plan_digest` must match `plan.digest`. Each entry of `replay.attempts` selects a distinct `(item, test, seed)` tuple. A null seed differs from zero. Reject duplicate selections with `INTEGRITY_ERROR`. Exclude a test row outside the selection with a line-numbered `REPLAY_MISMATCH`. Keep builds and all valid retries. The `results.open` summary gives the number selected in `replay.attempts` and the number with at least one accepted test row in `replay.matched`. Missing selections trigger a warning only when `finished=true`. Only rejected rows set `partial`.

The [example](example/regression) opens with `kind=regression` and `view=regression`, and so do the [one with measurements and formal checks](example/regression-evidence) and the [one with the waveform of a diagnostic rerun](example/attempt/nightly). Use `filter.kind` to select `build` or `test`. Rows retain their one-based JSONL line number. All occurrences of a duplicate identity are excluded. The summary counts all rejected rows and includes at most 50 warning records. `partial` describes loading, independently of the recorded completion flags and selection. With no completion record the pair is incomplete. With a valid record and missing flags, completion is unknown. Missing or empty results after `finished=true` give `INCOMPLETE`. While waiting for the first result, the extension watches both paths.

**The directory of kirimasim-uvm-template.** `dv.py regress` writes `summary.json` (`kirimasim-uvm-template.regression/1`) beside the parts `sim`, `evidence` and `formal`. Each part is a regression as above. The directory and its `summary.json` open the same result with `kind=regression`.

| Field of `results.open` | Content |
| --- | --- |
| `template` | From `summary.json` as written: `run`, `date`, `commit`, `changed`, `tools`, `masterSeed`, `partial` and the verdict of each item in `items`. `partial` here is the word of the template. If present, also `simulations`, `formal`, `coverage` and, as `syncRandom`, `sync_random` with the simulations `requested` to draw synchronizer depths and those `active`, which reported some. For each build `coverage` holds `runs` and, in `shares`, the points reached and all points of each kind |
| `parts` | The summary of each part that could be read, with its `name`, `total`, `counts`, completion flags and plan digest. `reruns` is the number of its diagnostic reruns, if there are any |
| `counts`, `total` | The attempts of all parts |

Every row and detail has its `part`, its `origin` starts with that name, and `filter.part` selects one. Logs, waveforms and shared directories are resolved inside the part. No two attempts may share a log, whichever parts they belong to.

The parts are the evidence, and the summary never changes them. The reader compares `tags`, `start`, `end`, `jobs`, `results` and `master_seed` and reports each difference as `SUMMARY_MISMATCH` with `recorded` and `found`. `jobs` and `results` count the rows without `wave`, because `dv.py regress --wave-rerun` runs a failed job a second time and its first result stands. They are not compared for a part with rejected lines. The verdicts of the items and the figures `simulations`, `formal`, `coverage` and `syncRandom` cannot be derived from the rows, so they are shown without a check.

`results.detail` of a failed attempt lists as `failedRuns` the `run`, `reason` and `again` of each simulation that `failures` names for its part, item, test and seed. A diagnostic rerun has none, because `failures` tells of the first run. If `simulations`, `formal`, `coverage`, `sync_random` or `failures` has an unexpected form or more than 200 entries (for `failures`, simulations of one job), only that key is left out, with the warning `FIGURE_OMITTED`. `seeds` and `failures[].rerun` are not returned. The rows hold the same facts.

A part that `summary.json` names and that is absent gives `PART_MISSING`, and one that cannot be read gives `PART_UNREADABLE` with the code in `reason`. The other parts still open, and the files of the absent part are watched. A part that is there without being named gives `PART_NOT_LISTED`. If no part can be read, the first error is returned. A part must have a plain name of up to 64 letters, digits, `_` and `-`, and there are at most 16. The [example](example/uvm-regression) has three parts.

For a strictly parsed `kirimasim-regress.results/1` object, check the five identity fields independently of the verdict and other fields. If all five are valid, a repeated identity excludes every matching row regardless of order. `DUPLICATE_ATTEMPT` gives the first occurrence in `firstLine` and the repeat in `line`. An invalid field can generate another warning on the same line. Count each excluded line once in `rejected`, even after the warning limit is reached.

Include a valid relative `directory` from such an object in the shared directory check even if the identity or result is invalid. An unparseable line or an unsupported schema supplies neither an identity nor a directory.

For an attempt with a unique, canonical relative `directory`, `results.list` includes `hasLog=true` and the workspace-relative `logPath` of `directory/output.log`. This identifies a recorded location. The reader checks file availability only on request. If the directory is invalid or shared, the row keeps its verdict with `hasLog=false` and `logUnavailable=true`. A null directory simply has no log.

For directory names that coincide after Unicode case folding and NFD normalization, compare the device and inode of each existing directory without following symbolic links. Only matching identities indicate a shared directory. Repeat the check before preview in case the directories appeared after loading. Neither check reads the logs.

For a log preview, `results.detail` takes `log=true` and the existing run and item IDs. The service rechecks the input pair and opens only the recorded log without following symbolic links. It checks the size of the whole file and reads at most 96 KiB. Before releasing the text, the reader reopens the same path without following links and compares the device, inode, size, modification time and status change time. A difference yields `STALE_REFERENCE`. The second open reads only metadata. These checks depend on file system timestamp resolution and cannot establish the origin of the log. The reply contains `path`, UTF-8 `text` and `truncated`. A character cut by the preview limit is omitted. A `name` can select another log from [the listed files](#files-of-an-attempt). Any other path is refused, and no command is accepted. Recorded environment variables are omitted from the response.

When the selected log has multiple hard links, check its device and inode before and after the prefix read. A match with either checked regression input gives `REFUSED` with `logConflict="input"`. A match with the log of the same name in another recorded directory gives `REFUSED` with `logConflict="attempt"`. Include valid directory names from rejected rows. The service checks the other entries by metadata only and follows no symbolic links. An unrelated hard link or an independent copy with identical bytes does not prevent preview.

The extension checks the run, item and returned path before display. The preview identifies the JSONL line and labels provenance as unverified because the publisher supplies no log digest. A log preview is valid only for the explicit selection that opened it. Changes or unsaved edits to that log expire its previews. A change to either input of the regression invalidates all its previews.

#### Files of an attempt

A regression names few of the files that an attempt leaves and records no hash of any. The [reader](../service/kirimasim_reader/attempt_files.py) looks them up only on request, below the directory of the attempt, without following links. The directory must belong to this attempt alone. Every request rechecks the inputs of the regression.

| `results.detail` with | Returns |
| --- | --- |
| `files=true` | `files` with `logs` and `results`, relative to the attempt's directory, and `waveforms`. `logs` starts with `output.log`. `results` are the files named `result.json`. Each waveform has a `path` relative to the regression, `check` for a trace, and `attempt` if it belongs to a diagnostic rerun of the same selection. `partial=true` means that names were left out, after 10,000 files or 200 names of a kind |
| `log=true` and `name` | `log` as above, for one of the listed names |
| `sources=true` | `sources`, each file that the first error can mean, with `path`, `line` and the current `sha256` |
| `source=true`, `path` and `offset` | `attemptSource`, a block of one of these files |

**Position of the first error.** A row has `position=true` when the position is in a known form. The order is that of `kirimasim-regress triage`: a leading `file:line:` in `first_error`, then the `file` and `line` of `simulator_error`, then `UVM_ERROR file(line) @` or `UVM_FATAL file(line) @`. An absolute name means that file. A relative name is tried in `out/`, in the attempt's directory and in each directory above it up to the root, because the directory of the simulator is not recorded. The root of the plan is tried last, because the scripts of a plan start there. If no file fits, the answer is `UNRESOLVED_SOURCE`, or `REFUSED` if a file outside the root would be needed. A `` `line `` directive in the file blocks it as in [MAP-01](#5-mapping-sources-signals-and-time).

**Time of the first error.** For an attempt, `results.waveform` returns `focus` with `time`, `attempt`, `by` and, if the waveform can express it, `tick`.

| `by` | Source of the time |
| --- | --- |
| `simulator` | The `time` in `simulator_error`, or in `first_error` of a `result.json` whose `exit_code` is not 0 |
| `uvm` | The number after `@` in the UVM message. With a unit it is used as written. Without one it counts steps of the simulator's precision, which is how UVM prints `%0t`. A testbench that sets another unit with `$timeformat` and prints no suffix gives a wrong time, so the dialog names the source |

The scale of a VCD comes from its `$timescale`. For FST and GHW it is the precision in a `result.json` that lists a waveform of that name. Without a scale, or if the time is no whole number of ticks, `tick` is absent and the cursor is not moved. A diagnostic rerun that reported no error takes the time of its original, which `attempt` names.

**Result of an attempt.** A `result.json` opened from an attempt is an ordinary result with its own checks. The extension keeps the label, verdict, reason and JSONL line of the attempt with it and shows them in **Runs**. The reader does not combine the two verdicts.

**Repeating a failed attempt.** The summary has `result` with the path and SHA-256 of `regression.json`, and `root`, the recorded `places.root` relative to the workspace folder, if it lies inside. kirimasim-regress records `places` from `84029e6` on. Without `root` the extension asks for the folder. A row has `repeatable=true` when `kirimasim-regress run --rerun` would select its item, test and seed, and `plan.json` is there. That tool selects attempt 1 with the class `fail`, `error` or `timeout`, or `not run` with a reason that starts with `interrupted`. Rows of the part `evidence` of a template regression are not marked, because `dv.py` alone gives their tests the merged coverage. [Section 4](#4-proposed-internal-protocol-between-the-extension-and-the-python-service) describes the run.

**Output of `triage`, `diff` and `bisect`.** The [reader](../service/kirimasim_reader/analyses.py) opens `kirimasim-regress.triage/1`, `kirimasim-regress.diff/1` and `kirimasim-regress.bisect/1` as results of their own. A directory with `bisect.json` opens too. The reader checks the form of these files and takes over their words. It groups and compares nothing itself.

| `kind` | Views | Rows | Refused with `INTEGRITY_ERROR` |
| --- | --- | --- | --- |
| `triage` | `triage`, `failures` | A group with its one-based number in `group`. A failure with the five identity fields and the `group` it belongs to | A `count` that differs from the failures, a repeated group or failure, a representative outside its group |
| `diff` | `diff` | A changed verdict with `earlier` and `later`, null for a missing attempt. The reader adds `change` | A repeated attempt, or the same verdict on both sides |
| `diff` | `diffGoals` | A coverage goal with `kind` (`log`, `functional` or `code`), its names, and `earlier` and `later`. Each side has `status`, `simulator`, `version` and the counts, or is null. The `origin` of the file is `countedFrom`. The reader adds `change` | A goal without either side, a repeated goal with the same simulators, an unknown `kind` |
| `diff` | `diffReruns` | A diagnostic rerun with its `side`, its verdict in `diagnostic` and that of the first run in `primary`. `status` is `disagrees` or `agrees`, or `unpaired` without a first run | A repeated rerun, or one that disagrees with a missing first run |
| `bisect` | `bisect` | A tried commit with `outcome` and `reason` | A repeated or abbreviated commit, a first failing commit that is not the only candidate, a trial outside the directory |

`change` is `newly failing` when the later verdict is fail, error or timeout and the earlier one is pass, skipped, not run or missing. It is `fixed` when the later one is pass and the earlier one is fail, error, timeout or a known failure. Every other pair is `other`. `diff` compares only the first run of each test, so the reader sets `attempt` to 1.

The `change` of a coverage goal is `no longer reached` or `newly reached` when exactly one of the two recorded states is `reached`. It is `unchanged` when both sides are equal in every field. Every other pair is `other`, also when one side does not have the goal. The reader takes over `comparison` and `reasons`, the judgement of kirimasim-regress on whether the numbers are comparable, and does not repeat it. That judgement leaves out `required`. The view therefore names a changed `required` in the row. It marks the goal as neither better nor worse if that change alone can explain the new state.

**From a failure to its attempt.** The summary names the regression with `directory`, `commit`, `start`, `planDigest` and `resultsSha256`, as far as the file has them. A path in the file is only a name and is never opened. The extension looks for an open regression of the same root, or a part of one, whose `resultsSha256` is equal. Then it selects the attempt with `filter` on `kind`, `item`, `test`, `seed` and `attempt`. The same plan digest without the same results is not enough. A file without a hash needs one single open regression with the same start time or plan digest, and the attempt opens with a notice.

## 3. Proposed CLI invocations

The following are examples of argument lists assembled in V1. `run-01` and `run-02` are separate new output directories. The recorded `args` are for reference only. A rerun checks the corresponding settings, assembles the arguments again, and uses a new output location after the user confirms. These are separate command examples, not a script to run in one go.

```text
kirimasim --state=4 --top=tb --result=run-01/result.json --coverage=run-01/coverage.json --code-coverage=line,branch --wave=run-01/waves.vcd fsm.sv tb.sv +idle
kirimasim --state=4 --top=control --result=run-02/result.json --coverage=run-02/coverage.json --code-coverage=line,branch,expression,fsm ./control.sv
kirimasim inspect --top=tb fsm.sv tb.sv --depth=all --format=json
kirimasim-formal fsm 3 fsm.sv run-01/informal
kirimasim-formal-native fsm 3 fsm.sv run-01/native
kirimasim-unr scan docs/example/plan.json --out run-01/scan
```

The first example collects a waveform and code coverage. The second collects expression and FSM counters without a waveform. **Both use code instrumentation and require a separate run for U0 `scan`.** The extension's preflight refuses both `--wave` and `--code-coverage`. kirimasim-unr also refuses `--wave`. Newer versions [accept code coverage](https://github.com/kurochan001/kirimasim-unr/blob/a34e720897bd37dc67fb26634644b2dc38128abc/kirimasim_unr/coverage.py), but the extension does not use that yet. The original `args` are not rewritten, and options are not silently dropped.

The last example needs the following run, which the [UNR example plan](https://github.com/kurochan001/kirimasim-unr/blob/ac8f5778eed5cabc7def1dc2d8830afb3d315c60/docs/example/plan.json) specifies. Prepare a new `runs/example` directly under the UNR repository, and stop if output already exists there.

```text
kirimasim --state=4 --top=tb --coverage=runs/example/idle.json --result=runs/example/idle-result.json docs/example/fsm.sv docs/example/tb.sv +idle
```

U0 accepts only runs that completed to `finish` in four-state mode without errors or assertion failures. `assertion_failures=null` is also excluded. When viewing in V0, such inputs are still shown, with the reason.

For a U0 scan, the plan determines the workspace folder and its runner. The sources must belong to that folder. The project owns the pair `runs/<id>/result.json` and `runs/<id>/coverage.json` and their adjacent execution records even in a nested workspace folder. Both paths must use the same 32 lowercase hexadecimal digits for `<id>`. Results and records stay read-only during review.

When either execution record is present, preflight requires both. It checks the request and result hashes, working directory, arguments, successful completion and selected source hashes. A mismatch or `sourcesVerified=false` blocks launch. The preview carries both hashes in `simulationRecords` and reports `simulationSourcesVerified` only for a recorded run. Simulations exiting with 0 now recheck all selected sources at completion. If that check is absent or both records are missing, the preview warns that the RTL at completion is unverified. These checks cover explicit source files only.

The V1 U0 preflight checks the plan's file references relative to its directory and derives the simulation working directory from the complete relative `--result` suffix. Each reference must stay in one workspace folder without links. The top, ordered sources, seed and sole coverage output must agree with the saved result. A recorded source that kirimasim takes as a pattern gives `REFUSED` with `pattern`. U0 accepts `--top=`, `--result=`, `--coverage=`, optional `--state=4`, `--seed=` and `--fail-on-error`. Plus arguments remain in the original result. The extension reports unsupported option names together and does not forward their values. It also checks the completion, report counters and functional coverage format. The scanner validates the detailed plan and classifies the targets. The extension refuses waveform and code measurement options for U0.

Coverage from kirimasim 0.7.1 lists its file names in `sources`. The preflight accepts this array and no other additional field. Each name must be empty or relative to the coverage root, without empty, `.` or `..` components. The names follow the design, so their order can differ from the recorded arguments. They can also repeat or name an included file. Every file number in the coverage must have an entry. The preflight neither opens the names nor compares them with the plan.

Scanning such a file needs kirimasim-unr [`c78d672`](https://github.com/kurochan001/kirimasim-unr/commit/c78d67236ace326afd115703ecf23e79f2bbff1e) or later. Earlier versions exit with 2 and name `sources` in `stderr.log`. Both sides of that change report version 0.1.0.dev0, so the preflight cannot tell them apart.

### UVM create/1

The template publishes the [JSON Schema](https://github.com/kurochan001/kirimasim-uvm-template/blob/main/schemas/create-1.schema.json), [compatibility rules](https://github.com/kurochan001/kirimasim-uvm-template/blob/main/docs/integration/create-json.md) and [invocation contract](https://github.com/kurochan001/kirimasim-uvm-template/blob/main/docs/integration/vscode.md). The [pinned test data](../test/fixtures/uvm/NOTICE) record the revision. The extension does not compute the plan ID.

A dedicated `--uvm` connection offers `uvm.open` for reading the project marker. A selected template also enables `uvm.prepare`, `uvm.start`, `uvm.status` and `uvm.cancel`. Preparation checks the destination, schema and script without running the template. The preview and the apply each need a different single-use token on that connection. The helper launches Python with separate arguments, no shell and the template as its working directory.

```text
<python> -E -s -B <template>/scripts/dv.py create --json --name my_dma --output /work/my_dma
```

Optional arguments are `--copyright=<line>` and `--git-init`. Only the confirmed second call appends `--apply --expect-plan-id <planId>`. A changed plan requires another review. The helper limits each call to 60 seconds, requests SIGTERM on cancellation or disconnect and allows two seconds before escalation. It drains both pipes, limits stdout to 1 MiB and stderr to 64 KiB, and logs just the outcome and diagnostic byte count. Raw stderr, paths, environment and arguments stay out of the log.

| Response check | Expected |
| --- | --- |
| Framing | One strict UTF-8 JSON object on stdout with schema `kirimasim-uvm-template.create/1`. Each note has a code and a message. Ignore additional members and show unfamiliar codes |
| Success | Exit 0 and exactly the expected `preview` or `created`, with an empty errors array. Check the selected name, absolute output, template name and 40 or 64 lowercase hex revision, positive file count, nonnegative directory count and `sha256:` plus 64 lowercase hex digits |
| Error | Exit 1, 2 or 3 consistent with the first error. Preserve all field errors. `TEMPLATE_CHANGED` invalidates the plan. Never retry automatically |
| On creation | Match project, template, plan ID, counts and all three entry points to the preview. Warnings may change. Check the regular files without following links and parse `project.toml` with schema `kirimasim-uvm-template.project/1`, role `project` and the requested name |
| On navigation | Use only `entryPoints.readme`, `specification` and `guide` relative to the project. Keep one set of links per workspace folder in memory. Only the most recently created project persists across windows as relative document paths and a hash of the host and project location. Check root ownership and file paths on display and again on click. Opening an existing project only requires its marker, with no dependency on the template |

## 4. Proposed internal protocol between the extension and the Python service

**IPC-01**　This is this repository's proposal. The default reader implements `hello` and the `results` methods. Dedicated V1 runner and V2 viewer connections offer `hello` and only their respective `runs` or `viewer` methods. The extension uses the same standard I/O protocol for these connections and the dedicated UVM connection. The service is started on demand for each trusted root. Standard input and output carry one UTF-8 JSON message per line, and diagnostics go to standard error. Output of child processes is never mixed into the control channel on standard output.

| Method | Meaning |
|---|---|
| `hello` | Send only after the Python process starts. If the interpreter cannot start, return `UNAVAILABLE` locally with no write to stdin. Returns `capabilities`, the operations the service offers. Only those are enabled. The protocol version is the `v` of every message |
| `results.open` | Takes `path`, relative to the root, checks the format, and returns `runId`, kind, counts and warnings. If related files need a base directory, pass a `cwd` inside the root that the user confirmed |
| `results.list` | Queries by `runId`, target view, filter, `limit` and optional `cursor`. `next=null` when there is no next page |
| `results.detail` | Returns the details, origin and evidence references for a run ID and an item ID. If an input changed after opening, `changed` gives its path and the reason, and the evidence is left out |
| `results.close` | Releases a viewing `runId` and its cursors, and returns `closed=true`. Kept apart from stopping jobs |
| `results.waveform` | Resolves a simulation `index`, a formal `itemId`, a UNR `itemId` with the `index` of a confirmed replay, or an attempt's `itemId` with the `path` of one of its [listed waveforms](#files-of-an-attempt), within the given `runId`. A replay also returns `focus` with the sample, its edge as `tick` and `time`, the last tick `before` that edge, and the signal paths ([MAP-03](#5-mapping-sources-signals-and-time)). An attempt returns `focus` with the time of its first error if that is known. Accepts a user-selected `cwd` only for an unknown simulation base. Returns the root-relative path and the expected SHA-256 from the simulation result, its completion record or formal report opening. `recordedBy="simulator"` marks a digest from the simulation result. Attempts and simulations without a recorded digest return a null hash. Rechecks the open result before and after confirmation |
| `results.check` | Takes `runId` and `paths`, the files named by file notifications. Rechecks the inputs of that view, and the logs and RTL among `paths`, against the hashes known at opening. Returns `changed` as `results.detail` does, or `unchecked` with the paths that have no known hash. A path only selects a file of this view. Any other path is returned in `unchecked` and never opened |
| `viewer.preview` | Checks a local `path` and the configured Surfer executable. Returns the file size, both paths and hashes, and a single-use token |
| `viewer.open` | Consumes the token, rechecks both files and opens a private snapshot. Optional `focus` holds `signals` and a decimal string `tick` or null. `signals` may be empty if there is a tick. A launch and a successful WCP exchange are reported separately. With `focus`, the reply adds `focused`, `linked` and `missing`, the signals without an ID. `timedOut=true` is added when the window did not answer in time |
| `viewer.status` · `viewer.focus` | Apply only to the window that this connection opened. `viewer.status` takes no parameters and returns `linked`. `viewer.focus` takes `signals` and `tick` and returns the same fields as `focus` above. Without a link it sends nothing and returns `linked=false` |
| `spice.preview` | Takes the `path` of a netlist, relative to the root. Returns the `executable`, its `executableSha256` and a single-use `token`. It starts nothing |
| `spice.inspect` · `spice.read` | `spice.inspect` takes the `token` and optionally a `text`, rechecks the executable and runs `kirimaspice inspect` once. It returns the first block of the [checked circuit](#spice-netlists). `spice.read` takes the `token` and an `offset` and returns a further block |
| `waves.open` · `waves.plot` | Only on a connection started with `--waves`. `waves.open` takes 1 to 100 relative `paths` and returns the `files` with their SHA-256, the `plots` with points, signals and axis, and `notes`. `waves.plot` takes the number of a `plot` and an optional `offset`, and returns the names of up to 2,000 signals and the range of the axis. A saved file also has an internal SHA-256 per 128 KiB block from the opening scan. A reread checks all blocks covering the requested range and returns `STALE_REFERENCE` on mismatch. Live output follows `waves.grow`. |
| `waves.read` · `waves.at` | `waves.read` takes one `signal`, the `part` of its value, a range `begin` to `end`, the number of `columns` and `log`. It returns every point or, for more points, [four values for each column](#spice-netlists). `waves.at` takes up to 64 `signals` and a place `x`, and returns the values at the nearest computed point |
| `waves.point` | Takes a `plot`, the `index` of a point and up to 2,000 `names` in upper or lower case. Returns the axis `x`, `found`, the places of the known names in the question, and their `values`, two doubles for each complex one. Only this point is read from a binary file |
| `waves.grow` | Takes the `plot` and the `points` that a run has completed, after `waves.open` with one path and `growing` of the same form. Returns the `plots` that are new or longer |
| `runs.preview` | Takes `kind` and optional `timeoutSeconds`. `inspect` and `simulation` take `top` and ordered `sources`, with optional `instrument` for simulation. With `instrument=true`, use either `waveFormat` (`vcd` by default or `fst`) or `extendedCoverage=true` for `--code-coverage=line,branch,expression,fsm` without a waveform. `toggleCoverage=true` beside `extendedCoverage=true` selects `line,branch,toggle,expression,fsm`. `waveDigest=true` adds [`--wave-digest=sha256`](#waveform-hashes) after the waveform. Only simulations accept `extendedCoverage`, `toggleCoverage` and `waveDigest`. Reopening checks the exact argument order. `formal` takes `top`, one entry in `sources`, `depth` and `backend`. `antecedents=true` adds `--antecedents` after the four arguments, only with `backend=native`. `scan` takes only a root-relative `plan` in addition to the common fields. `rerun` takes `regression` and `root`, both directories relative to the workspace folder, the name `test` and the `resultsSha256` that the view shows. `regression` takes a root-relative `plan` and optionally the directory `root`, the lists `tests` and `tags` and the flags `waveRerun`, `coverage` and `randomSeeds`. `uvmRegression` takes only `tags` and the flags `waveRerun`, `evidence` and `formal`, all of them optional. `spice` takes the root-relative `netlist` and optional `set` and `probe` ([SPICE-05](#spice-netlists)). Returns the executable, arguments, working directory, hashes and output paths. Creates no files and launches no tool |
| `runs.start` | Takes the latest preview's `runId`, and for `spice` optionally `paused` and `retryStep` (only with `spice.retryStep/1` in the runner's features). Rechecks the settings and input and executable hashes, reserves the new directory and starts one worker |
| `runs.status` · `runs.cancel` | Take only that connection's `runId`. Return a snapshot. Repeated stops are harmless. Neither accepts a PID |
| `runs.control` | For a [controlled SPICE run](#spice-netlists), takes `runId`, `method` and `params`. Methods are `run` (optional `until`), `step` (optional `count`), `pause`, `pace` (`rate` or `null`), and `set` (`settings` and `elements`). At a failed step use `set` with `failureId` and `settings`, then `retry` with `failureId` only. Returns a snapshot |
| `runs.settings` | Takes that connection's `runId` and optional `elements`. Returns the [settings](#spice-netlists) that can change now and the values of these elements |

One execution connection (`--runner=<absolute path>` or `--runner=` for PATH) can start at most one run. No command reads arguments from a previous result. A preview uses a random 128-bit ID. A new preview invalidates the previous one. The extension displays the host and the preview and requires confirmation before sending `runs.start`. It polls at 250 ms intervals while the job is active, and at 100 ms while kirimaspice reports its progress.

When an active run receives a stop request or reaches `timeoutSeconds`, it advances `seq` and publishes `stopping` before sending TERM. The first trigger sets `stopReason` to `requested` or `timeout`. Another stop or a disconnect leaves that reason and sequence number unchanged. If the runner observes a natural exit before it can signal the group, `finished` retains the exit code and clears the provisional reason.

A manual stop interrupts the 250 ms polling interval. The client sends `runs.cancel` at most once. Once it sees `stopping`, it only polls `runs.status`, including after a timeout. The client rejects a change of state or stop reason at the same `seq`. A job cannot return from `running` to `waiting`, or from `stopping` to either. A new stop reason cannot replace the first one. If the client cancelled the preview without sending `runs.start`, only a cancellation before launch can confirm its outcome.

`finished` and cancellation after launch require a signed 32-bit integer exit code. An active job cannot claim an exit code. `endUnconfirmed` may include the group leader’s code. Only `finished`, or `cancelled` for the three kinds of regressions and a run of kirimaspice with `control`, can supply a result, with the previewed path and a 64-digit lowercase SHA-256 digest together and no input mismatch. An unknown state or inconsistent response ends polling with `endUnconfirmed`. The client discards the unconfirmed result and exit code. A consistent natural finish can still supersede a stop request.

Cancelling a preview before `runs.start` invalidates its ID for starting and creates no directory. A new preview is still possible. If the runner has already reserved the directory, it writes the request and checks for a stop or disconnect before launching the tool. A cancellation before launch returns `state=cancelled`, `cancelledBeforeLaunch=true`, `stopReason=requested` and `exitCode=null`. When saved, `started` dates the request. The reader offers no logs or result for that record. Cancellation after launch requires a process exit code.

During `runs.start`, the runner compares the new SHA-256 values with the preview. After saving `request.json`, it rechecks the identity, size and timestamps of the files it just hashed. This includes each selected source, the U0 plan, result and coverage files when applicable, the resolved executable and the InFormal companion. A failed recheck gives `state=failedToStart` and `inputsChanged=true`. There is no exit code, tool output or automatic retry. The flag cannot accompany `outputConflict=true`. A stop accepted during the check takes precedence and gives `cancelledBeforeLaunch=true`. The check does not lock the files or cover undeclared dependencies.

Immediately before launch the runner checks that the workspace path still identifies the reserved directory and its original `request.json`. It checks the planned output names, including logs, `completion.json` and any child directory the tool will create. An occupied name, even a dangling link, or a change to the directory or request gives `state=failedToStart` and `outputConflict=true`. No tool starts. A saved conflict has no exit code, stop reason, version, log hashes, truncated output or result. The reader skips the log files entirely.

The runner checks the directory and request again before reading the result and before saving completion. A change detected after launch preserves the observed process state and exit code, discards result metadata and prevents a completion write. This check does not lock the workspace while the CLI runs. If the runner cannot save completion, the live snapshot has `recordError=true`. The extension suppresses automatic opening and the notification's record action.

For an inspection, the runner checks that exactly one instance has both `path` and `definition` equal to the requested top. Every other path must start with the top and a dot. The parent can follow its descendants in the file. On disagreement the runner sets `inputMismatch=true` and omits the result reference.

Before offering a saved inspection link, the reader reconstructs `inspect --top=<top> ./<source> … --depth=all --format=json` in the recorded source order. Inspection and simulation require `.sv` or `.v` paths, case insensitive. kirimasim takes a path with `*`, `?` or a name that starts with `...` as a pattern, and no spelling prevents it. `runs.preview` refuses such a source with `REFUSED` and names it in `pattern`. A saved run with one, from an older version of the extension, has no verified inputs. A command mismatch leaves the logs available and omits `artifact`. With `fromExecution`, a hierarchy mismatch returns `STALE_REFERENCE` on `inputs`. The reader checks the root without reading RTL. A directly opened export can still contain multiple roots or a subset of the hierarchy.

A simulation result must echo the confirmed `args` exactly, including measurement options, relative paths and source order. On disagreement the runner sets `inputMismatch=true` and omits the result reference. When reopening an execution, the reader reconstructs the permitted argument list from the top, directory, selected sources and instrumentation preset. It compares the request with that list before offering a link, and checks the result's arguments before reading coverage. The saved logs remain available if that check fails.

A formal preview selects `backend=native` or `backend=informal`. The arguments are the simple top identifier, decimal depth (2–256), a single DUT path prefixed with `./` and `runs/<id>/<backend>`. The checker creates that last directory. For InFormal, the runner resolves and fingerprints the sibling `informal` binary as `companion` and `companionSha256`. A mismatch of report backend, top or depth sets `inputMismatch=true` and withholds automatic opening. An exit code inconsistent with the overall status sets `exitMismatch=true` and keeps the report available. In `results.open`, a formal report's `result` contains its path and SHA-256. This hash identifies the report only. The V0 example below uses the hash of the bundled report.

For a saved formal run with a report, the reader reconstructs the four arguments from the recorded top, depth, single DUT and output directory for the selected backend. It never opens the DUT or executable to do this. If the arguments disagree, `results.open` returns the execution with `inputMismatch=true` and omits `artifact`. When following a valid link with `fromExecution`, the reader checks the report's backend, top and integer depth before reading any VCD. A disagreement returns `STALE_REFERENCE` on `inputs`. The viewer removes the link and keeps the logs available.

A scan preview includes `inputs.plan`, `inputs.result` and `inputs.coverage` with root-relative paths and SHA-256 digests, the ordered `sources` hashes and the `dut` path. The fixed argument sequence is `scan ./<plan> --out runs/<id>/scan`. The extension creates only the run parent. The scanner creates the child and writes its manifest last. If the manifest's arguments, plan or ordered input identities differ, the snapshot carries `inputMismatch=true` and omits the automatic result reference. For a saved scan, `results.open` returns the path and SHA-256 of the manifest as `result`.

For a scan execution, `scanInputs` lists the recorded workspace-relative paths as `plan`, `result`, `coverage` and `dut`. The reader checks the fixed command, distinct input paths, digest format and membership of the DUT in `sources`. An invalid scan request within an otherwise readable record yields `inputMismatch=true` and no `artifact` or `scanInputs`.

With `fromExecution`, the reader compares the manifest's `argv`, plan path and hash, input path base, ordered roles, paths and SHA-256 values against that request. It resolves input names relative to the plan directory using path components alone. It never reads the original inputs. Disagreement returns `STALE_REFERENCE` on `inputs` before reading any of the three scan outputs. The record and its logs remain available.

The arguments of a regression are `run ./<plan> --root ./<root>`, then `--test` with each selected test, `--tag` with each tag, `--random-seeds`, `--coverage` and `--wave-rerun` if they were chosen, and `--out runs/<id>/regression`. The plan has the ending `.toml`, `.json`, `.xlsx` or `.csv`. Nothing is started for the preview:

| Key of the preview | Content |
|---|---|
| `sources` | The plan with its SHA-256, and for a CSV plan also `builds.csv`, `defaults.csv`, `about.csv`, `coverage.csv` and `exclusions.csv` beside it, which kirimasim-regress reads with it. The `plan.sha256` of the result covers the plan alone. All hashes are taken again before the start, so a file that appeared since then is noticed too |
| `planTests` | For TOML and JSON up to 2,000 entries, or 512 KiB, with `name`, `script` and `interpreter` or `build` and `simulator`, `runs`, `tags` and `skipped`. `runs` is `null` when the seeds have another form than a number or a list. The run record leaves this list out |
| `testCount`, `selectedCount`, `runs` | The number of tests in the plan and in the selection, and of the runs without repetitions. Missing if they are unknown, as for a workbook or a CSV file. Neither `tests` nor `tags` is accepted then |
| `starts`, `startCount` | The first 20 of the scripts, each after its `interpreter`, and simulators that the selected tests start, and how many there are. They are given for a longer list of tests too. The run record leaves them out |
| `root` | The directory that was requested. Otherwise the nearest one, from the plan up to the workspace folder, that contains every script of the plan, or else that of the plan. A name in braces counts as present |
| `missingScripts` | Up to five scripts of the selection that are not below `root` |

A plan with more than 8 MiB, without a test, or with a test whose name is missing, repeated or malformed is refused. All other checks belong to kirimasim-regress. The new `regression.json` is accepted when it names no `replay`, its `plan.sha256` is that of the confirmed file, and its selection has exactly the requested tests, tags and `random_seeds`, without items or a priority. Otherwise `inputMismatch=true` is set. A saved record returns `plan`, `planRoot`, `tests`, `tags` and the chosen flags.

**The regression of a UVM project.** For `uvmRegression` the workspace folder itself must be the project, with `scripts/dv.py` and exactly one `vplan/*_items.xlsx`, whose TOML copy lies beside it. The program is the Python of the runner setting, by the path that was given, so that a virtual environment stays one. Its arguments are those of a terminal: `scripts/dv.py regress --tag <tag>…`, then `--wave-rerun`, `--evidence` and `--formal` if they were chosen, and `--out runs/<id>/regression`. The [reader](../service/kirimasim_reader/uvm_run.py) starts nothing for the preview:

| Key of the preview | Content |
|---|---|
| `table`, `sources` | The TOML copy of the item table. Its hash, and those of the workbook and of `scripts/dv.py`, are taken again before the start |
| `knownTags` | The tags of the table except `evidence` and `formal`, which name parts of their own, and `nightly` if the table has the tags `functional`, `evidence` and `formal`. `evidence=true` and `formal=true` need their tag as well, because a part without a test fails and is missing from the summary. Only these are accepted, and `nightly` only alone. The run record leaves this list out |
| `tags` | The requested tags, or else `smoke` if the table has it, or its first tag |
| `waveforms` | Whether the table has `wave_arg`. Without it, `waveRerun=true` is refused, as `dv.py` would refuse it |
| `planTests`, `starts`, `startCount`, `testCount`, `selectedCount`, `runs` | As for `regression`. All but the first and `testCount` cover all parts of the run |

The new `summary.json` is accepted when it names the run `regression`, when its `parts` are exactly those that were confirmed, each with its tags, and when `plan.sha256` in the `regression.json` of each part is that of the confirmed TOML copy. Otherwise `inputMismatch=true` is set. The summary holds no hash of its parts. So `attemptsSha256` of the completion covers `regression.json` and `results.jsonl` of every part: it is the SHA-256 of the lines `<SHA-256>  <part>/<file>`, sorted by that name and each with a line feed. `results.open` returns the same value as `partsSha256` for every regression of the template, and `result` with the path and SHA-256 of `summary.json`. A saved record returns `table`, `tags` and the chosen flags.

While a regression or a rerun is active, `runs.status` can contain `progress` with `ended` and `failed`. They count the first attempts that have a line in `results.jsonl`, and those among them that did not pass. For a UVM project they cover all parts. They are for the display only and are not saved.

The arguments of a rerun are `run --rerun ./<regression> --root ./<root> --test <test> --wave-rerun --out runs/<id>/regression`, with `.` for the workspace folder itself. The recorded command of an attempt is never used. The preview lists `test`, the failed `seeds`, `stopSeconds`, `inputs.regression`, `inputs.results` and `inputs.plan` with their hashes, and in `runner` the `script`, or the `build` and `simulator`, that the plan names for this test. It is refused when `results.jsonl` has another hash than requested or rejected lines, when `plan.json` is missing or its SHA-256 is not `plan.digest`, when no attempt of the test failed, or when the workspace folder is the regression itself, because `runs/` would then lie inside it. The runner starts `kirimasim-regress` once. That tool starts the jobs, each in a session of its own.

`dv.py regress` of kirimasim-uvm-template passes `--uvm` and `--sync-random` to its jobs only in environment variables, which no plan and no `regression.json` holds. The preview therefore looks for `run.json` (`kirimasim-uvm-template.run/1`) in `out/` or `out/<test>/` of up to 100 attempts, those of the test first. From the first one with `uvm`, `environment` holds `DV_UVM`, `DV_SYNC_RANDOM` (`0` or `1`) and, with `1` and a recorded master seed, `DV_SYNC_MASTER_SEED`. The runner adds them to its own environment, and `request.json` keeps them. Reopening a record accepts only these three names with values of the expected form. Without such a file there is no `environment`.

After a stop, `kirimasim-regress` ends these jobs one after the other and then exits with 130. The runner therefore sends one TERM to this process alone, because its process group also holds the `ps` with which it looks for the rest of a job. If a script started the tool and ended without passing the signal on, as `dv.py` does, the group gets it once. The same happens 3 seconds after such a script has died by itself while the tool still runs. The run then keeps the exit code of the script and has no `stopReason`. The runner then waits up to `stopSeconds`: 10 seconds, and for each job that can run at once the grace period plus 6 seconds. For a regression these are first the CPUs of the host, and at the stop the `jobs` of its `regression.json`. The preview takes both numbers from the saved regression. A stop also reads them from the new `regression.json`, which the tool writes before its first job, and uses the longer time. If the tool had to be killed, its jobs may remain, so the state is `endUnconfirmed`. If the new `regression.json` has `cleanup_error=true`, or is neither finished nor interrupted because the tool failed itself, `jobsMayRemain=true` is set. For a UVM project this looks at every part and does not need `summary.json`, which `dv.py` writes last. A new `regression.json` is accepted when its `replay.results_sha256`, its plan digest and the set of repeated tests and seeds are those of the request. Otherwise `inputMismatch=true` is set. The completion also records `attemptsSha256`, the hash of the new `results.jsonl`, because `regression.json` does not name it. A saved record returns `test`, `seeds`, `rerunOf` and `rerunRoot`.

Snapshots carry `runId`, `seq` and `state`. Starting at zero, `seq` increases on each update. The states are `waiting`, `running`, `stopping`, `finished`, `cancelled`, `failedToStart` and `endUnconfirmed`. The runner writes `request.json` and, when possible, `completion.json` with timestamps, exit information, truncated log names and the result path, hash and tool version when available. The runner sets `exitMismatch=true` when a simulation or scan has an integer `exit_code` different from the process exit code, or a formal verdict implies a different code. A disagreement alone leaves the result available.

For automatic opening, the extension sends the fixed output path to `results.open` and copies `resultSha256` from the completion into `expectedSha256` (64 lowercase hexadecimal digits). This option and `fromExecution` are mutually exclusive. The reader requires a regular file without links under `runs/<id>/`, compares its digest before parsing JSON and checks the schema for the output path. The U0 reader uses those same bytes for the manifest. The extension checks the returned path and hash again before registering the result with its observed process exit code.

The extension sends the completed result to the reader for the runner's workspace folder. It checks the full URI, including scheme and authority, against the relative path in that folder. When opening a saved execution directory or either record, the extension uses the open folder immediately above `runs/` if the path matches the execution layout below. This keeps the `runs/<id>/` prefix even when `runs/` itself is a workspace folder. Directly selected reports still use the nearest workspace folder. Unsaved changes are checked against the inputs of each containing folder's runs.

Before assigning a viewing ID, `results.open` rechecks link targets and the file identity, size and timestamps of the inputs used for the view. For a linked result it keeps the first check of each execution record in this request, even if source navigation reads the record again. If this final check detects a change, the reader returns retryable `STALE_REFERENCE` with the relative `path` and creates no run. These checks use file metadata and take no locks. File notifications and the checks on individual previews still apply after opening.

For a saved execution, `results.open` accepts `runs/<id>` (32 lowercase hexadecimal digits) or either record there. The reader requires `request.json`, checks the directory and execution ID, and matches the start time and `requestSha256` in `completion.json` when present. Missing completion gives `state=endUnconfirmed` and `completionMissing=true`. Inconsistent records fail to open. The response has `kind=execution`, a new viewing `runId`, the original `executionId`, `recordedExitCode` when available and `observedExitCode=null`. The reader never uses a PID or a saved command to control a process.

The optional `artifact` contains the result path and SHA-256. Pass that path and `fromExecution` set to the current viewing ID to `results.open`. The reader checks the records again, requires the fixed path for that operation without links, verifies the digest and checks the result kind. A formal result must also match the backend, top and depth. The new view includes the completion's `recordedExitCode` and keeps `observedExitCode=null`. It watches both records. A file opened directly without either option carries no process or completion code. Runs flags a conflict with the result or verdict without changing it.

A result opened with `fromExecution` includes `recordHashes` with the SHA-256 values of `request.json` and `completion.json` keyed by those filenames. To reload that result, send `expectedSha256` for the original output and `expectedRecordHashes` set to this pair. Both record digests must be 64 lowercase hexadecimal digits. The reader derives the execution directory from the fixed output path, checks both records without reading logs, then repeats the operation-specific checks before following related files. A changed record or output invalidates the link. The original execution view may already be closed.

If the reader rejects a file when rechecking the original inputs, the extension changes the state from `open` to `changed` without waiting for a file notification. This applies to directly opened records too. The extension keeps the previous viewing ID and summary, clears affected comparisons and diagnostics, and disables output actions. A timeout or a frame limit without a file path leaves the current state intact.

When reloading a result that opened automatically, the extension uses `expectedSha256` to identify the output and retains the observed exit code. This also applies when the first read quarantined an output. Neither reload reuses an earlier connection's viewing ID. Direct file opens retain their usual behavior.

The reader skips both log paths for `failedToStart` with `requestSha256`, a recorded input change before launch, an output conflict or a cancellation before launch. The record must omit tool version, result, source verification and mismatch fields. It cannot list output hashes or truncation. The client also rejects a launch failure after `running` or a pre-launch outcome that claims tool output. Older `failedToStart` records without a request hash or conflict flag can still expose unverified diagnostics.

For `endUnconfirmed`, a `logSha256` map lists all captured logs. The reader skips other log paths. If the runner cannot open both output destinations exclusively, it records an empty map and the reader reports `LOG_CAPTURE_FAILED`. If an I/O error interrupts capture, the hash covers the bytes successfully written, including any short write. An absent map preserves compatibility with older records and missing completion.

Each entry in `streams` identifies a captured log by `itemId`, name, byte size and SHA-256. The runner records `logSha256` over the bytes retained on finish, cancellation or expiry of the wait for the process group and output streams to close. In the last case `state=endUnconfirmed` and `ended` dates the last observation. A leader's exit code can be present. There is no result link. The log preview warns that more output may have been produced. A mismatch hides only the affected log. Older records without hashes remain readable with `verified=false` for logs lacking a recorded digest. `truncated` describes the capture limit. Records are limited to 2 MiB each and logs to 8 MiB each, subject to the configured file limit.

The reader checks hard links before and after reading a log at open and on each block request. It compares file identities within the run against `request.json`, `completion.json` and the requested result. For simulation it also checks `coverage.json`, `waves.vcd` and `waves.fst`. For U0 it checks the three fixed outputs next to `scan/manifest.json`. If both log names refer to the same file, each requires its own matching `logSha256` entry. At open, a conflict with a reserved file or an unverified shared stream omits that log from `streams` and adds `LOG_SHARED` with the log name in `message` and the other name in `sharedWith`. A conflict detected during `results.detail` returns `REFUSED` with `path` and `sharedWith` and no log bytes.

Use `results.detail` with the viewing ID, item ID, `log=true` and a byte `offset` starting at zero. Each `log` response carries up to 512 KiB encoded as `base64`, with `offset`, total `size`, file `sha256` and the next offset in `next` (null at the end). The reader checks each block against the snapshot taken when the record was opened. For a log spanning multiple blocks, it checks the entire file again before returning the last block. A change to earlier bytes yields `STALE_REFERENCE`, even for a legacy log without a completion hash. The extension verifies the assembled bytes before decoding UTF-8 and masking common credential assignments for display.

For a log, definition, first error or coverage source preview, `results.detail` checks the run inputs before reading each block. Before returning the bytes, it checks the same files' identities, sizes and timestamps again. If the record had no completion, it checks that `completion.json` is still absent. A change returns `changed.path` and `changed.reason` and omits the preview. This check also applies to a single block. It requires no file notification and does not lock the files.

EOF requests a stop. The worker owns a new POSIX process group. It sends TERM, waits 0.5 s and may escalate to KILL before reaping the leader. It checks that the group has disappeared and the streams ended. It never signals a reaped leader's group to stop it. This does not contain processes that detach from the group.

The UI-09 comparison uses the origins returned by `results.detail`. On the simulation side, the SHA-256 of the result and measurement files is computed when reading; on the UNR side, the SHA-256 of `role=result` and `role=coverage` in `manifest.inputs` are kept apart. Points and formal fields follow IO-03 to IO-05. Missing provenance is never filled in from labels or file names. A comparison creates no new verification result. V0 decides each pair as follows.

| Pair | Same row when | Mismatch when | Otherwise |
|---|---|---|---|
| Simulation and UNR | The kind, full name and position of the point are the same, and the SHA-256 of the result and coverage files equal `role=result` and `role=coverage` in the UNR manifest | The kind, name or position differs, a hash differs, a counter differs in the same coverage file, or UNR reported `MAPPING_ERROR` | Provenance unverified, with what is missing |
| Simulation and simulation, UNR and UNR | The kind, full name and position are the same, and both sides carry the same design fingerprint | The kind, name, position or fingerprint differs | Provenance unverified |
| Formal and any run | Never with the V0 report formats, which carry no hash of the DUT | The label, kind or top differs, an assert is paired with a cover, or the full name does not end with the label. The label of a property in a generate block or an instance is a path such as `slot[0].cp` | Provenance unverified: the DUT hash, the instance of the top, the initial values and assumptions, and how samples relate to time are missing |

- A line, branch or toggle has no name of its own. Its instance, `ordinal` and `arm` take the place of the full name, and `count` is its counter. A rise or fall in a UNR result is compared with that bit of the signal in the simulation. The picker offers the code points and signals of a simulation only for the kinds and instances that an open UNR result names.
- A row with three or more members requires direct confirmation of every pair. Otherwise the view lists confirmed pairs separately and preserves each mismatch or missing link. For the same coverage file, check the file number and recorded counters too. A change of file number across different source tables needs a mapping.
- When more files must be watched, `results.open` also returns `watchedPaths`, the root-relative paths of the VCDs and linked inputs. On `results.detail` the reader checks the hashes, then rechecks file versions and link targets before returning evidence. A replacement during hashing sets `changed`. The previous verdict stays visible. The extension clears affected comparisons and hides the trace, VCD reference or attempt directory. Unsaved edits to the inputs have the same effect until reverted.
- A file notification or a save through a hard link triggers `results.check`. The result stays `open` only if the reply has no `changed` and an empty `unchecked`. An error, a timeout or any other reply marks it as changed. Each result has one check at a time, and later notifications share the next one. If the result was reopened meanwhile, the check is repeated with the new `runId`.
- Source coordinates at or above $2^{53}$ travel as decimal strings to preserve their precision. Smaller coordinates remain JSON integers.
- A late successful `results.open` after a timeout triggers one `results.close` on that connection. A late reply never adds a run to the view.

`id` is a string unique to each request. A response carries the same `id` and exactly one of `result` and `error`. The example is the initial capability negotiation.

```json
{"v":1,"id":"q1","method":"hello","params":{}}
```

```json
{"v":1,"id":"q1","result":{"capabilities":["results.open","results.list","results.detail","results.close","results.waveform","results.check"]}}
```

An example of an error response. An error includes whether a retry may succeed and the reason.

```json
{"v":1,"id":"q2","error":{"code":"INCOMPLETE","message":"manifest.json is missing","retryable":true}}
```

### V0 exchange example

With the repository as the root, open [report.json](example/report.json). Odd lines are requests from the extension and even lines are responses from the service. `r1`, `p1` and `c1` are examples valid within this connection.

```jsonl
{"v":1,"id":"q3","method":"results.open","params":{"path":"docs/example/report.json"}}
{"v":1,"id":"q3","result":{"runId":"r1","kind":"formal","total":2,"warnings":[],"backend":"native","top":"fsm","depth":3,"result":{"path":"docs/example/report.json","sha256":"765db751a11a225473d4b6dbc4911e1c4c354d6f858153581a21205e314f51ec"},"status":"INCONCLUSIVE","assumptions":[],"observedExitCode":null}}
{"v":1,"id":"q4","method":"results.list","params":{"runId":"r1","view":"formal","filter":{},"limit":1}}
{"v":1,"id":"q4","result":{"runId":"r1","total":2,"matched":2,"items":[{"itemId":"p1","id":"cp_10","kind":"cover","status":"COVERED","sample":2}],"next":"c1"}}
{"v":1,"id":"q5","method":"results.detail","params":{"runId":"r1","itemId":"p1"}}
{"v":1,"id":"q5","result":{"runId":"r1","itemId":"p1","origin":"properties[0]","id":"cp_10","kind":"cover","status":"COVERED","sample":2,"trace":[{"en":1,"hi":0,"lo":0},{"en":1,"hi":0,"lo":1},{"en":0,"hi":1,"lo":0}]}}
{"v":1,"id":"q6","method":"results.list","params":{"runId":"r1","view":"formal","filter":{},"limit":1,"cursor":"c1"}}
{"v":1,"id":"q6","result":{"runId":"r1","total":2,"matched":2,"items":[{"itemId":"p2","id":"cp_11","kind":"cover","status":"NOT_REACHED"}],"next":null}}
{"v":1,"id":"q7","method":"results.close","params":{"runId":"r1"}}
{"v":1,"id":"q7","result":{"closed":true}}
```

![A sequence of requests from the extension and responses from the reader service. hello returns results.open, results.list, results.detail, results.close, results.waveform and results.check. results.open with the path docs/example/report.json makes the service read the file and check its schema, and returns runId r1, kind formal, total 2, status INCONCLUSIVE and observedExitCode null. results.list with limit 1 returns p1, cp_10 COVERED at sample 2, and the cursor c1. results.detail for p1 returns the origin properties\[0\] and a trace of 3 rows. results.list with cursor c1 returns p2, cp_11 NOT_REACHED, and next null. results.close for r1 returns closed true. After a close or a reconnect, c1 gets STALE_REFERENCE, and a response for an older selection generation is discarded.](diagrams/ipc-sequence.svg)

- `total` is the total for the target view, `matched` the count after filtering, and `items` the current page. By default the order is that of the original file; `limit` is 1 to 500, with a default of 100. `filter={}` means all items, and `kind`, `status`, `instance`, `part`, `item`, `test`, `seed`, `attempt`, `group` and `change` are exact matches combined with AND. `itemId` is unique within a run, and labels or displayed row numbers are never reused as one.
- A `cursor` is bound to the connection, the root, the `runId` as of loading, the view, the filter and the order. A cursor with different conditions, one already released, or one from before a reconnect gets `STALE_REFERENCE`; the first page of other data is never returned instead. The reader reuses a continuation for the same conditions and next offset within that open run. Changing the page size alone is allowed. Closing the run releases its continuations together.
- The extension records the connection, the view and the generation of the selection for each request. The generation advances every time the run, the item or the filter changes. Each **Load more** action belongs to the page that supplied its cursor. Starting a fetch advances that page's generation before the request leaves the extension. A repeated action sends no second request. Even after switching A → B → A, an action or response from the old A is discarded. A duplicate response to an `id` already completed, or a response with an unknown `id`, never updates the view.

For `coverage` and `unr`, `filter.instance` matches the exact parent path in the point's full name. For example, `tb.u` matches `tb.u.cp` and excludes `tb.u.child.cp`. Dots in escaped identifiers are literal. For `coverage`, `unr` and `code`, the caller may use the published instance path or omit the space terminating its last escaped identifier. Internal spaces, brackets and dots remain significant. Use the same spelling on subsequent pages because the cursor retains the original filter. Omit the field for all instances. An empty path or an instance filter on `formal` gives `INVALID_INPUT`. With several coverage files, `filter.file` selects the rows of one by the `file` of a row. It works for the lists of a coverage file only.

`filter.state` works for the same lists and for `unr`. It is `reached`, `missed` or `unmeasured`.

| Row | `missed` means |
|---|---|
| Code point, cover statement | A count of zero. For a cover statement that is `successes` or `matches`. An unknown kind is `unmeasured` |
| Functional bin | Fewer hits than `at_least`. A default bin has no state |
| Signal | At least one bit did not both rise and fall |
| Instance | At least one of its points was missed, expression outcomes and FSM states included |
| Point of a UNR plan | `MISS` or `NO_ATTEMPT`. `UNSUPPORTED` and `MAPPING_ERROR` are `unmeasured` |

The following table lists the parameters and fields of `results.list`.

| Field | In | Meaning |
|---|---|---|
| `runId` | Request | The run returned by `results.open` |
| `view` | Request | The target view, for example `formal` |
| `filter` | Request | `{}` for all items. The names above are exact matches combined with AND. An empty `seed` selects attempts without one |
| `limit` | Request | 1 to 500; 100 by default |
| `cursor` | Request | Optional. The `next` of the previous page |
| `total` | Response | The total for the target view |
| `matched` | Response | The count after filtering |
| `items` | Response | The current page, in the order of the original file. Each item has an `itemId` unique within the run |
| `next` | Response | The cursor for the next page, or `null` |

### Handling failures

- If `v` is not supported, report a compatibility error and stop using the service. The protocol version and each tool's `schema` are independent. Waiting for a response has a deadline, and an expired request is released as `TIMEOUT`. On a lost connection or a broken frame, pending requests are ended; a reconnect requires `hello` and loading the results again. Run requests are never resent.
- There are limits on the bytes per line, the file size, the JSON depth and the amount of log kept. Input over a limit gets `LIMIT_EXCEEDED`, with the target, the limit and how to retry. Partial JSON is never a normal response. The values of V0 are in the table of limits below.
- Each error carries one of the codes in the table below.
- V1 uses serial status requests. A wrong run ID, a decreasing sequence number or lost contact after start leaves the end unconfirmed. A terminal status ends polling. No asynchronous events are required.

| Code | When | Sent by |
|---|---|---|
| `INVALID_INPUT` | Malformed input | Service |
| `UNSUPPORTED_SCHEMA` | An unknown version of a `schema` | Service |
| `INCOMPLETE` | An output that is not complete, for example without `manifest.json` | Service |
| `INTEGRITY_ERROR` | An inconsistent output | Service |
| `UNRESOLVED_SOURCE` | A source position that cannot be determined | No recorded inspection input matches the definition. Keep the reported location as text |
| `STALE_REFERENCE` | A cursor or reference with different conditions, already released, or from before a reconnect | Service. The extension too, when a run to compare is no longer open, has changed or has unsaved edits |
| `LIMIT_EXCEEDED` | Input over a limit. The target, the limit and how to retry are given | Both. The extension for a frame over the limit |
| `TIMEOUT` | No response before the deadline. The request is released | Extension |
| `UNAVAILABLE` | A feature that is not available | Both. The extension when Python cannot start or is too old, or the folder is not trusted |
| `UNSUPPORTED_PROTOCOL` | A request whose `v` the service does not support. `supported` lists the versions it does | Both. The extension for an answer in another version |
| `REFUSED` | A reference outside the allowed scope (ENV-06): a URI, an absolute path, an escape to a parent, a link that leaves the root, or something other than a regular file | Service |
| `INTERNAL_ERROR` | A fault of the reader itself. Only that request fails, and the service goes on | Service. The extension for a fault of its own |
| `DISCONNECTED` | The connection was lost or a frame was broken. Pending requests end | Extension only |

The V0 implementation and its tests use these limits.

| Limit | V0 value | Set by | When exceeded |
|---|---|---|---|
| One line, in each direction | 1 MiB | The service option `--max-frame-bytes`, which the extension passes | `LIMIT_EXCEEDED` |
| One result file | 64 MiB | The setting `kirimasim.maxFileMegabytes`, 1 to 4096, passed as `--max-file-bytes` | `LIMIT_EXCEEDED`, and the file is quarantined |
| JSON nesting depth | 64 | The service option `--max-json-depth` | `LIMIT_EXCEEDED` |
| Items a page | 500, 100 by default | `limit` of `results.list`, from the setting `kirimasim.pageSize` | `INVALID_INPUT` |
| Waiting for an answer | 30 seconds | The setting `kirimasim.requestTimeoutSeconds`, 1 to 600 | `TIMEOUT`, and the request is released |
| Log kept | Not limited by the extension | — | — |

The file limit is fixed for the lifetime of a service process. When `kirimasim.maxFileMegabytes` changes, close only readers whose effective limit has changed. The next open starts a new reader and negotiates `hello`. Existing entries need an explicit reopen. Dedicated runner connections remain independent. The deadline is different: the extension reads `kirimasim.requestTimeoutSeconds` for each request, so a change applies to the next request on an open connection.

## 5. Mapping sources, signals and time

**MAP-01**　Check the workspace, the design identifier, the top, the instance, the source mapping table, the signal or property, and the bit range. The first element of `source=[file,line,column]` is the number in the publisher's source table; do not assume it is an index into the source array of a plan. Without a source table or an explicit mapping table, avoid guessing a position and opening the editor there. A formal output with only a label never leads to another instance with the same name.

**Coverage source (MAP-01, MAP-02)**　A coverage file can name its source files in the optional array `sources`, which kirimasim writes from 0.7.1. Entry i names file number i relative to the coverage root. An empty name means a file outside that root. Use `/` separators. Absolute paths, empty components, `.`, `..` and NUL are invalid. A malformed name, or a file number without an entry, makes the whole coverage file unreadable.

When the array is present, each coverage row in `results.list` and `results.detail` has `sourceFile` with the recorded name. `sourceRepeated=true` marks a name with more than one entry. The original `source` triple is unchanged. The reader adds `coverageSource` with `path`, one-based `line`, optional byte `column` and `sha256` only if all of these hold.

- `result.json` passes the checks for **First error** against both execution records, with `sourcesVerified=true`.
- The coverage file matches the SHA-256 in the simulation result.
- The name occurs once in `sources` and equals a selected input. The line is positive.

Opening and listing read no RTL. For **Go to Source**, send `results.detail` with `runId`, `itemId`, `source=true` and byte `offset`. The response's `coverageSource` uses the block format of `definitionSource`.

An RTL file that differs from its recorded hash returns `STALE_REFERENCE` with its `path`, and one over the file limit returns `LIMIT_EXCEEDED`. Coverage alone does not add RTL files to `watchedPaths`, because a later edit does not change the counts. A file linked to the first error is still watched. The extension expires only the previews of that file and keeps the result and its comparisons.

**Line directives (MAP-01)**　A `` `line `` directive gives the text after it the name and line numbers of another file. A reported position can then name a selected input that does not contain it. Before the first RTL block for a coverage row, a first error or a definition, the reader searches every selected input for `` `line ``, at the SHA-256 recorded in `request.json`. The search includes comments and macro bodies, and follows each `` `include `` with a quoted name. A match returns `UNRESOLVED_SOURCE` with `path` and `lineDirective=true`. Each file is searched once per open result.

An input that differs from its recorded hash returns `STALE_REFERENCE`, as its original text is unknown. If that input is not in `watchedPaths`, the extension opens nothing and keeps the result. The records do not list included files, so the reader searches them as they are now. Like kirimasim without include directories, it looks for them only in the directory of the file that names them, after resolving links. It skips a file that is missing, outside the root or too large, and an `` `include `` whose name comes from a macro. For coverage, a repeated name in `sources` still reveals a directive in such a file if the named input also has an entry of its own.

**MAP-02**　Confirm the origin of coordinates and the unit of columns for each publisher's version, and convert them to VS Code's 0-based lines and UTF-16 columns. If there are no grounds for converting columns and only the file and line are certain, show only the line. Test macro expansion, includes, several statements on one line, and RTL edited after the run.

For `kirimasim.coverage/1` source triples and `kirimasim.result/1` first errors, see [kirimasim #279](https://github.com/kurochan001/kirimasim/issues/279) at `8efe767b9`. The file number in a triple starts at zero. Lines and UTF-8 byte columns start at one. A tab occupies one byte. A zero line or column is unavailable. An error can omit the column. Preserve the reported location for macros and includes. To find the VS Code column in a verified source, count UTF-16 code units in the bytes preceding that position on the line. For a first error on line 1, subtract the three bytes of a UTF-8 BOM if present. A column outside the line or inside a multibyte character leaves only the line usable. The reader displays the original coordinates. The V1 definition preview uses a separate location from `inspect` with a line number only.

UI-09 requires both lines and both byte columns to be known before confirming a position. Missing coordinates leave the pair unverified even when both sides report zero. Independent contradictions, including different known lines, still count as mismatches.

**MAP-03**　Keep formal samples, times in a replayed waveform, and simulation times apart. Do not read `sample=2` as `2 ns`. Only when replaying the example records rising edges at 5, 15 and 25 ns, and the correspondence of the observation points is also confirmed, is sample 2 linked to 25 ns. When values at the same waveform time differ before and after an update, do not treat them as the same until the observation window is identified.

![The trace of the cp_10 witness in report.json has one row per sample: at samples 0, 1 and 2, en is 1, 1, 0, hi is 0, 0, 1 and lo is 0, 1, 0, so {hi,lo} is 00, 01, 10 and cp_10 holds at sample 2. The formal result has sample numbers only. A replay record of the original DUT can show the rising edges of clk at 5, 15 and 25 ns. Only when such a record exists and the observation points are confirmed to match is sample 2 linked to 25 ns. sample=2 is never read as 2 ns.](diagrams/samples-and-time.svg)

**Confirming a replay.** Only a replay in a UNR `analyze` output gives a formal sample a time. The [reader](../service/kirimasim_reader/replay.py) checks `check.json`, the checker's `report.json` and the replay's `wave.vcd` against the SHA-256 in `manifest.json`. All of the following must hold.

| Check | What it confirms |
|---|---|
| `check.json` names the checker, label and sample of the point, with the verdict `REACHABLE / WITNESS_REPLAYED` | The record belongs to this witness |
| The checker's report has that label as `COVERED` at the same sample. A native `trace` equals the replayed witness | The number is the checker's own sample |
| There is one state per sample, in order, and every bit equals the witness. X and Z are accepted only at sample 0, for the signals in `initial_unknown` | The observation points correspond |
| The cover has 0 successes after `sample` edges and 1 after `sample + 1`. For a point of code coverage, its own count is 0 and then 1 | The cover first holds at this sample |
| The replayed `dut.sv` has the hash of the `formal-source` input | The original DUT was replayed |
| Exactly one scalar of the testbench has the recorded ticks as its rising edges | The ticks are the clock edges of this waveform |

`$timescale` turns ticks into a time: 25 ticks of 1 ns and 25000 ticks of 1 ps are both 25 ns. The recorded values are those just before the edge. A viewer placed on the edge shows the values after it, so the extension suggests the tick before. The time belongs to this replay. It is not a time in the simulation that missed the point, nor in a separate formal report.

**MAP-04**　P13 waveform control is concentrated in a WCP client in the service. Until compatibility with multiple connections is confirmed, only one root uses a given Surfer endpoint. If another root or slang-server is using it, report the conflict, and never change the existing connection or settings on our own. The initial direction is from a selection in VS Code to Surfer. The opposite direction is added after the relevant events and the supported version are confirmed, with the sender and a selection number preventing loops. After a disconnect or a resume, old signal values are cleared. Four-state X/Z, bit ranges and time precision are kept.

### Waveform hashes

For a simulation with a waveform, the runner hashes the single planned `waves.vcd` or `waves.fst` in bounded blocks when the process ends. It stores `waveformSha256` in the extension’s `completion.json`. This identifies the bytes observed at completion. It cannot detect an earlier replacement. The reader checks the request and result hashes and arguments before returning that digest. An incomplete record pair, a null or malformed digest, or a mismatch with the viewer preview blocks opening via Runs. The result and coverage remain readable. A standalone waveform opened via Explorer has no run association.

The [CLI contract of kirimasim 0.7.2](https://github.com/kurochan001/kirimasim/blob/v0.7.2/docs/spec/CLI.md) defines an optional `--wave-digest=sha256` flag. It adds `files.waveforms_sha256` to the simulator's `result.json`, with one digest or `null` per path in `files.waveforms`. The reader accepts this array in any simulation result. `results.open` returns it as `waveformDigests`.

| `files.waveforms_sha256` | Run association of the waveform |
|---|---|
| Absent | As before: `waveformSha256` in `completion.json`, or unverified without it |
| A digest for this path | The digest of the simulator, also for a result without a run record. It takes precedence over `completion.json`. If the two differ, `WAVEFORM_REPLACED` warns that the file was replaced in between |
| `null` for this path, for example after `$dumplimit` | As if absent |
| Not an array, a different length, or an entry that is neither `null` nor 64 lowercase hexadecimal digits | `waveformDigests` is null with the warning `WAVEFORM_HASH_INVALID`. Opening via Runs is refused. The result and coverage remain readable |

A run record that fails its own checks still blocks the waveform, whatever the result says. The extension's [presets 2 and 3](../service/kirimasim_reader/records.py) request the flag unless `kirimasim.waveformDigest` is off. kirimasim 0.7.1 then ends with exit code 2 and `unknown option`. The runner finds that line in `stderr.log` and adds `waveDigestRefused=true` to `completion.json`, and the notification names the setting. The extension does not start the tool just to ask for its version. Records without the flag open as before.

### Surfer viewer

[V2](../README.md#opening-a-waveform-in-surfer-v2) uses a [dedicated viewer service](../service/kirimasim_reader/viewer.py). The `kirimasim.viewer` client of P13 does not exist yet. File-only opening uses no socket. With a selection of signals or the tick of a first error, the service starts a new process with `--wcp-initiate` and one ephemeral IPv4 loopback port. It accepts one connection and closes the listener. No other root or client can join that connection. Connecting takes at most five seconds and each exchange at most 60. There is no authentication or shared endpoint. Only use this option on a trusted local machine.

The [one-way adapter](../service/kirimasim_reader/wcp.py) uses the [WCP byte-stream framing](https://gitlab.com/waveform-control-protocol/wcp/-/blob/main/README.md) and [Surfer 0.7.0 message definitions](https://docs.surfer-project.org/surfer_wcp/proto/index.html). After the version 0 greeting it requests a reload and checks the exact private file name in the load event. It sends the full signal names only after that check, one request each, so that a reply without an ID identifies the missing signal. A missing signal prevents the cursor request. The tested build advertises `cursor_set` and accepts `set_cursor`. A tick count is an unsigned 64-bit integer in the file's time unit. The service keeps no signal values, retries no command and makes no claim about the final screen position from an acknowledgement alone.

**Linked window.** After the first selection the connection stays open, and the helper process waits for the next one. The extension offers the window again only for the same root, path and SHA-256, and asks `viewer.status` each time. Every selection begins with the reload and file check above. The service then lists the displayed items and adds only the signals that it has not added yet or that the user has removed. It never removes, renames or moves an item.

| Observed | Result |
|---|---|
| An unrequested `waveforms_loaded` for the same private copy | Every known ID is forgotten, because Surfer 0.7.0 can count from 1 again after a load. The link stays |
| That event for another file, any other unrequested message, a timeout or a malformed reply | The connection is closed. The window stays open and is never used again |
| The window closes | The helper removes the private copy and exits |
| The root is removed or the extension stops | The connection is closed. The helper removes the copy when the window closes |

**Hidden window.** Surfer 0.7.0 leaves every message unread while its window is minimized or completely covered. This was observed on macOS and with X11. The service cannot tell this from a window that is stuck, so it waits, and the extension asks after 1.5 seconds to bring the window to the front. The messages are already on their way and none is sent twice. While a selection waits, the window is not offered for another one. If the user cancels or the extension leaves, the service notices within a fraction of a second and sends nothing more, even if the window is shown later.

**Shared port.** With `autostart = true` under `[wcp]` in the user's settings, Surfer 0.7.0 ignores `--wcp-initiate`, and every window tries to listen on the same address. The service therefore writes `.surfer/config.toml` with `autostart = false` next to the private copy. Surfer applies the nearest `.surfer` directory last, so this affects that window only. The service neither reads nor changes the user's settings.

**MAP-05**　Following the P14 plan, schematics use an SIR-derived graph that carries source positions and hierarchy paths. Logical dependencies are not inferred from the P8 M1 hierarchy alone. Selection and cancellation are accepted during layout, large graphs collapse hierarchy, and the number of omitted items is shown.

**Reading a graph.** Rows of an inspection with graphs have `schematic` with the numbers of `nodes` and `edges`. `results.detail` returns the graph itself when the request holds only `runId`, `itemId`, `schematic=true` and `offset`. The reply has the field `schematic` with the same members as `designBlock`, in blocks of up to 512 KiB. The assembled JSON contains:

| Field | Content |
| --- | --- |
| `graph` | `definition`, `nodes`, `edges` and `omitted` as kirimasim wrote them. A node for an exported child instance also has its `itemId` |
| `path` | `itemId` and `label` of each instance from the topmost exported one down to this one |
| `sources` | The recorded inputs that nodes refer to, with their SHA-256. It is empty when the run records do not prove the inputs |

The reader refuses a graph whose edges leave its nodes or whose fields have the wrong type. An unknown `kind` of a node is kept, and unknown fields are ignored. A request with `node` instead of `schematic` returns the checked source behind that node as `nodeSource`, with the same rules as `definitionSource`.

**Drawing.** The Webview receives names only as text. Its content security policy allows the scripts, style sheet and files of the extension and a worker from a `blob:` address, and nothing from the network. The page can ask only for a node or a step of the path that it was sent. The extension looks each one up in its own copy.

### SPICE netlists

Run `python3 -I -B service/main.py --help` from the extension repository to see the reader's options. The extension chooses a separate mode per connection. `--spice` inspects the circuit, `--runner` launches and controls the simulation, and `--waves` reads raw and CSV data. `kirimaspice --help` describes the simulator's command-line options.

**SPICE-01**　The service has a [mode for one netlist](../service/kirimasim_reader/spice.py), started with `--spice=<absolute path>`, or `--spice=` for `PATH`, and one `--spice-library=<folder>` for each folder of the setting. It runs `kirimaspice inspect --format=json <netlist>` without a shell, in the directory of the netlist, and ends it after 60 seconds. With a `text`, it adds `--stdin` and lets kirimaspice read that text in place of the saved file. It never reads the netlist for its meaning.

| Observed | Result |
|---|---|
| Exit code 0 or 2 with a document of [`kirimaspice.inspect/1`](https://github.com/kurochan001/kirimaspice/blob/main/docs/INSPECT.md) | The document is checked field by field. Unknown fields are left out, and a wrong type or an index outside its list is refused with `INVALID_INPUT` |
| The document has `error` | The circuit is returned with the message, the file and the line. The extension shows them in **Problems** |
| Exit code 2 without a document | `UNAVAILABLE` with the field `inspect`. Releases up to 0.0.3 answer in this way |
| Another schema version | `UNSUPPORTED_SCHEMA` |
| Another executable or hash than in the preview | `STALE_REFERENCE`, and nothing is started |

Each entry of `files` gets `rel` if it is inside the root, or `library` if it is inside one of the folders of the setting. The extension opens only these, and only while their SHA-256 is that of the document. The circuit travels as JSON in blocks of up to 512 KiB with its size and SHA-256, like the graph of a [schematic](#5-mapping-sources-signals-and-time).

**SPICE-02**　The page places the circuit and then reads its own drawing back: from the end points of the wires, the pins of the symbols and the labels it derives which terminals are connected, and compares that with the circuit. It reports `drawn` only if both agree. Otherwise it reports `different` with the terminals and nets concerned. The rules for names and the content security policy are those of the RTL schematic above.

**SPICE-05**　A run of the kind `spice` starts `kirimaspice` in the new directory `runs/<id>/`:

```text
kirimaspice --control=stdio --log-level=warning --raw-binary-out=waves.raw -o waves.ssf --result=kirimaspice.json [--set=<name>=<value> …] [--probe=<signal> …] ../../<netlist>
```

The netlist must be a regular file inside the root and no link. [The runner](../service/kirimasim_reader/spice_run.py) adds to the rules of [the other runs](#4-proposed-internal-protocol-between-the-extension-and-the-python-service):

| When | What |
|---|---|
| After the confirmation | `kirimaspice --help` is asked for `--control stdio`. Without it, that argument is left out, the run takes no requests, and the snapshot and the record get `controlRefused=true`. With `paused`, nothing is started then |
| Before the launch | `kirimaspice inspect` names the files that the netlist reads. `request.json` gets them as `inputFiles`, relative path to SHA-256. A file outside the root keeps its absolute path |
| After a natural exit | `waves.raw` and the tables `waves_ac…csv` and `waves_disto…csv` are hashed, up to 4 GiB each. `completion.json` gets them as `waves` |
| After that | `kirimaspice.json`, the [report](https://github.com/kurochan001/kirimaspice/blob/main/docs/RUN_RESULT.md) of the program, is hashed too. `completion.json` gets `report`, its SHA-256. A program without `--result <file>` in the output of `--help` starts without this argument and leaves no report |
| After that | `inspect` runs once more. `sourcesVerified=true` means that it named the same files with the same hashes |
| After a stop | A run that takes requests gets `finish` and has three seconds to complete its file. After that it is ended like any other. In both cases `waves` and `inputFiles` are recorded. Without requests no waveform is recorded |

A program without `inspect`, or a netlist with an error, leaves `inputFiles` out. The run still starts, so that the message of the simulation is seen. When a saved record is opened, the reader builds the argument list anew from the netlist and compares it. With a difference it sets `inputMismatch=true` and offers no waveform. The summary carries `waves` and `inputFiles` as lists of `path` and `sha256`.

**S5, further signals.** A preview of the kind `spice` takes `probe`, a list of up to 64 different names such as `i(x1.m3)`, and adds `--probe=<name>` to the arguments for each. As with `set`, `request.json` and the summary keep the list, the reader builds the arguments anew from it, and without `--probe SIGNAL` in the output of `--help` nothing is started and `controlRefused=true` is set. kirimaspice leaves out a name that the circuit does not have and says so in `stderr.log`.

For transistor parameters the schematic builds a name from the selected instance and an allowed parameter of its device family. The service checks both again. The lowercase path has up to 200 characters, zero or more `x` instances and one `m`, `j`, `z` or `q` device, separated by dots. Names contain ASCII letters, digits, `_`, `$`, `#`, `+` or `-`. The option and the record use `@x1.m1[vth]`, the raw file uses `v(@x1.m1[vth])`. Conductances and capacitances keep the same name, for example `@x1.m1[gm]`. Currents still use terminal names. A missing column in `waves.point` leaves the parameter without a value.

**S5, measures.** If the report still has the recorded hash and the schema `kirimaspice.result/1`, the summary gets the first 1,000 entries of its `measures`, or fewer if they take more than 512 KiB, with `measuresTotal` if there are more. Each has `name`, `analysis` and `value`, and where the program gives them `error`, `outer`, `step` and `temperature`. The numbers `at`, `with`, `trig`, `targ`, `from` and `to` stand together in `more`. If the report has changed or cannot be read, the summary has `reportRefused` with the reason, and the rest of the record still opens. Records made before this argument existed remain valid.

**S5, nodes that did not settle.** The reader accepts `nonconvergence` only for a finished run when the recorded and reported exit codes are both 1, the report matches its recorded hash and schema, and its input paths and hashes agree with the verified inputs. It watches the report for changes. The optional object names one to three distinct nets in `nodes`, an `analysis` of `op` or `tran` and a `phase` of `bias` or, only for a transient, `step`. Only a failed step carries the last accepted `time` and the attempted `dt` in seconds. A bad diagnostic leaves the measures and logs available.

**SPICE-06 and SPICE-07**　[The runner](../service/kirimasim_reader/spice_control.py) speaks [`kirimaspice.control/1`](https://github.com/kurochan001/kirimaspice/blob/main/docs/RUN_CONTROL.md) with the program over its standard input and output. No port is opened.

**SPICE-10 and T50.** The [v0.0.5 protocol](https://github.com/kurochan001/kirimaspice/blob/v0.0.5/docs/RUN_CONTROL.md) supports ordinary pauses, settings changes and resuming. The [later `retryStep/1` extension](https://github.com/kurochan001/kirimaspice/blob/60f1a7ae68b1ca6879e889c8c4edcfb6e6bd3490/docs/RUN_CONTROL.md) requires two checks before the first `run`.

1. If the runner advertises `spice.retryStep/1` in `hello.features`, the extension requests `retryStep: true` in `runs.start` for SPICE.
2. The runner asks kirimaspice for `hello` without parameters. It enables `retryStep/1` only if offered and verifies the reply. An older program keeps the original behavior. Neither the version string nor `--help` establishes retry support.

On `paused` with reason `nonconvergence`, the last accepted time and point count stay fixed. A `set` for the current `failureId` must confirm a change and set `canRetry` before `retry` can use that same identifier. Success advances one accepted step. Another failure gets a new identifier. The service checks `status` after a delayed reply and never resends a retry. [Live marks](spice.md#running) require matching inputs. A saved report cannot resume a run.

- **State.** The snapshot and the record carry `control`: the `state` (`running`, `pausing`, `paused` or `ended`), the `reason` of the pause or the end, and, as far as known, `analysis`, `plot`, `points`, `plots`, `start`, `stop`, `time`, `step` and `pace`. Times are in seconds.
- **Requests** are checked before they are passed on. The service waits up to one second for the answer. A later one is still read, and the state tells what the request led to.
- **Messages** of the program are checked field by field. One of the wrong form changes nothing and is kept in `stdout.log`, like all printed text.
- **Time limit.** The time spent in pauses is added to `timeoutSeconds`.
- **Without the service** the standard input of the program ends. It then completes its file and exits.

**SPICE-08 and SPICE-09**　The same runner changes [settings during a run](https://github.com/kurochan001/kirimaspice/blob/main/docs/RUN_CONTROL.md#settings-during-a-run) and starts a run with other values than those of the netlist.

- **The present values.** `runs.settings` takes the `runId` and optionally `elements`, up to 100 names. It returns `types` with the `type` of each setting and, where it has them, its `values` and `unit`, the present `settings`, and the present values of the `elements`. It waits up to five seconds. `UNAVAILABLE` means that the program has no such settings.
- **A change.** `set` takes `settings`, an object of names and numbers, words or switches, and `elements`, an object of names and numbers. The service checks their form and that there are at most 100. Which names and values fit is for the program to say. Its reason for a refusal is the message of `REFUSED`, and nothing has changed then.
- **The record.** Each answer with a change becomes an entry of `changes` in `control`, with `plot`, `time`, `points`, `restart` and `values`. A value has `setting` or `element`, `old` and `new`. The entry is also a line of `changes.jsonl` at once. One run takes up to 1,000 values. If a refusal comes after the wait of one second, `control` gets its text as `refused`.
- **Other values than in the netlist.** A preview of the kind `spice` takes `set`, with the same two objects, and adds `--set=<name>=<value>` to the arguments for each. `request.json` keeps `set`, and the reader builds the arguments anew from it. Without `--set NAME=VALUE` in the output of `--help`, nothing is started and `controlRefused=true` is set.

**SPICE-04**　[The waveform service](../service/kirimasim_reader/waves.py) reads two formats: SPICE3 raw files, ASCII or binary, real or complex, with several plots, and the tables of kirimaspice for AC and distortion. It keeps the files open, reads only the signals that are shown and sends doubles in base64, never decimal text.

- **Columns.** If a signal has more points in the range than fit, each column of pixels gets its first, smallest, largest and last value with their places. No peak is lost.
- **Curves.** Where the axis jumps back, a new curve of a nested sweep begins. Up to 200 curves are sent for one signal.
- **Limits.** 100 files of up to 4 GiB, tables of up to 512 MiB, 1,000 plots, 20 million points in a plot.
- **Incomplete files.** Only complete points count. `promised` gives the number in the header if it is larger.
- **Growing files.** With `growing`, the service reads a binary raw file up to the number of points that kirimaspice reported, and not further. It has no hash then. When the run has ended, the panel opens the file again and compares it with the record.
- **Changed files.** A file whose identity, size or time has changed gives `STALE_REFERENCE`, and the panel offers **Reload**.

**SPICE-03, waveforms.**　[The extension](../src/netlist.ts) translates between the names of `inspect` and those of the results: a net `x1.n1` is `v(x1.n1)`, an element `x1.M3` is `i(x1.m3)`, and its drain `i(x1.m3:d)`. Upper and lower case do not differ. A link needs `sourcesVerified=true`, waveform files with the hashes of the record, and a drawing whose files have the paths and hashes of `inputFiles`.

**SPICE-13, values on the schematic.**　[The extension](../src/spiceValues.ts) asks for the point at cursor A over the connection of the waveform panel. Without a panel it opens the files of the run itself, with the same check of their hashes, and closes them when the schematic no longer shows values. [The page](../media/spice/values.js) finds the room for them. The sign of a current is that of the result: positive if it flows into the first terminal.

**SPICE-12, places.**　The places of the symbols are kept in `<netlist>.layout.json`, in UTF-8 and up to 4 MiB. The extension reads and writes this file itself, and the service does not know it.

```json
{
  "schema": "kirimasim.spice-layout/1",
  "circuits": {
    "": {
      "elements": {
        "M1": {"x": 12, "y": 20},
        "M2": {"x": 24, "y": 20, "mirror": true},
        "Rz": {"x": 38, "y": 14, "turn": 90}
      },
      "ports": {}
    },
    "buf": {
      "elements": {"R1": {"x": 0, "y": 0}},
      "ports": {"a": {"x": -10, "y": -4}}
    }
  }
}
```

| Field | Meaning |
|---|---|
| `circuits` | One entry for each circuit with places, by the name of the subcircuit. The top level has the empty name |
| `elements`, `ports` | One entry for each symbol, by its name in the netlist. Upper and lower case are the same |
| `x`, `y` | The middle of the symbol, in whole steps of the grid from −100,000 to 100,000. `y` grows downwards |
| `mirror` | `true` if left and right are swapped. Left out if not |
| `turn` | 90, 180 or 270 degrees clockwise, after the mirroring. Left out if 0 |

- **Reading.** A file of another form is refused as a whole: another schema, an unknown field, a value out of range or a name that is there twice. So is a link or anything else that is not a regular file. A name that the netlist does not have is ignored, and an element without a place gets one near its connections.
- **Writing.** The extension reads the file again before each change and writes only if the text is still the one that it knows. The next change of a circuit drops names that its netlist no longer has. Without any place left, the file is deleted.
- **Messages.** The page sends the places of the whole sheet with a step number. The extension takes only whole numbers in range and exactly one entry for each symbol of the sheet that it has sent.

**SPICE-12, edits.**　The page only names what the user wants: `add`, `connect`, `disconnect`, `value` or `delete`, with an element, a terminal and a target of the sheet that it was sent. [The extension](../src/edit.ts) turns this into edits of the text at the places that `inspect` reported. It checks that the text there is the word concerned, and refuses the edit otherwise.

1. The document must hold the text that is drawn.
2. `spice.inspect` reads the changed text. If kirimaspice reports an error, nothing is changed.
3. The circuit in the answer is compared with the expected one: the elements by their names with kind, nets, model, value and body, the subcircuits with their ports, and the model cards. The order does not count. If anything differs, nothing is changed.
4. One edit of the document makes the change. The new circuit is the one of step 2, so the drawing needs no save.

Undo takes the same way with the opposite edits. This needs the fields `end` of the elements, subcircuits and model cards and the list `models` of each circuit, which kirimaspice writes from v0.0.5 on. Without `models` the page offers no edits.

## 6. VS Code references

The implementation refers to [Tree View](https://code.visualstudio.com/api/extension-guides/tree-view), [Webview](https://code.visualstudio.com/api/extension-guides/webview), [Workspace Trust](https://code.visualstudio.com/api/extension-guides/workspace-trust), [remote development](https://code.visualstudio.com/api/advanced-topics/remote-extensions) and [virtual workspaces](https://code.visualstudio.com/api/extension-guides/virtual-workspaces).
