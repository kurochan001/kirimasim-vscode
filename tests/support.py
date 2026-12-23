"""Helpers for the reader tests: a temporary root, broken copies and synthetic UNR outputs.

Broken data are always made in a temporary copy (acceptance tests, section 2); the tests
check that the bundled examples are unchanged afterwards.
"""

from __future__ import annotations

import copy
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import contextmanager
from pathlib import Path
from typing import Any
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SERVICE = ROOT / "service"
EXAMPLE = ROOT / "docs" / "example"
sys.path.insert(0, str(SERVICE))

from kirimasim_reader.paths import Root  # noqa: E402
from kirimasim_reader.server import Service  # noqa: E402


def digest_tree(path: Path) -> dict[str, str]:
    return {str(p.relative_to(path)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(path.rglob("*")) if p.is_file()}


def write_json(path: Path, value: Any, *, compact: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":")) if compact else json.dumps(value, indent=2)
    path.write_text(text + "\n", encoding="utf-8")


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def rehash(scan: Path) -> None:
    """Update the manifest's output hashes, to test a contradiction in content alone."""
    manifest = json.loads((scan / "manifest.json").read_text(encoding="utf-8"))
    for entry in manifest["outputs"]:
        entry["sha256"] = sha(scan / entry["path"])
    write_json(scan / "manifest.json", manifest)


def scan_dir(directory: Path, points: list[dict[str, Any]], *, exit_code: int | None = None) -> Path:
    """Write a consistent U0 scan output for ``points`` (each: id, scan, counters, reason)."""
    classes = ("HIT", "MISS", "NO_ATTEMPT", "UNSUPPORTED", "MAPPING_ERROR")
    verdict_names = ("REACHABLE", "UNREACHABLE", "INCONCLUSIVE", "INCONSISTENT", "UNSUPPORTED", "DISAGREEMENT",
                     "ERROR", "NOT_RUN", "MAPPING_ERROR")
    rows, results = [], []
    scans = {c: 0 for c in classes}
    verdicts = {v: 0 for v in verdict_names}
    for p in points:
        scan = p["scan"]
        reason = p.get("reason")
        if scan in ("HIT", "MISS"):
            verdict, rreason = "NOT_RUN", "SCAN_ONLY"
        elif scan == "NO_ATTEMPT":
            verdict, rreason, reason = "NOT_RUN", "NO_ATTEMPT", "NO_ATTEMPT"
        elif scan == "UNSUPPORTED":
            reason = reason or "UNSUPPORTED_KIND"
            verdict, rreason = "UNSUPPORTED", reason
        else:
            reason = reason or "NOT_FOUND"
            verdict, rreason = "MAPPING_ERROR", reason
        scans[scan] += 1
        verdicts[verdict] += 1
        counters = p.get("counters", {"attempts": 4, "successes": 0, "vacuous": 0})
        rows.append({
            "id": p["id"], "kind": p.get("kind", "cover-property"), "name": f"tb.dut.{p['id']}", "label": p["id"],
            "source": {"plan": [0, 12, 3], "coverage": None if counters is None else [0, 12, 3]},
            "counters": counters, "scan": scan, "reason": reason, "message": None, "warnings": [],
            "point_key": None if counters is None else "k", "model_key": "m", "run_key": None if counters is None else "r",
        })
        results.append({"id": p["id"], "scan": scan, "verdict": verdict, "reason": rreason,
                        "backends": {}, "evidence": [], "warnings": []})
    if exit_code is None:
        kinds = {p["scan"] for p in points}
        exit_code = 2 if "MAPPING_ERROR" in kinds else 4 if kinds & {"NO_ATTEMPT", "UNSUPPORTED"} else 0
    directory.mkdir(parents=True, exist_ok=True)
    write_json(directory / "points.json", {"schema": "kirimasim-unr.points/1", "points": rows})
    write_json(directory / "report.json", {
        "schema": "kirimasim-unr.report/1", "mode": "scan", "exit_code": exit_code, "selected": len(rows),
        "unselected": 0, "scan_counts": scans, "verdict_counts": verdicts, "results": results,
        "simulation": {"design": "d" * 64}, "warnings": []})
    write_json(directory / "review-candidates.json", {"schema": "kirimasim-unr.review/1", "candidates": []})
    write_json(directory / "manifest.json", {
        "schema": "kirimasim-unr.manifest/1", "complete": True, "command": "scan", "exit_code": exit_code,
        "inputs": [{"role": "result", "path": "r.json", "sha256": "a" * 64},
                   {"role": "coverage", "path": "c.json", "sha256": "b" * 64}],
        "outputs": [{"path": n, "sha256": sha(directory / n)}
                    for n in ("points.json", "report.json", "review-candidates.json")]})
    return directory


