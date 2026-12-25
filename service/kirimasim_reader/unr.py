"""The run directories of ``kirimasim-unr``: ``scan`` for U0 and ``analyze`` for U1 (IO-04).

``report.json`` alone is never judged complete. The checks run in the order of the
figure in the interfaces: completion record, manifest, hashes, contents, exit code.
Incomplete and inconsistent outputs raise ``ReaderError`` and are never merged.
In ``analyze`` the verdicts are the publisher's. A replay that cannot be confirmed marks only
its point, and the point then keeps the sample number without a time (MAP-03).
"""

from __future__ import annotations

import os
from collections import Counter
from typing import Any

from . import check, strictjson
from .errors import INCOMPLETE, INTEGRITY_ERROR, INVALID_INPUT, UNSUPPORTED_SCHEMA, ReaderError
from .model import Item, Opened, Source
from .paths import FileBytes, Root, is_child_path
from .replay import Evidence
from .strictjson import is_int, is_u64

MANIFEST = "kirimasim-unr.manifest/1"
OUTPUTS = {
    "points.json": "kirimasim-unr.points/1",
    "report.json": "kirimasim-unr.report/1",
    "review-candidates.json": "kirimasim-unr.review/1",
}
SCHEMAS = set(OUTPUTS.values()) | {MANIFEST}
CLASSES = ("HIT", "MISS", "NO_ATTEMPT", "UNSUPPORTED", "MAPPING_ERROR")
VERDICTS = ("REACHABLE", "UNREACHABLE", "INCONCLUSIVE", "INCONSISTENT", "UNSUPPORTED", "DISAGREEMENT",
            "ERROR", "NOT_RUN", "MAPPING_ERROR")
COMMANDS = ("scan", "analyze")
# The exit code of each verdict in analyze, worst last. A notice about another checker can only raise it.
PRIORITY = (0, 4, 2, 3)
VERDICT_EXIT = {"REACHABLE": 0, "INCONCLUSIVE": 4, "UNSUPPORTED": 4, "INCONSISTENT": 2, "MAPPING_ERROR": 2,
                "DISAGREEMENT": 3, "ERROR": 3}
# Points of --code-coverage. They have a count instead of attempts, and an ordinal and arm instead of a label.
CODE_KINDS = ("line", "branch", "toggle", "expression", "fsm")
COUNTERS = {"cover-sequence": ("attempts", "matches"), **dict.fromkeys(CODE_KINDS, ("count",))}
BACKEND_FIELDS = ("status", "depth", "sample", "witness", "reason", "checked_samples")


def _bad(rel: str, field: str, message: str) -> ReaderError:
    return ReaderError(INTEGRITY_ERROR, message, path=rel, field=field)


def _schema(doc: Any, rel: str, expected: str) -> dict[str, Any]:
    obj = check.obj(doc, "")
    found = obj.get("schema")
    if found != expected:
        if isinstance(found, str) and found.split("/")[0] == expected.split("/")[0]:
            raise ReaderError(UNSUPPORTED_SCHEMA, f"{rel}: schema {found} is not supported ({expected} is)",
                              path=rel, field="schema")
        raise _bad(rel, "schema", f"{rel}: schema must be {expected}, not {found!r}")
    return obj


def _expected_verdict(scan: str, point_reason: Any, command: str = "scan") -> tuple[str, Any]:
    if scan in ("HIT", "MISS"):
        return "NOT_RUN", "SCAN_ONLY" if command == "scan" else "ALREADY_HIT"
    if scan == "NO_ATTEMPT":
        return "NOT_RUN", "NO_ATTEMPT"
    if scan == "UNSUPPORTED":
        return "UNSUPPORTED", point_reason or "UNSUPPORTED"
    return "MAPPING_ERROR", point_reason or "MAPPING_ERROR"


