"""Formal verification reports, schema ``kirimasim-formal/1`` (IO-03).

Both checkers write this schema: the InFormal fork (``backend=informal``) with VCD
references, and the native checker (``backend=native``) with inline traces. Structural
faults and contradictions quarantine the report. Faulty evidence marks only its item
"evidence unverified" and keeps the raw verdict and the other items.
"""

from __future__ import annotations

from typing import Any

from . import check
from .errors import INTEGRITY_ERROR, INVALID_INPUT, UNSUPPORTED_SCHEMA, ReaderError
from .model import Item, Opened, Source
from .paths import FileBytes, Root
from .strictjson import is_int

SCHEMA = "kirimasim-formal/1"
PLAN_SCHEMA = "kirimasim-vscode.formal-plan/1"
BACKENDS = ("informal", "native")
MIN_DEPTH, MAX_DEPTH = 2, 256
OVERALL = ("BOUNDED_SAFE", "COVERED", "FAILED", "INCONSISTENT", "INCONCLUSIVE")
STATUSES = {
    ("assert", "informal"): ("FAILED", "BOUNDED_SAFE", "INCONCLUSIVE"),
    ("assert", "native"): ("FAILED", "BOUNDED_SAFE", "INCONCLUSIVE"),
    ("cover", "informal"): ("COVERED", "INCONCLUSIVE"),
    ("cover", "native"): ("COVERED", "INCONCLUSIVE", "NOT_REACHED"),
}
WITNESS = ("FAILED", "COVERED")
EXPECTED_EXIT = {"BOUNDED_SAFE": 0, "COVERED": 0, "FAILED": 1, "INCONSISTENT": 2, "INCONCLUSIVE": 4}


def matches_request(request: dict[str, Any], report: dict[str, Any]) -> bool:
    """Check the four-argument checker's report before following any VCD references."""
    return is_int(report.get("depth")) and all(
        report.get(key) == request[key] for key in ("backend", "top", "depth"))


def _issue(code: str, message: str, **extra: Any) -> dict[str, Any]:
    return {"code": code, "message": message, **extra}


def _check_trace(trace: Any, sample: int, field: str) -> str | None:
    """The reason the native checker's trace is unusable, or None (IO-03)."""
    if not isinstance(trace, list):
        return f"{field} must be an array of rows"
    if len(trace) != sample + 1:
        return f"{field} has {len(trace)} rows; sample {sample} needs {sample + 1}"
    names = None
    for index, row in enumerate(trace):
        where = f"{field}[{index}]"
        if not isinstance(row, dict) or not row:
            return f"{where} must be an object of signal values"
        if names is None:
            names = set(row)
        elif set(row) != names:
            lost = sorted(names - set(row))
            added = sorted(set(row) - names)
            parts = []
            if lost:
                parts.append("loses " + ", ".join(lost))
            if added:
                parts.append("adds " + ", ".join(added))
            return f"{where} {' and '.join(parts)}; every row needs the same signals"
        for name, value in row.items():
            if not is_int(value) or value not in (0, 1):
                kind = "Boolean" if isinstance(value, bool) else repr(value)
                return f"{where}.{name} is {kind}; the version referred to writes the integer 0 or 1"
    return None


def _check_vcd(root: Root, base: str, vcd: Any, top: str, label: str, field: str,
               vcds: list[Source], aliases: dict[str, str]) -> str | None:
    """The reason the fork's VCD reference is unusable, or None (IO-03).

    A usable VCD is read and hashed like the report, and added to ``vcds``, so that it is
    checked again before its evidence is used (RUN-05).
    """
    if not isinstance(vcd, str):
        return f"{field} must be a string"
    expected = f"work/{top}.{label}.vcd"
    if vcd != expected:
        return f"{field} is {vcd!r}; the evidence of {label} is {expected!r}"
    try:
        links: dict[str, str] = {}
        real = root.resolve(vcd, base=base, field=field, aliases=links)
        file = root.read(real, field=field)
    except ReaderError as exc:
        return exc.message
    if not file.data:
        return f"{file.rel} is empty"
    vcds.append(Source(file.rel, file.sha256))
    aliases.update(links)
    return None


