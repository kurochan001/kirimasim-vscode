#!/usr/bin/env python3
"""A stand-in for ``kirimaspice inspect --format=json`` that needs no simulator.

It knows a title, comments, ``.include``, ``.subckt`` and the elements R, C, V and X, each on one
line. Everything else ends as the real program ends for a netlist that it cannot read.
"""

import hashlib
import json
import re
import sys
from pathlib import Path

KINDS = {"R": "resistor", "C": "capacitor", "V": "voltage_source", "X": "subcircuit"}


class Unreadable(Exception):
    pass


class Reader:
    def __init__(self, netlist):
        self.files = []
        self.circuits = [{"name": "", "ports": [], "elements": []}]
        self.current = self.circuits[0]
        self.read(netlist, title=True)
        names = {c["name"].lower(): i for i, c in enumerate(self.circuits)}
        for element in self.elements():
            if element["kind"] == "subcircuit":
                element["circuit"] = number = names[element.pop("body").lower()]
                for terminal, port in zip(element["terminals"], self.circuits[number]["ports"], strict=True):
                    terminal["name"] = port

    def elements(self):
        return (e for c in self.circuits for e in c["elements"])

    def read(self, path, title=False):
        data = path.read_bytes()
        file = len(self.files)
        self.files.append({"path": str(path), "sha256": hashlib.sha256(data).hexdigest()})
        for number, line in enumerate(data.split(b"\n"), 1):
            words = [(m[0].decode(), {"file": file, "line": number, "column": m.start() + 1})
                     for m in re.finditer(rb"\S+", line.split(b";")[0])]
            if title and number == 1 or not words or words[0][0].startswith("*"):
                continue
            try:
                self.line([w for w, _ in words], [p for _, p in words], path)
            except (IndexError, KeyError):
                raise Unreadable(f"cannot read '{words[0][0]}'", {"file": file, "line": number}) from None

    def line(self, words, places, path):
        first = words[0].lower()
        if first == ".include":
            self.read((path.parent / words[1]).resolve())
        elif first == ".subckt":
            self.current = {"name": words[1], "ports": words[2:], "elements": [],
                            "location": {k: places[0][k] for k in ("file", "line")}}
            self.circuits.append(self.current)
        elif first == ".ends":
            self.current = self.circuits[0]
        elif first not in (".op", ".end"):
            self.current["elements"].append(self.element(words, places))

    @staticmethod
    def element(words, places):
        kind = KINDS[words[0][0].upper()]
        last = len(words) - 1 if kind == "subcircuit" else 3
        element = {"name": words[0], "kind": kind, "location": places[0], "terminals": [
            {"name": "+-"[i] if last == 3 and i < 2 else "", "net": words[i + 1], "location": places[i + 1]} for i in range(last - 1)]}
        if kind == "subcircuit":
            return element | {"body": words[last], "model": {"name": words[last], "location": places[last]}}
        end = places[-1] | {"column": places[-1]["column"] + len(words[-1].encode())}
        return element | {"value": {"text": " ".join(words[last:]), "location": places[last], "end": end}}

    def document(self):
        top = self.circuits[0]["elements"]
        return {
            "circuits": self.circuits,
            "instances": [{"path": e["name"].lower(), "circuit": e["circuit"], "nets": [t["net"] for t in e["terminals"]],
                           "parameters": {}} for e in top if "circuit" in e],
            "supplies": [{"net": e["terminals"][0]["net"], "source": e["name"], "volts": float(e["value"]["text"])}
                         for e in top if e["kind"] == "voltage_source" and e["value"]["text"].isdigit()],
            "globals": [], "analyses": [], "unused": [],
        }


def main():
    if sys.argv[1:-1] != ["inspect", "--format=json"]:
        print("Invalid command-line option", file=sys.stderr)
        return 2
    reader = Reader.__new__(Reader)
    try:
        reader.__init__(Path(sys.argv[-1]))
        out, code = reader.document(), 0
    except Unreadable as error:
        out, code = {"error": {"message": error.args[0], "location": error.args[1]}}, 2
    json.dump({"schema": "kirimaspice.inspect/1", "tool": {"name": "kirimaspice", "version": "0.0.0"},
               "files": reader.files, **out}, sys.stdout)
    return code


if __name__ == "__main__":
    sys.exit(main())
