# Copyright (c) 2026 The kirimasim Authors
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

"""The fixed inputs of M0: the 25 circuits and Ibex, each checked against its recorded SHA-256."""

import hashlib
import json
from pathlib import Path


def checked(path: Path, digest: str) -> str:
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise SystemExit(f"input differs from the recorded circuit: {path.name}")
    return str(path)


def circuits(kirimasim: Path, suite: Path, ibex_tb: Path, ibex_rtl: Path):
    """(name, arguments) of each input. kirimasim and suite are checkouts of kirimasim and kirimasim-tests."""
    records = kirimasim / "docs/measurements"
    for case in json.loads((records / "2026-12-12/daily25.json").read_bytes())["cases"]:
        name = case["name"]
        path = kirimasim / "bench" / f"{name}.sv"
        if not path.is_file():
            path = suite / "bench" / f"{name}.sv"
        yield name, [checked(path, case["source"])]
    hashes = json.loads((records / "2026-11-29/ibex-icarus14-vm-native.json").read_bytes())["input_sha256"]
    rtl = sorted(name for name in hashes if name.endswith(".v"))
    if len(rtl) != 37:
        raise SystemExit("expected 37 Ibex sources")
    yield "ibex", ["--top=top", "--timescale=1us/1us", checked(ibex_tb, hashes["tb.sv"]),
                   *(checked(ibex_rtl / Path(name).name, hashes[name]) for name in rtl)]
