"""IO-06. The directory that dv.py regress of kirimasim-uvm-template writes: a summary over up to three regressions."""

import json
import os
import shutil
import unittest

from support import ReaderCase, write_json

PARTS = ("sim", "evidence", "formal")


class UvmRegressionTests(ReaderCase):
    def setUp(self):
        super().setUp()
        self.path = "docs/example/uvm-regression"
        self.directory = self.root / self.path
        self.summary = json.loads((self.directory / "summary.json").read_bytes())

    def write(self, **changes):
        write_json(self.directory / "summary.json", {**self.summary, **changes})

    def rows(self, part):
        return [json.loads(line) for line in (self.directory / part / "results.jsonl").read_bytes().splitlines()]

    def write_rows(self, part, rows):
        (self.directory / part / "results.jsonl").write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")

    def open(self, path=None):
        return self.ok("results.open", path=path or self.path)

    def codes(self, run):
        return [(w["code"], w.get("part"), w.get("field")) for w in run["warnings"]]

    def test_the_directory_and_its_summary_open_the_same_result_with_one_two_and_three_parts(self):
        for count in (3, 2, 1):
            with self.subTest(parts=count):
                names = PARTS[:count]
                self.write(parts={name: self.summary["parts"][name] for name in names})
                for name in PARTS[count:]:
                    shutil.rmtree(self.directory / name, ignore_errors=True)
                by_directory, by_file = self.open(), self.open(self.path + "/summary.json")
                self.assertEqual(by_directory["warnings"], [])
                self.assertEqual([part["name"] for part in by_directory["parts"]], list(names))
                for run in (by_directory, by_file):
                    run["items"] = self.all_items(run.pop("runId"), "regression")
                self.assertEqual(by_directory, by_file)
                self.assertEqual({item["part"] for item in by_file["items"]}, set(names))

    def test_the_summary_is_shown_as_written(self):
        run = self.open()
        self.assertEqual(run["kind"], "regression")
        self.assertEqual(run["template"], {
            "run": "uvm-regression", "date": "2026-12-24", "commit": self.summary["source"]["commit"], "changed": True,
            "tools": self.summary["tools"], "masterSeed": None, "partial": False,
            "items": {"REG-01": "pass", "FIFO-01": "fail", "CLK-01": "not run"}, "simulations": {"runs": 4, "passed": 3},
            "formal": {"assert": {"bounded": 1}, "cover": {"reached": 1}}, "coverage": {}})
        self.assertEqual(run["counts"], {"pass": 5, "fail": 1})
        self.assertEqual([(p["name"], p["total"], p["counts"], p["finished"]) for p in run["parts"]],
                         [("sim", 4, {"pass": 3, "fail": 1}, True), ("evidence", 1, {"pass": 1}, True), ("formal", 1, {"pass": 1}, True)])
        # Outside git there is neither a commit nor a mark.
        self.write(source={"commit": None, "changed": None}, master_seed=2**64 - 1)
        self.assertEqual({k: self.open()["template"][k] for k in ("commit", "changed", "masterSeed")},
                         {"commit": None, "changed": None, "masterSeed": str(2**64 - 1)})

    def test_rows_details_and_logs_stay_in_their_own_part(self):
        # The same attempt directory in two parts names two logs.
        shared = "runs/t_fifo/2/attempt-1"
        [row] = self.rows("formal")
        self.write_rows("formal", [{**row, "directory": shared}])
        log = self.directory / "formal" / shared / "output.log"
        log.parent.mkdir(parents=True)
        log.write_text("formal log\n")
        run = self.open()["runId"]
        items = {item["part"]: item for item in self.all_items(run, "regression") if item["test"] in ("t_fifo", "f_fifo") and item["seed"] != "1"}
        self.assertEqual({part: item["logPath"] for part, item in items.items()},
                         {part: f"{self.path}/{part}/{shared}/output.log" for part in ("sim", "formal")})
        for part, text in (("sim", "UVM_ERROR SB_MISMATCH"), ("formal", "formal log")):
            detail = self.ok("results.detail", runId=run, itemId=items[part]["itemId"], log=True)
            self.assertTrue(detail["log"]["text"].startswith(text))
            self.assertEqual(self.ok("results.detail", runId=run, itemId=items[part]["itemId"])["origin"].split(":")[0],
                             f"{part}/results.jsonl")
        page = self.ok("results.list", runId=run, view="regression", filter={"part": "sim", "status": "fail"})
        self.assertEqual((page["total"], page["matched"], page["items"][0]["test"]), (6, 1, "t_fifo"))
        self.assertEqual(self.ok("results.list", runId=run, view="regression", filter={"part": "other"})["matched"], 0)
        # One file cannot be the log of attempts in two parts.
        log.unlink()
        os.link(self.directory / "sim" / shared / "output.log", log)
        run = self.open()["runId"]
        items = {item["part"]: item for item in self.all_items(run, "regression") if item.get("logPath", "").endswith(shared + "/output.log")}
        for part in ("sim", "formal"):
            error = self.fails("REFUSED", "results.detail", runId=run, itemId=items[part]["itemId"], log=True)
            self.assertEqual(error["logConflict"], "attempt")

    def test_a_trace_opens_from_its_part(self):
        [row] = self.rows("formal")
        row["formal"]["observations"][1]["trace"] = "full.vcd"
        self.write_rows("formal", [row])
        run = self.open()["runId"]
        [item] = [item for item in self.all_items(run, "regression") if item["part"] == "formal"]
        self.assertEqual(item["waveforms"], 1)
        found = self.ok("results.waveform", runId=run, itemId=item["itemId"], path=f"{row['directory']}/out/full.vcd")
        self.assertEqual(found, {"path": f"{self.path}/formal/{row['directory']}/out/full.vcd", "sha256": None})

    def test_a_missing_or_unreadable_part_is_reported_and_the_others_open(self):
        def link(place):
            shutil.move(place, self.root / "elsewhere")
            place.symlink_to(self.root / "elsewhere", target_is_directory=True)

        cases = {
            "directory": (shutil.rmtree, "PART_MISSING", "INCOMPLETE"),
            "metadata": (lambda p: (p / "regression.json").unlink(), "PART_MISSING", "INCOMPLETE"),
            "rows": (lambda p: (p / "results.jsonl").unlink(), "PART_UNREADABLE", "INCOMPLETE"),
            "json": (lambda p: (p / "regression.json").write_text("{"), "PART_UNREADABLE", "INVALID_INPUT"),
            "schema": (lambda p: write_json(p / "regression.json", {"schema": "kirimasim-regress.regression/2"}),
                       "PART_UNREADABLE", "UNSUPPORTED_SCHEMA"),
            "link": (link, "PART_UNREADABLE", "REFUSED"),
        }
        for name, (damage, code, reason) in cases.items():
            with self.subTest(case=name):
                place = self.directory / "evidence"
                shutil.copytree(place, self.root / "kept")
                damage(place)
                run = self.open()
                [warning] = run["warnings"]
                self.assertEqual((warning["code"], warning["part"], warning["reason"]), (code, "evidence", reason))
                self.assertTrue(warning["path"].startswith(f"{self.path}/evidence"))
                self.assertEqual([part["name"] for part in run["parts"]], ["sim", "formal"])
                self.assertEqual({item["part"] for item in self.all_items(run["runId"], "regression")}, {"sim", "formal"})
                # The missing files are watched too, so their arrival is not overlooked.
                self.assertIn(f"{self.path}/evidence/regression.json", run["files"])
                if place.is_symlink():
                    place.unlink()
                shutil.rmtree(place, ignore_errors=True)
                shutil.rmtree(self.root / "elsewhere", ignore_errors=True)
                shutil.move(self.root / "kept", place)
                self.assertEqual(self.open()["warnings"], [])

    def test_without_any_part_there_is_no_result(self):
        for name in PARTS:
            shutil.rmtree(self.directory / name)
        error = self.fails("INCOMPLETE", "results.open", path=self.path)
        self.assertEqual(error["path"], f"{self.path}/sim/regression.json")
        self.write(parts={})
        error = self.fails("INCOMPLETE", "results.open", path=self.path)
        self.assertEqual((error["path"], error["field"]), (f"{self.path}/summary.json", "parts"))

    def test_a_part_that_the_summary_does_not_name_is_shown_with_a_warning(self):
        self.write(parts={"sim": self.summary["parts"]["sim"]})
        run = self.open()
        self.assertEqual(self.codes(run), [("PART_NOT_LISTED", "evidence", None), ("PART_NOT_LISTED", "formal", None)])
        self.assertEqual([part["name"] for part in run["parts"]], list(PARTS))

    def test_every_fact_that_the_summary_repeats_is_compared(self):
        other = {"tags": ["smoke"], "start": "2026-12-23T00:00:00Z", "end": "2026-12-25T00:00:00Z", "jobs": 5,
                 "results": {"pass": 4}}
        for part in PARTS:
            for field, value in other.items():
                with self.subTest(part=part, field=field):
                    parts = {**self.summary["parts"], part: {**self.summary["parts"][part], field: value}}
                    self.write(parts=parts)
                    run = self.open()
                    self.assertEqual(self.codes(run), [("SUMMARY_MISMATCH", part, field)])
                    self.assertEqual(run["total"], 6)
        self.write(master_seed=7)
        [warning] = self.open()["warnings"]
        self.assertEqual((warning["field"], warning["recorded"], warning["found"]), ("master_seed", "7", "none"))
        # A class with no job says the same as a class that is not there.
        parts = {**self.summary["parts"], "sim": {**self.summary["parts"]["sim"], "results": {"fail": 1, "error": 0, "pass": 3}}}
        self.write(parts=parts)
        self.assertEqual(self.open()["warnings"], [])

    def test_the_results_win_over_the_summary(self):
        rows = self.rows("sim")
        rows[0].update({"class": "fail", "exit_code": 1})
        self.write_rows("sim", rows)
        run = self.open()
        [warning] = run["warnings"]
        self.assertEqual((warning["recorded"], warning["found"]), ("1 fail, 3 pass", "2 fail, 2 pass"))
        self.assertEqual(run["counts"], {"fail": 2, "pass": 4})

    def test_a_second_run_for_the_waveforms_is_no_further_job(self):
        # dv.py regress --wave-rerun: the first result stands, and no number of the summary counts the second one.
        rows = self.rows("sim")
        [failed] = [row for row in rows if row["class"] == "fail"]
        again = {**failed, "attempt": 2, "wave": True, "class": "pass", "exit_code": 0, "directory": "runs/t_fifo/2/attempt-2"}
        self.write_rows("sim", [*rows, again])
        waves = self.directory / "sim" / again["directory"] / "out" / "waves.fst"
        waves.parent.mkdir(parents=True)
        waves.write_bytes(b"")
        run = self.open()
        self.assertEqual(run["warnings"], [])
        self.assertEqual((run["parts"][0]["total"], run["parts"][0]["reruns"], run["parts"][0]["counts"]), (5, 1, {"pass": 4, "fail": 1}))
        self.assertNotIn("reruns", run["parts"][1])
        items = [item for item in self.all_items(run["runId"], "regression") if item["test"] == "t_fifo" and item["seed"] == "2"]
        listed = self.ok("results.detail", runId=run["runId"], itemId=items[0]["itemId"], files=True)["files"]
        first, second = [self.ok("results.detail", runId=run["runId"], itemId=item["itemId"]) for item in items]
        self.assertEqual(listed["waveforms"], [{"path": f"{again['directory']}/out/waves.fst", "attempt": "2"}])
        # The summary tells of the first run, and the second one can have ended differently.
        self.assertEqual([entry["run"] for entry in first["failedRuns"]], ["t_fifo, bridge, seed 2"])
        self.assertNotIn("failedRuns", second)
        # A missing first result is still a difference.
        self.write_rows("sim", [row for row in rows if row is not failed] + [again])
        self.assertEqual([code for code in self.codes(self.open()) if code[0] == "SUMMARY_MISMATCH"],
                         [("SUMMARY_MISMATCH", "sim", "jobs"), ("SUMMARY_MISMATCH", "sim", "results")])

    def test_figures_that_no_row_repeats_are_shown_as_written_or_left_out(self):
        build = {"runs": 2, "covergroups": [217, 721], "line": [576, 576]}
        self.write(coverage={"cmd_dma": build}, formal={})
        template = self.open()["template"]
        self.assertEqual(template["coverage"], {"cmd_dma": {"runs": 2, "shares": {"covergroups": [217, 721], "line": [576, 576]}}})
        self.assertEqual(template["formal"], {})
        # The names of statuses are those of the checker.
        self.write(formal={"assert": {"shares": 2}})
        self.assertEqual(self.open()["template"]["formal"], {"assert": {"shares": 2}})
        self.write(coverage={"cmd_dma": build}, formal={})
        # Older or shorter summaries lack them.
        for key in ("simulations", "formal", "coverage", "failures"):
            self.summary.pop(key)
        self.assertNotIn("syncRandom", template, "written since dv.py regress has --sync-random")
        self.write()
        run = self.open()
        self.assertEqual((run["warnings"], [key for key in run["template"] if key in ("simulations", "formal", "coverage")]), ([], []))
        failure = {"part": "sim", "item": "FIFO-01", "test": "t_fifo", "seed": 2, "runs": [{"run": "a", "reason": "b", "again": "c"}]}
        cases = [
            ("simulations", [4, 3]), ("simulations", {"runs": 3, "passed": 4}), ("simulations", {"runs": 3}),
            ("sync_random", {"requested": 1, "active": 2}), ("sync_random", {"requested": 1}), ("sync_random", 3),
            ("formal", {"assert": 1}), ("formal", {"assert": {"bounded": "1"}}), ("formal", {f"k{n}": {} for n in range(201)}),
            ("coverage", {"cmd_dma": {}}), ("coverage", {"cmd_dma": {**build, "line": [5, 4]}}),
            ("coverage", {"cmd_dma": {**build, "line": [1]}}), ("coverage", {"cmd_dma": {**build, "line": [1.5, 2]}}),
            ("coverage", {"cmd_dma": {**build, "line": [-1, 2]}}), ("coverage", {"cmd_dma": {"runs": 1, **{f"k{n}": [0, 1] for n in range(201)}}}),
            ("failures", {}), ("failures", [failure | {"seed": "2"}]), ("failures", [failure | {"runs": [{"run": "a"}]}]),
            ("failures", [failure | {"runs": failure["runs"] * 201}]),
        ]
        for key, value in cases:
            with self.subTest(key=key, value=str(value)[:60]):
                self.write(**{key: value})
                run = self.open()
                self.assertEqual(self.codes(run), [("FIGURE_OMITTED", None, key)])
                self.assertNotIn({"sync_random": "syncRandom"}.get(key, key), run["template"])
                self.assertEqual(run["total"], 6)
        self.write(sync_random={"requested": 4, "active": 3})
        self.assertEqual(self.open()["template"]["syncRandom"], {"requested": 4, "active": 3})

    def test_line_warnings_name_their_part_and_do_not_count_as_classes(self):
        rows = self.rows("sim")
        rows[0]["class"] = 3
        rows[1]["params"] = "text"
        self.write_rows("sim", rows)
        run = self.open()
        self.assertEqual(self.codes(run), [("INVALID_INPUT", "sim", "class")])
        self.assertTrue(run["warnings"][0]["message"].startswith("sim/results.jsonl:1"))
        self.assertEqual((run["parts"][0]["partial"], run["parts"][0]["rejected"]), (True, 1))
        [issue] = self.all_items(run["runId"], "regression")[0]["issues"]
        self.assertEqual((issue["part"], issue["field"]), ("sim", "params"))
        self.assertTrue(issue["message"].startswith("sim/results.jsonl:2"))

    def test_a_malformed_summary_is_refused_with_its_field(self):
        part = self.summary["parts"]["sim"]
        cases = [
            ({"run": 1}, "run"), ({"date": None}, "date"), ({"source": []}, "source"),
            ({"source": {"commit": 5, "changed": False}}, "source.commit"),
            ({"source": {"commit": None, "changed": "no"}}, "source.changed"),
            ({"tools": {"kirimasim": 7}}, "tools.kirimasim"), ({"master_seed": -1}, "master_seed"),
            ({"partial": None}, "partial"), ({"items": ["REG-01"]}, "items"), ({"items": {"REG-01": True}}, "items.REG-01"),
            ({"parts": []}, "parts"), ({"parts": {"sim": 1}}, "parts.sim"),
            ({"parts": {"sim": {**part, "tags": "functional"}}}, "parts.sim.tags"),
            ({"parts": {"sim": {**part, "jobs": 1.5}}}, "parts.sim.jobs"),
            ({"parts": {"sim": {**part, "results": {"pass": "3"}}}}, "parts.sim.results.pass"),
            ({"parts": {f"p{n}": part for n in range(17)}}, "parts"),
            *(({"parts": {name: part}}, "parts") for name in ("", ".", "..", "../sim", "a/b", "/tmp", "sim|x", "-x")),
        ]
        for change, field in cases:
            with self.subTest(field=field, change=str(change)[:60]):
                self.write(**change)
                response = self.call("results.open", path=self.path)
                self.assertEqual(response["error"]["field"], field)
                self.assertEqual(response["error"]["path"], f"{self.path}/summary.json")
        self.write(schema="kirimasim-uvm-template.regression/2")
        for path in (self.path, self.path + "/summary.json"):
            self.assertIn("kirimasim-uvm-template.regression/1", self.fails("UNSUPPORTED_SCHEMA", "results.open", path=path)["message"])

    def test_a_change_in_any_file_withholds_the_evidence(self):
        for name in ["summary.json", *(f"{part}/{file}" for part in PARTS for file in ("regression.json", "results.jsonl"))]:
            with self.subTest(file=name):
                run = self.open()["runId"]
                item = self.all_items(run, "regression")[3]["itemId"]
                self.assertEqual(self.ok("results.detail", runId=run, itemId=item)["directory"], "runs/t_fifo/2/attempt-1")
                target = self.directory / name
                before = target.read_bytes()
                target.write_bytes(before + b"\n")
                detail = self.ok("results.detail", runId=run, itemId=item)
                self.assertEqual(detail["changed"]["path"], f"{self.path}/{name}")
                self.assertIsNone(detail.get("directory"))
                self.assertEqual(self.ok("results.check", runId=run, paths=[f"{self.path}/{name}"])["changed"]["path"],
                                 f"{self.path}/{name}")
                target.write_bytes(before)

    def test_a_late_notification_for_unchanged_files_changes_nothing(self):
        self.check_file_events(self.open())

    def test_a_directory_that_is_no_result_names_what_can_be_opened(self):
        (self.root / "empty").mkdir()
        message = self.fails("INCOMPLETE", "results.open", path="empty")["message"]
        for name in ("regression.json", "summary.json", "manifest.json", "run record"):
            self.assertIn(name, message)
        # An interrupted regression has parts but no summary yet.
        (self.directory / "summary.json").unlink()
        shutil.rmtree(self.directory / "evidence")
        error = self.fails("INCOMPLETE", "results.open", path=self.path)
        self.assertIn("Open a part alone: sim, formal", error["message"])
        self.assertEqual(self.open(self.path + "/formal")["total"], 1)

    def test_a_linked_summary_cannot_switch_the_regression(self):
        (self.root / "other").mkdir()
        (self.root / "other" / "summary.json").symlink_to(self.directory / "summary.json")
        self.fails("REFUSED", "results.open", path="other/summary.json")
        self.fails("REFUSED", "results.open", path="other")
        # A link to the directory selects the whole regression.
        (self.root / "latest").symlink_to(self.directory, target_is_directory=True)
        self.assertEqual(self.open("latest")["directory"], self.path)


if __name__ == "__main__":
    unittest.main()
