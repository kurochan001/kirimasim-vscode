"""The directory that ``dv.py regress`` of kirimasim-uvm-template writes (IO-06).

``summary.json`` adds up to three regressions of kirimasim-regress. Each part is read by the reader
of a single regression, and its rows are the evidence. The summary is shown as written, compared with
the parts and never used to correct them.
"""

from __future__ import annotations

import hashlib
import os
import re
from collections import Counter
from collections.abc import Callable
from typing import Any

from . import check as c, regression, strictjson
from .errors import INCOMPLETE, INVALID_INPUT, STALE_REFERENCE, UNSUPPORTED_SCHEMA, ReaderError
from .model import Opened, Source
from .paths import FileBytes, Root
from .records import RERUN_ENVIRONMENT

SCHEMA = "kirimasim-uvm-template.regression/1"
RUN_SCHEMA = "kirimasim-uvm-template.run/1"
SUMMARY = "summary.json"
RUN = "run.json"
PARTS = ("sim", "evidence", "formal")
MAX_PARTS = 16
MAX_FIGURES = 200
MAX_LOOKS = 100  # Attempts in which a rerun looks for run.json
FIGURES = {"simulations": "simulations", "formal": "formal", "coverage": "coverage", "sync_random": "syncRandom"}
NAME = re.compile("[A-Za-z0-9][A-Za-z0-9_-]{0,63}")
Record = dict[str, Any]


def parts_digest(hashes: dict[str, str]) -> str:
    """One hash for the files of all parts: that of their lines ``<sha256>  <name>``, sorted by name."""
    return hashlib.sha256("".join(f"{hashes[name]}  {name}\n" for name in sorted(hashes)).encode()).hexdigest()


def _texts(o: Record, key: str) -> dict[str, str]:
    found = c.obj(c.member(o, key), key)
    return {name: c.text(found, name, key, empty=True) for name in found}


def _summary(doc: Record) -> tuple[Record, dict[str, Record]]:
    if (schema := c.text(doc, "schema")) != SCHEMA:
        raise ReaderError(UNSUPPORTED_SCHEMA, f"schema {schema!r} is no regression ({SCHEMA} is)", field="schema")
    source = c.obj(c.member(doc, "source"), "source")
    commit, changed = c.member(source, "commit", "source"), c.member(source, "changed", "source")
    shown = {"run": c.text(doc, "run"), "date": c.text(doc, "date"),
             "commit": None if commit is None else c.text(source, "commit", "source"),
             "changed": None if changed is None else c.boolean(source, "changed", "source"),
             "tools": _texts(doc, "tools"), "masterSeed": c.counter(doc, "master_seed", nullable=True),
             "partial": c.boolean(doc, "partial"), "items": _texts(doc, "items")}
    recorded: dict[str, Record] = {}
    parts = c.obj(c.member(doc, "parts"), "parts")
    if len(parts) > MAX_PARTS:
        raise c.inconsistent("parts", f"expected at most {MAX_PARTS} parts")
    for name, raw in parts.items():
        at = c.join("parts", name)
        if not NAME.fullmatch(name):
            raise c.inconsistent("parts", "a part must be the plain name of a directory")
        part = c.obj(raw, at)
        results = c.obj(c.member(part, "results", at), at + ".results")
        recorded[name] = {"tags": c.strings(part, "tags", at), "start": c.text(part, "start", at),
                          "end": c.text(part, "end", at), "jobs": int(c.counter(part, "jobs", at)),
                          "results": {k: int(c.counter(results, k, at + ".results")) for k in results}}
    return shown, recorded


def _counts(value: Any, field: str) -> dict[str, int]:
    found = c.obj(value, field)
    return {name: int(c.counter(found, name, field)) for name in found}


def _simulations(value: Any, field: str) -> Record:
    found = {name: int(c.counter(c.obj(value, field), name, field)) for name in ("runs", "passed")}
    if found["passed"] > found["runs"]:
        raise c.inconsistent(field, "more simulations passed than ran")
    return found


