"""V2 file opening without a Surfer installation. Tests use a disposable stand-in."""

import json
import os
import shutil
import stat
import subprocess
import sys
import time
from contextlib import ExitStack
from pathlib import Path

from support import ROOT, ReaderCase, run_service, sha, write_json
from kirimasim_reader.errors import ReaderError
from kirimasim_reader.execution import Execution
from kirimasim_reader.viewer import Viewer


class WaveformTests(ReaderCase):
    def setUp(self):
        super().setUp()
        self.file = self.root / "test $(false).vcd"
        self.file.write_bytes(b"$enddefinitions $end\n")
        self.binary = self.root.parent / "fake surfer"
        self.binary.write_text('#!/bin/sh\nprintf "%s" "$1" > "$0.log"\n')
        self.binary.chmod(0o700)
        self.log = self.root.parent / "fake surfer.log"
        self.viewer = Viewer(self.service.root, str(self.binary))
        self.addCleanup(self.viewer.close)

    def simulation(self, waves, *, result="out/sim.json", args=None):
        doc = json.loads((self.root / "docs/example/runs/example/idle-result.json").read_text())
        doc.update(args=args if args is not None else ["--result=" + result], files={"waveforms": waves, "coverage": []})
        return self.ok("results.open", path=self.put(result, doc))["runId"]

    def test_selection_and_working_directory(self):
        run = self.simulation(["one.fst", "./two.ghw"], result="a/out/sim.json", args=["--result=out/sim.json"])
        self.assertEqual(self.ok("results.waveform", runId=run, index=1), {"path": "a/two.ghw", "sha256": None})
        self.fails("REFUSED", "results.waveform", runId=run, index=0, cwd=".")
        for index in [-1, 2, True]:
            self.fails("INVALID_INPUT", "results.waveform", runId=run, index=index)
        (self.root / "a/out/sim.json").write_text("changed")
        self.fails("STALE_REFERENCE", "results.waveform", runId=run, index=1)
        run = self.simulation(["one.vcd"], args=[])
        self.fails("INVALID_INPUT", "results.waveform", runId=run, index=0)
        self.assertEqual(self.ok("results.waveform", runId=run, index=0, cwd="a")["path"], "a/one.vcd")
        self.fails("REFUSED", "results.waveform", runId=run, index=0, cwd="..")

    def test_the_digest_of_the_simulator_identifies_a_standalone_waveform(self):
        one, two = "1" * 64, "2" * 64
        doc = json.loads((self.root / "docs/example/runs/example/idle-result.json").read_text())
        coverage = {k: doc["files"][k] for k in doc["files"] if k.startswith("coverage")}

        def opened(waves, *digests):
            files = {"waveforms": waves, **coverage, **({"waveforms_sha256": digests[0]} if digests else {})}
            return self.ok("results.open", path=self.put("docs/example/runs/example/wave.json", doc | {"files": files}))

        def waveform(run, index=0):
            base = {} if run["base"] else {"cwd": "."}
            return self.ok("results.waveform", runId=run["runId"], index=index, **base)

        plain = opened(["a.vcd"])
        self.assertNotIn("waveformDigests", plain)
        self.assertIsNone(waveform(plain)["sha256"])
        run = opened(["a.vcd", "b.fst", "c.vcd"], [one, two, None])
        self.assertEqual(run["waveformDigests"], [one, two, None])
        for index, digest in enumerate((one, two)):
            self.assertEqual({k: v for k, v in waveform(run, index).items() if k != "path"},
                             {"sha256": digest, "recordedBy": "simulator"})
        limited = waveform(run, 2)
        self.assertEqual((limited["sha256"], "recordedBy" in limited), (None, False), "null means unidentified")
        self.assertEqual(opened([], [])["waveformDigests"], [])
        for bad in (None, one, {}, [], [one, two], [True], [""], ["A" * 64], [one[:-1]], [one + "\n"], [0]):
            with self.subTest(digests=bad):
                run = opened(["a.vcd"], bad)
                self.assertIsNone(run["waveformDigests"])
                warning, = [w for w in run["warnings"] if w["code"] == "WAVEFORM_HASH_INVALID"]
                self.assertTrue(warning["field"].startswith("files.waveforms_sha256"))
                error = self.fails("REFUSED", "results.waveform", runId=run["runId"], index=0,
                                   **({} if run["base"] else {"cwd": "."}))
                self.assertEqual(error["field"], "files.waveforms_sha256")
                self.assertEqual((run["total"], run["exitCode"]), (plain["total"], 0), "the counts stay readable")

    def test_the_digest_of_the_simulator_takes_precedence_over_the_completion_record(self):
        plan, end = self.recorded()
        path, completion = self.root / plan["result"], self.root / plan["output"] / "completion.json"
        doc = json.loads(path.read_text())
        wave = plan["output"] + "/waves.vcd"
        written = "3" * 64

        def opened(digests, observed):
            write_json(path, doc | {"files": doc["files"] | {"waveforms_sha256": digests}})
            write_json(completion, end | {"resultSha256": sha(path), "waveformSha256": observed})
            run = self.ok("results.open", path=plan["result"])
            return run, [w["code"] for w in run["warnings"]]

        simulator = {"path": wave, "sha256": written, "recordedBy": "simulator"}
        for observed, codes in ((written, []), (None, []), (end["waveformSha256"], ["WAVEFORM_REPLACED"])):
            with self.subTest(observed=observed):
                run, warnings = opened([written], observed)
                self.assertEqual(warnings, codes)
                self.assertEqual(self.ok("results.waveform", runId=run["runId"], index=0), simulator)
        run, warnings = opened([None], end["waveformSha256"])
        self.assertEqual((warnings, self.ok("results.waveform", runId=run["runId"], index=0)),
                         ([], {"path": wave, "sha256": end["waveformSha256"]}), "null keeps the reading at completion")
        run, _ = opened([None], None)
        self.assertEqual(self.fails("REFUSED", "results.waveform", runId=run["runId"], index=0)["field"], "waveformSha256")
        run, _ = opened([written], "bad")
        self.assertEqual(self.fails("REFUSED", "results.waveform", runId=run["runId"], index=0)["field"], "waveformSha256")
        # The result is bound to its record. A digest in an edited result proves nothing.
        opened([written], written)
        write_json(path, doc | {"files": doc["files"] | {"waveforms_sha256": ["4" * 64]}})
        run = self.ok("results.open", path=plan["result"])
        self.assertEqual(self.fails("REFUSED", "results.waveform", runId=run["runId"], index=0)["field"], "waveformSha256")

    def test_v1_run_cannot_redirect_its_waveform(self):
        output = "runs/" + "a" * 32
        result = output + "/result.json"
        wave = output + "/waves.vcd"
        args = ["--state=4", "--top=top", "--result=" + result, "--coverage=" + output + "/coverage.json",
                "--code-coverage=line,branch", "--wave=" + wave, "./top.sv"]
        run = self.simulation([wave, "elsewhere.vcd"], result=result, args=args)
        self.assertEqual(self.ok("results.waveform", runId=run, index=0)["path"], wave)
        self.fails("REFUSED", "results.waveform", runId=run, index=1)
        run = self.simulation([wave], result=result, args=args[:4] + ["./top.sv"])
        self.fails("REFUSED", "results.waveform", runId=run, index=0)

    def recorded(self, fmt="vcd", top="top", **settings):
        simulator = self.root / "test simulator"
        shutil.copyfile(ROOT / "test/fixtures/fake_kirimasim.py", simulator)
        simulator.chmod(0o700)
        (self.root / "test.sv").write_text("module top; endmodule\n")
        job = Execution(self.service.root, str(simulator))
        self.addCleanup(job.close)
        plan = job.preview({"kind": "simulation", "top": top, "sources": ["test.sv"],
                            "instrument": True, "waveFormat": fmt, **settings})
        ref = {"runId": plan["runId"]}
        job.start(ref)
        job.worker.join(timeout=10)
        end = job.status(ref)
        self.assertEqual(end["state"], "finished")
        return plan, end

    def test_completion_hash_is_bound_on_live_direct_and_linked_reopen(self):
        for fmt in ("vcd", "fst"):
            plan, end = self.recorded(fmt)
            wave = plan["output"] + "/waves." + fmt
            digest = sha(self.root / wave)
            self.assertIn("--wave=" + wave, plan["args"])
            self.assertEqual(end["waveformSha256"], digest)
            record = self.ok("results.open", path=plan["output"])
            (self.root / wave).write_bytes(b"other run")
            for ref in ({}, {"expectedSha256": end["resultSha256"]}, {"fromExecution": record["runId"]}):
                result = self.ok("results.open", path=plan["result"], **ref)
                self.assertIn(plan["output"] + "/completion.json", result["watchedPaths"])
                expected = self.ok("results.waveform", runId=result["runId"], index=0)
                self.assertEqual(expected, {"path": wave, "sha256": digest})
                self.assertNotEqual(self.viewer.preview({"path": wave})["sha256"], digest)
            (self.root / plan["output"] / "completion.json").unlink()
            self.fails("STALE_REFERENCE", "results.waveform", runId=result["runId"], index=0)
            direct = self.ok("results.open", path=plan["result"])
            self.fails("REFUSED", "results.waveform", runId=direct["runId"], index=0)

    def test_a_run_asks_the_simulator_for_the_digest_and_earlier_records_still_open(self):
        for fmt in ("vcd", "fst"):
            for asked in (True, False):
                with self.subTest(fmt=fmt, asked=asked):
                    plan, end = self.recorded(fmt, waveDigest=asked)
                    wave = plan["output"] + "/waves." + fmt
                    options = ["--wave=" + wave] + ["--wave-digest=sha256"] * asked
                    self.assertEqual(plan["args"][-1 - len(options):], [*options, "./test.sv"])
                    record = self.ok("results.open", path=plan["output"])
                    self.assertNotIn("inputMismatch", record)
                    self.assertEqual(record.get("waveDigest"), asked or None)
                    run = self.ok("results.open", path=plan["result"], fromExecution=record["runId"])
                    self.assertEqual(run["warnings"], [])
                    self.assertEqual(self.ok("results.waveform", runId=run["runId"], index=0),
                                     {"path": wave, "sha256": sha(self.root / wave),
                                      **({"recordedBy": "simulator"} if asked else {})})
        # Only the fixed place of the option belongs to a run of the extension.
        request = self.root / plan["output"] / "request.json"
        saved = json.loads(request.read_text())
        for args in (plan["args"] + ["--wave-digest=sha256"], ["--wave-digest=sha256"] + plan["args"]):
            write_json(request, saved | {"args": args})
            write_json(self.root / plan["output"] / "completion.json", end | {"requestSha256": sha(request)})
            self.assertTrue(self.ok("results.open", path=plan["output"])["inputMismatch"])

    def test_a_kirimasim_without_the_digest_is_told_from_a_failed_run(self):
        plan, end = self.recorded(top="old", waveDigest=True)
        self.assertEqual((end["exitCode"], end["waveDigestRefused"]), (2, True))
        run = self.ok("results.open", path=plan["result"])
        self.assertEqual((run["stage"], run["files"]["waveforms"]), ("command_line", []))
        for top, settings in (("old", {}), ("wrong_exit", {"waveDigest": True})):
            self.assertNotIn("waveDigestRefused", self.recorded(top=top, **settings)[1])

    def test_failed_or_malformed_wave_check_leaves_results_readable_and_legacy_is_unverified(self):
        plan, end = self.recorded(top="missing_wave")
        self.assertIsNone(end["waveformSha256"])
        completion = self.root / plan["output"] / "completion.json"
        for value in (None, "", True, "A" * 64):
            write_json(completion, end | {"waveformSha256": value})
            result = self.ok("results.open", path=plan["result"])
            self.assertEqual(result["exitCode"], 0)
            self.assertTrue(result["total"])
            self.assertIsNone(result["waveformSha256"])
            self.fails("REFUSED", "results.waveform", runId=result["runId"], index=0)
        del end["waveformSha256"]
        write_json(completion, end)
        legacy = self.ok("results.open", path=plan["result"])
        self.assertNotIn("waveformSha256", legacy)
        self.assertIsNone(self.ok("results.waveform", runId=legacy["runId"], index=0)["sha256"])

    def test_completion_hash_requires_bounded_stable_waveform(self):
        root = self.service.root
        directory = Path(root.real)
        wave = directory / "large.fst"
        wave.write_bytes(b"x" * ((1 << 20) + 31))
        self.assertEqual(root.waveform_digest(str(wave)), sha(wave))
        with self.replace_during_read(wave, wave, wave.read_bytes()):
            with self.assertRaises(ReaderError):
                root.waveform_digest(str(wave))
        root.max_file_bytes = 1 << 20
        (directory / "empty.fst").touch()
        (directory / "link.fst").symlink_to(self.file)
        (directory / "hard.fst").hardlink_to(self.file)
        for path in (wave, directory / "empty.fst", directory / "link.fst", directory / "hard.fst"):
            with self.subTest(path=path.name), self.assertRaises(ReaderError):
                root.waveform_digest(str(path))

    def test_preview_only_accepts_bounded_local_regular_files(self):
        for name in ("a.fst", "b.GHW"):
            (self.root / name).write_bytes(b"wave")
            self.assertEqual(self.viewer.preview({"path": name})["bytes"], 4)
        (self.root / "link.vcd").symlink_to(self.file)
        (self.root / "empty.vcd").touch()
        os.mkfifo(self.root / "fifo.vcd")
        (self.root / "alias").symlink_to(self.root)
        for path in ("", "/x.vcd", "../b.ghw", "https://host/x.vcd", "command:open.vcd",
                     "fifo.vcd", "empty.vcd", "link.vcd", "alias/a.fst", "a.json"):
            with self.subTest(path=path), self.assertRaises(ReaderError):
                self.viewer.preview({"path": path})
        (self.root / "extra.vcd").hardlink_to(self.file)
        with self.assertRaises(ReaderError):
            self.viewer.preview({"path": self.file.name})
        self.service.root.max_file_bytes = 3
        with self.assertRaises(ReaderError) as failure:
            self.viewer.preview({"path": "a.fst"})
        self.assertEqual(failure.exception.code, "LIMIT_EXCEEDED")
        self.assertFalse(self.log.exists())

    def test_confirmed_snapshot_is_private_and_removed_on_exit(self):
        plan = self.viewer.preview({"path": self.file.name})
        self.assertEqual(plan["sha256"], sha(self.file))
        self.assertEqual(plan["executableSha256"], sha(self.binary))
        self.assertFalse(self.log.exists())
        self.assertTrue(self.viewer.open({"token": plan["token"]})["started"])
        self.viewer.child.wait(timeout=5)
        snapshot = Path(self.log.read_text())
        self.assertNotIn(self.root, snapshot.parents)
        self.assertEqual(stat.S_IMODE(snapshot.parent.stat().st_mode), 0o700)
        self.assertEqual(snapshot.read_bytes(), self.file.read_bytes())
        self.file.write_text("changed")
        self.assertNotEqual(snapshot.read_bytes(), self.file.read_bytes())
        with self.assertRaises(ReaderError):
            self.viewer.open({"token": plan["token"]})
        self.viewer.close()
        self.assertFalse(snapshot.parent.exists())

    def test_replaced_file_tool_and_unconfirmed_tokens_never_launch(self):
        preview = lambda: self.viewer.preview({"path": self.file.name})["token"]
        token = preview()
        for request in [{"token": "other"}, {"token": token}]:
            with self.assertRaises(ReaderError):
                self.viewer.open(request)
        for target in (self.file, self.binary):
            token = preview()
            target.write_bytes(target.read_bytes() + b"\n")
            with self.assertRaises(ReaderError) as failure:
                self.viewer.open({"token": token})
            self.assertEqual(failure.exception.code, "STALE_REFERENCE")
        self.assertFalse(self.log.exists())

    def test_t17_missing_surfer_leaves_reader_usable_and_modes_are_separate(self):
        run = self.simulation([self.file.name])
        self.binary.unlink()
        requests = [("hello", {}), ("viewer.preview", {"path": self.file.name}), ("results.open", {"path": "x"})]
        lines = [json.dumps({"v": 1, "id": str(i), "method": method, "params": params}).encode()
                 for i, (method, params) in enumerate(requests)]
        result = run_service(self.root, lines, "--viewer", str(self.binary))
        hello, missing, refused = map(json.loads, result.stdout.splitlines())
        self.assertEqual(hello["result"]["capabilities"], ["viewer.preview", "viewer.open", "viewer.status", "viewer.focus"])
        self.assertEqual(missing["error"]["code"], "UNAVAILABLE")
        self.assertIn("error", refused)
        self.assertNotIn(self.file.name.encode(), result.stderr)
        self.assertNotIn("viewer.open", self.ok("hello")["capabilities"])
        self.assertEqual(self.ok("results.waveform", runId=run, index=0)["path"], self.file.name)


