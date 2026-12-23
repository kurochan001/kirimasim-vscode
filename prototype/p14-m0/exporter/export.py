#!/usr/bin/env python3
# Copyright (c) 2026 The kirimasim Authors
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

"""Writes the schematic graphs of a design as JSON, with the time that each step takes.

    export.py --simulator=<kirimasim> --out=<dir> --name=<name> -- [kirimasim options] <file>...
"""

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

import graph
import sir


def load(simulator: str, arguments: list[str], cwd: str | None = None) -> tuple[graph.Design, dict]:
    times, texts = {}, {}
    for step, options in (("dump-sir", ["--dump-sir=1"]),
                          ("inspect", ["inspect", "--depth=all", "--format=json"])):
        start = time.perf_counter()
        done = subprocess.run([simulator, *options, *arguments], capture_output=True, text=True,
                              cwd=cwd, check=False)
        times[step] = time.perf_counter() - start
        if done.returncode:
            raise SystemExit(f"{step} failed: {done.stderr.strip().splitlines()[0]}")
        texts[step] = done.stdout
    start = time.perf_counter()
    parsed = sir.parse(texts["dump-sir"])
    times["read"] = time.perf_counter() - start
    return graph.Design(parsed, json.loads(texts["inspect"])), times


def modules(design: graph.Design) -> dict[str, int]:
    """The first instance of each module definition that has something to draw."""
    first: dict[str, int] = {}
    for k, i in enumerate(design.instances):
        if i["kind"] == "Module" and (design.processes.get(k) or design.children.get(k)):
            first.setdefault(i["definition"], k)
    return first


def export(design: graph.Design, times: dict) -> dict:
    out = {}
    for level in graph.LEVELS:
        design.flows.clear()
        start = time.perf_counter()
        out[level] = [graph.build(design, k, level) for k in modules(design).values()]
        times[f"build {level}"] = time.perf_counter() - start
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--simulator", required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--name", required=True)
    ap.add_argument("arguments", nargs="+")
    args = ap.parse_args()
    design, times = load(args.simulator, args.arguments)
    graphs = export(design, times)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / f"{args.name}.json").write_text(
        json.dumps({"name": args.name, "seconds": times, "graphs": graphs}, indent=1, sort_keys=True) + "\n",
        encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