def _formal(value: Any, field: str) -> Record:
    return {kind: _counts(found, c.join(field, kind)) for kind, found in c.obj(value, field).items()}


def _coverage(value: Any, field: str) -> Record:
    """For each build the number of runs, and [reached, all] for each kind of point."""
    builds: Record = {}
    for name, raw in c.obj(value, field).items():
        at = c.join(field, name)
        build = c.obj(raw, at)
        shares: dict[str, list[int]] = {}
        for kind in build:
            if kind == "runs":
                continue
            place = c.join(at, kind)
            pair = c.array(build, kind, at)
            if len(pair) != 2 or not all(strictjson.is_int(n) for n in pair) or not 0 <= pair[0] <= pair[1]:
                raise c.inconsistent(place, "expected the points reached and all points")
            shares[kind] = pair
        builds[name] = {"runs": int(c.counter(build, "runs", at)), "shares": shares}
    return builds


def _sync_random(value: Any, field: str) -> Record:
    """The simulations with ``--sync-random``, and those of them that told the depths of their synchronizers."""
    found = {name: int(c.counter(c.obj(value, field), name, field)) for name in ("requested", "active")}
    if found["active"] > found["requested"]:
        raise c.inconsistent(field, "more simulations reported depths than were asked to")
    return found


def _figures(doc: Record) -> tuple[Record, list[Record]]:
    """Numbers that no row of a part repeats. A malformed one is left out, and the results still open."""
    shown: Record = {}
    warnings: list[Record] = []
    for (key, name), read_figure in zip(FIGURES.items(), (_simulations, _formal, _coverage, _sync_random), strict=True):
        if key not in doc:
            continue
        try:
            found = read_figure(doc[key], key)
            # Only a build has shares of its own. A status of a checker could have the same name.
            nested = [v["shares"] if name == "coverage" else v for v in found.values() if isinstance(v, dict)]
            if len(found) > MAX_FIGURES or any(len(v) > MAX_FIGURES for v in nested):
                raise c.inconsistent(key, f"more than {MAX_FIGURES} entries")
            shown[name] = found
        except ReaderError as exc:
            warnings.append({"code": "FIGURE_OMITTED", "field": key, "message": f"{SUMMARY}: {exc.message}"})
    return shown, warnings


def _failed_runs(doc: Record) -> tuple[dict[tuple[str, ...], list[Record]], list[Record]]:
    """The simulations that failed in each failed job, by part, item, test and seed. A job can hold several."""
    found: dict[tuple[str, ...], list[Record]] = {}
    if "failures" not in doc:
        return found, []
    try:
        for index, raw in enumerate(c.array(doc, "failures")):
            at = f"failures[{index}]"
            failure = c.obj(raw, at)
            key = (c.text(failure, "part", at), c.text(failure, "item", at), c.text(failure, "test", at),
                   str(c.counter(failure, "seed", at, nullable=True)))
            runs = []
            for place, entry in enumerate(c.array(failure, "runs", at)):
                run = c.obj(entry, f"{at}.runs[{place}]")
                runs.append({name: c.text(run, name, f"{at}.runs[{place}]", empty=True) for name in ("run", "reason", "again")})
            if len(runs) > MAX_FIGURES:
                raise c.inconsistent(f"{at}.runs", f"more than {MAX_FIGURES} entries")
            if runs:
                found[key] = runs
    except ReaderError as exc:
        return {}, [{"code": "FIGURE_OMITTED", "field": "failures", "message": f"{SUMMARY}: {exc.message}"}]
    return found, []


def _part(directory: str, root: Root, depth: int) -> tuple[Opened, Record]:
    """A single regression and its metadata, which holds more than that reader shows."""
    path = os.path.join(directory, regression.META)
    file = root.read(path, field=regression.META, missing=INCOMPLETE)
    try:
        doc = c.obj(strictjson.loads(file.data, max_depth=depth), "")
    except ReaderError as exc:
        raise exc.at(file.rel)
    return regression.read(directory, root, depth, metadata=(file, doc)), doc


