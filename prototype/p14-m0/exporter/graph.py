# Copyright (c) 2026 The kirimasim Authors
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

"""Builds the schematic graph of a module instance, or of a whole design, from SIR.

Two levels: "assign" has one node per continuous assignment or output of a
procedural block, "operator" one per operation, multiplexer and register.
Ports and child instances come from ``kirimasim inspect``; without it a graph
has neither. Port connections that only copy a signal are wires, not nodes.
Constants are written at the input that uses them and counted.
"""

from collections import Counter

from flow import WHOLE, Flow, Range, Value, flow, overlap, same

LEVELS = ("assign", "operator")
SKIPPED = ("Initial", "Final", "StaticInit", "Override", "Postponed")
KINDS = {"Cont": "assign", "Comb": "comb", "CombAt": "comb", "Latch": "latch", "Ff": "reg",
         "FfPlain": "reg", "General": "process"}
MATCHES = ("ceq", "eq", "weq", "match.mask")


class Design:
    """A parsed SIR design with what graphs of every instance share."""

    def __init__(self, sir: dict, inspect: dict | None = None):
        self.sir = sir
        self.instances = sir["instances"]
        self.slot_of = {n["path"]: n["slot"] for n in sir["names"]}
        self.paths: dict[int, list] = {}
        for n in sir["names"]:
            self.paths.setdefault(n["slot"], []).append(n["path"])
        self.info = {i["path"]: i for i in (inspect or {}).get("instances", [])}
        self.children: dict[int, list] = {}
        for k, i in enumerate(self.instances):
            if i["parent"] is not None:
                self.children.setdefault(i["parent"], []).append(k)
        self.processes: dict[int, list] = {}
        self.skipped: Counter = Counter()
        self.port_locs: dict[str, dict] = {}
        for p in sir["processes"]:
            head, _, _ = p["name"].partition(".$port.")
            if head != p["name"]:
                self.port_locs.setdefault(head, p["loc"])
            if p["kind"] in SKIPPED or p["parent"]["kind"] != "None":
                self.skipped[p["kind"]] += 1
            else:
                self.processes.setdefault(p["instance"], []).append(p)
        self.flows: dict[int, Flow] = {}

    def flow(self, process: dict) -> Flow:
        key = id(process)
        if key not in self.flows:
            self.flows[key] = flow(self.sir, process)
        return self.flows[key]

    def signal(self, slot: int, scope: str) -> str:
        """The name of a slot as seen from an instance: its own name for it when it has one."""
        paths = self.paths.get(slot) or [self.sir["slots"][slot]["name"]]
        inside = [p for p in paths if p.startswith(scope + ".")]
        return min(inside, key=len)[len(scope) + 1:] if inside else min(paths, key=len)

    def literal(self, value: Value) -> str:
        if not value.op.isdigit():
            return value.op
        c = self.sir["constants"][int(value.op)]
        a = sum(w << 64 * k for k, w in enumerate(c["aWords"]))
        b = sum(w << 64 * k for k, w in enumerate(c["bWords"]))
        w = c["type"]["width"]
        if not w:
            return c["type"]["kind"].lower()
        return f"{w}'h{a:x}" if not b else f"{w}'b" + "".join(
            "01zx"[2 * (b >> k & 1) + (a >> k & 1)] for k in reversed(range(w)))


