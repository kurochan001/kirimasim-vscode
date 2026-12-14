"""Open runs, their pages and cursors for one connection (IPC-01).

``runId``, ``itemId`` and cursors are valid only within the connection that made them.
A cursor is bound to its run, view, filter and order; any other use is a stale reference
and never falls back to the first page of other data.
"""

from __future__ import annotations

import itertools
import secrets
from dataclasses import dataclass
from typing import Any

from .errors import INVALID_INPUT, STALE_REFERENCE, ReaderError
from .model import Item, Opened

DEFAULT_LIMIT = 100
MAX_LIMIT = 500
FILTER_KEYS = ("kind", "status")


@dataclass
class Run:
    run_id: str
    opened: Opened
    item_ids: dict[str, tuple[str, int]]
    """itemId -> (view, index)"""
    ids_by_view: dict[str, list[str]]


@dataclass(frozen=True)
class Cursor:
    run_id: str
    view: str
    filter: tuple[tuple[str, str], ...]
    order: str
    offset: int


class Store:
    def __init__(self) -> None:
        self.runs: dict[str, Run] = {}
        self.cursors: dict[str, Cursor] = {}
        self._run_ids = itertools.count(1)

    def add(self, opened: Opened) -> Run:
        run_id = f"r{next(self._run_ids)}"
        item_ids: dict[str, tuple[str, int]] = {}
        ids_by_view: dict[str, list[str]] = {}
        counter = itertools.count(1)
        for view, items in opened.views.items():
            ids = []
            for index in range(len(items)):
                item_id = f"p{next(counter)}"
                item_ids[item_id] = (view, index)
                ids.append(item_id)
            ids_by_view[view] = ids
        run = Run(run_id, opened, item_ids, ids_by_view)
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
        for name in [n for n, c in self.cursors.items() if c.run_id == run.run_id]:
            del self.cursors[name]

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
            if key not in FILTER_KEYS:
                raise ReaderError(INVALID_INPUT, f"filter.{key} is not supported (kind, status)", field=f"filter.{key}")
            if not isinstance(value, str):
                raise ReaderError(INVALID_INPUT, f"filter.{key} must be a string", field=f"filter.{key}")
        filt = tuple(sorted(raw_filter.items()))
        limit = params.get("limit", DEFAULT_LIMIT)
        if type(limit) is not int or not 1 <= limit <= MAX_LIMIT:
            raise ReaderError(INVALID_INPUT, f"limit must be an integer from 1 to {MAX_LIMIT}", field="limit")
        order = "file"
        offset = 0
        if "cursor" in params and params["cursor"] is not None:
            name = params["cursor"]
            cursor = self.cursors.get(name) if isinstance(name, str) else None
            if cursor is None:
                raise ReaderError(STALE_REFERENCE, f"cursor {name!r} is not valid in this connection", field="cursor",
                                  retryable=True)
            if (cursor.run_id, cursor.view, cursor.filter, cursor.order) != (run.run_id, view, filt, order):
                raise ReaderError(STALE_REFERENCE, f"cursor {name} was made for other conditions", field="cursor",
                                  retryable=True)
            offset = cursor.offset

        items: list[Item] = run.opened.views[view]
        ids = run.ids_by_view[view]
        matched = [(item_id, item) for item_id, item in zip(ids, items)
                   if all(item.row.get(k) == v for k, v in filt)]
        chunk = matched[offset: offset + limit]
        nxt = None
        if offset + limit < len(matched):
            # A new connection also starts at r1. Its first cursor must never
            # accept an old connection's first cursor under the same conditions.
            nxt = "c" + secrets.token_hex(16)
            self.cursors[nxt] = Cursor(run.run_id, view, filt, order, offset + limit)
        return {
            "runId": run.run_id,
            "total": len(items),
            "matched": len(matched),
            "items": [{"itemId": item_id, **item.row} for item_id, item in chunk],
            "next": nxt,
        }

    def item(self, run: Run, item_id: Any) -> Item:
        if not isinstance(item_id, str) or item_id not in run.item_ids:
            raise ReaderError(STALE_REFERENCE, f"item {item_id!r} is not in run {run.run_id}", field="itemId",
                              retryable=True)
        view, index = run.item_ids[item_id]
        return run.opened.views[view][index]
