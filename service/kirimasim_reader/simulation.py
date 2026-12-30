"""Simulation results ``kirimasim.result/1`` (IO-02) and their coverage ``kirimasim.coverage/1`` (IO-05).

The reader never decides that a test passed or failed. It reports what the file says,
with notes that stop a run from being read as a normal pass: no simulation, a cut-off,
reported errors, an unknown count of assertion failures, timing violations.
"""

from __future__ import annotations

import os
import re
from collections import Counter
from typing import Any

from . import check, error_places, measurements, records, strictjson
from .errors import INVALID_INPUT, REFUSED, ReaderError
from .model import Item, Opened, Source, SourceTable
from .paths import FileBytes, ReadFiles, Root, is_relative_path

SCHEMA = "kirimasim.result/1"
COVERAGE_SCHEMA = "kirimasim.coverage/1"
STAGES = ("command_line", "vpi_load", "sir_load", "elaboration", "lowering", "dpi_load", "native_build", "simulation")
NORMAL_ENDS = ("finish", "quiescent", "stop")
CUT_OFFS = ("time_limit", "wall_time_limit", "zero_time_limit", "resource_limit", "interrupted")
ERROR_ENDS = ("fatal", "error", "internal")
REPORT_KEYS = ("info", "warning", "error", "fatal")


def _note(code: str, message: str, **extra: Any) -> dict[str, Any]:
    return {"code": code, "message": message, **extra}


def _time(value: Any, field: str) -> dict[str, str]:
    t = check.obj(value, field)
    steps = check.text(t, "steps", field)
    if not steps.isascii() or not steps.isdigit():
        raise ReaderError(INVALID_INPUT, f"{field}.steps must be a decimal string", field=f"{field}.steps")
    return {"steps": steps, "precision": check.text(t, "precision", field), "text": check.text(t, "text", field)}


def result_base(args: list[str], result_real: str, root: Root) -> str | None:
    """The working directory of the run, recovered from ``--result`` and the file's location.

    It is accepted only when it is unique: one relative ``--result`` whose path is the end
    of the actual location. A match of the last component alone is not enough.
    """
    values = []
    for index, arg in enumerate(args):
        if arg.startswith("--result="):
            values.append(arg[len("--result="):])
        elif arg == "--result" and index + 1 < len(args):
            values.append(args[index + 1])
        elif arg == "--run-args":
            break
    if len(values) != 1:
        return None
    given = values[0]
    if not given or os.path.isabs(given):
        return None
    parts = [p for p in os.path.normpath(given).split(os.sep) if p not in ("", ".")]
    if len(parts) < 2 or ".." in parts:
        return None
    actual = result_real.split(os.sep)
    if actual[-len(parts):] != parts:
        return None
    base = os.sep.join(actual[: -len(parts)]) or os.sep
    if not (base == root.real or base.startswith(root.real.rstrip(os.sep) + os.sep)):
        return None
    return base


def _run_coverage(result: str, args: list[str]) -> str | None:
    """Recognize the V1 output pair even on a direct reopen without a process record."""
    directory, _, filename = result.rpartition("/")
    if filename != "result.json" or not records.RESULT_LOCATION.fullmatch(result) or len(args) < 4:
        return None
    prefix, _ = records.simulator_args("simulation", args[1].removeprefix("--top="), [], directory, False)
    return directory + "/coverage.json" if args[:len(prefix)] == prefix else None


def waveform_path(root: Root, summary: dict[str, Any], ref: str, cwd: str | None) -> str:
    """A recorded V1 pair must stay in its own output directory, including on direct reopen."""
    if summary["base"]:
        if cwd is not None:
            raise ReaderError(REFUSED, "the working directory is already known")
        base = summary["base"]["path"]
    else:
        directory = root.resolve(cwd, field="cwd")
        if not root.is_dir(directory) or root.rel(directory) != cwd:
            raise ReaderError(REFUSED, "expected a working directory without symbolic links")
        base = cwd
    if not is_relative_path(ref) or ".." in ref.split("/"):
        raise ReaderError(REFUSED, "expected a relative waveform path")
    rel = os.path.normpath(os.path.join(base, ref))
    if _run_coverage(summary["result"]["path"], summary["args"]):
        expected = records.planned_waveform(os.path.dirname(summary["result"]["path"]), summary["args"])
        if base != "." or ref != expected:
            raise ReaderError(REFUSED, "unexpected waveform for this run")
    if root.rel(root.resolve(rel)) != rel:
        raise ReaderError(REFUSED, "expected a waveform without symbolic links")
    return rel


