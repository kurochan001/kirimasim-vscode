"""The allowed scope of references (ENV-06).

A reference is accepted only if, after normalization and resolution to the real path, it
lies inside the root. URLs, command URIs, absolute paths, escapes to a parent and
departures through links are refused, and only regular files are read.
"""

from __future__ import annotations

import hashlib
import os
import re
import stat
from dataclasses import dataclass

from .errors import INCOMPLETE, INVALID_INPUT, LIMIT_EXCEEDED, REFUSED, ReaderError

DEFAULT_MAX_FILE_BYTES = 64 * 1024 * 1024
_SCHEME = re.compile(r"^[A-Za-z][A-Za-z0-9+.\-]*:")


def _inside(path: str, root: str) -> bool:
    return path == root or path.startswith(root.rstrip(os.sep) + os.sep)


@dataclass(frozen=True)
class FileBytes:
    rel: str
    real: str
    data: bytes
    sha256: str


class Root:
    def __init__(self, path: str, *, max_file_bytes: int = DEFAULT_MAX_FILE_BYTES) -> None:
        real = os.path.realpath(path)
        if not os.path.isdir(real):
            raise ValueError(f"root is not a directory: {path}")
        self.real = real
        self._identity = os.stat(real)
        self.max_file_bytes = max_file_bytes

    def rel(self, real: str) -> str:
        """The path relative to the root, with forward slashes, for messages and responses."""
        return os.path.relpath(real, self.real).replace(os.sep, "/")

    def resolve(self, reference: str, *, base: str | None = None, field: str | None = None,
                aliases: dict[str, str] | None = None) -> str:
        """Resolve ``reference`` relative to ``base`` (a real directory inside the root).

        Returns the real path. Nothing is read; the target need not exist.
        """
        where = field or "path"
        if not isinstance(reference, str) or not reference:
            raise ReaderError(INVALID_INPUT, f"{where} must be a non-empty string", field=field)
        if "\0" in reference:
            raise ReaderError(REFUSED, f"{where} contains a NUL character", field=field)
        if _SCHEME.match(reference):
            raise ReaderError(REFUSED, f"{where} looks like a URI; only paths inside the root are read",
                              field=field, reference=reference)
        if os.path.isabs(reference) or reference.startswith("~"):
            raise ReaderError(REFUSED, f"{where} is absolute; only paths relative to the root are read",
                              field=field, reference=reference)
        start = base if base is not None else self.real
        joined = os.path.normpath(os.path.join(start, reference))
        if not _inside(joined, self.real):
            raise ReaderError(REFUSED, f"{where} escapes the root", field=field, reference=reference)
        real = os.path.realpath(joined)
        if not _inside(real, self.real):
            raise ReaderError(REFUSED, f"{where} leaves the root through a link", field=field, reference=reference)
        if aliases is not None and joined != real:
            aliases[self.rel(joined)] = self.rel(real)
        return real

    def is_dir(self, real: str) -> bool:
        return os.path.isdir(real)

    def same_directory(self, fd: int) -> bool:
        return os.path.samestat(self._identity, os.fstat(fd))

    def _open(self, real: str) -> int:
        """Open ``real`` by walking down from the root without following any link.

        ``resolve`` checked the real path, but a directory on the way may be replaced by a link
        before the file is opened. Opening each component relative to its parent, with
        ``O_NOFOLLOW``, makes such a link fail instead of leading outside the root.
        """
        nofollow = getattr(os, "O_NOFOLLOW", 0)
        directory = getattr(os, "O_DIRECTORY", 0)
        rel = os.path.relpath(real, self.real)
        parts = [] if rel == os.curdir else rel.split(os.sep)
        if not parts or os.pardir in parts:
            raise ReaderError(REFUSED, "expected a file inside the root")
        fd = os.open(self.real, os.O_RDONLY | directory | nofollow)
        try:
            if not self.same_directory(fd):
                raise ReaderError(REFUSED, "the workspace root was replaced")
            for part in parts[:-1]:
                child = os.open(part, os.O_RDONLY | directory | nofollow, dir_fd=fd)
                os.close(fd)
                fd = child
            return os.open(parts[-1], os.O_RDONLY | nofollow | getattr(os, "O_NONBLOCK", 0), dir_fd=fd)
        finally:
            os.close(fd)

    def read(self, real: str, *, field: str | None = None, missing: str = INVALID_INPUT) -> FileBytes:
        """Read a regular file inside the root, once, and hash exactly the bytes read."""
        rel = self.rel(real)
        try:
            fd = self._open(real)
        except FileNotFoundError:
            raise ReaderError(missing, f"{rel} does not exist", path=rel, field=field,
                              retryable=missing == INCOMPLETE) from None
        except OSError as exc:
            raise ReaderError(REFUSED, f"{rel} cannot be opened: {exc.strerror}", path=rel, field=field) from None
        try:
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode):
                raise ReaderError(REFUSED, f"{rel} is not a regular file", path=rel, field=field)
            if info.st_size > self.max_file_bytes:
                raise ReaderError(LIMIT_EXCEEDED, f"{rel} is larger than {self.max_file_bytes} bytes",
                                  path=rel, field=field, limit=self.max_file_bytes,
                                  retry="Raise the file size limit in the settings and open the file again")
            chunks = []
            total = 0
            while True:
                chunk = os.read(fd, 1 << 20)
                if not chunk:
                    break
                total += len(chunk)
                if total > self.max_file_bytes:
                    raise ReaderError(LIMIT_EXCEEDED, f"{rel} is larger than {self.max_file_bytes} bytes",
                                      path=rel, field=field, limit=self.max_file_bytes,
                                      retry="Raise the file size limit in the settings and open the file again")
                chunks.append(chunk)
        finally:
            os.close(fd)
        data = b"".join(chunks)
        return FileBytes(rel=rel, real=real, data=data, sha256=hashlib.sha256(data).hexdigest())
