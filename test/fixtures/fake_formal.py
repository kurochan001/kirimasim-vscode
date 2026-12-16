#!/usr/bin/env python3
"""A deterministic pair of checker stand-ins for the disposable test workspace."""

import json
import sys
from pathlib import Path

top, depth, source, destination = sys.argv[1:]
assert Path(source).is_file()
out = Path(destination)
out.mkdir()  # Parent only must exist.
backend = "native" if Path(sys.argv[0]).name.endswith("-native") else "informal"
assert out.name == backend
prop = {"id": "cp_enabled", "kind": "cover", "status": "COVERED", "sample": 0}
if backend == "native":
    prop["trace"] = [{"enable": 1}]
else:
    assert Path(sys.argv[0]).with_name("informal").exists()
    (out / "work").mkdir()
    prop["vcd"] = f"work/{top}.cp_enabled.vcd"
    (out / prop["vcd"]).write_text("$enddefinitions $end\n")
report = {"schema": "kirimasim-formal/1", "backend": backend, "top": top, "depth": int(depth),
          "assumptions": [], "properties": [prop], "status": "COVERED"}
if Path("wrong-fields.json").exists():
    report.update(json.loads(Path("wrong-fields.json").read_bytes()))
(out / "report.json").write_text(json.dumps(report))
sys.exit(4 if Path("wrong-exit").exists() else 0)
