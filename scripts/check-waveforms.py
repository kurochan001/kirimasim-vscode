"""Opt-in V2 desktop check with real kirimasim and Surfer. Opens only disposable examples."""

import argparse
import hashlib
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from contextlib import ExitStack, contextmanager
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "service"))

from kirimasim_reader.execution import Execution, TERMINAL
from kirimasim_reader.paths import Root
from kirimasim_reader.server import Service
from kirimasim_reader.viewer import Viewer


def require(condition: bool, reason: str) -> None:
    if not condition:
        raise RuntimeError(reason)


def digests(binary: Path) -> bool:
    """Whether this kirimasim can hash the waveform that it writes (0.7.2 and later)."""
    usage = subprocess.run([binary, "--help"], capture_output=True, text=True, timeout=30)
    return "--wave-digest" in usage.stdout + usage.stderr


def simulate(reader: Service, binary: Path, fmt: str) -> dict:
    asked = digests(binary)
    job = Execution(reader.root, str(binary))
    try:
        plan = job.preview({"kind": "simulation", "sources": ["timing.sv"], "top": "top", "instrument": True,
                            "waveFormat": fmt, "timeoutSeconds": 30, **({"waveDigest": True} if asked else {})})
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
        require(resolved == {"path": wave, "sha256": digest, **({"recordedBy": "simulator"} if asked else {})},
                "waveform changed on reopen")
    print(f"{fmt.upper()} verified on live, linked and direct opens, SHA-256 {digest}"
          + (" recorded by the simulator" if asked else ""))
    return {"path": wave, "sha256": digest}


def identified(reader: Service, binary: Path) -> None:
    """Results of the simulator alone. Its own digests identify the waveforms, without a run record."""
    if not digests(binary):
        print("SKIPPED the digests of the simulator. This kirimasim has no --wave-digest option")
        return
    root = Path(reader.root.real)
    (root / "own").mkdir()  # The path in --result then also tells the reader the working directory.
    (root / "limit.sv").write_text('module limit; bit b; initial begin $dumpfile("limit.vcd"); $dumplimit(1); '
                                   "$dumpvars; #1 b = 1; end endmodule\n")

    def run(name: str, top: str, *options: str) -> dict:
        subprocess.run([binary, "--top=" + top, f"--result=own/{name}.json", *options, "timing.sv" if top == "top" else "limit.sv"],
                       cwd=root, capture_output=True, timeout=30, check=True)
        opened = reader.open({"path": f"own/{name}.json"})
        return reader.waveform({"runId": opened["runId"], "index": 0})

    for fmt in ("vcd", "fst"):
        wave = "own/waves." + fmt
        found = run(fmt, "top", "--wave=" + wave, "--wave-digest=sha256")
        digest = hashlib.sha256((root / wave).read_bytes()).hexdigest()
        require(found == {"path": wave, "sha256": digest, "recordedBy": "simulator"}, "the digest does not identify the file")
    require(run("limit", "limit", "--wave-digest=sha256") == {"path": "limit.vcd", "sha256": None}, "a cut-off dump was identified")
    require(run("plain", "top", "--wave=plain.vcd") == {"path": "plain.vcd", "sha256": None}, "a result without digests was identified")
    print("VCD and FST identified by the simulator. A cut-off dump and a run without the option stay unverified")


@contextmanager
def window(root: Root, surfer: Path, evidence: dict, focus: dict | None = None):
    viewer = Viewer(root, str(surfer))
    try:
        preview = viewer.preview({"path": evidence["path"]})
        require(preview["sha256"] == evidence["sha256"], "snapshot differs from completion")
        result = viewer.open({"token": preview["token"], **({"focus": focus} if focus else {})})
        require(viewer.child is not None and viewer.child.poll() is None, "Surfer exited early")
        yield viewer, result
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


def replays(reader: Service, directory: Path) -> list[dict]:
    """T16: the saved UNR replays. Each has its own waveform and the last tick with the sampled values."""
    shutil.copytree(ROOT / "docs/example/analyze", directory / "analyze")
    run = reader.open({"path": "analyze"})["runId"]
    point = reader.list({"runId": run, "view": "unr"})["items"][0]
    found = [reader.waveform({"runId": run, "itemId": point["itemId"], "index": index}) for index in (0, 1)]
    for wave in found:
        focus = wave["focus"]
        require((focus["sample"], focus["tick"], focus["time"], focus["before"]) == (2, "25", "25 ns", "24"),
                "sample 2 is not the edge at 25 ns")
    return found


