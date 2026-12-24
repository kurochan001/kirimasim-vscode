`timescale 1ns / 1ps
// Prints its errors in the form of UVM and ends normally, as a UVM test does.
module fifo_tb;
  logic clk = 0, rst_n = 0, push = 0, pop = 0, full, empty;
  logic [7:0] wdata = 0, rdata;
  logic [7:0] expected [$];
  int popped = 0, errors = 0, bias;

  fifo dut (.*);
  always #5 clk = ~clk;

  always @(posedge clk) if (rst_n) begin
    if (push && !full) expected.push_back(wdata);
    if (pop && !empty) begin
      automatic logic [7:0] want = expected.pop_front();
      if (rdata !== want) begin
        errors++;
        $display("UVM_ERROR %s(%0d) @ %0t: fifo_tb.scoreboard [SCB_ENTRY] entry %0d is %h, expected %h",
                 `__FILE__, `__LINE__, $time, popped, rdata, want);
      end
      popped++;
    end
  end

  initial begin
    if (!$value$plusargs("bias=%d", bias)) bias = 0;
    $display("UVM_INFO @ 0: reporter [RNTST] Running test t_fifo...");
    repeat (2) @(negedge clk);
    rst_n = 1;
    repeat (40) begin
      @(negedge clk);
      push = $urandom_range(9) < 5 + bias;
      pop = $urandom_range(9) < 5;
      wdata = 8'($urandom);
    end
    $display("UVM_INFO @ %0t: reporter [REPORT] UVM_ERROR : %0d", $time, errors);
    $finish;
  end
endmodule
