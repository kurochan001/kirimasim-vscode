"""Run a verification plan through kirimasim-regress (RUN-01, IO-06).

The reader lists the tests of a TOML or JSON plan for the confirmation. It judges no plan and expands no
name in braces: kirimasim-regress reads the file itself. A workbook or a CSV file is not read here at all,
because a mapping file can give its columns any meaning.
"""

from __future__ import annotations

import json
import os
import re
import tomllib
from typing import Any

from . import check, regression, rerun, strictjson
from .errors import INVALID_INPUT, REFUSED, ReaderError
from .paths import FileBytes, Root
from .records import PLAN_FORMS, REGRESSION_OPTIONS, TEST_NAME, companions, regression_arguments

PLAN_LIMIT = 8 * 1024 * 1024
PROGRESS_BLOCK = 4 * 1024 * 1024
MOST_TESTS = 2000  # The list goes to the extension in one message,
LIST_LIMIT = 512 * 1024  # which has a limit of its own.
MOST_STARTS = 20
Record = dict[str, Any]


def document(file: FileBytes) -> Record:
    """The plan as kirimasim-regress reads it. Of a repeated key in JSON it takes the last one."""
    form = "JSON" if file.rel.lower().endswith(".json") else "TOML"
    try:
        text = file.data.decode("utf-8")
        return check.obj(json.loads(text) if form == "JSON" else tomllib.loads(text), "")
    except (ValueError, RecursionError) as exc:  # Also what both parsers and the decoder raise
        raise ReaderError(INVALID_INPUT, f"not a {form} file ({exc})"[:300]) from None


def _text(row: Record, key: str, at: str) -> str:
    """A text of the plan. kirimasim-regress reads a number as one, such as the name 100."""
    value = row.get(key)
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return str(value)
    return check.text(row, key, at)


def _runs(test: Record, defaults: Record) -> int | None:
    """How many seeds a test has. Anything unusual is left to kirimasim-regress."""
    seeds = test.get("seeds", defaults.get("seeds"))
    if seeds is None:
        return 1
    if isinstance(seeds, list):
        return len(seeds) or None
    return seeds if strictjson.is_int(seeds) and seeds > 0 else None


def _tags(test: Record, defaults: Record) -> list[str]:
    """The tags as kirimasim-regress reads them: a list, or the text of a cell, whose parts a semicolon or a line ends."""
    tags = test.get("tags", defaults.get("tags", []))
    if isinstance(tags, str):
        tags = [part.strip() for part in re.split(r"(?<!\\);|\n", tags)]
    texts = [str(tag) for tag in (tags if isinstance(tags, list) else [tags])
             if isinstance(tag, (str, int)) and not isinstance(tag, bool)]
    return [tag for tag in dict.fromkeys(texts) if TEST_NAME.fullmatch(tag)]


def tests(doc: Record) -> list[Record]:
    """The name of each test, what starts it, how often it runs and its tags."""
    defaults = check.obj(doc.get("defaults", {}), "defaults")
    simulators = {}
    for i, build in enumerate(check.array(doc, "build", optional=True) or []):
        row = check.obj(build, f"build[{i}]")
        if "name" in row and isinstance(row.get("simulator"), str):
            simulators[_text(row, "name", f"build[{i}]").casefold()] = row["simulator"]
    found: list[Record] = []
    names: set[str] = set()
    for i, item in enumerate(check.array(doc, "item")):
        for j, test in enumerate(check.array(check.obj(item, f"item[{i}]"), "test", f"item[{i}]", optional=True) or []):
            at = f"item[{i}].test[{j}]"
            row = check.obj(test, at)
            name = _text(row, "name", at)
            if not TEST_NAME.fullmatch(name) or name.casefold() in names:
                raise ReaderError(INVALID_INPUT, f"{at} has no name of its own", field=at)
            names.add(name.casefold())
            entry: Record = {"name": name, "runs": _runs(row, defaults)}
            if "script" in row:
                entry["script"] = _text(row, "script", at)
                if isinstance(found_by := row.get("interpreter", defaults.get("interpreter")), str):
                    entry["interpreter"] = found_by
            else:
                entry["build"] = _text(row, "build", at)
                entry["simulator"] = simulators.get(entry["build"].casefold())
            if row.get("skip", defaults.get("skip")) is not None:
                entry["skipped"] = True
            if tags := _tags(row, defaults):
                entry["tags"] = tags
            found.append(entry)
    if not found:
        raise ReaderError(INVALID_INPUT, "the plan has no test", field="item")
    return found


def described(listed: list[Record], chosen: list[Record]) -> Record:
    """What the confirmation needs to know of the tests. A list that is too long for one message stays here."""
    starts = dict.fromkeys((test["interpreter"], test["script"]) if "interpreter" in test
                           else (test.get("script") or test["simulator"] or test["build"],) for test in chosen)
    result: Record = {"testCount": len(listed), "selectedCount": len(chosen), "startCount": len(starts),
                      "starts": [list(words) for words in list(starts)[:MOST_STARTS]]}
    if len(listed) <= MOST_TESTS and len(strictjson.dumps(listed).encode()) <= LIST_LIMIT:
        result["planTests"] = listed
    return result


