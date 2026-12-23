# Copyright (c) 2026 The kirimasim Authors
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

"""Turns one SIR process into the values that it writes.

SIR is in single assignment form with basic blocks. Slots and frame
variables are not, so the walk keeps their current value per block and joins
the values of the predecessors where blocks merge: from the immediate
dominator of the merge down to it, each two-way branch becomes one
multiplexer (the gating functions of gated single assignment form,
Ottenstein, Ballance and MacCabe, PLDI 1990). A process with a loop, a wait
or a construct outside this subset raises Opaque and stays one node.
"""

from dataclasses import dataclass, field


class Opaque(Exception):
    pass


Range = tuple[int, int, int, int]  # first element, elements, low bit, bits; 0 elements or bits = all
WHOLE: Range = (0, 0, 0, 0)


def overlap(a: Range, b: Range) -> bool:
    return ((not a[1] or not b[1] or (a[0] < b[0] + b[1] and b[0] < a[0] + a[1]))
            and (not a[3] or not b[3] or (a[2] < b[2] + b[3] and b[2] < a[2] + a[3])))


@dataclass(eq=False)
class Value:
    """kind: read, const, op, mux, write, gather. op: opcode or label."""
    kind: str
    op: str
    args: list = field(default_factory=list)
    loc: dict | None = None
    width: int = 0
    slot: int = -1
    range: Range = WHOLE


@dataclass
class Output:
    slot: int
    range: Range
    nba: bool
    value: Value | None  # None for an opaque process
    loc: dict | None


@dataclass
class Flow:
    outputs: list
    reads: list          # (slot, range) of everything read
    opaque: str = ""     # why the process stays one node
    effects: int = 0     # statements without a value, such as $display


STORES = {"store": (0, False), "nba": (0, True), "nba.delay": (1, True), "drive.delay": (3, False)}
ELEM_STORES = {"store.elem": (0, False), "nba.elem": (0, True), "nba.elem.delay": (1, True)}
BIT_STORES = {"store.bits": (0, False), "nba.bits": (0, True), "nba.bits.delay": (1, True)}
WIRING = {"to2", "to4", "trunc", "zext"}
IGNORED = {"cond.x", "code.hit", "code.expr", "report.defer", "report.call", "report.call.named",
           "report.cancel", "scope.enter", "scope.leave", "activation.enter", "activation.leave"}
VALUE_OPS = {
    "add", "sub", "mul", "div", "mod", "pow", "neg", "lt", "le", "gt", "ge", "eq", "ne", "ceq", "cne",
    "weq", "wne", "match.mask", "lnot", "land", "lor", "limp", "leqv", "truth", "and", "or", "xor",
    "xnor", "not", "rand", "rnand", "ror", "rnor", "rxor", "rxnor", "shl", "shr", "ashr", "bitsel",
    "partsel", "idxpartsel", "concat", "repl", "sext", "itor", "rtoi", "rconv", "itos", "stoi",
    "str.get", "resolve", "udp", "udp.seq", "default.init", "syscall", "builtin", "pattern.format",
}


def slot_range(o: dict) -> Range:
    return (o["firstElem"], o["numElems"], o["lsb"], o["width"])


