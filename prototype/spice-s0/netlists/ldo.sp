* Low-dropout regulator with soft load. Written for the prototype S0. The sizes are plausible, not designed.
VIN vin 0 3.3
VREF vref 0 1.2
IB vin nb 5u
MB nb nb 0 0 NCH W=2u L=1u
MT t nb 0 0 NCH W=4u L=1u
M1 x vref t 0 NCH W=10u L=1u
M2 y fb t 0 NCH W=10u L=1u
M3 x x vin vin PCH W=5u L=1u
M4 y x vin vin PCH W=5u L=1u
MSF vin y g 0 NCH W=10u L=0.5u
MSB g nb 0 0 NCH W=8u L=1u
MP out g vin vin PCH W=2000u L=0.5u
RF1 out fb 60k
RF2 fb 0 120k
CF out fb 2p
COUT out esr 1u
RESR esr 0 20m
ILOAD out 0 PULSE(1m 50m 10u 1u 1u 50u 100u)
.model NCH NMOS(LEVEL=1 VTO=0.5 KP=150u LAMBDA=0.03)
.model PCH PMOS(LEVEL=1 VTO=-0.6 KP=60u LAMBDA=0.03)
.tran 100n 120u
.end
