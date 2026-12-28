"""A batch run of kirimaspice (RUN-01, SPICE-05): what is started, and which files belong to it.

The run starts in its own directory. There the ``write`` commands of a netlist cannot replace a file of the
workspace: kirimaspice refuses to write outside the folder where it was started. Before and after the run
the program names the files that it reads, with their hashes. Nothing here reads a netlist for its meaning.
"""

from __future__ import annotations

import os
import re
import subprocess
from collections.abc import Callable
from typing import Any

from . import check, spice_control, strictjson
from .errors import INVALID_INPUT, REFUSED, ReaderError
from .paths import FileBytes, Root
from .records import SPICE_CONTROL, SPICE_WAVES, spice_arguments

INSPECT_SCHEMA = "kirimaspice.inspect/1"
INSPECT_SECONDS = 60
HELP_SECONDS = 10
MOST_FILES = 1000
WAVE_LIMIT = 4 << 30  # Of the waveform panel
Record = dict[str, Any]


def prepare(root: Root, params: Record, output: str, *, read: Callable[..., FileBytes]) -> Record:
    path = check.text(params, "netlist")
    real = root.resolve(path, field="netlist")
    if root.rel(real) != path or any(ord(c) < 32 for c in path):
        raise ReaderError(REFUSED, "select the netlist itself, not a link to it", field="netlist")
    if not root.is_file(real):
        raise ReaderError(INVALID_INPUT, f"{path} is not a file", path=path, field="netlist")
    given = {"set": spice_control.settings_of(params["set"], "set")} if "set" in params else {}
    return {"netlist": path, "sources": {path: read(real, field="netlist").sha256}, **given, "args": spice_arguments(path, given=given.get("set")),
            "result": output + "/waves.raw", "cwd": os.path.join(root.real, output)}


def _ask(plan: Record, args: list[str], limit: int, seconds: int, stopped: Callable[[], bool], watch: Callable[..., Record]) -> bytes | None:
    """What the program writes to its standard output for a question that solves nothing."""
    output = bytearray()

    def receive(is_error: bool, data: bytes) -> None:
        if not is_error and len(output) <= limit:
            output.extend(data)

    def stop(expired: bool) -> str | None:
        return "timeout" if expired or len(output) > limit else "requested" if stopped() else None

    try:
        process = subprocess.Popen([plan["executable"], *args], cwd=plan["cwd"], shell=False, stdin=subprocess.DEVNULL,
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
    except OSError:
        return None
    with process.stdout, process.stderr:
        end = watch(process, stop, min(seconds, plan["timeoutSeconds"]), receive)
    return bytes(output) if end["state"] == "finished" else None


def controllable(plan: Record, stopped: Callable[[], bool], watch: Callable[..., Record]) -> bool:
    """Whether the program takes requests while it runs, and the values that this run gives. Releases up to 0.0.4 know neither option."""
    usage = _ask(plan, ["--help"], 1 << 20, HELP_SECONDS, stopped, watch) or b""
    return all(re.search(rb"^\s*" + option + rb"\s", usage, re.MULTILINE) for option in (rb"--control stdio", *[rb"--set NAME=VALUE"] * ("set" in plan)))


def uncontrolled(args: list[str]) -> list[str]:
    return [arg for arg in args if arg != SPICE_CONTROL]


def inputs(root: Root, plan: Record, stopped: Callable[[], bool], watch: Callable[..., Record]) -> Record:
    """The version of the program and the files that it reads, or nothing if it does not say.

    Releases up to 0.0.3 have no ``inspect``. The simulation then still runs, without a link to the schematic.
    """
    output = _ask(plan, ["inspect", "--format=json", os.path.join(root.real, plan["netlist"])], root.max_file_bytes,
                  INSPECT_SECONDS, stopped, watch)
    if output is None:
        return {}
    try:
        doc = check.obj(strictjson.loads(output), "")
        if doc.get("schema") != INSPECT_SCHEMA:
            return {}
        files = {}
        for i, value in enumerate(check.array(doc, "files")):
            item = check.obj(value, f"files[{i}]")
            path = check.text(item, "path")
            if not os.path.isabs(path):
                return {}
            rel = root.rel(os.path.realpath(path))
            files[path if rel == os.pardir or rel.startswith(os.pardir + "/") else rel] = check.digest(item, "sha256")
        version = check.text(check.obj(doc.get("tool"), "tool"), "version")[:128]
        return {"version": version, **({"inputFiles": files} if 0 < len(files) <= MOST_FILES else {})}
    except ReaderError:
        return {}


def waves(root: Root, plan: Record) -> dict[str, str]:
    """The waveform files in the directory of the run, with their hashes. Others that a netlist writes are not listed."""
    directory = os.path.join(root.real, plan["output"])
    found = {}
    for name in root.names(directory, limit=10 * MOST_FILES)[0]:
        if SPICE_WAVES.fullmatch(name) and len(found) < 100:
            try:
                found[name] = root.waveform_digest(os.path.join(directory, name), limit=WAVE_LIMIT)
            except ReaderError:
                pass  # An empty file, for example. The logs remain.
    return found
