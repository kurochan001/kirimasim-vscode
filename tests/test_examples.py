"""Check the documented FSM fixtures and IPC transcript without running a toolchain."""

import hashlib
import json
import re
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
DIAGRAMS = DOCS / "diagrams"
SVG = {"svg": "http://www.w3.org/2000/svg"}
EXAMPLE = DOCS / "example"
SCAN = EXAMPLE / "scan"
SIM = EXAMPLE / "runs" / "example"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def transcript(name):
    """Return the lines of the single jsonl block in a document under docs/."""
    text = (DOCS / name).read_text(encoding="utf-8")
    blocks = text.split("```jsonl\n")
    if len(blocks) != 2:
        raise AssertionError(f"{name}: expected one jsonl block, found {len(blocks) - 1}")
    return blocks[1].split("\n```", 1)[0].splitlines()


class ExampleTests(unittest.TestCase):
    def test_manifest(self):
        for scan, stem in ((SCAN, "idle"), (EXAMPLE / "scan-drive", "drive")):
            manifest = read(scan / "manifest.json")
            self.assertIs(manifest["complete"], True)
            self.assertEqual((manifest["command"], manifest["exit_code"]), ("scan", 0))
            outputs = manifest["outputs"]
            self.assertCountEqual(
                [entry["path"] for entry in outputs],
                ["points.json", "report.json", "review-candidates.json"],
            )
            for entry in outputs:
                data = (scan / entry["path"]).read_bytes()
                self.assertEqual(hashlib.sha256(data).hexdigest(), entry["sha256"], entry["path"])
            for role, name in (("result", f"{stem}-result.json"), ("coverage", f"{stem}.json")):
                digests = [entry["sha256"] for entry in manifest["inputs"] if entry["role"] == role]
                self.assertEqual(digests, [hashlib.sha256((SIM / name).read_bytes()).hexdigest()])

    def test_idle_scan(self):
        result = read(SIM / "idle-result.json")
        coverage = read(SIM / "idle.json")
        self.assertEqual(result["files"]["coverage"], ["runs/example/idle.json"])
        self.assertEqual((result["exit_code"], result["end"]["reason"]), (0, "finish"))
        self.assertEqual(result["end"]["time"]["text"], "40 ns")
        report = read(SCAN / "report.json")
        self.assertEqual(report["simulation"]["design"], coverage["design"])
        self.assertEqual(report["simulation"]["plusargs"], ["+idle"])
        self.assertEqual((report["exit_code"], report["selected"]), (0, 2))
        self.assertEqual((report["scan_counts"]["MISS"], report["verdict_counts"]["NOT_RUN"]), (2, 2))
        self.assertIn("SOURCE_CHANGE_NOT_DETECTABLE", [w["code"] for w in report["warnings"]])
        self.assertEqual(read(SCAN / "review-candidates.json")["candidates"], [])
        points = read(SCAN / "points.json")["points"]
        self.assertCountEqual([p["id"] for p in points], ["state_10", "state_11"])
        self.assertCountEqual([r["id"] for r in report["results"]], [p["id"] for p in points])
        self.assertCountEqual([d["name"] for d in coverage["directives"]], [p["name"] for p in points])
        for point in points:
            row = next(r for r in report["results"] if r["id"] == point["id"])
            directive = next(d for d in coverage["directives"] if d["name"] == point["name"])
            self.assertEqual(point["source"]["coverage"], directive["source"])
            self.assertEqual(point["scan"], "MISS")
            self.assertEqual((row["scan"], row["verdict"], row["reason"]), ("MISS", "NOT_RUN", "SCAN_ONLY"))
            self.assertEqual(point["counters"], {"attempts": 4, "successes": 0, "vacuous": 0})
            for key, value in point["counters"].items():
                self.assertEqual(directive[key], value)

    def test_drive_scan(self):
        report = read(EXAMPLE / "scan-drive" / "report.json")
        self.assertEqual(report["simulation"]["plusargs"], ["+drive"])
        self.assertEqual((report["scan_counts"]["HIT"], report["scan_counts"]["MISS"]), (1, 1))
        self.assertEqual(read(EXAMPLE / "scan-drive" / "review-candidates.json")["candidates"], [])

    def test_bounded_witness(self):
        report = read(EXAMPLE / "report.json")
        self.assertEqual((report["top"], report["depth"], report["status"]), ("fsm", 3, "INCONCLUSIVE"))
        hit, pending = report["properties"]
        self.assertEqual((hit["id"], hit["status"], hit["sample"]), ("cp_10", "COVERED", 2))
        self.assertEqual((pending["id"], pending["status"]), ("cp_11", "NOT_REACHED"))
        self.assertNotIn("trace", pending)
        rows = hit["trace"]
        self.assertEqual(len(rows), hit["sample"] + 1)
        self.assertEqual([(r["hi"], r["lo"]) for r in rows], [(0, 0), (0, 1), (1, 0)])
        self.assertEqual([r["en"] for r in rows], [1, 1, 0])

    def test_diagrams(self):
        """Each figure has both languages, one viewBox, and alt text equal to its <desc>."""
        alts = {}
        for md in [*ROOT.glob("*.md"), *DOCS.rglob("*.md")]:
            text = md.read_text(encoding="utf-8")
            for alt, target in re.findall(r"!\[((?:[^\]\\]|\\.)*)\]\(([^)]*diagrams/[^)]+\.svg)\)", text):
                alt = alt.replace("\\[", "[").replace("\\]", "]")
                alts.setdefault((md.parent / target).resolve(), set()).add(alt)
        english = sorted(p for p in DIAGRAMS.glob("*.svg") if not p.name.endswith(".ja.svg"))
        japanese = sorted(DIAGRAMS.glob("*.ja.svg"))
        self.assertTrue(english)
        self.assertEqual([p.name[: -len(".ja.svg")] for p in japanese], [p.stem for p in english])
        for en in english:
            ja = en.with_name(en.stem + ".ja.svg")
            roots = [ET.parse(path).getroot() for path in (en, ja)]
            self.assertEqual(roots[0].get("viewBox"), roots[1].get("viewBox"), en.name)
            for path, root in zip((en, ja), roots):
                self.assertTrue(root.findtext("svg:title", namespaces=SVG), path.name)
                desc = root.findtext("svg:desc", namespaces=SVG)
                self.assertEqual(alts.get(path.resolve()), {desc}, path.name)

    def test_ipc_transcript_in_both_languages(self):
        self.assertEqual(transcript("interfaces.md"), transcript("interfaces.ja.md"))

    def test_ipc_pages_and_detail(self):
        messages = [json.loads(line) for line in transcript("interfaces.md")]
        self.assertEqual(len(messages), 10)
        requests = messages[::2]
        self.assertEqual(
            [m["method"] for m in requests],
            ["results.open", "results.list", "results.detail", "results.list", "results.close"],
        )
        self.assertEqual(len({m["id"] for m in requests}), len(requests))
        for request, response in zip(requests, messages[1::2]):
            self.assertEqual(request["id"], response["id"])
            self.assertEqual((request["v"], response["v"]), (1, 1))
        opened, first, detail, last, closed = [m["result"] for m in messages[1::2]]
        report = read(EXAMPLE / "report.json")
        self.assertEqual(requests[0]["params"]["path"], "docs/example/report.json")
        for key in ("status", "top", "depth", "assumptions", "backend"):
            self.assertEqual(opened[key], report[key])
        for obj in [first, detail, last, *(request["params"] for request in requests[1:])]:
            self.assertEqual(obj["runId"], opened["runId"])
        self.assertIsNone(opened["observedExitCode"])
        self.assertEqual(requests[2]["params"]["itemId"], detail["itemId"])
        self.assertIsNotNone(first["next"])
        self.assertEqual(requests[3]["params"]["cursor"], first["next"])
        self.assertIsNone(last["next"])
        items = first["items"] + last["items"]
        self.assertEqual(len(items), opened["total"])
        self.assertEqual(len({item["itemId"] for item in items}), len(items))
        for page in (first, last):
            self.assertEqual((page["total"], page["matched"], len(page["items"])), (2, 2, 1))
        for item, prop in zip(items, report["properties"], strict=True):
            self.assertEqual(
                {k: v for k, v in item.items() if k != "itemId"},
                {k: v for k, v in prop.items() if k != "trace"},
            )
        self.assertEqual(detail["itemId"], items[0]["itemId"])
        for key, value in report["properties"][0].items():
            self.assertEqual(detail[key], value)
        self.assertIs(closed["closed"], True)


if __name__ == "__main__":
    unittest.main()
