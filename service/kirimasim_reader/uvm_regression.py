"""The directory that ``dv.py regress`` of kirimasim-uvm-template writes (IO-06).

``summary.json`` adds up to three regressions of kirimasim-regress. Each part is read by the reader
of a single regression, and its rows are the evidence. The summary is shown as written, compared with
the parts and never used to correct them.
"""

from __future__ import annotations

import os
import re
from collections import Counter
from typing import Any

from . import check as c, regression, strictjson
from .errors import INCOMPLETE, STALE_REFERENCE, UNSUPPORTED_SCHEMA, ReaderError
from .model import Opened, Source
from .paths import FileBytes, Root

SCHEMA = "kirimasim-uvm-template.regression/1"
SUMMARY = "summary.json"
PARTS = ("sim", "evidence", "formal")
MAX_PARTS = 16
NAME = re.compile("[A-Za-z0-9][A-Za-z0-9_-]{0,63}")
Record = dict[str, Any]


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
    """Facts that the summary repeats. A part with rejected lines cannot be counted by class."""
    rows = opened.views["regression"]
    found = {"tags": opened.summary["selection"]["tags"], "start": doc.get("start"), "end": doc.get("end"),
             "jobs": len(rows) + opened.summary["rejected"]}
    if not opened.summary["rejected"]:
        found["results"] = dict(Counter(item.row["class"] for item in rows))
    out = []
    for field, value in found.items():
        written = recorded[field]
        if written == value or (field == "results" and _tally(written) == _tally(value)):
            continue
        texts = [_tally(v) if field == "results" else ", ".join(v) if field == "tags" else str(v) for v in (written, value)]
        out.append({"code": "SUMMARY_MISMATCH", "part": name, "field": field, "recorded": texts[0], "found": texts[1],
                    "message": f"{SUMMARY} and {name} disagree on {field}: {texts[0]} and {texts[1]}"})
    return out


def read(directory: str, root: Root, depth: int, *, summary: tuple[FileBytes, Record] | None = None) -> Opened:
    path = os.path.join(directory, SUMMARY)
    try:
        if summary is None:
            file = root.read(path, field=SUMMARY, missing=INCOMPLETE)
            doc = c.obj(strictjson.loads(file.data, max_depth=depth), "")
        else:
            file, doc = summary
        shown, recorded = _summary(doc)
    except ReaderError as exc:
        raise exc.at(root.rel(path))
    parts: list[Record] = []
    files = [file.rel]
    sources = [Source.from_file(file)]
    items: list[regression.Attempt] = []
    warnings: list[Record] = []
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
            for issue in item.row.get("issues", ()):
                # The row and its detail share this list.
                issue.update(part=name, message=f"{name}/{issue['message']}")
        parts.append({"name": name, "total": len(rows), **{k: v for k, v in opened.summary.items() if k != "files"}})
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
    result = {"directory": root.rel(directory), "files": files, "template": shown, "parts": parts,
              "observedExitCode": None, "counts": dict(Counter(item.row["status"] for item in items))}
    return Opened("regression", result, {"regression": items}, warnings=warnings, sources=sources)
