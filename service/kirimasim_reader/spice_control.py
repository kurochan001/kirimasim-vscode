"""A run of kirimaspice that can be paused (SPICE-06, SPICE-07): the program's side of ``runs.control``.

The protocol is ``kirimaspice.control/1``: one JSON object on each line, requests on standard input, answers and
events on standard output. What the run prints is inside the events, so the log gets it from here.
"""

from __future__ import annotations

import math
import threading
import time
from collections.abc import Callable
from typing import IO, Any

from . import check, strictjson
from .errors import INVALID_INPUT, REFUSED, ReaderError

Record = dict[str, Any]
ANSWER_SECONDS = 1.0  # After that, the answer waits behind a long step. The status tells of its effect.
MOST_WAITING = 32
MAX_LINE = 1 << 20
STATES = ("running", "pausing", "paused")
REASONS = ("start", "until", "step", "request")
ENDS = ("end", "request", "error")
ANALYSES = ("op", "dc", "tran", "ac", "noise", "tf", "pz", "sens", "sp", "disto")


def positive(value: Any, field: str) -> float:
    if type(value) not in (int, float) or not math.isfinite(value) or value <= 0:
        raise ReaderError(INVALID_INPUT, f"{field} must be a positive number", field=field)
    return value


def request(params: Record) -> tuple[str, Record]:
    """A request of the extension, checked before it goes to the program."""
    method = check.text(params, "method")
    given = check.obj(params.get("params", {}), "params")
    known = {"run": {"until"}, "step": {"count"}, "pause": set(), "pace": {"rate"}}
    if method not in known or given.keys() - known[method] or (method == "pace" and "rate" not in given):
        raise ReaderError(INVALID_INPUT, "expected run, step, pause or pace with its settings", field="method")
    if "count" in given and not 1 <= check.integer(given, "count") < 2**53:
        raise ReaderError(INVALID_INPUT, "count must be a positive integer", field="count")
    for name in ("until", "rate"):
        if given.get(name) is not None:
            positive(given[name], name)
    return method, given


def view_of(value: Any, field: str = "control") -> Record:
    """What is known of a run, as the runner reports and records it."""
    view = check.obj(value, field)
    out: Record = {}
    for name, allowed in (("state", (*STATES, "ended")), ("reason", (*REASONS, *ENDS)), ("analysis", ANALYSES)):
        if name in view or name == "state":
            out[name] = check.text(view, name, field)
            if out[name] not in allowed:
                raise ReaderError(INVALID_INPUT, f"unknown {field}.{name}", field=f"{field}.{name}")
    for name in ("plot", "points", "plots"):
        if name in view:
            out[name] = check.integer(view, name, field)
            if not 0 <= out[name] < 2**53:
                raise ReaderError(INVALID_INPUT, f"{field}.{name} is out of range", field=f"{field}.{name}")
    for name in ("start", "stop", "time", "step", "pace"):
        if name in view:
            out[name] = check.member(view, name, field)
            if type(out[name]) not in (int, float) or not math.isfinite(out[name]):
                raise ReaderError(INVALID_INPUT, f"{field}.{name} is no number", field=f"{field}.{name}")
    if out["state"] == "ended" and out.get("reason") not in ENDS or out["state"] != "ended" and out.get("reason", "start") not in REASONS:
        raise ReaderError(INVALID_INPUT, f"{field}.reason does not fit", field=f"{field}.reason")
    return out