class ReaderCase(unittest.TestCase):
    """A temporary root holding a copy of docs/example, and a service on it."""

    max_frame_bytes = 1024 * 1024

    def setUp(self) -> None:
        self.before = digest_tree(EXAMPLE)
        self._tmp = tempfile.TemporaryDirectory(prefix="kirimasim-vscode-")
        self.root = Path(self._tmp.name) / "root"
        shutil.copytree(EXAMPLE, self.root / "docs" / "example")
        self.service = Service(Root(str(self.root)), max_frame_bytes=self.max_frame_bytes, max_json_depth=64)
        self.ids = 0

    def tearDown(self) -> None:
        self._tmp.cleanup()
        self.assertEqual(digest_tree(EXAMPLE), self.before, "the bundled examples must not change")

    def call(self, method: str, **params: Any) -> dict[str, Any]:
        self.ids += 1
        line = json.dumps({"v": 1, "id": f"t{self.ids}", "method": method, "params": params}).encode()
        return json.loads(self.service.encode(self.service.handle(line)))

    @contextmanager
    def replace_during_read(self, reading, target, replacement, *, partial=False):
        """Replace one input while another file's descriptor is still open."""
        method = "pread" if partial else "read"
        read = getattr(os, method)
        before = reading.stat()
        fired = False

        def replace(fd, *args):
            nonlocal fired
            data = read(fd, *args)
            if not fired and data and os.path.samestat(os.fstat(fd), before):
                fired = True
                other = target.with_suffix(".new")
                other.write_bytes(replacement)
                other.replace(target)
            return data

        with patch.object(os, method, side_effect=replace):
            yield
        self.assertTrue(fired, f"did not read {reading.name}")

    def ok(self, method: str, **params: Any) -> dict[str, Any]:
        response = self.call(method, **params)
        self.assertIn("result", response, response.get("error"))
        return response["result"]

    def fails(self, code: str, method: str, **params: Any) -> dict[str, Any]:
        response = self.call(method, **params)
        self.assertIn("error", response, f"expected {code}, got a result")
        self.assertEqual(response["error"]["code"], code, response["error"])
        return response["error"]

    @staticmethod
    def watched(opened: dict[str, Any]) -> list[str]:
        """The files that the extension watches, as sourcesOf in src/runs.ts collects them."""
        lists = [opened.get(key) for key in ("watchedPaths", "files")]
        paths = {path for paths in lists if isinstance(paths, list) for path in paths}
        paths |= {c["path"] for c in opened.get("coverage", ()) if isinstance(c, dict) and "path" in c}
        if "result" in opened:
            paths.add(opened["result"]["path"])
        return sorted(paths)

    def check_file_events(self, opened: dict[str, Any], *, unchecked: tuple[str, ...] = ()) -> None:
        """Identical bytes change nothing. A real change of any watched file never passes as unchanged."""
        run, watched = opened["runId"], self.watched(opened)
        self.assertTrue(watched)
        same = {"runId": run, "unchecked": [*unchecked]}
        self.assertEqual(self.ok("results.check", runId=run, paths=watched), same)
        for path in watched:
            file = self.root / path
            original = file.read_bytes() if file.exists() else None
            with self.subTest(path=path):
                if original is not None:
                    other = file.with_name("same.new")
                    other.write_bytes(original)
                    other.replace(file)
                    result = self.ok("results.check", runId=run, paths=[path])
                    self.assertEqual(result, {"runId": run, "unchecked": [p for p in unchecked if p == path]})
                for change in ("write", "delete"):
                    if change == "write":
                        file.write_bytes((original or b"") + b"\n")
                    else:
                        file.unlink()
                    if original is None and change == "delete":
                        break
                    result = self.ok("results.check", runId=run, paths=[path])
                    if path in unchecked:
                        self.assertEqual(result, {"runId": run, "unchecked": [path]})
                    else:
                        self.assertEqual(result["changed"]["path"], path)
            if original is not None:
                file.write_bytes(original)
        self.assertEqual(self.ok("results.check", runId=run, paths=watched), same)

    def all_items(self, run_id: str, view: str) -> list[dict[str, Any]]:
        out, cursor = [], None
        while True:
            params: dict[str, Any] = {"runId": run_id, "view": view, "filter": {}, "limit": 500}
            if cursor:
                params["cursor"] = cursor
            page = self.ok("results.list", **params)
            out += page["items"]
            cursor = page["next"]
            if cursor is None:
                return out

    def report(self) -> dict[str, Any]:
        return json.loads((EXAMPLE / "report.json").read_text(encoding="utf-8"))

    def put(self, rel: str, value: Any) -> str:
        write_json(self.root / rel, value)
        return rel

    def variant(self, rel: str, change) -> str:
        doc = copy.deepcopy(self.report())
        change(doc)
        return self.put(rel, doc)


def run_service(root: Path, lines: list[bytes], *args: str, timeout: float = 30) -> subprocess.CompletedProcess:
    """Run the real service in isolated mode, as the extension does, and feed it ``lines``."""
    return subprocess.run(
        [sys.executable, "-I", "-B", str(SERVICE / "main.py"), "--root", str(root), *args],
        input=b"".join(line + b"\n" for line in lines), capture_output=True, timeout=timeout, cwd=os.fspath(root),
    )
