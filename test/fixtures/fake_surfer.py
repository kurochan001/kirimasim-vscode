#!/usr/bin/env python3
"""A single controlled window for VS Code tests. Record only the disposable test inputs."""

import json
import socket
import sys
from pathlib import Path


def exercise(connection, wave):
    def send(**message):
        connection.sendall(json.dumps(message).encode() + b"\0")

    def receive():
        frame = bytearray()
        while len(frame) < 16384:
            byte = connection.recv(1)
            if not byte:
                raise EOFError
            if byte == b"\0":
                return json.loads(frame)
            frame.extend(byte)
        raise ValueError("oversized request")

    assert receive() == {"type": "greeting", "version": "0", "commands": ["waveforms_loaded"]}
    send(type="greeting", version="0", commands=["reload", "add_variables", "cursor_set"])
    assert receive() == {"type": "command", "command": "reload"}
    send(type="response", command="ack")
    send(type="event", event="waveforms_loaded", source=str(wave))
    assert receive() == {"type": "command", "command": "add_variables", "variables": ["top.clk", "top.data"]}
    send(type="response", command="add_variables", ids=[1, 2])
    assert receive() == {"type": "command", "command": "set_cursor", "timestamp": 9007199254740993}
    send(type="response", command="ack")


wave = Path(sys.argv[-1])
assert wave.parent.samefile(Path.cwd()) and wave.name in ("wave.vcd", "wave.fst")
if len(sys.argv) == 4:
    assert sys.argv[1] == "--wcp-initiate"
    with socket.create_connection(("127.0.0.1", int(sys.argv[2])), timeout=5) as connection:
        exercise(connection, wave)
else:
    assert len(sys.argv) == 2
with Path(__file__).with_name("viewer.log").open("ab") as log:
    log.write(wave.read_bytes())
