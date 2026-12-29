"""Links and version guidance where users look for help."""

from pathlib import Path
import runpy
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]


class HelpTests(unittest.TestCase):
    def test_development_and_release_links(self):
        package = runpy.run_path(str(ROOT / "scripts/package.py"))
        version = "0.1.0"
        release = "## 0.1.0 (2026-12-27)\n\nFirst release.\n"
        for pending, expected in [("## Unreleased\n\n- A change\n\n", "main"),
                                  ("## Unreleased\n\n", "v0.1.0"), ("", "v0.1.0")]:
            with self.subTest(pending=pending):
                ref = package["documentation_ref"](version, pending + release)
                self.assertEqual(ref, expected)
                page = package["page"](package["PAGE"], "https://example.org/repo", ref).decode()
                self.assertIn(f"/blob/{expected}/README.md#", page)
                self.assertIn(f"/raw/{expected}/docs/images/", page)
                self.assertIn("retryStep/1", page)

    def test_reader_help_distinguishes_spice_modes(self):
        result = subprocess.run([sys.executable, "-I", "-B", str(ROOT / "service/main.py"), "--help"],
                                capture_output=True, check=True, text=True, timeout=15)
        text = " ".join(result.stdout.split())
        for phrase in ("--runner", "--spice", "--waves", "raw and CSV", "retryStep/1", "after 0.0.5"):
            self.assertIn(phrase, text)
        self.assertFalse(result.stderr)
