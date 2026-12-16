"""IO-05: saved static designs, hierarchy and declared shapes (T13, T40)."""

import copy
import json

from support import EXAMPLE, ReaderCase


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
