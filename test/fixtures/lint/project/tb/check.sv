module monitor(input logic signed [15:0] word, input logic [7:0] exp);
  logic [7:0] got;
  extractor dut(.word, .result(got));

  task automatic check;
    /* 比較 🔍 */ if (got != exp) $error("mismatch");
  endtask

  task automatic demonstrate_skip(input logic a, b);
    if (a != b) $error("different");
  endtask
endmodule
