"""Opt-in V2 desktop check with real kirimasim and Surfer. Opens only disposable examples."""

import argparse
import hashlib
import shutil
import subprocess
import sys
import tempfile
import time
from contextlib import ExitStack, contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "service"))

from kirimasim_reader.execution import Execution, TERMINAL
from kirimasim_reader.paths import Root
from kirimasim_reader.server import Service
from kirimasim_reader.viewer import Viewer


def require(condition: bool, reason: str) -> None:
    if not condition:
        raise RuntimeError(reason)


def simulate(reader: Service, binary: Path, fmt: str) -> dict:
    job = Execution(reader.root, str(binary))
    try:
        plan = job.preview({"kind": "simulation", "sources": ["timing.sv"], "top": "top",
                            "instrument": True, "waveFormat": fmt, "timeoutSeconds": 30})
        ref = {"runId": plan["runId"]}
        state = job.start(ref)
        while state["state"] not in TERMINAL:
            time.sleep(0.05)
            state = job.status(ref)
        require(state["state"] == "finished" and state["exitCode"] == 0, "simulation failed")
    finally:
        job.close()
    wave = plan["output"] + "/waves." + fmt
    digest = hashlib.sha256((Path(reader.root.real) / wave).read_bytes()).hexdigest()
    require(state.get("waveformSha256") == digest, "wrong completion hash")
    saved = reader.open({"path": plan["output"]})
    for source in ({"expectedSha256": state["resultSha256"]}, {"fromExecution": saved["runId"]}, {}):
        run = reader.open({"path": plan["result"], **source})
        resolved = reader.waveform({"runId": run["runId"], "index": 0})
        require(resolved == {"path": wave, "sha256": digest}, "waveform changed on reopen")
    print(f"{fmt.upper()} verified on live, linked and direct opens, SHA-256 {digest}")
    return resolved


@contextmanager
def window(root: Root, surfer: Path, evidence: dict, focus: dict | None = None):
    viewer = Viewer(root, str(surfer))
    try:
        preview = viewer.preview({"path": evidence["path"]})
        require(preview["sha256"] == evidence["sha256"], "snapshot differs from completion")
        result = viewer.open({"token": preview["token"], **({"focus": focus} if focus else {})})
        require(viewer.child is not None and viewer.child.poll() is None, "Surfer exited early")
        yield viewer.child, result
    finally:
        # Only close the child owned by this test. Leave other Surfer sessions alone.
        if viewer.child and viewer.child.poll() is None:
            viewer.child.terminate()
            try:
                viewer.child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                viewer.child.kill()
        directory = Path(viewer.directory.name) if viewer.directory else None
        viewer.close()
        require(directory is None or not directory.exists(), "temporary snapshot was not released")


def check(directory: Path, binary: Path, surfer: Path) -> None:
    shutil.copyfile(ROOT / "test/fixtures/timing.sv", directory / "timing.sv")
    reader = Service(Root(str(directory)), max_frame_bytes=1 << 20, max_json_depth=64)
    vcd, fst = (simulate(reader, binary, fmt) for fmt in ("vcd", "fst"))
    with ExitStack() as stack:
        first, _ = stack.enter_context(window(reader.root, surfer, vcd))
        missing = {"signals": ["top.clk", "top.missing"], "tick": "5000"}
        _, reply = stack.enter_context(window(reader.root, surfer, vcd, missing))
        require(reply.get("focused") is False, "unexpected confirmation of a missing signal")
        print("Partial selection reported, retrying in a new viewer")
        focus = {"signals": ["top.clk", "top.data"], "tick": "5000"}
        for wave in (vcd, fst):
            child, reply = stack.enter_context(window(reader.root, surfer, wave, focus))
            require(reply.get("focused") is True, "WCP did not confirm both signals and the cursor")
            require(child.pid != first.pid and first.poll() is None, "first viewer was lost")
            print(f"{wave['path']} acknowledged both signals and tick 5000 in a separate window")
        print("File-only viewer still running")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kirimasim", type=Path)
    parser.add_argument("surfer", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="kirimasim-wave-check-") as name:
        check(Path(name), args.kirimasim.resolve(strict=True), args.surfer.resolve(strict=True))
