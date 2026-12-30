"""Opt-in V1 CLI contract check using small test designs in a fresh temporary directory."""

import argparse
import base64
import hashlib
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "service"))

from kirimasim_reader import strictjson
from kirimasim_reader.errors import ReaderError
from kirimasim_reader.execution import Execution, TERMINAL
from kirimasim_reader.paths import Root
from kirimasim_reader.server import Service

SOURCE = "RTL 実験 $x; [0]/design.sv"


def require(condition: bool, message: str) -> None:
    if not condition:
        raise RuntimeError(message)


def inspect_design(raw: bytes) -> None:
    """T13 and T40. Compare the published structure, including absent fields."""
    design = strictjson.loads(raw)
    require(design["schema"] == "kirimasim.introspect/1", "unsupported inspect schema")
    instances = {i["path"]: i for i in design["instances"]}
    require(len(instances) == len(design["instances"]), "duplicate instance path")
    require(set(instances) == {"demo", "demo.link", "demo.\\child.0 ", "demo.h"}, "wrong hierarchy")
    for path, instance in instances.items():
        print(f'{instance["kind"]} {path} ({instance["definition"]})')
    leaf = instances["demo.\\child.0 "]
    ports = leaf["ports"]
    require([p["index"] for p in ports] == list(range(6)), "port order changed")
    require([p["name"] for p in ports] == ["d", "a", "single", "scalar", "mem", "link"], "wrong port names")
    require([p["direction"] for p in ports[:5]] == ["input", "input", "output", "input", "input"], "direction")
    for port, packed, unpacked in zip(ports[:5], [[(31, 16)], [(0, 7)], [(0, 0)], [], [(2, 0), (3, 1)]],
                                      [[], [], [], [], [(4, 5)]], strict=True):
        for key, expected in [("packed", packed), ("unpacked", unpacked)]:
            bounds = [(r["left"], r["right"]) for r in port["type"][key]]
            require(bounds == expected, f'{port["name"]} lost its {key} bounds')
    require(ports[2]["vector"] is True and ports[3]["vector"] is False, "vector and scalar conflated")
    require(ports[5]["interface"]["path"] == "demo.link", "interface binding")
    hole = instances["demo.h"]["ports"][1]
    require(hole["index"] == 1 and hole["kind"] == "null", "empty port lost")
    for port in (ports[5], hole):
        require("size" not in port and "direction" not in port, "invented port width or direction")
    n, mask = leaf["parameters"]
    require(n["name"] == "N" and n["override"] == "assignment" and n["value"]["dec"] == "16", "override")
    require(mask["name"] == "MASK" and mask["value"]["bin"].lower() == "10xz" and "dec" not in mask["value"],
            "four-state parameter lost")
    print("T13, T40: hierarchy, port shapes and parameters OK")


def check_stop(binary: Path, root: Path, reason: str) -> None:
    """T37. Close the connection during a requested stop or a timeout."""
    source = root / "hold.sv"
    source.write_text("module hold;\n  bit level;\n  initial begin\n"
                      '    repeat (512) $display("waiting for cancellation");\n'
                      "    repeat (100000000) #1 level = !level;\n    $finish;\n  end\nendmodule\n", encoding="utf-8")
    job = Execution(Root(str(root)), str(binary))
    plan = job.preview({"kind": "simulation", "top": "hold", "sources": [source.name],
                        "timeoutSeconds": 1 if reason == "timeout" else 10})
    ref = {"runId": plan["runId"]}
    log = root / plan["output"] / "stderr.log"
    try:
        job.start(ref)
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            pending = job.status(ref)
            if pending["state"] in TERMINAL:
                raise RuntimeError(f"simulation ended before the {reason} stop could be observed")
            if pending["state"] == "stopping":
                break
            if reason == "requested" and log.exists() and log.stat().st_size:
                pending = job.cancel(ref)
                break
            time.sleep(0.01)
        else:
            raise RuntimeError(f"did not observe the {reason} stop within five seconds")
        require(pending["state"] == "stopping" and pending["stopReason"] == reason
                and job.cancel(ref) == pending, "a repeated stop changed the pending state")
    finally:
        job.close()
    reader = Service(Root(str(root)), max_frame_bytes=1 << 20, max_json_depth=64)
    saved = reader.open({"path": plan["output"]})
    require(saved["state"] == "cancelled" and saved["stopReason"] == reason
            and saved["recordedExitCode"] is not None and saved["observedExitCode"] is None
            and "artifact" not in saved, "could not confirm cancellation from the saved record")
    streams = {item["name"]: item for item in saved["streams"]}
    require(streams.keys() == {"stdout.log", "stderr.log"} and all(s["verified"] for s in streams.values()),
            "missing or changed partial logs")
    print(f'T37 confirmed {reason} stop, recorded exit {saved["recordedExitCode"]}, both log hashes verified')


