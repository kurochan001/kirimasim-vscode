Ways of writing a netlist, for the tests of its edits: 例, "quoted" ; and more
* Written for this extension. It describes no useful circuit.
.include lib/stages.inc
.global vcc
VCC VCC 0 DC 5   ; supply, 電源
V2	in	GND	PULSE( 0 1 1n 1n
* between
+ 1n 5n

+ 10n ) $ pulse
R1 in Mid 1k     ; 抵抗 R1 mid
r2 MID gnd 2k
  C1 mid 0 1p IC=0
M1 out mid 0 0 NCH W=2u
*M1 has a comment
+ L=1u ; length
+ AD=1p AS=1p
D1 out 0 DX
L1 out la 1u
L2 lb 0 1u
K1 L1 L2 0.9
Rk la lb 1
.if (1)
R5 out x5 1k
.else
R6 out x6 1k
.endif
* the end of the elements

X1 out y1 inv PARAMS: w=3u
X2 y1 y2 INV
Xamp y2 y3 0 amplifier
B1 y3 0 I=V(mid)*1u
.subckt inv a y w=1u
+ l=1u ; ports
* body
M1 y a 0 0 NCH W={w} L={l}
Rl vcc y 10k
.model NCH NMOS(LEVEL=1 VTO=0.5)
.ends inv
.model NCH NMOS(LEVEL=1
+ VTO=0.7) ; two lines
.model DX D
.ic v(mid)=0 v(x1.y)=0
.print tran v(out) v(mid) i(V2) v(x2.y)
.end