def waveform_digests(files: dict[str, Any]) -> list[str | None] | None:
    """The simulator's own SHA-256 of each waveform, or None for a result without the option.

    A null entry leaves that waveform unidentified, for example after $dumplimit.
    """
    hashes = check.array(files, "waveforms_sha256", "files", optional=True)
    if hashes is None:
        return None
    if len(hashes) != len(files["waveforms"]):
        raise check.inconsistent("files.waveforms_sha256", "expected one entry per waveform")
    for index, value in enumerate(hashes):
        if value is not None and not (isinstance(value, str) and re.fullmatch("[0-9a-f]{64}", value)):
            raise check.inconsistent(f"files.waveforms_sha256[{index}]", "expected 64 lowercase hexadecimal digits or null")
    return hashes


def _attach_waveform(root: Root, summary: dict[str, Any], sources: list[Source], warnings: list[dict[str, Any]]) -> None:
    """Bind the completion digest without loading a waveform during result browsing."""
    if not summary["files"]["waveforms"]:
        return
    try:
        metadata = records.simulation_metadata(root, summary["result"], summary["args"])
    except ReaderError:
        # Never downgrade a broken pair to a standalone, unverified launch.
        summary["waveformSha256"] = None
        return
    if not metadata:
        return
    _, _, completion, evidence = metadata
    sources.extend(evidence)
    if "waveformSha256" in completion:
        digest = completion["waveformSha256"]
        written = summary.get("waveformDigests")
        written = written[0] if written and len(written) == 1 else None
        if digest is None and written:
            return  # The simulator identified its own file. The later reading adds nothing.
        summary["waveformSha256"] = digest if isinstance(digest, str) and re.fullmatch("[0-9a-f]{64}", digest) else None
        if written and summary["waveformSha256"] not in (None, written):
            warnings.append(_note("WAVEFORM_REPLACED", "the waveform read at completion is not the one the simulator wrote"))


def coverage_hashes(files: dict[str, Any]) -> list[Any] | None:
    """A missing array is a legacy result. A malformed one cannot establish file order."""
    hashes = check.array(files, "coverage_sha256", "files", optional=True)
    if hashes is not None and len(hashes) != len(files["coverage"]):
        raise check.inconsistent("files.coverage_sha256", "expected one SHA-256 per coverage file")
    return hashes


def coverage_digest(hashes: list[Any] | None, index: int) -> str | None:
    if hashes is None:
        return None
    value = hashes[index]
    if not isinstance(value, str) or not re.fullmatch("[0-9a-f]{64}", value):
        raise check.inconsistent(f"files.coverage_sha256[{index}]", "expected 64 lowercase hexadecimal digits")
    return value


def source_names(cov: dict[str, Any]) -> list[str] | None:
    """Check the spelling of the optional source table. The names are never opened here.

    They follow the design, not the recorded arguments. One can repeat, belong to an
    included file, or be empty for a file outside the coverage root.
    """
    names = check.strings(cov, "sources", optional=True)
    for i, name in enumerate(names or []):
        if name and ("\0" in name or any(part in ("", ".", "..") for part in name.split("/"))):
            raise ReaderError(INVALID_INPUT, f"sources[{i}] is not relative to the coverage root", field=f"sources[{i}]")
    return names


def read_coverage(doc: Any, file: FileBytes, result: FileBytes | None = None, *, verified: bool = False,
                  ) -> tuple[dict[str, list[Item]], dict[str, Any], SourceTable | None]:
    """Build independent lists so only directives participate in UI-09 comparisons."""
    cov = check.obj(doc, "")
    names = source_names(cov)
    definitions = check.text(cov, "definitions")
    design = check.text(cov, "design")
    directives = check.array(cov, "directives")
    info: dict[str, Any] = {"path": file.rel, "sha256": file.sha256, "definitions": definitions, "design": design}
    provenance = {"coverage": {"path": file.rel, "sha256": file.sha256}, "design": design}
    if result:
        provenance["coverage"]["verified"] = verified
        provenance["result"] = {"path": result.rel, "sha256": result.sha256}

    views: dict[str, list[Item]] = {"coverage": [], "bins": []}
    if definitions == "functional-1":
        views["coverage"] = _directives(directives, provenance, names)
        views["bins"] = measurements.bins(cov, provenance, info)
    else:
        info["note"] = f"unsupported functional definitions {definitions!r}"
    views["code"], toggles = measurements.code(cov, provenance, info)
    if toggles:
        views["toggle"] = toggles
    if names is None:
        return views, info, None
    repeated = frozenset(name for name, count in Counter(names).items() if count > 1)
    return views, info, SourceTable(tuple(names), repeated, verified)


