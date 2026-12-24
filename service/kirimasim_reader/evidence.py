"""What a row of kirimasim-regress holds beside its verdict (IO-06).

The publisher judged every value, and the reader keeps its statuses as they are. The verdict of
a row does not depend on these fields, so one that cannot be read is left out with a note.
"""

from __future__ import annotations

import os
import re
from typing import Any, Callable

from . import check as c, strictjson
from .errors import LIMIT_EXCEEDED, ReaderError
from .paths import is_child_path

Record = dict[str, Any]
# An attempt stays below the frame limit however many values its runner recorded.
MAX_ENTRIES = 500
MAX_BYTES = 256 * 1024
MAX_FIELD_BYTES = 64 * 1024
LIMITS = ("min", "max", "target", "tolerance")
WAVEFORMS = (".vcd", ".fst", ".ghw")
# The known forms of a position in the text of a first error. Any other text gives none.
UVM_POSITION = re.compile(r"\bUVM_(?:ERROR|FATAL) (\S+)\(([1-9][0-9]{0,8})\) @ ")
LINE_POSITION = re.compile(r"\s*([^\s:]*[A-Za-z][^\s:]*):([1-9][0-9]{0,8})(?::[0-9]+)?: ")


def _size(value: Any) -> int:
    return len(strictjson.dumps(value).encode("utf-8"))


def _small(value: Any, field: str) -> Any:
    if _size(value) > MAX_FIELD_BYTES:
        raise ReaderError(LIMIT_EXCEEDED, f"{field} is too large to show", field=field)
    return value


def _nullable(data: Record, key: str, prefix: str) -> str | None:
    return None if c.member(data, key, prefix) is None else c.text(data, key, prefix)


def _text(row: Record, field: str) -> str:
    return _small(c.text(row, field), field)


def _digest(row: Record, field: str) -> str:
    return c.digest(row, field)


def _params(row: Record, field: str) -> Record:
    """Each value as text, so that no number is rounded on its way to the extension."""
    out = {}
    for name, value in c.obj(row[field], field).items():
        if value is not None and not isinstance(value, (str, int, float)):
            raise c.wrong_type(c.join(field, name), "a scalar", value)
        out[name] = value if isinstance(value, str) else strictjson.dumps(value)
    return _small(out, field)


def _inputs(row: Record, field: str) -> Record:
    out = {}
    for kind, value in c.obj(row[field], field).items():
        at = c.join(field, kind)
        found = c.obj(value, at)
        out[kind] = {"path": c.text(found, "path", at), "sha256": c.digest(found, "sha256", at)}
    return _small(out, field)


def _fit(entries: list[Record], verdict: str) -> Record:
    """The entries that fit, in the order of the file. One that failed never gives way to one that passed."""
    order = sorted(range(len(entries)), key=lambda index: entries[index][verdict] not in ("fail", "error"))
    room = MAX_BYTES
    kept = set()
    for index in order[:MAX_ENTRIES]:
        room -= _size(entries[index])
        if room < 0:
            break
        kept.add(index)
    out: Record = {"observations": [entry for index, entry in enumerate(entries) if index in kept]}
    if len(kept) < len(entries):
        out["omitted"] = len(entries) - len(kept)
    return out


def _manifest(data: Record, field: str) -> Record:
    return _small({"manifest": c.text(data, "manifest", field), "error": c.text(data, "error", field, empty=True)}, field)


def _observations(data: Record, field: str) -> list[tuple[Record, str, Record | None]]:
    out = []
    for index, value in enumerate(c.array(data, "observations", field)):
        at = f"{field}.observations[{index}]"
        row = c.obj(value, at)
        rule = c.member(row, "rule", at)
        out.append((row, at, None if rule is None else c.obj(rule, at + ".rule")))
    return out


def _measurements(row: Record, field: str) -> Record:
    data = c.obj(row[field], field)
    entries = []
    for value, at, rule in _observations(data, field):
        entry = {"name": c.text(value, "name", at), "unit": _nullable(value, "unit", at),
                 "value": _nullable(value, "value", at), "status": c.text(value, "status", at),
                 "detail": c.text(value, "detail", at, empty=True)}
        if rule is not None:
            entry["rule"] = {"unit": c.text(rule, "unit", at + ".rule"),
                             **{key: c.text(rule, key, at + ".rule") for key in LIMITS if key in rule}}
        entries.append(entry)
    return {**_manifest(data, field), **_fit(entries, "status")}


