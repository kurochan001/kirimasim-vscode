"""Saved kirimasim-regress outputs (IO-06). Never judge a plan or run a recorded command."""

from __future__ import annotations

import codecs
import io
import os
import unicodedata
from collections import Counter
from dataclasses import dataclass
from typing import Any

from . import check as c, evidence, strictjson
from .errors import INCOMPLETE, INVALID_INPUT, REFUSED, UNSUPPORTED_SCHEMA, ReaderError
from .model import Item, Opened, Source
from .paths import FileBytes, Root, is_child_path

SCHEMA = "kirimasim-regress.regression/1"
RESULT = "kirimasim-regress.results/1"
META = "regression.json"
LINES = "results.jsonl"
MAX_WARNINGS = 50
LOG_PREVIEW_BYTES = 96 * 1024
Record = dict[str, Any]
Identity = tuple[str, str, str, str | None, str]
ReplayKey = tuple[str, str, str | None]


@dataclass(slots=True)
class Attempt(Item):
    # Other spellings may become aliases after opening, when a missing directory appears.
    variants: tuple[str, ...] = ()
    # Shared by all attempts, including directory names from rejected rows. Relative to the root.
    directories: tuple[str, ...] = ()
    # The directory of this regression, relative to the root. The recorded names are relative to it.
    base: str = ""


def _metadata(doc: Record) -> tuple[Record, set[ReplayKey]]:
    if c.text(doc, "schema") != SCHEMA:
        raise ReaderError(UNSUPPORTED_SCHEMA, f"expected {SCHEMA}", field="schema")
    plan = c.obj(c.member(doc, "plan"), "plan")
    digest = c.digest(plan, "digest", "plan")
    chosen = c.obj(c.member(doc, "selection"), "selection")
    selection = {key: c.strings(chosen, key, "selection") for key in ("items", "tests", "tags")}
    selection["priority"] = c.integer(chosen, "priority", "selection", nullable=True)
    selection["not_selected"] = c.counter(chosen, "not_selected", "selection")
    if "random_seeds" in chosen:
        selection["random_seeds"] = c.boolean(chosen, "random_seeds", "selection")
    flags = {key: c.boolean(doc, key) if key in doc else None for key in ("finished", "interrupted", "cleanup_error")}
    summary = {"planDigest": digest, "selection": selection, **flags, "observedExitCode": None}
    if "tool" in doc:
        summary["tool"] = c.text(doc, "tool")
    if isinstance(doc.get("start"), str):
        summary["start"] = doc["start"]
    if "master_seed" in doc and doc["master_seed"] is not None:
        summary["masterSeed"] = c.counter(doc, "master_seed")
    selected: set[ReplayKey] = set()
    if "replay" in doc:
        replay = c.obj(doc["replay"], "replay")
        if c.digest(replay, "plan_digest", "replay") != digest:
            raise c.inconsistent("replay.plan_digest", "replay and plan digests differ")
        attempts = c.array(replay, "attempts", "replay")
        if not attempts:
            raise c.inconsistent("replay.attempts", "a replay requires at least one selected attempt")
        for index, raw_attempt in enumerate(attempts):
            at = f"replay.attempts[{index}]"
            attempt = c.obj(raw_attempt, at)
            key = (c.text(attempt, "item", at), c.text(attempt, "test", at),
                   c.counter(attempt, "seed", at, nullable=True))
            if key in selected:
                raise c.inconsistent(at, "duplicate replay selection")
            selected.add(key)
        summary["replay"] = {"source": c.text(replay, "source", "replay"), "attempts": len(attempts)}
    return summary, selected


def _identity(row: Record) -> Identity:
    kind = c.text(row, "kind")
    if kind not in ("build", "test"):
        raise c.inconsistent("kind", "expected a build or test")
    attempt = c.counter(row, "attempt")
    if attempt == "0":
        raise c.inconsistent("attempt", "attempts start at one")
    return kind, c.text(row, "item"), c.text(row, "test"), c.counter(row, "seed", nullable=True), attempt


def _attempt(row: Record, key: Identity, number: int) -> Attempt:
    kind, item, test, seed, attempt = key
    klass = c.text(row, "class")
    known = c.boolean(row, "known")
    if known and klass != "fail":
        raise c.inconsistent("known", "only a failure can be a known failure")
    reason = c.text(row, "reason", empty=True)
    status = "known failure" if known else "skipped" if klass == "not run" and reason.startswith("skipped:") else klass
    if klass not in ("pass", "fail", "error", "timeout", "not run"):
        status = "unknown"
    directory = c.member(row, "directory")
    if directory is not None:
        c.text(row, "directory")
    fields = {"kind": kind, "item": item, "test": test, "seed": seed, "attempt": attempt, "line": number,
              "class": klass, "status": status, "wave": c.boolean(row, "wave"), "hasLog": directory is not None}
    detail = {**fields, "origin": f"{LINES}:{number}", "reason": reason, "known": known,
              "first_error": c.text(row, "first_error", empty=True), "command": c.strings(row, "command"),
              "directory": directory, "exit_code": c.integer(row, "exit_code", nullable=True, optional=True)}
    if row.get("known_issue") is not None:
        detail["known_issue"] = c.text(row, "known_issue", empty=True)
    found, omitted = evidence.fields(row)
    detail.update(found)
    if omitted:
        fields["issues"] = detail["issues"] = [
            {"code": "FIELD_OMITTED", "line": number, "field": field,
             "message": f"{LINES}:{number} — malformed or too large {field}"} for field in omitted]
    return Attempt(fields, detail, evidence=("directory", "measurements", "formal", "waveform", "waveforms"))


