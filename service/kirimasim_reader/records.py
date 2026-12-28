"""Read a V1 execution record. This module never imports or contacts the runner."""

from __future__ import annotations

import base64
import hashlib
import math
import os
import re
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from . import check, formal, spice_control, strictjson, unr
from .errors import INCOMPLETE, INVALID_INPUT, REFUSED, STALE_REFERENCE, UNRESOLVED_SOURCE, ReaderError
from .model import Item, Opened, Source
from .paths import FileBytes, LinkCheck, Root, is_child_path, is_pattern

Record = dict[str, Any]
LOG_LIMIT = 8 * 1024 * 1024
RECORD_LIMIT = 2 * 1024 * 1024
BLOCK = 512 * 1024  # Leave room for base64 and metadata in a 1 MiB frame.
LOCATION = re.compile(r"(runs/[0-9a-f]{32})(?:/(?:request|completion)\.json)?")
LINE_DIRECTIVE = re.compile(rb"`line(?![0-9A-Za-z_$])")
INCLUDE = re.compile(rb'`include[ \t]*"([^"\r\n]+)"')
RESULT_LOCATION = re.compile(r"(runs/[0-9a-f]{32})/(?:design|result|scan/manifest|(?:native|informal)/report|regression/regression|regression/summary)\.json")
TERMINAL = ("finished", "cancelled", "failedToStart", "endUnconfirmed")
EXTENDED_COVERAGE = "--code-coverage=line,branch,expression,fsm"
TOGGLE_COVERAGE = "--code-coverage=line,branch,toggle,expression,fsm"
SCHEMATIC = "--schematic"
ANTECEDENTS = "--antecedents"
WAVE_DIGEST = "--wave-digest=sha256"
TEST_NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}")  # As kirimasim-regress reads the name of a test.
SPICE_CONTROL = "--control=stdio"
SPICE_REPORT = "kirimaspice.json"  # What the program says of its run: the measures, for example
SPICE_REPORT_SCHEMA = "kirimaspice.result/1"
MOST_MEASURES = 1000  # A sweep repeats them.
MEASURE_BYTES = 1 << 19  # Half of the answer that opens a record
SPICE_WAVES = re.compile(r"waves(?:\.raw|_(?:ac|disto)[^/\\\x00-\x1f\x7f]{0,200}\.csv)")
RERUN_INPUTS = ("regression", "results", "plan")
RERUN_FILES = ("regression.json", "results.jsonl", "plan.json")
REGRESS_KINDS = ("rerun", "regression", "uvmRegression")  # Runs of kirimasim-regress, the last one through dv.py
PLAN_FORMS = (".toml", ".json", ".xlsx", ".csv")
PLAN_COMPANIONS = ("builds.csv", "defaults.csv", "about.csv", "coverage.csv", "exclusions.csv")
REGRESSION_OPTIONS = {"randomSeeds": "--random-seeds", "coverage": "--coverage", "waveRerun": "--wave-rerun"}
UVM_SCRIPT = "scripts/dv.py"
UVM_OPTIONS = {"waveRerun": "--wave-rerun", "evidence": "--evidence", "formal": "--formal"}
# dv.py regress of kirimasim-uvm-template passes its options to the jobs in these variables only.
RERUN_ENVIRONMENT = {"DV_UVM": re.compile("[a-z][a-z0-9-]{0,31}"), "DV_SYNC_RANDOM": re.compile("[01]"),
                     "DV_SYNC_MASTER_SEED": re.compile("[0-9]{1,20}")}


@dataclass(slots=True)
class LogItem(Item):
    blocks: tuple[bytes, ...] = ()
    check_links: LinkCheck | None = None


@dataclass
class ExecutionRecord(Opened):
    # Keep the ordered input hashes in the reader, separate from display fields.
    scan_request: Record | None = None
    regress_request: Record | None = None

    @property
    def hashes(self) -> dict[str, str]:
        return {os.path.basename(s.rel): s.sha256 for s in self.sources if s.execution_record}


def _record(file: FileBytes) -> Record:
    try:
        return check.obj(strictjson.loads(file.data), "")
    except ReaderError as exc:
        raise exc.at(file.rel)


def _require(valid: bool, field: str) -> None:
    if not valid:
        raise check.inconsistent(field, f"inconsistent execution record ({field})")


def _hash(value: Any, field: str) -> str:
    _require(isinstance(value, str) and bool(re.fullmatch("[0-9a-f]{64}", value)), field)
    return value


def _timestamp(doc: Record, field: str) -> str:
    text = check.text(doc, field)
    try:
        _require(len(text) <= 40 and datetime.fromisoformat(text).tzinfo is not None, field)
    except ValueError:
        raise check.inconsistent(field, f"invalid timestamp in {field}") from None
    return text


