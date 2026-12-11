/**
 * FanReportDownload.jsx
 * Report download (PDF / Word) for the Fan Duct-Borne Noise Assessment
 * (Supply fan: Intake + Supply sides | Exhaust fan: Extract + Exhaust sides).
 * Layout follows the DG-SARIA acoustic report (banner, info block, per-path
 * octave-band tables, SWL chart, sound-path diagram, NC curve, summary).
 * Every number comes from the Fan input form state (same equations as FanInputForm);
 * project details come from the project sheet (`project` prop) — nothing is typed here.
 */
import { useState, useMemo } from "react";
import { Loader2, FileText, File as FileIcon, Download } from "lucide-react";

// ─── CONSTANTS & CALCULATIONS (copied verbatim from FanInputForm) ───
// ─── CONSTANTS ───────────────────────────────────────────────────────────────
const BANDS     = [63, 125, 250, 500, 1000, 2000, 4000, 8000];
const BAND_KEYS = ["hz63","hz125","hz250","hz500","hz1000","hz2000","hz4000","hz8000"];

const A_WEIGHT_STD     = [-26.2,-16.1,-8.6,-3.2,0,1.2,1.0,-1.1];
const A_WEIGHT_DISPLAY = [26.2,16.1,8.6,3.2,0,-1.2,-1.0,1.1];
const ENV_CF           = [-4,-2,-1,0,0,0,0,0];

const ELBOW_WIDTH_BREAKS = [200,400,800];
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

const LINED_DEFAULT = {
  A: [0.04,0.08,0.14,0.22,0.32,0.40,0.53,0.53],
  B: [1.959,1.41,0.824,0.5,0.695,0.802,0.451,0.219],
  C: [0.917,0.941,1.079,1.087,0,0,0,0],
};

const NC_ROWS=[
  {nc:15,left:[47,36,29,22,17,14,12,11]},
  {nc:20,left:[51,40,33,26,22,19,17,16]},
  {nc:25,left:[54,44,37,31,27,24,22,21]},
  {nc:30,left:[57,48,41,35,31,29,28,27]},
  {nc:35,left:[60,52,45,40,36,34,33,32]},
  {nc:40,left:[64,56,50,45,41,39,38,37]},
  {nc:45,left:[67,60,54,49,46,44,43,42]},
  {nc:50,left:[71,64,58,54,51,49,48,47]},
  {nc:55,left:[74,67,62,58,56,54,53,52]},
  {nc:60,left:[77,71,67,63,61,59,58,57]},
  {nc:65,left:[80,75,71,68,66,64,63,62]},
];

// ─── HELPERS ─────────────────────────────────────────────────────────────────
function r2(n){return Math.round(n*100)/100;}
function r1(n){return Math.round(n*10)/10;}
const ZERO8=()=>BANDS.map(()=>0);
function mmToFt(mm){return (mm||0)/304.8;}
function mToFt(m){return (m||0)*3.28084;}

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
  const w=Number(width_mm)||0;
  let ri=0;
  if(w>800) ri=3; else if(w>400) ri=2; else if(w>200) ri=1;
  const tbl=lined?ELBOW_LINED_TBL:ELBOW_UNLINED_TBL;
  return tbl[ri].map(v=>r2(-v*n));
}

function calcBranchIL(bW,bH,upW,upH){
  const Ab=mmToFt(bW)*mmToFt(bH),Au=mmToFt(upW)*mmToFt(upH);
  if(Ab<=0||Au<=0) return 0;
  return r2(10*Math.log10(Ab/(Au+Ab)));
}

