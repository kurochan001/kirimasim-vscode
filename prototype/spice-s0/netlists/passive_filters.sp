* Fifth-order LC ladder, twin-T notch and a Sallen-Key stage. Written for the prototype S0. The sizes are plausible, not designed.
VS s 0 DC 0 AC 1
RS s n1 50
C1 n1 0 100n
L2 n1 n2 470u
C3 n2 0 220n
L4 n2 n3 470u
C5 n3 0 100n
RL n3 0 50
R1 n3 ta 10k
R2 ta to 10k
C6 ta 0 20n
C7 n3 tb 10n
C8 tb to 10n
R3 tb 0 5k
E1 buf 0 to 0 1
R4 buf p 10k
R5 p q 10k
C9 p out 20n
C10 q 0 10n
E2 out 0 q 0 1
.ac dec 20 10 1meg
.end
