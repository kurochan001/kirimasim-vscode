* Folded cascode amplifier with its bias circuit. Written for the prototype S0. The sizes are plausible, not designed.
VDD vdd 0 1.8
VP inp 0 DC 0.6 AC 1
VN inn 0 0.6
IREF vdd bn1 10u
MB1 bn1 bn1 0 0 NCH W=2u L=1u
MB2 bp1 bn1 0 0 NCH W=2u L=1u
MB3 bp1 bp1 vdd vdd PCH W=5u L=1u
MB4 bn2 bp1 vdd vdd PCH W=5u L=1u
MB5 bn2 bn2 0 0 NCH W=0.4u L=1u
MB6 bp2 bn1 0 0 NCH W=2u L=1u
MB7 bp2 bp2 vdd vdd PCH W=1u L=1u
M0 tail bp1 vdd vdd PCH W=20u L=1u
M1 f1 inp tail vdd PCH W=20u L=0.5u
M2 f2 inn tail vdd PCH W=20u L=0.5u
M3 f1 bn1 0 0 NCH W=8u L=1u
M4 f2 bn1 0 0 NCH W=8u L=1u
M5 o1 bn2 f1 0 NCH W=8u L=0.5u
M6 out bn2 f2 0 NCH W=8u L=0.5u
M7 o1 bp2 g1 vdd PCH W=20u L=0.5u
M8 out bp2 g2 vdd PCH W=20u L=0.5u
M9 g1 o1 vdd vdd PCH W=20u L=1u
M10 g2 o1 vdd vdd PCH W=20u L=1u
CL out 0 2p
.model NCH NMOS(LEVEL=1 VTO=0.45 KP=200u LAMBDA=0.05)
.model PCH PMOS(LEVEL=1 VTO=-0.45 KP=80u LAMBDA=0.05)
.op
.end
