/**
 * FCUReportDownload.jsx
 * Report download (PDF / Word) for the FCU Duct-Borne Noise Assessment.
 * Layout follows the DG-SARIA acoustic report (banner, info block, SWL chart,
 * per-path octave-band tables, combination table, NC curve).
 * All numbers come from the FCU input form state (same equations as FCUInputForm);
 * project details come from the project sheet (`project` prop) — nothing is typed here.
 */
import { useState, useMemo } from "react";
import { Loader2, FileText, File as FileIcon, Download } from "lucide-react";

// ─── CONSTANTS & CALCULATIONS (copied verbatim from FCUInputForm) ───

const BANDS     = [63, 125, 250, 500, 1000, 2000, 4000, 8000];
const BAND_KEYS = ["hz63","hz125","hz250","hz500","hz1000","hz2000","hz4000","hz8000"];

const A_WEIGHT_STD     = [-26.2,-16.1,-8.6,-3.2,0,1.2,1.0,-1.1];
const A_WEIGHT_DISPLAY = [26.2,16.1,8.6,3.2,0,-1.2,-1.0,1.1];
const ENV_CF           = [-4,-2,-1,0,0,0,0,0];

const LINED_DEFAULT = {
  A: [0.04, 0.04, 0.19, 0.35, 0.56, 0.69, 0.72, 0.72],  // ASHRAE 2015 HVAC Applications Table 48-14
  B: [1.959, 1.41, 0.824, 0.5, 0.695, 0.802, 0.451, 0.219],
  C: [0.917, 0.941, 1.079, 1.087, 0, 0, 0, 0],
};

const ELBOW_WIDTH_BREAKS = [200, 400, 800];
const ELBOW_UNLINED_TBL = [
  [0,0,0,1,5,8,4,3],
  [0,1,5,5,8,4,3,3],
  [0,5,5,8,4,3,3,3],
  [1,5,8,4,3,3,3,3],
];
const ELBOW_LINED_TBL = [
  [0,0,0,1,6,11,10,10],
  [0,1,6,6,11,10,10,10],
  [0,6,6,11,10,10,10,10],
  [1,6,11,10,10,10,10,10],
];

const FLEX_TABLE=[
  {w:150,il:[2.0,3.0,4.0,8.0,10.0,10.0,7.0,7.0]},
  {w:160,il:[2.0,3.0,4.0,8.0,10.0,10.0,7.0,7.0]},
  {w:200,il:[2.0,3.0,5.0,8.0, 9.0, 8.0,6.0,6.0]},
  {w:250,il:[2.0,3.0,6.0,8.0, 9.0, 9.0,5.0,5.0]},
  {w:300,il:[2.0,2.0,5.0,8.0, 9.0, 8.0,5.0,5.0]},
];

const FALSE_CEILING={
  "12.5mm Gypsum Board":                    [-18,-21,-25,-25,-27,-27,-28,-28],
  "12.5mm Gypsum Board (transition)":       [-18,-21,-25,-25,-27,-27,-28,-28],
  "12.5mm RG Plasterboard + 25mm absorber": [-18,-22,-27,-28,-31,-32,-33,-33],
  "9mm Plasterboard":                       [-14,-17,-21,-23,-26,-27,-28,-28],
  "15mm Gypsum Board":                      [-20,-23,-27,-28,-30,-30,-31,-31],
};

const NC_ROWS=[
  {nc:15, left:[47,36,29,22,17,14,12,11]},
  {nc:20, left:[51,40,33,26,22,19,17,16]},
  {nc:25, left:[54,44,37,31,27,24,22,21]},
  {nc:30, left:[57,48,41,35,31,29,28,27]},
  {nc:35, left:[60,52,45,40,36,34,33,32]},
  {nc:40, left:[64,56,50,45,41,39,38,37]},
  {nc:45, left:[67,60,54,49,46,44,43,42]},
  {nc:50, left:[71,64,58,54,51,49,48,47]},
  {nc:55, left:[74,67,62,58,56,54,53,52]},
  {nc:60, left:[77,71,67,63,61,59,58,57]},
  {nc:65, left:[80,75,71,68,66,64,63,62]},
];

const ERL_TABLE={
  "NC-15":[47.0,36.0,29.0,22.0,17.0,14.0,12.0,11.0],
  "NC-18":[50.2,39.2,32.2,25.2,21.0,18.0,16.0,15.0],
  "NC-20":[51.0,40.0,33.0,26.0,22.0,19.0,17.0,16.0],
  "NC-25":[54.0,44.0,37.0,31.0,27.0,24.0,22.0,21.0],
  "NC-30":[57.0,48.0,41.0,35.0,31.0,29.0,28.0,27.0],
  "NC-35":[60.0,52.0,45.0,40.0,36.0,34.0,33.0,32.0],
  "NC-40":[64.0,56.0,50.0,45.0,41.0,39.0,38.0,37.0],
};
function getERL(ncRating){ return ERL_TABLE[ncRating]||ERL_TABLE["NC-18"]; }
// ERL Case 2 (NC Sheet Method):
// Returns the NC criterion Lp values directly.
// These are log-combined with the path Lp total:
//   Final_Lp = 10*log10(10^(PathLp/10) + 10^(NC_criterion/10))
// This matches the Excel "End Reflection Factor" row exactly.
function calcERLNC(ncRating){
  return ERL_TABLE[ncRating]||ERL_TABLE["NC-18"];
}

// ERL Case 1 (DG Method): acoustic end-reflection loss from duct opening dimensions
// Formula: ERL = 10·log10[1 + (a1·c0 / (π·f·D))²] × −1   (negative dB)
// Applied as linear addition to path total (same as other IL terms).
// D = sqrt(4·Area/π) in ft, a1 = 0.7, c0 = 1125.33 ft/s
function calcERLAcoustic(w_mm, h_mm){
  const W_ft=(w_mm||0)/304.8, H_ft=(h_mm||0)/304.8;
  if(!W_ft||!H_ft) return ZERO8();
  const A_ft2=W_ft*H_ft;
  const D_ft=Math.sqrt(4*A_ft2/Math.PI);
  const c0=1125.33, a1=0.7;
  return BANDS.map(f=>{
    if(f<=0||D_ft<=0) return 0;
    const term=(a1*c0)/(Math.PI*f*D_ft);
    return r2(10*Math.log10(1+term*term)*-1);
  });
}
// Apply ERL to a path:
// Case 1 (acoustic): linear addition (erl values are negative dB)
// Case 2 (NC):       log-combine path Lp with NC criterion Lp array
function applyERL(preTotalLpArr, erlOn, erlCase, erlW, erlH, erlNC){
  if(!erlOn) return preTotalLpArr;
  if(erlCase==="case1"){
    const erl=calcERLAcoustic(erlW,erlH);
    return preTotalLpArr.map((v,i)=>r1(v+erl[i]));
  }
  // case2: logSum(pathLp, NC_criterion)
  const nc=calcERLNC(erlNC);
  return preTotalLpArr.map((v,i)=>r1(10*Math.log10(Math.pow(10,v/10)+Math.pow(10,nc[i]/10))));
}

function getElbowRowIdx(width_mm){
  const w=Number(width_mm)||0;
  if(w<=200) return 0; if(w<=400) return 1; if(w<=800) return 2; return 3;
}
function mmToFt(mm){return (mm||0)/304.8;}
function mToFt(m){return (m||0)*3.28084;}
function r2(n){return Math.round(n*100)/100;}
function r1(n){return Math.round(n*10)/10;}
const ZERO8=()=>BANDS.map(()=>0);
const emptyCoeffA=()=>({hz63:0,hz125:0,hz250:0,hz500:0,hz1000:0,hz2000:0,hz4000:0,hz8000:0});

function computeNonAWeighted(arr){ return arr.map((v,i)=>r1((v||0)-A_WEIGHT_STD[i])); }

function calcLinedIL(w_mm,h_mm,len_m,thickness_in,coeffAOverride){
  const W=mmToFt(w_mm),H=mmToFt(h_mm),L=mToFt(len_m),t=Number(thickness_in)||1;
  if(!W||!H||!L) return ZERO8();
  const P=2*(W+H),S=W*H,PS=P/S;
  return BANDS.map((_,i)=>{
    const k=BAND_KEYS[i];
    const A=(coeffAOverride&&Number(coeffAOverride[k])!==0)?Number(coeffAOverride[k]):LINED_DEFAULT.A[i];
    const B=LINED_DEFAULT.B[i],C=LINED_DEFAULT.C[i],tC=C!==0?Math.pow(t,C):1;
    return r2(-A*Math.pow(PS,B)*tC*L);
  });
}
function calcUnlinedIL(w_mm,h_mm,len_m){
  const W=mmToFt(w_mm),H=mmToFt(h_mm),L=mToFt(len_m);
  if(!W||!H||!L) return ZERO8();
  const P=2*(W+H),S=W*H,PS=P/S;
  return BANDS.map(f=>{
    const il=PS>=3?-17.0*Math.pow(PS,-0.25)*Math.pow(f,-0.85)*L:-1.64*Math.pow(PS,0.73)*Math.pow(f,-0.58)*L;
    return r2(il);
  });
}
function calcElbowIL(width_mm,numElbows,lined){
  const n=Number(numElbows)||0; if(n<=0) return ZERO8();
  const ri=getElbowRowIdx(width_mm),tbl=lined?ELBOW_LINED_TBL:ELBOW_UNLINED_TBL;
  return tbl[ri].map(v=>r2(-v*n));
}
function calcBranchIL(bW,bH,upW,upH){
  const Ab=mmToFt(bW)*mmToFt(bH),Au=mmToFt(upW)*mmToFt(upH);
  if(Ab<=0||Au<=0) return 0;
  return r2(10*Math.log10(Ab/(Au+Ab)));
}
function getFlexPerMetre(w_mm){
  const w=Number(w_mm)||200; let best=FLEX_TABLE[0],minD=Math.abs(w-best.w);
  for(const r of FLEX_TABLE){const d=Math.abs(w-r.w);if(d<minD){minD=d;best=r;}} return best.il;
}
function calcFlexIL(w_mm,len_m){ return getFlexPerMetre(w_mm).map(v=>r2(-v*Number(len_m||0))); }
function calcSchultz(len,wid,hei,dist){
  const V=Number(len)*Number(wid)*Number(hei),r=Math.max(0.01,Number(dist)||1.5);
  if(V<=0) return ZERO8();
  return BANDS.map(f=>r2(-10*Math.log10(r)-5*Math.log10(V)-3*Math.log10(f)+12));
}
function calcDistEff(dist,Q=2){
  const r=Math.max(0.01,Number(dist)||1);
  return r2(10*Math.log10(Number(Q)/(4*Math.PI*r*r)));
}
function logSum(arrays){
  if(!arrays||!arrays.length) return ZERO8();
  return BANDS.map((_,i)=>r1(10*Math.log10(arrays.reduce((s,a)=>s+Math.pow(10,(a[i]||0)/10),0))));
}
function calcNCRating(lp){
  for(const row of NC_ROWS){ if(!lp.some((v,i)=>v>row.left[i])) return row.nc; } return ">65";
}
// SPL → SWL conversion: SWL = SPL + 20·log10(r) + 11  (hemispherical free field, Q=2)
function splToSwl(splArr, r_m){
  const r=Math.max(0.01,Number(r_m)||1);
  const corr=20*Math.log10(r)+11;
  return splArr.map(v=>r2((v||0)+corr));
}
// SWL dB (non-A) → SWL dB(A): add A-weight
function swlToSwlA(swlArr){ return swlArr.map((v,i)=>r2((v||0)+A_WEIGHT_STD[i])); }
// SWL dB(A) → SWL dB (non-A): subtract A-weight
function swlAToSwl(swlArr){ return swlArr.map((v,i)=>r2((v||0)-A_WEIGHT_STD[i])); }