def _request(doc: Record, directory: str) -> Record:
    """Only validated display fields and fixed output names leave the reader."""
    job = os.path.basename(directory)
    _require(doc.get("runId") == job and doc.get("output") == directory, "runId")
    kind = check.text(doc, "kind")
    if kind == "rerun":
        return {"executionId": job, "directory": directory, "operation": kind, **_rerun_fields(doc, directory),
                "started": _timestamp(doc, "started"),
                "executableSha256": _hash(doc.get("executableSha256"), "executableSha256")}
    if kind == "regression":
        return {"executionId": job, "directory": directory, "operation": kind, **_regression_fields(doc, directory),
                "started": _timestamp(doc, "started"),
                "executableSha256": _hash(doc.get("executableSha256"), "executableSha256")}
    if kind == "uvmRegression":
        return {"executionId": job, "directory": directory, "operation": kind, **_uvm_fields(doc, directory),
                "started": _timestamp(doc, "started"),
                "executableSha256": _hash(doc.get("executableSha256"), "executableSha256")}
    if kind == "spice":
        netlist = check.text(doc, "netlist")
        _require(is_child_path(netlist), "netlist")
        sources = check.obj(doc.get("sources"), "sources")
        _require(list(sources) == [netlist], "sources")
        _hash(sources[netlist], "sources")
        _require(doc.get("result") == directory + "/waves.raw", "result")
        try:
            given = spice_control.wishes(doc)
        except ReaderError as exc:
            raise check.inconsistent(exc.field or "set", exc.message) from None
        return {"executionId": job, "directory": directory, "operation": kind, "netlist": netlist, **given,
                "started": _timestamp(doc, "started"), "sourcePaths": [netlist],
                "executableSha256": _hash(doc.get("executableSha256"), "executableSha256")}
    top = check.text(doc, "top")
    _require(bool(re.fullmatch(r"[A-Za-z_][A-Za-z_0-9$]*", top)), "top")
    sources = check.obj(doc.get("sources"), "sources")
    _require(bool(sources), "sources")
    for path, digest in sources.items():
        _require(is_child_path(path), "sources")
        _hash(digest, "sources")
    result = {"simulation": "result.json", "inspect": "design.json", "scan": "scan/manifest.json"}.get(kind)
    summary: Record = {"executionId": job, "directory": directory, "operation": kind, "top": top,
                       "started": _timestamp(doc, "started"), "sourcePaths": list(sources),
                       "executableSha256": _hash(doc.get("executableSha256"), "executableSha256")}
    if kind == "formal":
        backend = check.text(doc, "backend")
        depth = check.integer(doc, "depth")
        _require(backend in formal.BACKENDS and formal.MIN_DEPTH <= depth <= formal.MAX_DEPTH, "backend/depth")
        result = backend + "/report.json"
        summary.update(backend=backend, depth=depth)
    _require(result is not None and doc.get("result") == directory + "/" + result, "result")
    return summary


def _rerun_fields(doc: Record, directory: str) -> Record:
    """The identity of the repeated attempts, without opening the regression that they came from."""
    test, source, place = check.text(doc, "test"), check.text(doc, "regression"), check.text(doc, "root")
    _require(bool(TEST_NAME.fullmatch(test)), "test")
    _require(all(path == "." or is_child_path(path) for path in (source, place)), "regression/root")
    seeds = check.array(doc, "seeds")
    _require(bool(seeds) and all(seed is None or (isinstance(seed, str) and seed.isdecimal() and len(seed) <= 20)
                                 for seed in seeds), "seeds")
    inputs = check.obj(doc.get("inputs"), "inputs")
    _require(inputs.keys() == set(RERUN_INPUTS), "inputs")
    for name, file in zip(RERUN_INPUTS, RERUN_FILES, strict=True):
        item = check.obj(inputs[name], name)
        _require(item.get("path") == os.path.normpath(os.path.join(source, file)), name)
        _hash(item.get("sha256"), name)
    _require(doc.get("result") == directory + "/regression/regression.json", "result")
    fields = {"test": test, "seeds": seeds, "rerunOf": source, "rerunRoot": place}
    if "environment" in doc:
        fields["environment"] = environment = check.obj(doc["environment"], "environment")
        _require(all(name in RERUN_ENVIRONMENT and isinstance(value, str) and RERUN_ENVIRONMENT[name].fullmatch(value)
                     for name, value in environment.items()), "environment")
    return fields


def companions(plan: str) -> list[str]:
    """What kirimasim-regress reads beside a plan in CSV, where a workbook has further sheets."""
    if not plan.lower().endswith(".csv"):
        return []
    return [os.path.join(os.path.dirname(plan), name) for name in PLAN_COMPANIONS]


def _regression_fields(doc: Record, directory: str) -> Record:
    """The plan and the selection. The plan itself can have changed since, so it is not opened."""
    path = check.text(doc, "plan")
    _require(is_child_path(path) and path.lower().endswith(PLAN_FORMS), "plan")
    place = check.text(doc, "root")
    _require(place == "." or is_child_path(place), "root")
    sources = check.obj(doc.get("sources"), "sources")
    _require(bool(sources) and next(iter(sources)) == path and set(sources) <= {path, *companions(path)}, "sources")
    for digest in sources.values():
        _hash(digest, "sources")
    selection = {key: check.strings(doc, key) for key in ("tests", "tags")}
    for key, names in selection.items():
        _require(len(set(names)) == len(names) and all(TEST_NAME.fullmatch(name) for name in names), key)
    _require(doc.get("result") == directory + "/regression/regression.json", "result")
    return {"plan": path, "planRoot": place, **selection, "sourcePaths": list(sources),
            **{name: True for name in REGRESSION_OPTIONS if name in doc and check.boolean(doc, name)}}


def _uvm_fields(doc: Record, directory: str) -> Record:
    """The item table and the tags. Neither the table nor dv.py is opened again."""
    table = check.text(doc, "table")
    _require(is_child_path(table) and table.endswith("_items.toml"), "table")
    sources = check.obj(doc.get("sources"), "sources")
    _require(set(sources) == {table, table.removesuffix(".toml") + ".xlsx", UVM_SCRIPT}, "sources")
    for digest in sources.values():
        _hash(digest, "sources")
    tags = check.strings(doc, "tags")
    _require(bool(tags) and len(set(tags)) == len(tags) and all(TEST_NAME.fullmatch(tag) for tag in tags), "tags")
    _require(doc.get("result") == directory + "/regression/summary.json", "result")
    return {"table": table, "tags": tags, "sourcePaths": list(sources),
            **{name: True for name in UVM_OPTIONS if name in doc and check.boolean(doc, name)}}


