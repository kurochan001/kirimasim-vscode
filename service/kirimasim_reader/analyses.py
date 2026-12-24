"""What kirimasim-regress makes of saved regressions: ``triage``, ``diff`` and ``bisect`` (IO-06).

Grouping, comparing and searching belong to that tool. This reader checks the form of its files and
keeps its words. A path in such a file is a name from a command line, never a file to open. An attempt
is named by its identity, and the extension looks it up in an open regression with the same results.
"""

from __future__ import annotations

import re
from collections import Counter
from typing import Any

from . import check as c
from .errors import UNSUPPORTED_SCHEMA, ReaderError
from .model import Item, Opened, Source
from .paths import FileBytes, is_child_path

TRIAGE = "kirimasim-regress.triage/1"
DIFF = "kirimasim-regress.diff/1"
BISECT = "kirimasim-regress.bisect/1"
BISECT_FILE = "bisect.json"
SCHEMAS = (TRIAGE, DIFF, BISECT)
ROW_TEXT = 400
FAILED = {"fail", "error", "timeout"}
NOT_FAILED = {"pass", "skipped", "not run", None}
COMMIT = re.compile("[0-9a-f]{40}|[0-9a-f]{64}")
Record = dict[str, Any]


def _nullable(o: Record, key: str, at: str = "", *, empty: bool = True, optional: bool = False) -> str | None:
    if optional and key not in o:
        return None  # A field that the tool added later under the same schema number.
    return None if c.member(o, key, at) is None else c.text(o, key, at, empty=empty)


def _clip(text: str) -> str:
    """A row shows a long text shortened with a mark. The details have all of it."""
    return text if len(text) <= ROW_TEXT else text[:ROW_TEXT] + "…"


def _place(raw: Any, at: str) -> Record:
    """Which regression a file speaks of. Files written before 2026-12-24 have no hash of the results."""
    o = c.obj(raw, at)
    place = {"directory": c.text(o, "directory", at), "commit": _nullable(o, "commit", at)}
    if "start" in o:
        place["start"] = _nullable(o, "start", at)
    if "plan_digest" in o:
        place["planDigest"] = c.digest(o, "plan_digest", at)
    if "results_sha256" in o:
        place["resultsSha256"] = c.digest(o, "results_sha256", at)
    return place


def _identity(o: Record, at: str) -> Record:
    """The same five fields and text forms as an attempt of an open regression."""
    kind = c.text(o, "kind", at)
    if kind not in ("build", "test"):
        raise c.inconsistent(c.join(at, "kind"), "expected a build or test")
    attempt = c.counter(o, "attempt", at)
    if attempt == "0":
        raise c.inconsistent(c.join(at, "attempt"), "attempts start at one")
    return {"kind": kind, "item": c.text(o, "item", at), "test": c.text(o, "test", at),
            "seed": c.counter(o, "seed", at, nullable=True), "attempt": attempt}


