"""One-way selection for a new local Surfer 0.7.0. See MAP-04 in docs/interfaces.md."""

from __future__ import annotations

import json
import re
import socket
import time
from typing import Any

from . import strictjson
from .errors import INVALID_INPUT, ReaderError

MAX_FRAME = 16 * 1024
TIMEOUT = 5.0


def selection(value: Any) -> tuple[list[str], int | None]:
    if not isinstance(value, dict) or value.keys() != {"signals", "tick"}:
        raise ReaderError(INVALID_INPUT, "expected signals and an optional waveform tick")
    signals, tick = value["signals"], value["tick"]
    if (not isinstance(signals, list) or not 1 <= len(signals) <= 32
            or not all(isinstance(s, str) and re.fullmatch(r"[^\s,\x00-\x1f]{1,256}", s) for s in signals)
            or len(set(signals)) != len(signals) or sum(len(s.encode()) for s in signals) > 4096):
        raise ReaderError(INVALID_INPUT, "expected distinct waveform signal paths")
    if tick is None:
        return signals, None
    # Keep decimal text across the JS boundary, including times above Number.MAX_SAFE_INTEGER.
    if not isinstance(tick, str) or not re.fullmatch(r"0|[1-9][0-9]{0,19}", tick) or int(tick) >= 1 << 64:
        raise ReaderError(INVALID_INPUT, "expected a nonnegative 64-bit waveform tick")
    return signals, int(tick)


class Channel:
    def __init__(self, connection: socket.socket, deadline: float) -> None:
        self.connection = connection
        self.deadline = deadline
        self.pending = bytearray()

    def _timeout(self) -> None:
        remaining = self.deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError
        self.connection.settimeout(remaining)

    def send(self, **message: Any) -> None:
        self._timeout()
        self.connection.sendall(json.dumps(message, ensure_ascii=False).encode() + b"\0")

    def receive(self) -> dict[str, Any]:
        while b"\0" not in self.pending:
            self._timeout()
            chunk = self.connection.recv(min(4096, MAX_FRAME + 1 - len(self.pending)))
            if not chunk:
                raise ValueError("missing or oversized WCP message")
            self.pending.extend(chunk)
        frame, _, self.pending = self.pending.partition(b"\0")
        message = strictjson.loads(bytes(frame), max_depth=8)
        if not isinstance(message, dict):
            raise ValueError("invalid WCP message")
        return message

    def focus(self, source: str, signals: list[str], tick: int | None) -> bool:
        self.send(type="greeting", version="0", commands=["waveforms_loaded"])
        greeting = self.receive()
        commands = greeting.get("commands")
        if (greeting.get("type") != "greeting" or greeting.get("version") != "0"
                or not isinstance(commands, list) or "reload" not in commands or "add_variables" not in commands
                or (tick is not None and "cursor_set" not in commands and "set_cursor" not in commands)):
            return False

        # The CLI file may have loaded before the greeting. Require a fresh event naming
        # this launch's private snapshot before sending any user-selected signals or time.
        self.send(type="command", command="reload")
        ack = {"type": "response", "command": "ack"}
        loaded = {"type": "event", "event": "waveforms_loaded", "source": source}
        replies = [self.receive(), self.receive()]
        if ack not in replies or loaded not in replies:
            return False
        self.send(type="command", command="add_variables", variables=signals)
        added = self.receive()
        ids = added.get("ids")
        if (added.get("type") != "response" or added.get("command") != "add_variables"
                or not isinstance(ids, list) or len(ids) != len(signals)
                or not all(type(n) is int for n in ids) or len(set(ids)) != len(ids)):
            return False
        if tick is not None:
            self.send(type="command", command="set_cursor", timestamp=tick)
            return self.receive() == ack
        return True


def focus(listener: socket.socket, source: str, signals: list[str], tick: int | None) -> bool:
    """No retry or persistent connection. Keep the file open if WCP is unavailable."""
    deadline = time.monotonic() + TIMEOUT
    try:
        listener.settimeout(TIMEOUT)
        connection, _ = listener.accept()
        listener.close()
        with connection:
            return Channel(connection, deadline).focus(source, signals, tick)
    except (OSError, ValueError, ReaderError):
        return False
