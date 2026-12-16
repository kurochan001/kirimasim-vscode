// Synthetic input for scripts/check-v1.py. The unnamed port in holes is intentional.
interface bus;
  logic req;
endinterface
module leaf #(parameter int N=8, parameter logic [3:0] MASK=4'b10xz)(
    input logic [31:16] d, input logic [0:7] a, output logic [0:0] single,
    input logic scalar, input logic [2:0][3:1] mem[4:5], bus link
);
    assign single = d[16];
endmodule
module holes(a,,b);
    input a;
    output b;
    assign b = a;
endmodule
module demo;
    logic [31:16] d;
    logic [0:7] a;
    logic [0:0] single;
    logic scalar, other;
    logic [2:0][3:1] mem[4:5];
    bus link();
    leaf #(.N(16)) \child.0  (.*);
    holes h(scalar,,other);
    initial begin
      d = 16'h3;
      #1;
      $finish;
    end
endmodule
