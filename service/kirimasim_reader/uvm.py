"""One UVM preview and its optional, separately confirmed creation per connection."""

from __future__ import annotations

import os
import secrets
import subprocess
import sys
import threading
import tomllib
from pathlib import Path

from . import check, strictjson
from .errors import INVALID_INPUT, LIMIT_EXCEEDED, REFUSED, STALE_REFERENCE, UNAVAILABLE, ReaderError
from .execution import LaunchInputs, monitor_process
from .paths import Root
from .uvm_contract import NAME, SCHEMA, Record, answer, safe_relative

TIMEOUT = 60
STDOUT_LIMIT = 1 << 20
STDERR_LIMIT = 64 << 10


def _directory(root: Root, path: str) -> tuple[Path, tuple[int, int]]:
    if path != "." and not safe_relative(path):
        raise ReaderError(REFUSED, "choose a directory inside the workspace", field="location")
    place = Path(root.real) / path
    identity = root.directory_identity(str(place))
    if not identity or os.path.realpath(place) != str(place):
        raise ReaderError(REFUSED, "choose an existing directory without links", field="location")
    return place, identity


def identify(root: Root, path: str, expected: str | None = None) -> Record:
    """Only read the project marker. Opening a project never imports its code."""
    directory, _ = _directory(root, path)
    try:
        raw = root.read(str(directory / "project.toml"), limit=1 << 20, preview=True)
        marker = tomllib.loads(raw.data.decode("utf-8"))
        name = marker.get("name")
        if (raw.info.st_nlink == 1 and marker.get("schema") == "kirimasim-uvm-template.project/1" and marker.get("role") == "project"
                and isinstance(name, str) and NAME.fullmatch(name) and (not expected or name == expected)):
            return {"name": name, "output": str(directory)}
    except (ReaderError, ValueError, RecursionError):
        pass
    raise ReaderError(REFUSED, "expected a UVM project", field="project")


