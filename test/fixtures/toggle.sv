// Toggle coverage: a counter that uses part of its range, a quiet flag and signals that are not measured.
module toggle_demo;
  logic clk = 0;
  logic [7:4] count = 0;
  logic odd;
  logic quiet = 0;
  logic [7:0] memory[2];
  real ratio;

  assign odd = ^count;

  initial begin
    repeat (5) begin
      #5 clk = 1;
      count++;
      #5 clk = 0;
    end
    $finish;
  end
endmodule