function getRoomEff(mode,rL,rW,rH,rD,dD,dQ){
  if(mode==="spaceRoom") return calcSchultz(rL,rW,rH,rD);
  if(mode==="distEffect"){ const s=calcDistEff(dD,dQ); return BANDS.map(()=>s); }
  return ZERO8();
}


// ── Shared duct calc helper
function calcDuctChain(ducts){
  return ducts.map((d,idx)=>{
    const isLined=d.type==="lined",isUnlined=d.type==="unlined";
    const ductIL=isLined?calcLinedIL(d.width_mm,d.height_mm,d.length_m,d.liningThick,d.coeffA)
                :calcUnlinedIL(d.width_mm,d.height_mm,d.length_m);
    const elbowN=Number(d.elbows)||0;
    const elbowIL=elbowN>0?calcElbowIL(d.width_mm,elbowN,isLined):ZERO8();
    // Branch: only valid from duct 2 onwards; upstream = previous duct dims
    const prev=idx>0?ducts[idx-1]:null;
    const branchDB=(d.branchIncluded&&prev)?calcBranchIL(d.width_mm,d.height_mm,prev.width_mm,prev.height_mm):0;
    const totalIL=BANDS.map((_,i)=>r2(ductIL[i]+elbowIL[i]+branchDB));
    return {ductIL,elbowIL,branchDB,totalIL,d,prevDuct:prev};
  });
}


// ─── FULL FCU CALCULATION ENGINE (mirrors FCUInputForm exactly) ──────────────
function computeFCU(form){
  const isSameRoom=form.calcMode==="sameRoom";
  const isDiffRoom=form.calcMode==="diffRoom";
  const isDiffRadiated=isDiffRoom&&form.diffRoomSheet==="radiated";
  const isDiffDuct=isDiffRoom&&form.diffRoomSheet==="ductChain";

  const rawInput=BAND_KEYS.map(k=>Number(form.swlA[k])||0);
  const r_meas=form.splMeasDist||1;
  const SWL_A_arr=(()=>{
    if(form.noiseDataType==="swlA") return rawInput;
    if(form.noiseDataType==="swl")  return swlToSwlA(rawInput);
    if(form.noiseDataType==="splA") return splToSwl(rawInput,r_meas);
    if(form.noiseDataType==="spl")  return swlToSwlA(splToSwl(rawInput,r_meas));
    return rawInput;
  })();
  const SWL=computeNonAWeighted(SWL_A_arr);

  const p1_ductResults=calcDuctChain(form.p1_ducts||[]);
  const p1_allDuctIL=BANDS.map((_,i)=>p1_ductResults.reduce((s,x)=>s+x.totalIL[i],0));
  const p1_flexIL=form.p1_flexOn?calcFlexIL(form.p1_flexW,form.p1_flexLen):ZERO8();
  const p1_roomEff=getRoomEff(form.p1_roomMode,form.p1_roomLen,form.p1_roomWid,form.p1_roomHei,form.p1_roomDist,form.p1_distDist,form.p1_distQ);
  const p1_preTotalLp=SWL.map((_,i)=>r1(SWL[i]+ENV_CF[i]+p1_allDuctIL[i]+p1_flexIL[i]+p1_roomEff[i]));
  const p1_totalLp=applyERL(p1_preTotalLp,form.p1_erlOn,form.p1_erlCase,form.p1_erlW,form.p1_erlH,form.p1_erlNC);
  const p1_erl=p1_totalLp.map((v,i)=>r1(v-p1_preTotalLp[i]));
  const p1_final=p1_totalLp;

  const p2_ductResults=calcDuctChain(form.p2_ducts||[]);
  const p2_allDuctIL=BANDS.map((_,i)=>p2_ductResults.reduce((s,x)=>s+x.totalIL[i],0));
  const p2_flexIL=form.p2_flexOn?calcFlexIL(form.p2_flexW,form.p2_flexLen):ZERO8();
  const p2_grillDistEff=form.p2_grillDistOn?getRoomEff(form.p2_grillDistMode,"","","","",form.p2_grillDistDist,form.p2_grillDistQ):ZERO8();
  const p2_roomEff=getRoomEff(form.p2_roomMode,form.p2_roomLen,form.p2_roomWid,form.p2_roomHei,form.p2_roomDist,form.p2_distDist,form.p2_distQ);
  const p2_preTotalLp=SWL.map((_,i)=>r1(SWL[i]+ENV_CF[i]+p2_allDuctIL[i]+p2_flexIL[i]+p2_grillDistEff[i]+p2_roomEff[i]));
  const p2_totalLp=applyERL(p2_preTotalLp,form.p2_erlOn,form.p2_erlCase,form.p2_erlW,form.p2_erlH,form.p2_erlNC);
  const p2_erl=p2_totalLp.map((v,i)=>r1(v-p2_preTotalLp[i]));
  const p2_final=p2_totalLp;

  const p2dr_ductResults=calcDuctChain(form.p2dr_ducts||[]);
  const p2dr_allDuctIL=BANDS.map((_,i)=>p2dr_ductResults.reduce((s,x)=>s+x.totalIL[i],0));
  const p2dr_flexIL=form.p2dr_flexOn?calcFlexIL(form.p2dr_flexW,form.p2dr_flexLen):ZERO8();
  const p2dr_grillDistEff=form.p2dr_grillDistOn?getRoomEff(form.p2dr_grillDistMode,"","","","",form.p2dr_grillDistDist,form.p2dr_grillDistQ):ZERO8();
  const p2dr_roomEff=getRoomEff(form.p2dr_roomMode,form.p2dr_roomLen,form.p2dr_roomWid,form.p2dr_roomHei,form.p2dr_roomDist,form.p2dr_distDist,form.p2dr_distQ);
  const p2dr_preTotalLp=SWL.map((_,i)=>r1(SWL[i]+ENV_CF[i]+p2dr_allDuctIL[i]+p2dr_flexIL[i]+p2dr_grillDistEff[i]+p2dr_roomEff[i]));
  const p2dr_totalLp=applyERL(p2dr_preTotalLp,form.p2dr_erlOn,form.p2dr_erlCase,form.p2dr_erlW,form.p2dr_erlH,form.p2dr_erlNC);
  const p2dr_erl=p2dr_totalLp.map((v,i)=>r1(v-p2dr_preTotalLp[i]));
  const p2dr_final=p2dr_totalLp;

  const p3_ceilTL=FALSE_CEILING[form.p3_material]||FALSE_CEILING["12.5mm Gypsum Board"];
  const p3_roomEff=getRoomEff(form.p3_roomMode,form.p3_roomLen,form.p3_roomWid,form.p3_roomHei,form.p3_roomDist,form.p3_distDist,form.p3_distQ);
  const p3_totalLp=SWL.map((_,i)=>r1(SWL[i]+p3_ceilTL[i]+p3_roomEff[i]));

  const activePaths=isSameRoom
    ?[...(form.p1_on?[p1_final]:[]),...(form.p2_on?[p2_final]:[]),...(form.p3_on?[p3_totalLp]:[])]
    :isDiffRadiated?[p3_totalLp]
    :[...(form.p1_on?[p1_final]:[]),...(form.p2_on?[p2dr_final]:[])];

  const combined=activePaths.length?logSum(activePaths):null;
  const calcNC=combined?calcNCRating(combined):null;
  const ncRow=NC_ROWS.find(x=>x.nc===Number(form.requiredNC))||NC_ROWS[5];
  const addlRed=combined?combined.map((v,i)=>r1(v-ncRow.left[i])):null;

  return {SWL,SWL_A_arr,
    p1_ductResults,p1_allDuctIL,p1_flexIL,p1_roomEff,p1_preTotalLp,p1_erl,p1_totalLp,p1_final,
    p2_ductResults,p2_allDuctIL,p2_flexIL,p2_grillDistEff,p2_roomEff,p2_preTotalLp,p2_erl,p2_totalLp,p2_final,
    p2dr_ductResults,p2dr_allDuctIL,p2dr_flexIL,p2dr_grillDistEff,p2dr_roomEff,p2dr_preTotalLp,p2dr_erl,p2dr_totalLp,p2dr_final,
    p3_ceilTL,p3_roomEff,p3_totalLp,
    activePaths,combined,calcNC,ncRow,addlRed,
    isSameRoom,isDiffRadiated,isDiffDuct};
}


