"""P8 M1 inspect output (IO-05). Only recorded, checked inputs can back a definition."""

from __future__ import annotations

import hashlib
import os
import re
import sys
from dataclasses import dataclass, field
from typing import Any

from . import check as c
from . import records, schematic, strictjson
from .errors import INVALID_INPUT, UNAVAILABLE, ReaderError
from .model import Item, Opened, Source
from .paths import FileBytes, Root

SCHEMA = "kirimasim.introspect/1"
Record = dict[str, Any]


@dataclass
class EncodedDetail:
    key: tuple[str, str]
    data: bytes
    digest: str
    versions: dict[str, os.stat_result] = field(default_factory=dict)


@dataclass
class Design(Opened):
    # Keep one encoding per open design while reading a large instance. A different
    # selection can evict it because detail comes from the immutable opening snapshot.
    encoded: EncodedDetail | None = None
    graphs: list[Record] | None = None
    graph_of: list[int] = field(default_factory=list)
    """The graph of each instance, in the order of the items."""

    def encode_detail(self, item: Item, params: Record, form: str) -> EncodedDetail:
        key = params["itemId"], form
        if self.encoded is not None and self.encoded.key == key:
            return self.encoded
        body = self._schematic(item, key[0]) if form == "schematic" else item.detail
        data = strictjson.dumps({"runId": params["runId"], "itemId": key[0], **body}).encode("utf-8")
        return EncodedDetail(key, data, hashlib.sha256(data).hexdigest())

    def _graph(self, item_id: str) -> Record:
        if self.graphs is None:
            raise ReaderError(UNAVAILABLE, "this inspection has no schematics", field="schematic")
        # A design has one view, so the number in the ID is the place of the instance.
        return self.graphs[self.graph_of[int(item_id[1:]) - 1]]

    def _schematic(self, item: Item, item_id: str) -> Record:
        """A graph with what belongs to this instance only: its children and the way up."""
        graph = self._graph(item_id)
        items = self.views["design"]
        path = item.row["name"]
        below = {items[i].row["name"]: f"p{i + 1}" for i in self.children.get(path, ())}
        nodes = [{**node, "itemId": below[f"{path}.{node['name']}"]}
                 if node["kind"] == "instance" and f"{path}.{node['name']}" in below else node
                 for node in graph["nodes"]]
        files = {node["location"]["file"] for node in nodes if "location" in node}
        # Published ancestors only. A filtered export can start below the top.
        places = {other.row["name"]: i for i, other in enumerate(items)}
        parents = _published_parents(set(places))
        chain = [path]
        while parent := parents[chain[0]]:
            chain.insert(0, parent)
        return {"origin": item.detail["origin"], "name": path, "graph": {**graph, "nodes": nodes},
                # The recorded inputs behind the nodes. Another file has no source to open.
                "sources": {name: digest for name, digest in self.checked_inputs.items() if name in files},
                "path": [{"itemId": f"p{places[name] + 1}", "label": items[places[name]].row["label"]}
                         for name in chain]}

    def node_source(self, item_id: str, node: int) -> Record | None:
        """The recorded input behind a node, or None if the file was not one of them."""
        nodes = self._graph(item_id)["nodes"]
        if not 0 <= node < len(nodes):
            raise ReaderError(INVALID_INPUT, "unknown node", field="node")
        loc = nodes[node].get("location")
        if not loc or loc["file"] not in self.checked_inputs:
            return None
        return {"path": loc["file"], "line": loc["line"], "column": loc["column"],
                "sha256": self.checked_inputs[loc["file"]]}


def matches_request(request: Record, doc: Record) -> bool:
    """A full inspection has one explicit top. Its row can follow its descendants."""
    top = request["top"]
    prefix = top + "."
    instances = doc.get("instances")
    if not isinstance(instances, list) or (request.get("schematic") and "graphs" not in doc):
        return False
    paths: set[str] = set()
    links: dict[str, str] = {}
    for item in instances:
        if not isinstance(item, dict) or not isinstance(path := item.get("path"), str):
            return False
        if path in paths:
            return False
        paths.add(path)
        if path == top:
            if "parentPath" in item or item.get("definition") != top:
                return False
        elif not path.startswith(prefix) or path == prefix:
            return False
        elif "parentPath" in item:
            links[path] = item["parentPath"]
    if links:
        # The runner always asks for --depth=all. A filtered export is not its result.
        parents = _published_parents(paths)
        if any(parents[path] != parent for path, parent in links.items()):
            return False
    return top in paths


