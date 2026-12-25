* Array of 2 by 2 memory cells in one flat circuit. Written for the prototype S0. The sizes are plausible, not designed.
VDD vdd 0 1.2
VW0 wl0 0 PULSE(0 1.2 1n 50p 50p 0.5n 3n)
VW1 wl1 0 PULSE(0 1.2 2n 50p 50p 0.5n 3n)
CB0 bl0 0 50f
CBB0 blb0 0 50f
MPR0 bl0 pre vdd vdd PCH W=2u L=0.1u
MPB0 blb0 pre vdd vdd PCH W=2u L=0.1u
CB1 bl1 0 50f
CBB1 blb1 0 50f
MPR1 bl1 pre vdd vdd PCH W=2u L=0.1u
MPB1 blb1 pre vdd vdd PCH W=2u L=0.1u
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
.model NCH NMOS(LEVEL=1 VTO=0.4 KP=200u LAMBDA=0.05)
.model PCH PMOS(LEVEL=1 VTO=-0.4 KP=80u LAMBDA=0.05)
.tran 10p 3n
.end