class Uvm:
    def __init__(self, root: Root, template: str):
        self.root = root
        self.configured = template
        self.stop = threading.Event()
        self.worker: threading.Thread | None = None
        self.token: str | None = None
        self.preview: Record | None = None
        self.result: Record = {"status": "idle"}

    def open_project(self, params: Record) -> Record:
        return identify(self.root, check.text(params, "path"))

    def prepare(self, params: Record) -> Record:
        if self.token or self.worker or params.keys() != {"name", "location", "copyright", "gitInit"}:
            raise ReaderError(INVALID_INPUT, "expected new project settings")
        name = check.text(params, "name")
        if not NAME.fullmatch(name):
            raise ReaderError(INVALID_INPUT, "invalid project name", field="name")
        line = check.text(params, "copyright", empty=True)
        if line and not line.isprintable():
            raise ReaderError(INVALID_INPUT, "expected one copyright line", field="copyright")
        git_init = check.boolean(params, "gitInit")
        self.location = check.text(params, "location")
        parent, self.identity = _directory(self.root, self.location)
        self.output = parent / name

        if not os.path.isabs(self.configured):
            raise ReaderError(REFUSED, "expected an absolute template path", field="template")
        try:
            self.inputs = LaunchInputs(Root(self.configured))
            self.template = Path(self.inputs.root.real)
            script = self.template / "scripts/dv.py"
            source = self.inputs.read(str(script), limit=STDOUT_LIMIT)
            schema = self.inputs.read(str(self.template / "schemas/create-1.schema.json"), limit=STDOUT_LIMIT)
            if strictjson.loads(schema.data)["$defs"]["schemaName"]["const"] != SCHEMA:
                raise ValueError()
        except (ReaderError, OSError, ValueError, TypeError, KeyError):
            raise ReaderError(UNAVAILABLE, "expected a template with create/1", field="template") from None
        self.python = sys.executable
        self.inputs.tools[os.path.realpath(self.python)] = os.stat(self.python)
        self.args = ["-E", "-s", "-B", str(script), "create", "--json", "--name", name, "--output", str(self.output)]
        if line:
            self.args.append("--copyright=" + line)
        if git_init:
            self.args.append("--git-init")
        self._check_new()
        self.token = secrets.token_hex(16)
        return {"token": self.token, "python": self.python, "script": str(script), "scriptSha256": source.sha256,
                "template": str(self.template), "output": str(self.output), "args": self.args.copy()}

    def _check_new(self) -> None:
        parent, identity = _directory(self.root, self.location)
        if identity != self.identity or any(os.path.samefile(self.template, p) for p in (parent, *parent.parents)):
            raise ReaderError(REFUSED, "choose a location outside the template", field="location")
        try:
            os.lstat(self.output)
        except FileNotFoundError:
            return
        except OSError:
            raise ReaderError(REFUSED, "cannot check destination", field="location") from None
        raise ReaderError(REFUSED, "the destination exists", field="exists")

    def start(self, params: Record) -> Record:
        if (self.token is None or params != {"token": self.token} or self.stop.is_set()
                or (self.worker and self.worker.is_alive())):
            raise ReaderError(STALE_REFERENCE, "expected a current confirmation")
        self.token = None
        self.result = {"status": "running"}
        self.worker = threading.Thread(target=self._run, name="uvm-create")
        self.worker.start()
        return {"status": "running"}

    def status(self, _: Record) -> Record:
        return {"status": "running"} if self.worker and self.worker.is_alive() else self.result

    def cancel(self, _: Record) -> Record:
        self.stop.set()
        return self.status({})

    def close(self) -> None:
        self.stop.set()
        if self.worker:
            self.worker.join()

    def _run(self) -> None:
        self.stderr_size = 0
        try:
            self.result = self._invoke()
        except ReaderError as exc:
            self.result = {"status": "failed", "reason": exc.field or exc.code}
        except (OSError, ValueError):
            self.result = {"status": "failed", "reason": "process"}
        finally:
            if self.result["status"] == "running":
                self.result = {"status": "failed", "reason": "process"}
            self.result["diagnosticBytes"] = self.stderr_size

    def _invoke(self) -> Record:
        args = self.args.copy()
        if self.preview:
            args += ["--apply", "--expect-plan-id", self.preview["planId"]]
        self._check_new()
        if (os.path.realpath(self.configured) != str(self.template)
                or os.path.realpath(self.python) not in self.inputs.tools
                or not self.inputs.files_current() or not self.inputs.tools_current()):
            raise ReaderError(STALE_REFERENCE, "check the template again", field="changed")
        if self.stop.is_set():
            return {"status": "cancelled"}

        data = bytearray()
        overflow = False

        def receive(diagnostic: bool, block: bytes) -> None:
            nonlocal overflow
            if diagnostic:
                # Arbitrary stderr may contain a secret. Retain only a count for the log.
                self.stderr_size += len(block)
                overflow |= self.stderr_size > STDERR_LIMIT
            elif len(data) + len(block) > STDOUT_LIMIT:
                overflow = True
            elif not overflow:
                data.extend(block)

        def stop(expired: bool) -> str | None:
            if overflow:
                return "limit"
            return "timeout" if expired else "requested" if self.stop.is_set() else None

        env = {key: os.environ[key] for key in ("HOME", "LANG", "LC_ALL", "TMPDIR") if key in os.environ}
        env["PATH"] = os.pathsep.join(p for p in os.get_exec_path() if os.path.isabs(p))
        child = subprocess.Popen([self.python, *args], cwd=self.template, env=env, shell=False,
                                 start_new_session=True, stdin=subprocess.DEVNULL,
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        assert child.stdout is not None and child.stderr is not None
        with child.stdout, child.stderr:
            outcome = monitor_process(child, stop, TIMEOUT, receive, grace=2)
        code, reason = outcome["exitCode"], outcome["stopReason"]
        if outcome["state"] == "endUnconfirmed":
            return {"status": "failed", "reason": "unconfirmed"}
        if overflow:
            return {"status": "failed", "reason": LIMIT_EXCEEDED}
        if reason and code == -15 and not data:
            return {"status": "cancelled", "timeout": reason == "timeout"}
        if code < 0 or not data:
            return {"status": "failed", "reason": "template" if code == 2 else "process"}
        try:
            result = answer(bytes(data), code, "created" if self.preview else "preview")
        except ReaderError as exc:
            return {"status": "failed", "reason": exc.code, "schema": exc.extra.get("schema")}
        if result["status"] == "error":
            if reason and result["errors"][0]["code"] == "INTERRUPTED":
                result.update(status="cancelled", timeout=reason == "timeout")
            return result
        if result["project"] != {"name": self.output.name, "output": str(self.output)}:
            return {"status": "failed", "reason": "mismatch"}
        if not self.preview:
            self._check_new()
            if reason or self.stop.is_set():
                return {"status": "cancelled", "timeout": reason == "timeout"}
            self.preview = result
            self.token = secrets.token_hex(16)
            return {**result, "token": self.token}
        if any(result[key] != self.preview[key] for key in ("planId", "template", "summary", "entryPoints")):
            return {"status": "failed", "reason": "mismatch"}

        # A completed publish wins a racing cancellation. Never remove anything at the destination.
        if _directory(self.root, self.location)[1] != self.identity:
            raise ReaderError(REFUSED, "output parent changed", field="location")
        identify(self.root, self.root.rel(str(self.output)), self.output.name)
        for rel in result["entryPoints"].values():
            file = self.root.read(str(self.output / rel), field="entryPoints", preview=True)
            if file.info.st_nlink != 1:
                raise ReaderError(REFUSED, "unexpected link", field="entryPoints")
        return {**result, "stopRequested": bool(reason or self.stop.is_set())}
