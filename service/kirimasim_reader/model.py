"""What a reader returns: the summary of a run, its views and the details of its items."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Any

from .paths import FileBytes


def parent_instance(name: str) -> str | None:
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


STATES = ("reached", "missed", "unmeasured")
_STATE = {"covered": "reached", "executed": "reached", "below": "missed", "partial": "missed", "zero": "missed",
          "unmeasured": "unmeasured", "default": None}  # A default bin is no goal.
_SCAN = {"HIT": "reached", "MISS": "missed", "NO_ATTEMPT": "missed"}


def state(row: dict[str, Any]) -> str | None:
    """Whether a measurement, a point of a UNR plan or all points of an instance were reached."""
    if "scan" in row:
        return _SCAN.get(row["scan"], "unmeasured")
    if "counts" in row:
        tallies = row["counts"].values()  # Outcomes and states of an FSM too, since the lists below show them.
        return "missed" if any(t[1] for t in tallies) else "reached" if any(t[0] for t in tallies) else "unmeasured"
    if "status" in row:
        return _STATE[row["status"]]
    hits = row.get("successes", row.get("matches"))
    return "unmeasured" if hits is None else "missed" if hits == "0" else "reached"


@dataclass(frozen=True)
class Source:
    """A file read when the run was opened, checked again before its evidence is used (RUN-05)."""

    rel: str
    sha256: str
    info: os.stat_result = field(compare=False, repr=False)
    execution_record: bool = False  # Keep the no-link and size rules in linked result views too.

    @classmethod
    def from_file(cls, file: FileBytes, *, execution_record: bool = False) -> Source:
        return cls(file.rel, file.sha256, file.info, execution_record)


@dataclass(slots=True)
class Item:
    row: dict[str, Any]
    """The fields of the item in ``results.list``, without ``itemId``."""
    detail: dict[str, Any]
    """The fields of ``results.detail``, without ``runId`` and ``itemId``."""
    evidence: tuple[str, ...] = ()
    """Keys of ``detail`` that hold evidence, withheld when the inputs have changed."""


@dataclass(frozen=True, slots=True)
class SourceTable:
    """The file names that one coverage file gives to its file numbers (MAP-01)."""

    names: tuple[str, ...]
    repeated: frozenset[str]
    """Names of more than one entry. They do not identify a file."""

    verified: bool
    """The coverage bytes match the SHA-256 in the simulation result."""


@dataclass
class Opened:
    kind: str
    summary: dict[str, Any]
    views: dict[str, list[Item]]
    warnings: list[dict[str, Any]] = field(default_factory=list)
    sources: list[Source] = field(default_factory=list)
    aliases: dict[str, str] = field(default_factory=dict)
    """Original root-relative reference -> resolved path, when a link was followed."""

    children: dict[str, list[int]] = field(default_factory=dict)
    """Design only. Full parent path (or empty for roots) to file-order instance indices."""

    source_blocks: dict[str, tuple[int, tuple[bytes, ...]]] = field(default_factory=dict)
    """Sizes and block hashes of requested RTL previews, shared by items in this run."""

    source_tables: dict[str, SourceTable] = field(default_factory=dict)
    """Coverage file -> its source names. Rows keep only the published file number."""

    error_places: list[dict[str, Any]] = field(default_factory=list)
    """Full first messages for simulation places. Only short previews go in the summary."""

    checked_inputs: dict[str, str] = field(default_factory=dict)
    """SHA-256 by path of the inputs that a reported position may open. Empty without an exact run record."""

    without_line_directive: set[str] = field(default_factory=set)
    """Checked inputs already searched for a `line directive, at the recorded SHA-256."""

    searched_includes: set[str] = field(default_factory=set)
    """Files included by them, searched without a recorded SHA-256."""

    missing_inputs: tuple[str, ...] = ()
    """Earlier header candidates that must remain absent for a saved lint report."""

    lint_waiver: tuple[str, str] | None = None
    """Policy path and the earliest inclusive UTC expiry among applied waivers."""

    @property
    def total(self) -> int:
        """The items of the result. The list of instances only sums the others up."""
        return sum(len(items) for view, items in self.views.items() if view != "instances")

    def locate(self, item: Item) -> dict[str, Any]:
        """MAP-01: name the file of a coverage row from its own table, and offer only a checked input."""
        table = self.source_tables.get(item.row.get("file", "")) if self.source_tables else None
        if table is None or "source" not in item.row:
            return {}
        number, line, column = item.row["source"]
        name = table.names[number]
        out: dict[str, Any] = {"sourceFile": name}
        if name in table.repeated:
            out["sourceRepeated"] = True
        elif table.verified and name in self.checked_inputs and line:
            target = out["coverageSource"] = {"path": name, "line": str(line), "sha256": self.checked_inputs[name]}
            if column:
                target["column"] = str(column)
        return out