def expected_exit(classes: set[str]) -> int:
    """2 if any MAPPING_ERROR, else 4 if any NO_ATTEMPT or UNSUPPORTED, else 0."""
    if "MAPPING_ERROR" in classes:
        return 2
    if classes & {"NO_ATTEMPT", "UNSUPPORTED"}:
        return 4
    return 0


def analyze_exits(rows: list[tuple[str, str, bool]]) -> tuple[int, ...]:
    """The exit codes that fit the points of analyze, each as scan class, verdict and notices."""
    codes = [VERDICT_EXIT.get(verdict, 4 if scan == "NO_ATTEMPT" else 0) for scan, verdict, _ in rows]
    worst = max((PRIORITY.index(code) for code in codes), default=0)
    return PRIORITY[worst:] if any(notices for _, _, notices in rows) else PRIORITY[worst:worst + 1]


def _backends(result: dict[str, Any], prefix: str) -> dict[str, dict[str, Any]]:
    """What each checker said about a point, without the evidence paths."""
    out = {}
    for name, raw in check.obj(check.member(result, "backends", prefix), f"{prefix}.backends").items():
        record = check.obj(raw, f"{prefix}.backends.{name}")
        out[name] = {k: record[k] for k in BACKEND_FIELDS if isinstance(record.get(k), (str, int))}
    return out


