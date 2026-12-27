// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// A counter asks for a refresh every third cycle. ap_late waits for a count that never comes, so it cannot fail.
module refresh (
    input logic clk, busy,
    output logic request
);
  logic [1:0] count = 0;
  logic held = 0;
  always_ff @(posedge clk) begin
    count <= count == 2 ? 0 : count + 1;
    held <= count == 2 && busy;
  end
  assign request = count == 2 || held;

  ap_request: assert property (@(posedge clk) count == 2 |-> request);
  ap_retry: assert property (@(posedge clk) count == 2 && busy |=> request);
  ap_late: assert property (@(posedge clk) count == 3 |-> request);
endmodule
