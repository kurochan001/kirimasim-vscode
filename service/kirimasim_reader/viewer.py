"""One confirmed local Surfer window per connection. Never attach to an existing endpoint."""

from __future__ import annotations

import os
import secrets
import socket
import subprocess
import tempfile
from contextlib import ExitStack
from pathlib import Path
from typing import Any

from . import check, wcp
from .errors import INVALID_INPUT, REFUSED, STALE_REFERENCE, UNAVAILABLE, ReaderError
from .execution import LaunchInputs, resolve_executable
from .paths import FileBytes, Root, is_child_path


class Viewer:
    def __init__(self, root: Root, configured: str) -> None:
        self.inputs = LaunchInputs(root)
        self.configured = configured
        self.pending: dict[str, Any] | None = None
        self.directory: tempfile.TemporaryDirectory | None = None
        self.child: subprocess.Popen | None = None

    def _read(self, rel: str) -> FileBytes:
        if not is_child_path(rel) or Path(rel).suffix.lower() not in (".vcd", ".fst", ".ghw"):
            raise ReaderError(REFUSED, "expected a VCD, FST or GHW file in the workspace", field="path")

        def refuse_link(_: os.stat_result) -> None:
            raise ReaderError(REFUSED, "the waveform has multiple hard links", path=rel)

        root = self.inputs.root
        file = root.read(os.path.join(root.real, rel), field="path", check_links=refuse_link)
        if not file.data:
            raise ReaderError(INVALID_INPUT, "empty waveform", path=rel)
        return file

    def preview(self, params: dict[str, Any]) -> dict[str, Any]:
        if self.child or params.keys() != {"path"}:
            raise ReaderError(INVALID_INPUT, "expected a single waveform path")
        self.pending = None
        file = self._read(check.text(params, "path"))
        binary, digest = resolve_executable(self.inputs, self.configured, "surfer")
        self.pending = {"token": secrets.token_hex(16), "path": file.rel, "bytes": file.info.st_size,
                        "sha256": file.sha256, "executable": binary, "executableSha256": digest}
        return dict(self.pending)

    def open(self, params: dict[str, Any]) -> dict[str, Any]:
        plan, self.pending = self.pending, None
        if not plan or params.keys() - {"token", "focus"} or params.get("token") != plan["token"]:
            raise ReaderError(STALE_REFERENCE, "preview the waveform first")
        focus = wcp.selection(params["focus"]) if "focus" in params else None
        file = self._read(plan["path"])
        if file.sha256 != plan["sha256"]:
            raise ReaderError(STALE_REFERENCE, "the waveform changed after preview")
        try:
            # The viewer reopens its input by name. Give it only the bytes the user approved,
            # under a fixed name outside the project, even if the original is later replaced.
            self.directory = tempfile.TemporaryDirectory(prefix="kirimasim-viewer-")
            directory = Path(self.directory.name).resolve()
            snapshot = directory / ("wave" + Path(file.rel).suffix.lower())
            snapshot.write_bytes(file.data)
            snapshot.chmod(0o400)
            binary, digest = resolve_executable(self.inputs, self.configured, "surfer")
            if (binary, digest) != (plan["executable"], plan["executableSha256"]) or not self.inputs.tools_current():
                raise ReaderError(STALE_REFERENCE, "Surfer changed after preview", field="executable")
            self.inputs.root.check_version(file.real, file.info, field="path")
            with ExitStack() as resources:
                args = [binary]
                if focus:
                    listener = resources.enter_context(socket.socket(socket.AF_INET, socket.SOCK_STREAM))
                    listener.bind(("127.0.0.1", 0))
                    listener.listen(1)
                    args.extend(["--wcp-initiate", str(listener.getsockname()[1])])
                self.child = subprocess.Popen([*args, str(snapshot)], cwd=directory, shell=False, start_new_session=True,
                                              stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                if focus:
                    return {"started": True, "focused": wcp.focus(listener, str(snapshot), *focus)}
                try:
                    if self.child.wait(timeout=0.25) != 0:
                        raise ReaderError(UNAVAILABLE, "Surfer exited during startup")
                except subprocess.TimeoutExpired:
                    pass
        except OSError:
            raise ReaderError(UNAVAILABLE, "cannot create the snapshot or start Surfer") from None
        finally:
            if not self.child:
                self.close()
        return {"started": True}

    def close(self) -> None:
        # EOF after the reply releases the extension. The helper owns the snapshot until exit.
        if self.child:
            self.child.wait()
        if self.directory:
            self.directory.cleanup()
            self.directory = None
