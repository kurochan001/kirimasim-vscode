"""The circuit of a SPICE netlist, as ``kirimaspice inspect`` reports it (SPICE-01).

One inspection per connection. The program solves nothing and writes no file, and nothing is
kept in ``runs/``. The netlist is never read here for its meaning: only the answer of the
program is checked, and only its known fields are passed on.
"""

from __future__ import annotations

import hashlib
import math
import os
import secrets
import signal
import subprocess
import tempfile
from collections.abc import Callable
from typing import Any

from . import check, records, strictjson
from .errors import INVALID_INPUT, LIMIT_EXCEEDED, REFUSED, STALE_REFERENCE, UNAVAILABLE, UNSUPPORTED_SCHEMA, ReaderError
from .execution import LaunchInputs, monitor_process, resolve_executable
from .paths import Root

SCHEMA = "kirimaspice.inspect/1"
TIME_LIMIT = 60
Record = dict[str, Any]


def _bad(field: str, message: str) -> ReaderError:
    return ReaderError(INVALID_INPUT, f"{field} {message}", field=field)


class Circuit:
    """Check the document of ``inspect`` field by field. New fields may join it and are left out."""

    def __init__(self, doc: Any, netlist: str, root: Root, libraries: list[str]) -> None:
        self.doc = check.obj(doc, "")
        self.netlist = netlist
        self.root = root
        self.libraries = [os.path.realpath(path) for path in libraries]

    def read(self) -> Record:
        doc = self.doc
        schema = check.text(doc, "schema")
        if schema != SCHEMA:
            raise ReaderError(UNSUPPORTED_SCHEMA, f"{schema} is not supported", field="schema", supported=[SCHEMA])
        tool = check.obj(check.member(doc, "tool"), "tool")
        files = [self.file(item, f"files[{i}]") for i, item in enumerate(check.array(doc, "files"))]
        if not files or files[0].get("rel") != self.netlist:
            raise _bad("files[0]", "is not the selected netlist")
        out: Record = {"version": check.text(tool, "version", "tool"), "files": files}
        self.file_count = len(files)
        if "error" in doc:
            error = check.obj(doc["error"], "error")
            out["error"] = {"message": check.text(error, "message", "error")}
            if error.get("location") is not None:
                out["error"]["location"] = self.place(error["location"], "error.location", column=False)
            return out
        circuits = check.array(doc, "circuits")
        self.circuit_count = len(circuits)
        if not circuits:
            raise _bad("circuits", "has no top level")
        out["circuits"] = [self.circuit(item, f"circuits[{i}]") for i, item in enumerate(circuits)]
        out["instances"] = self.instances(out["circuits"])
        out["supplies"] = [self.supply(item, f"supplies[{i}]") for i, item in enumerate(check.array(doc, "supplies"))]
        out["globals"] = check.strings(doc, "globals")
        return out

    def file(self, value: Any, field: str) -> Record:
        """Where a file lies decides whether it may be opened. The others are only named."""
        item = check.obj(value, field)
        path = check.text(item, "path", field)
        out = {"path": path, "sha256": check.digest(item, "sha256", field)}
        if not os.path.isabs(path):
            raise _bad(f"{field}.path", "is not absolute")
        real = os.path.realpath(path)
        rel = self.root.rel(real)
        if rel != os.pardir and not rel.startswith(os.pardir + "/"):
            out["rel"] = out["path"] = rel
        elif any(real.startswith(folder.rstrip(os.sep) + os.sep) for folder in self.libraries):
            out["library"] = real
        return out

    def place(self, value: Any, field: str, *, column: bool = True) -> Record | None:
        if value is None:
            return None
        item = check.obj(value, field)
        out = {key: check.integer(item, key, field) for key in ("file", "line", *(["column"] if column else []))}
        if not 0 <= out["file"] < self.file_count:
            raise _bad(f"{field}.file", "names no file")
        if out["line"] < 1 or out.get("column", 1) < 1 or max(out.values()) >= 2**31:
            raise _bad(field, "is no place in a file")
        return out

    def word(self, value: Any, field: str, *, empty: bool = False) -> Record:
        item = check.obj(value, field)
        return {"name": check.text(item, "name", field, empty=empty),
                "location": self.place(check.member(item, "location", field), f"{field}.location")}

    def circuit(self, value: Any, field: str) -> Record:
        item = check.obj(value, field)
        out = {"name": check.text(item, "name", field, empty=True), "ports": check.strings(item, "ports", field),
               "elements": [self.element(e, f"{field}.elements[{i}]")
                            for i, e in enumerate(check.array(item, "elements", field))]}
        if item.get("location") is not None:
            out["location"] = self.place(item["location"], f"{field}.location", column="column" in item["location"])
        # Releases up to 0.0.4 have neither these ends nor the models. A netlist can be edited only with them.
        self.end(item, out, field)
        if "models" in item:
            out["models"] = [self.model(m, f"{field}.models[{i}]") for i, m in enumerate(check.array(item, "models", field))]
        return out

    def end(self, item: Record, out: Record, field: str) -> None:
        if "end" in item:
            out["end"] = self.place(item["end"], f"{field}.end")

    def model(self, value: Any, field: str) -> Record:
        item = check.obj(value, field)
        out = {**self.word(item, field), "kind": check.text(item, "kind", field)}
        self.end(item, out, field)
        return out

    def element(self, value: Any, field: str) -> Record:
        item = check.obj(value, field)
        out = {**self.word(item, field), "kind": check.text(item, "kind", field), "terminals": []}
        for i, terminal in enumerate(check.array(item, "terminals", field)):
            place = f"{field}.terminals[{i}]"
            out["terminals"].append({**self.word(terminal, place), "net": check.text(terminal, "net", place)})
        if "elements" in item:
            out["elements"] = [self.word(e, f"{field}.elements[{i}]")
                               for i, e in enumerate(check.array(item, "elements", field))]
        if "model" in item:
            out["model"] = self.word(item["model"], f"{field}.model")
        if "value" in item:
            place = f"{field}.value"
            text = check.obj(item["value"], place)
            out["value"] = {"text": check.text(text, "text", place, empty=True),
                            **{key: self.place(check.member(text, key, place), f"{place}.{key}")
                               for key in ("location", "end")}}
        if "circuit" in item:
            out["circuit"] = self.number(item, field)
        self.end(item, out, field)
        return out

    def number(self, item: Record, field: str) -> int:
        number = check.integer(item, "circuit", field)
        if not 0 < number < self.circuit_count:
            raise _bad(f"{field}.circuit", "names no subcircuit")
        return number

    def instances(self, circuits: list[Record]) -> list[Record]:
        out = []
        seen = set()
        for i, value in enumerate(check.array(self.doc, "instances")):
            field = f"instances[{i}]"
            item = check.obj(value, field)
            path = check.text(item, "path", field)
            number = self.number(item, field)
            nets = check.strings(item, "nets", field)
            if path in seen:
                raise _bad(f"{field}.path", "is not unique")
            if len(nets) != len(circuits[number]["ports"]):
                raise _bad(f"{field}.nets", "does not match the ports")
            seen.add(path)
            out.append({"path": path, "circuit": number, "nets": nets})
        return out

    @staticmethod
    def supply(value: Any, field: str) -> Record:
        item = check.obj(value, field)
        volts = check.member(item, "volts", field)
        if isinstance(volts, bool) or not isinstance(volts, (int, float)) or not math.isfinite(volts):
            raise check.wrong_type(f"{field}.volts", "a number", volts)
        return {"net": check.text(item, "net", field), "source": check.text(item, "source", field), "volts": volts}