def _triage(doc: Record, rel: str) -> tuple[Record, dict[str, list[Item]]]:
    summary = {"regression": _place(c.member(doc, "regression"), "regression"),
               "earlier": [_place(raw, f"earlier[{i}]") for i, raw in enumerate(c.array(doc, "earlier"))]}
    groups: list[Item] = []
    failures: list[Item] = []
    seen: set[tuple[Any, ...]] = set()
    ids: set[str] = set()
    for index, raw in enumerate(c.array(doc, "groups")):
        at = f"groups[{index}]"
        group = c.obj(raw, at)
        identifier = c.digest(group, "id", at)
        if identifier in ids:
            raise c.inconsistent(at + ".id", "duplicate failure group")
        ids.add(identifier)
        members = c.array(group, "members", at)
        if not members or c.integer(group, "count", at) != len(members):
            raise c.inconsistent(at + ".count", "the count differs from the number of failures")
        number = str(index + 1)
        found = []
        sample = _identity(c.obj(c.member(group, "representative", at), at + ".representative"), at + ".representative")
        for place, raw_member in enumerate(members):
            where = f"{at}.members[{place}]"
            member = c.obj(raw_member, where)
            identity = _identity(member, where)
            key = tuple(identity.values())
            if key in seen:
                raise c.inconsistent(where, "one failure stands in two places")
            seen.add(key)
            position = _nullable(member, "position", where, optional=True)
            found.append(identity)
            failures.append(Item(
                {**identity, "group": number, "position": position, "message": _clip(c.text(member, "message", where, empty=True)),
                 "representative": identity == sample},
                {**identity, "origin": f"{rel}:{where}", "time": _nullable(member, "time", where),
                 "message": member["message"], "log": _nullable(member, "log", where),
                 "simulator_error": _nullable(member, "simulator_error", where, optional=True), "position": position},
                ("message", "simulator_error", "position", "log", "time")))
        if sample not in found:
            raise c.inconsistent(at + ".representative", "the representative is no failure of its group")
        first_at = at + ".first_seen"
        first = c.obj(c.member(group, "first_seen", at), first_at)
        positions = [c.obj(p, f"{at}.positions[{i}]") for i, p in enumerate(c.array(group, "positions", at, optional=True) or ())]
        signature = c.text(group, "signature", at)
        row = {"group": number, "kind": c.text(group, "kind", at), "class": c.text(group, "class", at),
               "known_issue": _nullable(group, "known_issue", at), "signature": _clip(signature), "count": len(members)}
        groups.append(Item(row, {
            **row, "signature": signature, "id": identifier, "origin": f"{rel}:{at}", "representative": sample,
            "positions": [{"position": c.text(p, "position", at), "count": c.integer(p, "count", at)} for p in positions],
            "first_seen": {**_identity(first, first_at), "time": _nullable(first, "time", first_at),
                           "directory": c.text(first, "directory", first_at), "commit": _nullable(first, "commit", first_at)}},
            ("representative", "positions", "first_seen")))
    summary["counts"] = {"groups": len(groups), "failures": len(failures)}
    return summary, {"triage": groups, "failures": failures}


def change(earlier: str | None, later: str | None) -> str:
    """Sort a pair of recorded verdicts for the view. None is an attempt that the other side does not have."""
    if later in FAILED and earlier in NOT_FAILED:
        return "newly failing"
    if later == "pass" and (earlier in FAILED or earlier == "known failure"):
        return "fixed"
    return "other"


def _diff(doc: Record, rel: str) -> tuple[Record, dict[str, list[Item]]]:
    summary: Record = {}
    for side in ("earlier", "later"):
        raw = c.obj(c.member(doc, side), side)
        summary[side] = {**_place(raw, side), **{key: c.boolean(raw, key, side) for key in ("finished", "interrupted", "partial")}}
    items = []
    seen: set[tuple[Any, ...]] = set()
    for index, raw in enumerate(c.array(doc, "verdict_changes")):
        at = f"verdict_changes[{index}]"
        row = c.obj(raw, at)
        # Only the first run of a test is compared. Builds and diagnostic reruns are not.
        identity = _identity({**row, "kind": "test", "attempt": 1}, at)
        key = tuple(identity.values())
        if key in seen:
            raise c.inconsistent(at, "one attempt has two changes")
        seen.add(key)
        before, after = _nullable(row, "earlier", at, empty=False), _nullable(row, "later", at, empty=False)
        if before == after:
            raise c.inconsistent(at, "both sides have the same verdict")
        fields = {**identity, "earlier": before, "later": after, "change": change(before, after),
                  "experiment": c.text(row, "experiment", at), "reasons": c.strings(row, "reasons", at),
                  "same_seed_discrepancy": c.boolean(row, "same_seed_discrepancy", at)}
        items.append(Item(fields, {**fields, "origin": f"{rel}:{at}"}, ("experiment", "reasons", "same_seed_discrepancy")))
    diagnostics = [c.obj(raw, f"diagnostics[{i}]") for i, raw in enumerate(c.array(doc, "diagnostics"))]
    summary["counts"] = dict(Counter(item.row["change"] for item in items))
    summary["diagnostics"] = {"total": len(diagnostics), "disagree": sum(
        c.boolean(row, "disagrees", f"diagnostics[{i}]") for i, row in enumerate(diagnostics))}
    summary["coverageRows"] = len(c.array(doc, "coverage"))
    return summary, {"diff": items}


