* Two-stage amplifier with Miller compensation. Written for the prototype S0. The sizes are plausible, not designed.
VDD vdd 0 1.8
VP inp 0 DC 0.9 AC 1
VN inn 0 0.9
IB vdd nb 20u
M8 nb nb 0 0 NCH W=4u L=1u
M5 tail nb 0 0 NCH W=8u L=1u
M1 x1 inn tail 0 NCH W=10u L=0.5u
M2 x2 inp tail 0 NCH W=10u L=0.5u
M3 x1 x1 vdd vdd PCH W=10u L=1u
M4 x2 x1 vdd vdd PCH W=10u L=1u
M6 out x2 vdd vdd PCH W=40u L=0.5u
M7 out nb 0 0 NCH W=16u L=1u
RZ x2 cz 2k
CC cz out 1p
CL out 0 5p
.model NCH NMOS(LEVEL=1 VTO=0.45 KP=200u LAMBDA=0.05)
.model PCH PMOS(LEVEL=1 VTO=-0.45 KP=80u LAMBDA=0.05)
.op
.ac dec 10 10 1g
.end
