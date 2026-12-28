"""One explicit CLI run per connection. No commands, PIDs or output paths from result files."""

from __future__ import annotations

import hashlib
import os
import re
import secrets
import selectors
import shutil
import signal
import stat
import subprocess
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import IO, Any

from . import (check, design, formal, regress_plan, regression, rerun, scan, spice_control, spice_run, strictjson, unr,
               uvm_regression, uvm_run)
from .errors import INCOMPLETE, INVALID_INPUT, REFUSED, STALE_REFERENCE, UNAVAILABLE, ReaderError
from .paths import FileBytes, Root, refuse_pattern, same_version
from .records import (LOG_LIMIT, REGRESS_KINDS, REGRESSION_OPTIONS, SCHEMATIC, SPICE_REPORT, TERMINAL, UVM_OPTIONS, WAVE_DIGEST,
                      formal_arguments, planned_waveform, simulator_args)

Record = dict[str, Any]
STOP_GRACE = 0.5
END_WAIT = 3.0
FINISH_GRACE = 3.0  # For kirimaspice to finish its step and its files
CANCELLED_BEFORE_LAUNCH = {"state": "cancelled", "stopReason": "requested", "exitCode": None,
                           "cancelledBeforeLaunch": True}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class LaunchInputs:
    """Keep the versions hashed for this start private to the worker."""

    root: Root
    files: dict[str, os.stat_result | None] = field(default_factory=dict)
    tools: dict[str, os.stat_result] = field(default_factory=dict)

    def read(self, real: str, *, field: str | None = None, missing: str = INVALID_INPUT,
             limit: int | None = None) -> FileBytes:
        try:
            file = self.root.read(real, field=field, missing=missing, limit=limit)
        except ReaderError as exc:
            if exc.code == INCOMPLETE:
                # A saved simulation can gain a record while the scanner is starting.
                self.files[real] = None
            raise
        self.files[real] = file.info
        return file

    def files_current(self) -> bool:
        try:
            for real, info in self.files.items():
                self.root.check_version(real, info, field="inputs")
            return True
        except (OSError, ReaderError):
            return False

    def tools_current(self) -> bool:
        try:
            return all(same_version(info, os.stat(path, follow_symlinks=False))
                       for path, info in self.tools.items())
        except OSError:
            return False


def resolve_executable(inputs: LaunchInputs, configured: str, name: str) -> tuple[str, str]:
    if configured and not os.path.isabs(configured):
        raise ReaderError(INVALID_INPUT, "configure an absolute executable path", field="executable")
    search = os.pathsep.join(p for p in os.get_exec_path() if os.path.isabs(p))
    path = configured or shutil.which(name, path=search)
    if not path:
        raise ReaderError(UNAVAILABLE, f"{name} is unavailable on this host", field="executable")
    path = os.path.realpath(path)
    try:
        if not stat.S_ISREG(os.stat(path).st_mode) or not os.access(path, os.X_OK):
            raise ReaderError(UNAVAILABLE, f"{name} is not an executable file", field="executable")
        with open(path, "rb") as binary:
            inputs.tools[path] = os.fstat(binary.fileno())
            return path, hashlib.file_digest(binary, "sha256").hexdigest()
    except OSError:
        raise ReaderError(UNAVAILABLE, "cannot read the selected executable", field="executable") from None


def resolve_python(inputs: LaunchInputs, configured: str, name: str) -> tuple[str, str]:
    """The Python of the extension, by the path that it was given: a virtual environment is a link to another Python."""
    search = os.pathsep.join(p for p in os.get_exec_path() if os.path.isabs(p))
    path = shutil.which(configured or name, path=search) or configured
    _, digest = resolve_executable(inputs, path, name)
    try:
        inputs.tools[path] = os.stat(path, follow_symlinks=False)
    except OSError:
        raise ReaderError(UNAVAILABLE, "cannot read the selected executable", field="executable") from None
    return path, digest


