#!/usr/bin/env python3
# Run the tests of the item table as `dv.py regress` of kirimasim-uvm-template does, without a simulator.
# fake_regress.py must lie beside this file. Files in the root of the project choose its behaviour, and here:
# absent (a tool is missing), table (the parts come from another item table), unlisted (the summary leaves a part out).

import argparse
import json
import os
import subprocess
import sys
from collections import Counter
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("command", choices=["regress"])
parser.add_argument("--tag", nargs="+", default=["smoke"])
for option in ("--wave-rerun", "--evidence", "--formal"):
    parser.add_argument(option, action="store_true")
parser.add_argument("--out", type=Path, required=True)
asked = parser.parse_args()
if Path("absent").exists():
    print("dv.py: not run: kirimasim was not found", file=sys.stderr)
    sys.exit(3)
[table] = Path("vplan").glob("*_items.toml")
if Path("table").exists():
    other = Path("other_items.toml")
    other.write_text(table.read_text() + "\n")
    table = other
print("building", flush=True)
nightly = asked.tag == ["nightly"]
parts = {"sim": ["functional"] if nightly else asked.tag, **({"evidence": ["evidence"]} if nightly or asked.evidence else {}),
         **({"formal": ["formal"]} if nightly or asked.formal else {})}
states, summary = [], {}
for part, tags in parts.items():
    options = [*(["--random-seeds"] if nightly and part == "sim" else []), *(["--wave-rerun"] if asked.wave_rerun and part == "sim" else []),
               *(word for tag in tags for word in ("--tag", tag))]
    # A signal ends this script at once, and it passes none on, as the script of the template does.
    states.append(subprocess.run([sys.executable, str(Path(__file__).with_name("fake_regress.py")), "run", str(table), "--root", os.getcwd(),
                                  *options, "--out", str(asked.out / part)]).returncode)
    meta = json.loads((asked.out / part / "regression.json").read_text())
    rows = [json.loads(line) for line in (asked.out / part / "results.jsonl").read_text().splitlines()]
    results = Counter(row["class"] for row in rows if not row["wave"])
    summary[part] = {"tags": tags, "start": meta["start"], "end": meta["end"], "jobs": sum(results.values()), "results": results}
if Path("unlisted").exists():
    summary.popitem()
(asked.out / "summary.json").write_text(json.dumps({
    "schema": "kirimasim-uvm-template.regression/1", "run": asked.out.name, "date": "2026-12-28",
    "source": {"commit": None, "changed": None}, "tools": {"kirimasim": "0.7.5"}, "master_seed": None,
    "partial": False, "items": {"FUNC-1": "FAIL"}, "parts": summary, "failures": []}))
sys.exit(1 if any(states) else 0)