def failure(reader: Service, directory: Path) -> tuple[dict, dict]:
    """IO-06: the waveform of the diagnostic rerun of a failed attempt, with a cursor and no signals."""
    shutil.copytree(ROOT / "docs/example/attempt", directory / "attempt")
    run = reader.open({"path": "attempt/nightly"})["runId"]
    item = reader.list({"runId": run, "view": "regression"})["items"][1]["itemId"]
    [entry] = reader.detail({"runId": run, "itemId": item, "files": True})["files"]["waveforms"]
    wave = reader.waveform({"runId": run, "itemId": item, "path": entry["path"]})
    require(wave["focus"] == {"time": "405 ns", "by": "uvm", "tick": "405000", "attempt": "2"}, "wrong time of the first error")
    # A regression records no hash of its waveforms.
    wave["sha256"] = hashlib.sha256((directory / wave["path"]).read_bytes()).hexdigest()
    return wave, {"signals": [], "tick": wave["focus"]["tick"]}


def linked(viewer: Viewer, focus: dict, other: Path) -> None:
    """T17: one window for several selections, until it shows another file."""
    child = viewer.child
    require(viewer.status({}) == {"linked": True}, "the window is not linked")
    wrong = viewer.focus({"signals": [focus["signals"][0], "top.missing"], "tick": "1"})
    require(wrong == {"focused": False, "linked": True, "missing": ["top.missing"]}, "the missing signal was not named")
    items = dict(viewer.channel.shown)
    require(viewer.focus({**focus, "tick": "11000"}) == {"focused": True, "linked": True, "missing": []},
            "the linked window did not confirm the second selection")
    require(viewer.channel.shown == items, "a signal was added twice")
    # The user opens another file. This client stands in for them and drops the direct reply.
    viewer.channel.send(type="command", command="load", source=str(other))
    require(viewer.channel.receive() == {"type": "response", "command": "ack"}, "Surfer did not take the other file")
    deadline = time.monotonic() + 5
    while viewer.status({})["linked"] and time.monotonic() < deadline:
        time.sleep(0.05)
    require(viewer.focus(focus) == {"focused": False, "linked": False, "missing": []}, "a window with another file was used")
    time.sleep(0.5)
    require(child.poll() is None, "the window closed with its link")
    print("A linked window took a second selection and was released, still open, after another file")