def _plan(inputs: LaunchInputs, configured: str, run_id: str, params: Record) -> Record:
    kind = check.text(params, "kind")
    allowed = {
        "inspect": {"sources", "top", "instrument", "schematic"},
        "simulation": {"sources", "top", "instrument", "waveFormat", "waveDigest", "extendedCoverage", "toggleCoverage"},
        "scan": {"plan"},
        "formal": {"sources", "top", "depth", "backend", "antecedents"},
        "rerun": {"regression", "resultsSha256", "root", "test"},
        "regression": {"plan", "root", "tests", "tags", *REGRESSION_OPTIONS},
        "uvmRegression": {"tags", *UVM_OPTIONS},
        "spice": {"netlist", "set", "probe"},
    }
    if kind not in allowed:
        raise ReaderError(INVALID_INPUT, "expected one of " + ", ".join(allowed), field="kind")
    if params.keys() - allowed[kind] - {"kind", "timeoutSeconds"}:
        raise ReaderError(INVALID_INPUT, "unexpected run settings")
    timeout = check.integer(params, "timeoutSeconds") if "timeoutSeconds" in params else 600
    if not 1 <= timeout <= 86400:
        raise ReaderError(INVALID_INPUT, "timeout must be 1 to 86400 seconds", field="timeoutSeconds")
    output = "runs/" + run_id
    if kind == "scan":
        command = scan.prepare(inputs.root, check.text(params, "plan"), output, read=inputs.read)
        name = "kirimasim-unr"
    elif kind == "rerun":
        command = rerun.prepare(inputs.root, params, output, read=inputs.read)
        name = "kirimasim-regress"
    elif kind == "regression":
        command = regress_plan.prepare(inputs.root, params, output, read=inputs.read)
        name = "kirimasim-regress"
    elif kind == "uvmRegression":
        command = uvm_run.prepare(inputs.root, params, output, read=inputs.read)
        name = "python3"
    elif kind == "spice":
        command = spice_run.prepare(inputs.root, params, output, read=inputs.read)
        name = "kirimaspice"
    elif kind == "formal":
        command = _formal(inputs, params, output)
        name = "kirimasim-formal-native" if command["backend"] == "native" else "kirimasim-formal"
    else:
        command = _simulator(inputs, params, kind, output)
        name = "kirimasim"
    binary, digest = (resolve_python if kind == "uvmRegression" else resolve_executable)(inputs, configured, name)
    if kind == "formal" and command["backend"] == "informal":
        # The fork starts the sibling of its own resolved executable, independently of PATH.
        shell, fingerprint = resolve_executable(inputs, os.path.join(os.path.dirname(binary), "informal"), "informal")
        command.update(companion=shell, companionSha256=fingerprint)
    return {"runId": run_id, "kind": kind, "executable": binary, "executableSha256": digest,
            "cwd": inputs.root.real, "output": output, "timeoutSeconds": timeout, **command}


def _sources(inputs: LaunchInputs, params: Record) -> dict[str, str]:
    paths = check.strings(params, "sources")
    if not paths:
        raise ReaderError(INVALID_INPUT, "select at least one source", field="sources")
    sources: dict[str, str] = {}
    for index, path in enumerate(paths):
        field = f"sources[{index}]"
        real = inputs.root.resolve(path, field=field)
        rel = inputs.root.rel(real)
        if (rel != path or rel in sources or not rel.lower().endswith((".sv", ".v"))
                or any(ord(c) < 32 for c in rel)):
            raise ReaderError(REFUSED, "use each canonical .sv or .v path once, without links", field=field)
        sources[rel] = inputs.read(real, field=field).sha256
    return sources


def _formal(inputs: LaunchInputs, params: Record, output: str) -> Record:
    backend = check.text(params, "backend")
    if backend not in formal.BACKENDS:
        raise ReaderError(INVALID_INPUT, "choose native or informal", field="backend")
    top = check.text(params, "top")
    if not re.fullmatch(r"[a-zA-Z_][a-zA-Z_0-9]*", top):
        raise ReaderError(INVALID_INPUT, "expected a simple formal top identifier", field="top")
    depth = check.integer(params, "depth")
    if not formal.MIN_DEPTH <= depth <= formal.MAX_DEPTH:
        raise ReaderError(INVALID_INPUT, "depth must be 2 to 256 samples", field="depth")
    if len(check.strings(params, "sources")) != 1:
        raise ReaderError(INVALID_INPUT, "choose one self-contained formal DUT", field="sources")
    antecedents = check.boolean(params, "antecedents") if "antecedents" in params else False
    if antecedents and backend != "native":
        raise ReaderError(INVALID_INPUT, "only the native checker examines antecedents", field="antecedents")
    sources = _sources(inputs, params)
    destination = output + "/" + backend
    return {"backend": backend, "top": top, "depth": depth, "sources": sources,
            "args": formal_arguments(top, depth, next(iter(sources)), destination, antecedents=antecedents),
            "result": destination + "/report.json", **({"antecedents": True} if antecedents else {})}


