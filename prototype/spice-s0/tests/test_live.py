#!/usr/bin/env python3
# Copyright (c) 2026 The kirimasim Authors
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

"""Tests of the live part: test_live.py <kirimaspice> <libkirimaspice_c> <folder of the examples>"""

import array
import base64
import json
import os
import random
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "live"))
import service  # noqa: E402

PROGRAM, LIBRARY, EXAMPLES = "", "", ""


def plot(path: str) -> tuple[list[str], int, bytes]:
    with open(path, "rb") as file:
        data = file.read()
    at = data.index(b"Binary:\n") + 8
    lines = data[:at].decode().splitlines()
    number = {k: int(next(x for x in lines if x.startswith(k)).split()[-1]) for k in ("No. Variables:", "No. Points:")}
    first = lines.index("Variables:") + 1
    names = [x.split("\t")[2] for x in lines[first:first + number["No. Variables:"]]]
    return names, number["No. Points:"], data[at:]


class Run:
    def __init__(self, netlist: str, raw: str) -> None:
        self.process = subprocess.Popen([sys.executable, os.path.join(HERE, "..", "live", "sim.py"), LIBRARY, netlist, raw],
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, bufsize=1)
        self.wait("paused")

    def send(self, method: str, **params: object) -> None:
        self.process.stdin.write(json.dumps({"method": method, "params": params}) + "\n")

    def wait(self, *events: str) -> dict:
        while True:
            message = json.loads(self.process.stdout.readline())
            if message["event"] in events:
                return message

    def close(self) -> None:
        self.process.stdin.close()
        self.process.stdout.close()
        self.process.wait()


class LiveTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = folder.name

    def test_a_pause_changes_no_value(self) -> None:
        for name in ("rlc_step", "rc_step", "tline_reflection", "square_fourier"):
            netlist = os.path.join(EXAMPLES, name + ".sp")
            whole, paused = (os.path.join(self.folder, f"{name}-{x}.raw") for x in ("whole", "paused"))
            subprocess.run([PROGRAM, netlist, "--raw-binary-out", whole], check=True, capture_output=True, cwd=self.folder)
            names, points, values = plot(whole)
            run = Run(netlist, paused)
            for count in sorted(random.Random(7).sample(range(1, points - 2), 100)):
                here = plot(paused)[1]
                if count >= here:
                    run.send("run", points=count - here + 1)
                    self.assertEqual(run.wait("paused")["points"], count + 1)
                    self.assertEqual(plot(paused)[1:], (count + 1, values[:8 * len(names) * (count + 1)]))
            run.send("run")
            self.assertEqual(run.wait("finished")["points"], points)
            run.close()
            self.assertEqual(plot(paused), (names, points, values))

    def test_a_time_is_reached_without_a_new_point(self) -> None:
        raw = os.path.join(self.folder, "x.raw")
        run = Run(os.path.join(EXAMPLES, "rlc_step.sp"), raw)
        run.send("run", until=1.00025e-4)
        paused = run.wait("paused")
        self.assertAlmostEqual(paused["time"], 1.005e-4, delta=1e-12)  # the next point of the grid of 0.5 us
        run.send("finish")
        self.assertEqual(run.wait("finished")["points"], paused["points"])
        run.close()
        self.assertEqual(len(plot(raw)[2]), 8 * 5 * paused["points"])

    def test_the_program_ends_with_its_host(self) -> None:
        raw = os.path.join(self.folder, "x.raw")
        run = Run(os.path.join(EXAMPLES, "rlc_step.sp"), raw)
        run.send("run", pace=1e-4)
        run.wait("progress")
        run.process.stdin.close()
        self.assertEqual(run.process.wait(10), 0)
        run.process.stdout.close()
        names, points, values = plot(raw)
        self.assertEqual(len(values), 8 * len(names) * points)

    def test_a_spike_stays_visible(self) -> None:
        raw = os.path.join(self.folder, "x.raw")
        count, spike = 300_000, 123_457
        rows = array.array("d")
        for i in range(count):
            rows.extend((i * 1e-9, 5.0 if i == spike else 0.0))
        with open(raw, "wb") as out:
            out.write(f"No. Variables: 2\nNo. Points: {count}\nVariables:\n\t0\ttime\ttime\n\t1\tv(a)\tvoltage\nBinary:\n".encode())
            out.write(rows.tobytes())
        waves = service.Waves(raw)
        self.addCleanup(waves.file.close)
        for points in (1000, 200_000, count):
            waves.grow(points)
        for begin, end in ((0, count), (100_000, 200_000), (123_000, 124_000), (123_457, 123_458)):
            for columns in (100, 1999):
                answer = waves.read(["v(a)"], begin * 1e-9, end * 1e-9, columns)
                values = array.array("d", base64.b64decode(answer["values"][0]))
                self.assertEqual(max(values), 5.0, (begin, end, columns))
                self.assertLessEqual(len(values), 4 * columns + 4)
                times = array.array("d", base64.b64decode(answer["time"]))
                at = values.index(5.0)
                near = times[at] if answer["exact"] else times[at // 4 * 2]
                self.assertLess(abs(near - spike * 1e-9), 2 * (end - begin) * 1e-9 / columns + 2e-9)


if __name__ == "__main__":
    PROGRAM, LIBRARY, EXAMPLES = map(os.path.abspath, sys.argv[1:4])
    unittest.main(argv=sys.argv[:1])
