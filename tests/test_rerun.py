"""Issue 6, RUN-01–03 and IO-06. Repeat failed attempts through a synthetic kirimasim-regress."""

import json
import os
import shutil
import signal
import time
import unittest
from unittest.mock import patch

from support import ROOT, ReaderCase, digest_tree, sha, write_json
from kirimasim_reader import execution, rerun
from kirimasim_reader.errors import ReaderError
from kirimasim_reader.execution import Execution, TERMINAL
from kirimasim_reader.paths import Root

PLAN = {"schema": "kirimasim-regress.plan/1", "build": [{"name": "fifo", "simulator": "kirimasim"}],
        "item": [{"id": "FIFO-1", "test": [{"name": "order", "script": "tb/run.py", "seeds": [1, 7, 23]},
                                           {"name": "wrap", "build": "fifo"}, {"name": "lost", "build": "other"}]}]}


def attempt(test, seed, verdict, number=1, **changes):
    return {"schema": "kirimasim-regress.results/1", "kind": "test", "item": "FIFO-1", "test": test, "seed": seed,
            "attempt": number, "command": ["rm", "-rf", "never-run"], "class": verdict, "reason": "", "exit_code": 1,
            "first_error": "", "directory": None, "wave": number > 1, "known": False, **changes}


ROWS = [attempt("order", 1, "pass"), attempt("order", 7, "fail", reason="exit code 1"),
        attempt("order", 23, "timeout"), attempt("order", 7, "fail", 2),
        attempt("wrap", None, "not run", reason="interrupted"), attempt("lost", 3, "not run", reason="skipped: later")]


