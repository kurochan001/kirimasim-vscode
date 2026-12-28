"""Opt-in IO-03 check. Exercise both trusted checkers on temporary copies of bundled RTL."""

import argparse
import hashlib
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "service"))

from kirimasim_reader.execution import Execution, TERMINAL
from kirimasim_reader.paths import Root
from kirimasim_reader.server import Service


def require(condition: bool, message: str) -> None:
    if not condition:
        raise RuntimeError(message)


def check(directory: Path, native: Path, informal: Path) -> None:
    reader = Service(Root(str(directory)), max_frame_bytes=1 << 20, max_json_depth=64)
    original = (ROOT / "test/fixtures/unr/gate.sv").read_bytes()
    assertion = b"  ap_enabled: assert property (@(posedge clk) enable);\n"
    enabled = b"  as_enabled: assume property (@(posedge clk) enable);\n"
    disabled = b"  as_disabled: assume property (@(posedge clk) !enable);\n"
    outputs = set()
    for source, extra, expected, code, assumptions in [
        ("gate 例.sv", b"", "COVERED", 0, []),
        ("gate $fail.sv", assertion, "FAILED", 1, []),
        ("one.sv", enabled, "INCONCLUSIVE", 4, ["as_enabled"]),
        ("none.sv", enabled + disabled, "INCONSISTENT", 2, ["as_enabled", "as_disabled"]),
    ]:
        content = original.replace(b"endmodule", extra + b"endmodule")
        (directory / source).write_bytes(content)
        print(f"{source} SHA-256 {hashlib.sha256(content).hexdigest()}")
        for backend, tool in (("native", native), ("informal", informal)):
            job = Execution(reader.root, str(tool))
            try:
                preview = job.preview({"kind": "formal", "backend": backend, "sources": [source],
                                       "top": "gate", "depth": 3, "timeoutSeconds": 60})
                output = directory / preview["output"]
                require(output not in outputs and not output.exists(), "output directory reused")
                outputs.add(output)
                ref = {"runId": preview["runId"]}
                status = job.start(ref)
                while status["state"] not in TERMINAL:
                    time.sleep(0.05)
                    status = job.status(ref)
                require(status["state"] == "finished" and status["exitCode"] == code and "exitMismatch" not in status,
                        f"{backend} returned an unexpected exit code")
                require(status.get("result") == preview["result"], f"{backend} report missing or mismatched")
                record = reader.open({"path": preview["output"] + "/completion.json"})
                require(record["state"] == "finished" and record["recordedExitCode"] == code, "wrong completion")
                live = reader.open({"path": status["result"], "expectedSha256": status["resultSha256"], "cwd": "."})
                opened = reader.open({"path": status["result"], "fromExecution": record["runId"]})
                require(live["result"] == opened["result"] and opened["recordedExitCode"] == code,
                        "formal result or exit code changed on reopen")
                require(opened["result"]["sha256"] == status["resultSha256"], "report changed")
                require(opened["status"] == expected and opened["backend"] == backend, "wrong overall verdict or tool")
                require(opened["assumptions"] == assumptions, "wrong assumptions")
                items = reader.list({"runId": opened["runId"], "view": "formal", "limit": 10})["items"]
                verdicts = {"cp_enabled": "COVERED", "cp_disabled": "COVERED"}
                if expected == "FAILED":
                    verdicts["ap_enabled"] = "FAILED"
                elif expected == "INCONCLUSIVE":
                    verdicts["cp_disabled"] = "NOT_REACHED" if backend == "native" else "INCONCLUSIVE"
                elif expected == "INCONSISTENT":
                    verdicts = {"cp_enabled": "INCONCLUSIVE", "cp_disabled": "INCONCLUSIVE"}
                require({row["id"]: row["status"] for row in items} == verdicts, "wrong individual verdicts")
                witnesses = 0
                for row in items:
                    detail = reader.detail({"runId": opened["runId"], "itemId": row["itemId"]})
                    if row["status"] in ("COVERED", "FAILED"):
                        evidence = "trace" if backend == "native" else "vcd"
                        require(bool(detail.get(evidence)), f"no usable {evidence} for {row['id']}")
                        witnesses += 1
                    else:
                        require(not {"trace", "vcd", "sample"}.intersection(detail), "unexpected evidence")
                print(f"{backend} {expected} (exit {code}), evidence for {witnesses}/{len(items)} properties")
            finally:
                job.close()
        require((directory / source).read_bytes() == content, "DUT changed")
    require(all((out / "completion.json").is_file() for out in outputs), "missing completion record")
    vectors(reader, directory, native, informal)
    conditions(reader, directory, native)
    antecedents(reader, directory, native)
    combinational(reader, directory, native)