def _directives(directives: list[Any], provenance: dict[str, Any], names: list[str] | None) -> list[Item]:
    path = provenance["coverage"]["path"]
    items: list[Item] = []
    seen: set[tuple[str, str, tuple[int | str, ...]]] = set()
    for index, raw in enumerate(directives):
        prefix = f"directives[{index}]"
        row = check.obj(raw, prefix)
        kind = check.text(row, "kind", prefix)
        name = check.text(row, "name", prefix)
        source = measurements.position(row, prefix, names)
        key = (kind, name, tuple(source))
        if key in seen:
            raise check.inconsistent(prefix, f"{kind} {name} at {source} appears twice")
        seen.add(key)
        fields: dict[str, Any] = {"kind": kind, "name": name, "source": source,
                                  "attempts": check.counter(row, "attempts", prefix)}
        issues = []
        if kind == "cover-property":
            fields["successes"] = check.counter(row, "successes", prefix)
            fields["vacuous"] = check.counter(row, "vacuous", prefix)
            attempts, successes, vacuous = (int(fields[k]) for k in ("attempts", "successes", "vacuous"))
            if successes + vacuous > attempts:
                raise check.inconsistent(prefix, f"{name}: successes {successes} and vacuous {vacuous} exceed attempts {attempts}")
            if successes == 0 and vacuous > 0:
                issues.append(_note("VACUOUS_SUCCESSES_ONLY", f"{name} succeeded only vacuously ({vacuous} times)"))
        elif kind == "cover-sequence":
            fields["matches"] = check.counter(row, "matches", prefix)
            if fields["attempts"] == "0" and fields["matches"] != "0":
                raise check.inconsistent(prefix, f"{name}: matches without attempts")
        else:
            issues.append(_note("UNKNOWN_KIND", f"kind {kind!r} is not known; counts are not read"))
        if issues:
            fields["issues"] = issues
        detail = {"origin": f"{path}#{prefix}", **fields, "provenance": provenance}
        fields["file"] = path
        items.append(Item(row=fields, detail=detail))
        # The parsed document belongs to this reader. Release each raw row as we go.
        directives[index] = None
    return items


def _summarize(views: dict[str, list[Item]], summary: dict[str, Any]) -> None:
    if views["code"] or views.get("toggle"):
        views["instances"] = measurements.instances(views)
    summary["viewCounts"] = {key: len(items) for key, items in views.items()}
    if any(note["code"] in ("CUT_OFF", "ERROR_END") for note in summary.get("notes", ())):
        summary["coveragePartial"] = True


