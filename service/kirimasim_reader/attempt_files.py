"""The files of one attempt (IO-06): its logs, results of the simulator, waveforms and sources of reported errors.

A regression names only some of these files and records no hash of any. They are looked up on request, below
the directory of the attempt and without following a link. Nothing here can confirm what a file held at run time.
"""

from __future__ import annotations

import codecs
import os
import re
from typing import Any

from . import check as c, error_places, evidence, records, strictjson
from .errors import INCOMPLETE, INVALID_INPUT, REFUSED, STALE_REFERENCE, UNRESOLVED_SOURCE, ReaderError
from .model import Item, Opened
from .paths import FileBytes, Root
from .regression import Attempt, shared_directories

LOG = "output.log"
RESULT = "result.json"
RESULT_SCHEMA = "kirimasim.result/1"
LOG_PREVIEW_BYTES = 96 * 1024
RESULT_LIMIT = 4 * 1024 * 1024
# A runner can fill its directory. The names that are left out are reported.
MAX_FILES = 10_000
MAX_NAMES = 200
UNITS = {"fs": 1, "ps": 10**3, "ns": 10**6, "us": 10**9, "ms": 10**12, "s": 10**15}
TIMESCALE = re.compile(rb"\$timescale\s+(10{0,2})\s*([munpf]?s)\s+\$end")
UVM_TIME = re.compile(r"\bUVM_(?:ERROR|FATAL) (?:\S+\([0-9]+\) )?@ ([0-9]{1,30})(?:\.([0-9]{1,15}))? ?([munpf]?s)?: ")
Record = dict[str, Any]


def _directory(root: Root, item: Item) -> str:
    """The attempt's own directory, relative to the root. A shared one cannot say who wrote a file."""
    if not isinstance(item, Attempt) or not item.detail.get("directory"):
        raise ReaderError(INVALID_INPUT, "no output directory recorded for this attempt", field="directory")
    relative = item.row.get("logPath")
    if not relative or item.detail["directory"] in shared_directories(root, item.base, item.variants):
        raise ReaderError(REFUSED, "expected a unique attempt directory inside this regression", field="directory")
    return os.path.dirname(relative)


def _names(root: Root, directory: str) -> tuple[list[str], bool]:
    try:
        return root.names(os.path.join(root.real, directory), limit=MAX_FILES)
    except FileNotFoundError:
        raise ReaderError(INCOMPLETE, f"{directory} does not exist", path=directory, field="directory") from None
    except OSError as exc:
        raise ReaderError(REFUSED, f"{directory} cannot be opened: {exc.strerror}", path=directory, field="directory") from None


def _is_waveform(name: str) -> bool:
    return os.path.splitext(name)[1].lower() in evidence.WAVEFORMS


def _reruns(opened: Opened, item: Item) -> list[Item]:
    same = ("kind", "item", "test", "seed", "part")
    return [other for other in opened.views["regression"] if other is not item and other.row["wave"]
            and all(other.row.get(key) == item.row.get(key) for key in same)]


def _waveforms(root: Root, opened: Opened, item: Item) -> tuple[list[Record], bool]:
    """What the attempt recorded and what lies in its directory, then the same for its diagnostic reruns."""
    out = []
    partial = False
    for owner in (item, *_reruns(opened, item)):
        found = list(owner.detail.get("waveforms", ()))
        try:
            directory = _directory(root, owner)
            names, cut = _names(root, directory)
        except ReaderError:
            names, cut = [], False
        known = {entry["path"] for entry in found}
        found += [{"path": path} for name in names if _is_waveform(name)
                  and (path := f"{owner.detail['directory']}/{name}") not in known]
        partial |= cut
        out += found if owner is item else [entry | {"attempt": owner.row["attempt"]} for entry in found]
    return out[:MAX_NAMES], partial or len(out) > MAX_NAMES


def listing(root: Root, opened: Opened, item: Item) -> Record:
    """Names below the attempt's directory, except for the waveforms, which start at the regression."""
    names, partial = _names(root, _directory(root, item))
    logs = sorted((name for name in names if name.endswith(".log")), key=lambda name: (name != LOG, name))
    results = [name for name in names if os.path.basename(name) == RESULT]
    waveforms, cut = _waveforms(root, opened, item)
    out: Record = {"logs": logs[:MAX_NAMES], "results": results[:MAX_NAMES], "waveforms": waveforms}
    if partial or cut or max(len(logs), len(results)) > MAX_NAMES:
        out["partial"] = True
    return out


