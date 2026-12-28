#!/usr/bin/env python3
# Repeat the failed attempts of a saved regression as `kirimasim-regress run --rerun` does, without a simulator.
# Files in the root of the plan choose the behaviour: fixed, slow, stubborn, refuse, other, crash, grace.

import hashlib
import json
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

command, rerun, source, flag, root, select, test, waves, out, output = sys.argv[1:]
assert (command, rerun, flag, select, waves, out) == ("run", "--rerun", "--root", "--test", "--wave-rerun", "--out")
source, root, output = Path(source), Path(root), Path(output)
assert not output.exists()
if (root / "refuse").exists():
    sys.exit("error: no replayable attempt is selected")  # The real tool ends with 2 here.
raw = (source / "results.jsonl").read_bytes()
saved = [json.loads(line) for line in raw.splitlines()]
failed = [row for row in saved if row["kind"] == "test" and row["test"] == test and row["attempt"] == 1
          and not row["wave"] and (row["class"] in ("fail", "error", "timeout") or row["reason"] == "interrupted")]
plan = json.loads((source / "regression.json").read_bytes())["plan"]
stopped = []
signal.signal(signal.SIGTERM, lambda *_: stopped.append(True))
grace = root / "grace"  # Another setting than the saved regression has.
settings = {"run.grace": {"value": grace.read_text(), "from": "personal"}} if grace.exists() else {}
output.mkdir(parents=True)
(output / "plan.json").write_bytes((source / "plan.json").read_bytes())


def finish(finished, interrupted=False):
    attempts = [{"item": row["item"], "test": "another" if (root / "other").exists() else test, "seed": row["seed"]}
                for row in failed]
    (output / "regression.json").write_text(json.dumps({
        "schema": "kirimasim-regress.regression/1", "tool": "fake", "plan": plan,
        "selection": {"items": [], "tests": [test], "tags": [], "priority": None, "not_selected": 0},
        "places": {"root": str(root.resolve()), "out": str(output.resolve()), "home": None},
        "finished": finished, "interrupted": interrupted, "cleanup_error": False, "jobs": 8, "settings": settings,
        "replay": {"source": source.name, "plan_digest": plan["digest"],
                   "results_sha256": hashlib.sha256(raw).hexdigest(), "attempts": attempts}}))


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
        place = f"runs/{test}/{row['seed']}/attempt-{attempt}"
        (output / place / "out").mkdir(parents=True)
        (output / place / "output.log").write_text("UVM_ERROR @ 5: again\n")
        if "DV_UVM" in os.environ:  # As the runner of kirimasim-uvm-template records what it was told
            (output / place / "out/run.json").write_text(json.dumps({
                "schema": "kirimasim-uvm-template.run/1", "uvm": os.environ["DV_UVM"],
                "sync_random": os.environ["DV_SYNC_RANDOM"] == "1", "master": os.environ.get("DV_SYNC_MASTER_SEED")}))
        if (root / "slow").exists() or (root / "stubborn").exists():
            # Each job has a session of its own, so a signal to this process never reaches it.
            job = subprocess.Popen(["sleep", "60"], start_new_session=True)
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
            for left in failed:
                record(left, 1, "not run", "interrupted")
            (root / "signals").write_text(str(len(stopped)))
            finish(False, interrupted=True)
            sys.exit(130)
        if (root / "fixed").exists():
            record(row, attempt, "pass", place=place)
            break
        if attempt == 2:
            (output / place / "out" / "waves.vcd").write_text("$enddefinitions $end\n#0\n")
        record(row, attempt, "fail", "exit code 1", place)
finish(True)
print(f"{len(failed)} repeated")
sys.exit(0 if (root / "fixed").exists() else 1)
