* Ring oscillator of 99 current-starved stages in one flat circuit. Written for the prototype S0. The sizes are plausible, not designed.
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
MP140 n41 n40 sp40 vdd PCH W=5u L=0.2u
MN140 n41 n40 sn40 0 NCH W=2u L=0.2u
MNS40 sn40 vn 0 0 NCH W=2u L=0.5u
C40 n41 0 10f
MPS41 sp41 vp vdd vdd PCH W=5u L=0.5u
MP141 n42 n41 sp41 vdd PCH W=5u L=0.2u
MN141 n42 n41 sn41 0 NCH W=2u L=0.2u
MNS41 sn41 vn 0 0 NCH W=2u L=0.5u
C41 n42 0 10f
MPS42 sp42 vp vdd vdd PCH W=5u L=0.5u
MP142 n43 n42 sp42 vdd PCH W=5u L=0.2u
MN142 n43 n42 sn42 0 NCH W=2u L=0.2u
MNS42 sn42 vn 0 0 NCH W=2u L=0.5u
C42 n43 0 10f
MPS43 sp43 vp vdd vdd PCH W=5u L=0.5u
MP143 n44 n43 sp43 vdd PCH W=5u L=0.2u
MN143 n44 n43 sn43 0 NCH W=2u L=0.2u
MNS43 sn43 vn 0 0 NCH W=2u L=0.5u
C43 n44 0 10f
MPS44 sp44 vp vdd vdd PCH W=5u L=0.5u
MP144 n45 n44 sp44 vdd PCH W=5u L=0.2u
MN144 n45 n44 sn44 0 NCH W=2u L=0.2u
MNS44 sn44 vn 0 0 NCH W=2u L=0.5u
C44 n45 0 10f
MPS45 sp45 vp vdd vdd PCH W=5u L=0.5u
MP145 n46 n45 sp45 vdd PCH W=5u L=0.2u
MN145 n46 n45 sn45 0 NCH W=2u L=0.2u
MNS45 sn45 vn 0 0 NCH W=2u L=0.5u
C45 n46 0 10f
MPS46 sp46 vp vdd vdd PCH W=5u L=0.5u
MP146 n47 n46 sp46 vdd PCH W=5u L=0.2u
MN146 n47 n46 sn46 0 NCH W=2u L=0.2u
MNS46 sn46 vn 0 0 NCH W=2u L=0.5u
C46 n47 0 10f
MPS47 sp47 vp vdd vdd PCH W=5u L=0.5u
MP147 n48 n47 sp47 vdd PCH W=5u L=0.2u
MN147 n48 n47 sn47 0 NCH W=2u L=0.2u
MNS47 sn47 vn 0 0 NCH W=2u L=0.5u
C47 n48 0 10f
MPS48 sp48 vp vdd vdd PCH W=5u L=0.5u
MP148 n49 n48 sp48 vdd PCH W=5u L=0.2u
MN148 n49 n48 sn48 0 NCH W=2u L=0.2u
MNS48 sn48 vn 0 0 NCH W=2u L=0.5u
C48 n49 0 10f
MPS49 sp49 vp vdd vdd PCH W=5u L=0.5u
MP149 n50 n49 sp49 vdd PCH W=5u L=0.2u
MN149 n50 n49 sn49 0 NCH W=2u L=0.2u
MNS49 sn49 vn 0 0 NCH W=2u L=0.5u
C49 n50 0 10f
MPS50 sp50 vp vdd vdd PCH W=5u L=0.5u
MP150 n51 n50 sp50 vdd PCH W=5u L=0.2u
MN150 n51 n50 sn50 0 NCH W=2u L=0.2u
MNS50 sn50 vn 0 0 NCH W=2u L=0.5u
C50 n51 0 10f
MPS51 sp51 vp vdd vdd PCH W=5u L=0.5u
MP151 n52 n51 sp51 vdd PCH W=5u L=0.2u
MN151 n52 n51 sn51 0 NCH W=2u L=0.2u
MNS51 sn51 vn 0 0 NCH W=2u L=0.5u
C51 n52 0 10f
MPS52 sp52 vp vdd vdd PCH W=5u L=0.5u
MP152 n53 n52 sp52 vdd PCH W=5u L=0.2u
MN152 n53 n52 sn52 0 NCH W=2u L=0.2u
MNS52 sn52 vn 0 0 NCH W=2u L=0.5u
C52 n53 0 10f
MPS53 sp53 vp vdd vdd PCH W=5u L=0.5u
MP153 n54 n53 sp53 vdd PCH W=5u L=0.2u
MN153 n54 n53 sn53 0 NCH W=2u L=0.2u
MNS53 sn53 vn 0 0 NCH W=2u L=0.5u
C53 n54 0 10f
MPS54 sp54 vp vdd vdd PCH W=5u L=0.5u
MP154 n55 n54 sp54 vdd PCH W=5u L=0.2u
MN154 n55 n54 sn54 0 NCH W=2u L=0.2u
MNS54 sn54 vn 0 0 NCH W=2u L=0.5u
C54 n55 0 10f
MPS55 sp55 vp vdd vdd PCH W=5u L=0.5u
MP155 n56 n55 sp55 vdd PCH W=5u L=0.2u
MN155 n56 n55 sn55 0 NCH W=2u L=0.2u
MNS55 sn55 vn 0 0 NCH W=2u L=0.5u
C55 n56 0 10f
MPS56 sp56 vp vdd vdd PCH W=5u L=0.5u
MP156 n57 n56 sp56 vdd PCH W=5u L=0.2u
MN156 n57 n56 sn56 0 NCH W=2u L=0.2u
MNS56 sn56 vn 0 0 NCH W=2u L=0.5u
C56 n57 0 10f
MPS57 sp57 vp vdd vdd PCH W=5u L=0.5u
MP157 n58 n57 sp57 vdd PCH W=5u L=0.2u
MN157 n58 n57 sn57 0 NCH W=2u L=0.2u
MNS57 sn57 vn 0 0 NCH W=2u L=0.5u
C57 n58 0 10f
MPS58 sp58 vp vdd vdd PCH W=5u L=0.5u
MP158 n59 n58 sp58 vdd PCH W=5u L=0.2u
MN158 n59 n58 sn58 0 NCH W=2u L=0.2u
MNS58 sn58 vn 0 0 NCH W=2u L=0.5u
C58 n59 0 10f
MPS59 sp59 vp vdd vdd PCH W=5u L=0.5u
MP159 n60 n59 sp59 vdd PCH W=5u L=0.2u
MN159 n60 n59 sn59 0 NCH W=2u L=0.2u
MNS59 sn59 vn 0 0 NCH W=2u L=0.5u
C59 n60 0 10f
MPS60 sp60 vp vdd vdd PCH W=5u L=0.5u
MP160 n61 n60 sp60 vdd PCH W=5u L=0.2u
MN160 n61 n60 sn60 0 NCH W=2u L=0.2u
MNS60 sn60 vn 0 0 NCH W=2u L=0.5u
C60 n61 0 10f
MPS61 sp61 vp vdd vdd PCH W=5u L=0.5u
MP161 n62 n61 sp61 vdd PCH W=5u L=0.2u
MN161 n62 n61 sn61 0 NCH W=2u L=0.2u
MNS61 sn61 vn 0 0 NCH W=2u L=0.5u
C61 n62 0 10f
MPS62 sp62 vp vdd vdd PCH W=5u L=0.5u
MP162 n63 n62 sp62 vdd PCH W=5u L=0.2u
MN162 n63 n62 sn62 0 NCH W=2u L=0.2u
MNS62 sn62 vn 0 0 NCH W=2u L=0.5u
C62 n63 0 10f
MPS63 sp63 vp vdd vdd PCH W=5u L=0.5u
MP163 n64 n63 sp63 vdd PCH W=5u L=0.2u
MN163 n64 n63 sn63 0 NCH W=2u L=0.2u
MNS63 sn63 vn 0 0 NCH W=2u L=0.5u
C63 n64 0 10f
MPS64 sp64 vp vdd vdd PCH W=5u L=0.5u
MP164 n65 n64 sp64 vdd PCH W=5u L=0.2u
MN164 n65 n64 sn64 0 NCH W=2u L=0.2u
MNS64 sn64 vn 0 0 NCH W=2u L=0.5u
C64 n65 0 10f
MPS65 sp65 vp vdd vdd PCH W=5u L=0.5u
MP165 n66 n65 sp65 vdd PCH W=5u L=0.2u
MN165 n66 n65 sn65 0 NCH W=2u L=0.2u
MNS65 sn65 vn 0 0 NCH W=2u L=0.5u
C65 n66 0 10f
MPS66 sp66 vp vdd vdd PCH W=5u L=0.5u
MP166 n67 n66 sp66 vdd PCH W=5u L=0.2u
MN166 n67 n66 sn66 0 NCH W=2u L=0.2u
MNS66 sn66 vn 0 0 NCH W=2u L=0.5u
C66 n67 0 10f
MPS67 sp67 vp vdd vdd PCH W=5u L=0.5u
MP167 n68 n67 sp67 vdd PCH W=5u L=0.2u
MN167 n68 n67 sn67 0 NCH W=2u L=0.2u
MNS67 sn67 vn 0 0 NCH W=2u L=0.5u
C67 n68 0 10f
MPS68 sp68 vp vdd vdd PCH W=5u L=0.5u
MP168 n69 n68 sp68 vdd PCH W=5u L=0.2u
MN168 n69 n68 sn68 0 NCH W=2u L=0.2u
MNS68 sn68 vn 0 0 NCH W=2u L=0.5u
C68 n69 0 10f
MPS69 sp69 vp vdd vdd PCH W=5u L=0.5u
MP169 n70 n69 sp69 vdd PCH W=5u L=0.2u
MN169 n70 n69 sn69 0 NCH W=2u L=0.2u
MNS69 sn69 vn 0 0 NCH W=2u L=0.5u
C69 n70 0 10f
MPS70 sp70 vp vdd vdd PCH W=5u L=0.5u
MP170 n71 n70 sp70 vdd PCH W=5u L=0.2u
MN170 n71 n70 sn70 0 NCH W=2u L=0.2u
MNS70 sn70 vn 0 0 NCH W=2u L=0.5u
C70 n71 0 10f
MPS71 sp71 vp vdd vdd PCH W=5u L=0.5u
MP171 n72 n71 sp71 vdd PCH W=5u L=0.2u
MN171 n72 n71 sn71 0 NCH W=2u L=0.2u
MNS71 sn71 vn 0 0 NCH W=2u L=0.5u
C71 n72 0 10f
MPS72 sp72 vp vdd vdd PCH W=5u L=0.5u
MP172 n73 n72 sp72 vdd PCH W=5u L=0.2u
MN172 n73 n72 sn72 0 NCH W=2u L=0.2u
MNS72 sn72 vn 0 0 NCH W=2u L=0.5u
C72 n73 0 10f
MPS73 sp73 vp vdd vdd PCH W=5u L=0.5u
MP173 n74 n73 sp73 vdd PCH W=5u L=0.2u
MN173 n74 n73 sn73 0 NCH W=2u L=0.2u
MNS73 sn73 vn 0 0 NCH W=2u L=0.5u
C73 n74 0 10f
MPS74 sp74 vp vdd vdd PCH W=5u L=0.5u
MP174 n75 n74 sp74 vdd PCH W=5u L=0.2u
MN174 n75 n74 sn74 0 NCH W=2u L=0.2u
MNS74 sn74 vn 0 0 NCH W=2u L=0.5u
C74 n75 0 10f
MPS75 sp75 vp vdd vdd PCH W=5u L=0.5u
MP175 n76 n75 sp75 vdd PCH W=5u L=0.2u
MN175 n76 n75 sn75 0 NCH W=2u L=0.2u
MNS75 sn75 vn 0 0 NCH W=2u L=0.5u
C75 n76 0 10f
MPS76 sp76 vp vdd vdd PCH W=5u L=0.5u
MP176 n77 n76 sp76 vdd PCH W=5u L=0.2u
MN176 n77 n76 sn76 0 NCH W=2u L=0.2u
MNS76 sn76 vn 0 0 NCH W=2u L=0.5u
C76 n77 0 10f
MPS77 sp77 vp vdd vdd PCH W=5u L=0.5u
MP177 n78 n77 sp77 vdd PCH W=5u L=0.2u
MN177 n78 n77 sn77 0 NCH W=2u L=0.2u
MNS77 sn77 vn 0 0 NCH W=2u L=0.5u
C77 n78 0 10f
MPS78 sp78 vp vdd vdd PCH W=5u L=0.5u
MP178 n79 n78 sp78 vdd PCH W=5u L=0.2u
MN178 n79 n78 sn78 0 NCH W=2u L=0.2u
MNS78 sn78 vn 0 0 NCH W=2u L=0.5u
C78 n79 0 10f
MPS79 sp79 vp vdd vdd PCH W=5u L=0.5u
MP179 n80 n79 sp79 vdd PCH W=5u L=0.2u
MN179 n80 n79 sn79 0 NCH W=2u L=0.2u
MNS79 sn79 vn 0 0 NCH W=2u L=0.5u
C79 n80 0 10f
MPS80 sp80 vp vdd vdd PCH W=5u L=0.5u
MP180 n81 n80 sp80 vdd PCH W=5u L=0.2u
MN180 n81 n80 sn80 0 NCH W=2u L=0.2u
MNS80 sn80 vn 0 0 NCH W=2u L=0.5u
C80 n81 0 10f
MPS81 sp81 vp vdd vdd PCH W=5u L=0.5u
MP181 n82 n81 sp81 vdd PCH W=5u L=0.2u
MN181 n82 n81 sn81 0 NCH W=2u L=0.2u
MNS81 sn81 vn 0 0 NCH W=2u L=0.5u
C81 n82 0 10f
MPS82 sp82 vp vdd vdd PCH W=5u L=0.5u
MP182 n83 n82 sp82 vdd PCH W=5u L=0.2u
MN182 n83 n82 sn82 0 NCH W=2u L=0.2u
MNS82 sn82 vn 0 0 NCH W=2u L=0.5u
C82 n83 0 10f
MPS83 sp83 vp vdd vdd PCH W=5u L=0.5u
MP183 n84 n83 sp83 vdd PCH W=5u L=0.2u
MN183 n84 n83 sn83 0 NCH W=2u L=0.2u
MNS83 sn83 vn 0 0 NCH W=2u L=0.5u
C83 n84 0 10f
MPS84 sp84 vp vdd vdd PCH W=5u L=0.5u
MP184 n85 n84 sp84 vdd PCH W=5u L=0.2u
MN184 n85 n84 sn84 0 NCH W=2u L=0.2u
MNS84 sn84 vn 0 0 NCH W=2u L=0.5u
C84 n85 0 10f
MPS85 sp85 vp vdd vdd PCH W=5u L=0.5u
MP185 n86 n85 sp85 vdd PCH W=5u L=0.2u
MN185 n86 n85 sn85 0 NCH W=2u L=0.2u
MNS85 sn85 vn 0 0 NCH W=2u L=0.5u
C85 n86 0 10f
MPS86 sp86 vp vdd vdd PCH W=5u L=0.5u
MP186 n87 n86 sp86 vdd PCH W=5u L=0.2u
MN186 n87 n86 sn86 0 NCH W=2u L=0.2u
MNS86 sn86 vn 0 0 NCH W=2u L=0.5u
C86 n87 0 10f
MPS87 sp87 vp vdd vdd PCH W=5u L=0.5u
MP187 n88 n87 sp87 vdd PCH W=5u L=0.2u
MN187 n88 n87 sn87 0 NCH W=2u L=0.2u
MNS87 sn87 vn 0 0 NCH W=2u L=0.5u
C87 n88 0 10f
MPS88 sp88 vp vdd vdd PCH W=5u L=0.5u
MP188 n89 n88 sp88 vdd PCH W=5u L=0.2u
MN188 n89 n88 sn88 0 NCH W=2u L=0.2u
MNS88 sn88 vn 0 0 NCH W=2u L=0.5u
C88 n89 0 10f
MPS89 sp89 vp vdd vdd PCH W=5u L=0.5u
MP189 n90 n89 sp89 vdd PCH W=5u L=0.2u
MN189 n90 n89 sn89 0 NCH W=2u L=0.2u
MNS89 sn89 vn 0 0 NCH W=2u L=0.5u
C89 n90 0 10f
MPS90 sp90 vp vdd vdd PCH W=5u L=0.5u
MP190 n91 n90 sp90 vdd PCH W=5u L=0.2u
MN190 n91 n90 sn90 0 NCH W=2u L=0.2u
MNS90 sn90 vn 0 0 NCH W=2u L=0.5u
C90 n91 0 10f
MPS91 sp91 vp vdd vdd PCH W=5u L=0.5u
MP191 n92 n91 sp91 vdd PCH W=5u L=0.2u
MN191 n92 n91 sn91 0 NCH W=2u L=0.2u
MNS91 sn91 vn 0 0 NCH W=2u L=0.5u
C91 n92 0 10f
MPS92 sp92 vp vdd vdd PCH W=5u L=0.5u
MP192 n93 n92 sp92 vdd PCH W=5u L=0.2u
MN192 n93 n92 sn92 0 NCH W=2u L=0.2u
MNS92 sn92 vn 0 0 NCH W=2u L=0.5u
C92 n93 0 10f
MPS93 sp93 vp vdd vdd PCH W=5u L=0.5u
MP193 n94 n93 sp93 vdd PCH W=5u L=0.2u
MN193 n94 n93 sn93 0 NCH W=2u L=0.2u
MNS93 sn93 vn 0 0 NCH W=2u L=0.5u
C93 n94 0 10f
MPS94 sp94 vp vdd vdd PCH W=5u L=0.5u
MP194 n95 n94 sp94 vdd PCH W=5u L=0.2u
MN194 n95 n94 sn94 0 NCH W=2u L=0.2u
MNS94 sn94 vn 0 0 NCH W=2u L=0.5u
C94 n95 0 10f
MPS95 sp95 vp vdd vdd PCH W=5u L=0.5u
MP195 n96 n95 sp95 vdd PCH W=5u L=0.2u
MN195 n96 n95 sn95 0 NCH W=2u L=0.2u
MNS95 sn95 vn 0 0 NCH W=2u L=0.5u
C95 n96 0 10f
MPS96 sp96 vp vdd vdd PCH W=5u L=0.5u
MP196 n97 n96 sp96 vdd PCH W=5u L=0.2u
MN196 n97 n96 sn96 0 NCH W=2u L=0.2u
MNS96 sn96 vn 0 0 NCH W=2u L=0.5u
C96 n97 0 10f
MPS97 sp97 vp vdd vdd PCH W=5u L=0.5u
MP197 n98 n97 sp97 vdd PCH W=5u L=0.2u
MN197 n98 n97 sn97 0 NCH W=2u L=0.2u
MNS97 sn97 vn 0 0 NCH W=2u L=0.5u
C97 n98 0 10f
MPS98 sp98 vp vdd vdd PCH W=5u L=0.5u
MP198 n0 n98 sp98 vdd PCH W=5u L=0.2u
MN198 n0 n98 sn98 0 NCH W=2u L=0.2u
MNS98 sn98 vn 0 0 NCH W=2u L=0.5u
C98 n0 0 10f
.model NCH NMOS(LEVEL=1 VTO=0.4 KP=200u LAMBDA=0.05)
.model PCH PMOS(LEVEL=1 VTO=-0.4 KP=80u LAMBDA=0.05)
.ic v(n0)=0
.tran 20p 20n
.end
