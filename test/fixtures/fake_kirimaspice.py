#!/usr/bin/env python3
"""A stand-in for ``kirimaspice inspect --format=json`` that needs no simulator.

It knows a title, comments, continuation lines, ``.include``, ``.subckt``, ``.model`` and the elements
R, C, V, M and X. Everything else ends as the real program ends for a netlist that it cannot read.
"""

import hashlib
import json
import re
import sys
from pathlib import Path

KINDS = {"R": "resistor", "C": "capacitor", "V": "voltage_source", "X": "subcircuit"}
MODELS = {"nmos": "nmos", "pmos": "pmos", "d": "diode"}


class Unreadable(Exception):
    pass


class Reader:
    def __init__(self, netlist, text=None):
        self.files = []
        self.circuits = [{"name": "", "ports": [], "models": [], "elements": []}]
        self.current = self.circuits[0]
        self.read(netlist, title=True, data=text)
        names = {c["name"].lower(): i for i, c in enumerate(self.circuits)}
        for element in self.elements():
            if element["kind"] == "subcircuit":
                element["circuit"] = number = names[element.pop("body").lower()]
                for terminal, port in zip(element["terminals"], self.circuits[number]["ports"], strict=True):
                    terminal["name"] = port
        cards = {m["name"].lower(): m["kind"] for c in self.circuits for m in c["models"]}
        for element in self.elements():
            if element["kind"] == "mosfet":
                if element["model"]["name"].lower() not in cards:
                    raise Unreadable(f"Undefined MOSFET model: {element['model']['name']}", {k: element["location"][k] for k in ("file", "line")})
                element["kind"] = cards[element["model"]["name"].lower()]

    def elements(self):
        return (e for c in self.circuits for e in c["elements"])

    def read(self, path, title=False, data=None):
        data = path.read_bytes() if data is None else data
        file = len(self.files)
        self.files.append({"path": str(path), "sha256": hashlib.sha256(data).hexdigest()})
        statements = []
        for number, line in enumerate(data.split(b"\n"), 1):
            words = [(m[0].decode(), {"file": file, "line": number, "column": m.start() + 1})
                     for m in re.finditer(rb"[^\s+]\S*", line.split(b";")[0])]
            if title and number == 1 or not words or words[0][0].startswith("*"):
                continue
            if line.lstrip().startswith(b"+"):
                statements[-1].extend(words)
            else:
                statements.append(words)
        for words in statements:
            try:
                self.line([w for w, _ in words], [p for _, p in words], path)
            except (IndexError, KeyError, ValueError):
                raise Unreadable(f"cannot read '{words[0][0]}'", {k: words[0][1][k] for k in ("file", "line")}) from None

    def line(self, words, places, path):
        first = words[0].lower()
        if first == ".include":
            self.read((path.parent / words[1]).resolve())
        elif first == ".subckt":
            self.current = {"name": words[1], "location": {k: places[0][k] for k in ("file", "line")},
                            "end": self.end(words, places), "ports": words[2:], "models": [], "elements": []}
            self.circuits.append(self.current)
        elif first == ".model":
            self.current["models"].append({"name": words[1], "kind": MODELS[re.match(r"\w+", words[2])[0].lower()],
                                           "location": places[1], "end": self.end(words, places)})
        elif first == ".ends":
            self.current = self.circuits[0]
        elif first not in (".op", ".end", ".print"):
            if any(e["name"].lower() == first for e in self.current["elements"]):
                raise Unreadable(f"Element '{words[0]}' is already defined", {k: places[0][k] for k in ("file", "line")})
            self.current["elements"].append(self.element(words, places))

    @staticmethod
    def end(words, places):
        return places[-1] | {"column": places[-1]["column"] + len(words[-1].encode())}

    def element(self, words, places):
        kind = "mosfet" if words[0][0].upper() == "M" else KINDS[words[0][0].upper()]
        last = {"subcircuit": len(words) - 1, "mosfet": 5}.get(kind, 3)
        names = {"subcircuit": [""] * last, "mosfet": "dgsb"}.get(kind, "+-")
        element = {"name": words[0], "kind": kind, "location": places[0], "end": self.end(words, places), "terminals": [
            {"name": names[i], "net": words[i + 1], "location": places[i + 1]} for i in range(last - 1)]}
        if kind in ("subcircuit", "mosfet"):
            element["model"] = {"name": words[last], "location": places[last]}
        if kind == "subcircuit":
            return element | {"body": words[last]}
        if kind == "mosfet":
            last += 1
        elif last == len(words):
            raise IndexError  # An R, C or V needs a value.
        return element if last == len(words) else element | {
            "value": {"text": " ".join(words[last:]), "location": places[last], "end": element["end"]}}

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
    if sys.argv[1:-1] not in (["inspect", "--format=json"], ["inspect", "--format=json", "--stdin"]):
        print("Invalid command-line option", file=sys.stderr)
        return 2
    reader = Reader.__new__(Reader)
    try:
        reader.__init__(Path(sys.argv[-1]), sys.stdin.buffer.read() if "--stdin" in sys.argv else None)
        out, code = reader.document(), 0
    except Unreadable as error:
        out, code = {"error": {"message": error.args[0], "location": error.args[1]}}, 2
    json.dump({"schema": "kirimaspice.inspect/1", "tool": {"name": "kirimaspice", "version": "0.0.0"},
               "files": reader.files, **out}, sys.stdout)
    return code


if __name__ == "__main__":
    sys.exit(main())