class Builder:
    def __init__(self, design: Design, level: str, scope: str):
        self.design, self.level, self.scope = design, level, scope
        self.nodes: list[dict] = []
        self.edges: dict[tuple, None] = {}
        self.drivers: dict[int, list] = {}   # slot -> (range, node, port)
        self.wires: dict[int, list] = {}     # slot -> (range, slot, range)
        self.readers: list = []              # (node, port, slot, range)
        self.inner: list = []                # (from, to, port, width)
        self.sources: dict[int, int] = {}
        self.constants = 0
        self.opaque: Counter = Counter()
        self.effects = 0

    def node(self, kind: str, label: str, loc: dict | None, path: str = "", **more) -> int:
        n = {"id": len(self.nodes), "kind": kind, "label": label, "path": path, "loc": None}
        if loc and loc["line"]:
            n["loc"] = {"file": self.design.sir["sources"][loc["file"]], "line": loc["line"],
                        "column": loc["column"]}
        n.update(more)
        self.nodes.append(n)
        return n["id"]

    # --- ports and instances ---

    def ports(self, path: str) -> None:
        for port in self.design.info.get(path, {}).get("ports", []):
            slot = self.design.slot_of.get(port.get("lowConn") or "")
            if slot is None:
                self.opaque[f"port {port.get('lowConnKind')}"] += 1
                continue
            way = port["direction"]
            n = self.node("port", port["name"], None, f"{path}.{port['name']}", direction=way)
            if way != "output":
                self.drivers.setdefault(slot, []).append((WHOLE, n, ""))
            if way != "input":
                self.readers.append((n, "", slot, WHOLE))

    def instance(self, index: int) -> None:
        i = self.design.instances[index]
        path = i["scopeName"]
        n = self.node("instance", path.rsplit(".", 1)[-1], self.design.port_locs.get(path), path,
                      definition=i["definition"])
        info = self.design.info.get(path, {})
        if self.nodes[n]["loc"] is None and info.get("location"):
            self.nodes[n]["definitionLoc"] = info["location"]
        for port in info.get("ports", []):
            slot = self.design.slot_of.get(port.get("lowConn") or "")
            if slot is None:
                self.opaque[f"port {port.get('lowConnKind')}"] += 1
                continue
            if port["direction"] != "input":
                self.drivers.setdefault(slot, []).append((WHOLE, n, port["name"]))
            if port["direction"] != "output":
                self.readers.append((n, port["name"], slot, WHOLE))

    # --- processes ---

    def process(self, p: dict) -> None:
        f = self.design.flow(p)
        self.effects += f.effects
        kind = KINDS[p["kind"]]
        clocks = [(t["range"]["slot"], (0, 0, t["range"]["lsb"], t["range"]["width"]))
                  for t in p["triggers"] if t["edge"] != "Any"]
        port = ".$port." in p["name"]
        if f.opaque:
            self.opaque[f.opaque] += 1
        if f.opaque and self.level == "operator":
            n = self.node("process", p["name"].rsplit(".", 1)[-1], p["loc"], p["name"], why=f.opaque)
            for o in f.outputs:
                self.drivers.setdefault(o.slot, []).append((o.range, n, ""))
            self._read_all(n, dict.fromkeys(f.reads), clocks)
            return
        users: Counter = Counter()
        if self.level == "operator":
            for o in f.outputs:
                count_users(o.value, users)
        made: dict[int, int] = {}
        for o in f.outputs:
            v = o.value
            reg = kind == "reg" or o.nba
            if v is not None and v.kind == "read" and not reg and (port or self.level == "operator"):
                self.wires.setdefault(o.slot, []).append((o.range, v.slot, v.range))
                continue
            path = f"{p['name']}:{self.design.signal(o.slot, self.scope)}{suffix(o.range)}"
            loc = o.loc or p["loc"]
            if self.level == "assign":
                n = self.node("port-expression" if port else kind, self.design.signal(o.slot, self.scope)
                              + suffix(o.range), loc, path)
                self._read_all(n, leaves(v) if v is not None else dict.fromkeys(f.reads), clocks)
            else:
                held = kind == "latch" or (not reg and (o.slot, o.range) in leaves(v))
                if reg or held:
                    n = self.node("reg" if reg else "latch",
                                  self.design.signal(o.slot, self.scope) + suffix(o.range), loc, path)
                    self._input(n, "d", v, users, made, p)
                    self._read_all(n, {}, clocks)
                elif v.kind in ("const",):
                    self.constants += 1
                    n = self.node("tie", self.design.literal(v), loc, path)
                else:
                    n = self._value(v, users, made, p)
            self.drivers.setdefault(o.slot, []).append((o.range, n, ""))

    def _read_all(self, n: int, reads: dict, clocks: list) -> None:
        for slot, r in reads:
            self.readers.append((n, "", slot, r))
        for slot, r in clocks:
            self.readers.append((n, "clock", slot, r))

    def _input(self, n: int, port: str, v: Value, users: Counter, made: dict, p: dict) -> None:
        if v.kind == "const":
            self.constants += 1
            self.nodes[n].setdefault("constants", {})[port] = self.design.literal(v)
        elif v.kind == "read":
            self.readers.append((n, port, v.slot, v.range))
        else:
            self.inner.append((self._value(v, users, made, p), n, port, v.width))

    def _value(self, v: Value, users: Counter, made: dict, p: dict) -> int:
        """The node of an operation; operands are visited without recursion, as cases can be long."""
        if id(v) in made:
            return made[id(v)]
        todo = [v]
        while todo:
            top = todo[-1]
            if id(top) in made:
                todo.pop()
                continue
            kind, inputs = shape(top, users)
            waiting = [a for _, a in inputs if a.kind not in ("const", "read") and id(a) not in made]
            if waiting:
                todo.extend(waiting)
                continue
            todo.pop()
            label = "case" if kind == "case" else top.op
            n = made[id(top)] = self.node(kind, label, top.loc, p["name"])
            for port, a in inputs:
                self._input(n, port, a, users, made, p)
        return made[id(v)]

    # --- edges ---

    def finish(self) -> dict:
        for a, b, port, width in self.inner:
            self.edges[(a, "", b, port, None, None, width)] = None
        for n, port, slot, r in self.readers:
            for a, out, s, sr in self._resolve(slot, r):
                width = sr[3] or self.design.sir["slots"][s]["type"]["width"]
                self.edges[(a, out, n, port, self.design.signal(s, self.scope), suffix(sr), width)] = None
        keys = ("from", "fromPort", "to", "toPort", "signal", "bits", "width")
        return {"scope": self.scope, "level": self.level, "nodes": self.nodes,
                "edges": [dict(zip(keys, e)) for e in self.edges], "constants": self.constants,
                "opaque": dict(self.opaque), "effects": self.effects}

    def _resolve(self, slot: int, r: Range) -> list:
        """The drivers of a range of a slot, followed through wires."""
        found, seen, todo = [], set(), [(slot, r)]
        while todo:
            s, sr = todo.pop()
            if (s, sr) in seen:
                continue
            seen.add((s, sr))
            hit = False
            for dr, n, port in self.drivers.get(s, []):
                if overlap(dr, sr):
                    found.append((n, port, s, sr))
                    hit = True
            for wr, t, tr in self.wires.get(s, []):
                if overlap(wr, sr):
                    todo.append((t, through(wr, tr, sr)))
                    hit = True
            if not hit:
                if s not in self.sources:
                    self.sources[s] = self.node("source", self.design.signal(s, self.scope), None,
                                                self.design.sir["slots"][s]["name"])
                found.append((self.sources[s], "", s, sr))
        return found


