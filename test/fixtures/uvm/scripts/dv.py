"""Offline stand-in for create/1. Only the test suite uses this script."""

import argparse
import json
import os
import signal
import sys
import time
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("command", choices=["create"])
parser.add_argument("--json", action="store_true", required=True)
parser.add_argument("--name", required=True)
parser.add_argument("--output", type=Path, required=True)
parser.add_argument("--copyright")
parser.add_argument("--git-init", action="store_true")
parser.add_argument("--apply", action="store_true")
parser.add_argument("--expect-plan-id")
args = parser.parse_args()
output = args.output
root = Path(__file__).resolve().parents[1]
example = root / "schemas/examples/create-1"
doc = json.loads((example / "preview-warning.json").read_text())
doc["project"] = {"name": args.name, "output": str(output)}
print("private-uvm-diagnostic", file=sys.stderr)
if args.name == "crash":
    os.kill(os.getpid(), signal.SIGKILL)
if args.name == "flood":
    sys.stdout.write("x" * 1100000)
    sys.exit(0)
if args.name == "noisy":
    sys.stderr.write("x" * 100000)
if args.name == "bad":
    print("not JSON")
    sys.exit(0)
if args.name == "wrong":
    doc["project"]["output"] += "-other"
if args.name == "reserved":
    doc.update(status="error", errors=[{"code": "INVALID_PROJECT_NAME", "message": "Reserved name"}])
    print(json.dumps(doc))
    sys.exit(2)
if args.name == "gitmissing":
    doc.update(status="error", errors=[{"code": "TOOL_MISSING", "message": "Install Git"}])
    print(json.dumps(doc))
    sys.exit(3)
if args.name == "version":
    doc["schema"] = "kirimasim-uvm-template.create/2"
if args.name == "inject":
    doc["entryPoints"]["guide"] = "../outside.md"
if args.apply:
    assert args.name not in ("inject", "wrong", "version")
    assert args.expect_plan_id == doc["planId"]
    assert sys.argv[-3:] == ["--apply", "--expect-plan-id", doc["planId"]]
    if args.name == "changed":
        print((example / "error-template-changed.json").read_text())
        sys.exit(1)
    if args.name == "mismatch":
        doc["planId"] = "sha256:" + "0" * 64
    if args.name in ("slow", "late"):
        def cancel(*_):
            if args.name == "slow":
                doc.update(status="error", errors=[{"code": "INTERRUPTED", "message": "Stopped"}])
                print(json.dumps(doc))
                sys.exit(1)
            raise KeyboardInterrupt()
        signal.signal(signal.SIGTERM, cancel)
        (output.parent / "started").touch()
        try:
            time.sleep(10)
        except KeyboardInterrupt:
            pass
    output.mkdir()
    doc["status"] = "created"
    (output / "project.toml").write_text('schema="kirimasim-uvm-template.project/1"\nrole="project"\n'
                                        f'name="{args.name}"\n')
    for file in doc["entryPoints"].values():
        path = output / file
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("## Step 4: items\n## Step 5: plan\n")
    if args.name == "linked":
        (output / "README.md").unlink()
        (output / "README.md").symlink_to(root / "scripts/dv.py")
    if args.git_init:
        (output / ".git").mkdir()
else:
    assert args.expect_plan_id is None
print(json.dumps(doc))
