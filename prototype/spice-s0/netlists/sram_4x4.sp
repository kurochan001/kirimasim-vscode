* Array of 4 by 4 memory cells in one flat circuit. Written for the prototype S0. The sizes are plausible, not designed.
VDD vdd 0 1.2
VW0 wl0 0 PULSE(0 1.2 1n 50p 50p 0.5n 5n)
VW1 wl1 0 PULSE(0 1.2 2n 50p 50p 0.5n 5n)
VW2 wl2 0 PULSE(0 1.2 3n 50p 50p 0.5n 5n)
VW3 wl3 0 PULSE(0 1.2 4n 50p 50p 0.5n 5n)
CB0 bl0 0 50f
CBB0 blb0 0 50f
MPR0 bl0 pre vdd vdd PCH W=2u L=0.1u
MPB0 blb0 pre vdd vdd PCH W=2u L=0.1u
CB1 bl1 0 50f
CBB1 blb1 0 50f
MPR1 bl1 pre vdd vdd PCH W=2u L=0.1u
MPB1 blb1 pre vdd vdd PCH W=2u L=0.1u
CB2 bl2 0 50f
CBB2 blb2 0 50f
MPR2 bl2 pre vdd vdd PCH W=2u L=0.1u
MPB2 blb2 pre vdd vdd PCH W=2u L=0.1u
CB3 bl3 0 50f
CBB3 blb3 0 50f
MPR3 bl3 pre vdd vdd PCH W=2u L=0.1u
MPB3 blb3 pre vdd vdd PCH W=2u L=0.1u
VPRE pre 0 PULSE(0 1.2 0.5n 50p 50p 100n 200n)
M1_0_0 q0_0 qb0_0 0 0 NCH W=0.2u L=0.1u
M2_0_0 q0_0 qb0_0 vdd vdd PCH W=0.1u L=0.1u
M3_0_0 qb0_0 q0_0 0 0 NCH W=0.2u L=0.1u
M4_0_0 qb0_0 q0_0 vdd vdd PCH W=0.1u L=0.1u
M5_0_0 bl0 wl0 q0_0 0 NCH W=0.15u L=0.1u
M6_0_0 blb0 wl0 qb0_0 0 NCH W=0.15u L=0.1u
M1_0_1 q0_1 qb0_1 0 0 NCH W=0.2u L=0.1u
M2_0_1 q0_1 qb0_1 vdd vdd PCH W=0.1u L=0.1u
M3_0_1 qb0_1 q0_1 0 0 NCH W=0.2u L=0.1u
M4_0_1 qb0_1 q0_1 vdd vdd PCH W=0.1u L=0.1u
M5_0_1 bl1 wl0 q0_1 0 NCH W=0.15u L=0.1u
M6_0_1 blb1 wl0 qb0_1 0 NCH W=0.15u L=0.1u
M1_0_2 q0_2 qb0_2 0 0 NCH W=0.2u L=0.1u
M2_0_2 q0_2 qb0_2 vdd vdd PCH W=0.1u L=0.1u
M3_0_2 qb0_2 q0_2 0 0 NCH W=0.2u L=0.1u
M4_0_2 qb0_2 q0_2 vdd vdd PCH W=0.1u L=0.1u
M5_0_2 bl2 wl0 q0_2 0 NCH W=0.15u L=0.1u
M6_0_2 blb2 wl0 qb0_2 0 NCH W=0.15u L=0.1u
M1_0_3 q0_3 qb0_3 0 0 NCH W=0.2u L=0.1u
M2_0_3 q0_3 qb0_3 vdd vdd PCH W=0.1u L=0.1u
M3_0_3 qb0_3 q0_3 0 0 NCH W=0.2u L=0.1u
M4_0_3 qb0_3 q0_3 vdd vdd PCH W=0.1u L=0.1u
M5_0_3 bl3 wl0 q0_3 0 NCH W=0.15u L=0.1u
M6_0_3 blb3 wl0 qb0_3 0 NCH W=0.15u L=0.1u
M1_1_0 q1_0 qb1_0 0 0 NCH W=0.2u L=0.1u
M2_1_0 q1_0 qb1_0 vdd vdd PCH W=0.1u L=0.1u
M3_1_0 qb1_0 q1_0 0 0 NCH W=0.2u L=0.1u
M4_1_0 qb1_0 q1_0 vdd vdd PCH W=0.1u L=0.1u
M5_1_0 bl0 wl1 q1_0 0 NCH W=0.15u L=0.1u
M6_1_0 blb0 wl1 qb1_0 0 NCH W=0.15u L=0.1u
M1_1_1 q1_1 qb1_1 0 0 NCH W=0.2u L=0.1u
M2_1_1 q1_1 qb1_1 vdd vdd PCH W=0.1u L=0.1u
M3_1_1 qb1_1 q1_1 0 0 NCH W=0.2u L=0.1u
M4_1_1 qb1_1 q1_1 vdd vdd PCH W=0.1u L=0.1u
M5_1_1 bl1 wl1 q1_1 0 NCH W=0.15u L=0.1u
M6_1_1 blb1 wl1 qb1_1 0 NCH W=0.15u L=0.1u
M1_1_2 q1_2 qb1_2 0 0 NCH W=0.2u L=0.1u
M2_1_2 q1_2 qb1_2 vdd vdd PCH W=0.1u L=0.1u
M3_1_2 qb1_2 q1_2 0 0 NCH W=0.2u L=0.1u
M4_1_2 qb1_2 q1_2 vdd vdd PCH W=0.1u L=0.1u
M5_1_2 bl2 wl1 q1_2 0 NCH W=0.15u L=0.1u
M6_1_2 blb2 wl1 qb1_2 0 NCH W=0.15u L=0.1u
M1_1_3 q1_3 qb1_3 0 0 NCH W=0.2u L=0.1u
M2_1_3 q1_3 qb1_3 vdd vdd PCH W=0.1u L=0.1u
M3_1_3 qb1_3 q1_3 0 0 NCH W=0.2u L=0.1u
M4_1_3 qb1_3 q1_3 vdd vdd PCH W=0.1u L=0.1u
M5_1_3 bl3 wl1 q1_3 0 NCH W=0.15u L=0.1u
M6_1_3 blb3 wl1 qb1_3 0 NCH W=0.15u L=0.1u
M1_2_0 q2_0 qb2_0 0 0 NCH W=0.2u L=0.1u
M2_2_0 q2_0 qb2_0 vdd vdd PCH W=0.1u L=0.1u
M3_2_0 qb2_0 q2_0 0 0 NCH W=0.2u L=0.1u
M4_2_0 qb2_0 q2_0 vdd vdd PCH W=0.1u L=0.1u
M5_2_0 bl0 wl2 q2_0 0 NCH W=0.15u L=0.1u
M6_2_0 blb0 wl2 qb2_0 0 NCH W=0.15u L=0.1u
M1_2_1 q2_1 qb2_1 0 0 NCH W=0.2u L=0.1u
M2_2_1 q2_1 qb2_1 vdd vdd PCH W=0.1u L=0.1u
M3_2_1 qb2_1 q2_1 0 0 NCH W=0.2u L=0.1u
M4_2_1 qb2_1 q2_1 vdd vdd PCH W=0.1u L=0.1u
M5_2_1 bl1 wl2 q2_1 0 NCH W=0.15u L=0.1u
M6_2_1 blb1 wl2 qb2_1 0 NCH W=0.15u L=0.1u
M1_2_2 q2_2 qb2_2 0 0 NCH W=0.2u L=0.1u
M2_2_2 q2_2 qb2_2 vdd vdd PCH W=0.1u L=0.1u
M3_2_2 qb2_2 q2_2 0 0 NCH W=0.2u L=0.1u
M4_2_2 qb2_2 q2_2 vdd vdd PCH W=0.1u L=0.1u
M5_2_2 bl2 wl2 q2_2 0 NCH W=0.15u L=0.1u
M6_2_2 blb2 wl2 qb2_2 0 NCH W=0.15u L=0.1u
M1_2_3 q2_3 qb2_3 0 0 NCH W=0.2u L=0.1u
M2_2_3 q2_3 qb2_3 vdd vdd PCH W=0.1u L=0.1u
M3_2_3 qb2_3 q2_3 0 0 NCH W=0.2u L=0.1u
M4_2_3 qb2_3 q2_3 vdd vdd PCH W=0.1u L=0.1u
M5_2_3 bl3 wl2 q2_3 0 NCH W=0.15u L=0.1u
M6_2_3 blb3 wl2 qb2_3 0 NCH W=0.15u L=0.1u
M1_3_0 q3_0 qb3_0 0 0 NCH W=0.2u L=0.1u
M2_3_0 q3_0 qb3_0 vdd vdd PCH W=0.1u L=0.1u
M3_3_0 qb3_0 q3_0 0 0 NCH W=0.2u L=0.1u
M4_3_0 qb3_0 q3_0 vdd vdd PCH W=0.1u L=0.1u
M5_3_0 bl0 wl3 q3_0 0 NCH W=0.15u L=0.1u
M6_3_0 blb0 wl3 qb3_0 0 NCH W=0.15u L=0.1u
M1_3_1 q3_1 qb3_1 0 0 NCH W=0.2u L=0.1u
M2_3_1 q3_1 qb3_1 vdd vdd PCH W=0.1u L=0.1u
M3_3_1 qb3_1 q3_1 0 0 NCH W=0.2u L=0.1u
M4_3_1 qb3_1 q3_1 vdd vdd PCH W=0.1u L=0.1u
M5_3_1 bl1 wl3 q3_1 0 NCH W=0.15u L=0.1u
M6_3_1 blb1 wl3 qb3_1 0 NCH W=0.15u L=0.1u
M1_3_2 q3_2 qb3_2 0 0 NCH W=0.2u L=0.1u
M2_3_2 q3_2 qb3_2 vdd vdd PCH W=0.1u L=0.1u
M3_3_2 qb3_2 q3_2 0 0 NCH W=0.2u L=0.1u
M4_3_2 qb3_2 q3_2 vdd vdd PCH W=0.1u L=0.1u
M5_3_2 bl2 wl3 q3_2 0 NCH W=0.15u L=0.1u
M6_3_2 blb2 wl3 qb3_2 0 NCH W=0.15u L=0.1u
M1_3_3 q3_3 qb3_3 0 0 NCH W=0.2u L=0.1u
M2_3_3 q3_3 qb3_3 vdd vdd PCH W=0.1u L=0.1u
M3_3_3 qb3_3 q3_3 0 0 NCH W=0.2u L=0.1u
M4_3_3 qb3_3 q3_3 vdd vdd PCH W=0.1u L=0.1u
M5_3_3 bl3 wl3 q3_3 0 NCH W=0.15u L=0.1u
M6_3_3 blb3 wl3 qb3_3 0 NCH W=0.15u L=0.1u
.model NCH NMOS(LEVEL=1 VTO=0.4 KP=200u LAMBDA=0.05)
.model PCH PMOS(LEVEL=1 VTO=-0.4 KP=80u LAMBDA=0.05)
.tran 10p 5n
.end
