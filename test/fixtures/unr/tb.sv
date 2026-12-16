module tb;
  bit clk;
  bit enable;
  gate dut(.clk(clk), .enable(enable));
  initial begin
    repeat (8) #5 clk = !clk;
    $finish;
  end
endmodule