def _before_launch(doc: Record) -> bool:
    # Older failed starts without a request hash can include unverified diagnostic logs.
    return bool(doc.get("cancelledBeforeLaunch") or doc.get("outputConflict") or doc.get("inputsChanged")
                or (doc.get("state") == "failedToStart" and "requestSha256" in doc))


def _completion(doc: Record, summary: Record, request: FileBytes, expected: str) -> None:
    _require(doc.get("runId") == summary["executionId"] and doc.get("started") == summary["started"], "runId/started")
    if "requestSha256" in doc:
        _require(doc["requestSha256"] == request.sha256, "requestSha256")
    _require(check.integer(doc, "seq") > 0, "seq")
    state = check.text(doc, "state")
    _require(state in TERMINAL, "state")
    code = check.integer(doc, "exitCode", optional=True, nullable=True)
    _require(code is None or -(2**31) <= code < 2**31, "exitCode")
    reason = doc.get("stopReason")
    _require(reason in (None, "requested", "timeout"), "stopReason")
    if "cancelledBeforeLaunch" in doc and check.boolean(doc, "cancelledBeforeLaunch"):
        _require(state == "cancelled" and code is None and reason == "requested", "cancelledBeforeLaunch")
        summary["cancelledBeforeLaunch"] = True
    elif state in ("finished", "cancelled"):
        _require(code is not None and (state == "cancelled") == (reason is not None), "exitCode/stopReason")
    elif state == "failedToStart":
        _require(code is None and reason is None, "exitCode/stopReason")
    if "outputConflict" in doc and check.boolean(doc, "outputConflict"):
        _require(state == "failedToStart", "outputConflict")
        summary["outputConflict"] = True
    if "inputsChanged" in doc and check.boolean(doc, "inputsChanged"):
        _require(state == "failedToStart" and not summary.get("outputConflict"), "inputsChanged")
        summary["inputsChanged"] = True
    metadata = {"result", "resultSha256", "waveformSha256", "version", "sourcesVerified", "inputMismatch", "exitMismatch",
                "jobsMayRemain", "waves", "inputFiles", "report",
                "control"}
    if _before_launch(doc):
        _require(not doc.get("truncated") and not doc.get("logSha256") and metadata.isdisjoint(doc), "state")
    truncated = check.strings(doc, "truncated", optional=True) or []
    changed = "designChanged" in doc and check.boolean(doc, "designChanged")
    if changed or "design.json" in truncated:
        # Direct design opens also use this check before trusting source locations.
        _require(summary["operation"] == "inspect" and metadata.isdisjoint(doc),
                 "designChanged" if changed else "truncated")
    if changed:
        _require(state == "finished" and "design.json" not in truncated, "designChanged")
        summary["designChanged"] = True
    summary["truncated"] = truncated
    summary.update(state=state, ended=_timestamp(doc, "ended"), recordedExitCode=code, stopReason=reason)
    if "version" in doc:
        summary["version"] = check.text(doc, "version", empty=True)[:128]
    for key in ("inputMismatch", "exitMismatch"):
        if key in doc:
            summary[key] = check.boolean(doc, key)
    if summary["operation"] in ("inspect", "simulation", "spice") and "sourcesVerified" in doc:
        summary["sourcesVerified"] = check.boolean(doc, "sourcesVerified")
    _spice_files(doc, summary)
    if "result" in doc or "resultSha256" in doc:
        # kirimasim-regress records the attempts that ended before a stop. Other tools leave no such result.
        ended = state == "finished" or (state == "cancelled" and summary["operation"] in REGRESS_KINDS)
        _require(ended and not summary.get("inputMismatch") and doc.get("result") == expected, "result")
        summary["artifact"] = {"path": expected, "sha256": _hash(doc.get("resultSha256"), "resultSha256")}
    if "attemptsSha256" in doc:
        _require("artifact" in summary and summary["operation"] in REGRESS_KINDS, "attemptsSha256")
        summary["attemptsSha256"] = _hash(doc["attemptsSha256"], "attemptsSha256")
    if "jobsMayRemain" in doc:
        # The summary of a UVM project comes last, so a stop leaves jobs without a result.
        ended = "artifact" in summary or (summary["operation"] == "uvmRegression" and state in ("finished", "cancelled"))
        _require(ended and summary["operation"] in REGRESS_KINDS, "jobsMayRemain")
        summary["jobsMayRemain"] = check.boolean(doc, "jobsMayRemain")


def _spice_files(doc: Record, summary: Record) -> None:
    """The waveforms of a run of kirimaspice, and the files that the program read for it."""
    if "control" in doc or "controlRefused" in doc:
        _require(summary["operation"] == "spice", "control")
    if "control" in doc:
        try:
            summary["control"] = spice_control.view_of(doc["control"])
        except ReaderError as exc:
            raise check.inconsistent("control", exc.message) from None
    if "controlRefused" in doc:
        _require("control" not in doc and check.boolean(doc, "controlRefused"), "controlRefused")
        summary["controlRefused"] = True
    if "waves" in doc or "inputFiles" in doc or "report" in doc:
        # Of a program that takes requests, the points up to a stop are kept.
        stopped = summary["state"] == "cancelled" and "control" in summary
        _require(summary["operation"] == "spice" and (summary["state"] == "finished" or stopped), "waves")
    if "waves" in doc:
        found = check.obj(doc["waves"], "waves")
        _require(all(SPICE_WAVES.fullmatch(name) for name in found), "waves")
        summary["waves"] = [{"path": summary["directory"] + "/" + name, "sha256": _hash(digest, "waves")}
                            for name, digest in found.items()]
    if "inputFiles" in doc:
        found = check.obj(doc["inputFiles"], "inputFiles")
        _require(all(is_child_path(path) or os.path.isabs(path) for path in found), "inputFiles")
        summary["inputFiles"] = [{"path": path, "sha256": _hash(digest, "inputFiles")} for path, digest in found.items()]


