"""RUN-01 to RUN-03 and SPICE-05: batch runs of kirimaspice through a stand-in, in isolated run folders."""

import json
import os
import shutil
import time
import unittest

from support import ROOT, ReaderCase, sha
from kirimasim_reader import execution
from kirimasim_reader.errors import ReaderError
from kirimasim_reader.execution import Execution, TERMINAL
from kirimasim_reader.paths import Root
from kirimasim_reader.server import Service

NETLIST = """RC filter
.include ../lib/parts.inc
V1 in 0 1
X1 in out rc
.tran 1u 1m
.ac dec 5 1 1k
.end
"""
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

    def record(self, plan):
        return self.reader.open({"path": plan["output"]})

    def test_a_run_starts_in_its_own_folder_and_names_what_it_read_and_wrote(self):
        plan, end, folder = self.run_it(NETLIST.replace(".end", "* write\n.end"))
        self.assertEqual(plan["cwd"], str(folder.resolve()))
        self.assertEqual(plan["args"], ["--log-level=warning", "--raw-binary-out=waves.raw", "-o", "waves.ssf", "../../deck/top one.sp"])
        self.assertEqual((end["state"], end["exitCode"], end["version"], end["sourcesVerified"]), ("finished", 0, "0.0.0", True))
        self.assertEqual(end["waves"], {name: sha(folder / name) for name in ("waves.raw", "waves_ac.csv")})
        self.assertEqual(end["inputFiles"], {"deck/top one.sp": sha(self.netlist), "lib/parts.inc": sha(self.project / "lib/parts.inc")})
        self.assertNotIn("result", end)
        self.assertEqual(sorted(p.name for p in self.project.iterdir()), ["deck", "lib", "runs"], "nothing beside the folder of the run")
        self.assertEqual(sorted(p.name for p in folder.iterdir()),
                         ["completion.json", "extra.raw", "request.json", "stderr.log", "stdout.log", "waves.raw", "waves_ac.csv"])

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

    def test_a_stop_leaves_no_waveform_and_a_stop_before_the_start_no_process(self):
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

    def test_a_record_that_does_not_fit_is_refused_or_shows_no_waveform(self):
        plan, _, folder = self.run_it()
        request, completion = folder / "request.json", folder / "completion.json"
        good = request.read_text(), completion.read_text()
        def change(where, **fields):
            for file, text in zip((request, completion), good, strict=True):
                file.write_text(text)
            where.write_text(json.dumps({**json.loads(where.read_text()), **fields}))
            if where is request:
                completion.write_text(json.dumps({**json.loads(good[1]), "requestSha256": sha(request)}))
        change(request, args=["--raw-binary-out=../x"])
        opened = self.record(plan)
        self.assertEqual((opened["inputMismatch"], "waves" in opened), (True, False))
        for where, fields in ((completion, {"waves": {"../waves.raw": "0" * 64}}), (completion, {"waves": {"waves.raw": "x"}}), (completion, {"waves": {"request.json": "0" * 64}}),
                              (completion, {"inputFiles": {"../x": "0" * 64}}), (completion, {"inputFiles": ["x"]}), (request, {"netlist": "../top.sp"}), (request, {"sources": {}}),
                              (request, {"result": plan["output"] + "/other.raw"}), (completion, {"state": "cancelled", "stopReason": "requested"})):
            with self.subTest(fields=fields):
                change(where, **fields)
                with self.assertRaises(ReaderError):
                    self.record(plan)


if __name__ == "__main__":
    unittest.main()
