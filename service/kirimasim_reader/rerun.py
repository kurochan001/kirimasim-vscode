"""Repeat the failed attempts of one test through kirimasim-regress (RUN-01, IO-06).

The arguments come from the identity of a saved attempt. The command that a regression records is
never used. kirimasim-regress repeats every failed seed of the test with the plan that was saved.
"""

from __future__ import annotations

import os
from typing import Any

from . import check, regression, strictjson, uvm_regression
from .errors import INCOMPLETE, INVALID_INPUT, REFUSED, STALE_REFERENCE, ReaderError
from .paths import Root
from .records import RERUN_INPUTS, TEST_NAME, rerun_arguments

PLAN_SCHEMA = "kirimasim-regress.plan/1"
GRACE = 10.0  # kirimasim-regress waits this long after its signal, unless run.grace says otherwise.
MARGIN = 10.0
KILL_ROUNDS = 6.0  # Then it kills what is left of the job, in rounds of 0.1 s.
Record = dict[str, Any]


def directory(root: Root, params: Record, name: str) -> str:
    path = check.text(params, name)
    real = root.resolve(path, field=name)
    if root.rel(real) != path or not root.is_dir(real):
        raise ReaderError(REFUSED, f"{name} must be a directory of this folder, without links", field=name)
    return path


def _runner(doc: Record, test: str) -> Record:
    """What the saved plan starts for this test. It is shown before the run, and only the tool follows it."""
    for item in check.array(doc, "item"):
        for entry in check.array(check.obj(item, "item"), "test", "item", optional=True) or []:
            row = check.obj(entry, "test")
            if row.get("name") != test:
                continue
            if "script" in row:
                return {"script": check.text(row, "script", "test")}
            name = check.text(row, "build", "test")
            for build in check.array(doc, "build", optional=True) or []:
                if check.obj(build, "build").get("name") == name:
                    return {"build": name, "simulator": check.text(build, "simulator", "build")}
            return {"build": name}
    raise ReaderError(INVALID_INPUT, f"{regression.PLAN} has no test {test}", field=regression.PLAN)


def _grace(doc: Record) -> float:
    settings = doc.get("settings")
    entry = settings.get("run.grace") if isinstance(settings, dict) else None
    value = entry.get("value") if isinstance(entry, dict) else None
    if isinstance(value, str) and value[:-1].isdecimal() and value[-1:] in ("s", "m", "h") and len(value) < 8:
        return float(int(value[:-1]) * {"s": 1, "m": 60, "h": 3600}[value[-1]])
    return GRACE


def stop_wait(doc: Record, attempts: int) -> float:
    """How long a stop may take. kirimasim-regress ends its running jobs one after the other."""
    jobs = doc.get("jobs")
    running = min(jobs, attempts) if strictjson.is_int(jobs) and jobs > 0 else attempts
    return MARGIN + (_grace(doc) + KILL_ROUNDS) * max(1, running)


def current_stop_wait(root: Root, plan: Record) -> float:
    """The settings can differ from those of the saved regression. The tool writes its own before the first job."""
    place = os.path.join(root.real, os.path.dirname(plan["result"]))
    if plan["kind"] == "uvmRegression":
        # dv.py runs the parts one after the other. The last one that is there has the jobs.
        place = next((path for part in reversed(uvm_regression.PARTS)
                      if os.path.exists(os.path.join(path := os.path.join(place, part), regression.META))), place)
    try:
        doc = check.obj(strictjson.loads(root.read(os.path.join(place, regression.META)).data), "")
    except (OSError, ReaderError):
        return plan["stopSeconds"]
    # Without the number of runs, every place of the job pool can hold a job.
    jobs = doc.get("jobs")
    attempts = len(plan["seeds"]) if "seeds" in plan else jobs if strictjson.is_int(jobs) and jobs > 0 else 1
    return max(plan["stopSeconds"], stop_wait(doc, attempts))