def _nonconvergence(report: Record, summary: Record, base: str) -> Record | None:
    """Only a final failure of the recorded inputs can mark a schematic. Never infer a name from a warning."""
    if ("nonconvergence" not in report or summary["state"] != "finished" or summary["recordedExitCode"] != 1
            or check.integer(report, "exitCode") != 1 or not summary.get("sourcesVerified") or not summary.get("inputFiles")
            or summary.get("inputMismatch") or summary.get("exitMismatch")):
        return None
    # The simulator runs two directories below the workspace. Compare paths as data, never open one from the report.
    expected = {os.path.normpath(os.path.join(base, "../..", item["path"])): item["sha256"] for item in summary["inputFiles"]}
    files = check.array(report, "files")
    seen = {}
    for item in files:
        obj = check.obj(item, "files")
        path = os.path.normpath(os.path.join(base, check.text(obj, "path")))
        seen[path] = check.digest(obj, "sha256")
    if len(files) != len(expected) or seen != expected:
        return None

    failure = check.obj(report["nonconvergence"], "nonconvergence")
    analysis, phase = check.text(failure, "analysis"), check.text(failure, "phase")
    if (analysis, phase) not in (("op", "bias"), ("tran", "bias"), ("tran", "step")):
        return None
    names = check.strings(failure, "nodes")
    if (not 1 <= len(names) <= 3 or len(set(name.lower() for name in names)) != len(names)
            or any(name.lower() in ("0", "gnd") or not re.fullmatch(r"[^\s\x00-\x1f\x7f]{1,1024}", name) for name in names)):
        return None
    result: Record = {"analysis": analysis, "phase": phase, "nodes": names}

    def finite(value: Any) -> bool:
        return type(value) in (int, float) and math.isfinite(value)

    if phase == "step":
        time, dt = failure.get("time"), failure.get("dt")
        if not finite(time) or not finite(dt) or time < 0 or dt <= 0:
            return None
        result.update(time=time, dt=dt)
    elif "time" in failure or "dt" in failure:
        return None
    if "temperature" in failure:
        if not finite(failure["temperature"]):
            return None
        result["temperature"] = failure["temperature"]
    if "step" in failure:
        step = check.obj(failure["step"], "step")
        if not finite(step.get("value")):
            return None
        result["step"] = {"name": check.text(step, "name")[:200], "value": step["value"]}
    return result


def _spice_report(doc: Record, summary: Record, read: Callable[[], FileBytes], base: str) -> Source | None:
    """A bad optional diagnostic must not keep measures or logs from being read."""
    digest = _hash(doc["report"], "report")
    try:
        file = read()
        if file.sha256 != digest:
            raise ReaderError(STALE_REFERENCE, f"{SPICE_REPORT} has changed", field="report")
        report = _record(file)
        if report.get("schema") != SPICE_REPORT_SCHEMA:
            raise ReaderError(INVALID_INPUT, f"{SPICE_REPORT} has another schema", field="schema")
        found = check.array(report, "measures")
        shown, room = [], MEASURE_BYTES
        for i, value in enumerate(found[:MOST_MEASURES]):
            measure = _measure(check.obj(value, f"measures[{i}]"))
            room -= len(strictjson.dumps(measure).encode())
            if room < 0:
                break
            shown.append(measure)
        summary["measures"] = shown
        if len(shown) < len(found):
            summary["measuresTotal"] = len(found)
    except ReaderError as exc:
        summary["reportRefused"] = exc.message[:200]
        return None
    try:
        if failure := _nonconvergence(report, summary, base):
            summary["nonconvergence"] = failure
            return Source.from_file(file, execution_record=True)
    except (ReaderError, OverflowError):
        pass
    return None


def _measure(doc: Record) -> Record:
    """``value`` is null when the measure failed. ``more``: the places that belong to it, ``at`` for example."""
    def number(owner: Record, key: str) -> float | None:
        value = owner.get(key)
        if value is not None and (isinstance(value, bool) or not isinstance(value, (int, float))):
            raise ReaderError(INVALID_INPUT, f"{key} is no number", field=key)
        return None if value is None else float(value)

    measure: Record = {"name": check.text(doc, "name")[:200], "analysis": check.text(doc, "analysis")[:40], "value": number(doc, "value")}
    if "error" in doc:
        measure["error"] = check.text(doc, "error", empty=True)[:500]
    if more := {key: number(doc, key) for key in ("at", "with", "trig", "targ", "from", "to") if doc.get(key) is not None}:
        measure["more"] = more
    for key in ("outer", "step"):
        if key in doc:
            of = check.obj(doc[key], key)
            measure[key] = {"name": check.text(of, "name")[:200], "value": number(of, "value")}
    if doc.get("temperature") is not None:
        measure["temperature"] = number(doc, "temperature")
    return measure


def matches(record: Opened, result: Opened) -> bool:
    """Check that the typed result agrees with the recorded operation."""
    fields = record.summary
    kind = {"inspect": "design", "scan": "unr", "rerun": "regression", "uvmRegression": "regression"}.get(fields["operation"], fields["operation"])
    if result.kind != kind or result.summary.get("result") != fields.get("artifact"):
        return False
    if kind == "regression":
        digest = "partsSha256" if fields["operation"] == "uvmRegression" else "resultsSha256"
        return result.summary.get(digest) == fields.get("attemptsSha256")
    return kind != "formal" or formal.matches_request(fields, result.summary)


