"""P14 M1: the graphs of `kirimasim inspect --schematic`, their transfer and the way to the source."""

import base64
import copy
import hashlib
import json
import shutil
import sys
from unittest.mock import patch

from support import EXAMPLE, ReaderCase, sha
from kirimasim_reader.execution import Execution, TERMINAL
from kirimasim_reader.paths import Root
from kirimasim_reader.records import BLOCK
from test_execution import until

REPO = EXAMPLE.parents[1]
FIXTURE = "test/fixtures/schematic.sv"
TOOL = f"""#!{sys.executable} -I
import sys
if "--schematic" in sys.argv and "--top=old" in sys.argv:
    print("kirimasim: error: invalid inspect option '--schematic' (CLI.md 2.9)", file=sys.stderr)
    sys.exit(2)
if "--top=refused" in sys.argv:
    print("t.sv:1:1: error: unsupported: something", file=sys.stderr)
    sys.exit(2)
print(open(OUTPUT).read())
"""


class SchematicTests(ReaderCase):
    def setUp(self):
        super().setUp()
        self.doc = json.loads((EXAMPLE / "schematic.json").read_text(encoding="utf-8"))
        (self.root / FIXTURE).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(REPO / FIXTURE, self.root / FIXTURE)

    def schematic(self, run, item):
        """All blocks of a graph, checked like the extension does."""
        data = b""
        while True:
            block = self.ok("results.detail", runId=run, itemId=item, schematic=True, offset=len(data))["schematic"]
            data += base64.b64decode(block["base64"], validate=True)
            if block["next"] is None:
                break
        self.assertEqual((len(data), hashlib.sha256(data).hexdigest()), (block["size"], block["sha256"]))
        return json.loads(data)

    def record(self, doc=None, top="accumulator", **settings):
        """A run of a synthetic tool that prints the document."""
        output = self.root / "output.json"
        output.write_text(json.dumps(doc or self.doc))
        tool = self.root / "kirimasim"
        tool.write_text(TOOL.replace("OUTPUT", repr(str(output))))
        tool.chmod(0o755)
        job = Execution(Root(str(self.root)), str(tool))
        self.addCleanup(job.close)
        plan = job.preview({"kind": "inspect", "top": top, "sources": [FIXTURE], "schematic": True, **settings})
        job.start({"runId": plan["runId"]})
        ref = {"runId": plan["runId"]}
        until(lambda: job.status(ref)["state"] in TERMINAL)
        return plan, job.status(ref)

    def test_a_graph_with_its_children_and_the_way_up(self):
        run = self.ok("results.open", path="docs/example/schematic.json")["runId"]
        rows = {row["name"]: row for row in self.all_items(run, "design")}
        self.assertEqual(rows["accumulator"]["schematic"], {"nodes": 20, "edges": 24})
        top = self.schematic(run, rows["accumulator"]["itemId"])
        self.assertEqual((top["name"], top["path"]), ("accumulator", [{"itemId": "p1", "label": "accumulator"}]))
        children = {node["name"]: node.get("itemId") for node in top["graph"]["nodes"] if node["kind"] == "instance"}
        self.assertEqual(children, {name: rows["accumulator." + name]["itemId"]
                                    for name in ("link", "front", "half[0].add", "half[1].add")})
        lanes = [self.schematic(run, children[f"half[{i}].add"]) for i in (0, 1)]
        self.assertEqual(lanes[0]["graph"], lanes[1]["graph"])
        self.assertEqual([step["label"] for step in lanes[1]["path"]], ["accumulator", "half[1].add"])
        registers = [node for node in lanes[0]["graph"]["nodes"] if node["kind"] == "register"]
        self.assertEqual(registers, [{"kind": "register", "name": "total",
                                      "location": {"file": FIXTURE, "line": "29", "column": "28"}}])
        # A file that nobody recorded backs no source.
        self.assertEqual(top["sources"], {})
        self.fails("UNRESOLVED_SOURCE", "results.detail", runId=run, itemId="p1", node=0)

    def test_an_inspection_without_graphs_has_no_schematic(self):
        run = self.ok("results.open", path="docs/example/design.json")["runId"]
        self.assertNotIn("schematic", self.all_items(run, "design")[0])
        self.fails("UNAVAILABLE", "results.detail", runId=run, itemId="p1", schematic=True)
        self.fails("UNAVAILABLE", "results.detail", runId=run, itemId="p1", node=0)

    def test_a_node_opens_the_recorded_source_only(self):
        plan, result = self.record()
        self.assertEqual(plan["args"][-1], "--schematic")
        self.assertTrue(result["sourcesVerified"])
        opened = self.ok("results.open", path=result["result"])
        run = opened["runId"]
        self.assertIn(FIXTURE, opened["watchedPaths"])
        answer = self.schematic(run, "p1")
        graph = answer["graph"]
        self.assertEqual(answer["sources"], {FIXTURE: sha(self.root / FIXTURE)})
        text = (self.root / FIXTURE).read_text().splitlines()
        for index, node in enumerate(graph["nodes"]):
            source = self.ok("results.detail", runId=run, itemId="p1", node=index)["nodeSource"]
            self.assertEqual({key: source[key] for key in ("line", "column")},
                             {key: node["location"][key] for key in ("line", "column")})
            self.assertEqual((source["path"], source["sha256"]), (FIXTURE, sha(self.root / FIXTURE)))
            if node["kind"] in ("port", "instance", "net"):
                at = text[int(source["line"]) - 1][int(source["column"]) - 1:]
                self.assertTrue(at.startswith(node["name"].split(".")[-1]), (node, at))
        for node in (-1, len(graph["nodes"])):
            self.fails("INVALID_INPUT", "results.detail", runId=run, itemId="p1", node=node)
        self.fails("INVALID_INPUT", "results.detail", runId=run, itemId="p1", node="0")
        with (self.root / FIXTURE).open("a") as file:
            file.write("// edited\n")
        error = self.fails("STALE_REFERENCE", "results.detail", runId=run, itemId="p1", node=0)
        self.assertEqual(error["path"], FIXTURE)
        # The graph itself comes from the output of the inspection.
        self.assertEqual(self.schematic(run, "p1")["graph"], graph)
        (self.root / result["result"]).write_text("{}")
        for request in ({"schematic": True}, {"node": 0}):
            changed = self.ok("results.detail", runId=run, itemId="p1", **request)
            self.assertEqual(changed["changed"]["path"], result["result"])
            self.assertFalse(changed.keys() & {"schematic", "nodeSource"})

    def test_the_record_of_a_run_names_the_option(self):
        _, result = self.record()
        folder = result["result"].rpartition("/")[0]
        self.assertTrue(self.ok("results.open", path=folder)["schematic"])
        without = copy.deepcopy(self.doc)
        del without["graphs"]
        for row in without["instances"]:
            del row["graph"]
        _, result = self.record(without)
        self.assertTrue(result["inputMismatch"])
        self.assertNotIn("result", result)
        plan, result = self.record(without, schematic=False)
        self.assertNotIn("schematic", plan)
        self.assertNotIn("--schematic", plan["args"])
        self.assertIn("result", result)

    def test_a_kirimasim_without_the_option_is_told_from_a_refused_design(self):
        _, old = self.record(top="old")
        self.assertEqual((old["exitCode"], old["schematicRefused"]), (2, True))
        _, refused = self.record(top="refused")
        self.assertEqual(refused["exitCode"], 2)
        self.assertNotIn("schematicRefused", refused)

    def test_a_large_graph_arrives_in_checked_blocks(self):
        graph = self.doc["graphs"][0]
        graph["edges"] = [dict(graph["edges"][0], signal=f"signal_{i}") for i in range(20_000)]
        run = self.ok("results.open", path=self.put("large.json", self.doc))["runId"]
        root = self.service.root
        with patch.object(root, "read", wraps=root.read) as read:
            got = self.schematic(run, "p1")
        self.assertEqual(len(got["graph"]["edges"]), 20_000)
        self.assertLessEqual(read.call_count, 2)
        self.fails("INVALID_INPUT", "results.detail", runId=run, itemId="p1", schematic=True, designBlock=True)
        self.fails("INVALID_INPUT", "results.detail", runId=run, itemId="p1", schematic=1)
        self.fails("INVALID_INPUT", "results.detail", runId=run, itemId="p1", schematic=True, offset=BLOCK - 1)

    def test_unknown_kinds_and_fields_are_kept_or_ignored(self):
        node = self.doc["graphs"][0]["nodes"][0]
        node.update(kind="operator", future=1)
        run = self.ok("results.open", path=self.put("new.json", self.doc))["runId"]
        first = self.schematic(run, "p1")["graph"]["nodes"][0]
        self.assertEqual(first["kind"], "operator")
        self.assertNotIn("future", first)

    def test_quarantine(self):
        for code, field, change in [
            ("INVALID_INPUT", "graphs", lambda d: d.update(graphs={})),
            ("INVALID_INPUT", "instances[1].graph", lambda d: d["instances"][1].pop("graph")),
            ("INTEGRITY_ERROR", "instances[1].graph", lambda d: d["instances"][1].update(graph=9)),
            ("INTEGRITY_ERROR", "instances[1].graph", lambda d: d["instances"][1].update(graph=-1)),
            ("INTEGRITY_ERROR", "instances[1].graph", lambda d: d["instances"][1].update(graph=0)),
            ("INTEGRITY_ERROR", "graphs[0].edges[2].to", lambda d: d["graphs"][0]["edges"][2].update(to=20)),
            ("INTEGRITY_ERROR", "graphs[0].edges[2].from", lambda d: d["graphs"][0]["edges"][2].update({"from": -1})),
            ("INVALID_INPUT", "graphs[0].edges[2].to", lambda d: d["graphs"][0]["edges"][2].update(to=True)),
            ("INVALID_INPUT", "graphs[0].nodes[1].name", lambda d: d["graphs"][0]["nodes"][1].pop("name")),
            ("INVALID_INPUT", "graphs[0].nodes[1].location",
             lambda d: d["graphs"][0]["nodes"][1]["location"].update(line=0)),
            ("INVALID_INPUT", "graphs[0].omitted.initial", lambda d: d["graphs"][0]["omitted"].update(initial=-1)),
            ("INVALID_INPUT", "instances[0].ports[0].location.column",
             lambda d: d["instances"][0]["ports"][0]["location"].pop("column")),
        ]:
            with self.subTest(field=field):
                doc = copy.deepcopy(self.doc)
                change(doc)
                error = self.fails(code, "results.open", path=self.put("bad.json", doc))
                self.assertEqual(error["field"], field)
