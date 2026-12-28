"""Formal verification reports, schema ``kirimasim-formal/1`` (IO-03).

Both checkers write this schema: the InFormal fork (``backend=informal``) with VCD
references, and the native checker (``backend=native``) with inline traces. Structural
faults and contradictions quarantine the report. Faulty evidence marks only its item
"evidence unverified" and keeps the raw verdict and the other items.
"""

from __future__ import annotations

from typing import Any

from . import check, strictjson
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
TRACE_LIMIT = 512 * 1024  # Leave room for the other fields in a frame of 1 MiB.
# What the native checker writes. Apart from READS, these say what a verdict covers.
READS = ("memory", "literal", "last_writer", "before_start", "comparison", "held", "floating", "conflict",
         "read_before_change", "read_after_change", "glitch", "no_glitch", "call")
LISTED = ("skipped", "free", "stable", "combinational")
PLACED = ("unlabelled", "imported", "incomplete")
NATIVE = frozenset(("schema", "backend", "top", "depth", "assumptions", "properties", "status", "first_illegal", "stop_reason",
                    "clock", "clocks", "signals", "arrays", "interfaces", "large_memories", "budget", "versions",
                    "periods", "delays", *LISTED, *PLACED))
PROPERTY = frozenset(("id", "kind", "status", "reason", "checked_samples", "antecedent", "sample", "trace", "vcd", "reset_pulses",
                      "unknown_reads", "may_be_canceled", "balanced_clocks", "high_clocks", "simulation_ends"))
NESTED = {"reset_pulses": ("input", "before_sample", "moment", "bit"), "simulation_ends": ("call", "place", "sample"),
          "unknown_reads": (*READS, "sample", "moment", "bit", "function", "value", "argument", "combinational")}
EXPECTED_EXIT = {"BOUNDED_SAFE": 0, "COVERED": 0, "FAILED": 1, "INCONSISTENT": 2, "INCONCLUSIVE": 4}


def matches_request(request: dict[str, Any], report: dict[str, Any]) -> bool:
    """Check the four-argument checker's report before following any VCD references."""
    return is_int(report.get("depth")) and all(
        report.get(key) == request[key] for key in ("backend", "top", "depth"))


def _issue(code: str, message: str, **extra: Any) -> dict[str, Any]:
    return {"code": code, "message": message, **extra}


def _signal_table(report: dict[str, Any]) -> tuple[dict[str, Any] | None, str | None]:
    """The native checker's table of signals, written for vectors, and the reason it is unusable."""
    if "signals" not in report:
        return None, None
    if not isinstance(report["signals"], dict) or not report["signals"]:
        return None, "signals must be an object of signals"
    table = {}
    for name, raw in report["signals"].items():
        where = f"signals.{name}"
        if not isinstance(raw, dict):
            return None, f"{where} must be an object"
        width, left, right = (raw.get(key) for key in ("width", "left", "right"))
        if not (is_int(width) and is_int(left) and is_int(right) and max(abs(left), abs(right)) < 2**31
                and width == abs(left - right) + 1 and isinstance(raw.get("signed"), bool)):
            return None, f"{where} has no valid width, range and sign"
        table[name] = {"width": width, "left": left, "right": right, "signed": raw["signed"]}
        for key in ("kind", "storage", "part_of", "started_by"):
            if key in raw:
                if not isinstance(raw[key], str):
                    return None, f"{where}.{key} must be a string"
                table[name][key] = raw[key]
    return table, None


def _words(report: dict[str, Any], signals: dict[str, Any] | None) -> set[str]:
    """The words of large memories in the table. A trace has only those that its evidence uses."""
    large = report.get("large_memories")
    starts = tuple(f"{name}[" for name in large) if isinstance(large, dict) else ()
    return {name for name in signals or () if name.startswith(starts)}