def formal_arguments(top: str, depth: int, source: str, destination: str, *, antecedents: bool = False) -> list[str]:
    return [top, str(depth), "./" + source, destination, *[ANTECEDENTS] * antecedents]


def _valid_formal_arguments(doc: Record) -> bool:
    """Reconstruct the fixed command without accessing the original DUT or tool."""
    if len(doc["sources"]) != 1 or "$" in doc["top"]:
        return False
    source = next(iter(doc["sources"]))
    destination = doc["output"] + "/" + doc["backend"]
    args = doc.get("args")
    antecedents = doc["backend"] == "native" and isinstance(args, list) and ANTECEDENTS in args
    return source.lower().endswith((".sv", ".v")) and args == formal_arguments(
        doc["top"], doc["depth"], source, destination, antecedents=antecedents)


Metadata = tuple[Record, Record, Record, list[Source]]


def _metadata(root: Root, directory: str, *, read: Callable[..., FileBytes] | None = None) -> Metadata:
    """Read only the request and completion. Neither is a source of executable commands."""
    base = os.path.join(root.real, directory)
    read = read or root.read
    request = read(os.path.join(base, "request.json"), missing=INCOMPLETE, limit=RECORD_LIMIT)
    doc = _record(request)
    summary = _request(doc, directory)
    sources = [Source.from_file(request, execution_record=True)]
    completion: Record = {}
    try:
        file = read(os.path.join(base, "completion.json"), missing=INCOMPLETE, limit=RECORD_LIMIT)
    except ReaderError as exc:
        if exc.code != INCOMPLETE:
            raise
        summary.update(state="endUnconfirmed", completionMissing=True)
    else:
        completion = _record(file)
        _completion(completion, summary, request, doc["result"])
        sources.append(Source.from_file(file, execution_record=True))
        if summary["operation"] == "spice":
            netlist, given = summary["netlist"], summary.get("set")
            # Records of earlier versions of this service have no report, and older ones no requests.
            if doc.get("args") not in (spice_arguments(netlist, given=given, probe=summary.get("probe")), spice_arguments(netlist, report=False, given=given),
                                       spice_arguments(netlist, control=False, report=False)):
                summary["inputMismatch"] = True
                summary.pop("waves", None)
            elif "report" in completion:
                source = _spice_report(completion, summary, lambda: read(os.path.join(base, SPICE_REPORT)), base)
                if source:
                    sources.append(source)
        if "artifact" in summary:
            if summary["operation"] in ("inspect", "simulation"):
                args = doc.get("args")
                if summary["operation"] == "simulation":
                    toggle = isinstance(args, list) and TOGGLE_COVERAGE in args
                    extended = toggle or (isinstance(args, list) and EXTENDED_COVERAGE in args)
                    summary["instrument"] = extended or (isinstance(args, list) and "--code-coverage=line,branch" in args)
                    if extended:
                        summary["extendedCoverage"] = True
                    if toggle:
                        summary["toggleCoverage"] = True
                    if isinstance(args, list) and "--wave=" + directory + "/waves.fst" in args:
                        summary["waveFormat"] = "fst"
                    if isinstance(args, list) and WAVE_DIGEST in args:
                        summary["waveDigest"] = True
                elif isinstance(args, list) and SCHEMATIC in args:
                    summary["schematic"] = True
                if (args != expected_simulator_args(summary)
                        or any(not p.lower().endswith((".sv", ".v")) for p in doc["sources"])):
                    summary["inputMismatch"] = True
            elif summary["operation"] == "formal" and not _valid_formal_arguments(doc):
                summary["inputMismatch"] = True
            elif (summary["operation"] == "rerun"
                  and doc.get("args") != rerun_arguments(doc["regression"], doc["root"], doc["test"], directory)):
                summary["inputMismatch"] = True
            elif (summary["operation"] == "regression"
                  and doc.get("args") != regression_arguments(
                      summary["plan"], summary["planRoot"], summary["tests"], summary["tags"], summary, directory)):
                summary["inputMismatch"] = True
            elif (summary["operation"] == "uvmRegression"
                  and doc.get("args") != uvm_arguments(summary["tags"], summary, directory)):
                summary["inputMismatch"] = True
            if summary.get("inputMismatch"):
                # Keep the process history and logs even when the command cannot be verified.
                summary.pop("artifact")
    return summary, doc, completion, sources


def simulation_metadata(root: Root, result: Record, args: list[str], *,
                        read: Callable[..., FileBytes] | None = None) -> Metadata | None:
    """Bind an exact extension output to both records, or identify a standalone result."""
    location = RESULT_LOCATION.fullmatch(result["path"])
    if not location or result["path"] != location[1] + "/result.json":
        return None
    read = read or root.read
    try:
        metadata = _metadata(root, location[1], read=read)
    except ReaderError as exc:
        if exc.code != INCOMPLETE:
            raise
        # A missing request is only acceptable if there is no completion either.
        try:
            read(os.path.join(root.real, location[1], "completion.json"), missing=INCOMPLETE, limit=RECORD_LIMIT)
        except ReaderError as other:
            if other.code == INCOMPLETE:
                return None
            raise
        raise exc
    summary, request, completion, _ = metadata
    if (summary["operation"] != "simulation" or summary.get("artifact") != result
            or "requestSha256" not in completion or request["args"] != args):
        raise ReaderError(REFUSED, "the saved simulation does not match its execution record", field="simulation.record")
    return metadata