def prepare(root: Root, params: Record, output: str, *, read: Any) -> Record:
    test = check.text(params, "test")
    if not TEST_NAME.fullmatch(test):
        raise ReaderError(INVALID_INPUT, "expected the name of a test", field="test")
    source, place = directory(root, params, "regression"), directory(root, params, "root")
    if source == "." or (output + "/").casefold().startswith((source + "/").casefold()):
        raise ReaderError(REFUSED, "the new run would be written into this regression, open the folder above it",
                          field="output")
    base = os.path.normpath(os.path.join(root.real, source))
    metadata = read(os.path.join(base, regression.META), field=regression.META, missing=INCOMPLETE)
    results = read(os.path.join(base, regression.LINES), field=regression.LINES, missing=INCOMPLETE)
    if results.sha256 != check.digest(params, "resultsSha256"):
        raise ReaderError(STALE_REFERENCE, "the results changed after they were opened", field=regression.LINES)
    try:
        plan = read(os.path.join(base, regression.PLAN), field=regression.PLAN, missing=INCOMPLETE)
    except ReaderError as exc:
        if exc.code == INCOMPLETE:
            raise ReaderError(INCOMPLETE, f"{exc.path} does not exist, so the failed attempts cannot be repeated",
                              path=exc.path, field=regression.PLAN) from None
        raise
    try:
        doc = check.obj(strictjson.loads(metadata.data), "")
    except ReaderError as exc:
        raise exc.at(metadata.rel)
    opened = regression.read(base, root, strictjson.DEFAULT_MAX_DEPTH, metadata=(metadata, doc))
    if opened.summary.get("resultsSha256") != results.sha256:
        raise ReaderError(STALE_REFERENCE, "the results changed while they were read", field=regression.LINES)
    if opened.summary["partial"]:
        raise ReaderError(REFUSED, f"{results.rel} has lines that cannot be read, so the failed seeds are not certain",
                          path=results.rel, field=regression.LINES)
    # kirimasim-regress writes plan.json in the form that it hashes for the digest.
    if plan.sha256 != opened.summary["planDigest"]:
        raise ReaderError(REFUSED, f"{plan.rel} is not the plan of this regression", path=plan.rel, field=regression.PLAN)
    try:
        saved = check.obj(strictjson.loads(plan.data), "")
        if check.text(saved, "schema") != PLAN_SCHEMA:
            raise ReaderError(INVALID_INPUT, f"expected {PLAN_SCHEMA}", field="schema")
        runner = _runner(saved, test)
    except ReaderError as exc:
        raise exc.at(plan.rel)
    seeds = [item.row["seed"] for item in regression.replayable(opened.views["regression"]) if item.row["test"] == test]
    if not seeds:
        raise ReaderError(INVALID_INPUT, f"no attempt of {test} failed, so there is nothing to repeat", field="test")
    environment = uvm_regression.environment(root, opened, test, read)
    files = dict(zip(RERUN_INPUTS, (metadata, results, plan), strict=True))
    return {"test": test, "seeds": seeds, "regression": source, "root": place, "runner": runner,
            **({"environment": environment} if environment else {}),
            "inputs": {name: {"path": file.rel, "sha256": file.sha256} for name, file in files.items()},
            "stopSeconds": stop_wait(doc, len(seeds)),
            "args": rerun_arguments(source, place, test, output), "result": f"{output}/regression/{regression.META}"}


def jobs_may_remain(doc: Record) -> bool:
    """The tool names a job that it could not end, and leaves the first form of its file when it fails itself."""
    return doc.get("cleanup_error") is True or (doc.get("finished") is not True and doc.get("interrupted") is not True)


def matches(request: Record, doc: Record) -> bool:
    """Bind a new regression to the attempts that were confirmed. Its own words name no path here."""
    try:
        summary, selected = regression.summarize(doc)
    except ReaderError:
        return False
    inputs = request["inputs"]
    replay = doc.get("replay")
    return (isinstance(replay, dict) and replay.get("results_sha256") == inputs["results"]["sha256"]
            and summary["planDigest"] == inputs["plan"]["sha256"]
            and sorted((test, seed or "") for _, test, seed in selected)
            == sorted((request["test"], seed or "") for seed in request["seeds"]))