def read(doc: Any, source: FileBytes, root: Root, base: str) -> Opened:
    """Check a parsed report. ``base`` is the real directory of the report."""
    report = check.obj(doc, "")
    backend = check.text(report, "backend")
    if backend not in BACKENDS:
        raise ReaderError(INVALID_INPUT, f"backend {backend!r} is neither informal nor native", field="backend")
    top = check.text(report, "top")
    depth = check.integer(report, "depth")
    if not MIN_DEPTH <= depth <= MAX_DEPTH:
        raise ReaderError(INTEGRITY_ERROR, f"depth {depth} is outside {MIN_DEPTH}..{MAX_DEPTH}", field="depth")
    assumptions = check.strings(report, "assumptions")
    status = check.text(report, "status")
    properties = check.array(report, "properties")
    if not properties:
        raise check.inconsistent("properties", "the report has no assert or cover")

    warnings: list[dict[str, Any]] = []
    labels: dict[str, str] = {}
    for index, name in enumerate(assumptions):
        if name in labels:
            raise check.inconsistent(f"assumptions[{index}]", f"label {name!r} appears twice")
        labels[name] = "assume"

    items: list[Item] = []
    vcds: list[Source] = []
    aliases: dict[str, str] = {}
    seen_status: list[str] = []
    kinds: list[str] = []
    for index, raw in enumerate(properties):
        prefix = f"properties[{index}]"
        prop = check.obj(raw, prefix)
        label = check.text(prop, "id", prefix)
        kind = check.text(prop, "kind", prefix)
        if kind not in ("assert", "cover"):
            raise check.inconsistent(f"{prefix}.kind", f"{label}: kind {kind!r} is neither assert nor cover")
        if label in labels:
            raise check.inconsistent(f"{prefix}.id", f"label {label!r} appears twice ({labels[label]} and {kind})")
        labels[label] = kind
        state = check.text(prop, "status", prefix)
        allowed = STATUSES[(kind, backend)]
        issues: list[dict[str, Any]] = []
        if state not in allowed:
            known = {s for statuses in STATUSES.values() for s in statuses}
            if state in known:
                raise check.inconsistent(f"{prefix}.status", f"{label}: {kind} cannot be {state} from {backend}")
            issues.append(_issue("UNKNOWN_STATUS", f"status {state!r} is not known; shown as written"))
        seen_status.append(state)
        kinds.append(kind)

        row: dict[str, Any] = {"id": label, "kind": kind, "status": state}
        detail: dict[str, Any] = {"origin": prefix, "id": label, "kind": kind, "status": state}
        evidence_keys: list[str] = []
        if state in WITNESS:
            sample = check.member(prop, "sample", prefix)
            if not is_int(sample):
                raise check.wrong_type(f"{prefix}.sample", "an integer", sample)
            if not 0 <= sample < depth:
                raise check.inconsistent(f"{prefix}.sample", f"{label}: sample {sample} is outside 0..{depth - 1}")
            row["sample"] = sample
            detail["sample"] = sample
            reason = None
            if backend == "native":
                if "vcd" in prop:
                    reason = f"{prefix}.vcd: the native checker's evidence is an inline trace"
                elif "trace" not in prop:
                    reason = f"{prefix}.trace is missing"
                else:
                    reason = _check_trace(prop["trace"], sample, f"{prefix}.trace")
            else:
                if "trace" in prop:
                    reason = f"{prefix}.trace: the fork's evidence is a VCD file"
                elif "vcd" not in prop:
                    reason = f"{prefix}.vcd is missing"
                else:
                    reason = _check_vcd(root, base, prop["vcd"], top, label, f"{prefix}.vcd", vcds, aliases)
            if reason is None:
                if backend == "native":
                    detail["trace"] = prop["trace"]
                    evidence_keys.append("trace")
                else:
                    row["vcd"] = prop["vcd"]
                    detail["vcd"] = prop["vcd"]
                    evidence_keys.append("vcd")
            else:
                issues.append(_issue("EVIDENCE_UNVERIFIED", reason))
                row["evidence"] = "unverified"
                detail["evidence"] = "unverified"
        else:
            for key in ("sample", "trace", "vcd"):
                if key in prop:
                    raise check.inconsistent(f"{prefix}.{key}", f"{label}: {state} has no witness, but {key} is given")
        if issues:
            row["issues"] = issues
            detail["issues"] = issues
        items.append(Item(row=row, detail=detail, evidence=tuple(evidence_keys)))

    _check_overall(status, seen_status, kinds, warnings)

    summary: dict[str, Any] = {
        "backend": backend,
        "top": top,
        "depth": depth,
        "result": {"path": source.rel, "sha256": source.sha256},
        "status": status,
        "assumptions": assumptions,
        "observedExitCode": None,
    }
    if backend == "native" and "first_illegal" in report:
        first = check.integer(report, "first_illegal")
        if status != "INCONSISTENT" or not 0 <= first < depth:
            raise check.inconsistent("first_illegal", f"first_illegal {first} does not fit status {status} and depth {depth}")
        summary["firstIllegal"] = first
    if backend == "informal" and "assumption_depth_raw" in report:
        raw = check.integer(report, "assumption_depth_raw")
        if not 0 <= raw < depth:
            raise check.inconsistent("assumption_depth_raw", f"assumption_depth_raw {raw} is outside 0..{depth - 1}")
        summary["assumptionDepthRaw"] = raw
    return Opened(kind="formal", summary=summary, views={"formal": items}, warnings=warnings,
                  sources=[Source(source.rel, source.sha256), *vcds], aliases=aliases)


