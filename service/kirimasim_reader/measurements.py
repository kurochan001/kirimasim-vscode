"""IO-05 functional bins and P12 code instrumentation, separate from cover statements."""

from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, field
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


@dataclass(slots=True)
class _Point:
    regular: int
    metadata: tuple[Any, ...]
    ordinals: set[int] = field(default_factory=set)
    unmeasured: bool = False

    def complete(self) -> bool:
        # Distinct unsigned ordinals must fill 0..n-1, including any defaults.
        # Never iterate or allocate based on a count supplied by the file.
        size = len(self.ordinals)
        return (size >= self.regular and max(self.ordinals, default=-1) < size
                and (self.regular > 0 or self.unmeasured))


def bins(doc: Record, provenance: Record, info: Record) -> list[Item]:
    """Keep the writer's per-bin thresholds. Default bins do not enter any score."""
    instances: dict[str, tuple[str, int, dict[str, _Point]]] = {}
    for i, value in enumerate(c.array(doc, "instances", optional=True) or []):
        at = f"instances[{i}]"
        row = c.obj(value, at)
        key = _instance_id(c.member(row, "id", at), at + ".id")
        if key in instances:
            raise c.inconsistent(at + ".id", "duplicate covergroup instance")
        instances[key] = (c.text(row, "type", at), int(c.counter(row, "items", at)), {})
    items: list[Item] = []
    counts = {"covered": 0, "below": 0, "default": 0, "unmeasured": 0}
    for table in ("points", "unmeasured"):
        rows = c.array(doc, table, optional=True) or []
        for i, value in enumerate(rows):
            at = f"{table}[{i}]"
            row = c.obj(value, at)
            instance = _instance_id(c.member(row, "instance", at), at + ".instance")
            if instance not in instances:
                raise c.inconsistent(at + ".instance", "unknown covergroup instance")
            group, count, by_point = instances[instance]
            point = c.counter(row, "point", at)
            if int(point) >= count:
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
            regular = int(fields["bins"])
            metadata = (kind == "cross-bin", fields["source"], fields["name"], fields["weight"], fields["at_least"])
            catalog = by_point.get(point)
            if catalog is None:
                catalog = by_point[point] = _Point(regular, metadata)
            elif catalog.regular != regular or catalog.metadata != metadata:
                raise c.inconsistent(at, "inconsistent metadata for a point")
            if table == "points":
                ordinal = c.counter(row, "bin", at)
                number = int(ordinal)
                # 'bins' counts only the regular bins. Default bin ordinals follow them.
                if default != (number >= regular):
                    raise c.inconsistent(at + ".bin", "bin index disagrees with the number of regular bins")
                if number in catalog.ordinals:
                    raise c.inconsistent(at, "duplicate functional bin")
                catalog.ordinals.add(number)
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
                if catalog.unmeasured:
                    raise c.inconsistent(at, "duplicate unmeasured point")
                catalog.unmeasured = True
                fields.update(reason=c.text(row, "reason", at), status="unmeasured")
            counts[fields["status"]] += 1
            items.append(_item(fields, "bins", provenance, at))
            rows[i] = None
    for i, (_, count, by_point) in enumerate(instances.values()):
        at = f"instances[{i}]"
        if len(by_point) != count:
            raise c.inconsistent(at + ".items", f"expected {count} points and crosses in {at}, found {len(by_point)}")
        for point, catalog in by_point.items():
            if not catalog.complete():
                raise c.inconsistent(at, f"missing functional coverage rows for point {point} in {at}")
    if items:
        info["binCounts"] = counts
    return items


def _check_branches(site: dict[int, tuple[str, str, str]]) -> None:
    """Several decisions can share the source position of a macro invocation."""
    last = max(site)
    _, _, at = site[last]
    if last >= len(site):
        raise c.inconsistent(at + ".ordinal", f"missing branch ordinal at the position of {at}")
    # A folded decision cannot supply the missing half of a measured pair.
    by_reason: dict[str, Counter[str]] = defaultdict(Counter)
    for arm, reason, _ in site.values():
        if arm:
            by_reason[reason][arm] += 1
    for arms in by_reason.values():
        if arms["true"] != arms["false"]:
            raise c.inconsistent(at + ".arm", f"unpaired true and false arms at the position of {at}")
        # Every case has a default (possibly implicit). Only cases with item N
        # can also have item N+1. Check multiplicities without assuming row order.
        limit = arms["default"]
        for index in range(len(arms.keys() - {"true", "false", "default"})):
            count = arms[str(index)]
            if not 0 < count <= limit:
                raise c.inconsistent(at + ".arm", f"invalid case arms at the position of {at}")
            limit = count


def code(doc: Record, provenance: Record, info: Record) -> list[Item]:
    if "code" not in doc:
        return []
    body = c.obj(doc["code"], "code")
    version = c.text(body, "definitions", "code")
    info["codeDefinitions"] = version
    if version not in ("code-1", "code-2"):
        note = f"unsupported code definitions {version!r}"
        info["note"] = f"{info['note']}. {note}" if "note" in info else note
        return []
    kinds = c.strings(body, "kinds", "code")
    # code-2 always ends with toggle, which can be the only selected kind.
    selected = [kind for kind in ("line", "branch") if kind in kinds]
    expected = selected + (["toggle"] if version == "code-2" else [])
    if not kinds or kinds != expected:
        raise c.inconsistent("code.kinds", f"invalid {version} instrumentation selection")
    info["codeKinds"] = kinds
    # Count sites per selected kind. A missing kind has no measured zeroes.
    counts = {kind: {"executed": 0, "zero": 0, "unmeasured": 0} for kind in selected}
    info["codeCounts"] = counts
    c.strings(body, "scopes", "code")
    items: list[Item] = []
    lines = set()
    branches = {}
    for table in ("points", "unmeasured"):
        rows = c.array(body, table, "code")
        for i, value in enumerate(rows):
            at = f"code.{table}[{i}]"
            row = c.obj(value, at)
            kind = c.text(row, "kind", at)
            if kind not in kinds:
                raise c.inconsistent(at + ".kind", "unknown or unselected code instrumentation kind")
            instance = c.text(row, "instance", at, empty=True)
            source = _position(row, at)
            ordinal = c.counter(row, "ordinal", at)
            arm = c.text(row, "arm", at, empty=True)
            if kind == "line" and arm:
                raise c.inconsistent(at + ".arm", "a line cannot have a branch arm")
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
            reason = fields.get("reason", "")
            if (not instance) != (reason == "no-instance"):
                raise c.inconsistent(at + ".instance", "only no-instance rows have an empty instance path")
            if kind == "toggle":
                # Validate the shared row fields, but keep transitions out of V1 counts and identities.
                rows[i] = None
                continue
            if kind == "branch":
                if reason not in ("", "loop", "constant-folded", "no-instance"):
                    raise c.inconsistent(at + ".reason", "invalid unmeasured branch reason")
                if (arm and reason == "loop") or (not arm and reason not in ("loop", "no-instance")):
                    raise c.inconsistent(at + ".arm", "only an unmeasured loop has an empty branch arm")
                site = branches.setdefault((instance, tuple(source)), {})
                number = int(ordinal)
                if number in site:
                    raise c.inconsistent(at, "duplicate code point")
                site[number] = (arm, reason, at)
            else:
                identity = (instance, tuple(source), ordinal)
                if identity in lines:
                    raise c.inconsistent(at, "duplicate code point")
                lines.add(identity)
            counts[kind][fields["status"]] += 1
            items.append(_item(fields, "code", provenance, at))
            rows[i] = None
    for site in branches.values():
        _check_branches(site)
    return items
