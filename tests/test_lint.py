"""P1 saved kirima-lint editor contract. No CLI, solver or editor is needed."""

import hashlib
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch

from support import sha, write_json
from kirimasim_reader.errors import ReaderError
from kirimasim_reader.paths import Root
from kirimasim_reader.server import Service

FIXTURES = Path(__file__).resolve().parents[1] / "test/fixtures/lint"


class LintTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        shutil.copytree(FIXTURES, self.root, dirs_exist_ok=True)
        self.reader = Service(Root(str(self.root)), max_frame_bytes=1 << 20, max_json_depth=64)
        self.report = self.root / "tb/report.en.json"
        self.source = self.root / "tb/check.sv"
        self.selected = self.root / "tb/selected.json"
        self.doc = json.loads(self.report.read_bytes())
        self.choice = json.loads(self.selected.read_bytes())
        self.finding = self.doc["findings"][0]

    def open(self, kind="tb", lang="en"):
        run = self.reader.open({"path": f"{kind}/report.{lang}.json", "lintSelection": f"{kind}/selected.json"})
        return run, self.reader.list({"runId": run["runId"], "view": "lint"})["items"]

    def fails(self, code):
        with self.assertRaises(ReaderError) as exception:
            self.open()
        self.assertEqual(exception.exception.code, code)

    def save(self):
        write_json(self.report, self.doc)
        write_json(self.selected, self.choice)

    def test_mixed_project_receipts_keep_the_review_status_and_exact_header_positions(self):
        reader = Service(Root(str(self.root / "project")), max_frame_bytes=1 << 20, max_json_depth=64)
        for lang in ("en", "ja"):
            with self.subTest(lang=lang):
                run = reader.open({"path": f"{lang}/report.json", "lintSelection": f"{lang}/selected.json"})
                self.assertEqual((run["profile"], run["gate"], run["clean"]), ("mixed", "fail", False))
                debt, new, waived = reader.list({"runId": run["runId"], "view": "lint"})["items"]
                self.assertEqual([row["status"] for row in (debt, new, waived)], ["known-debt", "new", "waived"])
                self.assertEqual(debt["file"], "rtl/check.sv")
                link = debt["related"][1]
                self.assertEqual((link["file"], link["range"]), ("rtl/sample.svh", [0, 20, 0, 26]))
                self.assertEqual((new["file"], new["range"]), ("tb/check.sv", [5, 20, 5, 30]))
                self.assertEqual(new["comparison"]["intents"], ["reject-unknown", "match-unknown"])
                self.assertNotIn("comparison", debt)
                self.assertNotIn("comparison", waived)
                self.assertEqual(waived["reason"], "waived")
                reader.close({"runId": run["runId"]})
        with self.assertRaises(ReaderError) as exception:
            reader.open({"path": "en/report.json", "lintSelection": "ja/selected.json"})
        self.assertEqual(exception.exception.code, "INTEGRITY_ERROR")

    def test_gate_open_requires_both_receipt_fields_and_checks_the_original_report(self):
        params = {"path": "tb/report.en.json", "lintSelection": "tb/selected.json", "lintGate": True}
        with self.assertRaises(ReaderError) as exception:
            self.reader.open(params)
        self.assertEqual(exception.exception.field, "lintGate")
        for flag in (1, False, "true", None):
            with self.subTest(flag=flag), self.assertRaises(ReaderError):
                self.reader.open(params | {"lintGate": flag})
        write_json(self.selected, self.choice | {"reportSha256": sha(self.report), "exitCode": 1})
        view = self.reader.open(params)
        self.assertEqual((view["gate"], view["total"]), ("fail", 1))
        self.reader.close({"runId": view["runId"]})
        self.report.write_bytes(self.report.read_bytes() + b" ")
        with self.assertRaises(ReaderError) as exception:
            self.reader.open(params)
        self.assertEqual(exception.exception.code, "INTEGRITY_ERROR")

    def test_receipt_binds_the_report_bytes_and_the_process_exit_code_as_a_pair(self):
        receipt = {"reportSha256": sha(self.report), "exitCode": 1}
        for fields, code in (
            ({"exitCode": 1}, "INVALID_INPUT"), ({"reportSha256": receipt["reportSha256"]}, "INVALID_INPUT"),
            (receipt | {"exitCode": 0}, "INTEGRITY_ERROR"), (receipt | {"exitCode": True}, "INVALID_INPUT"),
            (receipt | {"reportSha256": "invalid"}, "INTEGRITY_ERROR"), (receipt | {"extra": 0}, "INVALID_INPUT"),
        ):
            with self.subTest(fields=fields):
                write_json(self.selected, self.choice | fields)
                self.fails(code)
        write_json(self.selected, self.choice | receipt)
        self.open()
        self.report.write_bytes(self.report.read_bytes() + b" ")
        self.fails("INTEGRITY_ERROR")

    def test_pinned_report_and_independent_configuration_in_both_languages(self):
        for kind, rule, position in (("tb", "KL-TB-001", [2, 8, 2, 18]), ("rtl", "KL-RTL-001", [3, 13, 3, 24])):
            for lang in ("en", "ja"):
                with self.subTest(profile=kind, lang=lang):
                    run, (row,) = self.open(kind, lang)
                    self.assertEqual((run["kind"], run["gate"], run["total"]), ("lint", "fail", 1))
                    self.assertEqual((row["ruleId"], row["range"]), (rule, position))
                    self.assertEqual(len(run["watchedPaths"]), 3)
                    self.assertNotIn("remedies", row)
                    if kind == "rtl":
                        self.assertEqual(row["originals"][0]["range"], [3, 13, 3, 19])
                    else:
                        self.assertEqual(row["evidence"]["example"]["result"], "1'bx")

    def test_macro_argument_links_have_their_own_ranges_but_no_primary_mark_or_preview(self):
        for lang in ("en", "ja"):
            with self.subTest(lang=lang):
                run, rows = self.open("macro", lang)
                self.assertEqual((run["gate"], run["clean"]), ("pass", False))
                self.assertEqual([r["reason"] for r in rows], ["macro", "macro"])
                self.assertEqual([r["path"] for r in run["editors"]], ["macro/check.sv"])
                self.assertEqual([[link["range"] for link in r["related"]] for r in rows],
                                 [[[4, 10, 4, 11], [3, 36, 3, 38]], [[4, 32, 4, 33], [3, 41, 3, 43]]])
                for row in rows:
                    for key in ("range", "file", "comparison"):
                        self.assertNotIn(key, row)
                self.reader.close({"runId": run["runId"]})

    def test_macro_links_obey_the_same_path_and_input_checks_as_direct_findings(self):
        location = dict(path="tb/check.sv", line=3, column=9, unmappedReason="macro")
        link = dict(path="tb/check.sv", line=3, column=9, endLine=3, endColumn=12)
        self.finding.update(location=location, relatedLocations=[
            link, location, link | {"path": "../escape.sv"}, link | {"path": "unlisted.sv"}, link | {"column": 13},
        ])
        self.save()
        _, (row,) = self.open()
        self.assertNotIn("comparison", row)
        first, *others = row["related"]
        self.assertEqual(first["range"], [2, 8, 2, 11])
        self.assertEqual([r["reason"] for r in others], ["macro", "outside", "untracked", "invalid-range"])
        for path in ("unlisted.sv", "../escape.sv"):
            location["path"] = path
            self.save()
            self.assertNotIn("related", self.open()[1][0])

    def test_randomization_diagnostics_distinguish_same_named_operands_and_declarations(self):
        for lang in ("en", "ja"):
            with self.subTest(lang=lang):
                _, (call, constraint) = self.open("random", lang)
                self.assertEqual((call["ruleId"], call["range"]), ("KL-RAND-001", [8, 24, 8, 38]))
                self.assertEqual(call["related"][0]["range"], [8, 16, 8, 22])
                self.assertEqual((constraint["ruleId"], constraint["range"]), ("KL-RAND-002", [9, 23, 9, 25]))
                self.assertEqual([link["range"] for link in constraint["related"]], [
                    [9, 18, 9, 22], [9, 26, 9, 30], [2, 19, 2, 23], [7, 24, 7, 28],
                ])

    def test_related_links_use_independent_verified_boundaries_and_preserve_declared_order(self):
        _, (shift,) = self.open("rtl")
        self.assertEqual([(link["file"], link["range"]) for link in shift["related"]],
                         [("rtl/shift.sv", [3, 13, 3, 19]), ("rtl/shift.sv", [0, 47, 0, 53])])
        source = self.root / "tb/inc.svh"
        prefix = "\ufeff/*例😀*/\tlogic "
        source.write_bytes((prefix + "value;\r\n").encode())
        col = len(prefix.encode()) + 1
        units = len(prefix[1:].encode("utf-16-le")) // 2
        for doc in self.doc, self.choice:
            doc["inputs"][0]["includes"] = [{"name": "inc.svh", "path": "tb/inc.svh"}]
            doc["inputs"].append({"path": "tb/inc.svh", "sha256": sha(source)})
        loc = dict(path="tb/inc.svh", line=1, endLine=1, column=col, endColumn=col + 5, message="declared here")
        self.finding["relatedLocations"] = [loc, loc | {"path": "../other.svh"}, loc | {"column": 7},
                                            loc | {"path": "not-read.svh"},
                                            dict(path="tb/check.sv", line=2, column=1, unmappedReason="macro")]
        self.save()
        run, (row,) = self.open()
        first, *others = row["related"]
        self.assertEqual(first["message"], "declared here")
        self.assertEqual(first["range"], [0, units, 0, units + 5])
        self.assertEqual([link["reason"] for link in others], ["outside", "invalid-range", "untracked", "macro"])
        self.assertTrue(all("range" not in link for link in others))
        self.assertEqual({e["path"] for e in run["editors"]}, {"tb/check.sv", "tb/inc.svh"})
        source.write_bytes(b"// changed")
        self.assertIn("changed", self.reader.check({"runId": run["runId"], "paths": []}))
        self.fails("STALE_REFERENCE")

    def test_related_location_in_external_dir_is_not_a_navigation_target(self):
        extra = self.root / "rtl/shift.sv"
        for doc in self.doc, self.choice:
            doc["inputs"][0]["includes"] = [{"name": "../rtl/shift.sv", "path": "rtl/shift.sv"}]
            doc["inputs"].append({"path": "rtl/shift.sv", "sha256": sha(extra)})
            doc["configuration"]["externalDirs"] = ["./rtl/"]
        self.finding["relatedLocations"] = [dict(path="rtl/shift.sv", line=1, endLine=1, column=48, endColumn=54)]
        self.sign_config()
        run, (row,) = self.open()
        self.assertEqual(row["related"][0]["reason"], "external")
        self.assertNotIn("range", row["related"][0])
        self.assertEqual([e["path"] for e in run["editors"]], ["tb/check.sv"])

    def test_only_checked_intents_and_the_original_hash_reach_the_editor(self):
        self.finding["remedies"][0].update(command="untrusted", intent="open link", sideEffect="hidden")
        self.save()
        _, (row,) = self.open()
        self.assertNotIn("remedies", row)
        self.assertEqual(row["comparison"], {"intents": ["reject-unknown", "match-unknown"],
                                              "originalSha256": hashlib.sha256(b"got != exp").hexdigest()})
        self.finding["origin"] = "slang"
        self.save()
        self.assertNotIn("comparison", self.open()[1][0])

    def test_damaged_or_unsupported_suggestions_do_not_hide_the_finding(self):
        reject, same = self.finding["remedies"]
        wrong = [[same, same], [None], [same | {"id": ["other"]}], [same | {"replacement": "run()"}],
                 [same, reject | {"original": "x != y"}], [same | {"original": "call() != x"}]]
        for choices in wrong:
            self.finding["remedies"] = choices
            self.save()
            _, (row,) = self.open()
            self.assertEqual(row["range"], [2, 8, 2, 18])
            self.assertNotIn("comparison", row)

    def test_bom_crlf_tab_and_both_utf8_boundaries(self):
        prefix = "\ufeff\t/*日本😀*/ "
        text = prefix + "got != exp\r\nend\r\n"
        self.source.write_bytes(text.encode())
        for doc in self.doc, self.choice:
            doc["inputs"][0]["sha256"] = sha(self.source)
        start = len(prefix.encode()) + 1
        col = len(prefix[1:].encode("utf-16-le")) // 2
        loc = self.finding["location"]
        loc.update(line=1, column=start, endLine=1, endColumn=start + 10)
        self.save()
        run, (row,) = self.open()
        self.assertEqual(row["range"], [0, col, 0, col + 10])
        self.assertEqual(run["editors"][0]["textSha256"], hashlib.sha256(text[1:].replace("\r", "").encode()).hexdigest())
        inside = len("\ufeff\t/*日".encode()) + 2
        for a, b in ((1, start), (inside, start), (4, inside), (start, start), (start, start + 11), (start, 4)):
            loc.update(column=a, endColumn=b)
            self.save()
            _, (unmapped,) = self.open()
            self.assertNotIn("range", unmapped)
            self.assertEqual(unmapped["reason"], "invalid-range")
        loc.update(column=start, endLine=2, endColumn=4)
        self.save()
        self.assertEqual(self.open()[1][0]["range"], [0, col, 1, 3])

    def test_unmapped_external_and_outside_findings_keep_coordinates_without_navigation(self):
        loc = self.finding["location"]
        for reason, alternate in (("macro", {"path": "tb/check.sv", "line": 1, "column": 1, "unmappedReason": "macro"}),
                                  ("no-location", None), ("outside", loc | {"path": "../other.sv"}),
                                  ("untracked", loc | {"path": "tb/other.sv"})):
            self.finding["location"] = alternate
            self.save()
            _, (row,) = self.open()
            self.assertEqual((row["location"], row["reason"]), (alternate, reason))
            self.assertNotIn("range", row)
        self.finding.update(scope="external", location=loc)
        self.doc["counts"] = {"project": 0, "external": 1}
        self.save()
        self.assertEqual(self.open()[1][0]["reason"], "external")

    def test_configuration_tool_and_input_must_match_independent_selection(self):
        for change in ({"top": "other"}, {"defines": ["DEBUG"]}, {"includeDirs": ["b", "a"]}):
            self.choice["configuration"] = self.doc["configuration"] | change
            self.save()
            self.fails("INTEGRITY_ERROR")
        self.choice["configuration"] = self.doc["configuration"]
        self.choice["tool"]["ruleset"] = "2"
        self.save()
        self.fails("INTEGRITY_ERROR")
        self.choice["tool"] = self.doc["tool"]
        self.choice["inputs"][0]["sha256"] = "0" * 64
        self.save()
        self.fails("INTEGRITY_ERROR")
        self.choice["inputs"] = self.doc["inputs"]
        self.doc["configSha256"] = "0" * 64
        self.save()
        self.fails("INTEGRITY_ERROR")
        shutil.copyfile(self.report, self.selected)
        self.doc["configSha256"] = json.loads((FIXTURES / "tb/report.en.json").read_bytes())["configSha256"]
        write_json(self.report, self.doc)
        self.fails("INVALID_INPUT")

    def test_reading_rejects_symlinks_and_any_changed_dependency(self):
        extra = self.root / "tb/defs.svh"
        extra.write_text("// dependency\n")
        for d in self.doc, self.choice:
            d["inputs"][0]["includes"] = [{"name": "defs.svh", "path": "tb/defs.svh"}]
            d["inputs"].append({"path": "tb/defs.svh", "sha256": sha(extra)})
        self.save()
        run, _ = self.open()
        extra.write_text("// new\n")
        self.assertIn("changed", self.reader.check({"runId": run["runId"], "paths": []}))
        self.fails("STALE_REFERENCE")
        extra.unlink()
        extra.symlink_to(self.source)
        self.fails("REFUSED")
        self.doc["inputs"][1]["path"] = "../escape"
        self.save()
        self.fails("REFUSED")

    def test_policy_files_are_verified_independently_from_the_sources(self):
        policy = self.root / "baseline.json"
        write_json(policy, {"schema": "kirima-lint.baseline/1", "entries": []})
        for d in self.doc, self.choice:
            d["configuration"]["policyFiles"] = {"baseline": {"path": policy.name, "sha256": sha(policy)}}
        self.sign_config()
        self.assertIn(policy.name, self.open()[0]["watchedPaths"])
        policy.write_text("{ }")
        self.fails("STALE_REFERENCE")

    def sign_config(self):
        config = {k: self.doc[k] for k in ("tool", "configuration", "profile")}
        raw = json.dumps(config, sort_keys=True, separators=(",", ":")).encode()
        self.doc["configSha256"] = hashlib.sha256(raw).hexdigest()
        self.save()

    def test_file_lists_and_project_configuration_invalidate_a_selection(self):
        setup = self.root / "lint.toml"
        setup.write_text('version = 1\n')
        self.doc["setupFiles"] = [{"path": setup.name, "sha256": sha(setup)}]
        self.save()
        self.fails("INTEGRITY_ERROR")
        self.choice["setupFiles"] = self.doc["setupFiles"]
        self.save()
        run, _ = self.open()
        self.assertIn(setup.name, run["watchedPaths"])
        setup.write_text('version = 1  # comment\n')
        self.assertIn("changed", self.reader.check({"runId": run["runId"], "paths": []}))
        self.fails("STALE_REFERENCE")

    def test_mixed_roles_come_from_the_nearest_directory_unless_external(self):
        for d in self.doc, self.choice:
            d["profile"] = "mixed"
            d["configuration"]["roleDirs"] = {".": "shared", "tb": "tb"}
            d["inputs"][0]["role"] = "tb"
        self.finding["role"] = "tb"
        self.sign_config()
        self.assertIn("comparison", self.open()[1][0])
        self.finding["role"] = "rtl"
        self.save()
        self.fails("INTEGRITY_ERROR")
        self.finding["role"] = "tb"
        for d in self.doc, self.choice:
            d["configuration"]["roleDirs"]["tb"] = "rtl"
        self.sign_config()
        self.fails("INTEGRITY_ERROR")
        for d in self.doc, self.choice:
            d["configuration"]["roleDirs"]["tb"] = "tb"
            d["configuration"]["externalDirs"] = ["."]
        self.sign_config()
        self.fails("INTEGRITY_ERROR")
        for d in self.doc, self.choice:
            d["inputs"][0]["role"] = "external"
        self.doc["checks"]["rules"] = "disabled"  # No project RTL or TB input remains.
        self.finding["role"] = "external"
        self.sign_config()
        self.fails("INTEGRITY_ERROR")
        self.finding["scope"] = "external"
        self.doc["counts"] = {"project": 0, "external": 1}
        self.save()
        _, (row,) = self.open()
        self.assertEqual(row["reason"], "external")
        self.assertNotIn("comparison", row)

    def test_classification_directories_must_stay_under_the_root_without_links(self):
        (self.root / "linked").symlink_to(self.root / "rtl", target_is_directory=True)
        for directory in ("../outside", "/outside", "linked", "missing", "tb/check.sv"):
            with self.subTest(directory=directory):
                for d in self.doc, self.choice:
                    d["configuration"]["externalDirs"] = [directory]
                self.sign_config()
                self.fails("REFUSED")
        for d in self.doc, self.choice:
            d["configuration"].update(externalDirs=["rtl"], directoryAliases={"linked": "rtl"})
        self.sign_config()
        self.fails("REFUSED")

    def test_only_testbench_warnings_offer_a_comparison_preview(self):
        self.finding["severity"] = "error"
        self.save()
        self.assertNotIn("comparison", self.open()[1][0])
        self.finding["severity"] = "warning"
        for d in self.doc, self.choice:
            d["profile"] = "rtl"
        self.sign_config()
        self.assertNotIn("comparison", self.open()[1][0])

    def test_mixed_inputs_check_role_and_order(self):
        extra = self.root / "rtl/shift.sv"
        for d in self.doc, self.choice:
            d["profile"] = "mixed"
            d["configuration"]["sources"].append("rtl/shift.sv")
            d["inputs"][0]["role"] = "tb"
            d["inputs"].append({"path": "rtl/shift.sv", "role": "rtl", "sha256": sha(extra)})
        self.sign_config()
        self.assertIn("rtl/shift.sv", self.open()[0]["watchedPaths"])
        self.choice["configuration"]["sources"].reverse()
        self.save()
        self.fails("INTEGRITY_ERROR")
        self.choice["configuration"]["sources"].reverse()
        self.choice["inputs"][0]["role"] = "shared"
        self.save()
        self.fails("INTEGRITY_ERROR")
        self.choice["inputs"] = self.doc["inputs"]
        self.doc["inputs"][0].pop("role")
        self.save()
        self.fails("INVALID_INPUT")

    def test_known_debt_and_waivers_require_the_checked_policy_and_unexpired_entry(self):
        self.doc.update(exitCode=0, gate="pass")
        self.finding["status"] = "known-debt"
        self.save()
        self.fails("INVALID_INPUT")
        entry = {k: self.finding[k] for k in ("ruleId", "fingerprint")}
        policy = self.root / "policy.json"

        def select(kind, entries):
            write_json(policy, {"schema": f"kirima-lint.{kind}/1", "entries": entries})
            for d in self.doc, self.choice:
                d["configuration"]["policyFiles"] = {kind: {"path": policy.name, "sha256": sha(policy)}}
            self.sign_config()

        select("baseline", [entry])
        self.assertEqual(self.open()[1][0]["status"], "known-debt")
        self.finding.update(status="waived", waiver=entry | {"expires": "2999-01-01", "reason": "demo", "reviewer": "review"})
        select("waivers", [self.finding["waiver"]])
        self.assertEqual(self.open()[1][0]["reason"], "waived")
        self.finding["waiver"]["expires"] = "2000-01-01"
        self.save()
        self.fails("INVALID_INPUT")
        select("waivers", [self.finding["waiver"]])
        self.fails("STALE_REFERENCE")

    def set_policies(self, **policies):
        files = {}
        for kind, entries in policies.items():
            policy = self.root / (kind + ".json")
            write_json(policy, {"schema": f"kirima-lint.{kind}/1", "entries": entries})
            files[kind] = {"path": policy.name, "sha256": sha(policy)}
        for d in self.doc, self.choice:
            d["configuration"]["policyFiles"] = files
        self.sign_config()

    def policy_key(self):
        return {k: self.finding[k] for k in ("ruleId", "fingerprint")}

    def waiver(self, expires="2999-01-01"):
        return self.policy_key() | {"expires": expires, "reason": "demo", "reviewer": "review"}

    @patch("kirimasim_reader.lint_reader._today")
    def test_the_first_applied_waiver_expires_after_its_last_utc_day_even_without_file_events(self, today):
        today.return_value = "2026-12-30"
        self.doc.update(exitCode=0, gate="pass")
        self.finding.update(status="waived", waiver=self.waiver("2027-01-02"))
        key = {"fingerprint": "b" * 32}
        second = self.waiver("2026-12-31") | key
        self.doc["findings"].append(self.finding | key | {"waiver": second})
        self.doc["counts"]["project"] = 2
        unused = self.waiver("2026-12-30") | {"fingerprint": "c" * 32}
        self.set_policies(waivers=[unused, self.finding["waiver"], second])
        view, rows = self.open()
        self.assertEqual(rows[1]["waiver"], {"reason": "demo", "reviewer": "review", "expires": "2026-12-31"})
        check = {"runId": view["runId"], "paths": []}
        today.return_value = "2026-12-31"
        self.assertEqual(self.reader.check(check)["unchecked"], [])
        today.return_value = "2027-01-01"
        self.assertEqual(self.reader.check(check)["changed"],
                         {"path": "waivers.json", "reason": "a lint waiver expired"})
        self.fails("STALE_REFERENCE")

    @patch("kirimasim_reader.lint_reader._today")
    def test_unused_waivers_do_not_shorten_the_life_of_a_report(self, today):
        today.return_value = "2026-12-30"
        self.set_policies(waivers=[self.waiver("2026-12-30") | {"fingerprint": "0" * 32}])
        view, rows = self.open()
        self.assertNotIn("waiver", rows[0])
        today.return_value = "2026-12-31"
        self.assertEqual(self.reader.check({"runId": view["runId"], "paths": []})["unchecked"], [])

    def test_a_clean_lint_report_can_have_unmatched_debt_and_unused_expired_waivers(self):
        self.doc.update(findings=[], counts={"project": 0, "external": 0}, clean=True, gate="pass", exitCode=0)
        unused = self.waiver("2000-01-01") | {"fingerprint": "e" * 32}
        self.set_policies(baseline=[self.policy_key()], waivers=[unused])
        view, rows = self.open()
        self.assertEqual((view["clean"], view["gate"], rows), (True, "pass", []))
        self.assertEqual(view["policyCounts"], {"unmatched": 1, "unused": 1, "expired": 1, "ambiguous": 0})

    def test_count_ambiguous_keys_once_even_without_a_policy_and_ignore_unverified_note_text(self):
        self.doc["findings"] *= 3
        self.doc["counts"]["project"] = 3
        self.doc["policyNotes"] = [{"kind": "unused", "message": "do not display"} | self.policy_key()]
        self.save()
        view, rows = self.open()
        self.assertEqual(len(rows), 3)
        self.assertNotIn("do not display", str(view))
        self.assertEqual(view["policyCounts"], {"unmatched": 0, "unused": 0, "expired": 0, "ambiguous": 1})
        self.set_policies(waivers=[self.waiver("2000-01-01")])
        self.assertEqual(self.open()[0]["policyCounts"], {"unmatched": 0, "unused": 0, "expired": 1, "ambiguous": 1})

    def test_one_review_cannot_approve_two_occurrences_or_just_one_of_them(self):
        other = self.finding.copy()
        self.doc["findings"].append(other)
        self.doc["counts"]["project"] = 2
        for status, policies in (("known-debt", {"baseline": [self.policy_key()]}),
                                 ("waived", {"waivers": [self.waiver()]})):
            with self.subTest(status=status):
                self.set_policies(**policies)
                self.assertEqual([f["status"] for f in self.open()[1]], ["new", "new"])
                for f in (self.finding, other):
                    f["status"] = status
                    if status == "waived":
                        f["waiver"] = self.waiver()
                    if f is other:
                        self.doc.update(gate="pass", exitCode=0)
                    self.save()
                    self.fails("INVALID_INPUT")
                for f in (self.finding, other):
                    f.update(status="new")
                    f.pop("waiver", None)
                self.doc.update(gate="fail", exitCode=1)

    def test_the_same_fingerprint_in_a_different_rule_is_independent(self):
        self.doc["findings"].append(self.finding | {"ruleId": "KL-TB-002"})
        self.doc["counts"]["project"] = 2
        self.finding["status"] = "known-debt"
        self.set_policies(baseline=[self.policy_key()])
        self.assertEqual([f["status"] for f in self.open()[1]], ["known-debt", "new"])

    def test_new_status_must_agree_with_the_policy_including_expiry(self):
        self.set_policies(baseline=[self.policy_key()])
        self.fails("INVALID_INPUT")
        self.set_policies(waivers=[self.waiver()])
        self.fails("INVALID_INPUT")
        expired = self.waiver("2000-01-01")
        self.set_policies(waivers=[expired])
        self.assertEqual(self.open()[1][0]["status"], "new")
        self.finding["waiver"] = expired
        self.save()
        self.fails("INVALID_INPUT")

    def test_unused_policy_entries_are_also_checked_across_both_files(self):
        key = self.policy_key() | {"fingerprint": "0" * 32}
        waiver = self.waiver() | key
        self.set_policies(baseline=[key], waivers=[waiver])
        self.fails("INVALID_INPUT")
        self.set_policies(baseline=[key, key])
        self.fails("INVALID_INPUT")
        self.set_policies(baseline=[waiver])
        self.fails("INVALID_INPUT")
        for bad in ({"expires": "29990101"}, {"expires": "2026-02-29"}, {"reason": " "},
                    {"reviewer": None}, {"extra": 1}, {"fingerprint": "F" * 32}):
            with self.subTest(bad=bad):
                self.set_policies(waivers=[waiver | bad])
                self.fails("INVALID_INPUT")

    def test_a_new_finding_can_omit_the_fingerprint_but_cannot_supply_an_invalid_one(self):
        for value in (None, [], "", "1", "G" * 32):
            self.finding["fingerprint"] = value
            self.save()
            self.fails("INVALID_INPUT")
        del self.finding["fingerprint"]
        self.save()
        self.assertEqual(self.open()[1][0]["status"], "new")

    def add_headers(self):
        for folder in ("first", "lib"):
            (self.root / folder).mkdir()
        for name in ("outer.svh", "inner.svh"):
            (self.root / "lib" / name).write_text("// " + name + "\n")
        for d in self.doc, self.choice:
            d["configuration"]["includeDirs"] = ["first", "lib"]
            d["inputs"][0]["includes"] = [{"name": "outer.svh", "path": "lib/outer.svh"}]
            for name, include in (("outer.svh", "inner.svh"), ("inner.svh", "outer.svh")):
                file = "lib/" + name
                d["inputs"].append({"path": file, "sha256": sha(self.root / file),
                                    "includes": [{"name": include, "path": "lib/" + include}]})
        self.sign_config()

    def test_header_search_order_rechecked_even_for_identical_content(self):
        self.add_headers()
        run, _ = self.open()
        self.assertEqual(set(run["watchedPaths"]), {"tb/report.en.json", "tb/selected.json", "tb/check.sv",
                         "lib/outer.svh", "lib/inner.svh", "tb/outer.svh", "first/outer.svh"})
        (self.root / "first/other.svh").write_text("// unrelated")
        for rel in ("tb/outer.svh", "first/outer.svh"):
            check = {"runId": run["runId"], "paths": [rel]}
            self.assertEqual(self.reader.check(check).get("unchecked"), [])
            self.assertNotIn("changed", self.reader.check(check))
            shadow = self.root / rel
            shutil.copyfile(self.root / "lib/outer.svh", shadow)
            self.assertEqual(self.reader.check(check)["changed"]["path"], rel)
            self.fails("STALE_REFERENCE")
            shadow.unlink()
        self.open()

    def test_includes_are_bounded_to_literal_workspace_paths_and_recorded_sources(self):
        self.add_headers()
        for edge, code in (({"name": "../../outer.svh"}, "REFUSED"),
                           ({"name": "/outer.svh"}, "REFUSED"),
                           ({"name": "*.svh"}, "REFUSED"),
                           ({"name": "wrong.svh"}, "INTEGRITY_ERROR"),
                           ({"system": True}, "REFUSED"),
                           ({"path": "other.svh"}, "INVALID_INPUT")):
            for d in self.doc, self.choice:
                d["inputs"][0]["includes"] = [{"name": "outer.svh", "path": "lib/outer.svh"} | edge]
            self.save()
            self.fails(code)
        for d in self.doc, self.choice:
            del d["inputs"][0]["includes"]
        self.save()
        self.fails("INCOMPLETE")

    def test_new_earlier_link_and_active_source_alias_are_refused(self):
        self.add_headers()
        run, _ = self.open()
        link = self.root / "first/outer.svh"
        link.symlink_to(self.root / "lib/outer.svh")
        self.assertIn("changed", self.reader.check({"runId": run["runId"], "paths": []}))
        self.fails("REFUSED")
        link.unlink()
        for d in self.doc, self.choice:
            d["configuration"]["sourceAliases"] = {"tb/check.sv": "elsewhere.sv"}
        self.sign_config()
        self.fails("REFUSED")

    def test_incomplete_invalid_unsupported_and_clean_are_distinct(self):
        for change, expected in (({"exitCode": 2, "complete": False, "gate": "incomplete"}, "INCOMPLETE"),
                                 ({"schema": "kirima-lint.report/2"}, "UNSUPPORTED_SCHEMA"),
                                 ({"counts": {"project": 0, "external": 1}}, "INVALID_INPUT"),
                                 ({"checks": self.doc["checks"] | {"tidy": "failed"}}, "INCOMPLETE"),
                                 ({"gate": "pass", "exitCode": 0}, "INVALID_INPUT"),
                                 ({"gate": "pass"}, "INVALID_INPUT"), ({"exitCode": True}, "INVALID_INPUT"),
                                 ({"findings": [self.finding | {"severity": "unknown"}]}, "INVALID_INPUT"),
                                 ({"findings": [self.finding | {"relatedLocations": None}]}, "INVALID_INPUT")):
            write_json(self.report, self.doc | change)
            self.fails(expected)
        self.doc.update(exitCode=0, gate="pass", clean=True, findings=[], counts={"project": 0, "external": 0})
        self.save()
        run, rows = self.open()
        self.assertEqual((run["gate"], run["clean"], rows), ("pass", True, []))
