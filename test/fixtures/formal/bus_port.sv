// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// A bus port whose verdicts depend on more than the assumptions: on a function in C, on a signal that a
// block does not always assign, on a delay that the checker ignores and on the other side of the bus.
import "DPI-C" function int lookup(input int addr);

module bus_port (
    input logic clk, rst_n, oe, sel, mode,
    input logic [3:0] out,
    inout wire [3:0] io,
    output logic [3:0] view
);
  logic [3:0] in = 0, found = 0;
  assign io = oe ? out : 'z;
  always_ff @(posedge clk or negedge rst_n)
    if (!rst_n) in <= 0;
    else in <= #1 io;
  always_ff @(posedge clk) if (mode) found <= lookup({28'd0, in});
  always_comb if (sel) view = in;

  ap_view: assert property (@(posedge clk) !sel |-> view == 0);
  cp_turn: cover property (@(posedge clk) oe && io == 5 ##1 !oe && io == 3);
  cp_found: cover property (@(posedge clk) found == 9);
  assert property (@(posedge clk) disable iff (!rst_n) oe |=> in == $past(out));
endmodule
