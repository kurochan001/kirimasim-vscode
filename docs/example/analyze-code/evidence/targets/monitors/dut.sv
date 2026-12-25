module fsm_seen(input logic clk, en);
  logic hi = 1'b0;
  logic lo = 1'b0;
  logic seen10 = 1'b0;
  logic seen11 = 1'b0;

  always_ff @(posedge clk) begin
    if (en) begin
      hi <= !hi && lo;
      lo <= !hi && !lo;
    end
    if (hi && !lo) seen10 <= 1'b1;
    if (hi && lo) seen11 <= 1'b1;
  end
unr_t_if_en: cover property (@(posedge clk) (1'b1)); unr_t_if_en_true: cover property (@(posedge clk) (en)); unr_t_if_en_false: cover property (@(posedge clk) (!en)); unr_t_hi_update: cover property (@(posedge clk) (en)); unr_t_lo_update: cover property (@(posedge clk) (en)); unr_t_if_10: cover property (@(posedge clk) (1'b1)); unr_t_if_10_true: cover property (@(posedge clk) (hi && !lo)); unr_t_if_10_false: cover property (@(posedge clk) (!(hi && !lo))); unr_t_seen10_set: cover property (@(posedge clk) (hi && !lo)); unr_t_if_11: cover property (@(posedge clk) (1'b1)); unr_t_if_11_true: cover property (@(posedge clk) (hi && lo)); unr_t_if_11_false: cover property (@(posedge clk) (!(hi && lo))); unr_t_seen11_set: cover property (@(posedge clk) (hi && lo)); unr_x_if_en: cover property (@(posedge clk) ((((1'b1) != 1'b0) != (((en) || (!en)) != 1'b0)) || ((en) && (!en)))); unr_x_hi_update: cover property (@(posedge clk) ((((en) != 1'b0) != ((en) != 1'b0)))); unr_x_lo_update: cover property (@(posedge clk) ((((en) != 1'b0) != ((en) != 1'b0)))); unr_x_if_10: cover property (@(posedge clk) ((((1'b1) != 1'b0) != (((hi && !lo) || (!(hi && !lo))) != 1'b0)) || ((hi && !lo) && (!(hi && !lo))))); unr_x_seen10_set: cover property (@(posedge clk) ((((hi && !lo) != 1'b0) != ((hi && !lo) != 1'b0)))); unr_x_if_11: cover property (@(posedge clk) ((((1'b1) != 1'b0) != (((hi && lo) || (!(hi && lo))) != 1'b0)) || ((hi && lo) && (!(hi && lo))))); unr_x_seen11_set: cover property (@(posedge clk) ((((hi && lo) != 1'b0) != ((hi && lo) != 1'b0)))); endmodule
