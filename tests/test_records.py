"""UI-01, UI-08 and RUN-03. Read a saved process record without any runner connection."""

import base64
import json
import os
import shutil
from unittest.mock import patch

from support import ReaderCase, sha, write_json
from kirimasim_reader.records import BLOCK, LOG_LIMIT


class RecordTests(ReaderCase):
    def setUp(self):
        super().setUp()
        self.job = "0123456789abcdef" * 2
        self.rel = "runs/" + self.job
        self.folder = self.root / self.rel
        self.folder.mkdir(parents=True)
        self.request = self.folder / "request.json"
        self.completion = self.folder / "completion.json"
        self.log = self.folder / "stderr.log"
        self.design = self.folder / "design.json"
        shutil.copyfile(self.root / "docs/example/design.json", self.design)
        self.log.write_bytes(b"--password=secret\n")
        self.plan = {"runId": self.job, "kind": "inspect", "output": self.rel, "top": "demo",
                     "sources": {"demo.sv": "c" * 64}, "executableSha256": "b" * 64,
                     "executable": "/private/missing-tool", "args": ["--token=fake-secret"],
                     "started": "2026-12-17T06:00:00+00:00", "result": self.rel + "/design.json"}
        write_json(self.request, self.plan)
        self.status = {"runId": self.job, "state": "finished", "seq": 2, "exitCode": 0, "stopReason": None,
                       "result": self.plan["result"], "resultSha256": sha(self.design), "version": "0.6.2",
                       "started": self.plan["started"], "ended": "2026-12-17T06:00:05+00:00",
                       "requestSha256": sha(self.request), "logSha256": {"stderr.log": sha(self.log)}}
        write_json(self.completion, self.status)

    def open(self):
        return self.ok("results.open", path=self.rel)

    def test_directory_or_record_uses_reader_only_and_exposes_no_raw_arguments(self):
        with patch("subprocess.Popen") as launch, patch("os.killpg") as stop:
            for path in (self.rel, self.rel + "/request.json", self.rel + "/completion.json"):
                summary = self.ok("results.open", path=path)
                self.assertEqual(summary["kind"], "execution")
                self.assertNotEqual(summary["runId"], summary["executionId"])
                self.assertEqual(summary["executionId"], self.job)
                self.assertEqual(summary["recordedExitCode"], 0)
                self.assertIsNone(summary["observedExitCode"])
                self.assertEqual(summary["state"], "finished")
                self.assertEqual(summary["streams"][0]["name"], "stderr.log")
                self.assertTrue(summary["streams"][0]["verified"])
                self.assertNotIn("secret", json.dumps(summary))
                self.assertNotIn("/private/", json.dumps(summary))
                result = self.ok("results.open", fromExecution=summary["runId"], path=summary["artifact"]["path"])
                self.assertEqual(result["kind"], "design")
                self.assertIsNone(result["observedExitCode"])
                self.ok("results.close", runId=summary["runId"])
                self.fails("STALE_REFERENCE", "results.open", fromExecution=summary["runId"], path=self.plan["result"])
            launch.assert_not_called()
            stop.assert_not_called()

    def test_no_completion_means_unconfirmed_and_late_record_requires_reload(self):
        self.completion.unlink()
        with patch("os.killpg") as stop:
            first = self.open()
            self.assertEqual(first["state"], "endUnconfirmed")
            self.assertTrue(first["completionMissing"])
            self.assertNotIn("artifact", first)
            self.assertFalse(first["streams"][0]["verified"])
            write_json(self.completion, self.status | {"pid": os.getpid()})
            detail = self.ok("results.detail", runId=first["runId"], itemId="p1", log=True)
            self.assertIn("changed", detail)
            self.assertNotIn("log", detail)
            again = self.open()
            self.assertNotEqual(first["runId"], again["runId"])
            self.assertEqual(again["state"], "finished")
            self.assertNotIn("pid", again)
            stop.assert_not_called()

    def test_legacy_records_and_distinct_terminal_states(self):
        for state, code, reason in [("cancelled", -9, "timeout"), ("cancelled", 1, "requested"),
                                    ("failedToStart", None, None), ("endUnconfirmed", None, "requested")]:
            write_json(self.completion, {"state": state, "runId": self.job, "seq": 2, "exitCode": code,
                                         "started": self.plan["started"], "ended": self.status["ended"],
                                         "stopReason": reason, "truncated": ["stderr.log"]})
            record = self.open()
            self.assertEqual((record["state"], record["stopReason"]), (state, reason))
            self.assertNotIn("artifact", record)
            self.assertTrue(record["streams"][0]["truncated"])
            self.assertFalse(record["streams"][0]["verified"])

    def test_mixed_ids_times_paths_hashes_and_impossible_states_fail_closed(self):
        for update in ({"runId": "1" * 32}, {"started": self.status["ended"]}, {"result": "docs/example/design.json"},
                       {"exitCode": None}, {"state": "running"}, {"state": "cancelled"}, {"seq": 0},
                       {"requestSha256": "d" * 64}, {"resultSha256": "bad"}, {"truncated": ["../other.log"]}):
            with self.subTest(update=update):
                write_json(self.completion, self.status | update)
                self.fails("INTEGRITY_ERROR", "results.open", path=self.rel)
        write_json(self.completion, self.status)
        self.request.write_bytes(self.request.read_bytes() + b"\n")
        self.fails("INTEGRITY_ERROR", "results.open", path=self.rel)

    def test_result_rechecked_before_open_and_cannot_be_redirected(self):
        ref = self.open()["runId"]
        self.fails("STALE_REFERENCE", "results.open", fromExecution=ref, path="docs/example/design.json")
        self.design.write_bytes(self.design.read_bytes() + b"\n")
        self.fails("STALE_REFERENCE", "results.open", fromExecution=ref, path=self.plan["result"])
        self.design.unlink()
        self.design.symlink_to(self.root / "docs/example/design.json")
        self.fails("REFUSED", "results.open", fromExecution=ref, path=self.plan["result"])

    def test_result_with_matching_hash_but_wrong_operation_is_refused(self):
        shutil.copyfile(self.root / "docs/example/report.json", self.design)
        write_json(self.completion, self.status | {"resultSha256": sha(self.design)})
        ref = self.open()["runId"]
        self.fails("STALE_REFERENCE", "results.open", fromExecution=ref, path=self.plan["result"])

    def test_source_names_must_be_relative_paths(self):
        self.completion.unlink()
        for name in ("command:example", "../secret.sv", "/abs.sv", "a/../b.sv", "~user/key"):
            write_json(self.request, self.plan | {"sources": {name: "d" * 64}})
            self.fails("INTEGRITY_ERROR", "results.open", path=self.rel)

    def test_log_blocks_cannot_mix_snapshots_or_escape_the_run(self):
        data = b"x" * (BLOCK - 1) + "日本語".encode() + b"\x00" * 40
        self.log.write_bytes(data)
        write_json(self.completion, self.status | {"logSha256": {"stderr.log": sha(self.log)}})
        record = self.open()
        args = dict(runId=record["runId"], itemId="p1", log=True)
        for offset in (-1, True, BLOCK - 1, 2 * BLOCK):
            self.fails("INVALID_INPUT", "results.detail", **args, offset=offset)
        first = self.ok("results.detail", **args)["log"]
        self.assertEqual(first["next"], BLOCK)
        second = self.ok("results.detail", **args, offset=BLOCK)["log"]
        self.assertIsNone(second["next"])
        self.assertEqual(base64.b64decode(first["base64"]) + base64.b64decode(second["base64"]), data)
        self.log.write_bytes(b"x" * len(data))
        self.fails("STALE_REFERENCE", "results.detail", **args, offset=BLOCK)
        self.assertEqual(self.open()["streams"], [])
        self.log.unlink()
        self.log.symlink_to(self.root / "docs/example/report.json")
        self.fails("REFUSED", "results.detail", **args)
        self.assertEqual(self.open()["warnings"][0]["code"], "LOG_UNAVAILABLE")

    def test_missing_oversized_and_linked_inputs(self):
        with self.log.open("wb") as file:
            file.truncate(LOG_LIMIT + 1)
        self.assertEqual(self.open()["streams"], [])
        self.request.unlink()
        self.fails("INCOMPLETE", "results.open", path=self.rel)
        self.request.symlink_to(self.root / "docs/example/report.json")
        self.fails("REFUSED", "results.open", path=self.rel)
        self.folder.rename(self.root / "moved")
        self.folder.symlink_to(self.root / "moved")
        self.fails("REFUSED", "results.open", path=self.rel)

    def test_unrelated_scan_and_regression_directories_keep_their_format(self):
        for source, kind in [("scan", "unr"), ("regression", "regression")]:
            rel = "runs/" + ("a" if kind == "unr" else "b") * 32
            shutil.copytree(self.root / "docs/example" / source, self.root / rel)
            self.assertEqual(self.ok("results.open", path=rel)["kind"], kind)

    def test_empty_and_exact_block_boundary(self):
        for size in (0, BLOCK):
            with self.subTest(size=size):
                self.log.write_bytes(b"x" * size)
                write_json(self.completion, self.status | {"logSha256": {"stderr.log": sha(self.log)}})
                record = self.open()
                response = self.ok("results.detail", runId=record["runId"], itemId="p1", log=True)
                self.assertIsNone(response["log"]["next"])
                self.assertEqual(len(base64.b64decode(response["log"]["base64"])), size)

    def test_recheck_keeps_record_size_limit_and_rejects_links(self):
        run = self.open()["runId"]
        other = self.folder / "other.json"
        self.completion.rename(other)
        self.completion.symlink_to(other)
        reply = self.ok("results.detail", runId=run, itemId="p1", log=True)
        self.assertIn("changed", reply)
        self.assertNotIn("log", reply)
        self.completion.unlink()
        with self.completion.open("wb") as file:
            file.truncate(2 * 1024 * 1024 + 1)
        reply = self.ok("results.detail", runId=run, itemId="p1", log=True)
        self.assertIn("2097152", reply["changed"]["reason"])
        self.assertNotIn("log", reply)

    def test_changed_completion_blocks_reader_log_and_artifact(self):
        run = self.open()["runId"]
        self.completion.write_bytes(self.completion.read_bytes() + b" ")
        reply = self.ok("results.detail", runId=run, itemId="p1", log=True)
        self.assertIn("changed", reply)
        self.assertNotIn("log", reply)
        self.fails("STALE_REFERENCE", "results.open", fromExecution=run, path=self.plan["result"])
