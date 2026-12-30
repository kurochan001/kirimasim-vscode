"""CLI 2.8. Optional error sites in a simulation and in a selected attempt (#8)."""

import base64
import json

from support import ReaderCase, write_json
from test_reader_simulation import result
from test_reader_attempt_files import OUT, PROJECT, RERUN
from kirimasim_reader.error_places import CHUNK


def places():
    return [{"kind": "error", "file": "tb/fifo_tb.sv", "line": 16 + i, "column": 3,
             "scope": f"top.check{i}", "message": f"check {i}", "count": count,
             "time": {"steps": str((i + 1) * 1000), "precision": "1ps", "text": f"{i + 1} ns"}}
            for i, count in enumerate([37, 19, 5, 2, 1])]


class PlaceTests(ReaderCase):
    def simulation(self, rows, **fields):
        doc = result(first_error=places()[0], error_places=rows, **fields)
        write_json(self.root / "result.json", doc)
        return self.ok("results.open", path="result.json", cwd=".")

    def attempt(self, rows):
        base = PROJECT + "/nightly"
        self.file = self.root / base / OUT / "out/result.json"
        write_json(self.file, result(error_places=rows))
        run = self.ok("results.open", path=base)
        item = next(i for i in self.all_items(run["runId"], "regression") if i["seed"] == "2" and i["attempt"] == "1")
        ref = {"runId": run["runId"], "itemId": item["itemId"]}
        info = self.ok("results.detail", **ref, places=True, result="out/result.json")["errorPlaces"]
        return ref, {"index": 3, "sha256": info["sha256"], "result": "out/result.json"}

    def test_order_full_first_message_and_exact_counters(self):
        rows = places()
        rows[3]["message"] = "後段😀" * CHUNK
        rows[4]["count"] = 2**64 - 1
        run = self.simulation(rows, error_reports_omitted=2**56)
        info = run["errorPlaces"]
        self.assertEqual([r["count"] for r in info["rows"]], ["37", "19", "5", "2", str(2**64 - 1)])
        self.assertEqual(info["omitted"], str(2**56))
        self.assertEqual(info["rows"][3]["time"], "4 ns")
        self.assertLess(len(info["rows"][3]["message"]), 250)
        ref = {"runId": run["runId"], "itemId": "errorPlaces", "place": {"index": 3, "sha256": info["sha256"]}}
        message = ""
        offset = 0
        while offset is not None:
            detail = self.ok("results.detail", **ref, offset=offset)["errorPlace"]
            message += detail["message"]
            offset = detail["next"]
        self.assertEqual(message, rows[3]["message"])
        self.fails("INVALID_INPUT", "results.detail", **ref, offset=-1)
        self.fails("UNRESOLVED_SOURCE", "results.detail", **ref, sources=True)
        for index in (True, -1, 5, "1"):
            self.fails("INVALID_INPUT", "results.detail", **(ref | {"place": ref["place"] | {"index": index}}))

    def test_missing_empty_and_invalid_lists_are_distinct(self):
        run = self.simulation(None)
        self.assertEqual(run["errorPlaces"]["state"], "missing")
        self.assertEqual(self.simulation([])["errorPlaces"]["rows"], [])
        row = places()[0]
        bad = [1, [None], [row, row], places() * 21]
        for field, value in (("count", False), ("count", 0), ("count", -1), ("count", 2**64),
                             ("kind", "warning"), ("message", None), ("column", 0), ("file", "x\x00"),
                             ("time", row["time"] | {"precision": "ps"}), ("time", row["time"] | {"steps": "3.5"})):
            bad.append([row | {field: value}])
        for rows in bad:
            with self.subTest(rows=str(rows)[:80]):
                opened = self.simulation(rows)
                self.assertEqual(opened["errorPlaces"]["state"], "invalid")
                self.assertIn("ERROR_PLACES_INVALID", [w["code"] for w in opened["warnings"]])
                self.assertEqual(opened["firstError"]["message"], "check 0")
        self.assertEqual(self.simulation(places(), error_reports_omitted=-1)["errorPlaces"]["state"], "invalid")

    def test_timescale_conversion_does_not_round_or_guess(self):
        wave = self.root / "out.vcd"
        run = self.simulation(places(), files={"waveforms": ["out.vcd"], "coverage": []})
        ref = {"runId": run["runId"], "index": 0, "place": {"index": 3, "sha256": run["result"]["sha256"]}}
        for unit, tick in (("10ps", "400"), ("1ns", "4"), ("10ns", None), ("?", None)):
            wave.write_text(f"$timescale {unit} $end\n")
            focus = self.ok("results.waveform", **ref)["focus"]
            self.assertEqual((focus["by"], focus.get("tick")), ("place", tick))
        (self.root / "result.json").write_text("{}")
        self.fails("STALE_REFERENCE", "results.waveform", **ref)

    def test_attempt_keeps_uvm_and_selects_the_original_time_in_the_rerun(self):
        ref, place = self.attempt(places())
        self.assertIn("UVM_ERROR", self.ok("results.detail", **ref)["first_error"])
        self.assertEqual(self.ok("results.detail", **ref, place=place)["errorPlace"]["message"], "check 3")
        source, = self.ok("results.detail", **ref, place=place, sources=True)["sources"]
        self.assertEqual(source["path"], PROJECT + "/tb/fifo_tb.sv")
        block = self.ok("results.detail", **ref, place=place, source=True, path=source["path"])["attemptSource"]
        self.assertEqual((block["line"], block["column"]), ("19", "3"))
        self.assertEqual(base64.b64decode(block["base64"]), (self.root / source["path"]).read_bytes())
        wave = RERUN + "/out/waves.vcd"
        self.assertEqual(self.ok("results.waveform", **ref, place=place, path=wave)["focus"],
                         {"time": "4 ns", "tick": "4000", "by": "place", "attempt": "1"})
        self.assertEqual(self.ok("results.waveform", **ref, path=wave)["focus"]["by"], "uvm")
        self.file.write_text(self.file.read_text() + " ")
        self.fails("STALE_REFERENCE", "results.detail", **ref, place=place, sources=True)
        self.fails("STALE_REFERENCE", "results.waveform", **ref, place=place, path=wave)

    def test_outside_and_unlisted_attempt_files_are_refused(self):
        rows = places()
        rows[3]["file"] = "/outside/workspace.sv"
        ref, place = self.attempt(rows)
        self.fails("REFUSED", "results.detail", **ref, place=place, sources=True)
        self.fails("INVALID_INPUT", "results.detail", **ref, places=True, result="../attempt-2/out/result.json")
        other = self.file.parent / "other"
        other.mkdir()
        (other / "result.json").symlink_to(self.file)
        self.fails("INVALID_INPUT", "results.detail", **ref, places=True, result="out/other/result.json")