def _check_trace(trace: Any, sample: int, field: str, signals: dict[str, Any] | None, words: set[str]) -> str | None:
    """The reason the native checker's trace is unusable, or None (IO-03)."""
    if not isinstance(trace, list):
        return f"{field} must be an array of rows"
    if len(trace) != sample + 1:
        return f"{field} has {len(trace)} rows; sample {sample} needs {sample + 1}"
    names = None if signals is None else set(signals)
    for index, row in enumerate(trace):
        where = f"{field}[{index}]"
        if not isinstance(row, dict) or not row:
            return f"{where} must be an object of signal values"
        if names is None:
            names = set(row)
        elif index == 0:
            names -= words - set(row)
        if set(row) != names:
            lost = sorted(names - set(row))
            added = sorted(set(row) - names)
            parts = []
            if lost:
                parts.append("loses " + ", ".join(lost))
            if added:
                parts.append("adds " + ", ".join(added))
            return f"{where} {' and '.join(parts)}; every row needs the same signals"
        for name, value in row.items():
            width = signals[name]["width"] if signals else 1
            # The design itself drives an inout port where it has a z. Without a table its kind is unknown.
            port = signals is None or signals[name].get("kind") == "inout"
            if width > 1:
                if not isinstance(value, str) or len(value) != width or value.strip("01z" if port else "01"):
                    return f"{where}.{name} must be a string of {width} binary digits"
            elif port and value == "z":
                continue
            elif not is_int(value) or value not in (0, 1):
                kind = "Boolean" if isinstance(value, bool) else repr(value)
                return f"{where}.{name} is {kind}; a signal of one bit has the integer 0 or 1"
    return None


def _camel(key: str) -> str:
    first, *rest = key.split("_")
    return first + "".join(word.capitalize() for word in rest)


def _names(value: Any) -> bool:
    return isinstance(value, list) and bool(value) and all(isinstance(name, str) and name for name in value)


def _moments(prop: dict[str, Any], sample: int, prefix: str) -> tuple[dict[str, Any], str | None]:
    """What the evidence needs besides the values at the samples, and the reason it is unusable."""
    out: dict[str, Any] = {}
    for key, at, names in (("reset_pulses", "before_sample", ("input",)), ("unknown_reads", "sample", READS)):
        if key not in prop:
            continue
        rows = []
        for index, raw in enumerate(prop[key] if isinstance(prop[key], list) else [None]):
            where = f"{prefix}.{key}[{index}]"
            named = [name for name in names if isinstance(raw, dict) and isinstance(raw.get(name), str)]
            if len(named) != 1 or not is_int(raw.get(at)) or not 0 <= raw[at] <= sample:
                return {}, f"{where} needs a name of a known kind and a sample up to {sample}"
            row = {_camel(named[0]): raw[named[0]], "sample": raw[at]}
            for number in ("moment", "bit"):
                if number in raw:
                    if not is_int(raw[number]) or raw[number] < 0:
                        return {}, f"{where}.{number} must be a number from 0"
                    row[number] = raw[number]
            if named == ["call"]:
                for text in ("function", "value", "argument"):
                    if isinstance(raw.get(text), str):
                        row[text] = raw[text]
                    elif text in raw or text != "argument":
                        return {}, f"{where}.{text} must be a string"
                if "combinational" in raw:
                    if raw["combinational"] is not True:
                        return {}, f"{where}.combinational must be true"
                    row["combinational"] = True
            rows.append(row)
        out[_camel(key)] = rows
    for key in ("may_be_canceled", "balanced_clocks"):
        if key in prop:
            if prop[key] is not True:
                return {}, f"{prefix}.{key} must be true"
            out[_camel(key)] = True
    if "high_clocks" in prop:
        if not _names(prop["high_clocks"]):
            return {}, f"{prefix}.high_clocks must be an array of names"
        out["highClocks"] = prop["high_clocks"]
    if "simulation_ends" in prop:
        end = prop["simulation_ends"]
        if (not isinstance(end, dict) or not all(isinstance(end.get(key), str) for key in ("call", "place"))
                or not is_int(end.get("sample")) or not 0 <= end["sample"] <= sample):
            return {}, f"{prefix}.simulation_ends needs a call, a place and a sample up to {sample}"
        out["simulationEnds"] = {key: end[key] for key in ("call", "place", "sample")}
    return out, None


