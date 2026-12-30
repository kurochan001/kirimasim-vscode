"""Optional error_places in kirimasim.result/1 (CLI §2.8, #471). Never infer places from a log."""

from __future__ import annotations

import re
from typing import Any

from . import check as c
from .errors import INVALID_INPUT, STALE_REFERENCE, ReaderError

Record = dict[str, Any]
LIMIT = 100
CHUNK = 64 * 1024


def _positive(row: Record, key: str, field: str) -> str:
    number = c.counter(row, key, field)
    if number == "0":
        raise c.inconsistent(c.join(field, key), "expected a positive integer")
    return number


def _read(row: Record, field: str) -> Record:
    kind = c.text(row, "kind", field)
    if kind not in ("error", "fatal", "runtime"):
        raise c.inconsistent(field + ".kind", "unknown simulation error kind")
    out = {"kind": kind, "message": c.text(row, "message", field, empty=True),
           "count": _positive(row, "count", field)}
    for key in ("file", "scope"):
        if key in row:
            out[key] = c.text(row, key, field)
            if "\0" in out[key] or len(out[key]) > 16384:
                raise c.inconsistent(field + "." + key, "invalid file or scope")
    for key in ("line", "column"):
        if key in row:
            out[key] = _positive(row, key, field)
    if "time" in row:
        where = field + ".time"
        value = c.obj(row["time"], where)
        time = {key: c.text(value, key, where) for key in ("steps", "precision", "text")}
        if (not re.fullmatch(r"[0-9]{1,20}", time["steps"]) or int(time["steps"]) > c.U64_MAX
                or not re.fullmatch(r"10{0,2}[munpf]?s", time["precision"]) or len(time["text"]) > 128):
            raise c.inconsistent(where, "invalid simulation time")
        out["time"] = time
    return out


def read(doc: Record, digest: str) -> tuple[Record, list[Record]]:
    """Bound the summary independently of the full messages, which are fetched one place at a time."""
    if "error_places" not in doc and "error_reports_omitted" not in doc:
        return {"state": "missing"}, []
    try:
        rows = c.array(doc, "error_places")
        if len(rows) > LIMIT or doc.get("stage") != "simulation":
            raise c.inconsistent("error_places", "expected at most 100 simulation error places")
        places = []
        for i, row in enumerate(rows):
            field = f"error_places[{i}]"
            places.append(_read(c.obj(row, field), field))
        keys = {tuple(row.get(k) for k in ("kind", "file", "line", "column", "scope")) for row in places}
        if len(keys) != len(rows):
            raise c.inconsistent("error_places", "a place is listed more than once")
        omitted = c.counter(doc, "error_reports_omitted", optional=True) or "0"
    except ReaderError as exc:
        return {"state": "invalid", "field": exc.field}, []
    previews = []
    for place in places:
        preview = {key: value if len(value) <= 220 else value[:219] + "…"
                   for key, value in place.items() if key != "time"}
        if "time" in place:
            preview["time"] = place["time"]["text"]
        previews.append(preview)
    return {"state": "ok", "rows": previews, "sha256": digest, "omitted": omitted}, places


def select(places: list[Record], digest: str, ref: Record) -> Record:
    if c.text(ref, "sha256", "place") != digest:
        raise ReaderError(STALE_REFERENCE, "the simulation result changed, reopen the list of error places")
    index = c.integer(ref, "index", "place")
    if not 0 <= index < len(places):
        raise ReaderError(INVALID_INPUT, "unknown error place", field="place.index")
    return places[index]


def detail(place: Record, params: Record) -> Record:
    """Character offsets, even for a multi-byte first message. Each reply fits a default IPC frame."""
    offset = c.integer(params, "offset", optional=True)
    offset = 0 if offset is None else offset
    text = place["message"]
    if offset < 0 or offset % CHUNK or (offset and offset >= len(text)):
        raise ReaderError(INVALID_INPUT, "invalid message offset", field="offset")
    end = offset + CHUNK
    return {**place, "message": text[offset:end], "next": end if end < len(text) else None}
