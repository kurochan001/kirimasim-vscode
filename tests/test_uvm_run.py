"""RUN-01–03 and U8. Run the regression of a UVM project through a synthetic dv.py."""

import hashlib
import json
import os
import shutil
import signal
import sys
import time
import unittest
from unittest.mock import patch

from support import ROOT, ReaderCase, sha, write_json
from kirimasim_reader import execution, uvm_run
from kirimasim_reader.errors import ReaderError
from kirimasim_reader.execution import Execution, TERMINAL
from kirimasim_reader.paths import Root

TABLE = "vplan/demo_items.toml"


@unittest.skipUnless(os.name == "posix", "POSIX process groups")
class UvmRunTests(ReaderCase):
    def setUp(self):
        super().setUp()
        shutil.copytree(ROOT / "test/fixtures/uvm_run", self.root, dirs_exist_ok=True)
        shutil.copy(ROOT / "test/fixtures/fake_regress.py", self.root / "scripts")
        self.table = self.root / TABLE
        self.python = sys.executable
        self.jobs = []

    def tearDown(self):
        for job in self.jobs:
            job.close()
        super().tearDown()

    def prepare(self, **changes):
        job = Execution(Root(str(self.root)), self.python)
        self.jobs.append(job)
        plan = job.preview({"kind": "uvmRegression", **changes})
        return job, plan, {"runId": plan["runId"]}

    def finish(self, job, ref, stop_at=None):
        job.start(ref)
        seen, end = [], time.monotonic() + 60
        while time.monotonic() < end:
            state = job.status(ref)
            if not seen or state != seen[-1]:
                seen.append(state)
            if state["state"] in TERMINAL:
                return state, seen
            if stop_at is not None and state.get("progress", {}).get("ended", 0) >= stop_at:
                job.cancel(ref)
                stop_at = None
            time.sleep(0.02)
        self.fail("the run did not end")

    def refused(self, code, field=None, **changes):
        with self.assertRaises(ReaderError) as raised:
            self.prepare(**changes)
        self.assertEqual((raised.exception.code, raised.exception.field), (code, field))
        return raised.exception

    def test_the_preview_names_the_command_of_a_terminal_and_starts_nothing(self):
        _, plan, _ = self.prepare()
        out = plan["output"] + "/regression"
        self.assertEqual(plan["args"], ["scripts/dv.py", "regress", "--tag", "smoke", "--out", out])
        self.assertEqual((plan["cwd"], plan["result"], plan["table"]), (os.path.realpath(self.root), out + "/summary.json", TABLE))
        self.assertEqual(plan["sources"], {name: sha(self.root / name) for name in ("vplan/demo_items.xlsx", TABLE, "scripts/dv.py")})
        self.assertEqual(plan["knownTags"], ["functional", "smoke", "nightly"])
        self.assertEqual((plan["testCount"], plan["selectedCount"], plan["runs"], plan["waveforms"]), (4, 1, 2, True))
        self.assertFalse((self.root / "runs").exists())
        _, plan, _ = self.prepare(tags=["functional"], waveRerun=True, evidence=True, formal=False)
        self.assertEqual(plan["args"][3:-2], ["functional", "--wave-rerun", "--evidence"])
        self.assertEqual((plan["selectedCount"], plan["runs"]), (3, 4))
        _, plan, _ = self.prepare(tags=["nightly"])
        self.assertEqual((plan["args"][3:-2], plan["selectedCount"], plan["runs"]), (["nightly"], 4, 5))

    def test_a_virtual_environment_keeps_its_own_path(self):
        link = self.root / "venv-python"
        link.symlink_to(sys.executable)
        self.python = str(link)
        job, plan, ref = self.prepare()
        self.assertEqual(plan["executable"], str(link))
        link.unlink()
        link.symlink_to("/bin/sh")
        with self.assertRaises(ReaderError) as raised:
            job.start(ref)
        self.assertEqual(raised.exception.code, "STALE_REFERENCE")
        self.python = "no-such-python"
        self.refused("INVALID_INPUT", "executable")
        self.python = ""
        with patch.dict(os.environ, {"PATH": str(self.root)}):
            self.refused("UNAVAILABLE", "executable")

    def test_folders_and_requests_that_dv_py_would_refuse(self):
        self.refused("INVALID_INPUT", "tags", tags=["other"])
        self.refused("INVALID_INPUT", "tags", tags=[])
        self.refused("INVALID_INPUT", "tags", tags=["nightly", "smoke"])
        # Alone, these leave dv.py without a simulation to merge.
        self.refused("INVALID_INPUT", "tags", tags=["evidence"])
        self.refused("INVALID_INPUT", tests=["order"])
        self.refused("INVALID_INPUT", "waveRerun", waveRerun="yes")
        text = self.table.read_text()
        self.table.write_text(text.replace('wave_arg = "--waves"\n', ""))
        self.assertFalse(self.prepare()[1]["waveforms"])
        self.refused("INVALID_INPUT", "waveRerun", waveRerun=True)
        self.table.write_text("[[item")
        self.assertEqual(self.refused("INVALID_INPUT").path, TABLE)
        self.table.write_text(text)
        (self.root / "vplan/second_items.xlsx").touch()
        self.refused("INVALID_INPUT", "vplan")
        (self.root / "vplan/second_items.xlsx").rename(self.root / "vplan/~$demo_items.xlsx")  # Excel has the workbook open.
        self.prepare()
        script = self.root / "scripts/dv.py"
        script.rename(self.root / "dv.py")
        self.refused("INCOMPLETE", "project")
        script.symlink_to(self.root / "dv.py")
        self.refused("REFUSED", "project")
        self.assertFalse((self.root / "runs").exists())

    def test_a_project_leads_to_its_regression_and_a_record(self):
        job, plan, ref = self.prepare(tags=["functional"], waveRerun=True, evidence=True, formal=True)
        end, _ = self.finish(job, ref)
        self.assertEqual((end["state"], end["exitCode"], end["result"]), ("finished", 1, plan["result"]))
        opened = self.ok("results.open", path=plan["result"], expectedSha256=end["resultSha256"])
        self.assertEqual((opened["kind"], [part["name"] for part in opened["parts"]]), ("regression", ["sim", "evidence", "formal"]))
        self.assertEqual(opened["partsSha256"], end["attemptsSha256"])
        self.assertEqual(opened["warnings"], [])
        self.assertEqual([(row["part"], row["test"], row["seed"], row["attempt"], row["status"])
                          for row in self.all_items(opened["runId"], "regression")],
                         [("sim", "order", "1", "1", "pass"), ("sim", "order", "7", "1", "fail"), ("sim", "order", "7", "2", "fail"),
                          ("sim", "level", "4", "1", "pass"), ("evidence", "covered", "1", "1", "pass"), ("formal", "proved", "1", "1", "pass")])
        record = self.ok("results.open", path=plan["output"])
        self.assertEqual([record[key] for key in ("operation", "table", "tags", "waveRerun", "evidence", "formal", "state", "recordedExitCode")],
                         ["uvmRegression", TABLE, ["functional"], True, True, True, "finished", 1])
        linked = self.ok("results.open", path=record["artifact"]["path"], fromExecution=record["runId"])
        self.assertEqual(linked["recordedExitCode"], 1)
        request = json.loads((self.root / plan["output"] / "request.json").read_bytes())
        self.assertTrue({"planTests", "knownTags"}.isdisjoint(request))

        # A failed test of the simulations can run again, from the plan of its part.
        binary = self.root / "kirimasim-regress"
        shutil.copy(ROOT / "test/fixtures/fake_regress.py", binary)
        binary.chmod(0o700)
        again = Execution(Root(str(self.root)), str(binary))
        self.jobs.append(again)
        part = plan["output"] + "/regression/sim"
        rerun = again.preview({"kind": "rerun", "regression": part, "root": ".", "test": "order",
                               "resultsSha256": sha(self.root / part / "results.jsonl")})
        self.assertEqual(rerun["seeds"], ["7"])

    def test_the_digest_of_the_parts_can_be_repeated_with_shasum(self):
        job, plan, ref = self.prepare()
        end, _ = self.finish(job, ref)
        base = self.root / plan["output"] / "regression"
        lines = "".join(f"{sha(base / name)}  {name}\n" for name in ("sim/regression.json", "sim/results.jsonl"))
        self.assertEqual(end["attemptsSha256"], hashlib.sha256(lines.encode()).hexdigest())

    def test_everything_passes_with_0(self):
        (self.root / "fixed").touch()
        job, plan, ref = self.prepare(tags=["nightly"])
        end, _ = self.finish(job, ref)
        self.assertEqual((end["state"], end["exitCode"], end["result"]), ("finished", 0, plan["result"]))

    def test_a_missing_tool_leaves_a_record_without_a_result(self):
        (self.root / "absent").touch()
        job, plan, ref = self.prepare()
        end, _ = self.finish(job, ref)
        self.assertEqual((end["state"], end["exitCode"], "result" in end, "inputMismatch" in end), ("finished", 3, False, False))
        self.assertIn(b"not run", (self.root / plan["output"] / "stderr.log").read_bytes())
        self.assertNotIn("artifact", self.ok("results.open", path=plan["output"]))

    def test_a_stop_reaches_the_jobs_and_leaves_the_part_that_had_begun(self):
        (self.root / "slow").touch()
        job, plan, ref = self.prepare(tags=["functional"], evidence=True)
        end, seen = self.finish(job, ref, stop_at=1)
        self.assertEqual((end["state"], end["stopReason"], "result" in end), ("cancelled", "requested", False))
        self.assertEqual([now["progress"] for now in seen if "progress" in now][0], {"ended": 1, "failed": 0})
        self.assertEqual((self.root / "signals").read_text(), "1")  # One signal, so that the jobs end in good order.
        with self.assertRaises(ProcessLookupError):
            os.kill(int((self.root / "pid").read_text()), 0)
        part = self.ok("results.open", path=plan["output"] + "/regression/sim")
        self.assertTrue(part["interrupted"])
        self.assertEqual(self.ok("results.open", path=plan["output"])["state"], "cancelled")

    def test_jobs_that_a_stop_left_behind_are_named_without_a_summary(self):
        for name in ("slow", "leftover"):
            (self.root / name).touch()
        job, plan, ref = self.prepare(tags=["functional"])
        end, _ = self.finish(job, ref, stop_at=1)
        self.assertEqual((end["state"], "result" in end, end["jobsMayRemain"]), ("cancelled", False, True))
        self.assertTrue(self.ok("results.open", path=plan["output"])["jobsMayRemain"])

    def test_the_tool_still_ends_its_jobs_when_dv_py_dies(self):
        (self.root / "slow").touch()
        job, plan, ref = self.prepare(tags=["functional"])
        job.start(ref)
        end = time.monotonic() + 60
        while not (self.root / "pid").exists() and time.monotonic() < end:
            time.sleep(0.02)
        os.kill(int((self.root / "group").read_text()), signal.SIGKILL)
        state = {}
        while state.get("state") not in TERMINAL and time.monotonic() < end:
            state = job.status(ref)
            time.sleep(0.02)
        self.assertEqual((state["state"], state["exitCode"], state["stopReason"], "jobsMayRemain" in state),
                         ("finished", -signal.SIGKILL, None, False))
        self.assertEqual((self.root / "signals").read_text(), "1")
        for pid in ("pid", "group"):
            with self.assertRaises(ProcessLookupError):
                os.kill(int((self.root / pid).read_text()), 0)
        self.assertEqual(self.ok("results.open", path=plan["output"])["state"], "finished")

    def test_a_part_without_a_test_of_its_own_is_not_offered(self):
        text = self.table.read_text()
        for tag in ("evidence", "formal"):
            self.table.write_text(text.replace(f'tags = ["{tag}"]', 'tags = ["other"]'))
            self.assertNotIn("nightly", self.prepare()[1]["knownTags"])
            self.refused("INVALID_INPUT", "tags", tags=["nightly"])
            self.refused("INVALID_INPUT", tag, **{tag: True})
            self.assertTrue(self.prepare(**{"formal" if tag == "evidence" else "evidence": True})[1]["runs"])

    def test_the_wait_follows_the_part_that_is_running(self):
        job, plan, ref = self.prepare(evidence=True)
        self.finish(job, ref)
        root = Root(str(self.root))
        with patch.object(os, "cpu_count", return_value=1):
            _, small, _ = self.prepare()
        self.assertEqual(small["stopSeconds"], 26)
        self.assertEqual(execution.rerun.current_stop_wait(root, {**small, "result": plan["result"]}), 138)
        last = self.root / plan["output"] / "regression/evidence/regression.json"
        write_json(last, {**json.loads(last.read_bytes()), "jobs": 1})
        self.assertEqual(execution.rerun.current_stop_wait(root, {**small, "result": plan["result"]}), 26)

    def test_a_summary_of_other_tests_is_never_linked_to_the_run(self):
        for behaviour, asked in (("table", {}), ("unlisted", {"evidence": True})):
            (self.root / behaviour).touch()
            job, _, ref = self.prepare(**asked)
            end, _ = self.finish(job, ref)
            self.assertTrue(end["inputMismatch"], behaviour)
            self.assertNotIn("result", end)
            (self.root / behaviour).unlink()
        job, plan, ref = self.prepare()
        end, _ = self.finish(job, ref)
        doc = json.loads((self.root / plan["result"]).read_bytes())
        self.assertTrue(uvm_run.matches(plan, doc))
        for change in ({"run": "another"}, {"parts": {}}, {"parts": {**doc["parts"], "formal": doc["parts"]["sim"]}}, {"parts": None},
                       {"parts": {"sim": {**doc["parts"]["sim"], "tags": ["functional"]}}}, {"schema": "kirimasim-regress.regression/1"}):
            self.assertFalse(uvm_run.matches(plan, {**doc, **change}), change)

        # The parts can change after the end. The summary alone does not tell.
        record = self.ok("results.open", path=plan["output"])
        lines = self.root / plan["output"] / "regression/sim/results.jsonl"
        lines.write_text(lines.read_text().replace('"fail"', '"pass"'))
        self.assertIn("error", self.call("results.open", path=record["artifact"]["path"], fromExecution=record["runId"]))

    def test_a_saved_record_must_describe_the_command_that_it_names(self):
        job, plan, ref = self.prepare(evidence=True)
        self.finish(job, ref)
        directory = self.root / plan["output"]
        original = json.loads((directory / "request.json").read_bytes())
        completion = json.loads((directory / "completion.json").read_bytes())

        def saved(**changes):
            write_json(directory / "request.json", {**original, **changes})
            write_json(directory / "completion.json", {**completion, "requestSha256": sha(directory / "request.json")})
            return self.call("results.open", path=plan["output"])

        self.assertIn("artifact", saved()["result"])
        for change in ({"args": ["scripts/dv.py", "regress"]}, {"tags": ["functional"]}, {"evidence": False}, {"waveRerun": True}):
            changed = saved(**change)["result"]
            self.assertTrue(changed["inputMismatch"], change)
            self.assertNotIn("artifact", changed)
        for change in ({"tags": []}, {"tags": ["--out"]}, {"table": "vplan/other_items.toml"}, {"table": "../demo_items.toml"},
                       {"result": plan["output"] + "/regression/sim/regression.json"}, {"formal": "no"}):
            self.assertIn("error", saved(**change), change)

    def test_a_changed_table_needs_a_new_confirmation(self):
        for name in (TABLE, "vplan/demo_items.xlsx", "scripts/dv.py"):
            job, _, ref = self.prepare()
            with (self.root / name).open("a") as file:
                file.write("\n")
            with self.assertRaises(ReaderError) as raised:
                job.start(ref)
            self.assertEqual(raised.exception.code, "STALE_REFERENCE")
        self.assertFalse((self.root / "runs").exists())


if __name__ == "__main__":
    unittest.main()
