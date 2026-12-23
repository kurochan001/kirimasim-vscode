#!/usr/bin/env python3
# Copyright (c) 2026 The kirimasim Authors
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

"""Compares the Ibex graphs with what Yosys writes and netlistsvg draws.

    yosys.py --modules=<Yosys JSON after proc> --out=<directory of prepare.py> --graphs=<ibex.json of export.py>
             --vcd=<waveform of all scopes> --netlistsvg=<executable>
"""

import argparse
import json
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


def waveform_names(vcd: Path) -> set[str]:
    names, scope = set(), []
    with vcd.open(encoding="utf-8") as f:
        for row in f:
            w = row.split()
            if w[:1] == ["$scope"]:
                scope.append(w[2])
            elif w[:1] == ["$upscope"]:
                scope.pop()
            elif w[:1] == ["$var"]:
                names.add(".".join([*scope, w[4]]))
            elif w[:1] == ["$enddefinitions"]:
                return names
    raise SystemExit("the waveform has no definitions")


def plain(name: str) -> str:
    """ibex_id_stage of $paramod$<hash>\\ibex_id_stage or $paramod\\ibex_id_stage\\P=1."""
    return name.split("\\")[1] if name.startswith("$paramod") else name


def size(m: dict) -> tuple[int, int]:
    """Cells and ports, and one edge per reading pin and node that drives it."""
    driver, edges = {}, set()
    for name, p in m["ports"].items():
        if p["direction"] != "output":
            driver.update((bit, "port " + name) for bit in p["bits"])
    for name, c in m["cells"].items():
        for pin, bits in c["connections"].items():
            if c["port_directions"][pin] != "input":
                driver.update((bit, name) for bit in bits)
    for name, p in m["ports"].items():
        if p["direction"] != "input":
            edges |= {(driver[b], "port " + name, "") for b in p["bits"] if b in driver}
    for name, c in m["cells"].items():
        for pin, bits in c["connections"].items():
            if c["port_directions"][pin] != "output":
                edges |= {(driver[b], name, pin) for b in bits if b in driver}
    return len(m["cells"]) + len(m["ports"]), len(edges)


def draw(tool: str, out: Path, name: str, m: dict) -> dict:
    source, target = out / f"{plain(name)}.json", out / f"{plain(name)}.svg"
    m = {**m, "attributes": {**m.get("attributes", {}), "top": 1}}
    source.write_text(json.dumps({"modules": {plain(name): m}}), encoding="utf-8")
    target.unlink(missing_ok=True)
    start = time.perf_counter()
    try:
        done = subprocess.run([tool, str(source), "-o", str(target)], capture_output=True, text=True, timeout=60,
                              check=False)
        said = (done.stderr.strip().splitlines() or [""])[-1][:120]
    except subprocess.TimeoutExpired:
        said = "timeout of 60 s"
    row = {"seconds": round(time.perf_counter() - start, 2), "drawn": target.is_file()}
    if not target.is_file():
        return {**row, "error": said}
    text = target.read_text(encoding="utf-8")
    width, height = re.search(r'<svg[^>]*?width="([\d.]+)"[^>]*?height="([\d.]+)"', text, re.S).groups()
    return {**row, "nodes": len(re.findall(r'<g [^>]*s:type=', text)), "width": float(width), "height": float(height)}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    for name in ("modules", "out", "graphs", "vcd"):
        ap.add_argument("--" + name, type=Path, required=True)
    ap.add_argument("--netlistsvg", required=True)
    args = ap.parse_args()
    wave = waveform_names(args.vcd)
    theirs = {plain(k): (k, m) for k, m in json.loads(args.modules.read_bytes())["modules"].items()}
    graphs = json.loads(args.graphs.read_bytes())["graphs"]
    folder = args.out / "netlistsvg"
    folder.mkdir(parents=True, exist_ok=True)
    rows = []
    for level, built in graphs.items():
        for g in built:
            row = next((r for r in rows if r["definition"] == g["definition"]), None)
            if row is None:
                row = {"definition": g["definition"]}
                rows.append(row)
            names = {e["signal"] for e in g["edges"] if e["signal"]}
            seen = {n for n in names if f"{g['scope']}.{n}" in wave or n in wave}
            row[level] = {"nodes": len(g["nodes"]), "edges": len(g["edges"]), "names": len(names),
                          "inWaveform": len(seen), "missing": sorted(names - seen)[:5],
                          "edgesWithoutName": sum(not e["signal"] for e in g["edges"])}
            if level == "assign" and g["definition"] in theirs:
                m = theirs[g["definition"]][1]
                public = {n for n, v in m["netnames"].items() if not v.get("hide_name")}
                nodes, edges = size(m)
                row["yosys"] = {"nodes": nodes, "edges": edges, "names": len(m["netnames"]), "public": len(public),
                                "inWaveform": sum(f"{g['scope']}.{n}" in wave for n in public)}
    with ThreadPoolExecutor(3) as pool:
        todo = [r for r in rows if "yosys" in r]
        for row, drawn in zip(todo, pool.map(lambda r: draw(args.netlistsvg, folder, *theirs[r["definition"]]), todo)):
            row["netlistsvg"] = drawn
    (args.out / "yosys.json").write_text(json.dumps(rows, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    for r in rows:
        print(r["definition"], *(f"{k} {[v for n, v in r[k].items() if n != 'missing']}" for k in
                                 ("assign", "operator", "yosys", "netlistsvg") if k in r), sep=" | ")
    return 0


if __name__ == "__main__":
    sys.exit(main())
