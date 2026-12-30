`define LOG(x) $display(x)
`define FORWARD(y) `LOG(y)
module monitor(input bit valid);
  initial `FORWARD($sformatf("判定 🔍 %s | %s",
    valid ? "YES" : "NO", valid ? "A" : "BC"));
endmodule
