"""Opt-in T38 integration check. Run only bundled RTL and the selected trusted tools."""

import argparse
import hashlib
import json
import shutil
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "service"))

from kirimasim_reader.errors import ReaderError
from kirimasim_reader.execution import Execution, TERMINAL
from kirimasim_reader.paths import Root
from kirimasim_reader.server import Service

EXAMPLE = Path("test/fixtures/unr")


def require(condition: bool, message: str) -> None:
    if not condition:
        raise RuntimeError(message)


def run(job: Execution, plan: dict) -> dict:
    ref = {"runId": plan["runId"]}
    require(not (Path(plan["cwd"]) / plan["output"]).exists(), "preview created output")
    try:
        status = job.start(ref)
        while status["state"] not in TERMINAL:
            time.sleep(0.05)
            status = job.status(ref)
        require(status["state"] == "finished" and status.get("exitCode") == 0, f"{plan['kind']} failed")
        require(status.get("result") == plan["result"], f"missing {plan['kind']} result")
        print(f"{plan['kind']} finished, version {status.get('version', 'unknown')}")
        return status
    finally:
        job.close()


def check(directory: Path, simulator: Path, scanner: Path) -> None:
    folder = directory / EXAMPLE
    shutil.copytree(ROOT / EXAMPLE, folder)
    for file in sorted(folder.iterdir()):
        print(f"{file.name} SHA-256 {hashlib.sha256(file.read_bytes()).hexdigest()}")
    reader = Service(Root(str(directory)), max_frame_bytes=1 << 20, max_json_depth=64)
    sources = [str(EXAMPLE / name) for name in ("gate.sv", "tb.sv")]
    template = json.loads((folder / "plan.json").read_bytes())
    scan = Execution(reader.root, str(scanner))
    for instrument in (True, False):
        sim = Execution(reader.root, str(simulator))
        preview = sim.preview({"kind": "simulation", "top": "tb", "sources": sources,
                               "instrument": instrument, "timeoutSeconds": 30})
        finished = run(sim, preview)
        result = directory / finished["result"]
        original = result.read_bytes()
        template["simulation"].update(result="../../../" + finished["result"],
                                      coverage="../../../" + preview["output"] + "/coverage.json")
        name = "instrumented.json" if instrument else "plain.json"
        (folder / name).write_text(json.dumps(template), encoding="utf8")
        params = {"kind": "scan", "plan": str(EXAMPLE / name), "timeoutSeconds": 30}
        if instrument:
            try:
                scan.preview(params)
            except ReaderError as exc:
                require(set(exc.extra.get("unsupportedOptions", [])) == {"--code-coverage", "--wave"},
                        "unsupported options were not reported together")
                print("Rejected --code-coverage and --wave before launch")
            else:
                raise RuntimeError("instrumented run was accepted")
        else:
            for source in sources:
                rtl = directory / source
                before = rtl.read_bytes()
                try:
                    rtl.write_bytes(before + b"\n")
                    scan.preview(params)
                except ReaderError as exc:
                    require(exc.field == "simulation.rtl", "unexpected RTL preflight failure")
                else:
                    raise RuntimeError("scan accepted RTL changed after simulation")
                finally:
                    rtl.write_bytes(before)
            print("Rejected changes to the DUT and testbench before launch")
            measurement = directory / preview["output"] / "coverage.json"
            raw = measurement.read_bytes()
            has_hash = "coverage_sha256" in json.loads(original)["files"]
            if has_hash and "sources" in json.loads(raw):
                opened = reader.open({"path": finished["result"]})
                rows = reader.list({"runId": opened["runId"], "view": "coverage"})["items"]
                require(len(rows) == 2, "expected both cover directives")
                for row in rows:
                    ref = {"runId": opened["runId"], "itemId": row["itemId"], "source": True}
                    target = reader.detail(ref)["coverageSource"]
                    require(target["path"] == sources[0] and target["column"] == "3"
                            and target["line"] == ("2" if row["name"].endswith(".cp_enabled") else "3"),
                            "coverage location did not identify the DUT")
                print("T09 checked both DUT locations using the simulator's source table")
            if has_hash:
                try:
                    measurement.write_bytes(raw + b"\n")
                    scan.preview(params)
                except ReaderError as exc:
                    require(exc.field == "files.coverage_sha256[0]", "unexpected preflight failure")
                    print("Rejected replaced coverage before launch")
                else:
                    raise RuntimeError("scan accepted a different coverage file")
                finally:
                    measurement.write_bytes(raw)
            checked = scan.preview(params)
            require(checked["simulationSourcesVerified"], "simulation sources were not checked at completion")
            require(checked["coverageVerified"] == has_hash, "unexpected coverage verification state")
            status = run(scan, checked)
            require(measurement.read_bytes() == raw, "scan changed the coverage file")
            record = reader.open({"path": checked["output"] + "/request.json"})
            require(record["state"] == "finished" and record["recordedExitCode"] == 0, "wrong scan completion")
            expected = {"plan": params["plan"], "result": finished["result"],
                        "coverage": preview["output"] + "/coverage.json", "dut": sources[0]}
            require(record["scanInputs"] == expected, "saved scan inputs do not match the simulation")
            live = reader.open({"path": status["result"], "expectedSha256": status["resultSha256"], "cwd": "."})
            opened = reader.open({"path": status["result"], "fromExecution": record["runId"]})
            require(live["result"] == opened["result"] and opened["recordedExitCode"] == opened["exitCode"] == 0,
                    "scan result or exit code changed on reopen")
            counts = opened["scanCounts"]
            require(opened["kind"] == "unr" and opened["selected"] == 2 and counts["HIT"] == counts["MISS"] == 1,
                    "unexpected scan classes")
            require(opened["result"]["sha256"] == status["resultSha256"], "manifest changed")
            require(opened["verdictCounts"]["NOT_RUN"] == 2 and opened["candidates"] == 0,
                    "scan must not decide reachability or propose exclusions")
            print("T38 passed with one HIT, one MISS and two NOT_RUN verdicts")
        require(result.read_bytes() == original, "scan changed the simulation result")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("simulator", type=Path, help="trusted kirimasim executable")
    parser.add_argument("scanner", type=Path, help="trusted kirimasim-unr U0 executable")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="kirimasim-T38-") as tmp:
        check(Path(tmp), args.simulator.resolve(strict=True), args.scanner.resolve(strict=True))