def vectors(reader: Service, directory: Path, native: Path, informal: Path) -> None:
    """Both checkers reach the same sample, and the native one writes vectors as binary digits."""
    source = "budget.sv"
    (directory / source).write_bytes((ROOT / "test/fixtures/formal" / source).read_bytes())
    for backend, tool in (("native", native), ("informal", informal)):
        job = Execution(reader.root, str(tool))
        try:
            preview = job.preview({"kind": "formal", "backend": backend, "sources": [source],
                                   "top": "budget", "depth": 6, "timeoutSeconds": 60})
            ref = {"runId": preview["runId"]}
            status = job.start(ref)
            while status["state"] not in TERMINAL:
                time.sleep(0.05)
                status = job.status(ref)
            require(status["state"] == "finished" and status["exitCode"] == 1, f"{backend} did not fail ap_limit")
            opened = reader.open({"path": status["result"], "expectedSha256": status["resultSha256"], "cwd": "."})
            rows = {row["id"]: row for row in
                    reader.list({"runId": opened["runId"], "view": "formal", "limit": 10})["items"]}
            require({name: row["status"] for name, row in rows.items()} == {
                "ap_limit": "FAILED", "ap_hold": "BOUNDED_SAFE", "cp_exact": "COVERED"}, "wrong verdicts with vectors")
            for name in ("ap_limit", "cp_exact"):
                detail = reader.detail({"runId": opened["runId"], "itemId": rows[name]["itemId"]})
                require(detail["sample"] == 3 and "issues" not in detail, f"no sound evidence for {name}")
                if backend == "informal":
                    require(bool(detail.get("vcd")), f"no VCD for {name}")
                    continue
                total = detail["trace"][3]["total"]
                require(detail["signals"]["total"]["width"] == len(total) == 10, "wrong width of total")
                require(int(total, 2) > 600 if name == "ap_limit" else int(total, 2) == 600, f"wrong total in {name}")
            print(f"{backend} vectors: evidence for ap_limit and cp_exact at sample 3")
        finally:
            job.close()


def conditions(reader: Service, directory: Path, native: Path) -> None:
    """The native checker names what its verdicts depend on besides the assumptions."""
    source = "bus_port.sv"
    (directory / source).write_bytes((ROOT / "test/fixtures/formal" / source).read_bytes())
    job = Execution(reader.root, str(native))
    try:
        preview = job.preview({"kind": "formal", "backend": "native", "sources": [source],
                               "top": "bus_port", "depth": 3, "timeoutSeconds": 60})
        ref = {"runId": preview["runId"]}
        status = job.start(ref)
        while status["state"] not in TERMINAL:
            time.sleep(0.05)
            status = job.status(ref)
        require(status["state"] == "finished" and status["exitCode"] == 1, "native did not fail ap_view")
        opened = reader.open({"path": status["result"], "expectedSha256": status["resultSha256"], "cwd": "."})
        require(opened.get("conditions", {}).keys() == {"imported", "incomplete", "delays"} and not opened["warnings"],
                "wrong conditions")
        found = {}
        for row in reader.list({"runId": opened["runId"], "view": "formal", "limit": 10})["items"]:
            detail = reader.detail({"runId": opened["runId"], "itemId": row["itemId"]})
            require("issues" not in detail, f"no sound evidence for {row['id']}")
            found[row["id"]] = (row["status"], *(next(iter(r)) for r in detail.get("unknownReads", [])))
            require(("place" in row) == row["id"].startswith("_assert"), f"wrong place for {row['id']}")
        require(found == {"ap_view": ("FAILED", "held"), "cp_turn": ("COVERED",), "cp_found": ("COVERED", "call"),
                          "_assert_1": ("BOUNDED_SAFE",)}, f"wrong verdicts under conditions: {found}")
        print(f"native conditions: {', '.join(sorted(opened['conditions']))}")
    finally:
        job.close()


