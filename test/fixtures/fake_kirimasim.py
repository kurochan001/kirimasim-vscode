#!/usr/bin/env python3
"""Synthetic inspection and simulation for the disposable VS Code workspace."""

import hashlib
import json
import shutil
import sys
import time
from pathlib import Path

args = sys.argv[1:]
example = Path("docs/example")
for arg in args:
    if arg.startswith("./"):
        assert Path(arg).is_file()

if args[0] == "inspect":
    assert args[1] == "--top=demo"
    assert args[-2:] == ["--depth=all", "--format=json"]
    sys.stdout.buffer.write((example / "design.json").read_bytes())
    if args[2] == "./pending-inspect.sv":
        sys.stdout.buffer.flush()
        print("inspection written", file=sys.stderr, flush=True)
        deadline = time.monotonic() + 30
        while not Path("release-inspect").exists():
            if time.monotonic() >= deadline:
                sys.exit(2)
            time.sleep(0.05)
    sys.exit(0)


def option(name):
    return next(value.split("=", 1)[1] for value in args if value.startswith(name + "="))


result = Path(option("--result"))
if option("--top") == "hold":
    # Give the test control over the natural finish of each concurrent run.
    print("waiting for release", flush=True)
    deadline = time.monotonic() + 30
    while not (result.parent / "release").exists():
        if time.monotonic() >= deadline:
            sys.exit(2)
        time.sleep(0.05)

coverage = option("--coverage")
saved = example / "runs/example"
shutil.copyfile(saved / "idle.json", coverage)
doc = json.loads((saved / "idle-result.json").read_bytes())
doc["args"] = args
doc["files"]["coverage"] = [coverage]
if option("--top") == "source_table":
    # File numbers index the names in this file, as kirimasim 0.7.1 writes them.
    cov = json.loads(Path(coverage).read_bytes())
    cov["sources"] = [arg[2:] for arg in args if arg.startswith("./")]
    cov["directives"][0]["source"] = [0, 4, 17]
    cov["directives"][1]["source"] = [1, 1, 0]
    data = json.dumps(cov).encode()
    Path(coverage).write_bytes(data)
    doc["files"]["coverage_sha256"] = [hashlib.sha256(data).hexdigest()]
if any(arg.startswith("--wave=") for arg in args):
    wave = option("--wave")
    doc["files"]["waveforms"] = [wave]
    if option("--top") != "missing_wave":
        Path(wave).write_bytes(Path(wave).suffix.encode() + b"\n")
if option("--top") == "error_demo":
    doc["reports"]["error"] = 1
    doc["first_error"] = {"kind": "error", "message": "byte position token=private",
                          "file": args[-1][2:], "line": 4, "column": 17}
result.write_text(json.dumps(doc))
if option("--top") == "wrong_exit":
    sys.exit(2)