def attach_inputs(root: Root, opened: Opened) -> None:
    """Bind only exact definition filenames. Never infer an include or a basename."""
    roots = opened.children.get("", [])
    items = opened.views["design"]
    if len(roots) != 1 or any(item.detail.get("parentExported") is False for item in items):
        return
    top = items[roots[0]].row
    if top["name"] != top["definition"]:
        return
    inputs, metadata = records.verified_inputs(root, opened, top["definition"])
    if not inputs:
        return
    matched = {node["location"]["file"] for graph in getattr(opened, "graphs", None) or ()
               for node in graph["nodes"] if "location" in node} & inputs.keys()
    for item in items:
        loc = item.detail.get("location")
        if loc and loc["file"] in inputs and loc["line"] != "0":
            target = {"path": loc["file"], "line": loc["line"], "sha256": inputs[loc["file"]]}
            item.row["definitionSource"] = target
            item.detail["recordedSource"] = True
            matched.add(loc["file"])
    if matched:
        opened.checked_inputs = inputs
        opened.sources.extend(metadata)
        opened.summary["watchedPaths"] = sorted(matched | {s.rel for s in opened.sources})


def _choice(o: Record, key: str, field: str, choices: tuple[str, ...]) -> str:
    value = c.text(o, key, field)
    if value not in choices:
        name = c.join(field, key)
        raise ReaderError(INVALID_INPUT, f"unknown {name}", field=name)
    return value


def _strings(o: Record, field: str, *keys: str) -> Record:
    return {key: c.text(o, key, field) for key in keys if key in o}


def _ranges(o: Record, key: str, field: str) -> list[Record]:
    result = []
    for index, value in enumerate(c.array(o, key, field)):
        prefix = f"{field}.{key}[{index}]"
        bound = c.obj(value, prefix)
        # Even an outsize signed bound must survive the JavaScript side exactly.
        result.append({k: str(c.integer(bound, k, prefix)) for k in ("left", "right")})
    return result


def _type(o: Record, field: str) -> Record:
    raw = c.obj(c.member(o, "type", field), field + ".type")
    field += ".type"
    out = {"text": c.text(raw, "text", field), **_strings(raw, field, "typedef")}
    for key in ("signed", "fourState"):
        if key in raw:
            out[key] = c.boolean(raw, key, field)
    if "size" in raw:
        out["size"] = c.counter(raw, "size", field)
    for key in ("packed", "unpacked"):
        out[key] = _ranges(raw, key, field)
    return out


def _port_width(port: Record) -> str | None:
    return port.get("size", port.get("type", {}).get("size"))