def check_error_places(binary: Path, root: Path) -> None:
    """CLI 2.8. Drive five independent reporting sites in a single deterministic process."""
    source = root / "places.sv"
    source.write_text("""`timescale 1ns/1ps
module places;
    bit clk;
    initial begin
        repeat (3) #1 $error("first");
        #1 $error("second");
        #1 $error("third");
        repeat (2) #1 $error("checker A");
        #1 $error("checker B");
        #1 $finish;
    end
endmodule
""", encoding="utf-8")
    reader = Service(Root(str(root)), max_frame_bytes=1 << 20, max_json_depth=64)
    for fmt in ("vcd", "fst"):
        job = Execution(reader.root, str(binary))
        try:
            plan = job.preview({"kind": "simulation", "sources": [source.name], "top": "places", "instrument": True,
                                "waveFormat": fmt, "waveDigest": True, "timeoutSeconds": 30})
            ref = {"runId": plan["runId"]}
            state = job.start(ref)
            while state["state"] not in TERMINAL:
                time.sleep(0.05)
                state = job.status(ref)
        finally:
            job.close()
        run = reader.open({"path": plan["result"], "expectedSha256": state["resultSha256"]})
        overview = run["errorPlaces"]
        require(overview["state"] == "ok", "this check needs kirimasim with error_places (#471)")
        require([row["count"] for row in overview["rows"]] == ["3", "1", "1", "2", "1"], "wrong places")
        selected = {"runId": run["runId"], "place": {"index": 3, "sha256": overview["sha256"]}}
        detail = reader.detail({**selected, "itemId": "errorPlaces"})
        require("checker A" in detail["errorPlace"]["message"], "wrong checker")
        block = reader.detail({**selected, "itemId": "errorPlaces", "source": True})["firstErrorSource"]
        require(block["line"] == "8" and base64.b64decode(block["base64"]) == source.read_bytes(), "wrong source")
        wave = reader.waveform({**selected, "index": 0})
        require(wave["focus"]["tick"] == "6000" and wave["recordedBy"] == "simulator", "wrong cursor")
        print(f"IO-02: five places, checker A at line 8 and tick 6000 of {fmt.upper()} OK")


def check_digest(binary: Path, root: Path) -> None:
    """V2. The simulator identifies the waveforms of presets 2 and 3. An older one is told from a failed run."""
    known = b"--wave-digest" in subprocess.run([binary, "--help"], capture_output=True, timeout=30).stdout
    (root / "timing.sv").write_bytes((ROOT / "test/fixtures/timing.sv").read_bytes())
    reader = Service(Root(str(root)), max_frame_bytes=1 << 20, max_json_depth=64)
    for fmt in ("vcd", "fst"):
        job = Execution(reader.root, str(binary))
        try:
            plan = job.preview({"kind": "simulation", "sources": ["timing.sv"], "top": "top", "instrument": True,
                                "waveFormat": fmt, "waveDigest": True, "timeoutSeconds": 30})
            ref = {"runId": plan["runId"]}
            state = job.start(ref)
            while state["state"] not in TERMINAL:
                time.sleep(0.05)
                state = job.status(ref)
        finally:
            job.close()
        if not known:
            require(state["exitCode"] == 2 and state.get("waveDigestRefused") is True, "the refused option was not recognized")
            print(f"V2: kirimasim {state['version']} refused the digest of a {fmt.upper()}")
            continue
        require(state["state"] == "finished" and state["exitCode"] == 0, "simulation failed")
        wave = plan["output"] + "/waves." + fmt
        digest = hashlib.sha256((root / wave).read_bytes()).hexdigest()
        require(state["waveformSha256"] == digest, "wrong hash at completion")
        run = reader.open({"path": plan["result"], "expectedSha256": state["resultSha256"]})
        require(reader.waveform({"runId": run["runId"], "index": 0})
                == {"path": wave, "sha256": digest, "recordedBy": "simulator"}, "the digest does not identify the file")
        print(f"V2: kirimasim {state['version']} identified its {fmt.upper()}, SHA-256 {digest}")


def check_string_bytes(reader: Service, opened: dict, *, partial: bool) -> None:
    run = opened["runId"]
    items = reader.list({"runId": run, "view": "design"})["items"]
    by_path = {item["name"]: item for item in items}
    parent = "byte_demo.nested"

    def detail(path: str) -> dict:
        return reader.detail({"runId": run, "itemId": by_path[path]["itemId"]})

    path = parent + ".group.raw"
    raw = detail(path)
    require(raw["parentPath"] == parent and raw["parentExported"] == (not partial), "wrong parent for raw")
    require(raw["parameters"][0]["valueHex"] == "ff", "lost raw string bytes")
    if partial:
        require(len(items) == 1 and items[0]["label"] == path, "selection invented a parent")
        return
    require(by_path[path]["label"] == "group.raw", "lost the generate scope")
    require(detail("byte_demo.\\nested.raw ")["parentPath"] == "byte_demo", "split escaped instance name")
    utf8 = detail(parent + ".group.utf8")["parameters"][0]
    require("valueHex" not in utf8 and utf8["value"] == raw["parameters"][0]["value"] == "ÿ",
            "confused raw ff with UTF-8 c3bf")
    print("T13 checked parentPath and valueHex in partial and full designs")


