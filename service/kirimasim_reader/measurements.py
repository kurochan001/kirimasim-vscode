"""IO-05 functional bins and P12 code instrumentation, separate from cover statements."""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import Any

from . import check as c
from .errors import INVALID_INPUT, ReaderError
from .model import Item, parent_instance
from .strictjson import is_u64

Record = dict[str, Any]
Site = dict[int, tuple[str, str, str]]  # ordinal -> arm, reason, original JSON location

# P12 reports the highest definition required by the selected kinds in SIR order.
_CODE = {"line": "code-1", "branch": "code-1", "toggle": "code-2", "expression": "code-3", "fsm": "code-4"}
_DECIMAL = r"(?:0|[1-9][0-9]*)"
_EXPRESSION = re.compile(rf"(?:true|false|true-masked|false-masked|unknown|skipped)@{_DECIMAL}")
_STATE = re.compile(rf"state@(?:{_DECIMAL}|other|unknown)|arc@other")
_TRANSITION = re.compile(rf"(?:rise|fall)@{_DECIMAL}")
BIT_LIMIT = 16384
"""The widest signal whose counts fit into one response."""
_ARC = re.compile(rf"arc@({_DECIMAL})-({_DECIMAL})")
_REASONS = {
    "toggle": {"no-instance", "automatic", "unpacked", "non-integral", "no-storage"},
    "expression": {"constant", "constant-folded", "no-instance", "timing-control"},
    "fsm": {"array", "mixed", "partial", "computed", "no-self", "one-value", "no-storage", "no-instance"},
}


def _check_arm(kind: str, arm: str, reason: str, at: str) -> None:
    if reason:
        if reason not in _REASONS[kind]:
            raise c.inconsistent(at + ".reason", f"invalid unmeasured {kind} reason")
        valid = re.fullmatch(_DECIMAL, arm) is not None if reason == "constant" else not arm
    elif kind == "expression":
        valid = _EXPRESSION.fullmatch(arm) is not None
    elif kind == "toggle":
        valid = _TRANSITION.fullmatch(arm) is not None
    else:
        # State values are arbitrary-width decimal strings. A held value is not an arc.
        arc = _ARC.fullmatch(arm)
        valid = _STATE.fullmatch(arm) is not None or (arc is not None and arc[1] != arc[2])
    if not valid:
        raise c.inconsistent(at + ".arm", f"invalid {kind} arm")


def _instance_id(value: Any, field: str) -> str:
    # This identity is a construction site and number, not an RTL path.
    if not isinstance(value, list) or len(value) != 5 or not all(is_u64(n) for n in value):
        raise ReaderError(INVALID_INPUT, f"{field} must contain five unsigned integers", field=field)
    return "[" + ",".join(map(str, value)) + "]"


def position(row: Record, prefix: str, names: list[str] | None) -> list[int | str]:
    source = c.source_triple(c.member(row, "source", prefix), prefix + ".source")
    if names is not None and int(source[0]) >= len(names):
        raise c.inconsistent(prefix + ".source", "source index outside the coverage name table")
    return source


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
                      "name": c.text(row, "label", at), "source": position(row, at, doc.get("sources")),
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
                if "name" in row:  # kirimasim 0.7.5 or later. The name of the point is its label.
                    fields["binName"] = c.text(row, "name", at, empty=True)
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


def _check_branches(site: Site, at: str) -> None:
    """Several decisions can share the source position of a macro invocation."""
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


def _check_expressions(site: Site) -> None:
    # Each nonconstant term requires all four known outcomes, even at zero.
    # Count occurrences because macro expansion can repeat a term number.
    terms: dict[str, tuple[Counter[str], str]] = {}
    for arm, reason, at in site.values():
        if not reason:
            outcome, index = arm.split("@")
            if index not in terms:
                terms[index] = Counter(), at
            terms[index][0][outcome] += 1
    for index, (outcomes, at) in terms.items():
        count = outcomes["true"]
        if (not count or any(outcomes[key] != count for key in ("false", "true-masked", "false-masked"))
                or outcomes["unknown"] > count or outcomes["skipped"] > count
                or (index == "0" and outcomes["skipped"])):
            raise c.inconsistent(at + ".arm", f"inconsistent outcomes for expression term {index}")


