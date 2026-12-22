// P12 M4 and M5. Exercise a short circuit, a masked operand and two state transitions.
module control;
  logic clk;
  bit ready, valid;
  typedef enum logic [1:0] {IDLE, BUSY, DONE} state_t;
  state_t state = IDLE;

  always @(posedge clk) begin
    case (state)
      IDLE: if (ready && valid) state <= BUSY;
      BUSY: state <= DONE;
      DONE: state <= IDLE;
      default: state <= IDLE;
    endcase
  end

  initial begin
    clk = 0;
    #1 clk = 1;
    #1 clk = 0;
    ready = 1;
    #1 clk = 1;
    #1 clk = 0;
    valid = 1;
    #1 clk = 1;
    #1 clk = 0;
    #1 clk = 1;
    #1 $finish;
  end
endmodule
