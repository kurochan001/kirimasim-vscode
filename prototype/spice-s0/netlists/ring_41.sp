* Ring oscillator of 41 current-starved stages in one flat circuit. Written for the prototype S0. The sizes are plausible, not designed.
VDD vdd 0 1.8
IB vdd vn 20u
MN0 vn vn 0 0 NCH W=2u L=0.5u
MN1 vp vn 0 0 NCH W=2u L=0.5u
MP1 vp vp vdd vdd PCH W=5u L=0.5u
MPS0 sp0 vp vdd vdd PCH W=5u L=0.5u
MP10 n1 n0 sp0 vdd PCH W=5u L=0.2u
MN10 n1 n0 sn0 0 NCH W=2u L=0.2u
MNS0 sn0 vn 0 0 NCH W=2u L=0.5u
C0 n1 0 10f
MPS1 sp1 vp vdd vdd PCH W=5u L=0.5u
MP11 n2 n1 sp1 vdd PCH W=5u L=0.2u
MN11 n2 n1 sn1 0 NCH W=2u L=0.2u
MNS1 sn1 vn 0 0 NCH W=2u L=0.5u
C1 n2 0 10f
MPS2 sp2 vp vdd vdd PCH W=5u L=0.5u
MP12 n3 n2 sp2 vdd PCH W=5u L=0.2u
MN12 n3 n2 sn2 0 NCH W=2u L=0.2u
MNS2 sn2 vn 0 0 NCH W=2u L=0.5u
C2 n3 0 10f
MPS3 sp3 vp vdd vdd PCH W=5u L=0.5u
MP13 n4 n3 sp3 vdd PCH W=5u L=0.2u
MN13 n4 n3 sn3 0 NCH W=2u L=0.2u
MNS3 sn3 vn 0 0 NCH W=2u L=0.5u
C3 n4 0 10f
MPS4 sp4 vp vdd vdd PCH W=5u L=0.5u
MP14 n5 n4 sp4 vdd PCH W=5u L=0.2u
MN14 n5 n4 sn4 0 NCH W=2u L=0.2u
MNS4 sn4 vn 0 0 NCH W=2u L=0.5u
C4 n5 0 10f
MPS5 sp5 vp vdd vdd PCH W=5u L=0.5u
MP15 n6 n5 sp5 vdd PCH W=5u L=0.2u
MN15 n6 n5 sn5 0 NCH W=2u L=0.2u
MNS5 sn5 vn 0 0 NCH W=2u L=0.5u
C5 n6 0 10f
MPS6 sp6 vp vdd vdd PCH W=5u L=0.5u
MP16 n7 n6 sp6 vdd PCH W=5u L=0.2u
MN16 n7 n6 sn6 0 NCH W=2u L=0.2u
MNS6 sn6 vn 0 0 NCH W=2u L=0.5u
C6 n7 0 10f
MPS7 sp7 vp vdd vdd PCH W=5u L=0.5u
MP17 n8 n7 sp7 vdd PCH W=5u L=0.2u
MN17 n8 n7 sn7 0 NCH W=2u L=0.2u
MNS7 sn7 vn 0 0 NCH W=2u L=0.5u
C7 n8 0 10f
MPS8 sp8 vp vdd vdd PCH W=5u L=0.5u
MP18 n9 n8 sp8 vdd PCH W=5u L=0.2u
MN18 n9 n8 sn8 0 NCH W=2u L=0.2u
MNS8 sn8 vn 0 0 NCH W=2u L=0.5u
C8 n9 0 10f
MPS9 sp9 vp vdd vdd PCH W=5u L=0.5u
MP19 n10 n9 sp9 vdd PCH W=5u L=0.2u
MN19 n10 n9 sn9 0 NCH W=2u L=0.2u
MNS9 sn9 vn 0 0 NCH W=2u L=0.5u
C9 n10 0 10f
MPS10 sp10 vp vdd vdd PCH W=5u L=0.5u
MP110 n11 n10 sp10 vdd PCH W=5u L=0.2u
MN110 n11 n10 sn10 0 NCH W=2u L=0.2u
MNS10 sn10 vn 0 0 NCH W=2u L=0.5u
C10 n11 0 10f
MPS11 sp11 vp vdd vdd PCH W=5u L=0.5u
MP111 n12 n11 sp11 vdd PCH W=5u L=0.2u
MN111 n12 n11 sn11 0 NCH W=2u L=0.2u
MNS11 sn11 vn 0 0 NCH W=2u L=0.5u
C11 n12 0 10f
MPS12 sp12 vp vdd vdd PCH W=5u L=0.5u
MP112 n13 n12 sp12 vdd PCH W=5u L=0.2u
MN112 n13 n12 sn12 0 NCH W=2u L=0.2u
MNS12 sn12 vn 0 0 NCH W=2u L=0.5u
C12 n13 0 10f
MPS13 sp13 vp vdd vdd PCH W=5u L=0.5u
MP113 n14 n13 sp13 vdd PCH W=5u L=0.2u
MN113 n14 n13 sn13 0 NCH W=2u L=0.2u
MNS13 sn13 vn 0 0 NCH W=2u L=0.5u
C13 n14 0 10f
MPS14 sp14 vp vdd vdd PCH W=5u L=0.5u
MP114 n15 n14 sp14 vdd PCH W=5u L=0.2u
MN114 n15 n14 sn14 0 NCH W=2u L=0.2u
MNS14 sn14 vn 0 0 NCH W=2u L=0.5u
C14 n15 0 10f
MPS15 sp15 vp vdd vdd PCH W=5u L=0.5u
MP115 n16 n15 sp15 vdd PCH W=5u L=0.2u
MN115 n16 n15 sn15 0 NCH W=2u L=0.2u
MNS15 sn15 vn 0 0 NCH W=2u L=0.5u
C15 n16 0 10f
MPS16 sp16 vp vdd vdd PCH W=5u L=0.5u
MP116 n17 n16 sp16 vdd PCH W=5u L=0.2u
MN116 n17 n16 sn16 0 NCH W=2u L=0.2u
MNS16 sn16 vn 0 0 NCH W=2u L=0.5u
C16 n17 0 10f
MPS17 sp17 vp vdd vdd PCH W=5u L=0.5u
MP117 n18 n17 sp17 vdd PCH W=5u L=0.2u
MN117 n18 n17 sn17 0 NCH W=2u L=0.2u
MNS17 sn17 vn 0 0 NCH W=2u L=0.5u
C17 n18 0 10f
MPS18 sp18 vp vdd vdd PCH W=5u L=0.5u
MP118 n19 n18 sp18 vdd PCH W=5u L=0.2u
MN118 n19 n18 sn18 0 NCH W=2u L=0.2u
MNS18 sn18 vn 0 0 NCH W=2u L=0.5u
C18 n19 0 10f
MPS19 sp19 vp vdd vdd PCH W=5u L=0.5u
MP119 n20 n19 sp19 vdd PCH W=5u L=0.2u
MN119 n20 n19 sn19 0 NCH W=2u L=0.2u
MNS19 sn19 vn 0 0 NCH W=2u L=0.5u
C19 n20 0 10f
MPS20 sp20 vp vdd vdd PCH W=5u L=0.5u
MP120 n21 n20 sp20 vdd PCH W=5u L=0.2u
MN120 n21 n20 sn20 0 NCH W=2u L=0.2u
MNS20 sn20 vn 0 0 NCH W=2u L=0.5u
C20 n21 0 10f
MPS21 sp21 vp vdd vdd PCH W=5u L=0.5u
MP121 n22 n21 sp21 vdd PCH W=5u L=0.2u
MN121 n22 n21 sn21 0 NCH W=2u L=0.2u
MNS21 sn21 vn 0 0 NCH W=2u L=0.5u
C21 n22 0 10f
MPS22 sp22 vp vdd vdd PCH W=5u L=0.5u
MP122 n23 n22 sp22 vdd PCH W=5u L=0.2u
MN122 n23 n22 sn22 0 NCH W=2u L=0.2u
MNS22 sn22 vn 0 0 NCH W=2u L=0.5u
C22 n23 0 10f
MPS23 sp23 vp vdd vdd PCH W=5u L=0.5u
MP123 n24 n23 sp23 vdd PCH W=5u L=0.2u
MN123 n24 n23 sn23 0 NCH W=2u L=0.2u
MNS23 sn23 vn 0 0 NCH W=2u L=0.5u
C23 n24 0 10f
MPS24 sp24 vp vdd vdd PCH W=5u L=0.5u
MP124 n25 n24 sp24 vdd PCH W=5u L=0.2u
MN124 n25 n24 sn24 0 NCH W=2u L=0.2u
MNS24 sn24 vn 0 0 NCH W=2u L=0.5u
C24 n25 0 10f
MPS25 sp25 vp vdd vdd PCH W=5u L=0.5u
MP125 n26 n25 sp25 vdd PCH W=5u L=0.2u
MN125 n26 n25 sn25 0 NCH W=2u L=0.2u
MNS25 sn25 vn 0 0 NCH W=2u L=0.5u
C25 n26 0 10f
MPS26 sp26 vp vdd vdd PCH W=5u L=0.5u
MP126 n27 n26 sp26 vdd PCH W=5u L=0.2u
MN126 n27 n26 sn26 0 NCH W=2u L=0.2u
MNS26 sn26 vn 0 0 NCH W=2u L=0.5u
C26 n27 0 10f
MPS27 sp27 vp vdd vdd PCH W=5u L=0.5u
MP127 n28 n27 sp27 vdd PCH W=5u L=0.2u
MN127 n28 n27 sn27 0 NCH W=2u L=0.2u
MNS27 sn27 vn 0 0 NCH W=2u L=0.5u
C27 n28 0 10f
MPS28 sp28 vp vdd vdd PCH W=5u L=0.5u
MP128 n29 n28 sp28 vdd PCH W=5u L=0.2u
MN128 n29 n28 sn28 0 NCH W=2u L=0.2u
MNS28 sn28 vn 0 0 NCH W=2u L=0.5u
C28 n29 0 10f
MPS29 sp29 vp vdd vdd PCH W=5u L=0.5u
MP129 n30 n29 sp29 vdd PCH W=5u L=0.2u
MN129 n30 n29 sn29 0 NCH W=2u L=0.2u
MNS29 sn29 vn 0 0 NCH W=2u L=0.5u
C29 n30 0 10f
MPS30 sp30 vp vdd vdd PCH W=5u L=0.5u
MP130 n31 n30 sp30 vdd PCH W=5u L=0.2u
MN130 n31 n30 sn30 0 NCH W=2u L=0.2u
MNS30 sn30 vn 0 0 NCH W=2u L=0.5u
C30 n31 0 10f
MPS31 sp31 vp vdd vdd PCH W=5u L=0.5u
MP131 n32 n31 sp31 vdd PCH W=5u L=0.2u
MN131 n32 n31 sn31 0 NCH W=2u L=0.2u
MNS31 sn31 vn 0 0 NCH W=2u L=0.5u
C31 n32 0 10f
MPS32 sp32 vp vdd vdd PCH W=5u L=0.5u
MP132 n33 n32 sp32 vdd PCH W=5u L=0.2u
MN132 n33 n32 sn32 0 NCH W=2u L=0.2u
MNS32 sn32 vn 0 0 NCH W=2u L=0.5u
C32 n33 0 10f
MPS33 sp33 vp vdd vdd PCH W=5u L=0.5u
MP133 n34 n33 sp33 vdd PCH W=5u L=0.2u
MN133 n34 n33 sn33 0 NCH W=2u L=0.2u
MNS33 sn33 vn 0 0 NCH W=2u L=0.5u
C33 n34 0 10f
MPS34 sp34 vp vdd vdd PCH W=5u L=0.5u
MP134 n35 n34 sp34 vdd PCH W=5u L=0.2u
MN134 n35 n34 sn34 0 NCH W=2u L=0.2u
MNS34 sn34 vn 0 0 NCH W=2u L=0.5u
C34 n35 0 10f
MPS35 sp35 vp vdd vdd PCH W=5u L=0.5u
MP135 n36 n35 sp35 vdd PCH W=5u L=0.2u
MN135 n36 n35 sn35 0 NCH W=2u L=0.2u
MNS35 sn35 vn 0 0 NCH W=2u L=0.5u
C35 n36 0 10f
MPS36 sp36 vp vdd vdd PCH W=5u L=0.5u
MP136 n37 n36 sp36 vdd PCH W=5u L=0.2u
MN136 n37 n36 sn36 0 NCH W=2u L=0.2u
MNS36 sn36 vn 0 0 NCH W=2u L=0.5u
C36 n37 0 10f
MPS37 sp37 vp vdd vdd PCH W=5u L=0.5u
MP137 n38 n37 sp37 vdd PCH W=5u L=0.2u
MN137 n38 n37 sn37 0 NCH W=2u L=0.2u
MNS37 sn37 vn 0 0 NCH W=2u L=0.5u
C37 n38 0 10f
MPS38 sp38 vp vdd vdd PCH W=5u L=0.5u
MP138 n39 n38 sp38 vdd PCH W=5u L=0.2u
MN138 n39 n38 sn38 0 NCH W=2u L=0.2u
MNS38 sn38 vn 0 0 NCH W=2u L=0.5u
C38 n39 0 10f
MPS39 sp39 vp vdd vdd PCH W=5u L=0.5u
MP139 n40 n39 sp39 vdd PCH W=5u L=0.2u
MN139 n40 n39 sn39 0 NCH W=2u L=0.2u
MNS39 sn39 vn 0 0 NCH W=2u L=0.5u
C39 n40 0 10f
MPS40 sp40 vp vdd vdd PCH W=5u L=0.5u
MP140 n0 n40 sp40 vdd PCH W=5u L=0.2u
MN140 n0 n40 sn40 0 NCH W=2u L=0.2u
MNS40 sn40 vn 0 0 NCH W=2u L=0.5u
C40 n0 0 10f
.model NCH NMOS(LEVEL=1 VTO=0.4 KP=200u LAMBDA=0.05)
.model PCH PMOS(LEVEL=1 VTO=-0.4 KP=80u LAMBDA=0.05)
.ic v(n0)=0
.tran 20p 20n
.end