// ERL Case 1 — DG acoustic formula
// ERL = 10·log10[1 + (a1·c0/(π·f·D))²] × −1
// D = sqrt(4·Area/π) in ft, a1=0.7, c0=1125.33 ft/s
function calcERLAcoustic(w_mm,h_mm){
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

// Distance effect: 10·log10(Q/(4πr²)) — scalar applied equally to all bands
function calcDistEffScalar(r_m,Q=2){
  const r=Math.max(0.01,Number(r_m)||1);
  return r2(10*Math.log10(Number(Q)/(4*Math.PI*r*r)));
}

// Space/Room Effect — Schultz formula per band
function calcSchultz(len,wid,hei,dist){
  const V=Number(len)*Number(wid)*Number(hei),r=Math.max(0.01,Number(dist)||1.5);
  if(V<=0) return ZERO8();
  return BANDS.map(f=>r2(-10*Math.log10(r)-5*Math.log10(V)-3*Math.log10(f)+12));
}

function getRoomEff(mode,rL,rW,rH,rD,dD,dQ){
  if(mode==="spaceRoom") return calcSchultz(rL,rW,rH,rD);
  if(mode==="distEffect"){
    const s=calcDistEffScalar(dD,dQ);
    return BANDS.map(()=>s);
  }
  return ZERO8();
}

function logSum(arrays){
  if(!arrays||!arrays.length) return ZERO8();
  return BANDS.map((_,i)=>r1(10*Math.log10(arrays.reduce((s,a)=>s+Math.pow(10,(a[i]||0)/10),0))));
}

function calcNCRating(lp){
  for(const row of NC_ROWS){ if(!lp.some((v,i)=>v>row.left[i])) return row.nc; } return ">65";
}

// Duct chain calculation
function calcDuctChain(ducts){
  return ducts.map((d,idx)=>{
    const isLined=d.type==="lined";
    const ductIL=isLined
      ?calcLinedIL(d.width_mm,d.height_mm,d.length_m,d.liningThick,d.coeffA)
      :calcUnlinedIL(d.width_mm,d.height_mm,d.length_m);
    const elbowN=Number(d.elbows)||0;
    const elbowIL=elbowN>0?calcElbowIL(d.width_mm,elbowN,isLined):ZERO8();
    const prev=idx>0?ducts[idx-1]:null;
    const branchDB=(d.branchIncluded&&prev)?calcBranchIL(d.width_mm,d.height_mm,prev.width_mm,prev.height_mm):0;
    const totalIL=BANDS.map((_,i)=>r2(ductIL[i]+elbowIL[i]+branchDB));
    return {ductIL,elbowIL,branchDB,totalIL,d};
  });
}
// ─── SHEET CALCULATION ENGINE ─────────────────────────────────────────────────
function calcSheet(sheet,applyEnv){
  const swlArr=BAND_KEYS.map(k=>Number(sheet.swl[k])||0);
  const ductResults=calcDuctChain(sheet.ducts||[]);
  const allDuctIL=BANDS.map((_,i)=>ductResults.reduce((s,r)=>s+r.totalIL[i],0));
  const envArr=applyEnv?ENV_CF:ZERO8();
  const erlArr=sheet.erlOn?calcERLAcoustic(sheet.erlW,sheet.erlH):ZERO8();
  const roomEff=getRoomEff(sheet.roomMode,sheet.roomLen,sheet.roomWid,sheet.roomHei,sheet.roomDist,sheet.distDist,sheet.distQ);
  // Chain: SWL + ENV + allDuctIL + ERL + roomEff = Lp before attenuator
  const lpBeforeAtten=swlArr.map((_,i)=>r1(swlArr[i]+envArr[i]+allDuctIL[i]+erlArr[i]+roomEff[i]));
  // Attenuator IL (sum all attenuators)
  let attenIL=ZERO8();
  if(sheet.attenuatorOn&&sheet.attenuators){
    attenIL=BANDS.map((_,i)=>r2(sheet.attenuators.reduce((s,a)=>s+(Number(BAND_KEYS.map(k=>a.il[k])[i])||0),0)));
  }
  const totalLp=lpBeforeAtten.map((v,i)=>r1(v+attenIL[i]));
  return {swlArr,envArr,ductResults,allDuctIL,erlArr,roomEff,lpBeforeAtten,attenIL,totalLp};
}

/* ═══════════════════════════════════════════════════════
   REPORT MODEL — every number below comes from calcSheet(form[sheet])
═══════════════════════════════════════════════════════ */
const N_BANDS = 8;
const TOTAL_COLS = 13;
const FAN_TOOL = "DG-SARIA Acoustic Calculator — Fan Module";
const SHEET_META = {
  intake:  { label: "Intake Air Side",  color: "#0E9F8E" },
  supply:  { label: "Supply Air Side",  color: "#6366F1" },
  extract: { label: "Extract Air Side", color: "#F59E0B" },
  exhaust: { label: "Exhaust Air Side", color: "#EF4444" },
};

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
const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const todayStr = () => new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

function projectView(project) {
  const rev = pv(project, "revision");
  return {
    name: esc(pv(project, "name", "projectName")),
    client: esc(pv(project, "clientName", "client")),
    contractor: esc(pv(project, "contractorName", "contractor")),
    location: esc(pv(project, "location")),
    preparedBy: esc(pv(project, "preparedBy")),
    checkedBy: esc(pv(project, "checkedBy")),
    revision: rev === "—" ? "00" : esc(rev),
    date: todayStr(),
  };
}

const fanTypeLabel = form => (form.fanType === "supply" ? "Supply Fan (Intake Air + Supply Air)" : "Exhaust Fan (Extract Air + Exhaust Air)");

/* Mirrors FanInputForm: active sheet -> calcSheet(sheet, sheet.envOn), required NC in form[`${key}_requiredNC`] (default 40) */
function computeFan(form) {
  const keys = form.fanType === "supply" ? ["intake", "supply"] : ["extract", "exhaust"];
  return keys.map(key => {
    const sheet = form[key];
    const calc = calcSheet(sheet, sheet.envOn || false);
    const requiredNC = Number(form[`${key}_requiredNC`] || 40);
    const ncRow = NC_ROWS.find(r => r.nc === requiredNC) || NC_ROWS[5];
    const calcNC = calcNCRating(calc.totalLp);
    const pass = typeof calcNC === "number" && calcNC <= requiredNC;
    const excess = calc.totalLp.map((v, i) => r1(v - ncRow.left[i]));
    return { key, label: SHEET_META[key].label, color: SHEET_META[key].color, sheet, calc, requiredNC, ncRow, calcNC, pass, excess };
  });
}

function sheetRows(S) {
  const { sheet, calc } = S;
  const rows = [];
  rows.push({ label: "Sound Power Level — Lw (dB)", vals: calc.swlArr, cls: "gy", bold: true });
  if (sheet.envOn) rows.push({ label: "Environmental Correction Factor", vals: calc.envArr });
  calc.ductResults.forEach((res, idx) => {
    const d = res.d;
    const lined = d.type === "lined";
    if (idx > 0 && d.branchIncluded) {
      rows.push({ label: `${esc(d.label)} — Branch Power Division IL`, w: d.width_mm, h: d.height_mm, l: "", vals: BANDS.map(() => res.branchDB), neg: true });
    }
    rows.push({
      label: `${esc(d.label)} — ${lined ? `Lined Duct IL (${d.liningThick} in lining)` : "Unlined Duct IL"}`,
      w: d.width_mm, h: d.height_mm, l: d.length_m, vals: res.ductIL, neg: true,
    });
    if (Number(d.elbows) > 0) {
      rows.push({ label: `${esc(d.label)} — Elbow IL (${d.elbows} nos)`, w: d.width_mm, h: "", l: d.elbows, vals: res.elbowIL, neg: true });
    }
  });
  if (sheet.erlOn) {
    rows.push({ label: `End Reflection Factor — ${sheet.erlW} × ${sheet.erlH} mm`, w: sheet.erlW, h: sheet.erlH, l: "1", vals: calc.erlArr, neg: true });
  }
  if (sheet.roomMode === "spaceRoom") {
    rows.push({ label: `Space / Room Effect @ Receiver — Schultz (r = ${sheet.roomDist} m, V = ${r2(sheet.roomLen * sheet.roomWid * sheet.roomHei)} m³)`, w: sheet.roomWid, h: sheet.roomHei, l: sheet.roomLen, vals: calc.roomEff });
  } else if (sheet.roomMode === "distEffect") {
    rows.push({ label: `Distance Effect @ Receiver — 10·Log(Q/4πr²), r = ${sheet.distDist || 3} m, Q = ${sheet.distQ || 2}`, vals: calc.roomEff });
  }
  const hasAtt = !!(sheet.attenuatorOn && sheet.attenuators);
  rows.push({ label: "Lp @ Receiver — Before Attenuator (dB)", vals: calc.lpBeforeAtten, cls: hasAtt ? "lgy" : "ayl", bold: true });
  if (hasAtt) {
    sheet.attenuators.forEach((a, ai) => {
      rows.push({ label: `${esc(a.model || `SA ${ai + 1}`)} — Insertion Loss (dB)`, vals: BAND_KEYS.map(k => Number(a.il[k]) || 0) });
    });
    rows.push({ label: "Total Lp @ Receiver — After Attenuator (dB)", vals: calc.totalLp, cls: "ayl", bold: true });
  }
  rows.push({ label: `Required Noise Level: NC ${S.requiredNC} (dB)`, vals: S.ncRow.left, cls: "lgy" });
  rows.push({ label: "Excess above NC Criterion (dB)", vals: S.excess, cls: "yl", bold: true });
  return rows;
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
  const lpPts = lpArr.map((v, i) => ({ x: xPx(i) + bW / 2, y: yPx(Math.min(yMax, Math.max(yMin, v))) }));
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

function spreadLabelY(items, minGap = 9) {
  const sorted = items.map(it => ({ ...it })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < sorted.length; k++) {
    if (sorted[k].y - sorted[k - 1].y < minGap) sorted[k].y = sorted[k - 1].y + minGap;
  }
  return sorted;
}

function buildNCCurveGraph(pathLps, reqNC) {
  const SW = 770, SH = 320;
  const padL = 55, padR = 190, padT = 30, padB = 55;
  const cW = SW - padL - padR, cH = SH - padT - padB;
  const freqLabels = ["63", "125", "250", "500", "1k", "2k", "4k", "8k"];
  const allLp = Object.values(pathLps).flat().filter(v => typeof v === "number" && !isNaN(v));
  const highest = allLp.length ? Math.max(...allLp) : 0;
  const yMin = 0;   // negative Lp values are treated as 0 dB on the graph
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
  const labelItems = [];
  NC_ROWS.forEach((row, ri) => {
    const isReq = row.nc === Number(reqNC);
    const col = ncRamp[ri % ncRamp.length];
    const pts = row.left.map((v, i) => `${xPx(i).toFixed(1)},${yPx(v).toFixed(1)}`).join(" ");
    ncLines += `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="${isReq ? 2.5 : 1}" opacity="${isReq ? 1 : 0.75}"/>`;
    if (isReq) ncLines += `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="4" opacity="0.2"/>`;
    labelItems.push({ y: yPx(row.left[7]) + 3.5, col, bold: isReq, text: `NC-${row.nc}${isReq ? " ✓" : ""}` });
  });
  spreadLabelY(labelItems).forEach(it => {
    ncLabels += `<text x="${(padL + cW + 4).toFixed(1)}" y="${it.y.toFixed(1)}" font-size="7.5" fill="${it.col}" font-weight="${it.bold ? "bold" : "normal"}">${it.text}</text>`;
  });
  const pathColors = ["#16a34a", "#2563eb", "#a855f7", "#111827"];
  let lpLines = "";
  Object.entries(pathLps).forEach(([name, lpArr], pi) => {
    const col = pathColors[pi % pathColors.length];
    const clamp = v => yPx(Math.max(yMin, Math.min(v, yMax))).toFixed(1);
    const pts = lpArr.map((v, i) => `${xPx(i).toFixed(1)},${clamp(v)}`).join(" ");
    lpLines += `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2.6" stroke-dasharray="7,3"/>`;
    lpArr.forEach((v, i) => {
      lpLines += `<circle cx="${xPx(i).toFixed(1)}" cy="${clamp(v)}" r="3.8" fill="${col}" stroke="#fff" stroke-width="0.8"/>`;
    });
    const lY = padT + 12 + pi * 17, lgX = padL + cW + 62;
    lpLines += `<line x1="${lgX}" y1="${lY}" x2="${lgX + 18}" y2="${lY}" stroke="${col}" stroke-width="2.2" stroke-dasharray="7,3"/>`;
    lpLines += `<circle cx="${lgX + 9}" cy="${lY}" r="3.5" fill="${col}" stroke="#fff" stroke-width="0.8"/>`;
    lpLines += `<text x="${lgX + 22}" y="${lY + 4}" font-size="7.5" fill="${col}" font-weight="bold">${name}</text>`;
  });
  return `
<div style="margin:8px 0 14px;page-break-inside:avoid">
  <div style="font-family:'Times New Roman',serif;font-size:8.5pt;font-weight:bold;color:#1e3a5f;margin-bottom:3px;text-align:center">
    Fig. 3 — NC (Noise Criteria) Curves with Calculated Sound Pressure Levels &nbsp;|&nbsp; Required: NC-${reqNC}
  </div>
  <svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}" style="max-width:100%;height:auto;display:block;margin:0 auto;border:1.5px solid #bfdbfe;background:#f8fafc;border-radius:3px">
    ${grid}
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + cH}" stroke="#334155" stroke-width="1.2"/>
    <line x1="${padL}" y1="${padT + cH}" x2="${padL + cW}" y2="${padT + cH}" stroke="#334155" stroke-width="1.2"/>
    ${ncLines}${ncLabels}${lpLines}
    <text x="${padL - 40}" y="${padT + cH / 2}" transform="rotate(-90,${padL - 40},${padT + cH / 2})" text-anchor="middle" font-size="8.5" fill="#334155">Sound Pressure Level, Lp (dB)</text>
    <text x="${padL + cW / 2}" y="${SH - 8}" text-anchor="middle" font-size="8.5" fill="#334155">Octave Band Centre Frequency (Hz)</text>
    <text x="${padL + cW + 62}" y="${padT - 8}" font-size="7.5" fill="#1e3a5f" font-weight="bold">Lp paths:</text>
  </svg>
</div>`;
}

/* ═══════════════════════════════════════════════════════
   SOUND TRANSMISSION PATH DIAGRAM (drawn from the form: fan, ducts, attenuators, ERL, receiver)
═══════════════════════════════════════════════════════ */
function buildFanDiagram(S, uid) {
  const f = n => (+n).toFixed(1);
  const sheet = S.sheet;
  const PC = S.color;
  const trunc = (t, n) => { t = String(t ?? ""); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
  const mode = sheet.roomMode;
  const dist = mode === "spaceRoom" ? sheet.roomDist : mode === "distEffect" ? (sheet.distDist || 3) : "–";

  const SW = 1100, SH = 394;
  const LWX = 60, WT = 36, IL = LWX + WT;            // left wall / fan-room interior start
  const PX0 = 700, PX1 = PX0 + WT;                     // wall between fan room and receiver zone
  const RWX = 1024;                                    // receiver-room right wall
  const TS0 = 24, TS1 = 66;                            // top slab
  const FL0 = 330, FL1 = 372;                          // floor slab
  const cy = 226;                                      // duct centre line
  const MK = `fmk-${uid}`, GS = `fgs-${uid}`, GW = `fgw-${uid}`, GC = `fgc-${uid}`, GD = `fgd-${uid}`, GL = `fgl-${uid}`, GA = `fga-${uid}`;
  const defs = `
    <marker id="${MK}" markerUnits="userSpaceOnUse" markerWidth="18" markerHeight="14" refX="15" refY="7" orient="auto"><polygon points="0 0,18 7,0 14" fill="${PC}"/></marker>
    <linearGradient id="${GS}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#c5d5db"/><stop offset="40%" stop-color="#8fa3ad"/><stop offset="100%" stop-color="#3d5a63"/></linearGradient>
    <linearGradient id="${GW}" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#c5d5db"/><stop offset="50%" stop-color="#a8bfc7"/><stop offset="100%" stop-color="#4a6670"/></linearGradient>
    <linearGradient id="${GC}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#5a6880"/><stop offset="60%" stop-color="#4a5568"/><stop offset="100%" stop-color="#2d3748"/></linearGradient>
    <linearGradient id="${GD}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f1f5f9"/><stop offset="50%" stop-color="#cbd5e1"/><stop offset="100%" stop-color="#94a3b8"/></linearGradient>
    <linearGradient id="${GL}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fde68a"/><stop offset="50%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#b45309"/></linearGradient>
    <linearGradient id="${GA}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#d9f99d"/><stop offset="50%" stop-color="#84cc16"/><stop offset="100%" stop-color="#4d7c0f"/></linearGradient>`;

  const slab = (x, y, w, h, lbl) => {
    let dots = "";
    const cols = Math.max(1, Math.floor(w / 28));
    for (let r = 1; r <= 3; r++) for (let c = 1; c <= cols; c++) {
      const dx = x + c * (w / (cols + 1)), dy = y + r * (h / 4);
      dots += `<circle cx="${f(dx)}" cy="${f(dy)}" r="5" fill="#1e4d5f"/><circle cx="${f(dx)}" cy="${f(dy)}" r="3.5" fill="#0f2733"/>`;
    }
    return `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="url(#${GS})" stroke="#3d5a63" stroke-width="2.5"/>${dots}
      <text x="${f(x + w / 2)}" y="${f(y + h / 2 + 5)}" text-anchor="middle" font-size="11" font-weight="bold" fill="white" font-family="Arial" letter-spacing="1">${lbl}</text>`;
  };
  const wall = (x, y, w, h, lbl) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="url(#${GW})" stroke="#4a6670" stroke-width="2.5"/>
    <text x="${f(x + w / 2)}" y="${f(y + h / 2 + 4)}" text-anchor="middle" font-size="9" font-weight="bold" fill="#2c4a55" font-family="Arial" transform="rotate(-90,${f(x + w / 2)},${f(y + h / 2)})">${lbl}</text>`;
  const tag = (x, y, txt, w) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="20" fill="#334155" rx="3"/><text x="${f(x + 8)}" y="${f(y + 14)}" font-size="10.5" font-weight="bold" fill="#e2e8f0" font-family="Arial">${txt}</text>`;
  const badge = (cx, cy2, txt) => {
    const bw = txt.length * 7.6 + 26;
    return `<rect x="${f(cx - bw / 2 + 2)}" y="${f(cy2 - 11)}" width="${f(bw)}" height="24" fill="#00000030" rx="7"/>
      <rect x="${f(cx - bw / 2)}" y="${f(cy2 - 13)}" width="${f(bw)}" height="24" fill="${PC}" rx="7"/>
      <text x="${f(cx)}" y="${f(cy2 + 4)}" text-anchor="middle" font-size="11" font-weight="bold" fill="white" font-family="Arial">${txt}</text>`;
  };

  // ── structure ──
  let svg = `<defs>${defs}</defs><rect width="${SW}" height="${SH}" fill="#f1f5f9"/>`;
  if (mode === "spaceRoom") {
    svg += `<rect x="${IL}" y="${TS1}" width="${RWX - IL}" height="${FL0 - TS1}" fill="#fdfcf7" stroke="#7b96a0" stroke-width="1.5"/>
      ${slab(IL, TS0, RWX - IL, TS1 - TS0, "RC CEILING SLAB")}
      ${slab(IL, FL0, RWX - IL, FL1 - FL0, "RC FLOOR SLAB")}
      ${wall(LWX, TS0, WT, FL1 - TS0, "RC WALL")}
      ${wall(RWX, TS0, WT, FL1 - TS0, "RC WALL")}
      ${wall(PX0, TS1, WT, FL0 - TS1, "RC WALL")}`;
    svg += tag(IL + 12, TS1 + 8, "FAN ROOM (Source Room)", 190);
    svg += tag(PX1 + 12, TS1 + 8, "RECEIVER ROOM", 130);
    svg += `<text x="${PX1 + 14}" y="${TS1 + 42}" text-anchor="start" font-size="10" fill="#475569" font-family="Arial" font-weight="bold">L=${sheet.roomLen} × W=${sheet.roomWid} × H=${sheet.roomHei} m</text>`;
  } else {
    svg += `<rect x="${PX1}" y="${TS0}" width="${SW - PX1 - 10}" height="${FL0 - TS0}" fill="#eaf4ff"/>
      <rect x="${PX1}" y="${FL0}" width="${SW - PX1 - 10}" height="${FL1 - FL0}" fill="#d6c7a1" stroke="#a8946a" stroke-width="2"/>
      <text x="${(PX1 + SW - 10) / 2}" y="${FL0 + 27}" text-anchor="middle" font-size="11" font-weight="bold" fill="#6b5a35" font-family="Arial" letter-spacing="1">GROUND</text>
      <rect x="${IL}" y="${TS1}" width="${PX0 - IL}" height="${FL0 - TS1}" fill="#fdfcf7" stroke="#7b96a0" stroke-width="1.5"/>
      ${slab(IL, TS0, PX1 - IL, TS1 - TS0, "RC ROOF / CEILING SLAB")}
      ${slab(IL, FL0, PX1 - IL, FL1 - FL0, "RC FLOOR SLAB")}
      ${wall(LWX, TS0, WT, FL1 - TS0, "RC WALL")}
      ${wall(PX0, TS1, WT, FL0 - TS1, "RC WALL")}`;
    svg += tag(IL + 12, TS1 + 8, "FAN ROOM (Source Room)", 190);
    svg += tag(PX1 + 12, TS1 + 8, mode === "distEffect" ? `OPEN AREA — free field (Q = ${sheet.distQ || 2})` : "RECEIVER", mode === "distEffect" ? 250 : 100);
  }

  // ── fan (source box, same style as the FCU unit) ──
  const fx = 130, fw = 120, fh = 130, fy = FL0 - fh;
  svg += `<rect x="${fx - 10}" y="${FL0 - 10}" width="${fw + 20}" height="10" fill="#334155" rx="2"/>
    <rect x="${fx + 3}" y="${fy + 3}" width="${fw}" height="${fh}" fill="#00000020" rx="5"/>
    <rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" fill="url(#${GC})" stroke="#1e293b" stroke-width="2.5" rx="5"/>
    <circle cx="${fx + fw / 2}" cy="${fy + 48}" r="30" fill="#3a6070" stroke="#2d4a5a" stroke-width="2"/>
    <circle cx="${fx + fw / 2}" cy="${fy + 48}" r="8" fill="#1a3040"/>
    ${[0, 1, 2, 3].map(k => { const a = k * Math.PI / 2 + 0.4; return `<line x1="${fx + fw / 2}" y1="${fy + 48}" x2="${f(fx + fw / 2 + Math.cos(a) * 26)}" y2="${f(fy + 48 + Math.sin(a) * 26)}" stroke="#93c5fd" stroke-width="4" stroke-linecap="round"/>`; }).join("")}
    <text x="${fx + fw / 2}" y="${fy + 105}" text-anchor="middle" font-size="15" font-weight="bold" fill="#fff" font-family="Arial">FAN</text>
    <text x="${fx + fw / 2}" y="${fy + 121}" text-anchor="middle" font-size="9" fill="#cbd5e1" font-family="Arial">${esc(trunc(sheet.modelNumber || "", 18))}</text>`;

  // ── duct chain: ducts, then attenuators, then grill (same order as the calculation) ──
  const segs = [];
  (sheet.ducts || []).forEach(d => segs.push({
    kind: d.type === "lined" ? "lined" : "duct", title: trunc(d.label, 16),
    l2: `${d.width_mm}×${d.height_mm} mm`,
    l3: `L=${d.length_m} m${Number(d.elbows) > 0 ? `, ${d.elbows} elbow` : ""}`,
    l4: d.type === "lined" ? `lined ${d.liningThick}"` : "unlined",
  }));
  if (sheet.attenuatorOn && sheet.attenuators) {
    sheet.attenuators.forEach((a, ai) => segs.push({ kind: "att", title: trunc(a.model || `Attenuator ${ai + 1}`, 16), l2: "Sound attenuator", l3: "", l4: "" }));
  }
  const xA = fx + fw, grillW = 18, xGrill = PX1 + 30;
  const xB = xGrill - 2;
  const n = Math.max(1, segs.length);
  const segW = (xB - xA) / n;
  const fs = segW < 100 ? 8 : 9;
  segs.forEach((e, i) => {
    const x = xA + i * segW;
    const dh = e.kind === "att" ? 64 : 44;
    const y = cy - dh / 2;
    const fill = e.kind === "lined" ? GL : e.kind === "att" ? GA : GD;
    const stroke = e.kind === "lined" ? "#78350f" : e.kind === "att" ? "#365314" : "#475569";
    svg += `<rect x="${f(x)}" y="${f(y)}" width="${f(segW)}" height="${dh}" fill="url(#${fill})" stroke="${stroke}" stroke-width="2"/>`;
    if (e.kind === "att") for (let k = 1; k <= 4; k++) svg += `<line x1="${f(x + segW * k / 5)}" y1="${f(y + 4)}" x2="${f(x + segW * k / 5)}" y2="${f(y + dh - 4)}" stroke="#365314" stroke-width="3" opacity="0.5"/>`;
    const lines = [e.l2, e.l3, e.l4].filter(Boolean);
    svg += `<text x="${f(x + segW / 2)}" y="${f(y - 8)}" text-anchor="middle" font-size="${fs + 1}" font-weight="bold" fill="#1e293b" font-family="Arial">${esc(e.title)}</text>`;
    lines.forEach((t, li) => { svg += `<text x="${f(x + segW / 2)}" y="${f(y + dh + 13 + li * 11)}" text-anchor="middle" font-size="${fs}" fill="#334155" font-family="Arial">${esc(t)}</text>`; });
  });
  // grill / open end
  if (sheet.erlOn) {
    svg += `<rect x="${xGrill - 2}" y="${cy - 40}" width="${grillW}" height="80" fill="#fecaca" stroke="#b91c1c" stroke-width="2.5" rx="2"/>
      ${[-30, -20, -10, 0, 10, 20, 30].map(o => `<line x1="${xGrill}" y1="${cy + o}" x2="${xGrill + grillW - 4}" y2="${cy + o}" stroke="#b91c1c" stroke-width="1.5"/>`).join("")}
      <text x="${xGrill - 2}" y="${cy - 48}" text-anchor="start" font-size="9" font-weight="bold" fill="#b91c1c" font-family="Arial">GRILL / DIFFUSER</text>
      <text x="${xGrill + 7}" y="${cy + 56}" text-anchor="middle" font-size="9" fill="#b91c1c" font-family="Arial">${sheet.erlW}×${sheet.erlH} mm</text>`;
  } else {
    svg += `<text x="${xGrill + 7}" y="${cy - 30}" text-anchor="middle" font-size="9" font-weight="bold" fill="#475569" font-family="Arial">OPEN END</text>`;
  }

  // ── sound path arrows ──
  const rx = mode === "spaceRoom" ? 925 : 940, ry = 262;
  svg += `<line x1="${xA + 6}" y1="${cy}" x2="${xGrill - 4}" y2="${cy}" stroke="${PC}" stroke-width="2" opacity="0.3"/>
    <path d="M ${xA + 6} ${cy} L ${xGrill - 6} ${cy}" fill="none" stroke="${PC}" stroke-width="5" stroke-dasharray="13,5" stroke-linecap="round" marker-end="url(#${MK})"/>
    <path d="M ${xGrill + grillW + 4} ${cy} L ${rx - 20} ${ry - 16}" fill="none" stroke="${PC}" stroke-width="5" stroke-dasharray="13,5" stroke-linecap="round" marker-end="url(#${MK})"/>`;
  svg += badge(230, 130, S.label.toUpperCase());
  svg += `<circle cx="${rx}" cy="${ry}" r="22" fill="${PC}" opacity="0.15" stroke="${PC}" stroke-width="2"/>
    <circle cx="${rx}" cy="${ry}" r="16" fill="white" stroke="${PC}" stroke-width="2.5"/>
    <text x="${rx}" y="${ry + 4}" text-anchor="middle" font-size="9" font-weight="bold" fill="${PC}" font-family="Arial">R</text>
    <text x="${rx}" y="${ry + 36}" text-anchor="middle" font-size="9" font-weight="bold" fill="${PC}" font-family="Arial">Receiver</text>
    <text x="${rx}" y="${ry + 48}" text-anchor="middle" font-size="9" fill="${PC}" font-family="Arial">${dist}${dist === "–" ? "" : " m"}</text>`;

  return `
<div style="margin:10px 0 14px;page-break-inside:avoid;overflow:hidden">
  <div style="font-family:'Times New Roman',serif;font-size:9.5pt;font-weight:bold;color:#1e3a5f;margin-bottom:6px;text-align:center;letter-spacing:0.06em;text-transform:uppercase">
    Fig. 2 &mdash; Space Geometry &amp; Sound Transmission Path &nbsp;&bull;&nbsp; ${esc(S.label)}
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
  const s = x => (x === undefined || x === null || x === "" ? "" : isNaN(Number(x)) ? esc(x) : r2(Number(x)));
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
      <div class="report-banner-right" style="margin-top:2px">${FAN_TOOL}</div>
    </td>
  </tr>
  </table>
</div>`;
}

const footer = proj => `<div class="footer-line">Date: ${proj.date} &nbsp;|&nbsp; Rev: ${proj.revision} &nbsp;|&nbsp; Generated by ${FAN_TOOL}</div>`;

function infoBlock(form, proj, S) {
  const td = (t, b) => `<td style="border:none;${b ? "width:14%;font-weight:bold;" : "width:36%;"}font-size:8.5pt;padding:1px 3px">${t}</td>`;
  const sh = S.sheet;
  const v = x => (x && String(x).trim() ? esc(x) : "—");
  return `
<div class="info-block">
  <div class="section-label">Project & Calculation Information</div>
  <table style="border:none;border-collapse:collapse;width:100%">
  <tr>${td("PROJECT:", 1)}${td(proj.name)}${td("CLIENT:", 1)}${td(proj.client)}</tr>
  <tr>${td("CONTRACTOR:", 1)}${td(proj.contractor)}${td("LOCATION:", 1)}${td(proj.location)}</tr>
  <tr>${td("PREPARED BY:", 1)}${td(proj.preparedBy)}${td("CHECKED BY:", 1)}${td(proj.checkedBy)}</tr>
  <tr>${td("FAN:", 1)}${td(v(form.fanName))}${td("FAN TYPE:", 1)}${td(fanTypeLabel(form))}</tr>
  <tr>${td("EQUIPMENT ID:", 1)}${td(v(sh.equipmentId))}${td("NOISE PATH:", 1)}${td(v(sh.noisePath || S.label))}</tr>
  <tr>${td("MODEL NO.:", 1)}${td(v(sh.modelNumber))}${td("UNIT LOCATION:", 1)}${td(v(sh.unitLocation))}</tr>
  <tr>${td("RECEIVER:", 1)}${td(v(sh.receiverLocation))}${td("REQUIRED NC:", 1)}${td("NC " + S.requiredNC)}</tr>
  </table>
</div>`;
}

export function buildFanHTMLReport(form, project) {
  const sheets = computeFan(form);
  const proj = projectView(project);

  const pages = sheets.map((S, i) => {
    const rows = sheetRows(S);
    const cls = S.pass ? "gn" : "rd";
    const ncGraph = buildNCCurveGraph({ [S.label]: S.calc.totalLp }, S.requiredNC);
    return `
${i > 0 ? `<div class="pg"></div>` : ""}
<div class="page">
${pageBanner("FAN ACOUSTIC CALCULATION REPORT", `${esc(S.label)} — Duct-Borne Noise Assessment`, proj)}
${infoBlock(form, proj, S)}
<div class="chart-section">
  <div class="section-label">Acoustic Calculation — Octave Band Analysis</div>
  <table>${COLGROUP}
  <thead>
    <tr><th colspan="${TOTAL_COLS}" style="background:#1e3a5f;color:#fff;font-size:9pt;text-align:left;padding:4px 6px">Path ${i + 1} &nbsp;|&nbsp; ${esc(S.label)}</th></tr>
    ${bandHeadRow()}
  </thead>
  <tbody>
    ${rows.map(htmlDataRow).join("")}
    <tr>
      <td class="l bold" colspan="5">Required Noise Level @ Receiver</td>
      ${Array(N_BANDS - 1).fill(`<td></td>`).join("")}<td class="c bold">NC ${S.requiredNC}</td>
    </tr>
    <tr>
      <td class="l bold ${cls}" colspan="5"><b>Calculated Noise Level at Receiver — NC Rating</b></td>
      ${Array(N_BANDS - 1).fill(`<td class="${cls}"></td>`).join("")}
      <td class="c bold ${cls}"><b>NC ${S.calcNC} — ${S.pass ? "PASS" : "FAIL"}</b></td>
    </tr>
  </tbody></table>
</div>
${buildFanDiagram(S, "f" + (i + 1))}
${footer(proj)}
</div>
<div class="pg"></div>
<div class="page">
${pageBanner("FAN ACOUSTIC CALCULATION REPORT", `${esc(S.label)} — Charts`, proj)}
${buildSWLBarChart(S.calc.swlArr, S.calc.totalLp, esc(S.label))}
${ncGraph}
${footer(proj)}
</div>`;
  }).join("");

  // Summary of both sides
  const sumRows = [];
  sheets.forEach(S => {
    sumRows.push({ label: `${esc(S.label)} — Total Lp @ Receiver (dB)`, vals: S.calc.totalLp, cls: "ayl", bold: true });
    sumRows.push({ label: `${esc(S.label)} — NC ${S.requiredNC} Criterion (dB)`, vals: S.ncRow.left, cls: "lgy" });
    sumRows.push({ label: `${esc(S.label)} — Excess above NC Criterion (dB)`, vals: S.excess, cls: "yl", bold: true });
  });
  const resultRows = sheets.map(S => {
    const cls = S.pass ? "gn" : "rd";
    return `<tr>
      <td class="l bold ${cls}" colspan="5"><b>${esc(S.label)} — Required NC ${S.requiredNC} | Calculated Noise Level at Receiver</b></td>
      ${Array(N_BANDS - 1).fill(`<td class="${cls}"></td>`).join("")}
      <td class="c bold ${cls}"><b>NC ${S.calcNC} — ${S.pass ? "PASS" : "FAIL"}</b></td>
    </tr>`;
  }).join("");
  const summary = `
<div class="pg"></div>
<div class="page">
${pageBanner("FAN ACOUSTIC CRITERIA — SUMMARY", "All Paths Summary", proj)}
<div class="chart-section">
  <div class="section-label">Summary — ${fanTypeLabel(form)}</div>
  <table>${COLGROUP}
  <thead>
    <tr><th colspan="5">Path Results at Receiver</th><th colspan="${N_BANDS}">Octave Band Frequency (Hz)</th></tr>
    ${bandHeadRow()}
  </thead>
  <tbody>${sumRows.map(htmlDataRow).join("")}${resultRows}</tbody></table>
</div>
${footer(proj)}
</div>`;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<title>Fan Acoustic Calculation Report — ${proj.name}</title>
<style>${CSS}</style>
</head><body>${pages}${summary}</body></html>`;
}

/* ═══════════════════════════════════════════════════════
   PDF / WORD DOWNLOAD
═══════════════════════════════════════════════════════ */
export function downloadFanPDF(form, project) {
  const html = buildFanHTMLReport(form, project);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, "_blank");
  if (win) {
    win.onload = () => { setTimeout(() => { win.focus(); win.print(); }, 800); };
  } else {
    const a = document.createElement("a");
    a.href = url; a.download = "Fan_Acoustic_Report.html"; a.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const plain = s => String(s ?? "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

export async function downloadFanWord(form, project) {
  const { Document, Packer, Paragraph, Table, TableRow, TableCell, TextRun, AlignmentType, BorderStyle, WidthType, ShadingType } = await import("docx");
  const sheets = computeFan(form);
  const proj = projectView(project);
  const P = s => plain(s);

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
      cell(P(r.label), { shade, bold: r.bold, align: AlignmentType.LEFT }),
      cell(s(r.w), { shade }), cell(s(r.h), { shade }), cell(s(r.l), { shade }), cell("", { shade }),
      ...r.vals.map(v => cell(fmt(v, r.neg), { shade, bold: r.bold })),
    ] });
  };
  const tbl = rows => new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows });
  const banner = (title, sub) => [
    new Paragraph({ children: [run(title, { bold: true, size: 26, color: "FFFFFF" })], shading: SHADE.navy, spacing: { before: 0, after: 0 } }),
    new Paragraph({ children: [run(`${P(proj.name)}  |  ${sub}  |  Rev: ${P(proj.revision)}  |  Date: ${proj.date}`, { size: 15, color: "FFFFFF" })], shading: SHADE.navy, spacing: { before: 0, after: 80 } }),
  ];
  const dash = x => (x && String(x).trim() ? String(x) : "—");

  const children = [];
  sheets.forEach((S, i) => {
    const sheet = S.sheet;
    children.push(...banner("FAN ACOUSTIC CALCULATION REPORT", `${S.label} — Duct-Borne Noise Assessment`));
    const info = [
      ["PROJECT", P(proj.name), "CLIENT", P(proj.client)],
      ["CONTRACTOR", P(proj.contractor), "LOCATION", P(proj.location)],
      ["PREPARED BY", P(proj.preparedBy), "CHECKED BY", P(proj.checkedBy)],
      ["FAN", dash(form.fanName), "FAN TYPE", fanTypeLabel(form)],
      ["EQUIPMENT ID", dash(sheet.equipmentId), "NOISE PATH", dash(sheet.noisePath || S.label)],
      ["MODEL NO.", dash(sheet.modelNumber), "UNIT LOCATION", dash(sheet.unitLocation)],
      ["RECEIVER", dash(sheet.receiverLocation), "REQUIRED NC", "NC " + S.requiredNC],
    ];
    children.push(tbl(info.map(r => new TableRow({ children: [
      cell(r[0] + ":", { bold: true, shade: SHADE.lgy, align: AlignmentType.LEFT }), cell(r[1], { align: AlignmentType.LEFT }),
      cell(r[2] + ":", { bold: true, shade: SHADE.lgy, align: AlignmentType.LEFT }), cell(r[3], { align: AlignmentType.LEFT }),
    ] }))), sp());
    children.push(para([run(`Path ${i + 1} | ${S.label}`, { bold: true, size: 18, color: "1E3A5F" })]));
    const resShade = S.pass ? SHADE.gn : SHADE.rd;
    children.push(tbl([
      headRow(),
      ...sheetRows(S).map(dataRow),
      new TableRow({ children: [cell("Required Noise Level @ Receiver", { bold: true, align: AlignmentType.LEFT, span: 5 }), ...Array(N_BANDS - 1).fill(null).map(() => cell("")), cell("NC " + S.requiredNC, { bold: true })] }),
      new TableRow({ children: [cell("Calculated Noise Level at Receiver — NC Rating", { bold: true, align: AlignmentType.LEFT, span: 5, shade: resShade }), ...Array(N_BANDS - 1).fill(null).map(() => cell("", { shade: resShade })), cell(`NC ${S.calcNC} — ${S.pass ? "PASS" : "FAIL"}`, { bold: true, shade: resShade })] }),
    ]), sp());
  });

  children.push(para([run("Summary — Path Results at Receiver", { bold: true, size: 16, color: "1E3A5F" })]));
  const sumRows = [];
  sheets.forEach(S => {
    sumRows.push({ label: `${S.label} — Total Lp @ Receiver (dB)`, vals: S.calc.totalLp, cls: "ayl", bold: true });
    sumRows.push({ label: `${S.label} — NC ${S.requiredNC} Criterion (dB)`, vals: S.ncRow.left, cls: "lgy" });
    sumRows.push({ label: `${S.label} — Excess above NC Criterion (dB)`, vals: S.excess, cls: "yl", bold: true });
  });
  children.push(tbl([
    headRow(),
    ...sumRows.map(dataRow),
    ...sheets.map(S => {
      const rs = S.pass ? SHADE.gn : SHADE.rd;
      return new TableRow({ children: [cell(`${S.label} — Required NC ${S.requiredNC} | Calculated Noise Level at Receiver`, { bold: true, align: AlignmentType.LEFT, span: 5, shade: rs }), ...Array(N_BANDS - 1).fill(null).map(() => cell("", { shade: rs })), cell(`NC ${S.calcNC} — ${S.pass ? "PASS" : "FAIL"}`, { bold: true, shade: rs })] });
    }),
  ]), sp());
  children.push(para([run(`Date: ${proj.date}  |  Rev: ${P(proj.revision)}  |  ${FAN_TOOL}`, { size: 13, italic: true, color: "888888" })], { align: AlignmentType.RIGHT }));

  const doc = new Document({ sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 720, right: 600, bottom: 720, left: 600 } } }, children }] });
  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Fan_Acoustic_Report_${P(proj.name).replace(/\s+/g, "_")}_Rev${P(proj.revision)}.docx`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ═══════════════════════════════════════════════════════
   DOWNLOAD BUTTON + PREVIEW MODAL (same pattern as the DG / FCU report)
═══════════════════════════════════════════════════════ */
export default function FanReportDownload({ form, project }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(null);
  const [error, setError] = useState("");

  const previewHtml = useMemo(() => (open && form ? buildFanHTMLReport(form, project) : ""), [open, form, project]);

  if (!form) return null;

  const handle = async type => {
    setLoading(type); setError("");
    try {
      if (type === "pdf") downloadFanPDF(form, project);
      else await downloadFanWord(form, project);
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
        style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "linear-gradient(135deg,#6366F1,#4338CA)", color: "#fff", border: "none", borderRadius: 10, padding: "9px 18px", fontSize: 13.5, fontWeight: 700, cursor: "pointer", fontFamily: "Plus Jakarta Sans,sans-serif" }}>
        <Download size={16} /> Download Report
      </button>

      {open && (
        <div style={S.overlay}>
          <div style={S.modal}>
            <div style={S.head}>
              <div>
                <span style={{ fontSize: 15, fontWeight: 700, color: "#0F172A" }}>Fan Acoustic Report Preview</span>
                <span style={{ fontSize: 11, color: "#64748B", marginLeft: 10 }}>{form.fanType === "supply" ? "Supply Fan" : "Exhaust Fan"} · 2 paths · A4 Portrait</span>
              </div>
              <button onClick={() => setOpen(false)} type="button" style={{ background: "none", border: "none", cursor: "pointer", color: "#94A3B8", fontSize: 22, lineHeight: 1, padding: "2px 6px" }}>✕</button>
            </div>

            <div style={S.preview}>
              <iframe srcDoc={previewHtml} title="Fan Report Preview" style={{ width: "100%", height: "100%", border: "none" }} sandbox="allow-same-origin" />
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