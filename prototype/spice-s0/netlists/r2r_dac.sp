* R-2R converter of 8 bits with a buffer. Written for the prototype S0. The sizes are plausible, not designed.
VDD vdd 0 5
V0 b0 0 PULSE(0 5 0 1n 1n 1u 2u)
RB0 b0 n0 20k
V1 b1 0 PULSE(0 5 0 1n 1n 2u 4u)
RB1 b1 n1 20k
V2 b2 0 PULSE(0 5 0 1n 1n 4u 8u)
RB2 b2 n2 20k
V3 b3 0 PULSE(0 5 0 1n 1n 8u 16u)
RB3 b3 n3 20k
V4 b4 0 PULSE(0 5 0 1n 1n 16u 32u)
RB4 b4 n4 20k
V5 b5 0 PULSE(0 5 0 1n 1n 32u 64u)
RB5 b5 n5 20k
V6 b6 0 PULSE(0 5 0 1n 1n 64u 128u)
RB6 b6 n6 20k
V7 b7 0 PULSE(0 5 0 1n 1n 128u 256u)
RB7 b7 n7 20k
RT n0 0 20k
RA0 n0 n1 10k
RA1 n1 n2 10k
RA2 n2 n3 10k
RA3 n3 n4 10k
RA4 n4 n5 10k
RA5 n5 n6 10k
RA6 n6 n7 10k
EB out 0 n7 0 1
RL out 0 10k
.tran 100n 256u
.end