def _check_fsms(site: Site) -> None:
    # One declaration ends at arc@other. Use ordinal order even if the file
    # rearranged the rows. Never interpret register values as host integers.
    states: set[str] = set()
    arms: set[str] = set()
    for ordinal in range(len(site)):
        arm, reason, at = site[ordinal]
        if reason:
            if arms:
                raise c.inconsistent(at, "unfinished FSM before an unmeasured register")
            continue
        if arm in arms:
            raise c.inconsistent(at + ".arm", "duplicate arm in one FSM")
        arms.add(arm)
        if arm == "arc@other":
            if len(states) < 2:
                raise c.inconsistent(at + ".arm", "missing FSM states")
            states.clear()
            arms.clear()
        elif arc := _ARC.fullmatch(arm):
            if arc[1] not in states or arc[2] not in states:
                raise c.inconsistent(at + ".arm", "FSM transition refers to an unlisted state")
        elif arm not in ("state@other", "state@unknown"):
            states.add(arm.removeprefix("state@"))
    if arms:
        raise c.inconsistent(at + ".arm", "missing arc@other for FSM")


def _signals(site: dict[int, tuple[str, str, str, int]]) -> Iterator[tuple[int, str, str, list[list[int]]]]:
    """The declared signals of one position: the first ordinal, the reason, the first row and the counts of each bit.

    A signal has a rise and a fall for every bit, from bit 0 upwards. Several signals can share the position
    of a macro invocation, and one that is not measured has a single row.
    """
    ordinal = 0
    while ordinal < len(site):
        first = ordinal
        _, reason, at, _ = site[first]
        bits: list[list[int]] = []
        while not reason and ordinal < len(site) and site[ordinal][0] == f"rise@{len(bits)}":
            pair = [site.get(ordinal + i) for i in range(2)]
            if pair[1] is None or pair[1][0] != f"fall@{len(bits)}":
                raise c.inconsistent(pair[0][2] + ".arm", "a rise without the fall of the same bit")
            bits.append([row[3] for row in pair])
            ordinal += 2
        if not reason and not bits:
            raise c.inconsistent(at + ".arm", "a signal must start with rise@0 and have its bits in order")
        yield first, reason, at, bits
        ordinal += bool(reason)


def _toggles(sites: dict[tuple[str, tuple], dict[int, tuple[str, str, str, int]]], provenance: Record,
             counts: dict[str, int]) -> list[Item]:
    """One item per declared signal. Its rows in the file are the rises and falls of single bits."""
    items = []
    for (instance, source), site in sites.items():
        if max(site) >= len(site):
            at = site[max(site)][2]
            raise c.inconsistent(at + ".ordinal", f"missing toggle ordinal at the position of {at}")
        for first, reason, at, bits in _signals(site):
            fields = {"kind": "toggle", "instance": instance, "name": instance, "source": list(source),
                      "ordinal": str(first)}
            if reason:
                fields.update(reason=reason, status="unmeasured")
                counts["unmeasured"] += 1
            else:
                rises, falls, both = (sum(map(bool, column)) for column in zip(*((r, f, r and f) for r, f in bits)))
                fields.update(width=len(bits), rises=rises, falls=falls, both=both,
                              status="covered" if both == len(bits) else "partial" if rises or falls else "zero")
                counts["executed"] += rises + falls
                counts["zero"] += 2 * len(bits) - rises - falls
            item = _item(fields, "toggle", provenance, at)
            if bits:
                item.detail.update({"bits": [[str(n) for n in pair] for pair in bits]} if len(bits) <= BIT_LIMIT
                                   else {"bitsOmitted": True})
            items.append(item)
    return items