class Control:
    """The monitor of the process passes on what the program writes. Requests come from the connection.
    ``changed`` says that there is a new ``view``, which is never altered itself."""

    def __init__(self, stdin: IO[bytes], paused: bool, changed: Callable[[], None]) -> None:
        self.stdin = stdin
        self.changed = changed
        self.lock = threading.Condition()
        self.rest = b""
        self.waiting: dict[int, Record | None] = {}
        self.left: set[int] = set()  # Of those, the ones for whose answer nobody waits any more
        self.last = 0
        self.open = True
        # The program pauses at the first point of a transient unless a request comes before.
        self.view: Record = {"state": "pausing" if paused else "running"}
        self.since: float | None = None  # When the pause began
        self.pauses = 0.0
        if not paused:
            with self.lock:
                self._send("run", {})

    def _send(self, method: str, params: Record) -> int:
        self.last += 1
        try:
            self.stdin.write(strictjson.dumps({"id": self.last, "method": method, **({"params": params} if params else {})}).encode() + b"\n")
            self.stdin.flush()
        except (OSError, ValueError):
            self.open = False
        return self.last

    def ask(self, method: str, params: Record) -> None:
        """Returns with the answer, or without one while the program computes a long step."""
        with self.lock:
            if not self.open:
                raise ReaderError(REFUSED, "the simulation has ended", field="control")
            if len(self.waiting) >= MOST_WAITING:
                raise ReaderError(REFUSED, "the program has not answered yet", field="control", retryable=True)
            number = self._send(method, params)
            self.waiting[number] = None
            self.lock.wait_for(lambda: self.waiting[number] is not None or not self.open, ANSWER_SECONDS)
            if self.waiting[number] is None:
                self.left.add(number)
                return
            error = self.waiting.pop(number).get("error")
            if method == "pace" and not error:
                self._change({} if params["rate"] is None else {"pace": params["rate"]}, drop=("pace",))
        if error:
            message = error.get("message") if isinstance(error, dict) else None
            raise ReaderError(REFUSED, message[:500] if isinstance(message, str) else "the program refused the request",
                              field="control")
        self.changed()

    def paused_seconds(self) -> float:
        return self.pauses + (time.monotonic() - self.since if self.since is not None else 0.0)

    def finish(self) -> None:
        """The program completes the raw file and ends. The end of its input says the same."""
        with self.lock:
            if self.open:
                self._send("finish", {})
            self._close()

    def close(self) -> None:
        with self.lock:
            self._close()

    def _close(self) -> None:
        self.open = False
        try:
            self.stdin.close()
        except (OSError, ValueError):
            pass
        self.lock.notify_all()

    def receive(self, data: bytes) -> bytes:
        """What of the output belongs into the log: the printed text, and lines that are no message."""
        *lines, self.rest = (self.rest + data).split(b"\n")
        if len(self.rest) > MAX_LINE:
            lines.append(self.rest)
            self.rest = b""
        out = b""
        before = self.view
        for line in lines:
            try:
                message = check.obj(strictjson.loads(line), "")
                with self.lock:
                    text = self._answer(message) if "id" in message else self._event(message)
                    self.lock.notify_all()
                out += text.encode()
            except (ReaderError, UnicodeEncodeError):
                out += line + b"\n"
        if self.view != before:
            self.changed()
        return out

    def drain(self) -> bytes:
        rest, self.rest = self.rest, b""
        return rest

    def _answer(self, message: Record) -> str:
        number = check.integer(message, "id")
        if number in self.left:
            self.left.remove(number)
            del self.waiting[number]
        elif number in self.waiting:
            self.waiting[number] = message
        result = message.get("result")
        if isinstance(result, dict) and result.get("state") in STATES and self.view["state"] != "ended":
            self._change({"state": result["state"]}, drop=() if result["state"] == "paused" else ("reason",))
        return ""

    def _event(self, message: Record) -> str:
        event = check.text(message, "event")
        if event == "output":
            return check.text(message, "text", empty=True)
        fields = {name: message[name] for name in ("analysis", "plot", "start", "stop", "time", "points", "step") if name in message}
        if event == "started":
            self._change(fields, drop=("analysis", "plot", "start", "stop", "time", "points", "step"))
        elif event in ("progress", "completed"):
            self._change(fields)
        elif event == "paused":
            self._change({**fields, "state": "paused", "reason": message.get("reason")})
        elif event == "finished":
            self._change({**fields, "state": "ended", "reason": message.get("reason")})
            self.open = False
        return ""

    def _change(self, fields: Record, drop: tuple[str, ...] = ()) -> None:
        view = view_of({**{k: v for k, v in self.view.items() if k not in drop}, **fields})
        if view.get("points") and "plot" in view:
            view["plots"] = view["plot"] + 1
        self.view = view
        if self.view["state"] == "paused":
            self.since = self.since or time.monotonic()
        elif self.since is not None:
            self.pauses += time.monotonic() - self.since
            self.since = None