def preview_log(root: Root, item: Item, inputs: dict[str, os.stat_result], name: str = LOG) -> Record:
    """An explicit request can read only a log below the directory of this attempt."""
    directory = _directory(root, item)
    if name != LOG and (not name.endswith(".log") or name not in _names(root, directory)[0]):
        raise ReaderError(INVALID_INPUT, "unknown log of this attempt", field="name")
    relative = os.path.join(directory, name)

    def check_links(info: os.stat_result) -> None:
        if any(os.path.samestat(info, source) for source in inputs.values()):
            raise ReaderError(REFUSED, "the attempt log is a regression input", field=name,
                              path=relative, logConflict="input")
        for other in item.directories:
            if other != directory and root.matches_file(os.path.join(root.real, other, name), info):
                raise ReaderError(REFUSED, "multiple attempts refer to the same log file",
                                  field=name, path=relative, logConflict="attempt")

    # Open the original path component by component. Resolving a link first
    # could silently substitute the log of a different attempt in this run.
    data, truncated = root.read_prefix(os.path.join(root.real, relative), length=LOG_PREVIEW_BYTES,
                                       field=name, check_links=check_links)
    decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")
    preview = {"path": relative, "text": decoder.decode(data, final=not truncated), "truncated": truncated}
    if item.row.get("originalMissing"):
        preview["originalMissing"] = True
    return preview


def result_places(root: Root, item: Item, name: str) -> tuple[Record, list[Record]]:
    """Read only the selected result of this attempt. Its hash identifies this snapshot, not its origin."""
    directory = _directory(root, item)
    if os.path.basename(name) != RESULT or name not in _names(root, directory)[0]:
        raise ReaderError(INVALID_INPUT, "unknown simulation result of this attempt", field="result")
    file = root.read(os.path.join(root.real, directory, name), limit=RESULT_LIMIT)
    doc = c.obj(strictjson.loads(file.data, max_depth=64), "result")
    if doc.get("schema") != RESULT_SCHEMA:
        raise ReaderError(INVALID_INPUT, "expected a kirimasim result", field="schema")
    return error_places.read(doc, file.sha256)


def _bases(item: Attempt) -> list[str]:
    """From the directory in which a runner works up to the root, then the root of the plan, where scripts start.

    No record names the directory of the simulator. A rerun can lie outside the root of its plan.
    """
    directory = os.path.dirname(item.row["logPath"]) if "logPath" in item.row else item.base
    out = [os.path.join(directory, "out")]
    while out[-1] not in ("", "."):
        out.append(os.path.dirname(out[-1]))
    return out if item.plan_root is None else [*out, item.plan_root]


def _source_paths(root: Root, item: Item, place: Record | None) -> tuple[list[str], str]:
    """Every file inside the root that the name of the first error can mean."""
    found = evidence.position(item.detail) if place is None else (
        (place["file"], place["line"]) if "file" in place and "line" in place else None)
    if not isinstance(item, Attempt) or not found:
        raise ReaderError(UNRESOLVED_SOURCE, "the first error has no position in a known form")
    name, line = found
    outside = False
    paths: list[str] = []
    # An absolute name leaves no choice. Only its place in the root is used from here on.
    references = [root.rel(os.path.realpath(name))] if os.path.isabs(name) else [os.path.join(base, name) for base in _bases(item)]
    for reference in references:
        try:
            real = root.resolve(os.path.normpath(reference))
        except ReaderError:
            outside = True
            continue
        rel = root.rel(real)
        if rel not in paths and root.is_file(real):
            paths.append(rel)
    if not paths and outside:
        raise ReaderError(REFUSED, "the first error names a file outside the workspace folder", field="first_error")
    if not paths:
        raise ReaderError(UNRESOLVED_SOURCE, f"no file {name} between the attempt and the workspace folder", field="first_error")
    return paths, line


def _source(root: Root, path: str) -> FileBytes:
    source = root.read(os.path.join(root.real, path), preview=True)
    records.refuse_line_directive(root, path, source.data, set())
    return source


def sources(root: Root, item: Item, place: Record | None = None) -> list[Record]:
    """The files as they are now. The regression has no hash, so the line can have moved since the attempt."""
    paths, line = _source_paths(root, item, place)
    column = {"column": place["column"]} if place and "column" in place else {}
    return [{"path": path, "line": line, **column, "sha256": _source(root, path).sha256} for path in paths]


def source_block(root: Root, item: Item, params: Record, place: Record | None = None) -> Record:
    path = c.text(params, "path")
    paths, line = _source_paths(root, item, place)
    if path not in paths:
        raise ReaderError(INVALID_INPUT, "unknown source of this attempt", field="path")
    source = _source(root, path)
    offset = records.block_offset(params, len(source.data))
    column = {"column": place["column"]} if place and "column" in place else {}
    return {"line": line, **column, **records.encode_block(path, len(source.data), source.sha256, offset,
                                                 source.data[offset:offset + records.BLOCK])}


def _precision(value: Any) -> int | None:
    """A precision of kirimasim such as 1ps, in fs."""
    found = re.fullmatch(r"(10{0,2})([munpf]?s)", value) if isinstance(value, str) else None
    return int(found[1]) * UNITS[found[2]] if found else None


def _member(value: Any, *keys: str) -> Any:
    for key in keys:
        value = value.get(key) if isinstance(value, dict) else None
    return value


def _result(root: Root, directory: str, names: list[str]) -> Record:
    for name in names:
        try:
            file = root.read(os.path.join(root.real, directory, name), limit=RESULT_LIMIT)
            doc = strictjson.loads(file.data, max_depth=64)
        except ReaderError:
            continue
        if isinstance(doc, dict) and doc.get("schema") == RESULT_SCHEMA:
            return doc
    return {}