def read(directory: str, root: Root, max_depth: int, manifest_file: FileBytes | None = None) -> Opened:
    """Open a run directory of scan or analyze, given as a real path inside the root."""
    dir_rel = root.rel(directory)

    def rel(name: str) -> str:
        return name if dir_rel == "." else f"{dir_rel}/{name}"

    # 1. The completion record.
    aliases: dict[str, str] = {}
    if manifest_file is None:
        manifest_real = root.resolve("manifest.json", base=directory, aliases=aliases)
        if os.path.dirname(manifest_real) != directory:
            raise _bad(rel("manifest.json"), "path", "manifest.json is not directly in the run directory")
        manifest_file = root.read(manifest_real, missing=INCOMPLETE)
    try:
        manifest = check.obj(strictjson.loads(manifest_file.data, max_depth=max_depth), "")
    except ReaderError as exc:
        raise exc.at(manifest_file.rel)
    complete = manifest.get("complete")
    if complete is not True:
        raise ReaderError(INCOMPLETE, f"{manifest_file.rel} does not record complete=true", path=manifest_file.rel,
                          field="complete", retryable=complete is False)

    # 2. The manifest.
    try:
        _schema(manifest, manifest_file.rel, MANIFEST)
        command = check.text(manifest, "command")
        if command not in COMMANDS:
            raise _bad(manifest_file.rel, "command", f"command is {command!r}; the reader knows scan and analyze")
        manifest_exit = check.integer(manifest, "exit_code")
        outputs = check.array(manifest, "outputs")
        listed: dict[str, str] = {}
        for index, raw in enumerate(outputs):
            prefix = f"outputs[{index}]"
            entry = check.obj(raw, prefix)
            name = check.text(entry, "path", prefix)
            digest = check.text(entry, "sha256", prefix)
            if name not in OUTPUTS and (command == "scan" or not is_child_path(name)):
                raise _bad(manifest_file.rel, f"{prefix}.path",
                           f"{name!r} is not one of the three outputs, directly in the directory" if command == "scan"
                           else f"{name!r} is not a path inside the directory")
            if name in listed:
                raise _bad(manifest_file.rel, f"{prefix}.path", f"{name} is listed twice")
            listed[name] = digest
        missing = sorted(set(OUTPUTS) - set(listed))
        if missing:
            raise _bad(manifest_file.rel, "outputs", "outputs does not list " + ", ".join(missing))
        inputs = []
        for index, raw in enumerate(check.array(manifest, "inputs")):
            prefix = f"inputs[{index}]"
            entry = check.obj(raw, prefix)
            inputs.append({"role": check.text(entry, "role", prefix), "path": check.text(entry, "path", prefix),
                           "sha256": check.text(entry, "sha256", prefix)})
    except ReaderError as exc:
        raise exc.at(manifest_file.rel)

    # 3. The hashes: parse exactly the bytes whose digest matched.
    files: dict[str, FileBytes] = {}
    docs: dict[str, dict[str, Any]] = {}
    for name, schema in OUTPUTS.items():
        real = root.resolve(name, base=directory, field=f"outputs.{name}", aliases=aliases)
        if os.path.dirname(real) != directory:
            raise _bad(rel(name), "path", f"{name} is not directly in the run directory")
        file = root.read(real, missing=INTEGRITY_ERROR)
        if file.sha256 != listed[name]:
            raise _bad(file.rel, "sha256", f"{name} does not match the SHA-256 in manifest.json")
        files[name] = file
    for name, schema in OUTPUTS.items():
        try:
            docs[name] = _schema(strictjson.loads(files[name].data, max_depth=max_depth), files[name].rel, schema)
        except ReaderError as exc:
            raise exc.at(files[name].rel)

    # 4. The contents.
    points_rel, report_rel, review_rel = (files[n].rel for n in OUTPUTS)
    try:
        points = check.array(docs["points.json"], "points")
    except ReaderError as exc:
        raise exc.at(points_rel)
    report = docs["report.json"]
    try:
        mode = check.text(report, "mode")
        if mode != command:
            raise _bad(report_rel, "mode", f"mode is {mode!r}, but the manifest records {command}")
        report_exit = check.integer(report, "exit_code")
        selected = check.integer(report, "selected")
        results = check.array(report, "results")
        scan_counts = check.obj(check.member(report, "scan_counts"), "scan_counts")
        verdict_counts = check.obj(check.member(report, "verdict_counts"), "verdict_counts")
    except ReaderError as exc:
        raise exc.at(report_rel)
    try:
        candidates = check.array(docs["review-candidates.json"], "candidates")
    except ReaderError as exc:
        raise exc.at(review_rel)
    if candidates and command == "scan":
        raise _bad(review_rel, "candidates", "U0 has no review candidates; candidates must be empty")
    if candidates or any(isinstance(row, dict) and row.get("verdict") == "UNREACHABLE" for row in results):
        # Without its conditions and grounds, an unreachability proof would look like an approval (V4).
        raise ReaderError(UNSUPPORTED_SCHEMA, "this output contains unreachability proofs, which the reader does not "
                          "show yet", path=review_rel if candidates else report_rel)
    warnings_early: list[dict[str, Any]] = []

    # Provenance for UI-09. A role given more than once is left out rather than one of them chosen,
    # so the comparison shows the grounds as missing.
    roles = Counter(e["role"] for e in inputs)
    provenance_inputs = {e["role"]: e["sha256"] for e in inputs if e["role"] in ("result", "coverage") and roles[e["role"]] == 1}
    for role in ("result", "coverage"):
        if roles[role] > 1:
            warnings_early.append({"code": "AMBIGUOUS_INPUT", "message": f"the manifest lists {roles[role]} {role} inputs; "
                                   "the provenance of the points is not confirmed", "source": "kirimasim-vscode"})
    simulation_record = report.get("simulation")
    if simulation_record is not None and not isinstance(simulation_record, dict):
        raise ReaderError(INVALID_INPUT, "simulation must be an object", path=report_rel, field="simulation")
    design = (simulation_record or {}).get("design")

    by_id: dict[str, tuple[int, dict[str, Any]]] = {}
    for index, raw in enumerate(results):
        prefix = f"results[{index}]"
        try:
            row = check.obj(raw, prefix)
            rid = check.text(row, "id", prefix)
        except ReaderError as exc:
            raise exc.at(report_rel)
        if rid in by_id:
            raise _bad(report_rel, f"{prefix}.id", f"result {rid} appears twice")
        by_id[rid] = (index, row)

    duts = [e["sha256"] for e in inputs if e["role"] == "formal-source"]
    evidence = Evidence(directory, root, max_depth, listed, duts[0] if len(duts) == 1 else None)
    items: list[Item] = []
    outcomes: list[tuple[str, str, bool]] = []
    scans: Counter[str] = Counter()
    verdicts: Counter[str] = Counter()
    seen: set[str] = set()
    for index, raw in enumerate(points):
        prefix = f"points[{index}]"
        try:
            point = check.obj(raw, prefix)
            pid = check.text(point, "id", prefix)
            kind = check.text(point, "kind", prefix)
            name = check.text(point, "name", prefix)
            code = kind in CODE_KINDS
            label = None if code and point.get("label") is None else check.text(point, "label", prefix, optional=True, empty=True)
            place = {"instance": name, "ordinal": check.counter(point, "ordinal", prefix),
                     "arm": check.text(point, "arm", prefix, empty=True)} if code else {}
            if isinstance(point.get("source_name"), str):
                place["sourceFile"] = point["source_name"]
            scan = check.text(point, "scan", prefix)
            point_reason = point.get("reason")
            if point_reason is not None and not isinstance(point_reason, str):
                raise check.wrong_type(f"{prefix}.reason", "a string or null", point_reason)
            message = point.get("message") if isinstance(point.get("message"), str) else None
            src = check.obj(check.member(point, "source", prefix), f"{prefix}.source")
            plan_source = check.source_triple(src.get("plan"), f"{prefix}.source.plan", nullable=True)
            cov_source = check.source_triple(src.get("coverage"), f"{prefix}.source.coverage", nullable=True)
            raw_counters = check.member(point, "counters", prefix)
            counters = None
            if raw_counters is not None:
                c = check.obj(raw_counters, f"{prefix}.counters")
                names = COUNTERS.get(kind, ("attempts", "successes", "vacuous"))
                counters = {k: check.counter(c, k, f"{prefix}.counters") for k in names}
            point_warnings = check.array(point, "warnings", prefix)
            keys = {k: point.get(k) for k in ("point_key", "model_key", "run_key")}
        except ReaderError as exc:
            raise exc.at(points_rel)
        if pid in seen:
            raise _bad(points_rel, f"{prefix}.id", f"point {pid} appears twice")
        seen.add(pid)
        if scan not in CLASSES:
            raise _bad(points_rel, f"{prefix}.scan", f"{pid}: scan class {scan!r} is not known")
        if pid not in by_id:
            raise _bad(report_rel, "results", f"point {pid} has no row in results")
        rindex, result = by_id[pid]
        rprefix = f"results[{rindex}]"
        try:
            r_scan = check.text(result, "scan", rprefix)
            verdict = check.text(result, "verdict", rprefix)
            reason = check.text(result, "reason", rprefix)
            result_warnings = check.strings(result, "warnings", rprefix, optional=True) or []
            backends = _backends(result, rprefix) if command == "analyze" else {}
            # The cover that kirimasim-unr adds to a copy of the DUT to search for a code point.
            target = result.get("generated_target") if code else None
            target = None if target is None else {k: check.text(check.obj(target, f"{rprefix}.generated_target"), k,
                                                                f"{rprefix}.generated_target")
                                                  for k in ("label", "condition")}
            notices = check.array(result, "notices", rprefix, optional=True) or []
        except ReaderError as exc:
            raise exc.at(report_rel)
        if r_scan != scan:
            raise _bad(report_rel, f"{rprefix}.scan", f"{pid}: scan is {r_scan} in report.json but {scan} in points.json")
        if command == "analyze" and scan == "MISS":
            if verdict not in VERDICT_EXIT:
                raise _bad(report_rel, f"{rprefix}.verdict", f"{pid}: analyze cannot leave a MISS as {verdict}")
            if verdict == "REACHABLE" and all(b.get("witness") != "REPLAYED" for b in backends.values()):
                raise _bad(report_rel, f"{rprefix}.backends", f"{pid}: REACHABLE needs a replayed witness")
        elif (verdict, reason) != (expected := _expected_verdict(scan, point_reason, command)):
            raise _bad(report_rel, f"{rprefix}.verdict",
                       f"{pid}: {scan} must have verdict and reason {expected}, not {(verdict, reason)}")
        outcomes.append((scan, verdict, bool(notices)))
        if code and (scan == "NO_ATTEMPT" or (scan in ("HIT", "MISS")) != (counters is not None)):
            raise _bad(points_rel, f"{prefix}.counters", f"{pid}: {scan} does not fit a {kind} point "
                       f"{'without' if counters is None else 'with'} a count")
        if not code and scan in ("HIT", "MISS", "NO_ATTEMPT") and (kind != "cover-property" or counters is None):
            raise _bad(points_rel, f"{prefix}.counters", f"{pid}: {scan} needs cover-property counters")
        if counters is not None and kind == "cover-sequence":
            # U0 records a matching sequence's counts even though reachability is unsupported.
            if counters["attempts"] == "0" and counters["matches"] != "0":
                raise _bad(points_rel, f"{prefix}.counters", f"{pid}: matches without attempts")
        elif code and counters is not None:
            if (scan == "HIT") != (counters["count"] != "0"):
                raise _bad(points_rel, f"{prefix}.counters", f"{pid}: {scan} does not fit the count {counters['count']}")
        elif counters is not None:
            attempts, successes, vacuous = (int(counters[k]) for k in ("attempts", "successes", "vacuous"))
            wrong = None
            if successes + vacuous > attempts:
                wrong = "successes and vacuous exceed attempts"
            elif scan == "HIT" and successes == 0:
                wrong = "HIT needs at least one non-vacuous success"
            elif scan == "MISS" and (attempts == 0 or successes > 0):
                wrong = "MISS needs attempts and no non-vacuous success"
            elif scan == "NO_ATTEMPT" and attempts != 0:
                wrong = "NO_ATTEMPT needs zero attempts"
            if wrong:
                raise _bad(points_rel, f"{prefix}.counters", f"{pid}: {wrong}")
        scans[scan] += 1
        verdicts[verdict] += 1
        issues = []
        if scan == "MISS" and counters is not None and counters.get("vacuous", "0") != "0":
            issues.append({"code": "VACUOUS_SUCCESSES_ONLY",
                           "message": f"{name} succeeded only vacuously ({counters['vacuous']} times)"})
        # points.json has warning objects; report.json repeats their codes.
        codes = {issue["code"] for issue in issues}
        for wi, warning in enumerate(point_warnings):
            where = f"{prefix}.warnings[{wi}]"
            try:
                code = check.text(check.obj(warning, where), "code", where)
            except ReaderError as exc:
                raise exc.at(points_rel)
            if code not in codes:
                note = warning.get("message")
                if code == "SOURCE_FILE_NUMBER_CHANGED" and plan_source and cov_source:
                    note = f"file number {plan_source[0]} in the plan, {cov_source[0]} in the coverage"
                issues.append({"code": code, "message": note if isinstance(note, str) else name})
                codes.add(code)
        for code in dict.fromkeys(result_warnings):
            if code not in codes:
                issues.append({"code": code, "message": name})
        replays = []
        for backend, answer in backends.items():
            if answer.get("witness") != "REPLAYED":
                continue
            where = f"{rprefix}.backends.{backend}"
            try:
                replays.append(evidence.replay(target["label"] if target else label, keys["run_key"], backend,
                                               result["backends"][backend], where, code=code))
            except ReaderError as exc:
                issues.append({"code": "REPLAY_UNVERIFIED", "message": f"{backend}: {exc.message}"})
        listed_row: dict[str, Any] = {"id": pid, "kind": kind, "name": name, "label": label, "scan": scan,
                                      "verdict": verdict, "reason": reason, "pointReason": point_reason,
                                      "source": {"plan": plan_source, "coverage": cov_source},
                                      "counters": counters, **place}
        if replays:
            listed_row["replays"] = [{k: r[k] for k in ("backend", "sample", "time")} for r in replays]
        if issues:
            listed_row["issues"] = issues
        detail = {"origin": f"{points_rel}#{prefix}", **listed_row, "message": message,
                  "warnings": point_warnings, "resultWarnings": result_warnings, **keys,
                  "provenance": {"inputs": provenance_inputs, "design": design}}
        if command == "analyze":
            answer_text = result.get("message")
            if target:
                detail["target"] = target
            detail.update(backends=backends, notices=notices,
                          message=answer_text if isinstance(answer_text, str) else message)
        if replays:
            detail["replays"] = replays
        items.append(Item(row=listed_row, detail=detail, evidence=("replays",) if replays else ()))

    extra = sorted(set(by_id) - seen)
    if extra:
        raise _bad(report_rel, "results", "results has rows without a point: " + ", ".join(extra))
    if selected != len(items):
        raise _bad(report_rel, "selected", f"selected is {selected}, but there are {len(items)} points")
    for table, names, counted, what in (("scan_counts", CLASSES, scans, "points"),
                                        ("verdict_counts", VERDICTS, verdicts, "results")):
        given_table = scan_counts if table == "scan_counts" else verdict_counts
        unknown = sorted(set(given_table) - set(names))
        if unknown:
            raise _bad(report_rel, f"{table}.{unknown[0]}", f"{table} has a class U0 does not write: {', '.join(unknown)}")
        for name in names:
            given = given_table.get(name)
            # True == 1 and 1.0 == 1 in Python, so the type is checked as well (IO-01).
            if not is_int(given) or given != counted[name]:
                raise _bad(report_rel, f"{table}.{name}", f"{table}.{name} is {given!r}; the {what} give {counted[name]}")

    # 5. The exit code.
    exits = (expected_exit(set(scans)),) if command == "scan" else analyze_exits(outcomes)
    if manifest_exit not in exits:
        raise _bad(manifest_file.rel, "exit_code",
                   f"exit_code is {manifest_exit}; the points give {' or '.join(map(str, exits))}")
    if report_exit != manifest_exit:
        raise _bad(report_rel, "exit_code", f"exit_code is {report_exit}, but {manifest_exit} in manifest.json")

    warnings = list(warnings_early)
    for w in report.get("warnings", []) if isinstance(report.get("warnings"), list) else []:
        if isinstance(w, dict) and isinstance(w.get("code"), str):
            warnings.append({"code": w["code"], "message": w.get("message") if isinstance(w.get("message"), str) else w["code"],
                             "source": "kirimasim-unr"})
    sim = report.get("simulation") if isinstance(report.get("simulation"), dict) else {}
    tool = manifest.get("tool") if isinstance(manifest.get("tool"), dict) else {}
    summary = {
        "mode": command,
        "result": {"path": manifest_file.rel, "sha256": manifest_file.sha256},
        "exitCode": manifest_exit,
        "observedExitCode": None,
        "selected": selected,
        "scanCounts": {k: scans[k] for k in CLASSES},
        "verdictCounts": {k: verdicts[k] for k in VERDICTS},
        "candidates": 0,
        "tool": {k: tool[k] for k in ("name", "version") if isinstance(tool.get(k), str)},
        "inputs": inputs,
        "simulation": {k: (str(sim[k]) if k == "seed" and is_u64(sim[k]) else sim[k])
                       for k in ("seed", "options", "plusargs", "end_reason", "design") if k in sim},
        "files": [manifest_file.rel, points_rel, report_rel, review_rel, *evidence.sources],
    }
    sources = [Source.from_file(manifest_file), *(Source.from_file(f) for f in files.values()),
               *evidence.sources.values()]
    return Opened(kind="unr", summary=summary, views={"unr": items}, warnings=warnings, sources=sources, aliases=aliases)
