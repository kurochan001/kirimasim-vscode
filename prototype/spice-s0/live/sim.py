#!/usr/bin/env python3
# Copyright (c) 2026 The kirimasim Authors
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

"""Stands in for `kirimaspice --control=stdio` (K2 and K3) in the prototype S0.

    sim.py <libkirimaspice_c> <netlist> <raw file>

It drives the C interface of kirimaspice one step at a time, appends every accepted point to a binary raw
file and takes commands from standard input, one JSON object a line. It starts paused at time 0. Only fixed
steps work, because the C interface refuses others.
"""

import ctypes
import json
import os
import queue
import sys
import threading
import time

COUNT = 12  # digits that the header reserves for the number of points
EVERY = 0.02  # seconds between two events of progress


class Point(ctypes.Structure):
    _fields_ = [("time", ctypes.c_double), ("volts", ctypes.POINTER(ctypes.c_double)), ("nodes", ctypes.c_size_t),
                ("amps", ctypes.POINTER(ctypes.c_double)), ("branches", ctypes.c_size_t)]


class Error(ctypes.Structure):
    _fields_ = [("message", ctypes.c_char * 256)]


class Session:
    def __init__(self, library: str, netlist: str) -> None:
        self.lib = ctypes.CDLL(library)
        for name in ("node_name", "branch_name"):
            getattr(self.lib, f"kirimaspice_transient_{name}").restype = ctypes.c_char_p
        self.handle, self.error, self.now = ctypes.c_void_p(), Error(), Point()
        self.check(self.lib.kirimaspice_transient_begin_file(netlist.encode(), ctypes.byref(self.handle), ctypes.byref(self.error)))
        stop = ctypes.c_double()
        self.lib.kirimaspice_transient_stop_time(self.handle, ctypes.byref(stop))
        self.stop = stop.value
        self.lib.kirimaspice_transient_point(self.handle, ctypes.byref(self.now))

    def check(self, status: int) -> None:
        if status:
            raise RuntimeError(self.error.message.decode(errors="replace") or f"status {status}")

    def names(self) -> list[str]:
        def every(kind: str, count: int) -> list[str]:
            read = getattr(self.lib, f"kirimaspice_transient_{kind}_name")
            return [read(self.handle, ctypes.c_size_t(i)).decode().lower() for i in range(count)]
        return [f"v({n})" for n in every("node", self.now.nodes)] + [f"i({n})" for n in every("branch", self.now.branches)]

    def values(self) -> bytes:
        p = self.now
        return bytes(ctypes.c_double(p.time)) + ctypes.string_at(p.volts, 8 * p.nodes) + ctypes.string_at(p.amps, 8 * p.branches)

    def step(self) -> None:
        # The limit is always the end. A limit at the time of a pause would add a point there.
        self.check(self.lib.kirimaspice_transient_advance(self.handle, ctypes.c_double(self.stop), ctypes.byref(self.error)))
        self.lib.kirimaspice_transient_commit(self.handle, None)
        self.lib.kirimaspice_transient_point(self.handle, ctypes.byref(self.now))


# The library writes its log to standard output. Send that to standard error, and keep the output for the events.
EVENTS = os.fdopen(os.dup(1), "w")


def say(**message: object) -> None:
    try:
        EVENTS.write(json.dumps(message, separators=(",", ":")) + "\n")
        EVENTS.flush()
    except BrokenPipeError:
        pass  # Nobody listens any more. The end of standard input then ends the run.


def main() -> int:
    library, netlist, raw = sys.argv[1:4]
    os.dup2(2, 1)
    commands: queue.SimpleQueue = queue.SimpleQueue()

    def listen() -> None:
        for line in sys.stdin:
            commands.put(json.loads(line))
        commands.put({"method": "finish"})  # The other side is gone.

    threading.Thread(target=listen, daemon=True).start()
    session = Session(library, netlist)
    names = ["time", *session.names()]
    head = (f"Title: {netlist.rsplit('/', 1)[-1]}\nPlotname: Transient Analysis\nFlags: real\nNo. Variables: {len(names)}\n"
            f"No. Points: ").encode()
    kinds = ["time"] + ["voltage" if n[0] == "v" else "current" for n in names[1:]]
    rest = "\nVariables:\n" + "".join(f"\t{i}\t{n}\t{k}\n" for i, (n, k) in enumerate(zip(names, kinds))) + "Binary:\n"
    out = open(raw, "wb", buffering=1 << 20)
    out.write(head + b" " * COUNT + rest.encode())
    points = 1
    out.write(session.values())

    def settle() -> None:
        """Bring the header up to date, so that the file is complete as it is."""
        out.seek(len(head))
        out.write(str(points).ljust(COUNT).encode())
        out.seek(0, 2)
        out.flush()

    settle()
    say(event="ready", names=names, stop=session.stop)
    say(event="paused", reason="start", time=session.now.time, points=points)
    running, until, left, pace, reason = False, None, None, None, "request"
    told = time.monotonic()
    started = (0.0, 0.0)
    while True:
        while not running or not commands.empty():
            command = commands.get()
            method, params = command["method"], command.get("params", {})
            if method == "run":
                running, until, left, pace = True, params.get("until"), params.get("points"), params.get("pace")
                started = (time.monotonic(), session.now.time)
            elif method == "pause":
                running, reason = False, "request"
                settle()
                say(event="paused", reason=reason, time=session.now.time, points=points, asked=params.get("asked"))
            elif method == "finish":
                settle()
                out.close()
                say(event="finished", reason="request", time=session.now.time, points=points)
                return 0
        if pace:
            ahead = (session.now.time - started[1]) / pace - (time.monotonic() - started[0])
            if ahead > 0:
                time.sleep(min(ahead, 0.01))
                if ahead > 0.01:
                    continue
        session.step()
        out.write(session.values())
        points += 1
        now = time.monotonic()
        ended = session.now.time >= session.stop
        if left is not None:
            left -= 1
        if ended or left == 0 or (until is not None and session.now.time >= until):
            settle()
            if ended:
                out.close()
                say(event="finished", reason="stop", time=session.now.time, points=points)
                return 0
            running = False
            say(event="paused", reason="until", time=session.now.time, points=points)
        elif now - told >= EVERY:
            out.flush()
            told = now
            say(event="progress", time=session.now.time, points=points, accepted=time.time())


if __name__ == "__main__":
    sys.exit(main())