class LinkedWindowTests(ReaderCase):
    """T17 and T39 with a stand-in that keeps its window open. Each has its own directory."""

    FOCUS = {"signals": ["top.clk", "top.data"], "tick": "5000"}
    SHOWN = {"focused": True, "linked": True, "missing": []}

    def setUp(self):
        super().setUp()
        (self.root / "waves.vcd").write_bytes(b"wave\n")

    def binary(self, name):
        directory = self.root.parent / name
        directory.mkdir()
        shutil.copyfile(ROOT / "test/fixtures/fake_surfer.py", directory / "surfer")
        (directory / "surfer").chmod(0o700)
        return directory / "surfer"

    def open(self, viewer, focus):
        token = viewer.preview({"path": "waves.vcd"})["token"]
        return viewer.open({"token": token, "focus": focus})

    def until(self, check):
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            if check():
                return
            time.sleep(0.02)
        self.fail("timed out")

    def state(self, binary):
        return json.loads(binary.with_name("viewer.state").read_text())

    def test_t39_windows_of_two_folders_or_clients_are_independent(self):
        binaries = [self.binary("one"), self.binary("two")]
        viewers = [Viewer(self.service.root, str(b)) for b in binaries]
        for viewer in viewers:
            self.addCleanup(viewer.close)
            self.assertEqual(self.open(viewer, self.FOCUS), {"started": True, **self.SHOWN})
            self.assertEqual(viewer.status({}), {"linked": True})
        first, second = viewers
        self.assertNotEqual(first.child.pid, second.child.pid)
        self.assertEqual(second.focus({"signals": ["top.clk"], "tick": "7"}), self.SHOWN)
        self.assertEqual([self.state(b)["cursor"] for b in binaries], [5000, 7])
        binaries[0].with_name(f"viewer.{first.child.pid}").write_text("close")
        first.child.wait(timeout=10)
        self.assertEqual(first.status({}), {"linked": False})
        self.assertEqual(first.focus(self.FOCUS), {"focused": False, "linked": False, "missing": []})
        self.assertEqual(second.status({}), {"linked": True})
        self.assertIsNone(second.child.poll())

    def test_only_a_selection_links_a_window(self):
        binary = self.binary("one")
        viewer = Viewer(self.service.root, str(binary))
        self.addCleanup(viewer.close)
        self.assertEqual(viewer.status({}), {"linked": False})
        viewer.open({"token": viewer.preview({"path": "waves.vcd"})["token"]})
        self.assertEqual(viewer.status({}), {"linked": False})
        self.assertFalse(viewer.focus(self.FOCUS)["linked"])
        for request in ({"path": "waves.vcd"}, {"token": "x"}):
            with self.assertRaises(ReaderError):
                viewer.status(request)
            with self.assertRaises(ReaderError):
                viewer.focus(request)

    def test_t39_a_shared_port_in_the_user_settings_is_left_alone(self):
        # Surfer reads the nearest .surfer directory last. The user's own settings are never written.
        binary = self.binary("one")
        viewer = Viewer(self.service.root, str(binary))
        self.addCleanup(viewer.close)
        self.open(viewer, self.FOCUS)
        self.assertEqual((Path(viewer.directory.name) / ".surfer/config.toml").read_text(), "[wcp]\nautostart = false\n")
        self.assertFalse((self.root / ".surfer").exists())

    def test_t17_the_helper_ends_with_its_window_or_its_client(self):
        for ending in ("window", "client", "client of a hidden window"):
            binary = self.binary(ending)
            child = subprocess.Popen([sys.executable, "-I", "-B", str(ROOT / "service/main.py"), "--root", str(self.root),
                                      "--viewer", str(binary)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     stderr=subprocess.DEVNULL)
            with child, ExitStack() as cleanup:
                cleanup.callback(child.kill)  # A window that stays hidden would keep the helper forever.

                def request(method, **params):
                    child.stdin.write(json.dumps({"v": 1, "id": method, "method": method, "params": params}).encode() + b"\n")
                    child.stdin.flush()
                    return json.loads(child.stdout.readline())["result"]

                token = request("viewer.preview", path="waves.vcd")["token"]
                self.assertEqual(request("viewer.open", token=token, focus=self.FOCUS), {"started": True, **self.SHOWN})
                # Longer than one wait of the request loop: an idle link stays.
                time.sleep(1.2)
                self.assertEqual(request("viewer.focus", signals=["top.data"], tick="11000"), self.SHOWN)
                self.assertEqual(self.state(binary)["cursor"], 11000)
                self.assertEqual(self.state(binary)["items"], ["top.clk", "top.data"])
                snapshot = Path(self.state(binary)["cwd"])
                self.assertTrue((snapshot / "wave.vcd").exists())
                if ending == "client of a hidden window":
                    action = binary.with_name(f"viewer.{self.state(binary)['pid']}")
                    action.write_text("hide")
                    self.until(lambda: not action.exists())
                    for method in ("viewer.focus", "viewer.status"):  # The second request has to wait for its turn.
                        params = {"signals": ["top.clk"], "tick": "12000"} if method == "viewer.focus" else {}
                        child.stdin.write(json.dumps({"v": 1, "id": "last " + method, "method": method, "params": params}).encode() + b"\n")
                    child.stdin.close()
                    # Both replies come while the window is still hidden. The snapshot stays until it closes.
                    replies = [json.loads(child.stdout.readline())["result"] for _ in range(2)]
                    self.assertEqual(replies, [{"focused": False, "linked": False, "missing": []}, {"linked": False}])
                    self.assertTrue((snapshot / "wave.vcd").exists())
                    action.write_text("show")
                elif ending == "window":
                    binary.with_name(f"viewer.{self.state(binary)['pid']}").write_text("close")
                else:
                    child.stdin.close()
                self.assertEqual(child.wait(timeout=10), 0)
                self.assertFalse(snapshot.exists())
                self.assertEqual(self.state(binary)["cursor"], 11000, "a selection was applied after its end")
