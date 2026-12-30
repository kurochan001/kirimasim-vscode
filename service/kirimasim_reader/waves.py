"""The waveforms of a SPICE result (SPICE-04): SPICE3 raw files and the AC tables of kirimaspice.

A connection serves the files of one result. They stay open, and only the signals that are shown are read.
A drawing gets the first, smallest, largest and last value of each column of pixels, so that no spike is
lost. Values are passed on as the doubles of the file, never as text.

The file of a run that still goes on grows (SPICE-06). The run says how many points are complete, and only the
new ones are read. When the run has ended, its file is opened anew like any other, with its digest.
"""

from __future__ import annotations

import array
import base64
import hashlib
import math
import operator
import os
import stat
from bisect import bisect_left, bisect_right
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from itertools import islice
from typing import Any

from . import check
from .errors import INCOMPLETE, INVALID_INPUT, LIMIT_EXCEEDED, REFUSED, STALE_REFERENCE, ReaderError
from .paths import Root, same_version

Record = dict[str, Any]
Column = array.array  # of doubles
BLOCK = 256
CHUNK = 1 << 22
VERIFY_BYTES = 1 << 17  # A divisor of CHUNK. Store 1 MiB of SHA-256 digests per 4 GiB file.
DIGEST_BYTES = hashlib.sha256().digest_size
MAX_FILE_BYTES = 1 << 32
MAX_TEXT_BYTES = 1 << 29
MAX_HEADER_BYTES = 1 << 24
MAX_POINTS = 20_000_000
MAX_PLOTS = 1000
MAX_FILES = 100
MAX_BRANCHES = 200
CACHE_BYTES = 640 << 20
SIGNALS = 2000  # In one answer
NAMES = 2000  # In one question
DOUBLES = 90_000  # In one answer. They take 960 KB of its 1 MiB
TEXT = 500  # Characters of a title
TITLE = b"Title:"
TABLES = {b"# AC Analysis Result": "AC Analysis", b"# Distortion Analysis Result": "Distortion Analysis"}
PARTS = ("value", "real", "imag", "mag", "db", "phase")


def _bad(message: str, **more: Any) -> ReaderError:
    return ReaderError(INVALID_INPUT, message, field="path", **more)


@dataclass
class Plot:
    """One analysis in the file. ``names`` starts with the axis, but an operating point has none."""

    name: str
    title: str
    names: list[str]
    kinds: list[str]
    complex: bool
    points: int = 0
    promised: int | None = None  # If the header promises other points than the file holds
    head: int = 0  # Where its header and its values start in the file
    start: int = 0
    rows: Column | None = None  # The values of a text, point after point
    branches: list[tuple[int, int, bool]] | None = None  # First point, end, and whether the axis falls
    places: dict[str, int] | None = None  # Of the variables, by their names in small letters

    @property
    def lone(self) -> bool:
        """An operating point. Its first variable is a signal like the others."""
        return self.points == 1 and "operating point" in self.name.lower()

    @property
    def signals(self) -> int:
        return len(self.names) - (not self.lone)

    @property
    def width(self) -> int:
        """Doubles of one point."""
        return len(self.names) * (2 if self.complex else 1)


@dataclass
class Trace:
    """The values of one signal, with the extremes of every full block."""

    values: Column
    low: Column = field(default_factory=lambda: array.array("d"))
    high: Column = field(default_factory=lambda: array.array("d"))
    finite: bool = True

    def __post_init__(self) -> None:
        values, self.values = self.values, array.array("d")
        self.grow(values)

    def grow(self, more: Column) -> None:
        # The sum tells of a value that is infinite or no number, and takes a tenth of a search.
        self.finite = self.finite and math.isfinite(sum(more))
        self.values.extend(more)
        for at in range(len(self.low) * BLOCK, len(self.values) - BLOCK + 1, BLOCK):
            low, high = self.extent(self.values[at:at + BLOCK])
            self.low.append(low)
            self.high.append(high)

    def extent(self, part: Column) -> tuple[float, float]:
        if not self.finite:
            part = array.array("d", filter(math.isfinite, part))
        return (min(part), max(part)) if part else (math.nan, math.nan)

    def over(self, begin: int, end: int) -> tuple[float, float]:
        """The smallest and largest value of the points from ``begin`` up to ``end``."""
        first, last = (begin + BLOCK - 1) // BLOCK, min(end // BLOCK, len(self.low))
        if last <= first:
            return self.extent(self.values[begin:end])
        lows, highs = self.low[first:last], self.high[first:last]
        for part in (self.values[begin:first * BLOCK], self.values[last * BLOCK:end]):
            if part:
                low, high = self.extent(part)
                lows.append(low)
                highs.append(high)
        return self.extent(lows)[0], self.extent(highs)[1]

    @property
    def size(self) -> int:
        return 8 * (len(self.values) + 2 * len(self.low))


