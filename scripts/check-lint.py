"""Compare a trusted kirima-lint with the editor reader, saved examples and review decisions."""

import argparse
import hashlib
from itertools import product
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


def check_arguments(binary: Path, root: Path) -> None:
    """Match macro argument and randomization locations from the current CLI in both languages."""
    reader = Service(Root(str(root)), max_json_depth=64, max_frame_bytes=1 << 20)
    for case, source, status, expected in (
        ("macro", "macro/check.sv", 0, (("?", "%s"), ("?", "%s"))),
        ("random", "random/stimulus.sv", 1, (("assert",), ("addr",) * 4)),
    ):
        lines = (root / source).read_text(encoding="utf-8").splitlines()

        def spelling(span: list[int]) -> str:
            line, start, end_line, end = span
            if line != end_line:
                raise RuntimeError("expected a single-line spelling")
            return lines[line].encode("utf-16-le")[start * 2:end * 2].decode("utf-16-le")

        for lang in ("en", "ja"):
            command = [binary, "--profile", "tb", "--lang", lang, "--format", "json", source]
            output = subprocess.run(command, cwd=root, capture_output=True, timeout=30)
            pinned = root / case / f"report.{lang}.json"
            if output.returncode != status or json.loads(output.stdout) != json.loads(pinned.read_bytes()):
                raise RuntimeError(f"{case} {lang}: CLI result differs from the pinned report")
            (root / "fresh.json").write_bytes(output.stdout)
            run = reader.open({"path": "fresh.json", "lintSelection": f"{case}/selected.json"})
            items = reader.list({"runId": run["runId"], "view": "lint"})["items"]
            if case == "macro":
                if any("range" in row or row.get("reason") != "macro" or "comparison" in row for row in items):
                    raise RuntimeError("unexpected mark or edit for an expansion")
            elif [spelling(row["range"]) for row in items] != ["tr.randomize()", "=="]:
                raise RuntimeError("unexpected randomization ranges")
            if tuple(tuple(spelling(link["range"]) for link in row["related"]) for row in items) != expected:
                raise RuntimeError(f"{case} {lang}: unexpected related locations")
            reader.close({"runId": run["runId"]})
            print(f"{case} {lang}: report and related spellings matched")


def check_ranges(binary: Path, root: Path) -> None:
    """Compare saved and fresh editor ranges with independently emitted SARIF UTF-16 coordinates."""
    trial = root / "range-check"
    trial.mkdir()
    reader = Service(Root(str(trial.resolve())), max_json_depth=64, max_frame_bytes=1 << 20)

    def read(report: bytes, selection: dict) -> list[dict]:
        (trial / "selected.json").write_text(json.dumps(selection))
        (trial / "report.json").write_bytes(report)
        run = reader.open({"path": "report.json", "lintSelection": "selected.json"})
        items = reader.list({"runId": run["runId"], "view": "lint"})["items"]
        reader.close({"runId": run["runId"]})
        return items

    def editor(rows: list[dict]) -> list[tuple]:
        return [(r["file"], r["range"]) for r in rows if "range" in r]

    def sarif(rows: list[dict]) -> list[tuple]:
        results = []
        for row in rows:
            location = row["physicalLocation"]
            region = location["region"]
            span = [region[key] - 1 for key in ("startLine", "startColumn", "endLine", "endColumn")]
            results.append((location["artifactLocation"]["uri"], span))
        return results

    runs = primary = related = 0
    for case, lang in product(("rtl", "tb", "macro", "random"), ("en", "ja")):
        selection = json.loads((root / case / "selected.json").read_bytes())
        source, = selection["inputs"]
        name = source["path"]
        data = (root / name).read_bytes()
        path = trial / name
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(data)
        pinned = (root / case / f"report.{lang}.json").read_bytes()
        expected = read(pinned, selection)
        code = json.loads(pinned)["exitCode"]
        for bom, newline in product((b"", b"\xef\xbb\xbf"), (b"\n", b"\r\n", b"\r")):
            raw = bom + data.replace(b"\r\n", b"\n").replace(b"\n", newline)
            path.write_bytes(raw)
            source["sha256"] = hashlib.sha256(raw).hexdigest()
            context = f"{case} {lang} BOM={bool(bom)} newline={newline!r}"

            def invoke(fmt: str) -> bytes:
                cmd = [binary, "--profile", selection["profile"], "--lang", lang, "--format", fmt, name]
                result = subprocess.run(cmd, cwd=trial, capture_output=True, timeout=30)
                if result.returncode != code:
                    raise RuntimeError(f"{context}: {fmt} exited {result.returncode}, expected {code}")
                return result.stdout

            items = read(invoke("json"), selection)
            run, = json.loads(invoke("sarif"))["runs"]
            if run["columnKind"] != "utf16CodeUnits" or not len(items) == len(expected) == len(run["results"]):
                raise RuntimeError(f"{context}: unexpected column kind or finding count")
            for saved, item, result in zip(expected, items, run["results"], strict=True):
                if not saved["ruleId"] == item["ruleId"] == result["ruleId"]:
                    raise RuntimeError(f"{context}: rule mismatch")
                for key, old, new in (("locations", [saved], [item]),
                                      ("relatedLocations", saved.get("related", []), item.get("related", []))):
                    if not editor(old) == editor(new) == sarif(result.get(key, [])):
                        raise RuntimeError(f"{context}: {item['ruleId']} {key} differ")
                primary += len(editor([item]))
                related += len(editor(item.get("related", [])))
            runs += 1
    print(f"ranges: {runs} cases, {primary} primary and {related} related ranges matched saved reports and SARIF")