def _ports(o: Record, key: str, field: str) -> list[Record]:
    ports = []
    for index, value in enumerate(c.array(o, key, field)):
        prefix = f"{field}.{key}[{index}]"
        p = c.obj(value, prefix)
        if c.integer(p, "index", prefix) != index:
            raise c.inconsistent(prefix + ".index", "port index differs from declaration order")
        kind = _choice(p, "kind", prefix, ("data", "multi", "interface", "null"))
        port = {"index": index, "kind": kind, **_strings(p, prefix, "name")}
        if "location" in p:
            port["location"] = schematic.position(p, "location", prefix)
        ports.append(port)
        if kind in ("null", "interface"):
            for extra in ("size", "direction", "vector", "type", "parts", "highConn", "lowConn", "lowConnKind"):
                if extra in p:
                    raise c.inconsistent(prefix + "." + extra, f"{kind} port cannot have {extra}")
            if kind == "interface":
                at = prefix + ".interface"
                binding = c.obj(c.member(p, "interface", prefix), at)
                port["interface"] = {**_strings(binding, at, "path", "modport"),
                                     "ranges": _ranges(binding, "ranges", at)}
            continue
        port["direction"] = _choice(p, "direction", prefix, ("input", "output", "inout", "ref"))
        port["type"] = _type(p, prefix)
        if "size" in p:
            port["size"] = c.counter(p, "size", prefix)
            if port["size"] != port["type"].get("size", port["size"]):
                raise c.inconsistent(prefix + ".size", "port and type have different widths")
        if "vector" in p:
            port["vector"] = c.boolean(p, "vector", prefix)
        port.update(_strings(p, prefix, "lowConnKind", "lowConn"))
        if "highConn" in p:
            at = prefix + ".highConn"
            high = c.obj(p["highConn"], at)
            port["highConn"] = {"text": c.text(high, "text", at, empty=True), **_strings(high, at, "object")}
        if kind == "multi":
            parts = _ports(p, "parts", prefix)
            width = _port_width(port)
            # A concatenation may contain repeated signals and individual slices.
            # Count each occurrence and compare only explicitly published sizes.
            widths = [_port_width(part) for part in parts]
            if width is not None and None not in widths and sum(map(int, widths)) != int(width):
                raise c.inconsistent(prefix + ".parts", "port parts do not add up to the declared width")
            port["parts"] = parts
    return ports


def _integral_value(v: Record, field: str) -> Record:
    bits = c.text(v, "bin", field)
    if not re.fullmatch("[01xXzZ]+", bits):
        raise c.inconsistent(field + ".bin", "invalid four-state bit string")
    dec = c.text(v, "dec", field, optional=True)
    if dec is None:
        return {"bin": bits}
    if not re.fullmatch("-?[0-9]+", dec) or re.search("[xXzZ]", bits):
        raise c.inconsistent(field + ".dec", "invalid decimal text for integral parameter")

    # The export omits signedness. A negative value needs the sign bit set,
    # while an unsigned value may use the entire width.
    digits = dec.removeprefix("-").lstrip("0") or "0"
    negative = dec.startswith("-") and digits != "0"
    if len(digits) > len(bits) or (negative and bits[0] != "1"):
        raise c.inconsistent(field + ".dec", "decimal value cannot fit the recorded bits")
    # Preserve very wide literals without bypassing Python's conversion limit.
    limit = sys.int_info.default_max_str_digits
    if len(digits) > min(limit, sys.get_int_max_str_digits() or limit):
        return {"bin": bits, "dec": dec, "decimalUnchecked": True}
    expected = (1 << len(bits)) - int(digits) if negative else int(digits)
    if int(bits, 2) != expected:
        raise c.inconsistent(field + ".dec", "decimal value differs from the recorded bits")
    return {"bin": bits, "dec": dec}


def _parameters(o: Record, field: str) -> list[Record]:
    params = []
    for index, value in enumerate(c.array(o, "parameters", field)):
        prefix = f"{field}.parameters[{index}]"
        p = c.obj(value, prefix)
        param = {"name": c.text(p, "name", prefix), "local": c.boolean(p, "local", prefix),
                 "kind": _choice(p, "kind", prefix, ("value", "type")),
                 "override": _choice(p, "override", prefix, ("assignment", "defparam", "none"))}
        if param["kind"] == "type":
            param["type"] = _type(p, prefix)
        else:
            param["constType"] = c.text(p, "constType", prefix)
            if param["constType"] == "integral":
                at = prefix + ".value"
                param["value"] = _integral_value(c.obj(c.member(p, "value", prefix), at), at)
            else:
                param["value"] = c.text(p, "value", prefix, empty=True)
        if "valueHex" in p:
            raw = c.text(p, "valueHex", prefix)
            if param.get("constType") != "string" or len(raw) % 2 or not re.fullmatch("[0-9a-f]+", raw):
                raise c.inconsistent(prefix + ".valueHex", "expected lowercase hexadecimal bytes for a string")
            param["valueHex"] = raw
        params.append(param)
    return params


