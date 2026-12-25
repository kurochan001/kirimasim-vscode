"""T09, T18 and T32. Open the RTL of a coverage row only through the checked inputs of its run."""

import base64
import json
import os
from unittest.mock import patch

from support import ReaderCase, sha, write_json
from kirimasim_reader.records import BLOCK

TB = "tb/tb.sv"
DUT = "RTL 日本語 [0]/dut.sv"
INCLUDE = "RTL 日本語 [0]/body.svh"
KEYS = ("sourceFile", "sourceRepeated", "coverageSource")


class SourceTableTests(ReaderCase):
    def setUp(self):
        super().setUp()
        self.folder = "runs/" + "0123456789abcdef" * 2
        texts = {TB: "module tb;\n  `include \"body.svh\"\nendmodule\n",
                 DUT: "module dut;\r\n\t/*日本😀*/ c1: cover property (p); c2: cover property (q);\r\nendmodule\r\n",
                 INCLUDE: "  c3: cover property (r);\n"}
        for name, text in texts.items():
            (self.root / name).parent.mkdir(exist_ok=True)
            (self.root / name).write_bytes(text.encode())
        self.names = [TB, DUT, INCLUDE, "", DUT.upper()]
        directives = [("c1", [1, 2, 17]), ("c2", [1, 2, 41]), ("line", [1, 2, 0]), ("none", [1, 0, 0]),
                      ("c3", [2, 1, 3]), ("outside", [3, 1, 1]), ("case", [4, 1, 1]), ("tb", [0, 1, 1])]
        self.coverage = json.loads((self.root / "docs/example/coverage.json").read_bytes()) | {
            "sources": self.names,
            "directives": [{"kind": "cover-property", "name": name, "source": source, "attempts": 1, "successes": 0,
                            "vacuous": 0} for name, source in directives]}
        args = ["--state=4", "--top=tb", f"--result={self.folder}/result.json",
                f"--coverage={self.folder}/coverage.json", "./" + TB, "./" + DUT]
        self.request = {"runId": self.folder[5:], "kind": "simulation", "output": self.folder, "top": "tb",
                        "cwd": str(self.root.resolve()), "sources": {n: sha(self.root / n) for n in (TB, DUT)},
                        "executable": "/private/missing-tool", "executableSha256": "b" * 64, "args": args,
                        "started": "2026-12-23T06:00:00+00:00", "result": self.folder + "/result.json"}
        self.result = json.loads((self.root / "docs/example/runs/example/idle-result.json").read_bytes()) | {
            "args": args, "files": {"waveforms": [], "coverage": [self.folder + "/coverage.json"]}}
        (self.root / self.folder).mkdir(parents=True)

    def save(self, *, hashed=True, **completion):
        """Write the four files as the simulator and the runner leave them."""
        base = self.root / self.folder
        write_json(base / "coverage.json", self.coverage)
        self.result["files"].pop("coverage_sha256", None)
        if hashed:
            self.result["files"]["coverage_sha256"] = [sha(base / "coverage.json")]
        write_json(base / "result.json", self.result)
        self.request["sources"] = {name: sha(self.root / name) for name in self.request["sources"]}
        write_json(base / "request.json", self.request)
        write_json(base / "completion.json", {
            "runId": self.request["runId"], "state": "finished", "seq": 2, "exitCode": 0, "stopReason": None,
            "result": self.request["result"], "resultSha256": sha(base / "result.json"), "version": "0.6.1",
            "started": self.request["started"], "ended": "2026-12-23T06:00:05+00:00", "sourcesVerified": True,
            "requestSha256": sha(base / "request.json")} | completion)

    def open(self, **completion):
        self.save(**completion)
        return self.ok("results.open", path=self.request["result"])

    def rows(self, run, view="coverage"):
        return {i.get("name"): i for i in self.all_items(run["runId"], view)}

    def source(self, run, row, **params):
        return {"runId": run["runId"], "itemId": row["itemId"], "source": True, **params}

    def test_t09_names_come_from_the_table_and_only_checked_inputs_can_be_opened(self):
        self.save()
        with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
            run = self.ok("results.open", path=self.request["result"])
            rows = self.rows(run)
            code = self.all_items(run["runId"], "code") + self.all_items(run["runId"], "bins")
            self.assertFalse(any(call.args[0].endswith((".sv", ".svh")) for call in read.call_args_list))
        target = {"path": DUT, "line": "2", "sha256": sha(self.root / DUT)}
        self.assertEqual({name: {k: row[k] for k in KEYS if k in row} for name, row in rows.items()}, {
            "c1": {"sourceFile": DUT, "coverageSource": target | {"column": "17"}},
            "c2": {"sourceFile": DUT, "coverageSource": target | {"column": "41"}},
            "line": {"sourceFile": DUT, "coverageSource": target},
            "none": {"sourceFile": DUT},
            "c3": {"sourceFile": INCLUDE},
            "outside": {"sourceFile": ""},
            "case": {"sourceFile": DUT.upper()},
            "tb": {"sourceFile": TB, "coverageSource": {"path": TB, "line": "1", "column": "1",
                                                        "sha256": sha(self.root / TB)}}})
        self.assertEqual({i["coverageSource"]["path"] for i in code}, {TB})
        self.assertEqual(rows["c1"]["source"], [1, 2, 17])
        # An edit after the run changes no count, so the result does not watch the RTL.
        self.assertCountEqual(run["watchedPaths"], [f"{self.folder}/{name}.json" for name in
                                                    ("request", "completion", "result", "coverage")])
        detail = self.ok("results.detail", runId=run["runId"], itemId=rows["c1"]["itemId"])
        self.assertEqual((detail["sourceFile"], detail["coverageSource"]), (DUT, rows["c1"]["coverageSource"]))
        for name in ("none", "c3", "outside", "case"):
            self.fails("UNRESOLVED_SOURCE", "results.detail", **self.source(run, rows[name]))

    def test_t18_blocks_carry_the_recorded_bytes_and_position_of_the_row(self):
        text = (self.root / DUT).read_bytes()
        (self.root / DUT).write_bytes(text + b"// pad\n" * (BLOCK // 7 + 1))
        run = self.open()
        rows = self.rows(run)
        for name, statement in (("c1", b"c1:"), ("c2", b"c2:")):
            data = b""
            while True:
                detail = self.ok("results.detail", **self.source(run, rows[name], offset=len(data), path=TB, line="1"))
                block = detail["coverageSource"]
                self.assertEqual({k: block[k] for k in rows[name]["coverageSource"]}, rows[name]["coverageSource"])
                data += base64.b64decode(block["base64"])
                if block["next"] is None:
                    break
            self.assertEqual(data, (self.root / DUT).read_bytes())
            self.assertTrue(data.splitlines()[1][int(block["column"]) - 1:].startswith(statement))

    def test_t09_a_result_without_an_exact_record_names_files_but_opens_none(self):
        def unbound(run, view="coverage"):
            rows = self.rows(run, view)
            self.assertEqual(rows["c1"]["sourceFile"], DUT)
            self.assertFalse([row for row in rows.values() if "coverageSource" in row])
            self.fails("UNRESOLVED_SOURCE", "results.detail", **self.source(run, rows["c1"]))
        for change in ({"sourcesVerified": False}, {"requestSha256": "0" * 64}, {"version": "other"}, {"hashed": False}):
            with self.subTest(change=change):
                unbound(self.open(**change))
        self.save()
        unbound(self.ok("results.open", path=self.folder + "/coverage.json"))
        (self.root / self.folder / "completion.json").unlink()
        (self.root / self.folder / "request.json").unlink()
        unbound(self.ok("results.open", path=self.request["result"]))
        del self.coverage["sources"]
        run = self.open()
        row = self.rows(run)["c1"]
        self.assertFalse(set(KEYS) & set(row))
        self.assertNotIn("watchedPaths", run)
        # Without a table the parameter has no meaning, as before.
        self.assertNotIn("coverageSource", self.ok("results.detail", **self.source(run, row)))

    def test_t09_a_repeated_name_does_not_identify_a_file(self):
        self.names[2] = DUT
        run = self.open()
        rows = self.rows(run)
        self.assertEqual([{k: rows[n].get(k) for k in KEYS} for n in ("c1", "c3")],
                         [{"sourceFile": DUT, "sourceRepeated": True, "coverageSource": None}] * 2)
        self.assertIn("coverageSource", rows["tb"])
        self.fails("UNRESOLVED_SOURCE", "results.detail", **self.source(run, rows["c1"]))

    def test_t09_a_line_directive_in_any_input_withholds_every_position(self):
        original = (self.root / TB).read_bytes()
        for text in (b'`line 7 "RTL/dut.sv" 0\n', b'`define L `line 1 "a.sv" 1\n', b"`line"):
            with self.subTest(text=text):
                (self.root / TB).write_bytes(original + text)
                run = self.open()
                for name in ("c1", "tb"):
                    error = self.fails("UNRESOLVED_SOURCE", "results.detail", **self.source(run, self.rows(run)[name]))
                    self.assertEqual((error["path"], error["lineDirective"]), (TB, True))
        (self.root / TB).write_bytes(original + b"`linear `line_1 `line$ line `__LINE__\n")
        run = self.open()
        self.assertIn("base64", self.ok("results.detail", **self.source(run, self.rows(run)["c1"]))["coverageSource"])

    def test_t09_included_files_are_searched_where_kirimasim_finds_them(self):
        tb = self.root / TB
        original = tb.read_bytes()
        inner, beside, outside = (tb.parent / "inc/inner.svh", tb.parent / "inner.svh", self.root.parent / "outside.svh")
        inner.parent.mkdir()
        directive = b'`line 7 "RTL/dut.sv" 0\n'

        def blocked(first: bytes, second: bytes = b"") -> str | None:
            """The file that withholds the position of a row, if any."""
            tb.write_bytes(original + first + b"\n")
            (tb.parent / "inc/outer.svh").write_bytes(second + b"\n")
            run = self.open()
            answer = self.call("results.detail", **self.source(run, self.rows(run)["c1"]))
            if "result" in answer:
                self.assertIn("base64", answer["result"]["coverageSource"])
                return None
            self.assertTrue(answer["error"]["lineDirective"])
            return answer["error"]["path"]

        inner.write_bytes(directive)
        beside.write_bytes(b"// clean\n")
        outside.write_bytes(directive)
        name = inner.relative_to(self.root).as_posix()
        outer = b'`include "inc/outer.svh"'
        for first, second, expected in (
            (outer, b'`include "inner.svh"', name),  # Beside the file that names it, not beside the selected one.
            (outer, b'`include\t"../inc/./inner.svh"', name),
            (b'`include "%s"' % os.fsencode(inner), b"", name),
            (outer, b'`include "outer.svh"\n`include "../%s"' % TB.rsplit("/", 1)[1].encode(), None),
            (b'`include "inner.svh"', b"", None),
            (b'`include "missing.svh"\n`include "inc"\n`include "\xff"\n`include "a\0b"', b"", None),
            (b'`include "%s"' % os.fsencode(outside), b"", None),
            (b'`define F "inc/inner.svh"\n`include `F\n`included "inc/inner.svh"', b"", None),
        ):
            with self.subTest(first=first, second=second):
                self.assertEqual(blocked(first, second), expected)

    def test_t32_an_rtl_edit_blocks_navigation_and_leaves_the_counts(self):
        run = self.open()
        rows = self.rows(run)
        dut, tb = self.root / DUT, self.root / TB
        original = dut.read_bytes()
        for path, name in ((tb, TB), (dut, DUT)):
            before = path.read_bytes()
            path.write_bytes(before + b"\n")
            error = self.fails("STALE_REFERENCE", "results.detail", **self.source(run, rows["c1"]))
            self.assertEqual(error["path"], name)
            self.assertNotIn("changed", self.ok("results.detail", runId=run["runId"], itemId=rows["c1"]["itemId"]))
            path.write_bytes(before)
        self.assertIn("base64", self.ok("results.detail", **self.source(run, rows["c1"]))["coverageSource"])
        # Another input was already searched at its recorded hash. Only the opened file matters now.
        tb.write_bytes(b"// edited\n")
        self.assertIn("base64", self.ok("results.detail", **self.source(run, rows["c1"]))["coverageSource"])
        dut.unlink()
        self.assertEqual(self.fails("INVALID_INPUT", "results.detail", **self.source(run, rows["c1"]))["path"], DUT)
        (self.root / "copy.sv").write_bytes(original)
        dut.symlink_to(self.root / "copy.sv")
        self.assertEqual(self.fails("REFUSED", "results.detail", **self.source(run, rows["c1"]))["path"], DUT)
        dut.unlink()
        dut.write_bytes(original)
        request = self.root / self.folder / "request.json"
        request.write_bytes(request.read_bytes() + b" ")
        stale = self.ok("results.detail", **self.source(run, rows["c1"]))
        self.assertEqual(stale["changed"]["path"], self.folder + "/request.json")
        self.assertNotIn("coverageSource", stale)

    def test_io01_a_malformed_table_withholds_the_whole_coverage_file(self):
        for names, code, field in ((None, "INVALID_INPUT", "sources"), ([1], "INVALID_INPUT", "sources[0]"),
                                   (["../dut.sv"], "INVALID_INPUT", "sources[0]"), ([], "INTEGRITY_ERROR", None),
                                   (self.names[:4], "INTEGRITY_ERROR", "directives[6].source")):
            with self.subTest(names=names):
                self.coverage["sources"] = names
                run = self.open()
                self.assertEqual((run["total"], run["coverage"][0]["state"], run["coverage"][0]["code"]),
                                 (0, "unreadable", code))
                error = self.fails(code, "results.open", path=self.folder + "/coverage.json")
                if field:
                    self.assertEqual(error["field"], field)
