"""UNR scan run directories (IO-04): T05, T06, T08 (in part), T29, T30."""

from __future__ import annotations

import json
import os
import unittest

from support import ReaderCase, rehash, scan_dir, write_json


class UnrTests(ReaderCase):
    def open_scan(self, rel: str) -> tuple[dict, list[dict]]:
        opened = self.ok("results.open", path=rel)
        return opened, self.all_items(opened["runId"], "unr")

    def test_t05_idle_and_drive(self):
        opened, items = self.open_scan("docs/example/scan")
        self.assertEqual((opened["kind"], opened["exitCode"], opened["candidates"]), ("unr", 0, 0))
        self.assertEqual([(i["id"], i["scan"], i["verdict"]) for i in items],
                         [("state_10", "MISS", "NOT_RUN"), ("state_11", "MISS", "NOT_RUN")])
        self.assertIn("SOURCE_CHANGE_NOT_DETECTABLE", [w["code"] for w in opened["warnings"]])
        opened, items = self.open_scan("docs/example/scan-drive")
        self.assertEqual([(i["id"], i["scan"], i["verdict"], i["counters"]["successes"]) for i in items],
                         [("state_10", "HIT", "NOT_RUN", "1"), ("state_11", "MISS", "NOT_RUN", "0")])
        self.assertEqual((opened["scanCounts"]["HIT"], opened["scanCounts"]["MISS"], opened["candidates"]), (1, 1, 0))

    def test_t05_scan_replaced_while_reading_the_report(self):
        scan = "docs/example/scan"
        for path, member in ((scan, "manifest.json"), (scan + "/manifest.json", "points.json")):
            with self.subTest(path=path):
                target = self.root / scan / member
                with self.replace_during_read(self.root / scan / "report.json", target, target.read_bytes()):
                    error = self.fails("STALE_REFERENCE", "results.open", path=path)
                self.assertEqual(error["path"], scan + "/" + member)
                self.assertEqual(self.ok("results.open", path=path)["kind"], "unr")

    def test_open_through_manifest_file(self):
        opened = self.ok("results.open", path="docs/example/scan/manifest.json")
        self.assertEqual(opened["kind"], "unr")
        # A selected backup must not silently open its sibling manifest instead.
        backup = self.put("docs/example/scan/backup.json", {"schema": "kirimasim-unr.manifest/1", "complete": False})
        self.fails("INVALID_INPUT", "results.open", path=backup)

    def test_t06_incomplete_and_inconsistent(self):
        scan = self.root / "docs/example/scan"
        manifest = json.loads((scan / "manifest.json").read_text(encoding="utf-8"))

        manifest_false = dict(manifest, complete=False)
        write_json(scan / "manifest.json", manifest_false)
        self.assertEqual(self.fails("INCOMPLETE", "results.open", path="docs/example/scan")["field"], "complete")

        os.remove(scan / "manifest.json")
        error = self.fails("INCOMPLETE", "results.open", path="docs/example/scan")
        self.assertIn("manifest.json", error["message"])
        self.assertTrue(error["retryable"])

        write_json(scan / "manifest.json", manifest)
        os.utime(scan / "manifest.json")
        # The bundled manifest is compact; rewriting changes nothing the reader checks.
        self.ok("results.open", path="docs/example/scan")

        points = json.loads((scan / "points.json").read_text(encoding="utf-8"))
        points["points"][0]["id"] = "state_99"
        write_json(scan / "points.json", points)
        error = self.fails("INTEGRITY_ERROR", "results.open", path="docs/example/scan")
        self.assertEqual((error["path"], error["field"]), ("docs/example/scan/points.json", "sha256"))

        rehash(scan)
        error = self.fails("INTEGRITY_ERROR", "results.open", path="docs/example/scan")
        self.assertIn("state_99", error["message"])

    def test_t08_report_alone_is_not_a_result(self):
        error = self.fails("INCOMPLETE", "results.open", path="docs/example/scan/report.json")
        self.assertIn("run directory", error["message"])

    def test_manifest_lists(self):
        scan = self.root / "docs/example/scan"
        manifest = json.loads((scan / "manifest.json").read_text(encoding="utf-8"))
        for name, outputs in (
            ("duplicate", manifest["outputs"] + [manifest["outputs"][0]]),
            ("missing", manifest["outputs"][:2]),
            ("nested", [dict(manifest["outputs"][0], path="sub/points.json")] + manifest["outputs"][1:]),
        ):
            with self.subTest(name):
                write_json(scan / "manifest.json", dict(manifest, outputs=outputs))
                self.assertEqual(self.fails("INTEGRITY_ERROR", "results.open", path="docs/example/scan")["path"],
                                 "docs/example/scan/manifest.json")
        for command, field in (("prove", "command"), ("analyze", "mode")):
            write_json(scan / "manifest.json", dict(manifest, command=command))
            self.assertEqual(self.fails("INTEGRITY_ERROR", "results.open", path="docs/example/scan")["field"], field)
        write_json(scan / "manifest.json", dict(manifest, schema="kirimasim-unr.manifest/2"))
        self.fails("UNSUPPORTED_SCHEMA", "results.open", path="docs/example/scan")

    def test_output_replaced_by_a_link(self):
        scan = self.root / "docs/example/scan"
        outside = self.root.parent / "report.json"
        outside.write_bytes((scan / "report.json").read_bytes())
        (scan / "report.json").unlink()
        (scan / "report.json").symlink_to(outside)
        self.assertEqual(self.fails("REFUSED", "results.open", path="docs/example/scan")["code"], "REFUSED")

    def test_t29_exit_codes(self):
        cases = [
            ("no-attempt", [{"id": "a", "scan": "MISS"},
                            {"id": "b", "scan": "NO_ATTEMPT", "counters": {"attempts": 0, "successes": 0, "vacuous": 0}}], 4),
            ("unsupported", [{"id": "a", "scan": "UNSUPPORTED", "kind": "cover-sequence", "counters": None}], 4),
            ("mapping", [{"id": "a", "scan": "MAPPING_ERROR", "counters": None}], 2),
            ("mixed", [{"id": "a", "scan": "UNSUPPORTED", "counters": None},
                       {"id": "b", "scan": "MAPPING_ERROR", "reason": "SOURCE_MISMATCH", "counters": None}], 2),
        ]
        for name, points, code in cases:
            with self.subTest(name):
                scan_dir(self.root / "t29" / name, points)
                opened, items = self.open_scan(f"t29/{name}")
                self.assertEqual(opened["exitCode"], code)
                self.assertEqual(len(items), len(points), "every row is shown even with exit code 2 or 4")
                for item in items:
                    if item["scan"] in ("UNSUPPORTED", "MAPPING_ERROR"):
                        self.assertIsNone(item["counters"], "missing counters stay unknown")
        # Bad input left no complete output: only the diagnostics remain.
        (self.root / "t29/bad").mkdir()
        (self.root / "t29/bad/stderr.log").write_text("plan.json: bad input\n")
        self.fails("INCOMPLETE", "results.open", path="t29/bad")

    def test_t29_sequence_keeps_matches_and_source_warning(self):
        scan = scan_dir(self.root / "sequence", [
            {"id": "seq", "kind": "cover-sequence", "scan": "UNSUPPORTED",
             "counters": {"attempts": 4, "matches": 2**64 - 1}},
        ])
        points = json.loads((scan / "points.json").read_text())
        row = points["points"][0]
        row["source"]["coverage"][0] = 1
        row["warnings"] = [{"code": "SOURCE_FILE_NUMBER_CHANGED", "plan": 0, "coverage": 1}]
        write_json(scan / "points.json", points)
        report = json.loads((scan / "report.json").read_text())
        report["results"][0]["warnings"] = ["SOURCE_FILE_NUMBER_CHANGED"]
        write_json(scan / "report.json", report)
        rehash(scan)
        opened, (item,) = self.open_scan("sequence")
        self.assertEqual((opened["exitCode"], item["scan"]), (4, "UNSUPPORTED"))
        self.assertEqual(item["counters"], {"attempts": "4", "matches": "18446744073709551615"})
        self.assertEqual(item["source"]["coverage"], [1, 12, 3])
        self.assertEqual([w["code"] for w in item["issues"]], ["SOURCE_FILE_NUMBER_CHANGED"])
        row["counters"]["attempts"] = 0
        write_json(scan / "points.json", points)
        rehash(scan)
        self.fails("INTEGRITY_ERROR", "results.open", path="sequence")

    def test_code_points_have_a_count_and_a_place(self):
        def scan(name: str, points: list[dict]) -> str:
            directory = scan_dir(self.root / name, points)
            doc = json.loads((directory / "points.json").read_text())
            for row in doc["points"]:
                if row["kind"] in ("line", "branch", "toggle", "expression"):
                    row.update(name="tb.dut", label=None, ordinal=1, arm="rise@0" if row["kind"] == "toggle" else "",
                               source_name="rtl/dut.sv")
            write_json(directory / "points.json", doc)
            rehash(directory)
            return name

        opened, items = self.open_scan(scan("code", [
            {"id": "hit", "kind": "toggle", "scan": "HIT", "counters": {"count": 2**64 - 1}},
            {"id": "miss", "kind": "line", "scan": "MISS", "counters": {"count": 0}},
            {"id": "cover", "scan": "MISS"},
            {"id": "unmeasured", "kind": "line", "scan": "UNSUPPORTED", "reason": "UNMEASURED", "counters": None},
            {"id": "unknown", "kind": "expression", "scan": "MAPPING_ERROR", "counters": None}]))
        self.assertEqual((opened["exitCode"], opened["total"]), (2, 5))
        self.assertEqual([i["counters"] for i in items], [
            {"count": "18446744073709551615"}, {"count": "0"}, {"attempts": "4", "successes": "0", "vacuous": "0"}, None, None])
        self.assertEqual((items[0]["ordinal"], items[0]["arm"], items[0]["sourceFile"]), ("1", "rise@0", "rtl/dut.sv"))
        self.assertEqual((items[2]["label"], "ordinal" in items[2], "instance" in items[2]), ("cover", False, False))
        for name, point, code in (
            ("zero-hit", {"kind": "line", "scan": "HIT", "counters": {"count": 0}}, "INTEGRITY_ERROR"),
            ("counted-miss", {"kind": "branch", "scan": "MISS", "counters": {"count": 3}}, "INTEGRITY_ERROR"),
            ("uncounted-miss", {"kind": "line", "scan": "MISS", "counters": None}, "INTEGRITY_ERROR"),
            ("no-attempt", {"kind": "line", "scan": "NO_ATTEMPT", "counters": {"count": 0}}, "INTEGRITY_ERROR"),
            ("counted-unmeasured", {"kind": "line", "scan": "UNSUPPORTED", "counters": {"count": 0}}, "INTEGRITY_ERROR"),
            ("attempts", {"kind": "line", "scan": "MISS"}, "INVALID_INPUT"),
            ("negative", {"kind": "line", "scan": "HIT", "counters": {"count": -1}}, "INVALID_INPUT"),
            ("count-of-a-cover", {"scan": "MISS", "counters": {"count": 0}}, "INVALID_INPUT"),
        ):
            with self.subTest(name):
                self.fails(code, "results.open", path=scan(name, [{"id": "p", **point}]))
        # A cover property keeps its label. Only a code point may do without one.
        directory = self.root / scan("no-label", [{"id": "p", "scan": "MISS"}])
        for change in ({"label": None}, {"kind": "line", "counters": {"count": 0}, "label": None}):
            doc = json.loads((directory / "points.json").read_text())
            doc["points"][0].update(change)
            write_json(directory / "points.json", doc)
            rehash(directory)
            self.fails("INVALID_INPUT", "results.open", path="no-label")

    def test_t30_counts(self):
        scan_dir(self.root / "t30/vacuous", [{"id": "a", "scan": "MISS", "counters": {"attempts": 4, "successes": 0, "vacuous": 4}}])
        _, (item,) = self.open_scan("t30/vacuous")
        self.assertEqual((item["scan"], item["issues"][0]["code"]), ("MISS", "VACUOUS_SUCCESSES_ONLY"))

        swapped = scan_dir(self.root / "t30/swapped", [{"id": "a", "scan": "MISS"}, {"id": "b", "scan": "MISS"}])
        report = json.loads((swapped / "report.json").read_text())
        report["scan_counts"].update(HIT=2, MISS=0)
        write_json(swapped / "report.json", report)
        rehash(swapped)
        self.assertEqual(self.fails("INTEGRITY_ERROR", "results.open", path="t30/swapped")["field"], "scan_counts.HIT")

        codes = scan_dir(self.root / "t30/codes", [{"id": "a", "scan": "MISS"}])
        manifest = json.loads((codes / "manifest.json").read_text())
        manifest["exit_code"] = 4
        write_json(codes / "manifest.json", manifest)
        self.assertEqual(self.fails("INTEGRITY_ERROR", "results.open", path="t30/codes")["field"], "exit_code")

    def _edited_scan(self, name, points, change, *, file="report.json"):
        scan = scan_dir(self.root / name, points)
        doc = json.loads((scan / file).read_text())
        change(doc)
        write_json(scan / file, doc)
        rehash(scan)
        return name

    def test_io01_counts_are_integers_of_known_classes(self):
        hit = [{"id": "a", "scan": "HIT", "counters": {"attempts": 3, "successes": 1, "vacuous": 0}}]
        booleans = self._edited_scan("io01/booleans", hit, lambda r: r["scan_counts"].update(
            {k: (True if k == "HIT" else False) for k in r["scan_counts"]}))
        self.assertEqual(self.fails("INTEGRITY_ERROR", "results.open", path=booleans)["field"], "scan_counts.HIT")
        fractions = self._edited_scan("io01/fractions", hit, lambda r: r["verdict_counts"].update(
            {k: (1.0 if k == "NOT_RUN" else 0) for k in r["verdict_counts"]}))
        self.assertEqual(self.fails("INTEGRITY_ERROR", "results.open", path=fractions)["field"], "verdict_counts.NOT_RUN")
        extra = self._edited_scan("io01/extra", hit, lambda r: r["scan_counts"].update(BOGUS=0))
        self.assertEqual(self.fails("INTEGRITY_ERROR", "results.open", path=extra)["field"], "scan_counts.BOGUS")
        wrong = self._edited_scan("io01/simulation", hit, lambda r: r.update(simulation="x"))
        self.assertEqual(self.fails("INVALID_INPUT", "results.open", path=wrong)["field"], "simulation")

    def test_ui09_an_input_role_given_twice_confirms_nothing(self):
        scan = scan_dir(self.root / "roles", [{"id": "a", "scan": "MISS"}])
        manifest = json.loads((scan / "manifest.json").read_text())
        manifest["inputs"].append({"role": "coverage", "path": "c2.json", "sha256": "c" * 64})
        write_json(scan / "manifest.json", manifest)
        opened, (item,) = self.open_scan("roles")
        self.assertIn("AMBIGUOUS_INPUT", [w["code"] for w in opened["warnings"]])
        inputs = self.ok("results.detail", runId=opened["runId"], itemId=item["itemId"])["provenance"]["inputs"]
        self.assertEqual(sorted(inputs), ["result"])

    def test_review_candidates_must_be_empty_in_u0(self):
        scan = scan_dir(self.root / "u0", [{"id": "a", "scan": "MISS"}])
        write_json(scan / "review-candidates.json", {"schema": "kirimasim-unr.review/1", "candidates": [{"id": "a"}]})
        rehash(scan)
        self.assertEqual(self.fails("INTEGRITY_ERROR", "results.open", path="u0")["field"], "candidates")

    def test_detail_has_provenance(self):
        opened, items = self.open_scan("docs/example/scan")
        detail = self.ok("results.detail", runId=opened["runId"], itemId=items[0]["itemId"])
        self.assertEqual(detail["provenance"]["inputs"]["result"],
                         "c76a3efcc1f8e34c396ffef083411766051b33955cbe0589018d051bba011bbf")
        self.assertEqual(detail["source"]["coverage"], [0, 12, 3])
        self.assertEqual(detail["origin"], "docs/example/scan/points.json#points[0]")


if __name__ == "__main__":
    unittest.main()