class Walker:
    def __init__(self, design: dict, process: dict):
        self.design = design
        self.process = process
        self.blocks = process["blocks"]
        self.temps: dict[int, Value] = {}
        self.reads: list = []
        self.effects = 0
        self.first_write: dict = {}
        self.succ = [self._successors(b) for b in self.blocks]
        self.widths = {p["temp"]: p["type"]["width"] for b in self.blocks for p in b["params"]}
        self.widths.update((i["result"], i["type"]["width"]) for b in self.blocks for i in b["instrs"]
                           if i["result"] is not None)

    @staticmethod
    def _successors(block: dict) -> list:
        """(target, arguments) of the terminator, true side first."""
        last = block["instrs"][-1]
        if last["op"] == "ret":
            return []
        if last["op"] not in ("br", "br.if"):
            raise Opaque(last["op"])
        out, operands = [], last["operands"]
        i = 0 if last["op"] == "br" else 1
        while i < len(operands):
            n = operands[i]["count"]
            out.append((operands[i]["id"], operands[i + 1:i + 1 + n]))
            i += 1 + n
        return out

    # --- control flow ---

    def _order(self) -> list[int]:
        state, order, stack = {}, [], [(0, 0)]
        state[0] = 1
        while stack:
            b, k = stack.pop()
            if k < len(self.succ[b]):
                stack.append((b, k + 1))
                t = self.succ[b][k][0]
                if state.get(t) == 1:
                    raise Opaque("loop")
                if t not in state:
                    state[t] = 1
                    stack.append((t, 0))
            else:
                state[b] = 2
                order.append(b)
        return order[::-1]

    def run(self) -> Flow:
        order = self._order()
        end = len(self.blocks)  # one exit after all returns
        succ = [[t for t, _ in s] or [end] for s in self.succ] + [[]]
        preds: dict[int, list] = {b: [] for b in [*order, end]}
        for b in order:
            for k, t in enumerate(succ[b]):
                preds[t].append((b, k))
        place = {b: i for i, b in enumerate([*order, end])}
        idom = {order[0]: order[0]}
        for b in [*order[1:], end]:
            common = None
            for p, _ in preds[b]:
                common = p if common is None else self._common(common, p, idom, place)
            idom[b] = common
        self._plan_writes()
        env_out: dict[int, dict] = {}
        for b in [*order, end]:
            env = self._merge(b, preds[b], idom[b], env_out, succ) if preds[b] else {}
            if b != end:
                self._block(b, env)
            env_out[b] = env
        outputs = [Output(key[1], key[2], key[0] == "n", v, self.first_write.get(key))
                   for key, v in env_out[end].items() if key[0] in "sn"]
        return Flow(outputs, self.reads, "", self.effects)

    @staticmethod
    def _common(a: int, b: int, idom: dict, place: dict) -> int:
        while a != b:
            while place[a] > place[b]:
                a = idom[a]
            while place[b] > place[a]:
                b = idom[b]
        return a

    def _merge(self, block: int, preds: list, top: int, env_out: dict, succ: list) -> dict:
        keys: dict = {}
        for p, _ in preds:
            keys.update(dict.fromkeys(env_out[p]))
        env = {}
        for key in keys:
            env[key] = self._select(block, top, succ, {
                (p, k): env_out[p].get(key) or self._default(key) for p, k in preds})
        if block < len(self.blocks):
            for i, param in enumerate(self.blocks[block]["params"]):
                self.temps[param["temp"]] = self._select(block, top, succ, {
                    (p, k): self._operand(self.succ[p][k][1][i]) for p, k in preds})
        return env

    def _select(self, block: int, top: int, succ: list, values: dict) -> Value:
        """The value that reaches block, chosen by the branches from top on."""
        first = next(iter(values.values()))
        if all(same(v, first) for v in values.values()):
            return first
        done: dict[int, Value | None] = {}

        def edge(x: int, k: int) -> Value | None:
            return values[(x, k)] if succ[x][k] == block else done[succ[x][k]]

        stack = [top]
        while stack:
            x = stack[-1]
            if x in done:
                stack.pop()
                continue
            need = [t for t in succ[x] if t != block and t not in done]
            if need:
                stack.extend(need)
                continue
            stack.pop()
            if not succ[x]:
                done[x] = None  # leaves without reaching block
            elif len(succ[x]) == 1:
                done[x] = edge(x, 0)
            else:
                a, b = edge(x, 0), edge(x, 1)
                last = self.blocks[x]["instrs"][-1]
                if a is None or b is None or same(a, b):
                    done[x] = b if a is None else a
                else:
                    done[x] = Value("mux", "mux", [self._operand(last["operands"][0]), a, b],
                                    last["loc"], max(a.width, b.width))
        result = done[top]
        assert result is not None
        return result

    # --- slots and frame variables ---

    def _plan_writes(self) -> None:
        """Slots that one process writes in ranges that meet only when equal keep a value per range."""
        ranges: dict[int, set] = {}
        for block in self.blocks:
            for i in block["instrs"]:
                op = i["op"]
                if op in STORES:
                    o = i["operands"][0]
                    if o[""] == "slot":
                        ranges.setdefault(o["id"], set()).add(slot_range(o))
                elif op in ELEM_STORES or op in BIT_STORES:
                    ranges.setdefault(i["operands"][0]["id"], set()).add(self._target(i)[0] or WHOLE)
        self.split = {s: not any(a != b and overlap(a, b) for a in r for b in r)
                      for s, r in ranges.items()}

    def _element(self, slot: int, operands: list) -> int | None:
        """The element that constant indices name, counted from the left bound of each dimension."""
        fixed = self._fixed(operands)
        dims = self.design["slots"][slot]["dims"]
        if fixed is None or len(fixed) != len(dims):
            return None
        element = 0
        for value, d in zip(fixed, dims):
            place = abs(value - d["left"])
            size = abs(d["right"] - d["left"]) + 1
            if not min(d["left"], d["right"]) <= value <= max(d["left"], d["right"]):
                return None
            element = element * size + place
        return element

    def _target(self, i: dict) -> tuple[Range | None, list]:
        """The fixed range that an element or bit store writes, or None, and its operands before the delay."""
        op, slot = i["op"], i["operands"][0]["id"]
        delays = (ELEM_STORES.get(op) or BIT_STORES[op])[0]
        rest = i["operands"][1:len(i["operands"]) - delays]
        index = rest[:-1] if op in ELEM_STORES else rest[:-2]
        low, width = 0, 0
        if op in BIT_STORES:
            at, value = self._fixed([rest[-2]]), rest[-1]
            width = (self.widths[value["id"]] if value[""] == "temp"
                     else self.design["constants"][value["id"]]["type"]["width"])
            if at is None or at[0] + width > self.design["slots"][slot]["type"]["width"]:
                return None, rest
            low = at[0]
        if not index:
            return (0, 0, low, width), rest
        element = self._element(slot, index)
        return (None if element is None else (element, 1, low, width)), rest

    def _default(self, key: tuple) -> Value:
        if key[0] == "f":
            return Value("const", "unset")
        return self._read(key[1], key[2])

    def _width(self, slot: int, r: Range) -> int:
        return r[3] or self.design["slots"][slot]["type"]["width"]

    def _read(self, slot: int, r: Range) -> Value:
        self.reads.append((slot, r))
        return Value("read", "read", [], None, self._width(slot, r), slot, r)

    def _load(self, env: dict, slot: int, r: Range) -> Value:
        held = [(k[2], v) for k, v in env.items() if k[0] == "s" and k[1] == slot and overlap(k[2], r)]
        if not held:
            return self._read(slot, r)
        for k, v in held:
            if k == r or k == WHOLE:
                return v if k == r else cut(v, r)
        parts = []
        low = r[2]
        high = low + self._width(slot, r)
        for k, v in sorted(held, key=lambda h: h[0][2]):
            if k[1] or r[1]:
                raise Opaque("element read back")
            if k[2] > low:
                parts.append((low, self._read(slot, (0, 0, low, k[2] - low))))
            parts.append((k[2], v))
            low = k[2] + k[3]
        if low < high:
            parts.append((low, self._read(slot, (0, 0, low, high - low))))
        g = Value("gather", "concat", [v for _, v in parts], None, high - r[2])
        g.parts = [(p - r[2], v) for p, v in parts]
        return g

    def _write(self, env: dict, nba: bool, slot: int, r: Range, value: Value, loc: dict,
               extra: list | None = None) -> None:
        kind = "n" if nba else "s"
        whole = extra is not None or not self.split.get(slot, True)
        key = (kind, slot, WHOLE if whole else r)
        if whole and (extra is not None or r != WHOLE):
            old = env.get(key) or self._default(key)
            value = Value("write", "write", [old, *(extra or []), value], loc, old.width)
        env[key] = value
        self.first_write[key] = min(self.first_write.get(key) or loc, loc, key=position)

    # --- instructions ---

    def _operand(self, o: dict) -> Value:
        if o[""] == "temp":
            return self.temps[o["id"]]
        if o[""] == "const":
            t = self.design["constants"][o["id"]]["type"]
            return Value("const", str(o["id"]), [], None, t["width"])
        raise Opaque(f"operand {o['']}")

    def _block(self, b: int, env: dict) -> None:
        for i in self.blocks[b]["instrs"]:
            op, operands, loc = i["op"], i["operands"], i["loc"]
            if op in ("br", "br.if", "ret"):
                continue
            v = None
            if op == "load":
                v = self._load(env, operands[0]["id"], slot_range(operands[0]))
            elif op == "load.elem":
                slot, index = operands[0]["id"], [self._operand(o) for o in operands[1:]]
                element = self._element(slot, operands[1:])
                if element is not None:
                    v = self._load(env, slot, (element, 1, 0, 0))
                else:
                    v = Value("op", "element", [self._load(env, slot, WHOLE), *index], loc)
            elif op in STORES and operands[0][""] == "slot":
                delays, nba = STORES[op]
                if len(operands) != 2 + delays:
                    raise Opaque(op)
                self._write(env, nba, operands[0]["id"], slot_range(operands[0]),
                            self._operand(operands[1]), loc)
            elif op in ELEM_STORES or op in BIT_STORES:
                nba = (ELEM_STORES.get(op) or BIT_STORES[op])[1]
                target, rest = self._target(i)
                values = [self._operand(o) for o in rest]
                self._write(env, nba, operands[0]["id"], target or WHOLE, values[-1], loc,
                            values[:-1] if target is None else None)
            elif op == "fload":
                o = operands[0]
                v = env.get(("f", o["id"], WHOLE)) or Value("const", "unset")
                if o["width"]:
                    v = cut(v, (0, 0, o["lsb"], o["width"]))
            elif op == "fstore":
                o, value = operands[0], self._operand(operands[-1])
                if o[""] != "frame" or len(operands) != 2:
                    raise Opaque(op)
                key = ("f", o["id"], WHOLE)
                if o["width"]:
                    value = Value("write", "write", [env.get(key) or Value("const", "unset"), value], loc)
                env[key] = value
            elif op == "select":
                v = Value("mux", "mux", [self._operand(o) for o in operands], loc)
            elif op == "call":
                v = self._call(operands, loc)
            elif op in WIRING:
                a = self._operand(operands[0])
                v = a if a.kind != "const" else Value("const", a.op, [], None, i["type"]["width"])
            elif op == "truth" and self._operand(operands[0]).width == 1:
                v = self._operand(operands[0])
            elif op in ("partsel", "bitsel") and self._fixed(operands[1:]) is not None:
                w = i["type"]["width"]
                v = cut(self._operand(operands[0]), (0, 0, self._fixed(operands[1:])[0], w))
                if v.kind == "op" and v.op == "slice" and v.loc is None:
                    v.loc = loc
            elif op in ("syscall", "builtin") and i["result"] is None:
                self.effects += 1
            elif op in VALUE_OPS:
                label = op
                args = []
                for o in operands:
                    if o[""] == "text" and op in ("syscall", "builtin"):
                        label = o["text"]
                    elif o[""] == "slot":
                        args.append(self._load(env, o["id"], slot_range(o)))
                    elif o[""] in ("temp", "const"):
                        args.append(self._operand(o))
                    elif o[""] not in ("text", "type", "name", "pattern"):
                        raise Opaque(f"{op} {o['']}")
                v = Value("op", label, args, loc)
            elif op not in IGNORED:
                raise Opaque(op)
            if i["result"] is not None:
                if v is None:
                    raise Opaque(op)
                if v.kind != "read" or v.width == 0:
                    v.width = v.width or i["type"]["width"]
                self.temps[i["result"]] = v

    def _fixed(self, operands: list) -> list | None:
        """The values of constant operands without x or z, else None."""
        out = []
        for o in operands:
            c = self.design["constants"][o["id"]] if o[""] == "const" else None
            if c is None or any(c["bWords"]) or len(c["aWords"]) != 1:
                return None
            w = c["type"]["width"]
            value = c["aWords"][0]
            out.append(value - (1 << w) if c["type"]["kind"] == "S2" and value >> (w - 1) & 1 else value)
        return out

    def _call(self, operands: list, loc: dict) -> Value:
        target = self.design["subroutines"][operands[0]["id"]]
        reads, writes = subroutine_slots(self.design, operands[0]["id"])
        if writes:
            raise Opaque("call that writes")
        args = [self._operand(o) for o in operands[1:]] + [self._read(s, r) for s, r in reads]
        return Value("op", "call " + target["name"].rsplit(".", 1)[-1], args, loc)


