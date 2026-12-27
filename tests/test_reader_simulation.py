"""Simulation results and coverage (IO-02, IO-05): T07, T26, T14, base recovery."""

from __future__ import annotations

import json
import os
import unittest
from unittest.mock import patch

from support import EXAMPLE, ReaderCase, sha

from kirimasim_reader import measurements


def result(**changes):
    doc = json.loads((EXAMPLE / "runs/example/idle-result.json").read_text(encoding="utf-8"))
    for key, value in changes.items():
        if value is None:
            doc.pop(key, None)
        else:
            doc[key] = value
    return doc


class SimulationTests(ReaderCase):
    def notes(self, opened):
        return [n["code"] for n in opened["notes"]]

    def test_example_with_recovered_base(self):
        opened = self.ok("results.open", path="docs/example/runs/example/idle-result.json")
        self.assertEqual((opened["kind"], opened["stage"], opened["exitCode"], opened["end"]["reason"]),
                         ("simulation", "simulation", 0, "finish"))
        self.assertEqual(opened["end"]["time"], {"steps": "40", "precision": "1ns", "text": "40 ns"})
        self.assertEqual(opened["base"], {"path": "docs/example", "from": "--result"})
        self.assertEqual(opened["notes"], [])
        self.assertFalse(opened["coverage"][0]["verified"])
        self.assertIn("+idle", opened["args"])
        items = self.all_items(opened["runId"], "coverage")
        self.assertEqual([(i["name"], i["attempts"], i["successes"], i["vacuous"]) for i in items],
                         [("tb.dut.cp_10", "4", "0", "0"), ("tb.dut.cp_11", "4", "0", "0")])
        detail = self.ok("results.detail", runId=opened["runId"], itemId=items[0]["itemId"])
        self.assertFalse(detail["provenance"]["coverage"]["verified"])
        self.assertEqual(detail["provenance"]["result"]["sha256"],
                         "c76a3efcc1f8e34c396ffef083411766051b33955cbe0589018d051bba011bbf")
        self.assertEqual(detail["provenance"]["coverage"]["sha256"],
                         "e36adc2b818455ddc4150051e5baa52470e5f6640a836ed6ac932b033ae79b55")

    def test_t14_coverage_hashes_follow_path_order_and_check_exact_bytes(self):
        first = "docs/example/runs/example/idle.json"
        second = "docs/example/coverage.json"
        digests = [sha(self.root / name) for name in (first, second)]
        doc = result(files={"waveforms": [], "coverage": [first, second], "coverage_sha256": digests})
        path = self.put("verified.json", doc)
        verified = self.ok("results.open", path=path, cwd=".")
        self.assertEqual(verified["viewCounts"], {"coverage": 2, "bins": 4, "code": 13, "instances": 2})
        self.assertNotIn("codeCounts", verified["coverage"][0])
        self.assertEqual(verified["coverage"][1]["codeCounts"]["branch"]["zero"], 1)
        self.assertEqual([entry["expectedSha256"] for entry in verified["coverage"]], digests)
        self.assertTrue(all(entry["verified"] for entry in verified["coverage"]))
        for view in ("coverage", "bins", "code"):
            item = self.all_items(verified["runId"], view)[0]
            detail = self.ok("results.detail", runId=verified["runId"], itemId=item["itemId"])
            self.assertTrue(detail["provenance"]["coverage"]["verified"])

        doc["files"]["coverage_sha256"] = list(reversed(digests))
        swapped = self.ok("results.open", path=self.put("swapped.json", doc), cwd=".")
        self.assertEqual(swapped["total"], 0)
        self.assertEqual([f["state"] for f in swapped["coverage"]], ["mismatch", "mismatch"])

        original = (self.root / second).read_bytes()
        (self.root / second).write_bytes(original + b"\n")
        try:
            changed = self.ok("results.open", path=path, cwd=".")
            self.assertEqual(changed["stage"], "simulation")
            self.assertEqual(changed["end"]["reason"], "finish")
            self.assertEqual(changed["viewCounts"], {"coverage": 2, "bins": 0, "code": 0})
            self.assertEqual(changed["warnings"][0]["code"], "COVERAGE_HASH_MISMATCH")
            self.assertEqual(changed["warnings"][0]["field"], "files.coverage[1]")
            rejected = changed["coverage"][1]
            self.assertNotIn("codeCounts", rejected)
            self.assertNotIn("binCounts", rejected)
            self.assertEqual(rejected["sha256"], sha(self.root / second))
            self.assertEqual(rejected["expectedSha256"], digests[1])
            self.assertNotEqual(rejected["sha256"], digests[1])
            (self.root / second).write_bytes(b"not JSON")
            mismatch = self.ok("results.open", path=path, cwd=".")
            self.assertEqual(mismatch["coverage"][1]["state"], "mismatch", "verify before JSON parsing")
        finally:
            (self.root / second).write_bytes(original)
        self.assertEqual(self.ok("results.open", path=path, cwd=".")["total"], 19)

    def test_bad_hashes_never_fall_back_to_legacy_loading(self):
        doc = result()
        good = sha(self.root / "docs/example/runs/example/idle.json")
        for bad in (None, False, good, [], [good, good], [None], [1], [True], [good.upper()], [good + "\n"], ["a"]):
            with self.subTest(bad=bad):
                doc["files"]["coverage_sha256"] = bad
                opened = self.ok("results.open", path=self.put("bad.json", doc), cwd="docs/example")
                self.assertEqual(opened["total"], 0)
                self.assertEqual(opened["exitCode"], 0)
                self.assertEqual(opened["coverage"][0]["state"], "invalid")
                self.assertEqual(opened["warnings"][0]["code"], "COVERAGE_HASH_INVALID")
        doc["files"].update(coverage=["runs/example/idle.json", "coverage.json"], coverage_sha256=[good, "bad"])
        valid = self.ok("results.open", path=self.put("partial.json", doc), cwd="docs/example")
        self.assertEqual(valid["viewCounts"], {"coverage": 2, "bins": 0, "code": 0})
        self.assertEqual(valid["warnings"][0]["field"], "files.coverage_sha256[1]")

    def test_unknown_base_keeps_the_expected_digest_until_the_user_chooses(self):
        doc = result()
        doc["files"]["coverage_sha256"] = ["a" * 64]
        path = self.put("moved/result.json", doc)
        unresolved = self.ok("results.open", path=path)["coverage"][0]
        self.assertEqual(unresolved["state"], "unresolved")
        self.assertEqual(unresolved["expectedSha256"], "a" * 64)
        self.assertNotIn("verified", unresolved)
        opened = self.ok("results.open", path=path, cwd="docs/example")
        self.assertEqual(opened["total"], 0)
        self.assertEqual(opened["coverage"][0]["state"], "mismatch")

    def test_t18_first_error_keeps_byte_coordinates_and_a_missing_column(self):
        first = {"kind": "error", "file": "日本😀.sv", "line": 4}
        path = self.put("bad.json", result(first_error=first))
        error = self.ok("results.open", path=path)["firstError"]
        self.assertEqual(error, first)
        for column in (0, 17, 2**53 - 1, 2**53, 2**64 - 1):
            first["column"] = column
            self.put(path, result(first_error=first))
            expected = column if column < 2**53 else str(column)
            self.assertEqual(self.ok("results.open", path=path)["firstError"]["column"], expected)
        for invalid in (False, -1, "4", 2**64):
            self.put(path, result(first_error={"line": invalid}))
            self.assertEqual(self.fails("INVALID_INPUT", "results.open", path=path)["field"], "first_error.line")

    def test_base_is_not_guessed_from_the_file_name(self):
        # Moved: --result no longer ends the actual path, so the base is unknown.
        moved = self.put("elsewhere/idle-result.json", result())
        opened = self.ok("results.open", path=moved)
        self.assertIsNone(opened["base"])
        self.assertEqual(opened["coverage"][0]["state"], "unresolved")
        self.assertEqual(opened["total"], 0)
        self.assertEqual([w["code"] for w in opened["warnings"]], ["BASE_UNKNOWN"])
        # The user chooses the working directory.
        opened = self.ok("results.open", path=moved, cwd="docs/example")
        self.assertEqual((opened["base"]["from"], opened["total"]), ("cwd", 2))
        self.fails("REFUSED", "results.open", path=moved, cwd="..")

    def test_t07_not_a_normal_pass(self):
        before = self.put("t07/elab.json", result(stage="elaboration", exit_code=2, end=None, reports=None,
                                                  files={"waveforms": [], "coverage": []}))
        opened = self.ok("results.open", path=before)
        self.assertEqual(self.notes(opened), ["NOT_SIMULATED", "NONZERO_EXIT"])
        self.assertIsNone(opened["end"], "missing time is not filled in")

        failed = self.put("t07/assert.json", result(reports={"info": 0, "warning": 0, "error": 1, "fatal": 0,
                                                             "assertion_failures": 1}))
        self.assertEqual(self.notes(self.ok("results.open", path=failed)), ["ERRORS_REPORTED", "ASSERTION_FAILURES"])

        limit = self.put("t07/limit.json", result(end={"reason": "time_limit",
                                                       "time": {"steps": "1000", "precision": "1ns", "text": "1 us"}}))
        self.assertEqual(self.notes(self.ok("results.open", path=limit)), ["CUT_OFF"])

    def test_t26_counts(self):
        unknown = self.put("t26/null.json", result(reports={"info": 0, "warning": 0, "error": 1, "fatal": 0,
                                                            "assertion_failures": None}))
        opened = self.ok("results.open", path=unknown)
        self.assertIsNone(opened["reports"]["assertion_failures"])
        self.assertEqual(opened["reports"]["error"], "1")
        self.assertEqual(self.notes(opened), ["ERRORS_REPORTED", "ASSERTION_FAILURES_UNKNOWN"])
        timing = self.put("t26/timing.json", result(reports={"info": 0, "warning": 0, "error": 0, "fatal": 0,
                                                             "assertion_failures": 0, "timing_violations": 2}))
        self.assertEqual(self.notes(self.ok("results.open", path=timing)), ["TIMING_VIOLATIONS"])

    def test_t14_counter_range(self):
        cov = json.loads((EXAMPLE / "runs/example/idle.json").read_text(encoding="utf-8"))
        cov["directives"][0].update(attempts=2**64 - 1, successes=2**64 - 1, vacuous=0)
        self.put("t14/big.json", cov)
        opened = self.ok("results.open", path="t14/big.json")
        self.assertEqual(opened["kind"], "coverage")
        first = self.all_items(opened["runId"], "coverage")[0]
        self.assertEqual(first["attempts"], "18446744073709551615")
        cov["directives"][0]["attempts"] = 2**64
        self.put("t14/over.json", cov)
        self.assertEqual(self.fails("INVALID_INPUT", "results.open", path="t14/over.json")["field"],
                         "directives[0].attempts")

    def test_sequence_counts_and_large_coordinates(self):
        cov = json.loads((EXAMPLE / "runs/example/idle.json").read_text())
        point = {"kind": "cover-sequence", "name": "tb.s", "source": [2**53 + 1, 2, 4],
                 "attempts": 1, "matches": 2}
        cov["directives"] = [point]
        run = self.ok("results.open", path=self.put("seq.json", cov))["runId"]
        self.assertEqual(self.all_items(run, "coverage")[0]["source"], ["9007199254740993", 2, 4])
        point["attempts"] = 0
        self.fails("INTEGRITY_ERROR", "results.open", path=self.put("seq.json", cov))

    def test_t14_distinct_views_and_identities(self):
        opened = self.ok("results.open", path="docs/example/coverage.json")
        self.assertEqual(opened["viewCounts"], {"coverage": 0, "bins": 4, "code": 13, "instances": 1})
        info = opened["coverage"][0]
        self.assertEqual(info["binCounts"], {"covered": 1, "below": 1, "default": 1, "unmeasured": 1})
        self.assertEqual(info["codeCounts"]["line"], {"executed": 9, "zero": 1, "unmeasured": 1})
        self.assertEqual(info["codeCounts"]["branch"], {"executed": 1, "zero": 1, "unmeasured": 0})
        self.assertEqual(opened["total"], 17)
        run = opened["runId"]
        self.assertEqual(self.all_items(run, "coverage"), [])
        bins = self.all_items(run, "bins")
        self.assertEqual([b["status"] for b in bins], ["below", "covered", "default", "unmeasured"])
        self.assertEqual([b.get("hits") for b in bins], ["1", "2", "0", None])
        self.assertEqual(bins[-1]["reason"], "no-bins")
        self.assertEqual(bins[2]["bin"], "2")
        self.assertEqual(self.ok("results.list", runId=run, view="bins",
                                 filter={"instance": "[0,1,0,1,0]"})["matched"], 4)
        code = self.all_items(run, "code")
        self.assertEqual(code[0]["itemId"], "p5")
        self.assertEqual([row["source"][2] for row in code if row["source"][1] == 24 and row["kind"] == "line"],
                         [9, 31, 45])
        self.assertEqual(code[-1]["reason"], "continuous")
        self.assertNotIn("count", code[-1])
        args = dict(runId=run, view="code", filter={"kind": "branch", "instance": "coverage_demo"}, limit=1)
        first = self.ok("results.list", **args)
        second = self.ok("results.list", **args, cursor=first["next"])
        self.assertEqual([(row["arm"], row["ordinal"], row["count"]) for row in first["items"] + second["items"]],
                         [("true", "0", "1"), ("false", "1", "0")])
        self.fails("STALE_REFERENCE", "results.list", runId=run, view="bins", cursor=first["next"])
        for row in bins + code:
            detail = self.ok("results.detail", runId=run, itemId=row["itemId"])
            self.assertEqual(detail["status"], row["status"])
            self.assertEqual(detail["category"], row["category"])

    def test_t14_default_only_point_has_both_hits_and_no_regular_bins(self):
        cov = json.loads((EXAMPLE / "coverage.json").read_text())
        # kirimasim 0.6.2 emits both rows for a point with just 'bins a = default'.
        cov["points"] = [dict(cov["points"][2], bin=0, bins=0, hits=1)]
        cov["unmeasured"].append({key: val for key, val in
                                  dict(cov["points"][0], kind="coverpoint-bin", reason="no-bins").items()
                                  if key not in ("bin", "hits")})
        run = self.ok("results.open", path=self.put("default.json", cov))["runId"]
        bins = self.all_items(run, "bins")
        self.assertEqual(bins[0]["status"], "default")
        self.assertEqual(bins[0]["hits"], "1")
        self.assertEqual(bins[2]["reason"], "no-bins")
        self.assertNotIn("hits", bins[2])

    def test_t14_bins_keep_the_names_of_kirimasim_0_7_5(self):
        cov = json.loads((EXAMPLE / "coverage.json").read_text())
        run = self.ok("results.open", path=self.put("before.json", cov))["runId"]
        self.assertTrue(all("binName" not in row for row in self.all_items(run, "bins")))
        # Two bins may have one name, and a file merged from several versions can lack some.
        names = ["low", "low", None]
        for row, name in zip(cov["points"], names, strict=True):
            if name:
                row["name"] = name
        run = self.ok("results.open", path=self.put("names.json", cov))["runId"]
        rows = self.all_items(run, "bins")
        self.assertEqual([row.get("binName") for row in rows], [*names, None])
        self.assertEqual([row["name"] for row in rows[:3]], [row["label"] for row in cov["points"]])
        self.assertEqual(self.ok("results.detail", runId=run, itemId=rows[1]["itemId"])["binName"], "low")
        cov["points"][0]["name"] = 1
        self.assertEqual(self.fails("INVALID_INPUT", "results.open", path=self.put("bad.json", cov))["field"], "points[0].name")

    def test_t14_incomplete_functional_coverage_is_isolated_per_file(self):
        cov = json.loads((EXAMPLE / "coverage.json").read_text())
        self.put("good.json", cov)
        cov["points"].pop(0)  # The default bin cannot replace the missing regular bin.
        self.put("gap.json", cov)
        doc = result(files={"waveforms": [], "coverage": ["gap.json", "good.json"]})
        opened = self.ok("results.open", path=self.put("run.json", doc), cwd=".")
        broken, good = opened["coverage"]
        self.assertEqual((broken["state"], broken["code"]), ("unreadable", "INTEGRITY_ERROR"))
        self.assertNotIn("binCounts", broken)
        self.assertNotIn("codeCounts", broken)
        self.assertEqual(good["state"], "loaded")
        self.assertEqual(opened["viewCounts"], {"coverage": 0, "bins": 4, "code": 13, "instances": 1})

    def test_t14_each_instance_and_point_needs_all_declared_rows(self):
        maximum = 2**64 - 1
        for label, change in [
            ("empty point omitted", lambda d: d["unmeasured"].clear()),
            ("default only", lambda d: d.update(points=[dict(d["points"][2], bins=0, bin=0)])),
            ("last regular bin", lambda d: d.update(points=d["points"][:1])),
            ("default gap", lambda d: d["points"][2].update(bin=maximum)),
            ("item count", lambda d: d["instances"][0].update(items=maximum)),
            ("bin count", lambda d: d.update(points=[dict(d["points"][0], bins=maximum)])),
        ]:
            with self.subTest(label=label):
                cov = json.loads((EXAMPLE / "coverage.json").read_text())
                change(cov)
                error = self.fails("INTEGRITY_ERROR", "results.open", path=self.put("incomplete.json", cov))
                self.assertTrue(error["field"])

    def test_t14_cross_bins_and_defaults_can_arrive_out_of_order(self):
        cov = json.loads((EXAMPLE / "coverage.json").read_text())
        second = [0, 1, 0, 1, 1]
        cov["instances"].append(dict(cov["instances"][0], id=second, items=1))
        rows = cov["points"]
        rows.append(dict(rows[2], bin=3))
        rows.extend(dict(row, kind="cross-bin", instance=second, hits=0) for row in rows[:2])
        rows.reverse()
        opened = self.ok("results.open", path=self.put("both.json", cov))
        self.assertEqual(opened["coverage"][0]["binCounts"],
                         {"covered": 1, "below": 3, "default": 2, "unmeasured": 1})
        rows.pop(0)
        self.fails("INTEGRITY_ERROR", "results.open", path=self.put("short.json", cov))

    def test_t14_max_values_partial_run_and_comparison_scope(self):
        cov = json.loads((EXAMPLE / "coverage.json").read_text())
        maximum = 2**64 - 1
        cov["directives"] = [{"kind": "cover-sequence", "name": "top.x", "source": [1, 2, 3],
                              "attempts": 2, "matches": 1}]
        cov["points"][0]["hits"] = maximum
        cov["code"]["points"][0].update(count=maximum, ordinal=maximum)
        self.put("coverage.json", cov)
        partial = result(files={"waveforms": [], "coverage": ["coverage.json"]},
                         end={"reason": "interrupted", "time": {"steps": "2", "precision": "1ns", "text": "2 ns"}})
        opened = self.ok("results.open", path=self.put("partial.json", partial), cwd=".")
        self.assertTrue(opened["coveragePartial"])
        self.assertEqual(opened["coverage"][0]["binCounts"]["covered"], 2)
        self.assertEqual(opened["coverage"][0]["codeCounts"]["line"]["executed"], 9)
        run = opened["runId"]
        self.assertEqual([i["name"] for i in self.all_items(run, "coverage")], ["top.x"])
        self.assertEqual(self.ok("results.detail", runId=run, itemId="p2")["hits"], str(maximum))
        item = self.ok("results.detail", runId=run, itemId="p6")
        self.assertEqual((item["count"], item["ordinal"]), (str(maximum), str(maximum)))
        self.assertEqual(item["provenance"]["result"]["path"], "partial.json")
        self.put("coverage.json", {})
        self.assertIn("changed", self.ok("results.detail", runId=run, itemId="p6"))

    def test_t14_no_code_or_later_code_definition(self):
        cov = json.loads((EXAMPLE / "coverage.json").read_text())
        cov["code"]["definitions"] = "code-99"
        future = self.ok("results.open", path=self.put("future.json", cov))
        self.assertIn("code-99", future["coverage"][0]["note"])
        self.assertNotIn("codeCounts", future["coverage"][0])
        self.assertEqual(future["viewCounts"], {"coverage": 0, "bins": 4, "code": 0})
        del cov["code"]
        old = self.ok("results.open", path=self.put("old.json", cov))
        self.assertNotIn("note", old["coverage"][0])
        self.assertNotIn("codeCounts", old["coverage"][0])
        self.assertEqual(old["warnings"], [])
        self.assertEqual(self.all_items(old["runId"], "code"), [])

    def test_t14_keep_line_and_branch_rows_alongside_toggle_instrumentation(self):
        cov = json.loads((EXAMPLE / "coverage.json").read_text())
        code = cov["code"]
        code.update(definitions="code-2", kinds=["line", "branch", "toggle"])
        toggle = dict(kind="toggle", instance="coverage_demo", source=[0, 3, 15], ordinal=0, arm="rise@0", count=0)
        code["points"][:0] = [toggle, dict(toggle, ordinal=1, arm="fall@0")]
        code["unmeasured"].insert(0, dict(kind="toggle", instance="coverage_demo", source=[0, 19, 14],
                                          ordinal=0, arm="", reason="non-integral"))
        self.put("mixed.json", cov)
        files = {"waveforms": [], "coverage": ["mixed.json"], "coverage_sha256": [sha(self.root / "mixed.json")]}
        opened = self.ok("results.open", path=self.put("result.json", result(files=files)), cwd=".")
        self.assertEqual(opened["viewCounts"], {"coverage": 0, "bins": 4, "code": 13, "toggle": 2, "instances": 1})
        info = opened["coverage"][0]
        self.assertTrue(info["verified"])
        self.assertEqual(info["codeKinds"], ["line", "branch", "toggle"])
        self.assertEqual(info["codeCounts"], {"line": {"executed": 9, "zero": 1, "unmeasured": 1},
                                              "branch": {"executed": 1, "zero": 1, "unmeasured": 0},
                                              "toggle": {"executed": 0, "zero": 2, "unmeasured": 1}})
        rows = self.all_items(opened["runId"], "code")
        self.assertEqual({r["kind"] for r in rows}, {"line", "branch"})
        for row, origin in ((rows[5], "points[7]"), (rows[-1], "unmeasured[1]")):
            detail = self.ok("results.detail", runId=opened["runId"], itemId=row["itemId"])
            self.assertEqual(detail["origin"], "mixed.json#code." + origin)

        for kinds in (["toggle", "line"], ["line", "branch"], ["toggle", "toggle"], ["future", "toggle"]):
            code["kinds"] = kinds
            invalid = self.fails("INTEGRITY_ERROR", "results.open", path=self.put("bad.json", cov))
            self.assertEqual(invalid["field"], "code.kinds")
        code["kinds"] = ["line", "toggle"]
        invalid = self.fails("INTEGRITY_ERROR", "results.open", path=self.put("bad.json", cov))
        self.assertEqual(invalid["field"], "code.points[6].kind")
        code["kinds"] = ["line", "branch", "toggle"]
        toggle["count"] = False
        invalid = self.fails("INVALID_INPUT", "results.open", path=self.put("bad.json", cov))
        self.assertEqual(invalid["field"], "code.points[0].count")
        toggle["count"] = 0
        del code["points"][7]
        self.fails("INTEGRITY_ERROR", "results.open", path=self.put("incomplete.json", cov))

    def test_t14_toggle_rows_make_one_item_per_signal(self):
        opened = self.ok("results.open", path="docs/example/toggle.json")
        self.assertEqual(opened["viewCounts"], {"coverage": 0, "bins": 0, "code": 11, "toggle": 6, "instances": 1})
        self.assertEqual(opened["coverage"][0]["codeCounts"]["toggle"], {"executed": 9, "zero": 5, "unmeasured": 2})
        rows = self.all_items(opened["runId"], "toggle")
        self.assertEqual([(r["source"][1], r.get("width"), r.get("rises"), r.get("falls"), r.get("both"), r["status"])
                          for r in rows], [
            (3, 1, 1, 1, 1, "covered"), (4, 4, 3, 2, 2, "partial"), (5, 1, 1, 1, 1, "covered"), (6, 1, 0, 0, 0, "zero"),
            (7, None, None, None, None, "unmeasured"), (8, None, None, None, None, "unmeasured")])
        self.assertEqual([r["reason"] for r in rows[4:]], ["unpacked", "non-integral"])
        detail = self.ok("results.detail", runId=opened["runId"], itemId=rows[1]["itemId"])
        self.assertEqual(detail["bits"], [["3", "2"], ["1", "1"], ["1", "0"], ["0", "0"]])
        self.assertEqual((detail["sourceFile"], detail["origin"]), ("toggle.sv", "docs/example/toggle.json#code.points[9]"))
        for query, matched in (({"kind": "toggle", "instance": "toggle_demo"}, 6), ({"status": "partial"}, 1),
                               ({"kind": "line"}, 0), ({"instance": "toggle_demo.u"}, 0)):
            self.assertEqual(self.ok("results.list", runId=opened["runId"], view="toggle", filter=query)["matched"], matched)

    def test_t14_instances_sum_up_their_points_without_the_instances_below(self):
        def point(kind: str, instance: str, count: int, arm: str = "", line: int = 5, ordinal: int = 0) -> dict:
            return {"kind": kind, "instance": instance, "source": [0, line, 3], "ordinal": ordinal, "arm": arm, "count": count}
        cover = {"source": [0, 9, 3], "attempts": 4}
        path = self.put("sums.json", {
            "schema": "kirimasim.coverage/1", "definitions": "functional-1", "design": "0" * 64, "instances": [],
            "points": [], "unmeasured": [], "directives": [
                dict(cover, kind="cover-property", name="top.\\u.1 .cp", successes=1, vacuous=0),
                dict(cover, kind="cover-sequence", name="top.\\u.1 .cs", matches=0),
                dict(cover, kind="cover-property", name="top.only.cp", successes=0, vacuous=0),
                dict(cover, kind="cover-future", name="top.only.cf", passes=3)],
            "code": {"definitions": "code-3", "kinds": ["line", "branch", "toggle", "expression"], "scopes": ["top"],
                     "points": [point("line", "top", 3), point("line", "top.\\u.1 ", 2), point("line", "top.\\u.1 ", 0, line=6),
                                point("branch", "top.\\u.1 ", 2, "true"), point("branch", "top.\\u.1 ", 0, "false", ordinal=1),
                                *(point("toggle", "top.\\u.1 ", n, arm, 7, i) for i, (arm, n) in enumerate(
                                    [("rise@0", 1), ("fall@0", 1), ("rise@1", 1), ("fall@1", 0)])),
                                point("expression", "top.x", 1, "true@0"), point("expression", "top.x", 0, "false@0", ordinal=1),
                                point("expression", "top.x", 0, "true-masked@0", ordinal=2),
                                point("expression", "top.x", 0, "false-masked@0", ordinal=3)],
                     "unmeasured": [{"kind": "line", "instance": "top", "source": [0, 2, 3], "ordinal": 0, "arm": "",
                                     "reason": "initializer"},
                                    {"kind": "toggle", "instance": "", "source": [0, 1, 3], "ordinal": 0, "arm": "",
                                     "reason": "no-instance"}]}})
        opened = self.ok("results.open", path=path)
        self.assertEqual((opened["total"], opened["viewCounts"]["instances"]), (4 + 6 + 4 + 2, 4))
        listed = self.ok("results.list", runId=opened["runId"], view="instances")
        self.assertEqual([(i["instance"], i["status"], i["counts"]) for i in listed["items"]], [
            ("top", "covered", {"line": [1, 0, 1]}),
            ("top.\\u.1 ", "partial", {"cover": [1, 1, 0], "line": [1, 1, 0], "branch": [1, 1, 0], "toggle": [1, 1, 0]}),
            ("top.x", "unmeasured", {"expression": [1, 3, 0]}),
            ("top.only", "zero", {"cover": [0, 1, 1]})])
        # The name of an instance selects its points in the other lists, with or without the final space.
        for name in ("top.\\u.1 ", "top.\\u.1"):
            self.assertEqual([self.ok("results.list", runId=opened["runId"], view=view, filter={"instance": name})["matched"]
                              for view in ("instances", "coverage", "code", "toggle")], [1, 2, 4, 1])
        for state, names in {"reached": ["top"], "missed": ["top.\\u.1 ", "top.x", "top.only"], "unmeasured": []}.items():
            page = self.ok("results.list", runId=opened["runId"], view="instances", filter={"state": state})
            self.assertEqual([i["instance"] for i in page["items"]], names)
        # The two sequences and properties of the first instance, and the one whose counts are not read.
        self.assertEqual([self.ok("results.list", runId=opened["runId"], view="coverage", filter={"state": state})["matched"]
                          for state in ("reached", "missed", "unmeasured")], [1, 2, 1])
        detail = self.ok("results.detail", runId=opened["runId"], itemId=listed["items"][1]["itemId"])
        self.assertEqual((detail["counts"]["toggle"], detail["origin"], detail["provenance"]["coverage"]["path"]), ([1, 1, 0], path, path))
        self.assertNotIn("coverageSource", detail)

    def test_t14_signals_at_one_position_and_broken_toggle_rows(self):
        def cov(points: list[tuple[int, str]], unmeasured: tuple[int, ...] = (), reason: str = "automatic") -> str:
            site = {"kind": "toggle", "instance": "top", "source": [0, 5, 3]}
            return self.put("toggles.json", {
                "schema": "kirimasim.coverage/1", "definitions": "functional-1", "design": "0" * 64, "instances": [],
                "points": [], "unmeasured": [], "directives": [], "code": {
                    "definitions": "code-2", "kinds": ["toggle"], "scopes": ["top"],
                    "points": [dict(site, ordinal=o, arm=arm, count=o) for o, arm in points],
                    "unmeasured": [dict(site, ordinal=o, arm="", reason=reason) for o in unmeasured]}})

        # A macro can declare several signals at one position. The rows may come in any order.
        rows = [(3, "rise@0"), (4, "fall@0"), (5, "rise@1"), (6, "fall@1"), (1, "fall@0"), (0, "rise@0"), (7, "rise@0"), (8, "fall@0")]
        run = self.ok("results.open", path=cov(rows, (2,)))["runId"]
        self.assertEqual([(r["ordinal"], r.get("width"), r["status"]) for r in self.all_items(run, "toggle")],
                         [("0", 1, "partial"), ("2", None, "unmeasured"), ("3", 2, "covered"), ("7", 1, "covered")])
        for points, unmeasured, field in (
            ([(0, "rise@0")], (), "code.points[0].arm"),
            ([(0, "fall@0"), (1, "rise@0")], (), "code.points[0].arm"),
            ([(0, "rise@1"), (1, "fall@1")], (), "code.points[0].arm"),
            ([(0, "rise@0"), (1, "fall@0"), (2, "rise@2"), (3, "fall@2")], (), "code.points[2].arm"),
            ([(0, "rise@0"), (1, "fall@1")], (), "code.points[0].arm"),
            ([(0, "rise@0")], (1,), "code.points[0].arm"),
            ([(0, "rise@00"), (1, "fall@0")], (), "code.points[0].arm"),
            ([(0, "true"), (1, "false")], (), "code.points[0].arm"),
            ([(1, "rise@0"), (2, "fall@0")], (), "code.points[1].ordinal"),
            ([(0, "rise@0"), (0, "fall@0")], (), "code.points[1]"),
        ):
            with self.subTest(points=points, unmeasured=unmeasured):
                self.assertEqual(self.fails("INTEGRITY_ERROR", "results.open", path=cov(points, unmeasured))["field"], field)
        self.assertEqual(self.fails("INTEGRITY_ERROR", "results.open", path=cov([], (0,), "loop"))["field"],
                         "code.unmeasured[0].reason")

        # A signal too wide for one response keeps its totals.
        for width, listed in ((measurements.BIT_LIMIT, True), (measurements.BIT_LIMIT + 1, False)):
            wide = [(2 * bit + fall, f"{('rise', 'fall')[fall]}@{bit}") for bit in range(width) for fall in (0, 1)]
            run = self.ok("results.open", path=cov(wide))["runId"]
            detail = self.ok("results.detail", runId=run, itemId="p1")
            self.assertEqual((detail["width"], detail["rises"], "bits" in detail, "bitsOmitted" in detail),
                             (width, width - 1, listed, not listed))

    def test_t14_toggle_never_creates_zeroes_for_unselected_kinds(self):
        for selection in ([], ["line"], ["branch"]):
            cov = json.loads((EXAMPLE / "coverage.json").read_text())
            code = cov["code"]
            code.update(definitions="code-2", kinds=selection + ["toggle"])
            for table in ("points", "unmeasured"):
                code[table] = [row for row in code[table] if row["kind"] in selection]
            opened = self.ok("results.open", path=self.put("selected.json", cov))
            self.assertEqual(list(opened["coverage"][0]["codeCounts"]), selection + ["toggle"])
            self.assertEqual(opened["coverage"][0]["codeCounts"]["toggle"], {"executed": 0, "zero": 0, "unmeasured": 0})
            self.assertNotIn("toggle", opened["viewCounts"])
            self.assertEqual(opened["viewCounts"]["code"], len(code["points"]) + len(code["unmeasured"]))
            self.assertEqual(opened["viewCounts"]["bins"], 4)

    def test_t14_expression_and_fsm_points_keep_their_arms_counts_and_original_rows(self):
        cov = json.loads((EXAMPLE / "coverage.json").read_text())
        code = cov["code"]
        code.update(definitions="code-3", kinds=["line", "branch", "toggle", "expression"])
        site = {"instance": "control", "source": [0, 10, 17]}
        code["points"][:0] = [dict(site, kind="toggle", ordinal=i, arm=arm, count=0)
                              for i, arm in enumerate(("rise@0", "fall@0"))]
        arms = ["true@0", "false@0", "true-masked@0", "false-masked@0", "unknown@0", "true@1",
                "false@1", "true-masked@1", "false-masked@1", "skipped@1"]
        code["points"][2:2] = [dict(site, kind="expression", ordinal=i, arm=arm, count=i)
                                for i, arm in enumerate(arms)]
        code["unmeasured"].append(dict(site, kind="expression", ordinal=10, arm="2", reason="constant"))
        run = self.ok("results.open", path=self.put("expression.json", cov))
        counts = run["coverage"][0]["codeCounts"]
        self.assertEqual(counts["expression"], {"executed": 9, "zero": 1, "unmeasured": 1})
        self.assertEqual(counts["line"]["executed"], 9)
        self.assertEqual(counts["branch"]["zero"], 1)
        self.assertEqual(counts["toggle"], {"executed": 0, "zero": 2, "unmeasured": 0})
        self.assertNotIn("fsm", counts)
        self.assertEqual(run["viewCounts"], {"bins": 4, "coverage": 0, "code": 24, "toggle": 1, "instances": 2})
        rows = self.ok("results.list", runId=run["runId"], view="code", filter={"kind": "expression"})["items"]
        self.assertEqual([r["arm"] for r in rows], arms + ["2"])
        self.assertEqual(rows[-1]["reason"], "constant")
        self.assertNotIn("count", rows[-1])
        self.assertEqual(self.ok("results.detail", runId=run["runId"], itemId=rows[9]["itemId"])["origin"],
                         "expression.json#code.points[11]")

        code.update(definitions="code-4")
        code["kinds"].append("fsm")
        states = ["state@0", "state@1", "state@other", "state@unknown", "arc@0-1", "arc@1-0", "arc@other"]
        for i, arm in enumerate(states):
            code["points"].append(dict(site, kind="fsm", ordinal=i, arm=arm, count=2**64 - 1 if i == 4 else 0))
        code["unmeasured"].append(dict(site, kind="fsm", ordinal=7, arm="", reason="computed"))
        run = self.ok("results.open", path=self.put("fsm.json", cov))
        self.assertEqual(run["coverage"][0]["codeCounts"]["fsm"], {"executed": 1, "zero": 6, "unmeasured": 1})
        rows = self.ok("results.list", runId=run["runId"], view="code", filter={"kind": "fsm", "instance": "control"})["items"]
        self.assertEqual([r["arm"] for r in rows], states + [""])
        self.assertEqual(rows[4]["count"], "18446744073709551615")
        self.assertEqual(rows[-1]["status"], "unmeasured")

    def test_t14_reject_mixed_versions_invalid_arms_and_duplicate_extended_points(self):
        cov = json.loads((EXAMPLE / "coverage.json").read_text())
        code = cov["code"]
        code.update(definitions="code-4", kinds=["fsm"], points=[], unmeasured=[])
        run = self.ok("results.open", path=self.put("empty.json", cov))
        self.assertEqual(run["coverage"][0]["codeCounts"], {"fsm": {"executed": 0, "zero": 0, "unmeasured": 0}})
        for kinds in (["expression"], ["fsm", "fsm"], ["fsm", "line"], ["line", "other", "fsm"]):
            code["kinds"] = kinds
            self.fails("INTEGRITY_ERROR", "results.open", path=self.put("bad.json", cov))
        for kind, version, valid, invalid in (
            ("expression", "code-3", "true@0", ("false@01", "skipped", "masked@0", "unknown@-1", "true@０")),
            ("fsm", "code-4", "state@0", ("arc@0-0", "state@-1", "arc@unknown", "arc@1-", "state@01")),
        ):
            row = dict(kind=kind, instance="control", ordinal=0, source=[0, 1, 2], arm=valid, count=1)
            code.update(definitions=version, kinds=[kind], unmeasured=[])
            for arm in invalid:
                code["points"] = [dict(row, arm=arm)]
                error = self.fails("INTEGRITY_ERROR", "results.open", path=self.put("bad.json", cov))
                self.assertEqual(error["field"], "code.points[0].arm")
            code["points"] = [row, row]
            self.fails("INTEGRITY_ERROR", "results.open", path=self.put("duplicate.json", cov))
            code["points"] = []
            for reason, arm in (("loop", ""), ("constant", ""), ("no-instance", "0")):
                code["unmeasured"] = [dict(row, reason=reason, arm=arm)]
                del code["unmeasured"][0]["count"]
                self.fails("INTEGRITY_ERROR", "results.open", path=self.put("bad.json", cov))

    def test_t14_extended_groups_sharing_a_macro_position_keep_separate_counts(self):
        cov = json.loads((EXAMPLE / "control-coverage.json").read_text())
        code = cov["code"]
        for kind in ("expression", "fsm"):
            with self.subTest(kind=kind):
                original = [row for row in code["points"] if row["kind"] == kind]
                self.assertEqual(len(original), 9)
                repeated = [dict(row, ordinal=row["ordinal"] + 9, count=0) for row in original]
                # Rows in the file can be out of ordinal order. Two expansions
                # can have the same source, instance and arm names.
                test = dict(code, points=list(reversed(original + repeated)), unmeasured=[])
                run = self.ok("results.open", path=self.put("expanded.json", dict(cov, code=test)))
                rows = self.all_items(run["runId"], "code")
                self.assertEqual([int(row["ordinal"]) for row in rows], list(reversed(range(18))))
                broken = dict(test, points=original[1:])
                self.fails("INTEGRITY_ERROR", "results.open", path=self.put("gap.json", dict(cov, code=broken)))
                truncated = dict(test, points=original[:-1])
                path = self.put("truncated.json", dict(cov, code=truncated))
                if kind == "fsm":
                    self.fails("INTEGRITY_ERROR", "results.open", path=path)  # required arc@other
                else:
                    # A saved counter table cannot say whether the last term can be skipped.
                    self.assertEqual(self.ok("results.open", path=path)["viewCounts"]["code"], 8)

    def test_t14_reject_incomplete_expression_outcomes_and_unlisted_fsm_states(self):
        cov = json.loads((EXAMPLE / "control-coverage.json").read_text())
        code = cov["code"]
        for before, after in (("true@1", "true@0"), ("skipped@1", "skipped@0"),
                              ("arc@1-2", "arc@1-3"), ("state@2", "state@0"), ("arc@other", "arc@2-1")):
            with self.subTest(arm=after):
                points = [dict(r, arm=after) if r["arm"] == before else r for r in code["points"]]
                path = self.put("inconsistent.json", dict(cov, code=dict(code, points=points)))
                self.fails("INTEGRITY_ERROR", "results.open", path=path)

    def test_t14_code_points_survive_unknown_functional_definitions(self):
        cov = json.loads((EXAMPLE / "coverage.json").read_text())
        cov["definitions"] = "functional-99"
        cov["directives"] = [{"kind": "future"}]
        cov["points"] = [{"kind": "future"}]
        self.put("future.json", cov)
        files = {"waveforms": [], "coverage": ["future.json"], "coverage_sha256": [sha(self.root / "future.json")]}
        path = self.put("result.json", result(files=files))
        opened = self.ok("results.open", path=path, cwd=".")
        self.assertEqual(opened["viewCounts"], {"coverage": 0, "bins": 0, "code": 13, "instances": 1})
        info = opened["coverage"][0]
        self.assertIn("functional-99", info["note"])
        self.assertNotIn("binCounts", info)
        self.assertEqual(info["codeCounts"]["branch"], {"executed": 1, "zero": 1, "unmeasured": 0})
        rows = self.all_items(opened["runId"], "code")
        self.assertEqual(rows[-1]["reason"], "continuous")
        detail = self.ok("results.detail", runId=opened["runId"], itemId=rows[5]["itemId"])
        self.assertEqual(detail["origin"], "future.json#code.points[5]")
        self.assertEqual(detail["provenance"]["result"]["path"], path)
        self.assertTrue(detail["provenance"]["coverage"]["verified"])

        cov["code"]["points"][0]["count"] = False
        invalid = self.fails("INVALID_INPUT", "results.open", path=self.put("bad.json", cov))
        self.assertEqual(invalid["field"], "code.points[0].count")
        cov["code"]["definitions"] = "code-99"
        both = self.ok("results.open", path=self.put("unknown.json", cov))
        self.assertEqual(both["viewCounts"], {"coverage": 0, "bins": 0, "code": 0})
        for version in ("functional-99", "code-99"):
            self.assertIn(version, both["coverage"][0]["note"])

    def test_t14_per_file_counts_do_not_mix_selected_kinds_or_count_unmeasured_as_zero(self):
        cov = json.loads((EXAMPLE / "coverage.json").read_text())
        code = cov["code"]
        code.update(kinds=["branch"], points=[], unmeasured=[])
        self.put("empty.json", cov)
        code.update(kinds=["line"], unmeasured=[{"kind": "line", "instance": "dut", "source": [0, 8, 2],
                                                "ordinal": 0, "arm": "", "reason": "continuous"}])
        self.put("skip.json", cov)
        doc = result(files={"waveforms": [], "coverage": ["empty.json", "skip.json"]})
        opened = self.ok("results.open", path=self.put("both.json", doc), cwd=".")
        empty, skipped = opened["coverage"]
        self.assertEqual(empty["codeCounts"], {"branch": {"executed": 0, "zero": 0, "unmeasured": 0}})
        self.assertEqual(skipped["codeCounts"], {"line": {"executed": 0, "zero": 0, "unmeasured": 1}})
        self.assertEqual(opened["viewCounts"]["code"], 1)
        self.assertEqual(opened["viewCounts"]["bins"], 8)
        self.assertEqual([entry["binCounts"]["covered"] for entry in opened["coverage"]], [1, 1])

    def test_t14_repeated_decisions_at_one_macro_position(self):
        cov = json.loads((EXAMPLE / "coverage.json").read_text())
        code = cov["code"]
        branch = code["points"][4]
        arms = ["true", "false", "true", "false", "0", "1", "default", "0", "default", "default"]
        code["points"] = [dict(branch, ordinal=i, arm=arm, count=i) for i, arm in enumerate(arms)]
        code["points"].reverse()
        skipped = {key: value for key, value in branch.items() if key != "count"}
        code["unmeasured"] = [dict(skipped, ordinal=10, arm="", reason="loop"),
                              dict(skipped, ordinal=11, arm="true", reason="constant-folded"),
                              dict(skipped, ordinal=12, arm="false", reason="constant-folded")]
        opened = self.ok("results.open", path=self.put("macro.json", cov))
        self.assertEqual(opened["coverage"][0]["codeCounts"]["branch"],
                         {"executed": 9, "zero": 1, "unmeasured": 3})
        for missing in (1, 4, 6, 12):
            with self.subTest(ordinal=missing):
                broken = {table: [r for r in code[table] if r["ordinal"] != missing]
                          for table in ("points", "unmeasured")}
                bad = cov | {"code": code | broken}
                self.fails("INTEGRITY_ERROR", "results.open", path=self.put("missing.json", bad))

    def test_t14_branch_arms_are_checked_per_instance_and_measurement_status(self):
        cov = json.loads((EXAMPLE / "coverage.json").read_text())
        code = cov["code"]
        branch = code["points"][4]
        skipped = {key: value for key, value in branch.items() if key != "count"}
        code["unmeasured"] = [dict(skipped, ordinal=i, arm=arm, instance="", reason="no-instance")
                              for i, arm in enumerate(("true", "false", ""))]
        for arms in (["0", "2", "default"], ["0", "1"], ["00", "default"], ["true"], ["false"]):
            with self.subTest(arms=arms):
                code["points"] = [dict(branch, ordinal=i, arm=arm) for i, arm in enumerate(arms)]
                self.fails("INTEGRITY_ERROR", "results.open", path=self.put("arms.json", cov))
        code["points"] = [branch, dict(branch, ordinal=1, arm="false")]
        complete = self.ok("results.open", path=self.put("package.json", cov))
        self.assertEqual(complete["coverage"][0]["codeCounts"]["branch"]["unmeasured"], 3)
        code["points"].pop()
        code["unmeasured"].append(dict(skipped, ordinal=1, arm="false", reason="constant-folded"))
        self.fails("INTEGRITY_ERROR", "results.open", path=self.put("folded.json", cov))

    def test_t14_malformed_rows_and_duplicates(self):
        for code, change in [
            ("INVALID_INPUT", lambda d: d["code"]["points"][0].update(count=True)),
            ("INVALID_INPUT", lambda d: d["code"]["points"][0].update(count=2**64)),
            ("INVALID_INPUT", lambda d: d["points"][0].update(hits=-1)),
            ("INVALID_INPUT", lambda d: d["points"][0].update(instance=[0, 0, True, 0, 0])),
            ("INTEGRITY_ERROR", lambda d: d["code"]["unmeasured"][0].update(count=0)),
            ("INTEGRITY_ERROR", lambda d: d["code"]["points"][5].update(ordinal=0)),
            ("INTEGRITY_ERROR", lambda d: d["code"]["points"][5].update(arm="true")),
            ("INTEGRITY_ERROR", lambda d: d["code"]["points"][5].update(arm="")),
            ("INTEGRITY_ERROR", lambda d: d["code"]["points"][5].update(instance="another")),
            ("INTEGRITY_ERROR", lambda d: d["code"]["points"][5].update(source=[0, 24, 10])),
            ("INTEGRITY_ERROR", lambda d: d["code"]["kinds"].append("toggle")),
            ("INTEGRITY_ERROR", lambda d: d["code"]["kinds"].append("line")),
            ("INTEGRITY_ERROR", lambda d: d["points"][1].update(bin=0)),
            ("INTEGRITY_ERROR", lambda d: d["points"][0].update(at_least=0)),
            ("INTEGRITY_ERROR", lambda d: d["unmeasured"][0].update(hits=0)),
        ]:
            with self.subTest(change=change):
                cov = json.loads((EXAMPLE / "coverage.json").read_text())
                change(cov)
                error = self.fails(code, "results.open", path=self.put("bad.json", cov))
                self.assertTrue(error["field"])

    def test_steps_must_be_decimal(self):
        path = self.put("steps.json", result(end={"reason": "finish", "time": {"steps": 40, "precision": "1ns",
                                                                               "text": "40 ns"}}))
        self.assertEqual(self.fails("INVALID_INPUT", "results.open", path=path)["field"], "end.time.steps")

    def test_the_same_coverage_file_twice_is_read_once(self):
        doc = json.loads((self.root / "docs/example/runs/example/drive-result.json").read_text())
        doc["files"]["coverage"] = ["runs/example/drive.json", "./runs/example/drive.json"]
        self.put("docs/example/twice-result.json", doc)
        opened = self.ok("results.open", path="docs/example/twice-result.json", cwd="docs/example")
        self.assertEqual(opened["total"], 2)
        self.assertEqual([c["state"] for c in opened["coverage"]], ["loaded", "unreadable"])
        self.assertIn("read once", opened["warnings"][0]["message"])
        self.assertEqual(opened["coverage"][1]["duplicateOf"], "files.coverage[0]")

    def test_t14_coverage_aliases_count_once_but_independent_copies_count_separately(self):
        original = self.root / "Café.json"
        original.write_bytes((EXAMPLE / "coverage.json").read_bytes())
        digest = sha(original)
        (self.root / "hard.json").hardlink_to(original)
        (self.root / "link.json").symlink_to(original.name)
        for spelling in ("hard.json", "link.json", "CAFÉ.json", "Cafe\u0301.json", "copy.json"):
            with self.subTest(spelling=spelling):
                other = self.root / spelling
                if not other.exists():
                    other.write_bytes(original.read_bytes())
                shared = original.samefile(other)
                files = {"waveforms": [], "coverage": [original.name, spelling],
                         "coverage_sha256": [digest, digest]}
                path = self.put("aliases.json", result(files=files))
                read = os.read
                reads = []

                def count(fd, size):
                    data = read(fd, size)
                    if data and os.path.samestat(os.fstat(fd), original.stat()):
                        reads.append(len(data))
                    return data

                with patch("os.read", side_effect=count):
                    opened = self.ok("results.open", path=path, cwd=".")
                self.assertEqual(sum(reads), original.stat().st_size)
                self.assertEqual(opened["viewCounts"], {"coverage": 0, "bins": 4 if shared else 8,
                                                        "code": 13 if shared else 26, "instances": 1 if shared else 2})
                first, second = opened["coverage"]
                self.assertTrue(first["verified"])
                if shared:
                    self.assertEqual(second["state"], "unreadable")
                    self.assertEqual(second["duplicateOf"], "files.coverage[0]")
                    self.assertNotIn("binCounts", second)
                    self.assertNotIn("codeCounts", second)
                    self.assertEqual(opened["warnings"][0]["field"], "files.coverage[1]")
                    self.assertEqual(opened["warnings"][0]["duplicateOf"], second["duplicateOf"])
                else:
                    self.assertTrue(second["verified"])
                    self.assertEqual(opened["warnings"], [])
                    run = opened["runId"]
                    listed = self.ok("results.list", runId=run, view="instances")["items"]
                    self.assertEqual([i["file"] for i in listed], [original.name, spelling])
                    for item in listed:
                        filt = {"instance": item["instance"], "file": item["file"]}
                        page = self.ok("results.list", runId=run, view="code", filter=filt)
                        self.assertEqual((page["matched"], {i["file"] for i in page["items"]}), (13, {item["file"]}))

    def test_t14_second_name_cannot_override_a_coverage_hash_mismatch(self):
        first = self.root / "first.json"
        first.write_bytes((EXAMPLE / "coverage.json").read_bytes())
        (self.root / "second.json").hardlink_to(first)
        files = {"waveforms": [], "coverage": ["first.json", "second.json"],
                 "coverage_sha256": ["0" * 64, sha(first)]}
        opened = self.ok("results.open", path=self.put("changed.json", result(files=files)), cwd=".")
        self.assertEqual([f["state"] for f in opened["coverage"]], ["mismatch", "unreadable"])
        self.assertEqual(opened["total"], 0)
        self.assertEqual(opened["end"]["reason"], "finish")

    def test_coverage_link_retargeted_after_open(self):
        path = self.root / "docs/example/runs/example/idle.json"
        path.rename(path.with_name("copy.json"))
        path.symlink_to("copy.json")
        run = self.ok("results.open", path="docs/example/runs/example/idle-result.json")["runId"]
        path.unlink()
        path.symlink_to("drive.json")
        detail = self.ok("results.detail", runId=run, itemId="p1")
        self.assertEqual(detail["changed"]["path"], "docs/example/runs/example/idle.json")

    def test_broken_coverage_is_a_warning_of_the_run(self):
        (self.root / "docs/example/runs/example/idle.json").write_text("{", encoding="utf-8")
        opened = self.ok("results.open", path="docs/example/runs/example/idle-result.json")
        self.assertEqual(opened["coverage"][0]["state"], "unreadable")
        self.assertEqual(opened["warnings"][0]["code"], "COVERAGE_UNREADABLE")


if __name__ == "__main__":
    unittest.main()
