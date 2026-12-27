* Every kind of element once, a hierarchy and an included file. Written for this extension. It describes no useful circuit.
.include lib/stages.inc
.global vcc
VCC vcc 0 5
VEE vee 0 -5
Vsense a b 0
Iref vcc a 1m
Rpar a 0 R=1k
Cload b 0 1p IC=0
L1 a c 1u
L2 c 0 1u
K1 L1 L2 0.9
D1 a c DX
D2 b c tj1 DX THERMAL
Rtj tj1 0 1
Q1 d a 0 QN
Q2 d a e vee QP
J1 d a 0 JN
J2 e b vcc JP
Z1 d a 0 ZN
M1 d a 0 0 MN W=2u
+ L=0.18u ; the length on a line of its own
M2 d a e 0 MP W={2*2u} L=0.18u
E1 f 0 a b 2
E2 g 0 POLY(2) a 0 b 0 0 1 1
E3 h 0 VALUE={V(a)*2}
G1 f 0 a b 1m
F1 g 0 Vsense 2
H1 i 0 Vsense 100
B1 j 0 I=V(a)*1m
S1 a k vcc 0 SWV
S2 k 0 vcc VTM=1.5
Y1 k 0 b VTM=1.5
W1 a l Vsense SWI
T1 a 0 m 0 Z0=50 TD=1n
O1 m 0 n 0 LINE
Rm n 0 50
Rn f g 1k
Ro h i 1k
Rp j l 1k
Rq d e 1k
X1 a out 0 amplifier
X2 out last a_very_long_name_of_a_net_that_is_shortened amplifier gain=20
Rout last 0 1k
Rlong a_very_long_name_of_a_net_that_is_shortened 0 1k
.model DX D RTH0=100
.model QN NPN
.model QP PNP
.model JN NJF
.model JP PJF
.model ZN NMF
.model MN NMOS
.model MP PMOS
.model SWV SW VT=1
.model SWI CSW IT=1m
.model LINE LTRA R=1 L=1u C=1n LEN=1
.op
.end