def _tally(counts: dict[str, int]) -> str:
    return ", ".join(f"{number} {name}" for name, number in sorted(counts.items()) if number) or "none"


def _differences(name: str, recorded: Record, opened: Opened, doc: Record) -> list[Record]:
    """Facts that the summary repeats. A part with rejected lines cannot be counted.

    A failed job that ran again for its waveforms (``dv.py regress --wave-rerun``) counts once, with its first result.
    """
    jobs = [item for item in opened.views["regression"] if not item.row["wave"]]
    found = {"tags": opened.summary["selection"]["tags"], "start": doc.get("start"), "end": doc.get("end")}
    if not opened.summary["rejected"]:
        found |= {"jobs": len(jobs), "results": dict(Counter(item.row["class"] for item in jobs))}
    out = []
    for field, value in found.items():
        written = recorded[field]
        if written == value or (field == "results" and _tally(written) == _tally(value)):
            continue
        texts = [_tally(v) if field == "results" else ", ".join(v) if field == "tags" else str(v) for v in (written, value)]
        out.append({"code": "SUMMARY_MISMATCH", "part": name, "field": field, "recorded": texts[0], "found": texts[1],
                    "message": f"{SUMMARY} and {name} disagree on {field}: {texts[0]} and {texts[1]}"})
    return out


def _run_records(root: Root, item: regression.Attempt) -> list[str]:
    """Where the runner of the template puts run.json: in out/, or in out/<test>/ if the job holds several tests."""
    out = os.path.join(root.real, os.path.dirname(item.row["logPath"]), "out")
    try:
        names, _ = root.names(out, limit=MAX_FIGURES)
    except (OSError, ReaderError):
        return []  # Not there, or a link that another runner made
    return [os.path.join(out, name) for name in names if os.path.basename(name) == RUN and name.count("/") < 2]


def environment(root: Root, opened: Opened, test: str, read_file: Callable[..., FileBytes]) -> dict[str, str]:
    """The options of ``dv.py regress`` that its jobs get only through their environment.

    A rerun without them would test another UVM or other synchronizers. All jobs of a part have the same ones, so one
    record of a simulation is enough. The attempts of the test come first, because a stopped simulation has no record.
    """
    rows = sorted((item for item in opened.views["regression"] if item.row["kind"] == "test" and "logPath" in item.row),
                  key=lambda item: item.row["test"] != test)
    for path in (path for item in rows[:MAX_LOOKS] for path in _run_records(root, item)):
        try:
            run = strictjson.loads(read_file(path, field=RUN).data)
        except ReaderError:
            continue
        if not isinstance(run, dict) or run.get("schema") != RUN_SCHEMA or "uvm" not in run:
            continue  # Of another script, or of a template without these options
        try:
            found = {"DV_UVM": c.text(run, "uvm"), "DV_SYNC_RANDOM": str(int(c.boolean(run, "sync_random")))}
        except ReaderError as exc:
            raise exc.at(root.rel(path))
        if found["DV_SYNC_RANDOM"] == "1" and "masterSeed" in opened.summary:
            found["DV_SYNC_MASTER_SEED"] = opened.summary["masterSeed"]  # For the tests without a seed
        for name, value in found.items():
            if not RERUN_ENVIRONMENT[name].fullmatch(value):
                raise ReaderError(INVALID_INPUT, f"{root.rel(path)} has no usable value for {name}", path=root.rel(path), field=name)
        return found
    return {}