def rerun_arguments(regression: str, place: str, test: str, output: str) -> list[str]:
    """Neither a path nor the name of a test can be read as an option."""
    source, base = ("." if path == "." else "./" + path for path in (regression, place))
    return ["run", "--rerun", source, "--root", base, "--test", test, "--wave-rerun", "--out", output + "/regression"]


def uvm_arguments(tags: list[str], options: Record, output: str) -> list[str]:
    """As in a terminal, from the folder of the project."""
    return [UVM_SCRIPT, "regress", "--tag", *tags, *[option for name, option in UVM_OPTIONS.items() if options.get(name)],
            "--out", output + "/regression"]


def regression_arguments(plan: str, place: str, tests: list[str], tags: list[str], options: Record,
                         output: str) -> list[str]:
    return ["run", "./" + plan, "--root", "." if place == "." else "./" + place,
            *[word for name in tests for word in ("--test", name)], *[word for name in tags for word in ("--tag", name)],
            *[option for name, option in REGRESSION_OPTIONS.items() if options.get(name)], "--out", output + "/regression"]


def spice_arguments(netlist: str, *, control: bool = True, report: bool = True, given: Record | None = None,
                    probe: Iterable[str] | None = None) -> list[str]:
    """For a start in ``runs/<id>``. With this base name, the tables of .AC and .DISTO stay there too.
    ``given``: settings and values of elements in place of those of the netlist. ``probe``: signals to record in addition."""
    values = {**(given or {}).get("settings", {}), **(given or {}).get("elements", {})}
    words = [f"--set={name}={int(value) if isinstance(value, bool) else value}" for name, value in values.items()] + ["--probe=" + name for name in probe or ()]
    return [*[SPICE_CONTROL] * control, "--log-level=warning", "--raw-binary-out=waves.raw", "-o", "waves.ssf",
            *["--result=" + SPICE_REPORT] * report, *words, "../../" + netlist]


def scan_arguments(plan: str, output: str) -> list[str]:
    return ["scan", "./" + plan, "--out", output + "/scan"]


def _scan_request(doc: Record) -> Record:
    """Reconstruct a U0 preview without resolving or opening any recorded input."""
    inputs = check.obj(doc.get("inputs"), "inputs")
    _require(inputs.keys() == {"plan", "result", "coverage"}, "inputs")
    paths = set(doc["sources"])
    dut = check.text(doc, "dut")
    _require(dut in paths, "dut")
    for name, value in inputs.items():
        item = check.obj(value, name)
        path = check.text(item, "path")
        _require(item.keys() == {"path", "sha256"} and is_child_path(path) and path not in paths, name)
        _hash(item["sha256"], name)
        paths.add(path)
    args = scan_arguments(inputs["plan"]["path"], doc["output"])
    _require(doc.get("args") == args, "args")
    return {"args": args, "inputs": inputs, "sources": doc["sources"], "dut": dut}


def planned_waveform(output: str, args: list[str]) -> str | None:
    """Return only a single, fixed simulation output in the original run directory."""
    waves = [arg.removeprefix("--wave=") for arg in args if arg.startswith("--wave=")]
    if len(waves) == 1 and waves[0] in (output + "/waves.vcd", output + "/waves.fst"):
        return waves[0]
    return None


def simulator_args(kind: str, top: str, sources: Iterable[str], output: str, instrument: bool,
                   wave_format: str = "vcd", *, extended: bool = False, toggle: bool = False, schematic: bool = False,
                   wave_digest: bool = False) -> tuple[list[str], str]:
    """Fixed command shapes shared by the preview and record checks."""
    files = ["./" + rel for rel in sources]  # even '-f.sv' or '+foo.sv' is always a filename
    if kind == "inspect":
        args = ["inspect", "--top=" + top, *files, "--depth=all", "--format=json", *[SCHEMATIC] * schematic]
        result = output + "/design.json"
    else:
        result = output + "/result.json"
        args = ["--state=4", "--top=" + top, "--result=" + result, "--coverage=" + output + "/coverage.json"]
        if extended:
            args.append(TOGGLE_COVERAGE if toggle else EXTENDED_COVERAGE)
        elif instrument:
            args += ["--code-coverage=line,branch", "--wave=" + output + "/waves." + wave_format,
                     *[WAVE_DIGEST] * wave_digest]
        args += files
    return args, result


def expected_simulator_args(fields: Record) -> list[str]:
    """Reconstruct the fixed argument list without returning request arguments to the editor."""
    args, _ = simulator_args(fields["operation"], fields["top"], fields["sourcePaths"], fields["directory"],
                             fields.get("instrument", False), fields.get("waveFormat", "vcd"),
                             extended=fields.get("extendedCoverage", False),
                             toggle=fields.get("toggleCoverage", False), schematic=fields.get("schematic", False),
                             wave_digest=fields.get("waveDigest", False))
    return args


