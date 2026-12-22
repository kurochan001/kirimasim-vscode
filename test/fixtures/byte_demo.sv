// Both strings display as "ÿ". The raw byte FF is not UTF-8.
module label_cell #(parameter string TEXT = "") ();
endmodule

module pair;
  if (1) begin : group
    label_cell #(.TEXT("\377")) raw();
    label_cell #(.TEXT("\303\277")) utf8();
  end
endmodule

module byte_demo;
  pair nested();
  label_cell \nested.raw ();
endmodule
