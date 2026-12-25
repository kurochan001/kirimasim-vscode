#!/usr/bin/env python3
# Copyright (c) 2026 The kirimasim Authors
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

"""Compares the exported circuits with a second, simple reading of the same netlists:

    test_exporter.py <circuits.jsonl> <folder with netlists>...
"""

import json
import pathlib
import re
import sys

PINS = {"R": 2, "C": 2, "L": 2, "V": 2, "I": 2, "D": 2, "E": 2, "G": 2, "F": 2, "H": 2, "B": 2, "S": 4, "W": 2, "T": 4, "Q": 3, "M": 4, "J": 3, "Z": 3}


def lines(path: pathlib.Path) -> list[tuple[int, str]]:
    out: list[tuple[int, str]] = []
    for number, text in enumerate(path.read_text().splitlines()[1:], 2):  # The first line is a title.
        text = re.split(r";|\s\$\s", text)[0].strip()
        if not text or text[0] in "*#":
            continue
        if text[0] == "+" and out:
            out[-1] = (out[-1][0], out[-1][1] + " " + text[1:])
        else:
            out.append((number, text))
    return out


def net(name: str) -> str:
    name = name.lower()
    return "0" if name in ("0", "gnd") else name


def expected(path: pathlib.Path) -> dict[int, tuple[str, list[str] | None]]:
    """Line -> name and nets, for elements with a fixed number of pins."""
    out: dict[int, tuple[str, list[str] | None]] = {}
    skip = False
    for number, text in lines(path):
        word = text.split()[0].lower()
        if word in (".control", ".endc"):
            skip = word == ".control"
        elif word == ".end":
            break
        elif not skip and word[0] != ".":
            words = re.sub(r"[(),]", " ", text.split("=")[0]).split()
            pins = PINS.get(word[0].upper())
            out[number] = (words[0].upper(), [net(w) for w in words[1:1 + pins]] if pins else None)
    return out


def main() -> int:
    files = {p.name: p for folder in sys.argv[2:] for p in pathlib.Path(folder).rglob("*") if p.suffix in (".sp", ".cir")}
    wrong, elements, nets, included = 0, 0, 0, 0
    for line in open(sys.argv[1], encoding="utf-8"):
        doc = json.loads(line)
        want = expected(files[doc["file"]])
        have = {e["line"]: e for c in doc["circuits"] for e in c["elements"]}
        if re.search(r"(?im)^\s*\.(include|lib)\b", files[doc["file"]].read_text()) and len(want) == len(have):
            # kirimaspice counts the lines of an included file in its place, so only the order can be compared.
            included += 1
            have = dict(zip(sorted(want), (have[line] for line in sorted(have))))
        if set(want) != set(have):
            wrong += 1
            print(doc["file"], "lines differ:", sorted(set(want) ^ set(have))[:10])
        for number in set(want) & set(have):
            name, pins = want[number]
            element = have[number]
            elements += 1
            if element["name"].upper() != name:
                wrong += 1
                print(doc["file"], number, name, element["name"])
            if pins is not None:
                nets += 1
                got = [net(t["net"]) for t in element["terminals"]][:len(pins)]
                if got != pins[:len(got)] or len(got) < min(2, len(pins)):
                    wrong += 1
                    print(doc["file"], number, name, pins, got)
    print(f"{elements} elements, {nets} with their nets, {wrong} differences. {included} netlists include others.")
    return 1 if wrong or not elements else 0


if __name__ == "__main__":
    sys.exit(main())
