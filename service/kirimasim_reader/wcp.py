"""One-way selection for a local Surfer 0.7.0 started by this service. See MAP-04 in docs/interfaces.md."""

from __future__ import annotations

import json
import re
import select
import socket
import time
from typing import Any, Callable

from . import strictjson
from .errors import INVALID_INPUT, ReaderError

MAX_FRAME = 16 * 1024
TIMEOUT = 5.0
# Surfer 0.7.0 handles no message while its window is covered or minimized. The user has to show it.
ANSWER = 60.0
MAX_EVENTS = 64
ACK = {"type": "response", "command": "ack"}
UNLINKED = {"focused": False, "linked": False, "missing": []}


def selection(value: Any) -> tuple[list[str], int | None]:
    if not isinstance(value, dict) or value.keys() != {"signals", "tick"}:
        raise ReaderError(INVALID_INPUT, "expected signals and an optional waveform tick")
    signals, tick = value["signals"], value["tick"]
    # A cursor alone is a selection too. Without either there is nothing to send.
    if (not isinstance(signals, list) or not (tick is None) <= len(signals) <= 32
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
    """The only client of one window. Nothing here can attach to a window that is already open."""

    def __init__(self, connection: socket.socket, source: str, abandoned: Callable[[], bool] = lambda: False) -> None:
        self.connection: socket.socket | None = connection
        self.source = source
        self.abandoned = abandoned  # Whether the extension has left while this waits for the window.
        self.deadline = 0.0
        self.pending = bytearray()
        # Items this client added and their IDs. An ID is only valid until the next load.
        self.shown: dict[str, int] = {}

    def close(self) -> None:
        if self.connection:
            self.connection.close()
        self.connection = None
        self.pending.clear()
        self.shown.clear()

    def _timeout(self) -> None:
        remaining = self.deadline - time.monotonic()
        if remaining <= 0 or not self.connection:
            raise TimeoutError
        if self.abandoned():
            raise ConnectionAbortedError
        self.connection.settimeout(remaining)

    def send(self, **message: Any) -> None:
        self._timeout()
        self.connection.sendall(json.dumps(message, ensure_ascii=False).encode() + b"\0")

    def receive(self) -> dict[str, Any]:
        while b"\0" not in self.pending:
            self._timeout()
            while not select.select([self.connection], [], [], 0.1)[0]:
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

    def greet(self, tick: int | None) -> bool:
        self.send(type="greeting", version="0", commands=["waveforms_loaded"])
        greeting = self.receive()
        commands = greeting.get("commands")
        return (greeting.get("type") == "greeting" and greeting.get("version") == "0"
                and isinstance(commands, list) and "reload" in commands and "add_variables" in commands
                and (tick is None or "cursor_set" in commands or "set_cursor" in commands))

    def poll(self) -> bool:
        """Read what the window reported since the last exchange, without waiting for more.

        A load that nobody asked for makes every known ID meaningless, even for the same file:
        Surfer counts from 1 again. After another file this is no longer the window to address.
        """
        try:
            for _ in range(MAX_EVENTS):
                if b"\0" not in self.pending:
                    if not self.connection:
                        return False
                    if not select.select([self.connection], [], [], 0)[0]:
                        return True
                self.deadline = time.monotonic() + TIMEOUT
                if self.receive() != self._loaded():
                    break
                self.shown.clear()
        except (OSError, ValueError, ReaderError):
            pass
        self.close()
        return False

    def _loaded(self) -> dict[str, Any]:
        return {"type": "event", "event": "waveforms_loaded", "source": self.source}

    def _ids(self, command: str) -> list[int]:
        reply = self.receive()
        ids = reply.get("ids")
        if (reply.get("type") != "response" or reply.get("command") != command or not isinstance(ids, list)
                or not all(type(n) is int for n in ids) or len(set(ids)) != len(ids)):
            raise ValueError("unexpected WCP reply")
        return ids

    def _select(self, signals: list[str], tick: int | None) -> list[str]:
        # The file may have loaded before the greeting, and the user can load another one later.
        # Require a fresh event naming this launch's private snapshot before sending any
        # user-selected signals or time.
        self.send(type="command", command="reload")
        replies = [self.receive(), self.receive()]
        if ACK not in replies or self._loaded() not in replies:
            raise ValueError("the window shows another file")
        if self.shown:
            # Leave the user's arrangement alone and add only what they have removed since.
            self.send(type="command", command="get_item_list")
            present = set(self._ids("get_item_list"))
            self.shown = {name: item for name, item in self.shown.items() if item in present}
        added = [name for name in signals if name not in self.shown]
        # One request for each signal. A reply lists the IDs it added without naming the signals.
        for name in added:
            self.send(type="command", command="add_variables", variables=[name])
        missing = []
        for name in added:
            ids = self._ids("add_variables")
            if len(ids) > 1 or ids and ids[0] in self.shown.values():
                raise ValueError("unexpected WCP reply")
            if ids:
                self.shown[name] = ids[0]
            else:
                missing.append(name)
        if not missing and tick is not None:
            self.send(type="command", command="set_cursor", timestamp=tick)
            if self.receive() != ACK:
                raise ValueError("unexpected WCP reply")
        return missing

    def focus(self, signals: list[str], tick: int | None, *, greet: bool = False) -> dict[str, Any]:
        """One bounded exchange. Any surprise ends the link, so that a later selection cannot trust it."""
        lost = dict(UNLINKED)
        if greet or self.poll():
            self.deadline = time.monotonic() + ANSWER
            try:
                if not greet or self.greet(tick):
                    missing = self._select(signals, tick)
                    return {"focused": not missing, "linked": True, "missing": missing}
            except TimeoutError:
                lost["timedOut"] = True
            except (OSError, ValueError, ReaderError):
                pass
        self.close()
        return lost


def accept(listener: socket.socket, source: str, abandoned: Callable[[], bool] = lambda: False) -> Channel | None:
    """Take the first connection only. No later client can reach this port."""
    try:
        listener.settimeout(TIMEOUT)
        connection, _ = listener.accept()
        return Channel(connection, source, abandoned)
    except OSError:
        return None
    finally:
        listener.close()
