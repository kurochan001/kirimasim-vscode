module check_example;
  task automatic check(input logic [7:0] got, exp);
    if (got != exp) $error("mismatch");
  endtask

  task automatic check_known(input logic [7:0] got, exp);
    if ($isunknown({got, exp}) || (got !== exp)) $error("bad data");
  endtask
endmodule
