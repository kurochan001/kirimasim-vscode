"""IPC-01 against the reader: the documented exchange, pages, cursors, limits (T08, T10, T23, T32, T33, T34, T35)."""

from __future__ import annotations

import gc
import json
import os
import unittest
from contextlib import redirect_stderr
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from support import ROOT, ReaderCase, run_service, write_json
from kirimasim_reader.errors import ReaderError


def transcript() -> list[dict]:
    text = (ROOT / "docs/interfaces.md").read_text(encoding="utf-8")
    block = text.split("```jsonl\n")[1].split("\n```", 1)[0]
    return [json.loads(line) for line in block.splitlines()]


class ExchangeTests(ReaderCase):
    def test_ui03_instance_filter_retains_ids_and_cursor_conditions(self):
        names = ["tb.u.cp", "tb.v.cp", "tb.u.child.cp", r"tb.u.\a.b ", r"tb.\a.b .cp", "cp"]
        doc = {"schema": "kirimasim.coverage/1", "definitions": "functional-1", "design": "d",
               "directives": [{"kind": "cover-property", "name": name, "source": [0, i, 1],
                               "attempts": 1, "successes": 0, "vacuous": 0} for i, name in enumerate(names)]}
        run = self.ok("results.open", path=self.put("cov.json", doc))["runId"]
        params = {"view": "coverage", "runId": run, "limit": 1}
        filt = {"instance": "tb.u", "kind": "cover-property"}
        first = self.ok("results.list", **params, filter=filt)
        self.assertEqual((first["matched"], first["total"], first["items"][0]["itemId"]), (2, 6, "p1"))
        other = self.ok("results.list", **params, filter={"instance": r"tb.\a.b"})
        self.assertEqual(other["items"][0]["itemId"], "p5")
        self.fails("STALE_REFERENCE", "results.list", **params, filter={"instance": "tb.v"}, cursor=first["next"])
        second = self.ok("results.list", **params, filter=filt, cursor=first["next"])
        self.assertEqual(second["items"][0]["itemId"], "p4")
        self.assertIsNone(second["next"])
        self.assertEqual(self.ok("results.detail", runId=run, itemId="p4")["name"], names[3])
        self.assertEqual(self.ok("results.list", **params, filter=filt | {"kind": "cover-sequence"})["matched"], 0)
        for item_id in ["p0", "p01", "p-1", "p7", "p１", "p" + "9" * 5000, None]:
            self.fails("STALE_REFERENCE", "results.detail", runId=run, itemId=item_id)

    def test_t32_file_events_of_every_kind_of_result(self):
        for path in ("report.json", "design.json", "coverage.json", "control-coverage.json", "byte-demo.json",
                     "runs/example/idle-result.json", "regression", "scan", "scan-drive", "analyze"):
            with self.subTest(result=path):
                self.check_file_events(self.ok("results.open", path="docs/example/" + path))

    def test_t32_file_events_of_links_and_of_files_that_were_not_read(self):
        report, plan = "docs/example/report.json", "docs/example/formal-plan.json"
        link = self.root / "alias.json"
        link.symlink_to(plan)
        run = self.ok("results.open", path=report, plan="alias.json")["runId"]
        self.assertEqual(self.ok("results.check", runId=run, paths=["alias.json", plan])["unchecked"], [])
        link.unlink()
        link.symlink_to(report)
        self.assertEqual(self.ok("results.check", runId=run, paths=["alias.json"])["changed"]["path"], "alias.json")
        link.unlink()
        link.symlink_to(plan)
        # Only the names of this view select a file. Any other name is returned without being opened.
        others = ["docs/example/design.json", "../outside.json", "/etc/hosts", ""]
        with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
            self.assertEqual(self.ok("results.check", runId=run, paths=others)["unchecked"], others)
            self.assertEqual({Path(call.args[0]).name for call in read.call_args_list}, {"report.json", "formal-plan.json"})
        # One changed input is enough, whichever file was reported.
        self.put(plan, {})
        self.assertEqual(self.ok("results.check", runId=run, paths=[report])["changed"]["path"], plan)
        for bad in ({}, {"paths": report}, {"paths": [1]}, {"paths": [report], "path": report}):
            self.fails("INVALID_INPUT", "results.check", runId=run, **bad)
        self.ok("results.close", runId=run)
        self.fails("STALE_REFERENCE", "results.check", runId=run, paths=[report])

    def test_t14_escaped_instance_from_code_filters_the_same_code_and_directives(self):
        path = r"demo.\scope.0 [2].\inst.with[0] "
        names = [path, path + ".child", path.replace("[0]", "[1]"), path.replace(" [2]", "[2]")]
        doc = {"schema": "kirimasim.coverage/1", "definitions": "functional-1", "design": "d",
               "directives": [{"kind": "cover-property", "name": name + r".\cp.a[1] ", "source": [0, 5, 3],
                               "attempts": 1, "successes": 1, "vacuous": 0} for name in names],
               "code": {"definitions": "code-1", "kinds": ["branch"], "scopes": ["demo"], "unmeasured": [],
                        "points": [{"kind": "branch", "instance": name, "source": [0, 3, 5],
                                    "ordinal": i, "arm": arm, "count": i}
                                   for name in names for i, arm in enumerate(("true", "false"))]}}
        run = self.ok("results.open", path=self.put("escaped.json", doc))["runId"]
        first = self.all_items(run, "code")[0]
        self.assertEqual(first["instance"], path)
        for instance in (first["instance"], path.rstrip()):
            with self.subTest(instance=instance):
                query = {"runId": run, "filter": {"instance": instance}}
                page = self.ok("results.list", **query, view="coverage")
                self.assertEqual(page["matched"], 1)
                self.assertEqual(page["items"][0]["name"], path + r".\cp.a[1] ")
                page = self.ok("results.list", **query, view="code", limit=1)
                self.assertEqual((page["matched"], page["total"]), (2, 8))
                self.assertEqual(page["items"][0], first)
                if instance == path:
                    self.fails("STALE_REFERENCE", "results.list", runId=run, view="code",
                               filter={"instance": path.rstrip()}, cursor=page["next"])
                more = self.ok("results.list", **query, view="code", cursor=page["next"])
                self.assertEqual(more["items"][0]["arm"], "false")
                self.assertEqual(more["items"][0]["instance"], path)
        for name in (path + " ", path + ".child "):
            self.assertEqual(self.ok("results.list", runId=run, view="code", filter={"instance": name})["matched"], 0)

    def test_ui03_instance_filter_scope(self):
        unr = self.ok("results.open", path="docs/example/scan")["runId"]
        for name, n in [("tb.dut", 2), ("tb", 0), ("other.dut", 0)]:
            page = self.ok("results.list", runId=unr, view="unr", filter={"instance": name})
            self.assertEqual(page["matched"], n)
        formal = self.ok("results.open", path="docs/example/report.json")["runId"]
        self.fails("INVALID_INPUT", "results.list", runId=formal, view="formal", filter={"instance": "tb.dut"})
        self.fails("INVALID_INPUT", "results.list", runId=formal, view="formal", filter={"file": "formal.json"})
        for bad in ["", " ", 1, None]:
            self.fails("INVALID_INPUT", "results.list", runId=unr, view="unr", filter={"instance": bad})

    def test_ui03_state_filter_separates_what_was_reached(self):
        def matched(run, view, **more):
            return [self.ok("results.list", runId=run, view=view, filter={"state": state, **more})["matched"]
                    for state in ("reached", "missed", "unmeasured")]
        sample = self.ok("results.open", path="docs/example/coverage.json")["runId"]
        self.assertEqual(matched(sample, "code"), [10, 2, 1])
        self.assertEqual(matched(sample, "code", kind="branch"), [1, 1, 0])
        self.assertEqual(matched(sample, "bins"), [1, 1, 1], "a default bin belongs to none")
        self.assertEqual(matched(sample, "instances"), [0, 1, 0])
        missed = self.ok("results.list", runId=sample, view="code", filter={"state": "missed"})["items"]
        self.assertEqual([(i["kind"], i["source"][1], i["arm"]) for i in missed], [("branch", 24, "false"), ("line", 25, "")])
        signals = self.ok("results.open", path="docs/example/toggle.json")["runId"]
        rows = self.ok("results.list", runId=signals, view="toggle")["items"]
        self.assertEqual(matched(signals, "toggle"), [sum(i["status"] in wanted for i in rows)
                                                      for wanted in (("covered",), ("partial", "zero"), ("unmeasured",))])
        self.assertEqual(sum(matched(signals, "toggle")), len(rows))
        # Expression outcomes do not decide the icon of an instance, but the lists below it show them.
        control = self.ok("results.open", path="docs/example/control-coverage.json")["runId"]
        self.assertEqual(matched(control, "code", kind="expression"), [6, 3, 0])
        self.assertEqual(matched(control, "instances"), [0, 1, 0])
        unr = self.ok("results.open", path="docs/example/scan")["runId"]
        self.assertEqual(matched(unr, "unr"), [sum(i["scan"] == scan for i in self.ok("results.list", runId=unr, view="unr")["items"])
                                               for scan in ("HIT", "MISS", "UNSUPPORTED")])
        formal = self.ok("results.open", path="docs/example/report.json")["runId"]
        self.assertEqual(self.fails("INVALID_INPUT", "results.list", runId=formal, view="formal",
                                    filter={"state": "missed"})["field"], "filter.state")
        for bad in ["", "zero", 1, None]:
            self.fails("INVALID_INPUT", "results.list", runId=unr, view="unr", filter={"state": bad})

    def test_documented_exchange(self):
        """Replay the V0 example, taking run IDs, item IDs and cursors from the responses."""
        messages = transcript()
        names: dict[str, str] = {}
        for request, expected in zip(messages[::2], messages[1::2]):
            params = json.loads(json.dumps(request["params"]))
            for key in ("runId", "itemId", "cursor"):
                if key in params:
                    params[key] = names[params[key]]
            line = json.dumps({**request, "params": params}).encode()
            actual = json.loads(self.service.encode(self.service.handle(line)))
            self.assertIn("result", actual, actual.get("error"))

            def learn(doc, got):
                if isinstance(doc, dict):
                    for key, value in doc.items():
                        if key in ("runId", "itemId", "next") and isinstance(value, str):
                            names[value] = got[key]
                        else:
                            learn(value, got[key])
                elif isinstance(doc, list):
                    for a, b in zip(doc, got):
                        learn(a, b)

            learn(expected["result"], actual["result"])
            rename = {v: k for k, v in names.items()}

            def back(doc):
                if isinstance(doc, dict):
                    return {k: (rename.get(v, v) if k in ("runId", "itemId", "next") else back(v)) for k, v in doc.items()}
                if isinstance(doc, list):
                    return [back(v) for v in doc]
                return doc

            self.assertEqual({**actual, "result": back(actual["result"])}, expected)

    def test_hello(self):
        self.assertEqual(self.ok("hello")["capabilities"],
                         ["results.open", "results.list", "results.detail", "results.close", "results.waveform",
                          "results.check"])

    def test_t35_internal_error_does_not_log_input_or_traceback(self):
        def fail(params):
            raise ValueError(f"{self.root} {params['path']}")

        self.service.methods["results.open"] = fail
        with redirect_stderr(StringIO()) as log:
            error = self.fails("INTERNAL_ERROR", "results.open", path="private-sentinel.json")
        self.assertEqual(log.getvalue(), "kirimasim-reader: internal error: ValueError\n")
        self.assertNotIn("private-sentinel", str(error))
        self.assertIn("capabilities", self.ok("hello"))

    def test_t33_cursors(self):
        run = self.ok("results.open", path="docs/example/report.json")["runId"]
        first = self.ok("results.list", runId=run, view="formal", filter={}, limit=1)
        self.fails("STALE_REFERENCE", "results.list", runId=run, view="formal", filter={"kind": "cover"}, limit=1,
                   cursor=first["next"])
        second = self.ok("results.list", runId=run, view="formal", filter={}, limit=1, cursor=first["next"])
        self.assertEqual([i["id"] for i in first["items"] + second["items"]], ["cp_10", "cp_11"])
        filtered = self.ok("results.list", runId=run, view="formal", filter={"status": "NOT_REACHED"})
        self.assertEqual((filtered["total"], filtered["matched"], [i["id"] for i in filtered["items"]]),
                         (2, 1, ["cp_11"]))
        self.ok("results.close", runId=run)
        self.fails("STALE_REFERENCE", "results.list", runId=run, view="formal", filter={}, limit=1, cursor=first["next"])
        self.fails("STALE_REFERENCE", "results.detail", runId=run, itemId="p1")
        self.fails("STALE_REFERENCE", "results.close", runId=run)

    def test_t33_reuse_only_identical_continuations_within_one_run(self):
        path = "docs/example/control-coverage.json"
        run = self.ok("results.open", path=path)["runId"]
        other = self.ok("results.open", path=path)["runId"]
        filters = [{"kind": kind, "instance": "control"} for kind in ("expression", "fsm")]

        def page(rid, filt, limit=3, cursor=None):
            return self.ok("results.list", runId=rid, view="code", filter=filt, limit=limit, cursor=cursor)

        first = [page(run, f) for f in filters]
        self.assertNotEqual(first[0]["next"], first[1]["next"])
        for _ in range(10):
            for f, original in zip(filters, first):
                self.assertEqual(page(run, dict(reversed(f.items()))), original)
        current = self.service.store.get(run)
        self.assertEqual(len(current.cursors), 2)
        token = first[0]["next"]
        next_page = page(run, filters[0], cursor=token)
        self.assertNotEqual(next_page["next"], token)
        self.assertEqual(page(run, filters[0], limit=6)["next"], next_page["next"])
        self.assertEqual(page(run, filters[0], limit=1, cursor=token)["items"], next_page["items"][:1])
        other_token = page(other, filters[0])["next"]
        self.assertNotEqual(other_token, token)
        self.fails("STALE_REFERENCE", "results.list", runId=other, view="code", filter=filters[0], cursor=token)
        self.ok("results.close", runId=run)
        self.assertEqual(page(other, filters[0], cursor=other_token)["items"], next_page["items"])

    def test_t33_cursor_cannot_alias_a_page_after_reconnection(self):
        from kirimasim_reader.server import Service
        run = self.ok("results.open", path="docs/example/report.json")["runId"]
        old = self.ok("results.list", runId=run, view="formal", limit=1)["next"]
        self.service = Service(self.service.root, max_frame_bytes=self.max_frame_bytes, max_json_depth=64)
        new = self.ok("results.open", path="docs/example/report.json")["runId"]
        current = self.ok("results.list", runId=new, view="formal", limit=1)["next"]
        self.fails("STALE_REFERENCE", "results.list", runId=new, view="formal", cursor=old)
        self.assertEqual(self.ok("results.list", runId=new, view="formal", cursor=current)["matched"], 2)

    def test_list_parameters(self):
        run = self.ok("results.open", path="docs/example/report.json")["runId"]
        for limit in (0, 501, True, 1.0):
            with self.subTest(limit=limit):
                self.assertEqual(self.fails("INVALID_INPUT", "results.list", runId=run, view="formal", limit=limit)["field"], "limit")
        self.assertEqual(self.fails("INVALID_INPUT", "results.list", runId=run, view="unr")["field"], "view")
        self.assertEqual(self.fails("INVALID_INPUT", "results.list", runId=run, view="formal", filter={"id": "x"})["field"], "filter.id")
        self.assertEqual(self.ok("results.list", runId=run, view="formal")["matched"], 2)

    def test_t10_501_items(self):
        doc = {"schema": "kirimasim-formal/1", "backend": "native", "top": "m", "depth": 2, "assumptions": [],
               "status": "INCONCLUSIVE",
               "properties": [{"id": f"c{i:03d}", "kind": "cover", "status": "NOT_REACHED"} for i in range(501)]}
        self.put("big.json", doc)
        run = self.ok("results.open", path="big.json")["runId"]
        first = self.ok("results.list", runId=run, view="formal", filter={}, limit=500)
        second = self.ok("results.list", runId=run, view="formal", filter={}, limit=500, cursor=first["next"])
        ids = [i["id"] for i in first["items"] + second["items"]]
        self.assertEqual(ids, [f"c{i:03d}" for i in range(501)])
        self.assertEqual(len({i["itemId"] for i in first["items"] + second["items"]}), 501)
        self.assertIsNone(second["next"])

    def test_t08_quarantine_keeps_other_runs(self):
        run = self.ok("results.open", path="docs/example/report.json")["runId"]
        (self.root / "bad").mkdir()
        cases = {
            "unknown.json": (b'{"schema":"other-tool/3"}', "UNSUPPORTED_SCHEMA"),
            "newer.json": (b'{"schema":"kirimasim-formal/2"}', "UNSUPPORTED_SCHEMA"),
            "dup.json": (b'{"schema":"kirimasim-formal/1","schema":"kirimasim-formal/1"}', "INVALID_INPUT"),
            "cut.json": ((self.root / "docs/example/report.json").read_bytes()[:-30], "INVALID_INPUT"),
            "nan.json": (b'{"schema":"kirimasim-formal/1","depth":NaN}', "INVALID_INPUT"),
            "bom.json": (b'\xef\xbb\xbf{}', "INVALID_INPUT"),
            "latin1.json": (b'{"a":"\xe9"}', "INVALID_INPUT"),
            "noschema.json": (b'[]', "INVALID_INPUT"),
            "array-schema.json": (b'{"schema":[]}', "INVALID_INPUT"),
            "object-schema.json": (b'{"schema":{}}', "INVALID_INPUT"),
            "deep.json": (b"[" * 100 + b"]" * 100, "LIMIT_EXCEEDED"),
        }
        for name, (data, code) in cases.items():
            with self.subTest(name):
                (self.root / "bad" / name).write_bytes(data)
                error = self.fails(code, "results.open", path=f"bad/{name}")
                self.assertEqual(error["path"], f"bad/{name}")
        self.assertEqual(self.ok("results.list", runId=run, view="formal")["total"], 2)

    def test_t23_references_outside_the_root(self):
        outside = self.root.parent / "outside.json"
        outside.write_bytes((self.root / "docs/example/report.json").read_bytes())
        os.symlink(outside, self.root / "link.json")
        for path in ("../outside.json", str(outside), "command:workbench.action.reloadWindow",
                     "https://example.com/report.json", "link.json", "~/report.json"):
            with self.subTest(path):
                self.fails("REFUSED", "results.open", path=path)
        os.mkfifo(self.root / "fifo.json")
        self.fails("REFUSED", "results.open", path="fifo.json")

    def test_t32_changed_input_withholds_evidence(self):
        run = self.ok("results.open", path="docs/example/report.json")["runId"]
        report = self.root / "docs/example/report.json"
        doc = json.loads(report.read_text(encoding="utf-8"))
        doc["properties"][0]["trace"][0]["en"] = 0
        write_json(report, doc)
        detail = self.ok("results.detail", runId=run, itemId="p1")
        self.assertNotIn("trace", detail)
        self.assertIn("changed", detail["changed"]["reason"])
        self.assertEqual(detail["status"], "COVERED", "the old result stays visible with the change")
        outside = self.root.parent / "evil.json"
        outside.write_text("{}")
        report.unlink()
        report.symlink_to(outside)
        detail = self.ok("results.detail", runId=run, itemId="p1")
        self.assertIn("leaves the root", detail["changed"]["reason"])

    def test_t32_selected_link_changes_even_if_the_original_target_is_unchanged(self):
        link = self.root / "latest.json"
        link.symlink_to("docs/example/report.json")
        run = self.ok("results.open", path="latest.json")["runId"]
        link.unlink()
        link.symlink_to(self.put("other.json", self.report()))
        detail = self.ok("results.detail", runId=run, itemId="p1")
        self.assertNotIn("trace", detail)
        self.assertEqual(detail["changed"]["path"], "latest.json")

    def test_env06_root_replaced_after_resolution(self):
        original = self.service.root.resolve("docs/example/report.json")
        old = self.root.with_name("old")
        self.root.rename(old)
        self.root.symlink_to(old, target_is_directory=True)
        with self.assertRaises(ReaderError) as caught:
            self.service.root.read(original)
        self.assertEqual(caught.exception.code, "REFUSED")

    def test_env06_a_directory_replaced_by_a_link_after_the_check(self):
        inside = self.root / "d"
        inside.mkdir()
        (inside / "r.json").write_text((self.root / "docs/example/report.json").read_text(encoding="utf-8"))
        outside = self.root.parent / "outside"
        outside.mkdir()
        (outside / "r.json").write_text("{}")
        real = self.service.root.resolve("d/r.json")
        inside.rename(self.root / "d-real")
        inside.symlink_to(outside, target_is_directory=True)
        with self.assertRaises(ReaderError) as caught:
            self.service.root.read(real)
        self.assertEqual(caught.exception.code, "REFUSED")

    def test_lone_surrogates_are_refused_and_the_service_goes_on(self):
        self.put("key.json", {**self.report(), "\udc80": "value"})
        self.assertIn("surrogate", self.fails("INVALID_INPUT", "results.open", path="key.json")["message"])
        self.put("s.json", {**self.report(), "top": "\udc80"})
        self.assertIn("surrogate", self.fails("INVALID_INPUT", "results.open", path="s.json")["message"])
        for escape, accepted in ((r"\uD800", False), (r"\uDFFF x", False), (r"\uD83D\uDE00", True), (r"\\ud800", True)):
            (self.root / "e.json").write_text(json.dumps({**self.report(), "top": "@"}).replace("@", escape))
            if accepted:
                self.ok("results.open", path="e.json")
            else:
                self.assertIn("surrogate", self.fails("INVALID_INPUT", "results.open", path="e.json")["message"])
        line = b'{"v":1,"id":"\\ud800","method":"hello","params":{}}'
        response = json.loads(self.service.encode(self.service.handle(line)))
        self.assertEqual((response["id"], response["error"]["code"]), (None, "INVALID_INPUT"))
        self.ok("hello")

    def test_the_collector_rests_only_while_a_result_is_read(self):
        path = self.put("r.json", self.report())
        states = []
        resolve = type(self.service.root).resolve
        with patch.object(type(self.service.root), "resolve", autospec=True,
                          side_effect=lambda *a, **k: (states.append(gc.isenabled()), resolve(*a, **k))[1]):
            self.ok("results.open", path=path)
            self.assertTrue(gc.isenabled())
            self.fails("INVALID_INPUT", "results.open", path="missing.json")
            self.assertTrue(gc.isenabled())
        self.assertEqual(set(states), {False})
        self.addCleanup(gc.enable)
        gc.disable()  # An owner that turned it off keeps it off.
        self.ok("results.open", path=path)
        self.assertFalse(gc.isenabled())

    def test_json_depth_boundary_for_mixed_containers(self):
        for count in (63, 64):
            nested = 0
            for level in range(count):
                nested = [nested] if level % 2 else {"a": nested}
            path = self.put("nested.json", {**self.report(), "other": nested})
            if count == 63:
                self.ok("results.open", path=path)
            else:
                self.fails("LIMIT_EXCEEDED", "results.open", path=path)

    def test_t34_exact_response_size_counts_the_encoded_envelope(self):
        request = b'{"v":1,"id":"a","method":"results.open","params":{"path":"docs/example/report.json"}}'
        reply = self.service.encode(self.service.handle(request))
        self.service.max_frame_bytes = len(reply)
        self.assertIn("result", self.service.handle(request.replace(b'"a"', b'"b"')))
        self.service.max_frame_bytes -= 1
        over = self.service.encode(self.service.handle(request.replace(b'"a"', b'"c"')))
        self.assertLessEqual(len(over), self.service.max_frame_bytes)
        self.assertEqual(json.loads(over)["error"]["code"], "LIMIT_EXCEEDED")
        self.assertEqual(json.loads(over)["id"], "c")
        self.assertEqual(len(self.service.store.runs), 2)

    def test_an_open_that_cannot_be_answered_leaves_no_run(self):
        doc = self.report()
        doc["assumptions"] = [f"assumption_{i:08d}" for i in range(80_000)]
        self.put("big.json", doc)
        error = self.fails("LIMIT_EXCEEDED", "results.open", path="big.json")
        self.assertIn("as text", error["retry"])
        self.assertEqual(self.service.store.runs, {})


