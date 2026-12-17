// Each bank needs a second page with the default page size of 100.
module leaf;
endmodule

module bank;
    for (genvar k = 0; k < 101; k++) begin: g
        leaf \u.x ();
    end
endmodule

module top;
    bank left();
    bank right();
endmodule