def antecedents(reader: Service, directory: Path, native: Path) -> None:
    """The option for antecedents tells an assertion that holds from one that nothing triggers."""
    source = "refresh.sv"
    (directory / source).write_bytes((ROOT / "test/fixtures/formal" / source).read_bytes())
    for asked in (False, True):
        job = Execution(reader.root, str(native))
        try:
            preview = job.preview({"kind": "formal", "backend": "native", "sources": [source], "top": "refresh",
                                   "depth": 6, "timeoutSeconds": 60, "antecedents": asked})
            ref = {"runId": preview["runId"]}
            status = job.start(ref)
            while status["state"] not in TERMINAL:
                time.sleep(0.05)
                status = job.status(ref)
            require(status["state"] == "finished" and status["exitCode"] == 0, "native did not pass refresh.sv")
            opened = reader.open({"path": status["result"], "expectedSha256": status["resultSha256"], "cwd": "."})
            rows = reader.list({"runId": opened["runId"], "view": "formal", "limit": 10})["items"]
            require(all(row["status"] == "BOUNDED_SAFE" for row in rows) and len(rows) == 3, "wrong verdicts")
            doubted = [row["id"] for row in rows if row.get("issues")]
            require(doubted == (["ap_late"] if asked else []), f"wrong antecedents: {doubted}")
        finally:
            job.close()
    print("native antecedents: nothing triggers ap_late")


def combinational(reader: Service, directory: Path, native: Path) -> None:
    """A design without a clock, whose checks stand in a combinational block."""
    source = "priority_pick.sv"
    (directory / source).write_bytes((ROOT / "test/fixtures/formal" / source).read_bytes())
    job = Execution(reader.root, str(native))
    try:
        preview = job.preview({"kind": "formal", "backend": "native", "sources": [source],
                               "top": "priority_pick", "depth": 2, "timeoutSeconds": 60})
        ref = {"runId": preview["runId"]}
        status = job.start(ref)
        while status["state"] not in TERMINAL:
            time.sleep(0.05)
            status = job.status(ref)
        require(status["state"] == "finished" and status["exitCode"] == 1, "native did not fail as_lowest")
        opened = reader.open({"path": status["result"], "expectedSha256": status["resultSha256"], "cwd": "."})
        require(opened.get("conditions") == {"combinational": ["as_lowest", "as_served", "cp_locked"]}
                and opened.get("clocks") == [] and not opened["warnings"], "the report does not say that there is no clock")
        rows = reader.list({"runId": opened["runId"], "view": "formal", "limit": 10})["items"]
        found = {row["id"]: (row["status"], reader.detail({"runId": opened["runId"], "itemId": row["itemId"]}).get("sample"))
                 for row in rows}
        require(found == {"as_served": ("BOUNDED_SAFE", None), "as_lowest": ("FAILED", 0), "cp_locked": ("COVERED", 0)},
                f"wrong verdicts without a clock: {found}")
    finally:
        job.close()
    print("native combinational: a design without a clock fails as_lowest at sample 0")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("native", type=Path, help="trusted kirimasim-formal-native executable")
    parser.add_argument("informal", type=Path, help="trusted kirimasim-formal executable beside informal")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="kirimasim-formal-check-") as tmp:
        check(Path(tmp), args.native.resolve(strict=True), args.informal.resolve(strict=True))
