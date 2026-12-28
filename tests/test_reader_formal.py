"""Formal reports (IO-03): T01, T02, T03, T04, T27, T28."""

from __future__ import annotations

import json
import os
import unittest

from support import ReaderCase, sha


class FormalTests(ReaderCase):
    def test_t02_t28_inputs_replaced_while_reading_the_plan(self):
        report = self.fork("pair")
        plan = "docs/example/formal-plan.json"
        for path in (report, "pair/work/fsm.cp_10.vcd", plan):
            with self.subTest(path=path):
                target = self.root / path
                with self.replace_during_read(self.root / plan, target, target.read_bytes()):
                    error = self.fails("STALE_REFERENCE", "results.open", path=report, plan=plan)
                self.assertEqual(error["path"], path)
                self.assertTrue(self.ok("results.open", path=report, plan=plan)["plan"]["matches"])

    def test_t28_plan_missing_extra_and_changed_kind(self):
        report = self.report()
        report["status"] = "COVERED"
        report["properties"].pop()
        path = self.put("partial.json", report)
        opened = self.ok("results.open", path=path, plan="docs/example/formal-plan.json")
        self.assertEqual(opened["plan"]["missing"], [{"kind": "cover", "id": "cp_11"}])
        self.assertEqual(opened["plan"]["extra"], [])
        self.assertFalse(opened["plan"]["matches"])
        report["assumptions"] = ["actual"]
        path = self.put("all-covered.json", report)
        plan = {"schema": "kirimasim-vscode.formal-plan/1", "top": "fsm", "assumptions": ["expected"],
                "targets": [{"kind": "assert", "id": "cp_10"}, {"kind": "cover", "id": "cp_11"}]}
        opened = self.ok("results.open", path=path, plan=self.put("plan.json", plan))
        self.assertEqual(opened["status"], "COVERED", "the raw verdict survives")
        self.assertEqual(opened["warnings"][0]["code"], "PLAN_MISMATCH")
        self.assertFalse(opened["plan"]["matches"])
        self.assertCountEqual(opened["plan"]["missing"], plan["targets"] + [{"kind": "assume", "id": "expected"}])
        self.assertCountEqual(opened["plan"]["extra"], [{"kind": "assume", "id": "actual"},
                                                        {"kind": "cover", "id": "cp_10"}])

    def test_t28_explicit_plan_alias_and_invalidation(self):
        report = "docs/example/report.json"
        plan = "docs/example/formal-plan.json"
        self.assertNotIn("plan", self.ok("results.open", path=report))
        (self.root / "alias.json").symlink_to(plan)
        opened = self.ok("results.open", path=report, plan="alias.json")
        self.assertTrue(opened["plan"]["matches"])
        self.assertCountEqual(opened["watchedPaths"], [report, plan, "alias.json"])
        self.put(plan, {})
        detail = self.ok("results.detail", runId=opened["runId"], itemId="p1")
        self.assertEqual(detail["changed"]["path"], plan)
        self.assertNotIn("trace", detail)

    def test_t28_reject_invalid_or_outside_plan(self):
        report = "docs/example/report.json"
        for patch, code in [({"schema": "other/1"}, "UNSUPPORTED_SCHEMA"), ({"top": "other"}, "INTEGRITY_ERROR"),
                            ({"targets": []}, "INTEGRITY_ERROR"), ({"targets": True}, "INVALID_INPUT"),
                            ({"assumptions": ["cp_10"]}, "INTEGRITY_ERROR"),
                            ({"targets": [{"kind": "assume", "id": "x"}]}, "INTEGRITY_ERROR")]:
            with self.subTest(patch=patch):
                doc = json.loads((self.root / "docs/example/formal-plan.json").read_bytes())
                error = self.fails(code, "results.open", path=report, plan=self.put("bad.json", doc | patch))
                self.assertEqual(error["path"], "bad.json")
        self.fails("REFUSED", "results.open", path=report, plan="../outside.json")
        self.fails("INVALID_INPUT", "results.open", path="docs/example/scan", plan=report)
        self.assertFalse(self.service.store.runs)

    def test_t01_first_view(self):
        opened = self.ok("results.open", path="docs/example/report.json")
        self.assertEqual((opened["kind"], opened["backend"], opened["top"], opened["depth"], opened["status"]),
                         ("formal", "native", "fsm", 3, "INCONCLUSIVE"))
        self.assertIsNone(opened["observedExitCode"])
        items = self.all_items(opened["runId"], "formal")
        self.assertEqual([(i["id"], i["kind"], i["status"], i.get("sample")) for i in items],
                         [("cp_10", "cover", "COVERED", 2), ("cp_11", "cover", "NOT_REACHED", None)])
        detail = self.ok("results.detail", runId=opened["runId"], itemId=items[0]["itemId"])
        self.assertEqual([(r["hi"], r["lo"]) for r in detail["trace"]], [(0, 0), (0, 1), (1, 0)])
        undecided = self.ok("results.detail", runId=opened["runId"], itemId=items[1]["itemId"])
        self.assertNotIn("trace", undecided)
        self.assertNotIn("UNREACHABLE", repr(undecided) + repr(opened))

    def test_t04_inconsistencies_quarantine_the_report(self):
        def sample3(doc):
            doc["properties"][0]["sample"] = 3
            doc["properties"][0]["trace"].append({"en": 0, "hi": 0, "lo": 0})

        def duplicate(doc):
            doc["properties"][1]["id"] = "cp_10"

        def empty(doc):
            doc["properties"] = []

        for name, change, field in (("sample3", sample3, "properties[0].sample"),
                                    ("duplicate", duplicate, "properties[1].id"),
                                    ("empty", empty, "properties")):
            with self.subTest(name):
                path = self.variant(f"t04/{name}.json", change)
                error = self.fails("INTEGRITY_ERROR", "results.open", path=path)
                self.assertEqual((error["path"], error["field"]), (path, field))

    def test_t27_depths_and_broken_evidence(self):
        for depth, valid in ((1, False), (2, True), (256, True), (257, False)):
            with self.subTest(depth=depth):
                def change(doc, depth=depth):
                    doc["depth"] = depth
                    doc["properties"][0]["sample"] = 1
                    doc["properties"][0]["trace"] = doc["properties"][0]["trace"][:2]
                path = self.variant(f"t27/depth{depth}.json", change)
                if valid:
                    self.assertEqual(self.ok("results.open", path=path)["depth"], depth)
                else:
                    self.assertEqual(self.fails("INTEGRITY_ERROR", "results.open", path=path)["field"], "depth")

        path = self.variant("t27/bool.json", lambda d: d["properties"][0].update(sample=True))
        error = self.fails("INVALID_INPUT", "results.open", path=path)
        self.assertEqual(error["field"], "properties[0].sample")
        self.assertIn("Boolean", error["message"])

        for name, change in (("rows", lambda d: d["properties"][0]["trace"].pop()),
                             ("signal", lambda d: d["properties"][0]["trace"][2].pop("lo")),
                             ("boolvalue", lambda d: d["properties"][0]["trace"][0].update(en=True)),
                             ("missing", lambda d: d["properties"][0].pop("trace"))):
            with self.subTest(name):
                path = self.variant(f"t27/{name}.json", change)
                opened = self.ok("results.open", path=path)
                first, second = self.all_items(opened["runId"], "formal")
                self.assertEqual((first["status"], first["evidence"]), ("COVERED", "unverified"))
                self.assertEqual(first["issues"][0]["code"], "EVIDENCE_UNVERIFIED")
                detail = self.ok("results.detail", runId=opened["runId"], itemId=first["itemId"])
                self.assertNotIn("trace", detail)
                self.assertEqual((second["status"], "evidence" in second), ("NOT_REACHED", False))

    def test_t27_vectors_need_their_signal_table(self):
        path = "docs/example/formal-vectors.json"
        run = self.ok("results.open", path=path)
        self.assertEqual((run["status"], run["warnings"]), ("FAILED", []))
        failed = self.ok("results.detail", runId=run["runId"], itemId="p1")
        self.assertEqual(failed["trace"][3]["total"], "1001100001")
        self.assertEqual(failed["signals"]["total"], {"width": 10, "left": 9, "right": 0, "signed": False, "kind": "state"})
        self.assertEqual((failed["reason"], failed["checkedSamples"]), ("witness", 4))
        held = self.ok("results.detail", runId=run["runId"], itemId="p2")
        self.assertEqual(held["antecedent"], {"status": "REACHED", "sample": 1})

        original = json.loads((self.root / path).read_bytes())
        table, rows = original["signals"], original["properties"][0]["trace"]
        for name, change, reason in (
            ("no table", lambda d: d.pop("signals"), "has the integer 0 or 1"),
            ("empty table", lambda d: d.update(signals={}), "an object of signals"),
            ("wrong width", lambda d: d["signals"]["total"].update(width=9), "signals.total"),
            ("Boolean width", lambda d: d["signals"]["en"].update(width=True), "signals.en"),
            ("huge range", lambda d: d["signals"]["en"].update(left=2**31, right=2**31), "signals.en"),
            ("no sign", lambda d: d["signals"]["total"].pop("signed"), "signals.total"),
            ("a list as kind", lambda d: d["signals"]["total"].update(kind=[]), "signals.total.kind"),
            ("another signal", lambda d: d["signals"].update(other=table["en"]), "loses other"),
            ("missing signal", lambda d: d["signals"].pop("en"), "adds en"),
            ("short value", lambda d: d["properties"][0]["trace"][1].update(total="1"), "10 binary digits"),
            ("unknown bit", lambda d: d["properties"][0]["trace"][1].update(total="x" * 10), "10 binary digits"),
            ("a number", lambda d: d["properties"][0]["trace"][1].update(total=1), "10 binary digits"),
            ("a digit", lambda d: d["properties"][0]["trace"][1].update(en="1"), "has the integer 0 or 1"),
        ):
            with self.subTest(name=name):
                doc = json.loads(json.dumps(original))
                change(doc)
                run = self.ok("results.open", path=self.put("changed.json", doc))
                detail = self.ok("results.detail", runId=run["runId"], itemId="p1")
                self.assertEqual((detail["status"], detail["evidence"]), ("FAILED", "unverified"))
                self.assertNotIn("trace", detail)
                self.assertIn(reason, detail["issues"][0]["message"])

        # The verdict of a trace that is too long for one answer stays, without calling it unverified.
        wide = json.loads(json.dumps(original))
        wide["signals"]["total"].update(width=2**17, left=2**17 - 1)
        for prop in wide["properties"]:
            for row in prop.get("trace", ()):
                row["total"] = "0" * 2**17
        run = self.ok("results.open", path=self.put("wide.json", wide))
        detail = self.ok("results.detail", runId=run["runId"], itemId="p1")
        self.assertEqual([i["code"] for i in detail["issues"]], ["TRACE_OMITTED"])
        self.assertNotIn("trace", detail)
        self.assertNotIn("evidence", detail)
        wide["properties"][0].update(sample=2, trace=rows[:3])
        for row in rows[:3]:
            row["total"] = "0" * 2**17
        run = self.ok("results.open", path=self.put("wide.json", wide))
        self.assertIn("trace", self.ok("results.detail", runId=run["runId"], itemId="p1"))
        # The same limit holds for a report of single bits only.
        many = {"schema": "kirimasim-formal/1", "backend": "native", "top": "t", "depth": 256, "status": "COVERED",
                "assumptions": [], "properties": [{"id": "c", "kind": "cover", "status": "COVERED", "sample": 255,
                                                   "trace": [{f"signal_{n}": 0 for n in range(500)}] * 256}]}
        run = self.ok("results.open", path=self.put("many.json", many))
        self.assertEqual(self.ok("results.detail", runId=run["runId"], itemId="p1")["issues"][0]["code"], "TRACE_OMITTED")

    def test_t27_evidence_between_samples_and_the_search_of_the_native_checker(self):
        original = json.loads((self.root / "docs/example/formal-vectors.json").read_bytes())
        prop = original["properties"][0]
        original.update(stop_reason="interrupted", clocks=[{"name": "ck", "edge": "negedge"}, {"name": "b[1]", "edge": "posedge"}])
        prop["reset_pulses"] = [{"input": "rst_n", "before_sample": 2}, {"input": "clear", "before_sample": 3, "moment": 1}]
        prop["unknown_reads"] = [{"memory": "mem", "sample": 1}, {"literal": "a.sv:3:7", "sample": 0}]
        original["properties"][1]["antecedent"] = {"status": "NOT_REACHED", "reason": "bound_exhausted"}
        run = self.ok("results.open", path=self.put("more.json", original))
        self.assertEqual((run["stopReason"], run["clocks"]), ("interrupted", ["negedge ck", "posedge b[1]"]))
        self.assertEqual(self.ok("results.open", path=self.put("none.json", {**original, "clocks": []}))["clocks"], [])
        detail = self.ok("results.detail", runId=run["runId"], itemId="p1")
        self.assertEqual(detail["resetPulses"], [{"input": "rst_n", "sample": 2}, {"input": "clear", "sample": 3, "moment": 1}])
        self.assertEqual(detail["unknownReads"], [{"memory": "mem", "sample": 1}, {"literal": "a.sv:3:7", "sample": 0}])
        self.assertEqual([i["code"] for i in self.ok("results.detail", runId=run["runId"], itemId="p2")["issues"]],
                         ["ANTECEDENT_NOT_REACHED"])
        prop["antecedent"] = {"status": "NOT_REACHED"}
        run = self.ok("results.open", path=self.put("more.json", original))
        self.assertNotIn("issues", self.ok("results.detail", runId=run["runId"], itemId="p1"))
        # A search for the trigger that stopped early leaves the bounded pass in doubt, and so does a form that is not known.
        stopped = {"status": "INCONCLUSIVE", "reason": "query_timeout", "checked_samples": 1}
        for antecedent, shown in ((stopped, {"status": "INCONCLUSIVE", "reason": "query_timeout", "checkedSamples": 1}),
                                  ({"status": "MAYBE"}, {"status": "MAYBE"}), ("REACHED", None), (None, None)):
            with self.subTest(antecedent=antecedent):
                original["properties"][1]["antecedent"] = antecedent
                run = self.ok("results.open", path=self.put("undecided.json", original))
                held = self.ok("results.detail", runId=run["runId"], itemId="p2")
                self.assertEqual((held["status"], held.get("antecedent")), ("BOUNDED_SAFE", shown))
                self.assertEqual([i["code"] for i in held["issues"]], ["ANTECEDENT_UNDECIDED"])
        original["properties"][1]["antecedent"] = {"status": "REACHED", "sample": 1, "completion_sample": 2, "trace": []}
        for key, value in (("reset_pulses", {}), ("reset_pulses", [{"input": "rst_n", "before_sample": 4}]),
                           ("reset_pulses", [{"input": "rst_n", "before_sample": 1, "moment": -1}]),
                           ("reset_pulses", [{"before_sample": 1}]), ("unknown_reads", [None]),
                           ("unknown_reads", [{"memory": "m", "literal": "l", "sample": 0}])):
            with self.subTest(key=key, value=value):
                doc = json.loads(json.dumps(original))
                doc["properties"][0][key] = value
                run = self.ok("results.open", path=self.put("broken.json", doc))
                detail = self.ok("results.detail", runId=run["runId"], itemId="p1")
                self.assertEqual(detail["evidence"], "unverified")
                self.assertFalse({"trace", "resetPulses", "unknownReads"} & detail.keys())
        # Entries that only describe the search never harm the verdict or the evidence.
        for clocks in ([{"name": "ck", "edge": "negedge"}, {"name": "b", "edge": "both"}], [{"name": "ck"}], [1]):
            run = self.ok("results.open", path=self.put("odd.json", {**original, "clocks": clocks}))
            self.assertNotIn("clocks", run, "a part of the clocks must not look like all of them")
        original.update(stop_reason=1, clocks="ck")
        prop.update(reason=None, checked_samples="4", antecedent=[])
        run = self.ok("results.open", path=self.put("odd.json", original))
        self.assertFalse({"stopReason", "clocks"} & run.keys())
        detail = self.ok("results.detail", runId=run["runId"], itemId="p1")
        self.assertIn("trace", detail)
        self.assertFalse({"reason", "checkedSamples", "antecedent"} & detail.keys())

    def test_t27_all_that_the_evidence_of_the_native_checker_can_need(self):
        original = json.loads((self.root / "docs/example/formal-vectors.json").read_bytes())
        prop = original["properties"][0]
        reads = [("last_writer", "a.sv:4:5 in port[0]"), ("before_start", "a.sv:5:5"), ("comparison", "a.sv:6:5"), ("held", "q"),
                 ("floating", "a, b"), ("conflict", "w"), ("read_before_change", "r"), ("read_after_change", "r"),
                 ("glitch", "gck"), ("no_glitch", "gck")]
        call = {"call": "a.sv:9:7", "sample": 1, "function": "ram", "value": "0101"}
        prop.update(may_be_canceled=True, balanced_clocks=True, high_clocks=["ck_a"],
                    simulation_ends={"call": "$finish", "place": "a.sv:8:3", "sample": 2},
                    reset_pulses=[{"input": "rst", "bit": 3, "before_sample": 1}],
                    unknown_reads=[{key: name, "sample": 1} for key, name in reads] + [call, {**call, "argument": "q", "combinational": True}])
        detail = self.ok("results.detail", runId=self.ok("results.open", path=self.put("all.json", original))["runId"], itemId="p1")
        self.assertNotIn("evidence", detail)
        self.assertIn("trace", detail)
        self.assertEqual((detail["mayBeCanceled"], detail["balancedClocks"], detail["highClocks"]), (True, True, ["ck_a"]))
        self.assertEqual(detail["simulationEnds"], prop["simulation_ends"])
        self.assertEqual(detail["resetPulses"], [{"input": "rst", "sample": 1, "bit": 3}])
        self.assertEqual([next(iter(row)) for row in detail["unknownReads"]],
                         ["lastWriter", "beforeStart", "comparison", "held", "floating", "conflict", "readBeforeChange",
                          "readAfterChange", "glitch", "noGlitch", "call", "call"])
        self.assertEqual(detail["unknownReads"][-1], prop["unknown_reads"][-1])
        for key, value in (("may_be_canceled", False), ("balanced_clocks", 1), ("high_clocks", []), ("high_clocks", [1]),
                           ("simulation_ends", {"call": "$finish", "place": "a.sv:8:3", "sample": 4}), ("simulation_ends", []),
                           ("reset_pulses", [{"input": "rst", "bit": "3", "before_sample": 1}]),
                           ("unknown_reads", [{"later": "q", "sample": 1}]), ("unknown_reads", [{**call, "value": 5}]),
                           ("unknown_reads", [{**call, "argument": None}]), ("unknown_reads", [{**call, "combinational": 1}])):
            with self.subTest(key=key, value=value):
                doc = json.loads(json.dumps(original))
                doc["properties"][0][key] = value
                run = self.ok("results.open", path=self.put("broken.json", doc))
                detail = self.ok("results.detail", runId=run["runId"], itemId="p1")
                self.assertEqual(detail["evidence"], "unverified")
                self.assertIn(key, detail["issues"][0]["message"])
                self.assertFalse({"trace", "unknownReads", "mayBeCanceled", "highClocks", "simulationEnds"} & detail.keys())

    def test_t27_only_an_inout_port_can_be_driven_by_the_design(self):
        table = {"io": {"kind": "inout", "width": 2, "signed": False, "left": 1, "right": 0},
                 "one": {"kind": "inout", "width": 1, "signed": False, "left": 0, "right": 0},
                 "q": {"kind": "state", "width": 2, "signed": False, "left": 1, "right": 0}}
        doc = {"schema": "kirimasim-formal/1", "backend": "native", "top": "t", "depth": 2, "status": "COVERED", "assumptions": [],
               "signals": table, "properties": [{"id": "c", "kind": "cover", "status": "COVERED", "sample": 0,
                                                 "trace": [{"io": "z1", "one": "z", "q": "01"}]}]}

        def evidence() -> object:
            run = self.ok("results.open", path=self.put("port.json", doc))
            return self.ok("results.detail", runId=run["runId"], itemId="p1").get("evidence")
        self.assertIsNone(evidence())
        doc["properties"][0]["trace"][0]["q"] = "z1"
        self.assertEqual(evidence(), "unverified")
        # A report of single bits only has no table that names the kind.
        del doc["signals"]
        doc["properties"][0]["trace"] = [{"one": "z", "q": 1}]
        self.assertIsNone(evidence())

    def test_t27_a_trace_has_only_the_words_of_a_large_memory_that_it_uses(self):
        def bits(width: int, kind: str) -> dict[str, object]:
            return {"kind": kind, "width": width, "signed": False, "left": width - 1, "right": 0}

        def covered(label: str, *rows: dict[str, object]) -> dict[str, object]:
            return {"id": label, "kind": "cover", "status": "COVERED", "sample": len(rows) - 1, "trace": list(rows)}
        doc = {"schema": "kirimasim-formal/1", "backend": "native", "top": "t", "depth": 2, "status": "COVERED", "assumptions": [],
               "large_memories": {"mem": [[0, 65535]]},
               "signals": {"a": bits(16, "input"), "mem[2]": bits(8, "state"), "mem[7]": bits(8, "state"), "mem_ok": bits(1, "state")},
               "properties": [covered("one", *[{"a": "0" * 16, "mem[2]": "0" * 8, "mem_ok": 1}] * 2),
                              covered("none", {"a": "0" * 16, "mem_ok": 1}),
                              covered("changes", {"a": "0" * 16, "mem[2]": "0" * 8, "mem_ok": 1}, {"a": "0" * 16, "mem[7]": "0" * 8, "mem_ok": 1}),
                              covered("other", {"a": "0" * 16})]}

        def unusable(doc: dict[str, object]) -> list[str]:
            run = self.ok("results.open", path=self.put("large.json", doc))
            return [row["id"] for row in self.ok("results.list", runId=run["runId"], view="formal")["items"] if "evidence" in row]
        self.assertEqual(unusable(doc), ["changes", "other"])
        for large in (None, [], {}):
            self.assertEqual(unusable({**doc, "large_memories": large}), ["one", "none", "changes", "other"])

    def test_io03_what_the_verdicts_of_the_native_checker_depend_on(self):
        original = json.loads((self.root / "docs/example/formal-vectors.json").read_bytes())
        self.assertNotIn("conditions", self.ok("results.open", path="docs/example/formal-vectors.json"))
        conditions = {"skipped": ["ap_old"], "free": ["u.pick", "w[7:5]"], "stable": ["sel"], "combinational": ["ap_one"],
                      "delays": "ignored",
                      "periods": [{"clock": "a", "period": 3}, {"clock": "b", "period": 5, "phase": 0}],
                      "imported": {"ram": "int ram(input int i)"}, "incomplete": {"rdata": "read_port.sv:3:3"}}
        label = original["properties"][0]["id"]
        original.update(conditions, unlabelled={label: "fifo.sv:24:3"}, versions={"native": "0.1.0", "z3": "5.3.3"})
        run = self.ok("results.open", path=self.put("narrow.json", original))
        self.assertEqual((run["conditions"], run["warnings"]), (conditions, []))
        self.assertEqual(run["versions"], original["versions"])
        rows = self.ok("results.list", runId=run["runId"], view="formal")["items"]
        self.assertEqual([row.get("place") for row in rows[:2]], ["fifo.sv:24:3", None])
        self.assertEqual(self.ok("results.detail", runId=run["runId"], itemId="p1")["place"], "fifo.sv:24:3")
        # What cannot be read is named, since the verdicts seem to cover more without it.
        for key, value in (("free", []), ("stable", "sel"), ("combinational", {}), ("skipped", [1]), ("imported", {"ram": 1}), ("unlabelled", []),
                           ("periods", [{"clock": "a", "period": 0}]), ("periods", [{"clock": "a", "period": 2, "phase": 2}]),
                           ("delays", True)):
            with self.subTest(key=key, value=value):
                run = self.ok("results.open", path=self.put("odd.json", {**original, key: value}))
                self.assertNotIn(key, run["conditions"])
                self.assertEqual([(w["code"], w["field"]) for w in run["warnings"]], [("CONDITION_UNREADABLE", key)])
        run = self.ok("results.open", path=self.put("later.json", {**original, "assumed_twice": 1, "a_bound": 2}))
        self.assertEqual([(w["code"], w["fields"]) for w in run["warnings"]], [("UNKNOWN_ENTRY", ["a_bound", "assumed_twice"])])

    def test_io03_unknown_entries_of_a_target_are_named(self):
        original = json.loads((self.root / "docs/example/formal-vectors.json").read_bytes())
        failed, held = original["properties"][:2]
        failed.update(reset_pulses=[{"input": "rst_n", "before_sample": 1, "width": 3}],
                      unknown_reads=[{"memory": "mem", "sample": 1, "also": "q"}, {"literal": "a.sv:3:7", "sample": 0}],
                      simulation_ends={"call": "$finish", "place": "a.sv:8:3", "sample": 2, "maybe": True})
        held["only_if"] = "en"
        run = self.ok("results.open", path=self.put("target.json", original))
        self.assertEqual(run["warnings"], [])
        for item, fields in (("p1", ["reset_pulses.width", "simulation_ends.maybe", "unknown_reads.also"]), ("p2", ["only_if"])):
            detail = self.ok("results.detail", runId=run["runId"], itemId=item)
            self.assertEqual([(i["code"], i["fields"]) for i in detail["issues"]], [("UNKNOWN_ENTRY", fields)])
        self.assertIn("trace", self.ok("results.detail", runId=run["runId"], itemId="p1"))

    def fork(self, directory: str, *, vcd: str | None = "work/fsm.cp_10.vcd", body: bytes = b"$date\n$end\n") -> str:
        doc = {"schema": "kirimasim-formal/1", "backend": "informal", "top": "fsm", "depth": 3,
               "status": "INCONCLUSIVE", "assumptions": [], "assumption_depth_raw": 2,
               "properties": [{"id": "cp_10", "kind": "cover", "status": "COVERED", "sample": 2},
                              {"id": "cp_11", "kind": "cover", "status": "INCONCLUSIVE"}]}
        if vcd is not None:
            doc["properties"][0]["vcd"] = vcd
        work = self.root / directory / "work"
        work.mkdir(parents=True, exist_ok=True)
        (work / "fsm.cp_10.vcd").write_bytes(body)
        (work / "fsm.cp_11.vcd").write_bytes(body)
        return self.put(f"{directory}/report.json", doc)

    def test_t16_only_the_verified_vcd_of_this_property_can_be_opened(self):
        run = self.ok("results.open", path=self.fork("proof"))["runId"]
        wave = "proof/work/fsm.cp_10.vcd"
        self.assertEqual(self.ok("results.waveform", runId=run, itemId="p1"),
                         {"path": wave, "sha256": sha(self.root / wave)})
        self.fails("REFUSED", "results.waveform", runId=run, itemId="p2")
        (self.root / wave).write_text("different")
        self.fails("STALE_REFERENCE", "results.waveform", runId=run, itemId="p1")
        for path in ["docs/example/report.json", self.fork("invalid", body=b"")]:
            run = self.ok("results.open", path=path)["runId"]
            self.fails("REFUSED", "results.waveform", runId=run, itemId="p1")

    def test_t02_fork_vcd(self):
        opened = self.ok("results.open", path=self.fork("t02/ok"))
        self.assertEqual((opened["backend"], opened["status"], opened["assumptionDepthRaw"]), ("informal", "INCONCLUSIVE", 2))
        first, second = self.all_items(opened["runId"], "formal")
        self.assertEqual((first["status"], first["vcd"]), ("COVERED", "work/fsm.cp_10.vcd"))
        self.assertEqual(second["status"], "INCONCLUSIVE")

        path = self.fork("t02/removed")
        os.remove(self.root / "t02/removed/work/fsm.cp_10.vcd")
        first, _ = self.all_items(self.ok("results.open", path=path)["runId"], "formal")
        self.assertEqual(first["evidence"], "unverified")
        self.assertIn("does not exist", first["issues"][0]["message"])

    def test_t32_replacement_during_detail_withholds_trace_or_vcd(self):
        plan = "docs/example/formal-plan.json"
        for report, key, path in (("docs/example/report.json", "trace", "docs/example/report.json"),
                                  (self.fork("proof"), "vcd", "proof/work/fsm.cp_10.vcd")):
            with self.subTest(key=key):
                run = self.ok("results.open", path=report, plan=plan)["runId"]
                target = self.root / path
                with self.replace_during_read(self.root / plan, target, target.read_bytes()):
                    detail = self.ok("results.detail", runId=run, itemId="p1")
                self.assertEqual(detail["status"], "COVERED")
                self.assertNotIn(key, detail)
                self.assertEqual(detail["changed"]["path"], path)
                fresh = self.ok("results.open", path=report, plan=plan)["runId"]
                self.assertIn(key, self.ok("results.detail", runId=fresh, itemId="p1"))

    def test_run05_fork_vcd_checked_again(self):
        opened = self.ok("results.open", path=self.fork("run05"))
        self.assertCountEqual(opened["watchedPaths"], ["run05/report.json", "run05/work/fsm.cp_10.vcd"])
        run = opened["runId"]
        self.assertEqual(self.ok("results.detail", runId=run, itemId="p1")["vcd"], "work/fsm.cp_10.vcd")
        vcd = self.root / "run05/work/fsm.cp_10.vcd"
        vcd.write_bytes(b"")
        detail = self.ok("results.detail", runId=run, itemId="p1")
        self.assertNotIn("vcd", detail)
        self.assertEqual(detail["changed"]["path"], "run05/work/fsm.cp_10.vcd")
        outside = self.root.parent / "outside.vcd"
        outside.write_bytes(b"$date x $end\n")
        vcd.unlink()
        vcd.symlink_to(outside)
        detail = self.ok("results.detail", runId=run, itemId="p1")
        self.assertNotIn("vcd", detail)
        self.assertIn("leaves the root", detail["changed"]["reason"])

        for name, kwargs, words in (("empty", {"body": b""}, "empty"),
                                    ("other", {"vcd": "work/fsm.cp_11.vcd"}, "evidence of cp_10"),
                                    ("outside", {"vcd": "../../../outside.vcd"}, "evidence of cp_10")):
            with self.subTest(name):
                first, _ = self.all_items(self.ok("results.open", path=self.fork(f"t02/{name}", **kwargs))["runId"], "formal")
                self.assertEqual(first["evidence"], "unverified")
                self.assertIn(words, first["issues"][0]["message"])

    def test_run05_vcd_link_retargeted_after_open(self):
        path = self.fork("linked")
        vcd = self.root / "linked/work/fsm.cp_10.vcd"
        target = vcd.with_name("saved.vcd")
        vcd.rename(target)
        vcd.symlink_to(target)
        opened = self.ok("results.open", path=path)
        self.assertIn("vcd", self.ok("results.detail", runId=opened["runId"], itemId="p1"))
        vcd.unlink()
        vcd.symlink_to(self.root.parent / "elsewhere.vcd")
        changed = self.ok("results.detail", runId=opened["runId"], itemId="p1")
        self.assertNotIn("vcd", changed)
        self.assertEqual(changed["changed"]["path"], "linked/work/fsm.cp_10.vcd")
        self.assertIn("linked/work/saved.vcd", opened["watchedPaths"])

    def test_t02_vcd_link_outside_the_root(self):
        path = self.fork("t02/link")
        outside = self.root.parent / "outside.vcd"
        outside.write_bytes(b"$end\n")
        target = self.root / "t02/link/work/fsm.cp_10.vcd"
        target.unlink()
        target.symlink_to(outside)
        first, _ = self.all_items(self.ok("results.open", path=path)["runId"], "formal")
        self.assertEqual(first["evidence"], "unverified")
        self.assertIn("leaves the root", first["issues"][0]["message"])

    def test_t03_overall_verdicts(self):
        cases = {
            "BOUNDED_SAFE": [{"id": "a", "kind": "assert", "status": "BOUNDED_SAFE"},
                             {"id": "c", "kind": "cover", "status": "COVERED", "sample": 0, "trace": [{"x": 1}]}],
            "FAILED": [{"id": "a", "kind": "assert", "status": "FAILED", "sample": 1,
                        "trace": [{"x": 0}, {"x": 1}]}],
            "INCONSISTENT": [{"id": "a", "kind": "assert", "status": "FAILED", "sample": 0, "trace": [{"x": 1}]},
                             {"id": "b", "kind": "assert", "status": "INCONCLUSIVE"}],
        }
        for status, properties in cases.items():
            with self.subTest(status):
                doc = {"schema": "kirimasim-formal/1", "backend": "native", "top": "m", "depth": 3,
                       "assumptions": ["env"], "properties": properties, "status": status}
                if status == "INCONSISTENT":
                    doc["first_illegal"] = 1
                opened = self.ok("results.open", path=self.put(f"t03/{status}.json", doc))
                self.assertEqual(opened["status"], status)
                if status == "INCONSISTENT":
                    self.assertEqual(opened["firstIllegal"], 1)
                    items = self.all_items(opened["runId"], "formal")
                    self.assertEqual(items[0]["status"], "FAILED", "the early counterexample is kept")

    def test_t03_the_native_checker_can_stop_after_every_target_is_decided(self):
        """It also looks for a path of the full depth, so a report can be INCONCLUSIVE without an undecided target."""
        covered = {"id": "c", "kind": "cover", "status": "COVERED", "sample": 0, "trace": [{"x": 1}]}
        for properties in ([covered], [{"id": "a", "kind": "assert", "status": "BOUNDED_SAFE"}, covered]):
            doc = {"schema": "kirimasim-formal/1", "backend": "native", "top": "m", "depth": 3, "assumptions": ["env"],
                   "properties": properties, "status": "INCONCLUSIVE"}
            for extra in ({}, {"stop_reason": "query_timeout"}):
                with self.subTest(targets=len(properties), **extra):
                    opened = self.ok("results.open", path=self.put("t03/stopped.json", {**doc, **extra}))
                    self.assertEqual((opened["status"], opened.get("stopReason")), ("INCONCLUSIVE", extra.get("stop_reason")))
                    self.assertEqual([w["code"] for w in opened["warnings"]], ["LEGAL_PATH_UNDECIDED"])
                    self.assertIn("trace", self.ok("results.detail", runId=opened["runId"], itemId=f"p{len(properties)}"))
        # The fork is undecided only through a target.
        path = self.fork("t03/fork")
        report = json.loads((self.root / path).read_text(encoding="utf-8"))
        del report["properties"][1]
        self.assertEqual(self.fails("INTEGRITY_ERROR", "results.open", path=self.put(path, report))["field"], "status")

    def test_t28_contradictions(self):
        path = self.variant("t28/covered.json", lambda d: d.update(status="COVERED"))
        self.assertEqual(self.fails("INTEGRITY_ERROR", "results.open", path=path)["field"], "status")
        path = self.variant("t28/failed.json", lambda d: d.update(status="FAILED"))
        self.fails("INTEGRITY_ERROR", "results.open", path=path)
        # NOT_REACHED is the native checker's; from the fork it is a contradiction.
        path = self.variant("t28/fork-not-reached.json", lambda d: d.update(backend="informal"))
        self.assertEqual(self.fails("INTEGRITY_ERROR", "results.open", path=path)["field"], "properties[1].status")

    def test_t28_assumption_depth_raw_zero(self):
        path = self.fork("t28/zero")
        doc = json.loads((self.root / path).read_text(encoding="utf-8"))
        doc["assumption_depth_raw"] = 0
        self.put(path, doc)
        opened = self.ok("results.open", path=path)
        self.assertEqual(opened["assumptionDepthRaw"], 0)
        self.assertNotIn("firstIllegal", opened)
        self.assertEqual(opened["status"], "INCONCLUSIVE")

    def test_unknown_status_is_shown_as_written(self):
        path = self.variant("unknown.json", lambda d: d["properties"][1].update(status="MAYBE"))
        opened = self.ok("results.open", path=path)
        _, second = self.all_items(opened["runId"], "formal")
        self.assertEqual((second["status"], second["issues"][0]["code"]), ("MAYBE", "UNKNOWN_STATUS"))
        path = self.variant("unknown-covered.json", lambda d: (d["properties"][1].update(status="MAYBE"),
                                                                d.update(status="COVERED")))
        self.fails("INTEGRITY_ERROR", "results.open", path=path)


if __name__ == "__main__":
    unittest.main()
