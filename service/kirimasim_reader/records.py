"""Read a V1 execution record. This module never imports or contacts the runner."""

from __future__ import annotations

import base64
import hashlib
import os
import re
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from . import check, strictjson
from .errors import INCOMPLETE, INVALID_INPUT, STALE_REFERENCE, ReaderError
from .model import Item, Opened, Source
from .paths import FileBytes, Root

Record = dict[str, Any]
LOG_LIMIT = 8 * 1024 * 1024
RECORD_LIMIT = 2 * 1024 * 1024
BLOCK = 512 * 1024  # Leave room for base64 and metadata in a 1 MiB frame.
LOCATION = re.compile(r"(runs/[0-9a-f]{32})(?:/(?:request|completion)\.json)?")
TERMINAL = ("finished", "cancelled", "failedToStart", "endUnconfirmed")


@dataclass(slots=True)
class LogItem(Item):
    blocks: tuple[bytes, ...] = ()


def _record(file: FileBytes) -> Record:
    try:
        return check.obj(strictjson.loads(file.data), "")
    except ReaderError as exc:
        raise exc.at(file.rel)


def _require(valid: bool, field: str) -> None:
    if not valid:
        raise check.inconsistent(field, f"inconsistent execution record ({field})")


def _hash(value: Any, field: str) -> str:
    _require(isinstance(value, str) and bool(re.fullmatch("[0-9a-f]{64}", value)), field)
    return value


def _timestamp(doc: Record, field: str) -> str:
    text = check.text(doc, field)
    try:
        _require(len(text) <= 40 and datetime.fromisoformat(text).tzinfo is not None, field)
    except ValueError:
        raise check.inconsistent(field, f"invalid timestamp in {field}") from None
    return text


def _request(doc: Record, directory: str) -> Record:
    """Only validated display fields and fixed output names leave the reader."""
    job = os.path.basename(directory)
    _require(doc.get("runId") == job and doc.get("output") == directory, "runId")
    kind = check.text(doc, "kind")
    top = check.text(doc, "top")
    _require(bool(re.fullmatch(r"[A-Za-z_][A-Za-z_0-9$]*", top)), "top")
    sources = check.obj(doc.get("sources"), "sources")
    _require(bool(sources), "sources")
    for path, digest in sources.items():
        _require(bool(path) and not os.path.isabs(path) and not path.startswith("~")
                 and not re.match(r"^[A-Za-z][A-Za-z0-9+.\-]*:", path)
                 and os.path.normpath(path) == path and not path.startswith("../")
                 and path not in (".", "..") and not any(ord(c) < 32 for c in path), "sources")
        _hash(digest, "sources")
    result = {"simulation": "result.json", "inspect": "design.json", "scan": "scan/manifest.json"}.get(kind)
    summary: Record = {"executionId": job, "directory": directory, "operation": kind, "top": top,
                       "started": _timestamp(doc, "started"), "sourcePaths": list(sources),
                       "executableSha256": _hash(doc.get("executableSha256"), "executableSha256")}
    if kind == "formal":
        backend = check.text(doc, "backend")
        depth = check.integer(doc, "depth")
        _require(backend in ("native", "informal") and 2 <= depth <= 256, "backend/depth")
        result = backend + "/report.json"
        summary.update(backend=backend, depth=depth)
    _require(result is not None and doc.get("result") == directory + "/" + result, "result")
    return summary


def _completion(doc: Record, summary: Record, request: FileBytes, expected: str) -> None:
    _require(doc.get("runId") == summary["executionId"] and doc.get("started") == summary["started"], "runId/started")
    if "requestSha256" in doc:
        _require(doc["requestSha256"] == request.sha256, "requestSha256")
    _require(check.integer(doc, "seq") > 0, "seq")
    state = check.text(doc, "state")
    _require(state in TERMINAL, "state")
    code = check.integer(doc, "exitCode", optional=True, nullable=True)
    _require(code is None or -(2**31) <= code < 2**31, "exitCode")
    reason = doc.get("stopReason")
    _require(reason in (None, "requested", "timeout"), "stopReason")
    if state in ("finished", "cancelled"):
        _require(code is not None and (state == "cancelled") == (reason is not None), "exitCode/stopReason")
    elif state == "failedToStart":
        _require(code is None and reason is None, "exitCode/stopReason")
    summary.update(state=state, ended=_timestamp(doc, "ended"), recordedExitCode=code, stopReason=reason)
    if "version" in doc:
        summary["version"] = check.text(doc, "version", empty=True)[:128]
    for key in ("inputMismatch", "exitMismatch"):
        if key in doc:
            summary[key] = check.boolean(doc, key)
    if "result" in doc or "resultSha256" in doc:
        _require(state == "finished" and not summary.get("inputMismatch") and doc.get("result") == expected, "result")
        summary["artifact"] = {"path": expected, "sha256": _hash(doc.get("resultSha256"), "resultSha256")}


