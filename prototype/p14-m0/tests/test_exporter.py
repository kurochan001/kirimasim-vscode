# Copyright (c) 2026 The kirimasim Authors
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

"""The expected graphs are written by hand from shapes.sv, not taken from the exporter.

data/shapes.sir and data/shapes.json are the output of kirimasim 0.7.1 for it:
    kirimasim --dump-sir=1 --top=shapes shapes.sv
    kirimasim inspect --depth=all --format=json --top=shapes shapes.sv
"""

import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "exporter"))

import flow  # noqa: E402
import graph  # noqa: E402
import sir  # noqa: E402

RTL = (HERE / "data/shapes.sv").read_text(encoding="utf-8").splitlines()


def line(text: str) -> int:
    """The number of the only line of shapes.sv that has the text."""
    found = [k for k, row in enumerate(RTL, 1) if text in row]
    assert len(found) == 1, (text, found)
    return found[0]


def edges(g: dict) -> set[str]:
    name = {n["id"]: f"{n['kind']} {n['label']}@{n['loc']['line']}" if n["loc"] and n["kind"] not in
            ("reg", "latch", "instance", "comb", "assign", "port-expression", "process")
            else f"{n['kind']} {n['label']}" for n in g["nodes"]}
    return {" ".join(filter(None, (
        name[e["from"]] + (f".{e['fromPort']}" if e["fromPort"] else ""), "->",
        name[e["to"]] + (f".{e['toPort']}" if e["toPort"] else ""),
        f"{e['signal']}{e['bits']}" if e["signal"] else "", str(e["width"])))) for e in g["edges"]}


