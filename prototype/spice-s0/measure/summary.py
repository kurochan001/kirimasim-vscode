#!/usr/bin/env python3
# Copyright (c) 2026 The kirimasim Authors
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

"""Prints the tables of the result note from the raw results: summary.py [folder]"""

import json
import pathlib
import statistics
import sys

HERE = pathlib.Path(__file__).resolve().parent.parent
FOLDER = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "results"


def rows(name: str) -> list[dict]:
    return [json.loads(line) for line in (FOLDER / name).read_text().splitlines()]


def at(values: list[float], share: float) -> float:
    values = sorted(values)
    return values[min(len(values) - 1, int(share * len(values)))]


def middle(values: list[float], digits: int = 0) -> str:
    return f"{statistics.median(values):.{digits}f} / {at(values, 0.95):.{digits}f} / {max(values):.{digits}f}"


def table(head: list[str], body: list[list[object]]) -> None:
    print("| " + " | ".join(head) + " |\n|" + "---|" * len(head))
    for line in body:
        print("| " + " | ".join(str(x) for x in line) + " |")
    print()


def layout() -> None:
    sheets: dict[str, dict[str, dict]] = {}
    for row in rows("layout-node.jsonl"):
        sheets.setdefault(row["sheet"], {})[row["variant"]] = row
    every = [r for s in sheets.values() for r in s.values()]
    print(f"Layout in Node.js: {len(sheets)} sheets, {len(every)} drawings, {sum('error' in r for r in every)} errors, "
          f"{sum(bool(r.get('problems')) for r in every)} refused, "
          f"{sum(r['covered'] for r in every)} covered, {sum(r['touching'] for r in every)} touching, {sum(r['slanted'] for r in every)} slanted\n")
    groups = {"up to 150 wires": lambda r: r["edges"] <= 150, "of these, 15 elements or more": lambda r: r["edges"] <= 150 and r["elements"] >= 15,
              "more than 150 wires": lambda r: r["edges"] > 150}
    body = []
    for group, belongs in groups.items():
        for variant in ("chosen", "rows", "elk", "once", "wires"):
            part = [s[variant] for s in sheets.values() if belongs(s["chosen"])]
            body.append([group, variant, len(part), sum(r["crossings"] for r in part), sum(r["bends"] for r in part), f"{sum(r['length'] for r in part):,}",
                         f"{sum(r['level'] for r in part)} of {sum(r['pairs'] for r in part)}"])
    table(["Sheets", "Way", "Number", "Crossings", "Bends", "Length of wires", "Pairs side by side"], body)

    chrome = {r["sheet"]: r for r in rows("layout-chrome.jsonl")}
    print(f"In Chrome: {len(chrome)} sheets, refused {sum(r.get('problems', 0) > 0 for r in chrome.values())}, errors "
          f"{[(r['sheet'], r['error']) for r in chrome.values() if 'error' in r]}\n")
    body = []
    done = [r for r in chrome.values() if "error" not in r]
    for name, low, high in (("up to 14", 0, 14), ("15 to 60", 15, 60), ("61 to 200", 61, 200), ("more", 201, 10 ** 9)):
        part = [r for r in done if low <= r["elements"] <= high]
        body.append([name, len(part), middle([statistics.median(run[0] for run in r["runs"]) for r in part])])
    table(["Elements", "Sheets", "Median, 95 % and maximum of the sheets (ms)"], body)
    body = []
    for r in sorted(done, key=lambda r: -r["nodes"]):
        if r["elements"] >= 15:
            s = sheets[r["sheet"]]
            part = [round(statistics.median(run[i] for run in r["runs"])) for i in range(4)]
            body.append([r["sheet"], r["elements"], r["nodes"], r["edges"], part[0], part[1], part[2], part[3], f"{max(run[0] for run in r['runs']):.0f}", s["chosen"]["crossings"], s["rows"]["crossings"], s["elk"]["crossings"]])
    table(["Sheet", "Elements", "Nodes", "Wires", "Total ms", "Layout", "Check", "SVG", "Slowest run", "Crossings", "rows", "elk"], body)


def live() -> None:
    body = []
    for r in rows("live.jsonl"):
        accepted = dict(r["news"])
        stops = sorted(s["points"] for s in r["stops"])
        newest, every, weights = [], [], []
        frames = [f for f in r["frames"] if f["points"] in accepted]
        for a, b in zip(frames, frames[1:]):
            if any(a["points"] <= p <= b["points"] for p in stops):
                continue  # A pause lies between the two.
            new, old = b["screen"] - accepted[b["points"]], b["screen"] - accepted[a["points"]]
            newest.append(new)
            # The points between two events were accepted at an even pace.
            every += [old + (new - old) * (i + 0.5) / 20 for i in range(20)]
        early = [n for n in r["news"] if n[1] - r["news"][0][1] < 3000]
        speed = (early[-1][0] - early[0][0]) / (early[-1][1] - early[0][1]) * 1000
        waits = [s["ms"] for s in r["stops"]]
        body.append([r["case"], f"{r['last']['points']:,}", f"{1000 / r['alone']:.3f}", f"{r['alone']:,.0f}", f"{speed:,.0f}", f"{100 * speed / r['alone']:.0f} %", len(newest), middle(newest), middle(every),
                     middle(waits), len(waits), middle([v["ms"] for v in r["views"]])])
    table(["Circuit", "Points", "ms a step", "Points a second alone", "with the view", "share", "Drawings", "Newest point to screen", "Every point to screen", "Pause", "Pauses", "Another range"], body)


def rest() -> None:
    paint = json.loads((FOLDER / "paint.json").read_text())
    print("Painting:", {k: middle(v) for k, v in paint.items()})
    print("File:", {k: (v if not isinstance(v, list) else middle(v, 1)) for k, v in json.loads((FOLDER / "file.json").read_text()).items()})


layout()
live()
rest()
