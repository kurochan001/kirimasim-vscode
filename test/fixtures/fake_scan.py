#!/usr/bin/env python3
# Return a complete saved U0 example in the scanner-owned directory. Report
# the inputs we actually read, or deliberately change one of their hashes.

import hashlib
import json
import shutil
import sys
from pathlib import Path

command, plan, flag, output = sys.argv[1:]
assert command == "scan" and flag == "--out"
assert not Path(output).exists()
path = Path(plan)
doc = json.loads(path.read_bytes())
sim = doc["simulation"]


def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def entry(role, text):
    return {"role": role, "path": text, "sha256": digest(path.parent / text)}


shutil.copytree("docs/example/scan", output)
manifest = Path(output) / "manifest.json"
data = json.loads(manifest.read_bytes())
data.update(argv=sys.argv[1:], plan={"path": plan, "sha256": digest(path)}, inputs=[
    entry("result", sim["result"]), entry("coverage", sim["coverage"]),
    *(entry("simulation-source", src) for src in sim["sources"]),
    entry("formal-source", doc["formal"]["source"])])
if Path("mismatch").exists():
    data["inputs"][-1]["sha256"] = "0" * 64
manifest.write_text(json.dumps(data))
