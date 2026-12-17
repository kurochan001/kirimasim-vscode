module cutoff;
  timeunit 1ns; timeprecision 1ns;
  bit clk, active;
  covergroup cg;
    flag: coverpoint active;
  endgroup
  cg samples;
  cp_active: cover property (@(posedge clk) active);
  always #1 clk = !clk;
  initial begin
    samples = new;
    samples.sample();
    // A 4 ns time limit ends the simulation before the second sample.
    #6;
    active = 1;
    samples.sample();
    #2;
    $finish;
  end
endmodule