def _error_time(detail: Record, result: Record, precision: int | None) -> tuple[int, str] | None:
    """The first error in fs, from the simulator or else from the text of UVM.

    UVM prints %0t: steps of the precision, unless the testbench sets a unit. A unit in the text counts. A testbench
    that sets a unit without a suffix cannot be told from the first case.
    """
    own = detail.get("simulator_error") or (result.get("first_error") if result.get("exit_code") != 0 else None)
    steps, unit = _member(own, "time", "steps"), _precision(_member(own, "time", "precision"))
    if unit and isinstance(steps, str) and re.fullmatch("[0-9]{1,30}", steps):
        return int(steps) * unit, "simulator"
    if found := UVM_TIME.search(detail["first_error"]):
        whole, digits, suffix = found[1], found[2] or "", found[3]
        if suffix is None:
            return (int(whole) * precision, "uvm") if precision and not digits else None
        value, rest = divmod(int(whole + digits) * UNITS[suffix], 10 ** len(digits))
        return None if rest else (value, "uvm")
    return None


def _time_text(value: int) -> str:
    unit = max((name for name, size in UNITS.items() if value % size == 0), key=UNITS.__getitem__) if value else "fs"
    return f"{value // UNITS[unit]} {unit}"


def _vcd_scale(root: Root, path: str) -> int | None:
    if path.lower().endswith(".vcd"):
        head, _ = root.read_prefix(os.path.join(root.real, path), length=LOG_PREVIEW_BYTES,
                                   field="waveform", check_links=lambda _: None)
        if found := TIMESCALE.search(head):
            return int(found[1]) * UNITS[found[2].decode()]
    return None


def place_moment(place: Record, scale: int | None, attempt: str | None = None) -> Record | None:
    """An exact tick only. Never borrow the first error of a diagnostic rerun."""
    if "time" not in place:
        return None
    when = place["time"]
    value = int(when["steps"]) * _precision(when["precision"])
    out = {"time": _time_text(value), "by": "place"}
    if attempt is not None:
        out["attempt"] = attempt
    if scale and value % scale == 0 and value // scale < 1 << 64:
        out["tick"] = str(value // scale)
    return out


def simulation_moment(root: Root, path: str, place: Record) -> Record | None:
    # kirimasim uses the simulation precision for its FST writer. A VCD names its unit in the header.
    scale = (_precision(_member(place, "time", "precision")) if path.lower().endswith(".fst")
             else _vcd_scale(root, path))
    return place_moment(place, scale)


def _moment(root: Root, opened: Opened, item: Item, owner: Item, path: str, place: Record | None) -> Record | None:
    """The time of the first error as a tick of this waveform, or None when either is not known for certain."""
    directory = _directory(root, owner)
    name = os.path.relpath(path, owner.detail["directory"])
    beside = os.path.join(os.path.dirname(name), RESULT)
    names = list(dict.fromkeys((beside, RESULT, "out/" + RESULT)))
    result = _result(root, directory, names)
    precision = _precision(_member(result, "end", "time", "precision")) or _precision(_member(result, "first_error", "time", "precision"))
    scale = _vcd_scale(root, os.path.join(directory, name))
    listed = _member(result, "files", "waveforms")
    if (scale is None and (place is None or name.lower().endswith(".fst")) and isinstance(listed, list)
            and os.path.basename(name) in [os.path.basename(str(entry)) for entry in listed]):
        scale = precision
    if place is not None:
        return place_moment(place, scale, item.row["attempt"])
    # A diagnostic rerun has the seed of its original, so the original can give the time if the rerun reported nothing.
    originals = [] if not owner.row["wave"] else [other for other in opened.views["regression"] if not other.row["wave"]
                 and all(other.row.get(key) == owner.row.get(key) for key in ("kind", "item", "test", "seed", "part"))]
    for other in (owner, *originals):
        try:
            own = result if other is owner else _result(root, _directory(root, other), names)
        except ReaderError:
            continue
        if when := _error_time(other.detail, own, precision or scale):
            value, by = when
            out = {"time": _time_text(value), "by": by, "attempt": other.row["attempt"]}
            if scale and value % scale == 0 and value // scale < 1 << 64:
                out["tick"] = str(value // scale)
            return out
    return None


def waveform(root: Root, opened: Opened, item: Item, path: str, place: Record | None = None) -> tuple[str, Record | None]:
    """A waveform of this attempt or of its diagnostic rerun, with the time of the first error if it is known."""
    entries, _ = _waveforms(root, opened, item)
    entry = next((entry for entry in entries if entry["path"] == path), None)
    if entry is None:
        raise ReaderError(INVALID_INPUT, "unknown waveform of this attempt", field="path")
    owner = item if "attempt" not in entry else next(
        other for other in _reruns(opened, item) if other.row["attempt"] == entry["attempt"])
    _directory(root, owner)
    try:
        focus = _moment(root, opened, item, owner, path, place)
    except ReaderError as exc:
        if exc.code == STALE_REFERENCE:
            raise
        focus = None
    return os.path.normpath(os.path.join(owner.base, path)), focus
