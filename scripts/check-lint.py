"""P1. Compare fresh output from a trusted kirima-lint with the pinned editor examples."""

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "service"))

from kirimasim_reader.paths import Root
from kirimasim_reader.server import Service


def check(binary: Path, root: Path) -> None:
    shutil.copytree(ROOT / "test/fixtures/lint", root, dirs_exist_ok=True)
    reader = Service(Root(str(root)), max_json_depth=64, max_frame_bytes=1 << 20)
    for profile, source, rule, span in (("tb", "tb/check.sv", "KL-TB-001", [2, 8, 2, 18]),
                                        ("rtl", "rtl/shift.sv", "KL-RTL-001", [3, 13, 3, 24])):
        for lang in ("en", "ja"):
            command = [binary, "--profile", profile, "--lang", lang, "--format", "json", source]
            output = subprocess.run(command, cwd=root, capture_output=True, timeout=30)
            if output.returncode != 1:
                raise RuntimeError(f"{profile} {lang}: expected a completed run with a failing gate")
            fresh = root / "fresh.json"
            fresh.write_bytes(output.stdout)
            run = reader.open({"path": fresh.name, "lintSelection": f"{profile}/selected.json"})
            items = reader.list({"runId": run["runId"], "view": "lint"})["items"]
            if len(items) != 1 or items[0]["ruleId"] != rule or items[0]["range"] != span:
                raise RuntimeError(f"{profile} {lang}: unexpected rule or range")
            expected = json.loads((root / profile / f"report.{lang}.json").read_bytes())
            if json.loads(output.stdout) != expected:
                raise RuntimeError(f"{profile} {lang}: the report changed, review the upstream contract")
            reader.close({"runId": run["runId"]})
            print(f"{profile} {lang}: {rule} at {span}, full report matched")


def check_mixed(binary: Path, root: Path) -> None:
    """Build the selection before running the tool. Do not trust the report for expected inputs."""
    config = root / "mixed.toml"
    config.write_text('version = 1\nprofile = "mixed"\nrtlDirs = ["rtl"]\ntbDirs = ["tb"]\n'
                      'sources = ["rtl/shift.sv", "tb/check.sv"]\n', encoding="utf-8")
    selected = json.loads((root / "rtl/selected.json").read_bytes())
    selected["profile"] = "mixed"
    selected["inputs"][0]["role"] = "rtl"
    tb = json.loads((root / "tb/selected.json").read_bytes())
    selected["inputs"].append(tb["inputs"][0] | {"role": "tb"})
    selected["configuration"].update(sources=["rtl/shift.sv", "tb/check.sv"], roleDirs={"rtl": "rtl", "tb": "tb"})
    selected["setupFiles"] = [{"path": config.name, "sha256": hashlib.sha256(config.read_bytes()).hexdigest()}]
    (root / "mixed.json").write_text(json.dumps(selected), encoding="utf-8")
    output = subprocess.run([binary, "--config", config.name, "--format", "json"], cwd=root, capture_output=True, timeout=30)
    if output.returncode != 1:
        raise RuntimeError("expected a completed mixed run with a failing gate")
    (root / "fresh.json").write_bytes(output.stdout)
    reader = Service(Root(str(root)), max_json_depth=64, max_frame_bytes=1 << 20)
    run = reader.open({"path": "fresh.json", "lintSelection": "mixed.json"})
    rows = reader.list({"runId": run["runId"], "view": "lint"})["items"]
    if sorted(row["ruleId"] for row in rows) != ["KL-RTL-001", "KL-TB-001"]:
        raise RuntimeError("mixed: unexpected rules")
    config.write_bytes(config.read_bytes() + b"# changed\n")
    if "changed" not in reader.check({"runId": run["runId"], "paths": []}):
        raise RuntimeError("editing mixed.toml did not invalidate the report")
    reader.close({"runId": run["runId"]})
    print("mixed: both rules matched, changing the TOML file invalidated the selection")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mixed", action="store_true", help="also check a CLI with TOML and setupFiles support")
    parser.add_argument("binary", type=Path, help="trusted kirima-lint executable")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="kirimasim-lint-") as directory:
        binary = args.binary.resolve(strict=True)
        check(binary, Path(directory))
        if args.mixed:
            check_mixed(binary, Path(directory))
