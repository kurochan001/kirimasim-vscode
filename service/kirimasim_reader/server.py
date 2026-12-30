"""The IPC-01 loop: one UTF-8 JSON message per line on standard input and output.

Standard output carries only responses. Diagnostics go to standard error, and they never
contain parameters, environment variables or file contents (ENV-09).
"""

from __future__ import annotations

import argparse
import functools
import gc
import os
import re
import sys
from typing import Any, BinaryIO, Callable

from . import PROTOCOL, VERSION, analyses, attempt_files, check, design, error_places, formal, lint_reader, records, regression, scan, simulation, strictjson, unr, uvm_regression, uvm_run
from .errors import (
    INCOMPLETE,
    INVALID_INPUT,
    LIMIT_EXCEEDED,
    REFUSED,
    STALE_REFERENCE,
    UNRESOLVED_SOURCE,
    UNSUPPORTED_PROTOCOL,
    UNSUPPORTED_SCHEMA,
    ReaderError,
)
from .model import Item, Opened
from .paths import DEFAULT_MAX_FILE_BYTES, Root
from .runs import Store

DEFAULT_MAX_FRAME_BYTES = 1024 * 1024
CAPABILITIES = ["results.open", "results.list", "results.detail", "results.close", "results.waveform", "results.check"]
UNR_PARTS = {"kirimasim-unr.report/1", "kirimasim-unr.points/1", "kirimasim-unr.review/1"}
KNOWN_FAMILIES = {
    "kirimasim-formal": formal.SCHEMA,
    "kirimasim.introspect": design.SCHEMA,
    "kirimasim-regress.regression": regression.SCHEMA,
    "kirimasim-regress.triage": analyses.TRIAGE,
    "kirimasim-regress.diff": analyses.DIFF,
    "kirimasim-regress.bisect": analyses.BISECT,
    "kirimasim.result": simulation.SCHEMA,
    "kirimasim.coverage": simulation.COVERAGE_SCHEMA,
    "kirimasim-unr.manifest": unr.MANIFEST,
    "kirimasim-uvm-template.regression": uvm_regression.SCHEMA,
}


def log(message: str) -> None:
    sys.stderr.write(f"kirimasim-reader: {message}\n")
    sys.stderr.flush()


def _collector_paused(method: Callable[..., dict[str, Any]]) -> Callable[..., dict[str, Any]]:
    """An opened result is up to millions of objects that stay, without cycles. While it is read, the
    collector would walk over all of them again and again and never free one."""
    @functools.wraps(method)
    def paused(self: Service, params: dict[str, Any]) -> dict[str, Any]:
        enabled = gc.isenabled()
        gc.disable()
        try:
            return method(self, params)
        finally:
            if enabled:
                gc.enable()
    return paused