@unittest.skipUnless(os.name == "posix", "POSIX process groups")
class RerunTests(ReaderCase):
    def setUp(self):
        super().setUp()
        self.project = self.root / "検証 project"
        self.source = self.project / "nightly"
        self.path = "検証 project/nightly"
        self.binary = self.root / "kirimasim-regress"
        shutil.copy(ROOT / "test/fixtures/fake_regress.py", self.binary)
        self.binary.chmod(0o700)
        self.save(ROWS)
        self.jobs = []

    def tearDown(self):
        for job in self.jobs:
            job.close()
        super().tearDown()

    def save(self, rows, *, plan=PLAN, **changes):
        write_json(self.source / "plan.json", plan)
        write_json(self.source / "regression.json", {
            "schema": "kirimasim-regress.regression/1", "tool": "0.1", "plan": {"digest": sha(self.source / "plan.json")},
            "selection": {"items": [], "tests": [], "tags": [], "priority": None, "not_selected": 0},
            "places": {"root": str(self.project.resolve()), "out": "/elsewhere", "home": None},
            "finished": True, "interrupted": False, "cleanup_error": False, **changes})
        (self.source / "results.jsonl").write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")

    def settings(self, **changes):
        return {"kind": "rerun", "regression": self.path, "root": "検証 project", "test": "order",
                "resultsSha256": sha(self.source / "results.jsonl"), **changes}

    def prepare(self, **changes):
        job = Execution(Root(str(self.root)), str(self.binary))
        self.jobs.append(job)
        plan = job.preview(self.settings(**changes))
        return job, plan, {"runId": plan["runId"]}

    def refused(self, code, field=None, **changes):
        with self.assertRaises(ReaderError) as raised:
            self.prepare(**changes)
        self.assertEqual(raised.exception.code, code, raised.exception)
        if field:
            self.assertEqual(raised.exception.field, field)

    def run_to_end(self, job, ref, *, stop=False):
        job.start(ref)
        log = self.root / job.plan["output"] / "stdout.log"
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            if stop and log.exists() and log.read_text().strip():
                job.cancel(ref)
                stop = False
            if (end := job.status(ref))["state"] in TERMINAL:
                return end
            time.sleep(0.02)
        raise AssertionError("the run did not end")

    def rows(self, opened):
        return [(row["seed"], row["attempt"], row["status"], row["wave"])
                for row in self.all_items(opened["runId"], "regression")]

    def test_preview_builds_the_arguments_from_the_attempt_and_starts_nothing(self):
        before = digest_tree(self.source)
        _, plan, _ = self.prepare()
        output = plan["output"]
        self.assertEqual(plan["args"], ["run", "--rerun", "./" + self.path, "--root", "./検証 project", "--test", "order",
                                        "--wave-rerun", "--out", output + "/regression"])
        self.assertEqual(plan["seeds"], ["7", "23"])
        self.assertEqual(plan["runner"], {"script": "tb/run.py"})
        self.assertEqual([item["path"].rpartition("/")[2] for item in plan["inputs"].values()],
                         ["regression.json", "results.jsonl", "plan.json"])
        self.assertNotIn("never-run", json.dumps(plan))
        self.assertFalse((self.root / "runs").exists())
        _, plan, _ = self.prepare(test="wrap", root=".")
        self.assertEqual((plan["seeds"], plan["args"][4], plan["runner"]),
                         ([None], ".", {"build": "fifo", "simulator": "kirimasim"}))
        self.assertEqual(digest_tree(self.source), before)

    def test_the_failures_come_back_as_attempt_1_and_their_waveforms_as_attempt_2(self):
        before = digest_tree(self.source)
        job, plan, ref = self.prepare()
        end = self.run_to_end(job, ref)
        self.assertEqual((end["state"], end["exitCode"], end["version"]), ("finished", 1, "fake"))
        opened = self.ok("results.open", path=plan["result"], expectedSha256=end["resultSha256"])
        self.assertEqual((opened["kind"], opened["finished"], opened["root"]), ("regression", True, "検証 project"))
        self.assertEqual(opened["resultsSha256"], end["attemptsSha256"])
        self.assertEqual(self.rows(opened), [("7", "1", "fail", False), ("7", "2", "fail", True),
                                             ("23", "1", "fail", False), ("23", "2", "fail", True)])
        self.assertEqual(digest_tree(self.source), before)

        # The record leads to the same regression, and that one can be repeated in turn.
        record = self.ok("results.open", path=plan["output"])
        self.assertEqual([record[key] for key in ("operation", "test", "seeds", "rerunOf", "rerunRoot", "state")],
                         ["rerun", "order", ["7", "23"], self.path, "検証 project", "finished"])
        linked = self.ok("results.open", path=record["artifact"]["path"], fromExecution=record["runId"])
        self.assertEqual(linked["recordedExitCode"], 1)
        again = self.ok("results.open", path=plan["result"], expectedSha256=end["resultSha256"],
                        expectedRecordHashes=linked["recordHashes"])
        self.assertEqual(again["replay"]["matched"], 2)
        _, second, _ = self.prepare(regression=plan["output"] + "/regression", resultsSha256=end["attemptsSha256"])
        self.assertEqual(second["seeds"], ["7", "23"])

    def test_the_source_of_a_repeated_failure_is_found_below_the_root_of_the_plan(self):
        (self.project / "tb").mkdir()
        (self.project / "tb/run.py").write_text("one\ntwo\n")
        job, plan, ref = self.prepare()
        end = self.run_to_end(job, ref)
        opened = self.ok("results.open", path=plan["result"], expectedSha256=end["resultSha256"])
        row = next(row for row in self.all_items(opened["runId"], "regression") if row["attempt"] == "2")
        found = self.ok("results.detail", runId=opened["runId"], itemId=row["itemId"], sources=True)
        self.assertEqual([(entry["path"], entry["line"]) for entry in found["sources"]], [("検証 project/tb/run.py", "2")])

    def test_a_fix_passes_without_a_second_attempt(self):
        (self.project / "fixed").touch()
        job, plan, ref = self.prepare()
        end = self.run_to_end(job, ref)
        self.assertEqual((end["state"], end["exitCode"]), ("finished", 0))
        opened = self.ok("results.open", path=plan["result"], expectedSha256=end["resultSha256"])
        self.assertEqual(self.rows(opened), [("7", "1", "pass", False), ("23", "1", "pass", False)])

    def test_a_stop_waits_until_the_tool_has_ended_its_jobs(self):
        (self.project / "slow").touch()
        job, plan, ref = self.prepare()
        started = time.monotonic()
        with patch("kirimasim_reader.execution.os.killpg", wraps=os.killpg) as signals:
            end = self.run_to_end(job, ref, stop=True)
        # A signal to the whole group would end the helpers with which the tool finds its jobs.
        self.assertEqual([call.args[1] for call in signals.call_args_list if call.args[1]], [])
        self.assertEqual((self.project / "signals").read_text(), "1")
        # Much later than the other tools get, and long before the limit of this one.
        self.assertGreater(plan["stopSeconds"], 30)
        self.assertLess(time.monotonic() - started, 8)
        self.assertEqual((end["state"], end["exitCode"], end["stopReason"]), ("cancelled", 130, "requested"))
        with self.assertRaises(ProcessLookupError):
            os.kill(int((self.project / "pid").read_text()), 0)
        opened = self.ok("results.open", path=plan["result"], expectedSha256=end["resultSha256"])
        self.assertEqual((opened["interrupted"], opened["finished"], opened["counts"]), (True, False, {"not run": 2}))
        record = self.ok("results.open", path=plan["output"])
        self.assertEqual((record["state"], record["artifact"]["path"]), ("cancelled", plan["result"]))

    def test_the_end_stays_unconfirmed_when_the_tool_had_to_be_killed(self):
        (self.project / "stubborn").touch()
        with patch.object(rerun, "stop_wait", return_value=0.3):
            job, plan, ref = self.prepare()
            end = self.run_to_end(job, ref, stop=True)
        # Its job is still there, which is why a kill cannot count as a stop.
        os.kill(int((self.project / "pid").read_text()), signal.SIGKILL)
        self.assertEqual((end["state"], end["stopReason"]), ("endUnconfirmed", "requested"))
        self.assertNotIn("result", end)

    def test_a_write_error_also_lets_the_tool_end_its_jobs(self):
        (self.project / "slow").touch()
        job, plan, ref = self.prepare()
        log = self.root / plan["output"] / "regression/runs/order/7/attempt-1/output.log"

        def fail(*args, **kwargs):
            while not log.exists():
                time.sleep(0.02)
            time.sleep(0.2)
            raise OSError("disk full")

        with patch.object(execution, "monitor_process", side_effect=fail):
            end = self.run_to_end(job, ref)
        self.assertEqual(end["state"], "endUnconfirmed")
        written = json.loads((self.root / plan["result"]).read_text())
        self.assertTrue(written["interrupted"])

    def test_output_that_cannot_be_recorded_stops_the_tool_once(self):
        (self.project / "slow").touch()
        for stop in (False, True):
            job, plan, ref = self.prepare()

            class Full:
                def __init__(self, file):
                    self.file = file

                def __getattr__(self, name):
                    return getattr(self.file, name)

                def __enter__(self):
                    return self

                def __exit__(self, *error):
                    self.file.close()

                def write(self, data):
                    if stop and b"stopping" not in data:
                        job.cancel(ref)
                        return self.file.write(data)
                    raise OSError("disk full")

            new = execution._new_file
            with patch.object(execution, "_new_file",
                              side_effect=lambda folder, name: Full(new(folder, name)) if name == "stdout.log"
                              else new(folder, name)):
                end = self.run_to_end(job, ref)
            self.assertEqual((end["state"], (self.project / "signals").read_text()), ("endUnconfirmed", "1"))
            self.assertTrue(json.loads((self.root / plan["result"]).read_text())["interrupted"])

    def test_the_wait_covers_the_grace_period_of_each_running_job(self):
        self.assertEqual(rerun.stop_wait({}, 1), 26)
        # The tool can run more jobs than this host has processors.
        self.assertEqual(rerun.stop_wait({"jobs": 64}, 100), 1034)
        self.assertEqual(rerun.stop_wait({"jobs": 2}, 100), 42)
        for value, seconds in (("90s", 90), ("2m", 120), ("1h", 3600), ("soon", 10), (5, 10), (None, 10)):
            self.assertEqual(rerun._grace({"settings": {"run.grace": {"value": value}}}), seconds)
        self.save(ROWS, jobs=1, settings={"run.grace": {"value": "1m", "from": "personal"}})
        self.assertEqual(self.prepare()[1]["stopSeconds"], 76)

    def test_the_settings_of_the_new_run_can_only_lengthen_the_wait(self):
        (self.project / "slow").touch()
        for grace, state in (("1s", "endUnconfirmed"), ("20s", "cancelled")):
            (self.project / "grace").write_text(grace)
            job, plan, ref = self.prepare()
            plan = job.plan = {**job.plan, "stopSeconds": 0.2}
            with (patch.object(rerun, "KILL_ROUNDS", 0.0), patch.object(rerun, "MARGIN", -1.9),
                  patch.object(execution, "_plan", return_value=plan)):
                end = self.run_to_end(job, ref, stop=True)
            self.assertEqual(end["state"], state, grace)
            if state == "endUnconfirmed":
                os.kill(int((self.project / "pid").read_text()), signal.SIGKILL)

    def test_a_script_that_starts_the_tool_passes_the_stop_on(self):
        (self.project / "slow").touch()
        tool = self.root / "tool"
        self.binary.rename(tool)
        self.binary.write_text(f"#!/bin/sh\n'{tool}' \"$@\"\nexit 3\n")
        self.binary.chmod(0o700)
        job, plan, ref = self.prepare()
        end = self.run_to_end(job, ref, stop=True)
        self.assertEqual((end["state"], (self.project / "signals").read_text()), ("cancelled", "1"))
        self.assertTrue(json.loads((self.root / plan["result"]).read_text())["interrupted"])

    def test_a_tool_that_fails_itself_is_no_failed_attempt(self):
        (self.project / "crash").touch()
        job, plan, ref = self.prepare()
        end = self.run_to_end(job, ref)
        self.assertEqual((end["state"], end["exitCode"], end["jobsMayRemain"]), ("finished", 1, True))
        record = self.ok("results.open", path=plan["output"])
        self.assertTrue(record["jobsMayRemain"])
        for doc, remain in (({"finished": True, "interrupted": False, "cleanup_error": False}, False),
                            ({"finished": False, "interrupted": True, "cleanup_error": False}, False),
                            ({"finished": False, "interrupted": True, "cleanup_error": True}, True), ({}, True)):
            self.assertEqual(rerun.jobs_may_remain(doc), remain, doc)

    def test_a_new_run_is_never_written_into_the_saved_regression(self):
        root = Root(str(self.source))
        settings = self.settings(regression=".", root=".")
        with self.assertRaises(ReaderError) as raised:
            Execution(root, str(self.binary)).preview(settings)
        self.assertEqual((raised.exception.code, raised.exception.field), ("REFUSED", "output"))
        shutil.copytree(self.source, self.root / "runs")
        self.refused("REFUSED", "output", regression="runs")

    def test_a_rerun_record_beside_another_result_leaves_it_readable(self):
        job, plan, ref = self.prepare()
        self.run_to_end(job, ref)
        place = self.root / plan["output"]
        shutil.copy(ROOT / "docs/example/design.json", place)
        self.assertEqual(self.ok("results.open", path=plan["output"] + "/design.json")["kind"], "design")
        write_json(place / "result.json", {"schema": "kirimasim.result/1", "args": []})
        self.assertNotIn("INTERNAL_ERROR", json.dumps(self.call("results.open", path=plan["output"] + "/result.json")))

    def test_requests_that_the_saved_regression_cannot_answer(self):
        self.refused("INVALID_INPUT", "test", test="lost")
        self.refused("INVALID_INPUT", "plan.json", test="unknown")
        for name in ("--wave-rerun", "a b", "order\n", ".", "x" * 101):
            self.refused("INVALID_INPUT", "test", test=name)
        self.refused("STALE_REFERENCE", "results.jsonl", resultsSha256="0" * 64)
        self.refused("REFUSED", "root", root="..")
        self.refused("REFUSED", "root", root=self.path + "/plan.json")
        self.refused("REFUSED", "regression", regression="./" + self.path)
        self.refused("INVALID_INPUT", command="other")
        (self.root / "link").symlink_to(self.project)
        self.refused("REFUSED", "root", root="link")
        self.refused("REFUSED", "regression", regression="link/nightly")

        self.save([*ROWS, {**ROWS[1], "attempt": 0}])
        self.refused("REFUSED", "results.jsonl")
        self.save(ROWS)
        (self.source / "plan.json").write_text((self.source / "plan.json").read_text() + " ")
        self.refused("REFUSED", "plan.json")
        (self.source / "plan.json").unlink()
        self.refused("INCOMPLETE", "plan.json")
        opened = self.ok("results.open", path=self.path)
        self.assertFalse([row for row in self.all_items(opened["runId"], "regression") if "repeatable" in row])

    def ran(self, place, record, *, name="run.json"):
        """What the runner of the UVM template leaves beside the log of an attempt."""
        out = self.source / "runs" / place / "out"
        out.mkdir(parents=True, exist_ok=True)
        if record is not None:
            write_json(out / name, {"schema": "kirimasim-uvm-template.run/1", "test": "order", "seed": 7, **record})
        return "runs/" + place

    def test_a_rerun_of_the_uvm_template_keeps_the_options_of_its_regression(self):
        random = {"uvm": "kirima", "sync_random": True}
        rows = [attempt("order", 7, "fail", directory=self.ran("a", random)), attempt("order", 23, "timeout", directory=self.ran("b", None))]
        self.save(rows, master_seed=99)
        with patch.dict(os.environ, {"DV_UVM": "other", "DV_SYNC_RANDOM": "0"}):
            job, plan, ref = self.prepare()
            wanted = {"DV_UVM": "kirima", "DV_SYNC_RANDOM": "1", "DV_SYNC_MASTER_SEED": "99"}
            self.assertEqual(plan["environment"], wanted)
            end = self.run_to_end(job, ref)
        self.assertEqual((end["state"], end["exitCode"]), ("finished", 1))
        told = json.loads((self.root / plan["output"] / "regression/runs/order/7/attempt-1/out/run.json").read_text())
        self.assertEqual((told["uvm"], told["sync_random"], told["master"]), ("kirima", True, "99"))
        record = self.ok("results.open", path=plan["output"])
        self.assertEqual((record["environment"], "inputMismatch" in record), (wanted, False))
        # Repeated in turn, only the master seed is gone, because kirimasim-regress records none for a rerun.
        _, second, _ = self.prepare(regression=plan["output"] + "/regression", resultsSha256=end["attemptsSha256"])
        self.assertEqual(second["environment"], {"DV_UVM": "kirima", "DV_SYNC_RANDOM": "1"})

        folder = self.root / plan["output"]
        request, completion = (json.loads((folder / name).read_text()) for name in ("request.json", "completion.json"))
        for environment in ({"PATH": "/evil"}, {"DV_UVM": "a b"}, {"DV_SYNC_RANDOM": 1}, {"DV_SYNC_MASTER_SEED": "-1"}, ["DV_UVM"], None):
            with self.subTest(environment=environment):
                write_json(folder / "request.json", {**request, "environment": environment})
                write_json(folder / "completion.json", {**completion, "requestSha256": sha(folder / "request.json")})
                self.assertEqual(self.call("results.open", path=plan["output"])["error"]["field"], "environment")

    def test_the_options_of_a_regression_come_from_the_record_of_a_simulation(self):
        def options(*rows, **changes):
            self.save(list(rows), **changes)
            return self.prepare()[1].get("environment")

        plain = {"uvm": "accellera", "sync_random": False}
        stopped = attempt("order", 7, "timeout", directory=self.ran("stopped", None))
        self.assertIsNone(options(stopped), "nothing tells the options")
        self.assertIsNone(options(attempt("order", 7, "fail")), "no directory")
        # Another test of the regression had the same options. A job of several tests has a directory for each.
        inner = attempt("wrap", 1, "pass", directory=self.ran("several", plain, name="t_first/run.json"))
        self.assertEqual(options(stopped, inner, master_seed=5), {"DV_UVM": "accellera", "DV_SYNC_RANDOM": "0"})
        own = attempt("order", 9, "fail", directory=self.ran("own", {"uvm": "kirima-fix", "sync_random": True}))
        self.assertEqual(options(inner, own), {"DV_UVM": "kirima-fix", "DV_SYNC_RANDOM": "1"}, "the attempts of the test come first")
        self.assertIsNone(options(attempt("order", 7, "fail", directory=self.ran("old", {}))), "a template without the options")
        self.assertIsNone(options(attempt("order", 7, "fail", directory=self.ran("other", {**plain, "schema": "other/1"}))))
        # What another runner leaves there is no reason to refuse the rerun.
        broken = self.source / self.ran("broken", None)
        for write in (lambda: (broken / "out/run.json").write_text("{"), lambda: (broken / "out/run.json").write_text("[1]"),
                      lambda: (shutil.rmtree(broken / "out"), (broken / "out").symlink_to(self.root.parent))):
            write()
            self.assertIsNone(options(attempt("order", 7, "fail", directory="runs/broken")))
            self.assertEqual(options(attempt("order", 7, "fail", directory="runs/broken"), own), {"DV_UVM": "kirima-fix", "DV_SYNC_RANDOM": "1"})
        for record in ({"uvm": "kirima"}, {"uvm": "kirima", "sync_random": "yes"}, {**plain, "uvm": "$(x)"}, {**plain, "uvm": 1}):
            with self.subTest(record=record):
                self.save([attempt("order", 7, "fail", directory=self.ran("bad", record))])
                self.refused("INVALID_INPUT")

    def test_a_changed_record_of_the_simulation_needs_a_new_confirmation(self):
        self.save([attempt("order", 7, "fail", directory=self.ran("a", {"uvm": "kirima", "sync_random": False}))])
        job, _, ref = self.prepare()
        self.ran("a", {"uvm": "accellera", "sync_random": False})
        with self.assertRaises(ReaderError) as raised:
            job.start(ref)
        self.assertEqual(raised.exception.code, "STALE_REFERENCE")

    def test_a_changed_regression_needs_a_new_confirmation(self):
        job, _, ref = self.prepare()
        with open(self.source / "results.jsonl", "a", encoding="utf-8") as lines:
            lines.write(json.dumps(attempt("order", 99, "fail")) + "\n")
        with self.assertRaises(ReaderError) as raised:
            job.start(ref)
        self.assertEqual(raised.exception.code, "STALE_REFERENCE")
        self.assertFalse((self.root / "runs").exists())

    def test_other_attempts_or_none_are_never_linked_to_the_run(self):
        (self.project / "other").touch()
        job, plan, ref = self.prepare()
        end = self.run_to_end(job, ref)
        self.assertTrue(end["inputMismatch"])
        self.assertNotIn("result", end)
        self.assertNotIn("artifact", self.ok("results.open", path=plan["output"]))
        (self.project / "other").unlink()
        (self.project / "refuse").touch()
        job, plan, ref = self.prepare()
        end = self.run_to_end(job, ref)
        self.assertEqual((end["state"], end.get("result"), end.get("inputMismatch")), ("finished", None, None))

    def test_a_saved_record_must_describe_the_command_that_it_names(self):
        job, plan, ref = self.prepare()
        self.run_to_end(job, ref)
        folder = self.root / plan["output"]
        request = json.loads((folder / "request.json").read_text())
        completion = json.loads((folder / "completion.json").read_text())

        def rewrite(**changes):
            write_json(folder / "request.json", {**request, **changes})
            write_json(folder / "completion.json", {**completion, "requestSha256": sha(folder / "request.json")})

        rewrite(args=[*request["args"], "--allow-known"])
        opened = self.ok("results.open", path=plan["output"])
        self.assertTrue(opened["inputMismatch"])
        self.assertNotIn("artifact", opened)
        for changes in ({"test": "--list"}, {"seeds": []}, {"seeds": [7]}, {"regression": "../other"}, {"root": "/"},
                        {"inputs": {}}, {"result": plan["output"] + "/result.json"}):
            with self.subTest(changes=changes):
                rewrite(**changes)
                self.assertIn("error", self.call("results.open", path=plan["output"]))
        # The attempts beside the summary belong to the record too.
        rewrite()
        lines = folder / "regression/results.jsonl"
        lines.write_text(lines.read_text().replace("exit code 1", "exit code 2"), encoding="utf-8")
        record = self.ok("results.open", path=plan["output"])
        self.fails("STALE_REFERENCE", "results.open", path=plan["result"], fromExecution=record["runId"])

    def test_only_a_failure_offers_the_rerun_and_only_a_root_of_this_folder_is_named(self):
        opened = self.ok("results.open", path=self.path)
        self.assertEqual((opened["root"], opened["result"]["path"]), ("検証 project", self.path + "/regression.json"))
        offered = [(row["test"], row["seed"], row["attempt"]) for row in self.all_items(opened["runId"], "regression")
                   if row.get("repeatable")]
        self.assertEqual(offered, [("order", "7", "1"), ("order", "23", "1"), ("order", "7", "2"), ("wrap", None, "1")])
        for place in (str(self.root.parent.resolve()), "nightly", str(self.project.resolve() / "gone"), 7, "/bad\0"):
            self.save(ROWS, places={"root": place})
            self.assertNotIn("root", self.ok("results.open", path=self.path), place)
        self.save(ROWS, places=None)
        self.assertNotIn("root", self.ok("results.open", path=self.path))

    def test_coverage_judgements_of_the_uvm_template_are_not_offered(self):
        whole = self.project / "whole"
        for part in ("sim", "evidence"):
            shutil.copytree(self.source, whole / part)
        part = {"tags": [], "start": "x", "end": "x", "jobs": 6, "results": {}}
        write_json(whole / "summary.json", {
            "schema": "kirimasim-uvm-template.regression/1", "run": "whole", "date": "x", "tools": {}, "master_seed": None,
            "source": {"commit": None, "changed": None}, "partial": False, "items": {}, "parts": {"sim": part, "evidence": part}})
        opened = self.ok("results.open", path="検証 project/whole")
        self.assertEqual({row["part"] for row in self.all_items(opened["runId"], "regression") if row.get("repeatable")}, {"sim"})
        self.assertEqual(opened["parts"][0]["root"], "検証 project")


if __name__ == "__main__":
    unittest.main()
