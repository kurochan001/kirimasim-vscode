"""T12/T37. Synthetic executables, isolated run folders and a real stdio disconnect."""

import json
import os
import signal
import subprocess
import sys
import threading
import time
import unittest
from unittest.mock import patch

from support import ReaderCase, SERVICE, sha
from kirimasim_reader import execution, records
from kirimasim_reader.errors import ReaderError
from kirimasim_reader.execution import Execution, TERMINAL
from kirimasim_reader.paths import Root

TOOL = r'''#!/usr/bin/env python3
import json, os, signal, subprocess, sys, time
from pathlib import Path
args = sys.argv[1:]
top = next(a.split("=", 1)[1] for a in args if a.startswith("--top="))
print("stderr is separate", file=sys.stderr, flush=True)
if top == "hold":
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
    def finish(*args):
        child.wait(timeout=2)
        sys.exit(1)
    signal.signal(signal.SIGTERM, finish)
    print(child.pid, flush=True)
    time.sleep(60)
elif top == "ignore":
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    print("ready", flush=True)
    time.sleep(60)
elif top == "large":
    print("x" * 200000)
elif args[0] == "inspect":
    if top == "rewrite":
        Path(args[2]).write_text("changed during inspection")
    name = "another" if top == "wrong_top" else top
    doc = {"schema": "kirimasim.introspect/1", "tool": {"version":"0.6.2","name":"kirimasim","slang":"demo"},
           "instances": [{"path": name, "definition": name, "kind": "module", "ports": [], "parameters": []}]}
    if top == "partial":
        doc["instances"].append(dict(doc["instances"][0], path="partial.child.leaf", parentPath="partial.child"))
    print(json.dumps(doc).ljust(1024 * 1024 if top == "padded" else 0))
else:
    path = next(a.split("=", 1)[1] for a in args if a.startswith("--result="))
    doc = {"schema":"kirimasim.result/1","tool":{"version":"0.6.2"},"args":args}
    if top == "wrong_order":
        doc["args"] = args[:-2] + list(reversed(args[-2:]))
    if top == "wrong_exit":
        doc["exit_code"] = 0
    if top in ("error", "rewrite"):
        doc["first_error"] = {"file":args[-1][2:], "line":1}
        if top == "rewrite":
            Path(args[-2]).write_text("changed during simulation")
    Path(path).write_text(json.dumps(doc))
    sys.exit(7)
'''


def until(fn, timeout=10):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = fn()
        if value:
            return value
        time.sleep(0.025)
    raise AssertionError("timed out waiting for test process")