/* ═══════════════════════════════════════════════════════
   REPORT MODEL — every number below comes from computeFCU(form)
═══════════════════════════════════════════════════════ */
const N_BANDS = 8;
const TOTAL_COLS = 13;
const fmt = (v, neg) => {
  const n = Number(v);
  if (isNaN(n)) return "—";
  return neg ? `(${r2(Math.abs(n))})` : String(r2(n));
};
const pv = (p, ...keys) => {
  for (const k of keys) {
    const v = p && p[k];
    if (v !== undefined && v !== null && String(v).trim() !== "") return String(v);
  }
  return "—";
};
const todayStr = () => new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

function projectView(project) {
  const rev = pv(project, "revision");
  return {
    name: pv(project, "name", "projectName"),
    client: pv(project, "clientName", "client"),
    contractor: pv(project, "contractorName", "contractor"),
    location: pv(project, "location"),
    preparedBy: pv(project, "preparedBy"),
    checkedBy: pv(project, "checkedBy"),
    revision: rev === "—" ? "00" : rev,
    date: todayStr(),
  };
}

const NOISE_LABEL = { swlA: "SWL dB(A)", swl: "SWL dB", splA: "SPL dB(A)", spl: "SPL dB" };
const FCU_TOOL = "DG-SARIA Acoustic Calculator — FCU Module";

function modeLabel(form) {
  if (form.calcMode === "sameRoom") return "Same Room";
  return form.diffRoomSheet === "radiated"
    ? "Different Room — Radiated / False Ceiling (P3)"
    : "Different Room — Duct Chain (P1 Supply + P2 Return)";
}

function ductRowsFor(results) {
  const rows = [];
  results.forEach((res, idx) => {
    const d = res.d;
    const lined = d.type === "lined";
    if (idx > 0 && d.branchIncluded) {
      rows.push({ label: `${d.label} — Branch Power Division IL`, w: d.width_mm, h: d.height_mm, l: "", vals: BANDS.map(() => res.branchDB), neg: true });
    }
    if (res.ductIL.some(v => v !== 0) || Number(d.elbows) > 0) {
      rows.push({
        label: `${d.label} — ${lined ? `Lined Duct IL (${d.liningThick} in lining)` : "Unlined Duct IL"}`,
        w: d.width_mm, h: d.height_mm, l: d.length_m, vals: res.ductIL, neg: true,
      });
    }
    if (Number(d.elbows) > 0) {
      rows.push({ label: `${d.label} — Elbow IL (${d.elbows} nos)`, w: d.width_mm, h: "", l: d.elbows, vals: res.elbowIL, neg: true });
    }
  });
  return rows;
}

function roomRow(pf, form, eff) {
  const mode = form[`${pf}roomMode`];
  if (mode === "spaceRoom") {
    return { label: `Space / Room Effect @ Receiver — Schultz (r = ${form[`${pf}roomDist`]} m, V = ${r2(form[`${pf}roomLen`] * form[`${pf}roomWid`] * form[`${pf}roomHei`])} m³)`,
      w: form[`${pf}roomWid`], h: form[`${pf}roomHei`], l: form[`${pf}roomLen`], vals: eff };
  }
  if (mode === "distEffect") {
    return { label: `Distance Effect @ Receiver — 10·Log(Q/4πr²), r = ${form[`${pf}distDist`] || 1} m, Q = ${form[`${pf}distQ`] || 2}`, vals: eff };
  }
  return null;
}

function erlRow(pf, form, erl) {
  if (!form[`${pf}erlOn`]) return null;
  if (form[`${pf}erlCase`] === "case1") {
    return { label: `End Reflection Loss (DG Method) — ${form[`${pf}erlW`]} × ${form[`${pf}erlH`]} mm`, w: form[`${pf}erlW`], h: form[`${pf}erlH`], l: "1", vals: erl, neg: true };
  }
  return { label: `End Reflection Factor — ${form[`${pf}erlNC`]} criterion (log-combined with path Lp)`, vals: erl };
}

function buildModel(form, calc) {
  const c = calc;
  const inputLabel = NOISE_LABEL[form.noiseDataType] || "SWL dB(A)";
  const isSPL = form.noiseDataType === "splA" || form.noiseDataType === "spl";
  const rawInput = BAND_KEYS.map(k => Number(form.swlA[k]) || 0);

  const inputRows = [
    { label: `${inputLabel} — per octave band (input)`, vals: rawInput },
  ];
  if (isSPL) {
    const rm = form.splMeasDist || 1;
    inputRows.push({ label: `→ Converted SWL dB(A)  [SPL → SWL: +20·Log(r)+11 = ${r2(20 * Math.log10(Math.max(0.01, rm)) + 11)} dB, r = ${rm} m]`, vals: c.SWL_A_arr, cls: "lgy" });
  }
  if (form.noiseDataType === "swl") {
    inputRows.push({ label: "→ SWL dB(A) (after A-weighting)", vals: c.SWL_A_arr, cls: "lgy" });
  }
  inputRows.push({ label: "A-Weighting Correction", vals: A_WEIGHT_DISPLAY });
  inputRows.push({ label: "Non A-Weighted SWL (dB)", vals: c.SWL, cls: "gn", bold: true });
  inputRows.push({ label: "ENV Correction Factor", vals: ENV_CF, cls: "ayl" });

  const paths = [];

  if (!c.isDiffRadiated && form.p1_on) {
    const rows = [
      { label: "SOUND POWER LEVEL (non A-weighted)", vals: c.SWL, bold: true },
      { label: "Environmental Correction Factor", vals: ENV_CF },
      ...ductRowsFor(c.p1_ductResults),
    ];
    if (form.p1_flexOn && c.p1_flexIL.some(v => v !== 0)) rows.push({ label: `Flexible Duct Insertion Loss — Ø${form.p1_flexW} mm`, w: form.p1_flexW, h: "", l: form.p1_flexLen, vals: c.p1_flexIL, neg: true });
    const rr = roomRow("p1_", form, c.p1_roomEff); if (rr) rows.push(rr);
    const er = erlRow("p1_", form, c.p1_erl); if (er) rows.push(er);
    rows.push({ label: "Total Lp @ Receiver (dB)", vals: c.p1_totalLp, cls: "ayl", bold: true });
    paths.push({ key: "P1", short: "Path 1 — Supply", title: "Path 1 — Supply Duct", rows, lp: c.p1_final });
  }

  if (c.isSameRoom && form.p2_on) {
    const rows = [
      { label: "SOUND POWER LEVEL (non A-weighted)", vals: c.SWL, bold: true },
      { label: "Environmental Correction Factor", vals: ENV_CF },
      ...ductRowsFor(c.p2_ductResults),
    ];
    if (form.p2_flexOn && c.p2_flexIL.some(v => v !== 0)) rows.push({ label: `Flexible Duct Insertion Loss (Return) — Ø${form.p2_flexW} mm`, w: form.p2_flexW, h: "", l: form.p2_flexLen, vals: c.p2_flexIL, neg: true });
    if (form.p2_grillDistOn) rows.push({ label: `Distance Effect — R/A Duct to Grill (r = ${form.p2_grillDistDist || 1} m, Q = ${form.p2_grillDistQ || 2})`, vals: c.p2_grillDistEff });
    const rr = roomRow("p2_", form, c.p2_roomEff); if (rr) rows.push(rr);
    const er = erlRow("p2_", form, c.p2_erl); if (er) rows.push(er);
    rows.push({ label: "Total Lp @ Receiver (dB)", vals: c.p2_totalLp, cls: "ayl", bold: true });
    paths.push({ key: "P2", short: "Path 2 — Return", title: "Path 2 — Return Path", rows, lp: c.p2_final });
  }

  if (c.isDiffDuct && form.p2_on) {
    const rows = [
      { label: "SOUND POWER LEVEL (non A-weighted)", vals: c.SWL, bold: true },
      { label: "Environmental Correction Factor", vals: ENV_CF },
      ...ductRowsFor(c.p2dr_ductResults),
    ];
    if (form.p2dr_flexOn && c.p2dr_flexIL.some(v => v !== 0)) rows.push({ label: `Flexible Duct Insertion Loss (Return) — Ø${form.p2dr_flexW} mm`, w: form.p2dr_flexW, h: "", l: form.p2dr_flexLen, vals: c.p2dr_flexIL, neg: true });
    if (form.p2dr_grillDistOn) rows.push({ label: `Distance Effect — R/A Duct to Grill (r = ${form.p2dr_grillDistDist || 1} m, Q = ${form.p2dr_grillDistQ || 2})`, vals: c.p2dr_grillDistEff });
    const rr = roomRow("p2dr_", form, c.p2dr_roomEff); if (rr) rows.push(rr);
    const er = erlRow("p2dr_", form, c.p2dr_erl); if (er) rows.push(er);
    rows.push({ label: "Total Lp @ Receiver (dB)", vals: c.p2dr_totalLp, cls: "ayl", bold: true });
    paths.push({ key: "P2", short: "Path 2 — Return", title: "Path 2 — Return Path (Full Duct Chain)", rows, lp: c.p2dr_final });
  }

  if ((c.isSameRoom && form.p3_on) || c.isDiffRadiated) {
    const rows = [
      { label: "SOUND POWER LEVEL (non A-weighted)", vals: c.SWL, bold: true },
      { label: `Transmission Loss — ${form.p3_material}`, vals: c.p3_ceilTL, neg: true },
    ];
    const rr = roomRow("p3_", form, c.p3_roomEff); if (rr) rows.push(rr);
    rows.push({ label: "Total Transmission Loss Lp @ Receiver (dB)", vals: c.p3_totalLp, cls: "ayl", bold: true });
    paths.push({ key: "P3", short: "Path 3 — Radiated", title: "Path 3 — Radiated Path (False Ceiling)", rows, lp: c.p3_totalLp });
  }

  const ncPass = typeof c.calcNC === "number" && c.calcNC <= Number(form.requiredNC);
  return { inputRows, paths, ncPass, inputLabel };
}

