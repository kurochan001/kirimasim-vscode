"""Run the regression of a UVM project with its own ``dv.py regress`` (RUN-01, U8).

The arguments are those of a terminal, so the verdicts are the same. Before the confirmation the reader only
lists the tags of the item table. dv.py builds the testbenches, runs kirimasim-regress once for each part,
merges the coverage and writes summary.json at the end.
"""

from __future__ import annotations

import os
from typing import Any

from . import check, regress_plan, regression, rerun, strictjson, uvm_regression
from .errors import INCOMPLETE, INVALID_INPUT, REFUSED, ReaderError
from .paths import Root
from .records import UVM_OPTIONS, UVM_SCRIPT, uvm_arguments

TABLES = "vplan"
NIGHTLY = "nightly"  # The word of dv.py for the functional tests with new seeds, the evidence and the formal checks
OWN_PARTS = {"evidence": "evidence", "formal": "formal"}  # Tag of the tests that dv.py runs in a part of their own
Record = dict[str, Any]


def _table(root: Root) -> str:
    """The item table that dv.py takes: the only workbook of this name."""
    folder = os.path.join(root.real, TABLES)
    try:
        if os.path.realpath(folder) != folder or not os.path.isfile(os.path.join(root.real, UVM_SCRIPT)):
            raise FileNotFoundError
        found = [name for name in os.listdir(folder) if name.endswith("_items.xlsx") and not name.startswith("~$")]
    except OSError:
        raise ReaderError(INCOMPLETE, f"this folder has no {UVM_SCRIPT} and no {TABLES}/, so it is no UVM project of the template",
                          field="project") from None
    if len(found) != 1:
        raise ReaderError(INVALID_INPUT, f"{TABLES}/ has {len(found)} files *_items.xlsx, and dv.py takes the only one",
                          field=TABLES)
    return f"{TABLES}/{found[0]}"


def _parts(tags: list[str], options: Record) -> dict[str, list[str]]:
    """The tags of each part that this run writes."""
    nightly = tags == [NIGHTLY]
    return {"sim": ["functional"] if nightly else tags,
            **{part: [tag] for part, tag in OWN_PARTS.items() if nightly or options.get(part)}}


def prepare(root: Root, params: Record, output: str, *, read: Any) -> Record:
    workbook = _table(root)
    table = workbook.removesuffix(".xlsx") + ".toml"
    files = {}
    for path in (workbook, table, UVM_SCRIPT):
        real = root.resolve(path, field="project")
        if root.rel(real) != path:
            raise ReaderError(REFUSED, f"{path} must be a file of this folder, not a link", path=path, field="project")
        files[path] = read(real, field="project", missing=INCOMPLETE, limit=regress_plan.PLAN_LIMIT)
    try:
        doc = regress_plan.document(files[table])
        listed = regress_plan.tests(doc)
    except ReaderError as exc:
        raise exc.at(table)
    # Without the merged coverage the evidence has nothing to judge, and the formal checks alone leave no summary.
    found = dict.fromkeys(tag for test in listed for tag in test.get("tags", []))
    known = {tag: None for tag in found if tag not in OWN_PARTS.values()}
    if found.keys() >= {"functional", *OWN_PARTS.values()}:
        known[NIGHTLY] = None  # Without a test of its own, a part fails and leaves nothing in the summary.
    if not known:
        raise ReaderError(INVALID_INPUT, "no test of the item table has a tag", path=table, field="tags")
    if "tags" in params:
        tags = check.strings(params, "tags")
        if not tags or len(set(tags)) != len(tags) or not known.keys() >= set(tags) or (NIGHTLY in tags and len(tags) > 1):
            raise ReaderError(INVALID_INPUT, f"select tags of the item table, or {NIGHTLY} alone", field="tags")
    else:
        tags = ["smoke"] if "smoke" in known else [next(iter(known))]
    options = {name: True for name in UVM_OPTIONS if name in params and check.boolean(params, name)}
    for part, tag in OWN_PARTS.items():
        if part in options and tag not in found:
            raise ReaderError(INVALID_INPUT, f"no test of the item table has the tag {tag}", path=table, field=part)
    waveforms = any("wave_arg" in entry for entry in (
        doc.get("defaults", {}), *(test for item in doc["item"] for test in item.get("test", []))))
    if "waveRerun" in options and not waveforms:
        raise ReaderError(INVALID_INPUT, "the item table has no wave_arg, so a repetition would write no waveform",
                          path=table, field="waveRerun")
    parts = [[test for test in listed if not set(chosen).isdisjoint(test.get("tags", []))]
             for chosen in _parts(tags, options).values()]
    chosen = {test["name"] for part in parts for test in part}
    runs = [test["runs"] for part in parts for test in part if not test.get("skipped")]
    result: Record = {"table": table, "sources": {path: file.sha256 for path, file in files.items()}, "tags": tags, **options,
                      "knownTags": list(known), "waveforms": waveforms,
                      **regress_plan.described(listed, [test for test in listed if test["name"] in chosen]),
                      "stopSeconds": rerun.stop_wait({}, os.cpu_count() or 1), "args": uvm_arguments(tags, options, output),
                      "result": f"{output}/regression/{uvm_regression.SUMMARY}"}
    if None not in runs:
        result["runs"] = sum(runs)
    return result


def matches(request: Record, doc: Record) -> bool:
    """Bind a regression to its request. The summary only has to name the confirmed parts: collect() binds their files."""
    if request["kind"] != "uvmRegression":
        return regress_plan.matches(request, doc)
    try:
        parts = check.obj(doc.get("parts"), "parts")
        found = {name: check.obj(part, name).get("tags") for name, part in parts.items()}
    except ReaderError:
        return False
    return doc.get("schema") == uvm_regression.SCHEMA and doc.get("run") == "regression" and found == _parts(request["tags"], request)


def jobs_may_remain(root: Root, plan: Record) -> bool:
    """Whether a part names a job that it could not end. This needs no summary, which dv.py writes last."""
    base = os.path.join(root.real, os.path.dirname(plan["result"]))
    for part in _parts(plan["tags"], plan):
        try:
            if rerun.jobs_may_remain(check.obj(strictjson.loads(root.read(os.path.join(base, part, regression.META)).data), "")):
                return True
        except ReaderError:
            continue  # The run ended before this part began.
    return False


def collect(root: Root, plan: Record) -> str | None:
    """The digest of the parts. None if one of them does not come from the confirmed table."""
    hashes: dict[str, str] = {}
    base = os.path.join(root.real, os.path.dirname(plan["result"]))
    try:
        for part in _parts(plan["tags"], plan):
            meta = root.read(os.path.join(base, part, regression.META))
            doc = check.obj(strictjson.loads(meta.data), "")
            if check.obj(doc.get("plan"), "plan").get("sha256") != plan["sources"][plan["table"]]:
                return None
            hashes[f"{part}/{regression.META}"] = meta.sha256
            hashes[f"{part}/{regression.LINES}"] = root.read(os.path.join(base, part, regression.LINES)).sha256
    except ReaderError:
        return None
    return uvm_regression.parts_digest(hashes)


class Progress:
    """The counts of all parts. Each of them has its own results.jsonl."""

    def __init__(self, directory: str) -> None:
        self.parts = [regress_plan.Progress(os.path.join(directory, part, regression.LINES)) for part in uvm_regression.PARTS]

    def read(self) -> Record | None:
        found = [counts for part in self.parts if (counts := part.read())]
        return {key: sum(counts[key] for counts in found) for key in ("ended", "failed")} if found else None
