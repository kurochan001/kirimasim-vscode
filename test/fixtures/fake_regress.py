#!/usr/bin/env python3
# Repeat the failed attempts of a saved regression as `kirimasim-regress run --rerun` does, without a simulator.
# With a plan in TOML instead, run its tests as `kirimasim-regress run` does. The first seed of a test passes.
# Files in the root of the plan choose the behaviour: fixed, slow, stubborn, leftover, refuse, other, crash, grace.

import hashlib
import json
import os
import signal
import subprocess
import sys
import time
import tomllib
from datetime import datetime, timezone
from pathlib import Path

whole = sys.argv[2] != "--rerun"
if whole:
    command, source, *options, out, output = sys.argv[1:]
    assert (command, out) == ("run", "--out")
    chosen = [options[i + 1] for i, word in enumerate(options) if word == "--test"]
    tags = [options[i + 1] for i, word in enumerate(options) if word == "--tag"]
    root = options[options.index("--root") + 1]
    waves = "--wave-rerun" in options
else:
    command, rerun, source, flag, root, select, test, waves, out, output = sys.argv[1:]
    assert (command, rerun, flag, select, waves, out) == ("run", "--rerun", "--root", "--test", "--wave-rerun", "--out")
    chosen = [test]
source, root, output = Path(source), Path(root), Path(output)
assert not output.exists()
if (root / "refuse").exists():
    sys.exit("error: no replayable attempt is selected")  # The real tool ends with 2 here.
if whole:
    model = tomllib.loads(source.read_text())
    saved_plan = json.dumps({"schema": "kirimasim-regress.plan/1", **model}).encode()
    failed = [{"schema": "kirimasim-regress.results/1", "kind": "test", "item": item["id"], "test": row["name"], "seed": seed,
               "exit_code": 1, "class": "fail"}
              for item in model["item"] for row in item["test"]
              if not (chosen or tags) or row["name"] in chosen or set(tags) & set(row.get("tags", [])) for seed in row["seeds"]]
    plan = {"file": str(source), "sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
            "digest": hashlib.sha256(saved_plan).hexdigest()}
else:
    raw = (source / "results.jsonl").read_bytes()
    saved = [json.loads(line) for line in raw.splitlines()]
    failed = [row for row in saved if row["kind"] == "test" and row["test"] == test and row["attempt"] == 1
              and not row["wave"] and (row["class"] in ("fail", "error", "timeout") or row["reason"] == "interrupted")]
    plan = json.loads((source / "regression.json").read_bytes())["plan"]
    saved_plan = (source / "plan.json").read_bytes()
start = datetime.now(timezone.utc).isoformat(timespec="seconds")
first = {row["test"]: row["seed"] for row in reversed(failed)} if whole else {}
stopped = []
signal.signal(signal.SIGTERM, lambda *_: stopped.append(True))
grace = root / "grace"  # Another setting than the saved regression has.
settings = {"run.grace": {"value": grace.read_text(), "from": "personal"}} if grace.exists() else {}
output.mkdir(parents=True)
(output / "plan.json").write_bytes(saved_plan)


def finish(finished, interrupted=False):
    other = (root / "other").exists()
    attempts = [{"item": row["item"], "test": "another" if other else row["test"], "seed": row["seed"]} for row in failed]
    replay = {} if whole else {"replay": {"source": source.name, "plan_digest": plan["digest"],
                                          "results_sha256": hashlib.sha256(raw).hexdigest(), "attempts": attempts}}
    (output / "regression.json").write_text(json.dumps({
        "schema": "kirimasim-regress.regression/1", "tool": "fake", "plan": plan,
        "selection": {"items": [], "tests": ["another"] if other else chosen, "tags": tags if whole else [], "priority": None, "not_selected": 0,
                      "random_seeds": whole and "--random-seeds" in options},
        "places": {"root": str(root.resolve()), "out": str(output.resolve()), "home": None},
        "start": start, "end": datetime.now(timezone.utc).isoformat(timespec="seconds") if finished or interrupted else None,
        "finished": finished, "interrupted": interrupted, "cleanup_error": interrupted and (root / "leftover").exists(), "jobs": 8, "settings": settings,
        **replay}))


def record(row, attempt, verdict, reason="", place=None):
    new = {**row, "attempt": attempt, "wave": attempt == 2, "class": verdict, "reason": reason, "known": False,
           "directory": place, "command": ["recorded"], "first_error": "UVM_ERROR tb/run.py(2) @ 5: again" if verdict == "fail" else ""}
    with open(output / "results.jsonl", "a") as lines:
        lines.write(json.dumps(new) + "\n")


finish(False)
if (root / "crash").exists():
    raise PermissionError("tb/run.py")
for row in failed:
    for attempt in (1, 2):
        place = f"runs/{row['test']}/{row['seed']}/attempt-{attempt}"
        (output / place / "out").mkdir(parents=True)
        (output / place / "output.log").write_text("UVM_ERROR @ 5: again\n")
        if "DV_UVM" in os.environ:  # As the runner of kirimasim-uvm-template records what it was told
            (output / place / "out/run.json").write_text(json.dumps({
                "schema": "kirimasim-uvm-template.run/1", "uvm": os.environ["DV_UVM"],
                "sync_random": os.environ["DV_SYNC_RANDOM"] == "1", "master": os.environ.get("DV_SYNC_MASTER_SEED")}))
        # The first run of a plan ends before that, so a regression that is still running has a count to show.
        if ((root / "slow").exists() or (root / "stubborn").exists()) and not (whole and row is failed[0]):
            # Each job has a session of its own, so a signal to this process never reaches it.
            job = subprocess.Popen(["sleep", "60"], start_new_session=True)
            (root / "group").write_text(str(os.getpgrp()))
            (root / "pid").write_text(str(job.pid))
            print("started", flush=True)
            while not stopped or (root / "stubborn").exists():
                time.sleep(0.02)
            print("stopping", flush=True)
            helper = subprocess.Popen(["sleep", "0.8"])  # As ps does, it belongs to the group of this process.
            if helper.wait():  # Longer than the extension gives the other tools.
                sys.exit("the helper was stopped too")
            job.kill()
            job.wait()
            for left in failed[failed.index(row):]:
                record(left, 1, "not run", "interrupted")
            (root / "signals").write_text(str(len(stopped)))
            finish(False, interrupted=True)
            sys.exit(130)
        if (root / "fixed").exists() or first.get(row["test"], ()) == row["seed"]:
            record(row, attempt, "pass", place=place)
            break
        if attempt == 2:
            (output / place / "out" / "waves.vcd").write_text("$enddefinitions $end\n#0\n")
        record(row, attempt, "fail", "exit code 1", place)
        if not waves:
            break
finish(True)
print(f"{len(failed)} {'started' if whole else 'repeated'}")
sys.exit(0 if '"class": "fail"' not in (output / "results.jsonl").read_text() else 1)
