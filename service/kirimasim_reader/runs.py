"""Open runs, their pages and cursors for one connection (IPC-01).

``runId``, ``itemId`` and cursors are valid only within the connection that made them.
A cursor is bound to its run, view, filter and order; any other use is a stale reference
and never falls back to the first page of other data.
"""

from __future__ import annotations

import itertools
import secrets
from array import array
from dataclasses import dataclass, field
from typing import Any

from .errors import INVALID_INPUT, STALE_REFERENCE, ReaderError
from .model import Item, Opened

DEFAULT_LIMIT = 100
MAX_LIMIT = 500
FILTER_KEYS = ("kind", "status", "instance", "part", "item", "test", "seed", "attempt", "group", "change")
Filter = tuple[tuple[str, str], ...]


def _instance(name: str) -> str | None:
    """Exact parent path. Dots in an escaped SV identifier belong to the identifier."""
    if "\\" not in name:
        return name.rpartition(".")[0] or None
    last = -1
    escaped = False
    for i, char in enumerate(name):
        if escaped:
            escaped = not char.isspace()
        elif char == "\\" and i == last + 1:
            escaped = True
        elif char == ".":
            last = i
    return name[:last] if last > 0 else None


def _matches(row: dict[str, Any], filt: Filter) -> bool:
    for key, value in filt:
        if key == "instance":
            # Accept the published path verbatim as well as the UI spelling
            # without the final space that terminates an escaped identifier.
            actual = row["instance"] if "instance" in row else _instance(row["name"])
            if actual is not None and actual != value:
                actual = actual.rstrip()
        else:
            actual = row.get(key)
            if key == "seed" and actual is None and "seed" in row:
                actual = ""  # An unseeded attempt. The name of a seed is never empty.
        if actual != value:
            return False
    return True


@dataclass(frozen=True, slots=True)
class Cursor:
    view: str
    filter: Filter
    order: str
    offset: int


@dataclass
class Run:
    run_id: str
    opened: Opened
    # Cache at most the current selection of each view. Cursors remain independent.
    selections: dict[str, tuple[Filter, array]] = field(default_factory=dict)
    cursors: dict[str, Cursor] = field(default_factory=dict)
    tokens: dict[Cursor, str] = field(default_factory=dict)

    def token(self, cursor: Cursor) -> str:
        # Repeated first pages and retries need only one token per continuation.
        # Random names keep old tokens invalid even if a new connection reuses r1.
        if cursor not in self.tokens:
            name = "c" + secrets.token_hex(16)
            self.cursors[name] = cursor
            self.tokens[cursor] = name
        return self.tokens[cursor]

    def indices(self, view: str, filt: Filter) -> range | array:
        items = self.opened.views[view]
        if not filt:
            return range(len(items))
        cached = self.selections.get(view)
        if cached is None or cached[0] != filt:
            indices = array("Q", (i for i, item in enumerate(items) if _matches(item.row, filt)))
            self.selections[view] = (filt, indices)
            return indices
        return cached[1]

    def first_id(self, view: str) -> int:
        number = 1
        for key, items in self.opened.views.items():
            if key == view:
                return number
            number += len(items)
        raise KeyError(view)


class Store:
    def __init__(self) -> None:
        self.runs: dict[str, Run] = {}
        self._run_ids = itertools.count(1)

    def add(self, opened: Opened) -> Run:
        run_id = f"r{next(self._run_ids)}"
        run = Run(run_id, opened)
        self.runs[run_id] = run
        return run

    def get(self, run_id: Any) -> Run:
        if not isinstance(run_id, str) or not run_id:
            raise ReaderError(INVALID_INPUT, "runId must be a non-empty string", field="runId")
        run = self.runs.get(run_id)
        if run is None:
            raise ReaderError(STALE_REFERENCE, f"run {run_id} is not open in this connection", field="runId",
                              retryable=True)
        return run

    def close(self, run_id: Any) -> None:
        run = self.get(run_id)
        del self.runs[run.run_id]

    def page(self, params: dict[str, Any]) -> dict[str, Any]:
        run = self.get(params.get("runId"))
        view = params.get("view")
        if not isinstance(view, str) or view not in run.opened.views:
            known = ", ".join(sorted(run.opened.views))
            raise ReaderError(INVALID_INPUT, f"view {view!r} is not a view of this run ({known})", field="view")
        raw_filter = params.get("filter", {})
        if not isinstance(raw_filter, dict):
            raise ReaderError(INVALID_INPUT, "filter must be an object", field="filter")
        for key, value in raw_filter.items():
            if key == "parent" and view == "design" and len(raw_filter) == 1 and isinstance(value, str):
                continue
            if key not in FILTER_KEYS or (key == "instance" and view not in ("coverage", "unr", "bins", "code", "toggle")):
                raise ReaderError(INVALID_INPUT, f"filter.{key} is not supported for {view}", field=f"filter.{key}")
            if not isinstance(value, str) or (key == "instance" and not value.strip()):
                raise ReaderError(INVALID_INPUT, f"invalid filter.{key}", field=f"filter.{key}")
        filt = tuple(sorted(raw_filter.items()))
        limit = params.get("limit", DEFAULT_LIMIT)
        if type(limit) is not int or not 1 <= limit <= MAX_LIMIT:
            raise ReaderError(INVALID_INPUT, f"limit must be an integer from 1 to {MAX_LIMIT}", field="limit")
        order = "file"
        offset = 0
        if "cursor" in params and params["cursor"] is not None:
            name = params["cursor"]
            cursor = run.cursors.get(name) if isinstance(name, str) else None
            if cursor is None:
                raise ReaderError(STALE_REFERENCE, f"cursor {name!r} is not valid for this run", field="cursor",
                                  retryable=True)
            if (cursor.view, cursor.filter, cursor.order) != (view, filt, order):
                raise ReaderError(STALE_REFERENCE, f"cursor {name} was made for other conditions", field="cursor",
                                  retryable=True)
            offset = cursor.offset

        items: list[Item] = run.opened.views[view]
        if "parent" in raw_filter:
            parent = raw_filter["parent"]
            path = self.item(run, parent).row["name"] if parent else ""
            matched = run.opened.children.get(path, [])
        else:
            matched = run.indices(view, filt)
        first_id = run.first_id(view)
        chunk = matched[offset: offset + limit]
        nxt = None
        if offset + limit < len(matched):
            nxt = run.token(Cursor(view, filt, order, offset + limit))
        return {
            "runId": run.run_id,
            "total": len(items),
            "matched": len(matched),
            "items": [{"itemId": f"p{first_id + i}", **items[i].row, **run.opened.locate(items[i])} for i in chunk],
            "next": nxt,
        }

    def item(self, run: Run, item_id: Any) -> Item:
        # Derive the ordinal on demand instead of storing an ID string and map entry per row.
        if (isinstance(item_id, str) and 2 <= len(item_id) <= 20 and item_id.startswith("p")
                and item_id[1] != "0" and item_id.isascii() and item_id[1:].isdigit()):
            index = int(item_id[1:]) - 1
            for items in run.opened.views.values():
                if index < len(items):
                    return items[index]
                index -= len(items)
        raise ReaderError(STALE_REFERENCE, f"item {item_id!r} is not in run {run.run_id}", field="itemId",
                          retryable=True)
