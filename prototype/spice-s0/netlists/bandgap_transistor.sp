* Bandgap reference with a transistor-level amplifier and a start-up branch. Written for the prototype S0. The sizes are plausible, not designed.
VDD vdd 0 3.3
M1 a drv vdd vdd PCH W=20u L=2u
M2 b drv vdd vdd PCH W=20u L=2u
M3 ref drv vdd vdd PCH W=20u L=2u
Q1 0 0 a QP
R1 b e2 5.4k
Q2 0 0 e2 QP M=8
R2 ref e3 54k
Q3 0 0 e3 QP
M4 n1 a t 0 NCH W=10u L=1u
M5 drv b t 0 NCH W=10u L=1u
M6 n1 n1 vdd vdd PCH W=5u L=1u
M7 drv n1 vdd vdd PCH W=5u L=1u
M8 t nb 0 0 NCH W=4u L=2u
M9 nb nb 0 0 NCH W=4u L=2u
M10 nb drv vdd vdd PCH W=5u L=2u
MS1 s ref 0 0 NCH W=2u L=2u
RS vdd s 500k
MS2 drv s 0 0 NCH W=1u L=1u
CC drv vdd 2p
CL ref 0 1p
.model NCH NMOS(LEVEL=1 VTO=0.6 KP=120u LAMBDA=0.05)
.model PCH PMOS(LEVEL=1 VTO=-0.7 KP=40u LAMBDA=0.05)
.model QP PNP(IS=1e-16 BF=50)
.op
.end
