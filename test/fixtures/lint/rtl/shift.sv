module shift_example(input logic signed [15:0] sample,
                     output logic [7:0] a,
                     output logic signed [7:0] b);
  assign a = sample[7:0] >>> 1;
  assign b = $signed(sample[7:0]) >>> 1;
endmodule
