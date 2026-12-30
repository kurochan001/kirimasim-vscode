"""Waveforms of SPICE results: raw files in text and binary, and the AC table of kirimaspice (T41, T42)."""

import array
import base64
import cmath
import hashlib
import json
import math
import os
import random
import sys
import time
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from support import run_service
from kirimasim_reader import waves
from kirimasim_reader.errors import ReaderError
from kirimasim_reader.paths import Root


def pack(*values):
    return base64.b64encode(array.array("d", values).tobytes()).decode()


def unpack(text):
    return list(array.array("d", base64.b64decode(text)))


def header(names, points, *, flags="real", plotname="Transient Analysis", title="t", variables="Variables:\n"):
    kind = {"t": "time", "f": "frequency", "i": "current"}
    lines = "".join(f"\t{i}\t{name}\t{kind.get(name[0], 'voltage')}\n" for i, name in enumerate(names))
    return (f"Title: {title}\nDate: Mon Dec 28 08:00:00 2026\nPlotname: {plotname}\nFlags: {flags}\n"
            f"No. Variables: {len(names)}\nNo. Points: {points}\n{variables}{lines}").encode()


def binary(names, columns, *, points=None, **options):
    rows = array.array("d", [value for row in zip(*columns) for value in row])
    return header(names, len(columns[0]) if points is None else points, **options) + b"Binary:\n" + rows.tobytes()


def ascii_(names, columns, *, points=None, **options):
    body = "".join(f"{i}" + "".join(f"\t{value if isinstance(value, str) else repr(value)}\n" for value in row) + "\n"
                   for i, row in enumerate(zip(*columns)))
    return header(names, len(columns[0]) if points is None else points, **options) + b"Values:\n" + body.encode()


