"""UNR analyze run directories and the time of a formal sample (IO-04, MAP-03): T16."""

from __future__ import annotations

import json
import unittest
from pathlib import Path

from support import ReaderCase, rehash, sha, write_json

from kirimasim_reader.errors import ReaderError
from kirimasim_reader.replay import rising_edges, time_text, vcd_header
from kirimasim_reader.unr import analyze_exits

RUN = "docs/example/analyze"


class AnalyzeTests(ReaderCase):
    def setUp(self) -> None:
        super().setUp()
        self.run_dir = self.root / RUN
        self.native = self.one("evidence/*/native/check.json")
        self.informal = self.one("evidence/*/informal/check.json")
        self.wave = self.native.parent / "replay/replay-3/wave.vcd"

    def one(self, pattern: str) -> Path:
        found = list(self.run_dir.glob(pattern))
        self.assertEqual(len(found), 1, pattern)
        return found[0]

    def rel(self, path: Path) -> str:
        return path.relative_to(self.root).as_posix()

    def edit(self, path: Path, change) -> None:
        doc = json.loads(path.read_text(encoding="utf-8"))
        change(doc)
        write_json(path, doc)

    def points(self) -> tuple[dict, dict[str, dict]]:
        opened = self.ok("results.open", path=RUN)
        return opened, {i["id"]: i for i in self.all_items(opened["runId"], "unr")}

    def unconfirmed(self, reason: str) -> dict:
        """The native replay gives no time. The verdict and the other checker's replay stay."""
        opened, points = self.points()
        point = points["state_10"]
        self.assertEqual((point["verdict"], [r["backend"] for r in point["replays"]]), ("REACHABLE", ["informal"]))
        self.assertEqual([i["code"] for i in point["issues"]], ["REPLAY_UNVERIFIED"])
        self.assertRegex(point["issues"][0]["message"], "^native: .*" + reason)
        detail = self.ok("results.detail", runId=opened["runId"], itemId=point["itemId"])
        self.assertEqual(detail["backends"]["native"]["sample"], 2, "the sample number alone remains")
        self.assertEqual([r["backend"] for r in detail["replays"]], ["informal"])
        return point

    def test_t16_only_a_confirmed_replay_gives_a_sample_a_time(self):
        report = self.ok("results.open", path="docs/example/report.json")
        cover = self.all_items(report["runId"], "formal")[0]
        detail = self.ok("results.detail", runId=report["runId"], itemId=cover["itemId"])
        self.assertEqual((cover["id"], cover["sample"]), ("cp_10", 2))
        self.assertNotIn("ns", json.dumps([cover, detail]), "a formal report has no time")

        opened, points = self.points()
        self.assertEqual((opened["mode"], opened["exitCode"], opened["candidates"]), ("analyze", 4, 0))
        self.assertEqual({k: v for k, v in opened["verdictCounts"].items() if v}, {"REACHABLE": 1, "INCONCLUSIVE": 1})
        reached, missed = points["state_10"], points["state_11"]
        self.assertEqual(reached["replays"], [{"backend": b, "sample": 2, "time": "25 ns"} for b in ("informal", "native")])
        self.assertEqual((missed["verdict"], missed["reason"]), ("INCONCLUSIVE", "NOT_REACHED_WITHIN_DEPTH"))
        self.assertNotIn("replays", missed)

        detail = self.ok("results.detail", runId=opened["runId"], itemId=reached["itemId"])
        native = detail["replays"][1]
        self.assertEqual([(s["sample"], s["tick"], s["time"]) for s in native["samples"]],
                         [(0, "5", "5 ns"), (1, "15", "15 ns"), (2, "25", "25 ns")])
        # The same rows as the trace in the formal report: the observation points correspond.
        trace = [{k: str(v) for k, v in row.items()} for row in self.report()["properties"][0]["trace"]]
        self.assertEqual([s["values"] for s in native["samples"]], trace)
        self.assertEqual(native["waveform"], self.rel(self.wave))

    def test_t16_waveform_of_the_replay(self):
        opened, points = self.points()
        ref = {"runId": opened["runId"], "itemId": points["state_10"]["itemId"]}
        wave = self.ok("results.waveform", **ref, index=1)
        self.assertEqual((wave["path"], wave["sha256"]), (self.rel(self.wave), sha(self.wave)))
        self.assertEqual(wave["focus"], {"sample": 2, "tick": "25", "time": "25 ns", "before": "24", "signals": [
            "kirimasim_unr_replay." + name for name in ("clk", "dut.en", "dut.hi", "dut.lo")]})
        self.fails("REFUSED", "results.waveform", **ref, index=2)
        self.fails("INVALID_INPUT", "results.waveform", **ref)
        self.fails("REFUSED", "results.waveform", runId=opened["runId"], itemId=points["state_11"]["itemId"], index=0)
        scan = self.ok("results.open", path="docs/example/scan")["runId"]
        self.fails("REFUSED", "results.waveform", runId=scan, itemId="p1", index=0)
        self.wave.write_bytes(self.wave.read_bytes() + b"\n")
        self.fails("STALE_REFERENCE", "results.waveform", **ref, index=1)

    def test_t16_changed_evidence_is_withheld(self):
        opened, points = self.points()
        self.assertIn(self.rel(self.wave), opened["files"], "the editor watches the evidence")
        self.wave.write_bytes(self.wave.read_bytes().replace(b"#25", b"#26"))
        detail = self.ok("results.detail", runId=opened["runId"], itemId=points["state_10"]["itemId"])
        self.assertEqual(detail["changed"]["path"], self.rel(self.wave))
        self.assertNotIn("replays", detail)
        # Reopened: the manifest still lists the digest of the original waveform.
        self.unconfirmed("wave.vcd does not match the SHA-256")

    def test_t16_records_that_do_not_confirm_the_observation_points(self):
        original = self.native.read_bytes()

        def both(doc):
            for row in (doc["witness"]["samples"][1], doc["states"][1]["values"]):
                row["hi"] = "1"

        def unknown(doc):
            doc["states"][0]["values"]["hi"] = "x"

        def late(doc):
            doc["states"][1]["values"]["hi"] = "x"
            doc["initial_unknown"] = ["hi"]

        cases = {
            "sample read as a time": (lambda d: d["states"][2].update(time=2), "states.2. is out of order"),
            "another edge": (lambda d: d["states"][2].update(time=30), "clock of the waveform does not rise"),
            "another sample": (lambda d: d["states"][2].update(sample=3), "states.2. is out of order"),
            "a missing state": (lambda d: d["states"].pop(), "needs 3 observation points"),
            "a value after the edge": (lambda d: d["states"][1]["values"].update(hi="1"), "hi is 1 at sample 1"),
            "a missing signal": (lambda d: d["states"][1]["values"].pop("hi"), "other signals"),
            "a wider value": (lambda d: d["states"][1]["values"].update(hi="00"), "hi is 00 at sample 1"),
            "another witness": (both, "trace of the report differs"),
            "an unlisted unknown": (unknown, "initial_unknown"),
            "an unknown after sample 0": (late, "hi is x at sample 1"),
            "another cover": (lambda d: d.update(label="cp_11"), "not the replay of cp_10"),
            "a rejected replay": (lambda d: d["verdict"].update(reason="REPLAY_MISMATCH"), "does not accept"),
            "an earlier success": (lambda d: d["reach_time"]["counts"][0].update(successes=1), "first holds"),
            "a failed run": (lambda d: d["replays"][1]["execution"].update(exit_code=1), "no clean replay"),
            "a failed assertion": (lambda d: d["replays"][1].update(assert_failures=["ap"]), "no clean replay"),
            "a short run": (lambda d: d["replays"].pop(), "no clean replay"),
            "another instance": (lambda d: d.update(instance="tb.dut"), "not an instance"),
        }
        for name, (change, reason) in cases.items():
            with self.subTest(name):
                self.native.write_bytes(original)
                self.edit(self.native, change)
                rehash(self.run_dir)
                self.unconfirmed(reason)
        # An unknown initial value is kept as X when the record names it.
        self.native.write_bytes(original)
        self.edit(self.native, lambda d: (unknown(d), d.update(initial_unknown=["hi"])))
        rehash(self.run_dir)
        opened, points = self.points()
        detail = self.ok("results.detail", runId=opened["runId"], itemId=points["state_10"]["itemId"])
        self.assertEqual(detail["replays"][1]["samples"][0]["values"]["hi"], "x")

    def test_t16_files_that_do_not_belong_to_the_replay(self):
        wave = self.wave.read_bytes()
        dut = self.wave.with_name("dut.sv")
        report = self.one("evidence/*/native/report.json")
        for name, path, old, new, reason in (
            ("no timescale", self.wave, b"\t1 ns\n", b"\n", "timescale '' is not known"),
            ("no header", self.wave, b"$enddefinitions", b"$comment", "no complete header"),
            ("a missing edge", self.wave, b"#15\n1!\n", b"#15\n", "clock of the waveform does not rise"),
            ("another DUT", dut, b"module fsm", b"module  fsm", "not the formal source"),
            ("another answer", report, b'"sample":2', b'"sample":1', "does not reach cp_10 at sample 2"),
        ):
            with self.subTest(name):
                before = path.read_bytes()
                self.assertEqual(before.count(old), 1)
                path.write_bytes(before.replace(old, new))
                rehash(self.run_dir)
                self.unconfirmed(reason)
                path.write_bytes(before)
        self.assertEqual(self.wave.read_bytes(), wave)
        # A trace in a form that no checker writes confirms nothing, and it does not stop the other points.
        before = report.read_bytes()
        for trace in (None, 7, {"state": 0}, [], [0, 1, 1], [{"state": 0}, "x", None]):
            with self.subTest(trace=trace):
                self.edit(report, lambda d, value=trace: [p.update(trace=value) for p in d["properties"] if "trace" in p])
                rehash(self.run_dir)
                self.unconfirmed("the trace of the report differs")
                report.write_bytes(before)
        rehash(self.run_dir)
        # A finer unit changes the ticks, not the time.
        self.wave.write_bytes(wave.replace(b"\t1 ns\n", b"\t1 ps\n").replace(b"5\n", b"5000\n"))
        self.edit(self.native, lambda d: [s.update(time=s["time"] * 1000) for s in d["states"]])
        rehash(self.run_dir)
        _, points = self.points()
        self.assertEqual(points["state_10"]["replays"][1]["time"], "25 ns")

        self.wave.unlink()
        self.wave.symlink_to(self.informal.parent / "replay/replay-3/wave.vcd")
        rehash(self.run_dir)
        self.unconfirmed("reached through a link")
        self.edit(self.run_dir / "manifest.json", lambda m: m.update(
            outputs=[o for o in m["outputs"] if not o["path"].endswith("native/check.json")]))
        self.unconfirmed("does not list")

    def test_t16_fork_witness_is_bound_to_its_vcd(self):
        vcd = self.one("evidence/*/informal/work/fsm.cp_10.vcd")
        vcd.write_bytes(vcd.read_bytes() + b"\n")
        _, points = self.points()
        self.assertEqual([r["backend"] for r in points["state_10"]["replays"]], ["native"])
        self.assertIn("work/fsm.cp_10.vcd does not match", points["state_10"]["issues"][0]["message"])

    def test_analyze_verdicts_and_exit_codes(self):
        report = self.run_dir / "report.json"
        manifest = self.run_dir / "manifest.json"
        original = report.read_bytes(), manifest.read_bytes()

        def verdict(value):
            def change(doc):
                doc["results"][1]["verdict"] = value
                doc["verdict_counts"].update({"INCONCLUSIVE": 0, value: doc["verdict_counts"][value] + 1})
            return change

        cases = [
            ("a miss left alone", verdict("NOT_RUN"), 4, "INTEGRITY_ERROR", "NOT_RUN"),
            ("a proof", verdict("UNREACHABLE"), 0, "UNSUPPORTED_SCHEMA", "proofs"),
            ("no replay", lambda d: d["results"][0].update(backends={}), 4, "INTEGRITY_ERROR", "replayed witness"),
            ("undecided", lambda d: None, 0, "INTEGRITY_ERROR", "exit_code is 0; the points give 4"),
            ("worse without a notice", lambda d: None, 3, "INTEGRITY_ERROR", "exit_code is 3; the points give 4"),
            ("worse with a notice", lambda d: d["results"][0].update(
                notices=[{"backend": "native", "verdict": "ERROR", "reason": "BACKEND_FAILED"}]), 3, None, None),
        ]
        for name, change, code, error, message in cases:
            with self.subTest(name):
                report.write_bytes(original[0])
                manifest.write_bytes(original[1])
                self.edit(report, lambda d: (change(d), d.update(exit_code=code)))
                self.edit(manifest, lambda m: m.update(exit_code=code))
                rehash(self.run_dir)
                if error is None:
                    self.assertEqual(self.points()[0]["exitCode"], code)
                else:
                    self.assertIn(message, self.fails(error, "results.open", path=RUN)["message"])
        report.write_bytes(original[0])
        manifest.write_bytes(original[1])
        self.edit(self.run_dir / "review-candidates.json", lambda d: d.update(candidates=[{"id": "state_11"}]))
        rehash(self.run_dir)
        self.fails("UNSUPPORTED_SCHEMA", "results.open", path=RUN)
        self.edit(manifest, lambda m: m["outputs"].append({"path": "../outside.json", "sha256": "0" * 64}))
        self.assertIn("not a path inside", self.fails("INTEGRITY_ERROR", "results.open", path=RUN)["message"])

    def test_lines_and_branches_of_a_plan(self):
        run = self.root / "docs/example/analyze-code"
        rel = "docs/example/analyze-code"
        opened = self.ok("results.open", path=rel)
        self.assertEqual((opened["exitCode"], opened["scanCounts"]["HIT"], opened["scanCounts"]["MISS"]), (4, 1, 3))
        rows = self.all_items(opened["runId"], "unr")
        self.assertEqual([(i["id"], i["kind"], i["instance"], i["source"]["coverage"], i["ordinal"], i["arm"],
                           i["counters"], i["scan"], i["verdict"]) for i in rows], [
            ("seen10_branch", "branch", "tb.dut", [0, 12, 5], "0", "true", {"count": "0"}, "MISS", "REACHABLE"),
            ("seen10_line", "line", "tb.dut", [0, 12, 20], "0", "", {"count": "0"}, "MISS", "REACHABLE"),
            ("seen11_branch", "branch", "tb.dut", [0, 13, 5], "0", "true", {"count": "0"}, "MISS", "INCONCLUSIVE"),
            ("idle_branch", "branch", "tb.dut", [0, 8, 5], "1", "false", {"count": "4"}, "HIT", "NOT_RUN")])
        self.assertEqual({i["label"] for i in rows}, {None})
        self.assertEqual({i["sourceFile"] for i in rows}, {"docs/example/fsm_seen.sv"})
        self.assertEqual([i.get("replays") for i in rows],
                         [[{"backend": "native", "sample": 2, "time": "25 ns"}]] * 2 + [None] * 2)
        detail = self.ok("results.detail", runId=opened["runId"], itemId=rows[0]["itemId"])
        self.assertEqual(detail["target"], {"label": "unr_t_if_10_true", "condition": "hi && !lo"})
        self.assertEqual(detail["replays"][0]["samples"][2]["values"],
                         {"en": "0", "hi": "1", "lo": "0", "seen10": "0", "seen11": "0"})
        listed = self.ok("results.list", runId=opened["runId"], view="unr", limit=10,
                         filter={"kind": "branch", "instance": "tb.dut"})
        self.assertEqual((listed["matched"], listed["total"]), (3, 4))

        # The replay must count the point itself for the first time at the sample of the witness.
        record = next(p for p in run.glob("evidence/*/native/check.json") if "unr_t_if_10_true" in p.read_text())
        original = record.read_bytes()
        for name, change, reason in (
            ("an earlier count", lambda d: d["reach_time"]["code_counts"][0].update(count=1), "first holds"),
            ("no later count", lambda d: d["reach_time"]["code_counts"][1].update(count=0), "first holds"),
            ("only the added cover", lambda d: d["reach_time"].update(
                counts=[{"edges": n, "attempts": n, "successes": n - 2} for n in (2, 3)], code_counts=None), "first holds"),
            ("another cover", lambda d: d.update(label="unr_t_if_11_true"), "not the replay of unr_t_if_10_true"),
        ):
            with self.subTest(name):
                self.edit(record, change)
                rehash(run)
                items = self.all_items(self.ok("results.open", path=rel)["runId"], "unr")
                self.assertEqual((items[0]["verdict"], items[0].get("replays")), ("REACHABLE", None))
                self.assertRegex(items[0]["issues"][0]["message"], "^native: .*" + reason)
                self.assertEqual(items[1]["replays"][0]["time"], "25 ns")
                record.write_bytes(original)
        rehash(run)
        self.edit(run / "report.json", lambda d: d["results"][0]["generated_target"].pop("label"))
        rehash(run)
        self.assertIn("generated_target.label", self.fails("INVALID_INPUT", "results.open", path=rel)["message"])

    def test_exit_code_priority(self):
        self.assertEqual(analyze_exits([]), (0,))
        self.assertEqual(analyze_exits([("HIT", "NOT_RUN", False), ("MISS", "REACHABLE", False)]), (0,))
        self.assertEqual(analyze_exits([("NO_ATTEMPT", "NOT_RUN", False), ("MISS", "REACHABLE", False)]), (4,))
        self.assertEqual(analyze_exits([("MISS", "MAPPING_ERROR", False), ("MISS", "INCONCLUSIVE", False)]), (2,))
        self.assertEqual(analyze_exits([("MISS", "DISAGREEMENT", True), ("MISS", "INCONSISTENT", False)]), (3,))
        self.assertEqual(analyze_exits([("MISS", "REACHABLE", True)]), (0, 4, 2, 3))

    def test_time_text_and_vcd(self):
        for tick, scale, text in ((25, "1ns", "25 ns"), (25000, "1ps", "25 ns"), (25, "100ps", "2500 ps"),
                                  (0, "1fs", "0 fs"), (5, "10us", "50 us"), (2000, "1s", "2000 s")):
            self.assertEqual(time_text(tick, scale), text)
        for scale in ("", "1", "2ns", "1 ns", "1ks"):
            with self.assertRaises(ReaderError):
                time_text(1, scale)
        header = (b"$comment $var wire 1 ? no $end\n$timescale 10 ps $end\n$scope module tb $end\n"
                  b"$var reg 1 # clk $end\n$scope module dut $end\n$var reg 4 #1 q [3:0] $end\n$upscope $end\n"
                  b"$upscope $end\n$enddefinitions $end\n")
        body = b"#0\n0#\nb0 #1\n#5\n1#\n#6\n1#\n#10\n0#\n#15\n1#\nb1 #1\n#20\nx#\n#25\n1#\n"
        scale, variables, rest = vcd_header(header + body)
        self.assertEqual(scale, "10ps")
        self.assertEqual(variables, {(("tb",), "clk"): ("1", b"#"), (("tb", "dut"), "q"): ("4", b"#1")})
        # A repeated 1 and a change from X are not rising edges.
        self.assertEqual(rising_edges(rest, {b"#"}), {b"#": [5, 15]})
        self.assertEqual(rising_edges(rest, set()), {})


if __name__ == "__main__":
    unittest.main()
