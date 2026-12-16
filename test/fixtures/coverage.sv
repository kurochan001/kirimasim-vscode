// Synthetic IO-05 input. Keep the assignments inside the if on one source line.
module coverage_demo;
    bit [1:0] state;
    bit selected;
    wire active;
    assign active = state != 0;
    covergroup activity;
        value: coverpoint state {
            option.at_least = 2;
            bins idle = {0};
            bins busy = {1};
            bins other = default;
        }
        unused: coverpoint state {
            bins all_values[] = {[0:3]};
            ignore_bins excluded = {[0:3]};
        }
    endgroup
    activity samples;
    initial begin
        samples = new;
        state = 0;
        samples.sample();
        if (state == 0) begin selected = 1; state = 1; end
        else selected = 0;
        samples.sample();
        samples.sample();
        $finish;
    end
endmodule
