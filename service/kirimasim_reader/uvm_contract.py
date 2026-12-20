"""Consumer of kirimasim-uvm-template's schemas/create-1.schema.json and create-json.md."""

from __future__ import annotations

import re
from typing import Any

from . import check, strictjson
from .errors import INVALID_INPUT, UNSUPPORTED_SCHEMA, ReaderError
from .paths import is_child_path

SCHEMA = "kirimasim-uvm-template.create/1"
NAME = re.compile("[a-z][a-z0-9_]*")
ENTRY_POINTS = ("readme", "specification", "guide")
ERROR_EXIT = dict.fromkeys(("INVALID_ARGUMENTS", "INVALID_PROJECT_NAME", "INVALID_COPYRIGHT", "INVALID_OUTPUT_PATH"), 2)
ERROR_EXIT.update(dict.fromkeys(("OUTPUT_ALREADY_EXISTS", "PERMISSION_DENIED", "TEMPLATE_INVALID", "TEMPLATE_CHANGED",
                                 "GENERATION_FAILED", "VALIDATION_FAILED", "GIT_INIT_FAILED", "INTERRUPTED"), 1))
ERROR_EXIT["TOOL_MISSING"] = 3
Record = dict[str, Any]


def require(ok: object, field: str) -> None:
    if not ok:
        raise ReaderError(INVALID_INPUT, "invalid create response", field=field)


def safe_relative(value: str) -> bool:
    return (is_child_path(value) and value.isprintable() and ":" not in value and "\\" not in value
            and ".git" not in value.lower().split("/"))


def _notes(doc: Record, key: str) -> list[Record]:
    notes = []
    for item in check.array(doc, key):
        note = check.obj(item, key)
        # New codes are allowed within version 1. Never use a message to control execution.
        notes.append({"code": check.text(note, "code"), "message": check.text(note, "message")})
    return notes


def answer(data: bytes, exit_code: int, expected: str) -> Record:
    """Return only validated fields used by the UI. Unknown members have no effect."""
    doc = check.obj(strictjson.loads(data), "")
    schema = check.text(doc, "schema")
    if schema != SCHEMA:
        raise ReaderError(UNSUPPORTED_SCHEMA, "unsupported create schema", schema=schema[:128])
    status = check.text(doc, "status")
    project = check.obj(doc.get("project"), "project")
    template = check.obj(doc.get("template"), "template")
    warnings, errors = _notes(doc, "warnings"), _notes(doc, "errors")
    result = {"status": status, "warnings": warnings, "errors": errors}
    if status == "error":
        require(errors and exit_code in (1, 2, 3) and ERROR_EXIT.get(errors[0]["code"], exit_code) == exit_code, "exit")
        for obj, keys in ((project, ("name", "output")), (template, ("name", "revision"))):
            for key in keys:
                value = check.member(obj, key)
                require(value is None or isinstance(value, str), key)
        return result

    require(exit_code == 0 and not errors and status == expected and status in ("preview", "created"), "status")
    name, output = check.text(project, "name"), check.text(project, "output")
    require(NAME.fullmatch(name) and output.startswith("/"), "project")
    revision = check.text(template, "revision")
    require(re.fullmatch("[0-9a-f]{40}|[0-9a-f]{64}", revision), "revision")
    plan = check.text(doc, "planId")
    require(re.fullmatch("sha256:[0-9a-f]{64}", plan), "planId")
    summary = check.obj(doc.get("summary"), "summary")
    files, dirs = check.integer(summary, "files"), check.integer(summary, "directories")
    require(1 <= files < 2**53 and 0 <= dirs < 2**53, "summary")
    points = check.obj(doc.get("entryPoints"), "entryPoints")
    entries = {key: check.text(points, key) for key in ENTRY_POINTS}
    require(all(safe_relative(path) for path in entries.values()), "entryPoints")
    require(entries["specification"].lower().endswith(".docx"), "entryPoints.specification")
    if "files" in doc:
        items = check.array(doc, "files")
        require(items, "files")
        for item in items:
            file = check.obj(item, "files")
            require(safe_relative(check.text(file, "path")) and
                    file.get("origin") in ("copied", "relinked", "generated"), "files")
    return {**result, "project": {"name": name, "output": output}, "planId": plan,
            "template": {"name": check.text(template, "name"), "revision": revision},
            "summary": {"files": files, "directories": dirs}, "entryPoints": entries}