def _simulator(inputs: LaunchInputs, params: Record, kind: str, output: str) -> Record:
    top = check.text(params, "top")
    if not re.fullmatch(r"[a-zA-Z_][a-zA-Z_0-9$]*", top):
        raise ReaderError(INVALID_INPUT, "expected a simple top identifier", field="top")
    instrument = check.boolean(params, "instrument") if "instrument" in params else False
    if kind != "simulation" and instrument:
        raise ReaderError(INVALID_INPUT, "inspect takes no measurement options", field="instrument")
    extended = check.boolean(params, "extendedCoverage") if "extendedCoverage" in params else False
    if extended and (not instrument or "waveFormat" in params):
        raise ReaderError(INVALID_INPUT, "extended coverage requires instrumentation without a waveform",
                          field="extendedCoverage")
    toggle = check.boolean(params, "toggleCoverage") if "toggleCoverage" in params else False
    if toggle and not extended:
        raise ReaderError(INVALID_INPUT, "toggles come with extended coverage", field="toggleCoverage")
    wave_format = params.get("waveFormat", "vcd")
    if wave_format not in ("vcd", "fst") or ("waveFormat" in params and not instrument):
        raise ReaderError(INVALID_INPUT, "choose vcd or fst with line and branch coverage", field="waveFormat")
    wave_digest = check.boolean(params, "waveDigest") if "waveDigest" in params else False
    if wave_digest and (not instrument or extended):
        raise ReaderError(INVALID_INPUT, "only a waveform has a digest", field="waveDigest")
    schematic = check.boolean(params, "schematic") if "schematic" in params else False
    sources = _sources(inputs, params)
    for index, rel in enumerate(sources):
        refuse_pattern(rel, f"sources[{index}]")
    args, result = simulator_args(kind, top, sources, output, instrument, wave_format, extended=extended,
                                  toggle=toggle, schematic=schematic, wave_digest=wave_digest)
    return {"top": top, "sources": sources, "args": args, "result": result,
            **({"schematic": True} if schematic else {})}


def _reserve(root: Root, run_id: str) -> int:
    """Create the previewed directory exclusively, with no symlink traversal."""
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    try:
        parent = os.open(root.real, flags)
        try:
            if not root.same_directory(parent):
                raise ReaderError(REFUSED, "workspace folder changed")
            try:
                os.mkdir("runs", 0o700, dir_fd=parent)
            except FileExistsError:
                pass
            runs = os.open("runs", flags, dir_fd=parent)
            try:
                os.mkdir(run_id, 0o700, dir_fd=runs)
                return os.open(run_id, flags, dir_fd=runs)
            finally:
                os.close(runs)
        finally:
            os.close(parent)
    except OSError:
        raise ReaderError(REFUSED, "cannot create a fresh directory under runs", field="output") from None


def _new_file(folder: int, name: str):
    fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=folder)
    return os.fdopen(fd, "wb", buffering=0)


def _owns_output(root: Root, folder: int, output: str, request: os.stat_result | None) -> bool:
    """The CLI uses workspace paths while the worker writes through a reserved directory descriptor."""
    if request is None:
        return False
    directory = os.path.join(root.real, output)
    try:
        reserved = os.fstat(folder)
        if root.directory_identity(directory) != (reserved.st_dev, reserved.st_ino):
            return False
        root.check_version(os.path.join(directory, "request.json"), request, field="request.json")
        return True
    except (OSError, ReaderError):
        return False


def _outputs_available(folder: int, plan: Record) -> bool:
    # Formal and U0 create their own child directory. Even a dangling link
    # occupies a destination. Unrelated names in the directory do not matter.
    result = plan["result"].removeprefix(plan["output"] + "/").partition("/")[0]
    names = [result, "stderr.log", "completion.json"]
    if plan["kind"] != "inspect":
        names.append("stdout.log")
    if plan["kind"] == "simulation":
        names.append("coverage.json")
        if wave := planned_waveform(plan["output"], plan["args"]):
            names.append(os.path.basename(wave))
    if plan["kind"] == "spice":
        names += ["waves.ssf", "changes.jsonl", SPICE_REPORT]
    for name in names:
        try:
            os.stat(name, dir_fd=folder, follow_symlinks=False)
        except FileNotFoundError:
            continue
        except OSError:
            return False
        return False
    return True


def _group_gone(pid: int) -> bool:
    try:
        os.killpg(pid, 0)
    except ProcessLookupError:
        return True
    except PermissionError:
        pass
    return False


@dataclass
class _Capture:
    """Keep evidence of writes even when monitoring ends with an I/O error."""

    hashes: dict[str, Any] = field(default_factory=dict)
    truncated: set[str] = field(default_factory=set)

    def logs(self) -> dict[str, str]:
        return {name: digest.hexdigest() for name, digest in self.hashes.items() if name != "design.json"}