def read(directory: str, root: Root, depth: int, *, summary: tuple[FileBytes, Record] | None = None) -> Opened:
    path = os.path.join(directory, SUMMARY)
    try:
        if summary is None:
            file = root.read(path, field=SUMMARY, missing=INCOMPLETE)
            doc = c.obj(strictjson.loads(file.data, max_depth=depth), "")
        else:
            file, doc = summary
        shown, recorded = _summary(doc)
        figures, omitted = _figures(doc)
        failed_runs, unreadable = _failed_runs(doc)
    except ReaderError as exc:
        raise exc.at(root.rel(path))
    parts: list[Record] = []
    files = [file.rel]
    sources = [Source.from_file(file)]
    items: list[regression.Attempt] = []
    shown |= figures
    warnings: list[Record] = [*omitted, *unreadable]
    failure: ReaderError | None = None
    present = [name for name in PARTS if name not in recorded
               and os.path.lexists(os.path.join(directory, name, regression.META))]
    for name in [*recorded, *present]:
        place = os.path.join(directory, name)
        files += [root.rel(os.path.join(place, member)) for member in (regression.META, regression.LINES)]
        try:
            opened, metadata = _part(place, root, depth)
        except ReaderError as exc:
            if exc.code == STALE_REFERENCE:
                raise
            failure = failure or exc
            missing = exc.code == INCOMPLETE and exc.field == regression.META
            warnings.append({"code": "PART_MISSING" if missing else "PART_UNREADABLE", "part": name,
                             "reason": exc.code, "path": exc.path, "message": f"{name}: {exc.message}"})
            continue
        if name not in recorded:
            warnings.append({"code": "PART_NOT_LISTED", "part": name,
                             "message": f"{SUMMARY} does not name the part {name}"})
        else:
            warnings += _differences(name, recorded[name], opened, metadata)
            if name == "sim" and shown["masterSeed"] != opened.summary.get("masterSeed"):
                seeds = [shown["masterSeed"] or "none", opened.summary.get("masterSeed") or "none"]
                warnings.append({"code": "SUMMARY_MISMATCH", "part": name, "field": "master_seed",
                                 "recorded": seeds[0], "found": seeds[1],
                                 "message": f"{SUMMARY} and {name} disagree on master_seed: {seeds[0]} and {seeds[1]}"})
        for warning in opened.warnings:
            warnings.append({**warning, "part": name, "message": f"{name}/{warning['message']}"})
        rows = opened.views["regression"]
        for item in rows:
            item.row["part"] = item.detail["part"] = name
            item.detail["origin"] = f"{name}/{item.detail['origin']}"
            if name == "evidence":
                # Its tests judge the merged coverage, which only dv.py names in their environment.
                item.row.pop("repeatable", None)
            # The summary names the first result of a job. Its second run has none of these.
            runs = failed_runs.get((name, item.row["item"], item.row["test"], str(item.row["seed"])))
            if runs and item.row["kind"] == "test" and not item.row["wave"] and item.row["class"] != "pass":
                item.detail["failedRuns"] = runs
            for issue in item.row.get("issues", ()):
                # The row and its detail share this list.
                issue.update(part=name, message=f"{name}/{issue['message']}")
        part = {"name": name, "total": len(rows), **{k: v for k, v in opened.summary.items() if k != "files"}}
        if reruns := sum(item.row["wave"] for item in rows):
            part["reruns"] = reruns
        parts.append(part)
        sources += opened.sources
        items += rows
    if not parts:
        if failure is None:
            raise ReaderError(INCOMPLETE, f"{file.rel} names no part, and none of {', '.join(PARTS)} is there",
                              path=file.rel, field="parts")
        raise failure
    # One log must not serve two attempts, whichever part they belong to.
    everywhere = tuple({name: None for item in items for name in item.directories})
    for item in items:
        if item.directories:
            item.directories = everywhere
    members = {os.path.relpath(os.path.join(root.real, source.rel), directory): source.sha256 for source in sources[1:]}
    result = {"directory": root.rel(directory), "files": files, "partsSha256": parts_digest(members),
              "result": {"path": file.rel, "sha256": file.sha256}, "template": shown, "parts": parts,
              "observedExitCode": None, "counts": dict(Counter(item.row["status"] for item in items))}
    return Opened("regression", result, {"regression": items}, warnings=warnings, sources=sources)
