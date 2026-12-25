// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// A counter that must stop at 600. The check ignores the size of the next step.
module budget (
    input logic clk, rst_n, en,
    input logic [8:0] step,
    output logic [9:0] total
);
  logic seen = 1'b0;
  always_ff @(posedge clk) seen <= 1'b1;
  am_reset: assume property (@(posedge clk) rst_n == seen);

  always_ff @(posedge clk or negedge rst_n)
    if (!rst_n) total <= '0;
    else if (en && total < 10'd600) total <= total + {1'b0, step};

  ap_limit: assert property (@(posedge clk) disable iff (!rst_n) total <= 10'd600);
  ap_hold: assert property (@(posedge clk) disable iff (!rst_n) !en |=> $stable(total));
  cp_exact: cover property (@(posedge clk) rst_n && total == 10'd600);
endmodule
