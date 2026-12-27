"""The circuit of a netlist from ``kirimaspice inspect``. A small stand-in takes the place of the program."""

import base64
import copy
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from support import ROOT, SERVICE, run_service, sha
from kirimasim_reader import spice
from kirimasim_reader.errors import ReaderError
from kirimasim_reader.paths import Root

FAKE = ROOT / "test/fixtures/fake_kirimaspice.py"
TOP = "Two buffers\n.include lib/buf.inc\nV1 in 0 5\nX1 in mid buf\nX2 mid out buf\nR1 out 0 1k ; load\n.op\n.end\n"
BUF = ".subckt buf a b\nR1 a b 100\nC1 b 0 1p\n.ends\n"


class SpiceCase(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory(prefix="kirimasim-vscode-")
        self.addCleanup(folder.cleanup)
        self.base = Path(folder.name).resolve()
        self.root = self.base / "root"
        (self.root / "lib").mkdir(parents=True)
        (self.root / "top.sp").write_text(TOP)
        (self.root / "lib/buf.inc").write_text(BUF)
        self.program = self.base / "kirimaspice"
        shutil.copy(FAKE, self.program)

    def script(self, text):
        self.program.write_text("#!/bin/sh\n" + text)
        self.program.chmod(0o700)

    def inspector(self, libraries=(), limit=1 << 20):
        return spice.Inspector(Root(str(self.root), max_file_bytes=limit), str(self.program), list(libraries))

    def inspect(self, path="top.sp", text=None, **options):
        inspector = self.inspector(**options)
        first = inspector.inspect({"token": inspector.preview({"path": path})["token"], **({} if text is None else {"text": text})})
        return json.loads(base64.b64decode(first["document"]["base64"]))

    def fails(self, code, call, field=None):
        with self.assertRaises(ReaderError) as caught:
            call()
        self.assertEqual(caught.exception.code, code, caught.exception.message)
        if field:
            self.assertEqual(caught.exception.field, field)
        return caught.exception


class InspectTests(SpiceCase):
    def test_a_circuit_with_the_places_of_its_words(self):
        doc = self.inspect()
        self.assertEqual([f["path"] for f in doc["files"]], ["top.sp", "lib/buf.inc"])
        self.assertEqual([f["rel"] for f in doc["files"]], ["top.sp", "lib/buf.inc"])
        self.assertEqual([f["sha256"] for f in doc["files"]], [sha(self.root / f["rel"]) for f in doc["files"]])
        top, buf = doc["circuits"]
        self.assertEqual([(e["name"], e["kind"]) for e in top["elements"]],
                         [("V1", "voltage_source"), ("X1", "subcircuit"), ("X2", "subcircuit"), ("R1", "resistor")])
        x2 = top["elements"][2]
        self.assertEqual((x2["circuit"], x2["terminals"][0]),
                         (1, {"name": "a", "net": "mid", "location": {"file": 0, "line": 5, "column": 4}}))
        self.assertEqual(top["elements"][3]["value"]["end"], {"file": 0, "line": 6, "column": 12})
        self.assertEqual((buf["name"], buf["ports"], buf["location"]), ("buf", ["a", "b"], {"file": 1, "line": 1}))
        self.assertEqual(doc["instances"][1], {"path": "x2", "circuit": 1, "nets": ["mid", "out"]})
        self.assertEqual(doc["supplies"], [{"net": "in", "source": "V1", "volts": 5.0}])
        self.assertNotIn("unused", doc, "a field that nothing uses is not passed on")

    def test_a_text_in_place_of_the_file(self):
        saved = self.inspect()
        self.assertEqual(self.inspect(text=TOP), saved)
        text = TOP.replace("R1 out 0 1k", "R1 out 0 2k ; 二\nC1 out 0 1p")
        doc = self.inspect(text=text)
        self.assertEqual([(e["name"], e.get("value", {}).get("text")) for e in doc["circuits"][0]["elements"][3:]], [("R1", "2k"), ("C1", "1p")])
        self.assertEqual(doc["files"], [{**saved["files"][0], "sha256": hashlib.sha256(text.encode()).hexdigest()}, saved["files"][1]])
        self.assertEqual((self.root / "top.sp").read_text(), TOP, "nothing is written")
        self.assertEqual(self.inspect(text="")["circuits"][0]["elements"], [])
        self.assertEqual(self.inspect(text=TOP + "Z1 a b\n")["error"]["message"], "cannot read 'Z1'")
        self.fails("INVALID_INPUT", lambda: self.inspect(text=5), "text")
        # The program may end without reading a long text.
        self.script("exit 1\n")
        self.fails("UNAVAILABLE", lambda: self.inspect(text="*" * 900_000), "exitCode")

    def test_a_netlist_that_the_program_cannot_read_names_its_place(self):
        (self.root / "lib/buf.inc").write_text(BUF.replace("C1", "Z1"))
        doc = self.inspect()
        self.assertEqual(doc["error"], {"message": "cannot read 'Z1'", "location": {"file": 1, "line": 3}})
        self.assertNotIn("circuits", doc)

    def test_a_file_outside_the_folder_is_named_and_opened_only_from_a_library_folder(self):
        outside = self.base / "models"
        outside.mkdir()
        (outside / "buf.inc").write_text(BUF)
        (self.root / "top.sp").write_text(TOP.replace("lib/buf.inc", "../models/buf.inc"))
        real = str(outside / "buf.inc")
        self.assertEqual(self.inspect()["files"][1], {"path": real, "sha256": sha(outside / "buf.inc")})
        self.assertEqual(self.inspect(libraries=[str(outside)])["files"][1]["library"], real)
        self.assertNotIn("library", self.inspect(libraries=[str(self.base / "model")])["files"][1], "a folder, not a beginning")
        self.fails("INVALID_INPUT", lambda: self.inspect(libraries=["models"]), "libraries")
        link = self.root / "lib/linked.inc"
        link.symlink_to(outside / "buf.inc")
        (self.root / "top.sp").write_text(TOP.replace("buf.inc", "linked.inc"))
        self.assertNotIn("rel", self.inspect()["files"][1], "a link out of the folder is outside")

    def test_only_a_netlist_inside_the_folder_is_inspected(self):
        (self.base / "other.sp").write_text(TOP)
        (self.root / "link.sp").symlink_to(self.root / "top.sp")
        (self.root / "out.sp").symlink_to(self.base / "other.sp")
        for path, code in {"../other.sp": "REFUSED", str(self.base / "other.sp"): "REFUSED", "out.sp": "REFUSED",
                           "link.sp": "REFUSED", "lib": "INVALID_INPUT"}.items():
            with self.subTest(path=path):
                self.fails(code, lambda path=path: self.inspector().preview({"path": path}), "path")

    def test_a_preview_counts_once_and_for_one_program(self):
        inspector = self.inspector()
        plan = inspector.preview({"path": "top.sp"})
        self.assertEqual((plan["executable"], plan["executableSha256"]), (str(self.program), sha(self.program)))
        inspector.inspect({"token": plan["token"]})
        self.fails("STALE_REFERENCE", lambda: inspector.inspect({"token": plan["token"]}))
        token = inspector.preview({"path": "top.sp"})["token"]
        self.script("exit 0\n")
        self.fails("STALE_REFERENCE", lambda: inspector.inspect({"token": token}), "executable")

    def test_the_program_gets_the_netlist_as_its_last_word_and_runs_in_its_folder(self):
        odd = self.root / "lib/--help $(x).sp"
        odd.write_text(TOP)
        self.script(f'pwd > "{self.base}/seen"\nprintf "%s|" "$@" >> "{self.base}/seen"\nexit 1\n')
        self.fails("UNAVAILABLE", lambda: self.inspect("lib/--help $(x).sp"), "exitCode")
        self.assertEqual((self.base / "seen").read_text(), f"{odd.parent}\ninspect|--format=json|{odd}|")
        self.fails("UNAVAILABLE", lambda: self.inspect("lib/--help $(x).sp", text=""), "exitCode")
        self.assertEqual((self.base / "seen").read_text(), f"{odd.parent}\ninspect|--format=json|--stdin|{odd}|")

    def test_what_a_program_can_do_wrong(self):
        for text, code, field in [
            ("echo 'Invalid command-line option' >&2; exit 2\n", "UNAVAILABLE", "inspect"),  # Up to 0.0.3
            ("exit 0\n", "UNAVAILABLE", "exitCode"),
            ("echo '{}'; exit 3\n", "UNAVAILABLE", "exitCode"),
            ("echo '{}'; kill -9 $$\n", "UNAVAILABLE", "exitCode"),
            ("echo 'not JSON'\n", "INVALID_INPUT", None),
            ("""echo '{"schema": "kirimaspice.inspect/2"}'\n""", "UNSUPPORTED_SCHEMA", "schema"),
        ]:
            with self.subTest(text=text):
                self.script(text)
                self.fails(code, self.inspect, field)

    def test_the_answer_and_the_time_are_limited(self):
        self.script("yes\n")
        self.fails("LIMIT_EXCEEDED", lambda: self.inspect(limit=100_000))
        self.script(f'echo $$ > "{self.base}/pid"\nsleep 60\n')
        with patch.object(spice, "TIME_LIMIT", 0.5):
            self.fails("UNAVAILABLE", self.inspect, "time")
        self.assertTrue(self.gone(int((self.base / "pid").read_text())))

    @staticmethod
    def gone(pid):
        for _ in range(100):
            try:
                os.kill(pid, 0)
            except ProcessLookupError:
                return True
            time.sleep(0.05)
        return False


class DocumentTests(SpiceCase):
    """Every field that the page or the extension uses is checked before it is passed on."""

    def setUp(self):
        super().setUp()
        self.doc = json.loads(subprocess.run([sys.executable, str(FAKE), "inspect", "--format=json", str(self.root / "top.sp")],
                                             capture_output=True, check=True).stdout)

    def read(self, doc):
        return spice.Circuit(doc, "top.sp", Root(str(self.root)), []).read()

    def test_new_fields_may_join(self):
        doc = copy.deepcopy(self.doc)
        for item in (doc, doc["tool"], doc["files"][0], doc["circuits"][0]["elements"][0], doc["instances"][0]):
            item["later"] = {"name": 1}
        self.assertEqual(self.read(doc), self.read(self.doc))

    def test_what_only_an_edit_needs_may_be_missing(self):
        # Releases of kirimaspice up to 0.0.4 give the end of a value only, and no models.
        doc = copy.deepcopy(self.doc)
        doc["circuits"][0]["models"] = [{"name": "DX", "kind": "diode", "location": None, "end": None, "later": 1}]
        new = self.read(doc)
        self.assertEqual(new["circuits"][0]["models"], [{"name": "DX", "kind": "diode", "location": None, "end": None}])
        self.assertEqual(new["circuits"][0]["elements"][3]["end"], {"file": 0, "line": 6, "column": 12})
        self.assertEqual(new["circuits"][1]["end"], {"file": 1, "line": 1, "column": 16})
        for circuit in doc["circuits"]:
            for item in (circuit, *circuit["elements"]):
                item.pop("end", None)
            del circuit["models"]
        old = self.read(doc)
        self.assertTrue(all("models" not in c and "end" not in c and "end" not in e for c in old["circuits"] for e in c["elements"]))

    def test_a_word_without_a_place(self):
        doc = copy.deepcopy(self.doc)
        doc["circuits"][0]["elements"][0]["location"] = None
        self.assertIsNone(self.read(doc)["circuits"][0]["elements"][0]["location"])

    def test_a_wrong_field_is_named(self):
        def element(doc):
            return doc["circuits"][0]["elements"][1]

        for name, change in {
            "files[0]": lambda d: d["files"].reverse(),
            "files[1].path": lambda d: d["files"][1].update(path="lib/buf.inc"),
            "files[1].sha256": lambda d: d["files"][1].update(sha256="A" * 64),
            "circuits": lambda d: d.update(circuits=[]),
            "circuits[0].elements[1].kind": lambda d: element(d).pop("kind"),
            "circuits[0].elements[1].location": lambda d: element(d).pop("location"),
            "circuits[0].elements[1].location.file": lambda d: element(d)["location"].update(file=2),
            "circuits[0].elements[1].circuit": lambda d: element(d).update(circuit=2),
            "circuits[0].elements[1].terminals[0].net": lambda d: element(d)["terminals"][0].update(net=""),
            "circuits[0].elements[1].terminals[0].location": lambda d: element(d)["terminals"][0]["location"].update(line=0),
            "circuits[0].elements[3].value.end": lambda d: d["circuits"][0]["elements"][3]["value"].pop("end"),
            "circuits[0].elements[1].end.column": lambda d: element(d)["end"].pop("column"),
            "circuits[1].models[0].kind": lambda d: d["circuits"][1].update(models=[{"name": "DX", "location": None}]),
            "circuits[1].end.file": lambda d: d["circuits"][1]["end"].update(file=9),
            "circuits[1].ports[0]": lambda d: d["circuits"][1].update(ports=[1, "b"]),
            "instances[1].path": lambda d: d["instances"][1].update(path="x1"),
            "instances[1].nets": lambda d: d["instances"][1].update(nets=["mid"]),
            "instances[1].circuit": lambda d: d["instances"][1].update(circuit=0),
            "supplies[0].volts": lambda d: d["supplies"][0].update(volts=True),
            "globals": lambda d: d.pop("globals"),
        }.items():
            with self.subTest(field=name):
                doc = copy.deepcopy(self.doc)
                change(doc)
                self.fails("INTEGRITY_ERROR" if "sha256" in name else "INVALID_INPUT", lambda doc=doc: self.read(doc), name)


class ConnectionTests(SpiceCase):
    """The mode of the service that the extension starts for one inspection."""

    def test_a_large_circuit_is_read_in_blocks(self):
        many = 9000
        (self.root / "top.sp").write_text("Many\nV1 n0 0 1\n" + "".join(f"R{i} n{i} n{i + 1} 1k\n" for i in range(many)))
        with subprocess.Popen([sys.executable, "-I", "-B", str(SERVICE / "main.py"), "--root", str(self.root), f"--spice={self.program}"],
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, cwd=self.root) as process:
            ids = iter(range(99))

            def ask(method, **params):
                process.stdin.write(json.dumps({"v": 1, "id": str(next(ids)), "method": method, "params": params}).encode() + b"\n")
                process.stdin.flush()
                answer = json.loads(process.stdout.readline())
                self.assertIn("result", answer, answer.get("error"))
                return answer["result"]

            self.assertEqual(ask("hello")["capabilities"], ["spice.preview", "spice.inspect", "spice.read"])
            token = ask("spice.preview", path="top.sp")["token"]
            block = ask("spice.inspect", token=token)["document"]
            data = base64.b64decode(block["base64"])
            while len(data) < block["size"]:
                part = ask("spice.read", token=token, offset=len(data))["document"]
                self.assertEqual((part["sha256"], part["offset"]), (block["sha256"], len(data)))
                data += base64.b64decode(part["base64"])
            self.assertGreater(len(data), 2 * 512 * 1024)
            self.assertEqual(len(json.loads(data)["circuits"][0]["elements"]), many + 1)
            process.stdin.close()
            self.assertEqual(process.wait(10), 0)

    def test_the_connection_serves_nothing_else(self):
        line = json.dumps({"v": 1, "id": "a", "method": "results.open", "params": {"path": "top.sp"}}).encode()
        answer = json.loads(run_service(self.root, [line], f"--spice={self.program}").stdout.splitlines()[0])
        self.assertEqual(answer["error"]["code"], "UNAVAILABLE")

    def test_the_program_ends_with_the_connection(self):
        pid = self.base / "pid"
        self.script(f'echo $$ > "{pid}.new" && mv "{pid}.new" "{pid}"\nsleep 60\n')
        with subprocess.Popen([sys.executable, "-I", "-B", str(SERVICE / "main.py"), "--root", str(self.root), f"--spice={self.program}"],
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, cwd=self.root) as process:
            process.stdin.write(b'{"v": 1, "id": "a", "method": "spice.preview", "params": {"path": "top.sp"}}\n')
            process.stdin.flush()
            token = json.loads(process.stdout.readline())["result"]["token"]
            process.stdin.write(json.dumps({"v": 1, "id": "b", "method": "spice.inspect", "params": {"token": token}}).encode() + b"\n")
            process.stdin.flush()
            for _ in range(200):
                if pid.exists():
                    break
                time.sleep(0.05)
            number = int(pid.read_text())
            process.stdin.close()
            process.wait(20)
        self.assertTrue(InspectTests.gone(number))


if __name__ == "__main__":
    unittest.main()