def position(loc: dict) -> tuple:
    return (loc["file"], loc["line"], loc["column"])


def same(a: Value, b: Value) -> bool:
    return a is b or (a.kind == b.kind and a.kind in ("read", "const")
                      and (a.op, a.slot, a.range, a.width) == (b.op, b.slot, b.range, b.width))


def cut(v: Value, r: Range) -> Value:
    """Bits of a value: a narrower read where the wiring allows, else a slice node."""
    low, width = r[2], r[3]
    if v.kind == "read" and not r[1] and (not v.range[3] or low + width <= v.range[3]):
        return Value("read", "read", [], None, width or v.width, v.slot,
                     (v.range[0], v.range[1], v.range[2] + low, width or v.range[3]))
    if v.kind == "gather" and width:
        for start, part in v.parts:
            if start <= low and low + width <= start + part.width:
                return part if (start, part.width) == (low, width) else cut(part, (0, 0, low - start, width))
    if v.kind == "const" or r == WHOLE:
        return v
    return Value("op", "slice", [v], v.loc, width)


def subroutine_slots(design: dict, index: int) -> tuple[list, bool]:
    """The slots that a function reads, itself or through others, and whether it writes one."""
    reads, writes, seen, todo = [], False, set(), [index]
    while todo:
        n = todo.pop()
        if n in seen:
            continue
        seen.add(n)
        for block in design["subroutines"][n]["blocks"]:
            for i in block["instrs"]:
                store = i["op"].startswith(("store", "nba", "drive"))
                for k, o in enumerate(i["operands"]):
                    if o[""] == "slot":
                        if store and k == 0:
                            writes = True
                        else:
                            reads.append((o["id"], slot_range(o)))
                    elif o[""] == "subroutine":
                        todo.append(o["id"])
    return list(dict.fromkeys(reads)), writes


def opaque_flow(design: dict, process: dict, why: str) -> Flow:
    reads: dict = {}
    for block in process["blocks"]:
        for i in block["instrs"]:
            store = i["op"].startswith(("store", "nba", "drive"))
            for k, o in enumerate(i["operands"]):
                if o[""] == "slot" and not (store and k == 0):
                    reads[(o["id"], slot_range(o))] = None
                elif o[""] == "subroutine":
                    reads.update(dict.fromkeys(subroutine_slots(design, o["id"])[0]))
    outputs = [Output(w["slot"], slot_range(w), False, None, process["loc"]) for w in process["writes"]]
    return Flow(outputs, list(reads), why)


def flow(design: dict, process: dict) -> Flow:
    try:
        return Walker(design, process).run()
    except Opaque as e:
        return opaque_flow(design, process, str(e))
