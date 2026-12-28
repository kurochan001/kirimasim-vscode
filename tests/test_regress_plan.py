"""RUN-01–03 and IO-06. Run a whole verification plan through a synthetic kirimasim-regress."""

import json
import os
import shutil
import signal
import time
import unittest
from unittest.mock import ANY, patch

from support import ROOT, ReaderCase, sha, write_json
from kirimasim_reader import execution, regress_plan
from kirimasim_reader.errors import ReaderError
from kirimasim_reader.execution import Execution, TERMINAL
from kirimasim_reader.paths import Root

PLAN = '''[plan]
name = "demo"

[defaults]
seeds = 2

[[build]]
name = "Fifo"
simulator = "kirimasim"

[[item]]
id = "ORDER-1"

[[item.test]]
name = "order"
script = "tb/run.py"
seeds = [1, 7, 23]

[[item]]
id = "LEVEL-1"

[[item.test]]
name = "level"
script = "tb/level.py"
seeds = [4]
'''


def listed(text):
    return regress_plan.tests(regress_plan.tomllib.loads(text))


@unittest.skipUnless(os.name == "posix", "POSIX process groups")
class RegressPlanTests(ReaderCase):
    def setUp(self):
        super().setUp()
        self.project = self.root / "検証 project"
        self.project.mkdir()
        (self.project / "tb").mkdir()
        for name in ("run.py", "level.py"):
            (self.project / "tb" / name).touch()
        self.plan = self.project / "plan.toml"
        self.plan.write_text(PLAN, encoding="utf-8")
        self.path = "検証 project/plan.toml"
        self.binary = self.root / "kirimasim-regress"
        shutil.copy(ROOT / "test/fixtures/fake_regress.py", self.binary)
        self.binary.chmod(0o700)
        self.jobs = []

    def tearDown(self):
        for job in self.jobs:
            job.close()
        super().tearDown()

    def prepare(self, **changes):
        job = Execution(Root(str(self.root)), str(self.binary))
        self.jobs.append(job)
        plan = job.preview({"kind": "regression", "plan": self.path, **changes})
        return job, plan, {"runId": plan["runId"]}

    def refused(self, code, field=None, **changes):
        with self.assertRaises(ReaderError) as raised:
            self.prepare(**changes)
        self.assertEqual(raised.exception.code, code, raised.exception)
        if field:
            self.assertEqual(raised.exception.field, field)
        return raised.exception

    def finish(self, job, ref, *, stop_at=None):
        """Every state on the way. The run is stopped once that many runs have ended."""
        job.start(ref)
        seen = []
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            now = job.status(ref)
            seen.append(now)
            if now["state"] in TERMINAL:
                return now, seen
            if stop_at and now.get("progress", {}).get("ended") == stop_at:
                job.cancel(ref)
                stop_at = None
            time.sleep(0.02)
        raise AssertionError("the run did not end")

    def test_the_preview_lists_the_tests_and_starts_nothing(self):
        _, plan, _ = self.prepare(waveRerun=True, coverage=False)
        output = plan["output"]
        self.assertEqual(plan["args"], ["run", "./" + self.path, "--root", "./検証 project", "--wave-rerun",
                                        "--out", output + "/regression"])
        self.assertEqual((plan["root"], plan["tests"], plan["tags"], plan["testCount"], plan["selectedCount"], plan["runs"]),
                         ("検証 project", [], [], 2, 2, 4))
        self.assertEqual(plan["sources"], {self.path: sha(self.plan)})
        self.assertEqual(plan["planTests"], [{"name": "order", "runs": 3, "script": "tb/run.py"},
                                             {"name": "level", "runs": 1, "script": "tb/level.py"}])
        self.assertNotIn("coverage", plan)
        self.assertFalse((self.root / "runs").exists())

    def test_a_selection_and_the_options_reach_the_arguments_in_a_fixed_order(self):
        _, plan, _ = self.prepare(tests=["level", "order"], waveRerun=True, coverage=True, randomSeeds=True)
        self.assertEqual(plan["args"][4:-2], ["--test", "level", "--test", "order", "--random-seeds", "--coverage", "--wave-rerun"])
        _, plan, _ = self.prepare(tests=["level"])
        self.assertEqual((plan["tests"], plan["runs"], plan["testCount"]), (["level"], 1, 2))

    def test_builds_default_seeds_and_skipped_tests_are_told_apart(self):
        text = PLAN.replace('script = "tb/run.py"\nseeds = [1, 7, 23]', 'build = "fifo"').replace(
            'seeds = [4]', 'seeds = "[4; 5]"\nskip = "later"')
        self.assertEqual(listed(text), [{"name": "order", "runs": 2, "build": "fifo", "simulator": "kirimasim"},
                                        {"name": "level", "runs": None, "script": "tb/level.py", "skipped": True}])
        self.plan.write_text(text, encoding="utf-8")
        self.assertEqual(self.prepare()[1]["runs"], 2)  # A skipped test does not run.
        self.plan.write_text(text.replace('\nskip = "later"', ""), encoding="utf-8")
        self.assertNotIn("runs", self.prepare()[1])

    def test_a_tag_selects_its_tests_also_when_it_comes_from_the_defaults(self):
        self.plan.write_text(PLAN.replace("[defaults]", '[defaults]\ntags = ["nightly", "-j"]').replace(
            'seeds = [4]', 'seeds = [4]\ntags = ["smoke", "fast"]'), encoding="utf-8")
        job, plan, ref = self.prepare(tags=["smoke"])
        self.assertEqual([test["tags"] for test in plan["planTests"]], [["nightly"], ["smoke", "fast"]])
        self.assertEqual((plan["args"][4:-2], plan["selectedCount"], plan["runs"]), (["--tag", "smoke"], 1, 1))
        self.assertEqual(self.prepare(tests=["order"], tags=["fast"])[1]["runs"], 4)
        self.refused("INVALID_INPUT", "tags", tags=["-j"])
        self.refused("INVALID_INPUT", "tags", tags=["slow"])
        end, _ = self.finish(job, ref)
        self.assertEqual((end["exitCode"], end["result"]), (0, plan["result"]))
        self.assertEqual(self.ok("results.open", path=plan["output"])["tags"], ["smoke"])
        # kirimasim-regress reads the text of a cell and a number too.
        for written, read in (('"smoke; fast\\n quick;"', ["smoke", "fast", "quick"]), ("2026", ["2026"]),
                              ('["smoke", 7, "smoke"]', ["smoke", "7"]), ("true", []), ('"a b"', [])):
            self.plan.write_text(PLAN.replace("[defaults]", f"[defaults]\ntags = {written}"), encoding="utf-8")
            self.assertEqual([test.get("tags", []) for test in self.prepare()[1]["planTests"]], [read, read], written)

    def test_the_root_is_the_nearest_folder_that_has_every_script(self):
        nested = self.project / "vplan" / "items"
        nested.mkdir(parents=True)
        path = "検証 project/vplan/items/plan.toml"
        shutil.copy(self.plan, self.root / path)
        _, plan, _ = self.prepare(plan=path)
        self.assertEqual((plan["root"], plan["args"][3]), ("検証 project", "./検証 project"))
        self.assertNotIn("missingScripts", plan)
        # A script beside the plan does not help as long as the other one is missing there.
        (nested / "tb").mkdir()
        (nested / "tb/run.py").touch()
        self.assertEqual(self.prepare(plan=path)[1]["root"], "検証 project")
        # Without a folder for all of them, the extension asks. Another folder can be named at any time.
        (self.project / "tb/level.py").unlink()
        _, plan, _ = self.prepare(plan=path)
        self.assertEqual((plan["root"], plan["missingScripts"]), ("検証 project/vplan/items", ["tb/level.py"]))
        _, plan, _ = self.prepare(plan=path, root=".")
        self.assertEqual((plan["root"], plan["args"][3], plan["missingScripts"]), (".", ".", ["tb/run.py", "tb/level.py"]))
        self.assertNotIn("missingScripts", self.prepare(plan=path, tests=["order"])[1])
        for place in ("..", "検証 project/plan.toml", "none"):
            with self.assertRaises(ReaderError):
                self.prepare(plan=path, root=place)
        # Only kirimasim-regress knows what a name in braces stands for.
        (self.root / path).write_text(PLAN.replace("tb/level.py", "{home}/level.py"), encoding="utf-8")
        self.assertEqual(self.prepare(plan=path)[1]["root"], "検証 project/vplan/items")

    def test_a_json_plan_is_listed_and_a_workbook_or_csv_is_not(self):
        write_json(self.project / "plan.json", {"item": [{"id": "A", "test": [{"name": "a", "script": "a.py"}]}, {"id": "B"}]})
        _, plan, _ = self.prepare(plan="検証 project/plan.json")
        self.assertEqual((plan["testCount"], plan["runs"], plan["planTests"][0]["name"]), (1, 1, "a"))
        for name in ("plan.xlsx", "plan.csv"):
            (self.project / name).write_bytes(b"PK or text")
            _, plan, _ = self.prepare(plan="検証 project/" + name)
            self.assertTrue({"testCount", "runs", "planTests"}.isdisjoint(plan))
            self.refused("INVALID_INPUT", "tests", plan="検証 project/" + name, tests=["a"])

    def test_the_files_beside_a_csv_plan_belong_to_it(self):
        def write(name, text):
            (self.project / name).write_text(text, encoding="utf-8")
        write("plan.csv", "ID,Test\n")
        write("builds.csv", "Name,Simulator\nfifo,kirimasim\n")
        write("other.csv", "")
        paths = ["検証 project/plan.csv", "検証 project/builds.csv"]
        job, plan, ref = self.prepare(plan=paths[0])
        self.assertEqual(plan["sources"], {path: sha(self.root / path) for path in paths})
        self.assertEqual(list(self.prepare()[1]["sources"]), [self.path])  # Nothing lies beside a plan in TOML.
        for name, text in (("builds.csv", "Name,Simulator\nfifo,verilator\n"), ("defaults.csv", "Field,Value\n")):
            job, _, ref = self.prepare(plan=paths[0])
            write(name, text)
            with self.assertRaises(ReaderError) as raised:
                job.start(ref)
            self.assertEqual(raised.exception.code, "STALE_REFERENCE", name)
        (self.project / "about.csv").symlink_to(self.project / "other.csv")
        self.refused("REFUSED", "plan", plan=paths[0])
        self.assertFalse((self.root / "runs").exists())

    def test_numbers_and_repeated_keys_are_read_as_the_tool_does(self):
        names = [(test["name"], test["build"], test["simulator"]) for test in listed(
            '[[build]]\nname = 1\nsimulator = "kirimasim"\n[[item]]\n[[item.test]]\nname = 100\nbuild = 1\n[[item.test]]\nname = 2.0\nbuild = "1"\n')]
        self.assertEqual(names, [("100", "1", "kirimasim"), ("2", "1", "kirimasim")])
        for name in ("true", "[1]", "-1"):
            with self.assertRaises(ReaderError):
                listed(f'[[item]]\n[[item.test]]\nname = {name}\nbuild = "a"\n')
        (self.project / "twice.json").write_text('{"item": [], "item": [{"test": [{"name": "a", "name": "b", "script": "b.py"}]}]}')
        self.assertEqual([test["name"] for test in self.prepare(plan="検証 project/twice.json")[1]["planTests"]], ["b"])
        for text in ("{", "[]", "\ufeff{}", "[" * 100_000):
            (self.project / "broken.json").write_text(text, encoding="utf-8")
            self.assertEqual(self.refused("INVALID_INPUT", ANY, plan="検証 project/broken.json").path, "検証 project/broken.json")

    def test_a_long_list_keeps_its_count_only(self):
        for limit in ("MOST_TESTS", "LIST_LIMIT"):
            with patch.object(regress_plan, limit, 1):
                _, plan, _ = self.prepare()
            self.assertEqual((plan["testCount"], "planTests" in plan), (2, False))
            self.assertEqual((plan["starts"], plan["startCount"]), ([["tb/run.py"], ["tb/level.py"]], 2))

    def test_the_confirmation_names_what_the_selected_tests_start(self):
        self.plan.write_text(PLAN.replace("seeds = 2", 'seeds = 2\ninterpreter = "uv run"').replace(
            'script = "tb/level.py"', 'script = "tb/level.py"\ninterpreter = "bash -e"') + '[[item.test]]\nname = "built"\nbuild = "fifo"\n', encoding="utf-8")
        self.assertEqual(self.prepare()[1]["starts"], [["uv run", "tb/run.py"], ["bash -e", "tb/level.py"], ["kirimasim"]])
        self.assertEqual(self.prepare(tests=["level"])[1]["starts"], [["bash -e", "tb/level.py"]])
        with patch.object(regress_plan, "MOST_STARTS", 1):
            _, plan, _ = self.prepare()
        self.assertEqual((plan["starts"], plan["startCount"]), ([["uv run", "tb/run.py"]], 3))

    def test_requests_that_no_plan_can_answer(self):
        self.refused("INVALID_INPUT", "tests", tests=["other"])
        self.refused("INVALID_INPUT", "tests", tests=["order", "order"])
        self.refused("INVALID_INPUT", "waveRerun", waveRerun="yes")
        self.refused("INVALID_INPUT", untilGoals=True)
        self.refused("INVALID_INPUT", "plan", plan="検証 project")
        for path in ("../plan.toml", str(self.plan)):
            with self.assertRaises(ReaderError):
                self.prepare(plan=path)
        (self.project / "link.toml").symlink_to(self.plan)
        self.refused("REFUSED", "plan", plan="検証 project/link.toml")
        for text, field in (("[[item", None), ("[plan]", "item"), ("item = [1]", "item[0]"), ("item = []", "item"),
                            (PLAN.replace('"level"', '"ORDER"'), "item[1].test[0]"),
                            (PLAN.replace('"level"', '"--out"'), "item[1].test[0]"),
                            (PLAN.replace('script = "tb/level.py"', ""), "item[1].test[0].build")):
            self.plan.write_text(text, encoding="utf-8")
            error = self.refused("INVALID_INPUT", field)
            self.assertEqual(error.path, self.path)
        self.assertFalse((self.root / "runs").exists())

    def test_a_plan_leads_to_its_regression_and_a_record(self):
        job, plan, ref = self.prepare(waveRerun=True)
        end, _ = self.finish(job, ref)
        self.assertEqual((end["state"], end["exitCode"], end["version"], "progress" in end), ("finished", 1, "fake", False))
        opened = self.ok("results.open", path=plan["result"], expectedSha256=end["resultSha256"])
        self.assertEqual((opened["kind"], opened["finished"], opened["root"]), ("regression", True, "検証 project"))
        self.assertEqual(opened["planFile"], self.path)
        self.assertEqual(opened["resultsSha256"], end["attemptsSha256"])
        self.assertEqual([(row["test"], row["seed"], row["attempt"], row["status"])
                          for row in self.all_items(opened["runId"], "regression")],
                         [("order", "1", "1", "pass"), ("order", "7", "1", "fail"), ("order", "7", "2", "fail"),
                          ("order", "23", "1", "fail"), ("order", "23", "2", "fail"), ("level", "4", "1", "pass")])
        request = json.loads((self.root / plan["output"] / "request.json").read_bytes())
        self.assertNotIn("planTests", request)
        record = self.ok("results.open", path=plan["output"])
        self.assertEqual([record[key] for key in ("operation", "plan", "planRoot", "tests", "waveRerun", "state", "recordedExitCode")],
                         ["regression", self.path, "検証 project", [], True, "finished", 1])
        self.assertNotIn("coverage", record)
        linked = self.ok("results.open", path=record["artifact"]["path"], fromExecution=record["runId"])
        self.assertEqual(linked["recordedExitCode"], 1)

        # Its failures can run again, from the plan that the regression saved.
        again = Execution(Root(str(self.root)), str(self.binary))
        self.jobs.append(again)
        rerun = again.preview({"kind": "rerun", "regression": plan["output"] + "/regression", "root": "検証 project",
                               "test": "order", "resultsSha256": end["attemptsSha256"]})
        self.assertEqual(rerun["seeds"], ["7", "23"])

    def test_a_plan_whose_tests_all_pass_ends_with_0(self):
        job, plan, ref = self.prepare(tests=["level"])
        end, _ = self.finish(job, ref)
        self.assertEqual((end["state"], end["exitCode"], end["result"]), ("finished", 0, plan["result"]))

    def test_a_running_regression_counts_and_a_stop_keeps_what_has_ended(self):
        (self.project / "slow").touch()
        job, plan, ref = self.prepare()
        end, seen = self.finish(job, ref, stop_at=1)
        self.assertEqual((end["state"], end["exitCode"], end["stopReason"]), ("cancelled", 130, "requested"))
        counts = [now["progress"] for now in seen if "progress" in now]
        self.assertEqual(counts[0], {"ended": 1, "failed": 0})
        self.assertEqual([now["seq"] for now in seen], sorted(now["seq"] for now in seen))
        with self.assertRaises(ProcessLookupError):
            os.kill(int((self.project / "pid").read_text()), 0)
        opened = self.ok("results.open", path=plan["result"], expectedSha256=end["resultSha256"])
        self.assertTrue(opened["interrupted"])
        self.assertNotIn("progress", json.loads((self.root / plan["output"] / "completion.json").read_bytes()))

    def test_the_count_takes_each_run_once_and_leaves_an_unfinished_line(self):
        path = self.project / "results.jsonl"
        progress = regress_plan.Progress(str(path))
        self.assertIsNone(progress.read())
        rows = [{"kind": "build", "attempt": 1, "class": "pass"}, {"kind": "test", "attempt": 1, "class": "fail"},
                {"kind": "test", "attempt": 2, "class": "fail"}, {"kind": "test", "attempt": 1, "class": "not run"},
                {"kind": "test", "attempt": 1, "class": "pass"}]
        text = "".join(json.dumps(row) + "\n" for row in rows)
        path.write_text(text + "broken\n" + '{"kind": "test", "attempt"')
        self.assertEqual(progress.read(), {"ended": 2, "failed": 1})
        with path.open("a") as file:
            file.write(': 1, "class": "timeout"}\n')
        self.assertEqual(progress.read(), {"ended": 3, "failed": 2})
        self.assertEqual(progress.read(), {"ended": 3, "failed": 2})
        path.unlink()
        path.symlink_to(self.plan)
        self.assertIsNone(regress_plan.Progress(str(path)).read())

    def test_the_wait_covers_every_place_of_the_job_pool(self):
        job, plan, ref = self.prepare()
        # The stand-in says that it has 8 places. Each of them may need the time to end its job.
        self.finish(job, ref)
        with patch.object(os, "cpu_count", return_value=1):
            _, small, _ = self.prepare()
        self.assertEqual(small["stopSeconds"], 26)
        self.assertEqual(execution.rerun.current_stop_wait(Root(str(self.root)), {**small, "result": plan["result"]}), 138)

    def test_a_changed_plan_needs_a_new_confirmation(self):
        job, _, ref = self.prepare()
        self.plan.write_text(PLAN + "\n", encoding="utf-8")
        with self.assertRaises(ReaderError) as raised:
            job.start(ref)
        self.assertEqual(raised.exception.code, "STALE_REFERENCE")
        self.assertFalse((self.root / "runs").exists())

    def test_another_selection_or_plan_is_never_linked_to_the_run(self):
        (self.project / "other").touch()
        job, plan, ref = self.prepare(tests=["level"])
        end, _ = self.finish(job, ref)
        self.assertTrue(end["inputMismatch"])
        self.assertNotIn("result", end)
        (self.project / "other").unlink()
        job, plan, ref = self.prepare(tests=["level"])
        self.finish(job, ref)
        doc = json.loads((self.root / plan["result"]).read_bytes())
        self.assertTrue(regress_plan.matches(plan, doc))
        for change in ({"plan": {**doc["plan"], "sha256": "0" * 64}}, {"plan": {"digest": doc["plan"]["digest"]}},
                       {"selection": {**doc["selection"], "tests": []}}, {"selection": {**doc["selection"], "tags": ["fast"]}},
                       {"selection": {**doc["selection"], "items": ["LEVEL-1"]}},
                       {"selection": {**doc["selection"], "priority": 1}}, {"selection": {**doc["selection"], "random_seeds": True}},
                       {"plan": None}):
            self.assertFalse(regress_plan.matches(plan, {**doc, **change}), change)

    def test_a_saved_record_must_describe_the_command_that_it_names(self):
        job, plan, ref = self.prepare(tests=["level"])
        self.finish(job, ref)
        directory = self.root / plan["output"]
        original = (directory / "request.json").read_bytes()
        completion = json.loads((directory / "completion.json").read_bytes())

        def saved(**changes):
            write_json(directory / "request.json", {**json.loads(original), **changes})
            write_json(directory / "completion.json", {**completion, "requestSha256": sha(directory / "request.json")})
            return self.call("results.open", path=plan["output"])

        self.assertIn("artifact", saved()["result"])
        for change in ({"args": ["run", "./other.toml"]}, {"root": "elsewhere"}, {"tags": ["smoke"]}, {"coverage": True}):
            changed = saved(**change)["result"]
            self.assertTrue(changed["inputMismatch"], change)
            self.assertNotIn("artifact", changed)
        for name, value in (("plan", "../plan.toml"), ("plan", "plan.txt"), ("root", "../elsewhere"), ("tests", ["--out"]),
                            ("tests", ["level", "level"]), ("tags", ["-j"]), ("tags", None), ("sources", {}),
                            ("sources", {**plan["sources"], "検証 project/builds.csv": "0" * 64}), ("result", "runs/other"), ("waveRerun", "yes")):
            self.assertIn("error", saved(**{name: value}), (name, value))
        # Beside a plan in CSV other files belong to it, but no file of another name or place.
        path = "検証 project/plan.csv"
        known = {path: "0" * 64, "検証 project/builds.csv": "1" * 64}
        self.assertEqual(saved(plan=path, sources=known)["result"]["sourcePaths"], list(known))
        for sources in ({**known, "builds.csv": "2" * 64}, {**known, "検証 project/other.csv": "2" * 64}, {**known, "検証 project/about.csv": "x"},
                        dict(reversed(known.items())), {"検証 project/builds.csv": "1" * 64}):
            self.assertIn("error", saved(plan=path, sources=sources), sources)

    def test_the_tool_is_stopped_by_its_own_signal_only(self):
        (self.project / "slow").touch()
        job, _, ref = self.prepare()
        with patch.object(execution.os, "killpg", wraps=os.killpg) as group:
            self.finish(job, ref, stop_at=1)
        self.assertEqual((self.project / "signals").read_text(), "1")
        self.assertNotIn(signal.SIGKILL, [call.args[1] for call in group.call_args_list])


if __name__ == "__main__":
    unittest.main()
