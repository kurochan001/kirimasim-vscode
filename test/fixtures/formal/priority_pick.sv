// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// A design without a clock. Its checks stand in a combinational block, so one sample is one set of input values.
module priority_pick (
    input logic [3:0] request,
    input logic lock,
    output logic [1:0] pick
);
  always_comb begin
    pick = request[3] ? 3 : request[2] ? 2 : request[1] ? 1 : 0;
    as_served: assert (request == 0 || request[pick]);
    as_lowest: assert (!request[0] || pick == 0);
    cp_locked: cover (lock && pick == 2);
  end
endmodule