def _shared_directories(root: Root, base: str, variants: tuple[str, ...]) -> set[str]:
    """Only the host file system can tell whether two spellings name one attempt directory."""
    seen: dict[tuple[int, int], str] = {}
    shared: set[str] = set()
    for name in variants:
        identity = root.directory_identity(os.path.join(root.real, base, name))
        if identity is not None:
            if identity in seen:
                shared.update((name, seen[identity]))
            else:
                seen[identity] = name
    return shared


def _mark_reruns(attempts: dict[Identity, Attempt | int]) -> int:
    """Pair accepted diagnostic rows by attempt number, independent of JSONL order."""
    reruns = [(key[1:4], item) for key, item in attempts.items()
              if isinstance(item, Attempt) and key[0] == "test" and item.row["wave"]]
    if not reruns:
        return 0
    earliest: dict[ReplayKey, int | None] = dict.fromkeys(key for key, _ in reruns)
    for key, item in attempts.items():
        if not isinstance(item, Attempt) or key[0] != "test" or item.row["wave"]:
            continue
        selection = key[1:4]
        if selection in earliest:
            previous = earliest[selection]
            number = int(key[4])
            if previous is None or number < previous:
                earliest[selection] = number
    missing = 0
    for selection, item in reruns:
        first = earliest[selection]
        if first is None or first >= int(item.row["attempt"]):
            item.row["originalMissing"] = item.detail["originalMissing"] = True
            missing += 1
    return missing


def _attempts(raw: bytes, depth: int, opened: Opened, root: Root, selected: set[ReplayKey]) -> None:
    # A line number reserves an identity with a bad or duplicate result.
    unique: dict[Identity, Attempt | int] = {}
    directories: Counter[str] = Counter()
    number = 0
    for number, line in enumerate(io.BytesIO(raw), 1):
        try:
            row = c.obj(strictjson.loads(line, max_depth=depth), "")
            if c.text(row, "schema") != RESULT:
                raise ReaderError(UNSUPPORTED_SCHEMA, f"expected {RESULT}", field="schema")
            # A rejected attempt can still have written another attempt's log.
            directory = row.get("directory")
            if isinstance(directory, str) and directory:
                directories[directory] += 1
            key = _identity(row)
            previous = unique.get(key)
            if previous is None:
                unique[key] = number
            else:
                first = previous.row["line"] if isinstance(previous, Attempt) else previous
                unique[key] = first
                if len(opened.warnings) < MAX_WARNINGS:
                    opened.warnings.append({"code": "DUPLICATE_ATTEMPT", "line": number, "firstLine": first,
                                            "message": f"{LINES}:{number} — duplicate of line {first}"})
            # Validate duplicates too so that a bad field still has its own diagnostic.
            item = _attempt(row, key, number)
            # A replay selects item, test and seed. Builds have no selection,
            # and a diagnostic retry shares the original selection.
            if selected and key[0] == "test" and key[1:4] not in selected:
                if len(opened.warnings) < MAX_WARNINGS:
                    opened.warnings.append({"code": "REPLAY_MISMATCH", "line": number,
                                            "message": f"{LINES}:{number} — test outside the replay selection"})
                continue
            if previous is None:
                unique[key] = item
        except ReaderError as exc:
            if len(opened.warnings) < MAX_WARNINGS:
                field = (exc.field or "").partition("[")[0]
                if field not in ("kind", "item", "test", "seed", "attempt", "class", "schema", "known", "wave",
                                 "first_error", "reason", "command", "directory", "known_issue", "exit_code"):
                    field = "JSON"
                opened.warnings.append({"code": exc.code, "line": number, "field": field,
                                        "message": f"{LINES}:{number} — invalid {field}"})
    items = [item for item in unique.values() if isinstance(item, Attempt)]
    if missing := _mark_reruns(unique):
        opened.summary["rerunsWithoutOriginal"] = missing
    if selected:
        matched = {key[1:4] for key, item in unique.items() if key[0] == "test" and isinstance(item, Attempt)}
        opened.summary["replay"]["matched"] = len(matched)
    _log_paths(root, opened.summary["directory"], items, directories)
    opened.views["regression"] = items
    rejected = number - len(items)
    opened.summary.update(rejected=rejected, partial=bool(rejected),
                          counts=dict(Counter(item.row["status"] for item in items)))


