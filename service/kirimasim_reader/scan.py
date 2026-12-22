"""Preflight a U0 scan (IO-04, T38) without invoking the CLI or rewriting any input.

This contract is narrower than the scanner's. It takes functional coverage from a
plain simulation, with the source names that kirimasim 0.7.1 adds (P12 K1).
The scanner remains responsible for detailed plan validation and classification.
"""

from __future__ import annotations

import os
import re
from collections.abc import Callable
from pathlib import PurePath
from typing import Any

from . import check, simulation, strictjson
from .errors import INVALID_INPUT, REFUSED, ReaderError
from .paths import FileBytes, Root, is_child_path, is_relative_path
from .records import scan_arguments, simulation_metadata

Record = dict[str, Any]
_COVERAGE_KEYS = {"schema", "definitions", "design", "instances", "points", "unmeasured", "directives"}


def _resolve(root: Root, path: str, base: str, field: str) -> str:
    real = root.resolve(path, base=base, field=field)
    if (not is_relative_path(path) or real != os.path.normpath(os.path.join(base, path))
            or not is_child_path(root.rel(real))):
        raise ReaderError(REFUSED, f"{field} must identify a workspace-relative file without links", field=field)
    return real


def _document(file: FileBytes, schema: str) -> Record:
    try:
        doc = check.obj(strictjson.loads(file.data), "")
        if doc.get("schema") != schema:
            raise ReaderError(INVALID_INPUT, f"U0 requires {schema}", field="schema")
        return doc
    except ReaderError as exc:
        raise exc.at(file.rel)


def _require(condition: bool, field: str, reason: str) -> None:
    if not condition:
        raise ReaderError(REFUSED, f"U0 scan requires {reason}", field=field)


def _arguments(args: list[str]) -> tuple[dict[str, str], list[str]]:
    options: dict[str, str] = {}
    sources: list[str] = []
    unsupported: list[str] = []
    for arg in args:
        if arg.startswith("+"):
            continue  # Recorded stimulus only. It is never forwarded to the scanner.
        if not arg.startswith("-"):
            sources.append(arg)
            continue
        flag, sep, value = arg.partition("=")
        if not (sep and flag in ("--state", "--top", "--coverage", "--result", "--seed") and value
                or arg == "--fail-on-error"):
            # Report option names together, without copying values into notifications.
            name = flag if re.fullmatch(r"--?[A-Za-z0-9_-]{1,64}", flag) else "<unknown>"
            if name not in unsupported and len(unsupported) < 32:
                unsupported.append(name)
            continue
        _require(flag not in options, "args", f"a single {flag} option")
        options[flag] = value
    if unsupported:
        raise ReaderError(REFUSED, "U0 scan rejects " + ", ".join(unsupported), field="args",
                          unsupportedOptions=unsupported)
    for key in ("--top", "--result", "--coverage"):
        _require(key in options, "args", f"{key}=...")
    _require(options.get("--state", "4") == "4", "args", "four-state simulation")
    return options, sources


def _simulation(root: Root, result: FileBytes, top: str, coverage: str,
                sources: list[str]) -> tuple[str | None, list[str]]:
    doc = _document(result, simulation.SCHEMA)
    args = check.strings(doc, "args")
    options, recorded = _arguments(args)
    _require(doc.get("stage") == "simulation" and check.integer(doc, "exit_code") == 0
             and check.obj(doc.get("end"), "end").get("reason") == "finish", "end", "a simulation that reached finish")
    reports = check.obj(doc.get("reports"), "reports")
    for field in ("info", "warning", "error", "fatal", "assertion_failures"):
        count = check.counter(reports, field, "reports", nullable=field == "assertion_failures")
        if field not in ("info", "warning"):
            _require(count == "0", "reports." + field, f"reports.{field} = 0")
    _require("first_error" not in doc, "first_error", "a run without first_error")
    if "diagnostics" in doc:
        diagnostics = check.obj(doc["diagnostics"], "diagnostics")
        check.counter(diagnostics, "warnings", "diagnostics")
        _require(check.counter(diagnostics, "errors", "diagnostics") == "0", "diagnostics.errors", "no diagnostic errors")
    tool = check.obj(doc.get("tool"), "tool")
    for key in ("name", "version", "commit"):
        check.text(tool, key, "tool")
    _require(options.get("--seed", "0") == check.counter(doc, "seed"), "seed", "the seed recorded in args")
    _require(options["--top"] == top, "simulation.top", "the top recorded in args")
    files = check.obj(doc.get("files"), "files")
    _require(files.get("coverage") == [options["--coverage"]], "files.coverage", "one matching coverage output")
    _require(files.get("waveforms", []) == [], "files.waveforms", "a separate run without waveforms")

    # The plan is relative to its own directory. Recorded argv belongs to the
    # simulation directory, identified by the entire --result suffix.
    suffix = PurePath(options["--result"])
    location = PurePath(result.real)
    _require(not suffix.is_absolute() and bool(suffix.parts) and ".." not in suffix.parts
             and location.parts[-len(suffix.parts):] == suffix.parts, "args", "a matching relative --result")
    cwd = str(location.parents[len(suffix.parts) - 1])
    _require(cwd == root.real or cwd.startswith(root.real.rstrip(os.sep) + os.sep), "args",
             "a simulation directory inside this workspace folder")
    _require(_resolve(root, options["--coverage"], cwd, "args") == coverage, "simulation.coverage",
             "the coverage file recorded in args")
    _require([_resolve(root, arg, cwd, "args") for arg in recorded] == sources, "simulation.sources",
             "the same source files in recorded order")
    return simulation.coverage_digest(simulation.coverage_hashes(files), 0), args


