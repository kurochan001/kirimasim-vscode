"""One-shot WCP exchanges for T17/T39. The peer knows only its own synthetic file."""

import json
import socket
import time
import unittest

import support  # set up the service import path
from kirimasim_reader import wcp
from kirimasim_reader.errors import ReaderError

HELLO = {"type": "greeting", "version": "0", "commands": ["reload", "cursor_set", "add_variables"]}
ACK = {"type": "response", "command": "ack"}
LOADED = {"type": "event", "event": "waveforms_loaded", "source": "/private/wave.vcd"}
ADDED = {"type": "response", "command": "add_variables", "ids": [21, 22]}


class WcpTests(unittest.TestCase):
    def exchange(self, *replies, tick=5000):
        client, peer = socket.socketpair()
        with client, peer:
            peer.settimeout(1)
            peer.sendall(b"".join(json.dumps(msg).encode() + b"\0" for msg in replies))
            peer.shutdown(socket.SHUT_WR)
            channel = wcp.Channel(client, time.monotonic() + 1)
            ok = channel.focus(LOADED["source"], ["top.clk", "top.data"], tick)
            client.shutdown(socket.SHUT_WR)
            sent = peer.makefile("rb")
            with sent:
                frames = sent.read().split(b"\0")
            self.assertEqual(frames.pop(), b"")
            return ok, [json.loads(frame) for frame in frames]

    def test_out_of_order_event_and_no_rounding(self):
        ok, sent = self.exchange(HELLO, LOADED, ACK, ADDED, ACK, tick=2**64 - 1)
        self.assertTrue(ok)
        self.assertEqual(sent[-1], {"type": "command", "command": "set_cursor", "timestamp": 2**64 - 1})
        ok, sent = self.exchange(HELLO, ACK, LOADED, ADDED, tick=None)
        self.assertTrue(ok)
        self.assertEqual(sent[-1]["command"], "add_variables")

    def test_t39_wrong_source_or_version_receives_no_selection(self):
        for replies in ([HELLO | {"version": "1"}], [HELLO, ACK, LOADED | {"source": "/other/wave.vcd"}],
                        [HELLO, ACK, ACK], [HELLO | {"commands": ["add_variables"]}]):
            ok, sent = self.exchange(*replies)
            self.assertFalse(ok)
            self.assertNotIn("top.clk", str(sent))
            self.assertNotIn("set_cursor", str(sent))

    def test_t17_partial_or_duplicate_ids_stop_before_cursor(self):
        for reply in (ADDED | {"ids": [1]}, ADDED | {"ids": [1, 1]}, {"type": "error"}):
            ok, sent = self.exchange(HELLO, ACK, LOADED, reply)
            self.assertFalse(ok)
            self.assertEqual(sent[-1]["command"], "add_variables")

    def test_t17_disconnect_oversize_or_bad_frame_never_reuses_an_old_result(self):
        for frame in [b"", b"{", b"x" * (wcp.MAX_FRAME + 1), b"[]\0", b"{bad}\0"]:
            with socket.socket() as listener:
                listener.bind(("127.0.0.1", 0))
                listener.listen(1)
                with socket.create_connection(listener.getsockname(), timeout=1) as peer:
                    peer.sendall(frame)
                    peer.shutdown(socket.SHUT_WR)
                    self.assertFalse(wcp.focus(listener, LOADED["source"], ["top.clk"], None))
                    self.assertEqual(listener.fileno(), -1)
        ok, _ = self.exchange(HELLO, ACK, LOADED, ADDED, ACK)
        self.assertTrue(ok)

    def test_only_explicit_signals_and_integer_ticks(self):
        selection = {"signals": ["top.clk"], "tick": "0"}
        self.assertEqual(wcp.selection(selection), (["top.clk"], 0))
        for tick in [2, 2.5, "2 ns", "1e3", "-1", str(2**64), "１"]:
            with self.assertRaises(ReaderError):
                wcp.selection(selection | {"tick": tick})
        for signals in [[], ["a", "a"], ["a b"], ["x\0y"], ["a,b"], [None], ["a" * 257]]:
            with self.assertRaises(ReaderError):
                wcp.selection(selection | {"signals": signals})
        with self.assertRaises(ReaderError):
            wcp.selection(selection | {"sample": 2})