def _conditions(report: dict[str, Any], warnings: list[dict[str, Any]]) -> dict[str, Any]:
    """What the verdicts of the native checker depend on besides the assumptions, and what they leave out.

    An entry that cannot be read is named in a warning, because without it a verdict seems to cover more.
    """
    out: dict[str, Any] = {}
    for key in (*LISTED, *PLACED, "periods", "delays"):
        if key not in report:
            continue
        value = report[key]
        if key in LISTED:
            valid = _names(value)
        elif key in PLACED:
            valid = isinstance(value, dict) and bool(value) and all(isinstance(text, str) for text in value.values())
        elif key == "periods":
            valid = isinstance(value, list) and bool(value) and all(
                isinstance(one, dict) and isinstance(one.get("clock"), str) and is_int(one.get("period")) and one["period"] > 0
                and is_int(one.get("phase", 0)) and 0 <= one.get("phase", 0) < one["period"] for one in value)
            if valid:
                value = [{name: one[name] for name in ("clock", "period", "phase") if name in one} for one in value]
        else:
            valid = isinstance(value, str)
        if valid:
            out[key] = value
        else:
            warnings.append(_issue("CONDITION_UNREADABLE", f"{key} has an unexpected form. "
                                   "The verdicts may cover less than it seems", field=key))
    if unknown := sorted(report.keys() - NATIVE):
        warnings.append(_issue("UNKNOWN_ENTRY", f"the report has entries that this version does not know: {', '.join(unknown)}. "
                               "They may limit what the verdicts cover", fields=unknown))
    return out


def _trace_size(trace: list[dict[str, Any]], signals: dict[str, Any] | None) -> int:
    """The bytes of a checked trace and of its table of signals in a response. All rows have the same size."""
    return len(trace) * (len(strictjson.dumps(trace[0]).encode()) + 1) + len(strictjson.dumps(signals).encode())


def _effort(raw: dict[str, Any]) -> dict[str, Any]:
    """How far a search went and why it ended."""
    return {**({"reason": raw["reason"]} if isinstance(raw.get("reason"), str) else {}),
            **({"checkedSamples": raw["checked_samples"]} if is_int(raw.get("checked_samples")) else {})}


def _search(prop: dict[str, Any], detail: dict[str, Any], issues: list[dict[str, Any]]) -> None:
    """Entries that the native checker writes on request. One with an unexpected form is not shown."""
    detail.update(_effort(prop))
    if "antecedent" not in prop:
        return
    raw = prop["antecedent"]
    status = raw.get("status") if isinstance(raw, dict) else None
    if isinstance(status, str):
        detail["antecedent"] = {"status": status, **({"sample": raw["sample"]} if is_int(raw.get("sample")) else _effort(raw))}
    # An assertion can also fail before its last sample, so only a bounded pass is in doubt.
    if prop.get("status") != "BOUNDED_SAFE" or status == "REACHED":
        return
    if status == "NOT_REACHED":
        issues.append(_issue("ANTECEDENT_NOT_REACHED",
                             "within the depth no legal path triggers this assertion and completes it, "
                             "so the verdict may have tested nothing"))
    else:
        issues.append(_issue("ANTECEDENT_UNDECIDED",
                             "the report does not say whether a legal path triggers this assertion and completes it, "
                             "so the verdict may have tested nothing"))


def _unknown(prop: dict[str, Any]) -> list[str]:
    """Entries of a target that the reader does not know. They may say what a verdict or its evidence leaves out."""
    found = prop.keys() - PROPERTY
    for key, known in NESTED.items():
        rows = prop.get(key)
        found |= {f"{key}.{name}" for row in (rows if isinstance(rows, list) else [rows]) if isinstance(row, dict)
                  for name in row.keys() - set(known)}
    return sorted(found)


