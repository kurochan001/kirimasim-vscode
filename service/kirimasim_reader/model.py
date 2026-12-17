"""What a reader returns: the summary of a run, its views and the details of its items."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Any

from .paths import FileBytes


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

    @property
    def total(self) -> int:
        return sum(len(items) for items in self.views.values())
