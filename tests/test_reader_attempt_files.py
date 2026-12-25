"""IO-06. The logs, results, waveforms and the source of the first error of one attempt."""

import base64
import hashlib
import json
import os
import shutil
import unittest

from support import ReaderCase

from kirimasim_reader import attempt_files, evidence

PROJECT = "docs/example/attempt"
OUT = "runs/t_fifo/2/attempt-1"
RERUN = "runs/t_fifo/2/attempt-2"
TICK = {"time": "405 ns", "by": "uvm", "tick": "405000"}


class AttemptFileTests(ReaderCase):
    def setUp(self):
        super().setUp()
        self.path = PROJECT + "/nightly"
        self.directory = self.root / self.path
        self.lines = self.directory / "results.jsonl"
        self.rows = [json.loads(line) for line in self.lines.read_bytes().splitlines()]

    def open(self, change=None, **fields):
        """The failed attempt of the example, with other fields in its row."""
        rows = [row | fields if row["directory"] == OUT else row for row in self.rows]
        self.lines.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")
        run = self.ok("results.open", path=self.path)
        self.assertEqual(run["warnings"], [])
        items = {item["attempt"]: item for item in self.all_items(run["runId"], "regression") if item["seed"] == "2"}
        self.items = items
        return {"runId": run["runId"], "itemId": items["1"]["itemId"]}

    def ask(self, attempt, **params):
        return self.ok("results.detail", **attempt, **params)

    def sources(self, message, **fields):
        return [entry["path"] for entry in self.ask(self.open(first_error=message, **fields), sources=True)["sources"]]

    def test_the_files_of_an_attempt_are_listed_with_the_waveform_of_its_rerun(self):
        files = self.ask(self.open(), files=True)["files"]
        self.assertEqual(files, {"logs": ["output.log", "out/run.log"], "results": ["out/result.json"],
                                 "waveforms": [{"path": RERUN + "/out/waves.vcd", "attempt": "2"}]})
        rerun = self.ask({"runId": "r1", "itemId": self.items["2"]["itemId"]}, files=True)["files"]
        self.assertEqual(rerun["waveforms"], [{"path": RERUN + "/out/waves.vcd"}])

    def test_rows_say_what_can_be_asked_for(self):
        self.open()
        for item in self.items.values():
            self.assertEqual((item.get("position"), item.get("rerun")), (True, True))
        [passed] = [item for item in self.all_items("r1", "regression") if item["seed"] == "1"]
        self.assertTrue({"position", "rerun"}.isdisjoint(passed))

    def test_the_log_of_the_simulation_opens_by_its_listed_name(self):
        attempt = self.open()
        log = self.ask(attempt, log=True, name="out/run.log")["log"]
        self.assertEqual(log["path"], f"{self.path}/{OUT}/out/run.log")
        self.assertIn("UVM_ERROR tb/fifo_tb.sv(19) @ 405000", log["text"])
        self.assertIn("1 UVM_ERROR message(s)", self.ask(attempt, log=True)["log"]["text"])
        for name in ("out/result.json", "out/missing.log", "../attempt-2/output.log", "/etc/hosts.log", "out/../output.log", 1, None):
            self.fails("INVALID_INPUT", "results.detail", **attempt, log=True, name=name)

    def test_no_link_and_no_shared_file_is_followed(self):
        attempt = self.open()
        out = self.directory / OUT / "out"
        os.symlink(self.directory / RERUN / "output.log", out / "linked.log")
        os.symlink(self.directory / RERUN, out / "other")
        self.assertEqual(self.ask(attempt, files=True)["files"]["logs"], ["output.log", "out/run.log"])
        self.fails("INVALID_INPUT", "results.detail", **attempt, log=True, name="out/linked.log")
        for target, conflict in ((self.directory / RERUN / "out/run.log", "attempt"), (self.lines, "input")):
            (out / "run.log").unlink()
            os.link(target, out / "run.log")
            error = self.fails("REFUSED", "results.detail", **attempt, log=True, name="out/run.log")
            self.assertEqual((error["logConflict"], error["path"]), (conflict, f"{self.path}/{OUT}/out/run.log"))

    def test_a_runner_can_run_several_simulations(self):
        attempt = self.open()
        out = self.directory / OUT / "out"
        for name in ("t_b", "t_a"):
            shutil.copytree(self.directory / RERUN / "out", out / name)
        files = self.ask(attempt, files=True)["files"]
        self.assertEqual(files["logs"], ["output.log", "out/run.log", "out/t_a/run.log", "out/t_b/run.log"])
        self.assertEqual(files["results"], ["out/result.json", "out/t_a/result.json", "out/t_b/result.json"])
        self.assertEqual([entry["path"] for entry in files["waveforms"]],
                         [OUT + "/out/t_a/waves.vcd", OUT + "/out/t_b/waves.vcd", RERUN + "/out/waves.vcd"])

    def test_a_long_listing_says_that_it_is_partial(self):
        attempt = self.open()
        out = self.directory / OUT / "out"
        for number in range(attempt_files.MAX_NAMES):
            (out / f"{number}.log").touch()
        files = self.ask(attempt, files=True)["files"]
        self.assertEqual((len(files["logs"]), files["partial"], files["logs"][0]), (attempt_files.MAX_NAMES, True, "output.log"))

    def test_the_source_of_the_first_error_opens_as_it_is_now(self):
        attempt = self.open()
        source = self.root / PROJECT / "tb/fifo_tb.sv"
        digest = hashlib.sha256(source.read_bytes()).hexdigest()
        found = self.ask(attempt, sources=True)["sources"]
        self.assertEqual(found, [{"path": PROJECT + "/tb/fifo_tb.sv", "line": "19", "sha256": digest}])
        block = self.ask(attempt, source=True, path=found[0]["path"], offset=0)["attemptSource"]
        self.assertEqual((block["line"], block["sha256"], block["next"]), ("19", digest, None))
        self.assertEqual(base64.b64decode(block["base64"]), source.read_bytes())
        for path in (PROJECT + "/rtl/fifo.sv", "../outside.sv", "", None):
            self.fails("INVALID_INPUT", "results.detail", **attempt, source=True, path=path, offset=0)

    def test_every_file_that_the_name_can_mean_is_offered(self):
        nearer = self.root / PROJECT / "nightly/tb/fifo_tb.sv"
        nearer.parent.mkdir()
        nearer.write_text("// another\n")
        self.assertEqual(self.sources(self.rows[1]["first_error"]), [PROJECT + "/nightly/tb/fifo_tb.sv", PROJECT + "/tb/fifo_tb.sv"])

    def test_only_known_forms_give_a_position(self):
        here = [PROJECT + "/tb/fifo_tb.sv"]
        for message in ("UVM_FATAL tb/fifo_tb.sv(19) @ 5: x [ID] text", "tb/fifo_tb.sv:19: Assertion failed",
                        "tb/fifo_tb.sv:19:3: error: text", f"UVM_ERROR {self.root}/{here[0]}(19) @ 5: x [ID] text",
                        "UVM_ERROR ../../../../../tb/fifo_tb.sv(19) @ 5: x [ID] text"):
            with self.subTest(message=message):
                self.assertEqual(self.sources(message), here)
        for message in ("", "FAIL", "the exit code is 1", "copy_4096: 1026 cycles is outside its limits", "at tb/fifo_tb.sv(19)",
                        "UVM_ERROR @ 5: x [ID] text", "UVM_ERROR tb/fifo_tb.sv(0) @ 5: x", "UVM_WARNING tb/fifo_tb.sv(19) @ 5: x",
                        "12:19: text", "see tb/fifo_tb.sv:19"):
            with self.subTest(message=message):
                attempt = self.open(first_error=message)
                self.assertNotIn("position", self.items["1"])
                self.fails("UNRESOLVED_SOURCE", "results.detail", **attempt, sources=True)

    def test_the_error_of_the_simulator_comes_before_the_text_of_uvm(self):
        error = {"kind": "error", "message": "Assertion failed", "file": "rtl/fifo.sv", "line": 5, "scope": "fifo_tb.dut",
                 "time": {"steps": "395000", "precision": "1ps", "text": "395 ns"}}
        self.assertEqual(self.sources(self.rows[1]["first_error"], simulator_error=error), [PROJECT + "/rtl/fifo.sv"])
        self.assertEqual(self.sources("tb/fifo_tb.sv:19: text", simulator_error=error), [PROJECT + "/tb/fifo_tb.sv"])
        detail = self.ask(self.open(simulator_error=error))
        self.assertEqual(detail["simulator_error"], error | {"line": "5"})
        attempt = self.open(simulator_error={key: value for key, value in error.items() if key != "line"})
        self.assertNotIn("position", self.items["1"])
        self.fails("UNRESOLVED_SOURCE", "results.detail", **attempt, sources=True)

    def test_a_file_outside_the_root_is_refused(self):
        outside = self.root.parent / "outside.sv"
        outside.write_text("x\n")
        os.symlink(outside, self.root / PROJECT / "tb/linked.sv")
        for name in (str(outside), "../" * 9 + "outside.sv", "tb/linked.sv"):
            with self.subTest(name=name):
                attempt = self.open(first_error=f"UVM_ERROR {name}(1) @ 5: x [ID] text")
                self.assertEqual(self.fails("REFUSED", "results.detail", **attempt, sources=True)["field"], "first_error")
        attempt = self.open(first_error="UVM_ERROR tb/missing.sv(1) @ 5: x [ID] text")
        self.fails("UNRESOLVED_SOURCE", "results.detail", **attempt, sources=True)

    def test_a_line_directive_blocks_the_jump(self):
        source = self.root / PROJECT / "tb/fifo_tb.sv"
        source.write_text(source.read_text() + '`line 1 "other.sv" 0\n')
        self.assertTrue(self.fails("UNRESOLVED_SOURCE", "results.detail", **self.open(), sources=True)["lineDirective"])

    def test_a_line_directive_of_an_included_file_blocks_the_jump(self):
        source = self.root / PROJECT / "tb/fifo_tb.sv"
        source.write_text(source.read_text() + '`include "part.svh"\n')
        attempt = self.open()
        self.assertEqual(len(self.ask(attempt, sources=True)["sources"]), 1)
        (source.parent / "part.svh").write_text('`line 19 "tb/fifo_tb.sv" 0\n')
        error = self.fails("UNRESOLVED_SOURCE", "results.detail", **attempt, sources=True)
        self.assertTrue(error["lineDirective"] and error["path"].endswith("tb/part.svh"))

    def waveform(self, attempt, path=RERUN + "/out/waves.vcd"):
        found = self.ok("results.waveform", **attempt, path=path)
        self.assertEqual((found["path"], found["sha256"]), (f"{self.path}/{path}", None))
        return found.get("focus")

    def change(self, name, **fields):
        path = self.directory / name
        path.write_text(json.dumps(json.loads(path.read_bytes()) | fields))

    def test_the_first_error_becomes_a_tick_of_the_waveform(self):
        attempt = self.open()
        self.assertEqual(self.waveform(attempt), {**TICK, "attempt": "2"})
        self.assertEqual(self.waveform({**attempt, "itemId": self.items["2"]["itemId"]}), {**TICK, "attempt": "2"})
        self.fails("INVALID_INPUT", "results.waveform", **attempt, path=OUT + "/out/waves.vcd")
        self.fails("INVALID_INPUT", "results.waveform", **attempt, path=RERUN + "/out/run.log")
        self.lines.write_bytes(self.lines.read_bytes() + b"\n")
        self.fails("STALE_REFERENCE", "results.waveform", **attempt, path=RERUN + "/out/waves.vcd")

    def test_a_rerun_that_passed_takes_the_time_of_its_original(self):
        self.rows[2] |= {"class": "pass", "reason": "", "first_error": ""}
        self.assertEqual(self.waveform(self.open()), {**TICK, "attempt": "1"})

    def test_the_time_scale_comes_from_the_file_or_from_its_simulator(self):
        vcd = self.directory / RERUN / "out/waves.vcd"
        original = vcd.read_bytes()
        for scale, tick in ((b"1 ns", "405"), (b"100ps", "4050"), (b"10 fs", "40500000"), (b"10 ns", None), (b"1 us", None), (b"2 ps", "405000")):
            with self.subTest(scale=scale):
                vcd.write_bytes(original.replace(b"1 ps", scale))
                self.assertEqual(self.waveform(self.open()).get("tick"), tick)
        # The result names its waveform, so its precision holds for a file without a readable header.
        fst = vcd.with_suffix(".fst")
        vcd.replace(fst)
        self.assertNotIn("tick", self.waveform(self.open(), RERUN + "/out/waves.fst"))
        self.change(RERUN + "/out/result.json", files={"waveforms": ["elsewhere/waves.fst"], "coverage": []})
        self.assertEqual(self.waveform(self.open(), RERUN + "/out/waves.fst")["tick"], "405000")

    def test_the_time_is_read_only_when_its_unit_is_known(self):
        times = {"@ 405000: ": "405 ns", "@ 405.5 ns: ": "405500 ps", "@ 0.4050 us: ": "405 ns", "@ 0: ": "0 fs", "@ 405.5: ": None,
                 "@ 405 xs: ": None, "@ soon: ": None, "@ 0.0000001 fs: ": None}
        for text, expected in times.items():
            with self.subTest(text=text):
                self.rows[2]["first_error"] = self.rows[2]["first_error"].replace("@ 405000: ", text)
                focus = self.waveform(self.open(first_error=self.rows[2]["first_error"]))
                self.assertEqual(focus and focus["time"], expected)
                self.rows = [json.loads(line) for line in self.lines.read_bytes().splitlines()]
                self.rows[2]["first_error"] = self.rows[2]["first_error"].replace(text, "@ 405000: ")
        for name in (OUT, RERUN):
            (self.directory / name / "out/result.json").write_text("{}")
        self.assertEqual(self.waveform(self.open())["time"], "405 ns")  # By the scale of the VCD.

    def test_the_time_of_the_simulator_comes_first(self):
        error = {"kind": "error", "message": "x", "time": {"steps": "390", "precision": "1ns", "text": "390 ns"}}
        self.change(RERUN + "/out/result.json", exit_code=1, first_error=error)
        self.assertEqual(self.waveform(self.open()), {"time": "390 ns", "by": "simulator", "tick": "390000", "attempt": "2"})
        # An error in a result that ended normally is not what failed the attempt.
        self.change(RERUN + "/out/result.json", exit_code=0)
        self.assertEqual(self.waveform(self.open())["by"], "uvm")

    def test_missing_files_leave_the_verdict_and_the_rest(self):
        attempt = self.open()
        shutil.rmtree(self.directory / OUT)
        self.assertEqual(self.fails("INCOMPLETE", "results.detail", **attempt, files=True)["field"], "directory")
        self.assertEqual(self.waveform(attempt)["tick"], "405000")
        self.assertEqual(self.ask(attempt)["status"], "fail")

    def test_the_position_follows_the_order_of_triage(self):
        both = {"first_error": "UVM_ERROR a.sv(3) @ 1: x", "simulator_error": {"message": "m"}}
        self.assertIsNone(evidence.position(both))
        self.assertEqual(evidence.position({"first_error": both["first_error"]}), ("a.sv", "3"))


if __name__ == "__main__":
    unittest.main()
