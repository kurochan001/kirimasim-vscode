module extractor(input logic signed [15:0] word, output logic [7:0] result);
  `include "sample.svh"
  assign sample = word;
  assign result = sample[7:0] >>> 1;
endmodule