class WavesCase(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory(prefix="kirimasim-vscode-")
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.waves = waves.Waves(Root(str(self.root), max_file_bytes=1 << 20))
        self.addCleanup(self.waves.close)

    def open(self, data, name="waves.raw"):
        (self.root / name).write_bytes(data)
        answer = self.waves.open({"paths": [name]})
        for part in (*answer["plots"], *answer["notes"]):
            self.assertIn(part.pop("file", 0), (0,))
            self.assertIn(part.pop("path", name), (name,))
        return answer

    def read(self, signal=0, begin=0.0, end=1.0, columns=100, plot=0, part="value", log=False):
        answer = self.waves.read({"plot": plot, "signal": signal, "part": part, "begin": pack(begin), "end": pack(end),
                                  "columns": columns, "log": log})
        return [{**b, "x": unpack(b["x"]), "values": unpack(b["values"])} for b in answer["branches"]]

    def at(self, x, signals=(0,), plot=0, part="value", branch=0, **more):
        answer = self.waves.at({"plot": plot, "signals": list(signals), "part": part, "x": pack(x), "branch": branch, **more})
        return {**answer, "x": unpack(answer["x"])[0], "values": unpack(answer["values"])}

    def fails(self, code, call, text=""):
        with self.assertRaises(ReaderError) as caught:
            call()
        self.assertEqual(caught.exception.code, code, caught.exception.message)
        self.assertIn(text, caught.exception.message)
        return caught.exception


class RawTests(WavesCase):
    T = [0.0, 0.1, 0.30000000000000004, 1.0]
    V = [1e-300, -2.5, 1 / 3, 5e-324]
    I = [-1e-9, 0.0, -0.0, 1e300]

    def test_both_forms_give_the_values_of_the_file_bit_for_bit(self):
        for write in (binary, ascii_):
            with self.subTest(write.__name__):
                data = write(["time", "v(out)", "i(v1)"], [self.T, self.V, self.I])
                answer = self.open(data)
                self.assertEqual(answer, {"files": [{"path": "waves.raw", "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}], "notes": [],
                    "plots": [{"name": "Transient Analysis", "title": "t", "points": 4, "signals": 2,
                               "axis": {"name": "time", "kind": "time"}, "complex": False}]})
                plot = self.waves.plot({"plot": 0})
                self.assertEqual(plot["signals"], [{"name": "v(out)", "kind": "voltage"}, {"name": "i(v1)", "kind": "current"}])
                self.assertEqual((unpack(plot["low"]), unpack(plot["high"]), plot["branches"], plot["log"], plot["total"]), ([0.0], [1.0], 1, False, 2))
                self.assertEqual(unpack(plot["positive"]), [0.1])
                for signal, values in enumerate((self.V, self.I)):
                    shown, = self.read(signal)
                    self.assertTrue(shown["exact"])
                    self.assertEqual(shown["x"], self.T)
                    self.assertEqual([v.hex() for v in shown["values"]], [v.hex() for v in values])
                    self.assertEqual([self.at(x, (signal,))["values"][0].hex() for x in self.T], [v.hex() for v in values])

    def test_several_plots_follow_each_other(self):
        for write in (binary, ascii_):
            data = b"".join(write(["time", f"v({k})"], [self.T[:k], self.V[:k]], plotname=f"plot {k}") for k in (4, 1, 3))
            answer = self.open(data)
            self.assertEqual([(p["name"], p["points"]) for p in answer["plots"]], [("plot 4", 4), ("plot 1", 1), ("plot 3", 3)])
            self.assertEqual(answer["notes"], [])
            self.assertEqual(self.read(plot=2)[0]["values"], self.V[:3])
        both = self.open(binary(["time", "v(a)"], [self.T, self.V]) + ascii_(["time", "v(a)"], [self.T, self.I]))
        self.assertEqual([p["points"] for p in both["plots"]], [4, 4])
        self.assertEqual(self.read(plot=1)[0]["values"], self.I)

    def test_a_cut_file_keeps_its_complete_points(self):
        names, columns = ["time", "v(out)", "i(v1)"], [self.T, self.V, self.I]
        for write in (binary, ascii_):
            whole = write(names, columns)
            start = len(whole) - (96 if write is binary else len(whole.split(b"Values:\n")[1]))
            seen = set()
            for cut in range(start, len(whole) + 1):
                plot, = self.open(whole[:cut])["plots"]
                seen.add(plot["points"])
                self.assertEqual(plot.get("promised"), None if plot["points"] == 4 else 4)
                if plot["points"]:
                    self.assertEqual(self.read(0)[0]["values"], self.V[:plot["points"]])
                if write is binary:
                    self.assertEqual(plot["points"], (cut - start) // 24)
            self.assertEqual(seen, {0, 1, 2, 3, 4})
            for cut in range(1, start - 1):
                self.fails("INVALID_INPUT", lambda: self.open(whole[:cut]))

    def test_a_header_that_promises_more_points(self):
        for write in (binary, ascii_):
            plot, = self.open(write(["time", "v(a)"], [self.T, self.V], points=10**9))["plots"]
            self.assertEqual((plot["points"], plot["promised"]), (4, 10**9))
            # The next plot starts where it stands, and its header is not taken for values.
            answer = self.open(write(["time", "v(a)"], [self.T, self.V], points=50) + write(["time", "v(b)"], [self.T, self.I]))
            self.assertEqual([(p["points"], p.get("promised")) for p in answer["plots"]], [(4, 50), (4, None)])
            self.assertEqual(self.read(plot=1)[0]["values"], self.I)

    def test_an_unfinished_file_has_no_number_of_points_yet(self):
        plot, = self.open(binary(["time", "v(a)"], [self.T, self.V], points=0))["plots"]
        self.assertEqual((plot["points"], plot["promised"]), (4, 0))
        empty, = self.open(binary(["time", "v(a)"], [[], []]))["plots"]
        self.assertEqual((empty["points"], "promised" in empty), (0, False))
        self.assertNotIn("low", self.waves.plot({"plot": 0}))
        self.fails("INVALID_INPUT", lambda: self.at(0.0))

    def test_an_operating_point_has_no_axis(self):
        for write in (binary, ascii_):
            data = write(["v(a)", "i(v1)"], [[1.5], [-2e-3]], plotname="DC Operating Point") + binary(["v-sweep", "v(a)"], [[3.0], [4.0]])
            first, second = self.open(data)["plots"]
            self.assertEqual((first["signals"], "axis" in first, second["signals"], second["axis"]["name"]), (2, False, 1, "v-sweep"))
            plot = self.waves.plot({"plot": 0})
            self.assertEqual(([s["name"] for s in plot["signals"]], plot["total"], "low" in plot), (["v(a)", "i(v1)"], 2, False))
            self.assertEqual(self.at(0.0, (0, 1))["values"], [1.5, -2e-3])
            self.assertEqual(self.at(0.0, plot=1)["values"], [4.0])

    def test_the_files_of_one_result(self):
        for name, value in (("a.raw", 1.0), ("b.raw", 2.0)):
            (self.root / name).write_bytes(binary(["time", "v(a)"], [[0.0, 1.0], [value, value]]))
        (self.root / "c.raw").write_text("nothing")
        answer = self.waves.open({"paths": ["a.raw", "c.raw", "b.raw", "d.raw"]})
        self.assertEqual(([f["path"] for f in answer["files"]], [p["file"] for p in answer["plots"]]), (["a.raw", "b.raw"], [0, 1]))
        self.assertEqual([(n["kind"], n["path"], n["code"]) for n in answer["notes"]],
                         [("failed", "c.raw", "INVALID_INPUT"), ("failed", "d.raw", "INVALID_INPUT")])
        self.assertEqual([self.at(0.0, plot=k)["values"] for k in (0, 1)], [[1.0], [2.0]])
        self.assertEqual(self.fails("INVALID_INPUT", lambda: self.waves.open({"paths": ["c.raw", "d.raw"]})).path, "c.raw")
        for paths in ([], ["a.raw", "a.raw"], [f"{k}.raw" for k in range(101)], "a.raw", [1]):
            self.fails("INVALID_INPUT", lambda: self.waves.open({"paths": paths}))

    def test_bytes_behind_the_last_plot_are_named(self):
        data = binary(["time", "v(a)"], [self.T, self.V])
        self.assertEqual(self.open(data + b"\n")["notes"], [])
        self.assertEqual(self.open(data + b"garbage behind it")["notes"], [{"kind": "unread", "plot": 0, "bytes": 17}])

    def test_headers_of_other_programs(self):
        # The first variable on the line of the word, further words behind the kind, and lines that are not known
        head = (b"Title: * x\r\nDate: now\r\nCommand: version 45\r\nPlotname: AC Analysis\r\nFlags: complex padded\r\n"
                b"No. Variables: 2\r\nNo. Points: 2       \r\nVariables: 0 frequency frequency grid=3\r\n\t1\tv(a)\tvoltage dims=2\r\n")
        plot, = self.open(head + b"Values:\r\n 0\t1.0e+00,0.0\r\n\t3.0,4.0\r\n\r\n 1\t2.0,0.0\r\n\t-1.0,0.0\r\n\r\n")["plots"]
        self.assertEqual((plot["points"], plot["complex"], plot["axis"]["name"]), (2, True, "frequency"))
        self.assertEqual(self.read(begin=1.0, end=2.0, part="mag")[0]["values"], [5.0, 1.0])
        spaced = self.open(binary(["time", "v(Größe)"], [[0.0], [1.0]]))
        self.assertEqual(spaced["plots"][0]["signals"], 1)
        self.assertEqual(self.waves.plot({"plot": 0})["signals"][0]["name"], "v(Größe)")

    def test_what_is_no_raw_file(self):
        good = ascii_(["time", "v(a)"], [self.T, self.V])
        for data, text in ((b"", "neither"), (b"hello\n", "neither"), ("Title: * x\n".encode("utf-16-le"), "LTspice"),
                           (good.replace(b"No. Points: 4", b"No. Points: -4"), "no. points"),
                           (good.replace(b"No. Points: 4", "No. Points: ４".encode()), "no. points"),
                           (good.replace(b"No. Variables: 2", b"No. Variables: 3"), "names 2 of 3"),
                           (good.replace(b"No. Variables: 2", b"No. Variables: 0"), "variables"),
                           (good.replace(b"-2.5", b"minus"), "no number"), (good.replace(b"\n2\t", b"\n3\t"), "numbered"),
                           (binary(["time", "v(a)"], [[0.0, math.nan], [1.0, 2.0]]), "")):
            with self.subTest(text or "axis"):
                if text:
                    self.fails("INVALID_INPUT", lambda: self.open(data), text)
                else:
                    self.open(data)
                    self.fails("INVALID_INPUT", lambda: self.waves.plot({"plot": 0}), "finite")

    def test_only_regular_files_of_the_folder(self):
        good = binary(["time", "v(a)"], [self.T, self.V])
        with TemporaryDirectory() as outside:
            (Path(outside) / "x.raw").write_bytes(good)
            (self.root / "link.raw").symlink_to(Path(outside) / "x.raw")
            self.fails("REFUSED", lambda: self.waves.open({"paths": ["link.raw"]}))
            self.fails("REFUSED", lambda: self.waves.open({"paths": [str(Path(outside) / "x.raw")]}))
        os.mkfifo(self.root / "pipe.raw")
        self.fails("REFUSED", lambda: self.waves.open({"paths": ["pipe.raw"]}))
        self.fails("REFUSED", lambda: self.waves.open({"paths": ["../x.raw"]}))
        self.fails("INVALID_INPUT", lambda: self.waves.open({"paths": ["none.raw"]}))
        (self.root / "folder").mkdir()
        self.fails("REFUSED", lambda: self.waves.open({"paths": ["folder"]}))

    def test_a_file_that_changes_is_not_mixed_with_what_was_read(self):
        self.open(binary(["time", "v(a)", "v(b)"], [self.T, self.V, self.I]))
        self.read(0)
        with open(self.root / "waves.raw", "r+b") as file:
            file.seek(-8, 2)
            file.write(b"\0" * 8)
        self.fails("STALE_REFERENCE", lambda: self.read(1))
        self.waves.close()
        self.fails("STALE_REFERENCE", lambda: self.read(0))

    def test_overwrite_inside_one_filesystem_timestamp_is_not_mixed_into_a_new_column(self):
        self.open(binary(["time", "v(a)", "v(b)"], [self.T, self.V, self.I]))
        self.read(0)
        with (self.root / "waves.raw").open("r+b") as stream:
            stream.seek(-8, 2)
            stream.write(b"\0" * 8)
        with patch.object(waves, "same_version", return_value=True):
            self.fails("STALE_REFERENCE", lambda: self.read(1))

    def test_reread_authenticates_only_the_blocks_covering_the_requested_bytes(self):
        with patch.object(waves, "VERIFY_BYTES", 64), patch.object(waves, "CHUNK", 128):
            raw = binary(["time", "v(a)", "v(b)"], [self.T, self.V, self.I])
            self.open(raw)
            source = self.waves.sources[0]
            for offset, length in ((0, 64), (61, 80), (127, 3), (128, 64), (len(raw) - 3, 100), (len(raw), 2)):
                self.assertEqual(source.bytes(offset, length), raw[offset:offset + length])
            with (self.root / "waves.raw").open("r+b") as stream:
                stream.seek(128)
                stream.write(bytes([raw[128] ^ 1]))
            with patch.object(waves, "same_version", return_value=True):
                self.assertEqual(source.bytes(0, 128), raw[:128])
                self.fails("STALE_REFERENCE", lambda: source.bytes(127, 2))
                self.fails("STALE_REFERENCE", lambda: source.bytes(128, 1))

    def test_limits(self):
        self.addCleanup(setattr, waves, "MAX_PLOTS", waves.MAX_PLOTS)
        waves.MAX_PLOTS = 3
        one = binary(["time", "v(a)"], [self.T, self.V])
        self.assertEqual(self.open(one * 3)["notes"], [])
        answer = self.open(one * 5)
        self.assertEqual((len(answer["plots"]), answer["notes"]), (3, [{"kind": "plots", "limit": 3}]))
        self.addCleanup(setattr, waves, "MAX_POINTS", waves.MAX_POINTS)
        waves.MAX_POINTS = 3
        self.fails("LIMIT_EXCEEDED", lambda: self.open(one))

    def test_many_signals_come_in_pages(self):
        names = ["time", *(f"v(n{i})" for i in range(4500))]
        self.open(binary(names, [[0.0]] * len(names)))
        found = []
        while len(found) < 4500:
            page = self.waves.plot({"plot": 0, "offset": len(found)})
            self.assertEqual(page["total"], 4500)
            found += [s["name"] for s in page["signals"]]
        self.assertEqual(found, names[1:])
        for offset in (-1, 4502):
            self.fails("INVALID_INPUT", lambda: self.waves.plot({"plot": 0, "offset": offset}))


class ColumnTests(WavesCase):
    def naive(self, x, y, begin, end):
        return [(a, b) for a, b in zip(x, y) if begin <= a <= end]

    def check(self, x, y, begin, end, columns, *, log=False, signal=0):
        """The columns cover every point of the range once, in order, with its extremes."""
        shown = self.read(signal, begin, end, columns, log=log)
        for branch in shown:
            if branch["exact"]:
                continue
            at = 0
            cells = list(zip(branch["x"][::2], branch["x"][1::2], *(branch["values"][i::4] for i in range(4))))
            self.assertLessEqual(len(cells), columns)
            first = x.index(cells[0][0])
            at = first
            for left, right, start, low, high, last in cells:
                stop = at
                while stop < len(x) and x[stop] <= right:
                    stop += 1
                part = y[at:stop]
                self.assertEqual((x[at], part[0], min(part), max(part), part[-1]), (left, start, low, high, last))
                at = stop
            inside = self.naive(x, y, begin, end)
            self.assertLessEqual(cells[0][0], inside[0][0])
            self.assertGreaterEqual(cells[-1][1], inside[-1][0])
        return shown

    def test_columns_equal_a_search_through_all_points(self):
        random.seed(5)
        for count in (50, 1000, 40_000):
            x = sorted({random.random() for _ in range(count)})
            y = [random.gauss(0, 1) for _ in x]
            self.open(binary(["time", "v(a)"], [x, y]))
            for _ in range(12):
                begin, end = sorted((random.random(), random.random()))
                if len(self.naive(x, y, begin, end)) > 2:
                    self.check(x, y, begin, end, random.choice((3, 40, 700)))
            self.check(x, y, 0.0, 1.0, 100)
            self.check(x, y, 1e-3, 1.0, 100, log=True)

    def test_a_logarithmic_axis_has_columns_of_equal_ratio(self):
        x = [10 ** (k / 1000) for k in range(5001)]
        self.open(binary(["frequency", "v(a)"], [x, x]))
        self.assertTrue(self.waves.plot({"plot": 0})["log"])
        shown, = self.read(begin=1.0, end=1e5, columns=50, log=True)
        ratios = [b / a for a, b in zip(shown["x"][::2], shown["x"][1::2])]
        self.assertLess(max(ratios) / min(ratios), 1.02)
        self.fails("INVALID_INPUT", lambda: self.read(begin=0.0, end=1.0, log=True))
        self.open(binary(["frequency", "v(a)"], [[float(k) for k in range(1, 200)]] * 2))
        self.assertFalse(self.waves.plot({"plot": 0})["log"])

    def test_a_spike_of_one_point_among_four_million(self):
        count = 4_000_000
        rows = array.array("d", bytes(16 * count))
        rows[0::2] = array.array("d", [k * 1e-9 for k in range(count)])
        spike = 2_718_281
        rows[2 * spike + 1] = 5.0
        start = time.perf_counter()
        self.open(header(["time", "v(a)"], count) + b"Binary:\n" + rows.tobytes())
        opened = time.perf_counter() - start
        middle = spike * 1e-9
        worst = 0.0
        width = 4e-3
        while width > 3e-9:
            begin, end = max(0.0, middle - width / 3), middle + width * 2 / 3
            start = time.perf_counter()
            shown, = self.read(begin=begin, end=end, columns=1500)
            worst = max(worst, time.perf_counter() - start)
            values = shown["values"] if shown["exact"] else shown["values"][2::4]
            self.assertEqual(values.count(5.0), 1, width)
            width /= 3
        if os.environ.get("KIRIMASIM_TIMES"):
            print(f"open {opened:.2f} s, slowest read {worst * 1e3:.0f} ms", file=sys.stderr)
        self.assertEqual(self.at(middle, (0,))["values"], [5.0])

    def test_values_that_are_no_numbers_leave_a_gap(self):
        x = [float(k) for k in range(3000)]
        y = [float(k % 7) for k in range(3000)]
        for k in (5, *range(600, 1400), 2999):
            y[k] = (math.nan, math.inf, -math.inf)[k % 3]
        self.open(binary(["time", "v(a)"], [x, y]))
        shown, = self.read(begin=0.0, end=2999.0, columns=30)
        lows, highs = shown["values"][1::4], shown["values"][2::4]
        for left, right, low, high in zip(shown["x"][::2], shown["x"][1::2], lows, highs):
            part = [v for v in y[int(left):int(right) + 1] if math.isfinite(v)]
            if part:
                self.assertEqual((low, high), (min(part), max(part)))
            else:
                self.assertTrue(math.isnan(low) and math.isnan(high))
        self.assertTrue(math.isnan(self.at(600.0)["values"][0]))
        exact, = self.read(begin=0.0, end=20.0)
        self.assertEqual(exact["values"][5].hex(), y[5].hex())

    def test_the_range_reaches_one_point_further_on_each_side(self):
        x = [0.0, 1.0, 2.0, 3.0, 4.0]
        self.open(binary(["time", "v(a)"], [x, x]))
        self.assertEqual(self.read(begin=1.5, end=2.5)[0]["x"], [1.0, 2.0, 3.0])
        self.assertEqual(self.read(begin=1.2, end=1.4)[0]["x"], [1.0, 2.0])
        self.assertEqual(self.read(begin=1.0, end=2.0)[0]["x"], [1.0, 2.0])
        self.assertEqual(self.read(begin=5.0, end=6.0), [])
        self.assertEqual(self.read(begin=-2.0, end=-1.0), [])

    def test_sweeps(self):
        up = [0.0, 1.0, 2.0, 3.0]
        cases = {"again and again": (up * 3, [(0, 4), (4, 8), (8, 12)]), "falling": (up[::-1] * 2, [(0, 4), (4, 8)]),
                 "there and back": (up + up[-2::-1], [(0, 4), (3, 7)]), "two points": ([0.0, 1.0] * 3, [(0, 2), (2, 4), (4, 6)]),
                 "one point": ([2.0] * 3, [(0, 3)])}
        for name, (x, spans) in cases.items():
            with self.subTest(name):
                y = [float(k) for k in range(len(x))]
                self.open(binary(["sweep", "v(a)"], [x, y]))
                self.assertEqual(self.waves.plot({"plot": 0})["branches"], len(spans))
                shown = self.read(begin=0.0, end=3.0)
                self.assertEqual([b["values"] for b in shown], [y[a:b] for a, b in spans])
                if name == "again and again":
                    self.assertEqual([self.at(1.2, branch=k)["values"] for k in range(3)], [[1.0], [5.0], [9.0]])
                    self.assertEqual([b["values"] for b in self.read(begin=1.0, end=1.5)], [[1.0, 2.0], [5.0, 6.0], [9.0, 10.0]])
                if name == "falling":
                    self.assertEqual([self.at(1.2, branch=k)["values"] for k in range(3)], [[2.0], [6.0], [6.0]])
                    self.assertEqual([b["values"] for b in self.read(begin=0.5, end=1.5)], [[1.0, 2.0, 3.0], [5.0, 6.0, 7.0]])
        x = [k / 1000 for k in range(1000, -1, -1)]
        y = [math.sin(v * 50) for v in x]
        self.open(binary(["sweep", "v(a)"], [x, y]))
        shown, = self.read(begin=0.0, end=1.0, columns=20)
        self.assertEqual(len(shown["x"]), 40)
        for left, right, first, low, high, last in zip(shown["x"][::2], shown["x"][1::2], *(shown["values"][i::4] for i in range(4))):
            part = [v for a, v in zip(x, y) if right <= a <= left]
            self.assertEqual((first, low, high, last), (part[0], min(part), max(part), part[-1]))

    def test_many_curves_fit_in_one_answer(self):
        x = [k / 500 for k in range(500)] * 250
        self.open(binary(["sweep", "v(a)"], [x, [math.sin(k) for k in range(len(x))]]))
        answer = self.waves.read({"plot": 0, "signal": 0, "part": "value", "begin": pack(0.0), "end": pack(1.0), "columns": 2000, "log": False})
        self.assertEqual((len(answer["branches"]), answer["more"]), (200, 50))
        self.assertLess(len(json.dumps(answer)), 1 << 20)

    def test_a_step_at_the_edge_of_the_range_is_whole(self):
        x, y = [0.0, 0.0, 1.0, 2.0, 2.0, 2.0], [5.0, 0.0, 3.0, 0.0, 7.0, 1.0]
        for axis, begin, end, first, last in ((x, 0.0, 2.0, 0, 6), (x[::-1], 0.0, 2.0, 0, 6), (x, 0.0, 1.0, 0, 3), (x, 2.0, 3.0, 3, 6),
                                              (x[::-1], 2.0, 3.0, 0, 3), (x[::-1], 0.0, 1.0, 3, 6), (x, 0.5, 1.5, 1, 4)):
            self.open(binary(["time", "v(a)"], [axis, y]))
            branch, = self.read(begin=begin, end=end)
            self.assertEqual((branch["exact"], branch["x"], branch["values"]), (True, axis[first:last], y[first:last]), (axis, begin, end))
        # Thinned, the spike at each edge is still seen.
        x = [0.0] * 3 + [float(k) for k in range(5000)] + [4999.0] * 3
        self.open(binary(["time", "v(a)"], [x, [0.0, 9.0, 0.0] + [1.0] * 5000 + [0.0, -9.0, 0.0]]))
        branch, = self.read(begin=0.0, end=4999.0)
        self.assertEqual((branch["exact"], min(branch["values"][-4:]), max(branch["values"][:4])), (False, -9.0, 9.0))

    def test_the_cursor_moves_from_point_to_point(self):
        x = [0.0, 1.0, 1.0, 5.0]
        self.open(binary(["time", "v(a)", "v(b)"], [x, [1.0, 2.0, 3.0, 4.0], [5.0, 6.0, 7.0, 8.0]]))
        self.assertEqual(self.at(2.9, (0, 1)), {"index": 2, "branch": 0, "x": 1.0, "values": [3.0, 7.0]})
        self.assertEqual([self.at(v)["index"] for v in (-math.inf, 0.4, 3.1, math.inf)], [0, 0, 3, 3])
        self.assertEqual(self.at(1.1, past=2)["index"], 3)
        self.assertEqual(self.at(0.9, past=1)["index"], 0)
        self.assertEqual(self.at(9.0, past=3)["index"], 3)
        self.assertEqual(self.at(-9.0, past=0)["index"], 0)
        self.fails("INVALID_INPUT", lambda: self.at(math.nan))
        self.fails("INVALID_INPUT", lambda: self.at(0.0, (2,)))
        self.fails("LIMIT_EXCEEDED", lambda: self.at(0.0, [0] * 65))

    def test_one_point_by_the_names_of_the_signals(self):
        names = ["time", "v(a)", "i(M1:d)", "v(b)", "V(A)"]
        columns = [[0.0, 1.0, 2.5], [1.0, -0.0, 3.0], [1e-9, math.nan, 2e-9], [5.0, 6.0, math.inf], [7.0, 8.0, 9.0]]
        for data in (binary(names, columns), ascii_(names, columns)):
            self.open(data)
            for index in range(3):
                answer = self.waves.point({"plot": 0, "index": index, "names": ["i(m1:D)", "v(none)", "V(a)", "v(b)", "time"]})
                self.assertEqual((unpack(answer["x"]), answer["found"]), ([columns[0][index]], [0, 2, 3, 4]))
                self.assertEqual(answer["values"], pack(*(columns[c][index] for c in (2, 1, 3, 0))), "every bit is that of the file")
            self.assertEqual(self.waves.traces, {}, "no signal is read as a whole")
        ask = {"plot": 0, "index": 0, "names": ["v(a)"]}
        self.fails("INVALID_INPUT", lambda: self.waves.point({**ask, "index": 3}))
        self.fails("INVALID_INPUT", lambda: self.waves.point({**ask, "index": -1}))
        self.fails("INVALID_INPUT", lambda: self.waves.point({**ask, "names": [1]}))
        self.fails("INVALID_INPUT", lambda: self.waves.point({**ask, "part": "value"}))
        self.fails("STALE_REFERENCE", lambda: self.waves.point({**ask, "plot": 1}))
        self.fails("LIMIT_EXCEEDED", lambda: self.waves.point({**ask, "names": ["v(a)"] * 2001}))

    def test_one_point_of_complex_values_and_of_an_operating_point(self):
        rows = array.array("d", (1.0, 0.0, 3.0, 4.0, 2.0, 0.0, 5.0, -6.0))
        single = binary(["v(a)", "i(v1)"], [[1.5], [-2e-3]], plotname="Operating Point")
        self.open(header(["frequency", "v(a)"], 2, flags="complex") + b"Binary:\n" + rows.tobytes() + single)
        answer = self.waves.point({"plot": 0, "index": 1, "names": ["v(b)", "v(a)"]})
        self.assertEqual((unpack(answer["x"]), answer["found"], unpack(answer["values"])), ([2.0], [1], [5.0, -6.0]))
        answer = self.waves.point({"plot": 1, "index": 0, "names": ["i(v1)", "v(a)"]})
        self.assertEqual((answer["found"], unpack(answer["values"])), ([0, 1], [-2e-3, 1.5]), "its first variable is a signal like the others")

    # A file that a run is still writing (SPICE-06)

    def write(self, data, name="waves.raw"):
        with open(self.root / name, "ab") as file:
            file.write(data)

    def count(self, at, points):
        with open(self.root / "waves.raw", "r+b") as file:
            file.seek(file.read().index(b"No. Points: ", at) + 12)
            file.write(b"%d" % points)

    def test_a_growing_file_gives_the_same_answers_as_the_whole_one(self):
        chance = random.Random(7)
        names = ["time", "v(a)", "v(b)", "i(v1)"]
        runs = []
        for points in (1, 2999, 700):
            axis = sorted(chance.random() for _ in range(points))
            runs.append([axis, *([chance.gauss(0, 1) for _ in range(points)] for _ in names[1:])])
        head = [binary(names, columns, points=f"{0:<20}", plotname=f"plot {i}")[:-32 * len(columns[0])] for i, columns in enumerate(runs)]
        whole = waves.Waves(Root(str(self.root), max_file_bytes=1 << 20))
        self.addCleanup(whole.close)
        ask = {"part": "value", "begin": pack(0.0), "end": pack(1.0), "log": False}
        reads = 0
        original = waves.Source.bytes
        def counted(source, offset, length):
            nonlocal reads
            reads += length if source.growing else 0
            return original(source, offset, length)
        self.addCleanup(setattr, waves.Source, "bytes", original)
        waves.Source.bytes = counted
        at = shown = 0
        for number, columns in enumerate(runs):
            rows = array.array("d", [value for row in zip(*columns) for value in row]).tobytes()
            self.write(head[number][:50])
            if number:
                self.assertEqual(self.waves.grow({"plot": number, "points": 0}), {"plots": []}, "half a header")
            self.write(head[number][50:])
            done = 0
            while done < len(columns[0]):
                more = min(len(columns[0]) - done, chance.choice((1, 3, 255, 256, 600)))
                # Behind the points that are announced there is a part of the next ones.
                cut = min(len(rows), 32 * (done + more) + chance.randrange(0, 70))
                self.write(rows[(self.root / "waves.raw").stat().st_size - at - len(head[number]):cut])
                done += more
                place = {"plot": number, "points": done}
                if not shown:
                    answer = self.waves.open({"paths": ["waves.raw"], "growing": place})
                    self.assertEqual((answer["files"][0]["path"], "sha256" in answer["files"][0], len(answer["plots"])), ("waves.raw", False, 1))
                else:
                    before = reads
                    answer = self.waves.grow(place)
                    self.assertEqual([(p["plot"], p["points"]) for p in answer["plots"]], [(number, done)])
                    self.assertLess(reads - before, 32 * more + (1 << 17), "only the new points and headers are read")
                shown += 1
                # A file with just these points
                (self.root / "now.raw").write_bytes(b"".join(
                    binary(names, [c[:done] if i == number else c for c in run], plotname=f"plot {i}") for i, run in enumerate(runs[:number + 1])))
                self.assertEqual([p["points"] for p in whole.open({"paths": ["now.raw"]})["plots"]], [len(run[0]) for run in runs[:number]] + [done])
                for plot in {0, number}:
                    self.assertEqual(self.waves.plot({"plot": plot}), whole.plot({"plot": plot}))
                    for signal in (0, 2):
                        for columns_ in (1, 40, 8192):
                            wanted = {**ask, "plot": plot, "signal": signal, "columns": columns_}
                            self.assertEqual(self.waves.read(wanted), whole.read(wanted))
                    x = {"plot": plot, "signals": [0, 1, 2], "part": "value", "x": pack(chance.random()), "branch": 0}
                    self.assertEqual(self.waves.at(x), whole.at(x))
            self.write(rows[(self.root / "waves.raw").stat().st_size - at - len(head[number]):])
            self.count(at, done)
            at += len(head[number]) + len(rows)
        self.assertGreater(shown, 10)
        self.assertEqual(self.waves.grow({"plot": 2, "points": 700}), {"plots": []})
        self.assertEqual([p["points"] for p in self.open((self.root / "waves.raw").read_bytes())["plots"]], [1, 2999, 700])

    def test_several_plots_can_come_at_once(self):
        first = binary(["time", "v(a)"], [[0.0, 1.0], [1.0, 2.0]], points=f"{1:<20}")
        (self.root / "waves.raw").write_bytes(first)
        self.waves.open({"paths": ["waves.raw"], "growing": {"plot": 0, "points": 1}})
        self.count(0, 2)
        self.write(first.replace(b"Points: 1", b"Points: 2") + first)
        self.assertEqual([(p["plot"], p["points"]) for p in self.waves.grow({"plot": 2, "points": 1})["plots"]], [(0, 2), (1, 2), (2, 1)])
        self.assertEqual(self.read(plot=0)[0]["values"], [1.0, 2.0])

    def test_a_growing_file_does_not_promise_what_it_does_not_hold(self):
        data = binary(["time", "v(a)"], [[0.0, 1.0], [1.0, 2.0]])
        (self.root / "waves.raw").write_bytes(data)
        self.assertEqual(self.waves.open({"paths": ["waves.raw"], "growing": {"plot": 0, "points": 9}})["plots"][0]["points"], 2)
        for wrong in ({}, {"plot": 0}, {"plot": -1, "points": 1}, {"plot": 0, "points": -1}, {"plot": 0, "points": 1.5}, {"plot": 0, "points": 1, "x": 1}):
            self.fails("INVALID_INPUT", lambda: self.waves.grow(wrong))
        self.assertEqual(self.waves.grow({"plot": 5, "points": 1}), {"plots": []})
        os.truncate(self.root / "waves.raw", len(data) - 8)
        self.fails("STALE_REFERENCE", lambda: self.waves.grow({"plot": 0, "points": 2}))
        self.fails("STALE_REFERENCE", lambda: self.read())
        (self.root / "waves.raw").write_bytes(ascii_(["time", "v(a)"], [[0.0], [1.0]]))
        self.fails("INVALID_INPUT", lambda: self.waves.open({"paths": ["waves.raw"], "growing": {"plot": 0, "points": 1}}), "text")
        (self.root / "waves.raw").write_bytes(data[:40])
        self.fails("INCOMPLETE", lambda: self.waves.open({"paths": ["waves.raw"], "growing": {"plot": 0, "points": 1}}))
        self.fails("INVALID_INPUT", lambda: self.waves.open({"paths": ["waves.raw", "b"], "growing": {"plot": 0, "points": 1}}))
        self.open(data)
        self.fails("STALE_REFERENCE", lambda: self.waves.grow({"plot": 0, "points": 2}), "of a run")

    def test_the_memory_of_signals_is_bounded(self):
        self.addCleanup(setattr, waves, "CACHE_BYTES", waves.CACHE_BYTES)
        waves.CACHE_BYTES = 3 * 8 * 1100
        columns = [[float(k * (c + 1)) for k in range(1000)] for c in range(6)]
        self.open(binary(["time", *(f"v({c})" for c in range(5))], columns))
        for signal in (0, 1, 2, 3, 4, 1, 0):
            self.assertEqual(self.read(signal, end=2000.0, columns=1000)[0]["values"], columns[signal + 1])
        self.assertEqual(sorted(k[1] for k in self.waves.traces), [0, 1, 2])


class TableTests(WavesCase):
    F = [10.0, 100.0, 1000.0, 1e4]

    def table(self, response, points=4):
        rows = "".join(f"{f!r},1.0,0.0,0.0,0.0,{h.real!r},{h.imag!r},0,0\n" for f, h in zip(self.F, response))
        return ("# AC Analysis Result\n# Title: * RC\n# Num Frequency Points: %d\n#\nfrequency,v(in)_real,v(in)_imag,v(in)_mag_dB,"
                "v(in)_phase_deg,i(v1)_real,i(v1)_imag,i(v1)_mag_dB,i(v1)_phase_deg\n%s" % (points, rows)).encode()

    def test_the_ac_table(self):
        response = [1 / (1 + 1j * f / 100) for f in self.F]
        answer = self.open(self.table(response), "x_ac.csv")
        self.assertEqual(answer["plots"], [{"name": "AC Analysis", "title": "* RC", "points": 4, "signals": 2,
                                            "axis": {"name": "frequency", "kind": "frequency"}, "complex": True}])
        plot = self.waves.plot({"plot": 0})
        self.assertEqual([(s["name"], s["kind"]) for s in plot["signals"]], [("v(in)", "voltage"), ("i(v1)", "current")])
        self.assertTrue(plot["log"])
        got = {part: self.read(1, 10.0, 1e4, part=part, log=True)[0]["values"] for part in ("real", "imag", "mag", "db", "phase")}
        self.assertEqual([complex(*z) for z in zip(got["real"], got["imag"])], response)
        for h, mag, db, phase in zip(response, got["mag"], got["db"], got["phase"]):
            self.assertAlmostEqual(mag, abs(h), delta=1e-15)
            self.assertAlmostEqual(db, 20 * math.log10(abs(h)), delta=1e-12)
            self.assertAlmostEqual(phase, math.degrees(cmath.phase(h)), delta=1e-12)
        self.fails("INVALID_INPUT", lambda: self.read(part="value"))

    def test_the_phase_goes_on_beyond_180_degrees(self):
        steps = [0, -100, -200, -300, -420, -500, -450]
        f = [float(k + 1) for k in range(len(steps))]
        z = [cmath.rect(2, math.radians(a)) for a in steps]
        rows = array.array("d", [v for a, b in zip(f, z) for v in (a, 0.0, b.real, b.imag)])
        self.open(header(["frequency", "v(a)"], len(f), flags="complex") + b"Binary:\n" + rows.tobytes())
        for got, want in zip(self.read(begin=1.0, end=7.0, part="phase")[0]["values"], steps):
            self.assertAlmostEqual(got, want, places=9)
        rows[2:4] = array.array("d", (0.0, 0.0))
        self.open(header(["frequency", "v(a)"], len(f), flags="complex") + b"Binary:\n" + rows.tobytes())
        self.assertTrue(math.isnan(self.at(1.0, part="phase")["values"][0]))
        self.assertEqual(self.at(1.0, part="db")["values"], [-math.inf])

    def test_a_table_that_was_cut(self):
        whole = self.table([1.0 + 0j] * 4)
        plot, = self.open(whole[:-5], "x_ac.csv")["plots"]
        self.assertEqual((plot["points"], plot["promised"]), (3, 4))
        self.fails("INVALID_INPUT", lambda: self.open(whole.replace(b"\n100.0,1.0,", b"\n100.0,"), "x_ac.csv"), "behind 1 points")
        self.fails("INVALID_INPUT", lambda: self.open(whole.replace(b"frequency,", b"f,"), "x_ac.csv"), "no table")
        self.fails("INVALID_INPUT", lambda: self.open(b"# AC Analysis Result\n", "x_ac.csv"), "no table")


class ServiceTests(WavesCase):
    def test_a_connection_for_waveforms(self):
        (self.root / "a.raw").write_bytes(binary(["time", "v(a)"], [[0.0, 1.0], [2.0, 3.0]]))
        ask = [("hello", {}), ("waves.open", {"paths": ["a.raw"]}), ("waves.plot", {"plot": 0}),
               ("waves.at", {"plot": 0, "signals": [0], "part": "value", "x": pack(1.0), "branch": 0}), ("results.open", {"path": "a.raw"})]
        lines = [json.dumps({"v": 1, "id": str(i), "method": m, "params": p}).encode() for i, (m, p) in enumerate(ask)]
        done = run_service(self.root, lines, "--waves")
        hello, opened, plot, at, refused = (json.loads(line) for line in done.stdout.splitlines())
        self.assertEqual(hello["result"]["capabilities"], ["waves.open", "waves.plot", "waves.read", "waves.at", "waves.point", "waves.grow"])
        self.assertEqual(opened["result"]["plots"][0]["points"], 2)
        self.assertEqual(plot["result"]["total"], 1)
        self.assertEqual(unpack(at["result"]["values"]), [3.0])
        self.assertEqual(refused["error"]["code"], "UNAVAILABLE")


if __name__ == "__main__":
    unittest.main()
