"""UVM U0/U2. Real-template checks are opt-in and require no network."""

import json
import shutil
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import support  # adds the extension service to sys.path
from create_schema import FIXTURE, SCHEMA, validate
from kirimasim_reader.errors import ReaderError
from kirimasim_reader.paths import Root
from kirimasim_reader.uvm import Uvm, identify
from kirimasim_reader.uvm_contract import ERROR_EXIT, answer

SAMPLES = FIXTURE / "schemas/examples/create-1"


class Contract(unittest.TestCase):
    def test_all_published_examples_match_schema_and_consumer(self):
        self.assertEqual(set(ERROR_EXIT), set(SCHEMA["$defs"]["errorCode"]["enum"]))
        files = list(SAMPLES.glob("*.json"))
        self.assertEqual(len(files), 8)
        for path in files:
            with self.subTest(example=path.stem):
                doc = json.loads(path.read_bytes())
                validate(doc, SCHEMA)
                code = ERROR_EXIT[doc["errors"][0]["code"]] if doc["errors"] else 0
                parsed = answer(path.read_bytes(), code, doc["status"])
                self.assertEqual(parsed["status"], doc["status"])
                self.assertEqual(parsed["warnings"], doc["warnings"])
                with self.assertRaises(ReaderError):
                    answer(path.read_bytes(), 0 if code else 2, doc["status"])

    def test_required_fields_and_contract_types(self):
        raw = (SAMPLES / "preview.json").read_bytes()
        for key in SCHEMA["$defs"]["success"]["required"]:
            doc = json.loads(raw)
            del doc[key]
            with self.subTest(key=key), self.assertRaises(ReaderError):
                answer(json.dumps(doc).encode(), 0, "preview")
        for key, value in (("summary.files", True), ("summary.directories", -1),
                           ("template.revision", "main"), ("template.name", ""), ("project.output", "./dma"),
                           ("project.name", "Bad"), ("entryPoints.guide", None), ("entryPoints.readme", "file:///x"),
                           ("entryPoints.guide", "../x"), ("entryPoints.specification", r"C:\doc"),
                           ("entryPoints.guide", "/tmp/t"), ("entryPoints.guide", "a//b")):
            doc = json.loads(raw)
            outer, inner = key.split(".")
            doc[outer][inner] = value
            with self.subTest(key=key, value=value), self.assertRaises(ReaderError):
                answer(json.dumps(doc).encode(), 0, "preview")
        for bad in (raw + raw, b'{"a":1,"a":1}', raw.replace(b'"preview"', b'"created"'),
                    raw.replace(b"sha256:", b"abc:"), b"\xff"):
            with self.assertRaises(ReaderError):
                answer(bad, 0, "preview")

    def test_future_codes_and_members_still_work_but_first_exit_must_agree(self):
        doc = json.loads((SAMPLES / "error-several.json").read_bytes())
        with self.assertRaises(ReaderError):
            answer(json.dumps(doc).encode(), 1, "preview")
        doc["errors"][0]["code"] = "NEW_CODE"
        doc["future"] = "ignored"
        got = answer(json.dumps(doc).encode(), 2, "preview")
        self.assertEqual(len(got["errors"]), 2)
        self.assertNotIn("future", got)


class UvmTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.template = self.base / "ひな 形"
        shutil.copytree(FIXTURE, self.template)
        self.folder = self.base / "workspace"
        self.parent = self.folder / "日本 語 ' $()"
        self.parent.mkdir(parents=True)
        self.job = Uvm(Root(str(self.folder)), str(self.template))
        self.addCleanup(self.job.close)

    def prepare(self, name="my_dma", **options):
        fields = {"name": name, "location": self.parent.name, "gitInit": False, "copyright": ""}
        return self.job.prepare({**fields, **options})

    def wait(self):
        self.job.worker.join(8)
        state = self.job.status({})
        self.assertNotEqual(state["status"], "running")
        self.assertNotIn("private-uvm-diagnostic", str(state))
        return state

    def run_phase(self, plan):
        self.job.start({"token": plan["token"]})
        return self.wait()

    def test_preview_and_apply(self):
        line = "Copyright 例 $(false)"
        plan = self.prepare(gitInit=True, copyright=line)
        self.assertIn("--copyright=" + line, plan["args"])
        self.assertIn("--git-init", plan["args"])
        preview = self.run_phase(plan)
        self.assertEqual(preview["status"], "preview")
        self.assertEqual(list(self.parent.iterdir()), [])
        with self.assertRaises(ReaderError):
            self.run_phase(plan)
        created = self.run_phase(preview)
        self.assertEqual(created["status"], "created")
        self.assertEqual(created["planId"], preview["planId"])
        self.assertTrue((self.parent / "my_dma/.git").is_dir())
        self.assertEqual(identify(self.job.root, self.parent.name + "/my_dma")["name"], "my_dma")
        with self.assertRaises(ReaderError):
            self.run_phase(preview)

    def test_workspace_itself_is_a_location_and_a_project_can_be_a_root(self):
        created = self.run_phase(self.run_phase(self.prepare(location=".")))
        self.assertEqual(created["status"], "created")
        project = Root(str(self.folder / "my_dma"))
        self.assertEqual(identify(project, "."), created["project"])
        with self.assertRaises(ReaderError):
            project.read(project.real)

    def test_bad_names_paths_and_existing_destinations(self):
        for name in ("", "A", "1block", "x\ny", "../foo", "_a", "a-b", "あ"):
            with self.subTest(name=name), self.assertRaises(ReaderError):
                self.prepare(name)
        (self.folder / "link").symlink_to(self.base)
        for loc in ("../", "link", "./sub", ".git", "missing", "/tmp"):
            with self.subTest(path=loc), self.assertRaises(ReaderError):
                self.prepare(location=loc)
        output = self.parent / "my_dma"
        output.symlink_to(self.base / "missing")
        with self.assertRaises(ReaderError):
            self.prepare()
        self.assertTrue(output.is_symlink())
        output.unlink()
        output.mkdir()
        (output / "keep").write_text("mine")
        with self.assertRaises(ReaderError):
            self.prepare()
        self.assertEqual((output / "keep").read_text(), "mine")

    def test_template_script_must_be_a_regular_file_and_compatible(self):
        for configured in ("", "relative", str(self.parent)):
            self.job.configured = configured
            with self.assertRaises(ReaderError):
                self.prepare()
        self.job.configured = str(self.template)
        file = self.template / "scripts/dv.py"
        file.unlink()
        file.symlink_to(FIXTURE / "scripts/dv.py")
        with self.assertRaises(ReaderError):
            self.prepare()

    def test_late_collision(self):
        preview = self.run_phase(self.prepare())
        (self.parent / "my_dma").write_text("someone else")
        self.assertEqual(self.run_phase(preview)["reason"], "exists")
        self.assertEqual((self.parent / "my_dma").read_text(), "someone else")

    def test_no_follow_after_preview(self):
        preview = self.run_phase(self.prepare())
        self.parent.rename(self.folder / "gone")
        self.parent.symlink_to(self.base)
        self.assertEqual(self.run_phase(preview)["status"], "failed")
        self.assertFalse((self.base / "my_dma").exists())

    def test_changed_code(self):
        preview = self.run_phase(self.prepare())
        (self.template / "scripts/dv.py").write_text("raise AssertionError")
        self.assertEqual(self.run_phase(preview)["reason"], "changed")

    def test_template_inside_workspace_and_role_checks(self):
        folder = self.folder / "clone"
        shutil.copytree(self.template, folder)
        self.job.configured = str(folder)
        with self.assertRaises(ReaderError):
            self.prepare(location="clone/scripts")
        marker = folder / "project.toml"
        for content in ('role="template"', 'role="project"', 'role="project"\nname="p"\nschema="other"'):
            marker.write_text(content)
            with self.assertRaises(ReaderError):
                self.job.open_project({"path": "clone"})

    def test_missing_create_schema_and_bad_template_version(self):
        schema = self.template / "schemas/create-1.schema.json"
        schema.write_text(schema.read_text().replace("template.create/1", "template.create/2"))
        with self.assertRaises(ReaderError):
            self.prepare()
        schema.unlink()
        with self.assertRaises(ReaderError):
            self.prepare()

    def test_no_apply_after_cancel(self):
        preview = self.run_phase(self.prepare())
        self.job.cancel({})
        with self.assertRaises(ReaderError):
            self.run_phase(preview)
        self.assertFalse((self.parent / "my_dma").exists())

    def test_stop_waits_for_cli_and_honors_a_completed_publish(self):
        for name in ("slow", "late"):
            preview = self.run_phase(self.prepare(name))
            self.job.start({"token": preview["token"]})
            started = self.parent / "started"
            for _ in range(250):
                if started.exists():
                    break
                time.sleep(.01)
            self.assertTrue(started.exists())
            self.job.cancel({})
            state = self.wait()
            self.assertEqual(state["status"], "cancelled" if name == "slow" else "created")
            self.assertEqual((self.parent / name).exists(), name == "late")
            started.unlink()
            self.job.close()
            self.job = Uvm(Root(str(self.folder)), str(self.template))
            self.addCleanup(self.job.close)

    def test_timeout(self):
        preview = self.run_phase(self.prepare("slow"))
        with patch("kirimasim_reader.uvm.TIMEOUT", .4):
            self.assertTrue(self.run_phase(preview)["timeout"])
        self.assertFalse((self.parent / "slow").exists())

    def test_faults(self):
        for name, expected in (("bad", "INVALID_INPUT"), ("wrong", "mismatch"), ("crash", "process"),
                               ("version", "UNSUPPORTED_SCHEMA"), ("inject", "INVALID_INPUT"),
                               ("flood", "LIMIT_EXCEEDED"), ("noisy", "LIMIT_EXCEEDED"), ("changed", "TEMPLATE_CHANGED"),
                               ("mismatch", "mismatch"), ("linked", "entryPoints"), ("gitmissing", "TOOL_MISSING")):
            with self.subTest(name=name):
                self.job = Uvm(Root(str(self.folder)), str(self.template))
                self.addCleanup(self.job.close)
                result = self.run_phase(self.prepare(name))
                if result["status"] == "preview":
                    result = self.run_phase(result)
                if result["status"] == "error":
                    self.assertEqual(result["errors"][0]["code"], expected)
                else:
                    self.assertEqual(result["status"], "failed")
                    self.assertEqual(result["reason"], expected)
