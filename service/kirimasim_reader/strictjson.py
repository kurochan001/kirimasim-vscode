"""Strict JSON for external input (IO-01).

Rejected: invalid UTF-8, a byte order mark, duplicate keys, ``NaN`` and ``Infinity``,
numbers that overflow to infinity, nesting deeper than the limit, lone UTF-16 surrogates
in strings, and broken JSON.
Integer checks never accept ``True`` or ``False``, which are ``int`` in Python.
"""

from __future__ import annotations

import json
import math
import re
from typing import Any

from .errors import INVALID_INPUT, LIMIT_EXCEEDED, ReaderError

DEFAULT_MAX_DEPTH = 64
U64_MAX = 2**64 - 1


class _Duplicate(ValueError):
    pass


def _pairs(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    out = dict(pairs)
    if len(out) != len(pairs):
        seen: set[str] = set()
        for key, _ in pairs:
            if key in seen:
                raise _Duplicate(key)
            seen.add(key)
    return out


def _constant(name: str) -> Any:
    raise ValueError(f"{name} is not allowed")


def _float(text: str) -> float:
    value = float(text)
    if not math.isfinite(value):
        raise ValueError(f"{text} is out of range")
    return value


# json.loads joins escaped surrogate pairs, so any surrogate left in a string stands alone.
_LONE_SURROGATE = re.compile("[\ud800-\udfff]")
_SURROGATE_ESCAPE = re.compile(rb"\\u[dD][89a-fA-F]")
_CONTAINERS = {dict, list}


def _too_deep(limit: int) -> ReaderError:
    return ReaderError(
        LIMIT_EXCEEDED,
        f"JSON is nested deeper than {limit} levels",
        limit=limit,
        retry="Check that the file is the expected output; the limit is fixed for this service",
    )


def _check_depth(value: Any, limit: int) -> None:
    depth = 0
    level = [value] if type(value) in _CONTAINERS else []
    while level:
        depth += 1
        if depth > limit:
            raise _too_deep(limit)
        level = [item for parent in level for item in (parent.values() if type(parent) is dict else parent)
                 if type(item) in _CONTAINERS]


def _check_text(value: Any) -> None:
    """No lone surrogate. One such as ``"\\ud800"`` is not text and cannot be sent as UTF-8."""
    # Traverse one level at a time. A wide array should not allocate a stack entry per element.
    stack = [iter((value,))]
    while stack:
        for item in stack[-1]:
            if type(item) is str:
                if _LONE_SURROGATE.search(item):
                    raise ReaderError(INVALID_INPUT, "a string contains a lone UTF-16 surrogate")
            elif type(item) in _CONTAINERS:
                if type(item) is dict and any(map(_LONE_SURROGATE.search, item)):
                    raise ReaderError(INVALID_INPUT, "a string contains a lone UTF-16 surrogate")
                stack.append(iter(item.values() if type(item) is dict else item))
                break
        else:
            stack.pop()


def loads(data: bytes, *, max_depth: int = DEFAULT_MAX_DEPTH) -> Any:
    """Parse ``data`` or raise ``ReaderError`` with code INVALID_INPUT or LIMIT_EXCEEDED."""
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ReaderError(INVALID_INPUT, f"not UTF-8 at byte {exc.start}") from None
    if text.startswith("﻿"):
        raise ReaderError(INVALID_INPUT, "a byte order mark is not allowed")
    try:
        value = json.loads(text, object_pairs_hook=_pairs, parse_constant=_constant, parse_float=_float)
    except _Duplicate as exc:
        raise ReaderError(INVALID_INPUT, f"duplicate key {exc.args[0]!r}", field=str(exc.args[0])) from None
    except json.JSONDecodeError as exc:
        raise ReaderError(INVALID_INPUT, f"broken JSON at line {exc.lineno} column {exc.colno}: {exc.msg}") from None
    except RecursionError:
        raise _too_deep(max_depth) from None
    except ValueError as exc:
        raise ReaderError(INVALID_INPUT, f"unacceptable JSON value: {exc}") from None
    # Strict UTF-8 decoding already rejects surrogates. JSON escapes can introduce them.
    del text
    _check_depth(value, max_depth)
    if _SURROGATE_ESCAPE.search(data):
        _check_text(value)
    return value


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
