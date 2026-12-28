"""Only a final Newton failure of a verified netlist may be shown on its schematic."""

import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import support  # Adds the local service to the search path.
from kirimasim_reader.paths import Root
from kirimasim_reader.records import _spice_report


class SpiceDiagnostics(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Root(str(Path(tmp.name).resolve()))
        self.base = Path(self.root.real, 'runs', 'test')
        self.base.mkdir(parents=True)
        self.file = self.base / "kirimaspice.json"
        self.inputs = [{"path": "a.sp", "sha256": "1" * 64}, {"path": "lib/b.inc", "sha256": "2" * 64}]
        self.summary = dict(state="finished", recordedExitCode=1, sourcesVerified=True, inputFiles=self.inputs)
        self.bias = dict(analysis="op", phase="bias", nodes=["x1.out"])
        self.step = dict(analysis="tran", phase="step", time=0.0, dt=1e-8, nodes=["x1.out", "in"],
                         temperature=10, step={"name": "R", "value": 12})
        self.measure = {"analysis": "op", "name": "gain", "value": 0}
        self.report = dict(schema="kirimaspice.result/1", exitCode=1, measures=[self.measure],
                           files=[dict(item, path="../../" + item["path"]) for item in self.inputs])

    def read(self, extra, *, changed=False, **summary):
        result = self.summary | summary
        self.file.write_text(json.dumps(self.report | extra))
        digest = hashlib.sha256(self.file.read_bytes()).hexdigest()
        if changed:
            self.file.write_text(self.file.read_text() + " ")
        source = _spice_report({"report": digest}, result, lambda: self.root.read(str(self.file)), str(self.base))
        self.assertEqual(source is not None, "nonconvergence" in result)
        if source:
            self.assertEqual((source.sha256, source.rel), (digest, "runs/test/kirimaspice.json"))
        return result

    def test_no_waveform_required(self):
        for failure in (self.bias, self.step, self.bias | {"analysis": "tran"}):
            self.assertEqual(self.read({"nonconvergence": failure})["nonconvergence"], failure)

    def test_bad_diagnostic_does_not_hide_measures(self):
        for failure in (None, [], {}, self.bias | {"nodes": []}, self.bias | {"nodes": ["out", "OUT"]},
                        self.bias | {"nodes": ["0"]}, self.bias | {"nodes": ["a", "b", "c", "d"]},
                        self.bias | {"time": 0}, self.step | {"dt": 0}, self.step | {"dt": True},
                        self.step | {"time": -1}, self.step | {"analysis": "op"}, self.step | {"phase": "bias"},
                        self.step | {"nodes": ["a\nb"]}, self.step | {"step": {"name": "r", "value": "1"}}):
            with self.subTest(failure=failure):
                result = self.read({"nonconvergence": failure})
                self.assertNotIn("nonconvergence", result)
                self.assertEqual(result["measures"], [self.measure])

    def test_unverified_or_changed(self):
        extra = {"nonconvergence": self.bias}
        for fields in ({"recordedExitCode": 0}, {"state": "cancelled"}, {"sourcesVerified": False},
                       {"inputFiles": self.inputs[:1]}, {"inputMismatch": True}, {"exitMismatch": True}, {"changed": True}):
            self.assertNotIn("nonconvergence", self.read(extra, **fields))
        for fields in ({"exitCode": 0}, {"exitCode": True}, {"schema": "other"}, {"files": []},
                       {"files": [self.report["files"][0]] * 2}):
            self.assertNotIn("nonconvergence", self.read(extra | fields))
        self.assertNotIn("nonconvergence", self.read({}))