def read(doc: Any, source: FileBytes, root: Root, cwd: str | None, max_depth: int) -> Opened:
    res = check.obj(doc, "")
    tool = check.obj(check.member(res, "tool"), "tool")
    tool_out = {k: tool[k] for k in ("name", "version", "commit", "slang") if isinstance(tool.get(k), str)}
    args = check.strings(res, "args")
    seed = check.counter(res, "seed")
    stage = check.text(res, "stage")
    exit_code = check.integer(res, "exit_code")
    files = check.obj(check.member(res, "files"), "files")
    waveforms = check.strings(files, "waveforms", "files")
    coverage_refs = check.strings(files, "coverage", "files")
    check.obj(check.member(res, "timing"), "timing")

    notes: list[dict[str, Any]] = []
    summary: dict[str, Any] = {"tool": tool_out, "stage": stage, "exitCode": exit_code, "observedExitCode": None,
                               "seed": seed, "args": args}
    end = reports = None
    if stage not in STAGES:
        notes.append(_note("UNKNOWN_STAGE", f"stage {stage!r} is not known; shown as written"))
    if stage == "simulation":
        e = check.obj(check.member(res, "end"), "end")
        end = {"reason": check.text(e, "reason", "end"), "time": _time(check.member(e, "time", "end"), "end.time")}
        r = check.obj(check.member(res, "reports"), "reports")
        reports = {k: check.counter(r, k, "reports") for k in REPORT_KEYS}
        reports["assertion_failures"] = check.counter(r, "assertion_failures", "reports", nullable=True)
        violations = check.counter(r, "timing_violations", "reports", optional=True)
        reports["timing_violations"] = violations
        reason = end["reason"]
        if reason in CUT_OFFS:
            notes.append(_note("CUT_OFF", f"the run was cut off ({reason}), whatever the exit code"))
        elif reason in ERROR_ENDS:
            notes.append(_note("ERROR_END", f"the run ended with {reason}"))
        elif reason not in NORMAL_ENDS:
            notes.append(_note("UNKNOWN_END_REASON", f"end reason {reason!r} is not known; shown as written"))
        if reports["error"] != "0" or reports["fatal"] != "0":
            notes.append(_note("ERRORS_REPORTED", f"$error {reports['error']}, $fatal {reports['fatal']}"))
        if reports["assertion_failures"] is None:
            notes.append(_note("ASSERTION_FAILURES_UNKNOWN",
                               "the number of assertion failures is unknown (an $error of unknown origin)"))
        elif reports["assertion_failures"] != "0":
            notes.append(_note("ASSERTION_FAILURES", f"{reports['assertion_failures']} assertion failures"))
        if violations not in (None, "0"):
            notes.append(_note("TIMING_VIOLATIONS", f"{violations} timing violations (a warning)"))
    else:
        notes.append(_note("NOT_SIMULATED", f"no simulation ran; the last stage was {stage}"))
    if exit_code != 0:
        notes.append(_note("NONZERO_EXIT", f"the file records exit code {exit_code}"))
    if isinstance(res.get("diagnostics"), dict):
        d = res["diagnostics"]
        summary["diagnostics"] = {k: check.counter(d, k, "diagnostics", optional=True) for k in ("errors", "warnings")}
    if isinstance(res.get("first_error"), dict):
        fe = res["first_error"]
        first = {k: fe[k] for k in ("kind", "message", "file", "scope") if isinstance(fe.get(k), str)}
        for key in ("line", "column"):
            if key in fe:
                first[key] = check.coordinate(fe[key], f"first_error.{key}")
        summary["firstError"] = first
    summary["end"] = end
    summary["reports"] = reports
    summary["notes"] = notes
    summary["files"] = {"waveforms": waveforms, "coverage": coverage_refs}
    summary["result"] = {"path": source.rel, "sha256": source.sha256}

    warnings: list[dict[str, Any]] = []
    sources = [Source.from_file(source)]
    aliases: dict[str, str] = {}
    base = None
    base_from = None
    if cwd is not None:
        base = root.resolve(cwd, field="cwd", aliases=aliases)
        if not root.is_dir(base):
            raise ReaderError(INVALID_INPUT, "cwd is not a directory inside the root", field="cwd")
        base_from = "cwd"
    else:
        base = result_base(args, source.real, root)
        base_from = "--result" if base else None
    summary["base"] = {"path": root.rel(base), "from": base_from} if base else None
    try:
        if (digests := waveform_digests(files)) is not None:
            summary["waveformDigests"] = digests
    except ReaderError as exc:
        summary["waveformDigests"] = None
        warnings.append(_note("WAVEFORM_HASH_INVALID", exc.message, field=exc.field))
    _attach_waveform(root, summary, sources, warnings)

    overview, places = error_places.read(res, source.sha256)
    if overview["state"] != "missing" or (stage == "simulation" and (
            "firstError" in summary or reports["error"] != "0" or reports["fatal"] != "0")):
        summary["errorPlaces"] = overview
    if overview["state"] == "invalid":
        warnings.append(_note("ERROR_PLACES_INVALID", "invalid error place list", field=overview["field"]))

    views: dict[str, list[Item]] = {"coverage": [], "bins": [], "code": []}
    tables: dict[str, SourceTable] = {}
    coverage_out = []
    run_output = _run_coverage(source.rel, args)
    seen_coverage: ReadFiles = {}
    try:
        hashes = coverage_hashes(files)
    except ReaderError as exc:
        warnings.append(_note("COVERAGE_HASH_INVALID", exc.message, field=exc.field))
        coverage_out = [{"reference": ref, "state": "invalid", "reason": exc.message} for ref in coverage_refs]
        coverage_refs = []
        hashes = None
    for index, ref in enumerate(coverage_refs):
        entry: dict[str, Any] = {"reference": ref}
        coverage_out.append(entry)
        field = f"files.coverage[{index}]"
        try:
            expected = coverage_digest(hashes, index)
        except ReaderError as exc:
            entry.update(state="invalid", reason=exc.message)
            warnings.append(_note("COVERAGE_HASH_INVALID", exc.message, field=exc.field))
            continue
        if expected is not None:
            entry["expectedSha256"] = expected
        if base is None:
            entry["state"] = "unresolved"
            entry["reason"] = "the working directory of the run is not known; choose it to read the coverage"
            warnings.append(_note("BASE_UNKNOWN", entry["reason"], field=field))
        else:
            try:
                links: dict[str, str] = {}
                redirected = run_output is not None and (ref != run_output or base != root.real)
                real = None if redirected else root.resolve(ref, base=base, field=field, aliases=links)
                if real is None or (run_output and links):
                    reason = f"expected {run_output} without symbolic links"
                    entry.update(state="unexpected", expectedPath=run_output, reason=reason)
                    warnings.append(_note("COVERAGE_PATH_MISMATCH", reason, field=field, expectedPath=run_output))
                    continue
                file = root.read(real, field=field, seen=seen_coverage)
                if expected is not None and file.sha256 != expected:
                    reason = f"{file.rel} differs from the coverage output recorded by the simulator"
                    entry.update(state="mismatch", path=file.rel, sha256=file.sha256, reason=reason)
                    warnings.append(_note("COVERAGE_HASH_MISMATCH", reason, field=field, path=file.rel))
                    continue
                cov_doc = strictjson.loads(file.data, max_depth=max_depth)
                if not isinstance(cov_doc, dict) or cov_doc.get("schema") != COVERAGE_SCHEMA:
                    raise ReaderError(INVALID_INPUT, f"{file.rel} is not {COVERAGE_SCHEMA}", path=file.rel)
                cov_views, info, table = read_coverage(cov_doc, file, source, verified=expected is not None)
            except ReaderError as exc:
                entry["state"] = "refused" if exc.code == REFUSED else "unreadable"
                entry["reason"] = exc.message
                entry["code"] = exc.code
                warning = _note("COVERAGE_UNREADABLE", exc.message, field=field, cause=exc.code)
                if "duplicateOf" in exc.extra:
                    entry["duplicateOf"] = warning["duplicateOf"] = exc.extra["duplicateOf"]
                warnings.append(warning)
            else:
                entry.update(state="loaded", verified=expected is not None, **info)
                sources.append(Source.from_file(file))
                aliases.update(links)
                if table:
                    tables[file.rel] = table
                for view, items in cov_views.items():
                    views.setdefault(view, []).extend(items)
    summary["coverage"] = coverage_out
    _summarize(views, summary)
    return Opened(kind="simulation", summary=summary, views=views, warnings=warnings,
                  sources=sources, aliases=aliases, source_tables=tables, error_places=places)