def _commit(o: Record, key: str, at: str = "") -> str:
    value = c.text(o, key, at)
    if not COMMIT.fullmatch(value):
        raise c.inconsistent(c.join(at, key), "expected a full commit ID")
    return value


def _bisect(doc: Record, rel: str) -> tuple[Record, dict[str, list[Item]]]:
    pair = c.obj(c.member(doc, "pair"), "pair")
    identity = _identity({**pair, "kind": "test", "attempt": 1}, "pair")
    candidates = c.strings(doc, "candidates")
    for index in range(len(candidates)):
        _commit({"commit": candidates[index]}, "commit", f"candidates[{index}]")
    first = None if c.member(doc, "first_failing") is None else _commit(doc, "first_failing")
    if first is not None and candidates != [first]:
        raise c.inconsistent("first_failing", "the first failing commit is not the only candidate")
    summary = {"state": c.text(doc, "status"), "pair": identity, "history": c.text(doc, "history"),
               "good": _commit(doc, "good"), "bad": _commit(doc, "bad"), "firstFailing": first, "candidates": candidates,
               "regression": {"directory": c.text(doc, "source"), "planDigest": c.digest(doc, "plan_digest"),
                              "resultsSha256": c.digest(doc, "source_results_sha256")}}
    items = []
    seen: set[str] = set()
    for index, raw in enumerate(c.array(doc, "trials")):
        at = f"trials[{index}]"
        trial = c.obj(raw, at)
        commit = _commit(trial, "commit", at)
        if commit in seen:
            raise c.inconsistent(at + ".commit", "one commit was tried twice")
        seen.add(commit)
        directory = c.text(trial, "regression", at)
        if not is_child_path(directory):
            raise c.inconsistent(at + ".regression", "a trial must lie below the bisection")
        reason = c.text(trial, "reason", at, empty=True)
        row = {"commit": commit, "outcome": c.text(trial, "outcome", at), "reason": _clip(reason)}
        detail = {**row, "reason": reason, "origin": f"{rel}:{at}", "directory": directory,
                  "exit_code": c.integer(trial, "exit_code", at, optional=True)}
        # A worktree is named only when the tool could not remove it. An error text may be missing then.
        left = {key: c.text(trial, key, at) for key in ("worktree", "cleanup_error") if key in trial}
        if left:
            row["cleanupFailed"] = detail["cleanupFailed"] = True
            detail.update(left)
        items.append(Item(row, detail, ("reason", "directory", "exit_code", "worktree", "cleanup_error")))
    summary["counts"] = dict(Counter(item.row["outcome"] for item in items))
    return summary, {"bisect": items}


READERS = {TRIAGE: ("triage", _triage), DIFF: ("diff", _diff), BISECT: ("bisect", _bisect)}


def read(doc: Record, file: FileBytes) -> Opened:
    schema = c.text(doc, "schema")
    if schema not in READERS:
        raise ReaderError(UNSUPPORTED_SCHEMA, f"schema {schema!r} is not one of {', '.join(SCHEMAS)}", field="schema")
    kind, reader = READERS[schema]
    summary, views = reader(doc, file.rel.rsplit("/", 1)[-1])
    summary.update(files=[file.rel], observedExitCode=None)
    return Opened(kind, summary, views, sources=[Source.from_file(file)])
