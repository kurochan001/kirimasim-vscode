"""WCP exchanges for T17/T39. The peer knows only its own synthetic file."""

import importlib.util
import json
import socket
import threading
import time
import unittest
from contextlib import contextmanager
from unittest import mock

import support  # set up the service import path
from kirimasim_reader import wcp
from kirimasim_reader.errors import ReaderError

SOURCE = "/private/wave.vcd"
HELLO = {"type": "greeting", "version": "0", "commands": ["reload", "cursor_set", "add_variables"]}
ACK = {"type": "response", "command": "ack"}
LOADED = {"type": "event", "event": "waveforms_loaded", "source": SOURCE}
ADDED = [{"type": "response", "command": "add_variables", "ids": [n]} for n in (21, 22)]
NONE = ADDED[0] | {"ids": []}
LOST = {"focused": False, "linked": False, "missing": []}
SHOWN = {"focused": True, "linked": True, "missing": []}

spec = importlib.util.spec_from_file_location("fake_surfer", support.ROOT / "test/fixtures/fake_surfer.py")
fake_surfer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fake_surfer)


class WcpTests(unittest.TestCase):
    def exchange(self, *replies, tick=5000):
        """The first exchange with a scripted peer."""
        client, peer = socket.socketpair()
        with client, peer:
            peer.settimeout(1)
            peer.sendall(b"".join(json.dumps(msg).encode() + b"\0" for msg in replies))
            peer.shutdown(socket.SHUT_WR)
            channel = wcp.Channel(client, SOURCE)
            result = channel.focus(["top.clk", "top.data"], tick, greet=True)
            self.assertEqual(channel.connection is not None, result["linked"])
            channel.close()
            with peer.makefile("rb") as sent:
                frames = sent.read().split(b"\0")
            self.assertEqual(frames.pop(), b"")
            return result, [json.loads(frame) for frame in frames]

    def test_out_of_order_event_and_no_rounding(self):
        result, sent = self.exchange(HELLO, LOADED, ACK, *ADDED, ACK, tick=2**64 - 1)
        self.assertEqual(result, SHOWN)
        self.assertEqual(sent[-1], {"type": "command", "command": "set_cursor", "timestamp": 2**64 - 1})
        result, sent = self.exchange(HELLO, ACK, LOADED, *ADDED, tick=None)
        self.assertEqual(result, SHOWN)
        self.assertEqual([m.get("variables") for m in sent[-2:]], [["top.clk"], ["top.data"]])

    def test_t39_wrong_source_or_version_receives_no_selection(self):
        for replies in ([HELLO | {"version": "1"}], [HELLO, ACK, LOADED | {"source": "/other/wave.vcd"}],
                        [HELLO, ACK, ACK], [HELLO | {"commands": ["add_variables"]}]):
            result, sent = self.exchange(*replies)
            self.assertEqual(result, LOST)
            self.assertNotIn("top.clk", str(sent))
            self.assertNotIn("set_cursor", str(sent))

    def test_t17_missing_signals_are_named_and_stop_before_cursor(self):
        for replies, missing in (([ADDED[0], NONE], ["top.data"]), ([NONE, ADDED[1]], ["top.clk"]),
                                 ([NONE, NONE], ["top.clk", "top.data"])):
            result, sent = self.exchange(HELLO, ACK, LOADED, *replies)
            self.assertEqual(result, {"focused": False, "linked": True, "missing": missing})
            self.assertEqual(sent[-1]["command"], "add_variables")

    def test_t17_unclear_ids_end_the_link_before_cursor(self):
        for reply in (ADDED[0], NONE | {"ids": [1, 2]}, NONE | {"ids": ["1"]}, NONE | {"ids": [True]}, {"type": "error"},
                      ACK, LOADED, LOADED | {"source": "/other/wave.vcd"}):
            result, sent = self.exchange(HELLO, ACK, LOADED, ADDED[0], reply)
            self.assertEqual(result, LOST)
            self.assertNotIn("set_cursor", str(sent))

    def test_t17_disconnect_oversize_or_bad_frame_never_reuses_an_old_result(self):
        for frame in [b"", b"{", b"x" * (wcp.MAX_FRAME + 1), b"[]\0", b"{bad}\0"]:
            with socket.socket() as listener:
                listener.bind(("127.0.0.1", 0))
                listener.listen(1)
                with socket.create_connection(listener.getsockname(), timeout=1) as peer:
                    peer.sendall(frame)
                    peer.shutdown(socket.SHUT_WR)
                    channel = wcp.accept(listener, SOURCE)
                    self.assertEqual(listener.fileno(), -1)
                    self.assertEqual(channel.focus(["top.clk"], None, greet=True), LOST)
                    self.assertEqual(channel.focus(["top.clk"], None), LOST)
        self.assertEqual(self.exchange(HELLO, ACK, LOADED, *ADDED, ACK)[0], SHOWN)

    @contextmanager
    def window(self, cls=fake_surfer.Window):
        """A peer that behaves like Surfer. The test acts as its user between two selections."""
        client, peer = socket.socketpair()
        with client, peer:
            window = cls(peer, SOURCE)
            thread = threading.Thread(target=window.serve, daemon=True)
            thread.start()
            channel = wcp.Channel(client, SOURCE)
            self.assertEqual(channel.focus(["top.clk"], 5000, greet=True), SHOWN)
            try:
                yield window, channel
            finally:
                channel.close()
                thread.join(timeout=5)
                self.assertFalse(thread.is_alive())

    def test_t17_a_later_selection_adds_only_what_is_missing(self):
        with self.window() as (window, channel):
            window.add("the user's own item")
            self.assertEqual(channel.focus(["top.data", "top.clk"], 11000), SHOWN)
            self.assertEqual(list(window.items.values()), ["top.clk", "the user's own item", "top.data"])
            self.assertEqual(window.cursor, 11000)
            del window.items[1]
            self.assertEqual(channel.focus(["top.clk", "top.data"], None), SHOWN)
            self.assertEqual(list(window.items.values()), ["the user's own item", "top.data", "top.clk"])
            self.assertEqual(window.cursor, 11000)
            sent = [m.get("command") for m in window.received]
            self.assertEqual(set(sent), {None, "reload", "add_variables", "set_cursor", "get_item_list"})

    def test_a_cursor_alone_adds_nothing(self):
        with self.window() as (window, channel):
            self.assertEqual(channel.focus([], 405000), SHOWN)
            self.assertEqual((list(window.items.values()), window.cursor), (["top.clk"], 405000))

    def test_t17_a_missing_signal_can_be_corrected_in_the_same_window(self):
        with self.window() as (window, channel):
            result = channel.focus(["top.clk", "top.dat", "top.data"], 7)
            self.assertEqual(result, {"focused": False, "linked": True, "missing": ["top.dat"]})
            self.assertEqual(window.cursor, 5000)
            self.assertEqual(channel.focus(["top.clk", "top.data"], 7), SHOWN)
            self.assertEqual(list(window.items.values()), ["top.clk", "top.data"])
            self.assertEqual(window.cursor, 7)

    def test_t17_a_reload_by_the_user_forgets_every_id(self):
        with self.window() as (window, channel):
            # The same file again. The user's first item now has the ID that top.clk had.
            window.load()
            window.add("the user's own item")
            self.assertTrue(channel.poll())
            self.assertEqual(channel.shown, {})
            self.assertEqual(channel.focus(["top.clk"], 9), SHOWN)
            self.assertEqual(list(window.items.values()), ["the user's own item", "top.clk"])

    def test_t39_another_file_in_the_window_ends_the_link_for_good(self):
        with self.window() as (window, channel):
            before = len(window.received)
            window.load("/other/wave.vcd")
            self.assertFalse(channel.poll())
            self.assertEqual(channel.focus(["top.data"], 1), LOST)
            self.assertIsNone(channel.connection)
            self.assertEqual(len(window.received), before, "nothing reaches a window with another file")
        with self.window() as (window, channel):
            window.source = "/other/wave.vcd"  # The event is still on its way. The reload names the file.
            self.assertEqual(channel.focus(["top.data"], 1), LOST)
            self.assertEqual(window.received[-1]["command"], "reload")

    def test_t39_a_file_loaded_during_the_exchange_leaves_the_cursor(self):
        class Busy(fake_surfer.Window):
            def answer(self, message):
                if message.get("variables") == ["top.data"]:
                    self.load("/other/wave.vcd")
                super().answer(message)

        with self.window(Busy) as (window, channel):
            self.assertEqual(channel.focus(["top.data"], 1), LOST)
            self.assertEqual(window.cursor, 5000)

    def test_t17_a_closed_window_or_unasked_reply_ends_the_link(self):
        with self.window() as (window, channel):
            window.connection.shutdown(socket.SHUT_RDWR)
            self.assertFalse(channel.poll())
        for message in (ACK, ADDED[0], {"type": "event", "event": "goto_declaration", "variable": "top.clk"}):
            with self.window() as (window, channel):
                window.send(**message)
                self.assertFalse(channel.poll())
                self.assertEqual(channel.focus(["top.clk"], 1), LOST)

    def test_a_silent_window_is_given_up_after_the_time_limit(self):
        class Silent(fake_surfer.Window):
            def answer(self, message):
                if self.cursor is None:
                    super().answer(message)

        with mock.patch.object(wcp, "ANSWER", 0.2), self.window(Silent) as (window, channel):
            start = time.monotonic()
            self.assertTrue(channel.poll())
            self.assertEqual(channel.focus(["top.clk"], 1), LOST | {"timedOut": True})
            self.assertLess(time.monotonic() - start, 2)
            self.assertEqual(channel.focus(["top.clk"], 1), LOST, "nothing waits for a window that was given up")

    def test_t17_a_hidden_window_answers_once_it_is_shown(self):
        # Surfer 0.7.0 leaves every message unread while its window is covered or minimized.
        class Hidden(fake_surfer.Window):
            shown = threading.Event()

            def answer(self, message):
                if self.cursor is not None:
                    self.shown.wait(5)
                super().answer(message)

        with mock.patch.object(wcp, "TIMEOUT", 0.2), self.window(Hidden) as (window, channel):
            threading.Timer(0.6, window.shown.set).start()
            self.assertEqual(channel.focus(["top.data"], 11000), SHOWN)
            self.assertEqual((list(window.items.values()), window.cursor), (["top.clk", "top.data"], 11000))
            self.assertTrue(channel.poll())

    def test_t17_a_wait_ends_with_the_extension(self):
        class Silent(fake_surfer.Window):
            def answer(self, message):
                if self.cursor is None:
                    super().answer(message)

        with self.window(Silent) as (window, channel):
            left = threading.Event()
            channel.abandoned = left.is_set
            threading.Timer(0.3, left.set).start()
            start = time.monotonic()
            self.assertEqual(channel.focus(["top.data"], 1), LOST)
            self.assertLess(time.monotonic() - start, 2)
            self.assertEqual(window.cursor, 5000)
        # The window is shown just after the extension left. Nothing of the selection may reach it.
        with self.window() as (window, channel):
            left = threading.Event()
            channel.abandoned = left.is_set
            window.changed = left.set
            self.assertEqual(channel.focus(["top.data"], 1), LOST)
            self.assertEqual((list(window.items.values()), window.cursor), (["top.clk"], 5000))

    def test_only_explicit_signals_and_integer_ticks(self):
        selection = {"signals": ["top.clk"], "tick": "0"}
        self.assertEqual(wcp.selection(selection), (["top.clk"], 0))
        for tick in [2, 2.5, "2 ns", "1e3", "-1", str(2**64), "１"]:
            with self.assertRaises(ReaderError):
                wcp.selection(selection | {"tick": tick})
        self.assertEqual(wcp.selection({"signals": [], "tick": "7"}), ([], 7))
        with self.assertRaises(ReaderError):
            wcp.selection({"signals": [], "tick": None})
        for signals in [["a", "a"], ["a b"], ["x\0y"], ["a,b"], [None], ["a" * 257]]:
            with self.assertRaises(ReaderError):
                wcp.selection(selection | {"signals": signals})
        with self.assertRaises(ReaderError):
            wcp.selection(selection | {"sample": 2})
