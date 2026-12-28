"""T38. Scanner preflight uses the original simulation arguments and every input hash."""

import copy
import json
import os
import shutil
import time
import unittest
from unittest.mock import patch

from support import ReaderCase, ROOT, sha, write_json
from kirimasim_reader import execution
from kirimasim_reader.errors import ReaderError
from kirimasim_reader.execution import Execution, TERMINAL


@unittest.skipUnless(os.name == "posix", "POSIX process groups")
class ScanTests(ReaderCase):
    def setUp(self):
        super().setUp()
        self.binary = self.root / "kirimasim-unr"
        shutil.copyfile(ROOT / "test/fixtures/fake_scan.py", self.binary)
        self.binary.chmod(0o700)
        self.directory = self.root / "RTL 日本語; $a" / "spec"
        shutil.copytree(ROOT / "test/fixtures/unr", self.directory)
        self.plan_path = self.directory / "--plan.json"
        self.plan = json.loads((self.directory / "plan.json").read_bytes())
        self.sim = self.plan["simulation"]
        self.sim.update(result="../../work/run/result.json", coverage="../../work/run/coverage.json")
        self.source = self.directory / "gate.sv"
        self.result_path = self.root / "work/run/result.json"
        self.coverage_path = self.result_path.with_name("coverage.json")
        example = self.root / "docs/example/runs/example"
        self.result = json.loads((example / "idle-result.json").read_bytes())
        self.result["args"] = ["--state=4", "--top=tb", "--result=run/result.json",
                               "--coverage=run/coverage.json", "../RTL 日本語; $a/spec/gate.sv",
                               "../RTL 日本語; $a/spec/tb.sv", "+keep", "--fail-on-error"]
        self.result["files"]["coverage"] = ["run/coverage.json"]
        write_json(self.result_path, self.result)
        write_json(self.plan_path, self.plan)
        shutil.copyfile(example / "idle.json", self.coverage_path)
        self.job = Execution(self.service.root, str(self.binary))
        self.addCleanup(self.job.close)
        self.params = {"kind": "scan", "plan": self.plan_path.relative_to(self.root).as_posix()}

    def preview(self):
        return self.job.preview(self.params)

    def refused(self):
        with self.assertRaises(ReaderError) as caught:
            self.preview()
        self.assertFalse((self.root / "runs").exists())
        return caught.exception

    def launch(self, preview, expected_exit=0):
        ref = {"runId": preview["runId"]}
        self.job.start(ref)
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            result = self.job.status(ref)
            if result["state"] in TERMINAL:
                self.assertEqual((result["state"], result["exitCode"]), ("finished", expected_exit))
                return result
            time.sleep(0.025)
        self.fail("scan did not finish")

    def simulate(self):
        simulator = self.root / "simulator"
        shutil.copyfile(ROOT / "test/fixtures/fake_kirimasim.py", simulator)
        simulator.chmod(0o700)
        job = Execution(self.service.root, str(simulator))
        self.addCleanup(job.close)
        sources = [(self.directory / name).relative_to(self.root).as_posix() for name in self.sim["sources"]]
        plan = job.preview({"kind": "simulation", "top": "tb", "sources": sources})
        ref = {"runId": plan["runId"]}
        job.start(ref)
        job.worker.join(timeout=10)
        self.assertIs(job.status(ref)["sourcesVerified"], True)
        self.sim.update(result="../../" + plan["result"], coverage="../../" + plan["output"] + "/coverage.json")
        write_json(self.plan_path, self.plan)
        return self.root / plan["output"]

    def test_t38_recheck_both_simulation_sources_and_the_original_result(self):
        folder = self.simulate()
        preview = self.preview()
        self.assertTrue(preview["simulationSourcesVerified"])
        self.assertEqual(preview["simulationRecords"], {
            file.relative_to(self.root).as_posix(): sha(file) for file in (folder / "request.json", folder / "completion.json")
        })
        for file in (self.source, self.directory / "tb.sv", folder / "result.json", folder / "request.json"):
            with self.subTest(file=file.name), self.assertRaises(ReaderError) as error:
                original = file.read_bytes()
                try:
                    file.write_bytes(original + b"\n")
                    self.preview()
                finally:
                    file.write_bytes(original)
            self.assertEqual(error.exception.field, "simulation.rtl" if file.suffix == ".sv" else "simulation.record")
        self.launch(self.preview())

    def test_t38_distinguish_missing_legacy_and_failed_completion_checks(self):
        folder = self.simulate()
        request = folder / "request.json"
        completion = folder / "completion.json"
        status = json.loads(completion.read_bytes())
        write_json(completion, status | {"sourcesVerified": False})
        with self.assertRaises(ReaderError) as error:
            self.preview()
        self.assertEqual(error.exception.field, "simulation.rtl")
        del status["sourcesVerified"]
        write_json(completion, status)
        self.assertFalse(self.preview()["simulationSourcesVerified"])
        for file in (request, completion):
            raw = file.read_bytes()
            file.unlink()
            with self.assertRaises(ReaderError) as error:
                self.preview()
            self.assertEqual(error.exception.field, "simulation.record")
            file.write_bytes(raw)
        checked = self.preview()
        request.unlink()
        completion.unlink()
        with self.assertRaises(ReaderError) as error:
            self.job.start({"runId": checked["runId"]})
        self.assertEqual(error.exception.code, "STALE_REFERENCE")
        self.assertFalse((self.root / checked["output"]).exists())
        self.assertNotIn("simulationRecords", self.preview())

    def test_t38_simulation_record_replaced_during_scan_start(self):
        folder = self.simulate()
        preview = self.preview()
        create = execution._new_file

        def replace(fd, name):
            if name == "request.json":
                target = folder / "completion.json"
                replacement = folder / "replacement"
                shutil.copyfile(target, replacement)
                replacement.replace(target)
            return create(fd, name)

        with patch.object(execution, "_new_file", replace):
            ref = {"runId": preview["runId"]}
            self.job.start(ref)
            self.job.worker.join(timeout=10)
        status = self.job.status(ref)
        self.assertEqual(status["state"], "failedToStart")
        self.assertTrue(status["inputsChanged"])
        self.assertFalse((self.root / preview["output"] / "scan").exists())

    def test_t38_input_changed_during_reservation_skips_scan(self):
        create = execution._new_file
        for target in (self.plan_path, self.result_path, self.coverage_path, self.source):
            with self.subTest(target=target.name):
                job = Execution(self.service.root, str(self.binary))
                self.addCleanup(job.close)
                preview = job.preview(self.params)
                ref = {"runId": preview["runId"]}
                data = target.read_bytes()

                def change(fd, name):
                    if name == "request.json":
                        target.write_bytes(data + b" ")
                    return create(fd, name)

                with patch.object(execution, "_new_file", side_effect=change), \
                        patch("subprocess.Popen", side_effect=OSError("unexpected launch")) as launch:
                    job.start(ref)
                    job.worker.join(5)
                launch.assert_not_called()
                self.assertEqual(job.status(ref)["state"], "failedToStart")
                self.assertTrue(job.status(ref)["inputsChanged"])
                self.assertFalse((self.root / preview["result"]).parent.exists())
                self.assertEqual(target.read_bytes(), data + b" ")
                target.write_bytes(data)

    def test_t12_occupied_scan_directory_refuses_launch_and_preserves_the_manifest(self):
        preview = self.preview()
        ref = {"runId": preview["runId"]}
        manifest = self.root / preview["result"]
        create = execution._new_file

        def occupy(fd, name):
            if name == "request.json":
                manifest.parent.mkdir()
                manifest.write_bytes(b"keep")
            return create(fd, name)

        with patch.object(execution, "_new_file", side_effect=occupy), \
                patch("subprocess.Popen", side_effect=OSError("unexpected launch")) as launch:
            self.job.start(ref)
            self.job.worker.join(5)
            end = self.job.status(ref)
        launch.assert_not_called()
        self.assertEqual(end["state"], "failedToStart")
        self.assertTrue(end["outputConflict"])
        self.assertEqual(manifest.read_bytes(), b"keep")
        saved = self.ok("results.open", path=preview["output"])
        self.assertTrue(saved["outputConflict"])
        self.assertEqual(saved["streams"], [])
        self.assertNotIn("artifact", saved)

    def test_a_simulation_that_could_have_read_other_files_is_refused(self):
        self.result["args"] = [arg.replace("tb.sv", "t*.sv") for arg in self.result["args"]]
        write_json(self.result_path, self.result)
        error = self.refused()
        self.assertEqual((error.code, error.field), ("REFUSED", "simulation.sources"))
        self.assertIn("*", error.extra["pattern"])

    def test_instrumented_options_reported_together_plain_only_scanned(self):
        saved = self.result_path.read_bytes()
        self.result["args"] += ["--wave=private.vcd", "--code-coverage=line,branch"]
        write_json(self.result_path, self.result)
        original = self.result_path.read_bytes()
        error = self.refused()
        self.assertEqual(error.extra["unsupportedOptions"], ["--wave", "--code-coverage"])
        self.assertNotIn("private.vcd", error.message)
        self.assertEqual(self.result_path.read_bytes(), original)
        self.result_path.write_bytes(saved)
        preview = self.preview()
        self.assertEqual(preview["args"], ["scan", "./" + self.params["plan"], "--out", preview["output"] + "/scan"])
        self.assertEqual(preview["inputs"]["plan"]["sha256"], sha(self.plan_path))
        self.assertEqual(preview["inputs"]["result"]["sha256"], sha(self.result_path))
        self.assertEqual(preview["inputs"]["coverage"]["sha256"], sha(self.coverage_path))
        self.assertEqual(list(preview["sources"]), ["RTL 日本語; $a/spec/gate.sv", "RTL 日本語; $a/spec/tb.sv"])
        before = {p: sha(p) for p in (self.plan_path, self.result_path, self.coverage_path, self.source)}
        end = self.launch(preview)
        opened = self.ok("results.open", path=end["result"])
        self.assertEqual(opened["kind"], "unr")
        self.assertEqual(opened["result"], {"path": preview["result"], "sha256": end["resultSha256"]})
        self.assertEqual(before, {p: sha(p) for p in before})

    def test_t38_process_exit_differs_from_scan_and_manifest_is_read_once(self):
        with self.binary.open("a") as script:
            script.write("\nsys.exit(2)\n")
        preview = self.preview()
        end = self.launch(preview, expected_exit=2)
        self.assertTrue(end["exitMismatch"])
        run = self.ok("results.open", path=preview["output"])
        self.assertEqual(run["recordedExitCode"], 2)
        for ref in ({"expectedSha256": end["resultSha256"]}, {"fromExecution": run["runId"]}):
            with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
                opened = self.ok("results.open", path=end["result"], **ref)
                self.assertEqual(sum(call.args[0].endswith("/manifest.json") for call in read.call_args_list), 1)
            self.assertEqual(opened["exitCode"], 0)
            self.assertIsNone(opened["observedExitCode"])
            self.assertEqual(opened.get("recordedExitCode"), 2 if "fromExecution" in ref else None)

    def test_mismatched_manifest_is_not_attributed_to_the_job(self):
        (self.root / "mismatch").touch()
        end = self.launch(self.preview())
        self.assertTrue(end["inputMismatch"])
        self.assertNotIn("result", end)

    def test_saved_scan_needs_neither_the_tool_nor_the_original_inputs(self):
        preview = self.preview()
        end = self.launch(preview)
        self.binary.unlink()
        shutil.rmtree(self.directory)
        self.result_path.unlink()
        self.coverage_path.unlink()
        with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
            record = self.ok("results.open", path=preview["output"])
            self.assertEqual(record["scanInputs"], {"plan": self.params["plan"], "result": "work/run/result.json",
                                                    "coverage": "work/run/coverage.json", "dut": preview["dut"]})
            self.assertNotIn("args", record)
            self.assertNotIn("coverageVerified", record)
            self.assertNotIn(preview["inputs"]["coverage"]["sha256"], json.dumps(record))
            opened = self.ok("results.open", path=end["result"], fromExecution=record["runId"])
            self.assertEqual(opened["recordedExitCode"], 0)
            reloaded = self.ok("results.open", path=end["result"], expectedSha256=end["resultSha256"],
                               expectedRecordHashes=opened["recordHashes"])
            self.assertEqual(reloaded, opened | {"runId": reloaded["runId"]})
            prefix = os.path.join(self.service.root.real, preview["output"]) + "/"
            self.assertTrue(all(call.args[0].startswith(prefix) for call in read.call_args_list))

    def test_t38_scan_outputs_cannot_double_as_logs(self):
        preview = self.preview()
        end = self.launch(preview)
        folder = self.root / preview["output"]
        log = folder / "stderr.log"
        (folder / "completion.json").unlink()
        for name in ("manifest.json", "points.json", "report.json", "review-candidates.json"):
            with self.subTest(name=name):
                log.unlink()
                log.hardlink_to((self.root / end["result"]).with_name(name))
                record = self.ok("results.open", path=preview["output"])
                self.assertEqual([s["name"] for s in record["streams"]], ["stdout.log"])
                self.assertEqual(record["warnings"], [
                    {"code": "LOG_SHARED", "message": "stderr.log", "sharedWith": "scan/" + name}])

    def test_invalid_saved_scan_request_withholds_the_link_but_keeps_logs(self):
        preview = self.preview()
        end = self.launch(preview)
        request = self.root / preview["output"] / "request.json"
        completion = request.with_name("completion.json")
        original = json.loads(request.read_bytes())
        status = json.loads(completion.read_bytes())
        inputs = original["inputs"]
        for changes in [
            {"args": [*preview["args"], "--token=private-value"]}, {"dut": "other.sv"}, {"dut": []},
            {"inputs": None}, {"inputs": {"plan": inputs["plan"]}},
            *({"inputs": inputs | {"result": inputs["result"] | edit}} for edit in [
                {"sha256": "invalid"}, {"path": "../private-value"}, {"path": "command:private-value"},
                {"path": "work/../other.json"}, {"path": preview["dut"]}, {"path": inputs["coverage"]["path"]},
            ]),
        ]:
            with self.subTest(changes=changes):
                write_json(request, original | changes)
                write_json(completion, status | {"requestSha256": sha(request)})
                record = self.ok("results.open", path=preview["output"])
                self.assertTrue(record["inputMismatch"])
                self.assertNotIn("artifact", record)
                self.assertNotIn("scanInputs", record)
                self.assertNotIn("private-value", json.dumps(record))
                self.fails("INVALID_INPUT", "results.open", path=end["result"], fromExecution=record["runId"])
                self.assertIn("log", self.ok("results.detail", runId=record["runId"], itemId="p1", log=True))

    def test_linked_scan_checks_manifest_inputs_before_reading_outputs(self):
        preview = self.preview()
        end = self.launch(preview)
        manifest = self.root / end["result"]
        completion = self.root / preview["output"] / "completion.json"
        original = json.loads(manifest.read_bytes())
        status = json.loads(completion.read_bytes())
        inputs = original["inputs"]
        for changes in [
            {"argv": ["scan", "other.json"]}, {"input_path_base": "cwd"},
            {"plan": original["plan"] | {"sha256": "0" * 64}}, {"inputs": inputs[:-1]},
            {"inputs": [inputs[0], inputs[1], inputs[3], inputs[2], inputs[4]]},
            *({"inputs": [*inputs[:i], item | {"sha256": "0" * 64}, *inputs[i + 1:]]}
              for i, item in enumerate(inputs)),
            {"inputs": [inputs[0] | {"path": "another.json"}, *inputs[1:]]},
            *({"inputs": [*inputs[:2], inputs[2] | {"path": prefix + "/../gate.sv"}, *inputs[3:]]}
              for prefix in ("command:other", "~other", "bad\nname")),
            {"inputs": [*inputs[:-1], inputs[-1] | {"role": "simulation-source"}]},
        ]:
            with self.subTest(changes=changes):
                write_json(manifest, original | changes)
                write_json(completion, status | {"resultSha256": sha(manifest)})
                record = self.ok("results.open", path=preview["output"])
                with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
                    error = self.fails("STALE_REFERENCE", "results.open", path=end["result"],
                                       fromExecution=record["runId"])
                    self.assertEqual(error["field"], "inputs")
                    self.assertCountEqual([os.path.basename(c.args[0]) for c in read.call_args_list],
                                          ["request.json", "completion.json", "manifest.json"])
                self.assertIn("log", self.ok("results.detail", runId=record["runId"], itemId="p2", log=True))
                self.assertEqual(self.ok("results.open", path=end["result"])["kind"], "unr")

    def test_inputs_changed_after_preview_are_rejected_before_output(self):
        for file in (self.source, self.plan_path, self.result_path, self.coverage_path):
            with self.subTest(file=file):
                preview = self.preview()
                original = file.read_bytes()
                file.write_bytes(original + b"\n")
                with self.assertRaises(ReaderError) as caught:
                    self.job.start({"runId": preview["runId"]})
                self.assertEqual(caught.exception.code, "STALE_REFERENCE")
                self.assertFalse((self.root / "runs").exists())
                file.write_bytes(original)

    def test_run_quality_checks_are_independent_of_exit_code(self):
        for key, value in [
            ("stage", "elaboration"), ("exit_code", False), ("exit_code", 1), ("end", {"reason": "time_limit"}),
            ("first_error", {}), ("diagnostics", {"errors": 1, "warnings": 0}),
            ("files", {"coverage": ["other.json"]}), ("seed", 1),
            *(("reports", self.result["reports"] | {name: count})
              for name, count in (("error", 1), ("fatal", 1), ("assertion_failures", 1), ("assertion_failures", None))),
        ]:
            with self.subTest(key=key, value=value):
                write_json(self.result_path, self.result | {key: value})
                self.refused()

    def test_seed_option_order_cwd_and_sources(self):
        args = self.result["args"]
        for change in (["--state=2", *args[1:]], [*args, "--top=tb"], [*args, "--flag"], [*args, "--seed=00"],
                       [*args[:4], args[5], args[4]], ["--top=other", *args[2:]],
                       ["--top=tb", "--result=wrong/result.json", *args[3:]],
                       ["--top=tb", "--result=../run/result.json", *args[3:]],
                       [*args[:4], "/elsewhere.sv", args[5]]):
            with self.subTest(change=change):
                write_json(self.result_path, self.result | {"args": change})
                self.refused()
        write_json(self.result_path, self.result | {"args": [*args[1:], "--seed=18446744073709551615"], "seed": 2**64 - 1})
        self.assertEqual(self.preview()["top"], "tb")

    def test_unknown_plan_paths_and_escaped_or_linked_references(self):
        for location, field, value in [
            ("simulation", "result", "../../../other.json"), ("simulation", "sources", ["gate.sv", "command:foo"]),
            ("simulation", "coverage", "/tmp/coverage.json"), ("formal", "source", "other.sv"),
            ("", "code_target_runs", []), ("", "schema", "kirimasim-unr.plan/2"), ("", "targets", []),
        ]:
            with self.subTest(field=field):
                plan = copy.deepcopy(self.plan)
                (plan[location] if location else plan)[field] = value
                write_json(self.plan_path, plan)
                self.refused()
        write_json(self.plan_path, self.plan)
        self.source.rename(self.directory / "linked.sv")
        self.source.symlink_to("linked.sv")
        self.refused()

    def test_plan_cannot_hide_an_unusable_record_path_behind_parent_references(self):
        for name in ("~other", "command:other"):
            with self.subTest(name=name):
                saved = self.root / name
                (self.root / "work").rename(saved)
                try:
                    self.sim.update(result=f"../../{name}/run/result.json", coverage=f"../../{name}/run/coverage.json")
                    write_json(self.plan_path, self.plan)
                    self.assertEqual(self.refused().field, "simulation.result")
                finally:
                    saved.rename(self.root / "work")

    def test_plan_cannot_choose_command_or_output_and_old_preview_is_invalidated(self):
        ref = {"runId": self.preview()["runId"]}
        for settings in ({"args": ["analyze"]}, {"instrument": False}, {"output": "scan"}, {"kind": "analyze"}):
            with self.assertRaises(ReaderError):
                self.job.preview(self.params | settings)
        with self.assertRaises(ReaderError):
            self.job.start(ref)
        self.assertFalse((self.root / "runs").exists())

    def test_t38_matching_digest_cannot_mask_missing_bins(self):
        cov = json.loads((self.root / "docs/example/coverage.json").read_bytes())
        del cov["code"]
        cov["points"].pop(0)
        write_json(self.coverage_path, cov)
        self.result["files"]["coverage_sha256"] = [sha(self.coverage_path)]
        write_json(self.result_path, self.result)
        self.assertEqual(self.refused().code, "INTEGRITY_ERROR")

    def test_t38_check_the_simulators_coverage_digest_before_scanning(self):
        self.assertFalse(self.preview()["coverageVerified"])
        digest = sha(self.coverage_path)
        with patch("subprocess.Popen") as launch:
            for bad in (None, [], [digest, digest], [digest.upper()], [False], ["b" * 64]):
                with self.subTest(bad=bad):
                    self.result["files"]["coverage_sha256"] = bad
                    write_json(self.result_path, self.result)
                    self.assertTrue(self.refused().field.startswith("files.coverage_sha256"))
            self.result["files"]["coverage_sha256"] = [digest]
            write_json(self.result_path, self.result)
            checked = self.preview()
            self.assertTrue(checked["coverageVerified"])
            self.coverage_path.write_bytes(self.coverage_path.read_bytes() + b"\n")
            with self.assertRaises(ReaderError):
                self.job.start({"runId": checked["runId"]})
            self.assertEqual(self.refused().field, "files.coverage_sha256[0]")
            launch.assert_not_called()

    def test_t38_accept_optional_coverage_names_without_using_them_as_inputs(self):
        cov = json.loads(self.coverage_path.read_bytes())
        names = ["not-an-input.sv", "", "not-an-input.sv"]
        write_json(self.coverage_path, cov | {"sources": names})
        self.result["files"]["coverage_sha256"] = [sha(self.coverage_path)]
        write_json(self.result_path, self.result)
        checked = self.preview()
        self.assertTrue(checked["coverageVerified"])
        self.assertEqual(list(checked["sources"]), ["RTL 日本語; $a/spec/gate.sv", "RTL 日本語; $a/spec/tb.sv"])
        for extra in ({"sources": []}, {"sources": [1]}, {"sources": ["/a"]}, {"sources": ["../bad"]},
                      {"sources": ["a/./b"]}, {"sources": ["a//b"]}, {"sources": ["a\0b"]},
                      {"sources": names, "code": {}}, {"sources": names, "unknown": []}):
            with self.subTest(extra=extra):
                write_json(self.coverage_path, cov | extra)
                self.result["files"]["coverage_sha256"] = [sha(self.coverage_path)]
                write_json(self.result_path, self.result)
                self.assertNotEqual(self.refused().field, "files.coverage_sha256[0]")

    def test_t38_source_names_follow_the_design_and_are_never_opened(self):
        cov = json.loads(self.coverage_path.read_bytes())
        self.assertNotIn("sources", cov)
        for names in (["RTL/tb.sv", "RTL/gate.sv"], ["gate.sv", "gate.sv"], ["", "missing/include.svh"], [""]):
            with self.subTest(names=names), \
                    patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
                write_json(self.coverage_path, cov | {"sources": names})
                preview = self.preview()
                self.assertEqual(preview["inputs"]["coverage"]["sha256"], sha(self.coverage_path))
                self.assertEqual(list(preview["sources"]), ["RTL 日本語; $a/spec/gate.sv", "RTL 日本語; $a/spec/tb.sv"])
                self.assertCountEqual({os.path.basename(call.args[0]) for call in read.call_args_list},
                                      ["--plan.json", "result.json", "coverage.json", "gate.sv", "tb.sv"])
        self.launch(preview)

    def test_t38_refuse_a_malformed_source_table_or_another_coverage_field(self):
        cov = json.loads(self.coverage_path.read_bytes())
        for names, field in [(None, "sources"), ("gate.sv", "sources"), ({}, "sources"), ([["gate.sv"]], "sources[0]"),
                             (["gate.sv", 1], "sources[1]"),
                             *(([name], "sources[0]") for name in ("/gate.sv", "a/../b.sv", "./b.sv", "a//b.sv", "a/", "a\0b"))]:
            with self.subTest(names=names):
                write_json(self.coverage_path, cov | {"sources": names})
                error = self.refused()
                self.assertEqual((error.code, error.field), ("INVALID_INPUT", field))
        write_json(self.coverage_path, cov | {"sources": []})
        error = self.refused()
        self.assertEqual((error.code, error.field), ("INTEGRITY_ERROR", "directives[0].source"))
        for extra in ({"coverage_root": "."}, {"sources": ["gate.sv"], "code": {}}):
            with self.subTest(extra=extra):
                write_json(self.coverage_path, cov | extra)
                error = self.refused()
                self.assertEqual((error.code, error.field), ("REFUSED", "simulation.coverage"))
        self.result["args"].append("--coverage-root=.")
        write_json(self.result_path, self.result)
        write_json(self.coverage_path, cov | {"sources": ["gate.sv"]})
        self.assertEqual(self.refused().extra["unsupportedOptions"], ["--coverage-root"])

    def test_coverage_checked_and_path_search_is_for_scanner_only(self):
        with patch.dict(os.environ, PATH="." + os.pathsep + str(self.root)):
            preview = Execution(self.service.root, "").preview(self.params)
            self.assertEqual(preview["executable"], str(self.binary.resolve()))
        cov = json.loads(self.coverage_path.read_bytes())
        for extra in ({"code": {}}, {"definitions": "other"}, {"schema": "other"}, {"design": "?"}):
            write_json(self.coverage_path, cov | extra)
            self.refused()
