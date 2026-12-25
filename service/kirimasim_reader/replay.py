"""The replay records of ``kirimasim-unr analyze`` (MAP-03).

A formal sample has no time of its own. It gets one only from a record that replayed the
witness on the unchanged DUT. The checker's report, the record and the replay's waveform must
agree at every sample before a time is returned. Otherwise only the sample number remains.
"""

from __future__ import annotations

import os
import re
from typing import Any

from . import check, formal, strictjson
from .errors import REFUSED, ReaderError
from .model import Source
from .paths import FileBytes, Root
from .strictjson import is_int

ACCEPTED = {"verdict": "REACHABLE", "reason": "WITNESS_REPLAYED", "exit_code": 0}
UNITS = ("fs", "ps", "ns", "us", "ms", "s")
Scope = tuple[str, ...]


def _agree(ok: bool, field: str, message: str) -> None:
    if not ok:
        raise check.inconsistent(field, message)


def time_text(tick: int, timescale: str) -> str:
    """A tick of the waveform in the largest unit that keeps it an integer."""
    match = re.fullmatch("(1|10|100)(" + "|".join(UNITS) + ")", timescale)
    if match is None:
        raise check.inconsistent("$timescale", f"timescale {timescale!r} is not known")
    value, unit = tick * int(match[1]), UNITS.index(match[2])
    while value and value % 1000 == 0 and unit + 1 < len(UNITS):
        value, unit = value // 1000, unit + 1
    return f"{value} {UNITS[unit]}"


def vcd_header(data: bytes) -> tuple[str, dict[tuple[Scope, str], tuple[str, bytes]], bytes]:
    """The timescale, the variables by scope and name (width and code), and the value changes."""
    head, mark, body = data.partition(b"$enddefinitions")
    _agree(bool(mark), "$enddefinitions", "the replay's waveform has no complete header")
    words = iter(head.decode("utf-8", "replace").split())
    timescale = ""
    scope: list[str] = []
    variables: dict[tuple[Scope, str], tuple[str, bytes]] = {}
    for word in words:
        fields = list(iter(lambda: next(words, "$end"), "$end"))
        if word == "$timescale":
            timescale = "".join(fields)
        elif word == "$scope" and len(fields) > 1:
            scope.append(fields[1])
        elif word == "$upscope" and scope:
            scope.pop()
        elif word == "$var" and len(fields) > 3:
            variables[(tuple(scope), fields[3])] = (fields[1], fields[2].encode())
    return timescale, variables, body


def rising_edges(body: bytes, codes: set[bytes]) -> dict[bytes, list[int]]:
    """The ticks at which each scalar goes from 0 to 1."""
    edges: dict[bytes, list[int]] = {code: [] for code in codes}
    if not codes:
        return edges
    last: dict[bytes, bytes] = {}
    now = 0
    names = b"|".join(map(re.escape, codes))
    for change in re.finditer(rb"^(?:#([0-9]+)|([01xXzZ])(" + names + rb"))[ \t\r]*$", body, re.MULTILINE):
        tick, value, code = change.groups()
        if tick is not None:
            now = int(tick)
            continue
        if value == b"1" and last.get(code) == b"0":
            edges[code].append(now)
        last[code] = value
    return edges


