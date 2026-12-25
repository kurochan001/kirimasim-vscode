* Clocked comparator with an output latch. Written for the prototype S0. The sizes are plausible, not designed.
VDD vdd 0 1.2
VCK ck 0 PULSE(0 1.2 1n 50p 50p 2n 4n)
VP inp 0 0.62
VN inn 0 0.6
MT t ck 0 0 NCH W=4u L=0.1u
M1 a inp t 0 NCH W=4u L=0.1u
M2 b inn t 0 NCH W=4u L=0.1u
M3 on op a 0 NCH W=2u L=0.1u
M4 op on b 0 NCH W=2u L=0.1u
M5 on op vdd vdd PCH W=2u L=0.1u
M6 op on vdd vdd PCH W=2u L=0.1u
MS1 on ck vdd vdd PCH W=1u L=0.1u
MS2 op ck vdd vdd PCH W=1u L=0.1u
MS3 a ck vdd vdd PCH W=1u L=0.1u
MS4 b ck vdd vdd PCH W=1u L=0.1u
X1 on qb q vdd NAND
X2 op q qb vdd NAND
.subckt NAND a b y vdd
MN1 y a m 0 NCH W=1u L=0.1u
MN2 m b 0 0 NCH W=1u L=0.1u
MP1 y a vdd vdd PCH W=1u L=0.1u
MP2 y b vdd vdd PCH W=1u L=0.1u
.ends
.model NCH NMOS(LEVEL=1 VTO=0.35 KP=300u LAMBDA=0.1)
.model PCH PMOS(LEVEL=1 VTO=-0.35 KP=120u LAMBDA=0.1)
.tran 10p 8n
.end