def _selected(params: Record, key: str, known: set[str]) -> list[str]:
    names = check.strings(params, key, optional=True) or []
    if len(set(names)) != len(names) or not known.issuperset(names):
        raise ReaderError(INVALID_INPUT, f"select {key} of this plan, each of them once", field=key)
    return names


def _missing(root: Root, place: str, listed: list[Record]) -> list[str]:
    """The scripts that are not below this directory. Only kirimasim-regress can fill a name in braces."""
    scripts = dict.fromkeys(test["script"] for test in listed if "script" in test and "{" not in test["script"])
    return [name for name in scripts if not os.path.isfile(os.path.join(root.real, place, name))]


def _place(root: Root, params: Record, path: str, listed: list[Record]) -> str:
    """The root of the plan: the chosen one, or the nearest folder from the plan upwards that has all the scripts."""
    if "root" in params:
        return rerun.directory(root, params, "root")
    nearest = place = os.path.dirname(path) or "."
    while _missing(root, place, listed):
        if place == ".":
            return nearest
        place = os.path.dirname(place) or "."
    return place


class Progress:
    """Count the runs that have ended. kirimasim-regress adds a line to results.jsonl for each of them.

    These numbers are for the display only. The regression is read and checked when it is opened.
    """

    def __init__(self, path: str) -> None:
        self.path = path
        self.offset = 0
        self.rest = b""
        self.ended = self.failed = 0

    def read(self) -> Record | None:
        """The counts so far, or None before the first run has ended."""
        try:
            fd = os.open(self.path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            with os.fdopen(fd, "rb") as file:
                file.seek(self.offset)
                data = file.read(PROGRESS_BLOCK) or b""
        except OSError:
            return None
        self.offset += len(data)
        *lines, self.rest = (self.rest + data).split(b"\n")
        if len(self.rest) > PROGRESS_BLOCK:
            self.rest = b""
        for line in lines:
            try:
                row = check.obj(strictjson.loads(line), "")
            except ReaderError:
                continue
            # The attempts with waveforms repeat a run that is counted already.
            if row.get("kind") == "test" and row.get("attempt") == 1 and row.get("class") != "not run":
                self.ended += 1
                self.failed += row.get("class") != "pass"
        return {"ended": self.ended, "failed": self.failed} if self.ended else None


def prepare(root: Root, params: Record, output: str, *, read: Any) -> Record:
    path = check.text(params, "plan")
    real = root.resolve(path, field="plan")
    if root.rel(real) != path or any(ord(c) < 32 for c in path):
        raise ReaderError(REFUSED, "select the plan itself, not a link to it", field="plan")
    if not path.lower().endswith(PLAN_FORMS):
        raise ReaderError(INVALID_INPUT, f"a plan is one of {', '.join(PLAN_FORMS)}", path=path, field="plan")
    file = read(real, field="plan", limit=PLAN_LIMIT)
    sources = {path: file.sha256}
    for beside in companions(path):
        # Its own digest in regression.json covers the plan alone, so what else it reads is bound here.
        if beside != path and os.path.lexists(os.path.join(root.real, beside)):
            real = root.resolve(beside, field="plan")
            if root.rel(real) != beside:
                raise ReaderError(REFUSED, f"{beside} belongs to the plan and must be a file itself, not a link", path=beside, field="plan")
            sources[beside] = read(real, field="plan", limit=PLAN_LIMIT).sha256
    listed = None
    if path.lower().endswith((".toml", ".json")):
        try:
            listed = tests(document(file))
        except ReaderError as exc:
            raise exc.at(file.rel)
    names = _selected(params, "tests", {test["name"] for test in listed or []})
    tags = _selected(params, "tags", {tag for test in listed or [] for tag in test.get("tags", [])})
    place = _place(root, params, path, listed or [])
    options = {name: True for name in REGRESSION_OPTIONS if name in params and check.boolean(params, name)}
    chosen = [test for test in listed or []
              if not (names or tags) or test["name"] in names or not set(tags).isdisjoint(test.get("tags", []))]
    runs = [test["runs"] for test in chosen if not test.get("skipped")]
    result: Record = {"plan": path, "root": place, "sources": sources, "tests": names, "tags": tags,
                      **options, "stopSeconds": rerun.stop_wait({}, os.cpu_count() or 1),
                      "args": regression_arguments(path, place, names, tags, options, output),
                      "result": f"{output}/regression/{regression.META}"}
    if listed is not None:
        result.update(described(listed, chosen))
        if missing := _missing(root, place, chosen):
            result["missingScripts"] = missing[:5]
        if None not in runs:
            result["runs"] = sum(runs)
    return result


def matches(request: Record, doc: Record) -> bool:
    """Bind a regression to the plan file and the selection that were confirmed, or to the repeated attempts."""
    if request["kind"] == "rerun":
        return rerun.matches(request, doc)
    try:
        summary, _ = regression.summarize(doc)
    except ReaderError:
        return False
    selection = summary["selection"]
    return ("replay" not in summary and doc["plan"].get("sha256") == request["sources"][request["plan"]]
            and selection["tests"] == request["tests"] and selection["tags"] == request["tags"] and not selection["items"]
            and selection["priority"] is None
            and selection.get("random_seeds", False) == request.get("randomSeeds", False))
