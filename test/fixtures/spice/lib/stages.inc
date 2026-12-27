* Two subcircuits. The second uses the first.
.subckt stage in out low
Rc vcc out 1k
Q1 out in low QN
.model QN NPN
.ends
.subckt amplifier in out low gain=10
X1 in mid low stage
X2 mid out low stage
Vbias q low 2
Rb q in {gain*1k}
.ends