def check_port_parts(reader: Service, opened: dict) -> None:
    """T13/T40. Reopen a concatenation, interface array and parameter overrides."""
    ref = {"runId": opened["runId"]}
    items = reader.list({**ref, "view": "design"})["items"]
    ids = {item["name"]: item["itemId"] for item in items}
    top = reader.detail({**ref, "itemId": ids["ports_demo"]})
    values = {p["name"]: p["value"] for p in top["parameters"]}
    require(values == {"NEG": {"bin": "1101", "dec": "-3"}, "POS": {"bin": "1101", "dec": "13"},
                       "MIN": {"bin": "1" + "0" * 64, "dec": "-18446744073709551616"},
                       "MAX": {"bin": "1" * 64, "dec": "18446744073709551615"}},
            "lost signed or unsigned parameter values")
    print("T40 verified both interpretations of 1101 and exact 64- and 65-bit parameters")
    child = reader.detail({**ref, "itemId": ids["ports_demo.g"]})
    data, interface = child["ports"]
    require(interface["interface"] == {"path": "ports_demo.signals", "modport": "rd",
                                       "ranges": [{"left": "2", "right": "3"}]}, "lost interface array binding")
    require("direction" not in interface and "size" not in interface, "invented interface direction or width")
    kind, width, flag = child["parameters"]
    require(kind["kind"] == "type" and kind["override"] == "assignment" and data["type"]["typedef"] == "K"
            and kind["type"]["packed"] == data["type"]["packed"] == [{"left": "4", "right": "3"}],
            "lost type parameter assignment")
    require(width["override"] == "defparam" and width["value"]["dec"] == "6", "lost defparam override")
    require(flag["value"] == {"bin": "0x001z10"}, "lost leading zero, X or Z")
    grouped = reader.detail({**ref, "itemId": ids["ports_demo.u"]})
    concat, picked, output = grouped["ports"]
    require([p["kind"] for p in (concat, picked, output)] == ["multi", "multi", "data"], "lost port groups")
    require(concat["size"] == "8" and [(p["index"], p["name"], p["size"]) for p in concat["parts"]]
            == [(0, "a", "3"), (1, "b", "5")], "lost concatenated inputs")
    require(picked["size"] == "3" and [(p["lowConn"], p["size"]) for p in picked["parts"]]
            == [("c[3]", "1"), ("c[2:1]", "2")], "lost selected bits")
    print("T13, T40 verified concatenations, slices, interface arrays, type assignments and defparam")


def check_wide_design(reader: Service, opened: dict) -> None:
    """T13/T40. The normalized port declarations exceed the size of one response."""
    [top] = reader.list({"runId": opened["runId"], "view": "design"})["items"]
    ref = {"runId": opened["runId"], "itemId": top["itemId"], "designBlock": True}
    data = bytearray()
    while True:
        request = {"v": 1, "id": f"wide-{len(data)}", "method": "results.detail",
                   "params": {**ref, "offset": len(data)}}
        response = reader.encode(reader.handle(strictjson.dumps(request).encode()))
        require(len(response) <= reader.max_frame_bytes, "instance detail frame too large")
        part = strictjson.loads(response)["result"]["designBlock"]
        require(part["offset"] == len(data), "wrong design block offset")
        data.extend(base64.b64decode(part["base64"], validate=True))
        if part["next"] is None:
            break
        require(part["next"] == len(data) > part["offset"], "invalid next block")
    require(len(data) == part["size"] > reader.max_frame_bytes
            and hashlib.sha256(data).hexdigest() == part["sha256"], "incomplete design detail")
    detail = strictjson.loads(bytes(data))
    require([p["name"] for p in detail["ports"]] == [f"p{i}" for i in range(4096)], "lost port order")
    require(all(p["type"]["packed"] == [{"left": "31", "right": "16"}] for p in detail["ports"]), "wrong range")
    require(detail["parameters"][0]["value"] == {"bin": "10xz"}, "lost four-state bits")
    full, negative = [p["value"] for p in detail["parameters"][1:]]
    require(full["bin"] == "1" * 16384 and len(full["dec"]) == 4933 and full.get("decimalUnchecked") is True,
            "missing wide decimal value or warning")
    require(negative == {"bin": "1" * 16382 + "01", "dec": "-3"}, "lost signed extension of -3")
    print(f"T13, T40 checked 4096 ports in a {len(data)}-byte instance detail")


def check_measurements(reader: Service, opened: dict, instrument: bool) -> None:
    """T14. Compare regular, default and unmeasured bins with and without code instrumentation."""
    info = opened["coverage"][0]
    require(info["binCounts"] == {"covered": 1, "below": 1, "default": 1, "unmeasured": 1},
            "incorrect functional bin summary")
    code = reader.list({"runId": opened["runId"], "view": "code"})["items"]
    if not instrument:
        require("codeCounts" not in info and not code, "invented code measurements")
        return
    require({k: n for k, n in info["codeCounts"].items() if k != "toggle"} == {
        "line": {"executed": 9, "zero": 1, "unmeasured": 1}, "branch": {"executed": 1, "zero": 1, "unmeasured": 0}},
            "zero and unmeasured sites must stay distinct")
    same_line = [row for row in code if row["source"][1] == 24]
    require([row["source"][2] for row in same_line if row["kind"] == "line"] == [9, 31, 45],
            "expected three distinct line points")
    require([(row["arm"], row["count"]) for row in same_line if row["kind"] == "branch"]
            == [("true", "1"), ("false", "0")], "expected both branch arms")
    require(any(row.get("reason") == "continuous" and "count" not in row for row in code),
            "expected an unmeasured continuous assignment")
    print("T14 checked the same bins with and without code coverage, both branch arms and unmeasured sites")


def check_code_sources(reader: Service, opened: dict, raw: bytes, filename: str) -> None:
    """T09 and T18. Open the RTL of every code row from the names that kirimasim 0.7.1 and later write."""
    rows = reader.list({"runId": opened["runId"], "view": "code", "limit": 500})["items"]
    if not any("sourceFile" in row for row in rows):
        print("T09: this kirimasim writes no source table, so coverage rows open no RTL")
        return
    starts = {}
    for row in rows:
        require(row["sourceFile"] == filename, "wrong file name in the source table")
        response = reader.detail({"runId": opened["runId"], "itemId": row["itemId"], "source": True})
        block = response["coverageSource"]
        require(block["path"] == filename and base64.b64decode(block["base64"]) == raw, "wrong RTL for a code row")
        line, column = int(block["line"]), int(block["column"])
        starts[line, column] = raw.splitlines()[line - 1][column - 1:]
    require(starts[4, 17].startswith(b"`FAIL;") and starts[4, 24].startswith(b"$display("), "wrong statement for a code row")
    print(f"T09 and T18: opened the checked RTL of {len(rows)} code rows")


