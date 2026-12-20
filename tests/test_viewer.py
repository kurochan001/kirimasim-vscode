"""V2 file opening without a Surfer installation. Tests use a disposable stand-in."""

import json
import os
import stat
from pathlib import Path

from support import ReaderCase, run_service, sha
from kirimasim_reader.errors import ReaderError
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
        self.assertEqual(hello["result"]["capabilities"], ["viewer.preview", "viewer.open"])
        self.assertEqual(missing["error"]["code"], "UNAVAILABLE")
        self.assertIn("error", refused)
        self.assertNotIn(self.file.name.encode(), result.stderr)
        self.assertNotIn("viewer.open", self.ok("hello")["capabilities"])
        self.assertEqual(self.ok("results.waveform", runId=run, index=0)["path"], self.file.name)
