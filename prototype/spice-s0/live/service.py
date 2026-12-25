#!/usr/bin/env python3
# Copyright (c) 2026 The kirimasim Authors
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

"""The Python service of the prototype S0: relays the commands of a run and thins its waveform.

    service.py <libkirimaspice_c> <netlist> <raw file>

Lines of JSON on standard input and output. `read` takes signals, a range and a number of columns, and gives
the first, smallest, largest and last value of each column. Only the standard library is used.
"""

import array
import base64
import json
import os
import subprocess
import sys
import threading
import time
from bisect import bisect_left, bisect_right

BLOCK = 256


class Waves:
    """Reads the complete points of a growing raw file and keeps the columns that are shown."""

    def __init__(self, path: str) -> None:
        self.file = open(path, "rb")
        head = b""
        while b"Binary:\n" not in head:
            head = self.file.read(1 << 16) if not head else head + self.file.read(1 << 16)
        self.start = head.index(b"Binary:\n") + 8
        lines = head[:self.start].decode().splitlines()
        count = int(next(x for x in lines if x.startswith("No. Variables:")).split()[-1])
        first = lines.index("Variables:") + 1
        self.names = [x.split("\t")[2] for x in lines[first:first + count]]
        self.points = 0
        self.columns: dict[int, tuple[array.array, array.array, array.array]] = {}
        self.column("time")

    def column(self, name: str) -> tuple[array.array, array.array, array.array]:
        index = self.names.index(name)
        if index not in self.columns:
            self.columns[index] = (array.array("d"), array.array("d"), array.array("d"))
            self._load(index, 0, self.points)
        return self.columns[index]

    def _load(self, index: int, begin: int, end: int) -> None:
        width = 8 * len(self.names)
        chunk = max(1, (1 << 22) // width)
        for at in range(begin, end, chunk):
            stop = min(end, at + chunk)
            self.file.seek(self.start + at * width)
            rows = array.array("d", self.file.read((stop - at) * width))
            self._append(index, rows)

    def _append(self, index: int, rows: array.array) -> None:
        values, low, high = self.columns[index]
        values.extend(rows[index::len(self.names)])
        for block in range(len(low) * BLOCK, len(values) - BLOCK + 1, BLOCK):
            part = values[block:block + BLOCK]
            low.append(min(part))
            high.append(max(part))

    def grow(self, points: int) -> None:
        """Take over the points up to a number that the simulator called complete."""
        width = 8 * len(self.names)
        chunk = max(1, (1 << 22) // width)
        for at in range(self.points, points, chunk):
            stop = min(points, at + chunk)
            self.file.seek(self.start + at * width)
            rows = array.array("d", self.file.read((stop - at) * width))
            for index in self.columns:
                self._append(index, rows)
        self.points = max(self.points, points)

    def read(self, signals: list[str], begin: float, end: float, columns: int) -> dict:
        times = self.column("time")[0]
        chosen = [self.column(name) for name in signals]
        # One point more on each side, so that lines leave the range where they should.
        a = max(0, bisect_right(times, begin) - 1)
        b = min(len(times), bisect_left(times, end) + 1)

        def pack(values: array.array) -> str:
            return base64.b64encode(values.tobytes()).decode()

        if b - a <= columns:
            return {"exact": True, "time": pack(times[a:b]), "values": [pack(v[a:b]) for v, _, _ in chosen]}
        coarse = (b - a) // columns >= 4 * BLOCK  # Whole blocks then move an edge by less than a quarter of a column.
        edges, at = [a], a
        for k in range(1, columns):
            at = bisect_left(times, begin + (end - begin) * k / columns, at, b)
            at = max(edges[-1], at // BLOCK * BLOCK if coarse else at)
            if at > edges[-1]:
                edges.append(at)
        if edges[-1] < b:
            edges.append(b)
        spans = list(zip(edges, edges[1:]))
        result = []
        for values, low, high in chosen:
            out = array.array("d")
            for i, k in spans:
                p, q = (i + BLOCK - 1) // BLOCK, min(k // BLOCK, len(low))
                if q > p:
                    small, large = min(low[p:q]), max(high[p:q])
                    for part in (values[i:p * BLOCK], values[q * BLOCK:k]):
                        if part:
                            small, large = min(small, min(part)), max(large, max(part))
                else:
                    part = values[i:k]
                    small, large = min(part), max(part)
                out.extend((values[i], small, large, values[k - 1]))
            result.append(pack(out))
        return {"exact": False, "time": pack(array.array("d", [t for i, k in spans for t in (times[i], times[k - 1])])), "values": result}


def main() -> int:
    library, netlist, raw = sys.argv[1:4]
    here = os.path.dirname(os.path.abspath(__file__))
    child = subprocess.Popen([sys.executable, os.path.join(here, "sim.py"), library, netlist, raw],
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, bufsize=1)
    lock = threading.Lock()
    waves: list[Waves] = []

    def say(message: dict) -> None:
        with lock:
            sys.stdout.write(json.dumps(message, separators=(",", ":")) + "\n")
            sys.stdout.flush()

    known = [0]

    def relay() -> None:
        for line in child.stdout:
            message = json.loads(line)
            if message["event"] == "ready":
                waves.append(Waves(raw))
            else:
                known[0] = message["points"]
            say(message)
        say({"event": "ended", "exit": child.wait()})

    threading.Thread(target=relay, daemon=True).start()
    for line in sys.stdin:
        request = json.loads(line)
        if request["method"] == "read":
            start = time.perf_counter()
            params = request["params"]
            points = known[0]
            waves[0].grow(points)
            grown = time.perf_counter()
            last = waves[0].column("time")[0][-1]
            end = params["end"] if params.get("end") is not None else last
            answer = waves[0].read(params["signals"], params["begin"], end, params["columns"])
            say({"id": request["id"], "result": {**answer, "points": points, "begin": params["begin"], "end": end, "last": last,
                 "growMs": 1e3 * (grown - start), "readMs": 1e3 * (time.perf_counter() - grown)}})
        elif child.poll() is None:
            child.stdin.write(line)
            child.stdin.flush()
    if child.poll() is None:
        child.stdin.close()
    return child.wait()


if __name__ == "__main__":
    sys.exit(main())