def check_control(reader: Service, opened: dict, *, fsm: bool, recorded: bool = False) -> None:
    info = opened["coverage"][0]
    require(info.get("codeDefinitions") == ("code-4" if fsm else "code-3"), "unexpected coverage version")
    require(info["verified"], "expected a coverage digest")
    arms = {"expression": {"true@0": 1, "false@0": 1, "true-masked@0": 1, "false-masked@0": 0,
                           "true@1": 1, "false@1": 1, "true-masked@1": 0, "false-masked@1": 0, "skipped@1": 1}}
    if fsm:
        arms["fsm"] = {"state@0": 1, "state@1": 1, "state@2": 1, "state@other": 0, "state@unknown": 0,
                       "arc@0-1": 1, "arc@1-2": 1, "arc@2-0": 0, "arc@other": 0}
    require(set(info["codeCounts"]) - {"toggle"} == {"line", "branch", *arms}, "unexpected kinds in the summary")
    for kind, expected in arms.items():
        rows = reader.list({"runId": opened["runId"], "view": "code",
                            "filter": {"kind": kind, "instance": "control"}})["items"]
        require(len(rows) == len(expected) and {r["arm"]: int(r["count"]) for r in rows} == expected,
                f"wrong {kind} measurements")
        for row in rows:
            require(row["source"] == ([0, 10, 17] if kind == "expression" else [0, 6, 11]), f"wrong {kind} position")
            require(("coverageSource" in row) == recorded, "source binding requires an extension record")
    print(f"T14 {info['codeDefinitions']} checked {', '.join(arms)} with line and branch counts")


def compare_schematic(reader: Service, opened: dict, raw: bytes) -> None:
    """P14 M1. The graphs equal the saved example, and every node leads to the recorded source."""
    saved = strictjson.loads((ROOT / "docs/example/schematic.json").read_bytes())
    result = strictjson.loads(raw)
    require(result["graphs"] == saved["graphs"], "the graphs differ from docs/example/schematic.json")
    require(result["instances"] == saved["instances"], "the instances differ from docs/example/schematic.json")
    count = 0
    for number, instance in enumerate(saved["instances"], 1):
        for node in range(len(saved["graphs"][instance["graph"]]["nodes"])):
            source = reader.detail({"runId": opened["runId"], "itemId": f"p{number}", "node": node, "offset": 0})["nodeSource"]
            require(source["path"] == "test/fixtures/schematic.sv" and int(source["line"]) > 0, "a node has no source")
            count += 1
    print(f"Schematics: {len(result['graphs'])} graphs as saved, {count} nodes with a checked source")


