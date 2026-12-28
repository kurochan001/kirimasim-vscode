"""A run of kirimaspice that can be paused and set anew (SPICE-06 to SPICE-09): the program's side of ``runs.control``.

The protocol is ``kirimaspice.control/1``: one JSON object on each line, requests on standard input, answers and
events on standard output. What the run prints is inside the events, so the log gets it from here.
"""

from __future__ import annotations

import math
import os
import re
import threading
import time
from collections.abc import Callable
from typing import IO, Any

from . import check, strictjson
from .errors import INVALID_INPUT, REFUSED, UNAVAILABLE, ReaderError

Record = dict[str, Any]
ANSWER_SECONDS = 1.0  # After that, the answer waits behind a long step. The status tells of its effect.
SETTINGS_SECONDS = 5.0  # For the present settings, which the user waits for
MOST_WAITING = 32
MOST_CHANGES = 1000  # Values that one run can get, because each report names them all
SETTING = re.compile("[A-Z][A-Z0-9_]{0,31}")
MAX_LINE = 1 << 20
STATES = ("running", "pausing", "paused")
REASONS = ("start", "until", "step", "request")
RETRY = "retryStep/1"
FAILURE_ID = re.compile("[A-Za-z0-9]{1,64}")
ENDS = ("end", "request", "error")
ANALYSES = ("op", "dc", "tran", "ac", "noise", "tf", "pz", "sens", "sp", "disto")


def positive(value: Any, field: str) -> float:
    if type(value) not in (int, float) or not math.isfinite(value) or value <= 0:
        raise ReaderError(INVALID_INPUT, f"{field} must be a positive number", field=field)
    return value


def _number(value: Any) -> bool:
    return type(value) in (int, float) and math.isfinite(value)


def _scalar(value: Any) -> bool:
    """A value of a setting: a number, a switch, a word, or nothing where the program has no limit."""
    return value is None or type(value) is bool or _number(value) or (type(value) is str and 0 < len(value) <= 64)


def _name(value: Any) -> bool:
    return type(value) is str and 0 < len(value) <= 256 and value.isprintable() and not set(value) & set(" =")


def settings_of(value: Any, field: str) -> Record:
    """Settings by their names in ``.OPTIONS``, and values of sources and resistors. The program knows which there are."""
    given = check.obj(value, field)
    out: Record = {}
    for part, name_fits, value_fits in (("settings", SETTING.fullmatch, lambda v: v is not None and _scalar(v)), ("elements", _name, _number)):
        values = check.obj(given.get(part, {}), f"{field}.{part}")
        for name, wanted in values.items():
            if not name_fits(name) or not value_fits(wanted):
                raise ReaderError(INVALID_INPUT, f"{field}.{part} holds a name or a value of a wrong form", field=f"{field}.{part}")
        if values:
            out[part] = values
    if given.keys() - {"settings", "elements"} or not out or sum(map(len, out.values())) > 100:
        raise ReaderError(INVALID_INPUT, f"{field} must have up to 100 settings or elements", field=field)
    return out


FET = {"gm", "gds", "vth", "vgs", "vds", "cgs", "cgd"}
OPERATING = {
    "m": FET | {"vdsat", "gmb", "vbs", "cgb"},
    "j": FET, "z": FET,
    "q": {"gm", "go", "gpi", "gmu", "vbe", "vbc", "vce", "cpi", "cmu"},
}


def _signal(name: str) -> bool:
    if re.fullmatch(r"[iv]\([^()\x00-\x20\x7f]{1,200}\)", name):
        return True
    match = re.fullmatch(r"@((?:x[\w$#+-]*\.)*([mjqz])[\w$#+-]*)\[([a-z]+)\]", name, re.ASCII)
    return bool(match and len(match[1]) <= 200 and match[3] in OPERATING[match[2]])


def signals_of(value: Any, field: str) -> list[str]:
    """Extra voltages, currents and transistor operating values. The program knows which the model supplies."""
    names = check.strings({field: value}, field)
    if not 1 <= len(names) <= 64 or len(set(names)) != len(names) or not all(map(_signal, names)):
        raise ReaderError(INVALID_INPUT, f"{field} must have up to 64 different signals such as i(r1)", field=field)
    return names


def wishes(doc: Record) -> Record:
    """What a run has beside its netlist: other values, and further signals."""
    return {**({"set": settings_of(doc["set"], "set")} if "set" in doc else {}), **({"probe": signals_of(doc["probe"], "probe")} if "probe" in doc else {})}


