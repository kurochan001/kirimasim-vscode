"""UI-01, UI-08 and RUN-03. Read a saved process record without any runner connection."""

import base64
import json
import os
import shutil
from unittest.mock import patch

from support import ReaderCase, sha, write_json
from kirimasim_reader.records import BLOCK, LOG_LIMIT, simulator_args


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
                     "executable": "/private/missing-tool",
                     "args": ["inspect", "--top=demo", "./demo.sv", "--depth=all", "--format=json"],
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
                self.assertNotIn("args", summary)
                self.assertNotIn("secret", json.dumps(summary))
                self.assertNotIn("/private/", json.dumps(summary))
                result = self.ok("results.open", fromExecution=summary["runId"], path=summary["artifact"]["path"])
                self.assertEqual(result["kind"], "design")
                self.assertIsNone(result["observedExitCode"])
                self.ok("results.close", runId=summary["runId"])
                self.fails("STALE_REFERENCE", "results.open", fromExecution=summary["runId"], path=self.plan["result"])
            launch.assert_not_called()
            stop.assert_not_called()

    def inspection(self, data=b"// test\n" * 16, path="test/fixtures/design.sv"):
        rtl = self.root / path
        rtl.parent.mkdir(parents=True, exist_ok=True)
        rtl.write_bytes(data)
        self.plan.update(cwd=str(self.root.resolve()), sources={path: sha(rtl)},
                         args=["inspect", "--top=demo", "./" + path, "--depth=all", "--format=json"])
        write_json(self.request, self.plan)
        self.status.update(requestSha256=sha(self.request), sourcesVerified=True)
        write_json(self.completion, self.status)
        return rtl

    def test_t13_inspect_request_must_match_ordered_arguments_before_offering_design(self):
        sources = self.plan["sources"] | {"別 $file.v": "d" * 64}
        args = ["inspect", "--top=demo", "./demo.sv", "./別 $file.v", "--depth=all", "--format=json"]
        for invalid in (None, ["--token=fake-secret"], args[:2] + args[2:4][::-1] + args[4:],
                        args[:-2] + ["--depth=1", "--format=json"], args + ["--extra"]):
            with self.subTest(args=invalid):
                write_json(self.request, self.plan | {"args": invalid, "sources": sources})
                write_json(self.completion, self.status | {"requestSha256": sha(self.request)})
                summary = self.open()
                self.assertTrue(summary.get("inputMismatch"))
                self.assertNotIn("artifact", summary)
                self.assertNotIn("secret", json.dumps(summary))
                self.assertTrue(summary["streams"][0]["verified"])
        self.inspection(path="other/unsupported.txt")
        self.assertTrue(self.open()["inputMismatch"])
        write_json(self.request, self.plan | {"args": args, "sources": sources})
        write_json(self.completion, self.status | {"requestSha256": sha(self.request)})
        self.assertIn("artifact", self.open())

    def test_t13_record_requires_one_matching_root_but_standalone_exports_may_be_partial(self):
        self.inspection()
        doc = json.loads(self.design.read_bytes())
        top, *children = doc["instances"]
        for instances in ([], children, [top | {"definition": "other"}, *children],
                          [top | {"path": "other"}], [top, top | {"path": "demo2.child"}]):
            with self.subTest(paths=[item["path"] for item in instances]):
                write_json(self.design, doc | {"instances": instances})
                write_json(self.completion, self.status | {"resultSha256": sha(self.design)})
                record = self.open()
                with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
                    error = self.fails("STALE_REFERENCE", "results.open", path=self.plan["result"],
                                       fromExecution=record["runId"])
                    self.assertEqual(error["field"], "inputs")
                    self.assertFalse(any(call.args[0].endswith(".sv") for call in read.call_args_list))
                standalone = self.ok("results.open", path=self.plan["result"])
                self.assertEqual(standalone["total"], len(instances))
                self.assertFalse(any("definitionSource" in row for row in self.all_items(standalone["runId"], "design")))
                log = self.ok("results.detail", runId=record["runId"], itemId="p1", log=True)
                self.assertEqual(base64.b64decode(log["log"]["base64"]), self.log.read_bytes())

        # P8 paths are complete. The parent can follow escaped and generated child paths.
        write_json(self.design, doc | {"instances": [*children, top | {"path": "demo.g[1].x"}, top]})
        write_json(self.completion, self.status | {"resultSha256": sha(self.design)})
        self.assertEqual(self.ok("results.open", path=self.plan["result"],
                                 fromExecution=self.open()["runId"])["roots"], 1)

    def test_t13_exact_definition_uses_only_the_inspected_source_on_demand(self):
        rtl = self.inspection()
        path = self.plan["result"]
        with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
            run = self.ok("results.open", path=path, fromExecution=self.open()["runId"])
            self.assertIn("test/fixtures/design.sv", run["watchedPaths"])
            self.assertIn(self.rel + "/request.json", run["watchedPaths"])
            ref = {"runId": run["runId"], "itemId": "p3"}
            leaf = self.all_items(run["runId"], "design")[2]
            self.assertEqual(leaf["definitionSource"], {"path": "test/fixtures/design.sv", "line": "5", "sha256": sha(rtl)})
            self.assertTrue(self.ok("results.detail", **ref)["recordedSource"])
            self.assertFalse(any(call.args[0].endswith(".sv") for call in read.call_args_list))
        block = self.ok("results.detail", **ref, definition=True, path="../ignored.sv")["definitionSource"]
        self.assertEqual(base64.b64decode(block["base64"]), rtl.read_bytes())
        self.assertEqual(block["line"], "5")
        self.completion.write_bytes(self.completion.read_bytes() + b"\n")
        stale = self.ok("results.detail", **ref, definition=True)
        self.assertIn("changed", stale)
        self.assertNotIn("definitionSource", stale)

    def test_t32_replaced_rtl_or_link_cannot_supply_a_definition(self):
        rtl = self.inspection()
        opened = self.ok("results.open", path=self.plan["result"])
        ref = dict(runId=opened["runId"], itemId="p1", definition=True)
        outside = self.root.parent / "same.sv"
        rtl.rename(outside)
        self.fails("INVALID_INPUT", "results.detail", **ref)
        rtl.write_bytes(outside.read_bytes() + b"\n")
        self.fails("STALE_REFERENCE", "results.detail", **ref)
        rtl.unlink()
        rtl.symlink_to(outside)
        self.fails("REFUSED", "results.detail", **ref)
        rtl.unlink()
        rtl.parent.rename(self.root / "backup")
        rtl.parent.symlink_to(self.root.parent)
        self.fails("REFUSED", "results.detail", **ref)
        self.assertEqual(len(self.all_items(opened["runId"], "design")), 4)

    def test_t32_recheck_paths_during_source_and_execution_log_reads(self):
        rtl = self.inspection(b"a" * (2 * BLOCK + 1))
        source = self.ok("results.open", path=self.plan["result"])
        definition = dict(runId=source["runId"], itemId="p1", definition=True)
        for path, offset, method in [(rtl, 0, "read"), (rtl, BLOCK, "pread"),
                                     (self.log, 0, "pread"), (self.log, BLOCK, "read")]:
            with self.subTest(path=path.name, offset=offset):
                if path == rtl:
                    request = definition
                else:
                    path.write_bytes(b"b" * (offset + 1))
                    write_json(self.completion, self.status | {"logSha256": {"stderr.log": sha(path)}})
                    request = dict(runId=self.open()["runId"], itemId="p1", log=True)
                if offset:
                    self.ok("results.detail", **request)
                original = path.read_bytes()
                with self.replace_during_read(path, path, b"x" * len(original), partial=method == "pread"):
                    error = self.fails("STALE_REFERENCE", "results.detail", offset=offset, **request)
                self.assertEqual(error["path"], path.relative_to(self.root).as_posix())
                path.write_bytes(original)
                self.ok("results.detail", offset=offset, **request)

    def test_t32_record_replaced_while_reading_a_log_block(self):
        self.log.write_bytes(b"a" * BLOCK + b"b" * BLOCK + b"c")
        write_json(self.completion, self.status | {"logSha256": {"stderr.log": sha(self.log)}})
        ref = dict(runId=self.open()["runId"], itemId="p1", log=True)
        for offset, target in ((0, self.request), (BLOCK, self.completion), (2 * BLOCK, self.request)):
            with self.subTest(offset=offset):
                original = target.read_bytes()
                with self.replace_during_read(self.log, target, original, partial=offset < 2 * BLOCK):
                    detail = self.ok("results.detail", **ref, offset=offset)
                self.assertNotIn("log", detail.keys())
                self.assertEqual(detail["changed"]["path"], self.rel + "/" + target.name)
                # A new read checks the bytes again and can accept the identical replacement.
                self.assertIn("log", self.ok("results.detail", **ref, offset=offset))

    def test_t37_completion_arriving_during_log_read_withholds_the_log(self):
        completion = self.completion.read_bytes()
        self.completion.unlink()
        run = self.open()
        self.assertTrue(run["completionMissing"])
        with self.replace_during_read(self.log, self.completion, completion, partial=True):
            detail = self.ok("results.detail", runId=run["runId"], itemId="p1", log=True)
        self.assertNotIn("log", detail)
        self.assertEqual(detail["changed"]["path"], self.rel + "/completion.json")
        self.assertTrue(self.open()["streams"][0]["verified"])

    def test_t12_t32_file_events_of_a_record_its_logs_and_its_rtl(self):
        self.check_file_events(self.open())
        with self.subTest("a log that was missing or differed when the record was opened"):
            self.log.write_bytes(b"other\n")
            self.check_file_events(self.open(), unchecked=(self.rel + "/stderr.log",))
            self.log.unlink()
            self.check_file_events(self.open(), unchecked=(self.rel + "/stderr.log",))
            self.log.write_bytes(b"--password=secret\n")
        with self.subTest("no completion yet"):
            completion = self.completion.read_bytes()
            self.completion.unlink()
            opened = self.open()
            self.assertEqual(self.ok("results.check", runId=opened["runId"], paths=self.watched(opened))["unchecked"], [])
            self.completion.write_bytes(completion)
            changed = self.ok("results.check", runId=opened["runId"], paths=[self.rel + "/completion.json"])["changed"]
            self.assertEqual(changed["path"], self.rel + "/completion.json")
        for prepare in (self.inspection, self.simulation_error):
            with self.subTest(prepare.__name__):
                rtl = prepare().relative_to(self.root).as_posix()
                opened = self.ok("results.open", path=self.plan["result"])
                self.assertIn(rtl, self.watched(opened))
                self.check_file_events(opened)

    def test_t12_a_replacement_during_a_file_check_is_reported(self):
        run = self.open()["runId"]
        log = self.rel + "/stderr.log"
        for target, reading in ((self.request, self.completion), (self.completion, self.log)):
            with self.subTest(target=target.name):
                original = target.read_bytes()
                with self.replace_during_read(reading, target, original + b" "):
                    changed = self.ok("results.check", runId=run, paths=[log])["changed"]
                self.assertEqual(changed["path"], self.rel + "/" + target.name)
                target.write_bytes(original)
        # Logs can be large. They are read only if one of them was reported.
        with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
            self.assertEqual(self.ok("results.check", runId=run, paths=[self.rel + "/request.json"])["unchecked"], [])
            self.assertFalse(any(call.args[0].endswith(".log") for call in read.call_args_list))

    def test_t13_t18_recheck_saved_inputs_after_reading_rtl(self):
        for action, field in (("definition", "definitionSource"), ("source", "firstErrorSource")):
            with self.subTest(action=action):
                rtl = self.inspection() if action == "definition" else self.simulation_error()
                opened = self.ok("results.open", path=self.plan["result"])
                ref = {"runId": opened["runId"], "itemId": "p1" if action == "definition" else "firstError", action: True}
                for target in (self.request, self.completion, self.root / self.plan["result"]):
                    original = target.read_bytes()
                    with self.replace_during_read(rtl, target, original + b" "):
                        detail = self.ok("results.detail", **ref)
                    self.assertNotIn(field, detail)
                    self.assertEqual(detail["changed"]["path"], self.rel + "/" + target.name)
                    target.write_bytes(original)
                    self.assertIn(field, self.ok("results.detail", **ref))

    def test_t32_source_limit_error_identifies_the_affected_input(self):
        rtl = self.simulation_error()
        run = self.ok("results.open", path=self.plan["result"])
        ref = dict(runId=run["runId"], itemId="firstError", source=True)
        data = rtl.read_bytes()
        self.service.root.max_file_bytes = 8192
        with rtl.open("wb") as stream:
            stream.truncate(8193)
        error = self.fails("LIMIT_EXCEEDED", "results.detail", **ref)
        self.assertEqual(error["path"], run["firstErrorSource"]["path"])
        rtl.write_bytes(data)
        restored = self.ok("results.detail", **ref)["firstErrorSource"]
        self.assertEqual(base64.b64decode(restored["base64"]), data)

    def test_t32_large_definition_checks_every_block(self):
        rtl = self.inspection(b"/" * (BLOCK - 1) + "日本語\n".encode())
        ref = dict(runId=self.ok("results.open", path=self.plan["result"])["runId"], itemId="p1", definition=True)
        self.fails("INVALID_INPUT", "results.detail", offset=BLOCK, **ref)
        a = self.ok("results.detail", **ref)["definitionSource"]
        self.assertEqual(a["next"], BLOCK)
        b = self.ok("results.detail", offset=BLOCK, **ref)["definitionSource"]
        self.assertIsNone(b["next"])
        self.assertEqual(base64.b64decode(a["base64"]) + base64.b64decode(b["base64"]), rtl.read_bytes())
        rtl.write_bytes(b"!" + rtl.read_bytes()[1:])
        self.fails("STALE_REFERENCE", "results.detail", offset=BLOCK, **ref)

    def test_definition_middle_block_uses_an_independent_digest(self):
        rtl = self.inspection(b"a" * BLOCK + b"b" * BLOCK + b"c" * 2)
        ref = dict(runId=self.ok("results.open", path=self.plan["result"])["runId"], itemId="p1", definition=True)
        self.ok("results.detail", **ref)
        middle = self.ok("results.detail", offset=BLOCK, **ref)["definitionSource"]
        self.assertEqual(base64.b64decode(middle["base64"]), b"b" * BLOCK)
        self.assertEqual(middle["next"], 2 * BLOCK)
        with rtl.open("r+b") as source:
            source.seek(BLOCK)
            source.write(b"!")
        self.fails("STALE_REFERENCE", "results.detail", offset=BLOCK, **ref)

    def test_t09_incomplete_or_unrelated_inspection_cannot_authorize_source_reads(self):
        self.inspection()
        def check_unbound():
            run = self.ok("results.open", path=self.plan["result"])
            self.assertEqual(run["total"], 4)
            self.assertNotIn("definitionSource", self.all_items(run["runId"], "design")[0])
            self.fails("UNRESOLVED_SOURCE", "results.detail", runId=run["runId"], itemId="p1", definition=True)

        for change in ({"exitCode": 1}, {"sourcesVerified": False}, {"sourcesVerified": 1},
                       {"requestSha256": "0" * 64}, {"resultSha256": "0" * 64}):
            write_json(self.completion, self.status | change)
            check_unbound()
        for field in ("requestSha256", "sourcesVerified"):
            write_json(self.completion, {k: v for k, v in self.status.items() if k != field})
            check_unbound()
        for change in ({"cwd": "/other"}, {"top": "other"}, {"args": ["inspect", "other.sv"]}):
            write_json(self.request, self.plan | change)
            write_json(self.completion, self.status | {"requestSha256": sha(self.request)})
            check_unbound()
        self.inspection(path="other/design.sv")
        check_unbound()
        self.completion.unlink()
        check_unbound()

    def simulation_error(self, **location):
        path = "RTL 日本語 [0]/pos.sv"
        rtl = self.root / path
        rtl.parent.mkdir(exist_ok=True)
        rtl.write_bytes('module demo;\r\n\t/*日本😀*/ @@@;\r\nendmodule\r\n'.encode())
        result = self.rel + "/result.json"
        args = ["--state=4", "--top=demo", "--result=" + result, "--coverage=" + self.rel + "/coverage.json", "./" + path]
        self.plan.update(kind="simulation", cwd=str(self.root.resolve()), sources={path: sha(rtl)}, args=args, result=result)
        write_json(self.request, self.plan)
        self.doc = {"schema": "kirimasim.result/1", "tool": {"name": "kirimasim", "version": "0.6.2"},
                    "stage": "elaboration", "args": args, "exit_code": 2, "seed": 0, "timing": {},
                    "files": {"coverage": [], "waveforms": []},
                    "first_error": {"kind": "input", "file": path, "line": 2, "column": 17, **location}}
        write_json(self.root / result, self.doc)
        self.status.update(result=result, resultSha256=sha(self.root / result), exitCode=2,
                           requestSha256=sha(self.request), sourcesVerified=True)
        write_json(self.completion, self.status)
        return rtl

    def coverage_run(self, *, name=None, line=2, column=17, hashed=True, table=True):
        rtl = self.simulation_error()
        path = next(iter(self.plan["sources"]))
        other = "other.sv"
        (self.root / other).write_text("module other; endmodule\n")
        self.plan["sources"][other] = sha(self.root / other)
        self.plan["args"].append("./" + other)
        write_json(self.request, self.plan)
        doc = json.loads((self.root / "docs/example/coverage.json").read_bytes())
        if table:
            doc["sources"] = [other, path if name is None else name, ""]
        doc["directives"] = [{"name": "demo.hit", "kind": "cover-property", "attempts": 1,
                              "successes": 1, "vacuous": 0, "source": [1, line, column]}]
        for row in doc["points"]:
            row["source"][0] = 1
        doc["unmeasured"][0]["source"][0] = 2
        file = self.folder / "coverage.json"
        write_json(file, doc)
        result = json.loads((self.root / "docs/example/runs/example/idle-result.json").read_bytes())
        result.update(args=self.plan["args"], tool={"name": "kirimasim", "version": "0.7.1"},
                      files={"coverage": [self.rel + "/coverage.json"], "waveforms": []})
        if hashed:
            result["files"]["coverage_sha256"] = [sha(file)]
        write_json(self.root / self.plan["result"], result)
        self.status.update(exitCode=0, version="0.7.1", requestSha256=sha(self.request),
                           resultSha256=sha(self.root / self.plan["result"]))
        write_json(self.completion, self.status)
        return rtl

    def test_t09_coverage_indices_follow_the_name_table_and_never_the_argument_order(self):
        rtl = self.coverage_run()
        path = next(iter(self.plan["sources"]))
        for options in ({}, {"fromExecution": self.open()["runId"]}):
            with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
                run = self.ok("results.open", path=self.plan["result"], **options)
                self.assertNotIn(path, run["watchedPaths"])
                self.assertIn(self.rel + "/request.json", run["watchedPaths"])
                for view, expected in (("coverage", path), ("bins", path), ("code", "other.sv")):
                    rows = self.all_items(run["runId"], view)
                    self.assertEqual(rows[0]["coverageSource"]["path"], expected)
                    if view == "bins":
                        self.assertNotIn("coverageSource", rows[-1])
                row = self.all_items(run["runId"], "coverage")[0]
                ref = {"runId": run["runId"], "itemId": row["itemId"]}
                detail = self.ok("results.detail", **ref)
                self.assertEqual(detail["sourceFile"], path)
                self.assertEqual(detail["coverageSource"], row["coverageSource"])
                self.assertFalse(any(call.args[0].endswith(".sv") for call in read.call_args_list))
            block = self.ok("results.detail", **ref, source=True, path="other.sv", line="1")["coverageSource"]
            self.assertEqual((block["path"], block["line"], block["column"]), (path, "2", "17"))
            self.assertEqual(base64.b64decode(block["base64"]), rtl.read_bytes())
            self.fails("UNRESOLVED_SOURCE", "results.detail", **ref, definition=True)

    def test_t18_unverified_coverage_cannot_select_rtl_even_with_a_matching_file_number(self):
        for options in ({"name": ""}, {"name": "pos.sv"}, {"name": "include.svh"}, {"line": 0},
                        {"hashed": False}, {"table": False}):
            with self.subTest(options=options):
                self.coverage_run(**options)
                run = self.ok("results.open", path=self.plan["result"])
                row = self.all_items(run["runId"], "coverage")[0]
                self.assertNotIn("coverageSource", row)
                params = {"runId": run["runId"], "itemId": row["itemId"], "source": True}
                if options.get("table") is False:
                    self.assertNotIn("coverageSource", self.ok("results.detail", **params))
                else:
                    self.fails("UNRESOLVED_SOURCE", "results.detail", **params)
        self.coverage_run(column=0)
        run = self.ok("results.open", path=self.plan["result"])
        self.assertNotIn("column", self.all_items(run["runId"], "coverage")[0]["coverageSource"])
        write_json(self.completion, self.status | {"sourcesVerified": False})
        for path in (self.plan["result"], self.rel + "/coverage.json"):
            run = self.ok("results.open", path=path)
            self.assertNotIn("coverageSource", self.all_items(run["runId"], "coverage")[0])

    def test_t32_recheck_coverage_records_and_rtl_on_navigation(self):
        rtl = self.coverage_run()
        run = self.ok("results.open", path=self.plan["result"])
        ref = {"runId": run["runId"], "itemId": self.all_items(run["runId"], "coverage")[0]["itemId"], "source": True}
        before = rtl.read_bytes()
        rtl.write_bytes(before + b" ")
        self.fails("STALE_REFERENCE", "results.detail", **ref)
        rtl.write_bytes(before)
        for file in (self.request, self.completion, self.folder / "coverage.json", self.folder / "result.json"):
            with self.subTest(file=file.name), self.replace_during_read(rtl, file, file.read_bytes()):
                stale = self.ok("results.detail", **ref)
                self.assertEqual(stale["changed"]["path"], self.rel + "/" + file.name)
                self.assertNotIn("coverageSource", stale)

    def test_t14_fixed_coverage_output_cannot_be_redirected_even_with_a_matching_digest(self):
        self.simulation_error()
        result = self.plan["result"]
        expected = self.rel + "/coverage.json"
        other = "docs/example/coverage.json"
        digest = sha(self.root / other)
        for hashed in (True, False):
            with self.subTest(hashed=hashed):
                files = self.doc["files"] = {"waveforms": [], "coverage": [other]}
                if hashed:
                    files["coverage_sha256"] = [digest]
                write_json(self.root / result, self.doc)
                checksum = sha(self.root / result)
                write_json(self.completion, self.status | {"resultSha256": checksum})
                for options in ({"expectedSha256": checksum, "cwd": "."}, {"fromExecution": self.open()["runId"]}, {}):
                    with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
                        run = self.ok("results.open", path=result, **options)
                        self.assertFalse(any(call.args[0].endswith(other) for call in read.call_args_list))
                    self.assertEqual(run["firstErrorSource"]["line"], "2")
                    self.assertEqual(run["exitCode"], 2)
                    self.assertEqual(run["total"], 0)
                    self.assertEqual(run["warnings"][0]["code"], "COVERAGE_PATH_MISMATCH")
                    self.assertEqual(run["coverage"][0]["expectedPath"], expected)
                    self.assertNotIn(other, run["watchedPaths"])

    def test_t14_wrong_base_or_link_never_substitutes_for_a_valid_run_output(self):
        self.simulation_error()
        result = self.plan["result"]
        expected = self.rel + "/coverage.json"
        other = "docs/example/coverage.json"
        digest = sha(self.root / other)
        self.doc["files"].update(coverage=[expected, other], coverage_sha256=[digest, digest])
        write_json(self.root / result, self.doc)
        copy = self.root / "copy" / expected
        copy.parent.mkdir(parents=True)
        shutil.copyfile(self.root / other, copy)
        (self.root / expected).symlink_to(copy)
        for cwd in (".", "copy"):
            with self.subTest(cwd=cwd):
                with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
                    run = self.ok("results.open", path=result, cwd=cwd)
                    self.assertFalse(any(call.args[0].endswith("coverage.json") for call in read.call_args_list))
                self.assertEqual([c["state"] for c in run["coverage"]], ["unexpected", "unexpected"])
        (self.root / expected).unlink()
        shutil.copyfile(copy, self.root / expected)
        run = self.ok("results.open", path=result)
        self.assertEqual([c["state"] for c in run["coverage"]], ["loaded", "unexpected"])
        self.assertTrue(run["coverage"][0]["verified"])
        self.assertEqual(run["viewCounts"], {"coverage": 0, "bins": 4, "code": 13, "instances": 1})

    def test_t18_first_error_in_a_nonzero_run_is_not_a_measurement_or_an_implicit_read(self):
        rtl = self.simulation_error()
        with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
            run = self.ok("results.open", path=self.plan["result"], fromExecution=self.open()["runId"])
            self.assertEqual(run["total"], 0)
            target = run["firstErrorSource"]
            self.assertEqual(target, {"path": "RTL 日本語 [0]/pos.sv", "line": "2", "column": "17", "sha256": sha(rtl)})
            self.assertIn(target["path"], run["watchedPaths"])
            self.assertIn(self.rel + "/completion.json", run["watchedPaths"])
            ref = {"runId": run["runId"], "itemId": "firstError"}
            self.fails("STALE_REFERENCE", "results.detail", **ref)
            self.assertFalse(any(call.args[0].endswith(".sv") for call in read.call_args_list))
        detail = self.ok("results.detail", **ref, source=True, path="other.sv", column="24")
        block = detail["firstErrorSource"]
        self.assertEqual((detail["origin"], block["column"]), ("first_error", "17"))
        self.assertEqual(base64.b64decode(block["base64"]), rtl.read_bytes())
        self.request.write_bytes(self.request.read_bytes() + b" ")
        stale = self.ok("results.detail", **ref, source=True)
        self.assertIn("changed", stale)
        self.assertNotIn("firstErrorSource", stale)

    def test_later_error_place_uses_its_own_checked_input_and_column(self):
        rtl = self.simulation_error()
        path = next(iter(self.plan["sources"]))
        first = {"kind": "error", "message": "early", "file": "../outside.sv", "line": 1}
        later = {"kind": "error", "message": "later", "file": path, "line": 2, "column": 17}
        self.doc.update(stage="simulation", first_error=first, error_places=[first | {"count": 3}, later | {"count": 1}],
                        reports={"info": 0, "warning": 0, "error": 4, "fatal": 0, "assertion_failures": 0},
                        end={"reason": "finish", "time": {"steps": "1", "precision": "1ns", "text": "1 ns"}})
        file = self.root / self.plan["result"]
        write_json(file, self.doc)
        self.status.update(resultSha256=sha(file))
        write_json(self.completion, self.status)
        run = self.ok("results.open", path=self.plan["result"])
        self.assertNotIn("firstErrorSource", run)
        ref = {"runId": run["runId"], "itemId": "errorPlaces"}
        self.fails("REFUSED", "results.detail", **ref, place={"index": 0, "sha256": sha(file)}, sources=True)
        place = {"index": 1, "sha256": sha(file)}
        target, = self.ok("results.detail", **ref, place=place, sources=True)["sources"]
        self.assertEqual(target, {"path": path, "line": "2", "column": "17", "sha256": sha(rtl)})
        block = self.ok("results.detail", **ref, place=place, source=True, path="other.sv")["firstErrorSource"]
        self.assertEqual(base64.b64decode(block["base64"]), rtl.read_bytes())
        rtl.write_text("changed")
        self.fails("STALE_REFERENCE", "results.detail", **ref, place=place, source=True)

    def test_t18_first_error_needs_a_checked_exact_path_and_positive_line(self):
        for location in ({"file": "pos.sv"}, {"file": "../pos.sv"}, {"file": "diag.svh"}, {"line": 0}):
            self.simulation_error(**location)
            run = self.ok("results.open", path=self.plan["result"])
            self.assertIn("firstError", run)
            self.assertNotIn("firstErrorSource", run)
            self.fails("UNRESOLVED_SOURCE", "results.detail", runId=run["runId"], itemId="firstError", source=True)
        self.simulation_error(column=0)
        result = self.plan["result"]
        run = self.ok("results.open", path=result)
        self.assertNotIn("column", run["firstErrorSource"])
        self.assertNotIn("firstErrorSource", self.ok("results.open", path=result, cwd="docs"))
        for change in ({"exitCode": 0}, {"sourcesVerified": False}, {"requestSha256": "0" * 64}, {"version": "other"}):
            write_json(self.completion, self.status | change)
            self.assertNotIn("firstErrorSource", self.ok("results.open", path=result))
        for args in (self.plan["args"][:-1], self.plan["args"] + ["+extra"]):
            write_json(self.request, self.plan)
            write_json(self.root / result, self.doc | {"args": args})
            write_json(self.completion, self.status | {"resultSha256": sha(self.root / result)})
            self.assertNotIn("firstErrorSource", self.ok("results.open", path=result))
            write_json(self.request, self.plan | {"args": args})
            write_json(self.completion, self.status | {"resultSha256": sha(self.root / result),
                                                       "requestSha256": sha(self.request)})
            self.assertNotIn("firstErrorSource", self.ok("results.open", path=result))

    def test_t09_a_line_directive_in_any_input_withholds_first_errors_and_definitions(self):
        other = self.root / "other.sv"
        for action, field in (("definition", "definitionSource"), ("source", "firstErrorSource")):
            other.write_bytes(b"module other; endmodule\n")
            rtl = self.inspection() if action == "definition" else self.simulation_error()
            name = rtl.relative_to(self.root).as_posix()
            kind = self.plan["kind"]

            def reopen():
                paths = {"other.sv": sha(other), name: sha(rtl)}
                args, _ = simulator_args(kind, self.plan["top"], paths, self.rel, False)
                write_json(self.request, self.plan | {"sources": paths, "args": args})
                result = self.root / self.plan["result"]
                if kind == "simulation":
                    write_json(result, self.doc | {"args": args})
                write_json(self.completion, self.status | {"resultSha256": sha(result), "requestSha256": sha(self.request)})
                run = self.ok("results.open", path=self.plan["result"])
                return {"runId": run["runId"], "itemId": "p1" if action == "definition" else "firstError", action: True}

            with self.subTest(action=action):
                self.assertIn(field, self.ok("results.detail", **reopen()))
                for source, path in ((other, "other.sv"), (rtl, name)):
                    original = source.read_bytes()
                    source.write_bytes(original + b'`line 2 "x.sv" 0\n')
                    error = self.fails("UNRESOLVED_SOURCE", "results.detail", **reopen())
                    self.assertEqual((error["path"], error["lineDirective"]), (path, True))
                    source.write_bytes(original)
                # An included file is searched too. The search is repeated until it finds no directive.
                part = self.root / "part.svh"
                other.write_bytes(b'module other; endmodule\n`include "part.svh"\n')
                part.write_bytes(b'`line 2 "x.sv" 0\n')
                ref = reopen()
                for _ in range(2):
                    error = self.fails("UNRESOLVED_SOURCE", "results.detail", **ref)
                    self.assertEqual((error["path"], error["lineDirective"]), ("part.svh", True))
                part.write_bytes(b"")
                self.assertIn(field, self.ok("results.detail", **ref))
                other.write_bytes(b"module other; endmodule\n")
                # The other input can hide a directive only until it has been searched once.
                ref = reopen()
                other.write_bytes(b"// edited\n")
                self.assertEqual(self.fails("STALE_REFERENCE", "results.detail", **ref)["path"], "other.sv")
                other.write_bytes(b"module other; endmodule\n")
                self.assertIn(field, self.ok("results.detail", **ref))
                other.write_bytes(b"// edited\n")
                self.assertIn(field, self.ok("results.detail", **ref))

    def test_t32_simulation_source_change_or_link_blocks_navigation(self):
        rtl = self.simulation_error()
        run = self.ok("results.open", path=self.plan["result"])
        ref = {"runId": run["runId"], "itemId": "firstError", "source": True}
        original = rtl.read_bytes()
        rtl.write_bytes(original + b" ")
        self.fails("STALE_REFERENCE", "results.detail", **ref)
        copy = self.root / "copy.sv"
        copy.write_bytes(original)
        rtl.unlink()
        rtl.symlink_to(copy)
        self.fails("REFUSED", "results.detail", **ref)

    def test_t13_changed_or_truncated_inspection_cannot_grant_navigation(self):
        self.inspection()
        for flag in ({"designChanged": True}, {"truncated": ["design.json"]}):
            with self.subTest(flag=flag):
                write_json(self.completion, self.status | flag)
                self.fails("INTEGRITY_ERROR", "results.open", path=self.rel)
                direct = self.ok("results.open", path=self.plan["result"])
                self.assertFalse(any("definitionSource" in row for row in self.all_items(direct["runId"], "design")))
        changed = {k: v for k, v in self.status.items() if k not in ("result", "resultSha256", "version", "sourcesVerified")}
        changed["designChanged"] = True
        for update in ({"state": "cancelled", "stopReason": "requested"}, {"version": "0.6.2"},
                       {"sourcesVerified": True}, {"inputMismatch": True}, {"truncated": ["design.json"]}):
            with self.subTest(update=update):
                write_json(self.completion, changed | update)
                self.fails("INTEGRITY_ERROR", "results.open", path=self.rel)
        write_json(self.completion, changed | {"designChanged": 1})
        self.fails("INVALID_INPUT", "results.open", path=self.rel)
        write_json(self.completion, changed | {"truncated": ["stderr.log"]})
        record = self.open()
        self.assertTrue(record["designChanged"])
        self.assertTrue(record["streams"][0]["truncated"])
        self.assertTrue(record["streams"][0]["verified"])
        self.simulation_error()
        write_json(self.completion, changed | {"requestSha256": sha(self.request)})
        self.fails("INTEGRITY_ERROR", "results.open", path=self.rel)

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

    def test_cancelled_before_launch_has_no_exit_or_output_even_if_a_log_appears(self):
        status = {"state": "cancelled", "runId": self.job, "seq": 2, "cancelledBeforeLaunch": True,
                  "stopReason": "requested", "exitCode": None, "requestSha256": sha(self.request),
                  "started": self.plan["started"], "ended": self.status["ended"]}
        write_json(self.completion, status)
        with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
            record = self.open()
            self.assertTrue(record["cancelledBeforeLaunch"])
            self.assertEqual(record["streams"], [])
            self.assertNotIn("artifact", record)
            self.assertFalse(any(c.args[0].endswith(".log") for c in read.call_args_list))
        for update in ({"exitCode": 0}, {"state": "finished"}, {"stopReason": "timeout"},
                       {"cancelledBeforeLaunch": False}, {"truncated": ["design.json"]},
                       {"version": "1"}, {"sourcesVerified": True}, {"exitMismatch": True}, {"inputMismatch": True},
                       {"logSha256": {"stderr.log": sha(self.log)}},
                       {"result": self.plan["result"], "resultSha256": sha(self.design)}):
            with self.subTest(update=update):
                write_json(self.completion, status | update)
                self.fails("INTEGRITY_ERROR", "results.open", path=self.rel)

    def test_t12_failed_launch_bound_to_the_request_has_no_tool_output(self):
        status = {"state": "failedToStart", "runId": self.job, "seq": 1, "requestSha256": sha(self.request),
                  "started": self.plan["started"], "ended": self.status["ended"]}
        write_json(self.completion, status)
        with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
            record = self.open()
            self.assertEqual(record["streams"], [])
            self.assertFalse(any(c.args[0].endswith(".log") for c in read.call_args_list))
        for update in ({"truncated": ["stderr.log"]}, {"version": "1"}, {"sourcesVerified": False},
                       {"exitMismatch": True}, {"inputMismatch": True}, {"logSha256": {"stderr.log": sha(self.log)}}):
            with self.subTest(update=update):
                write_json(self.completion, status | update)
                self.fails("INTEGRITY_ERROR", "results.open", path=self.rel)

    def test_t12_execution_logs_cannot_be_records_or_results(self):
        self.log.unlink()
        self.completion.unlink()
        self.log.hardlink_to(self.request)
        opened = self.open()
        self.assertTrue(opened["completionMissing"])
        self.assertEqual(opened["streams"], [])
        self.assertEqual(opened["warnings"], [
            {"code": "LOG_SHARED", "message": "stderr.log", "sharedWith": "request.json"}])
        self.assertNotIn("missing-tool", json.dumps(opened))
        self.log.unlink()
        for source in (self.completion, self.design):
            with self.subTest(name=source.name):
                write_json(self.completion, self.status | {"logSha256": {}})
                self.log.hardlink_to(source)
                opened = self.open()
                self.assertEqual(opened["streams"], [])
                self.assertEqual(opened["warnings"][0]["sharedWith"], source.name)
                self.assertEqual(opened["artifact"]["path"], self.plan["result"])
                self.assertEqual(opened["recordedExitCode"], 0)
                self.log.unlink()
        # A separate file with the same bytes or an unrelated extra link is allowed.
        self.log.write_bytes(self.design.read_bytes())
        (self.folder / "backup.log").hardlink_to(self.log)
        self.assertFalse(self.open()["streams"][0]["verified"])

    def test_t37_shared_stream_needs_its_own_digest(self):
        self.simulation_error()
        other = self.folder / "stdout.log"
        other.hardlink_to(self.log)
        self.completion.unlink()
        missing = self.open()
        self.assertEqual(missing["streams"], [])
        self.assertEqual([(w["message"], w["sharedWith"]) for w in missing["warnings"]],
                         [("stdout.log", "stderr.log"), ("stderr.log", "stdout.log")])
        write_json(self.completion, self.status)
        one = self.open()
        self.assertEqual([s["name"] for s in one["streams"]], ["stderr.log"])
        self.assertTrue(one["streams"][0]["verified"])
        self.assertEqual(one["warnings"][0]["sharedWith"], "stderr.log")
        self.assertIn("log", self.ok("results.detail", runId=one["runId"], itemId="p1", log=True))
        hashes = {"stdout.log": sha(other), "stderr.log": sha(self.log)}
        write_json(self.completion, self.status | {"logSha256": hashes})
        both = self.open()
        self.assertEqual([s["name"] for s in both["streams"] if s["verified"]], ["stdout.log", "stderr.log"])
        self.assertEqual(both["warnings"], [])

    def test_t32_recheck_execution_log_links_for_each_block(self):
        self.completion.unlink()
        self.log.write_bytes(b"a" * (2 * BLOCK + 7))
        saved = self.open()
        ref = dict(runId=saved["runId"], itemId="p1", log=True)
        original = self.design.read_bytes()
        for offset in (0, BLOCK, 2 * BLOCK):
            with self.subTest(offset=offset):
                self.design.unlink()
                self.design.hardlink_to(self.log)
                error = self.fails("REFUSED", "results.detail", offset=offset, **ref)
                self.assertEqual(error["path"], self.rel + "/stderr.log")
                self.assertEqual(error["sharedWith"], "design.json")
                self.design.unlink()
                self.design.write_bytes(original)
                self.assertIn("log", self.ok("results.detail", offset=offset, **ref))

    def test_t12_reserved_simulation_files_are_never_log_previews(self):
        self.simulation_error()
        for name in ("coverage.json", "waves.vcd"):
            with self.subTest(name=name):
                other = self.folder / name
                other.hardlink_to(self.log)
                record = self.open()
                self.assertEqual(record["streams"], [])
                self.assertEqual(record["warnings"][0]["sharedWith"], name)
                other.unlink()
                self.assertTrue(self.open()["streams"][0]["verified"])

    def test_t32_a_single_link_can_become_shared_during_indexing(self):
        self.completion.unlink()
        self.design.unlink()
        self.assertEqual(self.log.stat().st_nlink, 1)
        read = os.read

        def link_during_read(fd, count):
            data = read(fd, count)
            if data and os.path.samestat(os.fstat(fd), self.log.stat()):
                self.design.hardlink_to(self.log)
            return data

        with patch("os.read", side_effect=link_during_read):
            record = self.open()
        self.assertEqual(record["streams"], [])
        self.assertEqual(record["warnings"][0]["sharedWith"], "design.json")

    def test_t32_report_directory_moves_during_log_preview(self):
        self.completion.unlink()
        self.plan.update(kind="formal", backend="native", depth=3, result=self.rel + "/native/report.json")
        write_json(self.request, self.plan)
        staging = self.folder / "staging"
        staging.mkdir()
        (staging / "report.json").hardlink_to(self.log)
        saved = self.open()
        read = os.pread

        def move_directory(fd, count, offset):
            data = read(fd, count, offset)
            staging.rename(self.folder / "native")
            return data

        with patch("os.pread", side_effect=move_directory):
            error = self.fails("REFUSED", "results.detail", runId=saved["runId"], itemId="p1", log=True)
        self.assertEqual(error["sharedWith"], "native/report.json")

    def test_t37_only_named_logs_are_available_after_a_capture_error(self):
        self.plan.update(kind="simulation", result=self.rel + "/result.json")
        write_json(self.request, self.plan)
        status = {"state": "endUnconfirmed", "runId": self.job, "seq": 2, "requestSha256": sha(self.request),
                  "started": self.plan["started"], "ended": self.status["ended"], "logSha256": {"stderr.log": sha(self.log)}}
        (self.folder / "stdout.log").write_bytes(b"unrelated")
        write_json(self.completion, status)
        with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
            record = self.open()
            self.assertEqual([s["name"] for s in record["streams"]], ["stderr.log"])
            self.assertFalse(any(c.args[0].endswith("stdout.log") for c in read.call_args_list))
        for update in ({"truncated": ["stdout.log"]}, {"logSha256": {}, "truncated": ["stderr.log"]},
                       {"logSha256": {"design.json": sha(self.design)}}):
            with self.subTest(update=update):
                write_json(self.completion, status | update)
                self.fails("INTEGRITY_ERROR", "results.open", path=self.rel)

    def test_t12_output_conflict_never_reads_foreign_logs_or_claims_an_exit(self):
        status = {"state": "failedToStart", "runId": self.job, "seq": 1, "outputConflict": True,
                  "started": self.plan["started"], "ended": self.status["ended"], "requestSha256": sha(self.request)}
        write_json(self.completion, status)
        with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
            record = self.open()
            self.assertTrue(record["outputConflict"])
            self.assertIsNone(record["recordedExitCode"])
            self.assertEqual(record["streams"], [])
            self.assertNotIn("artifact", record)
            self.assertFalse(any(c.args[0].endswith(".log") for c in read.call_args_list))
        for update in ({"exitCode": 0}, {"state": "endUnconfirmed"}, {"stopReason": "requested"},
                       {"truncated": ["design.json"]}, {"version": "1"}, {"exitMismatch": True},
                       {"sourcesVerified": True}, {"inputMismatch": True},
                       {"logSha256": {"stderr.log": sha(self.log)}},
                       {"result": self.plan["result"], "resultSha256": sha(self.design)}):
            with self.subTest(update=update):
                write_json(self.completion, status | update)
                self.fails("INTEGRITY_ERROR", "results.open", path=self.rel)
        write_json(self.completion, status | {"outputConflict": 1})
        self.fails("INVALID_INPUT", "results.open", path=self.rel)

    def test_t37_input_change_before_launch_cannot_claim_tool_output(self):
        status = {"state": "failedToStart", "runId": self.job, "seq": 1, "inputsChanged": True,
                  "started": self.plan["started"], "ended": self.status["ended"]}
        write_json(self.completion, status)
        record = self.open()
        self.assertTrue(record["inputsChanged"])
        self.assertEqual(record["streams"], [])
        self.assertIsNone(record["recordedExitCode"])
        for update in ({"exitCode": 0}, {"state": "finished", "exitCode": 0}, {"outputConflict": True},
                       {"stopReason": "requested"}, {"logSha256": {"stderr.log": sha(self.log)}},
                       {"result": self.plan["result"], "resultSha256": sha(self.design)}):
            with self.subTest(update=update):
                write_json(self.completion, status | update)
                self.fails("INTEGRITY_ERROR", "results.open", path=self.rel)
        write_json(self.completion, status | {"inputsChanged": 1})
        self.fails("INVALID_INPUT", "results.open", path=self.rel)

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

    def test_t12_live_result_checked_before_parsing_or_loading_related_files(self):
        self.simulation_error()
        result = self.root / self.plan["result"]
        ref = {"path": self.plan["result"], "expectedSha256": sha(result)}
        good = self.ok("results.open", **ref)
        self.assertEqual(good["kind"], "simulation")
        self.assertNotIn("recordedExitCode", good)
        self.assertIsNone(good["observedExitCode"])
        write_json(result, self.doc | {"files": {"waveforms": [], "coverage": ["replacement.json"]}})
        with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
            self.fails("STALE_REFERENCE", "results.open", **ref)
            self.assertEqual(read.call_count, 1)
        result.write_bytes(b"not JSON")
        self.fails("STALE_REFERENCE", "results.open", **ref)
        result.unlink()
        result.symlink_to(self.design)
        self.fails("REFUSED", "results.open", path=ref["path"], expectedSha256=sha(self.design))

    def test_t12_expected_hash_does_not_allow_other_paths_or_conflicting_references(self):
        for digest in ("", True, None, "x" * 64, "a" * 65):
            self.fails("INVALID_INPUT", "results.open", path=self.plan["result"], expectedSha256=digest)
        for path in (self.rel, self.rel + "/completion.json", "docs/example/design.json", self.rel + "/../design.json"):
            self.fails("INVALID_INPUT", "results.open", path=path, expectedSha256=sha(self.design))
        self.fails("INVALID_INPUT", "results.open", path=self.plan["result"], expectedSha256=sha(self.design),
                   fromExecution=self.open()["runId"])

    def test_t12_reopened_simulation_matches_ordered_request_before_reading_coverage(self):
        self.simulation_error()
        path = self.plan["result"]
        result = self.root / path
        changed = self.doc | {"args": self.doc["args"] + ["+extra"],
                              "files": {"waveforms": [], "coverage": ["replacement.json"]}}
        write_json(result, changed)
        write_json(self.completion, self.status | {"resultSha256": sha(result)})
        record = self.open()
        self.assertNotIn("args", record)
        with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
            error = self.fails("STALE_REFERENCE", "results.open", path=path, fromExecution=record["runId"])
            self.assertEqual(error["field"], "args")
            self.assertFalse(any(call.args[0].endswith("replacement.json") for call in read.call_args_list))
        self.assertEqual(self.ok("results.open", path=path)["kind"], "simulation")
        write_json(self.request, self.plan | {"args": changed["args"]})
        write_json(self.completion, self.status | {"resultSha256": sha(result), "requestSha256": sha(self.request)})
        record = self.open()
        self.assertTrue(record["inputMismatch"])
        self.assertNotIn("artifact", record)
        self.assertEqual(len(record["streams"]), 1)

    def test_t12_reopen_only_the_exact_extended_preset_even_when_both_records_agree(self):
        self.simulation_error()
        result = self.root / self.plan["result"]
        selection = "--code-coverage=line,branch,expression,fsm"
        toggles = "--code-coverage=line,branch,toggle,expression,fsm"
        for options in ([selection], [toggles], [toggles, selection], [toggles, "--wave-digest=sha256"],
                        ["--code-coverage=line,branch,expression,fsm,toggle"], [selection, "--wave=" + self.rel + "/waves.vcd"],
                        ["--code-coverage=line,branch,fsm,expression"], [selection, selection]):
            with self.subTest(options=options):
                args = self.plan["args"][:-1] + options + self.plan["args"][-1:]
                write_json(self.request, self.plan | {"args": args})
                write_json(result, self.doc | {"args": args})
                write_json(self.completion, self.status | {"resultSha256": sha(result),
                                                           "requestSha256": sha(self.request)})
                record = self.open()
                if options in ([selection], [toggles]):
                    self.assertTrue(record["extendedCoverage"])
                    self.assertEqual(record.get("toggleCoverage", False), options == [toggles])
                    self.assertTrue(record["instrument"])
                    self.assertNotIn("waveFormat", record)
                    self.assertIn("artifact", record)
                else:
                    self.assertTrue(record["inputMismatch"])
                    self.assertNotIn("artifact", record)

    def test_io01_reopening_keeps_the_recorded_exit_separate_and_watches_the_record(self):
        self.simulation_error()
        write_json(self.completion, self.status | {"exitCode": 0})
        run = self.ok("results.open", path=self.plan["result"], fromExecution=self.open()["runId"])
        self.assertEqual((run["exitCode"], run["recordedExitCode"], run["observedExitCode"]), (2, 0, None))
        self.assertNotIn("firstErrorSource", run)
        self.assertIn(self.rel + "/completion.json", run["watchedPaths"])
        self.assertIn(self.rel + "/request.json", run["watchedPaths"])
        self.assertNotIn("recordedExitCode", self.ok("results.open", path=self.plan["result"]))

    def test_t32_reload_checks_both_records_even_after_the_execution_view_closes(self):
        self.inspection()
        path = self.plan["result"]
        record = self.open()
        linked = self.ok("results.open", path=path, fromExecution=record["runId"])
        hashes = {"request.json": sha(self.request), "completion.json": sha(self.completion)}
        self.assertEqual(linked["recordHashes"], hashes)
        self.assertNotIn("recordHashes", self.ok("results.open", path=path))
        ref = dict(path=path, expectedSha256=sha(self.design), expectedRecordHashes=hashes)
        self.ok("results.close", runId=record["runId"])
        self.ok("results.close", runId=linked["runId"])
        with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
            fresh = self.ok("results.open", **ref)
            self.assertFalse(any(call.args[0].endswith((".log", ".sv")) for call in read.call_args_list))
        self.assertEqual(fresh, linked | {"runId": fresh["runId"]})
        self.assertNotEqual(fresh["runId"], linked["runId"])
        write_json(self.completion, self.status | {"exitCode": 1})
        with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
            self.fails("STALE_REFERENCE", "results.open", **ref)
            self.assertFalse(any(call.args[0].endswith("design.json") for call in read.call_args_list))
        write_json(self.completion, self.status)
        self.assertEqual(self.ok("results.open", **ref)["recordedExitCode"], 0)
        self.completion.unlink()
        self.fails("STALE_REFERENCE", "results.open", **ref)

    def test_t12_t37_records_must_stay_current_while_indexing_logs(self):
        completion = self.completion.read_bytes()
        for member, target in (("", self.request), ("/request.json", self.completion), ("/completion.json", None)):
            with self.subTest(member=member):
                if target is None:
                    self.completion.unlink()
                    target = self.completion
                replacement = completion if target == self.completion else target.read_bytes()
                path = self.rel + member
                before = set(self.service.store.runs)
                with self.replace_during_read(self.log, target, replacement):
                    error = self.fails("STALE_REFERENCE", "results.open", path=path)
                self.assertEqual(error["path"], self.rel + "/" + target.name)
                self.assertTrue(error["retryable"])
                self.assertEqual(set(self.service.store.runs), before)
                self.assertTrue(self.ok("results.open", path=path)["streams"][0]["verified"])

    def test_t13_t32_replacement_during_open_cannot_inherit_an_exit_or_navigation(self):
        self.inspection()
        ref = self.open()["runId"]
        hashes = {"request.json": sha(self.request), "completion.json": sha(self.completion)}
        expected = {"expectedSha256": sha(self.design)}
        for options, target in (({"fromExecution": ref}, self.request),
                                (expected | {"expectedRecordHashes": hashes}, self.completion),
                                (expected, self.design), ({}, self.design)):
            with self.subTest(options=options):
                original = target.read_bytes()
                before = set(self.service.store.runs)
                replacement = original if target == self.completion else original + b" "
                with self.replace_during_read(self.design, target, replacement):
                    error = self.fails("STALE_REFERENCE", "results.open", path=self.plan["result"], **options)
                self.assertEqual(error["path"], self.rel + "/" + target.name)
                self.assertTrue(error["retryable"])
                self.assertEqual(set(self.service.store.runs), before)
                target.write_bytes(original)
                fresh = self.ok("results.open", path=self.plan["result"], **options)
                self.assertEqual(fresh["total"], 4)
                self.assertEqual("recordedExitCode" in fresh, target != self.design)

    def test_t14_changed_measurement_or_result_is_rejected_before_registration(self):
        self.simulation_error()
        coverage = self.folder / "coverage.json"
        shutil.copyfile(self.root / "docs/example/coverage.json", coverage)
        result = self.root / self.plan["result"]
        self.doc["files"].update(coverage=[self.rel + "/coverage.json"], coverage_sha256=[sha(coverage)])
        write_json(result, self.doc)
        ref = dict(path=self.plan["result"], expectedSha256=sha(result))
        for target in (result, coverage):
            with self.subTest(target=target.name):
                original = target.read_bytes()
                with self.replace_during_read(coverage, target, original + b" "):
                    error = self.fails("STALE_REFERENCE", "results.open", **ref)
                self.assertEqual(error["path"], self.rel + "/" + target.name)
                target.write_bytes(original)
                self.assertTrue(self.ok("results.open", **ref)["coverage"][0]["verified"])

    def test_t32_reload_refuses_partial_or_conflicting_bindings_and_links(self):
        path = self.plan["result"]
        digest = sha(self.design)
        hashes = {"request.json": sha(self.request), "completion.json": sha(self.completion)}
        ref = dict(path=path, expectedSha256=digest, expectedRecordHashes=hashes)
        self.fails("INVALID_INPUT", "results.open", path=path, expectedRecordHashes=hashes)
        self.fails("INVALID_INPUT", "results.open", **ref, fromExecution=self.open()["runId"])
        for invalid in (None, {}, [], {"completion.json": sha(self.completion)},
                        hashes | {"../request.json": digest}, hashes | {"request.json": 0}):
            with self.subTest(invalid=invalid):
                self.fails("INVALID_INPUT", "results.open", **(ref | {"expectedRecordHashes": invalid}))
        self.fails("STALE_REFERENCE", "results.open", **(ref | {"expectedSha256": "f" * 64}))
        self.fails("STALE_REFERENCE", "results.open", **(ref | {"path": self.rel + "/result.json"}))
        self.fails("STALE_REFERENCE", "results.open",
                   **(ref | {"expectedRecordHashes": hashes | {"request.json": "a" * 64}}))
        copy = self.folder / "other.json"
        self.completion.rename(copy)
        self.completion.symlink_to(copy)
        self.fails("REFUSED", "results.open", **ref)

    def test_linked_evidence_keeps_record_limits_and_denies_links(self):
        self.inspection()
        run = self.ok("results.open", path=self.plan["result"], fromExecution=self.open()["runId"])
        ref = {"runId": run["runId"], "itemId": "p1", "definition": True}
        other = self.folder / "copy.json"
        self.completion.rename(other)
        self.completion.symlink_to(other)
        stale = self.ok("results.detail", **ref)
        self.assertEqual(stale["changed"]["path"], self.rel + "/completion.json")
        self.assertNotIn("definitionSource", stale)
        self.completion.unlink()
        with self.completion.open("wb") as file:
            file.truncate(2 * 1024 * 1024 + 1)
        stale = self.ok("results.detail", **ref)
        self.assertIn("2097152", stale["changed"]["reason"])
        self.assertNotIn("definitionSource", stale)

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
        self.fails("STALE_REFERENCE", "results.open", path=self.plan["result"], expectedSha256=sha(self.design))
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

    def test_t32_last_log_block_rechecks_earlier_bytes_even_without_a_completion_hash(self):
        for recorded, tail in ((True, b"end"), (False, b"c" * BLOCK)):
            with self.subTest(recorded=recorded):
                data = b"a" * BLOCK + b"b" * BLOCK + tail
                self.log.write_bytes(data)
                hashes = {"stderr.log": sha(self.log)} if recorded else {}
                write_json(self.completion, self.status | {"logSha256": hashes})
                record = self.open()
                self.assertEqual(record["streams"][0]["verified"], recorded)
                ref = dict(runId=record["runId"], itemId="p1", log=True)
                self.assertEqual(self.ok("results.detail", **ref)["log"]["next"], BLOCK)
                self.assertEqual(self.ok("results.detail", offset=BLOCK, **ref)["log"]["next"], 2 * BLOCK)
                with self.log.open("r+b") as log:
                    log.write(b"!")
                response = self.call("results.detail", offset=2 * BLOCK, **ref)
                self.assertFalse("result" in response, "the last block was returned after an earlier block changed")
                error = response["error"]
                self.assertEqual(error["code"], "STALE_REFERENCE")
                self.assertEqual(error["path"], self.rel + "/stderr.log")
                self.log.write_bytes(data)
                last = self.ok("results.detail", offset=2 * BLOCK, **ref)["log"]
                self.assertEqual(base64.b64decode(last["base64"]), tail)
                self.assertIsNone(last["next"])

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
