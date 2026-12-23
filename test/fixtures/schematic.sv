// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

// A small design with every kind of node that a schematic can show.
interface stream(input logic clk);
  logic [7:0] data;
  logic valid;
  modport source(output data, valid, input clk);
  modport sink(input data, valid, clk);
endinterface

module sampler(input logic [7:0] raw, input logic take, stream.source out);
  always_ff @(posedge out.clk) begin
    out.data <= raw;
    out.valid <= take;
  end
endmodule

module lane #(parameter WIDTH = 8)(
  input logic clk, clear,
  input logic [WIDTH-1:0] value,
  output logic [WIDTH-1:0] total
);
  logic [WIDTH-1:0] next;
  always_comb begin
    next = total + value;
    if (clear) next = '0;
  end
  always_ff @(posedge clk) total <= next;
endmodule

module accumulator(
  input logic clk, clear, take,
  input logic [7:0] raw,
  output logic [7:0] low, high, held,
  output wire busy
);
  stream link(.clk(clk));
  sampler front(.raw(raw), .take(take), .out(link));

  for (genvar i = 0; i < 2; i++) begin : half
    logic [7:0] sum;
    lane #(.WIDTH(8)) add(.clk(clk), .clear(clear), .value(link.data >> i), .total(sum));
  end
  assign low = half[0].sum;
  assign high = half[1].sum;

  always_latch if (link.valid) held = link.data;

  assign busy = take ? 1'b1 : 1'bz;
  assign busy = link.valid ? 1'b1 : 1'bz;
endmodule
