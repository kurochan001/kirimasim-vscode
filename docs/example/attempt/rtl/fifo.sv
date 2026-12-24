`timescale 1ns / 1ps
// A FIFO of eight entries with a planted bug: a push into the last free entry is lost when a pop happens in the same cycle.
module fifo (
  input  logic       clk, rst_n, push, pop,
  input  logic [7:0] wdata,
  output logic [7:0] rdata,
  output logic       full, empty
);
  logic [7:0] entries [8];
  logic [3:0] count;
  logic [2:0] head, tail;

  assign full  = count == 8;
  assign empty = count == 0;
  assign rdata = entries[head];

  always_ff @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      count <= 0; head <= 0; tail <= 0;
    end else begin
      if (push && !full) begin
        if (!(pop && count == 7)) entries[tail] <= wdata;  // The planted bug.
        tail <= tail + 1;
      end
      if (pop && !empty) head <= head + 1;
      count <= count + 4'(push && !full) - 4'(pop && !empty);
    end
  end
endmodule