class Service:
    def __init__(self, root: Root, *, max_frame_bytes: int, max_json_depth: int) -> None:
        self.root = root
        self.max_frame_bytes = max_frame_bytes
        self.max_json_depth = max_json_depth
        self.store = Store()
        self.seen_ids: set[str] = set()
        self.methods: dict[str, Callable[[dict[str, Any]], dict[str, Any]]] = {
            "hello": self.hello,
            "results.open": self.open,
            "results.list": self.list,
            "results.detail": self.detail,
            "results.close": self.close,
            "results.waveform": self.waveform,
            "results.check": self.check,
        }

    # -- methods ---------------------------------------------------------------

    def hello(self, params: dict[str, Any]) -> dict[str, Any]:
        return {"capabilities": list(CAPABILITIES)}

    @_collector_paused
    def open(self, params: dict[str, Any]) -> dict[str, Any]:
        if "lintSelection" in params:
            report = lint_reader.read(self.root, params, self.max_json_depth)
            run = self.store.add(report)
            return {"runId": run.run_id, "kind": "lint", "total": report.total, "warnings": [], **report.summary}
        path = params.get("path")
        cwd = params.get("cwd")
        if cwd is not None and not isinstance(cwd, str):
            raise ReaderError(INVALID_INPUT, "cwd must be a string", field="cwd")
        record = None
        expected = None
        versions: dict[str, os.stat_result] = {}
        if "expectedSha256" in params or "expectedRecordHashes" in params:
            # Only fixed runner outputs can be bound to a completion.
            expected = params.get("expectedSha256")
            if ("fromExecution" in params or not isinstance(expected, str) or not re.fullmatch("[0-9a-f]{64}", expected)
                    or not isinstance(path, str) or not (output := records.RESULT_LOCATION.fullmatch(path))):
                raise ReaderError(INVALID_INPUT, "expected a run output and its SHA-256", field="expectedSha256")
            if "expectedRecordHashes" in params:
                # Derive the directory from the result. Viewing IDs are local to one connection.
                hashes = params["expectedRecordHashes"]
                if (not isinstance(hashes, dict) or hashes.keys() != {"request.json", "completion.json"}
                        or not all(isinstance(h, str) and re.fullmatch("[0-9a-f]{64}", h) for h in hashes.values())):
                    raise ReaderError(INVALID_INPUT, "expected both record hashes", field="expectedRecordHashes")
                record = records.read(self.root, output[1], include_logs=False)
                if record.hashes != hashes or record.summary.get("artifact") != {"path": path, "sha256": expected}:
                    raise ReaderError(STALE_REFERENCE, "the saved execution changed", field="expectedRecordHashes")
                versions = {os.path.join(self.root.real, s.rel): s.info for s in record.sources}
        if "fromExecution" in params:
            record = self.store.get(params["fromExecution"]).opened
            if not isinstance(record, records.ExecutionRecord) or not (artifact := record.summary.get("artifact")):
                raise ReaderError(INVALID_INPUT, "no result linked to this execution", field="fromExecution")
            if path != artifact["path"] or self._changed(record, versions=versions):
                raise ReaderError(STALE_REFERENCE, "execution or recorded path changed", field="fromExecution")
            expected = artifact["sha256"]
        aliases: dict[str, str] = {}
        real = self.root.resolve(path, field="path", aliases=aliases)
        rel = self.root.rel(real)
        location = records.LOCATION.fullmatch(rel)
        if aliases:
            selected = os.path.normpath(path)
            if location or records.LOCATION.fullmatch(selected):
                raise ReaderError(REFUSED, "select a run directory without links", field="path")
            # A directory alias selects a whole regression. A redirected member
            # would silently switch runs before the pair reader saw the selection.
            parent, name = os.path.split(selected)
            if (name.casefold() in (regression.META, regression.LINES, uvm_regression.SUMMARY)
                    and real != os.path.join(self.root.resolve(parent or "."), name)):
                raise ReaderError(REFUSED, "select the original regression files together in one directory",
                                  path=selected, field=name)
        if expected:
            if aliases or rel != path or self.root.is_dir(real):
                raise ReaderError(REFUSED, "recorded result must be a file without links", field="path")
            opened = self._open_file(real, cwd, expected, record)
        elif location and rel != location[1]:
            opened = records.read(self.root, location[1])
        elif self.root.is_dir(real):
            manifest = os.path.lexists(os.path.join(real, "manifest.json"))
            if os.path.lexists(os.path.join(real, regression.META)) or (
                    not manifest and os.path.lexists(os.path.join(real, regression.LINES))):
                if manifest:
                    raise ReaderError(INVALID_INPUT, "choose regression.json or manifest.json in this directory",
                                      field="path")
                opened = regression.read(real, self.root, self.max_json_depth)
            elif location and not manifest:
                opened = records.read(self.root, location[1])
            elif manifest or any(os.path.lexists(os.path.join(real, name)) for name in unr.OUTPUTS):
                opened = unr.read(real, self.root, self.max_json_depth)
            elif os.path.lexists(os.path.join(real, uvm_regression.SUMMARY)):
                opened = uvm_regression.read(real, self.root, self.max_json_depth)
            elif os.path.lexists(os.path.join(real, analyses.BISECT_FILE)):
                opened = self._open_file(os.path.join(real, analyses.BISECT_FILE), cwd)
            else:
                raise self._unknown_directory(real)
        elif os.path.basename(real) == regression.LINES:
            opened = regression.read(os.path.dirname(real), self.root, self.max_json_depth)
        else:
            opened = self._open_file(real, cwd)
        if record and not records.matches(record, opened):
            raise ReaderError(STALE_REFERENCE, "the result differs from the completion record", field="path")
        if opened.kind == "design" and not aliases:
            design.attach_inputs(self.root, opened)
        elif opened.kind == "simulation" and not aliases and not opened.aliases:
            simulation.attach_sources(self.root, opened)
        if "plan" in params:
            if opened.kind != "formal":
                raise ReaderError(INVALID_INPUT, "a plan requires a formal report", field="plan")
            plan_path = self.root.resolve(params["plan"], field="plan", aliases=aliases)
            plan = self.root.read(plan_path, field="plan")
            try:
                formal.check_plan(opened, strictjson.loads(plan.data, max_depth=self.max_json_depth), plan)
            except ReaderError as exc:
                raise exc.at(plan.rel)
        opened.aliases.update(aliases)
        # Attaching source navigation can read the records again. Keep the first
        # version checked in this request, even if the later copy has the same hash.
        for source in opened.sources:
            versions.setdefault(os.path.join(self.root.real, source.rel), source.info)
        if changed := self._changed_paths(opened, versions):
            raise ReaderError(STALE_REFERENCE, changed["reason"], path=changed["path"], retryable=True)
        if record:
            opened.summary["recordedExitCode"] = record.summary["recordedExitCode"]
            opened.summary["recordHashes"] = record.hashes
            opened.sources.extend(source for source in record.sources if source not in opened.sources)
        # Most runs already report their input files. A fork's VCDs and both
        # spellings of a linked input also need editor and file-system watches.
        if (record or opened.aliases or (opened.kind == "formal" and len(opened.sources) > 1)
                or any(s.execution_record for s in opened.sources)):
            watched = set(opened.summary.get("watchedPaths", ()))
            opened.summary["watchedPaths"] = sorted(watched | {s.rel for s in opened.sources} | set(opened.aliases))
        run = self.store.add(opened)
        return {"runId": run.run_id, "kind": opened.kind, "total": opened.total, "warnings": opened.warnings,
                **opened.summary}

    def _unknown_directory(self, real: str) -> ReaderError:
        """Name what can be opened. A regression without its summary still has parts that open alone."""
        rel = self.root.rel(real)
        parts = [name for name in uvm_regression.PARTS if os.path.lexists(os.path.join(real, name, regression.META))]
        if parts:
            return ReaderError(INCOMPLETE, f"{rel} has no {uvm_regression.SUMMARY} yet. Open a part alone: {', '.join(parts)}",
                               path=rel, field=uvm_regression.SUMMARY, retryable=True)
        return ReaderError(INCOMPLETE, f"{rel} is no known result directory. Expected {regression.META} (kirimasim-regress), "
                           f"{uvm_regression.SUMMARY} (kirimasim-uvm-template), {analyses.BISECT_FILE} (kirimasim-regress bisect), "
                           "manifest.json (kirimasim-unr) or a run record",
                           path=rel, field="path")

    def _open_file(self, real: str, cwd: str | None, expected: str | None = None,
                   record: records.ExecutionRecord | None = None) -> Opened:
        file = self.root.read(real, field="path")
        if expected and file.sha256 != expected:
            raise ReaderError(STALE_REFERENCE, "the result differs from the completion record", field="path")
        try:
            doc = strictjson.loads(file.data, max_depth=self.max_json_depth)
        except ReaderError as exc:
            raise exc.at(file.rel)
        schema = doc.get("schema") if isinstance(doc, dict) else None
        if expected:
            output_schema = {"design.json": design.SCHEMA, "result.json": simulation.SCHEMA,
                             "report.json": formal.SCHEMA, "manifest.json": unr.MANIFEST,
                             regression.META: regression.SCHEMA, uvm_regression.SUMMARY: uvm_regression.SCHEMA}
            if schema != output_schema.get(os.path.basename(real)):
                raise ReaderError(STALE_REFERENCE, "unexpected result type for this output", field="schema")
        if not isinstance(schema, str):
            raise ReaderError(INVALID_INPUT, f"{file.rel} has no schema string; it is not a known result",
                              path=file.rel, field="schema")
        if record:
            operation = record.summary["operation"]
            if operation == "inspect" and not design.matches_request(record.summary, doc):
                raise ReaderError(STALE_REFERENCE, "the inspected hierarchy differs from the requested top", field="inputs")
            if operation == "simulation" and doc.get("args") != records.expected_simulator_args(record.summary):
                raise ReaderError(STALE_REFERENCE, "the simulation arguments differ from the request", field="args")
            if operation == "formal" and not formal.matches_request(record.summary, doc):
                raise ReaderError(STALE_REFERENCE, "the formal report differs from the request", field="inputs")
            if operation == "scan" and (not record.scan_request or not scan.matches(record.scan_request, doc)):
                raise ReaderError(STALE_REFERENCE, "the scan inputs differ from the request", field="inputs")
            if operation in records.REGRESS_KINDS and (
                    not record.regress_request or not uvm_run.matches(record.regress_request, doc)):
                raise ReaderError(STALE_REFERENCE, "the attempts of the regression differ from the request", field="inputs")
        try:
            if schema == design.SCHEMA:
                return design.read(doc, file)
            if schema == formal.SCHEMA:
                return formal.read(doc, file, self.root, os.path.dirname(real))
            if schema == simulation.SCHEMA:
                return simulation.read(doc, file, self.root, cwd, self.max_json_depth)
            if schema == simulation.COVERAGE_SCHEMA:
                return simulation.read_coverage_only(doc, file)
            if schema in analyses.SCHEMAS:
                return analyses.read(doc, file)
        except ReaderError as exc:
            raise exc.at(file.rel)
        if schema == regression.SCHEMA:
            if os.path.basename(real) != regression.META:
                raise ReaderError(INVALID_INPUT, "select the run's regression.json", path=file.rel)
            return regression.read(os.path.dirname(real), self.root, self.max_json_depth, metadata=(file, doc))
        if schema == uvm_regression.SCHEMA:
            if os.path.basename(real) != uvm_regression.SUMMARY:
                raise ReaderError(INVALID_INPUT, f"select the regression's {uvm_regression.SUMMARY}", path=file.rel)
            return uvm_regression.read(os.path.dirname(real), self.root, self.max_json_depth, summary=(file, doc))
        if schema == unr.MANIFEST:
            if os.path.basename(real) != "manifest.json":
                raise ReaderError(INVALID_INPUT, f"{file.rel} is not the run's manifest.json", path=file.rel)
            return unr.read(os.path.dirname(real), self.root, self.max_json_depth, file)
        if schema in UNR_PARTS:
            raise ReaderError(INCOMPLETE, f"{file.rel} is part of a UNR run; open the run directory instead",
                              path=file.rel, field="schema")
        family = schema.rsplit("/", 1)[0]
        if family in KNOWN_FAMILIES:
            raise ReaderError(UNSUPPORTED_SCHEMA, f"{file.rel}: {schema} is not supported ({KNOWN_FAMILIES[family]} is)",
                              path=file.rel, field="schema")
        raise ReaderError(UNSUPPORTED_SCHEMA, f"{file.rel}: schema {schema!r} is not a result this reader knows",
                          path=file.rel, field="schema")

    def list(self, params: dict[str, Any]) -> dict[str, Any]:
        return self.store.page(params)

    def _place(self, opened: Opened, item: Item | None, choice: Any) -> dict[str, Any]:
        ref = check.obj(choice, "place")
        if opened.kind == "simulation" and item is None and set(ref) == {"index", "sha256"}:
            return error_places.select(opened.error_places, opened.summary["result"]["sha256"], ref)
        if opened.kind == "regression" and item is not None and set(ref) == {"index", "sha256", "result"}:
            overview, places = attempt_files.result_places(self.root, item, check.text(ref, "result"))
            return error_places.select(places, overview.get("sha256", ""), ref)
        raise ReaderError(INVALID_INPUT, "expected an error place of this simulation or attempt", field="place")

    def _place_detail(self, opened: Opened, item: Item | None, params: dict[str, Any]) -> tuple[str, Any]:
        """The position and time come from the selected result. No path or time from the UI is trusted."""
        if "place" not in params:
            if (opened.kind != "regression" or item is None or params.get("places") is not True
                    or set(params) != {"runId", "itemId", "places", "result"}):
                raise ReaderError(INVALID_INPUT, "select a simulation result of an attempt")
            overview, _ = attempt_files.result_places(self.root, item, check.text(params, "result"))
            return "errorPlaces", overview
        place = self._place(opened, item, params["place"])
        if params.get("source") is not True and params.get("sources") is not True:
            return "errorPlace", error_places.detail(place, params)
        if item is not None:
            if params.get("sources") is True:
                return "sources", attempt_files.sources(self.root, item, place)
            return "attemptSource", attempt_files.source_block(self.root, item, params, place)
        name = place.get("file")
        if not name or not place.get("line"):
            raise ReaderError(UNRESOLVED_SOURCE, "no file and line for this place")
        if name not in opened.checked_inputs:
            self.root.resolve(name, field="file")
            raise ReaderError(UNRESOLVED_SOURCE, "no matching recorded input")
        target = {"path": name, "line": place["line"], "sha256": opened.checked_inputs[name]}
        if "column" in place:
            target["column"] = place["column"]
        if params.get("sources") is True:
            return "sources", [target]
        return "firstErrorSource", records.source_block(self.root, opened, target, params)

    def detail(self, params: dict[str, Any]) -> dict[str, Any]:
        run = self.store.get(params.get("runId"))
        item_id = params.get("itemId")
        out: dict[str, Any] = {"runId": run.run_id, "itemId": item_id}
        for form in ("designBlock", "schematic"):
            if form in params:
                if (not isinstance(run.opened, design.Design) or params[form] is not True
                        or params.keys() - {"runId", "itemId", form, "offset"}):
                    raise ReaderError(INVALID_INPUT, "expected a design detail block request", field=form)
                return self._design_block(run.opened, self.store.item(run, item_id), params, form)
        opened = run.opened
        first_error = opened.kind == "simulation" and item_id == "firstError" and params.get("source") is True
        places = "place" in params or "places" in params
        simulation_place = places and opened.kind == "simulation" and item_id == "errorPlaces"
        if places and not simulation_place and opened.kind != "regression":
            raise ReaderError(INVALID_INPUT, "expected a simulation or attempt error place")
        item = None if first_error or simulation_place else self.store.item(run, item_id)
        coverage = item is not None and bool(opened.source_tables) and params.get("source") is True
        # A regression opens the source of a first error, and lists the files of an attempt.
        regression_file = opened.kind == "regression" and next(
            (key for key in ("files", "sources", "source") if params.get(key) is True), None)
        node = isinstance(opened, design.Design) and "node" in params
        preview = (places or first_error or coverage or node or params.get("definition") is True or params.get("log") is True
                   or bool(regression_file))
        versions: dict[str, os.stat_result] = {}
        changed = self._changed(opened, versions=versions)
        # A later hash read can race with replacement of an earlier input.
        # Previews make this check after reading the requested block below.
        if not preview and not changed:
            changed = self._changed_paths(opened, versions)
        if changed:
            if item is None:
                out["origin"] = "error_places" if simulation_place else "first_error"
            else:
                out.update({k: v for k, v in item.detail.items() if k not in item.evidence})
            return {**out, "changed": changed}
        if places:
            field, data = self._place_detail(opened, item, params)
        elif item is None:
            field = "firstErrorSource"
            data = records.source_block(self.root, opened, opened.summary.get(field), params)
        elif coverage:
            field = "coverageSource"
            data = records.source_block(self.root, opened, opened.locate(item).get(field), params)
        elif regression_file:
            field = "attemptSource" if regression_file == "source" else regression_file
            data = (attempt_files.listing(self.root, opened, item) if regression_file == "files"
                    else attempt_files.sources(self.root, item) if regression_file == "sources"
                    else attempt_files.source_block(self.root, item, params))
        elif node:
            field = "nodeSource"
            data = records.source_block(self.root, opened,
                                        opened.node_source(item_id, check.integer(params, "node")), params)
        elif params.get("definition") is True:
            field = "definitionSource"
            target = item.row.get(field) if opened.kind == "design" else None
            data = records.source_block(self.root, opened, target, params)
        elif params.get("log") is True:
            field = "log"
            data = (records.block(self.root, item, params) if opened.kind == "execution"
                    else attempt_files.preview_log(self.root, item, versions,
                                                   check.text(params, "name") if "name" in params else attempt_files.LOG))
        else:
            return {**out, **item.detail, **opened.locate(item)}
        # The preview itself can be unchanged while its request, result or completion is replaced.
        out["origin"] = "error_places" if simulation_place else "first_error" if item is None else item.detail["origin"]
        if changed := self._changed_paths(opened, versions):
            return {**out, "changed": changed}
        return {**out, field: data}

    def _design_block(self, opened: design.Design, item: Item, params: dict[str, Any], form: str) -> dict[str, Any]:
        out = {"runId": params["runId"], "itemId": params["itemId"], "origin": item.detail["origin"]}
        payload = opened.encode_detail(item, params, form)
        size = len(payload.data)
        offset = records.block_offset(params, size)
        end = offset + records.BLOCK
        # Hash the inputs at both ends. In between, verify their file identities
        # and timestamps without reading the entire design for every block.
        changed = None
        if offset == 0 or end >= size or not payload.versions:
            changed = self._changed(opened, versions=payload.versions)
        # A replacement during the hash check can leave the old descriptor readable.
        changed = changed or self._changed_paths(opened, payload.versions)
        if changed:
            opened.encoded = None
            return {**out, "changed": changed}
        if end < size:
            opened.encoded = payload
        elif opened.encoded is payload:
            opened.encoded = None
        block = records.encode_block(opened.summary["result"]["path"], size, payload.digest, offset,
                                     payload.data[offset:end])
        return {**out, form: block}

    def _changed_paths(self, opened: Opened, versions: dict[str, os.stat_result] | None = None) -> dict[str, str] | None:
        """Check link targets and the file versions recorded for this read."""
        if opened.kind == "execution" and opened.summary.get("completionMissing"):
            rel = opened.summary["directory"] + "/completion.json"
            try:
                self.root.check_version(os.path.join(self.root.real, rel), None, field="completion.json")
            except ReaderError as exc:
                reason = "a completion record appeared" if exc.code == STALE_REFERENCE else exc.message
                return {"path": rel, "reason": reason}
        if expired := lint_reader.expired_waiver(opened):
            return {"path": expired, "reason": "a lint waiver expired"}
        for rel in opened.missing_inputs:
            try:
                self.root.check_version(os.path.join(self.root.real, rel), None, field="includes")
            except ReaderError as exc:
                return {"path": rel, "reason": exc.message}
        for reference, target in opened.aliases.items():
            try:
                current = self.root.rel(self.root.resolve(reference))
            except ReaderError as exc:
                return {"path": reference, "reason": exc.message}
            if current != target:
                return {"path": reference, "reason": f"{reference} points to a different target"}
        if versions:
            for real, info in versions.items():
                try:
                    self.root.check_version(real, info, field=os.path.basename(real))
                except ReaderError as exc:
                    return {"path": self.root.rel(real), "reason": exc.message}
        return None

    def _changed(self, opened: Opened, *, versions: dict[str, os.stat_result]) -> dict[str, str] | None:
        """Check the inputs again just before evidence is used (RUN-05)."""
        if changed := self._changed_paths(opened):
            return changed
        for source in opened.sources:
            try:
                if source.execution_record:
                    now = self.root.read(os.path.join(self.root.real, source.rel), limit=records.RECORD_LIMIT)
                elif opened.kind in ("regression", "lint") or (opened.kind in ("design", "simulation") and not opened.aliases):
                    now = self.root.read(os.path.join(self.root.real, source.rel))
                else:
                    now = self.root.read(self.root.resolve(source.rel))
            except ReaderError as exc:
                return {"path": source.rel, "reason": exc.message}
            if now.rel != source.rel or now.sha256 != source.sha256:
                return {"path": source.rel, "reason": f"{source.rel} changed after it was opened"}
            versions[now.real] = now.info
        return None

    def waveform(self, params: dict[str, Any]) -> dict[str, Any]:
        """Resolve only evidence belonging to this selection. The reader never starts a viewer."""
        run = self.store.get(params.get("runId"))
        opened = run.opened
        digest = focus = None
        extra: dict[str, Any] = {}
        if opened.kind == "simulation" and not params.keys() - {"runId", "index", "cwd", "place"}:
            index = check.integer(params, "index")
            refs = opened.summary["files"]["waveforms"]
            if not 0 <= index < len(refs):
                raise ReaderError(INVALID_INPUT, "unknown waveform index", field="index")
            digests = opened.summary.get("waveformDigests", [None] * len(refs))
            if digests is None:
                raise ReaderError(REFUSED, "the digests of the simulator are malformed", field="files.waveforms_sha256")
            digest = opened.summary.get("waveformSha256")
            if "waveformSha256" in opened.summary and (digest is None or (len(refs) != 1 and not digests[index])):
                raise ReaderError(REFUSED, "the waveform completion record is unavailable", field="waveformSha256")
            if digests[index]:
                # What the simulator wrote is stronger than what the runner read after it.
                digest = digests[index]
                extra["recordedBy"] = "simulator"
            rel = simulation.waveform_path(self.root, opened.summary, refs[index], params.get("cwd"))
            if "place" in params:
                focus = attempt_files.simulation_moment(self.root, rel, self._place(opened, None, params["place"]))
        elif opened.kind == "formal" and params.keys() == {"runId", "itemId"}:
            item = self.store.item(run, params["itemId"])
            if "vcd" not in item.evidence:
                raise ReaderError(REFUSED, "this property has no verified VCD")
            rel = os.path.join(os.path.dirname(opened.sources[0].rel), item.detail["vcd"])
            digest = next((s.sha256 for s in opened.sources if s.rel == rel), None)
            if not digest:
                raise ReaderError(REFUSED, "the VCD must be a direct reference")
        elif opened.kind == "unr" and params.keys() == {"runId", "itemId", "index"}:
            # MAP-03: only a confirmed replay gives a sample a tick, and only in its own waveform.
            replays = self.store.item(run, params["itemId"]).detail.get("replays", [])
            index = check.integer(params, "index")
            if not 0 <= index < len(replays):
                raise ReaderError(REFUSED, "this point has no confirmed replay at that index", field="index")
            replay = replays[index]
            rel = replay["waveform"]
            digest = next(s.sha256 for s in opened.sources if s.rel == rel)
            focus = {**{k: replay[k] for k in ("sample", "tick", "time", "before")}, "signals": [replay["clock"], *replay["signals"]]}
        elif opened.kind == "regression" and params.keys() - {"place"} == {"runId", "itemId", "path"}:
            item = self.store.item(run, params["itemId"])
            place = self._place(opened, item, params["place"]) if "place" in params else None
            rel, focus = attempt_files.waveform(self.root, opened, item, check.text(params, "path"), place)
        else:
            raise ReaderError(INVALID_INPUT,
                              "expected a simulation waveform, a formal property, a replayed point or an attempt")
        versions: dict[str, os.stat_result] = {}
        if self._changed(opened, versions=versions) or self._changed_paths(opened, versions):
            raise ReaderError(STALE_REFERENCE, "reopen the result before using its waveform")
        if focus:
            extra["focus"] = focus
        return {"path": rel, "sha256": digest, **extra}

    def check(self, params: dict[str, Any]) -> dict[str, Any]:
        """Tell a late or repeated file event from a real change (RUN-05).

        The paths only name files of this view and never open another one. A file without a
        recorded digest is returned in ``unchecked``, because nothing shows that it is the same.
        """
        if params.keys() != {"runId", "paths"}:
            raise ReaderError(INVALID_INPUT, "expected runId and paths")
        opened = self.store.get(params["runId"]).opened
        paths = check.strings(params, "paths")
        versions: dict[str, os.stat_result] = {}
        unchecked: list[str] = []
        changed = self._changed(opened, versions=versions)
        known = {source.rel for source in opened.sources} | opened.aliases.keys()
        known.update(opened.missing_inputs)
        if opened.summary.get("completionMissing"):
            known.add(opened.summary["directory"] + "/completion.json")
        for path in paths:
            if changed:
                break
            if path in known:
                continue
            try:
                found = records.shown_file(self.root, opened, path)
            except ReaderError as exc:
                changed = {"path": path, "reason": exc.message}
                break
            if found is None:
                unchecked.append(path)
            elif found[0].sha256 != found[1]:
                changed = {"path": path, "reason": f"{path} changed after it was opened"}
            else:
                versions[found[0].real] = found[0].info
        changed = changed or self._changed_paths(opened, versions)
        return {"runId": params["runId"], **({"changed": changed} if changed else {"unchecked": unchecked})}

    def close(self, params: dict[str, Any]) -> dict[str, Any]:
        self.store.close(params.get("runId"))
        return {"closed": True}

    # -- framing -----------------------------------------------------------------

    def handle(self, line: bytes) -> dict[str, Any]:
        request_id: Any = None
        try:
            try:
                message = strictjson.loads(line, max_depth=self.max_json_depth)
            except ReaderError as exc:
                raise ReaderError(INVALID_INPUT, f"the request is not valid JSON: {exc.message}") from None
            if not isinstance(message, dict):
                raise ReaderError(INVALID_INPUT, "a request must be a JSON object")
            if isinstance(message.get("id"), str) and message["id"]:
                request_id = message["id"]
            version = message.get("v")
            if version != PROTOCOL or type(version) is not int:
                raise ReaderError(UNSUPPORTED_PROTOCOL, f"protocol version {version!r} is not supported",
                                  supported=[PROTOCOL])
            if request_id is None:
                raise ReaderError(INVALID_INPUT, "id must be a non-empty string", field="id")
            if request_id in self.seen_ids:
                raise ReaderError(INVALID_INPUT, f"id {request_id} was already used in this connection", field="id")
            self.seen_ids.add(request_id)
            method = message.get("method")
            params = message.get("params", {})
            if not isinstance(params, dict):
                raise ReaderError(INVALID_INPUT, "params must be an object", field="params")
            handler = self.methods.get(method) if isinstance(method, str) else None
            if handler is None:
                raise ReaderError("UNAVAILABLE", f"method {method!r} is not available", field="method")
            result = handler(params)
            response = {"v": PROTOCOL, "id": request_id, "result": result}
            if len(strictjson.dumps(response).encode("utf-8")) > self.max_frame_bytes:
                # The answer cannot be sent. A run opened for it is released, as its runId never arrives.
                if method == "results.open":
                    self.store.close(result.get("runId"))
                retry = ("Request a smaller page with limit" if method == "results.list"
                         else "Open the file as text; this answer does not fit in one response")
                raise ReaderError(LIMIT_EXCEEDED, f"the response is larger than {self.max_frame_bytes} bytes",
                                  limit=self.max_frame_bytes, retry=retry)
            return response
        except ReaderError as exc:
            return {"v": PROTOCOL, "id": request_id, "error": exc.to_json()}
        except Exception as exc:  # A fault of the reader itself: report it, keep serving.
            # Exceptions can quote a result, an argument or an absolute path (ENV-09).
            log(f"internal error: {type(exc).__name__}")
            return {"v": PROTOCOL, "id": request_id,
                    "error": {"code": "INTERNAL_ERROR", "message": f"the reader failed: {type(exc).__name__}",
                              "retryable": False}}

    def encode(self, response: dict[str, Any]) -> bytes:
        try:
            data = strictjson.dumps(response).encode("utf-8")
        except (UnicodeEncodeError, ValueError, TypeError) as exc:
            # Never reached with strict input; if it is, answer once instead of ending the service.
            log(f"a response could not be encoded: {type(exc).__name__}")
            request_id = response.get("id") if isinstance(response.get("id"), str) else None
            fallback = {"v": PROTOCOL, "id": request_id,
                        "error": {"code": "INTERNAL_ERROR", "message": "the response could not be encoded", "retryable": False}}
            try:
                return strictjson.dumps(fallback).encode("utf-8")
            except UnicodeEncodeError:
                return strictjson.dumps({**fallback, "id": None}).encode("utf-8")
        if len(data) <= self.max_frame_bytes:
            return data
        error = ReaderError(LIMIT_EXCEEDED, f"the response is larger than {self.max_frame_bytes} bytes",
                            limit=self.max_frame_bytes,
                            retry="Request a smaller page with limit, or open the file as text")
        fallback = {"v": PROTOCOL, "id": response.get("id"), "error": error.to_json()}
        data = strictjson.dumps(fallback).encode("utf-8")
        if len(data) <= self.max_frame_bytes:
            return data
        # Even the explanation may exceed the frame limit, e.g. with a long id.
        fallback["error"] = ReaderError(LIMIT_EXCEEDED, "response too large", limit=self.max_frame_bytes).to_json()
        data = strictjson.dumps(fallback).encode("utf-8")
        if len(data) <= self.max_frame_bytes:
            return data
        return strictjson.dumps({**fallback, "id": None}).encode("utf-8")

    def serve(self, stdin: BinaryIO, stdout: BinaryIO) -> int:
        while True:
            line = stdin.readline(self.max_frame_bytes + 1)
            if not line:
                return 0
            if not line.endswith(b"\n"):
                if len(line) <= self.max_frame_bytes:
                    log("the last request has no newline; it is ignored")
                    return 0
                while line and not line.endswith(b"\n"):
                    line = stdin.readline(1 << 16)
                error = ReaderError(LIMIT_EXCEEDED, f"a request is larger than {self.max_frame_bytes} bytes",
                                    limit=self.max_frame_bytes, retry="Send a smaller request")
                response = {"v": PROTOCOL, "id": None, "error": error.to_json()}
            else:
                response = self.handle(line[:-1])
            stdout.write(self.encode(response) + b"\n")
            stdout.flush()


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="kirimasim-reader",
        description="Read saved kirimasim results or serve one VS Code connection. "
                    "Requests and responses are UTF-8 JSON, one per line. Diagnostics go to stderr.",
        epilog="For SPICE, --runner runs kirimaspice and controls transients. Use 0.0.5 or later "
               "for run control. Retrying a failed step requires retryStep/1, added after 0.0.5.",
    )
    parser.add_argument("--root", required=True, help="workspace folder for relative paths")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--runner", metavar="CLI", help="run jobs with this absolute executable path or an empty string for PATH")
    modes.add_argument("--viewer", help="use a viewer-only connection with this Surfer path or empty for PATH")
    modes.add_argument("--uvm", help="dedicated project connection, with a template directory for creation only")
    modes.add_argument("--spice", metavar="KIRIMASPICE", help="inspect a netlist for the schematic with this absolute executable path or an empty string for PATH")
    modes.add_argument("--waves", action="store_true", help="read SPICE raw and CSV waveforms, including a growing raw file")
    parser.add_argument("--spice-library", action="append", default=[], metavar="DIR",
                         help="allow opening source files in this directory with --spice (repeatable)")
    parser.add_argument("--max-frame-bytes", type=int, default=DEFAULT_MAX_FRAME_BYTES, help="JSON message size limit (default %(default)s bytes)")
    parser.add_argument("--max-file-bytes", type=int, default=DEFAULT_MAX_FILE_BYTES, help="file size limit for the reader (default %(default)s bytes)")
    parser.add_argument("--max-json-depth", type=int, default=strictjson.DEFAULT_MAX_DEPTH, help="JSON nesting limit (default %(default)s)")
    args = parser.parse_args(argv)
    if args.max_frame_bytes < 128:
        parser.error("--max-frame-bytes must be at least 128 to send a limit error")
    try:
        root = Root(args.root, max_file_bytes=args.max_file_bytes)
    except ValueError:
        log("the root is not a directory")
        return 2
    stdin, stdout = sys.stdin.buffer, sys.stdout.buffer
    sys.stdout = sys.stderr  # Anything printed by mistake must not reach the protocol channel.
    log(f"{VERSION} protocol {PROTOCOL} on Python {sys.version.split()[0]}")
    service = Service(root, max_frame_bytes=args.max_frame_bytes, max_json_depth=args.max_json_depth)
    execution = None
    if args.runner is not None:
        from .execution import Execution
        execution = Execution(root, args.runner)
        service.methods = {
            "hello": lambda _: {"capabilities": [name for name in service.methods if name != "hello"],
                                "features": ["spice.retryStep/1"]},
            "runs.preview": execution.preview, "runs.start": execution.start,
            "runs.cancel": execution.cancel, "runs.status": execution.status,
            "runs.control": execution.request, "runs.settings": execution.present_settings,
        }
    elif args.uvm is not None:
        from .uvm import Uvm
        execution = Uvm(root, args.uvm)
        service.methods = {"uvm.open": execution.open_project}
        if args.uvm:
            service.methods.update({"uvm.prepare": execution.prepare, "uvm.start": execution.start,
                                    "uvm.status": execution.status, "uvm.cancel": execution.cancel})
        service.methods["hello"] = lambda _: {"capabilities": [m for m in service.methods if m != "hello"]}
    elif args.viewer is not None:
        from .viewer import Requests, Viewer
        execution = Viewer(root, args.viewer)
        stdin = Requests(execution, stdin)
        service.methods = {
            "hello": lambda _: {"capabilities": [name for name in service.methods if name != "hello"]},
            "viewer.preview": execution.preview, "viewer.open": execution.open,
            "viewer.status": execution.status, "viewer.focus": execution.focus,
        }
    elif args.spice is not None:
        from .spice import Inspector
        from .viewer import Requests
        execution = Inspector(root, args.spice, args.spice_library, max_json_depth=args.max_json_depth)
        stdin = Requests(execution, stdin)
        service.methods = {
            "hello": lambda _: {"capabilities": [name for name in service.methods if name != "hello"]},
            "spice.preview": execution.preview, "spice.inspect": execution.inspect, "spice.read": execution.read,
        }
    elif args.waves:
        from .waves import Waves
        execution = Waves(root)
        service.methods = {
            "hello": lambda _: {"capabilities": [name for name in service.methods if name != "hello"]},
            "waves.open": execution.open, "waves.plot": execution.plot, "waves.read": execution.read, "waves.at": execution.at,
            "waves.point": execution.point, "waves.grow": execution.grow,
        }
    try:
        return service.serve(stdin, stdout)
    except BrokenPipeError:
        return 0
    finally:
        if execution:
            execution.close()