def _clocks(report: dict[str, Any]) -> list[str] | None:
    """The clocks as the checker names them, or None if it does not name all of them in a known form.

    An empty list says that the design has no clock. Without an entry the clock is the rising edge of clk.
    """
    listed = report.get("clocks", [report["clock"]] if "clock" in report else None)
    if not isinstance(listed, list) or not all(isinstance(c, dict) and isinstance(c.get("name"), str)
                                               and c.get("edge") in ("posedge", "negedge") for c in listed):
        return None
    return [f"{c['edge']} {c['name']}" for c in listed]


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
    vcds.append(Source.from_file(file))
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
    signals, unusable = _signal_table(report) if backend == "native" else (None, None)
    words = _words(report, signals)
    conditions = _conditions(report, warnings) if backend == "native" else {}
    places = conditions.pop("unlabelled", {})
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
        if label in places:
            row["place"] = detail["place"] = places[label]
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
            moments: dict[str, Any] = {}
            if backend == "native":
                if "vcd" in prop:
                    reason = f"{prefix}.vcd: the native checker's evidence is an inline trace"
                elif "trace" not in prop:
                    reason = f"{prefix}.trace is missing"
                else:
                    reason = unusable or _check_trace(prop["trace"], sample, f"{prefix}.trace", signals, words)
                    if reason is None:
                        moments, reason = _moments(prop, sample, prefix)
            else:
                if "trace" in prop:
                    reason = f"{prefix}.trace: the fork's evidence is a VCD file"
                elif "vcd" not in prop:
                    reason = f"{prefix}.vcd is missing"
                else:
                    reason = _check_vcd(root, base, prop["vcd"], top, label, f"{prefix}.vcd", vcds, aliases)
            if reason is None:
                if backend == "native":
                    if _trace_size(prop["trace"], signals) > TRACE_LIMIT:
                        issues.append(_issue("TRACE_OMITTED", f"the trace is larger than {TRACE_LIMIT >> 10} KiB. "
                                             "Open the report as text to read it"))
                    else:
                        detail["trace"] = prop["trace"]
                        evidence_keys.append("trace")
                        if signals is not None:
                            detail["signals"] = signals
                    detail.update(moments)
                    evidence_keys += moments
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
        if backend == "native":
            _search(prop, detail, issues)
            if unknown := _unknown(prop):
                issues.append(_issue("UNKNOWN_ENTRY", f"this target has entries that this version does not know: {', '.join(unknown)}. "
                                     "They may limit what its verdict or its evidence says", fields=unknown))
        if issues:
            row["issues"] = issues
            detail["issues"] = issues
        items.append(Item(row=row, detail=detail, evidence=tuple(evidence_keys)))

    _check_overall(backend, status, seen_status, kinds, warnings)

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
    if backend == "native":
        if conditions:
            summary["conditions"] = conditions
        versions = report.get("versions")
        if isinstance(versions, dict) and all(isinstance(text, str) for text in versions.values()):
            summary["versions"] = versions
        if (clocks := _clocks(report)) is not None:
            summary["clocks"] = clocks
        if isinstance(report.get("stop_reason"), str):
            summary["stopReason"] = report["stop_reason"]
    if backend == "informal" and "assumption_depth_raw" in report:
        raw = check.integer(report, "assumption_depth_raw")
        if not 0 <= raw < depth:
            raise check.inconsistent("assumption_depth_raw", f"assumption_depth_raw {raw} is outside 0..{depth - 1}")
        summary["assumptionDepthRaw"] = raw
    return Opened(kind="formal", summary=summary, views={"formal": items}, warnings=warnings,
                  sources=[Source.from_file(source), *vcds], aliases=aliases)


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
    opened.sources.append(Source.from_file(source))


def _check_overall(backend: str, status: str, states: list[str], kinds: list[str], warnings: list[dict[str, Any]]) -> None:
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
    elif status == "INCONCLUSIVE" and not undecided and backend == "native":
        # This checker also looks for a path of the full depth, and that search can end after the last target is decided.
        warnings.append(_issue("LEGAL_PATH_UNDECIDED", "every target is decided, but the checker did not find out whether the "
                               "assumptions allow a path of the full depth"))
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
