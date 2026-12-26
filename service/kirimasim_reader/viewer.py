"""One confirmed local Surfer window per connection. Never attach to an existing endpoint.

After a selection the window stays linked to this connection. The link ends with the window,
with the connection, or when the window loads another file. It is never restored.
"""

from __future__ import annotations

import os
import secrets
import select
import socket
import subprocess
import tempfile
from contextlib import ExitStack
from pathlib import Path
from typing import Any, BinaryIO

from . import check, wcp
from .errors import INVALID_INPUT, REFUSED, STALE_REFERENCE, UNAVAILABLE, ReaderError
from .execution import LaunchInputs, resolve_executable
from .paths import FileBytes, Root, is_child_path


# A shared WCP port in the user's settings would take precedence over --wcp-initiate, and this
# window would hold the port that another client expects. The nearest .surfer directory wins,
# so this applies to this window alone and leaves the user's file as it is.
SETTINGS = "[wcp]\nautostart = false\n"


class Viewer:
    def __init__(self, root: Root, configured: str) -> None:
        self.inputs = LaunchInputs(root)
        self.configured = configured
        self.pending: dict[str, Any] | None = None
        self.directory: tempfile.TemporaryDirectory | None = None
        self.child: subprocess.Popen | None = None
        self.channel: wcp.Channel | None = None
        self.abandoned = lambda: False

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
            (directory / ".surfer").mkdir()
            (directory / ".surfer" / "config.toml").write_text(SETTINGS)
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
                    self.channel = wcp.accept(listener, str(snapshot), self.abandoned)
                    result = self.channel.focus(*focus, greet=True) if self.channel else wcp.UNLINKED
                    return {"started": True, **result}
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

    def status(self, params: dict[str, Any]) -> dict[str, Any]:
        if params:
            raise ReaderError(INVALID_INPUT, "expected no parameters")
        return {"linked": bool(self.channel and self.channel.poll())}

    def focus(self, params: dict[str, Any]) -> dict[str, Any]:
        focus = wcp.selection(params)
        return self.channel.focus(*focus) if self.channel else dict(wcp.UNLINKED)

    def close(self) -> None:
        # EOF after the reply releases the extension. The helper owns the snapshot until exit.
        if self.channel:
            self.channel.close()
        if self.child:
            self.child.wait()
        if self.directory:
            self.directory.cleanup()
            self.directory = None


class Requests:
    """The requests of the extension, ending also when the linked window does.

    The service then removes the snapshot and exits, and the extension sees the link end.
    """

    def __init__(self, viewer: Viewer, stream: BinaryIO) -> None:
        self.viewer = viewer
        self.fd = stream.fileno()
        self.buffer = bytearray()
        viewer.abandoned = self.ended

    def ended(self) -> bool:
        """Whether the extension left during a request. Requests that arrive meanwhile stay in the buffer."""
        if len(self.buffer) >= 1 << 16 or not select.select([self.fd], [], [], 0)[0]:
            return False
        chunk = os.read(self.fd, 1 << 16)
        self.buffer.extend(chunk)
        return not chunk

    def readline(self, limit: int) -> bytes:
        while (end := self.buffer.find(b"\n", 0, limit) + 1) == 0 and len(self.buffer) < limit:
            if select.select([self.fd], [], [], 1.0)[0]:
                chunk = os.read(self.fd, 1 << 16)
                if not chunk:
                    end = len(self.buffer)
                    break
                self.buffer.extend(chunk)
            elif self.viewer.child and self.viewer.child.poll() is not None:
                return b""
            elif self.viewer.channel:
                self.viewer.channel.poll()
        end = end or min(limit, len(self.buffer))
        line = bytes(self.buffer[:end])
        del self.buffer[:end]
        return line