def verified_inputs(root: Root, opened: Opened, top: str | None = None) -> tuple[dict[str, str], list[Source]]:
    """Only bind sources of an exact V1 inspection or simulation in its original location."""
    result = opened.summary
    artifact = result["result"]
    directory, _, filename = artifact["path"].rpartition("/")
    inspection = opened.kind == "design"
    kind = "inspect" if inspection else "simulation"
    if filename != ("design.json" if inspection else "result.json") or not re.fullmatch(r"runs/[0-9a-f]{32}", directory):
        return {}, []
    try:
        summary, doc, completion, records = _metadata(root, directory)
    except ReaderError:
        return {}, []
    if (summary["operation"] != kind or summary.get("artifact") != artifact or doc.get("cwd") != root.real
            or "requestSha256" not in completion or summary.get("sourcesVerified") is not True):
        return {}, []
    if inspection:
        if summary["top"] != top or summary["recordedExitCode"] != 0:
            return {}, []
    elif (result["tool"].get("name") != "kirimasim" or not summary.get("version")
          or summary["version"] != result["tool"].get("version")
          or summary["recordedExitCode"] != result["exitCode"] or result["args"] != doc.get("args")
          or not result["base"] or result["base"]["path"] != "."):
        return {}, []
    if any(is_pattern(rel) for rel in doc["sources"]):
        return {}, []  # an older version of the extension started it, and it can have read other files
    return doc["sources"], records


def _log_links(root: Root, path: str, other_names: tuple[str, ...]) -> LinkCheck:
    """Compare only fixed run-local names, without opening the other files."""
    base = os.path.join(root.real, os.path.dirname(path))

    def check_links(info: os.stat_result) -> None:
        for name in other_names:
            if root.matches_file(os.path.join(base, name), info):
                raise ReaderError(REFUSED, "log shares a file with another run entry", path=path, sharedWith=name)

    return check_links


def read(root: Root, directory: str, *, include_logs: bool = True) -> ExecutionRecord:
    """A missing completion is not evidence of either a live job or an ended one."""
    summary, request, completion, sources = _metadata(root, directory)
    scan_request = None
    regress_request = request if summary["operation"] in REGRESS_KINDS else None
    if summary["operation"] == "scan":
        try:
            scan_request = _scan_request(request)
        except ReaderError:
            # The history and logs can still be inspected independently.
            summary.pop("artifact", None)
            summary["inputMismatch"] = True
        else:
            summary["scanInputs"] = {key: item["path"] for key, item in scan_request["inputs"].items()}
            summary["scanInputs"]["dut"] = scan_request["dut"]
    base = os.path.join(root.real, directory)
    watches = [sources[0].rel, directory + "/completion.json"]
    if "nonconvergence" in summary:
        watches.append(directory + "/" + SPICE_REPORT)
    warnings: list[Record] = []
    inspection = summary["operation"] == "inspect"
    streams = ("stderr.log",) if inspection else ("stdout.log", "stderr.log")
    if _before_launch(completion):
        streams = ()
    truncated = summary.get("truncated", [])
    hashes = check.obj(completion.get("logSha256", {}), "logSha256")
    _require(set(hashes) <= set(streams), "logSha256")
    for name, digest in hashes.items():
        _hash(digest, "logSha256." + name)
    if summary["state"] == "endUnconfirmed" and "logSha256" in completion:
        # An empty map means capture never started. No map is the older, unverified format.
        streams = tuple(name for name in streams if name in hashes)
        if not streams:
            _require(not truncated, "truncated")
            warnings.append({"code": "LOG_CAPTURE_FAILED", "message": "log capture could not start"})
    _require(set(truncated) <= set(streams) | ({"design.json"} if inspection else set()), "truncated")
    if not include_logs:
        # Rechecking a linked result needs the two records, never the log contents.
        return ExecutionRecord("execution", summary, {}, sources=sources, scan_request=scan_request,
                               regress_request=regress_request)
    reserved = ("request.json", "completion.json", request["result"].removeprefix(directory + "/"))
    if summary["operation"] == "simulation":
        reserved += ("coverage.json", "waves.vcd", "waves.fst")
    elif summary["operation"] == "scan":
        reserved += tuple("scan/" + name for name in unr.OUTPUTS)
    elif summary["operation"] in REGRESS_KINDS:
        reserved += tuple("regression/" + name for name in (*RERUN_FILES, "summary.json"))
    elif summary["operation"] == "spice":
        reserved += ("waves.ssf", "changes.jsonl", SPICE_REPORT)
    items: list[Item] = []
    for name in streams:
        path = directory + "/" + name
        watches.append(path)
        # A recorded digest can identify one stream even if the other name
        # now points to it. An unverified stream has no such evidence.
        others = () if name in hashes else tuple(other for other in streams if other != name)
        check_links = _log_links(root, path, reserved + others)
        try:
            log = root.read(os.path.join(base, name), missing=INCOMPLETE, limit=LOG_LIMIT, check_links=check_links)
        except ReaderError as exc:
            if "sharedWith" in exc.extra:
                warnings.append({"code": "LOG_SHARED", "message": name, "sharedWith": exc.extra["sharedWith"]})
            elif exc.code != INCOMPLETE or name in hashes:
                warnings.append({"code": "LOG_UNAVAILABLE", "message": f"{name} ({exc.code})"})
            continue
        if name in hashes and hashes[name] != log.sha256:
            warnings.append({"code": "LOG_CHANGED", "message": name})
            continue
        row = {"name": name, "size": len(log.data), "truncated": name in truncated,
               "verified": name in hashes, "sha256": log.sha256}
        items.append(LogItem(row=row, detail={"origin": log.rel, **row}, blocks=block_hashes(log.data),
                             check_links=check_links))
        del log
    summary.update(observedExitCode=None, watchedPaths=watches, truncated=truncated,
                   streams=[{"itemId": f"p{i}", **item.row} for i, item in enumerate(items, 1)])
    return ExecutionRecord("execution", summary, {"execution": items}, warnings=warnings, sources=sources,
                           scan_request=scan_request, regress_request=regress_request)


def block_hashes(raw: bytes) -> tuple[bytes, ...]:
    data = memoryview(raw)
    return tuple(hashlib.sha256(data[i:i + BLOCK]).digest() for i in range(0, max(1, len(data)), BLOCK))


