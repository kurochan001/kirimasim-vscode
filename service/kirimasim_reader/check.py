"""Field checks shared by the readers. Each failure names the field at fault (IO-01).

A file can hold millions of fields. The checks therefore accept a usual value first, and build the name
of the field only for a failure.
"""

from __future__ import annotations

import re
from typing import Any

from .errors import INTEGRITY_ERROR, INVALID_INPUT, ReaderError
from .strictjson import U64_MAX, is_int, is_u64, type_name

_ABSENT = object()


def join(prefix: str, key: str | int) -> str:
    if isinstance(key, int):
        return f"{prefix}[{key}]"
    return f"{prefix}.{key}" if prefix else key


def wrong_type(field: str, expected: str, value: Any) -> ReaderError:
    return ReaderError(INVALID_INPUT, f"{field} must be {expected}, not {type_name(value)}", field=field)


def obj(value: Any, field: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise wrong_type(field or "the document", "an object", value)
    return value


def member(o: dict[str, Any], key: str, prefix: str = "") -> Any:
    value = o.get(key, _ABSENT)
    if value is _ABSENT:
        field = join(prefix, key)
        raise ReaderError(INVALID_INPUT, f"{field} is missing", field=field)
    return value


def text(o: dict[str, Any], key: str, prefix: str = "", *, optional: bool = False, empty: bool = False) -> Any:
    value = o.get(key)
    if type(value) is str and value:
        return value
    if optional and key not in o:
        return None
    value = member(o, key, prefix)
    if not isinstance(value, str):
        raise wrong_type(join(prefix, key), "a string", value)
    if not empty and not value:
        field = join(prefix, key)
        raise ReaderError(INVALID_INPUT, f"{field} is empty", field=field)
    return value


def integer(o: dict[str, Any], key: str, prefix: str = "", *, optional: bool = False, nullable: bool = False) -> Any:
    if optional and key not in o:
        return None
    value = member(o, key, prefix)
    if value is None and nullable:
        return None
    if not is_int(value):
        raise wrong_type(join(prefix, key), "an integer", value)
    return value


def counter(o: dict[str, Any], key: str, prefix: str = "", *, optional: bool = False, nullable: bool = False) -> Any:
    """An unsigned 64-bit counter, returned as a decimal string so that it is never rounded."""
    value = o.get(key)
    if type(value) is int and 0 <= value <= U64_MAX:
        return str(value)
    if optional and key not in o:
        return None
    value = member(o, key, prefix)
    if value is None and nullable:
        return None
    field = join(prefix, key)
    raise wrong_type(field, "an unsigned 64-bit integer", value) if not is_int(value) else ReaderError(
        INVALID_INPUT, f"{field} is outside the unsigned 64-bit range", field=field)


def array(o: dict[str, Any], key: str, prefix: str = "", *, optional: bool = False) -> Any:
    if optional and key not in o:
        return None
    value = member(o, key, prefix)
    if not isinstance(value, list):
        raise wrong_type(join(prefix, key), "an array", value)
    return value


def strings(o: dict[str, Any], key: str, prefix: str = "", *, optional: bool = False) -> Any:
    items = array(o, key, prefix, optional=optional)
    if items is None:
        return None
    for index, item in enumerate(items):
        if not isinstance(item, str):
            raise wrong_type(join(join(prefix, key), index), "a string", item)
    return items


def boolean(o: dict[str, Any], key: str, prefix: str = "") -> bool:
    value = member(o, key, prefix)
    if not isinstance(value, bool):
        raise wrong_type(join(prefix, key), "true or false", value)
    return value


def inconsistent(field: str, message: str) -> ReaderError:
    return ReaderError(INTEGRITY_ERROR, message, field=field)


def digest(o: dict[str, Any], key: str, prefix: str = "") -> str:
    value = text(o, key, prefix)
    if not re.fullmatch("[0-9a-f]{64}", value):
        raise inconsistent(join(prefix, key), "expected a lowercase SHA-256 digest")
    return value


def coordinate(value: Any, field: str) -> int | str:
    """Keep source positions exact across IPC, including integers outside JavaScript's safe range."""
    if not is_u64(value):
        raise ReaderError(INVALID_INPUT, f"{field} must be an unsigned 64-bit integer", field=field)
    return str(value) if value >= 2**53 else value


def source_triple(value: Any, field: str, *, nullable: bool = False) -> Any:
    """``[file number, line, column]`` as published; the file number is opaque (MAP-01)."""
    if value is None and nullable:
        return None
    if not isinstance(value, list) or len(value) != 3:
        raise ReaderError(INVALID_INPUT, f"{field} must be [file number, line, column] of unsigned integers",
                          field=field)
    file, line, column = value
    if type(file) is type(line) is type(column) is int and 0 <= file < 2**53 and 0 <= line < 2**53 and 0 <= column < 2**53:
        return [file, line, column]
    return [coordinate(v, field) for v in value]
