* Flash converter of 3 bits: ladder, comparators as subcircuits, thermometer outputs. Written for the prototype S0. The sizes are plausible, not designed.
VDD vdd 0 1.8
VREF ref 0 1.6
VIN in 0 PWL(0 0 1u 1.6)
IB vdd bias 10u
MB bias bias 0 0 NCH W=2u L=1u
R0 ref t7 1k
R7 t7 t6 1k
R6 t6 t5 1k
R5 t5 t4 1k
R4 t4 t3 1k
R3 t3 t2 1k
R2 t2 t1 1k
R1 t1 0 1k
X1 in t1 d1 bias vdd COMP
X2 in t2 d2 bias vdd COMP
X3 in t3 d3 bias vdd COMP
X4 in t4 d4 bias vdd COMP
X5 in t5 d5 bias vdd COMP
X6 in t6 d6 bias vdd COMP
X7 in t7 d7 bias vdd COMP
.subckt COMP p n y bias vdd
M1 x n t 0 NCH W=4u L=0.5u
M2 z p t 0 NCH W=4u L=0.5u
M3 x x vdd vdd PCH W=2u L=0.5u
M4 z x vdd vdd PCH W=2u L=0.5u
M5 t bias 0 0 NCH W=4u L=1u
M6 w z vdd vdd PCH W=4u L=0.5u
M7 w bias 0 0 NCH W=2u L=1u
X1 w yb vdd INV
X2 yb y vdd INV
.ends
.subckt INV a y vdd
MP y a vdd vdd PCH W=2u L=0.2u
MN y a 0 0 NCH W=1u L=0.2u
.ends
.model NCH NMOS(LEVEL=1 VTO=0.4 KP=200u LAMBDA=0.05)
.model PCH PMOS(LEVEL=1 VTO=-0.4 KP=80u LAMBDA=0.05)
.tran 5n 1u
.end
