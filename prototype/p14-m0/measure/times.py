#!/usr/bin/env python3
# Copyright (c) 2026 The kirimasim Authors
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

"""Prints the layout times of run.js, chrome.js or node.js as a table: times.py <result.jsonl>...

A graph counts with the median of its runs, and as often as signals had this cone. The last column is the slowest single
run. "Every job" is the row that the target of the 95th percentile is checked on.
"""

import json
import statistics
import sys


def percentile(values: list, share: float) -> float:
    """The smallest value that at least this share of the values do not exceed."""
    values = sorted(values)
    return values[max(0, -int(-share * len(values) // 1) - 1)]


def main() -> int:
    rows = [json.loads(line) for name in sys.argv[1:] for line in open(name, encoding="utf-8")]
    rows = [r for r in rows if "ms" in r]
    failed = [r for r in rows if r.get("error") or not r["ms"]]
    print("| Inputs | Graphs | Placement | Jobs | Most nodes | Median ms | 95 % ms | Max ms | Slowest run ms |")
    print("| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |")
    keys = [(d, s, lv) for d in ("circuits", "ibex") for s in ("module", "cone 3", "cone 5", "cone 10")
            for lv in ("assign", "operator")] + [(None, None, None)]
    for design, kind, level in keys:
        for placement in ("bk", "ns"):
            some = [r for r in rows if r not in failed and r["placement"] == placement and (design is None or (
                (r["design"] == "ibex") == (design == "ibex") and r["set"] == kind and r["level"] == level))]
            if some:
                ms = [statistics.median(r["ms"]) for r in some for _ in range(r["same"])]
                print(f"| {design or 'Every job'} | {f'{kind}, {level}' if kind else ''} | {placement} | {len(ms)} | "
                      f"{max(r['nodes'] for r in some)} | {statistics.median(ms):.1f} | {percentile(ms, .95):.1f} | "
                      f"{max(ms):.1f} | {max(max(r['ms']) for r in some):.1f} |")
    print(f"\n{len(rows)} results, {len(failed)} failed")
    return bool(failed)


if __name__ == "__main__":
    sys.exit(main())
