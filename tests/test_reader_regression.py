"""IO-06/T15/T36. Completion metadata, JSONL attempt identity and explicit log previews."""

import json
import os
import unittest
from unittest.mock import patch

from support import ReaderCase, write_json


class RegressionTests(ReaderCase):
    def setUp(self):
        super().setUp()
        self.path = "docs/example/regression"
        self.directory = self.root / self.path
        self.meta = self.directory / "regression.json"
        self.lines = self.directory / "results.jsonl"
        self.record = json.loads(self.meta.read_bytes())
        self.rows = [json.loads(line) for line in self.lines.read_bytes().splitlines()]

    def put_rows(self, *rows):
        self.lines.write_bytes(b"".join((row if isinstance(row, bytes) else json.dumps(row).encode()) + b"\n"
                                       for row in rows))

    def test_pair_entry_points_and_attempts(self):
        for selection in ("", "/regression.json", "/results.jsonl"):
            opened = self.ok("results.open", path=self.path + selection)
            self.assertEqual(opened["kind"], "regression")
            self.assertTrue(opened["finished"])
            self.assertFalse(opened["partial"])
            self.assertNotIn("status", opened)
            self.assertEqual(opened["selection"]["not_selected"], "2")
            self.assertEqual(opened["planDigest"], self.record["plan"]["digest"])
            self.assertEqual(opened["total"], 5)
            run = opened["runId"]
            items = self.all_items(run, "regression")
            self.assertEqual([(row["kind"], row["seed"], row["attempt"], row["status"]) for row in items], [
                ("build", None, "1", "pass"), ("test", "17", "1", "pass"),
                ("test", "23", "1", "known failure"), ("test", "23", "2", "pass"),
                ("test", None, "1", "skipped")])
            self.assertTrue(items[3]["wave"])
            self.assertEqual(self.ok("results.detail", runId=run, itemId="p3")["known_issue"], "demo-1")
            self.assertNotIn("command", items[2])
            page = self.ok("results.list", runId=run, view="regression", filter={"kind": "test"}, limit=2)
            self.assertEqual(page["matched"], 4)
            self.fails("STALE_REFERENCE", "results.list", runId=run, view="regression",
                       filter={"kind": "build"}, cursor=page["next"])

    def test_t15_opening_either_file_or_directory_reads_each_member_once(self):
        for name in ("", "/regression.json", "/results.jsonl"):
            with self.subTest(name=name), patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
                opened = self.ok("results.open", path=self.path + name)
                self.assertEqual(opened["total"], 5)
                self.assertCountEqual([call.args[0] for call in read.call_args_list],
                                      [str(self.meta.resolve()), str(self.lines.resolve())])

    def test_t15_run_replaced_between_plan_and_rows(self):
        read = self.service.root.read
        for index, suffix in enumerate(("", "/regression.json", "/results.jsonl")):
            with self.subTest(suffix=suffix):
                new = self.root / "next"
                digest = str(index) * 64
                write_json(new / self.meta.name, self.record | {"plan": {"digest": digest}})
                write_json(new / self.lines.name, self.rows[2] | {"seed": 100 + index}, compact=True)

                def swap(real, **kwargs):
                    file = read(real, **kwargs)
                    if file.rel == self.path + "/regression.json":
                        self.directory.rename(self.root / f"previous-{index}")
                        new.rename(self.directory)
                    return file

                path = self.path + suffix
                with patch.object(self.service.root, "read", side_effect=swap):
                    error = self.fails("STALE_REFERENCE", "results.open", path=path)
                self.assertEqual(error["path"], self.path + "/regression.json")
                reopened = self.ok("results.open", path=path)
                self.assertEqual(reopened["planDigest"], digest)
                row, = self.all_items(reopened["runId"], "regression")
                self.assertEqual(row["seed"], str(100 + index))

    def test_t36_rows_change_or_first_appear_while_opening_an_unfinished_run(self):
        write_json(self.meta, self.record | {"finished": False})
        read = self.service.root.read

        def change(real, **kwargs):
            try:
                return read(real, **kwargs)
            finally:
                if real.endswith("/results.jsonl"):
                    self.put_rows(self.rows[2] | {"seed": 42})
                    os.utime(self.lines, (1000, 1000))

        for missing in (False, True):
            with self.subTest(missing=missing):
                if missing:
                    self.lines.unlink()
                else:
                    self.put_rows(self.rows[2])
                with patch.object(self.service.root, "read", side_effect=change):
                    error = self.fails("STALE_REFERENCE", "results.open", path=self.path)
                self.assertEqual(error["path"], self.path + "/results.jsonl")
                reopened = self.ok("results.open", path=self.path)
                self.assertFalse(reopened["finished"])
                row, = self.all_items(reopened["runId"], "regression")
                self.assertEqual(row["seed"], "42")

    def test_t15_redirecting_one_member_cannot_mix_plans_attempts_and_logs(self):
        other = self.root / "another"
        other.mkdir()
        write_json(other / self.meta.name, self.record | {"plan": {"digest": "a" * 64}})
        write_json(other / self.lines.name, self.rows[2] | {"seed": 1234}, compact=True)
        for member in (self.meta, self.lines):
            original = member.read_bytes()
            member.unlink()
            member.symlink_to(other / member.name)
            for name in ("", "/regression.json", "/results.jsonl"):
                with self.subTest(member=member.name, name=name), \
                        patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
                    error = self.fails("REFUSED", "results.open", path=self.path + name)
                    self.assertEqual(error["path"], self.path + "/" + member.name)
                    self.assertFalse(any(call.args[0].startswith(str(other.resolve()) + os.sep)
                                         for call in read.call_args_list))
            alternate = member.with_name(member.name.upper())
            if alternate.is_symlink():
                self.fails("REFUSED", "results.open", path=self.path + "/" + alternate.name)
            member.unlink()
            member.write_bytes(original)
        self.assertEqual(self.ok("results.open", path=self.path)["total"], 5)
        self.assertEqual(self.ok("results.open", path="another")["total"], 1)

    def test_t15_redirect_after_open_withholds_the_log_without_reading_foreign_rows(self):
        run = self.ok("results.open", path=self.path)["runId"]
        other = self.root / self.lines.name
        self.lines.rename(other)
        self.lines.symlink_to(other)
        with patch.object(self.service.root, "read", wraps=self.service.root.read) as read:
            detail = self.ok("results.detail", runId=run, itemId="p3", log=True)
            self.assertEqual(detail["changed"]["path"], self.path + "/" + self.lines.name)
            self.assertNotIn("log", detail)
            self.assertFalse(any(call.args[0] == str(other.resolve()) for call in read.call_args_list))

    def test_t36_directory_link_changes_before_watches_start(self):
        alias = self.root / "current"
        alias.symlink_to(self.directory, target_is_directory=True)
        read = self.service.root.read

        def retarget(real, **kwargs):
            file = read(real, **kwargs)
            if file.rel == self.path + "/results.jsonl":
                alias.unlink()
                alias.symlink_to(self.root, target_is_directory=True)
            return file

        with patch.object(self.service.root, "read", side_effect=retarget):
            error = self.fails("STALE_REFERENCE", "results.open", path="current")
        self.assertEqual(error["path"], "current")
        self.assertTrue(error["retryable"])

    def test_t36_a_directory_link_keeps_the_pair_together_and_checks_for_retargeting(self):
        alias = self.root / "current"
        alias.symlink_to(self.directory, target_is_directory=True)
        runs = []
        for name in ("", "/regression.json", "/results.jsonl"):
            opened = self.ok("results.open", path="current" + name)
            self.assertEqual(opened["directory"], self.path)
            self.assertEqual(opened["total"], 5)
            runs.append(opened["runId"])
        alias.unlink()
        alias.symlink_to(self.root, target_is_directory=True)
        for run in runs:
            detail = self.ok("results.detail", runId=run, itemId="p3", log=True)
            self.assertIn("changed", detail)
            self.assertNotIn("log", detail)

    def test_broken_lines_and_conflicting_duplicates(self):
        one, two = self.rows[:2]
        self.put_rows(one, b'{"schema":', two, b'\xff', dict(two, **{"class": "fail"}),
                      self.rows[2], b'{"x":1,"x":2}', b"", self.rows[4], two)
        opened = self.ok("results.open", path=self.path)
        self.assertTrue(opened["partial"])
        self.assertEqual(opened["rejected"], 7)
        self.assertEqual([w["line"] for w in opened["warnings"]], [2, 4, 5, 7, 8, 10])
        self.assertEqual(opened["warnings"][2]["firstLine"], 3)
        self.assertEqual(opened["warnings"][-1]["firstLine"], 3)
        self.assertEqual([r["line"] for r in self.all_items(opened["runId"], "regression")], [1, 6, 9])
        self.assertEqual(opened["counts"], {"pass": 1, "known failure": 1, "skipped": 1})

    def test_t36_a_bad_verdict_cannot_leave_a_duplicate_pass_in_either_order(self):
        passed, failure, retry = self.rows[1:4]
        broken = dict(passed, **{"class": "fail", "first_error": None, "exit_code": 1})
        for pair in [(passed, broken), (broken, passed), (broken, broken), (passed, broken, passed)]:
            with self.subTest(pair=pair):
                self.put_rows(*pair, failure, retry)
                opened = self.ok("results.open", path=self.path)
                self.assertTrue(opened["partial"])
                self.assertEqual(opened["rejected"], len(pair))
                self.assertEqual(opened["counts"], {"known failure": 1, "pass": 1})
                items = self.all_items(opened["runId"], "regression")
                self.assertEqual([(i["seed"], i["attempt"]) for i in items], [("23", "1"), ("23", "2")])
                duplicates = [(w["firstLine"], w["line"]) for w in opened["warnings"]
                              if w["code"] == "DUPLICATE_ATTEMPT"]
                self.assertEqual(duplicates, [(1, n) for n in range(2, len(pair) + 1)])
                self.assertEqual([w["line"] for w in opened["warnings"] if w.get("field") == "first_error"],
                                 [n for n, row in enumerate(pair, 1) if row is broken])

    def test_t36_only_a_complete_identity_in_the_known_schema_can_conflict(self):
        row = dict(self.rows[1], seed=2**64 - 1, attempt=2**64 - 1)
        other = dict(row, seed=2**64 - 2, directory="other")
        self.put_rows(dict(row, command=[None]), dict(other, seed=False, directory="different"),
                      dict(other, schema="kirimasim-regress.results/2"), b'{"seed":', other, row)
        opened = self.ok("results.open", path=self.path)
        self.assertEqual((opened["total"], opened["rejected"]), (1, 5))
        self.assertEqual(opened["warnings"][0]["field"], "command")
        item, = self.all_items(opened["runId"], "regression")
        self.assertEqual((item["line"], item["seed"], item["attempt"]), (5, str(2**64 - 2), str(2**64 - 1)))
        self.assertTrue(item["hasLog"])
        self.assertEqual([(w["firstLine"], w["line"]) for w in opened["warnings"]
                          if w["code"] == "DUPLICATE_ATTEMPT"], [(1, 6)])

    def test_t36_do_not_infer_attempts_or_log_paths_from_unparseable_objects(self):
        row = self.rows[1]
        prefix = json.dumps(row).encode()[:-1]
        self.put_rows(prefix + b',"seed":17}', prefix + b',"extra":"\xff"}',
                      prefix + b',"extra":' + b"[" * 64 + b"]" * 64 + b"}", row)
        opened = self.ok("results.open", path=self.path)
        self.assertEqual(opened["rejected"], 3)
        self.assertEqual([w["code"] for w in opened["warnings"]], ["INVALID_INPUT", "INVALID_INPUT", "LIMIT_EXCEEDED"])
        item, = self.all_items(opened["runId"], "regression")
        self.assertEqual((item["line"], item["hasLog"]), (4, True))

    def test_t36_conflicts_after_the_warning_limit_still_affect_counts_and_logs(self):
        passed, failure, retry = self.rows[1:4]
        self.put_rows(passed, *([b"{"] * 55), dict(passed, wave=1, directory=failure["directory"]), failure, retry)
        opened = self.ok("results.open", path=self.path)
        self.assertEqual(len(opened["warnings"]), 50)
        self.assertEqual(opened["rejected"], 57)
        self.assertEqual(opened["counts"], {"known failure": 1, "pass": 1})
        items = self.all_items(opened["runId"], "regression")
        self.assertEqual([(i["line"], i["hasLog"]) for i in items], [(58, False), (59, True)])

    def test_t15_directory_variants_require_a_surviving_attempt_before_lookup(self):
        self.put_rows(dict(self.rows[1], directory="case"), dict(self.rows[2], directory="CASE", wave=1),
                      dict(self.rows[3], directory="other", wave=1), dict(self.rows[3], directory="OTHER", wave=1))
        with patch.object(self.service.root, "directory_identity", return_value=(1, 42)) as probe:
            run = self.ok("results.open", path=self.path)["runId"]
            self.assertEqual([os.path.basename(call.args[0]) for call in probe.call_args_list], ["case", "CASE"])
        item, = self.all_items(run, "regression")
        self.assertFalse(item["hasLog"])

    def test_t15_rejected_attempt_sharing_a_directory_withholds_only_the_ambiguous_log(self):
        failure, retry = self.rows[2:4]
        for row in (failure, retry):
            folder = self.directory / row["directory"]
            folder.mkdir(parents=True, exist_ok=True)
            (folder / "output.log").write_text(row["directory"])
        for invalid in ({"wave": 1}, {"attempt": 0}, {"command": [None]}):
            with self.subTest(invalid=invalid):
                broken = dict(failure, seed=77, **invalid)
                self.put_rows(failure, broken, retry)
                opened = self.ok("results.open", path=self.path)
                self.assertEqual(opened["rejected"], 1)
                self.assertEqual(opened["counts"], {"known failure": 1, "pass": 1})
                run = opened["runId"]
                first, second = self.all_items(run, "regression")
                self.assertFalse(first["hasLog"])
                self.assertTrue(first["logUnavailable"])
                self.assertNotIn("logPath", first)
                with patch.object(self.service.root, "read_prefix") as preview:
                    self.fails("REFUSED", "results.detail", runId=run, itemId=first["itemId"], log=True)
                    preview.assert_not_called()
                log = self.ok("results.detail", runId=run, itemId=second["itemId"], log=True)
                self.assertEqual(log["log"]["text"], retry["directory"])

    def test_strict_rows_and_bounded_error_report(self):
        one = self.rows[1]
        bad = [dict(one, **fields) for fields in [
            {"seed": False}, {"attempt": 0}, {"attempt": True}, {"kind": "other"}, {"known": True},
            {"wave": 1}, {"schema": "kirimasim-regress.results/2"}, {"command": [None]}, {"directory": 3},
        ]]
        self.put_rows(*bad, *([b"null"] * 100), dict(one, seed=2**60 + 1, **{"class": "future"}))
        opened = self.ok("results.open", path=self.path)
        self.assertEqual(opened["rejected"], len(bad) + 100)
        self.assertEqual(len(opened["warnings"]), 50)
        item, = self.all_items(opened["runId"], "regression")
        self.assertEqual(item["seed"], str(2**60 + 1))
        self.assertEqual((item["status"], item["class"]), ("unknown", "future"))

    def test_empty_missing_incomplete_and_interrupted(self):
        self.lines.unlink()
        self.fails("INCOMPLETE", "results.open", path=self.path)
        write_json(self.meta, dict(self.record, finished=False))
        pending = self.ok("results.open", path=self.path)
        self.assertTrue(pending["waitingForResults"])
        self.assertIn(self.path + "/results.jsonl", pending["files"])
        self.assertEqual(pending["total"], 0)
        self.lines.touch()
        write_json(self.meta, self.record)
        self.fails("INCOMPLETE", "results.open", path=self.path)
        self.put_rows(self.rows[1])
        write_json(self.meta, dict(self.record, finished=False, interrupted=True, cleanup_error=True))
        opened = self.ok("results.open", path=self.path)
        self.assertTrue(opened["interrupted"] and opened["cleanup_error"])
        self.assertEqual(opened["counts"], {"pass": 1})
        self.assertNotIn("status", opened)
        del self.record["finished"]
        write_json(self.meta, self.record)
        self.assertIsNone(self.ok("results.open", path=self.path)["finished"])

    def test_selective_replay_and_invalid_metadata(self):
        replay = dict(plan_digest=self.record["plan"]["digest"], source="previous",
                      attempts=[dict(item="counter", test="wrap", seed=17)])
        self.record.update(replay=replay, environment={"TOKEN": "not copied"})
        write_json(self.meta, self.record)
        opened = self.ok("results.open", path=self.path)
        self.assertEqual(opened["replay"], {"source": "previous", "attempts": 1, "matched": 1})
        self.assertEqual(opened["counts"], {"pass": 2})  # The build and seed 17.
        self.assertEqual([(w["code"], w["line"]) for w in opened["warnings"]],
                         [("REPLAY_MISMATCH", i) for i in (3, 4, 5)])
        self.assertNotIn("not copied", json.dumps(opened))
        for code, changes in [
            ("INTEGRITY_ERROR", {"plan": {"digest": "malformed"}}),
            ("INTEGRITY_ERROR", {"replay": dict(replay, plan_digest="f" * 64)}),
            ("INTEGRITY_ERROR", {"replay": dict(replay, attempts=replay["attempts"] * 2)}),
            ("INVALID_INPUT", {"finished": 1}),
            ("INVALID_INPUT", {"selection": dict(self.record["selection"], not_selected=True)}),
            ("UNSUPPORTED_SCHEMA", {"schema": "kirimasim-regress.regression/2"}),
        ]:
            write_json(self.meta, dict(self.record, **changes))
            self.fails(code, "results.open", path=self.path)

    def test_t36_replay_selection_counts_seeds_once_and_preserves_retries(self):
        selected = [dict(item="counter", test="wrap", seed=seed) for seed in (23, None, 0)]
        replay = dict(plan_digest=self.record["plan"]["digest"], source="earlier", attempts=selected)
        write_json(self.meta, dict(self.record, replay=replay))
        build, _, failure, retry, skip = self.rows
        unseeded = dict(skip, test="wrap")
        self.put_rows(build, failure, retry, unseeded, dict(retry, item="other"), dict(failure, test="other"))
        opened = self.ok("results.open", path=self.path)
        self.assertTrue(opened["finished"] and opened["partial"])
        self.assertEqual((opened["total"], opened["rejected"]), (4, 2))
        self.assertEqual(opened["replay"]["matched"], 2)
        rows = self.all_items(opened["runId"], "regression")
        self.assertEqual([r["status"] for r in rows], ["pass", "known failure", "pass", "skipped"])
        self.assertTrue(rows[1]["logUnavailable"] and rows[2]["logUnavailable"])
        self.put_rows(build, failure, retry, unseeded, dict(unseeded, seed=0))
        complete = self.ok("results.open", path=self.path)
        self.assertEqual((complete["replay"]["matched"], complete["total"], complete["rejected"]), (3, 5, 0))

    def test_t36_diagnostic_rerun_needs_a_matching_original_even_if_every_line_passed(self):
        build, passed, failure, retry = self.rows[:4]
        replay = dict(plan_digest=self.record["plan"]["digest"], source="previous",
                      attempts=[dict(item="counter", test="wrap", seed=seed) for seed in (17, 23)])
        write_json(self.meta, dict(self.record, replay=replay))
        self.put_rows(build, passed, retry)
        opened = self.ok("results.open", path=self.path)
        self.assertTrue(opened["finished"])
        self.assertFalse(opened["partial"])
        self.assertEqual(opened["counts"], {"pass": 3})
        self.assertEqual(opened["replay"]["matched"], 2)
        self.assertEqual(opened["rerunsWithoutOriginal"], 1)
        rows = self.all_items(opened["runId"], "regression")
        self.assertEqual([row.get("originalMissing", False) for row in rows], [False, False, True])
        detail = self.ok("results.detail", runId=opened["runId"], itemId=rows[-1]["itemId"])
        self.assertTrue(detail["originalMissing"] and detail["hasLog"])
        self.assertEqual(detail["origin"], "results.jsonl:3")
        log = self.directory / retry["directory"] / "output.log"
        log.parent.mkdir(parents=True)
        log.write_text("diagnostic run")
        preview = self.ok("results.detail", runId=opened["runId"], itemId=rows[-1]["itemId"], log=True)["log"]
        self.assertTrue(preview["originalMissing"])
        self.assertEqual(preview["text"], "diagnostic run")

        self.put_rows(retry, failure, failure)
        duplicate = self.ok("results.open", path=self.path)
        self.assertEqual((duplicate["rerunsWithoutOriginal"], duplicate["rejected"]), (1, 2))
        self.put_rows(retry, failure)
        restored = self.ok("results.open", path=self.path)
        self.assertNotIn("rerunsWithoutOriginal", restored)
        self.assertNotIn("originalMissing", self.all_items(restored["runId"], "regression")[0])
        self.assertNotIn("originalMissing", self.ok("results.detail", runId=restored["runId"], itemId="p1", log=True)["log"])

    def test_t15_only_an_earlier_test_with_the_same_item_name_and_seed_can_supply_the_original(self):
        first, retry = self.rows[2:4]
        for change in ({"kind": "build"}, {"item": "other"}, {"test": "other"}, {"seed": 0}, {"attempt": 3}):
            with self.subTest(change=change):
                self.put_rows(dict(first, seed=None) | change, dict(retry, seed=None))
                opened = self.ok("results.open", path=self.path)
                self.assertEqual(opened["rerunsWithoutOriginal"], 1)
                self.assertFalse(opened["partial"])
        self.put_rows(dict(retry, attempt=3), retry)
        opened = self.ok("results.open", path=self.path)
        self.assertEqual(opened["rerunsWithoutOriginal"], 2)

    def test_t36_replay_progress_uses_only_accepted_results(self):
        replay = dict(plan_digest=self.record["plan"]["digest"], source="earlier",
                      attempts=[dict(item="counter", test="wrap", seed=17)])
        write_json(self.meta, dict(self.record, replay=replay, finished=False))
        self.lines.unlink()
        pending = self.ok("results.open", path=self.path)
        self.assertTrue(pending["waitingForResults"])
        self.assertEqual(pending["replay"]["matched"], 0)
        self.put_rows(self.rows[1], self.rows[1])
        duplicate = self.ok("results.open", path=self.path)
        self.assertEqual((duplicate["replay"]["matched"], duplicate["rejected"]), (0, 2))
        write_json(self.meta, dict(self.record, replay=replay))
        self.put_rows(self.rows[0])
        only_build = self.ok("results.open", path=self.path)
        self.assertEqual(only_build["replay"]["matched"], 0)
        self.assertTrue(only_build["finished"])
        self.assertFalse(only_build["partial"])

    def test_rows_alone_identify_the_missing_regression_record(self):
        self.meta.unlink()
        error = self.fails("INCOMPLETE", "results.open", path=self.path)
        self.assertEqual(error["path"], self.path + "/regression.json")

    def test_ambiguous_directory_and_backup(self):
        self.put(self.path + "/manifest.json", {})
        self.fails("INVALID_INPUT", "results.open", path=self.path)
        self.ok("results.open", path=self.path + "/regression.json")
        self.fails("INVALID_INPUT", "results.open", path=self.put(self.path + "/backup.json", self.record))

    def test_explicit_bounded_log_preview_and_stale_pair(self):
        run = self.ok("results.open", path=self.path)["runId"]
        args = dict(runId=run, itemId="p3")
        self.assertNotIn("log", self.ok("results.detail", **args))
        self.fails("INCOMPLETE", "results.detail", **args, log=True)
        path = self.directory / "tests/wrap-23/output.log"
        path.parent.mkdir(parents=True)
        path.write_bytes(b"example\n" + b"x" * 110000)
        preview = self.ok("results.detail", **args, log=True)["log"]
        self.assertTrue(preview["truncated"])
        self.assertTrue(preview["text"].startswith("example"))
        self.assertEqual(len(preview["text"]), 96 * 1024)
        path.unlink()
        path.symlink_to(self.root / "docs/example/report.json")
        self.fails("REFUSED", "results.detail", **args, log=True)
        write_json(self.meta, dict(self.record, finished=False))
        stale = self.ok("results.detail", **args, log=True)
        self.assertIn("changed", stale)
        self.assertNotIn("log", stale)
        self.assertNotIn("directory", stale)

    def test_t15_t32_plan_replaced_during_detail_withholds_attempt_directory(self):
        run = self.ok("results.open", path=self.path)["runId"]
        with self.replace_during_read(self.lines, self.meta, self.meta.read_bytes()):
            detail = self.ok("results.detail", runId=run, itemId="p3")
        self.assertEqual(detail["known_issue"], "demo-1")
        self.assertNotIn("directory", detail)
        self.assertEqual(detail["changed"]["path"], self.path + "/regression.json")
        fresh = self.ok("results.open", path=self.path)["runId"]
        self.assertEqual(self.ok("results.detail", runId=fresh, itemId="p3")["directory"], self.rows[2]["directory"])

    def test_t15_pair_or_directory_alias_changes_during_log_read(self):
        alias = self.root / "current"
        alias.symlink_to(self.directory, target_is_directory=True)
        run = self.ok("results.open", path="current")["runId"]
        log = self.directory / self.rows[2]["directory"] / "output.log"
        log.parent.mkdir(parents=True)
        log.write_bytes(b"original")
        ref = dict(runId=run, itemId="p3", log=True)
        read = os.pread
        for target in (self.meta, self.lines, alias):
            with self.subTest(target=target.name):
                original = target.read_bytes() if target != alias else None

                def change(fd, length, offset):
                    data = read(fd, length, offset)
                    if target == alias:
                        target.unlink()
                        target.symlink_to(self.root, target_is_directory=True)
                    else:
                        target.write_bytes(original + b"\n")
                    return data

                with patch("os.pread", side_effect=change), \
                        patch.object(self.service.root, "read", wraps=self.service.root.read) as reads:
                    detail = self.ok("results.detail", **ref)
                self.assertEqual(reads.call_count, 2)
                self.assertNotIn("log", detail)
                self.assertEqual(detail["changed"]["path"], target.relative_to(self.root).as_posix())
                if target == alias:
                    target.unlink()
                    alias.symlink_to(self.directory, target_is_directory=True)
                else:
                    target.write_bytes(original)
                self.assertEqual(self.ok("results.detail", **ref)["log"]["text"], "original")

    def test_preview_reads_only_a_prefix_and_respects_utf8_and_the_file_limit(self):
        directory = "runs/日本語 [1]/attempt-1"
        self.put_rows(dict(self.rows[2], directory=directory))
        run = self.ok("results.open", path=self.path)["runId"]
        item, = self.all_items(run, "regression")
        log = self.directory / directory / "output.log"
        self.assertEqual(item["logPath"], log.relative_to(self.root).as_posix())
        log.parent.mkdir(parents=True)
        args = dict(runId=run, itemId=item["itemId"], log=True)
        limit = 96 * 1024
        prefix = "x" * (limit - 2)
        log.write_bytes((prefix + "例\n").encode())
        with patch("os.pread", wraps=os.pread) as read:
            preview = self.ok("results.detail", **args)["log"]
        self.assertEqual(read.call_count, 1)
        self.assertEqual(read.call_args.args[1:], (limit, 0))
        self.assertTrue(preview["truncated"])
        self.assertEqual(preview["text"], prefix)
        self.assertEqual(preview["path"], item["logPath"])
        log.write_bytes(prefix.encode() + b"\xe4\xbe")
        preview = self.ok("results.detail", **args)["log"]
        self.assertFalse(preview["truncated"])
        self.assertEqual(preview["text"], prefix + "\ufffd")
        self.service.root.max_file_bytes = limit
        log.write_bytes(b"x" * (limit + 1))
        self.fails("LIMIT_EXCEEDED", "results.detail", **args)

    def test_logs_do_not_follow_links_to_another_attempt(self):
        first, retry = (self.directory / row["directory"] for row in self.rows[2:4])
        retry.mkdir(parents=True)
        (retry / "output.log").write_text("retry only")
        run = self.ok("results.open", path=self.path)["runId"]
        args = dict(runId=run, itemId="p3", log=True)
        first.symlink_to(retry)
        self.fails("REFUSED", "results.detail", **args)
        first.unlink()
        first.mkdir()
        (first / "output.log").symlink_to(retry / "output.log")
        self.fails("REFUSED", "results.detail", **args)
        self.assertEqual(self.ok("results.detail", runId=run, itemId="p4", log=True)["log"]["text"], "retry only")

    def test_t15_only_a_log_shared_with_another_attempt_is_withheld(self):
        first, retry, other = (self.directory / self.rows[i]["directory"] / "output.log" for i in (2, 3, 1))
        for path in (first, retry, other):
            path.parent.mkdir(parents=True)
        retry.write_text("diagnostic rerun")
        other.write_text("diagnostic rerun")  # Identical bytes in an independent file.
        (self.root / "notes.txt").hardlink_to(other)
        run = self.ok("results.open", path=self.path)["runId"]
        first.hardlink_to(retry)
        with patch("os.pread", wraps=os.pread) as read:
            for item, path in (("p3", first), ("p4", retry)):
                error = self.fails("REFUSED", "results.detail", runId=run, itemId=item, log=True)
                self.assertEqual(error["logConflict"], "attempt")
                self.assertEqual(error["path"], path.relative_to(self.root).as_posix())
            read.assert_not_called()
        self.assertEqual(self.ok("results.detail", runId=run, itemId="p3")["status"], "known failure")
        self.assertEqual(self.ok("results.detail", runId=run, itemId="p4")["status"], "pass")
        self.assertEqual(self.ok("results.detail", runId=run, itemId="p2", log=True)["log"]["text"], "diagnostic rerun")
        first.unlink()
        first.write_text("first attempt")
        with patch.object(self.service.root, "matches_file") as probe:
            for item, expected in (("p3", "first attempt"), ("p4", "diagnostic rerun")):
                detail = self.ok("results.detail", runId=run, itemId=item, log=True)
                self.assertEqual(detail["log"]["text"], expected)
            probe.assert_not_called()

    def test_t15_directory_with_an_existing_link_moves_during_the_preview(self):
        first, retry = (self.directory / row["directory"] / "output.log" for row in self.rows[2:4])
        first.parent.mkdir(parents=True)
        first.write_text("log")
        staging = self.directory / "staging"
        staging.mkdir()
        (staging / "output.log").hardlink_to(first)
        run = self.ok("results.open", path=self.path)["runId"]
        read = os.pread

        def move_directory(fd, count, offset):
            data = read(fd, count, offset)
            staging.rename(retry.parent)
            return data

        with patch("os.pread", side_effect=move_directory):
            error = self.fails("REFUSED", "results.detail", runId=run, itemId="p3", log=True)
        self.assertEqual(error["logConflict"], "attempt")

    def test_t36_log_cannot_be_a_hard_link_to_a_rejected_attempt_or_an_input(self):
        self.put_rows(self.rows[2], dict(self.rows[3], wave=1))
        first, retry = (self.directory / row["directory"] / "output.log" for row in self.rows[2:4])
        first.parent.mkdir(parents=True)
        retry.parent.mkdir()
        retry.write_text("rejected attempt")
        opened = self.ok("results.open", path=self.path)
        self.assertEqual((opened["total"], opened["rejected"]), (1, 1))
        for source in (retry, self.meta, self.lines):
            with self.subTest(source=source):
                first.unlink(missing_ok=True)
                first.hardlink_to(source)
                with patch("os.pread", wraps=os.pread) as read:
                    error = self.fails("REFUSED", "results.detail", runId=opened["runId"], itemId="p1", log=True)
                    self.assertEqual(error["logConflict"], "attempt" if source == retry else "input")
                    read.assert_not_called()

    def test_log_size_changes_during_preview(self):
        run = self.ok("results.open", path=self.path)["runId"]
        log = self.directory / self.rows[2]["directory"] / "output.log"
        log.parent.mkdir(parents=True)
        log.write_bytes(b"")
        args = dict(runId=run, itemId="p3", log=True)
        self.assertEqual(self.ok("results.detail", **args)["log"]["text"], "")
        log.write_bytes(b"before")
        read = os.pread

        def append(fd, length, offset):
            data = read(fd, length, offset)
            with log.open("ab") as stream:
                stream.write(b" more")
            return data

        with patch("os.pread", side_effect=append):
            self.fails("STALE_REFERENCE", "results.detail", **args)
        self.assertEqual(self.ok("results.detail", **args)["log"]["text"], "before more")

    def test_t15_same_size_edits_and_replacements_during_log_preview(self):
        run = self.ok("results.open", path=self.path)["runId"]
        log = self.directory / self.rows[2]["directory"] / "output.log"
        log.parent.mkdir(parents=True)
        retry = self.directory / self.rows[3]["directory"] / "output.log"
        retry.parent.mkdir(parents=True)
        retry.write_bytes(b"retry!")
        ref = dict(runId=run, itemId="p3", log=True)
        read = os.pread
        for change in ("edit", "replace", "move directory", "link", "delete"):
            with self.subTest(change=change):
                log.unlink(missing_ok=True)
                log.write_bytes(b"before")

                def modify(fd, length, offset):
                    data = read(fd, length, offset)
                    if change == "edit":
                        log.write_bytes(b"after!")
                        # Ensure a distinct timestamp even on coarse file systems.
                        os.utime(log, (1000, 1000))
                    elif change == "replace":
                        other = log.with_name("new.log")
                        other.write_bytes(b"after!")
                        other.replace(log)
                    elif change == "move directory":
                        log.parent.rename(self.directory / "previous")
                        log.parent.mkdir()
                        log.write_bytes(b"after!")
                    else:
                        log.unlink()
                        if change == "link":
                            log.symlink_to(retry)
                    return data

                with patch("os.pread", side_effect=modify) as pread:
                    code = {"delete": "INCOMPLETE", "link": "REFUSED"}.get(change, "STALE_REFERENCE")
                    error = self.fails(code, "results.detail", **ref)
                    self.assertEqual(error["path"], log.relative_to(self.root).as_posix())
                    self.assertEqual(pread.call_count, 1)
                if change in ("edit", "replace", "move directory"):
                    self.assertEqual(self.ok("results.detail", **ref)["log"]["text"], "after!")
                self.assertEqual(self.ok("results.detail", runId=run, itemId="p4", log=True)["log"]["text"], "retry!")

    def test_shared_log_directory_withholds_only_the_log(self):
        first, retry = self.rows[2:4]
        self.put_rows(first, dict(retry, directory=first["directory"]), self.rows[1])
        opened = self.ok("results.open", path=self.path)
        self.assertFalse(opened["partial"])
        self.assertEqual(opened["counts"], {"pass": 2, "known failure": 1})
        run = opened["runId"]
        items = self.all_items(run, "regression")
        for item in items[:2]:
            self.assertFalse(item["hasLog"])
            self.assertTrue(item["logUnavailable"])
            self.assertNotIn("logPath", item)
            self.fails("REFUSED", "results.detail", runId=run, itemId=item["itemId"], log=True)
        self.assertTrue(items[2]["hasLog"])

    def test_t15_attempt_directories_follow_the_host_case_and_unicode_rules(self):
        for first, second in (("tests/wrap-23", "TESTS/WRAP-23"), ("tests/café", "tests/cafe\u0301")):
            with self.subTest(first=first, second=second):
                self.put_rows(dict(self.rows[2], directory=first), dict(self.rows[3], directory=second))
                before = self.ok("results.open", path=self.path)
                for name, text in ((first, "original"), (second, "retry")):
                    directory = self.directory / name
                    directory.mkdir(parents=True, exist_ok=True)
                    (directory / "output.log").write_text(text)
                shared = (self.directory / first).samefile(self.directory / second)
                after = self.ok("results.open", path=self.path)
                self.assertEqual(after["counts"], {"known failure": 1, "pass": 1})
                rows = self.all_items(after["runId"], "regression")
                self.assertEqual([r["hasLog"] for r in rows], [not shared] * 2)
                for run in (before, after):
                    for item, expected in (("p1", "original"), ("p2", "retry")):
                        ref = dict(runId=run["runId"], itemId=item, log=True)
                        if shared:
                            with patch.object(self.service.root, "read_prefix") as read:
                                self.fails("REFUSED", "results.detail", **ref)
                                read.assert_not_called()
                        else:
                            self.assertEqual(self.ok("results.detail", **ref)["log"]["text"], expected)

    def test_t15_only_variants_on_the_same_device_and_inode_lose_their_log(self):
        # Exercise alias handling on case-sensitive CI hosts too.
        self.put_rows(*(dict(self.rows[1], seed=seed, directory=name)
                        for seed, name in enumerate(("case", "CASE", "Case", "different"))))
        identities = {"case": (1, 42), "CASE": (1, 42), "Case": (2, 42)}
        with patch.object(self.service.root, "directory_identity",
                          side_effect=lambda path: identities[os.path.basename(path)]) as probe:
            run = self.ok("results.open", path=self.path)["runId"]
            self.assertEqual(probe.call_count, 3)
        items = self.all_items(run, "regression")
        self.assertEqual([row["hasLog"] for row in items], [False, False, True, True])
        self.assertTrue(all(row["status"] == "pass" for row in items))

    def test_external_reference_and_linked_rows(self):
        for bad in ["../bad", "command:bad", "/etc", "https://invalid.example", ".", "tests/../other",
                    "relative//path", "attempt/\u0000", "line\nbreak", "~/other"]:
            self.put_rows(dict(self.rows[1], directory=bad))
            run = self.ok("results.open", path=self.path)["runId"]
            item, = self.all_items(run, "regression")
            self.assertFalse(item["hasLog"])
            self.assertNotIn("logPath", item)
            self.fails("REFUSED", "results.detail", runId=run, itemId="p1", log=True)
        self.lines.unlink()
        self.lines.symlink_to(self.root.parent / "outside")
        self.fails("REFUSED", "results.open", path=self.path)


if __name__ == "__main__":
    unittest.main()