@dataclass
class JobTool:
    """A process that runs jobs in sessions of their own and ends them itself after one signal.

    Only the process gets the signal. Its group also holds the helpers, such as ps, with which it finds
    what is left of a job. ``seconds`` is asked at the stop, when the settings of the run are known.
    """

    seconds: Callable[[], float]
    signalled: bool = False
    orphans = True  # Killing the process would leave its jobs behind.

    def terminate(self, process: subprocess.Popen) -> None:
        os.kill(process.pid, signal.SIGTERM)
        self.signalled = True

    def paused(self) -> float:
        """Seconds that do not count towards the time limit."""
        return 0.0


class ControlledTool(JobTool):
    """kirimaspice finishes its step and its files after a request, and ends. After the grace period it is killed, and
    the points that its file counts are complete all the same."""

    orphans = False

    def __init__(self, control: spice_control.Control) -> None:
        super().__init__(lambda: FINISH_GRACE)
        self.control = control

    def terminate(self, process: subprocess.Popen) -> None:
        self.control.finish()
        self.signalled = True

    def paused(self) -> float:
        return self.control.paused_seconds()


def _end_jobs(process: subprocess.Popen, jobs: JobTool) -> None:
    """Without a reader or the time to end its jobs, kirimasim-regress would leave them running."""
    try:
        if process.poll() is None:
            if not jobs.signalled:
                jobs.terminate(process)
            process.communicate(timeout=jobs.seconds())
    except (OSError, ValueError, subprocess.TimeoutExpired):
        pass


def _monitor(process: subprocess.Popen, folder: int, stop_reason: Callable[[bool], str | None], timeout: int,
             inspect: bool, file_limit: int, capture: _Capture, jobs: JobTool | None = None,
             control: spice_control.Control | None = None) -> Record:
    assert process.stdout is not None and process.stderr is not None
    with process.stdout, process.stderr:
        try:
            return _record_run(process, folder, stop_reason, timeout, inspect, file_limit, capture, jobs, control)
        except (OSError, ValueError):
            if jobs:
                _end_jobs(process, jobs)
            raise


def _record_run(process: subprocess.Popen, folder: int, stop_reason: Callable[[bool], str | None], timeout: int,
                inspect: bool, file_limit: int, capture: _Capture, jobs: JobTool | None,
                control: spice_control.Control | None) -> Record:
    stdout = "design.json" if inspect else "stdout.log"
    with _new_file(folder, stdout) as out, _new_file(folder, "stderr.log") as err:
        # Neither stream belongs to this run until both destinations opened exclusively.
        capture.hashes = {name: hashlib.sha256() for name in (stdout, "stderr.log")}

        def record(diagnostic: bool, data: bytes) -> None:
            if control and not diagnostic:
                data = control.receive(data)
            write(diagnostic, data)

        def write(diagnostic: bool, data: bytes) -> None:
            target, name, limit = ((err, "stderr.log", LOG_LIMIT) if diagnostic else
                                   (out, stdout, file_limit if inspect else LOG_LIMIT))
            left = limit - target.tell()
            if left < len(data):
                capture.truncated.add(name)
            if left > 0:
                captured = data[:left]
                written = target.write(captured)
                if written:
                    capture.hashes[name].update(captured[:written])
                if written != len(captured):
                    raise OSError("partial run output write")

        end = monitor_process(process, stop_reason, timeout, record, jobs=jobs)
        if control:
            write(False, control.drain())
        return end