def check_project(binary: Path, root: Path) -> None:
    """Read current mixed output against the independently pinned, language-specific gate receipts."""
    reader = Service(Root(str(root)), max_json_depth=64, max_frame_bytes=1 << 20)
    for lang in ("en", "ja"):
        command = [binary, "--config", "lint.toml", "--lang", lang, "--format", "json",
                   "--baseline", "baseline.json", "--waivers", "waivers.json"]
        output = subprocess.run(command, cwd=root, capture_output=True, timeout=30)
        receipt = f"{lang}/selected.json"
        if output.returncode != json.loads((root / receipt).read_bytes())["exitCode"]:
            raise RuntimeError(f"project {lang}: unexpected exit code {output.returncode}")
        fresh = root / "fresh.json"
        fresh.write_bytes(output.stdout)
        run = reader.open({"path": fresh.name, "lintSelection": receipt})
        rows = reader.list({"runId": run["runId"], "view": "lint"})["items"]
        if [r["status"] for r in rows] != ["known-debt", "new", "waived"]:
            raise RuntimeError(f"project {lang}: unexpected review status")
        waiver = json.loads((root / "waivers.json").read_bytes())["entries"][0]
        if rows[2].get("waiver") != {k: waiver[k] for k in ("reason", "reviewer", "expires")}:
            raise RuntimeError(f"project {lang}: waiver details differ from the selected file")
        if (rows[0]["related"][1].get("file") != "rtl/sample.svh"
                or rows[1].get("range") != [5, 20, 5, 30]
                or [r.get("comparison", {}).get("intents") for r in rows]
                != [None, ["reject-unknown", "match-unknown"], None]):
            raise RuntimeError(f"project {lang}: unexpected related declaration, comparison range or preview")
        reader.close({"runId": run["runId"]})
        gate = reader.open({"path": f"{lang}/report.json", "lintSelection": receipt, "lintGate": True})
        if gate["gate"] != "fail" or gate["clean"] or gate["total"] != 3:
            raise RuntimeError(f"project {lang}: gate outcome differs from the selected report")
        reader.close({"runId": gate["runId"]})
        print(f"project {lang}: gate, receipt, known debt, new comparison and waiver matched")


def check_policy(binary: Path, root: Path) -> None:
    """Compare independent policy counts with native notes, including a clean gate."""
    selected = json.loads((root / "tb/selected.json").read_bytes())
    trial = root / "policy-check"
    (trial / "tb").mkdir(parents=True)
    name = "tb/check.sv"
    source = trial / name
    original = (root / name).read_text(encoding="utf-8")
    source.write_text(original, encoding="utf-8")
    line = next(line for line in original.splitlines() if "got != exp" in line)
    command = [binary, "--profile", "tb", "--format"]
    candidate = subprocess.run([*command, "baseline", name], cwd=trial, capture_output=True, timeout=30)
    if candidate.returncode != 1:
        raise RuntimeError("policy: expected a baseline candidate for the testbench warning")
    entry, = json.loads(candidate.stdout)["entries"]
    expired = dict(entry, reason="exercise the expiry check", reviewer="fixture", expires="2000-01-01")
    reader = Service(Root(str(trial.resolve())), max_json_depth=64, max_frame_bytes=1 << 20)
    for text, kind, target, notes, code in (
        (original.replace(line, line + "\n" + line), "baseline", entry, ["ambiguous"], 1),
        (original.replace("got != exp", "got !== exp"), "baseline", entry, ["unmatched"], 0),
        (original.replace("got != exp", "got !== exp"), "waivers", expired, ["expired", "unused"], 0),
        (original, "waivers", expired, ["expired"], 1),
    ):
        source.write_text(text, encoding="utf-8")
        policy = trial / "policy.json"
        policy.write_text(json.dumps({"schema": f"kirima-lint.{kind}/1", "entries": [target]}))
        selected["configuration"]["policyFiles"] = {kind: {"path": policy.name,
                                                           "sha256": hashlib.sha256(policy.read_bytes()).hexdigest()}}
        selected["inputs"][0]["sha256"] = hashlib.sha256(source.read_bytes()).hexdigest()
        (trial / "selected.json").write_text(json.dumps(selected))
        for lang in ("en", "ja"):
            result = subprocess.run([*command, "json", "--lang", lang, "--" + kind, policy.name, name],
                                    cwd=trial, capture_output=True, timeout=30)
            report = json.loads(result.stdout)
            if result.returncode != code or sorted(n["kind"] for n in report["policyNotes"]) != notes:
                raise RuntimeError(f"policy {lang}: expected exit {code} and {notes}")
            (trial / "report.json").write_bytes(result.stdout)
            run = reader.open({"path": "report.json", "lintSelection": "selected.json"})
            counts = run["policyCounts"]
            if run["clean"] != (code == 0) or sum(counts.values()) != len(notes) or any(counts[k] != 1 for k in notes):
                raise RuntimeError(f"policy {lang}: counts or gate differ for {notes}")
            reader.close({"runId": run["runId"]})
        print(f"policy en/ja: {', '.join(notes)} matched on exit {code}")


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


