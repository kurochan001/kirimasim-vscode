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
GOAL_COUNTS = {"log": ("required", "observed", "counted"), "functional": ("required", "counted", "total"),
               "code": ("required", "raw_counted", "raw_total", "counted", "total")}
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


def _goal(row: Record, side: str, at: str) -> Record | None:
    """One coverage goal in one regression, or None if that regression does not have it."""
    if c.member(row, side, at) is None:
        return None
    at = c.join(at, side)
    raw = c.obj(row[side], at)
    goal = {"status": c.text(raw, "status", at), **{key: _nullable(raw, key, at) for key in ("simulator", "version")}}
    for key in GOAL_COUNTS[row["kind"]]:
        # A percentage can have decimals. Counts never do.
        percent = key == "required" and isinstance(c.member(raw, key, at), float)
        goal[key] = f"{raw[key]:.15g}" if percent else c.counter(raw, key, at, nullable=True)
    return goal


def goal_change(earlier: Record | None, later: Record | None) -> str:
    """Sort the two states of a coverage goal for the view, by the words of the tool."""
    if earlier == later:
        return "unchanged"
    if earlier and later and (earlier["status"] == "reached") != (later["status"] == "reached"):
        return "newly reached" if later["status"] == "reached" else "no longer reached"
    return "other"


def _goals(doc: Record, rel: str) -> list[Item]:
    items = []
    seen: set[tuple[Any, ...]] = set()
    for index, raw in enumerate(c.array(doc, "coverage")):
        at = f"coverage[{index}]"
        row = c.obj(raw, at)
        kind = c.text(row, "kind", at)
        if kind not in GOAL_COUNTS:
            raise c.inconsistent(c.join(at, "kind"), f"expected one of {', '.join(GOAL_COUNTS)}")
        if kind == "code":
            # Two goals of one scope can differ in the files that they count alone.
            fields = {"kind": kind, **{key: c.text(row, key, at) for key in ("build", "scope", "metric")},
                      "sources": _nullable(row, "sources", at, optional=True)}
        else:
            fields = {"kind": kind, **{key: c.text(row, key, at) for key in ("item", "goal", "scope")},
                      **{key: _nullable(row, key, at) for key in ("configuration", "test", "selector")},
                      "countedFrom": _nullable(row, "origin", at), "seed": c.counter(row, "seed", at, nullable=True)}
        before, after = _goal(row, "earlier", at), _goal(row, "later", at)
        if before is None and after is None:
            raise c.inconsistent(at, "neither side has this goal")
        # A goal that two simulators measured has a row for each of them.
        key = (*fields.values(), *((side["simulator"], side["version"]) if side else None for side in (before, after)))
        if key in seen:
            raise c.inconsistent(at, "one goal is compared twice")
        seen.add(key)
        fields.update(earlier=before, later=after, change=goal_change(before, after),
                      comparison=c.text(row, "comparison", at), reasons=c.strings(row, "reasons", at))
        items.append(Item(fields, {**fields, "origin": f"{rel}:{at}"}, ("earlier", "later", "comparison", "reasons")))
    return items


def _reruns(doc: Record, rel: str) -> list[Item]:
    items = []
    seen: set[tuple[Any, ...]] = set()
    for index, raw in enumerate(c.array(doc, "diagnostics")):
        at = f"diagnostics[{index}]"
        row = c.obj(raw, at)
        side = c.text(row, "side", at)
        if side not in ("earlier", "later"):
            raise c.inconsistent(c.join(at, "side"), "expected earlier or later")
        identity = _identity({**row, "kind": "test"}, at)
        key = (side, *identity.values())
        if key in seen:
            raise c.inconsistent(at, "one rerun is listed twice")
        seen.add(key)
        disagrees = c.boolean(row, "disagrees", at)
        primary = _nullable(row, "primary", at, empty=False)
        if disagrees and primary is None:
            raise c.inconsistent(at, "a rerun disagrees with a first run that is missing")
        fields = {**identity, "side": side, "diagnostic": c.text(row, "diagnostic", at), "primary": primary,
                  "status": "unpaired" if primary is None else "disagrees" if disagrees else "agrees"}
        items.append(Item(fields, {**fields, "origin": f"{rel}:{at}"}, ("diagnostic", "primary")))
    return items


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
    reruns, goals = _reruns(doc, rel), _goals(doc, rel)
    summary["counts"] = dict(Counter(item.row["change"] for item in items))
    summary["reruns"] = dict(Counter(item.row["status"] for item in reruns))
    summary["goals"] = dict(Counter(item.row["change"] for item in goals))
    return summary, {"diff": items, "diffGoals": goals, "diffReruns": reruns}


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