def monitor_process(process: subprocess.Popen, stop_reason: Callable[[bool], str | None], timeout: int,
                    receive: Callable[[bool, bytes], None], *, grace: float = STOP_GRACE,
                    jobs: JobTool | None = None) -> Record:
    """Drain both pipes. The sole owner of poll/wait/signal never signals a reaped leader.

    With ``jobs`` the grace period is long, and its end is noticed at once. Where killing the process leaves
    its jobs behind, the end stays unconfirmed after that.
    """
    deadline = time.monotonic() + timeout
    kill_at = end_by = None
    killed = forwarded = False
    reason = None
    assert process.stdout is not None and process.stderr is not None
    with selectors.DefaultSelector() as io:
        io.register(process.stdout, selectors.EVENT_READ, False)
        io.register(process.stderr, selectors.EVENT_READ, True)
        while True:
            now = time.monotonic()
            if kill_at is not None and jobs and process.poll() is not None:
                if _group_gone(process.pid):
                    kill_at = None  # What is left to read is drained below.
                elif not forwarded:
                    # A script that started the tool ended without passing the signal on.
                    forwarded = True
                    try:
                        os.killpg(process.pid, signal.SIGTERM)
                    except (ProcessLookupError, PermissionError):
                        pass
            if kill_at is not None:
                # Leave an exited leader unreaped during the grace interval. Its PID
                # cannot be reused while a surviving child still needs escalation.
                if now >= kill_at:
                    killed = True
                    try:
                        os.killpg(process.pid, signal.SIGKILL)
                    except (ProcessLookupError, PermissionError):
                        # Darwin may return EPERM for an unreaped leader with no live members.
                        # Only poll + checking group disappearance below can confirm the end.
                        pass
                    kill_at = None
                    end_by = now + END_WAIT
            elif process.poll() is not None:
                if not io.get_map() and _group_gone(process.pid):
                    state = "endUnconfirmed" if killed and jobs and jobs.orphans else "cancelled" if reason else "finished"
                    break
                if end_by is None:
                    end_by = now + END_WAIT
            elif reason is None and (pending := stop_reason(now >= deadline + (jobs.paused() if jobs else 0.0))):
                try:
                    if jobs:
                        jobs.terminate(process)
                    else:
                        os.killpg(process.pid, signal.SIGTERM)
                except (ProcessLookupError, PermissionError):
                    if process.poll() is None:
                        raise
                    continue
                reason = pending
                kill_at = time.monotonic() + (jobs.seconds() if jobs else grace)
            if end_by is not None and now >= end_by:
                if jobs and jobs.orphans and not (reason or forwarded or killed or _group_gone(process.pid)):
                    # A script died and left the tool that it had started. That one still has to end its jobs.
                    forwarded, end_by, kill_at = True, None, now + jobs.seconds()
                    try:
                        os.killpg(process.pid, signal.SIGTERM)
                    except (ProcessLookupError, PermissionError):
                        pass
                    continue
                state = "endUnconfirmed"
                break
            if not io.get_map():
                time.sleep(0.025)
            for key, _ in io.select(0.025) if io.get_map() else ():
                data = os.read(key.fd, 65536)
                if not data:
                    io.unregister(key.fileobj)
                    continue
                receive(key.data, data)
    return {"state": state, "exitCode": process.returncode, "stopReason": reason}