def block_offset(params: Record, size: int) -> int:
    offset = check.integer(params, "offset") if "offset" in params else 0
    if offset and (offset < 0 or offset % BLOCK or offset >= size):
        raise ReaderError(INVALID_INPUT, "invalid block offset", field="offset")
    return offset


def refuse_line_directive(root: Root, path: str, data: bytes, searched: set[str]) -> None:
    """MAP-01: a `line directive gives the following text the name and lines of another file.

    A coverage point, a first error or a definition can then name a file that does not contain it.
    Search the file and all that it includes, comments too. No record lists the included files, so
    they are read as they are now. kirimasim looks for them only beside the real file that names
    them. One that is missing, outside the root or named by a macro is not searched.
    """
    found = {path}
    names = [path]
    for name in names:  # The list grows by the files that each one includes.
        real = os.path.realpath(os.path.join(root.real, name))
        if name != path:
            try:
                data = root.read(real, preview=True).data
            except ReaderError:
                continue
        if LINE_DIRECTIVE.search(data):
            raise ReaderError(UNRESOLVED_SOURCE, "a `line directive can give a position the name of another file",
                              path=name, lineDirective=True)
        directory = os.path.dirname(real)
        for raw in dict.fromkeys(INCLUDE.findall(data)):
            try:
                reference = raw.decode()
                if os.path.isabs(reference):
                    reference = os.path.relpath(os.path.realpath(reference), directory)
                included = root.rel(root.resolve(reference, base=directory))
            except (ReaderError, ValueError):  # Outside the root, or not a name of a file.
                continue
            if included not in found and included not in searched:
                found.add(included)
                names.append(included)
    searched |= found


def _refuse_line_directives(root: Root, opened: Opened) -> None:
    """Search every input at its recorded SHA-256."""
    for path, digest in opened.checked_inputs.items():
        if path in opened.without_line_directive:
            continue
        source = root.read(os.path.join(root.real, path), preview=True)
        if source.sha256 != digest:
            raise ReaderError(STALE_REFERENCE, "the source differs from the recorded input", path=path)
        refuse_line_directive(root, path, source.data, opened.searched_includes)
        opened.without_line_directive.add(path)


def source_block(root: Root, opened: Opened, target: Record | None, params: Record) -> Record:
    """Read RTL only on demand, using the bound target and never a caller-supplied path."""
    if not target:
        raise ReaderError(UNRESOLVED_SOURCE, "no recorded source for this location")
    _refuse_line_directives(root, opened)
    path = target["path"]
    size, hashes = opened.source_blocks.get(path, (0, ()))
    offset = block_offset(params, size)
    if offset == 0 or offset + BLOCK >= size:
        # Recheck the whole file at the end too, in case an earlier block changed.
        source = root.read(os.path.join(root.real, path), preview=True)
        if source.sha256 != target["sha256"]:
            raise ReaderError(STALE_REFERENCE, "the source differs from the recorded input", path=path)
        size = len(source.data)
        if offset == 0 and size > BLOCK:
            opened.source_blocks[path] = size, block_hashes(source.data) if size > 2 * BLOCK else ()
        block = encode_block(path, size, source.sha256, offset, source.data[offset:offset + BLOCK])
    else:
        block = verified_block(root, path, size, target["sha256"], hashes, offset)
    return {**target, **block}


def shown_file(root: Root, opened: Opened, path: str) -> tuple[FileBytes, str] | None:
    """Read again a log or RTL file of this view that is not one of its inputs, with its known digest."""
    for item in opened.views.get("execution", ()):
        if isinstance(item, LogItem) and item.detail["origin"] == path:
            log = root.read(os.path.join(root.real, path), missing=INCOMPLETE, limit=LOG_LIMIT, preview=True,
                            check_links=item.check_links)
            return log, item.row["sha256"]
    if digest := opened.checked_inputs.get(path):
        return root.read(os.path.join(root.real, path), preview=True), digest
    return None


def block(root: Root, item: Item, params: Record) -> Record:
    """A caller can choose only an item and a bounded block, never a filename."""
    assert isinstance(item, LogItem)
    path, size, digest = item.detail["origin"], item.row["size"], item.row["sha256"]
    offset = block_offset(params, size)
    if offset and offset + BLOCK >= size:
        # A previously delivered block can change without affecting the final block.
        log = root.read(os.path.join(root.real, path), missing=INCOMPLETE, limit=LOG_LIMIT, preview=True,
                        check_links=item.check_links)
        if len(log.data) != size or log.sha256 != digest:
            raise ReaderError(STALE_REFERENCE, "file changed after opening", path=path)
        return encode_block(path, size, digest, offset, log.data[offset:])
    return verified_block(root, path, size, digest, item.blocks, offset, check_links=item.check_links)


def verified_block(root: Root, path: str, size: int, digest: str, hashes: tuple[bytes, ...], offset: int,
                   *, check_links: LinkCheck | None = None) -> Record:
    """Reopen through the no-follow walk and verify the bytes in this IPC frame."""
    data = root.read_block(os.path.join(root.real, path), offset=offset, length=BLOCK, size=size,
                           check_links=check_links)
    if hashlib.sha256(data).digest() != hashes[offset // BLOCK]:
        raise ReaderError(STALE_REFERENCE, "file changed after opening", path=path)
    return encode_block(path, size, digest, offset, data)


def encode_block(path: str, size: int, digest: str, offset: int, data: bytes) -> Record:
    end = offset + len(data)
    return {"path": path, "size": size, "sha256": digest, "offset": offset,
            "next": end if end < size else None, "base64": base64.b64encode(data).decode("ascii")}