@contextmanager
def shared_port(directory: Path):
    """T39: user settings that make every Surfer listen on one port. The real settings stay untouched."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        address = probe.getsockname()
    home = directory / "home"
    for config in (home / "Library/Application Support/org.surfer-project.surfer", home / ".config/surfer"):
        config.mkdir(parents=True)
        (config / "config.toml").write_text(f'[wcp]\nautostart = true\naddress = "127.0.0.1:{address[1]}"\n')
    with mock.patch.dict(os.environ, {"HOME": str(home), "XDG_CONFIG_HOME": str(home / ".config")}):
        yield address


def check(directory: Path, binary: Path, surfer: Path) -> None:
    shutil.copyfile(ROOT / "test/fixtures/timing.sv", directory / "timing.sv")
    reader = Service(Root(str(directory)), max_frame_bytes=1 << 20, max_json_depth=64)
    vcd, fst = (simulate(reader, binary, fmt) for fmt in ("vcd", "fst"))
    identified(reader, binary)
    with ExitStack() as stack:
        first = stack.enter_context(window(reader.root, surfer, vcd))[0].child
        missing = {"signals": ["top.clk", "top.missing"], "tick": "5000"}
        _, reply = stack.enter_context(window(reader.root, surfer, vcd, missing))
        require(reply.get("focused") is False, "unexpected confirmation of a missing signal")
        print("Partial selection reported, retrying in a new viewer")
        focus = {"signals": ["top.clk", "top.data"], "tick": "5000"}
        viewers = []
        for wave in (vcd, fst):
            viewer, reply = stack.enter_context(window(reader.root, surfer, wave, focus))
            require(reply.get("focused") is True, "WCP did not confirm both signals and the cursor")
            require(viewer.child.pid != first.pid and first.poll() is None, "first viewer was lost")
            print(f"{wave['path']} acknowledged both signals and tick 5000 in a separate window")
            viewers.append(viewer)
        linked(viewers[0], focus, directory / fst["path"])
        require(viewers[1].status({}) == {"linked": True}, "one window ended the link of another")
        viewers[1].child.terminate()
        viewers[1].child.wait(timeout=5)
        require(viewers[1].status({}) == {"linked": False}, "a closed window is still linked")
        print("A closed window lost its link")
        with shared_port(directory) as address:
            _, reply = stack.enter_context(window(reader.root, surfer, vcd, focus))
            require(reply.get("focused") is True, "a shared port in the settings blocked the selection")
            with socket.socket() as client:
                require(client.connect_ex(address) != 0, "the window holds the shared port")
        print("A shared WCP port in the user settings stayed free")
        for wave in replays(reader, directory):
            focus = {"signals": wave["focus"]["signals"], "tick": wave["focus"]["before"]}
            _, reply = stack.enter_context(window(reader.root, surfer, wave, focus))
            require(reply.get("focused") is True, "WCP did not confirm the replayed signals and the cursor")
            print(f"{'/'.join(wave['path'].split('/')[-4:])} acknowledged {len(focus['signals'])} signals and tick 24")
        _, reply = stack.enter_context(window(reader.root, surfer, *failure(reader, directory)))
        require(reply.get("focused") is True, "WCP did not confirm the cursor without signals")
        print("The first error of a saved attempt acknowledged as tick 405000 without signals")
        print("File-only viewer still running")


def check_places(directory: Path, binary: Path, surfer: Path) -> None:
    """IO-02. Confirm the selected error rather than the first one on a real WCP connection."""
    reader = Service(Root(str(directory)), max_frame_bytes=1 << 20, max_json_depth=64)
    (directory / "marked.sv").write_text("""`timescale 1ns/1ps
module marked;
    bit active;
    initial begin
        #1 $error("first");
        #5 active = 1;
        $error("selected");
        #1 $finish;
    end
endmodule
""", encoding="utf-8")
    (directory / "marked").mkdir()
    for fmt in ("vcd", "fst"):
        report = f"marked/{fmt}.json"
        subprocess.run([binary, "--top=marked", f"--wave=marked/errors.{fmt}", "--result=" + report,
                        "--wave-digest=sha256", "marked.sv"], cwd=directory, capture_output=True, timeout=30, check=True)
        run = reader.open({"path": report})
        places = run["errorPlaces"]
        require(places["state"] == "ok" and len(places["rows"]) == 2, "need kirimasim with error_places (#471)")

        def at(index: int) -> dict:
            return reader.waveform({"runId": run["runId"], "index": 0, "place": {"index": index, "sha256": places["sha256"]}})

        first, second = at(0), at(1)
        require(first["focus"]["tick"] == "1000" and second["focus"] == {"time": "6 ns", "by": "place", "tick": "6000"},
                "the selected error has no independent timestamp")
        require(first["sha256"] == second["sha256"] and second["recordedBy"] == "simulator", "unexpected wave digest")
        with window(reader.root, surfer, second, {"signals": [], "tick": second["focus"]["tick"]}) as (viewer, reply):
            require(reply.get("focused") is True, "WCP did not confirm the second error")
            moved = viewer.focus({"signals": [], "tick": first["focus"]["tick"]})
            require(moved.get("focused") is True and moved.get("linked") is True, "could not move back to the first error")
        reader.close({"runId": run["runId"]})
        print(f"IO-02: Surfer acknowledged the selected error at tick 6000 and the first one at 1000 in {fmt.upper()}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kirimasim", type=Path)
    parser.add_argument("surfer", type=Path)
    parser.add_argument("--check-error-places", action="store_true",
                        help="also jump between two errors in VCD and FST with a kirimasim build supporting error_places")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="kirimasim-wave-check-") as name:
        binary, surfer = args.kirimasim.resolve(strict=True), args.surfer.resolve(strict=True)
        check(Path(name), binary, surfer)
        if args.check_error_places:
            check_places(Path(name), binary, surfer)
