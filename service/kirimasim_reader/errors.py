"""Error codes of IPC-01 (interfaces section 4)."""

from __future__ import annotations

from typing import Any

INVALID_INPUT = "INVALID_INPUT"
UNSUPPORTED_SCHEMA = "UNSUPPORTED_SCHEMA"
UNSUPPORTED_PROTOCOL = "UNSUPPORTED_PROTOCOL"
INCOMPLETE = "INCOMPLETE"
INTEGRITY_ERROR = "INTEGRITY_ERROR"
UNRESOLVED_SOURCE = "UNRESOLVED_SOURCE"
STALE_REFERENCE = "STALE_REFERENCE"
LIMIT_EXCEEDED = "LIMIT_EXCEEDED"
UNAVAILABLE = "UNAVAILABLE"
REFUSED = "REFUSED"


class ReaderError(Exception):
    """An error that is sent to the extension as the ``error`` of a response.

    ``path`` is relative to the root and ``field`` names the place at fault, such as
    ``properties[0].sample``, so that the view can say which input was quarantined.
    """

    def __init__(
        self,
        code: str,
        message: str,
        *,
        retryable: bool = False,
        path: str | None = None,
        field: str | None = None,
        **extra: Any,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.retryable = retryable
        self.path = path
        self.field = field
        self.extra = extra

    def to_json(self) -> dict[str, Any]:
        out: dict[str, Any] = {"code": self.code, "message": self.message, "retryable": self.retryable}
        if self.path is not None:
            out["path"] = self.path
        if self.field is not None:
            out["field"] = self.field
        out.update(self.extra)
        return out

    def at(self, path: str) -> "ReaderError":
        """Attach the input file, when the reader of the contents did not know it."""
        if self.path is None:
            self.path = path
        return self
