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
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass

from .errors import INCOMPLETE, INVALID_INPUT, LIMIT_EXCEEDED, REFUSED, STALE_REFERENCE, ReaderError

DEFAULT_MAX_FILE_BYTES = 64 * 1024 * 1024
ReadFiles = dict[str | tuple[int, int], str]
LinkCheck = Callable[[os.stat_result], None]
_SCHEME = re.compile(r"^[A-Za-z][A-Za-z0-9+.\-]*:")


def _inside(path: str, root: str) -> bool:
    return path == root or path.startswith(root.rstrip(os.sep) + os.sep)


def is_relative_path(path: str) -> bool:
    """Check the spelling before normalization. A plan can refer to a sibling via '..'."""
    return (bool(path) and not path.startswith(("/", "~")) and not _SCHEME.match(path)
            and not any(ord(c) < 32 for c in path))


def is_child_path(path: str) -> bool:
    """Check a canonical relative name without visiting a file or following a link."""
    return is_relative_path(path) and all(part not in ("", ".", "..") for part in path.split("/"))


def is_pattern(path: str) -> bool:
    """Whether kirimasim takes the path of a source as a pattern (``*``, ``?``, or a name that starts with ``...``).

    It then reads the files that match, in some cases without the one of this name. No spelling prevents it.
    """
    return "*" in path or "?" in path or any(part.startswith("...") for part in path.split("/"))


def refuse_pattern(path: str, field: str) -> None:
    if is_pattern(path):
        raise ReaderError(REFUSED, "kirimasim takes this path as a pattern and would read other files", field=field,
                          pattern=path)


def same_version(before: os.stat_result, after: os.stat_result) -> bool:
    return (os.path.samestat(before, after) and before.st_size == after.st_size
            and before.st_mtime_ns == after.st_mtime_ns and before.st_ctime_ns == after.st_ctime_ns)


