"""IO-05: saved static designs, hierarchy and declared shapes (T13, T40)."""

import base64
import copy
import hashlib
import json
import sys
from unittest.mock import patch

from support import EXAMPLE, ReaderCase, write_json
from kirimasim_reader.records import BLOCK


class DesignTests(ReaderCase):
    def setUp(self):
        super().setUp()
        self.doc = json.loads((EXAMPLE / "design.json").read_text(encoding="utf-8"))

    def test_design_positions_and_declared_types(self):
        opened = self.ok("results.open", path="docs/example/design.json")
        self.assertEqual((opened["kind"], opened["roots"], opened["total"]), ("design", 1, 4))
        run = opened["runId"]
        self.assertEqual(self.ok("results.list", runId=run, view="design", filter={"parent": ""})["items"][0],
                         {"itemId": "p1", "name": "demo", "label": "demo", "definition": "demo",
                          "kind": "module", "parameters": 0, "ports": 0, "children": 3})
        args = {"runId": run, "view": "design", "filter": {"parent": "p1"}, "limit": 2}
        page = self.ok("results.list", **args)
        self.assertEqual([i["label"] for i in page["items"]], ["link", "\\child.0 "])
        self.assertEqual(page["matched"], 3)
        self.fails("STALE_REFERENCE", "results.list", **(args | {"filter": {"parent": ""}}), cursor=page["next"])
        self.assertEqual(self.ok("results.list", **args, cursor=page["next"])["items"][0]["itemId"], "p4")
        self.fails("STALE_REFERENCE", "results.list", runId=run, view="design", filter={"parent": "p5"})
        self.fails("INVALID_INPUT", "results.list", runId=run, view="design", filter={"parent": "p1", "kind": "module"})
        leaf = self.ok("results.detail", runId=run, itemId="p3")
        self.assertEqual(leaf["name"], "demo.\\child.0 ")
        self.assertEqual(leaf["location"], {"file": "test/fixtures/design.sv", "line": "5"})
        d, a, single, scalar, mem, link = leaf["ports"]
        self.assertEqual(d["type"]["packed"], [{"left": "31", "right": "16"}])
        self.assertEqual(a["type"]["packed"], [{"left": "0", "right": "7"}])
        self.assertEqual((single["vector"], scalar["vector"]), (True, False))
        self.assertEqual(mem["type"]["packed"], [{"left": "2", "right": "0"}, {"left": "3", "right": "1"}])
        self.assertEqual(mem["type"]["unpacked"], [{"left": "4", "right": "5"}])
        self.assertEqual(link["interface"]["path"], "demo.link")
        self.assertNotIn("size", link)
        self.assertNotIn("direction", link)
        hole = self.ok("results.detail", runId=run, itemId="p4")["ports"][1]
        self.assertEqual(hole, {"index": 1, "kind": "null"})
        n, mask = leaf["parameters"]
        self.assertEqual((n["override"], n["value"]["dec"], len(n["value"]["bin"])), ("assignment", "16", 32))
        self.assertEqual(mask["value"], {"bin": "10xz"})

    def test_t40_integral_parameters_allow_both_interpretations_of_the_recorded_bits(self):
        param = self.doc["instances"][2]["parameters"][0]
        for bits, dec in (("1101", "-3"), ("1101", "13"), ("1", "-1"), ("1", "1"),
                          ("0000", "0"), ("0111", "007"), ("1" * 64, "18446744073709551615"),
                          ("1" + "0" * 64, "-18446744073709551616"), ("1" * 96, "-1"),
                          ("0001", None), ("10XZ", None)):
            with self.subTest(bits=bits, dec=dec):
                param["value"] = {"bin": bits} if dec is None else {"bin": bits, "dec": dec}
                run = self.ok("results.open", path=self.put("parameter.json", self.doc))
                leaf = self.ok("results.detail", runId=run["runId"], itemId="p3")
                self.assertEqual(leaf["parameters"][0]["value"], param["value"])
                self.ok("results.close", runId=run["runId"])

    def test_t40_long_decimals_keep_their_text_without_disabling_conversion_limits(self):
        n = sys.int_info.default_max_str_digits
        # Generate the decimal text without converting an oversized integer.
        value = {"bin": format(10 ** n, "b"), "dec": "1" + "0" * n}
        params = self.doc["instances"][2]["parameters"]
        params[0]["value"] = value
        params[1]["value"] = {"bin": "0011", "dec": "0" * n + "3"}
        run = self.ok("results.open", path=self.put("wide.json", self.doc))
        first, second = self.ok("results.detail", runId=run["runId"], itemId="p3")["parameters"]
        self.assertEqual(first["value"], value | {"decimalUnchecked": True})
        self.assertEqual(second["value"], params[1]["value"])

    def test_t40_inconsistent_decimal_value_is_quarantined(self):
        for bits, dec in (("1101", "12"), ("1101", "-2"), ("1101", "29"), ("0011", "-13"),
                          ("0", "-2"), ("10XZ", "2"), ("1" * 64, "18446744073709551614"),
                          ("1" + "0" * 64, "-18446744073709551615")):
            with self.subTest(bits=bits, dec=dec):
                self.doc["instances"][2]["parameters"][0]["value"] = {"bin": bits, "dec": dec}
                error = self.fails("INTEGRITY_ERROR", "results.open", path=self.put("parameter.json", self.doc))
                self.assertEqual(error["field"], "instances[2].parameters[0].value.dec")
                self.assertEqual(self.service.store.runs, {})

    def test_t40_concatenated_ports_use_only_recorded_widths(self):
        def data(index, size):
            return dict(index=index, direction="input", kind="data",
                        type=dict(text="logic", packed=[], unpacked=[], size=size))

        port = data(0, 8) | {"kind": "multi", "parts": [data(0, 3), data(1, 5)]}
        self.doc["instances"][0]["ports"] = [port]

        def read():
            run = self.ok("results.open", path=self.put("grouped.json", self.doc))
            return self.ok("results.detail", runId=run["runId"], itemId="p1")["ports"][0]

        self.assertEqual([p["type"]["size"] for p in read()["parts"]], ["3", "5"])
        for parts in ([], [data(0, 3)], [data(0, 3), data(1, 6)]):
            port["parts"] = parts
            error = self.fails("INTEGRITY_ERROR", "results.open", path=self.put("grouped.json", self.doc))
            self.assertEqual(error["field"], "instances[0].ports[0].parts")

        # A type or port may lack a size. Never infer it from the other parts.
        port["parts"] = [data(0, 3), data(1, 5)]
        del port["parts"][1]["type"]["size"]
        self.assertNotIn("size", read()["parts"][1]["type"])
        del port["type"]["size"]
        port["parts"][1]["size"] = 5
        self.assertNotIn("size", read()["type"])
        port["size"] = 2**53 + 4
        port["parts"][1]["size"] = 2**53 + 1
        self.assertEqual(read()["size"], str(2**53 + 4))
        port["parts"][1]["size"] -= 1
        self.fails("INTEGRITY_ERROR", "results.open", path=self.put("grouped.json", self.doc))

    def test_nearest_exported_parent_preserves_scope_and_file_order(self):
        paths = ["top.\\u.a[2] .g[3].child", "top.\\u.a[2] ", "top.a[1]", "top", "top.a[0]", "other.gen.x"]
        self.doc["instances"] = [dict(self.doc["instances"][0], path=p) for p in paths]
        run = self.ok("results.open", path=self.put("d.json", self.doc))["runId"]

        def children(parent):
            return [i["label"] for i in self.ok("results.list", runId=run, view="design",
                                               filter={"parent": parent})["items"]]

        self.assertEqual(children(""), ["top", "other.gen.x"])
        self.assertEqual(children("p4"), ["\\u.a[2] ", "a[1]", "a[0]"])
        self.assertEqual(children("p2"), ["g[3].child"])
        self.assertEqual(children("p1"), [])
        self.assertEqual([i["name"] for i in self.all_items(run, "design")], paths)

    def test_t13_parent_outside_selection_and_string_bytes(self):
        root, leaf = self.doc["instances"][0], self.doc["instances"][2]
        leaf.update(path="demo.nested.group.raw", parentPath="demo.nested")
        string = dict(kind="value", name="TEXT", local=False, override="assignment", constType="string", value="ÿ")
        leaf["parameters"] = [dict(string, valueHex="ff"), dict(string, name="UTF8")]
        parent = dict(root, path="demo.nested", parentPath="demo")
        for rows, included, label in [
                ([leaf], False, "demo.nested.group.raw"),
                ([leaf, root], False, "nested.group.raw"),
                ([leaf, root, parent], True, "group.raw")]:
            with self.subTest(rows=len(rows)):
                self.doc["instances"] = rows
                run = self.ok("results.open", path=self.put("selected.json", self.doc))["runId"]
                item = self.ok("results.detail", runId=run, itemId="p1")
                self.assertEqual((item["parentPath"], item["parentExported"]), ("demo.nested", included))
                raw, utf8 = item["parameters"]
                self.assertEqual(raw["value"], utf8["value"])
                self.assertEqual(bytes.fromhex(raw["valueHex"]), b"\xff")
                self.assertNotIn("valueHex", utf8)
                self.assertEqual(utf8["value"].encode(), b"\xc3\xbf")
                self.assertEqual(self.all_items(run, "design")[0]["label"], label)

    def test_t13_reject_contradictory_parent_and_malformed_bytes(self):
        for parent in ("demo", "demo.other", "demo.nested.raw", "demo.nested.\\partial"):
            with self.subTest(parent=parent):
                base = self.doc["instances"][0]
                doc = dict(self.doc, instances=[base, dict(base, path="demo.nested", parentPath="demo"),
                                                dict(base, path="demo.nested.raw", parentPath=parent)])
                error = self.fails("INTEGRITY_ERROR", "results.open", path=self.put("bad.json", doc))
                self.assertEqual(error["field"], "instances[2].parentPath")
        for bad in ("ff1", "FF", "gg", "00 ff", "ff\n"):
            with self.subTest(bad=bad):
                p = dict(kind="value", name="S", override="none", local=True, constType="string", value="ÿ", valueHex=bad)
                self.doc["instances"][0]["parameters"] = [p]
                error = self.fails("INTEGRITY_ERROR", "results.open", path=self.put("bad.json", self.doc))
                self.assertEqual(error["field"], "instances[0].parameters[0].valueHex")
        self.doc["instances"][0]["parameters"] = []
        self.doc["instances"][2]["parameters"][0]["valueHex"] = "ff"
        self.fails("INTEGRITY_ERROR", "results.open", path=self.put("bad.json", self.doc))

    def test_partial_information_and_new_fields(self):
        instance = self.doc["instances"][2]
        port = instance["ports"][0]
        port.pop("size")
        port["type"].pop("size")
        port["type"]["packed"][0]["right"] = -(2**60 + 1)
        instance["parameters"] += [
            dict(kind="type", name="T", override="defparam", local=False, type=port["type"]),
            dict(kind="value", name="S", override="none", local=True, constType="string", value=""),
        ]
        instance["location"]["file"] = "command:ignored"
        instance.update(future=["ignored"])
        run = self.ok("results.open", path=self.put("d.json", self.doc))["runId"]
        item = self.ok("results.detail", runId=run, itemId="p3")
        self.assertNotIn("future", item)
        self.assertNotIn("size", item["ports"][0])
        self.assertEqual(item["parameters"][-2]["type"]["packed"][0]["right"], str(-(2**60 + 1)))
        self.assertEqual(item["parameters"][-1]["value"], "")
        self.assertEqual(item["location"]["file"], "command:ignored")
        self.put("d.json", {})
        self.assertIn("changed", self.ok("results.detail", runId=run, itemId="p3"))

    def test_large_design_detail_in_verified_blocks(self):
        leaf = self.doc["instances"][2]
        port = leaf["ports"][0]
        leaf["ports"] = [dict(port, index=i, name=f"port{i}") for i in range(4096)]
        leaf["parameters"].append(dict(kind="value", name="S", override="none", local=True,
                                       constType="string", value="測定😀" * 16000))
        self.doc["instances"][0]["parameters"] = [dict(leaf["parameters"][-1], value="a" * BLOCK)]
        write_json(self.root / "wide.json", self.doc, compact=True)
        run = self.ok("results.open", path="wide.json")["runId"]
        ref = {"runId": run, "itemId": "p3"}
        self.fails("LIMIT_EXCEEDED", "results.detail", **ref)
        data = bytearray()
        digest = None
        while True:
            reply = self.ok("results.detail", **ref, designBlock=True, offset=len(data))
            block = reply["designBlock"]
            self.assertEqual((reply["runId"], reply["itemId"], block["offset"]), (run, "p3", len(data)))
            self.assertNotIn("ports", reply)
            digest = digest or block["sha256"]
            self.assertEqual(block["sha256"], digest)
            part = base64.b64decode(block["base64"], validate=True)
            self.assertTrue(0 < len(part) <= BLOCK)
            data.extend(part)
            if block["next"] is None:
                break
            self.assertEqual(block["next"], len(data))
            # A second large instance evicts the first encoding. Both can still resume.
            other = self.ok("results.detail", runId=run, itemId="p1", designBlock=True)
            self.assertEqual(other["designBlock"]["next"], BLOCK)
            self.assertNotEqual(other["designBlock"]["sha256"], digest)
        self.assertEqual(block["size"], len(data))
        self.assertEqual(hashlib.sha256(data).hexdigest(), digest)
        detail = json.loads(data)
        self.assertEqual(detail, self.service.detail(ref))
        self.assertEqual([p["index"] for p in detail["ports"]], list(range(4096)))
        self.assertEqual(detail["ports"][-1]["type"]["packed"], [{"left": "31", "right": "16"}])
        self.assertEqual(detail["parameters"][1]["value"], {"bin": "10xz"})
        self.assertEqual(detail["parameters"][-1]["value"], "測定😀" * 16000)
        tail = self.ok("results.detail", runId=run, itemId="p1", designBlock=True, offset=BLOCK)
        self.assertIsNone(tail["designBlock"]["next"])
        self.assertEqual(tail["designBlock"]["sha256"], other["designBlock"]["sha256"])

        self.ok("results.detail", **ref, designBlock=True, offset=0)
        self.put("wide.json", {})
        changed = self.ok("results.detail", **ref, designBlock=True, offset=BLOCK)
        self.assertIn("changed", changed)
        self.assertNotIn("designBlock", changed)
        self.assertNotIn("ports", changed)
        self.ok("results.close", runId=run)
        self.fails("STALE_REFERENCE", "results.detail", **ref, designBlock=True, offset=BLOCK)

    def test_design_blocks_recheck_the_whole_file_at_the_ends_only(self):
        # One parameter can span several frames by itself.
        value = self.doc["instances"][2]["parameters"][1]["value"]
        value["bin"] = "10xz" * BLOCK
        path = self.root / "mask.json"
        write_json(path, self.doc, compact=True)
        run = self.ok("results.open", path="mask.json")["runId"]
        ref = {"runId": run, "itemId": "p3", "designBlock": True}
        root = self.service.root
        with patch.object(root, "read", wraps=root.read) as read:
            for i in range(5):
                block = self.ok("results.detail", **ref, offset=i * BLOCK)["designBlock"]
                self.assertEqual(block["next"], None if i == 4 else (i + 1) * BLOCK)
                self.assertEqual(read.call_count, 2 if i == 4 else 1)

        self.ok("results.detail", **ref, offset=0)
        self.assertNotIn("changed", self.ok("results.detail", **ref, offset=BLOCK))
        value["bin"] = "00xz" + value["bin"][4:]
        write_json(path, self.doc, compact=True)
        last = self.ok("results.detail", **ref, offset=4 * BLOCK)
        self.assertIn("changed", last)
        self.assertNotIn("designBlock", last)

    def test_design_blocks_require_an_instance_and_a_valid_offset(self):
        run = self.ok("results.open", path="docs/example/design.json")["runId"]
        ref = {"runId": run, "itemId": "p3", "designBlock": True}
        for extra in ({"offset": False}, {"offset": -BLOCK}, {"offset": 1}, {"offset": BLOCK},
                      {"definition": True}, {"log": True}, {"path": "other"}, {"designBlock": 1}):
            with self.subTest(extra=extra):
                self.fails("INVALID_INPUT", "results.detail", **(ref | extra))
        formal = self.ok("results.open", path="docs/example/report.json")["runId"]
        self.fails("INVALID_INPUT", "results.detail", runId=formal, itemId="p1", designBlock=True)

    def test_design_replacement_during_a_block_check_withholds_the_payload(self):
        path = self.put("design.json", self.doc)
        run = self.ok("results.open", path=path)["runId"]
        read = self.service.root.read

        def replace(*args, **kwargs):
            file = read(*args, **kwargs)
            (self.root / path).rename(self.root / "previous.json")
            self.put(path, {})
            return file

        with patch.object(self.service.root, "read", side_effect=replace):
            response = self.ok("results.detail", runId=run, itemId="p3", designBlock=True)
        self.assertIn("changed", response)
        self.assertNotIn("designBlock", response)

    def test_quarantine(self):
        for code, change in [
            ("UNSUPPORTED_SCHEMA", lambda doc: doc.update(schema="kirimasim.introspect/2")),
            ("INTEGRITY_ERROR", lambda doc: doc["instances"][1].update(path="demo")),
            ("INTEGRITY_ERROR", lambda doc: doc["instances"][1].update(path="top.\\unterminated")),
            ("INVALID_INPUT", lambda doc: doc["instances"][2]["ports"][0].update(index=False)),
            ("INTEGRITY_ERROR", lambda doc: doc["instances"][2]["ports"][0].update(index=2)),
            ("INVALID_INPUT", lambda doc: doc["instances"][2]["ports"][0]["type"]["packed"][0].update(left=True)),
            ("INTEGRITY_ERROR", lambda doc: doc["instances"][2]["parameters"][1]["value"].update(dec="0")),
            ("INTEGRITY_ERROR", lambda doc: doc["instances"][3]["ports"][1].update(direction="input")),
        ]:
            with self.subTest(change=change):
                doc = copy.deepcopy(self.doc)
                change(doc)
                error = self.fails(code, "results.open", path=self.put("invalid.json", doc))
                self.assertTrue(error["field"])
                self.assertEqual(self.service.store.runs, {})
