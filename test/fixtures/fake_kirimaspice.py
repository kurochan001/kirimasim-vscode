#!/usr/bin/env python3
"""A stand-in for ``kirimaspice inspect --format=json`` and for a batch run, which needs no simulator.

It knows a title, comments, continuation lines, ``.include``, ``.subckt``, ``.model`` and the elements
R, C, V, M and X. Everything else ends as the real program ends for a netlist that it cannot read.
A run solves nothing: ``.tran`` and ``.ac`` give a fixed ramp for each node of the top level, and ``.op`` its last point.
With ``--control=stdio`` it speaks the protocol ``kirimaspice.control/1`` for this ramp.
"""

import hashlib
import json
import os
import re
import select
import struct
import sys
import time
from pathlib import Path

KINDS = {"R": "resistor", "C": "capacitor", "V": "voltage_source", "X": "subcircuit"}
MODELS = {"nmos": "nmos", "pmos": "pmos", "d": "diode"}


class Unreadable(Exception):
    pass


class Reader:
    def __init__(self, netlist, text=None):
        self.files = []
        self.analyses = []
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
        elif first in (".op", ".tran", ".ac"):
            self.analyses.append(first[1:])
        elif first not in (".end", ".print"):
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


class Control:
    """The points of the transient, one by one. ``* slow`` waits before each, and ``* hold`` computes the third for ever.
    ``* deaf`` then reads no request."""

    def __init__(self, source):
        self.pause, self.until, self.steps = "start", None, None
        self.slow, self.hold, self.deaf = "* slow" in source, "* hold" in source, "* deaf" in source
        self.time = 0.0
        self.rest = b""
        self.ended = False

    def tell(self, **message):
        self.ended = message.get("event") == "finished"
        print(json.dumps(message), flush=True)

    def go_on(self, paused=False):
        """The requests that are there, and those that come until the end of a pause. False at the end of the run."""
        while paused or b"\n" in self.rest or select.select([0], [], [], 0)[0]:
            while b"\n" not in self.rest:
                if not (data := os.read(0, 4096)):
                    return False
                self.rest += data
            line, _, self.rest = self.rest.partition(b"\n")
            request = json.loads(line)
            method, params = request["method"], request.get("params", {})
            if params.get("until", 1) <= self.time:
                self.tell(id=request["id"], error={"code": "INVALID_PARAMS", "message": "until must be after the present time"})
                continue
            if method in ("run", "step"):
                paused, self.pause = False, None
                self.until, self.steps = params.get("until"), params.get("count", 1) if method == "step" else None
            elif method == "pause":
                self.pause = self.pause or "request"
            self.tell(id=request["id"], result={"state": "paused" if paused else "pausing" if self.pause else "running"})
            if method == "finish":
                return False
        return True

    def ramp(self, head, rows, plot):
        self.tell(event="started", analysis="tran", plot=plot, start=0.0, stop=4e-3)
        where = {}
        going = self.go_on()
        at = Path("waves.raw").stat().st_size if plot else 0
        for i, row in enumerate(rows):
            if not going:
                break
            self.time = i * 1e-3
            with open("waves.raw", "r+b" if plot or i else "wb") as raw:
                raw.seek(0, 2)
                raw.write((b"" if i else head.replace("No. Points: 5", f"No. Points: {0:<20}").encode()) + row)
                raw.seek(at + head.index("No. Points: ") + 12)
                raw.write(b"%d" % (i + 1))
            where = {"time": self.time, "points": i + 1}
            self.tell(event="progress", **where, step=1e-3 if i else 0.0)
            time.sleep(0.05 * self.slow)
            going = self.go_on()
            self.steps = self.steps and self.steps - bool(i)
            if self.steps == 0 or self.until is not None and self.time >= self.until:
                self.pause = "step" if self.steps == 0 else "until"
            if going and self.pause:
                self.tell(event="paused", reason=self.pause, **where)
                going = self.go_on(paused=True)
            while going and self.hold and i == 1:
                time.sleep(0.02)
                going = self.deaf or self.go_on()
        end = {"event": "completed"} if going else {"event": "finished", "reason": "request", "exit": 0}
        self.tell(**end, analysis="tran", plot=plot, **where)
        return going