def matches(record: Opened, result: Opened) -> bool:
    """Check that the typed result agrees with the recorded operation."""
    fields = record.summary
    kind = {"inspect": "design", "scan": "unr"}.get(fields["operation"], fields["operation"])
    if result.kind != kind or result.summary.get("result") != fields.get("artifact"):
        return False
    return kind != "formal" or all(result.summary[key] == fields[key] for key in ("backend", "top", "depth"))


def read(root: Root, directory: str) -> Opened:
    """A missing completion is not evidence of either a live job or an ended one."""
    base = os.path.join(root.real, directory)
    request = root.read(os.path.join(base, "request.json"), missing=INCOMPLETE, limit=RECORD_LIMIT)
    doc = _record(request)
    summary = _request(doc, directory)
    sources = [Source(request.rel, request.sha256)]
    warnings: list[Record] = []
    watches = [request.rel, directory + "/completion.json"]
    completion: Record = {}
    try:
        file = root.read(os.path.join(base, "completion.json"), missing=INCOMPLETE, limit=RECORD_LIMIT)
    except ReaderError as exc:
        if exc.code != INCOMPLETE:
            raise
        summary.update(state="endUnconfirmed", completionMissing=True)
    else:
        completion = _record(file)
        _completion(completion, summary, request, doc["result"])
        sources.append(Source(file.rel, file.sha256))
    inspection = summary["operation"] == "inspect"
    streams = ("stderr.log",) if inspection else ("stdout.log", "stderr.log")
    truncated = check.strings(completion, "truncated", optional=True) or []
    _require(set(truncated) <= set(streams) | ({"design.json"} if inspection else set()), "truncated")
    hashes = check.obj(completion.get("logSha256", {}), "logSha256")
    _require(set(hashes) <= set(streams), "logSha256")
    for name, digest in hashes.items():
        _hash(digest, "logSha256." + name)
    items: list[Item] = []
    for name in streams:
        path = directory + "/" + name
        watches.append(path)
        try:
            log = root.read(os.path.join(base, name), missing=INCOMPLETE, limit=LOG_LIMIT)
        except ReaderError as exc:
            if exc.code != INCOMPLETE or name in hashes:
                warnings.append({"code": "LOG_UNAVAILABLE", "message": f"{name} ({exc.code})"})
            continue
        if name in hashes and hashes[name] != log.sha256:
            warnings.append({"code": "LOG_CHANGED", "message": name})
            continue
        row = {"name": name, "size": len(log.data), "truncated": name in truncated,
               "verified": name in hashes, "sha256": log.sha256}
        data = memoryview(log.data)
        blocks = tuple(hashlib.sha256(data[i:i + BLOCK]).digest() for i in range(0, max(1, len(data)), BLOCK))
        items.append(LogItem(row=row, detail={"origin": log.rel, **row}, blocks=blocks))
        del data, log
    summary.update(observedExitCode=None, watchedPaths=watches, truncated=truncated,
                   streams=[{"itemId": f"p{i}", **item.row} for i, item in enumerate(items, 1)])
    return Opened("execution", summary, {"execution": items}, warnings=warnings, sources=sources)


def block(root: Root, item: Item, params: Record) -> Record:
    """A caller can choose only an item and a bounded block, never a filename."""
    offset = check.integer(params, "offset") if "offset" in params else 0
    size = item.row["size"]
    if offset < 0 or offset % BLOCK or offset >= max(1, size):
        raise ReaderError(INVALID_INPUT, "invalid log block offset", field="offset")
    path = item.detail["origin"]
    assert isinstance(item, LogItem)
    data = root.read_block(os.path.join(root.real, path), offset=offset, length=BLOCK, size=size)
    if hashlib.sha256(data).digest() != item.blocks[offset // BLOCK]:
        raise ReaderError(STALE_REFERENCE, "run log changed after opening", path=path)
    end = offset + len(data)
    return {"path": path, "size": size, "sha256": item.row["sha256"], "offset": offset,
            "next": end if end < size else None, "base64": base64.b64encode(data).decode("ascii")}
