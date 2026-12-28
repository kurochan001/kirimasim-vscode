"""RUN-01 to RUN-03 and SPICE-05 to SPICE-09: runs of kirimaspice through a stand-in, in isolated run folders."""

import io
import json
import os
import shutil
import time
import unittest

from support import ROOT, ReaderCase, sha
from kirimasim_reader import execution, spice_control
from kirimasim_reader.errors import ReaderError
from kirimasim_reader.execution import Execution, TERMINAL
from kirimasim_reader.paths import Root
from kirimasim_reader.server import Service
from kirimasim_reader.waves import Waves

NETLIST = """RC filter
.include ../lib/parts.inc
V1 in 0 1
X1 in out rc
.tran 1u 1m
.ac dec 5 1 1k
.end
"""
CONTROL = "--control=stdio"
PARTS = ".subckt rc a b\nR1 a b 1k\nC1 b 0 1u\n.ends\n"


@unittest.skipUnless(os.name == "posix", "POSIX process groups")
class SpiceRunTests(ReaderCase):
    def setUp(self):
        super().setUp()
        self.project = self.root / "検証 project"
        (self.project / "deck").mkdir(parents=True)
        (self.project / "lib").mkdir()
        self.netlist = self.project / "deck/top one.sp"
        self.netlist.write_text(NETLIST)
        (self.project / "lib/parts.inc").write_text(PARTS)
        self.binary = self.root / "kirimaspice"
        shutil.copy(ROOT / "test/fixtures/fake_kirimaspice.py", self.binary)
        self.binary.chmod(0o700)
        self.jobs = []
        self.reader = Service(Root(str(self.project)), max_frame_bytes=self.max_frame_bytes, max_json_depth=64)

    def tearDown(self):
        for job in self.jobs:
            job.close()
        super().tearDown()

    def job(self, **changes):
        job = Execution(Root(str(self.project)), str(self.binary))
        self.jobs.append(job)
        return job, job.preview({"kind": "spice", "netlist": "deck/top one.sp", "timeoutSeconds": 30, **changes})

    def end(self, job, plan, seconds=20):
        end = time.monotonic() + seconds
        while (state := job.status({"runId": plan["runId"]}))["state"] not in TERMINAL:
            self.assertLess(time.monotonic(), end)
            time.sleep(0.02)
        return state

    def run_it(self, text=NETLIST):
        self.netlist.write_text(text)
        job, plan = self.job()
        job.start({"runId": plan["runId"]})
        return plan, self.end(job, plan), self.project / plan["output"]

    def old_program(self):
        """One without ``--control``, as releases up to 0.0.4"""
        self.binary.write_text(self.binary.read_text().replace("  --control stdio             Take requests", ""))

    def record(self, plan):
        return self.reader.open({"path": plan["output"]})

    def test_a_run_starts_in_its_own_folder_and_names_what_it_read_and_wrote(self):
        plan, end, folder = self.run_it(NETLIST.replace(".end", "* write\n.end"))
        self.assertEqual(plan["cwd"], str(folder.resolve()))
        self.assertEqual(plan["args"], [CONTROL, "--log-level=warning", "--raw-binary-out=waves.raw", "-o", "waves.ssf", "--result=kirimaspice.json", "../../deck/top one.sp"])
        self.assertEqual((end["state"], end["exitCode"], end["version"], end["sourcesVerified"]), ("finished", 0, "0.0.0", True))
        self.assertEqual(end["waves"], {name: sha(folder / name) for name in ("waves.raw", "waves_ac.csv")})
        self.assertEqual(end["inputFiles"], {"deck/top one.sp": sha(self.netlist), "lib/parts.inc": sha(self.project / "lib/parts.inc")})
        self.assertEqual({k: end["control"][k] for k in ("state", "reason", "points", "stop")}, {"state": "ended", "reason": "end", "points": 5, "stop": 4e-3})
        self.assertEqual((folder / "stdout.log").read_text(), "results on standard output\n")
        self.assertNotIn("result", end)
        self.assertEqual(sorted(p.name for p in self.project.iterdir()), ["deck", "lib", "runs"], "nothing beside the folder of the run")
        self.assertEqual(sorted(p.name for p in folder.iterdir()),
                         ["completion.json", "extra.raw", "kirimaspice.json", "request.json", "stderr.log", "stdout.log", "waves.raw", "waves_ac.csv"])

        opened = self.record(plan)
        self.assertEqual((opened["kind"], opened["operation"], opened["netlist"], opened["state"], opened["recordedExitCode"]),
                         ("execution", "spice", "deck/top one.sp", "finished", 0))
        self.assertEqual(opened["waves"], [{"path": f"{plan['output']}/{name}", "sha256": digest} for name, digest in end["waves"].items()])
        self.assertEqual({f["path"]: f["sha256"] for f in opened["inputFiles"]}, end["inputFiles"])
        self.assertEqual([(s["name"], s["verified"]) for s in opened["streams"]], [("stdout.log", True), ("stderr.log", True)])
        self.assertEqual((opened["warnings"], opened.get("inputMismatch"), "artifact" in opened), ([], None, False))

    def test_a_library_outside_the_folder_is_named_by_its_path(self):
        outside = self.root / "outside.inc"
        outside.write_text(PARTS)
        _, end, _ = self.run_it(NETLIST.replace("../lib/parts.inc", str(outside)))
        self.assertEqual((end["inputFiles"][str(outside.resolve())], end["sourcesVerified"]), (sha(outside), True))

    def test_a_netlist_that_changes_during_the_run_is_noticed(self):
        _, end, _ = self.run_it(NETLIST.replace(".end", "* change\n.end"))
        self.assertEqual((end["state"], end["sourcesVerified"], sorted(end["waves"])), ("finished", False, ["waves.raw", "waves_ac.csv"]))

    def test_a_run_without_waveforms_and_failed_runs_keep_their_logs(self):
        for text, code, waves, log in ((NETLIST.replace(".tran 1u 1m\n.ac dec 5 1 1k\n", ""), 0, [], "stdout.log"),
                                       (NETLIST.replace(".end", "* fail\n.end"), 1, ["waves.raw", "waves_ac.csv"], "stderr.log"),
                                       (NETLIST.replace("V1", "Q1"), 2, [], "stderr.log")):
            with self.subTest(code=code):
                plan, end, folder = self.run_it(text)
                self.assertEqual((end["state"], end["exitCode"], sorted(end["waves"])), ("finished", code, waves))
                self.assertTrue((folder / log).stat().st_size)
                self.assertEqual(self.record(plan)["recordedExitCode"], code)

    def test_an_older_program_runs_without_requests(self):
        self.old_program()
        plan, end, folder = self.run_it()
        self.assertEqual((end["exitCode"], end["controlRefused"], "control" in end, sorted(end["waves"])), (0, True, False, ["waves.raw", "waves_ac.csv"]))
        opened = self.record(plan)
        self.assertEqual((opened["controlRefused"], "inputMismatch" in opened, len(opened["waves"])), (True, False, 2))
        job, plan = self.job()
        job.start({"runId": plan["runId"], "paused": True})
        end = self.end(job, plan)
        self.assertEqual((end["state"], end["controlRefused"], end.get("exitCode"), "waves" in end), ("failedToStart", True, None, False))
        self.assertEqual(sorted(p.name for p in (self.project / plan["output"]).iterdir()), ["completion.json", "request.json"])
        self.assertTrue(self.record(plan)["controlRefused"])
        with self.assertRaises(ReaderError):
            job.request({"runId": plan["runId"], "method": "pause"})

    def test_a_stop_of_an_older_program_leaves_no_waveform_and_a_stop_before_the_start_no_process(self):
        self.old_program()
        self.netlist.write_text(NETLIST.replace(".end", "* hold\n.end"))
        job, plan = self.job()
        job.start({"runId": plan["runId"]})
        while job.status({"runId": plan["runId"]})["state"] != "running":
            time.sleep(0.02)
        job.cancel({"runId": plan["runId"]})
        end = self.end(job, plan)
        self.assertEqual((end["state"], end["stopReason"], "waves" in end, "inputFiles" in end), ("cancelled", "requested", False, False))
        self.assertEqual(self.record(plan)["state"], "cancelled")

        job, plan = self.job()
        original = execution.spice_run.inputs
        def stop_first(*args):
            job.cancel({"runId": plan["runId"]})
            return original(*args)
        self.addCleanup(setattr, execution.spice_run, "inputs", original)
        execution.spice_run.inputs = stop_first
        job.start({"runId": plan["runId"]})
        end = self.end(job, plan)
        self.assertEqual((end["state"], end.get("cancelledBeforeLaunch"), end["exitCode"]), ("cancelled", True, None))
        self.assertEqual(sorted(p.name for p in (self.project / plan["output"]).iterdir()), ["completion.json", "request.json"])
        self.assertTrue(self.record(plan)["cancelledBeforeLaunch"])

    # Requests to a run (SPICE-06, SPICE-07; T46, T47, T51)

    def started(self, text=NETLIST, paused=True, **changes):
        self.netlist.write_text(text)
        job, plan = self.job(**changes)
        job.start({"runId": plan["runId"], "paused": paused})
        return job, plan

    def wait(self, job, plan, fits, seconds=20):
        end = time.monotonic() + seconds
        while not fits((snapshot := job.status({"runId": plan["runId"]})).get("control", {})):
            self.assertLess(time.monotonic(), end, snapshot)
            time.sleep(0.01)
        return snapshot["control"]

    def ask(self, job, plan, method, state="paused", **params):
        """A request, and the state after it"""
        answer = job.request({"runId": plan["runId"], "method": method, **({"params": params} if params else {})})
        self.assertGreater(answer["seq"], 0)
        return self.wait(job, plan, lambda c: c.get("state") == state)

    def points(self, plan, view):
        """The values that a reader finds in the file while the run stands still"""
        waves = Waves(Root(str(self.project)))
        self.addCleanup(waves.close)
        opened = waves.open({"paths": [plan["output"] + "/waves.raw"], "growing": {"plot": view["plot"], "points": view["points"]}})
        return [p["points"] for p in opened["plots"]]

    def test_a_run_pauses_and_goes_on(self):
        whole = self.run_it()
        job, plan = self.started()
        view = self.wait(job, plan, lambda c: c.get("state") == "paused")
        self.assertEqual({k: view.get(k) for k in ("reason", "analysis", "plot", "plots", "points", "time", "start", "stop")},
                         {"reason": "start", "analysis": "tran", "plot": 0, "plots": 1, "points": 1, "time": 0.0, "start": 0.0, "stop": 4e-3})
        self.assertEqual(self.points(plan, view), [1])
        # Twice in a row changes nothing.
        for _ in range(2):
            self.assertEqual(self.ask(job, plan, "pause")["points"], 1)
        view = self.ask(job, plan, "step", count=2)
        self.assertEqual((view["reason"], view["points"], view["time"]), ("step", 3, 2e-3))
        self.assertEqual(self.points(plan, view), [3])
        with self.assertRaisesRegex(ReaderError, "after the present time"):
            self.ask(job, plan, "run", until=1e-3)
        self.assertEqual(self.ask(job, plan, "pace", rate=2.5)["pace"], 2.5)
        self.assertNotIn("pace", self.ask(job, plan, "pace", rate=None))
        view = self.ask(job, plan, "run", until=3e-3)
        self.assertEqual((view["reason"], view["points"]), ("until", 4))
        self.ask(job, plan, "run", "ended")
        end = self.end(job, plan)
        self.assertEqual((end["state"], end["exitCode"], end["control"]["points"]), ("finished", 0, 5))
        self.assertEqual(end["waves"], whole[1]["waves"], "the same files as without a pause")
        with self.assertRaisesRegex(ReaderError, "ended"):
            self.ask(job, plan, "pause")
        self.assertEqual(self.record(plan)["control"], end["control"])

    def test_a_stop_keeps_the_points(self):
        job, plan = self.started()
        self.wait(job, plan, lambda c: c.get("state") == "paused")
        self.ask(job, plan, "step")
        job.cancel({"runId": plan["runId"]})
        with self.assertRaises(ReaderError):
            job.request({"runId": plan["runId"], "method": "run"})
        end = self.end(job, plan)
        self.assertEqual((end["state"], end["stopReason"], end["exitCode"], sorted(end["waves"]), end["sourcesVerified"]),
                         ("cancelled", "requested", 0, ["waves.raw"], True))
        self.assertEqual({k: end["control"][k] for k in ("state", "reason", "points")}, {"state": "ended", "reason": "request", "points": 2})
        opened = self.record(plan)
        self.assertEqual((opened["state"], opened["control"], [w["path"] for w in opened["waves"]]), ("cancelled", end["control"], [plan["result"]]))
        waves = Waves(Root(str(self.project)))
        self.addCleanup(waves.close)
        self.assertEqual([(p["points"], "promised" in p) for p in waves.open({"paths": [plan["result"]]})["plots"]], [(2, False)])

    def test_a_long_step_delays_a_pause_and_does_not_prevent_a_stop(self):
        self.addCleanup(setattr, spice_control, "ANSWER_SECONDS", spice_control.ANSWER_SECONDS)
        self.addCleanup(setattr, execution, "FINISH_GRACE", execution.FINISH_GRACE)
        spice_control.ANSWER_SECONDS = execution.FINISH_GRACE = 0.2
        for mark, code in (("* hold", 0), ("* hold deaf", -9)):
            with self.subTest(mark):
                job, plan = self.started(NETLIST.replace(".end", mark.replace("hold ", "hold\n* ") + "\n.end"), paused=False)
                self.wait(job, plan, lambda c: c.get("points") == 2)
                begin = time.monotonic()
                job.request({"runId": plan["runId"], "method": "pause"})
                self.assertLess(time.monotonic() - begin, 5)
                if not code:
                    self.assertEqual(self.wait(job, plan, lambda c: c["state"] == "pausing")["points"], 2)
                job.cancel({"runId": plan["runId"]})
                end = self.end(job, plan)
                self.assertEqual((end["state"], end["exitCode"], end["control"]["points"], sorted(end["waves"])), ("cancelled", code, 2, ["waves.raw"]))
                self.assertEqual(self.points(plan, end["control"]), [2])
                self.assertEqual(self.record(plan)["control"], end["control"])

    def test_the_run_ends_with_its_connection(self):
        job, plan = self.started()
        self.wait(job, plan, lambda c: c.get("state") == "paused")
        self.ask(job, plan, "step")
        job.close()
        opened = self.record(plan)
        self.assertEqual((opened["state"], opened["control"]["points"], opened["recordedExitCode"], len(opened["waves"])), ("cancelled", 2, 0, 1))

    def test_a_pause_does_not_count_towards_the_time_limit(self):
        job, plan = self.started(timeoutSeconds=1)
        self.wait(job, plan, lambda c: c.get("state") == "paused")
        time.sleep(1.3)
        self.ask(job, plan, "run", "ended")
        self.assertEqual(self.end(job, plan)["state"], "finished")
        job, plan = self.started(NETLIST.replace(".end", "* hold\n.end"), paused=False, timeoutSeconds=1)
        end = self.end(job, plan)
        self.assertEqual((end["state"], end["stopReason"], end["control"]["points"], len(end["waves"])), ("cancelled", "timeout", 2, 1))

    def test_requests_of_the_wrong_form_do_not_reach_the_program(self):
        job, plan = self.started()
        self.wait(job, plan, lambda c: c.get("state") == "paused")
        run = {"runId": plan["runId"]}
        for wrong in ({}, {"method": "finish"}, {"method": "set", "params": {"RELTOL": 1}}, {"method": "set"}, {"method": "set", "params": {"settings": {"RELTOL": None}}}, {"method": "run", "params": {"count": 1}}, {"method": "run", "params": {"until": "1m"}},
                      {"method": "run", "params": {"until": -1}}, {"method": "run", "params": {"until": True}}, {"method": "step", "params": {"count": 0}},
                      {"method": "step", "params": {"count": 1.5}}, {"method": "pace"}, {"method": "pace", "params": {"rate": 0}}, {"method": "pause", "params": []},
                      {"method": "pause", "more": 1}):
            with self.subTest(wrong=wrong), self.assertRaises(ReaderError) as caught:
                job.request({**run, **wrong})
            self.assertEqual(caught.exception.code, "INVALID_INPUT")
        with self.assertRaises(ReaderError):
            job.request({"runId": "0" * 32, "method": "pause"})
        self.assertEqual(job.status(run)["control"]["points"], 1)

    def test_settings_change_during_a_run_and_are_recorded(self):
        job, plan = self.started()
        run = {"runId": plan["runId"]}
        self.wait(job, plan, lambda c: c.get("state") == "paused")
        present = job.present_settings({**run, "elements": ["V1"]})
        self.assertEqual((present["settings"]["METHOD"], present["types"]["METHOD"], present["types"]["TSTOP"], present["settings"]["ITL5"], present["elements"]["V1"]),
                         ("auto", {"type": "word", "values": ["auto", "trap", "gear2"]}, {"type": "number", "unit": "s"}, None, 1.0))
        self.assertEqual(job.present_settings(run)["elements"], {})
        self.ask(job, plan, "step")
        first = self.ask(job, plan, "set", settings={"METHOD": "gear2", "RELTOL": 1e-4}, elements={"V1": 2.5})["changes"]
        self.assertEqual(first, [{"plot": 0, "time": 1e-3, "points": 2, "restart": True, "values": [
            {"setting": "METHOD", "old": "auto", "new": "gear2"}, {"setting": "RELTOL", "old": 1e-3, "new": 1e-4}, {"element": "V1", "old": 1.0, "new": 2.5}]}])
        self.assertEqual(self.ask(job, plan, "set", settings={"METHOD": "gear2"})["changes"], first, "the present value changes nothing")
        for wrong in ({"settings": {"RELTOL": 1e-5, "METHOD": "heun"}}, {"settings": {"GMIN": 1e-9}}, {"elements": {"V1": 3, "V9": 1}}):
            with self.subTest(wrong=wrong), self.assertRaises(ReaderError) as caught:
                self.ask(job, plan, "set", **wrong)
            self.assertEqual(caught.exception.code, "REFUSED")
        self.assertEqual(job.present_settings({**run, "elements": ["V1"]})["settings"]["RELTOL"], 1e-4)
        self.ask(job, plan, "step")
        view = self.ask(job, plan, "set", settings={"ITL5": 0, "ADAPTIVE_STEP": True, "TSTOP": 8e-3})
        second = view["changes"]
        self.assertEqual(view["stop"], 8e-3, "the panel makes room for the points")
        self.assertEqual((len(second), second[0], second[1]["time"], second[1]["restart"]), (2, first[0], 2e-3, False))
        self.assertEqual(self.lines(plan), second, "on the disk while it runs")
        self.ask(job, plan, "run", "ended")
        end = self.end(job, plan)
        self.assertEqual((end["exitCode"], end["control"]["changes"], self.lines(plan)), (0, second, second))
        self.assertEqual(self.record(plan)["control"], end["control"])
        with self.assertRaises(ReaderError):
            job.present_settings(run)
        # Without a change there is no such file.
        plan, end, folder = self.run_it()
        self.assertEqual(("changes" in end["control"], (folder / "changes.jsonl").exists()), (False, False))

    def lines(self, plan):
        return [json.loads(line) for line in (self.project / plan["output"] / "changes.jsonl").read_text().splitlines()]

    def test_the_answer_to_a_change_can_come_late(self):
        self.addCleanup(setattr, spice_control, "ANSWER_SECONDS", spice_control.ANSWER_SECONDS)
        spice_control.ANSWER_SECONDS = 0.01
        sent, notes = io.BytesIO(), []
        control = spice_control.Control(sent, True, lambda: None, notes.append)
        for number, answer in enumerate(({"result": {"state": "running", "changes": [{"setting": "RELTOL", "old": 1e-3, "new": 1e-4}], "restart": False, "time": 1, "points": 7}},
                                         {"error": {"code": "INVALID_PARAMS", "message": "TSTOP must be after 2 s"}}), 1):
            self.assertIsNone(control.ask("set", {"settings": {"RELTOL": 1e-4}}))
            self.assertNotIn("refused", control.view)
            control.receive(json.dumps({"id": number, **answer}).encode() + b"\n")
        self.assertEqual((control.view["refused"], control.view["changes"], len(notes), control.waiting, control.sets), ("TSTOP must be after 2 s", notes, 1, {}, set()))
        # An answer of the wrong form is no change.
        control.ask("set", {"settings": {"RELTOL": 1e-5}})
        self.assertTrue(control.receive(b'{"id":3,"result":{"changes":[{"setting":"x","old":1,"new":2}],"restart":true,"time":1,"points":7}}\n'))
        self.assertEqual(len(notes), 1)

    def test_a_run_can_start_with_other_values(self):
        self.netlist.write_text(NETLIST)
        given = {"settings": {"METHOD": "gear2", "RELTOL": 1e-05, "ADAPTIVE_STEP": True}, "elements": {"V1": 2}}
        job, plan = self.job(set=given)
        self.assertEqual(plan["args"][-5:], ["--set=METHOD=gear2", "--set=RELTOL=1e-05", "--set=ADAPTIVE_STEP=1", "--set=V1=2", "../../deck/top one.sp"])
        job.start({"runId": plan["runId"], "paused": True})
        self.wait(job, plan, lambda c: c.get("state") == "paused")
        present = job.present_settings({"runId": plan["runId"], "elements": ["V1"]})
        self.assertEqual((present["settings"]["METHOD"], present["settings"]["ADAPTIVE_STEP"], present["elements"]), ("gear2", True, {"V1": 2}))
        self.ask(job, plan, "run", "ended")
        self.end(job, plan)
        opened = self.record(plan)
        self.assertEqual((opened["set"], "inputMismatch" in opened, "changes" in opened["control"]), (given, False, False))
        request = self.project / plan["output"] / "request.json"
        completion = self.project / plan["output"] / "completion.json"
        kept = json.loads(request.read_text())
        for other, refused in ({"set": {"settings": {"METHOD": "trap"}}}, False), ({"set": {"settings": {"method": "trap"}}}, True):
            request.write_text(json.dumps(kept | other))
            completion.write_text(json.dumps(json.loads(completion.read_text()) | {"requestSha256": sha(request)}))
            if refused:
                with self.assertRaises(ReaderError):
                    self.record(plan)
            else:
                self.assertTrue(self.record(plan)["inputMismatch"], "the arguments are not those of these values")
        # A program that does not know them must not run without them.
        self.binary.write_text(self.binary.read_text().replace("  --set NAME=VALUE", "  --other"))
        job, plan = self.job(set=given)
        job.start({"runId": plan["runId"]})
        end = self.end(job, plan)
        self.assertEqual((end["state"], end["controlRefused"], "waves" in end), ("failedToStart", True, False))
        for wrong in ({}, [], {"settings": {"RELTOL": None}}, {"settings": {"reltol": 1}}, {"settings": {"A B": 1}}, {"elements": {"V1": "2"}}, {"elements": {"V 1": 2}}, {"elements": {"V1=3 --x": 2}},
                      {"elements": {"V1": True}}, {"settings": {"METHOD": "x" * 65}}, {"values": {"V1": 1}}, {"elements": {f"V{i}": 1 for i in range(101)}}):
            with self.subTest(wrong=wrong), self.assertRaises(ReaderError) as caught:
                self.job(set=wrong)
            self.assertEqual(caught.exception.code, "INVALID_INPUT")

    def test_messages_of_the_wrong_form_are_only_logged(self):
        changes = []
        control = spice_control.Control(io.BytesIO(), True, lambda: changes.append(control.view))
        good = b'{"event":"started","analysis":"tran","plot":0,"start":0,"stop":1}\n{"event":"progress","time":0.5,"points":3,"step":0.1}\n'
        # The pieces of a stream end anywhere.
        out = b"".join(control.receive(bytes([byte])) for byte in good)
        self.assertEqual((out, control.view), (b"", {"state": "pausing", "analysis": "tran", "plot": 0, "plots": 1, "start": 0, "stop": 1, "time": 0.5, "points": 3, "step": 0.1}))
        before, number = control.view, len(changes)
        wrong = [b"text", b"[1]", b'{"event":"progress","time":"soon"}', b'{"event":"progress","points":-1}', b'{"event":"progress","time":1e999}', b'{"event":"paused","reason":"tea"}',
                 b'{"event":"paused"}', b'{"event":"finished","reason":"until"}', b'{"event":1}', b'{"event":"output"}', b'{"event":"started","analysis":"tea"}', b"\xff", b'{"id":"x"}', b"{" * 300]
        for line in wrong:
            with self.subTest(line=line):
                self.assertEqual(control.receive(line + b"\n"), line + b"\n")
        self.assertEqual((control.view, len(changes)), (before, number))
        self.assertEqual(control.receive(b'{"event":"tea"}\n{"id":99,"result":{}}\n{"event":"output","text":"a\\nb"}\nrest'), b"a\nb")
        self.assertEqual((control.view, control.drain(), control.drain()), (before, b"rest", b""))
        self.assertEqual(len(control.receive(b"x" * (spice_control.MAX_LINE + 1))), spice_control.MAX_LINE + 2)

    def test_a_program_without_inspect_still_runs(self):
        self.binary.write_text(self.binary.read_text().replace('if sys.argv[1:-1] not in', 'if "inspect" in sys.argv or sys.argv[1:-1] not in'))
        plan, end, _ = self.run_it()
        self.assertEqual((end["exitCode"], "inputFiles" in end, "version" in end, "sourcesVerified" in end), (0, False, False, False))
        self.assertNotIn("inputFiles", self.record(plan))

    def test_only_a_netlist_of_the_folder_can_be_run(self):
        (self.project / "link.sp").symlink_to(self.netlist)
        (self.root / "outside.sp").write_text(NETLIST)
        for path, code in (("link.sp", "REFUSED"), ("../outside.sp", "REFUSED"), ("deck", "INVALID_INPUT"), ("none.sp", "INVALID_INPUT"), ("", "INVALID_INPUT")):
            with self.subTest(path=path), self.assertRaises(ReaderError) as caught:
                self.job(netlist=path)
            self.assertEqual(caught.exception.code, code)
        with self.assertRaises(ReaderError):
            self.job(args=["--help"])

    def test_the_measures_of_a_run_are_in_its_record(self):
        plan, end, folder = self.run_it(NETLIST.replace(".end", ".measure tran half 9.19e-07\n.measure ac none x\n.end"))
        file = folder / "kirimaspice.json"
        self.assertEqual(end["report"], sha(file))
        opened = self.record(plan)
        self.assertEqual(opened["measures"], [{"name": "half", "analysis": "tran", "value": 9.19e-07, "more": {"at": 1e-3}},
                                              {"name": "none", "analysis": "ac", "value": None, "error": "No crossing found matching criteria"}])
        self.assertEqual(("measuresTotal" in opened, "reportRefused" in opened), (False, False))

        # What the program can add for sweeps, and more of it than is shown
        completion = json.loads((folder / "completion.json").read_text())
        def told(measures, **fields):
            file.write_text(json.dumps({"schema": "kirimaspice.result/1", "measures": measures, **fields}))
            (folder / "completion.json").write_text(json.dumps({**completion, "report": sha(file)}))
            return self.record(plan)
        swept = {"name": "a", "analysis": "dc", "value": 1, "outer": {"name": "V2", "value": 2}, "step": {"name": "r", "value": 1e3}, "temperature": 85}
        self.assertEqual(told([swept])["measures"], [swept])
        opened = told([swept] * 1001)
        self.assertEqual((len(opened["measures"]), opened["measuresTotal"]), (1000, 1001))
        long = {"name": "測" * 300, "analysis": "x" * 50, "value": None, "error": "誤" * 600, "step": {"name": "測" * 300, "value": 1}}
        opened = told([long] * 1000)
        self.assertTrue(100 < len(opened["measures"]) < opened["measuresTotal"] == 1000)
        self.assertLess(len(json.dumps(opened, ensure_ascii=False).encode()), self.max_frame_bytes * 0.6, "the record still opens")

        # The run opens without the measures if their file is not as the run left it or is not understood.
        for opened in (told([], schema="kirimaspice.result/2"), told([swept | {"value": "1"}]), told([swept | {"value": True}]), told([{"name": "a"}]), told({}), told([swept | {"step": 1}])):
            self.assertEqual(("measures" in opened, "reportRefused" in opened, len(opened["waves"])), (False, True, 2))
        told([swept])
        file.write_text(file.read_text() + "\n")
        self.assertIn("has changed", self.record(plan)["reportRefused"])
        file.unlink()
        self.assertIn("reportRefused", self.record(plan))

    def test_operating_values_are_probes_and_the_raw_voltage_has_an_outer_v(self):
        text = "Transistor\n.model N NMOS\nM1 d g 0 0 N\n.op\n.end\n"
        self.netlist.write_text(text)
        signals = ["@m1[gm]", "@m1[vth]", "@m1[cgs]", "@x1.x2.q1[go]", "@z1[gds]", "@j2[cgd]"]
        job, plan = self.job(probe=signals)
        self.assertEqual(plan["args"][-7:-1], ["--probe=" + signal for signal in signals])
        job.start({"runId": plan["runId"]})
        self.assertEqual(self.end(job, plan)["exitCode"], 0)
        opened = self.record(plan)
        self.assertEqual(opened["probe"], signals)
        self.assertNotIn("inputMismatch", opened)
        waves = Waves(Root(str(self.project)))
        self.addCleanup(waves.close)
        waves.open({"paths": [plan["result"]]})
        self.assertEqual(waves.point({"plot": 0, "index": 0, "names": [*signals, "v(@m1[vth])"]})["found"], [0, 2, 6])
        self.assertEqual(self.netlist.read_text(), text)
        for name in ("@m1[bad]", "@q1[gds]", "@r1[gm]", "@m1[gm]\n", "@m1[gm] --set=a", "@m1[gm][1]",
                     "@j1[gmb]", "@x1..m1[gm]", "@m[gm]x", "@m1[vth]()", "@m" + "x" * 200 + "[gm]"):
            with self.subTest(name=name), self.assertRaises(ReaderError):
                self.job(probe=[name])

    def test_a_run_can_record_further_signals(self):
        job, plan = self.job(probe=["i(v1)", "i(x9.r1)"], set={"elements": {"V1": 2}})
        self.assertEqual(plan["args"][-4:], ["--set=V1=2", "--probe=i(v1)", "--probe=i(x9.r1)", "../../deck/top one.sp"])
        job.start({"runId": plan["runId"]})
        self.assertEqual(self.end(job, plan)["exitCode"], 0)
        opened = self.record(plan)
        self.assertEqual((opened["probe"], opened["set"], "inputMismatch" in opened, len(opened["waves"])), (["i(v1)", "i(x9.r1)"], {"elements": {"V1": 2}}, False, 2))
        self.assertIn(b"\ti(v1)\tcurrent", (self.project / plan["output"] / "waves.raw").read_bytes())
        for wrong in ([], ["i(v1)", "i(v1)"], ["r1"], ["i(a b)"], ["i(a)\n"], ["i()"], "i(v1)", [1], [f"i(r{i})" for i in range(65)]):
            with self.subTest(wrong=wrong), self.assertRaises(ReaderError):
                self.job(probe=wrong)
        # The record tells what the run was asked for.
        request = self.project / plan["output"] / "request.json"
        completion = request.with_name("completion.json")
        doc, ended = json.loads(request.read_text()), json.loads(completion.read_text())
        for change in ({"probe": ["i(v1)"]}, {"probe": ...}):
            request.write_text(json.dumps({k: v for k, v in {**doc, **change}.items() if v is not ...}))
            completion.write_text(json.dumps({**ended, "requestSha256": sha(request)}))
            self.assertTrue(self.record(plan)["inputMismatch"])
        # An older program would leave the signals out.
        self.binary.write_text(self.binary.read_text().replace("--probe SIGNAL", "--other SIGNAL"))
        job, plan = self.job(probe=["i(v1)"])
        job.start({"runId": plan["runId"]})
        end = self.end(job, plan)
        self.assertEqual((end["state"], end["controlRefused"]), ("failedToStart", True))

    def test_a_program_without_a_report_still_runs(self):
        self.binary.write_text(self.binary.read_text().replace("--result <file>", "--other <file>"))
        plan, end, folder = self.run_it(NETLIST.replace(".end", ".measure tran half 1\n.end"))
        self.assertEqual((end["exitCode"], end["control"]["reason"], "report" in end, (folder / "kirimaspice.json").exists()), (0, "end", False, False))
        opened = self.record(plan)
        self.assertEqual(("inputMismatch" in opened, "measures" in opened, "reportRefused" in opened, len(opened["waves"])), (False, False, False, 2))

    def test_records_from_before_the_report_still_open(self):
        plan, _, folder = self.run_it()
        request, completion = folder / "request.json", folder / "completion.json"
        doc, ended = json.loads(request.read_text()), json.loads(completion.read_text())
        ended.pop("report")
        for left_out, more in ((["--result=kirimaspice.json"], {}), (["--result=kirimaspice.json", CONTROL], {"control": ..., "controlRefused": True})):
            request.write_text(json.dumps({**doc, "args": [arg for arg in doc["args"] if arg not in left_out]}))
            completion.write_text(json.dumps({k: v for k, v in {**ended, **more, "requestSha256": sha(request)}.items() if v is not ...}))
            opened = self.record(plan)
            self.assertEqual(("inputMismatch" in opened, "measures" in opened, len(opened["waves"])), (False, False, 2))

    def test_a_record_that_does_not_fit_is_refused_or_shows_no_waveform(self):
        plan, _, folder = self.run_it()
        request, completion = folder / "request.json", folder / "completion.json"
        good = request.read_text(), completion.read_text()
        def change(where, **fields):
            for file, text in zip((request, completion), good, strict=True):
                file.write_text(text)
            where.write_text(json.dumps({k: v for k, v in {**json.loads(where.read_text()), **fields}.items() if v is not ...}))
            if where is request:
                completion.write_text(json.dumps({**json.loads(good[1]), "requestSha256": sha(request)}))
        change(request, args=["--raw-binary-out=../x"])
        opened = self.record(plan)
        self.assertEqual((opened["inputMismatch"], "waves" in opened), (True, False))
        for where, fields in ((completion, {"waves": {"../waves.raw": "0" * 64}}), (completion, {"waves": {"waves.raw": "x"}}), (completion, {"waves": {"request.json": "0" * 64}}), (completion, {"report": "x"}), (completion, {"report": None}),
                              (completion, {"inputFiles": {"../x": "0" * 64}}), (completion, {"inputFiles": ["x"]}), (request, {"netlist": "../top.sp"}), (request, {"sources": {}}),
                              (request, {"result": plan["output"] + "/other.raw"}), (completion, {"control": {}}), (completion, {"control": {"state": "ended"}}), (completion, {"control": {"state": "ended", "reason": "end", "points": "5"}}),
                              (completion, {"controlRefused": True}), (completion, {"controlRefused": False}),
                              (completion, {"state": "cancelled", "stopReason": "requested", "control": ...})):
            with self.subTest(fields=fields):
                change(where, **fields)
                with self.assertRaises(ReaderError):
                    self.record(plan)


if __name__ == "__main__":
    unittest.main()
