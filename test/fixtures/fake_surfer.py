#!/usr/bin/env python3
"""A controlled window for tests. It answers like Surfer 0.7.0 and records only disposable inputs.

As a program it logs the opened bytes to viewer.log and its state to viewer.state, both beside
itself. Writing "close", "load", "hide" or "show" to viewer.<pid> there stands in for the user at
that window. A hidden window leaves every message unread, as Surfer does.
"""

import json
import os
import select
import socket
import sys
import time
from pathlib import Path

SIGNALS = ("top.clk", "top.data")
COMMANDS = ["reload", "add_variables", "cursor_set", "get_item_list"]


class Window:
    """IDs count from 1 again after each load, and one client gets the events."""

    def __init__(self, connection, source, signals=SIGNALS):
        self.connection = connection
        self.source = str(source)
        self.signals = signals
        self.items = {}
        self.last = 0
        self.cursor = None
        self.received = []
        self.changed = lambda: None

    def send(self, **message):
        self.connection.sendall(json.dumps(message).encode() + b"\0")

    def loaded(self):
        self.send(type="event", event="waveforms_loaded", source=self.source)

    def load(self, source=None):
        """The user opens a file. The view starts empty, even for the same file."""
        self.source = str(source or self.source)
        self.items.clear()
        self.last = 0
        self.loaded()

    def add(self, name):
        self.last += 1
        self.items[self.last] = name
        return self.last

    def answer(self, message):
        self.received.append(message)
        if message["type"] == "greeting":
            assert message == {"type": "greeting", "version": "0", "commands": ["waveforms_loaded"]}
            return self.send(type="greeting", version="0", commands=COMMANDS)
        command = message["command"]
        reply = {"command": "ack"}
        if command == "get_item_list":
            reply = {"command": command, "ids": list(self.items)}
        elif command == "add_variables":
            reply = {"command": command, "ids": [self.add(n) for n in message["variables"] if n in self.signals]}
        elif command == "set_cursor":
            self.cursor = message["timestamp"]
        else:
            assert command == "reload"
        self.changed()  # Before the reply, so that a test can read the state after it.
        self.send(type="response", **reply)
        if command == "reload":
            self.loaded()

    def serve(self, idle=lambda: True):
        """Answer until the client leaves or idle() closes the window."""
        pending = bytearray()
        while idle():
            if not select.select([self.connection], [], [], 0.05)[0]:
                continue
            chunk = self.connection.recv(4096)
            if not chunk:
                return
            pending.extend(chunk)
            while b"\0" in pending:
                frame, _, pending = pending.partition(b"\0")
                self.answer(json.loads(frame))


def main():
    here = Path(__file__)
    wave = Path(sys.argv[-1])
    assert wave.parent.samefile(Path.cwd()) and wave.name in ("wave.vcd", "wave.fst")
    assert (wave.parent / ".surfer/config.toml").read_text() == "[wcp]\nautostart = false\n"

    def log():
        with here.with_name("viewer.log").open("ab") as file:
            file.write(wave.read_bytes())

    if len(sys.argv) == 2:
        return log()
    assert len(sys.argv) == 4 and sys.argv[1] == "--wcp-initiate"
    action, state = here.with_name(f"viewer.{os.getpid()}"), here.with_name("viewer.state")
    with socket.create_connection(("127.0.0.1", int(sys.argv[2])), timeout=5) as connection:
        window = Window(connection, wave)

        def user():
            if not action.exists():
                return True
            chosen = action.read_text()
            action.unlink()
            while chosen == "hide" and here.exists() and not action.exists():
                time.sleep(0.02)
            if chosen == "hide":
                return user()
            if chosen == "load":
                window.load(wave.with_name("other.vcd"))
            return chosen != "close"

        def changed():
            if window.cursor is not None and not logged:
                logged.append(log())
            draft = state.with_name("viewer.state.new")
            draft.write_text(json.dumps({"pid": os.getpid(), "cwd": os.getcwd(),
                                         "items": list(window.items.values()), "cursor": window.cursor}))
            draft.replace(state)

        logged = []
        window.changed = changed
        window.serve(user)


if __name__ == "__main__":
    main()
