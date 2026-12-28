"""T50 and T51: opt-in, live inputs and replies to a retry through the service."""

import io
import json
import unittest
from unittest.mock import patch

import support  # Sets up the import path
from kirimasim_reader.errors import ReaderError
from kirimasim_reader.spice_control import Control, request

HELLO = {"schema": "kirimaspice.control/1", "methods": ["run", "set", "finish"],
         "settings": {"ITL4": {"type": "integer"}, "TSTOP": {"type": "number"}}}
START = {"event": "started", "analysis": "tran", "plot": 0, "start": 1, "stop": 2}
HASH = "a" * 64
EVENT = {"event": "paused", "reason": "nonconvergence", "failureId": "f1", "canRetry": False,
         "analysis": "tran", "plot": 0, "points": 0, "time": .5,
         "files": [{"path": "top.sp", "sha256": HASH}],
         "nonconvergence": {"analysis": "tran", "phase": "step", "time": .5, "dt": .125, "nodes": ["x1.a"]}}


class RetryTests(unittest.TestCase):
    def begin(self, paused=False, opt_in=True):
        self.sent = io.BytesIO()
        self.notes = []
        self.run_ = Control(self.sent, paused, lambda: None, self.notes.append, retry_step=opt_in, inputs={"top.sp": HASH})

    def sent_lines(self):
        return list(map(json.loads, self.sent.getvalue().splitlines()))

    def receive(self, data):
        return self.run_.receive(json.dumps(data).encode() + b"\n")

    def hello(self, number, enabled):
        self.assertFalse(self.receive({"id": number, "result": {
            **HELLO, "methods": HELLO["methods"] + (["retry"] if enabled else []),
            "extensions": {"retryStep/1": {"enabled": enabled, "settings": ["ITL4"]}}}}))

    def negotiate(self, paused=False):
        self.begin(paused)
        self.receive(START)
        self.hello(1, False)
        self.assertEqual(self.sent_lines()[-1]["params"], {"enable": ["retryStep/1"]})
        self.hello(2, True)
        self.assertEqual([m["method"] for m in self.sent_lines()], ["hello", "hello"] + ([] if paused else ["run"]))

    def test_legacy(self):
        self.begin(opt_in=False)
        self.assertEqual(self.sent_lines(), [{"id": 1, "method": "run"}])
        self.receive(START)
        self.assertTrue(self.receive(EVENT))
        self.assertNotIn("failure", self.run_.view)
        for paused in (True, False):
            self.begin(paused)
            self.receive(START)
            self.receive({"id": 1, "result": HELLO})
            self.assertEqual([m["method"] for m in self.sent_lines()], ["hello"] if paused else ["hello", "run"])
        self.negotiate(paused=True)
        self.receive({"event": "paused", "reason": "start", "time": 0, "points": 0})
        self.assertEqual(self.run_.view["reason"], "start")

    def test_missing_enable_answer_is_checked_without_resuming(self):
        self.begin()
        self.receive(START)
        self.receive({"event": "paused", "reason": "start", "time": 0, "points": 0})
        self.hello(1, False)
        with patch("time.monotonic", return_value=self.run_.since + 10):
            self.run_.paused_seconds()
        self.assertEqual(self.sent_lines()[-1], {"id": 3, "method": "hello"})
        self.hello(3, True)
        self.assertEqual(self.sent_lines()[-1], {"id": 4, "method": "run"})
        self.hello(2, True)  # The delayed reply may never release the run twice.
        self.assertEqual(len(self.sent_lines()), 4)

    def test_verified_and_changed_inputs(self):
        for files in (EVENT["files"], [], [{"path": "other.sp", "sha256": HASH}], [{"path": "top.sp", "sha256": "0"*64}]):
            self.negotiate()
            self.assertFalse(self.receive({**EVENT, "files": files}))
            failure = self.run_.view["failure"]
            self.assertEqual("inputs" in failure, files == EVENT["files"])
            self.assertEqual(failure["nodes"], ["x1.a"])
            self.assertEqual(self.run_.view["points"], 0)
            self.receive({"event": "finished", "reason": "request", "exit": 0})
            self.assertNotIn("failure", self.run_.view)

    def test_invalid_and_stale(self):
        for patch in ({"dt": 0}, {"time": 1}, {"nodes": ["b", "B"]}, {"nodes": ["gnd"]}, {"phase": "bias"}):
            self.negotiate()
            self.assertTrue(self.receive({**EVENT, "nonconvergence": {**EVENT["nonconvergence"], **patch}}))
            self.assertNotIn("failure", self.run_.view)
        self.negotiate()
        self.receive(EVENT)
        for op, params in (("retry", {"failureId": "f1"}), ("retry", {"failureId": "f0"}), ("run", {}), ("step", {}),
                           ("set", {"settings": {"ITL4": 50}}), ("set", {"failureId": "f1", "settings": {"TSTOP": 5}})):
            with self.assertRaises(ReaderError):
                self.run_.ask(op, params)
        for params in ({"failureId": ""}, {"failureId": 1}, {"failureId": "old", "count": 2}):
            with self.assertRaises(ReaderError):
                request({"method": "retry", "params": params})

    def test_late_setting_and_retry(self):
        self.negotiate()
        self.receive(EVENT)
        identify = {"failureId": "f1"}
        self.run_.ask("set", {**identify, "settings": {"ITL4": 50}}, .001)
        self.assertEqual(self.sent_lines()[-1]["method"], "status")
        response = {"id": 4, "result": {**identify, "state": "paused", "time": .5, "points": 0, "restart": False,
                    "canRetry": True, "changes": [{"setting": "ITL4", "old": 1, "new": 50}]}}
        self.receive(response)
        self.receive(response)
        self.assertEqual(len(self.notes), 1)
        self.receive({"id": 5, "result": {**EVENT, "state": "paused", "canRetry": True}})
        self.assertTrue(self.run_.view["failure"]["canRetry"])
        self.run_.ask("retry", identify, .001)
        with self.assertRaises(ReaderError):
            self.run_.ask("retry", identify)
        self.receive({"id": 6, "result": {"state": "running", "retryOf": "f1"}})
        self.assertNotIn("failure", self.run_.view)
        self.receive({**EVENT, "failureId": "f2", "retryOf": "f1"})
        self.assertEqual(self.run_.view["failure"]["failureId"], "f2")
        self.assertFalse(self.run_.view["failure"]["canRetry"])
        with self.assertRaises(ReaderError):
            self.run_.ask("set", {**identify, "settings": {"ITL4": 10}})
        self.assertEqual(sum(m["method"] == "retry" for m in self.sent_lines()), 1)
