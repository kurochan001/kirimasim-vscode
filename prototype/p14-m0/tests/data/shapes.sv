// Copyright (c) 2026 The kirimasim Authors
// SPDX-License-Identifier: Apache-2.0 WITH LLVM-exception

module child #(parameter W = 4) (
    input logic clk, rst_n, input logic [W-1:0] d,
    output logic [W-1:0] q, output logic any);
  assign any = |d;
  always_ff @(posedge clk or negedge rst_n)
    if (!rst_n) q <= '0;
    else q <= d + 1'b1;
endmodule

module selects (
    input logic [1:0] sel, input logic [3:0] a, b, output logic [3:0] y, n, output logic s);
  always_comb begin
    n = '0;
    case (sel)
      2'd0, 2'd2: y = a;
      2'd1: begin y = b; n = a; end
      default: y = a ^ b;
    endcase
  end
  always_comb if (a[0]) s = b[1]; else if (a[1]) s = b[2]; else s = 1'b0;
endmodule

module parts (
    input logic [7:0] a, input logic s, output logic [7:0] y, output logic [3:0] n, output logic l);
  always_comb begin
    y[3:0] = a[7:4];
    y[7:4] = s ? a[3:0] : 4'd3;
    n = y[3:0] + 1;
  end
  always_latch if (s) l = a[0];
endmodule

module arrays (
    input logic clk, we, input logic [1:0] wa, ra, input logic [7:0] wd,
    output logic [7:0] rd, last, output logic b);
  logic [7:0] m [4:1];
  logic [7:0] k [2][3];
  always_ff @(posedge clk) if (we) m[wa] <= wd;
  always_ff @(posedge clk) k[1][2] <= wd;
  assign rd = m[ra];
  assign last = m[1];
  assign b = k[1][2][5];
endmodule

module loops (input logic [3:0] a, output logic [3:0] y, z);
  function automatic logic [3:0] swap(input logic [3:0] x);
    return {x[1:0], x[3:2]};
  endfunction
  always_comb for (int i = 0; i < 4; i++) y[i] = a[3 - i];
  assign z = swap(a);
endmodule

module slices (input logic [7:0] a, b, output logic [7:0] y, z, output logic [1:0] t, o,
    output logic [3:0] x, m, s);
  logic [7:0] u, h, e;
  logic [3:0] c;
  always_comb begin
    u[3:0] = a[3:0];
    u[7:4] = b[3:0];
    y = ~u;
    h[5:2] = a[7:4];
    z = -h;
    c = a[7:4];
    t = c[2:1];
  end
  assign e[3:0] = a[3:0];
  assign e[7:4] = b[7:4];
  assign o = e[6:5];
  assign x = e[5:2];
  always_comb begin
    s = a[1:0] == 2'd1 ? a[7:4] : b[7:4];
    m = a[1:0] == 2'd0 ? 4'd9 : s;
  end
endmodule

module shapes (
    input logic clk, rst_n, s, input logic [1:0] sel, input logic [3:0] a, b, input logic [7:0] w,
    output logic [3:0] y, output logic z);
  logic [3:0] m, n, ly, lz, pn;
  logic [7:0] py, rd, last, gy, gz;
  logic [1:0] gt, go;
  logic [3:0] gx, gm, gs;
  logic pl, k, sx;
  selects u_selects (.sel, .a, .b, .y(m), .n, .s(sx));
  child #(.W(4)) u_child (.clk, .rst_n, .d(m & n), .q(y), .any(z));
  parts u_parts (.a(w), .s, .y(py), .n(pn), .l(pl));
  arrays u_arrays (.clk, .we(s), .wa(sel), .ra(a[1:0]), .wd(w), .rd, .last, .b(k));
  loops u_loops (.a, .y(ly), .z(lz));
  slices u_slices (.a(w), .b(rd), .y(gy), .z(gz), .t(gt), .o(go),
                   .x(gx), .m(gm), .s(gs));
endmodule