/* ═══════════════════════════════════════════════════════
   CHARTS (same look as the DG report)
═══════════════════════════════════════════════════════ */
function buildSWLBarChart(swlArr, lpArr, pathLabel) {
  const W = 680, H = 240;
  const padL = 52, padR = 20, padT = 28, padB = 48;
  const chartW = W - padL - padR, chartH = H - padT - padB;
  const nBars = BANDS.length;
  const barW = Math.floor(chartW / nBars);
  const barGap = Math.floor(barW * 0.22);
  const bW = barW - barGap;
  const allVals = [...swlArr, ...lpArr].filter(v => !isNaN(v) && v > 0);
  const maxV = Math.max(...allVals, 80);
  const yMax = Math.ceil(maxV / 10) * 10 + 10;
  const yMin = Math.max(0, Math.floor((Math.min(...allVals.filter(v => v > 0), yMax - 30)) / 10) * 10 - 10);
  const yRange = yMax - yMin;
  const yPx = v => padT + chartH - ((v - yMin) / yRange) * chartH;
  const xPx = i => padL + i * barW + barGap / 2;

  let gridLines = "", yLabels = "";
  for (let s = 0; s <= 5; s++) {
    const v = yMin + (yRange / 5) * s;
    const y = yPx(v);
    gridLines += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#ccc" stroke-width="0.5" stroke-dasharray="3,3"/>`;
    yLabels += `<text x="${padL - 4}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="8" fill="#444">${Math.round(v)}</text>`;
  }
  const BAR_COLORS = ["#e53e3e", "#dd6b20", "#d69e2e", "#38a169", "#319795", "#3182ce", "#805ad5", "#d53f8c"];
  let swlBars = "";
  swlArr.forEach((v, i) => {
    if (!v || isNaN(v) || v <= 0) return;
    const x = xPx(i), y = yPx(v), bh = yPx(yMin) - y;
    const col = BAR_COLORS[i % BAR_COLORS.length];
    swlBars += `<rect x="${x}" y="${y.toFixed(1)}" width="${bW}" height="${bh.toFixed(1)}" fill="${col}" opacity="0.9" rx="2"/>`;
    swlBars += `<text x="${(x + bW / 2).toFixed(1)}" y="${(y - 3).toFixed(1)}" text-anchor="middle" font-size="7" fill="${col}" font-weight="bold">${v.toFixed(0)}</text>`;
  });
  let lpPath = "", lpDots = "";
  const lpPts = lpArr.map((v, i) => ({ x: xPx(i) + bW / 2, y: yPx(Math.max(yMin, v)) }));
  lpPts.forEach((pt, i) => {
    if (i > 0) {
      const pp = lpPts[i - 1];
      lpPath += `<line x1="${pp.x.toFixed(1)}" y1="${pp.y.toFixed(1)}" x2="${pt.x.toFixed(1)}" y2="${pt.y.toFixed(1)}" stroke="#c0392b" stroke-width="1.5" stroke-dasharray="4,2"/>`;
    }
    lpDots += `<polygon points="${pt.x.toFixed(1)},${(pt.y - 5).toFixed(1)} ${(pt.x + 4).toFixed(1)},${pt.y.toFixed(1)} ${pt.x.toFixed(1)},${(pt.y + 5).toFixed(1)} ${(pt.x - 4).toFixed(1)},${pt.y.toFixed(1)}" fill="#c0392b"/>`;
    lpDots += `<text x="${(pt.x + 6).toFixed(1)}" y="${(pt.y + 3).toFixed(1)}" font-size="6.5" fill="#c0392b" font-weight="bold">${lpArr[i].toFixed(0)}</text>`;
  });
  let xLabels = "";
  BANDS.forEach((b, i) => {
    xLabels += `<text x="${(xPx(i) + bW / 2).toFixed(1)}" y="${(padT + chartH + 13).toFixed(1)}" text-anchor="middle" font-size="7.5" fill="#333">${b}</text>`;
  });
  return `
<div style="margin:8px 0 10px;page-break-inside:avoid">
  <div style="font-family:'Times New Roman',serif;font-size:8.5pt;font-weight:bold;color:#1e3a5f;margin-bottom:3px;text-align:center">
    Fig. 1 — Sound Power Level vs. Octave Band Frequency &nbsp;|&nbsp; ${pathLabel}
  </div>
  <svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" style="max-width:100%;height:auto;display:block;margin:0 auto;border:1px solid #ddd;background:#fafafa">
    ${gridLines}
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + chartH}" stroke="#555" stroke-width="1"/>
    <line x1="${padL}" y1="${padT + chartH}" x2="${W - padR}" y2="${padT + chartH}" stroke="#555" stroke-width="1"/>
    ${swlBars}${lpPath}${lpDots}${yLabels}${xLabels}
    <text x="${padL - 30}" y="${(padT + chartH / 2).toFixed(1)}" transform="rotate(-90,${padL - 30},${(padT + chartH / 2).toFixed(1)})" text-anchor="middle" font-size="8" fill="#444">Sound Level (dB)</text>
    <text x="${(padL + chartW / 2).toFixed(1)}" y="${(H - 4).toFixed(1)}" text-anchor="middle" font-size="8" fill="#444">Octave Band Centre Frequency (Hz)</text>
    ${BAR_COLORS.map((col, i) => `<rect x="${(W - padR - 130 + i * 8)}" y="${padT + 2}" width="7" height="11" fill="${col}" opacity="0.9" rx="1"/>`).join("")}
    <text x="${W - padR - 130 + BAR_COLORS.length * 8 + 4}" y="${padT + 11}" font-size="7.5" fill="#333">SWL (non A-wtd)</text>
    <line x1="${W - padR - 130}" y1="${padT + 22}" x2="${W - padR - 119}" y2="${padT + 22}" stroke="#c0392b" stroke-width="1.5" stroke-dasharray="4,2"/>
    <polygon points="${W - padR - 124.5},${padT + 17} ${W - padR - 120.5},${padT + 22} ${W - padR - 124.5},${padT + 27} ${W - padR - 128.5},${padT + 22}" fill="#c0392b"/>
    <text x="${W - padR - 116}" y="${padT + 25}" font-size="7.5" fill="#c0392b">Lp — Total at Receiver</text>
  </svg>
</div>`;
}

function buildNCCurveGraph(pathLps, reqNC) {
  const SW = 700, SH = 320;
  const padL = 55, padR = 130, padT = 30, padB = 55;
  const cW = SW - padL - padR, cH = SH - padT - padB;
  const freqLabels = ["63", "125", "250", "500", "1k", "2k", "4k", "8k"];
  const allLp = Object.values(pathLps).flat().filter(v => typeof v === "number" && !isNaN(v));
  const lowest = allLp.length ? Math.min(...allLp) : 0;
  const highest = allLp.length ? Math.max(...allLp) : 0;
  const yMin = 0; // negative Lp values are plotted as 0 dB (clamped below)
  const yMax = Math.max(100, Math.ceil(highest / 10) * 10);
  const yRange = yMax - yMin;
  const xPx = i => padL + i * (cW / (BANDS.length - 1));
  const yPx = v => padT + cH - ((v - yMin) / yRange) * cH;

  let grid = "";
  for (let v = yMin; v <= yMax; v += 10) {
    const y = yPx(v);
    grid += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + cW}" y2="${y.toFixed(1)}" stroke="#e0e0e0" stroke-width="${v % 20 === 0 ? 1 : 0.5}"/>`;
    grid += `<text x="${padL - 4}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="8" fill="#444">${v}</text>`;
  }
  for (let i = 0; i < BANDS.length; i++) {
    const x = xPx(i);
    grid += `<line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT + cH}" stroke="#e0e0e0" stroke-width="0.5"/>`;
    grid += `<text x="${x.toFixed(1)}" y="${(padT + cH + 14).toFixed(1)}" text-anchor="middle" font-size="8" fill="#333">${freqLabels[i]}</text>`;
  }
  const ncRamp = ["#06b6d4", "#0ea5e9", "#6366f1", "#8b5cf6", "#a855f7", "#ec4899", "#f43f5e", "#ef4444", "#dc2626", "#b91c1c", "#991b1b"];
  let ncLines = "", ncLabels = "";
  NC_ROWS.forEach((row, ri) => {
    const isReq = row.nc === Number(reqNC);
    const col = ncRamp[ri % ncRamp.length];
    const pts = row.left.map((v, i) => `${xPx(i).toFixed(1)},${yPx(v).toFixed(1)}`).join(" ");
    ncLines += `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="${isReq ? 2.5 : 1}" opacity="${isReq ? 1 : 0.75}"/>`;
    if (isReq) ncLines += `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="4" opacity="0.2"/>`;
    ncLabels += `<text x="${(padL + cW + 4).toFixed(1)}" y="${(yPx(row.left[7]) + 3.5).toFixed(1)}" font-size="7.5" fill="${col}" font-weight="${isReq ? "bold" : "normal"}">NC-${row.nc}${isReq ? " ✓" : ""}</text>`;
  });
  const pathColors = ["#16a34a", "#2563eb", "#a855f7", "#111827"];
  let lpLines = "";
  Object.entries(pathLps).forEach(([name, lpArr], pi) => {
    const col = pathColors[pi % pathColors.length];
    const dash = name === "Combined" ? "" : `stroke-dasharray="7,3"`;
    const pts = lpArr.map((v, i) => `${xPx(i).toFixed(1)},${yPx(Math.max(yMin, Math.min(v, yMax))).toFixed(1)}`).join(" ");
    const lw = [5.5, 4, 3, 2.2][pi % 4];
    lpLines += `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="${lw}" ${dash}/>`;
    lpArr.forEach((v, i) => {
      lpLines += `<circle cx="${xPx(i).toFixed(1)}" cy="${yPx(Math.max(yMin, Math.min(v, yMax))).toFixed(1)}" r="${[5.5, 4.5, 3.8, 3.2][pi % 4]}" fill="${col}" stroke="#fff" stroke-width="0.8"/>`;
    });
    const lY = padT + 12 + pi * 17;
    lpLines += `<line x1="${SW - padR + 4}" y1="${lY}" x2="${SW - padR + 22}" y2="${lY}" stroke="${col}" stroke-width="2.2" ${dash}/>`;
    lpLines += `<text x="${SW - padR + 26}" y="${lY + 4}" font-size="7.5" fill="${col}" font-weight="bold">${name}</text>`;
  });
  return `
<div style="margin:8px 0 14px;page-break-inside:avoid">
  <div style="font-family:'Times New Roman',serif;font-size:8.5pt;font-weight:bold;color:#1e3a5f;margin-bottom:3px;text-align:center">
    Fig. 2 — NC (Noise Criteria) Curves with Calculated Sound Pressure Levels &nbsp;|&nbsp; Required: NC-${reqNC}
  </div>
  <svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}" style="max-width:100%;height:auto;display:block;margin:0 auto;border:1.5px solid #bfdbfe;background:#f8fafc;border-radius:3px">
    ${grid}
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + cH}" stroke="#334155" stroke-width="1.2"/>
    <line x1="${padL}" y1="${padT + cH}" x2="${padL + cW}" y2="${padT + cH}" stroke="#334155" stroke-width="1.2"/>
    ${yMin < 0 ? `<line x1="${padL}" y1="${yPx(0).toFixed(1)}" x2="${padL + cW}" y2="${yPx(0).toFixed(1)}" stroke="#334155" stroke-width="1" stroke-dasharray="5,3"/>` : ""}
    ${ncLines}${ncLabels}${lpLines}
    <text x="${padL - 40}" y="${padT + cH / 2}" transform="rotate(-90,${padL - 40},${padT + cH / 2})" text-anchor="middle" font-size="8.5" fill="#334155">Sound Pressure Level, Lp (dB)</text>
    <text x="${padL + cW / 2}" y="${SH - 8}" text-anchor="middle" font-size="8.5" fill="#334155">Octave Band Centre Frequency (Hz)</text>
    <text x="${SW - padR + 4}" y="${padT - 8}" font-size="7.5" fill="#1e3a5f" font-weight="bold">Lp paths:</text>
  </svg>
</div>`;
}


