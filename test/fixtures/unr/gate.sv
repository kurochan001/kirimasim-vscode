module gate(input bit clk, input bit enable);
  cp_enabled: cover property (@(posedge clk) enable);
  cp_disabled: cover property (@(posedge clk) !enable);
endmodule
