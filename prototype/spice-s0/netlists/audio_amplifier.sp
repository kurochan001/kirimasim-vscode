* Class AB audio amplifier: input pair, voltage stage, bias multiplier, output pairs. Written for the prototype S0. The sizes are plausible, not designed.
VCC vcc 0 30
VEE vee 0 -30
VIN in 0 SIN(0 0.5 1k)
CIN in b1 10u
RIN b1 0 47k
Q1 c1 b1 t QP
Q2 c2 b2 t QP
RT vcc tx 2.2k
D1 vcc tb DN
D2 tb td DN
RTB td 0 12k
QT t td tx QP
RD1 c1 vee 680
RD2 c2 vee 680
Q3 v2 c1 ev QN
REV ev vee 47
CDOM v2 c1 100p
R3 vcc v1x 1.5k
R4 v1x v1 1.5k
CB v1x out 100u
Q4 v1 bb v2 QN
RB1 v1 bb 1.8k
RB2 bb v2 1k
Q5 vcc v1 d1 QN
Q6 vee v2 d2 QP
RD d1 d2 220
Q7 vcc d1 e1 QPN
Q8 vee d2 e2 QPP
RE1 e1 out 0.22
RE2 e2 out 0.22
RF out b2 22k
RG b2 fbg 1k
CG fbg 0 100u
RZ out z 10
CZ z 0 100n
RL out 0 8
.model QN NPN(IS=1e-14 BF=150)
.model QP PNP(IS=1e-14 BF=150)
.model QPN NPN(IS=1e-12 BF=60)
.model QPP PNP(IS=1e-12 BF=60)
.model DN D(IS=1e-14)
.tran 5u 5m
.end