class Source:
    """One file. It stays open, so that another file with its name is not mixed with it."""

    def __init__(self, root: Root, rel: str, growing: bool = False) -> None:
        self.root = root
        self.growing = growing
        real = root.resolve(rel, field="path")
        self.rel = root.rel(real)
        self.notes: list[Record] = []
        try:
            self.fd = root._open(real)
        except FileNotFoundError:
            raise _bad(f"{self.rel} does not exist", path=self.rel) from None
        except OSError as exc:
            raise ReaderError(REFUSED, f"{self.rel} cannot be opened: {exc.strerror}", path=self.rel, field="path") from None
        try:
            self.info = os.fstat(self.fd)
            if not stat.S_ISREG(self.info.st_mode):
                raise ReaderError(REFUSED, f"{self.rel} is not a regular file", path=self.rel, field="path")
            self._limit()
            if growing:
                self.sha256, self.plots = "", []
                return
            self._blocks = bytearray()
            self.sha256, titles = self._scan()
            head = self.bytes(0, 256)
            if head.startswith(TITLE):
                self.plots = self._raw(titles)
            elif table := next((name for sign, name in TABLES.items() if head.startswith(sign)), None):
                self.plots = [self._table(table)]
            elif head.startswith((b"T\0i\0", b"\xff\xfeT\0")):
                raise _bad("this is a raw file of LTspice, which is not read here", path=self.rel, kind="ltspice")
            else:
                raise _bad(f"{self.rel} is neither a SPICE3 raw file nor an AC table of kirimaspice", path=self.rel, kind="unknown")
        except BaseException:
            os.close(self.fd)
            raise

    def _limit(self) -> None:
        if self.info.st_size > MAX_FILE_BYTES:
            raise ReaderError(LIMIT_EXCEEDED, f"{self.rel} is larger than {MAX_FILE_BYTES} bytes", path=self.rel,
                              field="path", limit=MAX_FILE_BYTES)

    def grow(self, last: int, points: int) -> list[int]:
        """The numbers of the plots that are new or have new points. Plot ``last`` has ``points`` complete ones.
        The plots before it are complete, and their headers tell how many they have."""
        info = os.fstat(self.fd)
        if info.st_size < self.info.st_size:
            raise ReaderError(STALE_REFERENCE, f"{self.rel} changed after it was opened", path=self.rel)
        self.info = info
        self._limit()
        changed = []
        for number in range(max(0, len(self.plots) - 1), min(last + 1, MAX_PLOTS)):
            plot = self.plots[number] if number < len(self.plots) else None
            count = points
            if not plot or number < last:
                before = self.plots[-1] if self.plots else None
                try:
                    found, text, promised = self._head(plot.head if plot else before.start + 8 * before.width * before.points if before else 0)
                except ReaderError as exc:
                    if exc.code != INVALID_INPUT:
                        raise
                    break  # It is not written yet.
                if text:
                    raise _bad(f"{self.rel} holds text, which cannot be read while it grows", path=self.rel)
                if not plot:
                    plot = found
                    self.plots.append(plot)
                    changed.append(number)
                count = points if number == last else promised
            count = min(count, (info.st_size - plot.start) // (8 * plot.width))
            if count > MAX_POINTS:
                raise ReaderError(LIMIT_EXCEEDED, f"{plot.name} has more than {MAX_POINTS} points", field="path", path=self.rel,
                                  limit=MAX_POINTS)
            if count > plot.points:
                plot.points = count
                if number not in changed:
                    changed.append(number)
        return changed

    def _pread(self, offset: int, length: int) -> bytes:
        try:
            data = os.pread(self.fd, length, offset)
            while len(data) < length and (more := os.pread(self.fd, length - len(data), offset + len(data))):
                data += more
            now = os.fstat(self.fd)
            if not (now.st_size >= self.info.st_size if self.growing else same_version(self.info, now)):
                raise ReaderError(STALE_REFERENCE, f"{self.rel} changed after it was opened", path=self.rel)
        except OSError as exc:
            raise ReaderError(REFUSED, f"{self.rel} cannot be read: {exc.strerror}", path=self.rel) from None
        return data

    @staticmethod
    def _digests(data: bytes) -> bytes:
        view = memoryview(data)
        return b"".join(hashlib.sha256(view[i:i + VERIFY_BYTES]).digest() for i in range(0, len(data), VERIFY_BYTES))

    def bytes(self, offset: int, length: int) -> bytes:
        """Check the very bytes we return. Two in-place writes may share both filesystem timestamps."""
        if self.growing:
            return self._pread(offset, length)
        first = offset // VERIFY_BYTES
        start = first * VERIFY_BYTES
        end = min(self.info.st_size, ((offset + length + VERIFY_BYTES - 1) // VERIFY_BYTES) * VERIFY_BYTES)
        if end <= start:
            return b""
        data = self._pread(start, end - start)
        last = (end + VERIFY_BYTES - 1) // VERIFY_BYTES
        if len(data) != end - start or self._digests(data) != self._blocks[first * DIGEST_BYTES:last * DIGEST_BYTES]:
            raise ReaderError(STALE_REFERENCE, f"{self.rel} changed after it was opened", path=self.rel)
        return data[offset - start:offset - start + length]

    def chunks(self, begin: int, end: int, step: int) -> Iterator[bytes]:
        for at in range(begin, end, step):
            yield self.bytes(at, min(step, end - at))

    def _scan(self) -> tuple[str, list[int]]:
        """The digest, and every place where a plot may start."""
        digest = hashlib.sha256()
        titles: list[int] = []
        tail, place = b"", 0
        for offset in range(0, self.info.st_size, CHUNK):
            length = min(CHUNK, self.info.st_size - offset)
            chunk = self._pread(offset, length)
            if len(chunk) != length:
                raise ReaderError(STALE_REFERENCE, f"{self.rel} changed after it was opened", path=self.rel)
            digest.update(chunk)
            self._blocks.extend(self._digests(chunk))
            data = tail + chunk
            at = data.find(TITLE)
            while at >= 0:
                titles.append(place - len(tail) + at)
                at = data.find(TITLE, at + 1)
            tail = data[1 - len(TITLE):]
            place += len(chunk)
        return digest.hexdigest(), titles

    def _raw(self, titles: list[int]) -> list[Plot]:
        """Plots follow each other. One that starts inside the points of another ends it there."""
        size = self.info.st_size
        plots: list[Plot] = []
        heads: dict[int, tuple[Plot, bool, int] | None] = {}

        def head(at: int) -> tuple[Plot, bool, int] | None:
            if at not in heads:
                try:
                    heads[at] = self._head(at)
                except ReaderError as exc:
                    if exc.code != INVALID_INPUT or not at:
                        raise
                    heads[at] = None
            return heads[at]

        at = 0
        while (found := head(at)) is not None:
            plot, text, promised = found
            following = next((t for t in titles if t >= plot.start and (not text or self.bytes(t - 1, 1) == b"\n") and head(t)), size)
            if text:
                plot.rows = self._text(plot, following)
                plot.points = min(promised or MAX_POINTS, len(plot.rows) // plot.width)
                del plot.rows[plot.points * plot.width:]
                end = following
            else:
                room = (following - plot.start) // (8 * plot.width)
                plot.points = min(promised, room) if promised else room
                end = plot.start + 8 * plot.width * plot.points
                if left := following - end:
                    # Less than a point is the rest of one that was cut. A program may end a plot with a line end.
                    if plot.points == promised and self.bytes(end, min(left, 16)).strip():
                        self.notes.append({"kind": "unread", "plot": len(plots), "bytes": left})
            if plot.points > MAX_POINTS:
                raise ReaderError(LIMIT_EXCEEDED, f"{plot.name} has more than {MAX_POINTS} points", field="path", path=self.rel,
                                  limit=MAX_POINTS)
            if plot.points != promised:
                plot.promised = promised
            plots.append(plot)
            if following >= size:
                break
            if len(plots) > MAX_PLOTS:
                break  # Waves.open says so.
            at = following
        return plots

    def _head(self, at: int) -> tuple[Plot, bool, int]:
        """The header of a plot, whether text follows, and the points that it promises."""
        data = b""
        while True:
            ends = [(place, sign) for sign in (b"\nBinary:", b"\nValues:") if (place := data.find(sign)) >= 0]
            if ends and data.find(b"\n", min(ends)[0] + 8) >= 0:
                break
            more = self.bytes(at + len(data), 1 << 16 if not data else CHUNK)
            data += more
            if not more or len(data) > MAX_HEADER_BYTES:
                raise _bad(f"{self.rel} has a plot without values at byte {at}", path=self.rel)
        end, sign = min(ends)
        lines = data[:end].decode("utf-8", "replace").replace("\r", "").split("\n")
        start = at + data.index(b"\n", end + 8) + 1
        texts: dict[str, str] = {}
        variables: list[list[str]] = []
        for i, line in enumerate(lines):
            key, colon, value = line.partition(":")
            if colon and key.strip().lower() == "variables":
                variables = [words for text in (value, *lines[i + 1:]) if len(words := text.split()) >= 3]
                break
            if colon:
                texts.setdefault(key.strip().lower(), value.strip())
        count, points = (self._number(texts, key, at) for key in ("no. variables", "no. points"))
        if not count or len(variables) != count:
            raise _bad(f"{self.rel} names {len(variables)} of {count} variables at byte {at}", path=self.rel)
        flags = texts.get("flags", "real").lower().split()
        return Plot(name=(texts.get("plotname") or texts.get("title") or "-")[:TEXT], title=texts.get("title", "")[:TEXT],
                    names=[words[1] for words in variables], kinds=[words[2] for words in variables],
                    complex="complex" in flags, head=at, start=start), sign == b"\nValues:", points

    def _number(self, texts: dict[str, str], key: str, at: int) -> int:
        text = texts.get(key, "")
        if not (text.isascii() and text.isdecimal() and len(text) <= 12):
            raise _bad(f"{self.rel} has no valid '{key}' at byte {at}", path=self.rel)
        return int(text)

    def _text(self, plot: Plot, end: int) -> Column:
        """The complete points of an ASCII plot. Each one starts with its number."""
        if end - plot.start > MAX_TEXT_BYTES:
            raise ReaderError(LIMIT_EXCEEDED, f"{self.rel} has more than {MAX_TEXT_BYTES} bytes of text", field="path", path=self.rel,
                              limit=MAX_TEXT_BYTES, retry="Write a binary raw file")
        rows = array.array("d")
        rest = b""
        width = plot.width + 1
        words: list[bytes] = []
        for chunk in self.chunks(plot.start, end, CHUNK):
            # Only whole lines are read. A last line without its end may hold a part of a number.
            data, _, rest = (rest + chunk).rpartition(b"\n")
            words += data.replace(b",", b" ").split()
            points = len(words) // width
            try:
                values = array.array("d", map(float, words[:points * width]))
            except ValueError:
                raise _bad(f"{plot.name} has a value that is no number", path=self.rel) from None
            first = len(rows) // plot.width
            if values[0::width] != array.array("d", range(first, first + points)):
                raise _bad(f"{plot.name} has points that are not numbered in order", path=self.rel)
            block = array.array("d", bytes(8 * points * plot.width))
            for i in range(plot.width):
                block[i::plot.width] = values[i + 1::width]
            rows.extend(block)
            del words[:points * width]
        return rows

    def _table(self, name: str) -> Plot:
        """The table of an AC or distortion analysis. Its pairs of ``_real`` and ``_imag`` are the signals."""
        size = self.info.st_size
        if size > self.root.max_file_bytes:
            raise ReaderError(LIMIT_EXCEEDED, f"{self.rel} is larger than {self.root.max_file_bytes} bytes", field="path",
                              path=self.rel, limit=self.root.max_file_bytes, retry="Check kirimasim.maxFileMegabytes")
        lines = self.bytes(0, size).split(b"\n")
        lines.pop()  # What follows the last line end is empty, or a line that was cut.
        notes = dict(line[2:].partition(b":")[::2] for line in lines if line.startswith(b"# "))
        title, count = (notes.get(key, b"").strip().decode("utf-8", "replace") for key in (b"Title", b"Num Frequency Points"))
        lines = [line for line in lines if line.strip() and not line.startswith(b"#")]
        heads = lines.pop(0).decode("utf-8", "replace").strip().split(",") if lines else []
        pairs = [(i, h.removesuffix("_real")) for i, h in enumerate(heads[:-1])
                 if h.endswith("_real") and heads[i + 1] == h.removesuffix("_real") + "_imag"]
        if not pairs or heads[0] != "frequency":
            raise _bad(f"{self.rel} has no table of frequencies and signals", path=self.rel)
        rows = array.array("d")
        for number, line in enumerate(lines):
            words = line.split(b",")
            try:
                if len(words) != len(heads):
                    raise ValueError
                rows.extend((float(words[0]), 0.0))
                for i, _ in pairs:
                    rows.extend((float(words[i]), float(words[i + 1])))
            except ValueError:
                raise _bad(f"{self.rel} has a wrong line behind {number} points", path=self.rel) from None
        kinds = ["current" if name.rpartition(":")[2].startswith("i(") else "voltage" for _, name in pairs]
        plot = Plot(name=name, title=title[:TEXT], names=["frequency", *(name for _, name in pairs)],
                    kinds=["frequency", *kinds], complex=True, rows=rows)
        plot.points = len(rows) // plot.width
        if count.isascii() and count.isdecimal() and int(count[:12]) != plot.points:
            plot.promised = int(count[:12])
        return plot


class Waves:
    def __init__(self, root: Root) -> None:
        self.root = root
        self.sources: list[Source] = []
        self.plots: list[tuple[Source, Plot]] = []
        self.traces: dict[tuple[int, int, str], Trace] = {}  # The one used last comes last.

    # -- methods -----------------------------------------------------------------

    def open(self, params: Record) -> Record:
        """The plots of all files. One that cannot be read is named, as long as another one can."""
        paths = check.strings(params, "paths")
        if params.keys() - {"growing"} != {"paths"} or not 1 <= len(paths) <= MAX_FILES or len(set(paths)) != len(paths):
            raise ReaderError(INVALID_INPUT, f"expected 1 to {MAX_FILES} paths", field="paths")
        self.close()
        if "growing" in params:
            return self._follow(paths, check.obj(params["growing"], "growing"))
        notes: list[Record] = []
        failure = None
        for rel in paths:
            try:
                source = Source(self.root, rel)
            except ReaderError as exc:
                failure = failure or exc
                notes.append({"kind": "failed", "path": rel, "code": exc.code, "message": exc.message})
                continue
            notes += [{"path": source.rel, **note} for note in source.notes]
            self.sources.append(source)
            self.plots += [(source, plot) for plot in source.plots]
        if not self.sources and failure:
            raise failure
        if len(self.plots) > MAX_PLOTS:
            del self.plots[MAX_PLOTS:]
            notes.append({"kind": "plots", "limit": MAX_PLOTS})
        return {"files": [{"path": s.rel, "size": s.info.st_size, "sha256": s.sha256} for s in self.sources], "notes": notes,
                "plots": [self._info(number) for number in range(len(self.plots))]}

    def _info(self, number: int) -> Record:
        source, p = self.plots[number]
        return {"file": self.sources.index(source), "name": p.name, "title": p.title, "points": p.points,
                "signals": p.signals, "complex": p.complex,
                **({} if p.lone else {"axis": {"name": p.names[0], "kind": p.kinds[0]}}),
                **({"promised": p.promised} if p.promised is not None else {})}

    def _follow(self, paths: list[str], growing: Record) -> Record:
        """Open the file of a run that goes on. It has no digest yet."""
        if len(paths) != 1:
            raise ReaderError(INVALID_INPUT, "one file can grow", field="paths")
        source = Source(self.root, paths[0], growing=True)
        self.sources.append(source)
        self.grow(growing)
        if not self.plots:
            raise ReaderError(INCOMPLETE, f"{source.rel} has no plot yet", path=source.rel, retryable=True)
        return {"files": [{"path": source.rel, "size": source.info.st_size}], "notes": [],
                "plots": [self._info(number) for number in range(len(self.plots))]}

    def grow(self, params: Record) -> Record:
        """What a run has added: it says that ``plot`` has so many complete ``points``."""
        if params.keys() != {"plot", "points"}:
            raise _bad("expected a plot and its points")
        last, points = (check.integer(params, key) for key in ("plot", "points"))
        if not 0 <= last < 2**53 or not 0 <= points < 2**53:
            raise ReaderError(INVALID_INPUT, "the plot or its points are out of range", field="plot")
        if not self.sources or not self.sources[0].growing:
            raise ReaderError(STALE_REFERENCE, "open the file of a run first", field="plot")
        source = self.sources[0]
        before = [plot.points for plot in source.plots]
        changed = source.grow(last, points)
        self.plots = [(source, plot) for plot in source.plots]
        for number in changed:
            if number < len(before):
                self._extend(number, before[number])
        return {"plots": [{"plot": number, **self._info(number)} for number in changed]}

    def _extend(self, number: int, before: int) -> None:
        """Bring the signals that were read up to date. Only the new points are read."""
        source, plot = self.plots[number]
        kept = [(key[1], self.traces.pop(key)) for key in [k for k in self.traces if k[0] == number]]
        branches, plot.branches = plot.branches, None
        if plot.complex:
            return
        width = 8 * plot.width
        for chunk in source.chunks(plot.start + before * width, plot.start + plot.points * width, max(1, CHUNK // width) * width) if kept else ():
            rows = array.array("d")
            rows.frombytes(chunk)
            for index, trace in kept:
                trace.grow(rows[index::plot.width])
        self.traces.update({(number, index, "value"): trace for index, trace in kept})
        axis = dict(kept).get(0)
        if axis and axis.finite and branches == [(0, before, False)]:
            new = axis.values[max(0, before - 1):]
            if all(map(operator.le, new, islice(new, 1, None))):
                plot.branches = [(0, plot.points, False)]  # Time goes on.

    def plot(self, params: Record) -> Record:
        """The signals of one plot, and the range of its axis."""
        if params.keys() - {"offset"} != {"plot"}:
            raise _bad("expected a plot")
        number, plot = self._plot(params)
        offset = check.integer(params, "offset") if "offset" in params else 0
        if not 0 <= offset <= plot.signals:
            raise ReaderError(INVALID_INPUT, "offset is out of range", field="offset")
        begin = len(plot.names) - plot.signals + offset
        signals = [{"name": name, "kind": kind} for name, kind in zip(plot.names[begin:begin + SIGNALS], plot.kinds[begin:begin + SIGNALS])]
        out: Record = {"plot": number, "signals": signals, "total": plot.signals}
        if not offset and plot.points and not plot.lone:
            branches = self._branches(number)
            axis = self._axis(number)
            low, high = axis.over(0, plot.points)
            out.update(low=_pack([low]), high=_pack([high]), branches=len(branches), log=self._logarithmic(axis, branches[0]))
            if low <= 0 < high:  # Where a logarithmic axis starts
                out["positive"] = _pack([min(filter(0.0.__lt__, axis.values))])
        return out

    def read(self, params: Record) -> Record:
        """One signal over a range of the axis: every point, or four values for each column of pixels."""
        if params.keys() != {"plot", "signal", "part", "begin", "end", "columns", "log"}:
            raise _bad("expected a signal, a range and a number of columns")
        number, plot = self._plot(params)
        trace = self._trace(number, self._signal(plot, params["signal"], "signal"), self._part(plot, params))
        begin, end = (_unpack(params, key) for key in ("begin", "end"))
        columns = check.integer(params, "columns")
        log = check.boolean(params, "log")
        if not (begin < end and math.isfinite(end - begin) and 1 <= columns <= 8192) or (log and begin <= 0):
            raise ReaderError(INVALID_INPUT, "expected a range and 1 to 8192 columns", field="begin")
        axis = self._axis(number).values
        shown = []
        for index, (first, last, falls) in enumerate(self._branches(number)):
            a, b = self._range(axis, first, last, falls, begin, end)
            if a < b:
                shown.append((index, a, b, falls))
        more = max(0, len(shown) - MAX_BRANCHES)
        del shown[MAX_BRANCHES:]
        fits = min(columns, DOUBLES // (6 * max(1, len(shown))))
        out = [{"branch": index, **self._columns(axis, trace, a, b, falls, begin, end, fits, log)} for index, a, b, falls in shown]
        return {"branches": out, **({"more": more} if more else {})}

    def at(self, params: Record) -> Record:
        """The values at the computed point nearest to ``x``. ``past`` is a point that the answer has to leave."""
        if params.keys() - {"past"} != {"plot", "signals", "part", "x", "branch"}:
            raise _bad("expected signals and a place on the axis")
        number, plot = self._plot(params)
        chosen = check.array(params, "signals")
        if len(chosen) > 64:
            raise ReaderError(LIMIT_EXCEEDED, "at most 64 signals", field="signals", limit=64)
        part = self._part(plot, params)
        signals = [self._signal(plot, value, f"signals[{i}]") for i, value in enumerate(chosen)]
        x = _unpack(params, "x")
        if not plot.points or math.isnan(x):
            raise ReaderError(INVALID_INPUT, "there is no point", field="x")
        branches = self._branches(number)
        branch = min(max(0, check.integer(params, "branch")), len(branches) - 1)
        first, last, falls = branches[branch]
        axis = self._axis(number).values
        sign = -1 if falls else 1
        index = bisect_left(axis, sign * x, first, last, key=(lambda v: -v) if falls else None)
        if index == last or (index > first and abs(x - axis[index - 1]) <= abs(axis[index] - x)):
            index -= 1
        if "past" in params:
            past = check.integer(params, "past")
            if first <= past < last and index == past and x != axis[past]:
                index = min(max(first, past + (1 if (x > axis[past]) != falls else -1)), last - 1)
        return {"index": index, "branch": branch, "x": _pack([axis[index]]),
                "values": _pack([self._trace(number, signal, part).values[index] for signal in signals])}

    def point(self, params: Record) -> Record:
        """What one computed point holds for signals by their names. Only this point is read, not the signals.
        ``found`` lists the names that the plot has, by their places in the question. A complex value has two parts."""
        if params.keys() != {"plot", "index", "names"}:
            raise _bad("expected a point and names")
        number, plot = self._plot(params)
        names = check.strings(params, "names")
        if len(names) > NAMES:
            raise ReaderError(LIMIT_EXCEEDED, f"at most {NAMES} names", field="names", limit=NAMES)
        index = check.integer(params, "index")
        if not 0 <= index < plot.points:
            raise ReaderError(INVALID_INPUT, "there is no such point", field="index")
        if plot.places is None:
            # The first variable with a name has it.
            plot.places = {name.lower(): i for i, name in reversed(list(enumerate(plot.names)))}
        row = self._row(number, index)
        parts = 2 if plot.complex else 1
        found = [(i, place) for i, name in enumerate(names) if (place := plot.places.get(name.lower())) is not None]
        return {"x": _pack([0.0 if plot.lone else row[0]]), "found": [i for i, _ in found],
                "values": _pack([row[place * parts + k] for _, place in found for k in range(parts)])}

    def close(self) -> None:
        for source in self.sources:
            os.close(source.fd)
        self.sources = []
        self.plots = []
        self.traces.clear()

    # -- parameters --------------------------------------------------------------

    def _plot(self, params: Record) -> tuple[int, Plot]:
        number = check.integer(params, "plot")
        if not 0 <= number < len(self.plots):
            raise ReaderError(STALE_REFERENCE, "open the file first", field="plot")
        return number, self.plots[number][1]

    @staticmethod
    def _signal(plot: Plot, value: Any, field: str) -> int:
        """Signals count from 0, behind the axis."""
        if type(value) is not int or not 0 <= value < plot.signals:
            raise ReaderError(INVALID_INPUT, f"{field} names no signal", field=field)
        return value + len(plot.names) - plot.signals

    @staticmethod
    def _part(plot: Plot, params: Record) -> str:
        part = check.text(params, "part")
        if part not in (PARTS[1:] if plot.complex else PARTS[:1]):
            raise ReaderError(INVALID_INPUT, "expected a part of the value", field="part")
        return part

    # -- values ------------------------------------------------------------------

    def _row(self, number: int, index: int) -> Column:
        """All variables at one point."""
        source, plot = self.plots[number]
        if plot.rows is not None:
            return plot.rows[index * plot.width:(index + 1) * plot.width]
        return array.array("d", source.bytes(plot.start + 8 * plot.width * index, 8 * plot.width))

    def _column(self, source: Source, plot: Plot, index: int) -> Column:
        if plot.rows is not None:
            return plot.rows[index::plot.width]
        values = array.array("d")
        width = 8 * plot.width
        for chunk in source.chunks(plot.start, plot.start + plot.points * width, max(1, CHUNK // width) * width):
            rows = array.array("d")
            rows.frombytes(chunk)
            values.extend(rows[index::plot.width])
        return values

    def _trace(self, number: int, index: int, part: str) -> Trace:
        """One variable of a plot. What was used longest ago is given up first."""
        key = number, index, part
        if trace := self.traces.pop(key, None):
            self.traces[key] = trace
            return trace
        source, plot = self.plots[number]
        if plot.complex:
            real, imag = (self._column(source, plot, 2 * index + i) for i in (0, 1))
            values = array.array("d", OF[part](real, imag))
        else:
            values = self._column(source, plot, index)
        self.traces[key] = trace = Trace(values)
        room = CACHE_BYTES - sum(t.size for t in self.traces.values())
        for old in [k for k in self.traces if k[0] != number or k[1]]:
            if room >= 0 or old == key:
                break
            room += self.traces.pop(old).size
        return trace

    def _axis(self, number: int) -> Trace:
        if self.plots[number][1].lone:
            return Trace(array.array("d", (0.0,)))
        return self._trace(number, 0, "real" if self.plots[number][1].complex else "value")

    def _branches(self, number: int) -> list[tuple[int, int, bool]]:
        """The stretches in which the axis only rises or only falls. A nested sweep runs over it again and again."""
        source, plot = self.plots[number]
        if plot.branches is not None:
            return plot.branches
        axis = self._axis(number)
        if not axis.finite:
            raise _bad(f"the axis {plot.names[0]} has a value that is no finite number", path=source.rel)
        x = axis.values
        if all(map(operator.le, x, islice(x, 1, None))):
            plot.branches = [(0, len(x), False)]
            return plot.branches
        out: list[tuple[int, int, bool]] = []
        first, way = 0, 0
        for i in range(1, len(x)):
            step = (x[i] > x[i - 1]) - (x[i] < x[i - 1])
            if not way or not step or step == way:
                way = way or step
                continue
            out.append((first, i, way < 0))
            # The axis turns if it goes on in the new direction. Otherwise it jumped back to the start.
            turns = i + 1 < len(x) and (x[i + 1] - x[i]) * step > 0
            first, way = (i - 1, step) if turns else (i, 0)
        out.append((first, len(x), way < 0))
        plot.branches = out
        return out

    @staticmethod
    def _range(axis: Column, first: int, last: int, falls: bool, begin: float, end: float) -> tuple[int, int]:
        """The points of a branch in a range. Several points at an edge, such as a step at time 0, are all in it.
        Where none is at the edge, there is one more outside, so that lines leave the range where they should."""
        near, far, key = (-end, -begin, operator.neg) if falls else (begin, end, None)
        a = min(bisect_left(axis, near, first, last, key=key), bisect_right(axis, near, first, last, key=key) - 1)
        b = max(bisect_right(axis, far, first, last, key=key), bisect_left(axis, far, first, last, key=key) + 1)
        a, b = max(first, a), min(last, b)
        outside = max(axis[a], axis[b - 1]) < begin or min(axis[a], axis[b - 1]) > end
        return (a, a) if outside else (a, b)

    def _columns(self, axis: Column, trace: Trace, a: int, b: int, falls: bool, begin: float, end: float,
                 columns: int, log: bool) -> Record:
        values = trace.values
        if b - a <= max(2, columns):
            return {"exact": True, "x": _pack(axis[a:b]), "values": _pack(values[a:b])}
        # Whole blocks move the edge of a column by less than a quarter of it.
        coarse = (b - a) // columns >= 4 * BLOCK
        sign, key = (-1, operator.neg) if falls else (1, None)
        low, high = (math.log(begin), math.log(end)) if log else (begin, end)
        edges, at = [a], a
        for k in range(1, columns):
            place = low + (high - low) * ((columns - k if falls else k) / columns)
            at = bisect_left(axis, sign * (math.exp(place) if log else place), at, b, key=key)
            at = max(edges[-1], at // BLOCK * BLOCK if coarse else at)
            if at > edges[-1]:
                edges.append(at)
        if edges[-1] < b:
            edges.append(b)
        x, out = array.array("d"), array.array("d")
        for i, k in zip(edges, edges[1:]):
            x.extend((axis[i], axis[k - 1]))
            out.extend((values[i], *trace.over(i, k), values[k - 1]))
        return {"exact": False, "x": _pack(x), "values": _pack(out)}

    @staticmethod
    def _logarithmic(axis: Trace, branch: tuple[int, int, bool]) -> bool:
        """Whether the points of the axis stand at equal ratios, as those of ``.ac dec``."""
        first, last, _ = branch
        x = axis.values
        if last - first < 3 or not axis.finite or min(x[first], x[last - 1]) <= 0:
            return False
        middle = x[(first + last - 1) // 2]
        ends = x[first], x[last - 1]
        return max(ends) / min(ends) > 3 and abs(math.log(middle / math.sqrt(ends[0] * ends[1]))) < abs(math.log(middle / (sum(ends) / 2)))


def _magnitude(real: Column, imag: Column) -> Iterator[float]:
    return map(math.hypot, real, imag)


def _decibels(real: Column, imag: Column) -> Iterator[float]:
    return (20 * math.log10(m) if m else -math.inf for m in _magnitude(real, imag))


def _phase(real: Column, imag: Column) -> Iterator[float]:
    """In degrees and continuous: from point to point it moves by the smaller of the two ways round."""
    turns, before = 0, None
    for x, y in zip(real, imag):
        if not (x or y) or not math.isfinite(x + y):
            yield math.nan  # Zero has no phase.
            continue
        angle = math.degrees(math.atan2(y, x))
        if before is not None:
            turns += (before - angle > 180) - (before - angle < -180)
        before = angle
        yield angle + 360 * turns


OF: dict[str, Callable[[Column, Column], Any]] = {
    "real": lambda real, imag: real, "imag": lambda real, imag: imag, "mag": _magnitude, "db": _decibels, "phase": _phase}


def _pack(values: Any) -> str:
    return base64.b64encode(array.array("d", values).tobytes()).decode()


def _unpack(params: Record, key: str) -> float:
    """One double. The page sends it like the service does, so that no digit is lost."""
    try:
        data = base64.b64decode(check.text(params, key), validate=True)
        value, = array.array("d", data)
        return value
    except ValueError:
        raise ReaderError(INVALID_INPUT, f"{key} is no number", field=key) from None
