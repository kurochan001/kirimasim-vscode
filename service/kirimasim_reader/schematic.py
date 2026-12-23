"""Schematic graphs of ``kirimasim inspect --schematic`` (P14 M1, IO-05).

A graph shows the nodes of one module and which value depends on which. Instances
that look the same inside share a graph and refer to it by number.
"""

from __future__ import annotations

from typing import Any

from . import check as c
from .errors import INVALID_INPUT, ReaderError

Record = dict[str, Any]


def position(o: Record, key: str, field: str) -> Record:
    """A file, a line and a column in bytes, each counted from one."""
    at = c.join(field, key)
    value = c.obj(o[key], at)
    result = {"file": c.text(value, "file", at), "line": c.counter(value, "line", at),
              "column": c.counter(value, "column", at)}
    if "0" in (result["line"], result["column"]):
        raise ReaderError(INVALID_INPUT, f"{at} must count lines and columns from 1", field=at)
    return result


def _texts(o: Record, field: str, *keys: str) -> Record:
    return {key: c.text(o, key, field) for key in keys if key in o}


def _node(value: Any, field: str) -> Record:
    raw = c.obj(value, field)
    # A new kind of node is only drawn differently, so an unknown one is kept.
    node = {"kind": c.text(raw, "kind", field), "name": c.text(raw, "name", field),
            **_texts(raw, field, "definition", "direction", "value")}
    if "incomplete" in raw and c.boolean(raw, "incomplete", field):
        node["incomplete"] = True
    if "location" in raw:
        node["location"] = position(raw, "location", field)
    return node


def _edge(value: Any, field: str, nodes: int) -> Record:
    raw = c.obj(value, field)
    edge: Record = {}
    for key in ("from", "to"):
        edge[key] = c.integer(raw, key, field)
        if not 0 <= edge[key] < nodes:
            raise c.inconsistent(f"{field}.{key}", "an edge ends at a node that is not in the graph")
    edge.update(signal=c.text(raw, "signal", field), **_texts(raw, field, "fromPin", "toPin", "select"))
    if "width" in raw:
        edge["width"] = c.counter(raw, "width", field)
    return edge


def read(doc: Record) -> list[Record] | None:
    """Check every graph once, or return None for an inspection without graphs."""
    graphs = c.array(doc, "graphs", optional=True)
    if graphs is None:
        return None
    result = []
    for index, value in enumerate(graphs):
        field = f"graphs[{index}]"
        raw = c.obj(value, field)
        nodes = [_node(node, f"{field}.nodes[{i}]") for i, node in enumerate(c.array(raw, "nodes", field))]
        edges = [_edge(edge, f"{field}.edges[{i}]", len(nodes)) for i, edge in enumerate(c.array(raw, "edges", field))]
        at = field + ".omitted"
        omitted = c.obj(c.member(raw, "omitted", field), at)
        result.append({"definition": c.text(raw, "definition", field), "nodes": nodes, "edges": edges,
                       "omitted": {key: c.counter(omitted, key, at) for key in omitted}})
    return result