def code(doc: Record, provenance: Record, info: Record) -> tuple[list[Item], list[Item]]:
    """The code points, and the signals with toggle counts."""
    if "code" not in doc:
        return [], []
    body = c.obj(doc["code"], "code")
    version = c.text(body, "definitions", "code")
    info["codeDefinitions"] = version
    if version not in _CODE.values():
        note = f"unsupported code definitions {version!r}"
        info["note"] = f"{info['note']}. {note}" if "note" in info else note
        return [], []
    kinds = c.strings(body, "kinds", "code")
    if not kinds or kinds != [kind for kind in _CODE if kind in kinds] or _CODE[kinds[-1]] != version:
        raise c.inconsistent("code.kinds", f"invalid {version} instrumentation selection")
    info["codeKinds"] = kinds
    # Count sites per selected kind. A missing kind has no measured zeroes.
    counts = {kind: {"executed": 0, "zero": 0, "unmeasured": 0} for kind in kinds}
    info["codeCounts"] = counts
    c.strings(body, "scopes", "code")
    items: list[Item] = []
    lines = set()
    sites: dict[tuple, Site] = {}
    toggles: dict[tuple[str, tuple], dict[int, tuple[str, str, str, int]]] = {}
    for table in ("points", "unmeasured"):
        rows = c.array(body, table, "code")
        for i, value in enumerate(rows):
            at = f"code.{table}[{i}]"
            row = c.obj(value, at)
            kind = c.text(row, "kind", at)
            if kind not in kinds:
                raise c.inconsistent(at + ".kind", "unknown or unselected code instrumentation kind")
            instance = c.text(row, "instance", at, empty=True)
            source = position(row, at, doc.get("sources"))
            ordinal = c.counter(row, "ordinal", at)
            arm = c.text(row, "arm", at, empty=True)
            if kind == "line" and arm:
                raise c.inconsistent(at + ".arm", "a line cannot have a branch arm")
            reason = ""
            if table == "points":
                if "reason" in row:
                    raise c.inconsistent(at, "a measured code point cannot have an unmeasured reason")
                count = c.counter(row, "count", at)
            else:
                if "count" in row:
                    raise c.inconsistent(at, "an unmeasured code point cannot have a count")
                reason = c.text(row, "reason", at)
            if (not instance) != (reason == "no-instance"):
                raise c.inconsistent(at + ".instance", "only no-instance rows have an empty instance path")
            if kind == "toggle":
                _check_arm(kind, arm, reason, at)
                signals = toggles.setdefault((instance, tuple(source)), {})
                if int(ordinal) in signals:
                    raise c.inconsistent(at, "duplicate code point")
                signals[int(ordinal)] = (arm, reason, at, row.get("count", 0))
                rows[i] = None
                continue
            if kind == "branch":
                if reason not in ("", "loop", "constant-folded", "no-instance"):
                    raise c.inconsistent(at + ".reason", "invalid unmeasured branch reason")
                if (arm and reason == "loop") or (not arm and reason not in ("loop", "no-instance")):
                    raise c.inconsistent(at + ".arm", "only an unmeasured loop has an empty branch arm")
            if kind == "line":
                identity = (instance, tuple(source), ordinal)
                if identity in lines:
                    raise c.inconsistent(at, "duplicate code point")
                lines.add(identity)
            else:
                if kind in _REASONS:
                    _check_arm(kind, arm, reason, at)
                site = sites.setdefault((kind, instance, tuple(source)), {})
                number = int(ordinal)
                if number in site:
                    raise c.inconsistent(at, "duplicate code point")
                site[number] = (arm, reason, at)
            fields = {"kind": kind, "instance": instance, "name": instance, "source": source,
                      "ordinal": ordinal, "arm": arm,
                      **({"reason": reason, "status": "unmeasured"} if reason else
                         {"count": count, "status": "zero" if count == "0" else "executed"})}
            counts[kind][fields["status"]] += 1
            items.append(_item(fields, "code", provenance, at))
            rows[i] = None
    for (kind, _, _), site in sites.items():
        last = max(site)
        at = site[last][2]
        if last >= len(site):
            raise c.inconsistent(at + ".ordinal", f"missing {kind} ordinal at the position of {at}")
        if kind == "branch":
            _check_branches(site, at)
        elif kind == "expression":
            _check_expressions(site)
        else:
            _check_fsms(site)
    return items, _toggles(toggles, provenance, counts["toggle"]) if toggles else []


def instances(views: dict[str, list[Item]]) -> list[Item]:
    """One item per instance of a coverage file, with the reached, missed and unmeasured points of each kind.

    A toggle counts a bit as reached if it rose and fell. Outcomes of expressions and states of an FSM do not
    decide the status, because some of them should never occur.
    """
    found: dict[tuple[str, str], tuple[Record, Item]] = {}
    for view in ("code", "toggle", "coverage"):  # The simulator writes the code in the order of the instances.
        for item in views.get(view, ()):
            row = item.row
            instance = row["instance"] if "instance" in row else parent_instance(row["name"])
            if not instance:
                continue
            counts, _ = found.setdefault((row["file"], instance), ({}, item))
            kind = "cover" if view == "coverage" else row["kind"]
            tally = counts.setdefault(kind, [0, 0, 0])
            hits = row.get("count", row.get("successes", row.get("matches")))
            if row.get("status") == "unmeasured":
                tally[2] += 1
            elif view == "toggle":
                tally[0] += row["both"]
                tally[1] += row["width"] - row["both"]
            elif hits is None:  # A cover statement of an unknown kind. Its counts are not read.
                tally[2] += 1
            else:
                tally[hits == "0"] += 1
    items = []
    for (_, instance), (counts, first) in found.items():
        reached, missed = (sum(tally[i] for kind, tally in counts.items() if kind not in ("expression", "fsm")) for i in (0, 1))
        status = "unmeasured" if not reached and not missed else "covered" if not missed else "partial" if reached else "zero"
        fields = {"kind": "instance", "name": instance, "instance": instance, "counts": counts, "status": status}
        item = _item(fields, "instances", first.detail["provenance"], "")
        item.detail["origin"] = fields["file"]
        items.append(item)
    return items
