#!/usr/bin/env python3
"""Compare the saved circuits of test/fixtures/spice with a real kirimaspice. CI has no kirimaspice.

The tests of the drawing use the saved circuits. ``--write`` saves them again.
"""

import argparse
import base64
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FOLDER = ROOT / "test/fixtures/spice"
sys.path.insert(0, str(ROOT / "service"))

from kirimasim_reader.paths import Root  # noqa: E402
from kirimasim_reader.spice import Inspector  # noqa: E402


def inspect(program, name):
    inspector = Inspector(Root(str(FOLDER)), program, [])
    answer = inspector.inspect({"token": inspector.preview({"path": name})["token"]})
    data, size = b"", answer["document"]["size"]
    while True:
        data += base64.b64decode(answer["document"]["base64"])
        if len(data) == size:
            return json.loads(data)
        answer = inspector.read({"token": answer["runId"], "offset": len(data)})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--kirimaspice", default="", help="absolute path of the program; PATH without it")
    parser.add_argument("--write", action="store_true", help="save the circuits that the program reports")
    args = parser.parse_args()
    different = 0
    for netlist in sorted(FOLDER.glob("*.sp")):
        doc = inspect(args.kirimaspice, netlist.name)
        version = doc.pop("version")
        if "error" in doc:
            sys.exit(f"{netlist.name}: {doc['error']}")
        saved = netlist.with_suffix(".json")
        text = json.dumps({"version": "", **doc}, separators=(",", ":"), ensure_ascii=False) + "\n"
        same = saved.exists() and saved.read_text(encoding="utf-8") == text
        if args.write and not same:
            saved.write_text(text, encoding="utf-8")
        different += not same
        print(f"{netlist.name}: {'the same' if same else 'saved' if args.write else 'DIFFERENT'} (kirimaspice {version})")
    return int(different > 0 and not args.write)


if __name__ == "__main__":
    sys.exit(main())