def _published_parents(paths: set[str]) -> dict[str, str]:
    """Find the closest *published* parent, including in a filtered, out-of-order export.

    Sort complete paths with a trailing separator so descendants are contiguous.
    An escaped component ends in a space, so a dot within it can never end a
    matching prefix. Array indices and intervening generate scopes stay intact.
    """
    stack: list[str] = []
    parents: dict[str, str] = {}
    for prefix in sorted(path + "." for path in paths):
        while stack and not prefix.startswith(stack[-1]):
            stack.pop()
        parents[prefix[:-1]] = stack[-1][:-1] if stack else ""
        stack.append(prefix)
    return parents


def _hierarchy(items: list[Item], paths: set[str]) -> dict[str, list[int]]:
    parents = _published_parents(paths)
    children: dict[str, list[int]] = {}
    for index, item in enumerate(items):
        path = item.row["name"]
        ancestor = parents[path]
        parent = item.detail.get("parentPath", ancestor)
        if "parentPath" in item.detail:
            # A partial selection can skip an intervening instance. Keep its
            # real name in the detail and use the visible ancestor for paging.
            included = parent in paths
            if (not path.startswith(parent + ".") or path == parent + "."
                    or "\\" in parent.rpartition(" ")[2]
                    or (included and parent != ancestor)
                    or (not included and ancestor and not parent.startswith(ancestor + "."))):
                raise c.inconsistent(f"instances[{index}].parentPath", "parent disagrees with the exported hierarchy")
            item.detail["parentExported"] = included
            if not included:
                parent = ancestor
        children.setdefault(parent, []).append(index)
        item.row["label"] = path[len(parent) + 1:] if parent else path
    for item in items:
        item.row["children"] = len(children.get(item.row["name"], ()))
    return children


def read(doc: Record, file: FileBytes) -> Opened:
    tool = c.obj(c.member(doc, "tool"), "tool")
    summary = {"tool": {k: c.text(tool, k, "tool") for k in ("name", "version", "slang")},
               "result": {"path": file.rel, "sha256": file.sha256}, "observedExitCode": None}
    items: list[Item] = []
    seen: set[str] = set()
    graphs = schematic.read(doc)
    graph_of = []
    for index, value in enumerate(c.array(doc, "instances")):
        field = f"instances[{index}]"
        instance = c.obj(value, field)
        path = c.text(instance, "path", field)
        if path in seen:
            raise c.inconsistent(field + ".path", "duplicate instance path")
        if "\\" in path.rpartition(" ")[2] or any(ch in path for ch in "\0\r\n"):
            raise c.inconsistent(field + ".path", "invalid instance path or unterminated escaped name")
        seen.add(path)
        identity = {"name": path, "definition": c.text(instance, "definition", field),
                    "kind": _choice(instance, "kind", field, ("module", "interface", "program"))}
        detail = {**identity, "origin": field, **_strings(instance, field, "parentPath", "library", "timescale", "bind")}
        if "location" in instance:
            at = field + ".location"
            loc = c.obj(instance["location"], at)
            detail["location"] = {"file": c.text(loc, "file", at), "line": c.counter(loc, "line", at)}
        if "instanceLocation" in instance:
            detail["instanceLocation"] = schematic.position(instance, "instanceLocation", field)
        detail["ports"] = _ports(instance, "ports", field)
        detail["parameters"] = _parameters(instance, field)
        row = {**identity, "ports": len(detail["ports"]), "parameters": len(detail["parameters"])}
        if graphs is not None:
            number = c.integer(instance, "graph", field)
            if not 0 <= number < len(graphs) or graphs[number]["definition"] != identity["definition"]:
                raise c.inconsistent(field + ".graph", "the instance refers to a graph of another definition")
            graph_of.append(number)
            row["schematic"] = {key: len(graphs[number][key]) for key in ("nodes", "edges")}
        items.append(Item(row, detail))
    children = _hierarchy(items, seen)
    summary["roots"] = len(children.get("", ()))
    return Design("design", summary, {"design": items}, sources=[Source.from_file(file)], children=children,
                  graphs=graphs, graph_of=graph_of)