/* ═══════════════════════════════════════════════════════
   SPACE GEOMETRY & SOUND PATH DIAGRAM (same visual style as the DG report)
   Drawn from the FCU form: room size, receiver distance, ducts, flex, ERL, ceiling.
═══════════════════════════════════════════════════════ */
function buildFCUDiagram(form, pathKey, pathTitle, uid) {
  const f = n => (+n).toFixed(1);
  const sameRoom = form.calcMode === "sameRoom";
  const radRef = pathKey === "P3" && !sameRoom && form.diffRoomSheet === "ductChain";   // radiated picture shown with the duct-chain report
  const partition = !sameRoom && form.diffRoomSheet === "ductChain" && !radRef;
  const PC = pathKey === "P1" ? "#0E9F8E" : pathKey === "P2" ? "#3B82F6" : "#8B5CF6";
  const pf = pathKey === "P1" ? "p1_" : pathKey === "P2" ? (sameRoom ? "p2_" : "p2dr_") : (radRef ? "p1_" : "p3_");

  const roomMode = form[`${pf}roomMode`];
  const L = Number(form[`${pf}roomLen`]) || 0, W = Number(form[`${pf}roomWid`]) || 0, H = Number(form[`${pf}roomHei`]) || 0;
  const dist = roomMode === "spaceRoom" ? form[`${pf}roomDist`] : roomMode === "distEffect" ? (form[`${pf}distDist`] || 1) : "–";

  const SW = 1100, SH = 480;
  const LWX = 100, RWX = 1000, WT = 36;
  const IL = LWX + WT, IR = RWX - WT;
  const TS0 = 30, TS1 = 74;      // top slab
  const FC0 = 184, FC1 = 194;    // false ceiling
  const FL0 = 394, FL1 = 438;    // floor slab
  const PX0 = 470, PX1 = 506;    // partition (different room)
  const xS = partition ? 780 : 720;   // supply diffuser x
  const xR = partition ? 650 : 470;   // return grill x
  const recY = 318;
  const radDiff = !sameRoom && (form.diffRoomSheet === "radiated" || radRef);   // different room, radiated sheet
  // Receiver sits midway between supply diffuser and return grill (same position for Path 1 and Path 2)
  const recX = pathKey === "P3" ? 235 : Math.round((xS + xR) / 2);

  const MK = `fmk-${uid}`, GS = `fgs-${uid}`, GW = `fgw-${uid}`, GSP = `fgsp-${uid}`, GRT = `fgrt-${uid}`, GC = `fgc-${uid}`;
  const defs = `
    <marker id="${MK}" markerUnits="userSpaceOnUse" markerWidth="18" markerHeight="14" refX="15" refY="7" orient="auto"><polygon points="0 0,18 7,0 14" fill="${PC}"/></marker>
    <linearGradient id="${GS}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#c5d5db"/><stop offset="40%" stop-color="#8fa3ad"/><stop offset="100%" stop-color="#3d5a63"/></linearGradient>
    <linearGradient id="${GW}" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#c5d5db"/><stop offset="50%" stop-color="#a8bfc7"/><stop offset="100%" stop-color="#4a6670"/></linearGradient>
    <linearGradient id="${GSP}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#34d399"/><stop offset="50%" stop-color="#0E9F8E"/><stop offset="100%" stop-color="#065f46"/></linearGradient>
    <linearGradient id="${GRT}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#60a5fa"/><stop offset="50%" stop-color="#2563eb"/><stop offset="100%" stop-color="#1e3a8a"/></linearGradient>
    <linearGradient id="${GC}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#5a6880"/><stop offset="60%" stop-color="#4a5568"/><stop offset="100%" stop-color="#2d3748"/></linearGradient>`;

  const slab = (x, y, w, h, lbl) => {
    let dots = "";
    const cols = Math.floor(w / 28);
    for (let r = 1; r <= 3; r++) for (let c = 1; c <= cols; c++) {
      const cx = x + c * (w / (cols + 1)), cy = y + r * (h / 4);
      dots += `<circle cx="${f(cx)}" cy="${f(cy)}" r="5" fill="#1e4d5f"/><circle cx="${f(cx)}" cy="${f(cy)}" r="3.5" fill="#0f2733"/>`;
    }
    return `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="url(#${GS})" stroke="#3d5a63" stroke-width="2.5"/>${dots}
      <text x="${f(x + w / 2)}" y="${f(y + h / 2 + 5)}" text-anchor="middle" font-size="11" font-weight="bold" fill="white" font-family="Arial" letter-spacing="1">${lbl}</text>`;
  };
  const wall = (x, y, w, h, lbl) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="url(#${GW})" stroke="#4a6670" stroke-width="2.5"/>
    <text x="${f(x + w / 2)}" y="${f(y + h / 2 + 4)}" text-anchor="middle" font-size="9" font-weight="bold" fill="#2c4a55" font-family="Arial" transform="rotate(-90,${f(x + w / 2)},${f(y + h / 2)})">${lbl}</text>`;
  const badge = (cx, cy, txt) => {
    const bw = txt.length * 7.2 + 24;
    return `<rect x="${f(cx - bw / 2 + 2)}" y="${f(cy - 11)}" width="${f(bw)}" height="24" fill="#00000030" rx="7"/>
      <rect x="${f(cx - bw / 2)}" y="${f(cy - 13)}" width="${f(bw)}" height="24" fill="${PC}" rx="7"/>
      <text x="${f(cx)}" y="${f(cy + 4)}" text-anchor="middle" font-size="11" font-weight="bold" fill="white" font-family="Arial">${txt}</text>`;
  };
  const arrow = (d, dashed) => `<path d="${d}" fill="none" stroke="${PC}" stroke-width="2" opacity="0.25" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${d}" fill="none" stroke="${PC}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" ${dashed ? 'stroke-dasharray="13,5"' : ""} marker-end="url(#${MK})"/>`;

  // room / structure
  let svg = `<defs>${defs}</defs><rect width="${SW}" height="${SH}" fill="#f1f5f9"/>
    <rect x="${IL}" y="${TS1}" width="${IR - IL}" height="${FC0 - TS1}" fill="#fdfcf7" stroke="#7b96a0" stroke-width="1.5"/>
    <rect x="${IL}" y="${FC1}" width="${IR - IL}" height="${FL0 - FC1}" fill="#eef6ff"/>
    ${slab(IL, TS0, IR - IL, TS1 - TS0, "RC SLAB")}
    ${slab(IL, FL0, IR - IL, FL1 - FL0, "RC SLAB / FLOOR")}
    ${wall(LWX, TS0, WT, FL1 - TS0, "WALL")}
    ${wall(IR, TS0, WT, FL1 - TS0, "WALL")}
    <rect x="${IL}" y="${FC0}" width="${IR - IL}" height="${FC1 - FC0}" fill="#e2e8f0" stroke="#64748b" stroke-width="1.2" stroke-dasharray="10,4"/>
    <text x="${IL + 8}" y="${FC0 - 6}" font-size="9" fill="#64748b" font-family="Arial" font-weight="bold">CEILING VOID / PLENUM</text>
    <text x="${IL + 8}" y="${FC1 + 14}" font-size="9" fill="#64748b" font-family="Arial" font-weight="bold">FALSE CEILING — ${form.p3_material}</text>`;
  // RIGHT wall drawn at RWX..RWX+WT looks outside the frame; fine (matches DG style margin)
  if (partition) {
    svg += `${wall(PX0, TS1, PX1 - PX0, FL0 - TS1, "PARTITION")}
      <text x="${(IL + PX0) / 2}" y="${FL0 - 10}" text-anchor="middle" font-size="11" font-weight="bold" fill="#475569" font-family="Arial">FCU SPACE</text>
      <text x="${(PX1 + IR) / 2}" y="${FL0 - 10}" text-anchor="middle" font-size="11" font-weight="bold" fill="#475569" font-family="Arial">RECEIVER ROOM</text>`;
  } else if (radDiff) {
    // different room, radiated: ceiling void is continuous, rooms are separated below the false ceiling
    svg += `${wall(PX0, FC1, PX1 - PX0, FL0 - FC1, "PARTITION")}
      <text x="${(IL + PX0) / 2}" y="${FL0 - 10}" text-anchor="middle" font-size="11" font-weight="bold" fill="#475569" font-family="Arial">FCU ROOM</text>
      <text x="${(PX1 + IR) / 2}" y="${FL0 - 10}" text-anchor="middle" font-size="11" font-weight="bold" fill="#475569" font-family="Arial">RECEIVER ROOM</text>
      <text x="${(PX0 + PX1) / 2}" y="${TS1 + 14}" text-anchor="middle" font-size="9" fill="#64748b" font-family="Arial" font-weight="bold">COMMON CEILING VOID</text>`;
  } else {
    svg += `<text x="880" y="${FL0 - 10}" text-anchor="middle" font-size="11" font-weight="bold" fill="#475569" font-family="Arial">SAME ROOM — FCU &amp; RECEIVER</text>`;
  }

  // FCU unit
  const fx = 170, fy = 96, fw = 130, fh = 74;
  svg += `<rect x="${fx + 3}" y="${fy + 3}" width="${fw}" height="${fh}" fill="#00000020" rx="4"/>
    <rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" fill="url(#${GC})" stroke="#1e293b" stroke-width="2.5" rx="4"/>
    <circle cx="${fx + 38}" cy="${fy + fh / 2}" r="20" fill="#3a6070" stroke="#2d4a5a" stroke-width="2"/>
    <circle cx="${fx + 38}" cy="${fy + fh / 2}" r="6" fill="#1a3040"/>
    <text x="${fx + 92}" y="${fy + fh / 2 + 5}" text-anchor="middle" font-size="14" font-weight="bold" fill="#fff" font-family="Arial">FCU</text>`;

  // supply duct (green) — from FCU out and down to diffuser
  if (!radDiff) svg += `<rect x="${fx + fw}" y="108" width="${xS - fx - fw + 10}" height="20" fill="url(#${GSP})" stroke="#1e293b" stroke-width="1.5"/>
    <rect x="${xS - 10}" y="108" width="20" height="${FC0 - 108}" fill="url(#${GSP})" stroke="#1e293b" stroke-width="1.5"/>
    <rect x="${xS - 36}" y="${FC0}" width="72" height="${FC1 - FC0}" fill="#d1fae5" stroke="#065f46" stroke-width="2"/>
    ${[-28, -16, -4, 8, 20].map(o => `<line x1="${xS + o}" y1="${FC0 + 1}" x2="${xS + o}" y2="${FC1 - 1}" stroke="#065f46" stroke-width="1.5"/>`).join("")}
    <text x="${xS}" y="${FC1 + 24}" text-anchor="middle" font-size="9" font-weight="bold" fill="#065f46" font-family="Arial">SUPPLY DIFFUSER</text>
    <text x="${(fx + fw + xS) / 2}" y="104" text-anchor="middle" font-size="9" font-weight="bold" fill="#065f46" font-family="Arial">SUPPLY DUCT</text>`;
  // return duct (blue)
  if (!radDiff) svg += `<rect x="${fx + fw}" y="146" width="${xR - fx - fw + 10}" height="20" fill="url(#${GRT})" stroke="#1e293b" stroke-width="1.5"/>
    <rect x="${xR - 10}" y="146" width="20" height="${FC0 - 146}" fill="url(#${GRT})" stroke="#1e293b" stroke-width="1.5"/>
    <rect x="${xR - 36}" y="${FC0}" width="72" height="${FC1 - FC0}" fill="#dbeafe" stroke="#1e3a8a" stroke-width="2"/>
    ${[-28, -16, -4, 8, 20].map(o => `<line x1="${xR + o}" y1="${FC0 + 1}" x2="${xR + o}" y2="${FC1 - 1}" stroke="#1e3a8a" stroke-width="1.5"/>`).join("")}
    <text x="${xR}" y="${FC1 + 24}" text-anchor="middle" font-size="9" font-weight="bold" fill="#1e3a8a" font-family="Arial">RETURN GRILL</text>
    <text x="${(fx + fw + xR) / 2}" y="182" text-anchor="middle" font-size="9" font-weight="bold" fill="#1e3a8a" font-family="Arial">RETURN DUCT</text>`;

  // path arrows + receiver
  const rx = recX, ry = recY;
  if (pathKey === "P1") {
    svg += arrow(`M ${fx + fw} 118 L ${xS} 118 L ${xS} ${FC1 + 2}`, false) + arrow(`M ${xS} ${FC1 + 34} L ${rx + 16} ${ry - 20}`, true);
    svg += badge(xS - 150, 262, "PATH 1 — SUPPLY");
  } else if (pathKey === "P2") {
    svg += arrow(`M ${fx + fw} 156 L ${xR} 156 L ${xR} ${FC1 + 2}`, false) + arrow(`M ${xR} ${FC1 + 34} L ${rx - 16} ${ry - 20}`, true);
    svg += badge(xR - 150, 262, "PATH 2 — RETURN");
  } else {
    svg += arrow(`M ${fx + fw / 2} ${fy + fh} L ${fx + fw / 2} ${ry - 24}`, true);
    svg += badge(fx + fw / 2 + 110, 262, "PATH 3 — RADIATED");
  }
  svg += `<circle cx="${rx}" cy="${ry}" r="22" fill="${PC}" opacity="0.15" stroke="${PC}" stroke-width="2"/>
    <circle cx="${rx}" cy="${ry}" r="16" fill="white" stroke="${PC}" stroke-width="2.5"/>
    <text x="${rx}" y="${ry + 4}" text-anchor="middle" font-size="9" font-weight="bold" fill="${PC}" font-family="Arial">R</text>
    <text x="${rx}" y="${ry + 36}" text-anchor="middle" font-size="9" font-weight="bold" fill="${PC}" font-family="Arial">Receiver</text>
    <text x="${rx}" y="${ry + 48}" text-anchor="middle" font-size="9" fill="${PC}" font-family="Arial">${dist} m</text>`;

  return `
<div style="margin:10px 0 14px;page-break-inside:avoid;overflow:hidden">
  <div style="font-family:'Times New Roman',serif;font-size:9.5pt;font-weight:bold;color:#1e3a5f;margin-bottom:6px;text-align:center;letter-spacing:0.06em;text-transform:uppercase">
    Space Geometry &amp; Sound Transmission Path &nbsp;&bull;&nbsp; ${pathTitle}
  </div>
  <svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}" viewBox="0 0 ${SW} ${SH}" overflow="hidden"
       style="max-width:100%;height:auto;display:block;margin:0 auto;border:2px solid #334155;border-radius:6px;background:#f1f5f9">
    ${svg}
  </svg>
</div>`;
}

/* ═══════════════════════════════════════════════════════
   HTML REPORT (DG layout / CSS)
═══════════════════════════════════════════════════════ */
const CSS = `
*{box-sizing:border-box;margin:0;padding:0;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important;color-adjust:exact!important}
body{font-family:"Times New Roman",Times,serif;font-size:9pt;color:#000;background:#fff}
.page{max-width:100%;padding:12px 14px 24px}
table{border-collapse:collapse;width:100%;margin-bottom:8px;table-layout:fixed}
td,th{border:1px solid #666;padding:2px 3px;vertical-align:middle;font-size:8.5pt;word-wrap:break-word}
th{background:#1e3a5f;color:#fff;font-weight:bold;text-align:center;font-size:8pt}
.gy {background:#d9d9d9;color:#000}
.lgy{background:#f2f2f2}
.yl {background:#ffff00}
.ayl{background:#fffacd}
.gn {background:#c6efce;color:#276221}
.rd {background:#ffc7ce;color:#9c0006}
.bold{font-weight:bold}
.c{text-align:center}
.l{text-align:left}
.pg{page-break-before:always}
.report-banner{background:linear-gradient(135deg,#1e3a5f 0%,#2c5282 60%,#2b4c7e 100%);color:#fff;padding:10px 14px 8px;margin-bottom:10px;border-bottom:3px solid #c0392b}
.report-banner-title{font-size:13pt;font-weight:bold;letter-spacing:0.5px;font-family:"Times New Roman",serif}
.report-banner-sub{font-size:8pt;margin-top:3px;opacity:0.85;font-family:"Times New Roman",serif}
.report-banner-right{text-align:right;font-size:7.5pt;opacity:0.8;font-family:"Times New Roman",serif}
.info-block{border:1px solid #ccc;background:#f9fafb;padding:5px 8px;margin-bottom:8px}
.section-label{font-size:8pt;font-weight:bold;text-transform:uppercase;letter-spacing:0.4px;color:#1e3a5f;border-bottom:1px solid #1e3a5f;margin-bottom:4px;padding-bottom:2px}
.footer-line{font-size:7pt;color:#888;margin-top:5px;text-align:right;border-top:1px solid #ddd;padding-top:3px}
.chart-section{border:1px solid #ddd;padding:6px 8px;margin-bottom:10px;background:#fdfdfd;border-radius:2px}
@page{size:A4 portrait;margin:8mm 6mm}
@media print{.page{padding:4px 6px}td,th{font-size:7.5pt;padding:1px 2px}.report-banner{padding:6px 10px 5px}.report-banner-title{font-size:11pt}}
`;

const bandHeadRow = () => `<tr>
  <th>Description</th><th>Width\n(mm)</th><th>Height\n(mm)</th><th>Length (M)\n/ No.</th><th>STC</th>
  ${BANDS.map(b => `<th>${b} Hz</th>`).join("")}
</tr>`;

const COLGROUP = `<colgroup>
  <col style="width:27%">
  <col style="width:5%"><col style="width:5%"><col style="width:5%"><col style="width:5%">
  ${BANDS.map(() => `<col style="width:6.625%">`).join("")}
</colgroup>`;

function htmlDataRow(r) {
  const cls = r.cls || "";
  const cells = r.vals.map(v => `<td class="c ${cls}">${r.bold ? `<b>${fmt(v, r.neg)}</b>` : fmt(v, r.neg)}</td>`).join("");
  const lab = r.bold ? `<b>${r.label}</b>` : r.label;
  const s = x => (x === undefined || x === null || x === "" ? "" : isNaN(Number(x)) ? x : r2(Number(x)));
  return `<tr><td class="l ${cls}">${lab}</td><td class="c ${cls}">${s(r.w)}</td><td class="c ${cls}">${s(r.h)}</td><td class="c ${cls}">${s(r.l)}</td><td class="c ${cls}"></td>${cells}</tr>`;
}

function pageBanner(title, sub, proj) {
  return `
<div class="report-banner">
  <table style="border:none;border-collapse:collapse;width:100%;background:transparent">
  <tr>
    <td style="border:none;vertical-align:top;width:70%">
      <div class="report-banner-title">${title}</div>
      <div class="report-banner-sub">${proj.name} &nbsp;|&nbsp; ${sub}</div>
    </td>
    <td style="border:none;vertical-align:top;text-align:right">
      <div class="report-banner-right">Rev: ${proj.revision} &nbsp;|&nbsp; Date: ${proj.date}</div>
      <div class="report-banner-right" style="margin-top:2px">${FCU_TOOL}</div>
    </td>
  </tr>
  </table>
</div>`;
}

const footer = proj => `<div class="footer-line">Date: ${proj.date} &nbsp;|&nbsp; Rev: ${proj.revision} &nbsp;|&nbsp; Generated by ${FCU_TOOL}</div>`;

function infoBlock(form, proj) {
  const td = (t, b) => `<td style="border:none;${b ? "width:14%;font-weight:bold;" : "width:36%;"}font-size:8.5pt;padding:1px 3px">${t}</td>`;
  const isSPL = form.noiseDataType === "splA" || form.noiseDataType === "spl";
  return `
<div class="info-block">
  <div class="section-label">Project & Calculation Information</div>
  <table style="border:none;border-collapse:collapse;width:100%">
  <tr>${td("PROJECT:", 1)}${td(proj.name)}${td("CLIENT:", 1)}${td(proj.client)}</tr>
  <tr>${td("CONTRACTOR:", 1)}${td(proj.contractor)}${td("LOCATION:", 1)}${td(proj.location)}</tr>
  <tr>${td("PREPARED BY:", 1)}${td(proj.preparedBy)}${td("CHECKED BY:", 1)}${td(proj.checkedBy)}</tr>
  <tr>${td("CALC MODE:", 1)}${td(modeLabel(form))}${td("NOISE INPUT:", 1)}${td((NOISE_LABEL[form.noiseDataType] || "SWL dB(A)") + (isSPL ? ` @ r = ${form.splMeasDist || 1} m` : ""))}</tr>
  <tr>${td("REQUIRED NC:", 1)}${td("NC " + form.requiredNC)}${td("REVISION:", 1)}${td(proj.revision)}</tr>
  </table>
</div>`;
}

function combinationRows(form, calc, model) {
  const rows = model.paths.map(p => ({ label: p.short + " (Final Lp)", vals: p.lp }));
  rows.push({ label: "Total Lp at Receiver Location (dB)", vals: calc.combined, cls: "ayl", bold: true });
  rows.push({ label: `Required Noise Level: NC ${form.requiredNC} (dB)`, vals: calc.ncRow.left, cls: "lgy" });
  rows.push({ label: "Additional dB Reduction Required", vals: calc.addlRed, cls: "yl", bold: true });
  return rows;
}

// Different-room mode has two calculation sheets (Duct Chain and Radiated); the report carries both,
// each exactly as the form calculates it. Same-room mode is a single sheet.
function sheetForms(form) {
  if (form.calcMode === "diffRoom") return [{ ...form, diffRoomSheet: "ductChain" }, { ...form, diffRoomSheet: "radiated" }];
  return [form];
}

function buildSheetBody(form, proj, tag) {
  const calc = computeFCU(form);
  const model = buildModel(form, calc);
  const ncColorCls = model.ncPass ? "gn" : "rd";

  // Page 1 — information, sound data, SWL chart
  const swlChart = buildSWLBarChart(calc.SWL, calc.combined || BANDS.map(() => 0), modeLabel(form));
  const page1 = `
<div class="page">
${pageBanner("FCU ACOUSTIC CALCULATION REPORT", "Duct-Borne Noise Assessment — Fan Coil Unit", proj)}
${infoBlock(form, proj)}
<div class="chart-section">
  <div class="section-label">Sound Power Level — Input Data</div>
  <table>${COLGROUP}<thead>${bandHeadRow()}</thead><tbody>${model.inputRows.map(htmlDataRow).join("")}</tbody></table>
</div>
${swlChart}
${footer(proj)}
</div>`;

  // One page per active path
  const pathPages = model.paths.map((p, i) => `
<div class="pg"></div>
<div class="page">
${pageBanner("FCU ACOUSTIC CALCULATION REPORT", p.title, proj)}
<div class="chart-section">
  <div class="section-label">Acoustic Calculation — Octave Band Analysis</div>
  <table>${COLGROUP}
  <thead>
    <tr><th colspan="${TOTAL_COLS}" style="background:#1e3a5f;color:#fff;font-size:9pt;text-align:left;padding:4px 6px">Path ${i + 1} &nbsp;|&nbsp; ${p.title}</th></tr>
    ${bandHeadRow()}
  </thead>
  <tbody>${p.rows.map(htmlDataRow).join("")}</tbody></table>
</div>
${buildFCUDiagram(form, p.key, p.title, tag + "p" + (i + 1))}
${footer(proj)}
</div>`).join("");

  const radPage = "";

  // Combination + result + NC graph
  let summary = "";
  if (calc.combined) {
    const pathLps = {};
    model.paths.forEach(p => { pathLps[p.short] = p.lp; });
    pathLps["Combined"] = calc.combined;
    const ncGraph = buildNCCurveGraph(pathLps, form.requiredNC);
    summary = `
<div class="pg"></div>
<div class="page">
${pageBanner("FCU ACOUSTIC CRITERIA — SUMMARY & NC ANALYSIS", "All Paths Summary", proj)}
<div class="chart-section">
  <div class="section-label">Summary — Combination of Path Results (Logarithmic Addition)</div>
  <table>${COLGROUP}
  <thead>
    <tr><th colspan="5">Combination of Path Results — Logarithmic Addition</th><th colspan="${N_BANDS}">Octave Band Frequency (Hz)</th></tr>
    ${bandHeadRow()}
  </thead>
  <tbody>
    ${combinationRows(form, calc, model).map(htmlDataRow).join("")}
    <tr>
      <td class="l bold" colspan="5">Required Noise Level @ Receiver</td>
      ${Array(N_BANDS - 1).fill(`<td></td>`).join("")}<td class="c bold">NC ${form.requiredNC}</td>
    </tr>
    <tr class="${ncColorCls}">
      <td class="l bold ${ncColorCls}" colspan="5"><b>Calculated Noise Level at Receiver — NC Rating</b></td>
      ${Array(N_BANDS - 1).fill(`<td class="${ncColorCls}"></td>`).join("")}
      <td class="c bold ${ncColorCls}"><b>NC ${calc.calcNC} — ${model.ncPass ? "PASS" : "FAIL"}</b></td>
    </tr>
  </tbody></table>
</div>
${ncGraph}
${footer(proj)}
</div>`;
  }

  return `${page1}${pathPages}${radPage}${summary}`;
}

export function buildFCUHTMLReport(form, project) {
  const proj = projectView(project);
  const body = sheetForms(form).map((f, i) => (i > 0 ? `<div class="pg"></div>` : "") + buildSheetBody(f, proj, "s" + i)).join("");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<title>FCU Acoustic Calculation Report — ${proj.name}</title>
<style>${CSS}</style>
</head><body>${body}</body></html>`;
}

/* ═══════════════════════════════════════════════════════
   PDF / WORD DOWNLOAD
═══════════════════════════════════════════════════════ */
export function downloadFCUPDF(form, project) {
  const html = buildFCUHTMLReport(form, project);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, "_blank");
  if (win) {
    win.onload = () => { setTimeout(() => { win.focus(); win.print(); }, 800); };
  } else {
    const a = document.createElement("a");
    a.href = url; a.download = "FCU_Acoustic_Report.html"; a.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function downloadFCUWord(form, project) {
  const { Document, Packer, Paragraph, Table, TableRow, TableCell, TextRun, AlignmentType, BorderStyle, WidthType, ShadingType } = await import("docx");
  const proj = projectView(project);

  const BRD = { style: BorderStyle.SINGLE, size: 4, color: "666666" };
  const BRDALL = { top: BRD, bottom: BRD, left: BRD, right: BRD };
  const sh = fill => ({ type: ShadingType.SOLID, color: fill, fill });
  const SHADE = { gy: sh("D9D9D9"), yl: sh("FFFF00"), ayl: sh("FFFACD"), gn: sh("C6EFCE"), rd: sh("FFC7CE"), lgy: sh("F2F2F2"), navy: sh("1E3A5F") };
  const WHT = sh("FFFFFF");

  const run = (t, o = {}) => new TextRun({ text: String(t ?? ""), bold: !!o.bold, size: o.size || 16, font: "Times New Roman", color: o.color || "000000", italics: !!o.italic });
  const para = (runs, o = {}) => new Paragraph({ children: Array.isArray(runs) ? runs : [run(runs, o)], alignment: o.align || AlignmentType.LEFT, spacing: { before: 0, after: 0 } });
  const sp = () => new Paragraph({ text: "", spacing: { before: 60, after: 0 } });
  const cell = (content, o = {}) => new TableCell({
    children: [para([run(content, { bold: o.bold, color: o.color, size: o.size || 14 })], { align: o.align || AlignmentType.CENTER })],
    shading: o.shade || WHT, borders: BRDALL, columnSpan: o.span || 1,
    width: { size: 0, type: WidthType.AUTO }, verticalAlign: "center",
  });
  const hCell = (t, span = 1) => cell(t, { bold: true, color: "FFFFFF", shade: SHADE.navy, span, size: 14 });
  const headRow = () => new TableRow({ children: [hCell("Description"), hCell("Width (mm)"), hCell("Height (mm)"), hCell("Length (M) / No."), hCell("STC"), ...BANDS.map(b => hCell(b + " Hz"))] });
  const dataRow = r => {
    const shade = SHADE[r.cls] || WHT;
    const s = x => (x === undefined || x === null ? "" : String(x));
    return new TableRow({ children: [
      cell(r.label, { shade, bold: r.bold, align: AlignmentType.LEFT }),
      cell(s(r.w), { shade }), cell(s(r.h), { shade }), cell(s(r.l), { shade }), cell("", { shade }),
      ...r.vals.map(v => cell(fmt(v, r.neg), { shade, bold: r.bold })),
    ] });
  };
  const tbl = rows => new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows });
  const banner = (title, sub) => [
    new Paragraph({ children: [run(title, { bold: true, size: 26, color: "FFFFFF" })], shading: SHADE.navy, spacing: { before: 0, after: 0 } }),
    new Paragraph({ children: [run(`${proj.name}  |  ${sub}  |  Rev: ${proj.revision}  |  Date: ${proj.date}`, { size: 15, color: "FFFFFF" })], shading: SHADE.navy, spacing: { before: 0, after: 80 } }),
  ];

  const children = [];
  sheetForms(form).forEach((form, si) => {
    const calc = computeFCU(form);
    const model = buildModel(form, calc);
    if (si > 0) children.push(new Paragraph({ text: "", pageBreakBefore: true }));
    const isSPL = form.noiseDataType === "splA" || form.noiseDataType === "spl";
    const info = [
      ["PROJECT", proj.name, "CLIENT", proj.client],
      ["CONTRACTOR", proj.contractor, "LOCATION", proj.location],
      ["PREPARED BY", proj.preparedBy, "CHECKED BY", proj.checkedBy],
      ["CALC MODE", modeLabel(form), "NOISE INPUT", (NOISE_LABEL[form.noiseDataType] || "SWL dB(A)") + (isSPL ? ` @ r = ${form.splMeasDist || 1} m` : "")],
      ["REQUIRED NC", "NC " + form.requiredNC, "REVISION", proj.revision],
    ];
    children.push(...banner("FCU ACOUSTIC CALCULATION REPORT", "Duct-Borne Noise Assessment — Fan Coil Unit"));
    children.push(tbl(info.map(r => new TableRow({ children: [
      cell(r[0] + ":", { bold: true, shade: SHADE.lgy, align: AlignmentType.LEFT }), cell(r[1], { align: AlignmentType.LEFT }),
      cell(r[2] + ":", { bold: true, shade: SHADE.lgy, align: AlignmentType.LEFT }), cell(r[3], { align: AlignmentType.LEFT }),
    ] }))), sp());
    children.push(para([run("Sound Power Level — Input Data", { bold: true, size: 16, color: "1E3A5F" })]));
    children.push(tbl([headRow(), ...model.inputRows.map(dataRow)]), sp());

    model.paths.forEach((p, i) => {
      children.push(para([run(`Path ${i + 1} | ${p.title}`, { bold: true, size: 18, color: "1E3A5F" })]));
      children.push(tbl([headRow(), ...p.rows.map(dataRow)]), sp());
    });

    if (calc.combined) {
      children.push(para([run("Summary — Combination of Path Results (Logarithmic Addition)", { bold: true, size: 16, color: "1E3A5F" })]));
      const resShade = model.ncPass ? SHADE.gn : SHADE.rd;
      children.push(tbl([
        headRow(),
        ...combinationRows(form, calc, model).map(dataRow),
        new TableRow({ children: [cell("Required Noise Level @ Receiver", { bold: true, align: AlignmentType.LEFT, span: 5 }), ...Array(N_BANDS - 1).fill(null).map(() => cell("")), cell("NC " + form.requiredNC, { bold: true })] }),
        new TableRow({ children: [cell("Calculated Noise Level at Receiver — NC Rating", { bold: true, align: AlignmentType.LEFT, span: 5, shade: resShade }), ...Array(N_BANDS - 1).fill(null).map(() => cell("", { shade: resShade })), cell(`NC ${calc.calcNC} — ${model.ncPass ? "PASS" : "FAIL"}`, { bold: true, shade: resShade })] }),
      ]), sp());
    }
  });
  children.push(para([run(`Date: ${proj.date}  |  Rev: ${proj.revision}  |  ${FCU_TOOL}`, { size: 13, italic: true, color: "888888" })], { align: AlignmentType.RIGHT }));

  const doc = new Document({ sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 720, right: 600, bottom: 720, left: 600 } } }, children }] });
  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `FCU_Acoustic_Report_${proj.name.replace(/\s+/g, "_")}_Rev${proj.revision}.docx`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ═══════════════════════════════════════════════════════
   DOWNLOAD BUTTON + PREVIEW MODAL (same pattern as the DG report)
═══════════════════════════════════════════════════════ */
export default function FCUReportDownload({ form, project }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(null);
  const [error, setError] = useState("");

  const previewHtml = useMemo(() => (open && form ? buildFCUHTMLReport(form, project) : ""), [open, form, project]);

  if (!form) return null;

  const handle = async type => {
    setLoading(type); setError("");
    try {
      if (type === "pdf") downloadFCUPDF(form, project);
      else await downloadFCUWord(form, project);
    } catch (e) {
      console.error(e);
      setError("Download failed: " + e.message);
    } finally { setLoading(null); }
  };

  const S = {
    overlay: { position: "fixed", inset: 0, zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(10,20,40,.65)", backdropFilter: "blur(4px)" },
    modal: { width: "min(99vw,1100px)", height: "min(96vh,860px)", background: "#fff", borderRadius: 14, boxShadow: "0 24px 60px rgba(0,0,0,.35)", display: "flex", flexDirection: "column", overflow: "hidden", fontFamily: "Inter,sans-serif" },
    head: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 20px", borderBottom: "1.5px solid #E2E8F0", flexShrink: 0, background: "#F8FAFC" },
    preview: { flex: 1, overflow: "hidden", background: "#CBD5E1" },
    foot: { padding: "12px 20px 14px", borderTop: "1.5px solid #E2E8F0", flexShrink: 0, background: "#FAFAFA" },
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "linear-gradient(135deg,#0E9F8E,#065F46)", color: "#fff", border: "none", borderRadius: 10, padding: "10px 20px", fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: "Plus Jakarta Sans,sans-serif" }}>
        <Download size={16} /> Download Report
      </button>

      {open && (
        <div style={S.overlay}>
          <div style={S.modal}>
            <div style={S.head}>
              <div>
                <span style={{ fontSize: 15, fontWeight: 700, color: "#0F172A" }}>FCU Acoustic Report Preview</span>
                <span style={{ fontSize: 11, color: "#64748B", marginLeft: 10 }}>{modeLabel(form)} · A4 Portrait</span>
              </div>
              <button onClick={() => setOpen(false)} type="button" style={{ background: "none", border: "none", cursor: "pointer", color: "#94A3B8", fontSize: 22, lineHeight: 1, padding: "2px 6px" }}>✕</button>
            </div>

            <div style={S.preview}>
              <iframe srcDoc={previewHtml} title="FCU Report Preview" style={{ width: "100%", height: "100%", border: "none" }} sandbox="allow-same-origin" />
            </div>

            <div style={S.foot}>
              {error && <p style={{ fontSize: 11.5, color: "#DC2626", margin: "0 0 8px", textAlign: "center" }}>{error}</p>}
              <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                <button type="button" disabled={!!loading} onClick={() => handle("pdf")}
                  style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 22px", borderRadius: 10, border: "1.5px solid #FECDD3", background: "#FFF1F2", cursor: loading ? "not-allowed" : "pointer", minWidth: 175, opacity: loading && loading !== "pdf" ? 0.6 : 1 }}>
                  <div style={{ width: 34, height: 34, borderRadius: 8, background: "#FEE2E2", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    {loading === "pdf" ? <Loader2 size={16} color="#E11D48" /> : <FileText size={16} color="#E11D48" />}
                  </div>
                  <div style={{ textAlign: "left" }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "#0F172A" }}>Print / Save PDF</div>
                    <div style={{ fontSize: 10, color: "#94A3B8", marginTop: 1 }}>Opens print dialog · A4 Portrait</div>
                  </div>
                </button>
                <button type="button" disabled={!!loading} onClick={() => handle("word")}
                  style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 22px", borderRadius: 10, border: "1.5px solid #BFDBFE", background: "#EFF6FF", cursor: loading ? "not-allowed" : "pointer", minWidth: 175, opacity: loading && loading !== "word" ? 0.6 : 1 }}>
                  <div style={{ width: 34, height: 34, borderRadius: 8, background: "#DBEAFE", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    {loading === "word" ? <Loader2 size={16} color="#1D4ED8" /> : <FileIcon size={16} color="#1D4ED8" />}
                  </div>
                  <div style={{ textAlign: "left" }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "#0F172A" }}>Download Word</div>
                    <div style={{ fontSize: 10, color: "#94A3B8", marginTop: 1 }}>Editable .docx · A4 Portrait</div>
                  </div>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}