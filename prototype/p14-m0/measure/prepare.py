#!/usr/bin/env python3
# Copyright (c) 2026 The kirimasim Authors
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

"""Writes the inputs of the layout and drawing measurements, and everything that needs no layout.

    prepare.py --simulator=<kirimasim> --kirimasim=<checkout> --suite=<kirimasim-tests>
               --ibex-tb=<tb.sv> --ibex-rtl=<directory> --out=<dir>
"""

import argparse
import json
import random
import statistics
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "exporter"))

import export  # noqa: E402
import graph  # noqa: E402
import inputs  # noqa: E402

SEED, SIGNALS, DEPTHS, DRAWN = 14, 200, (3, 5, 10), 500


def bare(g: dict) -> dict:
    """What the page needs of a graph, without paths."""
    return {"nodes": [{k: n[k] for k in ("id", "kind", "label", "definition") if k in n} for n in g["nodes"]],
            "edges": [{k: e[k] for k in ("from", "fromPort", "to", "toPort", "signal")} for e in g["edges"]]}


def first_nodes(g: dict, count: int) -> dict:
    """A connected piece of exactly count nodes, grown over the edges from the node with the most of them."""
    near: dict[int, list] = {}
    for e in g["edges"]:
        near.setdefault(e["from"], []).append(e["to"])
        near.setdefault(e["to"], []).append(e["from"])
    front = [max(near, key=lambda n: (len(set(near[n])), -n))]
    kept = set(front)
    while front and len(kept) < count:
        front = [n for n in dict.fromkeys(b for a in front for b in near[a]) if n not in kept][:count - len(kept)]
        kept.update(front)
    if len(kept) != count:
        raise SystemExit(f"only {len(kept)} connected nodes")
    return {"nodes": [n for n in g["nodes"] if n["id"] in kept],
            "edges": [e for e in g["edges"] if e["from"] in kept and e["to"] in kept]}


def generated(simulator: str) -> dict:
    """A module of 500 nodes at assignment level: 1 clock, 16 inputs, 16 outputs, 467 assignments and registers."""
    pick = random.Random(SEED)
    names = [f"a{k}" for k in range(16)]
    rows = [f"  input logic [7:0] a{k}," for k in range(16)] + [
        "  output logic [7:0] " + ", ".join(f"y{k}" for k in range(16)) + ");"]
    for k in range(DRAWN - 33 - 16):
        a, b, c = (pick.choice(names[-40:]) for _ in range(3))
        value = pick.choice((f"{a} + {b}", f"{a} ^ {b}", f"{a}[0] ? {b} : {c}", f"{a} & ~{b}"))
        rows.append(f"  logic [7:0] n{k};")
        rows.append(f"  always_ff @(posedge clk) n{k} <= {value};" if k % 5 == 0 else f"  assign n{k} = {value};")
        names.append(f"n{k}")
    rows += [f"  assign y{k} = {names[-1 - k]} ^ {names[-17 - k]};" for k in range(16)]
    with tempfile.TemporaryDirectory() as t:
        path = Path(t) / "generated.sv"
        path.write_text("module generated (input logic clk,\n" + "\n".join(rows) + "\nendmodule\n")
        design, _ = export.load(simulator, ["--top=generated", str(path)])
    return graph.build(design, 0, "assign")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    for name in ("simulator", "kirimasim", "suite", "ibex-tb", "ibex-rtl", "out"):
        ap.add_argument("--" + name, type=str if name == "simulator" else Path, required=True)
    args = ap.parse_args()
    summary, jobs, drawn, bad = [], [], [], 0
    for name, arguments in inputs.circuits(args.kirimasim, args.suite, args.ibex_tb, args.ibex_rtl):
        runs = []
        for _ in range(5):
            design, times = export.load(args.simulator, arguments)
            graphs = export.export(design, times)
            runs.append(times)
        row = {"name": name, "seconds": {k: statistics.median(r[k] for r in runs) for k in runs[0]},
               "modules": [], "lines": {}, "opaque": {}}
        summary.append(row)
        for level, built in graphs.items():
            lines: dict[str, list] = {}
            for g in built:
                row["modules"].append({"level": level, "definition": g["definition"], "nodes": len(g["nodes"]),
                                       "edges": len(g["edges"]), "kinds": Counter(n["kind"] for n in g["nodes"])})
                for n in g["nodes"]:
                    pair = lines.setdefault(n["kind"], [0, 0])
                    pair[0] += 1
                    pair[1] += n["loc"] is not None
                if g["edges"]:
                    jobs.append({"design": name, "set": "module", "level": level, "name": g["definition"],
                                 "same": 1, "graph": bare(g)})
            row["lines"][level] = lines
            row["opaque"][level] = sum((Counter(g["opaque"]) for g in built), Counter())
        if not any(m["kinds"].keys() - {"port", "process", "source"} for m in row["modules"]):
            continue  # a test bench without hardware
        for level in graph.LEVELS:
            flat = graph.build_flat(design, level)
            names = sorted(flat["starts"])
            picked = random.Random(SEED).sample(names, min(SIGNALS, len(names)))
            row.setdefault("signals", {})[level] = len(names)
            for depth in DEPTHS:
                same: dict[tuple, dict] = {}
                for signal in picked:
                    c = graph.cone(flat, flat["starts"][signal], depth)
                    key = tuple(n["id"] for n in c["nodes"])
                    if key in same:
                        same[key]["same"] += 1
                    else:
                        same[key] = {"design": name, "set": f"cone {depth}", "level": level, "name": signal,
                                     "same": 1, "graph": bare(c)}
                jobs.extend(same.values())
            if name == "ibex" and level == "operator":
                registers = next(g for g in graphs[level] if g["definition"] == "ibex_cs_registers")
                drawn += [{"name": "ibex_cs_registers, operator level", "graph": bare(registers)},
                          {"name": "500 connected nodes of the flattened Ibex, operator level",
                           "graph": bare(first_nodes(flat, DRAWN))}]
    g = generated(args.simulator)
    bad += len(g["nodes"]) != DRAWN
    drawn.append({"name": "generated module, assignment level", "graph": bare(g)})
    args.out.mkdir(parents=True, exist_ok=True)
    for file, value in (("summary", summary), ("layout-jobs", jobs), ("draw-jobs", drawn)):
        (args.out / f"{file}.json").write_text(json.dumps(value, sort_keys=True) + "\n", encoding="utf-8")
    version = subprocess.run([args.simulator, "--version"], capture_output=True, text=True, check=True).stdout
    print(version.splitlines()[0], "|", len(jobs), "layout jobs |",
          [(d["name"], len(d["graph"]["nodes"]), len(d["graph"]["edges"])) for d in drawn])
    return bad


if __name__ == "__main__":
    sys.exit(main())
