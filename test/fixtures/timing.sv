// T26: each data change precedes a rising clock edge by 1 ns, short of the required 3 ns.
`timescale 1ns/1ps
module sample(input clk, input data);
    specify
        $setup(data, posedge clk, 3);
    endspecify
endmodule

module top;
    reg clk, data;
    sample dut(clk, data);
    initial begin
        clk = 0;
        data = 0;
        #4 data = 1;
        #1 clk = 1;
        #1 clk = 0;
        #4 data = 0;
        #1 clk = 1;
        #1 $finish;
    end
endmodule