@unittest.skipUnless(os.name == "posix", "POSIX process groups")
class ExecutionTests(ReaderCase):
    def setUp(self):
        super().setUp()
        self.binary = self.root / "kirimasim test"
        self.binary.write_text(TOOL, encoding="utf8")
        self.binary.chmod(0o700)
        self.files = ["日本語 $u; [0].sv", "--option.v"]
        for name in self.files:
            (self.root / name).write_text("module demo; endmodule\n")
        self.params = dict(kind="simulation", top="demo", sources=self.files)
        self.jobs = []

    def tearDown(self):
        for job in self.jobs:
            job.close()
        super().tearDown()

    def job(self):
        job = Execution(Root(str(self.root)), str(self.binary))
        self.jobs.append(job)
        return job

    def prepare(self, **changes):
        job = self.job()
        plan = job.preview(self.params | changes)
        return job, {"runId": plan["runId"]}, self.root / plan["output"]

    def done(self, job, ref):
        until(lambda: job.status(ref)["state"] in TERMINAL)
        return job.status(ref)

    def ready(self, folder):
        log = folder / "stdout.log"
        return until(lambda: log.read_text().strip() if log.exists() else None)

    def test_preview_never_executes_and_start_requires_exact_identity(self):
        job, ref, folder = self.prepare()
        self.assertFalse((self.root / "runs").exists())
        self.assertEqual(job.status(ref)["state"], "waiting")
        for forged in (ref | {"args": ["--bad"]}, ref | {"pid": 1}, {"runId": "other"}):
            with self.assertRaises(ReaderError):
                job.start(forged)
        self.assertFalse(folder.exists())
        (self.root / self.files[0]).write_text("modified")
        with self.assertRaises(ReaderError) as raised:
            job.start(ref)
        self.assertEqual(raised.exception.code, "STALE_REFERENCE")
        self.assertFalse(folder.exists())

    def test_refused_settings_and_executable_change(self):
        job = self.job()
        for delta in ({"kind": "shell"}, {"cmd": "echo demo"}, {"top": "-f"}, {"sources": []},
                      {"sources": ["../other.sv"]}, {"sources": self.files * 2},
                      {"sources": ["command:bad.sv"]}, {"output": "chosen"}, {"timeoutSeconds": True},
                      {"kind": "inspect", "instrument": True}, {"kind": "inspect", "waveFormat": "vcd"},
                      {"waveFormat": "fst"}, {"instrument": True, "waveFormat": "../other"},
                      {"instrument": True, "waveFormat": None}, {"extendedCoverage": True},
                      {"kind": "inspect", "extendedCoverage": True}, {"instrument": True, "extendedCoverage": "fsm"},
                      {"instrument": True, "extendedCoverage": True, "waveFormat": "fst"},
                      {"instrument": True, "toggleCoverage": True}, {"kind": "inspect", "toggleCoverage": True},
                      {"instrument": True, "extendedCoverage": True, "toggleCoverage": "toggle"},
                      {"waveDigest": True}, {"instrument": True, "waveDigest": "sha256"},
                      {"kind": "inspect", "waveDigest": True},
                      {"instrument": True, "extendedCoverage": True, "waveDigest": True}):
            with self.subTest(change=delta), self.assertRaises(ReaderError):
                job.preview(self.params | delta)
        ref = {"runId": job.preview(self.params)["runId"]}
        self.binary.write_text(TOOL + "\n")
        with self.assertRaises(ReaderError):
            job.start(ref)
        self.assertFalse((self.root / "runs").exists())

    def test_a_source_whose_path_kirimasim_takes_as_a_pattern_is_refused(self):
        names = ["a*.sv", "b?.sv", "p*/c.sv", ".../d.sv", "...e/f.sv", "..../g.sv", "sub/...h.sv"]
        plain = ["a...b.sv", "b.../c.sv", "$HOME.sv", "${X}.sv", "[ab].sv", "{a,b}.sv", "..x/y.sv"]
        for name in names + plain:
            (self.root / name).parent.mkdir(parents=True, exist_ok=True)
            (self.root / name).write_text("module demo; endmodule\n")
        for kind in ("simulation", "inspect"):
            for name in names:
                with self.subTest(kind=kind, name=name), self.assertRaises(ReaderError) as raised:
                    self.job().preview(self.params | {"kind": kind, "sources": [self.files[0], name]})
                error = raised.exception
                self.assertEqual((error.code, error.extra["pattern"], error.field), ("REFUSED", name, "sources[1]"))
            plan = self.job().preview(self.params | {"kind": kind, "sources": plain})
            self.assertEqual([arg for arg in plan["args"] if arg.startswith("./")], ["./" + name for name in plain])
        # Neither formal checker takes a pattern.
        plan = self.job().preview(dict(kind="formal", backend="native", depth=3, top="demo", sources=["a*.sv"]))
        self.assertIn("./a*.sv", plan["args"])

    def test_t09_a_run_that_an_older_version_started_with_a_pattern_has_no_verified_inputs(self):
        for name, expected in (("ab.sv", {"ab.sv"}), ("a?.sv", set())):
            (self.root / name).write_text("module demo; endmodule\n")
            with patch.object(execution, "refuse_pattern"):
                job, ref, _ = self.prepare(kind="inspect", sources=[name])
                job.start(ref)
                end = self.done(job, ref)
            saved = self.ok("results.open", path=end["result"])
            inputs, _ = records.verified_inputs(self.service.root, self.service.store.get(saved["runId"]).opened, "demo")
            self.assertEqual(set(inputs), expected)

    def test_fresh_directory_and_link_refusal(self):
        job, ref, folder = self.prepare()
        folder.mkdir(parents=True)
        (folder / "result.json").write_text("keep")
        with self.assertRaises(ReaderError):
            job.start(ref)
        self.assertEqual((folder / "result.json").read_text(), "keep")
        (self.root / "runs").rename(self.root / "other")
        (self.root / "runs").symlink_to(self.root / "other")
        other, identity, target = self.prepare()
        with self.assertRaises(ReaderError):
            other.start(identity)
        self.assertFalse(target.exists())

    def test_t12_t37_input_changed_during_reservation_never_launches(self):
        companion = self.binary.with_name("informal")
        companion.write_bytes(self.binary.read_bytes())
        companion.chmod(0o700)
        create = execution._new_file
        for kind, target in (("simulation", self.root / self.files[0]), ("inspect", self.binary),
                             ("native", self.root / self.files[1]), ("informal", companion)):
            with self.subTest(kind=kind):
                settings = {"kind": kind}
                if kind in ("native", "informal"):
                    settings = dict(kind="formal", backend=kind, depth=3, sources=self.files[1:])
                job, ref, folder = self.prepare(**settings)
                original = target.read_bytes()

                def change(fd, name):
                    if name == "request.json":
                        if kind == "simulation":
                            target.write_bytes(original + b" ")
                        elif kind == "native":
                            target.unlink()
                        else:
                            other = target.with_suffix(".new")
                            other.write_bytes(original)
                            other.chmod(0o700)
                            other.replace(target)
                    return create(fd, name)

                with patch.object(execution, "_new_file", side_effect=change), \
                        patch("subprocess.Popen", side_effect=OSError("unexpected launch")) as launch:
                    job.start(ref)
                    job.worker.join(5)
                target.write_bytes(original)
                launch.assert_not_called()
                end = job.status(ref)
                self.assertEqual(end["state"], "failedToStart")
                self.assertTrue(end["inputsChanged"])
                self.assertNotIn("outputConflict", end)
                self.assertIsNone(end.get("exitCode"))
                self.assertEqual({p.name for p in folder.iterdir()}, {"request.json", "completion.json"})
                saved = self.ok("results.open", path="runs/" + ref["runId"])
                self.assertTrue(saved["inputsChanged"])
                self.assertEqual(saved["streams"], [])
                self.assertNotIn("artifact", saved)

    def test_t37_stop_accepted_during_input_recheck_prevents_launch(self):
        job, ref, folder = self.prepare()
        check_version = job.root.check_version
        checking = threading.Event()
        release = threading.Event()

        def hold(real, before, *, field):
            if real.endswith(self.files[0]):
                checking.set()
                if not release.wait(5):
                    raise OSError("test did not release input check")
            check_version(real, before, field=field)

        with patch.object(job.root, "check_version", side_effect=hold), \
                patch("subprocess.Popen", side_effect=OSError("unexpected launch")) as launch:
            job.start(ref)
            try:
                self.assertTrue(checking.wait(5))
                (self.root / self.files[0]).unlink()
                self.assertEqual(job.cancel(ref)["state"], "stopping")
            finally:
                release.set()
            job.worker.join(5)
        launch.assert_not_called()
        end = job.status(ref)
        self.assertEqual(end["state"], "cancelled")
        self.assertTrue(end["cancelledBeforeLaunch"])
        self.assertNotIn("inputsChanged", end)
        self.assertEqual(json.loads((folder / "completion.json").read_bytes()), end)

    def test_t12_occupied_output_after_reservation_never_launches(self):
        create = execution._new_file
        for occupied in ("result.json", "coverage.json", "waves.vcd", "waves.fst", "stdout.log", "stderr.log",
                         "completion.json", "request.json", "design.json", "native", "informal"):
            with self.subTest(occupied=occupied):
                settings = {"instrument": True}
                if occupied == "waves.fst":
                    settings["waveFormat"] = "fst"
                elif occupied == "design.json":
                    settings = {"kind": "inspect"}
                elif occupied in ("native", "informal"):
                    settings = {"kind": "formal", "backend": occupied, "depth": 10, "sources": self.files[:1]}
                    companion = self.binary.with_name("informal")
                    companion.write_bytes(self.binary.read_bytes())
                    companion.chmod(0o700)
                job, ref, folder = self.prepare(**settings)
                target = folder / occupied

                def occupy(fd, name):
                    if name == "request.json":
                        if occupied in ("native", "informal"):
                            target.mkdir()
                        elif occupied == "waves.vcd":
                            target.symlink_to(self.root / "missing")
                        else:
                            target.write_bytes(b"keep")
                    return create(fd, name)

                with patch.object(execution, "_new_file", side_effect=occupy), \
                        patch("subprocess.Popen", side_effect=OSError("unexpected launch")) as launch:
                    job.start(ref)
                    end = self.done(job, ref)
                launch.assert_not_called()
                self.assertEqual(end["state"], "failedToStart")
                self.assertTrue(end["outputConflict"])
                self.assertIsNone(end.get("exitCode"))
                self.assertNotIn("result", end)
                if occupied in ("native", "informal"):
                    self.assertEqual(list(target.iterdir()), [])
                elif occupied == "waves.vcd":
                    self.assertTrue(target.is_symlink())
                    self.assertFalse((self.root / "missing").exists())
                else:
                    self.assertEqual(target.read_bytes(), b"keep")
                if occupied in ("request.json", "completion.json"):
                    self.assertTrue(end["recordError"])
                    if occupied == "request.json":
                        self.assertFalse((folder / "completion.json").exists())
                else:
                    saved = self.ok("results.open", path=folder.relative_to(self.root).as_posix())
                    self.assertTrue(saved["outputConflict"])
                    self.assertEqual(saved["streams"], [])
                    self.assertNotIn("artifact", saved)

    def test_t12_replaced_run_or_parent_does_not_receive_a_result_or_completion(self):
        create = execution._new_file
        for changed in ("run", "parent", "link", "request"):
            with self.subTest(changed=changed):
                job, ref, folder = self.prepare()
                moved = self.root / ("moved-" + changed)

                def replace(fd, name):
                    record = create(fd, name)
                    if name == "request.json":
                        if changed == "request":
                            (folder / name).rename(moved)
                            (folder / name).write_bytes(b"keep")
                        else:
                            (folder.parent if changed == "parent" else folder).rename(moved)
                            if changed == "link":
                                folder.symlink_to(moved, target_is_directory=True)
                            else:
                                folder.mkdir(parents=True)
                        (folder / "marker").write_bytes(b"keep")
                    return record

                with patch.object(execution, "_new_file", side_effect=replace), \
                        patch("subprocess.Popen", side_effect=OSError("unexpected launch")) as launch:
                    job.start(ref)
                    end = self.done(job, ref)
                launch.assert_not_called()
                self.assertEqual(end["state"], "failedToStart")
                self.assertTrue(end["outputConflict"])
                self.assertTrue(end["recordError"])
                self.assertFalse((folder / "completion.json").exists())
                self.assertEqual((folder / "marker").read_bytes(), b"keep")
                self.assertEqual(list(moved.rglob("completion.json")), [])

    def test_t12_foreign_files_cannot_become_logs_before_capture_begins(self):
        create = execution._new_file
        for name in ("stdout.log", "stderr.log", "design.json"):
            with self.subTest(occupied=name):
                kind = "inspect" if name == "design.json" else "simulation"
                job, ref, folder = self.prepare(kind=kind)
                occupied = folder / name

                def conflict(fd, file):
                    if file == name:
                        occupied.write_bytes(b"other output")
                    return create(fd, file)

                with patch.object(execution, "_new_file", side_effect=conflict):
                    job.start(ref)
                    end = self.done(job, ref)
                self.assertEqual(end["state"], "endUnconfirmed")
                self.assertEqual(occupied.read_bytes(), b"other output")
                self.assertEqual(end["logSha256"], {})
                if not (folder / "stderr.log").exists():
                    (folder / "stderr.log").write_bytes(b"later log")
                saved = self.ok("results.open", path=folder.relative_to(self.root).as_posix())
                self.assertNotIn("artifact", saved)
                self.assertEqual(saved["streams"], [])
                self.assertEqual(saved["warnings"][0]["code"], "LOG_CAPTURE_FAILED")
                self.assertFalse(any(path.endswith(".log") for path in saved["watchedPaths"]))

    def test_t37_capture_error_preserves_hashes_of_bytes_already_written(self):
        job, ref, folder = self.prepare(top="large")
        create = execution._new_file

        def short_write(fd, name):
            target = create(fd, name)
            if name == "stdout.log":
                write = target.write
                target.write = lambda data: write(data[:7])
            return target

        with patch.object(execution, "_new_file", side_effect=short_write):
            job.start(ref)
            end = self.done(job, ref)
        self.assertEqual(end["state"], "endUnconfirmed")
        self.assertEqual((folder / "stdout.log").read_bytes(), b"x" * 7)
        self.assertEqual(end["logSha256"], {name: sha(folder / name) for name in ("stdout.log", "stderr.log")})
        saved = self.ok("results.open", path=folder.relative_to(self.root).as_posix())
        self.assertEqual([s["verified"] for s in saved["streams"]], [True, True])

    def test_t12_moved_output_after_launch_keeps_the_exit_but_not_a_replacement_result(self):
        job, ref, folder = self.prepare()
        moved = self.root / "moved"
        monitor = execution._monitor

        def replace(*args):
            result = monitor(*args)
            folder.rename(moved)
            folder.mkdir()
            for name in ("request.json", "result.json"):
                (folder / name).write_bytes((moved / name).read_bytes())
            return result

        with patch.object(execution, "_monitor", side_effect=replace), patch.object(job, "_artifact") as artifact:
            job.start(ref)
            end = self.done(job, ref)
        artifact.assert_not_called()
        self.assertEqual((end["state"], end["exitCode"]), ("finished", 7))
        self.assertTrue(end["recordError"])
        self.assertNotIn("outputConflict", end)
        self.assertNotIn("result", end)
        self.assertFalse((folder / "completion.json").exists())
        self.assertFalse((moved / "completion.json").exists())

    def test_t12_changed_request_during_collection_discards_all_result_metadata(self):
        job, ref, folder = self.prepare(top="wrong_exit")
        collect = job._artifact

        def replace(plan, result, design_sha256):
            request = folder / "request.json"
            request.rename(folder / "original")
            request.write_bytes((folder / "original").read_bytes())
            collect(plan, result, design_sha256)

        with patch.object(job, "_artifact", replace):
            job.start(ref)
            end = self.done(job, ref)
        self.assertEqual((end["state"], end["exitCode"]), ("finished", 7))
        self.assertTrue(end["recordError"])
        self.assertFalse({"version", "result", "resultSha256", "exitMismatch"}.intersection(end))
        self.assertFalse((folder / "completion.json").exists())

    def test_simulation_arguments_nonzero_result_and_late_cancel(self):
        job, ref, folder = self.prepare(instrument=True)
        job.start(ref)
        result = self.done(job, ref)
        self.assertEqual((result["state"], result["exitCode"]), ("finished", 7))
        self.assertEqual(job.cancel(ref), result)
        with self.assertRaises(ReaderError):
            job.start(ref)
        request = json.loads((folder / "request.json").read_bytes())
        self.assertEqual(json.loads((folder / "completion.json").read_bytes()), result)
        self.assertEqual(result["requestSha256"], sha(folder / "request.json"))
        self.assertEqual(result["logSha256"], {name: sha(folder / name) for name in ("stdout.log", "stderr.log")})
        args = json.loads((folder / "result.json").read_bytes())["args"]
        self.assertEqual(args, request["args"])
        self.assertEqual(args[-2:], ["./" + name for name in self.files])
        self.assertIn("--code-coverage=line,branch", args)
        self.assertEqual(result["version"], "0.6.2")
        self.assertNotIn("sourcesVerified", result)
        self.assertNotIn("pid", result)

    def test_t12_simulation_with_reordered_sources_is_not_linked_to_the_run(self):
        job, ref, folder = self.prepare(top="wrong_order")
        job.start(ref)
        result = self.done(job, ref)
        self.assertTrue(result["inputMismatch"])
        self.assertNotIn("result", result)
        self.assertTrue((folder / "result.json").is_file())
        record = self.ok("results.open", path=folder.relative_to(self.root).as_posix())
        self.assertNotIn("artifact", record)
        self.assertTrue(record["inputMismatch"])
        self.assertEqual(len(record["streams"]), 2)

    def test_io01_simulation_exit_disagreement_keeps_the_result(self):
        job, ref, folder = self.prepare(top="wrong_exit")
        job.start(ref)
        result = self.done(job, ref)
        self.assertTrue(result["exitMismatch"])
        self.assertEqual(result["exitCode"], 7)
        record = self.ok("results.open", path=folder.relative_to(self.root).as_posix())
        self.assertTrue(record["exitMismatch"])
        self.assertEqual(record["artifact"]["path"], result["result"])

    def test_t18_nonzero_simulation_with_a_position_rechecks_all_selected_sources(self):
        for top, expected in (("error", True), ("rewrite", False)):
            job, ref, folder = self.prepare(top=top)
            job.start(ref)
            result = self.done(job, ref)
            self.assertEqual(result["exitCode"], 7)
            self.assertIs(result["sourcesVerified"], expected)
            self.assertIs(json.loads((folder / "completion.json").read_bytes())["sourcesVerified"], expected)

    def test_t13_t18_source_replaced_while_checking_another_at_completion(self):
        first, second = (self.root / name for name in self.files)
        for kind, code in (("inspect", 0), ("simulation", 7)):
            with self.subTest(kind=kind):
                job, ref, folder = self.prepare(kind=kind, top="error")
                collect = job._artifact
                original = first.read_bytes()

                def replace(plan, result, design_sha256):
                    data = original if kind == "inspect" else original + b" "
                    with self.replace_during_read(second, first, data):
                        collect(plan, result, design_sha256)

                with patch.object(job, "_artifact", side_effect=replace):
                    job.start(ref)
                    job.worker.join(5)
                end = job.status(ref)
                self.assertEqual((end["state"], end["exitCode"]), ("finished", code))
                self.assertFalse(end["sourcesVerified"])
                self.assertTrue((self.root / end["result"]).is_file())
                saved = self.ok("results.open", path=folder.relative_to(self.root).as_posix())
                self.assertFalse(saved["sourcesVerified"])
                self.assertEqual(saved["recordedExitCode"], code)
                self.assertEqual(saved["artifact"]["path"], end["result"])

    def test_uncertain_group_end_never_signals_a_reused_pid(self):
        with patch("kirimasim_reader.execution.END_WAIT", 0.10), \
                patch("kirimasim_reader.execution._group_gone", return_value=False), \
                patch("kirimasim_reader.execution.os.killpg") as signal_group:
            job, ref, _ = self.prepare()
            job.start(ref)
            state = self.done(job, ref)
            self.assertEqual(state["state"], "endUnconfirmed")
            self.assertEqual(job.cancel(ref), state)
            signal_group.assert_not_called()

    def test_t37_unconfirmed_end_keeps_only_the_captured_log_bytes(self):
        for kind, top in (("simulation", "large"), ("inspect", "demo")):
            with self.subTest(kind=kind), patch.object(execution, "LOG_LIMIT", 8192), \
                    patch.object(execution, "END_WAIT", 0.10), patch.object(execution, "_group_gone", return_value=False):
                job, ref, folder = self.prepare(kind=kind, top=top)
                job.start(ref)
                end = self.done(job, ref)
                self.assertEqual((end["state"], end["exitCode"]), ("endUnconfirmed", 0))
                self.assertNotIn("result", end)
                names = ["stdout.log", "stderr.log"] if kind == "simulation" else ["stderr.log"]
                self.assertEqual(end["logSha256"], {name: sha(folder / name) for name in names})
                self.assertEqual(end["truncated"], ["stdout.log"] if kind == "simulation" else [])
                path = folder.relative_to(self.root).as_posix()
                record = self.ok("results.open", path=path)
                self.assertNotIn("artifact", record)
                self.assertEqual([s["name"] for s in record["streams"] if s["verified"]], names)
                log = folder / "stderr.log"
                log.write_bytes(b"x" * log.stat().st_size)
                changed = self.ok("results.open", path=path)
                self.assertEqual(changed["state"], "endUnconfirmed")
                self.assertEqual(changed["warnings"], [{"code": "LOG_CHANGED", "message": "stderr.log"}])
                self.assertEqual([s["name"] for s in changed["streams"]], names[:-1])

    def test_inspect_output_opens_as_a_design(self):
        job, ref, folder = self.prepare(kind="inspect")
        job.start(ref)
        result = self.done(job, ref)
        self.assertEqual(result["exitCode"], 0)
        self.assertTrue(result["sourcesVerified"])
        self.assertEqual(result["resultSha256"], sha(folder / "design.json"))
        self.assertEqual(set(result["logSha256"]), {"stderr.log"})
        self.assertEqual(self.ok("results.open", path=result["result"])["kind"], "design")
        self.assertIn("stderr is separate", (folder / "stderr.log").read_text())

    def test_t13_check_inspect_stdout_before_associating_a_saved_design(self):
        monitor = execution._monitor
        for change in ("same top", "newline", "deleted", "link"):
            with self.subTest(change=change):
                job, ref, folder = self.prepare(kind="inspect")
                design = folder / "design.json"

                def alter(*args):
                    result = monitor(*args)
                    data = design.read_bytes()
                    if change == "same top":
                        design.write_bytes(data.replace(b'"0.6.2"', b'"0.6.3"'))
                    elif change == "newline":
                        design.write_bytes(data.rstrip(b"\n"))
                    else:
                        design.rename(folder / "original")
                        if change == "link":
                            design.symlink_to("original")
                    return result

                with patch.object(execution, "_monitor", side_effect=alter):
                    job.start(ref)
                    end = self.done(job, ref)
                self.assertEqual((end["state"], end["exitCode"]), ("finished", 0))
                self.assertTrue(end.get("designChanged"))
                self.assertFalse({"version", "result", "resultSha256", "sourcesVerified", "inputMismatch"}.intersection(end))
                self.assertEqual(json.loads((folder / "completion.json").read_bytes()), end)
                record = self.ok("results.open", path=folder.relative_to(self.root).as_posix())
                self.assertTrue(record["designChanged"])
                self.assertEqual(record["recordedExitCode"], 0)
                self.assertNotIn("artifact", record)
                self.assertTrue(record["streams"][0]["verified"])
                if change == "same top":
                    standalone = self.ok("results.open", path=design.relative_to(self.root).as_posix())
                    self.assertEqual(standalone["tool"]["version"], "0.6.3")
                    self.assertNotIn(self.files[0], standalone.get("watchedPaths", []))

    def test_t13_even_a_missing_final_newline_is_a_truncated_design(self):
        for cut in (False, True):
            with self.subTest(cut=cut):
                job, ref, folder = self.prepare(kind="inspect", top="padded")
                job.root.max_file_bytes = 1024 * 1024 if cut else 1024 * 1024 + 1
                job.start(ref)
                end = self.done(job, ref)
                design = folder / "design.json"
                self.assertEqual(design.stat().st_size, job.root.max_file_bytes)
                self.assertEqual(json.loads(design.read_bytes())["instances"][0]["path"], "padded")
                self.assertEqual(end["truncated"], ["design.json"] if cut else [])
                self.assertNotIn("designChanged", end)
                record = self.ok("results.open", path=folder.relative_to(self.root).as_posix())
                self.assertEqual(record["truncated"], end["truncated"])
                self.assertTrue(record["streams"][0]["verified"])
                if cut:
                    self.assertNotIn("artifact", record)
                    self.assertNotIn("sourcesVerified", end)
                else:
                    self.assertEqual(record["artifact"]["sha256"], sha(design))
                    self.assertTrue(end["sourcesVerified"])

    def test_source_change_during_inspection_leaves_a_readable_design_without_navigation(self):
        job, ref, folder = self.prepare(kind="inspect", top="rewrite")
        job.start(ref)
        result = self.done(job, ref)
        self.assertFalse(result["sourcesVerified"])
        self.assertFalse(json.loads((folder / "completion.json").read_bytes())["sourcesVerified"])
        self.assertEqual(self.ok("results.open", path=result["result"])["kind"], "design")

    def test_t13_inspect_all_cannot_claim_a_filtered_subtree(self):
        job, ref, folder = self.prepare(kind="inspect", top="partial")
        job.start(ref)
        result = self.done(job, ref)
        self.assertTrue(result["inputMismatch"])
        self.assertNotIn("result", result)
        design = self.ok("results.open", path=str(folder.relative_to(self.root) / "design.json"))
        item = self.ok("results.detail", runId=design["runId"], itemId="p2")
        self.assertFalse(item["parentExported"])
        self.assertNotIn("recordedSource", item)

    def test_t13_wrong_top_never_becomes_the_inspection_result(self):
        job, ref, folder = self.prepare(kind="inspect", top="wrong_top")
        job.start(ref)
        result = self.done(job, ref)
        self.assertEqual((result["state"], result["exitCode"]), ("finished", 0))
        for status in (result, json.loads((folder / "completion.json").read_bytes())):
            self.assertTrue(status.get("inputMismatch"))
            self.assertNotIn("result", status)
            self.assertNotIn("resultSha256", status)
            self.assertNotIn("sourcesVerified", status)
        path = folder.relative_to(self.root).as_posix()
        record = self.ok("results.open", path=path)
        self.assertTrue(record["inputMismatch"])
        self.assertNotIn("artifact", record)
        self.assertTrue(record["streams"][0]["verified"])
        design = self.ok("results.open", path=path + "/design.json")
        self.assertEqual(self.all_items(design["runId"], "design")[0]["name"], "another")

    def test_cancel_unused_preview_prevents_start_but_allows_fresh_confirmation(self):
        job, ref, folder = self.prepare()
        cancelled = job.cancel(ref)
        self.assertEqual(cancelled["state"], "cancelled")
        self.assertTrue(cancelled["cancelledBeforeLaunch"])
        self.assertEqual(job.cancel(ref), cancelled)
        with self.assertRaises(ReaderError):
            job.start(ref)
        self.assertFalse(folder.parent.exists())
        fresh = {"runId": job.preview(self.params)["runId"]}
        self.assertNotEqual(ref, fresh)
        with self.assertRaises(ReaderError):
            job.cancel(ref)
        job.start(fresh)
        self.assertEqual(self.done(job, fresh)["state"], "finished")

    def test_cancel_or_disconnect_during_request_write_never_launches_the_tool(self):
        create = execution._new_file
        for disconnect in (False, True):
            with self.subTest(disconnect=disconnect):
                writing = threading.Event()
                release = threading.Event()

                def hold_request(folder, name):
                    if name == "request.json":
                        writing.set()
                        if not release.wait(5):
                            raise OSError("test did not release request")
                    return create(folder, name)

                job, ref, folder = self.prepare()
                with patch.object(execution, "_new_file", hold_request), \
                        patch("subprocess.Popen", side_effect=OSError("unexpected launch")) as launch:
                    job.start(ref)
                    try:
                        self.assertTrue(writing.wait(5))
                        if disconnect:
                            closer = threading.Thread(target=job.close)
                            closer.start()
                            self.assertTrue(job.stop.wait(5))
                        else:
                            pending = job.cancel(ref)
                            self.assertEqual(pending["state"], "stopping")
                            self.assertEqual(job.cancel(ref), pending)
                    finally:
                        release.set()
                    if disconnect:
                        closer.join(5)
                        self.assertFalse(closer.is_alive())
                    end = self.done(job, ref)
                    launch.assert_not_called()
                self.assertEqual(job.cancel(ref), end)
                self.assertEqual((end["state"], end["stopReason"], end["exitCode"]), ("cancelled", "requested", None))
                self.assertTrue(end["cancelledBeforeLaunch"])
                self.assertEqual({p.name for p in folder.iterdir()}, {"request.json", "completion.json"})
                self.assertEqual(end, json.loads((folder / "completion.json").read_bytes()))
                saved = self.ok("results.open", path=folder.relative_to(self.root).as_posix())
                self.assertTrue(saved["cancelledBeforeLaunch"])
                self.assertIsNone(saved["recordedExitCode"])
                self.assertEqual(saved["streams"], [])
                self.assertNotIn("artifact", saved)

    def test_stop_during_result_collection_keeps_the_natural_exit(self):
        job, ref, folder = self.prepare()
        collect = job._artifact
        pending = threading.Event()
        release = threading.Event()

        def hold_result(plan, result, design_sha256):
            pending.set()
            if not release.wait(5):
                raise OSError("test did not release result")
            collect(plan, result, design_sha256)

        with patch.object(job, "_artifact", hold_result):
            job.start(ref)
            try:
                self.assertTrue(pending.wait(5))
                self.assertEqual(job.cancel(ref)["state"], "stopping")
            finally:
                release.set()
            end = self.done(job, ref)
        self.assertEqual((end["state"], end["exitCode"], end["stopReason"]), ("finished", 7, None))
        self.assertEqual(end["resultSha256"], sha(folder / "result.json"))
        self.assertEqual(job.cancel(ref), end)

    def test_cancel_twice_waits_for_children_and_leaves_other_group_running(self):
        first, ref, folder = self.prepare(top="hold")
        second, other, target = self.prepare(top="hold")
        first.start(ref)
        second.start(other)
        pid = int(self.ready(folder))
        other_pid = int(self.ready(target))
        with self.assertRaises(ReaderError):
            second.cancel(ref)
        initial = first.cancel(ref)
        self.assertEqual((initial["state"], initial["stopReason"]), ("stopping", "requested"))
        self.assertEqual(first.cancel(ref), initial)
        end = self.done(first, ref)
        self.assertEqual((end["state"], end["stopReason"]), ("cancelled", "requested"))
        self.assertGreater(end["seq"], initial["seq"])
        self.assertEqual(first.cancel(ref), end)
        with self.assertRaises(ProcessLookupError):
            os.kill(pid, 0)
        os.kill(other_pid, 0)
        self.assertEqual(second.status(other)["state"], "running")
        second.cancel(other)
        self.assertEqual(self.done(second, other)["state"], "cancelled")

    def test_timeout_escalates_and_retains_partial_logs(self):
        job, ref, folder = self.prepare(top="ignore", timeoutSeconds=1)
        job.start(ref)
        self.assertEqual(self.ready(folder), "ready")
        end = self.done(job, ref)
        self.assertEqual((end["state"], end["stopReason"]), ("cancelled", "timeout"))
        self.assertEqual(end["exitCode"], -signal.SIGKILL)
        self.assertEqual((folder / "stdout.log").read_text().strip(), "ready")

    def test_late_cancel_cannot_change_the_timeout_while_sending_term(self):
        job, ref, folder = self.prepare(top="ignore", timeoutSeconds=1)
        sent = threading.Event()
        release = threading.Event()
        killpg = os.killpg
        signals = []

        def hold_term(pid, sig):
            if sig:
                signals.append(sig)
            killpg(pid, sig)
            if sig == signal.SIGTERM:
                sent.set()
                if not release.wait(5):
                    raise OSError("test did not release SIGTERM")

        with patch.object(os, "killpg", hold_term):
            job.start(ref)
            try:
                self.assertTrue(sent.wait(5))
                pending = job.status(ref)
                repeated = job.cancel(ref)
            finally:
                release.set()
            end = self.done(job, ref)
        self.assertEqual((pending["state"], pending.get("stopReason")), ("stopping", "timeout"))
        self.assertEqual(repeated, pending)
        self.assertEqual(signals, [signal.SIGTERM, signal.SIGKILL])
        self.assertEqual(end["seq"], pending["seq"] + 1)
        self.assertEqual((end["state"], end["stopReason"], end["exitCode"]), ("cancelled", "timeout", -signal.SIGKILL))
        saved = self.ok("results.open", path=folder.relative_to(self.root).as_posix())
        self.assertEqual(saved["stopReason"], "timeout")
        self.assertEqual([stream["verified"] for stream in saved["streams"]], [True, True])
        self.assertNotIn("artifact", saved)

    def test_limit_does_not_block_writer_and_bad_binary_fails_to_start(self):
        with patch("kirimasim_reader.execution.LOG_LIMIT", 8192):
            job, ref, folder = self.prepare(top="large")
            job.start(ref)
            end = self.done(job, ref)
            self.assertEqual(end["truncated"], ["stdout.log"])
            self.assertEqual((folder / "stdout.log").stat().st_size, 8192)
        self.binary.write_text("#!/nonexistent/kirimasim-test\n")
        job, ref, folder = self.prepare()
        job.start(ref)
        self.assertEqual(self.done(job, ref)["state"], "failedToStart")
        (folder / "stderr.log").write_bytes(b"other output")
        saved = self.ok("results.open", path=folder.relative_to(self.root).as_posix())
        self.assertEqual(saved["streams"], [])
        self.assertFalse(any(path.endswith(".log") for path in saved["watchedPaths"]))

    def test_disconnect_stops_only_owned_group_and_a_new_connection_knows_no_pid(self):
        with subprocess.Popen([sys.executable, "-I", "-B", str(SERVICE / "main.py"), "--runner", str(self.binary),
                               "--root", str(self.root)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              stderr=subprocess.PIPE, text=True) as proc:
            def request(method, params):
                proc.stdin.write(json.dumps(dict(v=1, id=method, method=method, params=params)) + "\n")
                proc.stdin.flush()
                return json.loads(proc.stdout.readline())["result"]

            try:
                hello = request("hello", {})
                self.assertNotIn("results.open", hello["capabilities"])
                plan = request("runs.preview", self.params | {"top": "hold"})
                ref = {"runId": plan["runId"]}
                request("runs.start", ref)
                folder = self.root / plan["output"]
                self.ready(folder)
                self.assertEqual(request("runs.cancel", ref)["state"], "stopping")
                proc.stdin.close()
                self.assertEqual(proc.wait(timeout=10), 0)
                self.assertEqual(json.loads((folder / "completion.json").read_bytes())["state"], "cancelled")
                with patch("kirimasim_reader.execution.os.killpg") as signal_group:
                    saved = self.ok("results.open", path=plan["output"])
                    self.assertEqual((saved["state"], saved["stopReason"]), ("cancelled", "requested"))
                    self.assertTrue(all(s["verified"] for s in saved["streams"]))
                    self.assertNotIn("artifact", saved)
                    signal_group.assert_not_called()
                with self.assertRaises(ReaderError):
                    self.job().cancel(ref)
            finally:
                proc.stdin.close()
