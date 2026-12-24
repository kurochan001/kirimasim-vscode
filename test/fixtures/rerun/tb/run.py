#!/usr/bin/env python3
"""One test of plan.toml. Seed 7 fails until the file "fixed" exists. The file "slow" keeps it running."""

import argparse
import subprocess
import sys
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("--seed", type=int, required=True)
parser.add_argument("--out", type=Path, required=True)
parser.add_argument("--waves", action="store_true")
options = parser.parse_args()
root = Path(__file__).resolve().parents[1]
options.out.mkdir(parents=True, exist_ok=True)
if (root / "slow").exists():
    # kirimasim-regress finds a process by its environment, which macOS hides for system programs such as sleep.
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"], start_new_session=True)
    (root / "pid").write_text(str(child.pid))
    child.wait()
if options.waves:
    (options.out / "waves.vcd").write_text(
        "$timescale 1ns $end\n$scope module top $end\n$var wire 1 ! valid $end\n$upscope $end\n"
        "$enddefinitions $end\n#0\n0!\n#5\n1!\n#10\n")
if options.seed == 7 and not (root / "fixed").exists():
    print("UVM_ERROR tb/run.py(26) @ 5: uvm_test_top [ORDER] entry 2 left before entry 1")
    sys.exit(1)
print("ok")
