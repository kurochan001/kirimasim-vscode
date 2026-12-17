"""Measure the V0 reader on generated coverage. Run each measurement in a fresh process."""

import argparse
import json
import resource
import sys
import tempfile
from pathlib import Path
from time import perf_counter

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "service"))
from kirimasim_reader.paths import Root
from kirimasim_reader.server import Service


def measure(root: Path, count: int) -> None:
    path = root / "coverage.json"
    with path.open("wb") as out:
        out.write(b'{"schema":"kirimasim.coverage/1","definitions":"functional-1","design":"demo","directives":[')
        for i in range(count):
            if i:
                out.write(b",")
            out.write(b'{"name":"tb.u%d.cp_%d","kind":"cover-property","source":[0,%d,1],'
                      b'"attempts":1,"successes":0,"vacuous":0}' % (i % 4, i, i + 1))
        out.write(b"]}")
    service = Service(Root(str(root)), max_frame_bytes=1 << 20, max_json_depth=64)
    start = perf_counter()
    opened = service.open({"path": path.name})
    loaded = perf_counter()
    assert opened["total"] == count
    cursor = None
    for page in range(10):
        result = service.list({"runId": opened["runId"], "view": "coverage", "limit": 500, "cursor": cursor})
        assert result["items"][0]["itemId"] == f"p{page * 500 + 1}"
        cursor = result["next"]
    paged = perf_counter()
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    print(json.dumps({"rows": count, "bytes": path.stat().st_size, "open_s": round(loaded - start, 3),
                      "ten_pages_ms": round((paged - loaded) * 1000, 2),
                      "peak_MiB": round(peak / (2**20 if sys.platform == "darwin" else 1024), 1)}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rows", type=int, default=580000, help="at least 5000 rows")
    args = parser.parse_args()
    if args.rows < 5000:
        parser.error("at least 5000 rows are needed for ten pages")
    with tempfile.TemporaryDirectory() as directory:
        measure(Path(directory), args.rows)
