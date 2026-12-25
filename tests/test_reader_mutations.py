"""Damaged results never make the reader fail with an internal error.

One place of a bundled example after another is removed, gets a value of another type or an unknown word, in a
temporary copy. Then the reader is asked for all that the views ask. Any refusal is fine. A place that differs
from an earlier one of the same example only in its index is left out.
"""

from __future__ import annotations

import hashlib
import json
import traceback
import unittest
from collections.abc import Iterator
from contextlib import redirect_stderr
from io import StringIO
from pathlib import Path
from typing import Any
from unittest.mock import patch

from support import EXAMPLE, ReaderCase, Root, Service
from kirimasim_reader.errors import ReaderError

REMOVED = object()


def places(doc: Any) -> Iterator[tuple[tuple[str, ...], Any, Any]]:
    """Every value of a document, as its path without the indices, its container and its key."""
    stack = [((), doc)]
    while stack:
        path, value = stack.pop()
        for key in list(value) if isinstance(value, dict) else range(len(value)) if isinstance(value, list) else ():
            below = (*path, "[]" if isinstance(value, list) else key)
            yield below, value, key
            stack.append((below, value[key]))


def damages(value: Any) -> tuple[Any, ...]:
    """The value is missing, has another type, or is a word that no version writes yet."""
    return (REMOVED, 7 if isinstance(value, (str, list, dict)) else "7", *(["x"] if isinstance(value, str) else []))


class MutationTests(ReaderCase):
    def setUp(self) -> None:
        super().setUp()
        self.failures: dict[str, str] = {}
        # No example has cover statements beside code points.
        for name in ("coverage", "control-coverage", "toggle"):
            doc = json.loads((EXAMPLE / f"{name}.json").read_text(encoding="utf-8"))
            cover = {"source": [0, 9, 3], "attempts": 4}
            top = doc["code"]["points"][0]["instance"]
            doc["directives"] = [dict(cover, kind="cover-property", name=top + ".a", successes=1, vacuous=0),
                                 dict(cover, kind="cover-sequence", name=top + ".\\u.1 .s", matches=0)]
            self.put(f"docs/example/{name}-with-covers.json", doc)
        self.files = {p: p.read_bytes() for p in sorted((self.root / "docs/example").rglob("*"))
                      if p.suffix in (".json", ".jsonl")}

    def watch(self, name: str, method: Any) -> Any:
        def call(params: dict[str, Any]) -> dict[str, Any]:
            try:
                return method(params)
            except ReaderError:
                raise
            except Exception as exc:
                at = traceback.extract_tb(exc.__traceback__)[-1]
                self.failures.setdefault(f"{type(exc).__name__} at {Path(at.filename).name}:{at.lineno}", f"{name} {params}")
                raise
        return call

    def rewrite(self, file: Path, data: bytes) -> list[Path]:
        """Write the file and its new digest wherever the old one is recorded, so that the content is read at all."""
        written, todo = [], [(file, data)]
        while todo:
            path, new = todo.pop()
            path.write_bytes(new)
            written.append(path)
            old, digest = (hashlib.sha256(content).hexdigest().encode() for content in (self.files[path], new))
            todo += [(other, text.replace(old, digest)) for other, text in self.files.items() if old in text and other not in written]
        return written

    def ask_everything(self, file: Path) -> None:
        self.service = Service(Root(str(self.root)), max_frame_bytes=1 << 20, max_json_depth=64)
        self.service.methods = {name: self.watch(name, method) for name, method in self.service.methods.items()}
        folder = next((d for d in file.parents if (d / "manifest.json").exists() or (d / "regression.json").exists()), None)
        for target in filter(None, (file, folder)):
            path = target.relative_to(self.root).as_posix()
            opened = self.call("results.open", path=path).get("result")
            if not opened:
                continue
            run = opened["runId"]
            self.call("results.check", runId=run, paths=[path])
            self.call("results.waveform", runId=run, index=0)
            for view in list(self.service.store.get(run).opened.views):
                self.call("results.list", runId=run, view=view, filter={"state": "missed", "instance": "tb"})
                page = self.call("results.list", runId=run, view=view).get("result", {"items": []})
                # Reading all inputs again for every item takes most of the time, and results.check did it once.
                with patch.object(Service, "_changed", return_value=None):
                    for item in page["items"][:4]:
                        self.call("results.detail", runId=run, itemId=item["itemId"])
                        self.call("results.waveform", runId=run, itemId=item["itemId"], index=0)

    def test_t08_damaged_results_give_no_internal_error(self):
        seen = set()
        for file, text in self.files.items():
            lines = file.suffix == ".jsonl"
            doc = [json.loads(line) for line in text.splitlines()] if lines else json.loads(text)
            example = file.relative_to(self.root / "docs/example").parts[0]
            schema = doc.get("schema", file.name) if isinstance(doc, dict) else file.name
            for path, holder, key in list(places(doc)):
                value = holder[key]
                place = (example, schema, path, type(value))
                if place in seen:
                    continue
                seen.add(place)
                for other in damages(value):
                    if other is REMOVED:
                        del holder[key]
                    else:
                        holder[key] = other
                    data = "".join(json.dumps(row) + "\n" for row in doc) if lines else json.dumps(doc)
                    if other is REMOVED and isinstance(holder, list):
                        holder.insert(key, value)
                    else:
                        holder[key] = value
                    written = self.rewrite(file, data.encode())
                    with redirect_stderr(StringIO()):
                        self.ask_everything(file)
                    for changed in written:
                        changed.write_bytes(self.files[changed])
        self.assertGreater(len(seen), 1000)
        self.assertEqual(self.failures, {})


if __name__ == "__main__":
    unittest.main()
