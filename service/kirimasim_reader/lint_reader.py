"""P1. Verify kirima-lint.report/1 against a separate run selection (docs/EDITOR.md)."""

from __future__ import annotations

from collections import Counter
from datetime import date, datetime, timezone
import hashlib
from itertools import chain
import json
import os
import posixpath
from pathlib import Path
import re
from typing import Any

from . import check as c, strictjson
from .errors import INCOMPLETE, INVALID_INPUT, LIMIT_EXCEEDED, REFUSED, STALE_REFERENCE, UNSUPPORTED_SCHEMA, ReaderError
from .model import Item, Opened, Source
from .paths import FileBytes, Root, is_child_path

Record = dict[str, Any]
SCHEMA = "kirima-lint.report/1"
MAX_INPUTS = 256
MAX_FINDINGS = 2000
MAX_CANDIDATES = 4096
MAX_BYTES = 64 * 1024 * 1024
IDENTITY = ("tool", "profile", "configuration")


def _require(ok: bool, field: str) -> None:
    if not ok:
        raise ReaderError(INVALID_INPUT, f"invalid lint field {field}", field=field)


def _choice(doc: Record, key: str, allowed: tuple[str, ...]) -> str:
    value = c.text(doc, key)
    _require(value in allowed, key)
    return value


def _identity(doc: Record) -> str:
    """Hash the compact, sorted UTF-8 JSON of the effective settings. Array order is significant."""
    _choice(doc, "profile", ("rtl", "tb", "mixed"))
    tool = c.obj(c.member(doc, "tool"), "tool")
    for key in ("version", "ruleset"):
        c.text(tool, key, "tool")
    _require(bool(re.fullmatch("[a-f0-9]{40}", c.text(tool, "slangRevision", "tool"))), "tool.slangRevision")
    config = c.obj(c.member(doc, "configuration"), "configuration")
    for key in ("sources", "defines", "includeDirs", "externalDirs", "parameters", "timeOrder", "optionalChecks", "tidy"):
        c.strings(config, key, "configuration")
    for key in ("top", "standard", "timescale", "synthesis"):
        c.text(config, key, "configuration", empty=True)
    c.boolean(config, "singleUnit", "configuration")
    for field in ("sourceAliases", "directoryAliases"):
        if field in config:
            raise ReaderError(REFUSED, "lint aliases are not followed", field="configuration." + field)
    if "roleDirs" in config:
        dirs = c.obj(config["roleDirs"], "roleDirs")
        _require(all(v in ("rtl", "tb", "shared") for v in dirs.values()), "roleDirs")
    data = json.dumps({k: doc[k] for k in IDENTITY}, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    return hashlib.sha256(data.encode()).hexdigest()


def _path(name: str) -> str:
    if len(name) > 4096:
        raise ReaderError(REFUSED, "lint path too long", field="path")
    while name.startswith("./"):
        name = name[2:]
    if not is_child_path(name) or "\\" in name:
        raise ReaderError(REFUSED, "expected a workspace-relative lint input", field="path")
    return name


def _inputs(doc: Record) -> tuple[dict[str, str], dict[str, str]]:
    files: dict[str, str] = {}
    policy: dict[str, str] = {}
    for raw in c.array(doc, "inputs"):
        item = c.obj(raw, "inputs")
        if doc["profile"] == "mixed" or "role" in item:
            _choice(item, "role", ("rtl", "tb", "shared", "external", "unclassified"))
        name = _path(c.text(item, "path"))
        _require(name not in files, "inputs")
        files[name] = c.digest(item, "sha256")
    config = doc["configuration"]
    _require(bool(files) and bool(config["sources"]), "inputs")
    for source in config["sources"]:
        _require(_path(source) in files, "configuration.sources")
    if "policyFiles" in config:
        records = c.obj(config["policyFiles"], "policyFiles")
        _require(bool(records) and records.keys() <= {"baseline", "waivers"}, "policyFiles")
        for raw in records.values():
            item = c.obj(raw, "policyFiles")
            name = _path(c.text(item, "path"))
            _require(name not in files and name not in policy, "policyFiles")
            policy[name] = c.digest(item, "sha256")
    for entry in c.array(doc, "setupFiles", optional=True) or []:
        item = c.obj(entry, "setupFiles")
        name = _path(c.text(item, "path"))
        _require(name not in files and name not in policy, "setupFiles")
        policy[name] = c.digest(item, "sha256")
    if len(files) + len(policy) > MAX_INPUTS:
        raise ReaderError(LIMIT_EXCEEDED, "too many lint inputs", field="inputs", limit=MAX_INPUTS)
    return files, policy


def _classify(root: Root, doc: Record, findings: list[Record]) -> tuple[set[str], set[str]]:
    """Recheck the mixed profile against the selected directories before exposing any links."""
    config = doc["configuration"]
    roles = config.get("roleDirs", {})
    if len(roles) + len(config["externalDirs"]) > MAX_CANDIDATES:
        raise ReaderError(LIMIT_EXCEEDED, "too many classification directories", field="configuration", limit=MAX_CANDIDATES)

    def directory(name: str) -> str:
        # Permit the workspace root, an initial ./ and a trailing slash without following aliases.
        if not name or name.startswith("/") or len(name) > 4096:
            raise ReaderError(REFUSED, "expected a workspace directory", field="configuration")
        relative = name.rstrip("/")
        path = "." if relative == "." else _path(relative)
        if root.directory_identity(os.path.join(root.real, path)) is None:
            raise ReaderError(REFUSED, "cannot verify a lint directory", path=path)
        return path

    by_directory = {directory(name): role for name, role in roles.items()}
    _require(len(by_directory) == len(roles), "roleDirs")
    excluded = {directory(name) for name in config["externalDirs"]}
    external: set[str] = set()
    testbenches: set[str] = set()
    inputs: dict[str, str | None] = {}
    # Older selections may list mixed roles without their directories. Do not offer previews in that case.
    mixed = doc["profile"] == "mixed" and "roleDirs" in config
    for entry in doc["inputs"]:
        name = _path(entry["path"])
        parents = [p.as_posix() for p in Path(name).parents] if excluded or mixed else []
        role = entry.get("role")
        inputs[name] = role
        outside = not excluded.isdisjoint(parents)
        if outside or role == "external":
            external.add(name)
        if mixed:
            nearest = next((by_directory[p] for p in parents if p in by_directory), "unclassified")
            if role != ("external" if outside else nearest):
                raise c.inconsistent("inputs.role", "lint input differs from its classification directory")

        if name in external:
            continue
        if (mixed and role == "tb") or (doc["profile"] == "tb" and role in (None, "tb")):
            testbenches.add(name)

    if not mixed:
        return external, testbenches
    for finding in findings:
        loc = finding["location"]
        if not loc or "unmappedReason" in loc:
            continue
        try:
            name = _path(loc["path"])
        except ReaderError:
            continue  # Retain the reported coordinates without a link.
        if name not in inputs:
            continue
        scope = "external" if name in external else "project"
        if finding.get("role") != inputs[name] or finding["scope"] != scope:
            raise c.inconsistent("findings.role", "lint finding differs from the selected input role or scope")
    return external, testbenches


def _header(directory: str, name: str) -> str:
    """Accept ../ at the beginning of a header name only while it stays within the root."""
    if (not name or max(len(name), len(directory)) > 4096 or name.startswith(("/", "~")) or directory.startswith(("/", "~"))
            or any(c in name or c in directory for c in "*?[]\\:") or ".." in directory.split("/")):
        raise ReaderError(REFUSED, "expected literal workspace include paths", field="includes")
    base = posixpath.normpath(directory)
    while name.startswith(("../", "./")):
        if name.startswith("../"):
            if base in ("", "."):
                raise ReaderError(REFUSED, "include leaves the workspace", field="includes")
            base = posixpath.dirname(base)
            name = name[3:]
        else:
            name = name[2:]
    return _path(posixpath.join(base, _path(name)))


def _include_search(doc: Record) -> tuple[str, ...]:
    """Follow recorded include edges. Every earlier candidate must remain absent."""
    config = doc["configuration"]
    nodes = {_path(f["path"]): f for f in doc["inputs"]}
    pending = [_path(name) for name in config["sources"]]
    reached: set[str] = set()
    missing: set[str] = set()
    probes = 0
    while pending:
        source = pending.pop()
        if source in reached:
            continue
        reached.add(source)
        record = nodes[source]
        edges = c.array(record, "includes", optional=True)
        if edges is None:
            continue
        _require(bool(edges), "includes")
        names = set()
        directory = posixpath.dirname(source)
        for raw in edges:
            link = c.obj(raw, "includes")
            if "system" in link and c.boolean(link, "system"):
                raise ReaderError(REFUSED, "cannot verify system headers", field="includes")
            target = _path(c.text(link, "path"))
            name = c.text(link, "name")
            _require(target in nodes and name not in names, "includes")
            names.add(name)
            for base in chain((directory,), config["includeDirs"]):
                probes += 1
                if probes > MAX_CANDIDATES:
                    raise ReaderError(LIMIT_EXCEEDED, "too many include candidates", field="includes", limit=MAX_CANDIDATES)
                candidate = _header(base, name)
                if candidate == target:
                    break
                missing.add(candidate)
            else:
                raise c.inconsistent("includes", "include target is not on the recorded search path")
            pending.append(target)
    if reached != nodes.keys():
        raise ReaderError(INCOMPLETE, "missing lint include provenance", field="inputs")
    return tuple(sorted(missing))


def _status(doc: Record) -> None:
    code = c.integer(doc, "exitCode")
    _require(code in range(4) and c.text(doc, "gate") == ("pass", "fail", "incomplete", "incomplete")[code], "gate")
    _require(c.boolean(doc, "complete") == (code < 2), "complete")
    _require(not c.boolean(doc, "clean") or (code == 0 and not c.array(doc, "findings")), "clean")
    checks = c.obj(c.member(doc, "checks"), "checks")
    _require(checks.keys() >= {"compilation", "analysis", "rules"}, "checks")
    _require(all(v in ("complete", "failed", "skipped", "disabled") for v in checks.values()), "checks")
    if code >= 2:
        raise ReaderError(INCOMPLETE, "lint did not complete", field="checks")


def _outcome(doc: Record, items: list[Item]) -> None:
    mixed = doc["profile"] == "mixed"
    common_only = mixed and not any(f["role"] in ("rtl", "tb") for f in doc["inputs"])
    required = {"compilation": "complete", "analysis": "complete", "rules": "disabled" if common_only else "complete"}
    for key in ("timeOrder", "tidy"):
        required[key] = "complete" if doc["configuration"][key] else "disabled"
    if any(doc["checks"].get(k) != v for k, v in required.items()):
        raise ReaderError(INCOMPLETE, "lint checks differ from the selected profile", field="checks")
    counts = c.obj(c.member(doc, "counts"), "counts")
    for scope in ("project", "external"):
        _require(c.integer(counts, scope) == sum(i.row["scope"] == scope for i in items), "counts")
    failed = any(i.row["status"] == "new" and i.row["severity"] != "advice" for i in items)
    _require(doc["clean"] == (not items) and doc["exitCode"] == int(failed), "gate")


Policy = dict[tuple[str, str], Record]


def _read_policy(kind: str, data: bytes, depth: int, entries: Policy) -> None:
    doc = c.obj(strictjson.loads(data, max_depth=depth), kind)
    _require(set(doc) == {"schema", "entries"} and c.text(doc, "schema") == f"kirima-lint.{kind}/1", "policyFiles")
    fields = {"ruleId", "fingerprint"}
    if kind == "waivers":
        fields.update(("expires", "reason", "reviewer"))
    for raw in c.array(doc, "entries"):
        entry = c.obj(raw, "entries")
        _require(set(entry) == fields and all(c.text(entry, k).strip() for k in fields), "entries")
        key = (entry["ruleId"], entry["fingerprint"])
        # The baseline and waivers share one namespace. Even unused entries must be unambiguous.
        _require(key not in entries and bool(re.fullmatch("[0-9a-f]{32}", key[1])), "entries")
        if kind == "waivers":
            try:
                expiry = date.fromisoformat(entry["expires"])
            except ValueError:
                raise ReaderError(INVALID_INPUT, "invalid waiver expiry", field="expires") from None
            _require(expiry.isoformat() == entry["expires"], "expires")
        entries[key] = entry


def _today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def expired_waiver(opened: Opened) -> str | None:
    if opened.lint_waiver and opened.lint_waiver[1] < _today():
        return opened.lint_waiver[0]
    return None


def _check_policy(entries: Policy, findings: list[Record]) -> dict[str, int]:
    """Only a unique rule and fingerprint pair can inherit a review decision."""
    counts = Counter((f["ruleId"], f["fingerprint"]) for f in findings if "fingerprint" in f)
    today = _today()
    for finding in findings:
        status = finding["status"]
        _require(status == "waived" or "waiver" not in finding, "waiver")
        key = (finding["ruleId"], finding.get("fingerprint", ""))
        entry = entries.get(key) if counts[key] == 1 else None
        expected = "new"
        if entry is not None:
            if "expires" not in entry:
                expected = "known-debt"
            elif entry["expires"] >= today:
                expected = "waived"
            elif status == "waived" and finding["waiver"] == entry:
                raise ReaderError(STALE_REFERENCE, "a lint waiver expired", field="expires")
        _require(status == expected, "status")
        if status == "waived":
            _require(entry == finding["waiver"], "waiver")

    # A clean report can still leave policy entries unmatched. These categories can overlap.
    notes = {"ambiguous": sum(n > 1 for n in counts.values()), "unmatched": 0, "unused": 0, "expired": 0}
    for key, entry in entries.items():
        if key not in counts:
            notes["unused" if "expires" in entry else "unmatched"] += 1
        if "expires" in entry and entry["expires"] < today:
            notes["expired"] += 1
    return notes


def _location(raw: Any) -> Record | None:
    if raw is None:
        return None
    loc = c.obj(raw, "location")
    out = {"path": c.text(loc, "path")}
    keys = ["line", "column"]
    if "unmappedReason" in loc:
        out["unmappedReason"] = _choice(loc, "unmappedReason", ("macro", "untracked", "no-range"))
        _require("endLine" not in loc and "endColumn" not in loc, "location")
    else:
        keys += ["endLine", "endColumn"]
    for key in keys:
        n = c.integer(loc, key, "location")
        _require(0 < n <= 2**53 - 1, "location." + key)
        out[key] = n
    return out


def _comparison(doc: Record) -> Record | None:
    """No report-supplied code, commands or explanations pass to the editor as a fix."""
    if (doc["ruleId"] != "KL-TB-001" or doc["origin"] != "kirima-lint" or doc["status"] != "new"
            or doc["severity"] != "warning" or doc.get("role", "tb") != "tb"
            or doc["scope"] != "project" or doc["evidence"].get("operator") != "!="
            or doc["evidence"].get("fourState") is not True):
        return None
    choices = doc.get("remedies")
    if not isinstance(choices, list) or not 0 < len(choices) <= 2 or not all(isinstance(item, dict) for item in choices):
        return None
    original = choices[0].get("original")
    if not isinstance(original, str):
        return None
    name = r"([A-Za-z_][A-Za-z0-9_$]*)"
    pair = re.fullmatch(name + r"[ \t]*!=[ \t]*" + name, original)
    if not pair or pair[1] == pair[2]:
        return None
    lhs, rhs = pair.groups()
    unequal = f"{lhs} !== {rhs}"
    expected = {"reject-unknown": f"$isunknown({{{lhs}, {rhs}}}) || ({unequal})", "match-unknown": unequal}
    intents = []
    for choice in choices:
        key = choice.get("id")
        if (not isinstance(key, str) or key not in expected or key in intents or choice.get("original") != original
                or choice.get("replacement") != expected[key]):
            return None
        intents.append(key)
    return {"intents": intents, "originalSha256": hashlib.sha256(original.encode()).hexdigest()}


def _finding(raw: Any, index: int) -> Item:
    doc = c.obj(raw, f"findings[{index}]")
    row = {"ruleId": c.text(doc, "ruleId"), "message": c.text(doc, "message"),
           "origin": _choice(doc, "origin", ("kirima-lint", "slang", "slang-tidy")),
           "severity": _choice(doc, "severity", ("error", "warning", "advice")),
           "confidence": _choice(doc, "confidence", ("low", "medium", "high")),
           "status": _choice(doc, "status", ("new", "waived", "known-debt")),
           "location": _location(c.member(doc, "location")),
           "evidence": c.obj(c.member(doc, "evidence"), "evidence")}
    if "summary" in doc:
        row["summary"] = c.text(doc, "summary")
    row["scope"] = _choice(doc, "scope", ("project", "external"))
    if comparison := _comparison(doc):
        row["comparison"] = comparison
    if "fingerprint" in doc or row["status"] != "new":
        _require(bool(re.fullmatch("[0-9a-f]{32}", c.text(doc, "fingerprint"))), "fingerprint")
    if row["status"] != "new":
        _require(row["severity"] != "error", "status")
    if row["status"] == "waived":
        waiver = c.obj(c.member(doc, "waiver"), "waiver")
        for key in ("ruleId", "fingerprint", "expires", "reason", "reviewer"):
            c.text(waiver, key)
        _require(all(waiver[k] == doc[k] for k in ("ruleId", "fingerprint")), "waiver")
        row["waiver"] = {k: waiver[k] for k in ("reason", "reviewer", "expires")}
    related = []
    for raw in c.array(doc, "relatedLocations"):
        link = c.obj(raw, "relatedLocations")
        related.append({"location": _location(link), "message": c.text(link, "message", optional=True, empty=True)})
    if related:
        row["related"] = related
    originals = []
    for raw in c.array(doc, "originalDiagnostics", optional=True) or []:
        diag = c.obj(raw, "originalDiagnostics")
        originals.append({"id": c.text(diag, "id"), "origin": c.text(diag, "origin"),
                          "message": c.text(diag, "message"), "location": _location(diag.get("location"))})
    if originals:
        row["originals"] = originals
    return Item(row, {"origin": f"findings[{index}]"})


def _positions(data: bytes, locations: list[Record]) -> dict[tuple[int, int], tuple[int, int]]:
    """Count each UTF-8 segment once, even when many diagnostics share a long line."""
    columns: dict[int, set[int]] = {}
    for loc in locations:
        columns.setdefault(loc["line"], set()).add(loc["column"])
        columns.setdefault(loc["endLine"], set()).add(loc["endColumn"])
    mapped = {}
    start = 0
    for number, end in enumerate(re.finditer(rb"\r\n?|\n|\Z", data), 1):
        if number in columns:
            pos = start + (3 if number == 1 and data.startswith(b"\xef\xbb\xbf") else 0)
            units = 0
            for col in sorted(columns[number]):
                offset = start + col - 1
                if not pos <= offset <= end.start():
                    continue
                try:
                    units += len(data[pos:offset].decode("utf-8").encode("utf-16-le")) // 2
                except UnicodeDecodeError:
                    continue
                pos = offset
                mapped[number, col] = (number - 1, units)
        start = end.end()
    return mapped


def _map_file(data: bytes, rows: list[Record]) -> str | None:
    """Only the editor text digest is normalized. The input check uses the exact bytes on disk."""
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return None
    if "\0" in text:
        return None
    mapped = _positions(data, [row["location"] for row in rows])
    for row in rows:
        loc = row["location"]
        start = mapped.get((loc["line"], loc["column"]))
        end = mapped.get((loc["endLine"], loc["endColumn"]))
        if start is not None and end is not None and start < end:
            row["range"] = [*start, *end]
        else:
            row["reason"] = "invalid-range"
    return hashlib.sha256(text.replace("\r\n", "\n").replace("\r", "\n").encode()).hexdigest()


def _group(items: list[Item], inputs: dict[str, str], external: set[str]) -> dict[str, list[Record]]:
    """Source, original diagnostic and related declaration use the same byte-to-UTF-16 table."""
    groups: dict[str, list[Record]] = {}

    def register(row: Record) -> None:
        loc = row["location"]
        if loc is None:
            row["reason"] = "no-location"
        elif row.get("scope") == "external" or row.get("status") == "waived":
            row["reason"] = "external" if row.get("scope") == "external" else "waived"
        else:
            try:
                file = _path(loc["path"])
            except ReaderError:
                row["reason"] = "outside"
                return
            if file not in inputs:
                row["reason"] = "untracked"
            elif file in external:
                row["reason"] = "external"
            elif "unmappedReason" in loc:
                row["reason"] = loc["unmappedReason"]
            else:
                row["file"] = file
                groups.setdefault(file, []).append(row)

    for item in items:
        row = item.row
        register(row)
        # An expansion has no editable primary range. Its argument spellings can
        # still have independent physical locations in checked project inputs.
        if "file" not in row and row.get("reason") != "macro":
            row.pop("related", None)
            continue
        for link in row.get("related", ()):
            register(link)
        if "file" not in row:
            continue
        # Original language diagnostics can have a narrower range than the lint finding.
        for original in row.get("originals", ()):
            where = original["location"]
            if where and where["path"] == row["location"]["path"] and "endLine" in where:
                groups[row["file"]].append(original)
    return groups


def read(root: Root, params: Record, depth: int) -> Opened:
    """No command line or source strings from the report are evaluated."""
    require_receipt = params.get("lintGate") is True
    keys = {"path", "lintSelection"}
    _require(set(params) == (keys | {"lintGate"} if require_receipt else keys), "lintSelection")
    sources: list[Source] = []
    seen = {}
    remaining = MAX_BYTES

    def load(name: str) -> FileBytes:
        nonlocal remaining
        file = root.read(os.path.join(root.real, _path(name)), limit=remaining, seen=seen, preview=True)
        remaining -= len(file.data)
        sources.append(Source.from_file(file))
        return file

    report = load(c.text(params, "path"))
    doc = c.obj(strictjson.loads(report.data, max_depth=depth), "report")
    if doc.get("schema") != SCHEMA:
        raise ReaderError(UNSUPPORTED_SCHEMA, f"expected {SCHEMA}", field="schema")
    _status(doc)
    identity = _identity(doc)
    if c.digest(doc, "configSha256") != identity:
        raise c.inconsistent("configSha256", "the configuration does not match its digest")
    files, policies = _inputs(doc)
    selected = load(c.text(params, "lintSelection"))
    choice = c.obj(strictjson.loads(selected.data, max_depth=depth), "lintSelection")
    # A gate receipt binds one raw report (including its language) and the process exit code.
    # The original editor selection has neither field and is shared by both languages.
    selection_keys = {*IDENTITY, "inputs"}
    receipt_keys = selection_keys | {"reportSha256", "exitCode"}
    fields = set(choice) - {"setupFiles"}
    if require_receipt and fields != receipt_keys:
        raise ReaderError(INVALID_INPUT, "the selected lint gate needs a complete receipt", field="lintGate")
    _require(fields in (selection_keys, receipt_keys), "lintSelection")
    if "reportSha256" in choice:
        if c.digest(choice, "reportSha256") != report.sha256:
            raise c.inconsistent("reportSha256", "the report bytes differ from the selected lint run")
        if c.integer(choice, "exitCode") != doc["exitCode"]:
            raise c.inconsistent("exitCode", "the report differs from the saved lint exit code")
    setup = c.array(choice, "setupFiles", optional=True) or []
    if (_identity(choice) != identity or c.array(choice, "inputs") != doc["inputs"]
            or setup != doc.get("setupFiles", [])):
        raise c.inconsistent("lintSelection", "the report differs from the selected lint configuration or input set")
    missing = _include_search(doc)
    findings = c.array(doc, "findings")
    if len(findings) > MAX_FINDINGS:
        raise ReaderError(LIMIT_EXCEEDED, "too many lint findings", field="findings", limit=MAX_FINDINGS)
    items = [_finding(row, i) for i, row in enumerate(findings)]
    _outcome(doc, items)
    policies_by_path = {_path(info["path"]): kind
                        for kind, info in doc["configuration"].get("policyFiles", {}).items()}
    entries: Policy = {}
    external, testbenches = _classify(root, doc, findings)
    by_file = _group(items, files, external)
    editors = []
    for path, digest in (files | policies).items():
        source = load(path)
        if source.sha256 != digest:
            raise ReaderError(STALE_REFERENCE, "a lint input differs from the selected run", path=path)
        if path in policies_by_path:
            _read_policy(policies_by_path[path], source.data, depth, entries)
        if path in by_file:
            editor_hash = _map_file(source.data, by_file[path])
            if editor_hash:
                editors.append({"path": path, "textSha256": editor_hash})
            else:
                for row in by_file[path]:
                    row["reason"] = "encoding"
    policy_counts = _check_policy(entries, findings)
    for item in items:
        span = item.row.get("range")
        if not span or span[0] != span[2] or item.row.get("file") not in testbenches:
            item.row.pop("comparison", None)
    for name in missing:
        root.check_version(os.path.join(root.real, name), None, field="includes")
    for f in sources:
        root.check_version(os.path.join(root.real, f.rel), f.info, field=f.rel)
    summary = {"profile": doc["profile"], "gate": doc["gate"], "clean": doc["clean"], "configSha256": identity,
               "policyCounts": policy_counts, "editors": editors, "watchedPaths": [f.rel for f in sources] + list(missing)}
    expiry = min((f["waiver"]["expires"] for f in findings if f["status"] == "waived"), default=None)
    deadline = (_path(doc["configuration"]["policyFiles"]["waivers"]["path"]), expiry) if expiry else None
    return Opened("lint", summary, {"lint": items}, sources=sources, missing_inputs=missing, lint_waiver=deadline)