@dataclass(frozen=True)
class FileBytes:
    rel: str
    real: str
    data: bytes
    sha256: str
    info: os.stat_result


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

    def is_file(self, real: str) -> bool:
        return os.path.isfile(real)

    def names(self, real: str, *, limit: int) -> tuple[list[str], bool]:
        """Regular files below a directory, by name and without following a link, and whether any were left out."""
        out: list[str] = []
        seen = 0
        fd = self._open(real, directory_only=True)
        try:
            for place, directories, files, at in os.fwalk(".", dir_fd=fd, follow_symlinks=False):
                directories.sort()
                for name in files:
                    seen += 1
                    if seen > limit:
                        return sorted(out), True
                    if stat.S_ISREG(os.stat(name, dir_fd=at, follow_symlinks=False).st_mode):
                        out.append(os.path.normpath(os.path.join(place, name)))
        finally:
            os.close(fd)
        return sorted(out), False

    def is_dir(self, real: str) -> bool:
        return os.path.isdir(real)

    def same_directory(self, fd: int) -> bool:
        return os.path.samestat(self._identity, os.fstat(fd))

    def directory_identity(self, real: str) -> tuple[int, int] | None:
        """Compare existing directory spellings without traversing links or opening their contents."""
        try:
            fd = self._open(real, directory_only=True)
            try:
                info = os.fstat(fd)
                return info.st_dev, info.st_ino
            finally:
                os.close(fd)
        except OSError:
            # Missing or inaccessible attempts cannot currently supply a log.
            return None

    def matches_file(self, real: str, info: os.stat_result) -> bool:
        """Compare another directory entry without opening its file or following links."""
        directory, name = os.path.split(real)
        try:
            fd = self._open(directory, directory_only=True)
            try:
                return os.path.samestat(info, os.stat(name, dir_fd=fd, follow_symlinks=False))
            finally:
                os.close(fd)
        except OSError:
            return False

    def _open(self, real: str, *, directory_only: bool = False) -> int:
        """Open ``real`` by walking down from the root without following any link.

        ``resolve`` checked the real path, but a directory on the way may be replaced by a link
        before the file is opened. Opening each component relative to its parent, with
        ``O_NOFOLLOW``, makes such a link fail instead of leading outside the root.
        """
        nofollow = getattr(os, "O_NOFOLLOW", 0)
        directory = getattr(os, "O_DIRECTORY", 0)
        rel = os.path.relpath(real, self.real)
        # The workspace itself can be the parent of a new project, never an input file.
        parts = rel.split(os.sep)
        if (rel == os.curdir and not directory_only) or os.pardir in parts:
            raise ReaderError(REFUSED, "expected a file inside the root")
        fd = os.open(self.real, os.O_RDONLY | directory | nofollow)
        try:
            if not self.same_directory(fd):
                raise ReaderError(REFUSED, "the workspace root was replaced")
            for part in parts[:-1]:
                child = os.open(part, os.O_RDONLY | directory | nofollow, dir_fd=fd)
                os.close(fd)
                fd = child
            flags = os.O_RDONLY | nofollow | (directory if directory_only else getattr(os, "O_NONBLOCK", 0))
            return os.open(parts[-1], flags, dir_fd=fd)
        finally:
            os.close(fd)

    @contextmanager
    def _regular(self, real: str, field: str | None, missing: str,
                 maximum: int) -> Iterator[tuple[int, os.stat_result]]:
        """Open a bounded regular file through the same no-follow walk for full and partial reads."""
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
            if info.st_size > maximum:
                raise ReaderError(LIMIT_EXCEEDED, f"{rel} is larger than {maximum} bytes",
                                  path=rel, field=field, limit=maximum,
                                  retry="Check the file size limit before reopening")
            yield fd, info
        except OSError as exc:
            raise ReaderError(REFUSED, f"{rel} cannot be read: {exc.strerror}", path=rel, field=field) from None
        finally:
            os.close(fd)

    @contextmanager
    def _preview(self, real: str, field: str | None, missing: str,
                 maximum: int, check_links: LinkCheck | None = None) -> Iterator[tuple[int, os.stat_result]]:
        """Keep the descriptor open while confirming the path still names the file just read."""
        with self._regular(real, field, missing, maximum) as (fd, before):
            if check_links and before.st_nlink > 1:
                check_links(before)
            yield fd, before
            # A link can appear or its parent directory can move during the read.
            if check_links and (current := os.fstat(fd)).st_nlink > 1:
                check_links(current)
            # A rename can leave fd readable even when its bytes still match the recorded digest.
            with self._regular(real, field, missing, maximum) as (_, after):
                if not same_version(before, after):
                    raise ReaderError(STALE_REFERENCE, "file changed during preview", path=self.rel(real), field=field)

    def check_version(self, real: str, before: os.stat_result | None, *, field: str) -> None:
        """Recheck a member of a multi-file input without reading its bytes again. None means absent."""
        try:
            with self._regular(real, field, INCOMPLETE, self.max_file_bytes) as (_, after):
                if before is None or not same_version(before, after):
                    raise ReaderError(STALE_REFERENCE, f"{self.rel(real)} changed while reading results",
                                      path=self.rel(real), field=field, retryable=True)
        except ReaderError as exc:
            if before is not None or exc.code != INCOMPLETE:
                raise

    def waveform_digest(self, real: str, *, limit: int | None = None) -> str:
        """Hash a completed waveform in bounded chunks without retaining its contents."""
        with self._preview(real, "waveform", INCOMPLETE, limit or self.max_file_bytes) as (fd, info):
            if not info.st_size or info.st_nlink != 1:
                raise ReaderError(REFUSED, "expected a nonempty waveform with a single link", field="waveform")
            digest = hashlib.sha256()
            left = info.st_size
            while left:
                chunk = os.read(fd, min(left, 1 << 20))
                if not chunk:
                    raise ReaderError(STALE_REFERENCE, "waveform changed at completion", field="waveform")
                digest.update(chunk)
                left -= len(chunk)
            return digest.hexdigest()

    def read_block(self, real: str, *, offset: int, length: int, size: int,
                   check_links: LinkCheck | None = None) -> bytes:
        """A block of a previously measured file. The caller verifies the block digest."""
        with self._preview(real, None, INCOMPLETE, self.max_file_bytes, check_links) as (fd, actual):
            if actual.st_size != size:
                raise ReaderError(STALE_REFERENCE, "file size changed after opening", path=self.rel(real))
            return os.pread(fd, length, offset)

    def read_prefix(self, real: str, *, length: int, field: str, check_links: LinkCheck) -> tuple[bytes, bool]:
        """Bound a preview read while applying the normal limit to the entire file."""
        with self._preview(real, field, INCOMPLETE, self.max_file_bytes, check_links) as (fd, before):
            size = before.st_size
            count = min(size, length)
            data = os.pread(fd, count, 0)
            if len(data) != count:
                raise ReaderError(STALE_REFERENCE, "short read during preview", path=self.rel(real), field=field)
            return data, size > count

    def read(self, real: str, *, field: str | None = None, missing: str = INVALID_INPUT,
             limit: int | None = None, seen: ReadFiles | None = None, preview: bool = False,
             check_links: LinkCheck | None = None) -> FileBytes:
        """Read a regular file inside the root, once, and hash exactly the bytes read."""
        rel = self.rel(real)
        maximum = self.max_file_bytes if limit is None else min(limit, self.max_file_bytes)
        opened = (self._preview(real, field, missing, maximum, check_links) if preview or check_links
                  else self._regular(real, field, missing, maximum))
        with opened as (fd, info):
            if seen is not None:
                # Match both a replacement at the same path and other names for the open file.
                identity = info.st_dev, info.st_ino
                previous = seen.get(real) or seen.get(identity)
                if previous is not None:
                    raise ReaderError(INVALID_INPUT, f"{field or rel} refers to the same file as {previous}. "
                                      "It is read once.", path=rel, field=field, duplicateOf=previous)
                seen[real] = seen[identity] = field or rel
            chunks = []
            total = 0
            while True:
                chunk = os.read(fd, 1 << 20)
                if not chunk:
                    break
                total += len(chunk)
                if total > maximum:
                    raise ReaderError(LIMIT_EXCEEDED, f"{rel} is larger than {maximum} bytes",
                                      path=rel, field=field, limit=maximum,
                                      retry="Check the file size limit before reopening")
                chunks.append(chunk)
        data = b"".join(chunks)
        return FileBytes(rel=rel, real=real, data=data, sha256=hashlib.sha256(data).hexdigest(), info=info)