class Execution:
    """A connection owns a single pending preview and at most one process group."""

    def __init__(self, root: Root, configured: str):
        self.root = root
        self.configured = configured
        self.plan: Record | None = None
        self.settings: Record = {}
        self.snapshot: Record = {}
        self.stop = threading.Event()
        self.closing = threading.Event()
        self.paused = False
        self.control: spice_control.Control | None = None
        self.lock = threading.Lock()
        self.worker: threading.Thread | None = None
        self.progress: regress_plan.Progress | uvm_run.Progress | None = None

    def preview(self, params: Record) -> Record:
        if self.worker:
            raise ReaderError(REFUSED, "use a new connection for a new run")
        self.plan = None
        plan = _plan(LaunchInputs(self.root), self.configured, secrets.token_hex(16), params)
        self.settings = params
        self.plan = plan
        self.snapshot = {"runId": plan["runId"], "state": "waiting", "seq": 0}
        return {**plan, **self.snapshot}

    def _check(self, params: Record) -> Record:
        if not self.plan or params != {"runId": self.plan["runId"]}:
            raise ReaderError(STALE_REFERENCE, "this connection does not own that run", field="runId")
        return self.plan

    def start(self, params: Record) -> Record:
        paused = check.boolean(params, "paused") if "paused" in params else False
        retry_step = check.boolean(params, "retryStep") if "retryStep" in params else False
        params = {k: v for k, v in params.items() if k not in ("paused", "retryStep")}
        plan = self._check(params)
        if retry_step and plan["kind"] != "spice":
            raise ReaderError(INVALID_INPUT, "only kirimaspice can retry a step", field="retryStep")
        if paused and plan["kind"] != "spice":
            raise ReaderError(INVALID_INPUT, "only a run of kirimaspice can start paused", field="paused")
        if self.worker or self.stop.is_set() or self.snapshot["state"] != "waiting":
            raise ReaderError(REFUSED, "this run cannot be started again")
        inputs = LaunchInputs(self.root)
        if _plan(inputs, self.configured, plan["runId"], self.settings) != plan:
            raise ReaderError(STALE_REFERENCE, "inputs changed after preview, confirm a new preview")
        self.paused = paused
        self.retry_step = retry_step
        folder = _reserve(self.root, plan["runId"])
        self.worker = threading.Thread(target=self._run, args=(plan, folder, inputs), name="kirimasim-run")
        self.worker.start()
        return self.status(params)

    def status(self, params: Record) -> Record:
        self._check(params)
        with self.lock:
            if self.progress and self.snapshot["state"] in ("running", "stopping"):
                counts = self.progress.read()
                if counts and counts != self.snapshot.get("progress"):
                    self._update(progress=counts)
            return dict(self.snapshot)

    def request(self, params: Record) -> Record:
        """A pause, a step or the like, for a program that takes requests."""
        if params.keys() - {"params"} != {"runId", "method"}:
            raise ReaderError(INVALID_INPUT, "expected a run and a method")
        run = {"runId": params["runId"]}
        self._check(run)
        method, given = spice_control.request(params)
        control = self.control
        if not control or self.stop.is_set():
            raise ReaderError(REFUSED, "this run takes no requests", field="control")
        control.ask(method, given)
        return self.status(run)

    def present_settings(self, params: Record) -> Record:
        """The settings that can change now, and the values of the elements that are named."""
        if params.keys() - {"elements"} != {"runId"}:
            raise ReaderError(INVALID_INPUT, "expected a run and names of elements")
        self._check({"runId": params["runId"]})
        names = check.strings(params, "elements", optional=True) or []
        if len(names) > 100 or len(set(names)) != len(names) or not all(0 < len(name) <= 256 for name in names):
            raise ReaderError(INVALID_INPUT, "expected up to 100 different names", field="elements")
        control = self.control
        if not control or self.stop.is_set():
            raise ReaderError(REFUSED, "this run takes no requests", field="control")
        return control.settings(names)

    def _follow(self) -> None:
        with self.lock:
            if self.control and self.snapshot["state"] not in TERMINAL and self.snapshot.get("control") != self.control.view:
                self._update(control=self.control.view)

    def cancel(self, params: Record) -> Record:
        self._check(params)
        with self.lock:
            if not self.worker and self.snapshot["state"] == "waiting":
                # Invalidate just this preview. A new confirmation gets a new ID.
                self._update(**CANCELLED_BEFORE_LAUNCH)
            elif self.worker and self.snapshot["state"] not in TERMINAL:
                self._stop_locked("requested")
            return dict(self.snapshot)

    def _stop_locked(self, reason: str) -> str:
        # The first request owns the reason, even while SIGTERM is being sent.
        if not self.stop.is_set():
            self.stop.set()
            self._update(state="stopping", stopReason=reason)
        return self.snapshot["stopReason"]

    def _stop_reason(self, expired: bool) -> str | None:
        if not expired and not self.stop.is_set():
            return None
        with self.lock:
            return self._stop_locked("timeout" if expired else "requested")

    def _update(self, **fields: Any) -> None:
        self.snapshot.update(seq=self.snapshot["seq"] + 1, **fields)

    def close(self) -> None:
        self.closing.set()
        with self.lock:
            if self.worker and self.snapshot["state"] not in TERMINAL:
                self._stop_locked("requested")
            else:
                self.stop.set()
        if self.worker:
            self.worker.join()

    def _run(self, plan: Record, folder: int, inputs: LaunchInputs) -> None:
        process = None
        capture = _Capture()
        start = _now()
        result: Record = {"state": "failedToStart", "stopReason": None}
        # The list of tests served the confirmation. The hash of the plan stays.
        kept = {key: value for key, value in plan.items() if key not in ("planTests", "knownTags", "starts", "startCount")}
        request = strictjson.dumps({**kept, "started": start}).encode()
        written = None
        collected = None
        control = None
        spice = plan["kind"] == "spice"
        changes: list[IO[bytes]] = []

        def note(change: Record) -> None:
            """At once, so that a change is known even when the end of the run is not (SPICE-09)."""
            try:
                if not changes:
                    changes.append(_new_file(folder, "changes.jsonl"))
                changes[0].write(strictjson.dumps(change).encode() + b"\n")
            except OSError:
                pass  # The record of the end names the changes too.

        try:
            try:
                with _new_file(folder, "request.json") as record:
                    if record.write(request) != len(request):
                        raise OSError("partial run request write")
                    written = os.fstat(record.fileno())
            except FileExistsError:
                result["outputConflict"] = True
                return
            known = spice_run.inputs(self.root, plan, self.stop.is_set, monitor_process) if spice else {}
            args, controlled = spice_run.arguments(plan, self.stop.is_set, monitor_process) if spice else (plan["args"], False)
            # A long input list must not delay accepting a stop or disconnect.
            current = not self.stop.is_set() and inputs.files_current() and inputs.tools_current()
            # Serialize launch with cancel and EOF. After launch only the monitor
            # may confirm that the process group has ended.
            with self.lock:
                if self.stop.is_set():
                    result.update(CANCELLED_BEFORE_LAUNCH)
                    return
                if not current:
                    result["inputsChanged"] = True
                    return
                if spice and (self.paused or "set" in plan or "probe" in plan) and not controlled:
                    result["controlRefused"] = True  # Without a pause, the values or the signals the run would not be the one that was asked for.
                    return
                if not _outputs_available(folder, plan) or not _owns_output(self.root, folder, plan["output"], written):
                    result["outputConflict"] = True
                    return
                process = subprocess.Popen([plan["executable"], *args], cwd=plan["cwd"], shell=False,
                                           env={**os.environ, **plan.get("environment", {})},
                                           stdin=subprocess.PIPE if controlled else subprocess.DEVNULL,
                                           stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
                if plan["kind"] in REGRESS_KINDS:
                    place = os.path.join(self.root.real, os.path.dirname(plan["result"]))
                    self.progress = (uvm_run.Progress(place) if plan["kind"] == "uvmRegression"
                                     else regress_plan.Progress(os.path.join(place, regression.LINES)))
                if controlled:
                    self.control = control = spice_control.Control(
                        process.stdin, self.paused, self._follow, note, retry_step=self.retry_step,
                        root=self.root.real, cwd=plan["cwd"], inputs=known.get("inputFiles", {}))
                self._update(state="running", **({"control": control.view} if control else {"controlRefused": True} if spice else {}))
            inspection = plan["kind"] == "inspect"
            jobs = (JobTool(lambda: rerun.current_stop_wait(self.root, plan)) if plan["kind"] in REGRESS_KINDS
                    else ControlledTool(control) if control else None)
            result = _monitor(process, folder, self._stop_reason, plan["timeoutSeconds"],
                              inspection, self.root.max_file_bytes, capture, jobs, control)
            # A stopped kirimasim-regress still records the attempts that ended, and kirimaspice the points.
            partial = plan["kind"] in REGRESS_KINDS or control is not None
            ended = result["state"] == "finished" or (partial and result["state"] == "cancelled")
            if ended and "design.json" not in capture.truncated:
                if not _owns_output(self.root, folder, plan["output"], written):
                    result["recordError"] = True
                    return
                # Keep the observed exit independent of anything learned from the result file.
                candidate = result.copy()
                design_sha256 = capture.hashes["design.json"].hexdigest() if inspection else None
                if spice:
                    candidate.update(known, waves=spice_run.waves(self.root, plan), **spice_run.report(self.root, plan))
                    if "inputFiles" in known:
                        # The program names and hashes its files again. A library can lie where the service opens nothing.
                        again = spice_run.inputs(self.root, plan, self.closing.is_set, monitor_process)
                        candidate["sourcesVerified"] = again == known
                else:
                    self._artifact(plan, candidate, design_sha256)
                if candidate["exitCode"] == 2:
                    if plan.get("schematic") and self._refused(plan, f"invalid inspect option '{SCHEMATIC}'"):
                        candidate["schematicRefused"] = True
                    elif WAVE_DIGEST in plan["args"] and self._refused(plan, f"unknown option '{WAVE_DIGEST}'"):
                        candidate["waveDigestRefused"] = True
                # The first source can be replaced while the last one is hashed.
                # Keep the result and exit code, but withhold source navigation.
                if candidate.get("sourcesVerified") and not inputs.files_current():
                    candidate["sourcesVerified"] = False
                collected = candidate
        except (OSError, ValueError, subprocess.SubprocessError):
            if process is not None:
                result = {"state": "endUnconfirmed"}
                if process.poll() is None:
                    try:
                        os.killpg(process.pid, signal.SIGKILL)
                        process.wait(timeout=END_WAIT)
                    except (OSError, subprocess.TimeoutExpired):
                        pass
        finally:
            if control:
                control.close()
            for file in changes:
                file.close()
            with self.lock:
                if not _owns_output(self.root, folder, plan["output"], written):
                    result["recordError"] = True
                elif collected is not None:
                    result = collected
                if process is not None:
                    result.update(logSha256=capture.logs(), truncated=sorted(capture.truncated))
                self.snapshot.pop("progress", None)
                if control and "failure" in control.view:
                    # A killed process may never send finished. Its pause is no longer actionable.
                    self.snapshot["control"] = {k: v for k, v in control.view.items() if k not in ("failure", "reason")}
                self._update(**result, started=start, ended=_now(), requestSha256=hashlib.sha256(request).hexdigest())
                try:
                    if not result.get("recordError"):
                        with _new_file(folder, "completion.json") as record:
                            payload = strictjson.dumps(self.snapshot).encode()
                            if record.write(payload) != len(payload):
                                raise OSError("partial completion record write")
                except OSError:
                    self.snapshot["recordError"] = True
                os.close(folder)

    def _refused(self, plan: Record, message: str) -> bool:
        """Whether this kirimasim is too old to know an option."""
        try:
            log = self.root.read(os.path.join(self.root.real, plan["output"], "stderr.log"), limit=LOG_LIMIT)
        except ReaderError:
            return False
        return message.encode() in log.data

    def _artifact(self, plan: Record, result: Record, design_sha256: str | None) -> None:
        """Extract the recorded tool version without an extra unconfirmed CLI invocation."""
        inspection = plan["kind"] == "inspect"
        if plan["kind"] == "uvmRegression" and uvm_run.jobs_may_remain(self.root, plan):
            result["jobsMayRemain"] = True
        try:
            # All planned destinations are fixed paths below runs/<id>. Open without following links.
            file = self.root.read(os.path.join(self.root.real, plan["result"]), preview=inspection)
        except ReaderError:
            if inspection:
                result["designChanged"] = True
            return
        if inspection and file.sha256 != design_sha256:
            result["designChanged"] = True
            return
        try:
            doc = strictjson.loads(file.data)
        except ReaderError:
            return
        expected = {"inspect": design.SCHEMA, "simulation": "kirimasim.result/1",
                    "scan": unr.MANIFEST, "formal": formal.SCHEMA, "rerun": regression.SCHEMA,
                    "regression": regression.SCHEMA, "uvmRegression": uvm_regression.SCHEMA}[plan["kind"]]
        if isinstance(doc, dict) and doc.get("schema") == expected:
            if ((plan["kind"] == "inspect" and not design.matches_request(plan, doc))
                    or (plan["kind"] == "simulation" and doc.get("args") != plan["args"])):
                result["inputMismatch"] = True
                return
            if ((plan["kind"] == "inspect" and result["exitCode"] == 0)
                    or (plan["kind"] == "simulation" and (result["exitCode"] == 0
                                                          or isinstance(doc.get("first_error"), dict)))):
                # The preview was checked again just before starting. Record whether
                # the same regular input files still match at completion.
                try:
                    result["sourcesVerified"] = all(
                        self.root.read(os.path.join(self.root.real, name)).sha256 == digest
                        for name, digest in plan["sources"].items())
                except ReaderError:
                    result["sourcesVerified"] = False
            if ((plan["kind"] == "scan" and not scan.matches(plan, doc))
                    or (plan["kind"] in REGRESS_KINDS and not uvm_run.matches(plan, doc))):
                result["inputMismatch"] = True
                return
            parts = uvm_run.collect(self.root, plan) if plan["kind"] == "uvmRegression" else None
            if plan["kind"] == "uvmRegression" and not parts:
                result["inputMismatch"] = True
                return
            if plan["kind"] in ("simulation", "scan") and strictjson.is_int(doc.get("exit_code")):
                if result["exitCode"] != doc["exit_code"]:
                    result["exitMismatch"] = True
            if plan["kind"] == "simulation" and (wave := planned_waveform(plan["output"], plan["args"])):
                # Only the fixed, previewed destination can contribute a completion digest.
                files = doc.get("files")
                if isinstance(files, dict) and files.get("waveforms"):
                    result["waveformSha256"] = None
                    if files["waveforms"] == [wave]:
                        try:
                            result["waveformSha256"] = self.root.waveform_digest(os.path.join(self.root.real, wave))
                        except ReaderError:
                            pass  # The result, measurements and logs remain usable independently.
            if plan["kind"] == "formal":
                if not formal.matches_request(plan, doc):
                    result["inputMismatch"] = True
                    return
                verdict = doc.get("status")
                if isinstance(verdict, str) and verdict in formal.EXPECTED_EXIT:
                    if result["exitCode"] != formal.EXPECTED_EXIT[verdict]:
                        result["exitMismatch"] = True
            result.update(result=file.rel, resultSha256=file.sha256)
            tool = doc.get("tool")
            version = tool.get("version") if isinstance(tool, dict) else tool if plan["kind"] in REGRESS_KINDS else None
            if isinstance(version, str):
                result["version"] = version[:128]
            if parts:
                result["attemptsSha256"] = parts
            elif plan["kind"] in REGRESS_KINDS:
                if rerun.jobs_may_remain(doc):
                    result["jobsMayRemain"] = True
                # The summary names no hash of the attempts beside it. A stop can come before the first one.
                try:
                    lines = os.path.join(self.root.real, os.path.dirname(plan["result"]), regression.LINES)
                    result["attemptsSha256"] = self.root.read(lines, missing=INCOMPLETE).sha256
                except ReaderError:
                    pass
