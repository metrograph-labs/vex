"use strict";
const F = R.F;
const opts_ = R.opts;
const keys_ = R.keys;
const has_ = R.has;
const raise_ = R.raise;
const err_ = R.err;
const table_ = R.table;
const result_ = R.result;
const frozen_ = R.frozen;
const step_ = R.step;
const addr_ = R.addr;
const args_ = R.args;
const rec_ = R.rec;
const k26 = K[26];
const k27 = K[27];
const k1 = K[1];
const k2 = K[2];
const k6 = K[6];
const k11 = K[11];
const k14 = K[14];
const k15 = K[15];
const k17 = K[17];
const k19 = K[19];
const k21 = K[21];
const k28 = K[28];
const k39 = K[39];
const mo3 = R.memo();
const a15 = R.axis(k15);
const mo0 = R.memo();
const a21 = R.axis(k21);
const mo1 = R.memo();
const mo2 = R.memo();
const mo4 = R.memo();
function m0(l0) {
  let l95, l96, l98, l99, l100, l101, l102, l103, l104;
  l104 = false;
  l96 = (opts_(k26) === true);
  l98 = 0;
  l99 = l0.records;
  L13: {
    l100 = keys_(l0);
    L14: for (l101 = 0; l101 < l100.length; l101++) {
      l102 = l100[l101];
      l103 = (l99 !== undefined ? l99[l101] : l0.get(l102));
      if (!((l103 !== undefined && l103 !== null))) { if (l96) break L13; continue L14; } // a record
      if (!((typeof l103 === "object" || typeof l103 === "function"))) { if (l96) break L13; continue L14; } // an object
      l103 = l103[k27];
      if (!((l103 !== undefined && l103 !== null))) { if (l96) break L13; continue L14; } // a field
      l98 = (l98 + 1);
    }
    l95 = l98;
    l104 = true;
  }
  return mo3.put(l0, [], l95, l104);
}
return function vex(l0, l1, l2, l3) {
  let l4, l5, l6, l7, l8, l9, l10, l11, l12, l13, l14, l15, l16, l17, l18, l19, l20, l21, l22, l23, l24, l25, l26, l27, l28, l29, l30, l31, l32, l33, l34, l35, l36, l37, l38, l39, l40, l41, l42, l43, l44, l45, l46, l47, l48, l49, l50, l51, l52, l53, l54, l55, l56, l57, l58, l59, l60, l61, l62, l63, l64, l65, l66, l67, l68, l69, l70, l71, l72, l73, l74, l75, l76, l77, l78, l79, l80, l81, l82, l83, l84, l85, l86, l87, l88, l89, l90, l91, l92, l93, l94, l97, l105, l106, l107, l108, l109, l110, l111, l112, l113, l114, l115, l116, l117, l118, l119, l120, l121, l122, l123, l124, l125, l126, l127, l128, l129, l130, l131, l132, l133, l134, l135, l136, l137, l138, l139, l140, l141, l142, l143, l144, l145, l146, l147, l148, l149, l150, l151, l152, l153, l154, l155, l156, l157, l158, l159, l160, l161, l162, l163, l164, l165, l166, l167, l168, l169, l170, l171, l172, l173, l174, l175, l176, l177, l178, l179, l180, l181, l182, l183, l184, l185, l186, l187, l188, l189, l190, l191, l192, l193, l194, l195, l196, l197, l198;
  try {
    if (!(has_(l0, l1))) return raise_(err_(K[0], l1, l1)); // the origin is a key of the space
    L33: {
      l5 = (opts_(k1) === true);
      l7 = 0;
      l6 = 0;
      l8 = table_(l3, k2);
      L0: {
        if (!((l8 !== F))) { l4 = err_(K[3], l1, l1); break L0; } // a table
        l9 = l8.records;
        l10 = keys_(l8);
        L1: for (l11 = 0; l11 < l10.length; l11++) {
          l12 = l10[l11];
          l13 = (l9 !== undefined ? l9[l11] : l8.get(l12));
          if (!((l13 !== undefined && l13 !== null))) { if (l5) { l4 = err_(K[4], l12, l12, l12); break L0; } continue L1; } // a record
          if (!((typeof l13 === "object" || typeof l13 === "function"))) { if (l5) { l4 = err_(K[5], l12, l12, l12); break L0; } continue L1; } // an object
          l13 = l13[k6];
          if (!((l13 !== undefined && l13 !== null))) { if (l5) { l4 = err_(K[7], l12, l12, l12); break L0; } continue L1; } // a field
          if (!((typeof l13 === "boolean"))) { if (l5) { l4 = err_(K[8], l12, l12, l13); break L0; } continue L1; } // a boolean
          if ((!l13)) {
            continue;
          }
          l14 = (l9 !== undefined ? l9[l11] : l8.get(l12));
          if (!((l14 !== undefined && l14 !== null))) { if (l5) { l4 = err_(K[9], l12, l12, l12); break L0; } continue L1; } // a record
          if (!((typeof l14 === "object" || typeof l14 === "function"))) { if (l5) { l4 = err_(K[10], l12, l12, l12); break L0; } continue L1; } // an object
          l14 = l14[k11];
          if (!((l14 !== undefined && l14 !== null))) { if (l5) { l4 = err_(K[12], l12, l12, l12); break L0; } continue L1; } // a field
          if (!((typeof l14 === "number"))) return F; // a number
          l6 = (l6 + l14);
          l7 = (l7 + 1);
        }
        l15 = result_(l6);
        if (!((l15 !== F))) { l4 = err_(K[13], l1, l1); break L0; } // a finite sum
        l18 = 0;
        l17 = [];
        l19 = l0.records;
        l20 = keys_(l0);
        L2: for (l21 = 0; l21 < l20.length; l21++) {
          l22 = l20[l21];
          if ((l22 === l1)) {
            continue;
          }
          l23 = (l19 !== undefined ? l19[l21] : l0.get(l22));
          if (!((l23 !== undefined && l23 !== null))) continue L2; // a record
          if (!((typeof l23 === "object" || typeof l23 === "function"))) continue L2; // an object
          l23 = l23[k11];
          if (!((l23 !== undefined && l23 !== null))) continue L2; // a field
          l17.push(l22);
        }
        l24 = frozen_(l17);
        if (!((typeof k14 === "string"))) return F; // an op name
        l27 = 0;
        l28 = a15(l0, l1, l1);
        if (!((l28 !== F))) { l25 = err_(K[16], l1, l1, l0, l1); break L0; } // the targets of an axis
        l29 = l28.idx;
        l30 = l0.records;
        l31 = l28.keys;
        L3: for (l32 = 0; l32 < l31.length; l32++) {
          l33 = l31[l32];
          l34 = (l30 !== undefined ? l30[l29[l32]] : l0.get(l33));
          if (!((l34 !== undefined && l34 !== null))) continue L3; // a record
          if (!((typeof l34 === "object" || typeof l34 === "function"))) continue L3; // an object
          l34 = l34[k17];
          if (!((l34 !== undefined && l34 !== null))) continue L3; // a field
          if ((l27 === 0)) {
            l26 = l34;
          } else {
            l35 = step_(k14, l26, l34);
            if (!((l35 !== F))) { l25 = err_(K[18], l1, l1, k14); break L0; } // a step of reduce
            l26 = l35;
          }
          l27 = (l27 + 1);
        }
        if (!((l27 !== 0))) return F; // a list that is not empty
        l37 = mo0.get(l0, []);
        if ((!(l37 !== undefined && l37 !== null))) {
          l46 = false;
          l40 = 0;
          l39 = false;
          l41 = l0.records;
          L4: {
            l42 = keys_(l0);
            L5: for (l43 = 0; l43 < l42.length; l43++) {
              l44 = l42[l43];
              l45 = (l41 !== undefined ? l41[l43] : l0.get(l44));
              if (!((l45 !== undefined && l45 !== null))) continue L5; // a record
              if (!((typeof l45 === "object" || typeof l45 === "function"))) continue L5; // an object
              l45 = l45[k19];
              if (!((l45 !== undefined && l45 !== null))) continue L5; // a field
              if (!((typeof l45 === "boolean"))) break L4; // a boolean
              l39 = (l39 || l45);
            }
            l38 = (!l39);
            l46 = true;
          }
          l37 = mo0.put(l0, [], l38, l46);
        }
        if ((!l37.ok)) {
          l48 = 0;
          l47 = false;
          l49 = l0.records;
          l50 = keys_(l0);
          L6: for (l51 = 0; l51 < l50.length; l51++) {
            l52 = l50[l51];
            l53 = (l49 !== undefined ? l49[l51] : l0.get(l52));
            if (!((l53 !== undefined && l53 !== null))) continue L6; // a record
            if (!((typeof l53 === "object" || typeof l53 === "function"))) continue L6; // an object
            l53 = l53[k19];
            if (!((l53 !== undefined && l53 !== null))) continue L6; // a field
            if (!((typeof l53 === "boolean"))) { l36 = err_(K[20], l1, l1, l53); break L0; } // a boolean
            l47 = (l47 || l53);
          }
          if (!(l37.ok)) return F; // a value of the memo
        }
        l54 = l37.v;
        l57 = 0;
        l56 = 0;
        l58 = a21(l0, l1, l1);
        if (!((l58 !== F))) { l55 = err_(K[22], l1, l1, l0, l1); break L0; } // the targets of an axis
        l59 = l58.idx;
        l60 = l0.records;
        l61 = l58.keys;
        L7: for (l62 = 0; l62 < l61.length; l62++) {
          l63 = l61[l62];
          l64 = (l60 !== undefined ? l60[l59[l62]] : l0.get(l63));
          if (!((l64 !== undefined && l64 !== null))) continue L7; // a record
          if (!((typeof l64 === "object" || typeof l64 === "function"))) continue L7; // an object
          l64 = l64[k11];
          if (!((l64 !== undefined && l64 !== null))) continue L7; // a field
          if (!((typeof l64 === "number"))) { l55 = err_(K[23], l1, l1, l64); break L0; } // a number
          l56 = (l56 + l64);
          l57 = (l57 + 1);
        }
        if (!((l57 !== 0))) { l55 = err_(K[24], l1, l1); break L0; } // a list that is not empty
        l65 = result_((l56 / l57));
        if (!((l65 !== F))) { l55 = err_(K[25], l1, l1); break L0; } // a finite mean
        l67 = mo1.get(l0, []);
        if ((!(l67 !== undefined && l67 !== null))) {
          l76 = false;
          l70 = 0;
          l71 = l0.records;
          l72 = keys_(l0);
          L9: for (l73 = 0; l73 < l72.length; l73++) {
            l74 = l72[l73];
            l75 = (l71 !== undefined ? l71[l73] : l0.get(l74));
            if (!((l75 !== undefined && l75 !== null))) continue L9; // a record
            if (!((typeof l75 === "object" || typeof l75 === "function"))) continue L9; // an object
            l75 = l75[k11];
            if (!((l75 !== undefined && l75 !== null))) continue L9; // a field
            l70 = (l70 + 1);
          }
          l68 = l70;
          l76 = true;
          l67 = mo1.put(l0, [], l68, l76);
        }
        if ((!l67.ok)) {
          l78 = 0;
          l79 = l0.records;
          l80 = keys_(l0);
          L10: for (l81 = 0; l81 < l80.length; l81++) {
            l82 = l80[l81];
            l83 = (l79 !== undefined ? l79[l81] : l0.get(l82));
            if (!((l83 !== undefined && l83 !== null))) continue L10; // a record
            if (!((typeof l83 === "object" || typeof l83 === "function"))) continue L10; // an object
            l83 = l83[k11];
            if (!((l83 !== undefined && l83 !== null))) continue L10; // a field
            l78 = (l78 + 1);
          }
          if (!(l67.ok)) return F; // a value of the memo
        }
        l84 = l67.v;
        l86 = mo2.get(l0, []);
        if ((!(l86 !== undefined && l86 !== null))) {
          l107 = false;
          l89 = 0;
          l90 = l0.records;
          l91 = keys_(l0);
          L12: for (l92 = 0; l92 < l91.length; l92++) {
            l93 = l91[l92];
            l105 = mo3.get(l0, []);
            if ((!(l105 !== undefined && l105 !== null))) {
              l105 = m0(l0);
              if (!((l105 !== F))) return F; // a function of a node
            }
            if (!(l105.ok)) continue L12; // a value of the memo
            l106 = l105.v;
            l89 = (l89 + 1);
          }
          l87 = l89;
          l107 = true;
          l86 = mo2.put(l0, [], l87, l107);
        }
        if ((!l86.ok)) {
          l109 = 0;
          l110 = l0.records;
          l111 = keys_(l0);
          L15: for (l112 = 0; l112 < l111.length; l112++) {
            l113 = l111[l112];
            l114 = mo3.get(l0, []);
            if ((!(l114 !== undefined && l114 !== null))) {
              l114 = m0(l0);
              if (!((l114 !== F))) return F; // a function of a node
            }
            if (!(l114.ok)) continue L15; // a value of the memo
            l115 = l114.v;
            l109 = (l109 + 1);
          }
          if (!(l86.ok)) return F; // a value of the memo
        }
        l116 = l86.v;
        l118 = mo4.get(l0, []);
        if ((!(l118 !== undefined && l118 !== null))) {
          l128 = false;
          l121 = 0;
          l122 = addr_(l0, l1, l1, k28);
          L16: {
            if (!((l122 !== F))) break L16; // an address
            l123 = l0.records;
            l124 = keys_(l0);
            L17: for (l125 = 0; l125 < l124.length; l125++) {
              l126 = l124[l125];
              if ((l126 === l122)) {
                continue;
              }
              l127 = (l123 !== undefined ? l123[l125] : l0.get(l126));
              if (!((l127 !== undefined && l127 !== null))) continue L17; // a record
              if (!((typeof l127 === "object" || typeof l127 === "function"))) continue L17; // an object
              l127 = l127[k11];
              if (!((l127 !== undefined && l127 !== null))) continue L17; // a field
              l121 = (l121 + 1);
            }
            l119 = l121;
            l128 = true;
          }
          l118 = mo4.put(l0, [], l119, l128);
        }
        if ((!l118.ok)) {
          l130 = 0;
          l131 = addr_(l0, l1, l1, k28);
          if (!((l131 !== F))) { l117 = err_(K[29], l1, l1, l0); break L0; } // an address
          l132 = l0.records;
          l133 = keys_(l0);
          L18: for (l134 = 0; l134 < l133.length; l134++) {
            l135 = l133[l134];
            if ((l135 === l131)) {
              continue;
            }
            l136 = (l132 !== undefined ? l132[l134] : l0.get(l135));
            if (!((l136 !== undefined && l136 !== null))) continue L18; // a record
            if (!((typeof l136 === "object" || typeof l136 === "function"))) continue L18; // an object
            l136 = l136[k11];
            if (!((l136 !== undefined && l136 !== null))) continue L18; // a field
            l130 = (l130 + 1);
          }
          if (!(l118.ok)) return F; // a value of the memo
        }
        l137 = l118.v;
        break L33;
      }
      if (((((((((l4 !== undefined && l4 !== null) || (l16 !== undefined && l16 !== null)) || (l25 !== undefined && l25 !== null)) || (l36 !== undefined && l36 !== null)) || (l55 !== undefined && l55 !== null)) || (l66 !== undefined && l66 !== null)) || (l85 !== undefined && l85 !== null)) || (l117 !== undefined && l117 !== null))) {
        l138 = (l4 !== undefined && l4 !== null);
        if (l138) {
          l140 = 0;
          l139 = [];
          l141 = l0.records;
          l142 = keys_(l0);
          L20: for (l143 = 0; l143 < l142.length; l143++) {
            l144 = l142[l143];
            if ((l144 === l1)) {
              continue;
            }
            l145 = (l141 !== undefined ? l141[l143] : l0.get(l144));
            if (!((l145 !== undefined && l145 !== null))) continue L20; // a record
            if (!((typeof l145 === "object" || typeof l145 === "function"))) continue L20; // an object
            l145 = l145[k11];
            if (!((l145 !== undefined && l145 !== null))) continue L20; // a field
            l139.push(l144);
          }
          l146 = frozen_(l139);
        }
        l138 = (l138 || (l16 !== undefined && l16 !== null));
        if (l138) {
          if (!((typeof k14 === "string"))) return F; // an op name
          l148 = 0;
          l149 = a15(l0, l1, l1);
          L21: {
            if (!((l149 !== F))) { l25 = err_(K[30], l1, l1, l0, l1); break L21; } // the targets of an axis
            l150 = l149.idx;
            l151 = l0.records;
            l152 = l149.keys;
            L22: for (l153 = 0; l153 < l152.length; l153++) {
              l154 = l152[l153];
              l155 = (l151 !== undefined ? l151[l150[l153]] : l0.get(l154));
              if (!((l155 !== undefined && l155 !== null))) continue L22; // a record
              if (!((typeof l155 === "object" || typeof l155 === "function"))) continue L22; // an object
              l155 = l155[k17];
              if (!((l155 !== undefined && l155 !== null))) continue L22; // a field
              if ((l148 === 0)) {
                l147 = l155;
              } else {
                l156 = step_(k14, l147, l155);
                if (!((l156 !== F))) { l25 = err_(K[31], l1, l1, k14); break L21; } // a step of reduce
                l147 = l156;
              }
              l148 = (l148 + 1);
            }
            if (!((l148 !== 0))) return F; // a list that is not empty
          }
        }
        l138 = (l138 || (l25 !== undefined && l25 !== null));
        if (l138) {
          l158 = 0;
          l157 = false;
          l159 = l0.records;
          L23: {
            l160 = keys_(l0);
            L24: for (l161 = 0; l161 < l160.length; l161++) {
              l162 = l160[l161];
              l163 = (l159 !== undefined ? l159[l161] : l0.get(l162));
              if (!((l163 !== undefined && l163 !== null))) continue L24; // a record
              if (!((typeof l163 === "object" || typeof l163 === "function"))) continue L24; // an object
              l163 = l163[k19];
              if (!((l163 !== undefined && l163 !== null))) continue L24; // a field
              if (!((typeof l163 === "boolean"))) { l36 = err_(K[32], l1, l1, l163); break L23; } // a boolean
              l157 = (l157 || l163);
            }
          }
        }
        l138 = (l138 || (l36 !== undefined && l36 !== null));
        if (l138) {
          l165 = 0;
          l164 = 0;
          l166 = a21(l0, l1, l1);
          L25: {
            if (!((l166 !== F))) { l55 = err_(K[33], l1, l1, l0, l1); break L25; } // the targets of an axis
            l167 = l166.idx;
            l168 = l0.records;
            l169 = l166.keys;
            L26: for (l170 = 0; l170 < l169.length; l170++) {
              l171 = l169[l170];
              l172 = (l168 !== undefined ? l168[l167[l170]] : l0.get(l171));
              if (!((l172 !== undefined && l172 !== null))) continue L26; // a record
              if (!((typeof l172 === "object" || typeof l172 === "function"))) continue L26; // an object
              l172 = l172[k11];
              if (!((l172 !== undefined && l172 !== null))) continue L26; // a field
              if (!((typeof l172 === "number"))) { l55 = err_(K[34], l1, l1, l172); break L25; } // a number
              l164 = (l164 + l172);
              l165 = (l165 + 1);
            }
            if (!((l165 !== 0))) { l55 = err_(K[35], l1, l1); break L25; } // a list that is not empty
            l173 = result_((l164 / l165));
            if (!((l173 !== F))) { l55 = err_(K[36], l1, l1); break L25; } // a finite mean
          }
        }
        l138 = (l138 || (l55 !== undefined && l55 !== null));
        if (l138) {
          l175 = 0;
          l176 = l0.records;
          l177 = keys_(l0);
          L28: for (l178 = 0; l178 < l177.length; l178++) {
            l179 = l177[l178];
            l180 = (l176 !== undefined ? l176[l178] : l0.get(l179));
            if (!((l180 !== undefined && l180 !== null))) continue L28; // a record
            if (!((typeof l180 === "object" || typeof l180 === "function"))) continue L28; // an object
            l180 = l180[k11];
            if (!((l180 !== undefined && l180 !== null))) continue L28; // a field
            l175 = (l175 + 1);
          }
        }
        l138 = (l138 || (l66 !== undefined && l66 !== null));
        if (l138) {
          l182 = 0;
          l183 = l0.records;
          l184 = keys_(l0);
          L30: for (l185 = 0; l185 < l184.length; l185++) {
            l186 = l184[l185];
            l187 = mo3.get(l0, []);
            if ((!(l187 !== undefined && l187 !== null))) {
              l187 = m0(l0);
              if (!((l187 !== F))) return F; // a function of a node
            }
            if (!(l187.ok)) continue L30; // a value of the memo
            l188 = l187.v;
            l182 = (l182 + 1);
          }
        }
        l138 = (l138 || (l85 !== undefined && l85 !== null));
        if (l138) {
          l190 = 0;
          l191 = addr_(l0, l1, l1, k28);
          L31: {
            if (!((l191 !== F))) { l117 = err_(K[37], l1, l1, l0); break L31; } // an address
            l192 = l0.records;
            l193 = keys_(l0);
            L32: for (l194 = 0; l194 < l193.length; l194++) {
              l195 = l193[l194];
              if ((l195 === l191)) {
                continue;
              }
              l196 = (l192 !== undefined ? l192[l194] : l0.get(l195));
              if (!((l196 !== undefined && l196 !== null))) continue L32; // a record
              if (!((typeof l196 === "object" || typeof l196 === "function"))) continue L32; // an object
              l196 = l196[k11];
              if (!((l196 !== undefined && l196 !== null))) continue L32; // a field
              l190 = (l190 + 1);
            }
          }
        }
        l197 = args_(K[38], l1, l1, [l4, l16, l25, l36, l55, l66, l85, l117]);
        l4 = undefined;
        l16 = undefined;
        l25 = undefined;
        l36 = undefined;
        l55 = undefined;
        l66 = undefined;
        l85 = undefined;
        l117 = undefined;
        return raise_(l197);
      }
    }
    l198 = rec_(k39, [l15, l24, l26, l54, l65, l84, l116, l137]);
    return l198;
  } catch {
    return F;
  }
};
