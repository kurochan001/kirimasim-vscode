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

if args[0] == "inspect" and args[-1] == "--schematic":
    if args[1] == "--top=old":
        print("kirimasim: error: invalid inspect option '--schematic' (CLI.md 2.9)", file=sys.stderr)
        sys.exit(2)
    assert args[1:-1] == ["--top=accumulator", "./test/fixtures/schematic.sv", "--depth=all", "--format=json"]
    sys.stdout.buffer.write((example / "schematic.json").read_bytes())
    sys.exit(0)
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
if option("--top") == "old" and "--wave-digest=sha256" in args:
    # kirimasim 0.7.1 writes a result for a command that it refuses.
    print("kirimasim: error: unknown option '--wave-digest=sha256'", file=sys.stderr)
    result.write_text(json.dumps({
        "schema": "kirimasim.result/1", "tool": {"name": "kirimasim", "version": "0.7.1"}, "args": args, "seed": 0,
        "stage": "command_line", "exit_code": 2,
        "first_error": {"kind": "command_line", "message": "unknown option '--wave-digest=sha256'"},
        "files": {"waveforms": [], "coverage": []}, "timing": {"wall_s": 0.0, "cpu_s": 0.0}}))
    sys.exit(2)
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
if option("--top") == "control":
    assert args[4:] == ["--code-coverage=line,branch,expression,fsm", "./test/fixtures/control.sv"]
    shutil.copyfile(example / "control-coverage.json", coverage)
    doc["end"]["time"] = {"steps": "8", "precision": "1ns", "text": "8 ns"}
elif option("--top") == "toggle_demo":
    assert args[4:] == ["--code-coverage=line,branch,toggle,expression,fsm", "./test/fixtures/toggle.sv"]
    data = json.loads((example / "toggle.json").read_bytes())
    Path(coverage).write_text(json.dumps(data | {"sources": [args[-1][2:]]}))
    doc["end"]["time"] = {"steps": "50", "precision": "1ns", "text": "50 ns"}
elif option("--top") == "coverage_position":
    # The first source table entry is outside the coverage root. The only CLI input is entry 1.
    data = json.loads(Path(coverage).read_bytes())
    data.update(sources=["", args[-1][2:]], directives=[])
    data["code"] = {"definitions": "code-1", "kinds": ["line"], "scopes": [], "unmeasured": [],
                    "points": [{"kind": "line", "instance": "coverage_position", "source": [1, 3, column],
                                "ordinal": 0, "arm": "", "count": 1} for column in (17, 24)]}
    Path(coverage).write_text(json.dumps(data))
if option("--top") in ("control", "toggle_demo", "coverage_position"):
    doc["files"]["coverage_sha256"] = [hashlib.sha256(Path(coverage).read_bytes()).hexdigest()]
    doc["tool"] = {"name": "kirimasim", "version": "0.7.1"}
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
    if "--wave-digest=sha256" in args:
        doc["files"]["waveforms_sha256"] = [hashlib.sha256(Path(wave).read_bytes()).hexdigest()
                                            if option("--top") != "missing_wave" else None]
if option("--top") == "error_demo":
    doc["reports"]["error"] = 1
    doc["first_error"] = {"kind": "error", "message": "byte position token=private",
                          "file": args[-1][2:], "line": 4, "column": 17}
result.write_text(json.dumps(doc))
if option("--top") == "wrong_exit":
    sys.exit(2)