def request(params: Record) -> tuple[str, Record]:
    """A request of the extension, checked before it goes to the program."""
    method = check.text(params, "method")
    given = check.obj(params.get("params", {}), "params")
    if method == "retry" or (method == "set" and "failureId" in given):
        token = check.text(given, "failureId")
        expected = {"failureId", "settings"} if method == "set" else {"failureId"}
        if given.keys() != expected or not FAILURE_ID.fullmatch(token):
            raise ReaderError(INVALID_INPUT, "expected a failure identifier and only the allowed fields", field="params")
        if method == "set":
            settings_of({"settings": given["settings"]}, "params")
        return method, given
    if method == "set":
        return method, settings_of(given, "params")
    known = {"run": {"until"}, "step": {"count"}, "pause": set(), "pace": {"rate"}}
    if method not in known or given.keys() - known[method] or (method == "pace" and "rate" not in given):
        raise ReaderError(INVALID_INPUT, "expected run, step, pause, pace or set with its settings", field="method")
    if "count" in given and not 1 <= check.integer(given, "count") < 2**53:
        raise ReaderError(INVALID_INPUT, "count must be a positive integer", field="count")
    for name in ("until", "rate"):
        if given.get(name) is not None:
            positive(given[name], name)
    return method, given


def change_of(value: Any, field: str) -> Record:
    """One answer to ``set``: where the run stood, and the old and new values."""
    change = check.obj(value, field)
    time_ = check.member(change, "time", field)
    points = check.integer(change, "points", field)
    plot = check.integer(change, "plot", field, optional=True)
    values = []
    for i, item in enumerate(check.array(change, "values", field)):
        entry = check.obj(item, f"{field}.values[{i}]")
        kind = "setting" if "setting" in entry else "element"
        old, new = entry.get("old"), entry.get("new")
        fits = SETTING.fullmatch(name) if type(name := entry.get(kind)) is str and kind == "setting" else _name(name) and _number(old) and _number(new)
        if not fits or entry.keys() != {kind, "old", "new"} or not _scalar(old) or not _scalar(new):
            raise ReaderError(INVALID_INPUT, f"{field}.values[{i}] is no change", field=f"{field}.values")
        values.append({kind: name, "old": old, "new": new})
    if not _number(time_) or not 0 <= points < 2**53 or not 0 <= (plot or 0) < 2**53 or not values:
        raise ReaderError(INVALID_INPUT, f"{field} is no change", field=field)
    return {**({} if plot is None else {"plot": plot}), "time": time_, "points": points, "restart": check.boolean(change, "restart", field), "values": values}


def view_of(value: Any, field: str = "control", *, live: bool = False) -> Record:
    """What is known of a run, as the runner reports and records it."""
    view = check.obj(value, field)
    out: Record = {}
    reasons = REASONS
    if live and view.get("reason") == "nonconvergence" and view.get("state") == "paused":
        reasons = (*REASONS, "nonconvergence")
        out["failure"] = check.obj(view.get("failure"), "failure")
    for name, allowed in (("state", (*STATES, "ended")), ("reason", (*reasons, *ENDS)), ("analysis", ANALYSES)):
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
    if "changes" in view:
        out["changes"] = [change_of(item, f"{field}.changes[{i}]") for i, item in enumerate(check.array(view, "changes", field))]
    if "refused" in view:
        out["refused"] = check.text(view, "refused", field)[:500]
    if out["state"] == "ended" and out.get("reason") not in ENDS or out["state"] != "ended" and out.get("reason", "start") not in reasons:
        raise ReaderError(INVALID_INPUT, f"{field}.reason does not fit", field=f"{field}.reason")
    return out