def check(binary: Path, root: Path, *, check_toggle: bool = False, check_timing: bool = False,
          check_extended: bool = False, check_schematic: bool = False) -> None:
    def run(*args: str) -> bytes:
        result = subprocess.run([str(binary), *args], cwd=root, stdin=subprocess.DEVNULL,
                                capture_output=True, timeout=30)
        require(result.returncode == 0, f"CLI exit {result.returncode} at {args[0]}")
        return result.stdout

    source = root / SOURCE
    source.parent.mkdir()
    source.write_bytes((ROOT / "test/fixtures/design.sv").read_bytes())
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    print(run("--version").decode().strip())
    print(f"design.sv SHA-256 {digest}")
    output = run("inspect", "--top=demo", "./" + SOURCE, "--depth=all", "--format=json")
    inspect_design(output)
    (root / "run").mkdir()
    args = ["--state=4", "--top=demo", "--result=run/result.json", "--coverage=run/coverage.json",
            "--code-coverage=line,branch", "./" + SOURCE]
    run(*args)
    require(hashlib.sha256(source.read_bytes()).hexdigest() == digest, "source changed")
    reader = Service(Root(str(root)), max_frame_bytes=1 << 20, max_json_depth=64)
    (root / "design.json").write_bytes(output)
    design = reader.open({"path": "design.json"})
    require(design["kind"] == "design" and design["total"] == 4, "reader lost design instances")
    children = reader.list({"runId": design["runId"], "view": "design", "filter": {"parent": "p1"}})
    require(children["matched"] == 3, "reader lost children of demo")
    opened = reader.open({"path": "run/result.json"})
    require(opened["stage"] == "simulation" and opened["end"]["reason"] == "finish", "unexpected termination")
    require(opened["exitCode"] == 0 and opened["reports"]["error"] == "0", "simulation reported an error")
    require(opened["args"] == args and opened["coverage"][0]["state"] == "loaded", "argument or path mismatch")
    coverage = strictjson.loads((root / "run/coverage.json").read_bytes())
    require(coverage["code"]["definitions"] == "code-1" and coverage["code"]["points"], "no code coverage")
    points = reader.list({"runId": opened["runId"], "view": "code"})
    require(points["total"] == len(coverage["code"]["points"]) + len(coverage["code"]["unmeasured"]),
            "reader lost code instrumentation")
    leaf = next(item["name"] for item in children["items"] if item["definition"] == "leaf")
    for spelling in (leaf, leaf.rstrip()):
        selected = reader.list({"runId": opened["runId"], "view": "code", "filter": {"instance": spelling}})
        require(selected["matched"] == 1, "escaped instance filter lost or included another assignment")
        row = selected["items"][0]
        require(row["instance"] == leaf and row["status"] == "unmeasured" and row["reason"] == "continuous",
                "wrong continuous assignment for the inspected leaf")
    print("T14 filtered the unmeasured line by the escaped design path with and without its final space")
    print("Simulation finished and the reader reopened its result and coverage")

    # Both invocations return zero. Only the second reaches the change at 6 ns.
    (root / "cutoff.sv").write_bytes((ROOT / "test/fixtures/cutoff.sv").read_bytes())
    for folder, extra, end, attempts, successes in (
        ("cut", ["--max-time=4ns", "--max-time-ok"], "time_limit", "2", "0"),
        ("whole", [], "finish", "4", "1"),
    ):
        (root / folder).mkdir()
        result_path = folder + "/result.json"
        coverage_path = folder + "/coverage.json"
        run("--state=4", "--top=cutoff", "--result=" + result_path, "--coverage=" + coverage_path,
            "--code-coverage=line,branch", *extra, "cutoff.sv")
        sim = reader.open({"path": result_path})
        partial = end == "time_limit"
        require(sim["exitCode"] == 0 and sim["end"]["reason"] == end
                and sim.get("coveragePartial", False) is partial, "wrong measurement status at " + end)
        require(sim["end"]["time"]["text"] == ("4 ns" if partial else "8 ns"), "wrong time at " + end)
        [point] = reader.list({"runId": sim["runId"], "view": "coverage"})["items"]
        require((point["name"], point["attempts"], point["successes"]) == ("cutoff.cp_active", attempts, successes),
                "wrong cover statement counts at " + end)
        info = sim["coverage"][0]
        require(info["binCounts"]["covered"] == (1 if partial else 2)
                and info["codeCounts"]["line"]["executed"] == (5 if partial else 9),
                "wrong bin or line counts at " + end)
        alone = reader.open({"path": coverage_path})
        require("coveragePartial" not in alone and alone["viewCounts"] == sim["viewCounts"],
                "standalone measurements cannot establish completion")
    print("T07, T14 distinguished a 4 ns cut-off from an 8 ns finish with the same exit code 0")

    # T14. One constructed group is never sampled. Its zero-hit bins still matter.
    (root / "bins.sv").write_text(
        "module demo;\n  bit a; bit [1:0] b;\n  covergroup cg;\n"
        "    p: coverpoint a;\n"
        "    q: coverpoint b { bins ab[] = {0,1}; bins rest[] = default; }\n"
        "    r: coverpoint b { bins misses = default; }\n"
        "    pq: cross p,q;\n  endgroup\n  cg active, idle;\n"
        "  initial begin active = new; idle = new; active.sample(); $finish; end\nendmodule\n",
        encoding="utf-8")
    run("--state=4", "--top=demo", "--result=run/bins-result.json", "--coverage=bins.json", "bins.sv")
    measured = reader.open({"path": "run/bins-result.json"})
    require(measured["coverage"][0].get("binCounts") == {"covered": 3, "below": 13, "default": 6, "unmeasured": 2},
            "lost bins from a cross, a default-only point or an unsampled group")
    incomplete = strictjson.loads((root / "bins.json").read_bytes())
    # kirimasim 0.7.5 and later name every bin.
    if named := {(str(row["point"]), str(row["bin"])): row["name"] for row in incomplete["points"] if "name" in row}:
        shown = reader.list({"runId": measured["runId"], "view": "bins"})["items"]
        require({(row["point"], row["bin"]): row.get("binName") for row in shown if "bin" in row} == named
                and named["0", "0"] == "auto[0]" and named["3", "0"] == "<auto[0],ab[0]>", "lost or changed the name of a bin")
        print(f"T14 read the names of {len(named)} bins")
    incomplete["points"] = [row for row in incomplete["points"] if row["hits"]]
    (root / "missing.json").write_text(strictjson.dumps(incomplete), encoding="utf-8")
    request = {"v": 1, "id": "missing", "method": "results.open", "params": {"path": "missing.json"}}
    response = reader.handle(strictjson.dumps(request).encode())
    require(response.get("error", {}).get("code") == "INTEGRITY_ERROR", "accepted missing zero-hit bins")
    print("T14 counted both groups and rejected a copy without zero-hit bins")

    # Two implicit else arms, a loop and a case with an implicit default all
    # share the source position of this macro call. The loop is ordinal 2.
    (root / "decisions.sv").write_text(
        "module demo;\n  bit [1:0] v; integer k;\n"
        "  `define DECISIONS if (v) k=1; repeat (1) k++; if (v) k=3; case (v) 1:k=1; 2,3:k=4; endcase\n"
        "  initial begin\n    `DECISIONS\n    $finish;\n  end\nendmodule\n", encoding="utf-8")
    run("--state=4", "--top=demo", "--result=run/decisions-result.json", "--coverage=decisions.json",
        "--code-coverage=branch", "decisions.sv")
    decisions = reader.open({"path": "run/decisions-result.json"})
    require(decisions["coverage"][0].get("codeCounts") == {"branch": {"executed": 3, "zero": 4, "unmeasured": 1}},
            "lost repeated decisions or counted an unmeasured loop as a miss")
    rows = reader.list({"runId": decisions["runId"], "view": "code"})["items"]
    require(all(row["source"] == [0, 5, 5] for row in rows)
            and [row["arm"] for row in sorted(rows, key=lambda row: int(row["ordinal"]))]
            == ["true", "false", "", "true", "false", "0", "1", "default"], "incorrect macro branch arms")
    print("T14 checked eight branch rows at one macro call, including the unmeasured loop")

    # T14/T18: the two statements share a line. The diagnostic points at the
    # macro invocation after a tab, Japanese characters and a non-BMP character.
    (root / "diag.svh").write_text('`define FAIL $error("byte position")\n', encoding="utf-8")
    (root / "pos.sv").write_text(
        '`include "diag.svh"\nmodule top;\n  initial begin\n'
        '\t/*日本😀*/ `FAIL; $display("again");\n    $finish;\n  end\nendmodule\n', encoding="utf-8")
    (root / "bad.sv").write_bytes('module top;\r\n  initial begin\r\n\t/*日本😀*/ @@@;\r\n  end\r\nendmodule\r\n'.encode())

    # T09: the included file claims line 4 of the file that includes it, where another statement stands.
    (root / "inc").mkdir()
    (root / "inc/body.svh").write_text('`line 4 "alias.sv" 0\n  initial $error("in the included file");\n', encoding="ascii")
    (root / "alias.sv").write_text('module top;\n  `include "inc/body.svh"\n  initial begin\n    #1 $finish;\n  end\nendmodule\n',
                                   encoding="ascii")

    # Only the selected top should appear. Dots in the escaped array name are literal.
    (root / "roots.sv").write_text(
        "module branch; endmodule\nmodule other; endmodule\nmodule top$1;\n"
        "  for (genvar k = 0; k < 2; k++) begin: g\n    branch \\u.x [0:1] ();\n  end\nendmodule\n",
        encoding="utf-8")
    (root / "coverage.sv").write_bytes((ROOT / "test/fixtures/coverage.sv").read_bytes())
    if check_toggle:
        # Older CLIs lack toggle. This extra invocation checks saved files only, outside the V1 presets.
        run("--state=4", "--top=coverage_demo", "--result=run/mixed-result.json", "--coverage=mixed.json",
            "--code-coverage=line,branch,toggle", "coverage.sv")
        mixed = reader.open({"path": "run/mixed-result.json"})
        info = mixed["coverage"][0]
        require(info.get("codeDefinitions") == "code-2" and info.get("codeKinds") == ["line", "branch", "toggle"],
                "expected a mixed code-2 file")
        require({k: n for k, n in mixed["viewCounts"].items() if k in ("coverage", "bins", "code")} == {
                "coverage": 0, "bins": 4, "code": 13},
                "lost code rows or mixed them with toggle measurements")
        check_measurements(reader, mixed, True)
        # The declarations of coverage.sv: one item each, whose bits add up to the counts of Runs.
        rows = json.loads((root / "mixed.json").read_text(encoding="utf-8"))["code"]
        points = [row for row in rows["points"] if row["kind"] == "toggle"]
        signals = reader.list({"runId": mixed["runId"], "view": "toggle", "filter": {}, "limit": 500})["items"]
        measured = [row for row in signals if row["status"] != "unmeasured"]
        require(bool(measured) and 2 * sum(row["width"] for row in measured) == len(points)
                and len(signals) - len(measured) == sum(row["kind"] == "toggle" for row in rows["unmeasured"]),
                "toggle rows and signals differ")
        require(info["codeCounts"]["toggle"]["executed"] == sum(row["count"] > 0 for row in points)
                == sum(row["rises"] + row["falls"] for row in measured), "toggle counts differ")
        print(f"T14 kept 13 line and branch rows beside {len(signals)} signals with toggle counts")
    (root / "ports.sv").write_bytes((ROOT / "test/fixtures/ports.sv").read_bytes())
    ports = ",\n".join(f"  input logic [31:16] p{i}" for i in range(4096))
    (root / "wide.sv").write_text(
        "module demo #(parameter logic [3:0] MASK = 4'b10xz,\n"
        "  parameter logic [16383:0] FULL = '1,\n"
        "  parameter logic signed [16383:0] NEG = -3) (\n" + ports + "\n);\nendmodule\n", encoding="utf-8")
    cases = [
        ("inspect", "demo", SOURCE, 0, False), ("inspect", "top$1", "roots.sv", 0, False),
        ("inspect", "demo", "wide.sv", 0, False), ("inspect", "ports_demo", "ports.sv", 0, False),
        ("simulation", "demo", SOURCE, 0, True),
        ("simulation", "top", "pos.sv", 0, True), ("simulation", "top", "bad.sv", 2, False),
        ("simulation", "top", "alias.sv", 0, False),
        ("simulation", "coverage_demo", "coverage.sv", 0, False),
        ("simulation", "coverage_demo", "coverage.sv", 0, True),
    ]
    if check_timing:
        (root / "timing.sv").write_bytes((ROOT / "test/fixtures/timing.sv").read_bytes())
        cases.append(("simulation", "top", "timing.sv", 0, False))
    if check_extended:
        (root / "byte_demo.sv").write_bytes((ROOT / "test/fixtures/byte_demo.sv").read_bytes())
        (root / "part.json").write_bytes(run("inspect", "--top=byte_demo", "byte_demo.sv",
                                             "--instance=byte_demo.nested.group.raw", "--depth=0", "--format=json"))
        check_string_bytes(reader, reader.open({"path": "part.json"}), partial=True)
        cases.append(("inspect", "byte_demo", "byte_demo.sv", 0, False))
        (root / "reports.sv").write_text(
            'module top; initial begin $warning("test"); assert (0); $finish; end endmodule\n', encoding="ascii")
        cases.append(("simulation", "top", "reports.sv", 0, False))
        for name in ("control.sv", "toggle.sv"):
            (root / name).write_bytes((ROOT / "test/fixtures" / name).read_bytes())
        for option in ("expression", "expression,fsm"):
            run("--state=4", "--top=control", f"--result=run/{option}.json", f"--coverage={option}.json",
                "--code-coverage=line,branch,toggle," + option, "control.sv")
            mixed = reader.open({"path": f"run/{option}.json"})
            check_control(reader, mixed, fsm="fsm" in option)
        cases.append(("simulation", "control", "control.sv", 0, True))
        cases.append(("simulation", "toggle_demo", "toggle.sv", 0, True))
    if check_schematic:
        path = "test/fixtures/schematic.sv"  # The name in the saved example, whose positions repeat it.
        (root / path).parent.mkdir(parents=True)
        (root / path).write_bytes((ROOT / path).read_bytes())
        cases.append(("inspect", "accumulator", path, 0, False))
    for kind, top, filename, expected_exit, instrument in cases:
        job = Execution(reader.root, str(binary))
        try:
            extra = {"extendedCoverage": True} if filename == "control.sv" else {
                "extendedCoverage": True, "toggleCoverage": True} if filename == "toggle.sv" else {
                "schematic": True} if top == "accumulator" else {}
            preview = job.preview({"kind": kind, "top": top, "sources": [filename],
                                   "instrument": instrument, "timeoutSeconds": 30, **extra})
            require(not (root / preview["output"]).exists(), "preview had side effects")
            ref = {"runId": preview["runId"]}
            state = job.start(ref)
            while state["state"] not in TERMINAL:
                time.sleep(0.05)
                state = job.status(ref)
            require(state["state"] == "finished" and state["exitCode"] == expected_exit, f"unexpected exit for {filename}")
            require(state.get("version"), f"missing {kind} tool version")
            record = reader.open({"path": preview["output"]})
            require(record["state"] == "finished" and record["recordedExitCode"] == expected_exit, "missing completion")
            require([s["name"] for s in record["streams"]] == (
                ["stderr.log"] if kind == "inspect" else ["stdout.log", "stderr.log"]), "missing captured logs")
            require(all(s["verified"] for s in record["streams"]), "log hash mismatch")
            live = reader.open({"path": state["result"], "expectedSha256": state["resultSha256"], "cwd": "."})
            reopened = reader.open({"path": state["result"], "fromExecution": record["runId"]})
            require(live["result"] == reopened["result"] and "recordedExitCode" not in live
                    and reopened["recordedExitCode"] == expected_exit and reopened["observedExitCode"] is None,
                    "result or exit identity changed on reopen")
            if filename == "roots.sv":
                ref = {"runId": reopened["runId"], "view": "design"}
                roots = reader.list({**ref, "filter": {"parent": ""}})["items"]
                require(len(roots) == 1 and roots[0]["name"] == roots[0]["definition"] == top, "wrong inspect top")
                rows = reader.list({**ref, "filter": {"parent": roots[0]["itemId"]}})["items"]
                labels = [f"g[{k}].\\u.x [{i}]" for k in range(2) for i in range(2)]
                require([row["label"] for row in rows] == labels and reopened["total"] == 5,
                        "lost a generated scope or split an escaped array name")
                print("T13 verified the selected top and four generated array elements")
            elif filename == "wide.sv":
                check_wide_design(reader, reopened)
            elif filename == "ports.sv":
                check_port_parts(reader, reopened)
            elif filename == "byte_demo.sv":
                check_string_bytes(reader, reopened, partial=False)
            elif top == "accumulator":
                compare_schematic(reader, reopened, (root / state["result"]).read_bytes())
            elif kind == "inspect":
                require(reopened["kind"] == "design" and reopened["total"] == 4, "missing design")
                require(state.get("sourcesVerified") is True, "inspect inputs changed")
                instances = reader.list({"runId": reopened["runId"], "view": "design"})
                leaf = next(i for i in instances["items"] if i["definition"] == "leaf")
                target = leaf["definitionSource"]
                require(target == {"path": SOURCE, "line": "5", "sha256": digest}, "incorrect definition mapping")
                response = reader.detail({"runId": reopened["runId"], "itemId": leaf["itemId"], "definition": True})
                require(base64.b64decode(response["definitionSource"]["base64"]) == source.read_bytes(),
                        "definition preview differs from the inspected RTL")
                print("UI-04: verified the definition of leaf on line 5")
            elif filename == "coverage.sv":
                require(live["coverage"] == reopened["coverage"], "coverage changed on reopen")
                check_measurements(reader, reopened, instrument)
                if "sources" in strictjson.loads((root / preview["output"] / "coverage.json").read_bytes()):
                    rtl = (root / filename).read_bytes()
                    for view in (("bins", "code") if instrument else ("bins",)):
                        rows = reader.list({"runId": reopened["runId"], "view": view})["items"]
                        for row in rows:
                            _, line, column = row["source"]
                            require(row["coverageSource"] == {"path": filename, "sha256": hashlib.sha256(rtl).hexdigest(),
                                    "line": str(line), "column": str(column)}, "incorrect coverage mapping")
                        block = reader.detail({"runId": reopened["runId"], "itemId": rows[0]["itemId"],
                                               "source": True})["coverageSource"]
                        require(base64.b64decode(block["base64"]) == rtl, "wrong RTL")
                        print(f"T18 verified {len(rows)} {view} positions in {filename}")
            elif filename == "control.sv":
                require(record.get("extendedCoverage") and not reopened["files"]["waveforms"],
                        "unexpected measurement preset on reopen")
                check_control(reader, reopened, fsm=True, recorded=True)
            elif filename == "toggle.sv":
                require(record.get("toggleCoverage") and not reopened["files"]["waveforms"],
                        "unexpected measurement preset on reopen")
                rows = reader.list({"runId": reopened["runId"], "view": "toggle"})["items"]
                require([(row["source"], row.get("both"), row.get("width"), row["status"]) for row in rows] == [
                    ([0, 3, 9], 1, 1, "covered"), ([0, 4, 15], 2, 4, "partial"), ([0, 5, 9], 1, 1, "covered"),
                    ([0, 6, 9], 0, 1, "zero"), ([0, 7, 15], None, None, "unmeasured"),
                    ([0, 8, 8], None, None, "unmeasured")], "wrong signals")
                require(all(row["coverageSource"]["line"] == str(row["source"][1]) for row in rows), "wrong declarations")
                print("T14 checked the signals of the preset with toggle coverage")
            elif filename == "reports.sv":
                for result in (live, reopened):
                    counts = result["reports"]
                    require(result["end"]["reason"] == "finish" and result["exitCode"] == 0
                            and counts["warning"] == counts["error"] == counts["assertion_failures"] == "1"
                            and {"ERRORS_REPORTED", "ASSERTION_FAILURES"} <= {note["code"] for note in result["notes"]},
                            "exit 0 hid the warning or assertion failure")
                print("T07, T26 verified a warning and an assertion failure at exit 0 on both opens")
            elif filename == "timing.sv":
                for result in (live, reopened):
                    reports = result["reports"]
                    require(result["end"]["reason"] == "finish" and result["exitCode"] == 0
                            and reports.get("timing_violations") == "2" and reports["warning"] == reports["error"] == "0"
                            and any(note["code"] == "TIMING_VIOLATIONS" for note in result["notes"]),
                            "expected two timing violations separate from $warning and $error at exit 0")
                print("T26 retained two timing violations at exit 0 on direct and linked opens")
            elif filename == "alias.sv":
                first = reopened["firstErrorSource"]
                require((first["path"], first["line"]) == (filename, "4"), "the directive did not name the other file")
                try:
                    reader.detail({"runId": reopened["runId"], "itemId": "firstError", "source": True})
                except ReaderError as exc:
                    require(exc.path == "inc/body.svh", "a wrong reason withheld the RTL")
                else:
                    raise RuntimeError("opened an unrelated line")
                print("T09 withheld the RTL because of a `line directive in an included file")
            elif filename != SOURCE:
                line = 4 if filename == "pos.sv" else 3
                first = reopened["firstError"]
                require((first["file"], first["line"], first["column"]) == (filename, line, 17), "wrong position")
                response = reader.detail({"runId": reopened["runId"], "itemId": "firstError", "source": True})
                block = response["firstErrorSource"]
                require((block["path"], block["line"], block["column"]) == (filename, str(line), "17")
                        and base64.b64decode(block["base64"]) == (root / filename).read_bytes(), "wrong source preview")
                if filename == "pos.sv":
                    code = reader.list({"runId": reopened["runId"], "view": "code"})
                    require([p["source"] for p in code["items"] if p["source"][1] == 4] == [[0, 4, 17], [0, 4, 24]],
                            "wrong UTF-8 byte columns in code coverage")
                    check_code_sources(reader, reopened, (root / filename).read_bytes(), filename)
                print(f"T18: verified {filename} at line {line}, byte column 17 (exit {expected_exit})")
            else:
                require(reopened["end"]["reason"] == "finish" and reopened["viewCounts"]["code"], "missing coverage")
                require(reopened["args"] == preview["args"], "argv differs from the preview")
                files = strictjson.loads((root / state["result"]).read_bytes())["files"]
                measurement = root / preview["output"] / "coverage.json"
                raw = measurement.read_bytes()
                if "coverage_sha256" in files:
                    require(files["coverage_sha256"] == [hashlib.sha256(raw).hexdigest()], "wrong coverage hash")
                    require(reopened["coverage"][0]["verified"], "coverage identity was not checked")
                    try:
                        measurement.write_bytes(raw + b"\n")
                        changed = reader.open({"path": state["result"], "fromExecution": record["runId"]})
                        require(changed["end"]["reason"] == "finish" and changed["total"] == 0
                                and changed["coverage"][0]["state"] == "mismatch", "accepted replaced coverage")
                    finally:
                        measurement.write_bytes(raw)
                    print("T14 verified files.coverage_sha256 and withheld the changed coverage")
                else:
                    require(not reopened["coverage"][0]["verified"], "a legacy association was marked verified")
            print(f"Dedicated {kind} runner: finished, kirimasim {state['version']}, output reopened")
        finally:
            job.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path, help="path of a trusted kirimasim executable")
    parser.add_argument("--check-stop", action="store_true", help="also test manual cancellation and timeout")
    parser.add_argument("--check-toggle", action="store_true", help="also read a file with toggle counts (code-2)")
    parser.add_argument("--check-timing", action="store_true", help="also check timing violations at exit zero")
    parser.add_argument("--check-extended", action="store_true", help="test inspect metadata, reports and expression/FSM coverage (kirimasim 0.7.1+)")
    parser.add_argument("--check-schematic", action="store_true", help="also check schematics (kirimasim 0.7.4+)")
    parser.add_argument("--check-error-places", action="store_true", help="check error_places and the selected tick (kirimasim #471)")
    parser.add_argument("--check-digest", action="store_true", help="also check the digests of waveforms (kirimasim 0.7.2+)")
    options = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="kirimasim-v1-") as directory:
        binary = options.binary.resolve(strict=True)
        check(binary, Path(directory), check_toggle=options.check_toggle, check_timing=options.check_timing,
              check_extended=options.check_extended, check_schematic=options.check_schematic)
        if options.check_error_places:
            check_error_places(binary, Path(directory))
        if options.check_digest:
            check_digest(binary, Path(directory))
        if options.check_stop:
            for reason in ("requested", "timeout"):
                check_stop(binary, Path(directory), reason)
