"""IO-06. What a regression records of an attempt beside its verdict: measurements, formal checks and its identity."""

import json
import unittest
from unittest.mock import patch

from support import ReaderCase, write_json

from kirimasim_reader import evidence

EXTRA = set(evidence.FIELDS) | {"waveforms", "issues"}


class EvidenceTests(ReaderCase):
    def setUp(self):
        super().setUp()
        self.path = "docs/example/regression-evidence"
        self.directory = self.root / self.path
        self.lines = self.directory / "results.jsonl"
        self.rows = [json.loads(line) for line in self.lines.read_bytes().splitlines()]

    def attempts(self, *rows, path=None):
        """Open the rows and return the run, the list rows and the details."""
        if rows:
            self.lines.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")
        run = self.ok("results.open", path=path or self.path)
        items = self.all_items(run["runId"], "regression")
        return run, items, [self.ok("results.detail", runId=run["runId"], itemId=item["itemId"]) for item in items]

    def test_measurements_keep_their_text_limits_and_recorded_status(self):
        run, items, (passed, failed, _) = self.attempts()
        self.assertFalse(run["partial"])
        self.assertEqual([item["status"] for item in items], ["pass", "fail", "fail"])
        self.assertEqual({row["name"]: row["status"] for row in passed["measurements"]["observations"]},
                         {"beats": "observed", "latency": "pass", "period": "pass", "stalls": "pass", "throughput": "pass"})
        found = {row["name"]: row for row in failed["measurements"]["observations"]}
        self.assertEqual(found["latency"], {"name": "latency", "unit": "cycles", "value": "131", "status": "fail",
                                            "detail": "latency: 131 cycles is outside its limits",
                                            "rule": {"unit": "cycles", "max": "100"}})
        self.assertEqual(found["period"]["rule"], {"unit": "ns", "target": "10", "tolerance": "0.05"})
        self.assertNotIn("rule", found["beats"])
        self.assertEqual(failed["measurements"]["manifest"], "measurements.json")
        self.assertNotIn("omitted", failed["measurements"])

    def test_formal_checks_keep_depth_rule_and_tools(self):
        _, items, (_, _, detail) = self.attempts()
        found = {row["name"]: row for row in detail["formal"]["observations"]}
        self.assertEqual((found["grant/onehot"]["status"], found["grant/onehot"]["depth"]), ("bounded", "24"))
        self.assertEqual(found["grant/onehot"]["rule"], {"expect": ["proven", "bounded"], "min_depth": "20"})
        self.assertEqual((found["grant/fair"]["verdict"], found["grant/fair"]["seconds"]), ("fail", "0.75"))
        self.assertEqual(found["idle/quiet"]["verdict"], "observed")
        self.assertEqual(detail["formal"]["tools"], [{"name": "sby", "version": "0.50"}, {"name": "z3", "version": "4.15.3"}])
        self.assertEqual(items[2]["waveforms"], 2)
        self.assertEqual([entry["check"] for entry in detail["waveforms"]], ["grant/both", "grant/fair"])
        self.assertNotIn("waveforms", items[0])

    def test_identity_settings_and_times_reach_the_details_alone(self):
        _, items, (detail, *_) = self.attempts()
        self.assertEqual((detail["simulator"], detail["simulator_version"]), ("kirimasim", "0.7.1"))
        self.assertEqual(detail["design_fingerprint"], self.rows[0]["design_fingerprint"])
        self.assertEqual(detail["params"], {"BEATS": "64", "burst": "incr", "strict": "true", "ratio": "0.5"})
        self.assertEqual(detail["inputs"]["limits"]["path"], "limits.txt")
        self.assertEqual((detail["start"], detail["end"]), (self.rows[0]["start"], self.rows[0]["end"]))
        self.assertTrue(EXTRA.isdisjoint(items[0]))
        row = self.rows[0] | {"experiment_error": "no file"}
        for key in ("design_fingerprint", "simulator", "simulator_version"):
            del row[key]
        self.assertEqual(self.attempts(row)[2][0]["experiment_error"], "no file")

    def test_an_older_regression_gives_the_same_details(self):
        run, items, details = self.attempts(path="docs/example/regression")
        self.assertEqual(run["total"], 5)
        for row in items + details:
            self.assertTrue(EXTRA.isdisjoint(row))

    def test_errors_of_a_manifest_or_a_missing_value_are_kept(self):
        rows = [json.loads(json.dumps(row)) for row in self.rows]
        rows[0]["measurements"] = {"manifest": "m.json", "observations": [], "error": "m.json: missing file"}
        rows[1]["measurements"]["observations"][3].update(unit=None, value=None, status="error", detail="no value")
        rows[2]["formal"]["observations"][0].update(kind=None, mode=None, status=None, depth=None, trace=None,
                                                    verdict="error", detail="the manifest has no such check")
        _, items, details = self.attempts(*rows)
        self.assertEqual(details[0]["measurements"], {"manifest": "m.json", "observations": [], "error": "m.json: missing file"})
        self.assertIsNone(details[1]["measurements"]["observations"][3]["value"])
        self.assertIsNone(details[2]["formal"]["observations"][0]["status"])
        self.assertEqual(items[2]["waveforms"], 1)

    def test_a_field_that_cannot_be_read_never_costs_the_verdict(self):
        number, checks = self.rows[0]["measurements"], self.rows[2]["formal"]
        long = {"name": "x" * (evidence.MAX_FIELD_BYTES + 1)}
        cases = [("start", 5), ("end", ""), ("simulator", []), ("simulator_version", {"a": 1}), ("design_fingerprint", "A" * 64),
                 ("experiment_error", False), ("waveform", 1), ("params", []), ("params", {"a": [1]}), ("params", long),
                 ("inputs", {"a": "b"}), ("inputs", {"a": {"path": "p", "sha256": "0"}}), ("inputs", {"a": {"path": "p"}}),
                 ("measurements", []), ("measurements", {}), ("measurements", number | {"error": None}),
                 ("measurements", number | {"observations": [{}]}), ("measurements", number | {"manifest": long["name"]}),
                 ("measurements", number | {"observations": [number["observations"][1] | {"value": 87}]}),
                 ("measurements", number | {"observations": [number["observations"][1] | {"rule": "max 100"}]}),
                 ("formal", checks | {"tools": [{"name": "sby"}]}), ("formal", checks | {"observations": {}}),
                 ("formal", checks | {"observations": [checks["observations"][0] | {"depth": -1}]}),
                 ("formal", checks | {"observations": [checks["observations"][0] | {"seconds": True}]}),
                 ("formal", checks | {"observations": [checks["observations"][0] | {"replay": "make"}]}),
                 ("formal", checks | {"observations": [checks["observations"][0] | {"rule": {"expect": "proven"}}]})]
        for field, value in cases:
            with self.subTest(field=field, value=str(value)[:60]):
                run, items, details = self.attempts(self.rows[2] | {field: value})
                self.assertEqual((run["total"], run["rejected"], run["partial"], run["warnings"]), (1, 0, False, []))
                self.assertEqual(items[0]["status"], "fail")
                self.assertNotIn(field, details[0])
                self.assertEqual([(note["code"], note["field"], note["line"]) for note in items[0]["issues"]],
                                 [("FIELD_OMITTED", field, 1)])
                self.assertEqual(details[0]["issues"], items[0]["issues"])

    def test_many_values_fit_one_answer_and_keep_those_that_failed(self):
        value = self.rows[1]["measurements"]["observations"][2]
        for count, text in ((evidence.MAX_ENTRIES + 7, ""), (400, "é" * 1000)):
            with self.subTest(count=count):
                values = [value | {"name": f"v{index}", "status": "fail" if index == count - 1 else "pass", "detail": text}
                          for index in range(count)]
                _, _, (detail,) = self.attempts(self.rows[1] | {"measurements": self.rows[1]["measurements"] | {"observations": values}})
                shown = detail["measurements"]["observations"]
                self.assertEqual(len(shown) + detail["measurements"]["omitted"], count)
                self.assertLessEqual(len(shown), evidence.MAX_ENTRIES)
                self.assertGreater(len(shown), 100)
                self.assertEqual([shown[0]["name"], shown[-1]["name"]], ["v0", f"v{count - 1}"])

    def test_waveforms_of_an_attempt_open_without_a_claim_about_their_contents(self):
        run, items, details = self.attempts()
        ask = {"runId": run["runId"], "itemId": items[2]["itemId"]}
        for entry in details[2]["waveforms"]:
            found = self.ok("results.waveform", **ask, path=entry["path"])
            self.assertEqual(found, {"path": f"{self.path}/{entry['path']}", "sha256": None})
            self.assertTrue((self.root / found["path"]).is_file())
        first = details[2]["waveforms"][0]["path"]
        for path in ("", first + "x", f"{self.path}/{first}", 0, None, True):
            self.fails("INVALID_INPUT", "results.waveform", **ask, path=path)
        self.fails("INVALID_INPUT", "results.waveform", **ask | {"itemId": items[0]["itemId"]}, path=first)
        self.fails("INVALID_INPUT", "results.waveform", **ask)
        self.lines.write_bytes(self.lines.read_bytes() + b"\n")
        self.fails("STALE_REFERENCE", "results.waveform", **ask, path=first)

    def test_only_recorded_names_inside_the_attempt_are_offered(self):
        own = self.rows[2]["directory"]
        names = {own + "/wave.vcd": True, own + "/wave.FST": True, own + "/wave.ghw": True, own + "/run.log": False,
                 "wave.vcd": False, own + "-2/wave.vcd": False, own + "/../wave.vcd": False, "/tmp/wave.vcd": False,
                 own + "//wave.vcd": False, own: False}
        for name, offered in names.items():
            with self.subTest(name=name):
                row = self.rows[0] | {"directory": own, "waveform": name}
                _, items, details = self.attempts(row)
                self.assertEqual(items[0].get("waveforms"), 1 if offered else None)
                self.assertEqual(details[0]["waveform"], name)
        checks = self.rows[2]["formal"]
        for trace in ("../../wave.vcd", "/wave.vcd", "log.txt", "a/./b.vcd"):
            with self.subTest(trace=trace):
                check = checks["observations"][0] | {"trace": trace}
                self.assertNotIn("waveforms", self.attempts(self.rows[2] | {"formal": checks | {"observations": [check]}})[1][0])

    def test_a_shared_attempt_directory_offers_no_waveform(self):
        _, items, _ = self.attempts(self.rows[2], self.rows[2] | {"seed": 9})
        for item in items:
            self.assertTrue(item["logUnavailable"])
            self.assertNotIn("waveforms", item)
        run, items, details = self.attempts(self.rows[2])
        with patch("kirimasim_reader.attempt_files.shared_directories", return_value={self.rows[2]["directory"]}):
            self.fails("REFUSED", "results.waveform", runId=run["runId"], itemId=items[0]["itemId"],
                       path=details[0]["waveforms"][0]["path"])

    def test_evidence_is_withheld_when_an_input_changes(self):
        run, items, _ = self.attempts()
        write_json(self.directory / "regression.json", json.loads((self.directory / "regression.json").read_bytes()) | {"jobs": 2})
        for item, field in zip(items, ("measurements", "measurements", "formal")):
            detail = self.ok("results.detail", runId=run["runId"], itemId=item["itemId"])
            self.assertIn("changed", detail)
            self.assertTrue({field, "waveforms"}.isdisjoint(detail))
            self.assertIn("reason", detail)


if __name__ == "__main__":
    unittest.main()
