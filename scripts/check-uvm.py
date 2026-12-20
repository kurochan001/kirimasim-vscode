"""Opt-in U3 check. Pass the path of a trusted local Git clone. No clone or network access."""

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "service"), str(ROOT / "tests")]

from create_schema import SCHEMA, validate
from kirimasim_reader.paths import Root
from kirimasim_reader.uvm import Uvm
from kirimasim_reader.uvm_contract import answer


def require(ok, description):
    if not ok:
        raise RuntimeError(description)


def git(folder, *args):
    return subprocess.check_output(["git", "--no-optional-locks", "-C", str(folder), *args],
                                   env={k: v for k, v in os.environ.items() if not k.startswith("GIT_")}).strip()


def check(directory, template):
    revision = git(template, "rev-parse", "HEAD").decode()
    print("U3 kirimasim-uvm-template", revision)
    schema = json.loads((template / "schemas/create-1.schema.json").read_bytes())
    require(schema == SCHEMA, "the template schema changed. Review the pinned test data")
    location = directory / "検証 ' workspace"
    location.mkdir()
    output = location / "my_dma"
    root = Root(str(directory))
    missing = Uvm(root, str(template))
    try:
        request = missing.prepare({"name": "no_git", "location": ".", "copyright": "", "gitInit": False})
        with patch.dict(os.environ, PATH=str(directory)):
            missing.start({"token": request["token"]})
            missing.worker.join(65)
        require(missing.status({})["errors"][0]["code"] == "TOOL_MISSING", "missing Git was not reported")
    finally:
        missing.close()
    job = Uvm(root, str(template))
    plan = job.prepare({"name": output.name, "location": location.name, "copyright": "Copyright 例", "gitInit": True})

    def invoke(*extra):
        done = subprocess.run([plan["python"], *plan["args"], *extra], shell=False, cwd=template,
                              capture_output=True, stdin=subprocess.DEVNULL, timeout=60, check=False)
        validate(json.loads(done.stdout), schema)
        return answer(done.stdout, done.returncode, "preview")

    preview = invoke()
    require(preview["status"] == "preview" and not output.exists(), "preview wrote output or failed")
    require(preview["template"]["revision"] == revision, "unexpected revision")
    changed = invoke("--apply", "--expect-plan-id", "sha256:" + "0" * 64)
    require(changed["errors"][0]["code"] == "TEMPLATE_CHANGED" and not output.exists(), "expected plan check")
    print("Preview", preview["summary"], "and refusal of another plan checked")

    def execute(approved):
        job.start({"token": approved["token"]})
        job.worker.join(70)
        return job.status({})

    try:
        response = execute(plan)
        require(response["status"] == "preview" and response["planId"] == preview["planId"], "plan changed")
        made = execute(response)
        require(made["status"] == "created", "apply failed")
        require(job.open_project({"path": root.rel(str(output))}) == made["project"], "project not recognized")
        require(Uvm(Root(str(output)), "").open_project({"path": "."}) == made["project"], "root not recognized")
        for key in ("project", "template", "planId", "summary", "entryPoints"):
            require(made[key] == preview[key], key)
    finally:
        job.close()
    with zipfile.ZipFile(output / made["entryPoints"]["specification"]) as spec:
        require("word/document.xml" in spec.namelist(), "missing Word document")
    require((output / ".git").is_dir() and not git(output, "remote") and not git(output, "ls-files")
            and not git(output, "for-each-ref"), "unexpected Git contents")
    (output / "keep").write_bytes(b"do not overwrite")
    require(invoke()["errors"][0]["code"] == "OUTPUT_ALREADY_EXISTS", "expected a collision")
    require((output / "keep").read_bytes() == b"do not overwrite", "existing output changed")
    print("Project marker, Word specification, empty Git repository and existing destination checked")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("template", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="kirimasim-uvm-") as tmp:
        check(Path(tmp).resolve(), args.template.resolve(strict=True))