def check_headers(binary: Path, root: Path) -> None:
    """The old header and its hash stay valid even when another directory takes precedence."""
    for directory in ("src", "first", "lib"):
        (root / directory).mkdir()
    source = root / "src/d.sv"
    header = root / "lib/part.svh"
    source.write_text('`include "part.svh"\nmodule d; endmodule\n', encoding="utf-8")
    header.write_text("// header\n", encoding="utf-8")
    selected = json.loads((root / "rtl/selected.json").read_bytes())
    selected["configuration"].update(sources=["src/d.sv"], includeDirs=["first", "lib"])
    selected["inputs"] = [
        {"path": "lib/part.svh", "sha256": hashlib.sha256(header.read_bytes()).hexdigest()},
        {"path": "src/d.sv", "sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
         "includes": [{"name": "part.svh", "path": "lib/part.svh"}]},
    ]
    (root / "headers.json").write_text(json.dumps(selected), encoding="utf-8")
    output = subprocess.run([binary, "--profile", "rtl", "--format", "json", "-Ifirst", "-Ilib", "src/d.sv"],
                            cwd=root, capture_output=True, timeout=30, check=True)
    (root / "fresh.json").write_bytes(output.stdout)
    reader = Service(Root(str(root)), max_json_depth=64, max_frame_bytes=1 << 20)
    run = reader.open({"path": "fresh.json", "lintSelection": "headers.json"})
    for relative in ("first/part.svh", "src/part.svh"):
        shadow = root / relative
        shutil.copyfile(header, shadow)
        changed = reader.check({"runId": run["runId"], "paths": []}).get("changed", {})
        if changed.get("path") != relative:
            raise RuntimeError(f"a new header at {relative} did not invalidate the report")
        shadow.unlink()
    reader.close({"runId": run["runId"]})
    print("includes: identical higher-priority and parent-directory headers both invalidated the report")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__,
                                     epilog="Without --current or --project, require the original P1 reports at 69acccd.")
    parser.add_argument("--current", action="store_true",
                        help="check current RTL, testbench, macro and randomization ranges against SARIF, "
                             "plus --project --arguments --policy --mixed --includes")
    parser.add_argument("--arguments", action="store_true",
                        help="also check macro argument locations and randomization constraints")
    parser.add_argument("--project", action="store_true",
                        help="use the mixed project with review status and receipts instead of the original P1 fixtures")
    parser.add_argument("--policy", action="store_true", help="also compare baseline and waiver counts with policyNotes")
    parser.add_argument("--mixed", action="store_true", help="also check a CLI with TOML and setupFiles support")
    parser.add_argument("binary", type=Path, help="trusted kirima-lint executable")
    parser.add_argument("--includes", action="store_true", help="also check a CLI that records inputs[].includes")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="kirimasim-lint-") as directory:
        binary = args.binary.resolve(strict=True)
        root = Path(directory)
        shutil.copytree(ROOT / "test/fixtures/lint", root, dirs_exist_ok=True)
        if args.current:
            check_ranges(binary, root)
        if args.current or args.project:
            check_project(binary, root / "project")
        else:
            check(binary, root)
        if args.current or args.arguments:
            check_arguments(binary, root)
        if args.current or args.policy:
            check_policy(binary, root)
        if args.current or args.mixed:
            check_mixed(binary, root)
        if args.current or args.includes:
            check_headers(binary, root)
