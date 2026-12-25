#!/usr/bin/env python3
# Copyright (c) 2026 The kirimasim Authors
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

"""How long the service needs for a finished raw file: waves.py <raw file>

It opens the file, reads each signal once and thins parts of different width to 1,328 columns.
"""

import json
import os
import random
import resource
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "live"))
import service  # noqa: E402


def main() -> None:
    def took(work, *parameters):
        start = time.perf_counter()
        value = work(*parameters)
        return value, round(1e3 * (time.perf_counter() - start), 2)

    waves = service.Waves(sys.argv[1])
    width = 8 * len(waves.names)
    points = (os.path.getsize(sys.argv[1]) - waves.start) // width
    result: dict = {"points": points, "bytes": os.path.getsize(sys.argv[1]), "variables": len(waves.names)}
    _, result["timeAxisMs"] = took(waves.grow, points)
    result["signalMs"] = [took(waves.column, name)[1] for name in waves.names[1:4]]
    last = waves.column("time")[0][-1]
    pick = random.Random(7)
    for part in (1, 0.1, 0.01, 0.001, 0.0001):
        spans = [(begin := pick.random() * (1 - part) * last, begin + part * last) for _ in range(20)]
        result[f"read{part:g}Ms"] = sorted(took(waves.read, waves.names[1:4], a, b, 1328)[1] for a, b in spans)
    result["maxMemoryMB"] = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
