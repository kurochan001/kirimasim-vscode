"""Simulation results and coverage (IO-02, IO-05 for V0): T07, T26, T14 in part, base recovery."""

from __future__ import annotations

import json
import unittest

from support import EXAMPLE, ReaderCase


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
        self.assertIn("+idle", opened["args"])
        items = self.all_items(opened["runId"], "coverage")
        self.assertEqual([(i["name"], i["attempts"], i["successes"], i["vacuous"]) for i in items],
                         [("tb.dut.cp_10", "4", "0", "0"), ("tb.dut.cp_11", "4", "0", "0")])
        detail = self.ok("results.detail", runId=opened["runId"], itemId=items[0]["itemId"])
        self.assertEqual(detail["provenance"]["result"]["sha256"],
                         "c76a3efcc1f8e34c396ffef083411766051b33955cbe0589018d051bba011bbf")
        self.assertEqual(detail["provenance"]["coverage"]["sha256"],
                         "e36adc2b818455ddc4150051e5baa52470e5f6640a836ed6ac932b033ae79b55")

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
