"""Strict JSON for external input (IO-01).

Rejected: invalid UTF-8, a byte order mark, duplicate keys, ``NaN`` and ``Infinity``,
numbers that overflow to infinity, nesting deeper than the limit, and broken JSON.
Integer checks never accept ``True`` or ``False``, which are ``int`` in Python.
"""

from __future__ import annotations

import json
import math
from typing import Any

from .errors import INVALID_INPUT, LIMIT_EXCEEDED, ReaderError

DEFAULT_MAX_DEPTH = 64
U64_MAX = 2**64 - 1


class _Duplicate(ValueError):
    pass


def _pairs(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for key, value in pairs:
        if key in out:
            raise _Duplicate(key)
        out[key] = value
    return out


def _constant(name: str) -> Any:
    raise ValueError(f"{name} is not allowed")


def _float(text: str) -> float:
    value = float(text)
    if not math.isfinite(value):
        raise ValueError(f"{text} is out of range")
    return value


def _depth(text: str, limit: int) -> None:
    depth = 0
    in_string = False
    escaped = False
    for ch in text:
        if in_string:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
        elif ch == '"':
            in_string = True
        elif ch in "[{":
            depth += 1
            if depth > limit:
                raise ReaderError(
                    LIMIT_EXCEEDED,
                    f"JSON is nested deeper than {limit} levels",
                    limit=limit,
                    retry="Check that the file is the expected output; the limit is fixed for this service",
                )
        elif ch in "]}":
            depth -= 1


def loads(data: bytes, *, max_depth: int = DEFAULT_MAX_DEPTH) -> Any:
    """Parse ``data`` or raise ``ReaderError`` with code INVALID_INPUT or LIMIT_EXCEEDED."""
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ReaderError(INVALID_INPUT, f"not UTF-8 at byte {exc.start}") from None
    if text.startswith("﻿"):
        raise ReaderError(INVALID_INPUT, "a byte order mark is not allowed")
    _depth(text, max_depth)
    try:
        return json.loads(text, object_pairs_hook=_pairs, parse_constant=_constant, parse_float=_float)
    except _Duplicate as exc:
        raise ReaderError(INVALID_INPUT, f"duplicate key {exc.args[0]!r}", field=str(exc.args[0])) from None
    except json.JSONDecodeError as exc:
        raise ReaderError(INVALID_INPUT, f"broken JSON at line {exc.lineno} column {exc.colno}: {exc.msg}") from None
    except (ValueError, RecursionError) as exc:
        raise ReaderError(INVALID_INPUT, f"unacceptable JSON value: {exc}") from None


def dumps(value: Any) -> str:
    """Compact JSON for one line of the protocol."""
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def is_int(value: Any) -> bool:
    return type(value) is int


def is_u64(value: Any) -> bool:
    return is_int(value) and 0 <= value <= U64_MAX


def type_name(value: Any) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "Boolean"
    if isinstance(value, int):
        return "integer"
    if isinstance(value, float):
        return "number with a fraction"
    if isinstance(value, str):
        return "string"
    if isinstance(value, list):
        return "array"
    return "object"