def _formal(row: Record, field: str) -> Record:
    data = c.obj(row[field], field)
    tools = []
    for index, value in enumerate(c.array(data, "tools", field)):
        at = f"{field}.tools[{index}]"
        tool = c.obj(value, at)
        tools.append({"name": c.text(tool, "name", at), "version": c.text(tool, "version", at, empty=True)})
    entries = []
    for value, at, rule in _observations(data, field):
        seconds = c.member(value, "seconds", at)
        if seconds is not None and (isinstance(seconds, bool) or not isinstance(seconds, (int, float))):
            raise c.wrong_type(at + ".seconds", "a number", seconds)
        entry = {"name": c.text(value, "name", at), "verdict": c.text(value, "verdict", at),
                 "detail": c.text(value, "detail", at, empty=True),
                 **{key: _nullable(value, key, at) for key in ("kind", "mode", "status", "engine", "trace")},
                 "depth": c.counter(value, "depth", at, nullable=True),
                 "seconds": None if seconds is None else strictjson.dumps(seconds),
                 "replay": None if c.member(value, "replay", at) is None else c.strings(value, "replay", at)}
        if rule is not None:
            entry["rule"] = {"expect": c.strings(rule, "expect", at + ".rule")}
            if "min_depth" in rule:
                entry["rule"]["min_depth"] = c.counter(rule, "min_depth", at + ".rule")
        entries.append(entry)
    return {**_manifest(data, field), "tools": _small(tools, field), **_fit(entries, "verdict")}


def _simulator_error(row: Record, field: str) -> Record:
    """The first error of the simulator, which a runner's own message can hide."""
    data = c.obj(row[field], field)
    out: Record = {"message": c.text(data, "message", field)}
    out |= {key: c.text(data, key, field) for key in ("kind", "scope", "file") if key in data}
    if "line" in data:
        out["line"] = c.counter(data, "line", field)
    if "time" in data:
        time = c.obj(data["time"], field + ".time")
        out["time"] = {key: c.text(time, key, field + ".time") for key in ("steps", "precision", "text")}
    return _small(out, field)


def position(detail: Record) -> tuple[str, str] | None:
    """The file and line of the first error, by the order of kirimasim-regress triage."""
    message, error = detail["first_error"], detail.get("simulator_error")
    if found := LINE_POSITION.match(message):
        return found[1], found[2]
    if error:
        return (error["file"], error["line"]) if "file" in error and error.get("line", "0") != "0" else None
    found = UVM_POSITION.search(message)
    return (found[1], found[2]) if found else None


FIELDS: dict[str, Callable[[Record, str], Any]] = {
    "start": _text, "end": _text, "simulator": _text, "simulator_version": _text, "design_fingerprint": _digest,
    "experiment_error": _text, "params": _params, "inputs": _inputs, "waveform": _text,
    "measurements": _measurements, "formal": _formal, "simulator_error": _simulator_error,
}


def fields(row: Record) -> tuple[Record, list[str]]:
    """The fields that are there, and the names of those that cannot be shown."""
    found: Record = {}
    omitted = []
    for field, read in FIELDS.items():
        if row.get(field) is None:
            continue
        try:
            value = read(row, field)
        except ReaderError:
            omitted.append(field)
        else:
            if value != {}:
                found[field] = value
    return found, omitted


def waveforms(directory: str, detail: Record) -> list[Record]:
    """Recorded waveforms inside the attempt's own directory. Nothing records their contents."""
    named = [(detail.get("waveform"), None)]
    # A runner names its files from the directory that kirimasim-regress gave it.
    named += [(f"{directory}/out/{check['trace']}" if check["trace"] else None, check["name"])
              for check in detail.get("formal", {}).get("observations", [])]
    return [{"path": path} if check is None else {"path": path, "check": check} for path, check in named
            if path and is_child_path(path) and path.startswith(directory + "/")
            and os.path.splitext(path)[1].lower() in WAVEFORMS]