class Evidence:
    """The evidence files of one output, each read against the digest in its manifest."""

    def __init__(self, directory: str, root: Root, max_depth: int, listed: dict[str, str], dut: str | None) -> None:
        self.directory = directory
        self.root = root
        self.max_depth = max_depth
        self.listed = listed
        self.dut = dut
        self.sources: dict[str, Source] = {}
        self.covers: dict[str, dict[str, dict[str, Any]]] = {}

    def _read(self, name: str) -> FileBytes:
        _agree(name in self.listed, "outputs", f"manifest.json does not list {name}")
        real = self.root.resolve(name, base=self.directory)
        if real != os.path.join(self.directory, name):
            raise ReaderError(REFUSED, f"{name} is reached through a link")
        file = self.root.read(real)
        _agree(file.sha256 == self.listed[name], "sha256", f"{name} does not match the SHA-256 in manifest.json")
        self.sources[file.rel] = Source.from_file(file)
        return file

    def _json(self, file: FileBytes) -> dict[str, Any]:
        return check.obj(strictjson.loads(file.data, max_depth=self.max_depth), "")

    def _cover(self, name: str, backend: str, label: str) -> dict[str, Any]:
        """The checker's own answer for a cover, from the report that this output keeps."""
        if name not in self.covers:
            file = self._read(name)
            report = self._json(file)
            opened = formal.read(report, file, self.root, os.path.dirname(file.real))
            _agree(opened.summary["backend"] == backend, "backend", f"{name} is not a report of {backend}")
            for vcd in opened.sources[1:]:
                inner = os.path.relpath(os.path.join(self.root.real, vcd.rel), self.directory)
                _agree(self.listed.get(inner) == vcd.sha256, "sha256", f"{inner} does not match manifest.json")
                self.sources[vcd.rel] = vcd
            self.covers[name] = {p["id"]: p for p in report["properties"] if p["kind"] == "cover"}
        return self.covers[name].get(label, {})

    def replay(self, label: str | None, run_key: str | None, backend: str, record: dict[str, Any],
               field: str, *, code: bool = False) -> dict[str, Any]:
        """The time of every sample of one replayed witness.

        For a code point the label is that of the cover that kirimasim-unr made for it. The replay runs
        the DUT without that cover and counts the code point itself.
        """
        sample = check.integer(record, "sample", field)
        directory = f"evidence/{run_key}/{backend}/"
        _agree(bool(label) and record.get("check") == directory, f"{field}.check",
               f"the replay does not belong to this point; expected {directory}")
        doc = self._json(self._read(directory + "check.json"))
        _agree(is_int(doc.get("sample")) and (doc.get("backend"), doc.get("label"), doc.get("sample"))
               == (backend, label, sample), "sample", f"check.json is not the replay of {label} at sample {sample}")
        _agree(doc.get("verdict") == ACCEPTED and doc.get("assert_failures") == [], "verdict",
               "check.json does not accept the replay")

        ticks, rows, states = self._states(doc, sample)
        # The formal sample is the checker's. Its report has to name the same one, not only the record.
        cover = self._cover(check.text(record, "search", field) + backend + "/report.json", backend, label or "")
        _agree(cover.get("status") == "COVERED" and cover.get("sample") == sample, "sample",
               f"the report of {backend} does not reach {label} at sample {sample}")
        if backend == "native":
            trace = cover.get("trace")  # As written. An unusable one is only an issue in the report itself.
            _agree(isinstance(trace, list) and all(isinstance(row, dict) for row in trace)
                   and [{name: str(value) for name, value in row.items()} for row in trace] == rows, "trace", "the trace of the report differs from the replayed witness")

        count = sample + 1
        runs = check.array(doc, "replays")
        run = check.obj(runs[-1] if runs else None, "replays")
        execution = check.obj(check.member(run, "execution", "replays"), "replays.execution")
        _agree(run.get("edges") == count and run.get("directory") == f"replay-{count}"
               and run.get("assert_failures") == [] and execution.get("exit_code") == 0
               and execution.get("timed_out") is False, "replays", f"no clean replay with {count} rising edges")
        # The point is reached at this sample for the first time: not after one edge fewer.
        expected = [{"edges": n, "count": int(n == count)} if code else
                    {"edges": n, "attempts": n, "successes": int(n == count)} for n in (sample, count) if n]
        reached = check.obj(check.member(doc, "reach_time"), "reach_time").get("code_counts" if code else "counts")
        _agree(reached == expected, "reach_time",
               f"the replay does not confirm that {label} first holds at sample {sample}")
        replayed = f"{directory}replay/replay-{count}/"
        _agree(self.dut is not None and self.listed.get(replayed + "dut.sv") == self.dut, "dut.sv",
               "the replayed DUT is not the formal source in manifest.json")

        top = check.text(doc, "testbench_top")
        instance = check.text(doc, "instance")
        scope = tuple(instance.split("."))
        _agree(len(scope) == 2 and scope[0] == top, "instance", f"{instance} is not an instance in {top}")
        wave = self._read(replayed + "wave.vcd")
        timescale, variables, body = vcd_header(wave.data)
        scalars = {name: code for (where, name), (width, code) in variables.items() if where == (top,) and width == "1"}
        edges = rising_edges(body, set(scalars.values()))
        # Inputs change between the edges, so only the clock rises at every recorded time.
        clocks = [name for name, code in scalars.items() if edges[code] == ticks]
        _agree(len(clocks) == 1, "states", "the clock of the waveform does not rise at the recorded times")
        times = [time_text(tick, timescale) for tick in ticks]
        return {
            "backend": backend, "sample": sample, "tick": str(ticks[-1]), "time": times[-1],
            # The waveform changes at the edge itself. One tick earlier it still has the sampled values.
            "before": str(ticks[-1] - 1),
            "waveform": wave.rel, "instance": instance, "clock": f"{top}.{clocks[0]}",
            "signals": [f"{instance}.{name}" for name in states[0] if (scope, name) in variables],
            "samples": [{"sample": n, "tick": str(tick), "time": text, "values": values}
                        for n, (tick, text, values) in enumerate(zip(ticks, times, states, strict=True))],
        }

    @staticmethod
    def _states(doc: dict[str, Any], sample: int) -> tuple[list[int], list[dict[str, str]], list[dict[str, str]]]:
        """The rising edges and the values just before them, compared with the witness bit by bit."""
        witness = check.obj(check.member(doc, "witness"), "witness")
        widths = {}
        for index, raw in enumerate(check.array(witness, "signals", "witness")):
            where = f"witness.signals[{index}]"
            signal = check.obj(raw, where)
            widths[check.text(signal, "name", where)] = check.integer(signal, "width", where)
        rows = check.array(witness, "samples", "witness")
        states = check.array(doc, "states")
        _agree(bool(widths) and len(rows) == len(states) == sample + 1, "states",
               f"sample {sample} needs {sample + 1} observation points")
        ticks: list[int] = []
        values: list[dict[str, str]] = []
        unknown = set()
        for index, (row, raw) in enumerate(zip(rows, states, strict=True)):
            where = f"states[{index}]"
            state = check.obj(raw, where)
            tick = int(check.counter(state, "time", where))
            _agree(state.get("sample") == index and tick > (ticks[-1] if ticks else 0), where,
                   f"{where} is out of order")
            got = check.obj(check.member(state, "values", where), f"{where}.values")
            want = check.obj(row, f"witness.samples[{index}]")
            _agree(got.keys() == want.keys() == widths.keys(), where, f"{where} has other signals than the witness")
            for name, width in widths.items():
                a, b = check.text(want, name, f"witness.samples[{index}]"), check.text(got, name, f"{where}.values")
                bits = len(a) == len(b) == width and set(a) <= {"0", "1"}
                if bits and index == 0 and a != b and all(y == x or y in "xXzZ" for x, y in zip(a, b)):
                    # A free initial value: the later samples and the reach time show that it does not matter.
                    unknown.add(name)
                    continue
                _agree(bits and a == b, where, f"{name} is {b} at sample {index} of the replay, but {a} in the witness")
            ticks.append(tick)
            values.append(got)
        _agree(unknown == set(check.strings(doc, "initial_unknown", optional=True) or ()), "initial_unknown",
               "initial_unknown does not match the values at sample 0")
        return ticks, rows, values
