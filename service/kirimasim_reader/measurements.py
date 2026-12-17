"""IO-05 functional bins and P12 code instrumentation, separate from cover statements."""

from __future__ import annotations

from typing import Any

from . import check as c
from .errors import INVALID_INPUT, ReaderError
from .model import Item
from .strictjson import is_u64

Record = dict[str, Any]


def _instance_id(value: Any, field: str) -> str:
    # This identity is a construction site and number, not an RTL path.
    if not isinstance(value, list) or len(value) != 5 or not all(is_u64(n) for n in value):
        raise ReaderError(INVALID_INPUT, f"{field} must contain five unsigned integers", field=field)
    return "[" + ",".join(map(str, value)) + "]"


def _position(row: Record, prefix: str) -> list[int | str]:
    return c.source_triple(c.member(row, "source", prefix), prefix + ".source")


def _item(fields: Record, category: str, provenance: Record, prefix: str) -> Item:
    path = provenance["coverage"]["path"]
    fields["category"] = category
    detail = {**fields, "origin": f"{path}#{prefix}", "provenance": provenance}
    fields["file"] = path
    return Item(fields, detail)


def bins(doc: Record, provenance: Record, info: Record) -> list[Item]:
    """Keep the writer's per-bin thresholds. Default bins do not enter any score."""
    instances = {}
    for i, value in enumerate(c.array(doc, "instances", optional=True) or []):
        at = f"instances[{i}]"
        row = c.obj(value, at)
        key = _instance_id(c.member(row, "id", at), at + ".id")
        if key in instances:
            raise c.inconsistent(at + ".id", "duplicate covergroup instance")
        instances[key] = (c.text(row, "type", at), c.counter(row, "items", at))
    items: list[Item] = []
    counts = {"covered": 0, "below": 0, "default": 0, "unmeasured": 0}
    seen = set()
    by_point = {}
    for table in ("points", "unmeasured"):
        rows = c.array(doc, table, optional=True) or []
        for i, value in enumerate(rows):
            at = f"{table}[{i}]"
            row = c.obj(value, at)
            instance = _instance_id(c.member(row, "instance", at), at + ".instance")
            if instance not in instances:
                raise c.inconsistent(at + ".instance", "unknown covergroup instance")
            group, count = instances[instance]
            point = c.counter(row, "point", at)
            if int(point) >= int(count):
                raise c.inconsistent(at + ".point", "point outside the declared covergroup")
            kind = c.text(row, "kind", at)
            default = kind == "coverpoint-default-bin"
            if kind not in ("coverpoint-bin", "cross-bin", "coverpoint-default-bin"):
                raise c.inconsistent(at + ".kind", "unknown functional bin kind")
            fields = {"kind": kind, "instance": instance, "group": group, "point": point,
                      "name": c.text(row, "label", at), "source": _position(row, at),
                      **{key: c.counter(row, key, at) for key in ("bins", "weight", "at_least")}}
            if fields["at_least"] == "0":
                raise c.inconsistent(at + ".at_least", "expected a positive bin threshold")
            # A point with only default bins has a measured row for each default
            # and an unmeasured no-bins row for its zero regular bins.
            metadata = (kind == "cross-bin", fields["source"], fields["name"], fields["bins"],
                        fields["weight"], fields["at_least"])
            if by_point.setdefault((instance, point), metadata) != metadata:
                raise c.inconsistent(at, "inconsistent metadata for a point")
            if table == "points":
                ordinal = c.counter(row, "bin", at)
                # 'bins' counts only the regular bins. Default bin ordinals follow them.
                if default != (int(ordinal) >= int(fields["bins"])):
                    raise c.inconsistent(at + ".bin", "bin index disagrees with the number of regular bins")
                hits = c.counter(row, "hits", at)
                fields.update(bin=ordinal, hits=hits, status="default" if default else
                              "covered" if int(hits) >= int(fields["at_least"]) else "below")
                if "reason" in row:
                    raise c.inconsistent(at, "a measured bin cannot have an unmeasured reason")
            else:
                if fields["bins"] != "0" or "bin" in row or "hits" in row:
                    raise c.inconsistent(at, "expected an item without bins or hits")
                if default:
                    raise c.inconsistent(at, "a default bin must have its own counter")
                fields.update(reason=c.text(row, "reason", at), status="unmeasured")
            identity = (instance, point, fields.get("bin"))
            if identity in seen:
                raise c.inconsistent(at, "duplicate functional bin or unmeasured point")
            seen.add(identity)
            counts[fields["status"]] += 1
            items.append(_item(fields, "bins", provenance, at))
            rows[i] = None
    if items:
        info["binCounts"] = counts
    return items


def code(doc: Record, provenance: Record, info: Record) -> list[Item]:
    if "code" not in doc:
        return []
    body = c.obj(doc["code"], "code")
    version = c.text(body, "definitions", "code")
    info["codeDefinitions"] = version
    if version != "code-1":
        note = f"unsupported code definitions {version!r}"
        info["note"] = f"{info['note']}. {note}" if "note" in info else note
        return []
    kinds = c.strings(body, "kinds", "code")
    info["codeKinds"] = kinds
    # Count sites per selected kind. A missing kind has no measured zeroes.
    counts = {kind: {"executed": 0, "zero": 0, "unmeasured": 0} for kind in ("line", "branch") if kind in kinds}
    info["codeCounts"] = counts
    c.strings(body, "scopes", "code")
    items: list[Item] = []
    seen = set()
    for table in ("points", "unmeasured"):
        rows = c.array(body, table, "code")
        for i, value in enumerate(rows):
            at = f"code.{table}[{i}]"
            row = c.obj(value, at)
            kind = c.text(row, "kind", at)
            if kind not in ("line", "branch") or kind not in kinds:
                raise c.inconsistent(at + ".kind", "unknown or unselected code instrumentation kind")
            instance = c.text(row, "instance", at, empty=True)
            source = _position(row, at)
            ordinal = c.counter(row, "ordinal", at)
            arm = c.text(row, "arm", at, empty=True)
            if kind == "line" and arm:
                raise c.inconsistent(at + ".arm", "a line cannot have a branch arm")
            identity = (kind, instance, tuple(source), ordinal)
            if identity in seen:
                raise c.inconsistent(at, "duplicate code point")
            seen.add(identity)
            fields = {"kind": kind, "instance": instance, "name": instance, "source": source,
                      "ordinal": ordinal, "arm": arm}
            if table == "points":
                if "reason" in row:
                    raise c.inconsistent(at, "a measured code point cannot have an unmeasured reason")
                count = c.counter(row, "count", at)
                fields.update(count=count, status="zero" if count == "0" else "executed")
            else:
                if "count" in row:
                    raise c.inconsistent(at, "an unmeasured code point cannot have a count")
                fields.update(reason=c.text(row, "reason", at), status="unmeasured")
            counts[kind][fields["status"]] += 1
            items.append(_item(fields, "code", provenance, at))
            rows[i] = None
    return items
