#!/usr/bin/env python3
# Copyright (c) 2026 The kirimasim Authors
# SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

"""Writes the flat repeated circuits ring_<stages>.sp and sram_<rows>x<columns>.sp beside itself."""

import pathlib

NOTE = "Written for the prototype S0. The sizes are plausible, not designed."
HERE = pathlib.Path(__file__).parent


def ring(count: int) -> list[str]:
    out = [f"* Ring oscillator of {count} current-starved stages in one flat circuit. {NOTE}", "VDD vdd 0 1.8", "IB vdd vn 20u",
           "MN0 vn vn 0 0 NCH W=2u L=0.5u", "MN1 vp vn 0 0 NCH W=2u L=0.5u", "MP1 vp vp vdd vdd PCH W=5u L=0.5u"]
    for i in range(count):
        a, b = f"n{i}", f"n{(i + 1) % count}"
        out += [f"MPS{i} sp{i} vp vdd vdd PCH W=5u L=0.5u", f"MP1{i} {b} {a} sp{i} vdd PCH W=5u L=0.2u",
                f"MN1{i} {b} {a} sn{i} 0 NCH W=2u L=0.2u", f"MNS{i} sn{i} vn 0 0 NCH W=2u L=0.5u", f"C{i} {b} 0 10f"]
    return out + [".model NCH NMOS(LEVEL=1 VTO=0.4 KP=200u LAMBDA=0.05)", ".model PCH PMOS(LEVEL=1 VTO=-0.4 KP=80u LAMBDA=0.05)",
                  ".ic v(n0)=0", ".tran 20p 20n", ".end"]


def sram(rows: int, columns: int) -> list[str]:
    out = [f"* Array of {rows} by {columns} memory cells in one flat circuit. {NOTE}", "VDD vdd 0 1.2"]
    out += [f"VW{r} wl{r} 0 PULSE(0 1.2 {r + 1}n 50p 50p 0.5n {rows + 1}n)" for r in range(rows)]
    for c in range(columns):
        out += [f"CB{c} bl{c} 0 50f", f"CBB{c} blb{c} 0 50f", f"MPR{c} bl{c} pre vdd vdd PCH W=2u L=0.1u",
                f"MPB{c} blb{c} pre vdd vdd PCH W=2u L=0.1u"]
    out.append("VPRE pre 0 PULSE(0 1.2 0.5n 50p 50p 100n 200n)")
    for r in range(rows):
        for c in range(columns):
            q, b, at = f"q{r}_{c}", f"qb{r}_{c}", f"{r}_{c}"
            out += [f"M1_{at} {q} {b} 0 0 NCH W=0.2u L=0.1u", f"M2_{at} {q} {b} vdd vdd PCH W=0.1u L=0.1u",
                    f"M3_{at} {b} {q} 0 0 NCH W=0.2u L=0.1u", f"M4_{at} {b} {q} vdd vdd PCH W=0.1u L=0.1u",
                    f"M5_{at} bl{c} wl{r} {q} 0 NCH W=0.15u L=0.1u", f"M6_{at} blb{c} wl{r} {b} 0 NCH W=0.15u L=0.1u"]
    return out + [".model NCH NMOS(LEVEL=1 VTO=0.4 KP=200u LAMBDA=0.05)", ".model PCH PMOS(LEVEL=1 VTO=-0.4 KP=80u LAMBDA=0.05)",
                  f".tran 10p {rows + 1}n", ".end"]


if __name__ == "__main__":
    for stages in (9, 13, 19, 27, 41, 99):
        (HERE / f"ring_{stages}.sp").write_text("\n".join(ring(stages)) + "\n")
    for size in ((2, 2), (3, 4), (4, 4), (8, 8)):
        (HERE / f"sram_{size[0]}x{size[1]}.sp").write_text("\n".join(sram(*size)) + "\n")
