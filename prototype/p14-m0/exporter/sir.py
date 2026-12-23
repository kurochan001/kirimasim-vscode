# Copyright (c) 2026 The kirimasim Authors
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

"""Reads SIR format 1, the text that ``kirimasim --dump-sir=1`` writes.

A record ``tag{field=value;...}`` becomes a dict with its tag under "".
Lists, strings and integers become their Python values, any other word (an
enumerator, an opcode, ``none``) a string or None.
"""

import re

_TOKEN = re.compile(r'"(?:[^"\\]|\\.)*"|-?\d+(?![\w.])|[\w.$!-]+|[{}\[\]=;,]')


class SirError(ValueError):
    pass


def parse(text: str) -> dict:
    head = re.match(r"\s*sir (\d+)\s", text)
    if not head or head[1] != "1":
        raise SirError("not SIR format 1")
    tokens = _TOKEN.findall(text, head.end())
    if sum(map(len, tokens)) != len(re.sub(r'\s', "", text[head.end():])) and not _spaced(text, tokens):
        raise SirError("unknown characters in the SIR text")
    root: list = []
    stack: list = [root]  # open containers; a dict's pending field name is kept in names
    names: list = [None]
    i, n = 0, len(tokens)
    while i < n:
        t = tokens[i]
        c = t[0]
        if c == ",":
            i += 1
            continue
        if t in ("}", "]"):
            stack.pop()
            names.pop()
            i += 1
            if i < n and tokens[i] == ";":
                i += 1
            continue
        top = stack[-1]
        if type(top) is dict:
            # field = value ;
            if tokens[i + 1] != "=":
                raise SirError(f"expected '=' after {t}")
            name = t
            i += 2
            t = tokens[i]
            c = t[0]
        else:
            name = None
        value: object
        opened = False
        if c == "[":
            value, opened = [], True
        elif c == '"':
            value = _string(t)
        elif i + 1 < n and tokens[i + 1] == "{":
            value, opened = {"": t}, True
            i += 1
        elif c.isdigit() or (c == "-" and t[1:].isdigit()):
            value = int(t)
        else:
            value = {"none": None, "true": True, "false": False}.get(t, t)
        i += 1
        if name is None:
            top.append(value)
        else:
            top[name] = value
        if opened:
            stack.append(value)
            names.append(None)
        elif i < n and tokens[i] == ";":
            i += 1
    if len(stack) != 1 or len(root) != 1 or root[0].get("") != "design":
        raise SirError("the SIR text does not hold one design")
    return root[0]


def _spaced(text: str, tokens: list[str]) -> bool:
    """Whether the difference in length comes from blanks inside strings."""
    outside = re.sub(r'"(?:[^"\\]|\\.)*"', "", text[re.match(r"\s*sir \d+\s", text).end():])
    return not re.search(r"[^\w.$!{}\[\]=;,\s-]", outside)


_ESCAPES = {"n": "\n", "t": "\t", "r": "\r"}


def _string(token: str) -> str:
    body = token[1:-1]
    if "\\" not in body:
        return body
    return re.sub(r"\\(x[0-9a-fA-F]{2}|.)",
                  lambda m: chr(int(m[1][1:], 16)) if len(m[1]) == 3 else _ESCAPES.get(m[1], m[1]),
                  body)