def through(target: Range, source: Range, read: Range) -> Range:
    """The part of a wire's source that a read of its target needs."""
    if read[:2] != target[:2] or not read[3]:
        return source
    low = max(read[2], target[2])
    high = read[2] + read[3]
    if target[3]:
        high = min(high, target[2] + target[3])
    return (*source[:2], source[2] + low - target[2], high - low)


def suffix(r: Range) -> str:
    out = ""
    if r[1]:
        out += f"{{{r[0]}}}" if r[1] == 1 else f"{{{r[0]}:{r[0] + r[1] - 1}}}"
    if r[3]:
        out += f"[{r[2]}]" if r[3] == 1 else f"[{r[2] + r[3] - 1}:{r[2]}]"
    return out


def walk(v: Value):
    seen, todo = set(), [v]
    while todo:
        x = todo.pop()
        if id(x) not in seen:
            seen.add(id(x))
            yield x
            todo.extend(x.args)


def leaves(v: Value) -> dict:
    return {(x.slot, x.range): None for x in walk(v) if x.kind == "read"}


def count_users(v: Value, users: Counter) -> None:
    todo = [v]
    while todo:
        x = todo.pop()
        users[id(x)] += 1
        if users[id(x)] == 1:
            todo.extend(x.args)


def shape(v: Value, users: Counter) -> tuple[str, list]:
    """The kind of node and its named inputs. A chain that compares one value with constants is one case."""
    if v.kind != "mux":
        return ("write" if v.kind == "write" else "op"), [(f"i{k}", a) for k, a in enumerate(v.args)]
    items, x, subject = [], v, None
    while x.kind == "mux" and (x is v or users[id(x)] == 1):
        c = x.args[0]
        if not (c.kind == "op" and c.op in MATCHES and len(c.args) == 2 and c.args[1].kind == "const"
                and (subject is None or same(c.args[0], subject))):
            break
        subject = c.args[0]
        items.append((c.args[1].op, x.args[1]))
        x = x.args[2]
    if len(items) < 2:
        return "mux", [("s", v.args[0]), ("t", v.args[1]), ("f", v.args[2])]
    return "case", [("s", subject), *((f"c{k}", a) for k, (_, a) in enumerate(items)), ("default", x)]


def build(design: Design, instance: int, level: str) -> dict:
    """The graph of one module instance, with its children folded."""
    i = design.instances[instance]
    b = Builder(design, level, i["scopeName"])
    b.ports(i["scopeName"])
    for c in design.children.get(instance, []):
        b.instance(c)
    for p in design.processes.get(instance, []):
        b.process(p)
    g = b.finish()
    g["definition"] = i["definition"]
    return g


def build_flat(design: Design, level: str) -> dict:
    """One graph of all instances, without ports: cones cross the hierarchy."""
    b = Builder(design, level, design.instances[0]["scopeName"])
    for processes in design.processes.values():
        for p in processes:
            b.process(p)
    # The nodes that drive each signal, where a cone of it starts.
    starts = {design.signal(slot, b.scope): sorted({n for n, *_ in b._resolve(slot, WHOLE)})
              for slot in sorted({*b.drivers, *b.wires})}
    return {**b.finish(), "starts": starts}


def cone(graph: dict, start: list[int], levels: int, direction: str = "in") -> dict:
    """The nodes within some levels of fan-in ("in") or fan-out ("out") of the given nodes, with their edges."""
    a, b = ("to", "from") if direction == "in" else ("from", "to")
    if "_near" not in graph:
        graph["_near"] = {"in": {}, "out": {}}
        for e in graph["edges"]:
            graph["_near"]["in"].setdefault(e["to"], []).append(e)
            graph["_near"]["out"].setdefault(e["from"], []).append(e)
    near = graph["_near"][direction]
    kept, front = set(start), start
    for _ in range(levels):
        front = [n for n in dict.fromkeys(e[b] for x in front for e in near.get(x, [])) if n not in kept]
        kept.update(front)
    into = graph["_near"]["in"]
    return {"nodes": [graph["nodes"][n] for n in sorted(kept)],
            "edges": [e for n in sorted(kept) for e in into.get(n, []) if e["from"] in kept]}