class Inspector:
    def __init__(self, root: Root, configured: str, libraries: list[str], *, max_json_depth: int = 64) -> None:
        self.inputs = LaunchInputs(root)
        self.configured = configured
        self.libraries = libraries
        self.max_json_depth = max_json_depth
        self.pending: Record | None = None
        self.answer: tuple[Record, bytes, str] | None = None
        self.child = self.channel = None  # For viewer.Requests, which serves a window too.
        self.abandoned: Callable[[], bool] = lambda: False

    def preview(self, params: Record) -> Record:
        """What would run. The extension asks before the first inspection with a program."""
        if params.keys() != {"path"}:
            raise ReaderError(INVALID_INPUT, "expected a single netlist path")
        if any(not os.path.isabs(path) for path in self.libraries):
            raise ReaderError(INVALID_INPUT, "configure absolute paths of library folders", field="libraries")
        self.pending = self.answer = None
        root = self.inputs.root
        path = check.text(params, "path")
        real = root.resolve(path, field="path")
        if root.rel(real) != path:
            raise ReaderError(REFUSED, "select the netlist itself, not a link to it", field="path")
        if not root.is_file(real):
            raise ReaderError(INVALID_INPUT, f"{path} is not a file", path=path, field="path")
        binary, digest = resolve_executable(self.inputs, self.configured, "kirimaspice")
        self.pending = {"token": secrets.token_hex(16), "path": path, "executable": binary, "executableSha256": digest}
        return dict(self.pending)

    def inspect(self, params: Record) -> Record:
        """With ``text`` the program reads that in place of the file: what an editor holds, or what an edit would give."""
        plan, self.pending = self.pending, None
        if not plan or params.keys() - {"text"} != {"token"} or params["token"] != plan["token"]:
            raise ReaderError(STALE_REFERENCE, "preview the netlist first")
        text = check.text(params, "text", empty=True).encode() if "text" in params else None
        root = self.inputs.root
        real = root.resolve(plan["path"], field="path")
        binary, digest = resolve_executable(self.inputs, self.configured, "kirimaspice")
        if (binary, digest) != (plan["executable"], plan["executableSha256"]) or not self.inputs.tools_current():
            raise ReaderError(STALE_REFERENCE, "kirimaspice changed after preview", field="executable")
        output = self._run(binary, real, text)
        try:
            doc = strictjson.loads(output, max_depth=self.max_json_depth)
        except ReaderError as exc:
            raise ReaderError(exc.code, f"the answer of kirimaspice: {exc.message}") from None
        circuit = Circuit(doc, plan["path"], root, self.libraries).read()
        data = strictjson.dumps(circuit).encode()
        self.answer = plan, data, hashlib.sha256(data).hexdigest()
        return self._block(0)

    def _run(self, binary: str, real: str, text: bytes | None = None) -> bytes:
        output = bytearray()
        limit = self.inputs.root.max_file_bytes

        def receive(is_error: bool, data: bytes) -> None:
            # Messages can quote the netlist (ENV-09). The document has the one that matters.
            if not is_error and len(output) <= limit:
                output.extend(data)

        def stop(expired: bool) -> str | None:
            return "timeout" if expired else "limit" if len(output) > limit else "requested" if self.abandoned() else None

        # A file without a name takes the text, so that no pipe can fill up while the program writes.
        with tempfile.TemporaryFile() if text is not None else open(os.devnull, "rb") as source:
            if text is not None:
                source.write(text)
                source.seek(0)
            try:
                process = subprocess.Popen([binary, "inspect", "--format=json", *(["--stdin"] if text is not None else []), real],
                                           cwd=os.path.dirname(real), shell=False, stdin=source, stdout=subprocess.PIPE,
                                           stderr=subprocess.PIPE, start_new_session=True)
            except OSError:
                raise ReaderError(UNAVAILABLE, "kirimaspice cannot be started", field="executable") from None
        try:
            end = monitor_process(process, stop, TIME_LIMIT, receive)
        except OSError:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except OSError:
                pass
            raise ReaderError(UNAVAILABLE, "kirimaspice cannot be watched", field="executable") from None
        finally:
            process.stdout.close()
            process.stderr.close()
        if end["stopReason"] == "timeout":
            raise ReaderError(UNAVAILABLE, f"kirimaspice took longer than {TIME_LIMIT} seconds and was stopped", field="time")
        if end["stopReason"] == "limit" or len(output) > limit:
            raise ReaderError(LIMIT_EXCEEDED, f"the answer of kirimaspice is larger than {limit} bytes", limit=limit,
                              retry="Check kirimasim.maxFileMegabytes")
        if end["state"] != "finished" or end["exitCode"] not in (0, 2) or not output:
            # Releases up to 0.0.3 have no such command. They refuse its option with exit code 2.
            field = "inspect" if end["exitCode"] == 2 and not output else "exitCode"
            raise ReaderError(UNAVAILABLE, f"kirimaspice gave no circuit (exit code {end['exitCode']})", field=field)
        return bytes(output)

    def read(self, params: Record) -> Record:
        if not self.answer or params.keys() != {"token", "offset"} or params["token"] != self.answer[0]["token"]:
            raise ReaderError(STALE_REFERENCE, "inspect the netlist first")
        return self._block(records.block_offset(params, len(self.answer[1])))

    def _block(self, offset: int) -> Record:
        plan, data, digest = self.answer
        return {"runId": plan["token"], "itemId": plan["path"],
                "document": records.encode_block(plan["path"], len(data), digest, offset, data[offset:offset + records.BLOCK])}

    def close(self) -> None:
        self.answer = None
