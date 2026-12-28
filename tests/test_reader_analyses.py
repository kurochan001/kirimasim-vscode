"""IO-06. What kirimasim-regress writes about saved regressions: triage, diff and bisect."""

import hashlib
import json
import unittest

from support import ReaderCase, write_json

BASE = "docs/example/analyses"
ID = {"kind": "test", "item": "BR-01", "test": "t_burst", "seed": "2", "attempt": "1"}


class AnalysisTests(ReaderCase):
    def doc(self, name):
        return json.loads((self.root / BASE / name).read_bytes())

    def open(self, name):
        return self.ok("results.open", path=f"{BASE}/{name}")

    def refused(self, doc, field, code="INTEGRITY_ERROR"):
        write_json(self.root / BASE / "changed.json", doc)
        self.assertEqual(self.fails(code, "results.open", path=f"{BASE}/changed.json").get("field"), field)

    def rows(self, run, view, **chosen):
        return self.ok("results.list", runId=run["runId"], view=view, filter=chosen)["items"]

    def test_the_groups_hold_every_failure_once(self):
        run = self.open("triage.json")
        self.assertEqual((run["kind"], run["counts"], run["warnings"]), ("triage", {"groups": 2, "failures": 6}, []))
        groups = self.rows(run, "triage")
        self.assertEqual([(g["group"], g["count"], g["class"]) for g in groups], [("1", 5, "fail"), ("2", 1, "fail")])
        first, second = (self.rows(run, "failures", group=g["group"]) for g in groups)
        self.assertEqual((len(first), len(second)), (5, 1))
        self.assertEqual([row["representative"] for row in first], [True] + [False] * 4)
        detail = self.ok("results.detail", runId=run["runId"], itemId=groups[0]["itemId"])
        self.assertEqual(detail["representative"], ID)
        self.assertEqual(detail["first_seen"]["directory"], "later")

    def test_the_hashes_name_the_regressions_of_the_example(self):
        later = self.open("later")
        self.assertEqual(later["resultsSha256"], hashlib.sha256((self.root / BASE / "later/results.jsonl").read_bytes()).hexdigest())
        for name, key in (("triage.json", "regression"), ("diff.json", "later"), ("bisect.json", "regression")):
            place = self.open(name)[key]
            self.assertEqual((place["resultsSha256"], place["planDigest"]), (later["resultsSha256"], later["planDigest"]), name)
        self.assertEqual(self.open("triage.json")["regression"]["start"], later["start"])
        self.assertEqual(self.open("earlier")["resultsSha256"], self.open("diff.json")["earlier"]["resultsSha256"])

    def test_an_attempt_is_selected_by_its_identity(self):
        run = self.open("later")
        self.assertEqual(len(self.rows(run, "regression", **ID)), 1)
        self.assertEqual(self.rows(run, "regression", **{**ID, "seed": "99"}), [])
        # An unseeded attempt has an empty name, which no seed has.
        path = self.root / BASE / "later/results.jsonl"
        rows = [json.loads(line) for line in path.read_bytes().splitlines()]
        rows[0]["seed"] = None
        path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")
        found = self.rows(self.open("later"), "regression", seed="")
        self.assertEqual([row["test"] for row in found], [rows[0]["test"]])

    def test_a_comparison_separates_new_failures(self):
        run = self.open("diff.json")
        self.assertEqual(run["counts"], {"newly failing": 6, "fixed": 1})
        self.assertEqual({row["later"] for row in self.rows(run, "diff", change="newly failing")}, {"fail"})
        self.assertEqual([(row["earlier"], row["later"]) for row in self.rows(run, "diff", change="fixed")], [("fail", "pass")])

    def test_a_comparison_lists_its_coverage_goals_and_reruns(self):
        run = self.open("coverage-diff.json")
        self.assertEqual((run["counts"], run["reruns"], run["goals"]),
                         ({"newly failing": 1}, {"disagrees": 1}, {"no longer reached": 3, "newly reached": 1, "other": 1, "unchanged": 2}))
        name = lambda row: row.get("goal") or f"{row['sources']} {row['metric']}"
        lost = self.rows(run, "diffGoals", change="no longer reached")
        self.assertEqual([(row["kind"], name(row), row["earlier"]["counted"], row["later"]["counted"], row["comparison"]) for row in lost], [
            ("log", "depth4", "2", "0", "unverified"), ("functional", "tb.levels", "3", "2", "same"),
            ("code", "rtl/flags.sv branch", "3", "2", "same")])
        self.assertEqual([name(row) for row in self.rows(run, "diffGoals", change="newly reached")], ["depth3"])
        # Fewer hits of a goal that is still reached.
        self.assertEqual([name(row) for row in self.rows(run, "diffGoals", change="other")], ["tb.c_drain"])
        self.assertEqual([name(row) for row in self.rows(run, "diffGoals", change="unchanged")], ["rtl/fifo.sv branch", "rtl/fifo.sv line"])
        [rerun] = self.rows(run, "diffReruns", status="disagrees")
        self.assertEqual({key: rerun[key] for key in ("item", "test", "seed", "attempt", "side", "primary", "diagnostic")},
                         {"item": "FIFO-02", "test": "order", "seed": "7", "attempt": "2", "side": "later", "primary": "fail", "diagnostic": "pass"})
        doc = self.doc("coverage-diff.json")
        doc["diagnostics"][0].update(diagnostic="fail", disagrees=False)
        doc["diagnostics"].append({**doc["diagnostics"][0], "side": "earlier", "primary": None})
        write_json(self.root / BASE / "changed.json", doc)
        same = self.open("changed.json")
        self.assertEqual((same["reruns"], [[row["primary"] for row in self.rows(same, "diffReruns", status=status)] for status in ("agrees", "unpaired")]),
                         ({"agrees": 1, "unpaired": 1}, [["fail"], [None]]))
        # The origin of a log goal is not the origin of the row.
        detail = self.ok("results.detail", runId=run["runId"], itemId=lost[0]["itemId"])
        self.assertEqual((detail["origin"], detail["countedFrom"]), ("coverage-diff.json:coverage[1]", "build"))

    def test_the_sort_of_a_goal_follows_both_states(self):
        doc = self.doc("coverage-diff.json")
        row = next(row for row in doc["coverage"] if row["kind"] == "functional")
        cases = {("reached", "not measured"): "no longer reached", ("not measured", "reached"): "newly reached",
                 ("not reached", "not measured"): "other", (None, "reached"): "other", ("reached", None): "other",
                 ("not reached", "not reached"): "unchanged"}
        side = lambda status: None if status is None else {**row["earlier"], "status": status}
        doc["coverage"] = [{**row, "configuration": str(n), "earlier": side(a), "later": side(b)} for n, (a, b) in enumerate(cases)]
        # A percentage can have decimals. Two simulators have a row each for one goal.
        doc["coverage"][0]["later"]["required"] = 99.5
        doc["coverage"].append({**doc["coverage"][5], "later": {**side("reached"), "simulator": "verilator"}})
        write_json(self.root / BASE / "changed.json", doc)
        rows = self.rows(self.open("changed.json"), "diffGoals")
        self.assertEqual([row["change"] for row in rows], [*cases.values(), "newly reached"])
        self.assertEqual((rows[0]["later"]["required"], rows[1]["later"]["required"]), ("99.5", "4"))

    def test_older_code_goals_have_no_sources(self):
        doc = self.doc("coverage-diff.json")
        doc["coverage"] = [row for row in doc["coverage"] if row["kind"] == "code"][:1]
        del doc["coverage"][0]["sources"]
        write_json(self.root / BASE / "changed.json", doc)
        self.assertIsNone(self.rows(self.open("changed.json"), "diffGoals")[0]["sources"])

    def test_contradictions_in_goals_and_reruns_are_refused(self):
        def goal(doc, **fields):
            doc["coverage"][0].update(fields)

        def rerun(doc, **fields):
            doc["diagnostics"][0].update(fields)
        cases = [
            (lambda d: goal(d, kind="toggle"), "coverage[0].kind"), (lambda d: goal(d, earlier=None, later=None), "coverage[0]"),
            (lambda d: d["coverage"].append(d["coverage"][0]), "coverage[7]"), (lambda d: rerun(d, side="both"), "diagnostics[0].side"),
            (lambda d: rerun(d, primary=None), "diagnostics[0]"), (lambda d: d["diagnostics"].append(d["diagnostics"][0]), "diagnostics[1]"),
        ]
        for change, field in cases:
            with self.subTest(field=field):
                doc = self.doc("coverage-diff.json")
                change(doc)
                self.refused(doc, field)
        for change, field in [
            (lambda d: d["coverage"][0]["later"].update(counted=1.5), "coverage[0].later.counted"),
            (lambda d: d["coverage"][0]["later"].pop("status"), "coverage[0].later.status"),
            (lambda d: rerun(d, disagrees="yes"), "diagnostics[0].disagrees"),
        ]:
            with self.subTest(field=field):
                doc = self.doc("coverage-diff.json")
                change(doc)
                self.refused(doc, field, "INVALID_INPUT")

    def test_the_sort_of_a_change_follows_both_verdicts(self):
        cases = {("pass", "error"): "newly failing", (None, "timeout"): "newly failing", ("skipped", "fail"): "newly failing",
                 ("not run", "fail"): "newly failing", ("known failure", "pass"): "fixed", ("timeout", "pass"): "fixed",
                 ("known failure", "fail"): "other", ("fail", "timeout"): "other", ("fail", None): "other",
                 ("pass", "known failure"): "other", (None, "pass"): "other", ("pass", "later verdict"): "other"}
        doc = self.doc("diff.json")
        row = doc["verdict_changes"][0]
        doc["verdict_changes"] = [{**row, "seed": n, "earlier": a, "later": b} for n, (a, b) in enumerate(cases)]
        write_json(self.root / BASE / "changed.json", doc)
        found = {(r["earlier"], r["later"]): r["change"] for r in self.rows(self.open("changed.json"), "diff")}
        self.assertEqual(found, cases)

    def test_a_bisection_opens_from_its_directory_or_file(self):
        by_file, by_directory = self.open("bisect.json"), self.ok("results.open", path=BASE)
        self.assertEqual((by_file["state"], by_file["firstFailing"], by_file["pair"]["seed"]),
                         ("identified", self.doc("bisect.json")["first_failing"], "3"))
        for run in (by_file, by_directory):
            run["items"] = self.all_items(run.pop("runId"), "bisect")
        self.assertEqual(by_file, by_directory)
        self.assertEqual([row["outcome"] for row in by_file["items"]].count("fail"), 2)

    def test_an_unfinished_bisection_names_its_candidates(self):
        doc = self.doc("bisect.json")
        candidates = [trial["commit"] for trial in doc["trials"][:2]]
        doc.update(status="ambiguous", first_failing=None, candidates=candidates)
        del doc["trials"][0]["exit_code"]
        doc["trials"][0].update(outcome="skip", worktree="kirimasim-bisect-x/checkout")
        write_json(self.root / BASE / "changed.json", doc)
        run = self.open("changed.json")
        self.assertEqual((run["state"], run["firstFailing"], run["candidates"]), ("ambiguous", None, candidates))
        row = self.rows(run, "bisect")[0]
        self.assertTrue(row["cleanupFailed"])
        self.assertEqual(self.ok("results.detail", runId=run["runId"], itemId=row["itemId"])["worktree"], "kirimasim-bisect-x/checkout")

    def test_files_from_before_the_hashes_and_positions_open(self):
        doc = self.doc("triage.json")
        for place in (doc["regression"], *doc["earlier"]):
            del place["results_sha256"], place["plan_digest"]
        for group in doc["groups"]:
            del group["positions"]
            for member in (*group["members"], group["representative"]):
                del member["simulator_error"], member["position"]
        write_json(self.root / BASE / "changed.json", doc)
        run = self.open("changed.json")
        self.assertNotIn("resultsSha256", run["regression"])
        self.assertEqual(run["counts"]["failures"], 6)

    def test_contradictions_in_a_triage_are_refused(self):
        def group(change):
            doc = self.doc("triage.json")
            change(doc["groups"])
            return doc
        self.refused(group(lambda g: g[0].update(count=4)), "groups[0].count")
        self.refused(group(lambda g: g[1].update(members=[], count=0)), "groups[1].count")
        self.refused(group(lambda g: g[1].update(id=g[0]["id"])), "groups[1].id")
        self.refused(group(lambda g: g[1].update(representative=g[0]["members"][0])), "groups[1].representative")
        self.refused(group(lambda g: g[1].update(members=[g[0]["members"][1]])), "groups[1].members[0]")
        self.refused(group(lambda g: g[0]["members"][0].update(attempt=0)), "groups[0].members[0].attempt")
        self.refused(group(lambda g: g[0]["members"][0].update(kind="other")), "groups[0].members[0].kind")

    def test_contradictions_in_a_comparison_or_bisection_are_refused(self):
        doc = self.doc("diff.json")
        doc["verdict_changes"][1] = doc["verdict_changes"][0]
        self.refused(doc, "verdict_changes[1]")
        doc = self.doc("diff.json")
        doc["verdict_changes"][0]["later"] = "pass"
        self.refused(doc, "verdict_changes[0]")
        for change, field in (({"first_failing": self.doc("bisect.json")["good"]}, "first_failing"),
                              ({"candidates": ["HEAD"], "first_failing": None}, "candidates[0].commit"),
                              ({"good": "main"}, "good")):
            self.refused({**self.doc("bisect.json"), **change}, field)
        doc = self.doc("bisect.json")
        doc["trials"][1]["commit"] = doc["trials"][0]["commit"]
        self.refused(doc, "trials[1].commit")
        for path in ("../outside", "/tmp/outside", "trials/../../x"):
            doc = self.doc("bisect.json")
            doc["trials"][0]["regression"] = path
            self.refused(doc, "trials[0].regression")

    def test_a_newer_schema_is_named(self):
        for name in ("triage.json", "diff.json", "bisect.json"):
            doc = self.doc(name)
            doc["schema"] = doc["schema"][:-1] + "2"
            self.refused(doc, "schema", "UNSUPPORTED_SCHEMA")

    def test_a_change_withholds_the_evidence_but_keeps_the_rows(self):
        run = self.open("triage.json")
        failure = self.rows(run, "failures")[0]
        doc = self.doc("triage.json")
        doc["groups"].pop()
        write_json(self.root / BASE / "triage.json", doc)
        detail = self.ok("results.detail", runId=run["runId"], itemId=failure["itemId"])
        self.assertNotIn("message", {k for k in detail if k != "withheld"} - set(failure))
        self.assertNotIn("log", detail)


if __name__ == "__main__":
    unittest.main()