def attach_sources(root: Root, opened: Opened) -> None:
    """Bind reported positions to the inputs of an exact run record, without opening any RTL."""
    error = opened.summary.get("firstError") or {}
    located = bool(error.get("file") and error.get("line"))
    tables = opened.source_tables.values()
    files = {p["file"] for p in opened.error_places if p.get("file") and p.get("line")}
    if not located and not tables and not files:
        return
    inputs, metadata = records.verified_inputs(root, opened)
    located = located and error["file"] in inputs
    if not located and files.isdisjoint(inputs) and all(inputs.keys().isdisjoint(table.names) for table in tables):
        return
    opened.checked_inputs = inputs
    opened.sources.extend(s for s in metadata if s not in opened.sources)
    # Further places use the same on-demand source checks as coverage.
    # The first error alone also has a diagnostic tied to this view.
    if not located:
        return
    # MAP-02: only the exact selected input named at the diagnostic site qualifies.
    path = error["file"]
    target = {"path": path, "line": str(error["line"]), "sha256": inputs[path]}
    if error.get("column"):
        target["column"] = str(error["column"])
    opened.summary["firstErrorSource"] = target
    opened.summary["watchedPaths"] = sorted({path} | {s.rel for s in opened.sources})


def read_coverage_only(doc: Any, source: FileBytes) -> Opened:
    views, info, table = read_coverage(doc, source)
    summary = {"coverage": [{"reference": source.rel, "state": "loaded", **info}], "observedExitCode": None}
    _summarize(views, summary)
    return Opened(kind="coverage", summary=summary, views=views, sources=[Source.from_file(source)],
                  source_tables={source.rel: table} if table else {})

