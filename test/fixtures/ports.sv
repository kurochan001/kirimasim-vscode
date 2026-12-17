// Synthetic T13 and T40 inputs for a saved inspection of ports_demo.
interface port_bus;
    logic valid;
    modport rd(input valid);
endinterface

module child #(parameter type K = logic, parameter int W = 5, parameter [7:0] FLAG = 8'b0x001z10)
    (input K a, port_bus.rd bb[2:3]);
endmodule

module grouped(.concat({a,b}), .picked({c[3],c[2:1]}), q);
    input [3:1] a, c;
    input [7:3] b;
    output [7:0] q;
    assign q = {a,b};
endmodule

module ports_demo #(
    parameter logic signed [3:0] NEG = -3,
    parameter logic [3:0] POS = 13,
    parameter logic signed [64:0] MIN = 65'h1_0000_0000_0000_0000,
    parameter logic [63:0] MAX = 64'hffff_ffff_ffff_ffff
);
    port_bus signals[2:3]();
    wire [1:0] pair;
    child #(.K(logic [4:3])) g(.a(pair), .bb(signals));
    defparam g.W = 6;
    wire [7:0] i, o;
    wire [2:0] parts;
    grouped u(.concat(i), .picked(parts), .q(o));
endmodule