def check_plan(opened: Opened, doc: Any, source: FileBytes) -> None:
    """Compare an explicit plan with this report. Keep the checker's own verdict (IO-03)."""
    plan = check.obj(doc, "")
    if check.text(plan, "schema") != PLAN_SCHEMA:
        raise ReaderError(UNSUPPORTED_SCHEMA, f"expected {PLAN_SCHEMA}", field="schema")
    if check.text(plan, "top") != opened.summary["top"]:
        raise check.inconsistent("top", "the plan and report name different tops")
    expected: set[tuple[str, str]] = set()
    labels: set[str] = set()

    def add(kind: str, label: str, field: str) -> None:
        if not label or label in labels:
            raise check.inconsistent(field, f"empty or duplicate plan label {label!r}")
        labels.add(label)
        expected.add((kind, label))

    for i, name in enumerate(check.strings(plan, "assumptions")):
        add("assume", name, f"assumptions[{i}]")
    targets = check.array(plan, "targets")
    if not targets:
        raise check.inconsistent("targets", "the plan has no assert or cover")
    for i, raw in enumerate(targets):
        field = f"targets[{i}]"
        target = check.obj(raw, field)
        kind = check.text(target, "kind", field)
        if kind not in ("assert", "cover"):
            raise check.inconsistent(f"{field}.kind", "a target must be an assert or cover")
        add(kind, check.text(target, "id", field), f"{field}.id")

    actual = {(item.row["kind"], item.row["id"]) for item in opened.views["formal"]}
    actual.update(("assume", label) for label in opened.summary["assumptions"])
    opened.summary["plan"] = {
        "path": source.rel, "sha256": source.sha256, "matches": expected == actual,
        "missing": [{"kind": k, "id": v} for k, v in sorted(expected - actual)],
        "extra": [{"kind": k, "id": v} for k, v in sorted(actual - expected)],
    }
    if expected != actual:
        opened.warnings.append(_issue("PLAN_MISMATCH", "The reported targets or assumptions differ from the plan."))
    opened.sources.append(Source(source.rel, source.sha256))


def _check_overall(status: str, states: list[str], kinds: list[str], warnings: list[dict[str, Any]]) -> None:
    """The overall verdict against the individual ones (IO-03, T28)."""
    if status not in OVERALL:
        warnings.append(_issue("UNKNOWN_STATUS", f"overall status {status!r} is not known; shown as written"))
        return
    failed = "FAILED" in states
    # An unknown individual status is never taken as success.
    undecided = any(s not in ("FAILED", "COVERED", "BOUNDED_SAFE") for s in states)
    asserts = "assert" in kinds
    if status == "INCONSISTENT":
        return
    problem = None
    if status == "FAILED" and not failed:
        problem = "overall FAILED without a FAILED property"
    elif status != "FAILED" and failed:
        problem = f"overall {status} with a FAILED property"
    elif status == "INCONCLUSIVE" and not undecided:
        problem = "overall INCONCLUSIVE, but every property is decided"
    elif status in ("COVERED", "BOUNDED_SAFE") and undecided:
        problem = f"overall {status} with an undecided property"
    elif status == "COVERED" and asserts:
        problem = "overall COVERED, but asserts were checked"
    elif status == "BOUNDED_SAFE" and not asserts:
        problem = "overall BOUNDED_SAFE, but no assert was checked"
    if problem:
        raise check.inconsistent("status", problem)