class Shapes(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        cls.design = graph.Design(sir.parse((HERE / "data/shapes.sir").read_text(encoding="utf-8")),
                                  json.loads((HERE / "data/shapes.json").read_text(encoding="utf-8")))
        cls.index = {i["definition"]: k for k, i in enumerate(cls.design.instances)}

    def build(self, module: str, level: str) -> dict:
        return graph.build(self.design, self.index[module], level)

    def check(self, module: str, level: str, expected: str) -> dict:
        g = self.build(module, level)
        self.assertEqual(edges(g), {" ".join(row.split()) for row in expected.strip().splitlines()})
        self.assertTrue(all(n["loc"] for n in g["nodes"] if n["kind"] not in ("port", "source")))
        return g

    def test_register_with_reset(self):
        self.check("child", "assign", """
            port d -> assign any d 4
            assign any -> port any any 1
            port clk -> reg q.clock clk 1
            port rst_n -> reg q.clock rst_n 1
            port rst_n -> reg q rst_n 1
            port d -> reg q d 4
            reg q -> port q q 4""")
        at, add = line("if (!rst_n)"), line("else q <= d")
        g = self.check("child", "operator", f"""
            port d -> op ror@{line('assign any')}.i0 d 4
            op ror@{line('assign any')} -> port any any 1
            port rst_n -> op lnot@{at}.i0 rst_n 1
            op lnot@{at} -> mux mux@{at}.s 1
            port d -> op add@{add}.i0 d 4
            op add@{add} -> mux mux@{at}.f 4
            mux mux@{at} -> reg q.d 4
            port clk -> reg q.clock clk 1
            port rst_n -> reg q.clock rst_n 1
            reg q -> port q q 4""")
        self.assertEqual({n["label"]: n["constants"] for n in g["nodes"] if "constants" in n},
                         {"mux": {"t": "4'h0"}, "add": {"i1": "4'h1"}})

    def test_case_with_shared_item_and_priority_if(self):
        self.check("selects", "assign", """
            port sel -> comb y sel 2
            port a -> comb y a 4
            port b -> comb y b 4
            comb y -> port y y 4
            port sel -> comb n sel 2
            port a -> comb n a 4
            comb n -> port n n 4
            port a -> comb s a[0] 1
            port a -> comb s a[1] 1
            port b -> comb s b[1] 1
            port b -> comb s b[2] 1
            comb s -> port s s 1""")
        g = self.build("selects", "operator")
        cases = [n for n in g["nodes"] if n["kind"] == "case"]
        into = [sorted((e["toPort"], e["signal"]) for e in g["edges"] if e["to"] == c["id"]) for c in cases]
        # y: three compared values, of which two take a; n: a at 2'd1, else 0
        self.assertIn([("c0", "a"), ("c1", "a"), ("c2", "b"), ("default", None), ("s", "sel")], into)
        self.assertEqual(sorted(n["kind"] for n in g["nodes"] if n["kind"] != "port"),
                         sorted(["case", "op", "case", "mux", "mux"]))

    def test_part_writes_latch_and_read_back(self):
        self.check("parts", "assign", """
            port a -> comb y[3:0] a[7:4] 4
            port a -> comb y[7:4] a[3:0] 4
            port s -> comb y[7:4] s 1
            comb y[3:0] -> port y y 8
            comb y[7:4] -> port y y 8
            port a -> comb n a[7:4] 4
            comb n -> port n n 4
            port s -> latch l s 1
            port a -> latch l a[0] 1
            latch l -> latch l l 1
            latch l -> port l l 1""")
        sel, add, lat = line("s ? a[3:0]"), line("n = y[3:0]"), line("always_latch")
        self.check("parts", "operator", f"""
            port a -> port y a[7:4] 4
            port s -> mux mux@{sel}.s s 1
            port a -> mux mux@{sel}.t a[3:0] 4
            mux mux@{sel} -> port y y 8
            port a -> op add@{add}.i0 a[7:4] 4
            op add@{add} -> port n n 4
            port s -> mux mux@{lat}.s s 1
            port a -> mux mux@{lat}.t a[0] 1
            latch l -> mux mux@{lat}.f l 1
            mux mux@{lat} -> latch l.d 1
            latch l -> port l l 1""")

    def test_array_elements(self):
        # m is declared [4:1], so m[1] is element 3; k[1][2] is element 1 * 3 + 2
        w, r, b = line("m[wa] <= wd"), line("assign rd"), line("assign b")
        self.check("arrays", "assign", """
            port we -> reg m we 1
            port wa -> reg m wa 2
            port wd -> reg m wd 8
            reg m -> reg m m 8
            port clk -> reg m.clock clk 1
            port wd -> reg k{5} wd 8
            port clk -> reg k{5}.clock clk 1
            reg m -> assign rd m 8
            port ra -> assign rd ra 2
            assign rd -> port rd rd 8
            reg m -> assign last m{3} 8
            assign last -> port last last 8
            reg k{5} -> assign b k{5}[5] 1
            assign b -> port b b 1""")
        self.check("arrays", "operator", f"""
            port we -> mux mux@{w}.s we 1
            port wa -> write write@{w}.i1 wa 2
            port wd -> write write@{w}.i2 wd 8
            reg m -> write write@{w}.i0 m 8
            write write@{w} -> mux mux@{w}.t 8
            reg m -> mux mux@{w}.f m 8
            mux mux@{w} -> reg m.d 8
            port clk -> reg m.clock clk 1
            port wd -> reg k{{5}}.d wd 8
            port clk -> reg k{{5}}.clock clk 1
            reg m -> op element@{r}.i0 m 8
            port ra -> op element@{r}.i1 ra 2
            op element@{r} -> port rd rd 8
            reg m -> port last m{{3}} 8
            reg k{{5}} -> port b k{{5}}[5] 1""")
        self.assertGreater(b, r)

    def test_parts_joined_and_cut_again(self):
        inv, neg = line("y = ~u"), line("z = -h")
        g = self.build("slices", "operator")
        join = [n["id"] for n in g["nodes"] if n["label"] == "concat"]
        self.assertEqual(len(join), 2)
        into = sorted(sorted((e["toPort"], f"{e['signal']}{e['bits']}") for e in g["edges"] if e["to"] == j)
                      for j in join)
        # h[1:0] and h[7:6] are never written, so they are read from outside
        self.assertEqual(into, [[("i0", "a[3:0]"), ("i1", "b[3:0]")],
                                [("i0", "h[1:0]"), ("i1", "a[7:4]"), ("i2", "h[7:6]")]])
        self.assertEqual({n["loc"]["line"] for n in g["nodes"] if n["label"] in ("not", "neg")}, {inv, neg})
        self.assertLessEqual({"port a -> port t a[6:5] 2"}, edges(g))  # c[2:1] of c = a[7:4]
        self.assertEqual({e for e in edges(g) if "port o" in e}, {"port b -> port o b[6:5] 2"})
        # x = e[5:2] takes two bits from each half
        self.assertEqual({e for e in edges(g) if "port x" in e},
                         {"port a -> port x a[3:2] 2", "port b -> port x b[5:4] 2"})
        # s is an output of its own, so its multiplexer is not swallowed by a case for m
        self.assertEqual([n["kind"] for n in g["nodes"] if n["kind"] in ("mux", "case")], ["mux", "mux"])
        # only the upper half of e drives o
        self.assertEqual({e for e in edges(self.build("slices", "assign")) if "-> assign o" in e},
                         {"assign e[7:4] -> assign o e[6:5] 2"})

    def test_loop_stays_one_node_and_function_is_a_call(self):
        self.check("loops", "assign", """
            port a -> comb y a 4
            comb y -> port y y 4
            port a -> assign z a 4
            assign z -> port z z 4""")
        g = self.build("loops", "operator")
        self.assertEqual(g["opaque"], {"loop": 1})
        self.assertEqual([(n["kind"], n["why"]) for n in g["nodes"] if n["kind"] == "process"],
                         [("process", "loop")])
        self.assertIn("call swap", [n["label"] for n in g["nodes"]])

    def test_top_folds_its_children(self):
        # Ports that only copy a signal are wires; .d(m & n) is a node of its own.
        g = self.check("shapes", "assign", """
            port sel -> instance u_selects.sel sel 2
            port a -> instance u_selects.a a 4
            port b -> instance u_selects.b b 4
            instance u_selects.y -> port-expression u_child.d u_selects.y 4
            instance u_selects.n -> port-expression u_child.d u_selects.n 4
            port-expression u_child.d -> instance u_child.d u_child.d 4
            port clk -> instance u_child.clk clk 1
            port rst_n -> instance u_child.rst_n rst_n 1
            instance u_child.q -> port y u_child.q 4
            instance u_child.any -> port z u_child.any 1
            port w -> instance u_parts.a w 8
            port s -> instance u_parts.s s 1
            port clk -> instance u_arrays.clk clk 1
            port s -> instance u_arrays.we s 1
            port sel -> instance u_arrays.wa sel 2
            port a -> instance u_arrays.ra a[1:0] 2
            port w -> instance u_arrays.wd w 8
            port a -> instance u_loops.a a 4
            port w -> instance u_slices.a w 8
            instance u_arrays.rd -> instance u_slices.b u_arrays.rd 8""")
        lines = {n["label"]: n["loc"]["line"] for n in g["nodes"] if n["kind"] == "instance"}
        self.assertEqual(lines, {name: line(f" {name} (") for name in lines})

    def test_same_input_gives_the_same_text(self):
        for level in graph.LEVELS:
            once, again = (json.dumps(self.build("shapes", level), sort_keys=True) for _ in range(2))
            self.assertEqual(once, again)

    def test_cones_cross_the_hierarchy(self):
        g = graph.build_flat(self.design, "assign")
        start = g["starts"]["u_child.q"]
        self.assertEqual([g["nodes"][n]["label"] for n in start], ["u_child.q"])
        self.assertEqual(start, g["starts"]["y"])  # y only copies the output of the child
        near, far = (graph.cone(g, start, k) for k in (1, 2))
        self.assertTrue({n["label"] for n in near["nodes"]} >= {"u_child.q", "u_child.d"})
        self.assertTrue({"u_selects.y", "u_selects.n"} <= {n["label"] for n in far["nodes"]}
                        - {n["label"] for n in near["nodes"]})


class Branches(unittest.TestCase):
    def test_block_parameters_and_a_path_that_misses_the_merge(self):
        """bb0: c0 ? bb2(s2) : bb1; bb1: c1 ? bb3 : bb2(s3), or its sides swapped; bb2(p): y = p; bb3: y = s4"""
        bit = {"kind": "U4", "width": 1}
        at = {"file": 0, "line": 1, "column": 1}

        def slot(n):
            return {"": "slot", "id": n, "edge": "Any", "firstElem": 0, "numElems": 0, "lsb": 0, "width": 0}

        def temp(n):
            return {"": "temp", "id": n}

        def to(n, *args):
            return [{"": "block", "id": n, "count": len(args)}, *args]

        def instr(op, result, *operands):
            return {"op": op, "type": bit, "result": result, "operands": list(operands), "loc": at}

        for swapped in (False, True):
            with self.subTest(swapped=swapped):
                sides = [to(2, temp(3)), to(3)] if swapped else [to(3), to(2, temp(3))]
                self.branches(bit, at, slot, temp, to, instr, sides,
                              "mux(s1,mux(s0,s2,s3),s4)" if swapped else "mux(s1,s4,mux(s0,s2,s3))")

    def branches(self, bit, at, slot, temp, to, instr, sides, last):
        blocks = [
            {"params": [], "instrs": [*(instr("load", n, slot(n)) for n in range(5)),
                                      instr("br.if", None, temp(0), *to(2, temp(2)), *to(1))]},
            {"params": [], "instrs": [instr("br.if", None, temp(1), *sides[0], *sides[1])]},
            {"params": [{"temp": 5, "type": bit}], "instrs": [instr("store", None, slot(5), temp(5)),
                                                              instr("br", None, *to(4))]},
            {"params": [], "instrs": [instr("store", None, slot(5), temp(4)), instr("br", None, *to(4))]},
            {"params": [], "instrs": [instr("ret", None)]}]
        design = {"slots": [{"type": bit, "dims": []}] * 6, "constants": [], "subroutines": []}

        def text(v):
            return f"s{v.slot}" if v.kind == "read" else f"{v.op}({','.join(text(a) for a in v.args)})"

        f = flow.flow(design, {"blocks": blocks, "loc": at, "writes": []})
        self.assertEqual(f.opaque, "")
        self.assertEqual([text(o.value) for o in f.outputs],
                         [f"mux(s0,mux(s0,s2,s3),{last})"])


class Reader(unittest.TestCase):
    def test_strings_and_values(self):
        d = sir.parse('sir 1 design{sources=["a \\"b\\".sv","c\\\\d{;}.sv"];n=-3;x=none;f=false;'
                      'l=[r{op=br.if;},r{op=load.elem;}];}\n')
        self.assertEqual(d["sources"], ['a "b".sv', "c\\d{;}.sv"])
        self.assertEqual((d["n"], d["x"], d["f"]), (-3, None, False))
        self.assertEqual([r["op"] for r in d["l"]], ["br.if", "load.elem"])

    def test_other_formats_are_refused(self):
        for text in ("; sir format 0\n", "sir 2 design{}", "sir 1 slot{}", "sir 1 design{a=1;} x{}"):
            with self.assertRaises(sir.SirError):
                sir.parse(text)


if __name__ == "__main__":
    unittest.main()