class Control:
    """The monitor of the process passes on what the program writes. Requests come from the connection.
    ``changed`` says that there is a new ``view``, which is never altered itself. ``note`` keeps each change of the settings."""

    def __init__(self, stdin: IO[bytes], paused: bool, changed: Callable[[], None], note: Callable[[Record], None] = lambda change: None,
                 *, retry_step: bool = False, root: str = "", cwd: str = "", inputs: Record | None = None) -> None:
        self.stdin = stdin
        self.changed = changed
        self.note = note
        self.types: Record | None = None  # Of the settings, as the program names them
        self.sets: set[int] = set()  # The requests whose answers are changes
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
        self.start_paused = paused
        self.handshake: tuple[int, str] | None = None
        self.retry_settings: list[str] = []
        self.retrying: str | None = None
        self.pending: tuple[int, str, str] | None = None
        self.seen: set[str] = set()
        self.status_id: int | None = None
        self.autorun: int | None = None
        self.confirmed_at: float | None = None
        self.inputs = inputs or {}
        self.root, self.cwd = root, cwd
        if retry_step:
            self.handshake = (self._send("hello", {}), "discover")
        elif not paused:
            self.autorun = self._send("run", {})

    def _send(self, method: str, params: Record) -> int:
        self.last += 1
        try:
            self.stdin.write(strictjson.dumps({"id": self.last, "method": method, **({"params": params} if params else {})}).encode() + b"\n")
            self.stdin.flush()
        except (OSError, ValueError):
            self.open = False
        return self.last

    def ask(self, method: str, params: Record, seconds: float | None = None) -> Record | None:
        """Returns with the answer, or without one while the program computes a long step."""
        with self.lock:
            failure = self.view.get("failure")
            if self.handshake or (self.pending and method in ("retry", "set", "run", "step")):
                raise ReaderError(REFUSED, "waiting for the previous request", field="control", retryable=True)
            if method == "retry" or (method == "set" and ("failureId" in params or failure)):
                if not failure or params.get("failureId") != failure["failureId"]:
                    raise ReaderError(REFUSED, "this failure is no longer waiting", field="control")
                if method == "retry" and not failure["canRetry"]:
                    raise ReaderError(REFUSED, "change a Newton setting before retry", field="control")
                if method == "set" and any(key not in self.retry_settings for key in params["settings"]):
                    raise ReaderError(REFUSED, "this setting cannot change during a retry", field="control")
            if failure and method in ("run", "step"):
                raise ReaderError(REFUSED, "change settings and retry or stop", field="control")
            count = sum(len(c["values"]) for c in self.view.get("changes", []))
            if method == "set" and count + sum(len(params.get(k, {})) for k in ("settings", "elements")) > MOST_CHANGES:
                raise ReaderError(REFUSED, f"a run takes up to {MOST_CHANGES} changes", field="control")
            if not self.open:
                raise ReaderError(REFUSED, "the simulation has ended", field="control")
            if len(self.waiting) >= MOST_WAITING:
                raise ReaderError(REFUSED, "the program has not answered yet", field="control", retryable=True)
            number = self._send(method, params)
            self.waiting[number] = None
            if failure and method in ("set", "retry"):
                self.pending = number, method, failure["failureId"]
            if method == "set":
                self.sets.add(number)
                if "refused" in self.view:
                    self._change({}, drop=("refused",))
            self.lock.wait_for(lambda: self.waiting[number] is not None or not self.open, seconds or ANSWER_SECONDS)
            if self.waiting[number] is None:
                self.left.add(number)
                if self.open and self.pending and self.pending[0] == number:
                    self.status_id = self._send("status", {})
                return None
            answer = self.waiting.pop(number)
            error = answer.get("error")
            if method == "pace" and not error:
                self._change({} if params["rate"] is None else {"pace": params["rate"]}, drop=("pace",))
        if error:
            raise ReaderError(REFUSED, self._reason(error), field="control")
        self.changed()
        return check.obj(answer.get("result"), "result")

    @staticmethod
    def _reason(error: Any) -> str:
        message = error.get("message") if isinstance(error, dict) else None
        return message[:500] if isinstance(message, str) and message else "the program refused the request"

    def settings(self, elements: list[str]) -> Record:
        """What can change now, with the present values."""
        if self.types is None:
            hello = self.ask("hello", {}, SETTINGS_SECONDS)
            if hello is not None:
                self.types = check.obj(hello.get("settings", {}), "settings")
        if self.types == {}:
            raise ReaderError(UNAVAILABLE, "this kirimaspice has no settings that change during a run", field="control")
        present = self.types and self.ask("get", {"elements": elements} if elements else {}, SETTINGS_SECONDS)
        if not present:
            raise ReaderError(REFUSED, "the program has not answered yet", field="control", retryable=True)
        types = {}
        for name, kind in self.types.items():
            kind = check.obj(kind, "settings")
            types[name] = {"type": check.text(kind, "type"), **({"values": check.strings(kind, "values")} if "values" in kind else {}),
                           **({"unit": check.text(kind, "unit")} if "unit" in kind else {})}
        values = check.obj(present.get("settings"), "settings")
        found = check.obj(present.get("elements", {}), "elements")
        if (not all(SETTING.fullmatch(name) and _scalar(value) for name, value in values.items()) or values.keys() != types.keys()
                or list(found) != elements or not all(map(_number, found.values()))):
            raise ReaderError(INVALID_INPUT, "the settings of the program have a wrong form", field="settings")
        if "failure" in self.view:
            values = {k: v for k, v in values.items() if k in self.retry_settings}
            types = {k: types[k] for k in values}
            found = {}
        return {"types": types, "settings": values, "elements": found}

    def paused_seconds(self) -> float:
        # The monitor keeps polling even at the initial pause. Bound a lost
        # handshake there without timing out an earlier analysis or a user's pause.
        now = time.monotonic()
        if self.handshake and self.open and self.since is not None and now - (self.confirmed_at or self.since) >= SETTINGS_SECONDS:
            with self.lock:
                self.confirmed_at = now
                self._negotiate(None)
            self.changed()
        return self.pauses + (now - self.since if self.since is not None and self.open else 0.0)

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
                with self.lock:
                    self.lock.notify_all()
                out += line + b"\n"
        if self.view != before:
            self.changed()
        return out

    def drain(self) -> bytes:
        rest, self.rest = self.rest, b""
        return rest

    def _negotiate(self, result: Any) -> None:
        """Run on the reader thread. Waiting here would prevent the answer from being read."""
        assert self.handshake
        _, phase = self.handshake
        self.handshake = None
        hello = result if isinstance(result, dict) and result.get("schema") == "kirimaspice.control/1" else {}
        extensions = hello.get("extensions")
        feature = extensions.get(RETRY) if isinstance(extensions, dict) else None
        if phase == "discover" and feature is None and hello:
            pass  # The original control/1 protocol
        elif phase == "discover" and isinstance(feature, dict) and feature.get("enabled") is False:
            self.handshake = self._send("hello", {"enable": [RETRY]}), "enable"
            return
        elif (isinstance(feature, dict) and feature.get("enabled") is True
              and isinstance(hello.get("methods"), list) and "retry" in hello["methods"]
              and isinstance(names := feature.get("settings"), list) and 0 < len(names) <= 100
              and isinstance(types := hello.get("settings"), dict)
              and all(isinstance(k, str) and SETTING.fullmatch(k) and k in types for k in names)
              and len(set(names)) == len(names)):
            self.retry_settings = names
            self.types = types
        elif phase == "enable":
            self.handshake = self._send("hello", {}), "confirm"
            return
        else:
            self._change({"refused": "cannot confirm retry support"})
            self.finish()
            return
        if not self.start_paused and self.open:
            self.autorun = self._send("run", {})

    def _same_inputs(self, files: Any) -> bool:
        # A path supplied in an event is only data. Never follow or open it.
        if not self.inputs or not isinstance(files, list) or len(files) != len(self.inputs):
            return False
        expected = {os.path.normpath(os.path.join(self.root, k)): v for k, v in self.inputs.items()}
        seen = {}
        for item in files:
            if not isinstance(item, dict) or not isinstance(item.get("path"), str):
                return False
            seen[os.path.normpath(os.path.join(self.cwd, item["path"]))] = item.get("sha256")
        return len(seen) == len(files) and seen == expected

    def _failure(self, message: Record, *, status: bool = False) -> None:
        token = check.text(message, "failureId")
        failure = check.obj(message.get("nonconvergence"), "nonconvergence")
        when, dt = message.get("time"), failure.get("dt")
        names = check.strings(failure, "nodes")
        points = check.integer(message, "points")
        current = self.view.get("failure", {}).get("failureId")
        if (not self.retry_settings or not FAILURE_ID.fullmatch(token) or
                (token in self.seen and not (status and token == current)) or
                (not status and message.get("retryOf") != self.retrying) or
                message.get("analysis") != "tran" or self.view.get("analysis") != "tran" or
                message.get("plot") != self.view.get("plot") or
                ("plot" in message and type(message["plot"]) is not int) or
                failure.get("analysis") != "tran" or failure.get("phase") != "step" or
                not _number(when) or when < self.view.get("time", 0) or not _number(failure.get("time")) or
                failure["time"] != when or not _number(dt) or dt <= 0 or points < self.view.get("points", 0) or
                len(names) > 3 or len(set(n.lower() for n in names)) != len(names) or
                any(n.lower() in ("0", "gnd") or not re.fullmatch(r"[^\s\x00-\x1f\x7f]{1,1024}", n) for n in names)):
            raise ReaderError(INVALID_INPUT, "invalid failed transient step", field="control")
        item = {"failureId": token, "canRetry": check.boolean(message, "canRetry"), "nodes": names, "dt": dt}
        if self._same_inputs(message.get("files")):
            item["inputs"] = self.inputs
        self._change({"state": "paused", "reason": "nonconvergence", "time": when, "points": points, "failure": item},
                     drop=("step", "refused"))
        self.seen.add(token)
        self.retrying = None

    def _answer(self, message: Record) -> str:
        number = check.integer(message, "id")
        result = message.get("result")
        if self.handshake and self.handshake[0] == number and self.open:
            self._negotiate(result)
            return ""
        if number == self.status_id:
            self.status_id = None
            if isinstance(result, dict) and result.get("reason") == "nonconvergence":
                self._failure(result, status=True)
            elif isinstance(result, dict) and result.get("retryOf") == self.retrying and self.retrying:
                if result.get("state") == "paused":
                    self._event({**result, "event": "paused"})
            return ""
        if number == self.autorun:
            self.autorun = None
        elif number not in self.waiting or self.waiting[number] is not None:
            return ""  # Unsolicited or duplicate reply
        late = number in self.left
        if late:
            self.left.remove(number)
            del self.waiting[number]
        elif number in self.waiting:
            self.waiting[number] = message
        if self.pending and self.pending[0] == number:
            _, operation, token = self.pending
            self.pending = None
            failure = self.view.get("failure")
            if "error" in message:
                if late:
                    self._change({"refused": self._reason(message["error"])})
            elif (not failure or token != failure["failureId"] or not isinstance(result, dict) or
                  (operation == "retry" and (result.get("retryOf") != token or result.get("state") != "running")) or
                  (operation == "set" and (result.get("failureId") != token or result.get("state") != "paused" or
                   type(result.get("canRetry")) is not bool or result.get("time") != self.view["time"] or
                   result.get("points") != self.view["points"] or result.get("restart") is not False))):
                self.sets.discard(number)
                if not late:
                    self.waiting[number] = {"error": {"message": "invalid retry response"}}
                self._change({"refused": "invalid retry response, checking status"})
                self.status_id = self._send("status", {})
                raise ReaderError(INVALID_INPUT, "invalid retry response", field="control")
            elif operation == "retry":
                self.retrying = token
                self._change({"state": "running"}, drop=("failure", "reason", "refused"))
            else:
                self._change({"failure": {**failure, "canRetry": result["canRetry"]}})
        if number in self.sets:
            self.sets.remove(number)
            if isinstance(result, dict) and result.get("changes"):
                change = change_of({"values": result["changes"], **{k: result.get(k) for k in ("time", "points", "restart")},
                                    **{k: self.view[k] for k in ("plot",) if k in self.view}}, "result")
                stop = {"stop": entry["new"] for entry in change["values"] if entry.get("setting") == "TSTOP"}
                self._change({"changes": [*self.view.get("changes", []), change], **stop})
                self.note(change)
            elif late and "error" in message:
                self._change({"refused": self._reason(message["error"])})  # Nobody waits for this answer any more.
        if isinstance(result, dict) and result.get("state") in STATES and self.view["state"] != "ended":
            self._change({"state": result["state"]}, drop=() if result["state"] == "paused" else ("reason",))
        return ""

    def _event(self, message: Record) -> str:
        event = check.text(message, "event")
        if event == "output":
            return check.text(message, "text", empty=True)
        fields = {name: message[name] for name in ("analysis", "plot", "start", "stop", "time", "points", "step") if name in message}
        if self.view["state"] == "ended":
            return ""
        if event == "paused" and message.get("reason") == "nonconvergence":
            try:
                self._failure(message)
            except ReaderError:
                if self.retry_settings:
                    self._change({"refused": "invalid failed step, checking status"})
                    self.status_id = self._send("status", {})
                raise
        elif event == "started":
            self.retrying = None
            self._change(fields, drop=("analysis", "plot", "start", "stop", "time", "points", "step", "failure"))
        elif event in ("progress", "completed"):
            self._change(fields)
        elif event == "paused":
            if self.retrying and (message.get("retryOf") != self.retrying or message.get("reason") != "step"
                                  or not _number(fields.get("time")) or fields["time"] <= self.view["time"]
                                  or type(fields.get("points")) is not int
                                  or fields["points"] not in (0, self.view["points"] + 1)
                                  or fields["points"] < self.view["points"]):
                self._change({"refused": "invalid retry result"})
                raise ReaderError(INVALID_INPUT, "unexpected retry result", field="control")
            self.retrying = None
            self._change({**fields, "state": "paused", "reason": message.get("reason")}, drop=("failure",))
        elif event == "finished":
            self._change({**fields, "state": "ended", "reason": message.get("reason")}, drop=("failure",))
            self.open = False
        return ""

    def _change(self, fields: Record, drop: tuple[str, ...] = ()) -> None:
        view = view_of({**{k: v for k, v in self.view.items() if k not in drop}, **fields}, live=True)
        if view.get("points") and "plot" in view:
            view["plots"] = view["plot"] + 1
        self.view = view
        if self.view["state"] == "paused":
            self.since = self.since or time.monotonic()
        elif self.since is not None:
            self.pauses += time.monotonic() - self.since
            self.since = None
