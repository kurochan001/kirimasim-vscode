"""A misbehaving stand-in for the reader service, for the client tests. FAKE_MODE selects the fault."""

import json
import os
import sys
import time

mode = os.environ.get("FAKE_MODE", "")
out = sys.stdout


def send(obj):
    out.write(json.dumps(obj) + "\n")
    out.flush()


if mode == "old":
    sys.stderr.write("kirimasim-reader: Python 3.12 or later is required; this is 3.8.0\n")
    sys.stderr.write("private-sentinel after the version\n")
    sys.exit(3)

if mode == "noisy":
    sys.stderr.write("kirimasim-reader: 0.1.0.dev0 protocol 1 on Python 3.12.16\n")
    sys.stderr.write("kirimasim-reader: private-sentinel from an exception\n")
    sys.stderr.write("x" * 4096 + " private-sentinel from the interpreter\n")
    sys.stderr.flush()
    send({"v": 1, "id": "private-sentinel", "error": {"code": "private-sentinel"}})

held = []
for line in sys.stdin:
    request = json.loads(line)
    rid = request["id"]
    if mode == "v2":
        send({"v": 2, "id": rid, "result": {"capabilities": []}})
    elif mode == "broken":
        out.write("this is not json\n")
        out.flush()
    elif mode == "mute":
        pass
    elif mode == "refuse":
        send({"v": 1, "id": rid, "error": {"code": "INTERNAL_ERROR", "message": "cannot start", "retryable": False}})
    elif mode == "big":
        send({"v": 1, "id": rid, "result": {"capabilities": ["x" * 5000]}})
    elif mode == "null-hello":
        send({"v": 1, "id": rid, "result": None})
    elif mode == "ambiguous":
        send({"v": 1, "id": rid, "result": {}, "error": {}})
    elif request["method"] == "hello":
        send({"v": 1, "id": rid, "result": {"capabilities": ["results.open", "results.list", "results.detail", "results.close"]}})
    elif mode in ("exit", "noisy"):
        sys.stderr.write("fake: exiting while reading\n")
        sys.exit(1)
    elif mode == "late-open":
        if request["method"] == "results.open":
            late_id = rid
        elif request["method"] == "results.close":
            held.append(request["params"]["runId"])
            send({"v": 1, "id": rid, "result": {"closed": True}})
        else:
            if late_id:
                for identifier in (late_id, late_id, "unknown"):
                    send({"v": 1, "id": identifier, "result": {"runId": "orphan"}})
                late_id = None
            send({"v": 1, "id": rid, "result": {"released": held}})
    elif mode == "slow":
        held.append(rid)
        if len(held) == 2:
            # Answer the first request late, after its deadline, then the second in time.
            send({"v": 1, "id": held[0], "result": {"late": True}})
            send({"v": 1, "id": held[1], "result": {"late": False}})
    elif mode == "dup":
        send({"v": 1, "id": rid, "result": {"n": 1}})
        send({"v": 1, "id": rid, "result": {"n": 2}})
        send({"v": 1, "id": "unknown", "result": {"n": 3}})
    elif mode == "partial":
        out.write('{"v":1,"id":"' + rid + '","res')
        out.flush()
        time.sleep(0.2)
        sys.exit(0)
