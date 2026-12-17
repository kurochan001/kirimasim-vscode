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
    failing = original.replace(b"endmodule", b"  ap_enabled: assert property (@(posedge clk) enable);\nendmodule")
    outputs = set()
    for source, content, expected, code in [
        ("gate 例.sv", original, "COVERED", 0),
        ("gate $fail.sv", failing, "FAILED", 1),
    ]:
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
                items = reader.list({"runId": opened["runId"], "view": "formal", "limit": 10})["items"]
                verdicts = {"cp_enabled": "COVERED", "cp_disabled": "COVERED"}
                if code == 1:
                    verdicts["ap_enabled"] = "FAILED"
                require({row["id"]: row["status"] for row in items} == verdicts, "wrong individual verdicts")
                for row in items:
                    detail = reader.detail({"runId": opened["runId"], "itemId": row["itemId"]})
                    evidence = "trace" if backend == "native" else "vcd"
                    require(bool(detail.get(evidence)), f"no usable {evidence} for {row['id']}")
                print(f"{backend} {expected} (exit {code}), {len(items)} checked witnesses or counterexamples")
            finally:
                job.close()
        require((directory / source).read_bytes() == content, "DUT changed")
    require(all((out / "completion.json").is_file() for out in outputs), "missing completion record")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("native", type=Path, help="trusted kirimasim-formal-native executable")
    parser.add_argument("informal", type=Path, help="trusted kirimasim-formal executable beside informal")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="kirimasim-formal-check-") as tmp:
        check(Path(tmp), args.native.resolve(strict=True), args.informal.resolve(strict=True))