def _source_names(cov: Record) -> None:
    """Check the spelling of the optional source table, as the scanner does.

    The names follow the design, not the recorded arguments. One can repeat, belong to
    an included file, or be empty for a file outside the coverage root. Never open them.
    """
    for i, name in enumerate(check.strings(cov, "sources", optional=True) or []):
        if name and ("\0" in name or any(part in ("", ".", "..") for part in name.split("/"))):
            raise ReaderError(INVALID_INPUT, f"sources[{i}] is not relative to the coverage root", field=f"sources[{i}]")


def prepare(root: Root, plan: str, output: str, *, read: Callable[..., FileBytes]) -> Record:
    plan_file = read(_resolve(root, plan, root.real, "plan"), field="plan")
    _require(plan_file.rel == plan, "plan", "a canonical workspace-relative plan path")
    doc = _document(plan_file, "kirimasim-unr.plan/1")
    _require(doc.keys() == {"schema", "simulation", "formal", "targets"}, "plan", "a U0 plan without extensions")
    sim = check.obj(doc["simulation"], "simulation")
    formal = check.obj(doc["formal"], "formal")
    _require(sim.keys() == {"top", "instance", "sources", "result", "coverage"}
             and formal.keys() == {"top", "source", "clock", "edge", "initial", "inputs", "assumptions",
                                   "depth", "backends", "timeout_s"}, "plan", "U0 simulation and formal settings")
    _require(bool(check.array(doc, "targets")), "targets", "at least one target")
    top = check.text(sim, "top", "simulation")
    _require(bool(re.fullmatch(r"[a-zA-Z_][a-zA-Z_0-9]*", top)), "simulation.top", "a simple top identifier")
    base = os.path.dirname(plan_file.real)
    paths = [_resolve(root, value, base, f"simulation.sources[{i}]")
             for i, value in enumerate(check.strings(sim, "sources", "simulation"))]
    dut = _resolve(root, check.text(formal, "source", "formal"), base, "formal.source")
    _require(dut in paths, "formal.source", "the DUT in simulation.sources")
    result = _resolve(root, check.text(sim, "result", "simulation"), base, "simulation.result")
    coverage = _resolve(root, check.text(sim, "coverage", "simulation"), base, "simulation.coverage")
    _require(len(set([plan_file.real, result, coverage, *paths])) == len(paths) + 3, "plan", "distinct input paths")
    result_file = read(result, field="simulation.result")
    expected, args = _simulation(root, result_file, top, coverage, paths)
    measurement = read(coverage, field="simulation.coverage")
    _require(expected is None or expected == measurement.sha256, "files.coverage_sha256[0]",
             "the exact coverage bytes recorded by the simulator")
    cov = _document(measurement, simulation.COVERAGE_SCHEMA)
    _require(cov.keys() - {"sources"} == _COVERAGE_KEYS and cov.get("definitions") == "functional-1",
             "simulation.coverage", "functional-1 coverage only")
    _source_names(cov)
    _require(bool(re.fullmatch("[a-f0-9]{64}", check.text(cov, "design"))), "design", "a coverage design hash")
    simulation.read_coverage(cov, measurement)
    sources = {root.rel(path): read(path, field="simulation.sources").sha256 for path in paths}
    evidence: Record = {}
    try:
        metadata = simulation_metadata(root, {"path": result_file.rel, "sha256": result_file.sha256}, args, read=read)
    except ReaderError as exc:
        raise ReaderError(REFUSED, "check the original simulation request and completion",
                          field="simulation.record") from exc
    if metadata:
        summary, request, _, files = metadata
        _require(summary["recordedExitCode"] == 0 and not summary.get("exitMismatch")
                 and request.get("cwd") == root.real, "simulation.record", "the original successful simulation")
        _require(summary.get("sourcesVerified") is not False and request["sources"] == sources,
                 "simulation.rtl", "the original simulation sources")
        evidence.update(simulationRecords={f.rel: f.sha256 for f in files},
                        simulationSourcesVerified=summary.get("sourcesVerified") is True)
    inputs = {key: {"path": file.rel, "sha256": file.sha256}
              for key, file in (("plan", plan_file), ("result", result_file), ("coverage", measurement))}
    return {"top": top, "sources": sources, "inputs": inputs, "dut": root.rel(dut),
            "coverageVerified": expected is not None, **evidence,
            "args": scan_arguments(plan, output), "result": output + "/scan/manifest.json"}


def matches(preview: Record, manifest: Record) -> bool:
    """Bind the run to the files actually read by the scanner, without following manifest paths."""
    inputs = preview["inputs"]
    plan = inputs["plan"]
    if (manifest.get("input_path_base") != "plan_directory" or manifest.get("argv") != preview["args"]
            or manifest.get("plan") != {"path": preview["args"][1], "sha256": plan["sha256"]}):
        return False
    expected = [(role, inputs[role]["path"], inputs[role]["sha256"]) for role in ("result", "coverage")]
    expected.extend(("simulation-source", name, digest) for name, digest in preview["sources"].items())
    expected.append(("formal-source", preview["dut"], preview["sources"][preview["dut"]]))
    entries = manifest.get("inputs")
    if not isinstance(entries, list) or len(entries) != len(expected):
        return False
    for row, (role, path, digest) in zip(entries, expected, strict=True):
        if (not isinstance(row, dict) or row.get("role") != role or row.get("sha256") != digest
                or not isinstance(row.get("path"), str) or not is_relative_path(row["path"])
                or os.path.normpath(os.path.join(os.path.dirname(plan["path"]), row["path"])) != path):
            return False
    return True