def _log_paths(root: Root, base: str, items: list[Attempt], directories: Counter[str]) -> None:
    """Check paths of surviving attempts against all recorded directories, including rejected rows."""
    active = {item.detail["directory"] for item in items}
    groups: dict[str, list[str]] = {}
    children = [name for name in directories if is_child_path(name)]
    candidates = tuple(os.path.normpath(os.path.join(base, name)) for name in children)
    for name in children:
        groups.setdefault(unicodedata.normalize("NFD", name.casefold()), []).append(name)
    variants: dict[str, tuple[str, ...]] = {}
    shared: set[str] = set()
    for group in groups.values():
        if len(group) > 1 and not active.isdisjoint(group):
            names = tuple(group)
            for name in names:
                variants[name] = names
            shared.update(_shared_directories(root, base, names))

    for item in items:
        item.base = base
        directory = item.detail["directory"]
        if not directory:
            continue
        # Attempt directories from the publisher are relative to this regression.
        # A shared directory cannot identify which seed or retry wrote the log.
        if directories[directory] != 1 or directory in shared or not is_child_path(directory):
            item.row["hasLog"] = item.detail["hasLog"] = False
            item.row["logUnavailable"] = item.detail["logUnavailable"] = True
        else:
            item.variants = variants.get(directory, ())
            item.directories = candidates
            item.row["logPath"] = os.path.normpath(os.path.join(base, directory, "output.log"))
            if found := evidence.waveforms(directory, item.detail):
                item.row["waveforms"] = len(found)
                item.detail["waveforms"] = found


def read(directory: str, root: Root, depth: int, *, metadata: tuple[FileBytes, Record] | None = None) -> Opened:
    # The directory is already resolved. Open each fixed name without following
    # links so another run cannot supply either the plan or the attempt rows.
    paths = {name: os.path.join(directory, name) for name in (META, LINES)}
    try:
        if metadata is None:
            meta = root.read(paths[META], field=META, missing=INCOMPLETE)
            doc = c.obj(strictjson.loads(meta.data, max_depth=depth), "")
        else:
            meta, doc = metadata
        summary, selected = _metadata(doc)
    except ReaderError as exc:
        raise exc.at(root.rel(paths[META]))
    sources = [Source.from_file(meta)]
    summary.update(files=[root.rel(p) for p in paths.values()], directory=root.rel(directory))
    opened = Opened("regression", summary, {}, sources=sources)
    try:
        results = root.read(paths[LINES], field=LINES, missing=INCOMPLETE)
    except ReaderError as exc:
        if exc.code != INCOMPLETE or summary["finished"] is True:
            raise
        # The publisher creates results.jsonl only when the first attempt ends.
        results = None
        raw = b""
        summary["waitingForResults"] = True
    else:
        sources.append(Source.from_file(results))
        raw = results.data
        # What names these results in the output of triage, diff and bisect.
        summary["resultsSha256"] = results.sha256
    if not raw and summary["finished"] is True:
        raise ReaderError(INCOMPLETE, "finished regression has no result rows", path=root.rel(paths[LINES]))
    _attempts(raw, depth, opened, root, selected)
    # The first row can arrive during parsing. Only existing files appear in sources.
    if results is None:
        root.check_version(paths[LINES], None, field=LINES)
    return opened


def preview_log(root: Root, item: Item, inputs: dict[str, os.stat_result]) -> Record:
    """An explicit request can read only this attempt's output.log inside this run."""
    if not isinstance(item, Attempt) or not item.detail.get("directory"):
        raise ReaderError(INVALID_INPUT, "no output directory recorded for this attempt", field="directory")
    relative = item.row.get("logPath")
    if not relative or item.detail["directory"] in _shared_directories(root, item.base, item.variants):
        raise ReaderError(REFUSED, "expected a unique attempt directory inside this regression", field="directory")

    def check_links(info: os.stat_result) -> None:
        if any(os.path.samestat(info, source) for source in inputs.values()):
            raise ReaderError(REFUSED, "the attempt log is a regression input", field="output.log",
                              path=relative, logConflict="input")
        for other in item.directories:
            if other != os.path.dirname(relative) and root.matches_file(os.path.join(root.real, other, "output.log"), info):
                raise ReaderError(REFUSED, "multiple attempts refer to the same log file",
                                  field="output.log", path=relative, logConflict="attempt")

    # Open the original path component by component. Resolving a link first
    # could silently substitute the log of a different attempt in this run.
    data, truncated = root.read_prefix(os.path.join(root.real, relative), length=LOG_PREVIEW_BYTES,
                                       field="output.log", check_links=check_links)
    decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")
    preview = {"path": relative, "text": decoder.decode(data, final=not truncated), "truncated": truncated}
    if item.row.get("originalMissing"):
        preview["originalMissing"] = True
    return preview


def waveform(root: Root, item: Item, index: int) -> str:
    """A recorded waveform of this attempt alone. The publisher gives no digest, so its content is unverified."""
    found = item.detail.get("waveforms", [])
    if not isinstance(item, Attempt) or not 0 <= index < len(found):
        raise ReaderError(INVALID_INPUT, "unknown waveform index", field="index")
    if item.detail["directory"] in _shared_directories(root, item.base, item.variants):
        raise ReaderError(REFUSED, "expected a unique attempt directory inside this regression", field="directory")
    return os.path.normpath(os.path.join(item.base, found[index]["path"]))