class ProcessTests(unittest.TestCase):
    """The real service process: framing, limits and the protocol version (T11, T34, T35)."""

    def test_frame_limits(self):
        limit = 200
        base = {"v": 1, "id": "q", "method": "hello", "params": {"pad": ""}}
        empty = len(json.dumps(base, separators=(",", ":")))
        exact = json.dumps({**base, "params": {"pad": "x" * (limit - empty)}}, separators=(",", ":")).encode()
        over = json.dumps({**base, "id": "r", "params": {"pad": "y" * (limit - empty + 1)}}, separators=(",", ":")).encode()
        self.assertEqual((len(exact), len(over)), (limit, limit + 1))
        done = run_service(ROOT, [exact, over, b'{"v":1,"id":"after","method":"hello","params":{}}'],
                           "--max-frame-bytes", str(limit))
        lines = [json.loads(line) for line in done.stdout.splitlines()]
        self.assertEqual(len(lines), 3)
        self.assertIn("result", lines[0])
        self.assertEqual((lines[1]["id"], lines[1]["error"]["code"], lines[1]["error"]["limit"]), (None, "LIMIT_EXCEEDED", limit))
        self.assertEqual(lines[2]["id"], "after")

    def test_response_over_the_limit(self):
        request = b'{"v":1,"id":"q","method":"results.open","params":{"path":"docs/example/scan"}}'
        done = run_service(ROOT, [request], "--max-frame-bytes", "300")
        (line,) = done.stdout.splitlines()
        self.assertLessEqual(len(line), 300)
        self.assertEqual(json.loads(line)["error"]["code"], "LIMIT_EXCEEDED")

    def test_t11_protocol_version_and_bad_frames(self):
        done = run_service(ROOT, [b'{"v":2,"id":"q1","method":"hello","params":{}}', b"not json",
                                  b'{"v":1,"id":"q1","method":"hello","params":{}}',
                                  b'{"v":1,"id":"q1","method":"hello","params":{}}',
                                  b'{"v":1,"id":"q2","method":"runs.start","params":{}}'])
        first, broken, hello, again, unknown = (json.loads(line) for line in done.stdout.splitlines())
        self.assertEqual((first["error"]["code"], first["error"]["supported"]), ("UNSUPPORTED_PROTOCOL", [1]))
        self.assertEqual((broken["id"], broken["error"]["code"]), (None, "INVALID_INPUT"))
        self.assertIn("result", hello)
        self.assertEqual(again["error"]["code"], "INVALID_INPUT", "an id is used once per connection")
        self.assertEqual(unknown["error"]["code"], "UNAVAILABLE", "V0 starts no run")

    def test_t35_no_secrets_in_diagnostics(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            doc = json.loads((ROOT / "docs/example/runs/example/idle-result.json").read_text())
            doc["args"] += ["+password=hunter2-secret", "--token=tok-secret"]
            Path(tmp, "r.json").write_text(json.dumps(doc))
            done = run_service(Path(tmp), [b'{"v":1,"id":"q","method":"results.open","params":{"path":"r.json"}}'])
            self.assertIn(b"hunter2-secret", done.stdout, "the result itself is shown")
            self.assertNotIn(b"secret", done.stderr)
            self.assertNotIn(tmp.encode(), done.stderr)

    def test_root_must_exist(self):
        done = run_service(ROOT, [], "--root", str(ROOT / "no-such-directory"))
        self.assertEqual(done.returncode, 2)


if __name__ == "__main__":
    unittest.main()
