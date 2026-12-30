module constraint_example;
  class item;
    rand bit [7:0] addr;
  endclass

  initial begin
    automatic item tr = new();
    automatic bit [7:0] addr = 8'h42;
    /* 刺激 🎲 */ assert (tr.randomize() with {
      /* 制約 🎯 */ addr == addr;
    });
    if (!tr.randomize() with { this.addr == local::addr; })
      $fatal(1, "failed");
  end
endmodule
