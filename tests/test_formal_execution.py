"""IO-03, RUN-01–03. Only explicit fresh runs of a single checker at a time."""

import json
import os
import shutil
import time
import unittest
from unittest.mock import patch

from support import ReaderCase, ROOT, sha, write_json
from kirimasim_reader.errors import ReaderError
from kirimasim_reader.execution import Execution, TERMINAL


@unittest.skipUnless(os.name == "posix", "POSIX process groups")
class FormalExecutionTests(ReaderCase):
    def setUp(self):
        super().setUp()
        self.native = self.root / "kirimasim-formal-native"
        self.fork = self.root / "kirimasim-formal"
        self.companion = self.root / "informal"
        for tool in (self.native, self.fork, self.companion):
            shutil.copyfile(ROOT / "test/fixtures/fake_formal.py", tool)
            tool.chmod(0o700)
        self.dut = self.root / "-gate 例; $dut.sv"
        shutil.copyfile(ROOT / "test/fixtures/unr/gate.sv", self.dut)
        self.params = dict(kind="formal", backend="native", top="gate", depth=3, sources=[self.dut.name])

    def preview(self, backend="native", depth=3):
        binary = self.native if backend == "native" else self.fork
        job = Execution(self.service.root, str(binary))
        self.addCleanup(job.close)
        return job, job.preview(self.params | {"backend": backend, "depth": depth})

    def launch(self, job, plan):
        ref = {"runId": plan["runId"]}
        job.start(ref)
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            status = job.status(ref)
            if status["state"] in TERMINAL:
                self.assertEqual(status["state"], "finished")
                return status
            time.sleep(0.025)
        self.fail("formal worker timed out")

    def test_both_methods_keep_distinct_locations_and_evidence(self):
        paths = []
        for backend, depth in (("native", 2), ("informal", 256)):
            job, plan = self.preview(backend, depth)
            folder = self.root / plan["output"]
            self.assertFalse(folder.exists())
            self.assertEqual(plan["args"], ["gate", str(depth), "./" + self.dut.name, plan["output"] + "/" + backend])
            self.assertEqual(plan["sources"], {self.dut.name: sha(self.dut)})
            end = self.launch(job, plan)
            self.assertEqual(end["exitCode"], 0)
            self.assertNotIn("exitMismatch", end)
            opened = self.ok("results.open", path=end["result"])
            self.assertEqual(opened["result"]["sha256"], end["resultSha256"])
            self.assertEqual((opened["backend"], opened["depth"]), (backend, depth))
            detail = self.ok("results.detail", runId=opened["runId"], itemId="p1")
            self.assertIn("trace" if backend == "native" else "vcd", detail)
            record = json.loads((folder / "request.json").read_bytes())
            self.assertEqual(record["args"], plan["args"])
            paths.append(self.root / end["result"])
        self.assertNotEqual(paths[0].parent.parent, paths[1].parent.parent)
        self.assertTrue(all(p.is_file() for p in paths))

    def test_the_native_checker_can_examine_antecedents_too(self):
        job = Execution(self.service.root, str(self.native))
        self.addCleanup(job.close)
        self.assertNotIn("antecedents", job.preview(self.params | {"antecedents": False}))
        plan = job.preview(self.params | {"antecedents": True})
        self.assertEqual(plan["args"][3:], [plan["output"] + "/native", "--antecedents"])
        self.assertEqual(self.launch(job, plan)["exitCode"], 0)
        record = self.ok("results.open", path=plan["output"])
        self.assertNotIn("inputMismatch", record)
        opened = self.ok("results.open", path=plan["result"], fromExecution=record["runId"])
        rows = self.ok("results.list", runId=opened["runId"], view="formal")["items"]
        self.assertEqual([[issue["code"] for issue in row.get("issues", [])] for row in rows], [[], ["ANTECEDENT_NOT_REACHED"]])

        request, completion = (self.root / plan["output"] / name for name in ("request.json", "completion.json"))
        original, end = (json.loads(path.read_bytes()) for path in (request, completion))
        for args in (plan["args"] + ["--antecedents"], ["--antecedents", *plan["args"][:-1]], plan["args"][:-1] + ["--details"]):
            with self.subTest(args=args):
                write_json(request, original | {"args": args})
                write_json(completion, end | {"requestSha256": sha(request)})
                self.assertTrue(self.ok("results.open", path=plan["output"])["inputMismatch"])

    def test_rejects_invalid_depth_backend_source_count_and_unapproved_arguments(self):
        job = Execution(self.service.root, str(self.native))
        for changes in ({"backend": "both"}, {"top": "$bad"}, {"sources": []}, {"instrument": True},
                        {"sources": [self.dut.name, "another.sv"]}, {"depth": True}, {"depth": 1},
                        {"depth": 257}, {"depth": "3"}, {"antecedents": 1}, {"antecedents": True, "backend": "informal"}, {"args": ["--details"]}, {"output": "existing"}):
            with self.subTest(changes=changes), self.assertRaises(ReaderError):
                job.preview(self.params | changes)
        self.assertFalse((self.root / "runs").exists())

    def test_saved_report_identity_checked_before_reading_vcd(self):
        job, plan = self.preview("informal")
        status = self.launch(job, plan)
        folder = self.root / plan["output"]
        report = self.root / status["result"]
        completion = folder / "completion.json"
        original = json.loads(report.read_bytes())
        end = json.loads(completion.read_bytes())
        saved = self.ok("results.open", path=plan["output"])
        linked = self.ok("results.open", path=plan["result"], fromExecution=saved["runId"])
        ref = dict(path=plan["result"], expectedSha256=sha(report), expectedRecordHashes=linked["recordHashes"])
        fresh = self.ok("results.open", **ref)
        self.assertEqual(fresh, linked | {"runId": fresh["runId"]})
        for delta in ({"depth": 4}, {"top": "other"}, {"backend": "native"}, {"depth": 3.0}):
            with self.subTest(delta=delta):
                write_json(report, original | delta)
                write_json(completion, end | {"resultSha256": sha(report)})
                record = self.ok("results.open", path=plan["output"])
                with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
                    self.fails("STALE_REFERENCE", "results.open", **ref)
                    error = self.fails("STALE_REFERENCE", "results.open", path=plan["result"],
                                       fromExecution=record["runId"])
                    self.assertFalse(any(call.args[0].endswith(".vcd") for call in read.call_args_list))
                self.assertEqual(error["field"], "inputs")
                self.assertEqual(len(record["streams"]), 2)

    def test_saved_formal_arguments_must_match_the_single_dut_and_destination(self):
        job, plan = self.preview("native")
        self.launch(job, plan)
        folder = self.root / plan["output"]
        request = folder / "request.json"
        completion = folder / "completion.json"
        original = json.loads(request.read_bytes())
        end = json.loads(completion.read_bytes())
        self.dut.unlink()  # Reading a past result must not depend on current RTL.
        for delta in ({"args": []}, {"args": plan["args"] + ["extra"]},
                      {"top": "another"}, {"depth": 4},
                      {"top": "gate$", "args": ["gate$", *plan["args"][1:]]},
                      {"sources": {"gate.txt": "0" * 64},
                       "args": ["gate", "3", "./gate.txt", plan["args"][3]]},
                      {"sources": {"different.sv": "0" * 64}},
                      {"sources": plan["sources"] | {"extra.sv": "1" * 64}},
                      {"args": plan["args"][:-1] + ["elsewhere/native"]}):
            with self.subTest(delta=delta):
                write_json(request, original | delta)
                write_json(completion, end | {"requestSha256": sha(request)})
                record = self.ok("results.open", path=plan["output"])
                self.assertNotIn("artifact", record)
                self.assertTrue(record["inputMismatch"])
                self.assertEqual(record["recordedExitCode"], 0)
                self.assertEqual(len(record["streams"]), 2)
                self.fails("INVALID_INPUT", "results.open", path=plan["result"], fromExecution=record["runId"])
        write_json(request, original)
        write_json(completion, end | {"requestSha256": sha(request)})
        record = self.ok("results.open", path=plan["output"])
        reopened = self.ok("results.open", path=plan["result"], fromExecution=record["runId"])
        self.assertEqual((reopened["backend"], reopened["recordedExitCode"]), ("native", 0))

    def test_path_lookup_and_informal_companion_rechecked(self):
        with patch.dict(os.environ, PATH=str(self.root)):
            for backend, tool in (("native", self.native), ("informal", self.fork)):
                plan = Execution(self.service.root, "").preview(self.params | {"backend": backend})
                self.assertEqual(plan["executable"], str(tool.resolve()))
        job, plan = self.preview("informal")
        self.assertEqual(plan["companionSha256"], sha(self.companion))
        self.companion.write_text("#!/usr/bin/env python3\n")
        with self.assertRaises(ReaderError):
            job.start({"runId": plan["runId"]})
        self.companion.unlink()
        with self.assertRaises(ReaderError):
            self.preview("informal")
        self.assertFalse((self.root / "runs").exists())

    def test_mismatched_identity_withheld_but_exit_disagreement_preserves_report(self):
        fields = self.root / "wrong-fields.json"
        for delta in ({"backend": "informal"}, {"top": "other"}, {"depth": 4}, {"depth": 3.0}):
            write_json(fields, delta)
            result = self.launch(*self.preview())
            self.assertTrue(result["inputMismatch"])
            self.assertNotIn("result", result)
        fields.unlink()
        (self.root / "wrong-exit").touch()
        result = self.launch(*self.preview())
        self.assertTrue(result["exitMismatch"])
        self.assertEqual(result["exitCode"], 4)
        self.assertEqual(self.ok("results.open", path=result["result"])["status"], "COVERED")
