* Gilbert cell with resistive loads and emitter degeneration. Written for the prototype S0. The sizes are plausible, not designed.
VCC vcc 0 5
VBLO blo 0 3.2
VBRF brf 0 1.8
VLO lop lon SIN(0 0.1 10meg)
VRF rfp rfn SIN(0 20m 1meg)
RLP blo lop 1k
RLN blo lon 1k
RRP brf rfp 1k
RRN brf rfn 1k
RC1 vcc op 1k
RC2 vcc on 1k
Q1 op lop c1 QN
Q2 on lon c1 QN
Q3 op lon c2 QN
Q4 on lop c2 QN
Q5 c1 rfp e1 QN
Q6 c2 rfn e2 QN
RE1 e1 tail 100
RE2 e2 tail 100
Q7 tail bias et QN
RET et 0 200
VBI bias 0 1.1
CL op on 1p
.model QN NPN(IS=1e-16 BF=100 VAF=50)
.tran 1n 1u
.end