def run(netlist, controlled=False):
    """The arguments are those of the extension, which starts the program in the folder of the run."""
    source = netlist.read_text()
    control = Control(source) if controlled else None
    code = solve(netlist, source, control)
    if control and not control.ended:
        control.tell(event="finished", reason="error" if code else "end", exit=code)
    return code


def solve(netlist, source, control):
    reader = Reader.__new__(Reader)
    try:
        reader.__init__(netlist)
    except Unreadable as error:
        print(f"kirimaspice: error: Parse error at {netlist}:{error.args[1]['line']}: {error.args[0]}", file=sys.stderr)
        return 2
    nets = sorted({t["net"] for e in reader.circuits[0]["elements"] for t in e["terminals"]} - {"0"})
    say = (lambda text: control.tell(event="output", text=text + "\n")) if control else lambda text: print(text, flush=True)
    say("results on standard output")
    if "* noise" in source:
        print("no message", flush=True)
    if "* hold" in source and not control:
        time.sleep(60)
    if "* change" in source:
        netlist.write_text(source + "* changed\n")
    if "* write" in source:
        Path("extra.raw").write_text("a file of a .control block")
    ramps = [struct.pack(f"={len(nets) + 1}d", t * 1e-3, *(t * (i + 1) for i in range(len(nets)))) for t in range(5)]
    plots = [("Operating Point", ramps[4][8:], 1, []), ("Transient Analysis", b"".join(ramps), 5, [("time", "time")])]
    raw = b""
    pieces = []
    for kind, (title, data, points, axis) in zip(("op", "tran"), plots):
        if kind in reader.analyses:
            names = [*axis, *((f"v({n})", "voltage") for n in nets)]
            head = "".join([f"Title: ramps\nDate: x\nPlotname: {title}\nFlags: real\nNo. Variables: {len(names)}\nNo. Points: {points}\nVariables:\n",
                            *(f"\t{i}\t{name}\t{unit}\n" for i, (name, unit) in enumerate(names)), "Binary:\n"])
            raw += head.encode() + data
            pieces.append((kind, head, data))
    if control:
        for plot, (kind, head, data) in enumerate(pieces):
            if kind == "op":
                control.tell(event="started", analysis="op", plot=plot)
                Path("waves.raw").write_bytes(head.encode() + data)
                control.tell(event="completed", analysis="op", plot=plot, points=1)
            elif not control.ramp(head, ramps, plot):
                return 0
    elif raw:
        Path("waves.raw").write_bytes(raw)
    if "ac" in reader.analyses:
        columns = [f"v({n})_{part}" for n in nets for part in ("real", "imag", "mag_dB", "phase_deg")]
        Path("waves_ac.csv").write_text("# AC Analysis Result\n" + ",".join(["frequency", *columns]) + "\n"
                                        + "".join(",".join([f"{f}", *["1", "0", "0", "0"] * len(nets)]) + "\n" for f in (1, 10, 100)))
    if "* fail" in source:
        print("kirimaspice: error: the transient analysis did not converge", file=sys.stderr)
        return 1
    return 0


def main():
    if sys.argv[1:] == ["--help"]:
        print("Usage: kirimaspice [options] <netlist.cir>\n  --control stdio             Take requests")
        return 0
    arguments = ["--log-level=warning", "--raw-binary-out=waves.raw", "-o", "waves.ssf"]
    if sys.argv[1:-1] == ["--control=stdio", *arguments]:
        return run(Path(sys.argv[-1]), controlled=True)
    if sys.argv[1:-1] == arguments:
        return run(Path(sys.argv[-1]))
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
