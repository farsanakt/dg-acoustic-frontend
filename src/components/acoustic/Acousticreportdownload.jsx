/**
 * AcousticReportDownload.jsx
 * All report / download / modal code for DG-SARIA Acoustic Calculator.
 * Layout matches the reference Excel sheet exactly.
 * No calculation equations changed.
 *
 * Row order per path
 * ──────────────────
 * EXHAUST / INTAKE (isDuct):
 *   1. Generator SWL
 *   2. Per-duct IL rows (each duct: straight IL then elbow IL)
 *   3. End Reflection Loss (ERL)
 *   4. Distance Correction (−5 dB, r=1m Q=4)
 *   5. Receiver Location note row
 *   6. A-Weighting Correction  ← only when ncNrChoice === "dBA"
 *   7. Room dimension info rows
 *   8. Resultant Lp WITHOUT attenuator
 *
 * THROUGH WALL / DOOR / CEILING:
 *   1. Generator SWL
 *   2. Distance Effect / Room Correction (Schultz)
 *   3. STC value (own cell)  → Transmission Loss band values
 *   4. Room Volume Correction (Rockwool, if applicable)
 *   5. A-Weighting Correction  ← only when ncNrChoice === "dBA"
 *   6. Receiver Location note row
 *   7. Resultant Lp WITHOUT attenuator
 *
 * ADDED (no calc changes):
 *   - SWL vs Frequency bar chart (SVG) at start of each path section
 *   - Geometric room diagram (SVG 3D box) per path section — DG or Pump variant
 *   - NC curve graph (SVG) at end of full report
 *   - NR curve graph (SVG) at end of full report
 *   - Professional classic report styling
 *   - Equipment-type-specific report: "Pump" shows pump room diagram + pump labels
 */
import { useState, useMemo } from "react";
import { Loader2, FileText, FileIcon } from "lucide-react";
import toast from "react-hot-toast";

/* ═══════════════════════════════════════════════════════
   CONSTANTS
═══════════════════════════════════════════════════════ */
const BANDS     = [63, 125, 250, 500, 1000, 2000, 4000, 8000];
const BAND_KEYS = ["hz63","hz125","hz250","hz500","hz1000","hz2000","hz4000","hz8000"];
const A_WEIGHT  = [-26.2, -16.1, -8.6, -3.2, 0, 1.2, 1.0, -1.1];

const PATH_LABEL = {
  exhaust:               "EXHAUST AIR SIDE",
  intake:                "INTAKE AIR SIDE",
  through_wall:          "THROUGH WALL (RADIATED NOISE)",
  through_door:          "THROUGH DOOR (RADIATED NOISE)",
  through_ceiling_above: "THROUGH CEILING ABOVE (RADIATED NOISE)",
  through_ceiling_below: "THROUGH CEILING BELOW (RADIATED NOISE)",
};
const PATH_SHORT = {
  exhaust:"Exhaust Air", intake:"Intake Air",
  through_wall:"Wall", through_door:"Door",
  through_ceiling_above:"Ceil.Above", through_ceiling_below:"Ceil.Below",
};
const DUCT_PATHS = ["exhaust","intake"];

/* ═══════════════════════════════════════════════════════
   CALCULATION FUNCTIONS  (equations UNCHANGED)
═══════════════════════════════════════════════════════ */
function r1(n){ return Math.round(n*10)/10; }
/* ── Functions below are copied verbatim from AcousticInputForm.jsx so the report uses the SAME equations / signs as the sheet ── */

// ── Lined duct default coefficients (from doc image) ──────────
// B = Coeff A (manufacturer), C = Coeff B (constant), D = Coeff C (constant)
const LINED_DEFAULT = {
  A: [0.04, 0.08, 0.14, 0.22, 0.32, 0.40, 0.53, 0.53],   // Coeff A (B in formula)
  B: [1.959, 1.41, 0.824, 0.5, 0.695, 0.802, 0.451, 0.219], // Coeff B (C in formula)
  C: [0.917, 0.941, 1.079, 1.087, 0, 0, 0, 0],              // Coeff C (D in formula)
};

// ── Elbow IL lookup tables ─────────────────────────────────────
// Rows: width ≤200, 201-400, 401-800, ≥801 mm; Cols: 63 125 250 500 1k 2k 4k 8k Hz
const ELBOW_WIDTH_RANGES = ["≤200 mm", "201–400 mm", "401–800 mm", "≥801 mm"];
const ELBOW_WIDTH_BREAKS = [200, 400, 800]; // upper bounds for each row except last
const ELBOW_UNLINED_TBL = [
  [0,0,0,1,5,8,4,3],[0,1,5,5,8,4,3,3],[0,5,5,8,4,3,3,3],[1,5,8,4,3,3,3,3],
];
const ELBOW_LINED_TBL = [
  [0,0,0,1,6,11,10,10],[0,1,6,6,11,10,10,10],[0,6,6,11,10,10,10,10],[1,6,11,10,10,10,10,10],
];

// ── Live duct IL calculation ───────────────────────────────────
function mmToFt(mm) { return mm / 304.8; }
function mToFt(m)   { return m  / 0.3048; }

function calcUnlinedIL(width_mm, height_mm, length_m) {
  const W = mmToFt(width_mm||0);
  const H = mmToFt(height_mm||0);
  const L = mToFt(length_m||0);
  if (W <= 0 || H <= 0 || L <= 0) return null;
  const P = 2 * (W + H);
  const S = W * H;
  const PS = P / S;
  return BANDS.map(f => {
    let il;
    if (PS >= 3) {
      il = -1 * 17.0 * Math.pow(PS, -0.25) * Math.pow(f, -0.85) * L;
    } else {
      il = -1 * 1.64 * Math.pow(PS, 0.73) * Math.pow(f, -0.58) * L;
    }
    return Math.round(il * 100) / 100;
  });
}

function calcLinedIL(width_mm, height_mm, length_m, thickness_in, coeffAOverride) {
  const W = mmToFt(width_mm||0);
  const H = mmToFt(height_mm||0);
  const L = mToFt(length_m||0);
  const t = Number(thickness_in) || 1;
  if (W <= 0 || H <= 0 || L <= 0) return null;
  const P = 2 * (W + H);
  const S = W * H;
  const PS = P / S;
  return BANDS.map((_, i) => {
    const B = (coeffAOverride?.[BAND_KEYS[i]] && coeffAOverride[BAND_KEYS[i]] !== 0)
      ? coeffAOverride[BAND_KEYS[i]]
      : LINED_DEFAULT.A[i];
    const C = LINED_DEFAULT.B[i];
    const D = LINED_DEFAULT.C[i];
    const il = -1 * B * Math.pow(PS, C) * Math.pow(t, D) * L;
    return Math.round(il * 100) / 100;
  });
}

function getElbowRowIdx(width_mm) {
  const w = Number(width_mm)||0;
  if (w <= 200) return 0;
  if (w <= 400) return 1;
  if (w <= 800) return 2;
  return 3;
}

function calcElbowIL(width_mm, elbows, lined) {
  const n = Number(elbows)||0;
  if (n <= 0) return null;
  const ri = getElbowRowIdx(width_mm);
  const tbl = lined ? ELBOW_LINED_TBL : ELBOW_UNLINED_TBL;
  return tbl[ri].map(v => v * n);
}

function calcBranchIL(bW, bH, upW, upH) {
  const Ab = mmToFt(bW) * mmToFt(bH), Au = mmToFt(upW) * mmToFt(upH);
  if (Ab <= 0 || Au <= 0) return 0;
  return Math.round(10 * Math.log10(Ab / (Au + Ab)) * 100) / 100;
}


// ── End Reflection Loss ───────────────────────────────────────
// ERL = 10·log₁₀[ 1 + (a1·co / π·f·D)^a2 ] × −1
// a1=0.7, a2=2, co=1125.33 ft/s, D=√(4·Area/π) in ft
const ERL_A1 = 0.7;
const ERL_A2 = 2;
const ERL_CO = 1125.33; // ft/s

function calcERL(width_mm, height_mm) {
  const W = mmToFt(width_mm||0);
  const H = mmToFt(height_mm||0);
  if (W <= 0 || H <= 0) return null;
  const area = W * H;
  const D = Math.sqrt(4 * area / Math.PI); // D = √(4·Area/π) in ft
  return BANDS.map(f => {
    const inner = (ERL_A1 * ERL_CO) / (Math.PI * f * D);
    const erl = 10 * Math.log10(1 + Math.pow(inner, ERL_A2)) * -1; // multiply by -1
    return Math.round(erl * 100) / 100;
  });
}

// ── Distance Effect ───────────────────────────────────────────
// IL = 10 · log(Q / 4πr²)
function calcDistanceEffect(distance_m, directivity) {
  const r = Number(distance_m) || 1;
  const Q = Number(directivity) || 1;
  if (r <= 0) return null;
  const il = 10 * Math.log10(Q / (4 * Math.PI * r * r));
  const val = Math.round(il * 100) / 100;
  return Object.fromEntries(BAND_KEYS.map(k => [k, val]));
}

function calcRockwoolRVC(L, W, H, alphaObj) {
  const l = Number(L) || 0;
  const w = Number(W) || 0;
  const h = Number(H) || 0;
  if (l <= 0 || w <= 0 || h <= 0) return null;
  const S = 2*(l*h) + 2*(w*h) + (l*w);
  const V = l * w * h;
  return BAND_KEYS.map(k => {
    const alpha = Number(alphaObj?.[k]) || 0;
    if (alpha <= 0) return 0;
    const A  = alpha * S;
    const RT = 0.161 * V / A;
    const rvc = (10*Math.log10(V) - 10*Math.log10(RT) - 14) * -1;
    return Math.round(rvc * 10) / 10;
  });
}

function liveSchultzOffsets(length_m, width_m, height_m, distance_m) {
  const V = Number(length_m) * Number(width_m) * Number(height_m);
  const r = Number(distance_m) || 3;
  if (V <= 0) return null;
  return BANDS.map(f =>
    -10 * Math.log10(r) - 5 * Math.log10(V) - 3 * Math.log10(f) + 12
  );
}

// NC TABLE — full per-integer values (NC 15–80) from the PDF reference document
// vals[8] = per-band SPL [63,125,250,500,1000,2000,4000,8000 Hz] for NC curve
const NC_TABLE=[
  {nc:15, vals:[47.0,36.0,29.0,22.0,17.0,14.0,12.0,11.0]},
  {nc:16, vals:[47.8,36.8,29.8,22.8,18.0,15.0,13.0,12.0]},
  {nc:17, vals:[49.08,38.08,31.08,24.08,19.6,16.6,14.6,13.6]},
  {nc:18, vals:[50.23,39.23,32.23,25.23,21.04,18.04,16.04,15.04]},
  {nc:19, vals:[50.85,39.85,32.85,25.85,21.81,18.81,16.81,15.81]},
  {nc:20, vals:[51.0,40.0,33.0,26.0,22.0,19.0,17.0,16.0]},
  {nc:21, vals:[51.6,40.8,33.8,27.0,23.0,20.0,18.0,17.0]},
  {nc:22, vals:[52.56,42.08,35.08,28.6,24.6,21.6,19.6,18.6]},
  {nc:23, vals:[53.42,43.23,36.23,30.04,26.04,23.04,21.04,20.04]},
  {nc:24, vals:[53.88,43.85,36.85,30.81,26.81,23.81,21.81,20.81]},
  {nc:25, vals:[54.0,44.0,37.0,31.0,27.0,24.0,22.0,21.0]},
  {nc:26, vals:[54.6,44.8,37.8,31.8,27.8,25.0,23.2,22.2]},
  {nc:27, vals:[55.56,46.08,39.08,33.08,29.08,26.6,25.12,24.12]},
  {nc:28, vals:[56.42,47.23,40.23,34.23,30.23,28.04,26.85,25.85]},
  {nc:29, vals:[56.88,47.85,40.85,34.85,30.85,28.81,27.77,26.77]},
  {nc:30, vals:[57.0,48.0,41.0,35.0,31.0,29.0,28.0,27.0]},
  {nc:31, vals:[57.6,48.8,41.8,36.0,32.0,30.0,29.0,28.0]},
  {nc:32, vals:[58.56,50.08,43.08,37.6,33.6,31.6,30.6,29.6]},
  {nc:33, vals:[59.42,51.23,44.23,39.04,35.04,33.04,32.04,31.04]},
  {nc:34, vals:[59.88,51.85,44.85,39.81,35.81,33.81,32.81,31.81]},
  {nc:35, vals:[60.0,52.0,45.0,40.0,36.0,34.0,33.0,32.0]},
  {nc:36, vals:[60.8,52.8,46.0,41.0,37.0,35.0,34.0,33.0]},
  {nc:37, vals:[62.08,54.08,47.6,42.6,38.6,36.6,35.6,34.6]},
  {nc:38, vals:[63.23,55.23,49.04,44.04,40.04,38.04,37.04,36.04]},
  {nc:39, vals:[63.85,55.85,49.81,44.81,40.81,38.81,37.81,36.81]},
  {nc:40, vals:[64.0,56.0,50.0,45.0,41.0,39.0,38.0,37.0]},
  {nc:41, vals:[64.6,56.8,50.8,45.8,42.0,40.0,39.0,38.0]},
  {nc:42, vals:[65.56,58.08,52.08,47.08,43.6,41.6,40.6,39.6]},
  {nc:43, vals:[66.42,59.23,53.23,48.23,45.04,43.04,42.04,41.04]},
  {nc:44, vals:[66.88,59.85,53.85,48.85,45.81,43.81,42.81,41.81]},
  {nc:45, vals:[67.0,60.0,54.0,49.0,46.0,44.0,43.0,42.0]},
  {nc:46, vals:[67.8,60.8,54.8,50.0,47.0,45.0,44.0,43.0]},
  {nc:47, vals:[69.08,62.08,56.08,51.6,48.6,46.6,45.6,44.6]},
  {nc:48, vals:[70.23,63.23,57.23,53.04,50.04,48.04,47.04,46.04]},
  {nc:49, vals:[70.85,63.85,57.85,53.81,50.81,48.81,47.81,46.81]},
  {nc:50, vals:[71.0,64.0,58.0,54.0,51.0,49.0,48.0,47.0]},
  {nc:51, vals:[71.6,64.6,58.8,54.8,52.0,50.0,49.0,48.0]},
  {nc:52, vals:[72.56,65.56,60.08,56.08,53.6,51.6,50.6,49.6]},
  {nc:53, vals:[73.42,66.42,61.23,57.23,55.04,53.04,52.04,51.04]},
  {nc:54, vals:[73.88,66.88,61.85,57.85,55.81,53.81,52.81,51.81]},
  {nc:55, vals:[74.0,67.0,62.0,58.0,56.0,54.0,53.0,52.0]},
  {nc:56, vals:[74.6,67.8,63.0,59.0,57.0,55.0,54.0,53.0]},
  {nc:57, vals:[75.56,69.08,64.6,60.6,58.6,56.6,55.6,54.6]},
  {nc:58, vals:[76.42,70.23,66.04,62.04,60.04,58.04,57.04,56.04]},
  {nc:59, vals:[76.88,70.85,66.81,62.81,60.81,58.81,57.81,56.81]},
  {nc:60, vals:[77.0,71.0,67.0,63.0,61.0,59.0,58.0,57.0]},
  {nc:61, vals:[77.6,71.8,67.8,64.0,62.0,60.0,59.0,58.0]},
  {nc:62, vals:[78.56,73.08,69.08,65.6,63.6,61.6,60.6,59.6]},
  {nc:63, vals:[79.42,74.23,70.23,67.04,65.04,63.04,62.04,61.04]},
  {nc:64, vals:[79.88,74.85,70.85,67.81,65.81,63.81,62.81,61.81]},
  {nc:65, vals:[80.0,75.0,71.0,68.0,66.0,64.0,63.0,62.0]},
  {nc:66, vals:[81.0,76.0,72.0,69.0,67.0,65.0,64.0,63.0]},
  {nc:67, vals:[81.0,77.0,73.0,70.0,68.0,66.0,65.0,64.0]},
  {nc:68, vals:[82.0,77.0,73.0,71.0,69.0,67.0,66.0,65.0]},
  {nc:69, vals:[82.0,78.0,74.0,72.0,70.0,68.0,67.0,66.0]},
  {nc:70, vals:[83.0,79.0,75.0,73.0,71.0,69.0,68.0,67.0]},
  {nc:71, vals:[84.0,80.0,76.0,74.0,72.0,70.0,69.0,68.0]},
  {nc:72, vals:[84.0,81.0,77.0,75.0,73.0,71.0,70.0,69.0]},
  {nc:73, vals:[85.0,81.0,77.0,76.0,74.0,72.0,71.0,70.0]},
  {nc:74, vals:[85.0,82.0,78.0,77.0,75.0,73.0,72.0,71.0]},
  {nc:75, vals:[86.0,83.0,79.0,78.0,76.0,74.0,73.0,72.0]},
  {nc:76, vals:[87.0,84.0,80.0,79.0,77.0,75.0,74.0,73.0]},
  {nc:77, vals:[87.0,85.0,81.0,80.0,78.0,76.0,75.0,74.0]},
  {nc:78, vals:[88.0,85.0,81.0,81.0,79.0,77.0,76.0,75.0]},
  {nc:79, vals:[88.0,86.0,82.0,82.0,80.0,78.0,77.0,76.0]},
  {nc:80, vals:[89.0,87.0,83.0,83.0,81.0,79.0,78.0,77.0]},
];
const NC_ROWS = [
  { nc:15, left:[47.0,36.0,29.0,22.0,17.0,14.0,12.0,11.0],   dba:[20.8,19.9,20.4,18.8,17.0,15.2,13.0,12.1],   dbaTotal:27.18 },
  { nc:16, left:[47.8,36.8,29.8,22.8,18.0,15.0,13.0,12.0],   dba:[21.6,20.7,21.2,19.6,18.0,16.2,14.0,13.1],   dbaTotal:28.03 },
  { nc:17, left:[49.08,38.08,31.08,24.08,19.6,16.6,14.6,13.6],dba:[22.88,21.98,22.48,20.88,19.6,17.8,15.6,14.7],dbaTotal:29.39 },
  { nc:18, left:[50.23,39.23,32.23,25.23,21.04,18.04,16.04,15.04],dba:[24.03,23.13,23.63,22.03,21.04,19.24,17.04,16.14],dbaTotal:30.61 },
  { nc:19, left:[50.85,39.85,32.85,25.85,21.81,18.81,16.81,15.81],dba:[24.65,23.75,24.25,22.65,21.81,20.01,17.81,16.91],dbaTotal:31.27 },
  { nc:20, left:[51.0,40.0,33.0,26.0,22.0,19.0,17.0,16.0],   dba:[24.8,23.9,24.4,22.8,22.0,20.2,18.0,17.1],   dbaTotal:31.43 },
  { nc:21, left:[51.6,40.8,33.8,27.0,23.0,20.0,18.0,17.0],   dba:[25.4,24.7,25.2,23.8,23.0,21.2,19.0,18.1],   dbaTotal:32.27 },
  { nc:22, left:[52.56,42.08,35.08,28.6,24.6,21.6,19.6,18.6],dba:[26.36,25.98,26.48,25.4,24.6,22.8,20.6,19.7], dbaTotal:33.63 },
  { nc:23, left:[53.42,43.23,36.23,30.04,26.04,23.04,21.04,20.04],dba:[27.22,27.13,27.63,26.84,26.04,24.24,22.04,21.14],dbaTotal:34.86 },
  { nc:24, left:[53.88,43.85,36.85,30.81,26.81,23.81,21.81,20.81],dba:[27.68,27.75,28.25,27.61,26.81,25.01,22.81,21.91],dbaTotal:35.53 },
  { nc:25, left:[54.0,44.0,37.0,31.0,27.0,24.0,22.0,21.0],   dba:[27.8,27.9,28.4,27.8,27.0,25.2,23.0,22.1],   dbaTotal:35.69 },
  { nc:26, left:[54.6,44.8,37.8,31.8,27.8,25.0,23.2,22.2],   dba:[28.4,28.7,29.2,28.6,27.8,26.2,24.2,23.3],   dbaTotal:36.52 },
  { nc:27, left:[55.56,46.08,39.08,33.08,29.08,26.6,25.12,24.12],dba:[29.36,29.98,30.48,29.88,29.08,27.8,26.12,25.22],dbaTotal:37.85 },
  { nc:28, left:[56.42,47.23,40.23,34.23,30.23,28.04,26.85,25.85],dba:[30.22,31.13,31.63,31.03,30.23,29.24,27.85,26.95],dbaTotal:39.07 },
  { nc:29, left:[56.88,47.85,40.85,34.85,30.85,28.81,27.77,26.77],dba:[30.68,31.75,32.25,31.65,30.85,30.01,28.77,27.87],dbaTotal:39.73 },
  { nc:30, left:[57.0,48.0,41.0,35.0,31.0,29.0,28.0,27.0],   dba:[30.8,31.9,32.4,31.8,31.0,30.2,29.0,28.1],   dbaTotal:39.89 },
  { nc:31, left:[57.6,48.8,41.8,36.0,32.0,30.0,29.0,28.0],   dba:[31.4,32.7,33.2,32.8,32.0,31.2,30.0,29.1],   dbaTotal:40.77 },
  { nc:32, left:[58.56,50.08,43.08,37.6,33.6,31.6,30.6,29.6],dba:[32.36,33.98,34.48,34.4,33.6,32.8,31.6,30.7], dbaTotal:42.20 },
  { nc:33, left:[59.42,51.23,44.23,39.04,35.04,33.04,32.04,31.04],dba:[33.22,35.13,35.63,35.84,35.04,34.24,33.04,32.14],dbaTotal:43.49 },
  { nc:34, left:[59.88,51.85,44.85,39.81,35.81,33.81,32.81,31.81],dba:[33.68,35.75,36.25,36.61,35.81,35.01,33.81,32.91],dbaTotal:44.19 },
  { nc:35, left:[60.0,52.0,45.0,40.0,36.0,34.0,33.0,32.0],   dba:[33.8,35.9,36.4,36.8,36.0,35.2,34.0,33.1],   dbaTotal:44.36 },
  { nc:36, left:[60.8,52.8,46.0,41.0,37.0,35.0,34.0,33.0],   dba:[34.6,36.7,37.4,37.8,37.0,36.2,35.0,34.1],   dbaTotal:45.31 },
  { nc:37, left:[62.08,54.08,47.6,42.6,38.6,36.6,35.6,34.6], dba:[35.88,37.98,39.0,39.4,38.6,37.8,36.6,35.7],  dbaTotal:46.85 },
  { nc:38, left:[63.23,55.23,49.04,44.04,40.04,38.04,37.04,36.04],dba:[37.03,39.13,40.44,40.84,40.04,39.24,38.04,37.14],dbaTotal:48.23 },
  { nc:39, left:[63.85,55.85,49.81,44.81,40.81,38.81,37.81,36.81],dba:[37.65,39.75,41.21,41.61,40.81,40.01,38.81,37.91],dbaTotal:48.96 },
  { nc:40, left:[64.0,56.0,50.0,45.0,41.0,39.0,38.0,37.0],   dba:[37.8,39.9,41.4,41.8,41.0,40.2,39.0,38.1],   dbaTotal:49.15 },
  { nc:41, left:[64.6,56.8,50.8,45.8,42.0,40.0,39.0,38.0],   dba:[38.4,40.7,42.2,42.6,42.0,41.2,40.0,39.1],   dbaTotal:50.03 },
  { nc:42, left:[65.56,58.08,52.08,47.08,43.6,41.6,40.6,39.6],dba:[39.36,41.98,43.48,43.88,43.6,42.8,41.6,40.7],dbaTotal:51.44 },
  { nc:43, left:[66.42,59.23,53.23,48.23,45.04,43.04,42.04,41.04],dba:[40.22,43.13,44.63,45.03,45.04,44.24,43.04,42.14],dbaTotal:52.72 },
  { nc:44, left:[66.88,59.85,53.85,48.85,45.81,43.81,42.81,41.81],dba:[40.68,43.75,45.25,45.65,45.81,45.01,43.81,42.91],dbaTotal:53.40 },
  { nc:45, left:[67.0,60.0,54.0,49.0,46.0,44.0,43.0,42.0],   dba:[40.8,43.9,45.4,45.8,46.0,45.2,44.0,43.1],   dbaTotal:53.57 },
  { nc:46, left:[67.8,60.8,54.8,50.0,47.0,45.0,44.0,43.0],   dba:[41.6,44.7,46.2,46.8,47.0,46.2,45.0,44.1],   dbaTotal:54.51 },
  { nc:47, left:[69.08,62.08,56.08,51.6,48.6,46.6,45.6,44.6],dba:[42.88,45.98,47.48,48.4,48.6,47.8,46.6,45.7], dbaTotal:56.02 },
  { nc:48, left:[70.23,63.23,57.23,53.04,50.04,48.04,47.04,46.04],dba:[44.03,47.13,48.63,49.84,50.04,49.24,48.04,47.14],dbaTotal:57.38 },
  { nc:49, left:[70.85,63.85,57.85,53.81,50.81,48.81,47.81,46.81],dba:[44.65,47.75,49.25,50.61,50.81,50.01,48.81,47.91],dbaTotal:58.10 },
  { nc:50, left:[71.0,64.0,58.0,54.0,51.0,49.0,48.0,47.0],   dba:[44.8,47.9,49.4,50.8,51.0,50.2,49.0,48.1],   dbaTotal:58.29 },
  { nc:51, left:[71.6,64.6,58.8,54.8,52.0,50.0,49.0,48.0],   dba:[45.4,48.5,50.2,51.6,52.0,51.2,50.0,49.1],   dbaTotal:59.17 },
  { nc:52, left:[72.56,65.56,60.08,56.08,53.6,51.6,50.6,49.6],dba:[46.36,49.46,51.48,52.88,53.6,52.8,51.6,50.7],dbaTotal:60.60 },
  { nc:53, left:[73.42,66.42,61.23,57.23,55.04,53.04,52.04,51.04],dba:[47.22,50.32,52.63,54.03,55.04,54.24,53.04,52.14],dbaTotal:61.89 },
  { nc:54, left:[73.88,66.88,61.85,57.85,55.81,53.81,52.81,51.81],dba:[47.68,50.78,53.25,54.65,55.81,55.01,53.81,52.91],dbaTotal:62.59 },
  { nc:55, left:[74.0,67.0,62.0,58.0,56.0,54.0,53.0,52.0],   dba:[47.8,50.9,53.4,54.8,56.0,55.2,54.0,53.1],   dbaTotal:62.76 },
  { nc:56, left:[74.6,67.8,63.0,59.0,57.0,55.0,54.0,53.0],   dba:[48.4,51.7,54.4,55.8,57.0,56.2,55.0,54.1],   dbaTotal:63.74 },
  { nc:57, left:[75.56,69.08,64.6,60.6,58.6,56.6,55.6,54.6], dba:[49.36,52.98,56.0,57.4,58.6,57.8,56.6,55.7],  dbaTotal:65.30 },
  { nc:58, left:[76.42,70.23,66.04,62.04,60.04,58.04,57.04,56.04],dba:[50.22,54.13,57.44,58.84,60.04,59.24,58.04,57.14],dbaTotal:66.71 },
  { nc:59, left:[76.88,70.85,66.81,62.81,60.81,58.81,57.81,56.81],dba:[50.68,54.75,58.21,59.61,60.81,60.01,58.81,57.91],dbaTotal:67.46 },
  { nc:60, left:[77.0,71.0,67.0,63.0,61.0,59.0,58.0,57.0],   dba:[50.8,54.9,58.4,59.8,61.0,60.2,59.0,58.1],   dbaTotal:67.65 },
  { nc:61, left:[77.6,71.8,67.8,64.0,62.0,60.0,59.0,58.0],   dba:[51.4,55.7,59.2,60.8,62.0,61.2,60.0,59.1],   dbaTotal:68.61 },
  { nc:62, left:[78.56,73.08,69.08,65.6,63.6,61.6,60.6,59.6],dba:[52.36,56.98,60.48,62.4,63.6,62.8,61.6,60.7], dbaTotal:70.15 },
  { nc:63, left:[79.42,74.23,70.23,67.04,65.04,63.04,62.04,61.04],dba:[53.22,58.13,61.63,63.84,65.04,64.24,63.04,62.14],dbaTotal:71.53 },
  { nc:64, left:[79.88,74.85,70.85,67.81,65.81,63.81,62.81,61.81],dba:[53.68,58.75,62.25,64.61,65.81,65.01,63.81,62.91],dbaTotal:72.27 },
  { nc:65, left:[80.0,75.0,71.0,68.0,66.0,64.0,63.0,62.0],   dba:[53.8,58.9,62.4,64.8,66.0,65.2,64.0,63.1],   dbaTotal:72.46 },
  { nc:66, left:[81.0,76.0,72.0,69.0,67.0,65.0,64.0,63.0],   dba:[54.8,59.9,63.4,65.8,67.0,66.2,65.0,64.1],   dbaTotal:73.46 },
  { nc:67, left:[81.0,77.0,73.0,70.0,68.0,66.0,65.0,64.0],   dba:[54.8,60.9,64.4,66.8,68.0,67.2,66.0,65.1],   dbaTotal:74.45 },
  { nc:68, left:[82.0,77.0,73.0,71.0,69.0,67.0,66.0,65.0],   dba:[55.8,60.9,64.4,67.8,69.0,68.2,67.0,66.1],   dbaTotal:75.32 },
  { nc:69, left:[82.0,78.0,74.0,72.0,70.0,68.0,67.0,66.0],   dba:[55.8,61.9,65.4,68.8,70.0,69.2,68.0,67.1],   dbaTotal:76.31 },
  { nc:70, left:[83.0,79.0,75.0,73.0,71.0,69.0,68.0,67.0],   dba:[56.8,62.9,66.4,69.8,71.0,70.2,69.0,68.1],   dbaTotal:77.31 },
  { nc:71, left:[84.0,80.0,76.0,74.0,72.0,70.0,69.0,68.0],   dba:[57.8,63.9,67.4,70.8,72.0,71.2,70.0,69.1],   dbaTotal:78.31 },
  { nc:72, left:[84.0,81.0,77.0,75.0,73.0,71.0,70.0,69.0],   dba:[57.8,64.9,68.4,71.8,73.0,72.2,71.0,70.1],   dbaTotal:79.30 },
  { nc:73, left:[85.0,81.0,77.0,76.0,74.0,72.0,71.0,70.0],   dba:[58.8,64.9,68.4,72.8,74.0,73.2,72.0,71.1],   dbaTotal:80.19 },
  { nc:74, left:[85.0,82.0,78.0,77.0,75.0,73.0,72.0,71.0],   dba:[58.8,65.9,69.4,73.8,75.0,74.2,73.0,72.1],   dbaTotal:81.19 },
  { nc:75, left:[86.0,83.0,79.0,78.0,76.0,74.0,73.0,72.0],   dba:[59.8,66.9,70.4,74.8,76.0,75.2,74.0,73.1],   dbaTotal:82.19 },
  { nc:76, left:[87.0,84.0,80.0,79.0,77.0,75.0,74.0,73.0],   dba:[60.8,67.9,71.4,75.8,77.0,76.2,75.0,74.1],   dbaTotal:83.19 },
  { nc:77, left:[87.0,85.0,81.0,80.0,78.0,76.0,75.0,74.0],   dba:[60.8,68.9,72.4,76.8,78.0,77.2,76.0,75.1],   dbaTotal:84.18 },
  { nc:78, left:[88.0,85.0,81.0,81.0,79.0,77.0,76.0,75.0],   dba:[61.8,68.9,72.4,77.8,79.0,78.2,77.0,76.1],   dbaTotal:85.10 },
  { nc:79, left:[88.0,86.0,82.0,82.0,80.0,78.0,77.0,76.0],   dba:[61.8,69.9,73.4,78.8,80.0,79.2,78.0,77.1],   dbaTotal:86.09 },
  { nc:80, left:[89.0,87.0,83.0,83.0,81.0,79.0,78.0,77.0],   dba:[62.8,70.9,74.4,79.8,81.0,80.2,79.0,78.1],   dbaTotal:87.09 },
];
function findRowByDbaTotal(stcInput){
  const v=Math.round(Number(stcInput)||0);
  return NC_ROWS.reduce((best,row)=>{
    const bDiff=Math.abs(Math.floor(best.dbaTotal)-v);
    const rDiff=Math.abs(Math.floor(row.dbaTotal)-v);
    return rDiff<bDiff?row:best;
  });
}
function getNCCriteria(ncLevel){
  const row=NC_TABLE.find(r=>r.nc===ncLevel)||[...NC_TABLE].sort((a,b)=>Math.abs(a.nc-ncLevel)-Math.abs(b.nc-ncLevel))[0];
  return row?row.vals:BANDS.map(()=>0);
}
function calcNCRating(lpArr){
  const sorted=[...NC_TABLE].sort((a,b)=>a.nc-b.nc);
  for(const {nc,vals} of sorted){ if(!lpArr.some((v,i)=>v>vals[i])) return nc; }
  return ">80";
}
/* NR Table — exact values from Table 5: Sound Pressure Level For Each NR Level */
const NR_ROWS=[
  {nr:0,  left:[36,22,12,5,0,-4,-6,-8]},
  {nr:1,  left:[36.7,22.9,12.9,6,1,-2.9,-5,-7]},
  {nr:2,  left:[37.4,23.8,13.8,7,2,-1.8,-4,-6]},
  {nr:3,  left:[38.1,24.7,14.7,8,3,-0.7,-3,-5]},
  {nr:4,  left:[38.8,25.6,15.6,9,4,0.4,-2,-4]},
  {nr:5,  left:[39.5,26.5,16.5,10,5,1.5,-1,-3]},
  {nr:6,  left:[40.2,27.4,17.4,11,6,2.6,0,-2]},
  {nr:7,  left:[40.9,28.3,18.3,12,7,3.7,1,-1]},
  {nr:8,  left:[41.6,29.2,19.2,13,8,4.8,2,0]},
  {nr:9,  left:[42.3,30.1,20.1,14,9,5.9,3,1]},
  {nr:10, left:[43,31,21,15,10,7,4,2]},
  {nr:11, left:[43.8,31.8,22,15.9,11,8,5,3.1]},
  {nr:12, left:[44.6,32.6,23,16.8,12,9,6,4.2]},
  {nr:13, left:[45.4,33.4,24,17.7,13,10,7,5.3]},
  {nr:14, left:[46.2,34.2,25,18.6,14,11,8,6.4]},
  {nr:15, left:[47,35,26,19.5,15,12,9,7.5]},
  {nr:16, left:[47.8,35.8,27,20.4,16,13,10,8.6]},
  {nr:17, left:[48.6,36.6,28,21.3,17,14,11,9.7]},
  {nr:18, left:[49.4,37.4,29,22.2,18,15,12,10.8]},
  {nr:19, left:[50.2,38.2,30,23.1,19,16,13,11.9]},
  {nr:20, left:[51,39,31,24,20,17,14,13]},
  {nr:21, left:[51.8,39.9,31.9,25,21,18,15.1,14]},
  {nr:22, left:[52.6,40.8,32.8,26,22,19,16.2,15]},
  {nr:23, left:[53.4,41.7,33.7,27,23,20,17.3,16]},
  {nr:24, left:[54.2,42.6,34.6,28,24,21,18.4,17]},
  {nr:25, left:[55,43.5,35.5,29,25,22,19.5,18]},
  {nr:26, left:[55.8,44.4,36.4,30,26,23,20.6,19]},
  {nr:27, left:[56.6,45.3,37.3,31,27,24,21.7,20]},
  {nr:28, left:[57.4,46.2,38.2,32,28,25,22.8,21]},
  {nr:29, left:[58.2,47.1,39.1,33,29,26,23.9,22]},
  {nr:30, left:[59,48,40,34,30,27,25,23]},
  {nr:31, left:[59.8,48.9,40.9,35,31,28,26,24]},
  {nr:32, left:[60.6,49.8,41.8,36,32,29,27,25]},
  {nr:33, left:[61.4,50.7,42.7,37,33,30,28,26]},
  {nr:34, left:[62.2,51.6,43.6,38,34,31,29,27]},
  {nr:35, left:[63,52.5,44.5,39,35,32,30,28]},
  {nr:36, left:[63.8,53.4,45.4,40,36,33,31,29]},
  {nr:37, left:[64.6,54.3,46.3,41,37,34,32,30]},
  {nr:38, left:[65.4,55.2,47.2,42,38,35,33,31]},
  {nr:39, left:[66.2,56.1,48.1,43,39,36,34,32]},
  {nr:40, left:[67,57,49,44,40,37,35,33]},
  {nr:41, left:[67.8,57.9,50,45,41,38,36,34.1]},
  {nr:42, left:[68.6,58.8,51,46,42,39,37,35.2]},
  {nr:43, left:[69.4,59.7,52,47,43,40,38,36.3]},
  {nr:44, left:[70.2,60.6,53,48,44,41,39,37.4]},
  {nr:45, left:[71,61.5,54,49,45,42,40,38.5]},
  {nr:46, left:[71.8,62.4,55,50,46,43,41,39.6]},
  {nr:47, left:[72.6,63.3,56,51,47,44,42,40.7]},
  {nr:48, left:[73.4,64.2,57,52,48,45,43,41.8]},
  {nr:49, left:[74.2,65.1,58,53,49,46,44,42.9]},
  {nr:50, left:[75,66,59,54,50,47,45,44]},
  {nr:51, left:[75.8,66.8,59.9,54.9,51,48,46,45]},
  {nr:52, left:[76.6,67.6,60.8,55.8,52,49,47,46]},
  {nr:53, left:[77.4,68.4,61.7,56.7,53,50,48,47]},
  {nr:54, left:[78.2,69.2,62.6,57.6,54,51,49,48]},
  {nr:55, left:[79,70,63.5,58.5,55,52,50,49]},
  {nr:56, left:[79.8,70.8,64.4,59.4,56,53,51,50]},
  {nr:57, left:[80.6,71.6,65.3,60.3,57,54,52,51]},
  {nr:58, left:[81.4,72.4,66.2,61.2,58,55,53,52]},
  {nr:59, left:[82.2,73.2,67.1,62.1,59,56,54,53]},
  {nr:60, left:[83,74,68,63,60,57,55,54]},
  {nr:61, left:[83.8,74.9,68.9,64,61,58.1,56.1,55]},
  {nr:62, left:[84.6,75.8,69.8,65,62,59.2,57.2,56]},
  {nr:63, left:[85.4,76.7,70.7,66,63,60.3,58.3,57]},
  {nr:64, left:[86.2,77.6,71.6,67,64,61.4,59.4,58]},
  {nr:65, left:[87,78.5,72.5,68,65,62.5,60.5,59]},
  {nr:66, left:[87.8,79.4,73.4,69,66,63.6,61.6,60]},
  {nr:67, left:[88.6,80.3,74.3,70,67,64.7,62.7,61]},
  {nr:68, left:[89.4,81.2,75.2,71,68,65.8,63.8,62]},
  {nr:69, left:[90.2,82.1,76.1,72,69,66.9,64.9,63]},
  {nr:70, left:[91,83,77,73,70,68,66,64]},
  {nr:71, left:[91.8,83.9,77.9,74,71,69,67,65]},
  {nr:72, left:[92.6,84.8,78.8,75,72,70,68,66]},
  {nr:73, left:[93.4,85.7,79.7,76,73,71,69,67]},
  {nr:74, left:[94.2,86.6,80.6,77,74,72,70,68]},
  {nr:75, left:[95,87.5,81.5,78,75,73,71,69]},
  {nr:76, left:[95.8,88.4,82.4,79,76,74,72,70]},
  {nr:77, left:[96.6,89.3,83.3,80,77,75,73,71]},
  {nr:78, left:[97.4,90.2,84.2,81,78,76,74,72]},
  {nr:79, left:[98.2,91.1,85.1,82,79,77,75,73]},
  {nr:80, left:[99,92,86,83,80,78,76,74]},
  {nr:81, left:[99.8,92.8,87,84,81,79,77,75.1]},
  {nr:82, left:[100.6,93.6,88,85,82,80,78,76.2]},
  {nr:83, left:[101.4,94.4,89,86,83,81,79,77.3]},
  {nr:84, left:[102.2,95.2,90,87,84,82,80,78.4]},
  {nr:85, left:[103,96,91,88,85,83,81,79.5]},
  {nr:86, left:[103.8,96.8,92,89,86,84,82,80.6]},
  {nr:87, left:[104.6,97.6,93,90,87,85,83,81.7]},
  {nr:88, left:[105.4,98.4,94,91,88,86,84,82.8]},
  {nr:89, left:[106.2,99.2,95,92,89,87,85,83.9]},
  {nr:90, left:[107,100,96,93,90,88,86,85]},
  {nr:91, left:[107.8,100.9,96.9,93.9,91,89,87,86]},
  {nr:92, left:[108.6,101.8,97.8,94.8,92,90,88,87]},
  {nr:93, left:[109.4,102.7,98.7,95.7,93,91,89,88]},
  {nr:94, left:[110.2,103.6,99.6,96.6,94,92,90,89]},
  {nr:95, left:[111,104.5,100.5,97.5,95,93,91,90]},
  {nr:96, left:[111.8,105.4,101.4,98.4,96,94,92,91]},
  {nr:97, left:[112.6,106.3,102.3,99.3,97,95,93,92]},
  {nr:98, left:[113.4,107.2,103.2,100.2,98,96,94,93]},
  {nr:99, left:[114.2,108.1,104.1,101.1,99,97,95,94]},
  {nr:100,left:[115,109,105,102,100,98,96,95]},
  {nr:101,left:[115.7,109.9,105.9,103,101,99,97.1,96]},
  {nr:102,left:[116.4,110.8,106.8,104,102,100,98.2,97]},
  {nr:103,left:[117.1,111.7,107.7,105,103,101,99.3,98]},
  {nr:104,left:[117.8,112.6,108.6,106,104,102,100.4,99]},
  {nr:105,left:[118.5,113.5,109.5,107,105,103,101.5,100]},
  {nr:106,left:[119.2,114.4,110.4,108,106,104,102.6,101]},
  {nr:107,left:[119.9,115.3,111.3,109,107,105,103.7,102]},
  {nr:108,left:[120.6,116.2,112.2,110,108,106,104.8,103]},
  {nr:109,left:[121.3,117.1,113.1,111,109,107,105.9,104]},
  {nr:110,left:[122,118,114,112,110,108,107,105]},
  {nr:111,left:[122.8,118.8,115,113,111,109,108,106.1]},
  {nr:112,left:[123.6,119.6,116,114,112,110,109,107.2]},
  {nr:113,left:[124.4,120.4,117,115,113,111,110,108.3]},
  {nr:114,left:[125.2,121.2,118,116,114,112,111,109.4]},
  {nr:115,left:[126,122,119,117,115,113,112,110.5]},
  {nr:116,left:[126.8,122.8,120,118,116,114,113,111.6]},
  {nr:117,left:[127.6,123.6,121,119,117,115,114,112.7]},
  {nr:118,left:[128.4,124.4,122,120,118,116,115,113.8]},
  {nr:119,left:[129.2,125.2,123,121,119,117,116,114.9]},
  {nr:120,left:[130,126,124,122,120,118,117,116]},
  {nr:121,left:[130.8,126.9,124.9,122.9,121,119,118,117]},
  {nr:122,left:[131.6,127.8,125.8,123.8,122,120,119,118]},
  {nr:123,left:[132.4,128.7,126.7,124.7,123,121,120,119]},
  {nr:124,left:[133.2,129.6,127.6,125.6,124,122,121,120]},
  {nr:125,left:[134,130.5,128.5,126.5,125,123,122,121]},
  {nr:126,left:[134.8,131.4,129.4,127.4,126,124,123,122]},
  {nr:127,left:[135.6,132.3,130.3,128.3,127,125,124,123]},
  {nr:128,left:[136.4,133.2,131.2,129.2,128,126,125,124]},
  {nr:129,left:[137.2,134.1,132.1,130.1,129,127,126,125]},
  {nr:130,left:[138,135,133,131,130,128,127,126]},
];
function findRowByNR(nr){ const v=Number(nr)||0; return NR_ROWS.reduce((best,row)=>Math.abs(row.nr-v)<Math.abs(best.nr-v)?row:best); }
function getNRCriteria(nr){ return findRowByNR(nr).left; }
function calcNRRating(lpArr){
  const sorted=[...NR_ROWS].sort((a,b)=>a.nr-b.nr);
  for(const row of sorted){ if(!lpArr.some((v,i)=>v>row.left[i])) return row.nr; }
  return ">130";
}
function totalDBA(arr){
  const s=arr.reduce((a,v,i)=>a+Math.pow(10,((Number(v)||0)+A_WEIGHT[i])/10),0);
  return s>0?10*Math.log10(s):0;
}

/* ═══════════════════════════════════════════════════════
   SVG CHART GENERATORS  (new — no calc changes)
═══════════════════════════════════════════════════════ */

/**
 * buildSWLBarChart — inline SVG bar chart of SWL vs Frequency
 * Shows 8 octave bands with labeled bars, legend, and axis labels.
 */
function buildSWLBarChart(swlArr, lpArr, pathLabel){
  const W=680, H=240;
  const padL=52, padR=20, padT=28, padB=48;
  const chartW=W-padL-padR, chartH=H-padT-padB;
  const nBars=BANDS.length;
  const barW=Math.floor(chartW/nBars);
  const barGap=Math.floor(barW*0.22);
  const bW=barW-barGap;

  // y-axis: auto-scale from 0 to max+10, nice step
  const allVals=[...swlArr].filter(   // SWL only — Lp is not plotted on this chart
    v=>!isNaN(v)&&v>0);
  const maxV=Math.max(...allVals,80);
  const yMax=Math.ceil(maxV/10)*10+10;
  const yMin=Math.max(0,Math.floor((Math.min(...allVals.filter(v=>v>0),yMax-30))/10)*10-10);
  const yRange=yMax-yMin;

  function yPx(v){ return padT+chartH-((v-yMin)/yRange)*chartH; }
  function xPx(i){ return padL+i*barW+barGap/2; }

  // Grid lines & y-axis labels
  let gridLines="", yLabels="";
  const steps=5;
  for(let s=0;s<=steps;s++){
    const v=yMin+(yRange/steps)*s;
    const y=yPx(v);
    gridLines+=`<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W-padR}" y2="${y.toFixed(1)}" stroke="#ccc" stroke-width="0.5" stroke-dasharray="3,3"/>`;
    yLabels+=`<text x="${padL-4}" y="${(y+3.5).toFixed(1)}" text-anchor="end" font-size="8" fill="#444">${Math.round(v)}</text>`;
  }

  // SWL bars — one vivid colour per octave band
  const BAR_COLORS=["#e53e3e","#dd6b20","#d69e2e","#38a169","#319795","#3182ce","#805ad5","#d53f8c"];
  let swlBars="";
  swlArr.forEach((v,i)=>{
    if(!v||isNaN(v)) return;
    const x=xPx(i), y=yPx(v), bh=yPx(yMin)-y;
    const col=BAR_COLORS[i%BAR_COLORS.length];
    swlBars+=`<rect x="${x}" y="${y.toFixed(1)}" width="${bW}" height="${bh.toFixed(1)}" fill="${col}" opacity="0.9" rx="2"/>`;
    swlBars+=`<text x="${(x+bW/2).toFixed(1)}" y="${(y-3).toFixed(1)}" text-anchor="middle" font-size="7" fill="${col}" font-weight="bold">${v.toFixed(0)}</text>`;
  });

  // (Lp line removed — this figure shows Sound Power Level only)

  // X-axis band labels
  let xLabels="";
  BANDS.forEach((b,i)=>{
    xLabels+=`<text x="${(xPx(i)+bW/2).toFixed(1)}" y="${(padT+chartH+13).toFixed(1)}" text-anchor="middle" font-size="7.5" fill="#333">${b}</text>`;
  });

  return `
<div style="margin:8px 0 10px;page-break-inside:avoid">
  <div style="font-family:'Times New Roman',serif;font-size:8.5pt;font-weight:bold;color:#1e3a5f;margin-bottom:3px;text-align:center">
    Fig. 1 — Sound Power Level vs. Octave Band Frequency &nbsp;|&nbsp; ${pathLabel}
  </div>
  <svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" style="max-width:100%;height:auto;display:block;margin:0 auto;border:1px solid #ddd;background:#fafafa">
    <!-- Grid -->
    ${gridLines}
    <!-- Axis lines -->
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT+chartH}" stroke="#555" stroke-width="1"/>
    <line x1="${padL}" y1="${padT+chartH}" x2="${W-padR}" y2="${padT+chartH}" stroke="#555" stroke-width="1"/>
    <!-- Bars -->
    ${swlBars}
    <!-- Y labels -->
    ${yLabels}
    <!-- X labels -->
    ${xLabels}
    <!-- Axis text -->
    <text x="${padL-30}" y="${(padT+chartH/2).toFixed(1)}" transform="rotate(-90,${padL-30},${(padT+chartH/2).toFixed(1)})" text-anchor="middle" font-size="8" fill="#444">Sound Level (dB)</text>
    <text x="${(padL+chartW/2).toFixed(1)}" y="${(H-4).toFixed(1)}" text-anchor="middle" font-size="8" fill="#444">Octave Band Centre Frequency (Hz)</text>
    <!-- Legend -->
    <!-- Coloured band legend swatches -->
    ${BAR_COLORS.map((col,i)=>`<rect x="${(W-padR-175+i*8)}" y="${padT+2}" width="7" height="11" fill="${col}" opacity="0.9" rx="1"/>`).join("")}
    <text x="${W-padR-175+BAR_COLORS.length*8+4}" y="${padT+11}" font-size="7.5" fill="#333">SWL — Sound Power Level</text>
  </svg>
</div>`;
}

/**
 * buildPumpGeometricDiagram — Pump room cross-section SVG diagram.
 * Same structure as DG diagram but shows pump unit instead of DG/fan set.
 * No exhaust/intake ducts (pumps use through-wall/door/ceiling paths only).
 */
function buildPumpGeometricDiagram(form, path, pathLabel, diagramId){
  const rm   = form.room           || {};
  const de   = form.distanceEffect || {};
  const _useRoom = form.roomOrDistance === "spaceRoom";
  const L   = Number(rm.length_m)  || "–";
  const W   = Number(rm.width_m)   || "–";
  const Ht  = Number(rm.height_m)  || "–";
  const dist = (_useRoom ? Number(rm.distance_m) : Number(de.distance_m)) || "–";
  const slabMm = Number(rm.slab_mm) || "–";
  const uid = diagramId||"p0";
  function f(n){ return (+n).toFixed(1); }

  const SW = 1100, SH = 600;

  const LWX  = 220;
  const RWX  = 830;
  const WTHK = 36;
  const STHK = 46;
  const IL   = LWX + WTHK;    // 256
  const IR   = RWX - WTHK;    // 794
  const IW   = IR - IL;       // 538

  const PT   = 170;
  const PB   = 405;
  const PH   = PB - PT;        // 235
  const TSY  = PT - STHK;      // 124
  const BSY  = PB;              // 405
  const URT  = 20;
  const LRB  = SH - 24;

  /* Path colours */
  const PC_MAP = {
    through_door:          "#d97706",
    through_wall:          "#16a34a",
    through_ceiling_above: "#7c3aed",
    through_ceiling_below: "#0891b2",
    exhaust:               "#e53e3e",
    intake:                "#3182ce",
  };
  const PC = PC_MAP[path] || "#6366f1";

  /* Structural colour palette */
  const SLAB_BASE  = "#8fa3ad";
  const SLAB_DARK  = "#3d5a63";
  const DOT_CLR    = "#0f2733";
  const DOT_RING   = "#1e4d5f";
  const WALL_BASE  = "#a8bfc7";
  const WALL_DARK  = "#4a6670";
  const HATCH_CLR  = "#3d5a63";
  const PLANT_BG   = "#fdfcf7";
  const PLANT_BORDER = "#7b96a0";
  const UPPER_BG   = "#dbeafe";
  const UPPER_STK  = "#93c5fd";
  const LOWER_BG   = "#dcfce7";
  const LOWER_STK  = "#86efac";
  const DIM_CLR    = "#6d28d9";
  const DIM_LINE   = "#7c3aed";

  /* Pump-specific colours */
  const PUMP_BODY  = "#1e40af";   // pump casing — deep blue
  const PUMP_PANEL = "#3b82f6";   // pump face panel
  const PUMP_TRIM  = "#1e3a8a";   // pump trim/edge
  const PUMP_VOLUTE= "#2563eb";   // volute casing
  const PUMP_SHAFT = "#1d4ed8";   // shaft coupling
  const PIPE_CLR   = "#374151";   // pipe — dark steel
  const PIPE_HLT   = "#6b7280";   // pipe highlight
  const VALVE_CLR  = "#1f2937";   // valve body
  const BASE_CLR   = "#334155";   // base plate
  const BASE_DRK   = "#1e293b";

  const MK  = `pmk-${uid}`;
  const MKL = `pmkl-${uid}`;
  const GS  = `pgs-${uid}`;
  const GW  = `pgw-${uid}`;
  const GP  = `pgp-${uid}`;   // pump gradient
  const FSH = `pfsh-${uid}`;

  const defs = `
    <marker id="${MK}" markerWidth="12" markerHeight="8" refX="10" refY="4" orient="auto">
      <polygon points="0 0,12 4,0 8" fill="${PC}"/>
    </marker>
    <marker id="${MKL}" markerWidth="12" markerHeight="8" refX="2" refY="4" orient="auto">
      <polygon points="12 0,0 4,12 8" fill="${PC}"/>
    </marker>
    <linearGradient id="${GS}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%"   stop-color="#c5d5db"/>
      <stop offset="40%"  stop-color="${SLAB_BASE}"/>
      <stop offset="100%" stop-color="${SLAB_DARK}"/>
    </linearGradient>
    <linearGradient id="${GW}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%"   stop-color="#c5d5db"/>
      <stop offset="50%"  stop-color="${WALL_BASE}"/>
      <stop offset="100%" stop-color="${WALL_DARK}"/>
    </linearGradient>
    <radialGradient id="${GP}" cx="40%" cy="35%" r="65%">
      <stop offset="0%"   stop-color="#60a5fa"/>
      <stop offset="50%"  stop-color="${PUMP_PANEL}"/>
      <stop offset="100%" stop-color="${PUMP_TRIM}"/>
    </radialGradient>
    <filter id="${FSH}" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="2" dy="3" stdDeviation="3" flood-color="#00000040"/>
    </filter>`;

  /* Helpers */
  function slabDots(x,y,w,h){
    const cols=Math.floor(w/28), rows=3;
    const sx=w/(cols+1), sy=h/(rows+1);
    let d="";
    for(let r=1;r<=rows;r++)
      for(let c=1;c<=cols;c++){
        const cx2=f(x+c*sx), cy2=f(y+r*sy);
        d+=`<circle cx="${cx2}" cy="${cy2}" r="5" fill="${DOT_RING}"/>`;
        d+=`<circle cx="${cx2}" cy="${cy2}" r="3.5" fill="${DOT_CLR}"/>`;
        d+=`<circle cx="${f(x+c*sx-1.2)}" cy="${f(y+r*sy-1.2)}" r="1.2" fill="#3a7a94" opacity="0.5"/>`;
      }
    return d;
  }

  function drawSlab(x,y,w,h,lbl){
    return `
      <rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"
        fill="url(#${GS})" stroke="${SLAB_DARK}" stroke-width="2.5"/>
      ${slabDots(x,y,w,h)}
      <line x1="${f(x+2)}" y1="${f(y+1.5)}" x2="${f(x+w-2)}" y2="${f(y+1.5)}" stroke="#d0e4ea" stroke-width="1.5" opacity="0.6"/>
      <text x="${f(x+w/2)}" y="${f(y+h/2+5)}" text-anchor="middle" font-size="11" font-weight="bold"
        fill="white" font-family="Arial" letter-spacing="1">${lbl}</text>`;
  }

  function drawWall(x,y,w,h,lbl){
    const step=14, cid=`pwc${uid}${x|0}`;
    let ln=`<clipPath id="${cid}"><rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"/></clipPath>`;
    ln+=`<g clip-path="url(#${cid})" opacity="0.25">`;
    for(let i=-h;i<w+h;i+=step){
      ln+=`<line x1="${f(x+i)}" y1="${f(y)}" x2="${f(x+i+h)}" y2="${f(y+h)}" stroke="${HATCH_CLR}" stroke-width="1.2"/>`;
      ln+=`<line x1="${f(x+i+h)}" y1="${f(y)}" x2="${f(x+i)}" y2="${f(y+h)}" stroke="${HATCH_CLR}" stroke-width="1.2"/>`;
    }
    ln+=`</g>`;
    return `
      <rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"
        fill="url(#${GW})" stroke="${WALL_DARK}" stroke-width="2.5"/>
      ${ln}
      <line x1="${f(x+1.5)}" y1="${f(y+4)}" x2="${f(x+1.5)}" y2="${f(y+h-4)}" stroke="#d8e8ed" stroke-width="1.5" opacity="0.5"/>
      <text x="${f(x+w/2)}" y="${f(y+h/2+4)}" text-anchor="middle" font-size="9" font-weight="bold"
        fill="#2c4a55" font-family="Arial" transform="rotate(-90,${f(x+w/2)},${f(y+h/2)})">${lbl}</text>`;
  }

  /* Door on right inner wall */
  function drawDoor(botY, dh){
    const dw=44, dx=IR-dw/2-2;
    return `
      <rect x="${f(dx-4)}" y="${f(botY-dh-5)}" width="${f(dw+10)}" height="${f(dh+5)}"
        fill="#292524" stroke="#1c1917" stroke-width="2" rx="2"/>
      <rect x="${f(dx+1)}" y="${f(botY-dh)}" width="${f(dw)}" height="${f(dh)}"
        fill="#78350f" stroke="#451a03" stroke-width="1.5" rx="1"/>
      <rect x="${f(dx+5)}" y="${f(botY-dh+5)}" width="${f(dw-10)}" height="${f(dh*0.40)}"
        fill="#92400e" stroke="#78350f" stroke-width="1" rx="2"/>
      <rect x="${f(dx+5)}" y="${f(botY-dh*0.52)}" width="${f(dw-10)}" height="${f(dh*0.40)}"
        fill="#92400e" stroke="#78350f" stroke-width="1" rx="2"/>
      <circle cx="${f(dx+dw-9)}" cy="${f(botY-dh*0.5)}" r="5" fill="#fbbf24" stroke="#b45309" stroke-width="1.5"/>
      <circle cx="${f(dx+dw-9)}" cy="${f(botY-dh*0.5)}" r="2" fill="#fde68a"/>
      <rect x="${f(IR-18)}" y="${f(botY-dh-20)}" width="38" height="14" fill="#92400e" rx="3"/>
      <text x="${f(IR)}" y="${f(botY-dh-10)}" text-anchor="middle" font-size="9" fill="white" font-weight="bold" font-family="Arial">DOOR</text>`;
  }

  /* Pump unit drawing — centred in plant room */
  function drawPumpSet(){
    // SOURCE box — centred in plant room, sits on floor
    const srcW  = 100;
    const srcH  = 80;
    const srcX  = IL + (IW - srcW) / 2;   // horizontally centred
    const srcBY = PB;
    const srcTY = srcBY - srcH;
    const srcCX = srcX + srcW / 2;        // 525
    const srcCY = srcBY - srcH / 2;       // 365

    // Pump body — centred in SOURCE box, circular volute casing
    const pCX = srcCX;
    const pCY = srcCY;
    const pR  = 32;   // pump volute outer radius

    // Suction pipe — enters from left
    const pipeW = 14;
    const sucX1 = IL + 10;
    const sucX2 = pCX - pR - 2;
    const sucY  = pCY;

    // Discharge pipe — exits to right, then bends up
    const disX1 = pCX + pR + 2;
    const disX2 = IR - 10;
    const disY  = pCY;

    // Base plate
    const bpX = srcX - 8;
    const bpY = srcBY - 10;
    const bpW = srcW + 16;
    const bpH = 10;

    return `
      <!-- ══ SOURCE BOX (PUMP) ══ -->
      <rect x="${f(srcX+2)}" y="${f(srcTY+2)}" width="${f(srcW)}" height="${f(srcH)}" fill="#00000018" rx="3"/>
      <rect x="${f(srcX)}" y="${f(srcTY)}" width="${f(srcW)}" height="${f(srcH)}"
        fill="#e2e8f0" stroke="#334155" stroke-width="2.5" rx="3"/>
      <text x="${f(srcX + srcW/2)}" y="${f(srcTY + srcH/2 + 5)}" text-anchor="middle"
        font-size="13" fill="#1e293b" font-family="Arial" font-weight="bold" letter-spacing="1">PUMP</text>`;
  }

  /* Colored arrows */
  function arrowR(x1,y1,x2,y2,dashed){
    return `
      <line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"
        stroke="${PC}" stroke-width="2" stroke-linecap="round" opacity="0.25"
        ${dashed?'stroke-dasharray="13,5"':''}/>
      <line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"
        stroke="${PC}" stroke-width="5" stroke-linecap="round"
        ${dashed?'stroke-dasharray="13,5"':''} marker-end="url(#${MK})"/>`;
  }

  /* Badge label */
  function badge(cx,cy,txt){
    const bw = txt.length * 7.8 + 28;
    return `
      <rect x="${f(cx-bw/2+2)}" y="${f(cy-11)}" width="${f(bw)}" height="24" fill="#00000030" rx="7"/>
      <rect x="${f(cx-bw/2)}" y="${f(cy-13)}" width="${f(bw)}" height="24" fill="${PC}" rx="7"/>
      <rect x="${f(cx-bw/2+2)}" y="${f(cy-11)}" width="${f(bw-4)}" height="10" fill="white" rx="4" opacity="0.15"/>
      <text x="${f(cx)}" y="${f(cy+5)}" text-anchor="middle" font-size="11" font-weight="bold"
        fill="white" font-family="Arial" letter-spacing="0.5">${txt}</text>`;
  }

  /* Receiver */
  function receiver(cx,cy,sideLabel){
    const RC = PC;
    return `
      <circle cx="${f(cx)}" cy="${f(cy)}" r="22" fill="${RC}" opacity="0.15" stroke="${RC}" stroke-width="2"/>
      <circle cx="${f(cx)}" cy="${f(cy)}" r="16" fill="white" stroke="${RC}" stroke-width="2.5"/>
      <text x="${f(cx)}" y="${f(cy+4)}" text-anchor="middle" font-size="8" font-weight="bold"
        fill="${RC}" font-family="Arial">R</text>
      <text x="${f(sideLabel?cx+28:cx)}" y="${f(sideLabel?cy-2:cy+34)}" text-anchor="${sideLabel?"start":"middle"}" font-size="9" font-weight="bold"
        fill="${RC}" font-family="Arial">Receiver</text>
      <text x="${f(sideLabel?cx+28:cx)}" y="${f(sideLabel?cy+11:cy+46)}" text-anchor="${sideLabel?"start":"middle"}" font-size="9"
        fill="${RC}" font-family="Arial">${dist} m</text>`;
  }

  /* ═══ ASSEMBLE SVG ═══ */
  let svg = `<defs>${defs}</defs>

    <rect x="0" y="0" width="${SW}" height="${SH}" fill="#f1f5f9"/>
    <pattern id="pgrid-${uid}" width="20" height="20" patternUnits="userSpaceOnUse">
      <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#cbd5e1" stroke-width="0.4"/>
    </pattern>
    <rect x="0" y="0" width="${SW}" height="${SH}" fill="url(#pgrid-${uid})" opacity="0.5"/>

    <!-- UPPER FLOOR SPACE -->
    <rect x="${f(IL)}" y="${f(URT)}" width="${f(IW)}" height="${f(TSY-URT)}"
      fill="${UPPER_BG}" stroke="${UPPER_STK}" stroke-width="1.5" rx="2"/>
    <pattern id="pup-hatch-${uid}" width="10" height="10" patternUnits="userSpaceOnUse">
      <line x1="0" y1="10" x2="10" y2="0" stroke="${UPPER_STK}" stroke-width="0.6" opacity="0.4"/>
    </pattern>
    <rect x="${f(IL)}" y="${f(URT)}" width="${f(IW)}" height="${f(TSY-URT)}"
      fill="url(#pup-hatch-${uid})" opacity="0.5"/>

    <!-- LOWER FLOOR SPACE -->
    <rect x="${f(IL)}" y="${f(BSY+STHK)}" width="${f(IW)}" height="${f(LRB-BSY-STHK)}"
      fill="${LOWER_BG}" stroke="${LOWER_STK}" stroke-width="1.5" rx="2"/>
    <pattern id="plo-hatch-${uid}" width="10" height="10" patternUnits="userSpaceOnUse">
      <line x1="0" y1="10" x2="10" y2="0" stroke="${LOWER_STK}" stroke-width="0.6" opacity="0.4"/>
    </pattern>
    <rect x="${f(IL)}" y="${f(BSY+STHK)}" width="${f(IW)}" height="${f(LRB-BSY-STHK)}"
      fill="url(#plo-hatch-${uid})" opacity="0.5"/>

    <!-- PLANT ROOM INTERIOR -->
    <rect x="${f(IL)}" y="${f(PT)}" width="${f(IW)}" height="${f(PH)}" fill="${PLANT_BG}"/>
    <rect x="${f(IL)}" y="${f(PT)}" width="${f(IW)}" height="8" fill="#00000008"/>
    <rect x="${f(IL)}" y="${f(PB-6)}" width="${f(IW)}" height="6" fill="#00000010"/>

    <!-- CEILING SLAB (RC) -->
    ${drawSlab(LWX, TSY, RWX-LWX, STHK, "RC CEILING SLAB")}

    <!-- FLOOR SLAB (RC) -->
    ${drawSlab(LWX, BSY, RWX-LWX, STHK, "RC FLOOR SLAB")}

    <!-- LEFT WALL (RC) -->
    ${drawWall(LWX, PT, WTHK, PH, "RC WALL")}

    <!-- RIGHT WALL (RC) -->
    ${drawWall(IR, PT, WTHK, PH, "RC WALL")}

    <!-- Plant room crisp border -->
    <rect x="${f(IL)}" y="${f(PT)}" width="${f(IW)}" height="${f(PH)}" fill="none" stroke="${PLANT_BORDER}" stroke-width="2"/>

    <!-- Plant room title tag -->
    <rect x="${f(IL+8)}" y="${f(PT+5)}" width="210" height="18" fill="#1e3a5f" rx="4" opacity="0.85"/>
    <text x="${f(IL+16)}" y="${f(PT+17)}" font-size="11" font-weight="bold" fill="#e2e8f0" font-family="Arial" letter-spacing="0.5">PUMP ROOM (Source Room)</text>

    <!-- PUMP SET -->
    ${drawPumpSet()}

    <!-- DIMENSION ANNOTATIONS -->
    ${(path==="through_wall"||path==="through_door") ? `
    <line x1="${f(LWX-22)}" y1="${f(TSY)}" x2="${f(LWX-22)}" y2="${f(PT)}" stroke="${DIM_LINE}" stroke-width="1.5"/>
    <line x1="${f(LWX-28)}" y1="${f(TSY)}" x2="${f(LWX-16)}" y2="${f(TSY)}" stroke="${DIM_LINE}" stroke-width="1.5"/>
    <line x1="${f(LWX-28)}" y1="${f(PT)}"  x2="${f(LWX-16)}" y2="${f(PT)}"  stroke="${DIM_LINE}" stroke-width="1.5"/>
    <text x="${f(LWX-32)}" y="${f(TSY+STHK/2+4)}" text-anchor="end" font-size="10" fill="${DIM_CLR}" font-weight="bold" font-family="Arial">${slabMm} mm slab</text>
    <line x1="${f(LWX-46)}" y1="${f(PT)}" x2="${f(LWX-46)}" y2="${f(PB)}" stroke="${DIM_LINE}" stroke-width="1.5" stroke-dasharray="5,3"/>
    <line x1="${f(LWX-52)}" y1="${f(PT)}" x2="${f(LWX-40)}" y2="${f(PT)}"  stroke="${DIM_LINE}" stroke-width="1.5"/>
    <line x1="${f(LWX-52)}" y1="${f(PB)}" x2="${f(LWX-40)}" y2="${f(PB)}"  stroke="${DIM_LINE}" stroke-width="1.5"/>
    <text x="${f(LWX-55)}" y="${f(PT+PH/2+4)}" text-anchor="end" font-size="11" fill="${DIM_CLR}" font-weight="bold" font-family="Arial">H=${Ht} m</text>
    ` : `
    <line x1="${f(RWX+22)}" y1="${f(TSY)}" x2="${f(RWX+22)}" y2="${f(PT)}" stroke="${DIM_LINE}" stroke-width="1.5"/>
    <line x1="${f(RWX+16)}" y1="${f(TSY)}" x2="${f(RWX+28)}" y2="${f(TSY)}" stroke="${DIM_LINE}" stroke-width="1.5"/>
    <line x1="${f(RWX+16)}" y1="${f(PT)}"  x2="${f(RWX+28)}" y2="${f(PT)}"  stroke="${DIM_LINE}" stroke-width="1.5"/>
    <text x="${f(RWX+32)}" y="${f(TSY+STHK/2+4)}" text-anchor="start" font-size="10" fill="${DIM_CLR}" font-weight="bold" font-family="Arial">${slabMm} mm slab</text>
    <line x1="${f(RWX+56)}" y1="${f(PT)}" x2="${f(RWX+56)}" y2="${f(PB)}" stroke="${DIM_LINE}" stroke-width="1.5" stroke-dasharray="5,3"/>
    <line x1="${f(RWX+50)}" y1="${f(PT)}" x2="${f(RWX+62)}" y2="${f(PT)}"  stroke="${DIM_LINE}" stroke-width="1.5"/>
    <line x1="${f(RWX+50)}" y1="${f(PB)}" x2="${f(RWX+62)}" y2="${f(PB)}"  stroke="${DIM_LINE}" stroke-width="1.5"/>
    <text x="${f(RWX+66)}" y="${f(PT+PH/2+4)}" text-anchor="start" font-size="11" fill="${DIM_CLR}" font-weight="bold" font-family="Arial">H=${Ht} m</text>
    `}

    <!-- Room width dimension -->
    <line x1="${f(IL)}" y1="${f(TSY-16)}" x2="${f(IR)}" y2="${f(TSY-16)}" stroke="${DIM_LINE}" stroke-width="1.5" stroke-dasharray="5,3"/>
    <line x1="${f(IL)}" y1="${f(TSY-22)}" x2="${f(IL)}" y2="${f(TSY-10)}" stroke="${DIM_LINE}" stroke-width="1.5"/>
    <line x1="${f(IR)}" y1="${f(TSY-22)}" x2="${f(IR)}" y2="${f(TSY-10)}" stroke="${DIM_LINE}" stroke-width="1.5"/>
    <text x="${f(IL+IW/2)}" y="${f(TSY-19)}" text-anchor="middle" font-size="11" fill="${DIM_CLR}" font-weight="bold" font-family="Arial">L=${L} m</text>
    `;

  /* PATH-SPECIFIC: arrows + badge + receiver */
  let arrowsSvg = "", badgesSvg = "";

  // Source box coordinates
  const srcCX = IL + IW / 2;    // 525
  const srcRX = IL + IW / 2 + 50; // 575 (right edge of 100-wide box)
  const srcCY = PB - 40;        // 365 (centre Y of 80-tall box)
  const srcTY = PB - 80;        // 325 (top of box)
  const srcBY2 = PB;             // 405 (bottom of box)

  if(path === "through_door"){
    arrowsSvg += drawDoor(PB, PH * 0.65);
    arrowsSvg += arrowR(srcRX, srcCY, RWX + 18, srcCY, false);
    badgesSvg += badge(RWX + 90, srcCY - 38, "THROUGH DOOR");
    badgesSvg += receiver(RWX + 90, srcCY + 22);

  } else if(path === "through_wall"){
    arrowsSvg += arrowR(srcRX, srcCY, RWX + 18, srcCY, true);
    arrowsSvg += `<rect x="${f(IR)}" y="${f(PT+PH*0.28)}" width="${f(WTHK)}" height="${f(PH*0.38)}" fill="${PC}" opacity="0.2" rx="2"/>`;
    badgesSvg += badge(RWX + 90, srcCY - 38, "THROUGH WALL");
    badgesSvg += receiver(RWX + 90, srcCY + 22);

  } else if(path === "through_ceiling_above"){
    arrowsSvg += arrowR(srcCX, srcTY, srcCX, TSY, false);
    arrowsSvg += `<rect x="${f(srcCX-24)}" y="${f(TSY)}" width="48" height="${f(STHK)}" fill="${PC}" opacity="0.2" rx="3"/>`;
    badgesSvg += badge(srcCX + 68, TSY - 100, "THROUGH CEILING ABOVE");
    badgesSvg += receiver(srcCX + 68, TSY - 52, true);

  } else if(path === "through_ceiling_below"){
    arrowsSvg += arrowR(srcCX, srcBY2, srcCX, BSY + STHK, false);
    arrowsSvg += `<rect x="${f(srcCX-24)}" y="${f(BSY)}" width="48" height="${f(STHK)}" fill="${PC}" opacity="0.2" rx="3"/>`;
    badgesSvg += receiver(srcCX + 68, BSY + STHK + 22);
    badgesSvg += badge(srcCX + 68, BSY + STHK + 62, "THROUGH CEILING BELOW");
  }

  const pSvg = arrowsSvg + badgesSvg;

  /* Legend bar */
  const LY = SH - 22;
  const legend = `
    <rect x="1" y="${f(LY-18)}" width="${SW-2}" height="30" fill="#1e293b" rx="0"/>
    <rect x="1" y="${f(LY-18)}" width="${SW-2}" height="4"  fill="#334155" rx="0"/>
    <rect x="12" y="${f(LY-11)}" width="22" height="13" fill="url(#${GS})" stroke="${SLAB_DARK}" stroke-width="1" rx="2"/>
    <circle cx="19" cy="${f(LY-5)}" r="3" fill="${DOT_CLR}"/>
    <circle cx="27" cy="${f(LY-5)}" r="3" fill="${DOT_CLR}"/>
    <text x="38" y="${f(LY+3)}" font-size="10" fill="#cbd5e1" font-weight="bold" font-family="Arial">RC Slab/Wall</text>
    <rect x="140" y="${f(LY-11)}" width="22" height="13" fill="${PLANT_BG}" stroke="#78909c" stroke-width="1" rx="2"/>
    <text x="166" y="${f(LY+3)}" font-size="10" fill="#cbd5e1" font-weight="bold" font-family="Arial">Pump Room</text>
    <rect x="260" y="${f(LY-11)}" width="22" height="13" fill="#e2e8f0" stroke="#334155" stroke-width="1.5" rx="2"/>
    <text x="286" y="${f(LY+3)}" font-size="10" fill="#e2e8f0" font-weight="bold" font-family="Arial">Pump (Source)</text>
    <line x1="510" y1="${f(LY-5)}" x2="535" y2="${f(LY-5)}" stroke="${PC}" stroke-width="6" stroke-linecap="round"/>
    <polygon points="535,${f(LY-10)} 547,${f(LY-5)} 535,${f(LY)}" fill="${PC}"/>
    <text x="552" y="${f(LY+3)}" font-size="10" fill="${PC}" font-weight="bold" font-family="Arial">Path: ${pathLabel}</text>
    <text x="${SW-10}" y="${f(LY+3)}" text-anchor="end" font-size="9" fill="#94a3b8" font-family="Arial">${L}×${W}×${Ht} m  |  Rcvr ${dist} m</text>`;

  svg += pSvg + legend;

  return `
<div style="margin:10px 0 20px;page-break-inside:avoid;overflow:hidden">
  <div style="font-family:'Times New Roman',serif;font-size:9.5pt;font-weight:bold;color:#1e3a5f;
              margin-bottom:6px;text-align:center;letter-spacing:0.06em;text-transform:uppercase">
    Fig. 2 &mdash; Space Geometry &amp; Sound Transmission Path &nbsp;&bull;&nbsp; ${pathLabel}
  </div>
  <svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}"
       viewBox="0 0 ${SW} ${SH}" overflow="hidden"
       style="max-width:100%;height:auto;display:block;margin:0 auto;
              border:2px solid #334155;border-radius:6px;
              box-shadow:0 4px 16px rgba(0,0,0,0.18);background:#f1f5f9">
    ${svg}
  </svg>
</div>`;
}

/**
 * buildGeometricDiagram — dispatches to DG or Pump diagram based on equipmentType.
 * DG diagram: Cutaway building cross-section with DG set + ducts + louvres.
 * Pump diagram: Pump room cross-section with pump unit + pipework.
 */
function buildGeometricDiagram(form, path, pathLabel, diagramId){
  const equipType = (form && form.equipmentType) || "DG";
  if(equipType === "Pump"){
    return buildPumpGeometricDiagram(form, path, pathLabel, diagramId);
  }

  /* ════ DG DIAGRAM (original — unchanged) ════ */
  const rm   = form.room           || {};
  const de   = form.distanceEffect || {};
  const isDuct = DUCT_PATHS.includes(path);
  const _useRoom = form.roomOrDistance === "spaceRoom";
  const L   = Number(rm.length_m)  || "–";
  const W   = Number(rm.width_m)   || "–";
  const Ht  = Number(rm.height_m)  || "–";
  const dist = (_useRoom ? Number(rm.distance_m) : Number(de.distance_m)) || "–";
  const slabMm = Number(rm.slab_mm) || "–";
  const uid = diagramId||"g0";
  function f(n){ return (+n).toFixed(1); }

  const SW = 1100, SH = 600;
  const LWX  = 220;
  const RWX  = 830;
  const WTHK = 36;
  const STHK = 46;
  const IL   = LWX + WTHK;
  const IR   = RWX - WTHK;
  const IW   = IR - IL;
  const PT   = 170;
  const PB   = 405;
  const PH   = PB - PT;
  const TSY  = PT - STHK;
  const BSY  = PB;
  const URT  = 20;
  const LRB  = SH - 24;

  const PC_MAP = {
    exhaust:               "#e53e3e",
    intake:                "#3182ce",
    through_door:          "#d97706",
    through_wall:          "#16a34a",
    through_ceiling_above: "#7c3aed",
    through_ceiling_below: "#0891b2",
  };
  const PC = PC_MAP[path] || "#6366f1";

  const SLAB_BASE  = "#8fa3ad";
  const SLAB_MID   = "#7b96a0";
  const SLAB_DARK  = "#3d5a63";
  const DOT_CLR    = "#0f2733";
  const DOT_RING   = "#1e4d5f";
  const WALL_BASE  = "#a8bfc7";
  const WALL_MID   = "#90adb8";
  const WALL_DARK  = "#4a6670";
  const HATCH_CLR  = "#3d5a63";
  const PLANT_BG   = "#fdfcf7";
  const PLANT_BORDER = "#7b96a0";
  const UPPER_BG   = "#dbeafe";
  const UPPER_STK  = "#93c5fd";
  const LOWER_BG   = "#dcfce7";
  const LOWER_STK  = "#86efac";
  const CAB_BASE   = "#4a5568";
  const CAB_PANEL  = "#718096";
  const CAB_TRIM   = "#2d3748";
  const CAB_DOOR   = "#a0aec0";
  const FAN_RING   = "#2d4a5a";
  const FAN_FACE   = "#3a6070";
  const FAN_HUB    = "#1a3040";
  const SHAFT_CLR  = "#4a6670";
  const PLINTH_CLR = "#334155";
  const PLINTH_DRK = "#1e293b";
  const DC_EX      = "#b45309";
  const DC_IN      = "#1d4ed8";
  const DC_BORDER  = "#1e293b";
  const DIM_CLR    = "#6d28d9";
  const DIM_LINE   = "#7c3aed";

  const MK  = `amk-${uid}`;
  const MKL = `amkl-${uid}`;
  const GS  = `gs-${uid}`;
  const GW  = `gw-${uid}`;
  const GC  = `gc-${uid}`;
  const GF  = `gf-${uid}`;
  const GDP = `gdp-${uid}`;
  const GDI = `gdi-${uid}`;
  const FSH = `fsh-${uid}`;

  const defs = `
    <marker id="${MK}" markerWidth="12" markerHeight="8" refX="10" refY="4" orient="auto">
      <polygon points="0 0,12 4,0 8" fill="${PC}"/>
    </marker>
    <marker id="${MKL}" markerWidth="12" markerHeight="8" refX="2" refY="4" orient="auto">
      <polygon points="12 0,0 4,12 8" fill="${PC}"/>
    </marker>
    <linearGradient id="${GS}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%"   stop-color="#c5d5db"/>
      <stop offset="40%"  stop-color="${SLAB_BASE}"/>
      <stop offset="100%" stop-color="${SLAB_DARK}"/>
    </linearGradient>
    <linearGradient id="${GW}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%"   stop-color="#c5d5db"/>
      <stop offset="50%"  stop-color="${WALL_BASE}"/>
      <stop offset="100%" stop-color="${WALL_DARK}"/>
    </linearGradient>
    <linearGradient id="${GC}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%"   stop-color="#5a6880"/>
      <stop offset="60%"  stop-color="${CAB_BASE}"/>
      <stop offset="100%" stop-color="${CAB_TRIM}"/>
    </linearGradient>
    <radialGradient id="${GF}" cx="40%" cy="35%" r="65%">
      <stop offset="0%"   stop-color="#4d7a90"/>
      <stop offset="60%"  stop-color="${FAN_FACE}"/>
      <stop offset="100%" stop-color="${FAN_RING}"/>
    </radialGradient>
    <linearGradient id="${GDP}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%"   stop-color="#f59e0b"/>
      <stop offset="50%"  stop-color="${DC_EX}"/>
      <stop offset="100%" stop-color="#92400e"/>
    </linearGradient>
    <linearGradient id="${GDI}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%"   stop-color="#60a5fa"/>
      <stop offset="50%"  stop-color="${DC_IN}"/>
      <stop offset="100%" stop-color="#1e3a8a"/>
    </linearGradient>
    <filter id="${FSH}" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="2" dy="3" stdDeviation="3" flood-color="#00000040"/>
    </filter>`;

  function slabDots(x,y,w,h){
    const cols=Math.floor(w/28), rows=3;
    const sx=w/(cols+1), sy=h/(rows+1);
    let d="";
    for(let r=1;r<=rows;r++)
      for(let c=1;c<=cols;c++){
        const cx2=f(x+c*sx), cy2=f(y+r*sy);
        d+=`<circle cx="${cx2}" cy="${cy2}" r="5" fill="${DOT_RING}"/>`;
        d+=`<circle cx="${cx2}" cy="${cy2}" r="3.5" fill="${DOT_CLR}"/>`;
        d+=`<circle cx="${f(x+c*sx-1.2)}" cy="${f(y+r*sy-1.2)}" r="1.2" fill="#3a7a94" opacity="0.5"/>`;
      }
    return d;
  }

  function drawSlab(x,y,w,h,lbl){
    return `
      <rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"
        fill="url(#${GS})" stroke="${SLAB_DARK}" stroke-width="2.5"/>
      ${slabDots(x,y,w,h)}
      <line x1="${f(x+2)}" y1="${f(y+1.5)}" x2="${f(x+w-2)}" y2="${f(y+1.5)}" stroke="#d0e4ea" stroke-width="1.5" opacity="0.6"/>
      <text x="${f(x+w/2)}" y="${f(y+h/2+5)}" text-anchor="middle" font-size="11" font-weight="bold"
        fill="white" font-family="Arial" letter-spacing="1">${lbl}</text>`;
  }

  function drawWall(x,y,w,h,lbl){
    const step=14, cid=`wc${uid}${x|0}`;
    let ln=`<clipPath id="${cid}"><rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"/></clipPath>`;
    ln+=`<g clip-path="url(#${cid})" opacity="0.25">`;
    for(let i=-h;i<w+h;i+=step){
      ln+=`<line x1="${f(x+i)}" y1="${f(y)}" x2="${f(x+i+h)}" y2="${f(y+h)}" stroke="${HATCH_CLR}" stroke-width="1.2"/>`;
      ln+=`<line x1="${f(x+i+h)}" y1="${f(y)}" x2="${f(x+i)}" y2="${f(y+h)}" stroke="${HATCH_CLR}" stroke-width="1.2"/>`;
    }
    ln+=`</g>`;
    return `
      <rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"
        fill="url(#${GW})" stroke="${WALL_DARK}" stroke-width="2.5"/>
      ${ln}
      <line x1="${f(x+1.5)}" y1="${f(y+4)}" x2="${f(x+1.5)}" y2="${f(y+h-4)}" stroke="#d8e8ed" stroke-width="1.5" opacity="0.5"/>
      <text x="${f(x+w/2)}" y="${f(y+h/2+4)}" text-anchor="middle" font-size="9" font-weight="bold"
        fill="#2c4a55" font-family="Arial" transform="rotate(-90,${f(x+w/2)},${f(y+h/2)})">${lbl}</text>`;
  }

  function drawLouvre(x,y,w,h,isExhaust){
    const nSlats=8;
    const slH=(h-10)/nSlats - 1.5;
    const slColor = isExhaust ? "#fbbf24" : "#93c5fd";
    const slStroke = isExhaust ? "#b45309" : "#2563eb";
    const frameColor = isExhaust ? "#7c2d12" : "#1e3a5f";
    let sl="";
    for(let i=0;i<nSlats;i++){
      const sy2=y+6+i*(h-10)/nSlats;
      sl+=`<rect x="${f(x+3)}" y="${f(sy2)}" width="${f(w-6)}" height="${f(slH)}"
        fill="${slColor}" stroke="${slStroke}" stroke-width="0.7" rx="1" opacity="0.9"/>`;
      sl+=`<line x1="${f(x+3)}" y1="${f(sy2+slH)}" x2="${f(x+w-3)}" y2="${f(sy2+slH)}" stroke="${slStroke}" stroke-width="0.5" opacity="0.4"/>`;
    }
    return `
      <rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${frameColor}" stroke="#0f172a" stroke-width="2" rx="3"/>
      <rect x="${f(x+2)}" y="${f(y+2)}" width="${f(w-4)}" height="${f(h-4)}" fill="none" stroke="#00000030" stroke-width="2" rx="2"/>
      ${sl}
      <text x="${f(x+w/2)}" y="${f(y-5)}" text-anchor="middle" font-size="8" font-weight="bold"
        fill="${isExhaust?'#b45309':'#1d4ed8'}" font-family="Arial">${isExhaust?'EXH':'INT'}</text>`;
  }

  function drawDGSet(){
    const srcW  = 100;
    const srcH  = 80;
    const srcX  = IL + (IW - srcW) / 2;
    const srcBY = PB;
    const srcTY = srcBY - srcH;
    const dH = 26;
    const louvH = 42;
    const inExitY  = PT + PH * 0.18;
    const inDH     = 16;
    const inRunY   = inExitY - inDH / 2;
    const inDuctLen = 80;
    const inLouvH  = 28;
    const exExitY    = srcTY + srcH * 0.5;
    const exDH       = 24;
    const exRunY     = exExitY - exDH / 2;
    const exDuctStart = srcX;
    const exLouvH    = 36;

    return `
      <!-- INTAKE DUCT (blue) -->
      <rect x="${f(IL)}" y="${f(inRunY)}" width="${f(inDuctLen)}" height="${f(inDH)}"
        fill="url(#${GDI})" stroke="${DC_BORDER}" stroke-width="1.4"/>
      <line x1="${f(IL+3)}" y1="${f(inRunY+2)}" x2="${f(IL+inDuctLen-4)}" y2="${f(inRunY+2)}" stroke="#bfdbfe" stroke-width="0.8" opacity="0.55"/>
      <rect x="${f(IL+inDuctLen)}" y="${f(inRunY-2)}" width="6" height="${f(inDH+4)}" fill="#1e3a5f" stroke="#0f172a" stroke-width="1" rx="1"/>
      ${drawLouvre(LWX - 3, inExitY - inLouvH/2, WTHK + 3, inLouvH, false)}

      <!-- EXHAUST DUCT (amber) -->
      <rect x="${f(IL)}" y="${f(exRunY)}" width="${f(exDuctStart - IL)}" height="${f(exDH)}"
        fill="url(#${GDP})" stroke="${DC_BORDER}" stroke-width="1.8"/>
      <line x1="${f(IL+3)}" y1="${f(exRunY+2)}" x2="${f(exDuctStart-3)}" y2="${f(exRunY+2)}" stroke="#fde68a" stroke-width="1" opacity="0.55"/>
      ${drawLouvre(LWX - 3, exExitY - exLouvH/2, WTHK + 3, exLouvH, true)}

      <!-- SOURCE BOX -->
      <rect x="${f(srcX+2)}" y="${f(srcTY+2)}" width="${f(srcW)}" height="${f(srcH)}" fill="#00000018" rx="3"/>
      <rect x="${f(srcX)}" y="${f(srcTY)}" width="${f(srcW)}" height="${f(srcH)}"
        fill="#e2e8f0" stroke="#334155" stroke-width="2.5" rx="3"/>
      <text x="${f(srcX + srcW/2)}" y="${f(srcTY + srcH/2 + 5)}" text-anchor="middle"
        font-size="13" fill="#1e293b" font-family="Arial" font-weight="bold" letter-spacing="1">SOURCE</text>`;
  }

  function drawDoor(botY, dh){
    const dw=44, dx=IR-dw/2-2;
    return `
      <rect x="${f(dx-4)}" y="${f(botY-dh-5)}" width="${f(dw+10)}" height="${f(dh+5)}"
        fill="#292524" stroke="#1c1917" stroke-width="2" rx="2"/>
      <rect x="${f(dx+1)}" y="${f(botY-dh)}" width="${f(dw)}" height="${f(dh)}"
        fill="#78350f" stroke="#451a03" stroke-width="1.5" rx="1"/>
      <rect x="${f(dx+5)}" y="${f(botY-dh+5)}" width="${f(dw-10)}" height="${f(dh*0.40)}"
        fill="#92400e" stroke="#78350f" stroke-width="1" rx="2"/>
      <rect x="${f(dx+5)}" y="${f(botY-dh*0.52)}" width="${f(dw-10)}" height="${f(dh*0.40)}"
        fill="#92400e" stroke="#78350f" stroke-width="1" rx="2"/>
      <circle cx="${f(dx+dw-9)}" cy="${f(botY-dh*0.5)}" r="5" fill="#fbbf24" stroke="#b45309" stroke-width="1.5"/>
      <circle cx="${f(dx+dw-9)}" cy="${f(botY-dh*0.5)}" r="2" fill="#fde68a"/>
      <rect x="${f(IR-18)}" y="${f(botY-dh-20)}" width="38" height="14" fill="#92400e" rx="3"/>
      <text x="${f(IR)}" y="${f(botY-dh-10)}" text-anchor="middle" font-size="9" fill="white" font-weight="bold" font-family="Arial">DOOR</text>`;
  }

  function arrowR(x1,y1,x2,y2,dashed){
    return `
      <line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"
        stroke="${PC}" stroke-width="2" stroke-linecap="round" opacity="0.25"
        ${dashed?'stroke-dasharray="13,5"':''}/>
      <line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"
        stroke="${PC}" stroke-width="5" stroke-linecap="round"
        ${dashed?'stroke-dasharray="13,5"':''} marker-end="url(#${MK})"/>`;
  }
  function arrowL(x1,y1,x2,y2){
    return `
      <line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"
        stroke="${PC}" stroke-width="2" stroke-linecap="round" opacity="0.25"/>
      <line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"
        stroke="${PC}" stroke-width="5" stroke-linecap="round" marker-end="url(#${MKL})"/>`;
  }

  function badge(cx,cy,txt){
    const bw = txt.length * 7.8 + 28;
    return `
      <rect x="${f(cx-bw/2+2)}" y="${f(cy-11)}" width="${f(bw)}" height="24" fill="#00000030" rx="7"/>
      <rect x="${f(cx-bw/2)}" y="${f(cy-13)}" width="${f(bw)}" height="24" fill="${PC}" rx="7"/>
      <rect x="${f(cx-bw/2+2)}" y="${f(cy-11)}" width="${f(bw-4)}" height="10" fill="white" rx="4" opacity="0.15"/>
      <text x="${f(cx)}" y="${f(cy+5)}" text-anchor="middle" font-size="11" font-weight="bold"
        fill="white" font-family="Arial" letter-spacing="0.5">${txt}</text>`;
  }

  function receiver(cx,cy,sideLabel){
    const RC = PC;
    return `
      <circle cx="${f(cx)}" cy="${f(cy)}" r="22" fill="${RC}" opacity="0.15" stroke="${RC}" stroke-width="2"/>
      <circle cx="${f(cx)}" cy="${f(cy)}" r="16" fill="white" stroke="${RC}" stroke-width="2.5"/>
      <text x="${f(cx)}" y="${f(cy+4)}" text-anchor="middle" font-size="8" font-weight="bold"
        fill="${RC}" font-family="Arial">R</text>
      <text x="${f(sideLabel?cx+28:cx)}" y="${f(sideLabel?cy-2:cy+34)}" text-anchor="${sideLabel?"start":"middle"}" font-size="9" font-weight="bold"
        fill="${RC}" font-family="Arial">Receiver</text>
      <text x="${f(sideLabel?cx+28:cx)}" y="${f(sideLabel?cy+11:cy+46)}" text-anchor="${sideLabel?"start":"middle"}" font-size="9"
        fill="${RC}" font-family="Arial">${dist} m</text>`;
  }

  let svg = `<defs>${defs}</defs>

    <rect x="0" y="0" width="${SW}" height="${SH}" fill="#f1f5f9"/>
    <pattern id="grid-${uid}" width="20" height="20" patternUnits="userSpaceOnUse">
      <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#cbd5e1" stroke-width="0.4"/>
    </pattern>
    <rect x="0" y="0" width="${SW}" height="${SH}" fill="url(#grid-${uid})" opacity="0.5"/>

    <!-- UPPER FLOOR SPACE -->
    <rect x="${f(IL)}" y="${f(URT)}" width="${f(IW)}" height="${f(TSY-URT)}"
      fill="${UPPER_BG}" stroke="${UPPER_STK}" stroke-width="1.5" rx="2"/>
    <pattern id="up-hatch-${uid}" width="10" height="10" patternUnits="userSpaceOnUse">
      <line x1="0" y1="10" x2="10" y2="0" stroke="${UPPER_STK}" stroke-width="0.6" opacity="0.4"/>
    </pattern>
    <rect x="${f(IL)}" y="${f(URT)}" width="${f(IW)}" height="${f(TSY-URT)}"
      fill="url(#up-hatch-${uid})" opacity="0.5"/>

    <!-- LOWER FLOOR SPACE -->
    <rect x="${f(IL)}" y="${f(BSY+STHK)}" width="${f(IW)}" height="${f(LRB-BSY-STHK)}"
      fill="${LOWER_BG}" stroke="${LOWER_STK}" stroke-width="1.5" rx="2"/>
    <pattern id="lo-hatch-${uid}" width="10" height="10" patternUnits="userSpaceOnUse">
      <line x1="0" y1="10" x2="10" y2="0" stroke="${LOWER_STK}" stroke-width="0.6" opacity="0.4"/>
    </pattern>
    <rect x="${f(IL)}" y="${f(BSY+STHK)}" width="${f(IW)}" height="${f(LRB-BSY-STHK)}"
      fill="url(#lo-hatch-${uid})" opacity="0.5"/>

    <!-- PLANT ROOM INTERIOR -->
    <rect x="${f(IL)}" y="${f(PT)}" width="${f(IW)}" height="${f(PH)}" fill="${PLANT_BG}"/>
    <rect x="${f(IL)}" y="${f(PT)}" width="${f(IW)}" height="8" fill="#00000008"/>
    <rect x="${f(IL)}" y="${f(PB-6)}" width="${f(IW)}" height="6" fill="#00000010"/>

    <!-- CEILING SLAB (RC) -->
    ${drawSlab(LWX, TSY, RWX-LWX, STHK, "RC CEILING SLAB")}

    <!-- FLOOR SLAB (RC) -->
    ${drawSlab(LWX, BSY, RWX-LWX, STHK, "RC FLOOR SLAB")}

    <!-- LEFT WALL (RC) -->
    ${drawWall(LWX, PT, WTHK, PH, "RC WALL")}

    <!-- RIGHT WALL (RC) -->
    ${drawWall(IR, PT, WTHK, PH, "RC WALL")}

    <!-- Plant room crisp border -->
    <rect x="${f(IL)}" y="${f(PT)}" width="${f(IW)}" height="${f(PH)}" fill="none" stroke="${PLANT_BORDER}" stroke-width="2"/>

    <!-- Plant room title tag -->
    <rect x="${f(IL+8)}" y="${f(PT+5)}" width="210" height="18" fill="#1e3a5f" rx="4" opacity="0.85"/>
    <text x="${f(IL+16)}" y="${f(PT+17)}" font-size="11" font-weight="bold" fill="#e2e8f0" font-family="Arial" letter-spacing="0.5">PLANT ROOM (Source Room)</text>

    <!-- DG SET + Ducts + Louvres -->
    ${drawDGSet()}

    <!-- DIMENSION ANNOTATIONS -->
    ${(path==="through_wall"||path==="through_door") ? `
    <line x1="${f(LWX-22)}" y1="${f(TSY)}" x2="${f(LWX-22)}" y2="${f(PT)}" stroke="${DIM_LINE}" stroke-width="1.5"/>
    <line x1="${f(LWX-28)}" y1="${f(TSY)}" x2="${f(LWX-16)}" y2="${f(TSY)}" stroke="${DIM_LINE}" stroke-width="1.5"/>
    <line x1="${f(LWX-28)}" y1="${f(PT)}"  x2="${f(LWX-16)}" y2="${f(PT)}"  stroke="${DIM_LINE}" stroke-width="1.5"/>
    <text x="${f(LWX-32)}" y="${f(TSY+STHK/2+4)}" text-anchor="end" font-size="10" fill="${DIM_CLR}" font-weight="bold" font-family="Arial">${slabMm} mm slab</text>
    <line x1="${f(LWX-46)}" y1="${f(PT)}" x2="${f(LWX-46)}" y2="${f(PB)}" stroke="${DIM_LINE}" stroke-width="1.5" stroke-dasharray="5,3"/>
    <line x1="${f(LWX-52)}" y1="${f(PT)}" x2="${f(LWX-40)}" y2="${f(PT)}"  stroke="${DIM_LINE}" stroke-width="1.5"/>
    <line x1="${f(LWX-52)}" y1="${f(PB)}" x2="${f(LWX-40)}" y2="${f(PB)}"  stroke="${DIM_LINE}" stroke-width="1.5"/>
    <text x="${f(LWX-55)}" y="${f(PT+PH/2+4)}" text-anchor="end" font-size="11" fill="${DIM_CLR}" font-weight="bold" font-family="Arial">H=${Ht} m</text>
    ` : `
    <line x1="${f(RWX+22)}" y1="${f(TSY)}" x2="${f(RWX+22)}" y2="${f(PT)}" stroke="${DIM_LINE}" stroke-width="1.5"/>
    <line x1="${f(RWX+16)}" y1="${f(TSY)}" x2="${f(RWX+28)}" y2="${f(TSY)}" stroke="${DIM_LINE}" stroke-width="1.5"/>
    <line x1="${f(RWX+16)}" y1="${f(PT)}"  x2="${f(RWX+28)}" y2="${f(PT)}"  stroke="${DIM_LINE}" stroke-width="1.5"/>
    <text x="${f(RWX+32)}" y="${f(TSY+STHK/2+4)}" text-anchor="start" font-size="10" fill="${DIM_CLR}" font-weight="bold" font-family="Arial">${slabMm} mm slab</text>
    <line x1="${f(RWX+56)}" y1="${f(PT)}" x2="${f(RWX+56)}" y2="${f(PB)}" stroke="${DIM_LINE}" stroke-width="1.5" stroke-dasharray="5,3"/>
    <line x1="${f(RWX+50)}" y1="${f(PT)}" x2="${f(RWX+62)}" y2="${f(PT)}"  stroke="${DIM_LINE}" stroke-width="1.5"/>
    <line x1="${f(RWX+50)}" y1="${f(PB)}" x2="${f(RWX+62)}" y2="${f(PB)}"  stroke="${DIM_LINE}" stroke-width="1.5"/>
    <text x="${f(RWX+66)}" y="${f(PT+PH/2+4)}" text-anchor="start" font-size="11" fill="${DIM_CLR}" font-weight="bold" font-family="Arial">H=${Ht} m</text>
    `}

    <!-- Room width dimension -->
    <line x1="${f(IL)}" y1="${f(TSY-16)}" x2="${f(IR)}" y2="${f(TSY-16)}" stroke="${DIM_LINE}" stroke-width="1.5" stroke-dasharray="5,3"/>
    <line x1="${f(IL)}" y1="${f(TSY-22)}" x2="${f(IL)}" y2="${f(TSY-10)}" stroke="${DIM_LINE}" stroke-width="1.5"/>
    <line x1="${f(IR)}" y1="${f(TSY-22)}" x2="${f(IR)}" y2="${f(TSY-10)}" stroke="${DIM_LINE}" stroke-width="1.5"/>
    <text x="${f(IL+IW/2)}" y="${f(TSY-19)}" text-anchor="middle" font-size="11" fill="${DIM_CLR}" font-weight="bold" font-family="Arial">L=${L} m</text>

    `;

  let pSvg = "";

  const inLouvCY = PT + PH * 0.18;
  const exLouvCY = (PB - 80) + 80 * 0.5;

  const LBX = LWX - 90;
  const RBX = RWX + 110;
  const RRX = RWX + 220;

  let arrowsSvg = "", badgesSvg = "";

  if(path === "exhaust"){
    const arrY = exLouvCY;
    arrowsSvg += arrowR(LWX - 6, arrY, LWX - 160, arrY);
    badgesSvg += badge(LBX, arrY - 46, "EXHAUST");
    badgesSvg += receiver(LBX, arrY + 56);

  } else if(path === "intake"){
    const arrY = inLouvCY;
    arrowsSvg += arrowR(LWX - 80, arrY, LWX - 4, arrY, false);
    badgesSvg += badge(LBX, arrY - 46, "INTAKE");
    badgesSvg += receiver(LBX, arrY + 36);

  } else if(path === "through_door"){
    const dh = PH * 0.65;
    arrowsSvg += drawDoor(PB, dh);
    const srcCX = IL + (IW - 100) / 2 + 50;
    const srcRX = IL + (IW - 100) / 2 + 100;
    const srcCY = PB - 40;
    arrowsSvg += arrowR(srcRX, srcCY, RWX + 18, srcCY, false);
    badgesSvg += badge(RWX + 90, srcCY - 38, "THROUGH DOOR");
    badgesSvg += receiver(RWX + 90, srcCY + 22);

  } else if(path === "through_wall"){
    const srcRX = IL + (IW - 100) / 2 + 100;
    const srcCY = PB - 40;
    arrowsSvg += arrowR(srcRX, srcCY, RWX + 18, srcCY, true);
    arrowsSvg += `<rect x="${f(IR)}" y="${f(PT+PH*0.28)}" width="${f(WTHK)}" height="${f(PH*0.38)}" fill="${PC}" opacity="0.2" rx="2"/>`;
    badgesSvg += badge(RWX + 90, srcCY - 38, "THROUGH WALL");
    badgesSvg += receiver(RWX + 90, srcCY + 22);

  } else if(path === "through_ceiling_above"){
    const srcCX = IL + (IW - 100) / 2 + 50;
    const srcTY = PB - 80;
    arrowsSvg += arrowR(srcCX, srcTY, srcCX, TSY, false);
    arrowsSvg += `<rect x="${f(srcCX-24)}" y="${f(TSY)}" width="48" height="${f(STHK)}" fill="${PC}" opacity="0.2" rx="3"/>`;
    badgesSvg += badge(srcCX + 68, TSY - 100, "THROUGH CEILING ABOVE");
    badgesSvg += receiver(srcCX + 68, TSY - 52, true);

  } else if(path === "through_ceiling_below"){
    const srcCX = IL + (IW - 100) / 2 + 50;
    const srcBY = PB;
    arrowsSvg += arrowR(srcCX, srcBY, srcCX, BSY + STHK, false);
    arrowsSvg += `<rect x="${f(srcCX-24)}" y="${f(BSY)}" width="48" height="${f(STHK)}" fill="${PC}" opacity="0.2" rx="3"/>`;
    badgesSvg += receiver(srcCX + 68, BSY + STHK + 22);
    badgesSvg += badge(srcCX + 68, BSY + STHK + 62, "THROUGH CEILING BELOW");
  }

  pSvg = arrowsSvg + badgesSvg;

  /* Legend bar */
  const LY = SH - 22;
  const legend = `
    <rect x="1" y="${f(LY-18)}" width="${SW-2}" height="30" fill="#1e293b" rx="0"/>
    <rect x="1" y="${f(LY-18)}" width="${SW-2}" height="4"  fill="#334155" rx="0"/>
    <rect x="12" y="${f(LY-11)}" width="22" height="13" fill="url(#${GS})" stroke="${SLAB_DARK}" stroke-width="1" rx="2"/>
    <circle cx="19" cy="${f(LY-5)}" r="3" fill="${DOT_CLR}"/>
    <circle cx="27" cy="${f(LY-5)}" r="3" fill="${DOT_CLR}"/>
    <text x="38" y="${f(LY+3)}" font-size="10" fill="#cbd5e1" font-weight="bold" font-family="Arial">RC Slab/Wall</text>
    <rect x="140" y="${f(LY-11)}" width="22" height="13" fill="${PLANT_BG}" stroke="#78909c" stroke-width="1" rx="2"/>
    <text x="166" y="${f(LY+3)}" font-size="10" fill="#cbd5e1" font-weight="bold" font-family="Arial">Plant Room</text>
    <rect x="260" y="${f(LY-11)}" width="22" height="13" fill="url(#${GDP})" stroke="${DC_BORDER}" stroke-width="1" rx="2"/>
    <text x="286" y="${f(LY+3)}" font-size="10" fill="#fbbf24" font-weight="bold" font-family="Arial">Exhaust Duct</text>
    <rect x="385" y="${f(LY-11)}" width="22" height="13" fill="url(#${GDI})" stroke="${DC_BORDER}" stroke-width="1" rx="2"/>
    <text x="411" y="${f(LY+3)}" font-size="10" fill="#93c5fd" font-weight="bold" font-family="Arial">Intake Duct</text>
    <line x1="510" y1="${f(LY-5)}" x2="535" y2="${f(LY-5)}" stroke="${PC}" stroke-width="6" stroke-linecap="round"/>
    <polygon points="535,${f(LY-10)} 547,${f(LY-5)} 535,${f(LY)}" fill="${PC}"/>
    <text x="552" y="${f(LY+3)}" font-size="10" fill="${PC}" font-weight="bold" font-family="Arial">Path: ${pathLabel}</text>
    <text x="${SW-10}" y="${f(LY+3)}" text-anchor="end" font-size="9" fill="#94a3b8" font-family="Arial">${L}×${W}×${Ht} m  |  Rcvr ${dist} m</text>`;

  svg += pSvg + legend;

  return `
<div style="margin:10px 0 20px;page-break-inside:avoid;overflow:hidden">
  <div style="font-family:'Times New Roman',serif;font-size:9.5pt;font-weight:bold;color:#1e3a5f;
              margin-bottom:6px;text-align:center;letter-spacing:0.06em;text-transform:uppercase">
    Fig. 2 &mdash; Space Geometry &amp; Sound Transmission Path &nbsp;&bull;&nbsp; ${pathLabel}
  </div>
  <svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}"
       viewBox="0 0 ${SW} ${SH}" overflow="hidden"
       style="max-width:100%;height:auto;display:block;margin:0 auto;
              border:2px solid #334155;border-radius:6px;
              box-shadow:0 4px 16px rgba(0,0,0,0.18);background:#f1f5f9">
    ${svg}
  </svg>
</div>`;
}


/**
 * spreadLabelY — nudges right-margin curve labels apart so they never overlap
 */
function spreadLabelY(items, minGap=9){
  const sorted=items.map(it=>({...it})).sort((a,b)=>a.y-b.y);
  for(let k=1;k<sorted.length;k++){
    if(sorted[k].y-sorted[k-1].y<minGap) sorted[k].y=sorted[k-1].y+minGap;
  }
  return sorted;
}

/**
 * buildNCCurveGraph — NC curves with measured Lp plotted
 */
function buildNCCurveGraph(allPathResults, reqNC=50){
  const SW=770, SH=320;
  const padL=55, padR=190, padT=30, padB=55;
  const cW=SW-padL-padR, cH=SH-padT-padB;

  const freqLabels=["63","125","250","500","1k","2k","4k","8k"];
  const yMin=0, yMax=100;
  const yRange=yMax-yMin;

  function xPx(i){ return padL+i*(cW/(BANDS.length-1)); }
  function yPx(v){ return padT+cH-((v-yMin)/yRange)*cH; }

  let grid="";
  for(let v=0;v<=100;v+=10){
    const y=yPx(v);
    grid+=`<line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL+cW}" y2="${y.toFixed(1)}" stroke="#e0e0e0" stroke-width="${v%20===0?1:0.5}"/>`;
    grid+=`<text x="${padL-4}" y="${(y+3.5).toFixed(1)}" text-anchor="end" font-size="8" fill="#444">${v}</text>`;
  }
  for(let i=0;i<BANDS.length;i++){
    const x=xPx(i);
    grid+=`<line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT+cH}" stroke="#e0e0e0" stroke-width="0.5"/>`;
    grid+=`<text x="${x.toFixed(1)}" y="${(padT+cH+14).toFixed(1)}" text-anchor="middle" font-size="8" fill="#333">${freqLabels[i]}</text>`;
  }

  const ncRamp=["#06b6d4","#0ea5e9","#6366f1","#8b5cf6","#a855f7","#ec4899","#f43f5e","#ef4444","#dc2626","#b91c1c","#991b1b","#7f1d1d","#450a0a","#166534","#15803d"];
  const ncFiltered=NC_TABLE.filter(r=>r.nc%5===0||r.nc===reqNC||r.nc===15);
  let ncLines="", ncLabels="";
  const ncLabelItems=[];
  ncFiltered.forEach((row,ri)=>{
    const isReq=row.nc===reqNC;
    const col=ncRamp[ri%ncRamp.length];
    const sw=isReq?2.5:1;
    const pts=row.vals.map((v,i)=>`${xPx(i).toFixed(1)},${yPx(v).toFixed(1)}`).join(" ");
    ncLines+=`<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="${sw}" opacity="${isReq?1:0.75}"/>`;
    if(isReq) ncLines+=`<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="4" opacity="0.2"/>`;
    const lastV=row.vals[row.vals.length-1];
    ncLabelItems.push({y:yPx(lastV)+3.5, col, bold:isReq, text:`NC-${row.nc}${isReq?" ✓":""}`});
  });
  spreadLabelY(ncLabelItems).forEach(it=>{
    ncLabels+=`<text x="${(padL+cW+4).toFixed(1)}" y="${it.y.toFixed(1)}" font-size="7.5" fill="${it.col}" font-weight="${it.bold?"bold":"normal"}">${it.text}</text>`;
  });

  const pathColors=["#f43f5e","#22c55e","#a855f7","#f97316","#3b82f6","#06b6d4"];
  let lpLines="";
  Object.entries(allPathResults).forEach(([pathKey,lpArr],pi)=>{
    const col=pathColors[pi%pathColors.length];
    const pts=lpArr.map((v,i)=>`${xPx(i).toFixed(1)},${yPx(Math.max(yMin,Math.min(v,yMax))).toFixed(1)}`).join(" ");
    lpLines+=`<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2.2" stroke-dasharray="7,3"/>`;
    lpArr.forEach((v,i)=>{
      lpLines+=`<circle cx="${xPx(i).toFixed(1)}" cy="${yPx(Math.max(yMin,Math.min(v,yMax))).toFixed(1)}" r="3.5" fill="${col}" stroke="#fff" stroke-width="0.8"/>`;
    });
    const lY=padT+12+pi*17, lgX=padL+cW+62;
    lpLines+=`<line x1="${lgX}" y1="${lY}" x2="${lgX+18}" y2="${lY}" stroke="${col}" stroke-width="2.2" stroke-dasharray="7,3"/>`;
    lpLines+=`<circle cx="${lgX+9}" cy="${lY}" r="3.5" fill="${col}" stroke="#fff" stroke-width="0.8"/>`;
    lpLines+=`<text x="${lgX+22}" y="${lY+4}" font-size="7.5" fill="${col}" font-weight="bold">${PATH_SHORT[pathKey]||pathKey}</text>`;
  });

  return `
<div style="margin:8px 0 14px;page-break-inside:avoid">
  <div style="font-family:'Times New Roman',serif;font-size:8.5pt;font-weight:bold;color:#1e3a5f;margin-bottom:3px;text-align:center">
    Fig. 3 — NC (Noise Criteria) Curves with Calculated Sound Pressure Levels &nbsp;|&nbsp; Required: NC-${reqNC}
  </div>
  <svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}" style="max-width:100%;height:auto;display:block;margin:0 auto;border:1.5px solid #bfdbfe;background:linear-gradient(180deg,#f8fafc 0%,#f0f9ff 100%);border-radius:3px">
    ${grid}
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT+cH}" stroke="#334155" stroke-width="1.2"/>
    <line x1="${padL}" y1="${padT+cH}" x2="${padL+cW}" y2="${padT+cH}" stroke="#334155" stroke-width="1.2"/>
    ${ncLines}
    ${ncLabels}
    ${lpLines}
    <text x="${padL-40}" y="${padT+cH/2}" transform="rotate(-90,${padL-40},${padT+cH/2})" text-anchor="middle" font-size="8.5" fill="#334155">Sound Pressure Level, Lp (dB)</text>
    <text x="${padL+cW/2}" y="${SH-8}" text-anchor="middle" font-size="8.5" fill="#334155">Octave Band Centre Frequency (Hz)</text>
    <text x="${padL+cW+4}" y="${padT-8}" font-size="7.5" fill="#64748b" font-style="italic">NC curves</text>
    <text x="${padL+cW+62}" y="${padT-8}" font-size="7.5" fill="#1e3a5f" font-weight="bold">Lp paths:</text>
  </svg>
</div>`;
}

/**
 * buildDBALimitGraph — used when the rating method is a dB(A) limit.
 * Plots the calculated Lp of each path plus ONE limit line: the per-band Lp that corresponds
 * to the dB(A) limit  (Lp_limit(f) = limit − A(f)), the same basis used for "Additional dB Reduction Required".
 */
function buildDBALimitGraph(allPathResults, limitDBA=65){
  const SW=770, SH=320;
  const padL=55, padR=190, padT=30, padB=55;
  const cW=SW-padL-padR, cH=SH-padT-padB;
  const freqLabels=["63","125","250","500","1k","2k","4k","8k"];
  const limArr=A_WEIGHT.map(a=>limitDBA-a);
  const allV=[...limArr,...Object.values(allPathResults).flat()].filter(v=>!isNaN(v));
  const yMin=0, yMax=Math.max(100,Math.ceil(Math.max(...allV)/10)*10);
  const yRange=yMax-yMin;
  function xPx(i){ return padL+i*(cW/(BANDS.length-1)); }
  function yPx(v){ return padT+cH-((v-yMin)/yRange)*cH; }
  const clampV=v=>Math.max(yMin,Math.min(v,yMax));

  let grid="";
  for(let v=0;v<=yMax;v+=10){
    const y=yPx(v);
    grid+=`<line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL+cW}" y2="${y.toFixed(1)}" stroke="#e0e0e0" stroke-width="${v%20===0?1:0.5}"/>`;
    grid+=`<text x="${padL-4}" y="${(y+3.5).toFixed(1)}" text-anchor="end" font-size="8" fill="#444">${v}</text>`;
  }
  for(let i=0;i<BANDS.length;i++){
    const x=xPx(i);
    grid+=`<line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT+cH}" stroke="#e0e0e0" stroke-width="0.5"/>`;
    grid+=`<text x="${x.toFixed(1)}" y="${(padT+cH+14).toFixed(1)}" text-anchor="middle" font-size="8" fill="#333">${freqLabels[i]}</text>`;
  }

  // single limit line (dark blue, solid) with per-band value labels
  const limPts=limArr.map((v,i)=>`${xPx(i).toFixed(1)},${yPx(clampV(v)).toFixed(1)}`).join(" ");
  let limLine=`<polyline points="${limPts}" fill="none" stroke="#1e3a5f" stroke-width="2.6"/>`;
  limArr.forEach((v,i)=>{
    limLine+=`<circle cx="${xPx(i).toFixed(1)}" cy="${yPx(clampV(v)).toFixed(1)}" r="3" fill="#1e3a5f" stroke="#fff" stroke-width="0.8"/>`;
    limLine+=`<text x="${xPx(i).toFixed(1)}" y="${(yPx(clampV(v))+(i===0?-7:13)).toFixed(1)}" text-anchor="middle" font-size="7" fill="#1e3a5f" font-weight="bold">${(Math.round(v*10)/10).toFixed(1)}</text>`;
  });

  const pathColors=["#f43f5e","#22c55e","#a855f7","#f97316","#3b82f6","#06b6d4"];
  let lpLines="";
  Object.entries(allPathResults).forEach(([pathKey,lpArr],pi)=>{
    const col=pathColors[pi%pathColors.length];
    const pts=lpArr.map((v,i)=>`${xPx(i).toFixed(1)},${yPx(clampV(v)).toFixed(1)}`).join(" ");
    lpLines+=`<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2.2" stroke-dasharray="7,3"/>`;
    lpArr.forEach((v,i)=>{
      lpLines+=`<circle cx="${xPx(i).toFixed(1)}" cy="${yPx(clampV(v)).toFixed(1)}" r="3.5" fill="${col}" stroke="#fff" stroke-width="0.8"/>`;
    });
    const lY=padT+12+(pi+1)*17, lgX=padL+cW+20;
    lpLines+=`<line x1="${lgX}" y1="${lY}" x2="${lgX+18}" y2="${lY}" stroke="${col}" stroke-width="2.2" stroke-dasharray="7,3"/>`;
    lpLines+=`<circle cx="${lgX+9}" cy="${lY}" r="3.5" fill="${col}" stroke="#fff" stroke-width="0.8"/>`;
    lpLines+=`<text x="${lgX+22}" y="${lY+4}" font-size="7.5" fill="${col}" font-weight="bold">${PATH_SHORT[pathKey]||pathKey}</text>`;
  });
  const lgX0=padL+cW+20, lY0=padT+12;
  const legend=`<line x1="${lgX0}" y1="${lY0}" x2="${lgX0+18}" y2="${lY0}" stroke="#1e3a5f" stroke-width="2.6"/>
    <circle cx="${lgX0+9}" cy="${lY0}" r="3" fill="#1e3a5f" stroke="#fff" stroke-width="0.8"/>
    <text x="${lgX0+22}" y="${lY0+4}" font-size="7.5" fill="#1e3a5f" font-weight="bold">Limit ${limitDBA} dB(A)</text>`;

  return `
<div style="margin:8px 0 14px;page-break-inside:avoid">
  <div style="font-family:'Times New Roman',serif;font-size:8.5pt;font-weight:bold;color:#1e3a5f;margin-bottom:3px;text-align:center">
    Fig. 3 — Calculated Sound Pressure Levels vs. dB(A) Limit &nbsp;|&nbsp; Required: ${limitDBA} dB(A)
  </div>
  <svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}" style="max-width:100%;height:auto;display:block;margin:0 auto;border:1.5px solid #bfdbfe;background:#f8fafc">
    ${grid}
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT+cH}" stroke="#334155" stroke-width="1.2"/>
    <line x1="${padL}" y1="${padT+cH}" x2="${padL+cW}" y2="${padT+cH}" stroke="#334155" stroke-width="1.2"/>
    ${limLine}
    ${lpLines}
    <text x="${padL-40}" y="${padT+cH/2}" transform="rotate(-90,${padL-40},${padT+cH/2})" text-anchor="middle" font-size="8.5" fill="#334155">Sound Pressure Level, Lp (dB)</text>
    <text x="${padL+cW/2}" y="${SH-8}" text-anchor="middle" font-size="8.5" fill="#334155">Octave Band Centre Frequency (Hz)</text>
    <text x="${padL+cW+20}" y="${padT-8}" font-size="7.5" fill="#1e3a5f" font-weight="bold">Legend:</text>
    ${legend}
  </svg>
  <div style="font-size:7.5pt;color:#555;font-style:italic;text-align:center;margin-top:2px">
    Limit line = per-band Lp equivalent to ${limitDBA} dB(A):  Lp(f) = ${limitDBA} − A(f).  Where a path line is above it, additional reduction is required.
  </div>
</div>`;
}

/**
 * buildNRCurveGraph — NR curves with measured Lp plotted
 */
function buildNRCurveGraph(allPathResults, reqNR=50){
  const SW=770, SH=320;
  const padL=55, padR=190, padT=30, padB=55;
  const cW=SW-padL-padR, cH=SH-padT-padB;

  const freqLabels=["63","125","250","500","1k","2k","4k","8k"];
  const yMin=0, yMax=110;
  const yRange=yMax-yMin;

  function xPx(i){ return padL+i*(cW/(BANDS.length-1)); }
  function yPx(v){ return padT+cH-((v-yMin)/yRange)*cH; }

  let grid="";
  for(let v=0;v<=110;v+=10){
    const y=yPx(v);
    grid+=`<line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL+cW}" y2="${y.toFixed(1)}" stroke="#e0e0e0" stroke-width="${v%20===0?1:0.5}"/>`;
    grid+=`<text x="${padL-4}" y="${(y+3.5).toFixed(1)}" text-anchor="end" font-size="8" fill="#444">${v}</text>`;
  }
  for(let i=0;i<BANDS.length;i++){
    const x=xPx(i);
    grid+=`<line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT+cH}" stroke="#e0e0e0" stroke-width="0.5"/>`;
    grid+=`<text x="${x.toFixed(1)}" y="${(padT+cH+14).toFixed(1)}" text-anchor="middle" font-size="8" fill="#333">${freqLabels[i]}</text>`;
  }

  const nrBaselevels=[10,20,30,40,50,60,70,80];
  const nrLevels=[...new Set([...nrBaselevels,reqNR])].sort((a,b)=>a-b);
  const nrRamp=["#06b6d4","#0ea5e9","#6366f1","#8b5cf6","#ec4899","#f43f5e","#ef4444","#b91c1c","#166534"];
  let nrLines="", nrLabels="";
  const nrLabelItems=[];
  nrLevels.forEach((level,ci)=>{
    const row=findRowByNR(level);
    const isReq=level===reqNR;
    const col=nrRamp[ci%nrRamp.length];
    const sw=isReq?2.5:1.1;
    const pts=row.left.map((v,i)=>`${xPx(i).toFixed(1)},${yPx(Math.max(0,Math.min(v,yMax))).toFixed(1)}`).join(" ");
    nrLines+=`<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="${sw}" opacity="${isReq?1:0.8}"/>`;
    if(isReq) nrLines+=`<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="4" opacity="0.2"/>`;
    const lastV=row.left[row.left.length-1];
    nrLabelItems.push({y:yPx(Math.max(0,Math.min(lastV,yMax)))+3.5, col, bold:isReq, text:`NR-${level}${isReq?" ✓":""}`});
  });
  spreadLabelY(nrLabelItems).forEach(it=>{
    nrLabels+=`<text x="${(padL+cW+4).toFixed(1)}" y="${it.y.toFixed(1)}" font-size="7.5" fill="${it.col}" font-weight="${it.bold?"bold":"normal"}">${it.text}</text>`;
  });

  const pathColorsNR=["#f43f5e","#22c55e","#a855f7","#f97316","#3b82f6","#06b6d4"];
  let lpLines="";
  Object.entries(allPathResults).forEach(([pathKey,lpArr],pi)=>{
    const col=pathColorsNR[pi%pathColorsNR.length];
    const pts=lpArr.map((v,i)=>`${xPx(i).toFixed(1)},${yPx(Math.max(yMin,Math.min(v,yMax))).toFixed(1)}`).join(" ");
    lpLines+=`<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2.2" stroke-dasharray="7,3"/>`;
    lpArr.forEach((v,i)=>{
      lpLines+=`<circle cx="${xPx(i).toFixed(1)}" cy="${yPx(Math.max(yMin,Math.min(v,yMax))).toFixed(1)}" r="3.5" fill="${col}" stroke="#fff" stroke-width="0.8"/>`;
    });
    const lY=padT+12+pi*17, lgX=padL+cW+62;
    lpLines+=`<line x1="${lgX}" y1="${lY}" x2="${lgX+18}" y2="${lY}" stroke="${col}" stroke-width="2.2" stroke-dasharray="7,3"/>`;
    lpLines+=`<circle cx="${lgX+9}" cy="${lY}" r="3.5" fill="${col}" stroke="#fff" stroke-width="0.8"/>`;
    lpLines+=`<text x="${lgX+22}" y="${lY+4}" font-size="7.5" fill="${col}" font-weight="bold">${PATH_SHORT[pathKey]||pathKey}</text>`;
  });

  return `
<div style="margin:8px 0 14px;page-break-inside:avoid">
  <div style="font-family:'Times New Roman',serif;font-size:8.5pt;font-weight:bold;color:#1e3a5f;margin-bottom:3px;text-align:center">
    Fig. 4 — NR (Noise Rating) Curves with Calculated Sound Pressure Levels &nbsp;|&nbsp; Required: NR-${reqNR}
  </div>
  <svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}" style="max-width:100%;height:auto;display:block;margin:0 auto;border:1.5px solid #bfdbfe;background:linear-gradient(180deg,#f8fafc 0%,#f0f9ff 100%);border-radius:3px">
    ${grid}
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT+cH}" stroke="#334155" stroke-width="1.2"/>
    <line x1="${padL}" y1="${padT+cH}" x2="${padL+cW}" y2="${padT+cH}" stroke="#334155" stroke-width="1.2"/>
    ${nrLines}
    ${nrLabels}
    ${lpLines}
    <text x="${padL-40}" y="${padT+cH/2}" transform="rotate(-90,${padL-40},${padT+cH/2})" text-anchor="middle" font-size="8.5" fill="#334155">Sound Pressure Level, Lp (dB)</text>
    <text x="${padL+cW/2}" y="${SH-8}" text-anchor="middle" font-size="8.5" fill="#334155">Octave Band Centre Frequency (Hz)</text>
    <text x="${padL+cW+4}" y="${padT-8}" font-size="7.5" fill="#64748b" font-style="italic">NR curves</text>
    <text x="${padL+cW+62}" y="${padT-8}" font-size="7.5" fill="#1e3a5f" font-weight="bold">Lp paths:</text>
  </svg>
</div>`;
}

/* ═══════════════════════════════════════════════════════
   HTML REPORT
   Table columns (13 total):
     [0]  Description / Label
     [1]  Width (mm)
     [2]  Height (mm)
     [3]  Length (m) / No.
     [4]  STC value
     [5..12]  Octave bands 63–8000 Hz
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
.r{text-align:right}
.pg{page-break-before:always}
.it{font-style:italic}

.report-banner{
  background:linear-gradient(135deg,#1e3a5f 0%,#2c5282 60%,#2b4c7e 100%);
  color:#fff;
  padding:10px 14px 8px;
  margin-bottom:10px;
  border-bottom:3px solid #c0392b;
}
.report-banner-title{font-size:13pt;font-weight:bold;letter-spacing:0.5px;font-family:"Times New Roman",serif}
.report-banner-sub{font-size:8pt;margin-top:3px;opacity:0.85;font-family:"Times New Roman",serif}
.report-banner-right{text-align:right;font-size:7.5pt;opacity:0.8;font-family:"Times New Roman",serif}

.info-block{border:1px solid #ccc;background:#f9fafb;padding:5px 8px;margin-bottom:8px}
.section-label{font-size:8pt;font-weight:bold;text-transform:uppercase;letter-spacing:0.4px;color:#1e3a5f;border-bottom:1px solid #1e3a5f;margin-bottom:4px;padding-bottom:2px}

.footer-line{font-size:7pt;color:#888;margin-top:5px;text-align:right;border-top:1px solid #ddd;padding-top:3px}
.chart-section{border:1px solid #ddd;padding:6px 8px;margin-bottom:10px;background:#fdfdfd;border-radius:2px}
.chart-section-title{font-size:8pt;font-weight:bold;color:#1e3a5f;margin-bottom:4px;text-transform:uppercase;letter-spacing:0.3px}

@page{size:A4 portrait;margin:8mm 6mm}
@media print{
  .page{padding:4px 6px}
  td,th{font-size:7.5pt;padding:1px 2px}
  .report-banner{padding:6px 10px 5px}
  .report-banner-title{font-size:11pt}
}
`;

const TOTAL_COLS = 13;
const N_BANDS    = 8;

/* A noise path is "considered" only when sound-power data was entered for it.
   Paths with no input (all-zero SWL) are left out of every report. If NO path has data,
   fall back to all paths so the report is never empty. */
function pathHasData(form){
  if(!form) return false;
  const gens=(Array.isArray(form.generators)&&form.generators.length)?form.generators:[form.generator||{}];
  return gens.some(g=>BAND_KEYS.some(k=>Number(g?.swl?.[k])||Number(g?.rawBand?.[k])||0));
}
function pickActivePaths(ORDER,allForms,isPump){
  const base=ORDER.filter(p=>allForms[p]&&!(isPump&&DUCT_PATHS.includes(p)));
  const withData=base.filter(p=>pathHasData(allForms[p]));
  return withData.length?withData:base;
}

function combineEquipmentSWL(generators){
  if(!generators||!generators.length) return Object.fromEntries(BAND_KEYS.map(k=>[k,0]));
  if(generators.length===1) return Object.fromEntries(BAND_KEYS.map(k=>[k,Number(generators[0].swl?.[k])||0]));
  const combined={};
  BAND_KEYS.forEach(k=>{
    const sum=generators.reduce((acc,g)=>{
      const v=Number(g.swl?.[k])||0;
      return acc+Math.pow(10,v/10);
    },0);
    combined[k]=10*Math.log10(sum);
  });
  return combined;
}

function buildSinglePathHTML(form, liveLp, project, pathNum){
  const equipType = form.equipmentType || "DG";
  const isPump    = equipType === "Pump";
  const generators = Array.isArray(form.generators) && form.generators.length>0
    ? form.generators
    : (form.generator ? [form.generator] : [{}]);
  const combinedSWL = combineEquipmentSWL(generators);
  const g   = generators[0]            || {};
  const rec = form.receiver       || {};
  const rm  = form.room           || {};
  const de  = form.distanceEffect || {};
  const erl = form.erl            || {};
  const att = form.attenuator     || {};
  const tp  = form.throughPath    || {};
  const rw  = form.rockwool       || {};
  const ducts = Array.isArray(form.ducts) ? form.ducts : [];
  const path   = form.noisePath || "exhaust";
  const isDuct    = DUCT_PATHS.includes(path);
  const isThrough = ["through_wall","through_door","through_ceiling_above","through_ceiling_below"].includes(path);
  const isRW      = ["through_wall","through_ceiling_above"].includes(path);
  const useRoom   = form.roomOrDistance === "spaceRoom";

  const ncNrChoice = rec.ncNrChoice || "dBA";
  const showAWeight = ncNrChoice === "dBA";
  const reqNC  = Number(rec.requiredNC)  || 50;
  const reqNR  = Number(rec.requiredNR)  || 50;
  const reqDBA = Number(rec.required_dba)|| 65;

  const swlArr   = BAND_KEYS.map(k=>Number(combinedSWL[k])||0);
  const Z8       = BANDS.map(()=>0);
  const attILArr = BAND_KEYS.map(k=>Number(att.il?.[k])||0);
  const hasAtt   = attILArr.some(v=>v>0);

  const erlArr = isDuct&&Number(erl.width_mm)&&Number(erl.height_mm)
    ? (calcERL(Number(erl.width_mm),Number(erl.height_mm))||Z8) : Z8;

  // Distance / room correction — SAME as the form calculation (calcLiveReceiverLp):
  // Space-Room (Schultz) or Distance-Effect, chosen by roomOrDistance — applies to duct paths too.
  let distArr=Z8, distLabel="";
  if(useRoom){
    const S=liveSchultzOffsets(rm.length_m,rm.width_m,rm.height_m,rm.distance_m);
    distArr=Array.isArray(S)?S:Z8;
    distLabel=`Room Correction — Schultz method (r = ${rm.distance_m||"–"} m)`;
  } else {
    const deObj=calcDistanceEffect(de.distance_m,de.directivity);
    distArr=deObj?BAND_KEYS.map(k=>Number(deObj[k])||0):Z8;
    distLabel=`Distance Effect  r=${de.distance_m||"–"} m, Q=${de.directivity||"–"}  [10·Log(Q/4πr²)]`;
  }

  const ductRows=[];
  if(isDuct){
    ducts.forEach((d,di)=>{
      const lined=d.lining==="lined";
      const lbl=d.label||`Duct ${di+1}`;
      const type=lined?"Lined":"Unlined";
      // Values below are exactly what the sheet applies (calcLiveReceiverLp in AcousticInputForm)
      // the sheet applies straight-duct IL for LINED ducts only (unlined = 0)
      const sIL=(lined?calcLinedIL(d.width_mm,d.height_mm,d.length_m,d.liningThickness_in,d.coeffA):null)||Z8;
      const eIL=calcElbowIL(d.width_mm,d.elbows,lined);
      ductRows.push({label:`${lbl} — ${type} Duct IL${lined?"":" (no IL applied)"}`,w:d.width_mm||"",h:d.height_mm||"",l:d.length_m||"",vals:sIL,neg:true});
      if(eIL&&eIL.some(v=>v!==0)) ductRows.push({label:`${lbl} — Elbow IL (${d.elbows||0} nos)`,w:d.width_mm||"",h:"",l:d.elbows||"",vals:eIL,neg:true});
      if(di>0&&d.branchIncluded){ const bdb=calcBranchIL(d.width_mm,d.height_mm,ducts[di-1].width_mm,ducts[di-1].height_mm); if(bdb!==0) ductRows.push({label:`${lbl} — Branch Power Division IL`,w:d.width_mm||"",h:d.height_mm||"",l:"",vals:Z8.map(()=>bdb),neg:true}); }
    });
  }

  let tlArr=Z8, tlLabel="", stcVal="";
  if(path==="through_wall"){
    const stc=Number(tp.wall_stc)||45;   // same fallback as the sheet
    const r=findRowByDbaTotal(stc);
    tlArr=r?r.dba.map(v=>-v):[...Z8];
    tlLabel=tp.wall_label?`${tp.wall_label} — Transmission Loss`:"Wall — Transmission Loss";
    stcVal=`STC ${stc}`;
  } else if(path==="through_door"){
    const stc=Number(tp.door_stc)||35;   // same fallback as the sheet
    const r=findRowByDbaTotal(stc);
    tlArr=r?r.dba.map(v=>-v):[...Z8];
    tlLabel=tp.door_label?`${tp.door_label} — Transmission Loss`:"Door — Transmission Loss";
    stcVal=`STC ${stc}`;
  } else if(["through_ceiling_above","through_ceiling_below"].includes(path)&&tp.ceiling_bands){
    tlArr=BAND_KEYS.map(k=>-(Number(tp.ceiling_bands[k])||0));
    tlLabel=tp.ceiling_label?`${tp.ceiling_label} — Ceiling IL`:"Ceiling — Insertion Loss";
    stcVal="";
  }
  const hasTL=tlArr.some(v=>v!==0);

  const rvcArr=isRW?(calcRockwoolRVC(rw.length_m,rw.width_m,rw.height_m,rw.alpha||{})||Z8):Z8;
  const hasRVC=rvcArr.some(v=>v!==0);
  // Width / Height / Length columns are shown only when some row really carries those values
  const showDims = ductRows.some(dr=>dr.w||dr.h||dr.l) || hasRVC;

  const lpBefore = BAND_KEYS.map((k,i)=>(Number(liveLp[k])||0)+(hasAtt?attILArr[i]:0));
  const lpAfter  = BAND_KEYS.map(k=>Number(liveLp[k])||0);
  const dbaB=totalDBA(lpBefore), dbaA=totalDBA(lpAfter);

  const dbaPerBandB = lpBefore.map((v,i)=>r1(v+A_WEIGHT[i]));
  const dbaPerBandA = lpAfter.map((v,i)=>r1(v+A_WEIGHT[i]));

  const ncCrit    = getNCCriteria(reqNC);
  const nrCrit    = getNRCriteria(reqNR);
  const ncRating  = calcNCRating(lpBefore);
  const nrRating  = calcNRRating(lpBefore);
  const ncRatingA = calcNCRating(lpAfter);
  const nrRatingA = calcNRRating(lpAfter);

  const finalLabel = ncNrChoice==="NC"
    ? `NC ${ncRating}` : ncNrChoice==="NR"
    ? `NR ${nrRating}` : `${dbaB.toFixed(1)} dB(A)`;
  const finalLabelA = ncNrChoice==="NC"
    ? `NC ${ncRatingA}` : ncNrChoice==="NR"
    ? `NR ${nrRatingA}` : `${dbaA.toFixed(1)} dB(A)`;
  const reqLabel = ncNrChoice==="NC"
    ? `${reqNC} NC` : ncNrChoice==="NR"
    ? `${reqNR} NR` : `${reqDBA} dB(A)`;

  const c   =(t,cls="",span=1)=>span>1?`<td colspan="${span}" class="c ${cls}" style="overflow:hidden">${t??""}</td>`:`<td class="c ${cls}" style="overflow:hidden">${t??""}</td>`;
  const cl  =(t,cls="",span=1)=>span>1?`<td colspan="${span}" class="l ${cls}" style="overflow:hidden">${t??""}</td>`:`<td class="l ${cls}" style="overflow:hidden">${t??""}</td>`;
  const th  =(t,span=1)=>span>1?`<th colspan="${span}" style="overflow:hidden">${t??""}</th>`:`<th style="overflow:hidden">${t??""}</th>`;

  function dataRow(label, wv, hv, lv, stc, arr, cls="", neg=false, bold=false){
    const bCells=arr.map(v=>{
      const n=Number(v);
      const txt=isNaN(n)||n===undefined?"—":neg&&n<0?`(${Math.abs(n).toFixed(1)})`:n.toFixed(1);
      return c(bold?`<b>${txt}</b>`:txt, cls);
    }).join("");
    const lbl=cl(bold?`<b>${label}</b>`:label,cls,showDims?1:4);
    const dims=showDims?`${c(wv??"",cls)}${c(hv??"",cls)}${c(lv??"",cls)}`:"";
    return `<tr>${lbl}${dims}${c(stc??"",cls)}${bCells}</tr>`;
  }

  function spanRow(html, cls=""){
    return `<tr><td colspan="${TOTAL_COLS}" class="l ${cls}" style="overflow:hidden;padding:2px 4px">${html}</td></tr>`;
  }

  /* Equipment-type-aware receiver note */
  const roomOrDistLabel = isPump
    ? `pump room ${path.includes("wall")?"wall":path.includes("door")?"door":"ceiling"}`
    : `DG room ${path.includes("wall")?"wall":path.includes("door")?"door":"ceiling"}`;

  const recLocNote = isDuct
    ? `Receiver Location for this calculation is considered <b>1 m from ${path==="exhaust"?"Exhaust":"Intake"} air louvre</b> (Acoustic Louvre). This is the acoustically critical receiver location.`
    : isThrough
    ? `Receiver Location for this calculation is considered <b>${(useRoom?rm.distance_m:de.distance_m)||"–"} m from ${roomOrDistLabel}</b>. This is the acoustically critical receiver location.`
    : `Receiver Location: <b>${rec.description||"—"}</b> at ${(useRoom?rm.distance_m:de.distance_m)||"–"} m`;

  const pg   = pathNum>1 ? `<div class="pg"></div>` : "";
  const date = new Date().toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"});

  /* Equipment-type-aware labels */
  const reportTitle    = isPump ? "PUMP ACOUSTIC CALCULATION REPORT" : "ACOUSTIC CALCULATION REPORT";
  const calcToolLabel  = isPump ? "Pump Acoustic Calculator" : "DG-SARIA Acoustic Calculator";
  const ratedLabel     = isPump ? "RATED kW/HP:" : "RATED kVA:";
  const ratedValue     = isPump ? (g.ratedKw || g.ratedKva || "—") : `${g.ratedKva||"—"} kVA`;
  const swlRowLabel    = isPump ? "PUMP SOUND POWER LEVEL (Combined)" : "GENERATOR SOUND POWER LEVEL (Combined)";

  const banner=`
<div class="report-banner">
  <table style="border:none;border-collapse:collapse;width:100%;background:transparent">
  <tr>
    <td style="border:none;vertical-align:top;width:70%">
      <div class="report-banner-title">${reportTitle}</div>
      <div class="report-banner-sub">${project?.name||project?.projectName||calcToolLabel} &nbsp;|&nbsp; Path ${pathNum}: ${PATH_LABEL[path]||path}</div>
    </td>
    <td style="border:none;vertical-align:top;text-align:right">
      <div class="report-banner-right">Rev: ${project?.revision||"00"} &nbsp;|&nbsp; Date: ${date}</div>
      <div class="report-banner-right" style="margin-top:2px">${calcToolLabel}</div>
    </td>
  </tr>
  </table>
</div>`;

  const TDL='border:none;font-weight:bold;font-size:8.5pt;padding:1px 3px';
  const TDV='border:none;font-size:8.5pt;padding:1px 3px';
  const eqLabel = isPump ? "PUMP" : "EQUIPMENT";
  const eqRowsHtml = (generators.length>1)
    ? generators.map((gn,gi)=>`
  <tr><td style="border:none;font-weight:bold;font-size:8.5pt;padding:4px 3px 1px;color:#0E9F8E" colspan="4">${eqLabel} #${gi+1}</td></tr>
  <tr>
    <td style="${TDL};width:14%">EQUIPMENT ID:</td>
    <td style="${TDV};width:36%">${gn.equipmentId||"—"}</td>
    <td style="${TDL};width:14%">MODEL NUMBER:</td>
    <td style="${TDV};width:36%">${gn.modelNumber||"—"}</td>
  </tr>
  <tr>
    <td style="${TDL}">${ratedLabel}</td>
    <td style="${TDV}">${isPump ? (gn.ratedKw||gn.ratedKva||"—") : `${gn.ratedKva||"—"} kVA`}</td>
    <td style="${TDL}">BUILDING REF:</td>
    <td style="${TDV}">${gn.buildingRef||"—"}</td>
  </tr>`).join("")+`
  <tr>
    <td style="${TDL}">NOISE PATH:</td>
    <td style="${TDV}">${PATH_LABEL[path]||path}</td>
    <td style="${TDL}">PROJECT:</td>
    <td style="${TDV}">${project?.name||project?.projectName||"—"}</td>
  </tr>`
    : `
  <tr>
    <td style="border:none;width:14%;font-weight:bold;font-size:8.5pt;padding:1px 3px">EQUIPMENT ID:</td>
    <td style="border:none;width:36%;font-size:8.5pt;padding:1px 3px">${g.equipmentId||"—"}</td>
    <td style="border:none;width:14%;font-weight:bold;font-size:8.5pt;padding:1px 3px">MODEL NUMBER:</td>
    <td style="border:none;width:36%;font-size:8.5pt;padding:1px 3px">${g.modelNumber||"—"}</td>
  </tr>
  <tr>
    <td style="border:none;font-weight:bold;font-size:8.5pt;padding:1px 3px">NOISE PATH:</td>
    <td style="border:none;font-size:8.5pt;padding:1px 3px">${PATH_LABEL[path]||path}</td>
    <td style="border:none;font-weight:bold;font-size:8.5pt;padding:1px 3px">${ratedLabel}</td>
    <td style="border:none;font-size:8.5pt;padding:1px 3px">${ratedValue}</td>
  </tr>
  <tr>
    <td style="border:none;font-weight:bold;font-size:8.5pt;padding:1px 3px">BUILDING REF:</td>
    <td style="border:none;font-size:8.5pt;padding:1px 3px">${g.buildingRef||"—"}</td>
    <td style="border:none;font-weight:bold;font-size:8.5pt;padding:1px 3px">PROJECT:</td>
    <td style="border:none;font-size:8.5pt;padding:1px 3px">${project?.name||project?.projectName||"—"}</td>
  </tr>`;

  const hdr=`
<div class="info-block">
  <div class="section-label">Equipment & Project Information</div>
  <table style="border:none;border-collapse:collapse;width:100%">${eqRowsHtml}
  <tr>
    <td style="border:none;font-weight:bold;font-size:8.5pt;padding:1px 3px">RECEIVER:</td>
    <td style="border:none;font-size:8.5pt;padding:1px 3px" colspan="3">${rec.description||"—"}</td>
  </tr>
  </table>
</div>`;

  const swlChart = buildSWLBarChart(swlArr, lpBefore, PATH_LABEL[path]||path);
  const geoChart = buildGeometricDiagram(form, path, PATH_LABEL[path]||path, `${path}-${pathNum}`);

  const perSheetLp = { [PATH_SHORT[path]||path]: lpBefore };
  let perSheetCurve = "";
  if(ncNrChoice === "NC"){
    perSheetCurve = buildNCCurveGraph(perSheetLp, reqNC);
  } else if(ncNrChoice === "NR"){
    perSheetCurve = buildNRCurveGraph(perSheetLp, reqNR);
  } else {
    perSheetCurve = buildDBALimitGraph(perSheetLp, reqDBA);   // dB(A) limit: single limit line, no NC / NR curves
  }

  const colGroup=`<colgroup>
  <col style="width:27%">
  <col style="width:5%"><col style="width:5%"><col style="width:5%"><col style="width:5%">
  ${BANDS.map(()=>`<col style="width:6.625%">`).join("")}
</colgroup>`;

  let mainRows="";

  mainRows+=`
<tr>
  <th colspan="${TOTAL_COLS}" style="background:#1e3a5f;color:#fff;font-size:9pt;text-align:left;padding:4px 6px">
    Path ${pathNum} &nbsp;|&nbsp; ${PATH_LABEL[path]||path}
  </th>
</tr>
<tr>
  ${showDims?`${th("Description")}${th("Width\n(mm)")}${th("Height\n(mm)")}${th("Length (M)\n/ No.")}`:th("Description",4)}${th("STC")}
  ${BANDS.map(b=>th(b+" Hz")).join("")}
</tr>`;

  // Receiver-location note sits above the calculation rows
  mainRows+=spanRow(recLocNote,"lgy");

  if(isDuct){
    mainRows+=dataRow(swlRowLabel,"","","","",swlArr,"bold",false,true);
    ductRows.forEach(dr=>{ mainRows+=dataRow(dr.label,dr.w,dr.h,dr.l,"",dr.vals,"",dr.neg); });
    if(erlArr.some(v=>v!==0)){
      mainRows+=dataRow(`End Reflection Loss — W=${erl.width_mm||"–"} mm, H=${erl.height_mm||"–"} mm`,erl.width_mm||"",erl.height_mm||"","1","",erlArr,"",true);
    }
    mainRows+=dataRow(distLabel,"","","","",distArr);
    if(showAWeight){ mainRows+=dataRow("A-Weighting Correction","","","","",A_WEIGHT); }
    // room rows only when the Space-Room effect is used
    if(useRoom) mainRows+=`
<tr class="lgy">
  <td class="l it" style="font-size:8pt">Room Length</td>
  <td class="c it" style="font-size:8pt">${rm.length_m||"–"} M</td>
  <td class="l it" colspan="2" style="font-size:8pt">Room Height (up to ceiling)</td>
  <td class="c it" style="font-size:8pt">${rm.height_m||"–"} M</td>
  ${BANDS.map(()=>`<td class="lgy"></td>`).join("")}
</tr>
<tr class="lgy">
  <td class="l it" style="font-size:8pt">Room Width</td>
  <td class="c it" style="font-size:8pt">${rm.width_m||"–"} M</td>
  <td class="l it" colspan="2" style="font-size:8pt">Distance to receiver</td>
  <td class="c it" style="font-size:8pt">${rm.distance_m||"–"} M</td>
  ${BANDS.map(()=>`<td class="lgy"></td>`).join("")}
</tr>`;
    mainRows+=dataRow("RESULTANT SOUND PRESSURE LEVEL @ 1m — Without Sound Attenuator","","","","",lpBefore,"ayl",false,true);
    if(showAWeight){
      mainRows+=`<tr class="ayl">
  <td class="l bold ayl" colspan="5" style="overflow:hidden">
    <b>Total dB(A) — Logarithmic Addition</b>
    <span style="font-size:7.5pt;font-weight:normal;margin-left:6px">[10·log₁₀(Σ 10^((Lp+A)/10))]</span>
  </td>
  ${Array(N_BANDS-1).fill(c("","ayl")).join("")}
  ${c(`<b>${dbaB.toFixed(1)} dB(A)</b>`,"bold ayl")}
</tr>`;
    }
  } else {
    mainRows+=dataRow(swlRowLabel,"","","","",swlArr,"bold",false,true);
    if(distArr.some(v=>v!==0)){ mainRows+=dataRow(distLabel,"","","","",distArr); }
    if(hasTL){ mainRows+=dataRow(tlLabel,"","","",stcVal,tlArr,"ayl"); }
    if(hasRVC){
      const vol=((rw.length_m||0)*(rw.width_m||0)*(rw.height_m||0)).toFixed(1);
      mainRows+=dataRow(`Room Volume Correction  [10·log(V)−10·log(RT)−14]  V=${vol} m³`,rw.width_m||"",rw.height_m||"",rw.length_m||"","",rvcArr);
    }
    if(showAWeight){ mainRows+=dataRow("A-Weighting Correction","","","","",A_WEIGHT); }
    mainRows+=dataRow("RESULTANT SOUND PRESSURE LEVEL @ 1m — Without Sound Attenuator","","","","",lpBefore,"ayl",false,true);
    if(showAWeight){
      mainRows+=`<tr class="ayl">
  <td class="l bold ayl" colspan="5" style="overflow:hidden">
    <b>Total dB(A) — Logarithmic Addition</b>
    <span style="font-size:7.5pt;font-weight:normal;margin-left:6px">[10·log₁₀(Σ 10^((Lp+A)/10))]</span>
  </td>
  ${Array(N_BANDS-1).fill(c("","ayl")).join("")}
  ${c(`<b>${dbaB.toFixed(1)} dB(A)</b>`,"bold ayl")}
</tr>`;
    }
  }

  const mainTable=`
<div class="chart-section" style="margin-bottom:8px">
  <div class="section-label">Acoustic Calculation — Octave Band Analysis</div>
  <table>${colGroup}
  <thead>${mainRows}</thead>
  </table>
</div>`;

  const combTable=`
<div class="chart-section" style="margin-bottom:8px">
  <div class="section-label">Summary — Combination of Path Results</div>
  <table>${colGroup}
  <thead>
  <tr>
    ${th("Combination of Path Results — Logarithmic Addition",5)}
    ${th("Octave Band Frequency (Hz)",N_BANDS)}
  </tr>
  <tr>
    ${th("PATH #")}${th("Description",4)}
    ${BANDS.map(b=>th(b)).join("")}
  </tr>
  </thead>
  <tbody>
  <tr>
    ${c(pathNum)}${cl(PATH_LABEL[path]||path,"",4)}
    ${lpBefore.map(v=>c(v.toFixed(1))).join("")}
  </tr>
  <tr>
    ${cl(ncNrChoice==="dBA"?"Total Lp + A-Weighting at Receiver Location (dB(A))":"Total Lp at Receiver Location","",5)}
    ${(ncNrChoice==="dBA"?dbaPerBandB:lpBefore).map(v=>c(v.toFixed(1))).join("")}
  </tr>
  <tr class="yl">
    ${cl("<b>Additional dB Reduction Required</b>","bold yl",5)}
    ${(ncNrChoice==="NC"
      ?ncCrit.map((cv,i)=>{ const r=r1(lpBefore[i]-cv); return c(r>0?r.toFixed(1):"0","bold yl"); })
      :ncNrChoice==="NR"
      ?nrCrit.map((cv,i)=>{ const r=r1(lpBefore[i]-cv); return c(r>0?r.toFixed(1):"0","bold yl"); })
      :lpBefore.map((v,i)=>{ const r=r1(v+A_WEIGHT[i]-reqDBA); return c(r>0?r.toFixed(1):"0","bold yl"); })
    ).join("")}
  </tr>
  <tr>
    ${cl("Required Noise Level @ 1m","",5)}
    ${Array(N_BANDS-1).fill(c("")).join("")}${c(`<b>${reqLabel}</b>`,"bold")}
  </tr>
  <tr>
    ${cl("<b>Calculated Noise Level at Receiver (1m) — WITHOUT Sound Attenuator</b>","bold rd",5)}
    ${Array(N_BANDS-1).fill(c("","rd")).join("")}
    ${c(`<b>${finalLabel}</b>`,"bold rd")}
  </tr>
  </tbody>
  </table>
</div>`;

  const attTable=hasAtt?`
<div class="chart-section" style="margin-bottom:8px">
  <div class="section-label">Additional Measure — Sound Attenuator</div>
  <table>${colGroup}
  <thead>
  <tr>
    ${th("Additional Measure Required:",2)}${th("")}${th("")}${th("")}
    ${th("Sound Attenuator — Insertion Loss",N_BANDS)}
  </tr>
  <tr>
    ${th("Attenuator Details")}${th("Selection")}${th("")}${th("")}${th("Model")}
    ${BANDS.map(b=>th(b+" Hz")).join("")}
  </tr>
  </thead>
  <tbody>
  <tr>
    <td class="l" rowspan="3" style="font-size:8pt;line-height:1.4">
      <b>Sound Attenuator</b><br/>
      Model: <b>${att.model||"—"}</b><br/>
      W: ${att.width_mm||"–"} mm × H: ${att.height_mm||"–"} mm<br/>
      Length: ${att.length_mm||"–"} mm<br/>
      Pressure Drop: ${att.pressureDrop_pa||"–"} Pa
    </td>
    <td class="l" rowspan="3" style="font-size:8pt">Sound Attenuator Selection</td>
    ${c("")}${c("")}${c(`<b>${att.model||"—"}</b>`,"bold gy")}
    ${attILArr.map(v=>c(v?`-${v.toFixed(1)}`:"0","bold gy")).join("")}
  </tr>
  <tr>${c("")}${c("")}${c("")}${Array(N_BANDS).fill(c("")).join("")}</tr>
  <tr>
    ${c("")}${c("")}
    ${cl("Total Lp at Receiver Location (with attenuator)","",1)}
    ${lpAfter.map(v=>c(v.toFixed(1))).join("")}
  </tr>
  <tr>
    ${cl("<b>Calculated Noise Level at Receiver (1m) — WITH Sound Attenuator</b>","bold gn",2)}
    ${c("","gn")}${c("","gn")}${c("","gn")}
    ${Array(N_BANDS-1).fill(c("","gn")).join("")}
    ${c(`<b>${finalLabelA}</b>`,"bold gn")}
  </tr>
  ${showAWeight?`
  <tr>
    ${cl("Lp + A-Weighting per Band (with attenuator)  [Lp(i) + A(i)]","lgy",5)}
    ${dbaPerBandA.map(v=>c(v.toFixed(1),"lgy")).join("")}
  </tr>
  <tr class="gn">
    <td class="l bold gn" colspan="5" style="overflow:hidden">
      <b>Total dB(A) WITH Attenuator — Logarithmic Addition</b>
      <span style="font-size:7.5pt;font-weight:normal;margin-left:6px">[10·log₁₀(Σ 10^((Lp+A)/10))]</span>
    </td>
    ${Array(N_BANDS-1).fill(c("","gn")).join("")}
    ${c(`<b>${dbaA.toFixed(1)} dB(A)</b>`,"bold gn")}
  </tr>`:""}
  </tbody>
  </table>
</div>`:"";

  return `${pg}
<div class="page">
${banner}
${hdr}
${swlChart}
${mainTable}
${combTable}
${attTable}
${geoChart}
${perSheetCurve}
<div class="footer-line">Date: ${date} &nbsp;|&nbsp; Rev: ${project?.revision||"00"} &nbsp;|&nbsp; Generated by ${calcToolLabel}</div>
</div>`;
}

/* ═══════════════════════════════════════════════════════
   COMBINED HTML REPORT
═══════════════════════════════════════════════════════ */
export function buildCombinedHTMLReport(allForms, allLiveLp, project, equipmentType){
  const eqType=equipmentType||(allForms[Object.keys(allForms)[0]]?.equipmentType)||"DG";
  const isPump = eqType === "Pump";
  const ORDER=["exhaust","intake","through_wall","through_door","through_ceiling_above","through_ceiling_below"];
  const active=pickActivePaths(ORDER,allForms,isPump);
  const sheets=active.map((p,i)=>buildSinglePathHTML(allForms[p],allLiveLp[p]||{},project,i+1)).join("\n");

  const allPathLp={};
  active.forEach(p=>{
    const liveLp=allLiveLp[p]||{};
    const form=allForms[p];
    const att=form?.attenuator||{};
    const attILArr=BAND_KEYS.map(k=>Number(att.il?.[k])||0);
    const hasAtt=attILArr.some(v=>v>0);
    allPathLp[p]=BAND_KEYS.map((k,i)=>(Number(liveLp[k])||0)+(hasAtt?attILArr[i]:0));
  });

  // Rating method of the report — when a dB(A) limit is used, plot one limit line instead of NC / NR curves
  const firstRec = allForms[active[0]]?.receiver || {};
  const ratingMode = firstRec.ncNrChoice || "NC";
  const isDBAMode = ratingMode === "dBA";
  const isNRMode  = ratingMode === "NR";
  // Only the graph for the selected rating method is generated
  const ncGraph = isDBAMode ? buildDBALimitGraph(allPathLp, Number(firstRec.required_dba)||65)
                : isNRMode  ? ""
                : buildNCCurveGraph(allPathLp, Number(firstRec.requiredNC)||50);
  const nrGraph = isNRMode  ? buildNRCurveGraph(allPathLp, Number(firstRec.requiredNR)||50) : "";

  const date = new Date().toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"});
  const calcToolLabel = isPump ? "Pump Acoustic Calculator" : "DG-SARIA Acoustic Calculator";
  const curveTitle = isDBAMode
    ? (isPump ? "PUMP ACOUSTIC CRITERIA — dB(A) LIMIT ANALYSIS" : "ACOUSTIC CRITERIA — dB(A) LIMIT ANALYSIS")
    : isPump
    ? `PUMP ACOUSTIC CRITERIA — ${isNRMode?"NR":"NC"} CURVE ANALYSIS`
    : `ACOUSTIC CRITERIA — ${isNRMode?"NR":"NC"} CURVE ANALYSIS`;

  const curvePage=`
<div class="pg"></div>
<div class="page">
  <div class="report-banner">
    <table style="border:none;border-collapse:collapse;width:100%;background:transparent">
    <tr>
      <td style="border:none;vertical-align:top;width:70%">
        <div class="report-banner-title">${curveTitle}</div>
        <div class="report-banner-sub">${project?.name||project?.projectName||calcToolLabel} &nbsp;|&nbsp; All Paths Summary</div>
      </td>
      <td style="border:none;vertical-align:top;text-align:right">
        <div class="report-banner-right">Rev: ${project?.revision||"00"} &nbsp;|&nbsp; Date: ${date}</div>
      </td>
    </tr>
    </table>
  </div>
  <p style="font-size:8pt;margin:0 0 8px;color:#555;font-style:italic">
    ${isDBAMode
      ? "The following graph plots the calculated sound pressure levels (Lp) for each active noise path against the per-band levels equivalent to the required dB(A) limit."
      : `The following ${isNRMode?"NR (Noise Rating)":"NC (Noise Criteria)"} curve graph plots all calculated sound pressure levels (Lp) for each active noise path against the standard criteria curves.`}
    The calculated Lp should fall at or below the required criterion level.
  </p>
  ${ncGraph}
  ${nrGraph}
  <div class="footer-line">Date: ${date} &nbsp;|&nbsp; Rev: ${project?.revision||"00"} &nbsp;|&nbsp; Generated by ${calcToolLabel}</div>
</div>`;

  const docTitle = isPump
    ? `Pump Acoustic Calculation Report — ${project?.name||project?.projectName||""}`
    : `DG Acoustic Calculation Report — ${project?.name||project?.projectName||""}`;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<title>${docTitle}</title>
<style>${CSS}</style>
</head><body>${sheets}${curvePage}</body></html>`;
}

/* ═══════════════════════════════════════════════════════
   PDF DOWNLOAD — opens print dialog in new tab
═══════════════════════════════════════════════════════ */
export async function downloadCombinedPDF(allForms, allLiveLp, project, equipmentType){
  const html=buildCombinedHTMLReport(allForms,allLiveLp,project,equipmentType);
  const blob=new Blob([html],{type:"text/html;charset=utf-8"});
  const url=URL.createObjectURL(blob);
  const win=window.open(url,"_blank");
  if(win){
    win.onload=()=>{ setTimeout(()=>{ win.focus(); win.print(); },800); };
  } else {
    const eqType=equipmentType||(allForms[Object.keys(allForms)[0]]?.equipmentType)||"DG";
    const prefix = eqType === "Pump" ? "Pump" : "DG";
    const a=document.createElement("a");
    a.href=url; a.download=`${prefix}_Acoustic_Report.html`; a.click();
  }
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

/* ═══════════════════════════════════════════════════════
   WORD DOWNLOAD — single wide table per path, matches Excel layout
═══════════════════════════════════════════════════════ */
export async function downloadCombinedWord(allForms, allLiveLp, project, equipmentType){
  const { Document, Packer, Paragraph, Table, TableRow, TableCell,
          TextRun, AlignmentType, BorderStyle, WidthType, ShadingType,
          PageBreak } = await import("docx");

  const BRD={style:BorderStyle.SINGLE,size:4,color:"666666"};
  const BRDALL={top:BRD,bottom:BRD,left:BRD,right:BRD};
  const BRDNONE={top:{style:BorderStyle.NONE},bottom:{style:BorderStyle.NONE},left:{style:BorderStyle.NONE},right:{style:BorderStyle.NONE}};
  const sh=fill=>({type:ShadingType.SOLID,color:fill,fill});
  const GY=sh("D9D9D9"),YEL=sh("FFFF00"),AYL=sh("FFFACD"),GRN=sh("C6EFCE"),RED=sh("FFC7CE"),LGY=sh("F2F2F2"),WHT=sh("FFFFFF");

  function run(t,opts={}){
    return new TextRun({text:String(t??""),bold:!!opts.bold,size:opts.size||16,font:"Times New Roman",color:opts.color||"000000",italics:!!opts.italic});
  }
  function para(runs,opts={}){
    return new Paragraph({children:Array.isArray(runs)?runs:[run(runs,opts)],alignment:opts.align||AlignmentType.LEFT,spacing:{before:0,after:0}});
  }
  function sp(){ return new Paragraph({text:"",spacing:{before:60,after:0}}); }

  const COL=[3200,500,500,500,500,...BANDS.map(()=>762)];

  function mkCell(content,opts={}){
    const isParas=Array.isArray(content)&&content[0] instanceof Paragraph;
    const children=isParas?content:[para(
      typeof content==="string"?[run(content,{bold:opts.bold,color:opts.color,size:opts.size||15,italic:opts.italic})]:[content],
      {align:opts.align||AlignmentType.CENTER}
    )];
    return new TableCell({
      children,
      shading:opts.shade||WHT,
      borders:opts.noBorder?BRDNONE:BRDALL,
      columnSpan:opts.span||1,
      rowSpan:opts.rowSpan||1,
      width:{size:0,type:WidthType.AUTO},
      verticalAlign:"center",
    });
  }
  function hCell(t,shade2=GY,span=1){
    return mkCell(t,{bold:true,shade:shade2,align:AlignmentType.CENTER,span,size:14});
  }
  function mkRow(cells){ return new TableRow({children:cells}); }

  function dataRow(label,wv,hv,lv,stc,arr,shade2=null,neg=false,bold=false){
    return mkRow([
      mkCell([para([run(label,{bold,size:14})],{align:AlignmentType.LEFT})],{shade:shade2||WHT,span:showDims?1:4}),
      ...(showDims?[
        mkCell(String(wv??""),{shade:shade2||WHT,size:14}),
        mkCell(String(hv??""),{shade:shade2||WHT,size:14}),
        mkCell(String(lv??""),{shade:shade2||WHT,size:14}),
      ]:[]),
      mkCell(String(stc??""),{shade:shade2||WHT,size:14,bold:!!stc}),
      ...arr.map(v=>{
        const n=Number(v);
        const txt=isNaN(n)||n===undefined?"—":neg&&n<0?`(${Math.abs(n).toFixed(1)})`:n.toFixed(1);
        return mkCell(txt,{shade:shade2||WHT,bold,size:14});
      }),
    ]);
  }

  function fullSpan(txt,shade2=null,bold=false){
    return mkRow([mkCell([para([run(txt,{bold,size:14})],{align:AlignmentType.LEFT})],{span:TOTAL_COLS,shade:shade2||WHT})]);
  }

  const eqType=equipmentType||(allForms[Object.keys(allForms)[0]]?.equipmentType)||"DG";
  const isPump = eqType === "Pump";
  const ORDER=["exhaust","intake","through_wall","through_door","through_ceiling_above","through_ceiling_below"];
  const active=pickActivePaths(ORDER,allForms,isPump);
  const allChildren=[];
  const dateStr=new Date().toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"});
  const calcToolLabel = isPump ? "Pump Acoustic Calculator" : "DG-SARIA Acoustic Calculator";

  active.forEach((pathKey,pi)=>{
    const pathNum=pi+1;
    const form=allForms[pathKey];
    const liveLp=allLiveLp[pathKey]||{};
    const equipType=form.equipmentType||"DG";
    const generators=Array.isArray(form.generators)&&form.generators.length>0
      ?form.generators:(form.generator?[form.generator]:[{}]);
    const combinedSWL=combineEquipmentSWL(generators);
    const g=generators[0]||{};
    const rec=form.receiver||{};
    const att=form.attenuator||{};
    const rm=form.room||{};
    const de=form.distanceEffect||{};
    const erl=form.erl||{};
    const tp=form.throughPath||{};
    const rw=form.rockwool||{};
    const ducts=Array.isArray(form.ducts)?form.ducts:[];
    const path=form.noisePath||"exhaust";
    const isDuct=DUCT_PATHS.includes(path);
    const isThrough=["through_wall","through_door","through_ceiling_above","through_ceiling_below"].includes(path);
    const isRW=["through_wall","through_ceiling_above"].includes(path);
    const useRoom=form.roomOrDistance==="spaceRoom";
    const ncNrChoice=rec.ncNrChoice||"dBA";
    const showAWeight=ncNrChoice==="dBA";
    const reqNC=Number(rec.requiredNC)||50;
    const reqNR=Number(rec.requiredNR)||50;
    const reqDBA=Number(rec.required_dba)||65;

    const swlArr=BAND_KEYS.map(k=>Number(combinedSWL[k])||0);
    const Z8=BANDS.map(()=>0);
    const attILArr=BAND_KEYS.map(k=>Number(att.il?.[k])||0);
    const hasAtt=attILArr.some(v=>v>0);
    const erlArr=isDuct&&Number(erl.width_mm)&&Number(erl.height_mm)
      ?(calcERL(Number(erl.width_mm),Number(erl.height_mm))||Z8):Z8;

    let distArr=Z8,distLabel="";
    if(useRoom){ const S=liveSchultzOffsets(rm.length_m,rm.width_m,rm.height_m,rm.distance_m); distArr=Array.isArray(S)?S:Z8; distLabel=`Room Correction — Schultz method (r=${rm.distance_m||"–"} m)`; }
    else { const deObj=calcDistanceEffect(de.distance_m,de.directivity); distArr=deObj?BAND_KEYS.map(k=>Number(deObj[k])||0):Z8; distLabel=`Distance Effect r=${de.distance_m||"–"} m, Q=${de.directivity||"–"}`; }

    const ductRows=[];
    if(isDuct){
      ducts.forEach((d,di)=>{
        const lined=d.lining==="lined";
        const lbl=d.label||`Duct ${di+1}`;
        const type=lined?"Lined":"Unlined";
        const sIL=(lined?calcLinedIL(d.width_mm,d.height_mm,d.length_m,d.liningThickness_in,d.coeffA):null)||Z8;
        const eIL=calcElbowIL(d.width_mm,d.elbows,lined);
        ductRows.push({label:`${lbl} — ${type} Duct IL${lined?"":" (no IL applied)"}`,w:d.width_mm||"",h:d.height_mm||"",l:d.length_m||"",vals:sIL,neg:true});
        if(eIL&&eIL.some(v=>v!==0)) ductRows.push({label:`${lbl} — Elbow IL (${d.elbows||0} nos)`,w:d.width_mm||"",h:"",l:d.elbows||"",vals:eIL,neg:true});
        if(di>0&&d.branchIncluded){ const bdb=calcBranchIL(d.width_mm,d.height_mm,ducts[di-1].width_mm,ducts[di-1].height_mm); if(bdb!==0) ductRows.push({label:`${lbl} — Branch Power Division IL`,w:d.width_mm||"",h:d.height_mm||"",l:"",vals:Z8.map(()=>bdb),neg:true}); }
      });
    }

    let tlArr=Z8,tlLabel="",stcVal="";
    if(path==="through_wall"){ const stc=Number(tp.wall_stc)||45; const r=findRowByDbaTotal(stc); tlArr=r?r.dba.map(v=>-v):[...Z8]; tlLabel=tp.wall_label?`${tp.wall_label} — Transmission Loss`:"Wall — Transmission Loss"; stcVal=`STC ${stc}`; }
    else if(path==="through_door"){ const stc=Number(tp.door_stc)||35; const r=findRowByDbaTotal(stc); tlArr=r?r.dba.map(v=>-v):[...Z8]; tlLabel=tp.door_label?`${tp.door_label} — Transmission Loss`:"Door — Transmission Loss"; stcVal=`STC ${stc}`; }
    else if(["through_ceiling_above","through_ceiling_below"].includes(path)&&tp.ceiling_bands){ tlArr=BAND_KEYS.map(k=>-(Number(tp.ceiling_bands[k])||0)); tlLabel=tp.ceiling_label?`${tp.ceiling_label} — Ceiling IL`:"Ceiling — Insertion Loss"; stcVal=""; }
    const hasTL=tlArr.some(v=>v!==0);

    const rvcArr=isRW?(calcRockwoolRVC(rw.length_m,rw.width_m,rw.height_m,rw.alpha||{})||Z8):Z8;
    const hasRVC=rvcArr.some(v=>v!==0);
    const showDims=ductRows.some(dr=>dr.w||dr.h||dr.l)||hasRVC;   // W/H/L columns only when values exist
    const lpBefore=BAND_KEYS.map((k,i)=>(Number(liveLp[k])||0)+(hasAtt?attILArr[i]:0));
    const lpAfter=BAND_KEYS.map(k=>Number(liveLp[k])||0);
    const dbaB=totalDBA(lpBefore),dbaA=totalDBA(lpAfter);
    const dbaPerBandBW=lpBefore.map((v,i)=>r1(v+A_WEIGHT[i]));
    const dbaPerBandAW=lpAfter.map((v,i)=>r1(v+A_WEIGHT[i]));
    const ncCrit=getNCCriteria(reqNC);
    const nrCrit=getNRCriteria(reqNR);
    const ncR=calcNCRating(lpBefore),nrR=calcNRRating(lpBefore);
    const ncRA=calcNCRating(lpAfter),nrRA=calcNRRating(lpAfter);
    const finalLabel=ncNrChoice==="NC"?`NC ${ncR}`:ncNrChoice==="NR"?`NR ${nrR}`:`${dbaB.toFixed(1)} dB(A)`;
    const finalLabelA=ncNrChoice==="NC"?`NC ${ncRA}`:ncNrChoice==="NR"?`NR ${nrRA}`:`${dbaA.toFixed(1)} dB(A)`;
    const reqLabel=ncNrChoice==="NC"?`${reqNC} NC`:ncNrChoice==="NR"?`${reqNR} NR`:`${reqDBA} dB(A)`;

    // Equipment-aware SWL row label
    const swlRowLabel = equipType==="Pump"
      ? "PUMP SOUND POWER LEVEL (Combined)"
      : "GENERATOR SOUND POWER LEVEL (Combined)";

    // Equipment-aware rated label & value
    const ratedLabel = equipType==="Pump" ? "RATED kW/HP" : "RATED kVA";
    const ratedValue = equipType==="Pump" ? String(g.ratedKw||g.ratedKva||"—") : `${g.ratedKva||"—"} kVA`;

    // Equipment-aware receiver note
    const roomOrDistLabel = equipType==="Pump"
      ? `pump room ${path.includes("wall")?"wall":path.includes("door")?"door":"ceiling"}`
      : `DG room ${path.includes("wall")?"wall":path.includes("door")?"door":"ceiling"}`;
    const recLocNoteW = isDuct
      ? `Receiver Location: 1 m from ${path==="exhaust"?"Exhaust":"Intake"} air louvre (Acoustic Louvre) — acoustically critical receiver location`
      : isThrough
      ? `Receiver Location: ${(useRoom?rm.distance_m:de.distance_m)||"–"} m from ${roomOrDistLabel} — acoustically critical receiver location`
      : `Receiver Location: ${rec.description||"—"} at ${(useRoom?rm.distance_m:de.distance_m)||"–"} m`;

    if(pi>0) allChildren.push(new Paragraph({children:[new PageBreak()]}));

    const _rl = (gn)=> equipType==="Pump" ? String(gn.ratedKw||gn.ratedKva||"—") : `${gn.ratedKva||"—"} kVA`;
    if(generators.length>1){
      generators.forEach((gn,gi)=>{
        allChildren.push(
          para([run(`${equipType==="Pump"?"PUMP":"EQUIPMENT"} #${gi+1}`,{bold:true,size:18})]),
          para([run("EQUIPMENT ID: ",{bold:true,size:18}),run(gn.equipmentId||"—",{size:18})]),
          para([run("MODEL NUMBER: ",{bold:true,size:18}),run(gn.modelNumber||"—",{size:18})]),
          para([run(`${ratedLabel}: `,{bold:true,size:18}),run(_rl(gn),{size:18})]),
          para([run("BUILDING REF: ",{bold:true,size:18}),run(gn.buildingRef||"—",{size:18})]),
        );
      });
      allChildren.push(
        para([run("NOISE PATH: ",{bold:true,size:18}),run(PATH_LABEL[path]||path,{size:18})]),
        para([run("RECEIVER LOCATION: ",{bold:true,size:18}),run(rec.description||"—",{size:18})]),
        sp(),
      );
    } else {
    allChildren.push(
      para([run("EQUIPMENT ID: ",{bold:true,size:18}),run(g.equipmentId||"—",{size:18})]),
      para([run("NOISE PATH: ",{bold:true,size:18}),run(PATH_LABEL[path]||path,{size:18})]),
      para([run("MODEL NUMBER: ",{bold:true,size:18}),run(g.modelNumber||"—",{size:18})]),
      para([run(`${ratedLabel}: `,{bold:true,size:18}),run(ratedValue,{size:18})]),
      para([run("BUILDING REF: ",{bold:true,size:18}),run(g.buildingRef||"—",{size:18})]),
      para([run("RECEIVER LOCATION: ",{bold:true,size:18}),run(rec.description||"—",{size:18})]),
      sp(),
    );
    }

    const tblRows=[];
    tblRows.push(mkRow([hCell(`Path ${pathNum} | ${PATH_LABEL[path]||path}`,GY,TOTAL_COLS)]));
    tblRows.push(mkRow([
      ...(showDims?[hCell("Description"),hCell("Width\n(mm)"),hCell("Height\n(mm)"),hCell("Length\n/ No.")]:[hCell("Description",GY,4)]),hCell("STC"),
      ...BANDS.map(b=>hCell(`${b}\nHz`)),
    ]));

    tblRows.push(fullSpan(recLocNoteW,LGY));   // receiver note above the calculation rows

    if(isDuct){
      tblRows.push(dataRow(swlRowLabel,"","","","",swlArr,GY,false,true));
      ductRows.forEach(dr=>tblRows.push(dataRow(dr.label,dr.w,dr.h,dr.l,"",dr.vals,null,dr.neg)));
      if(erlArr.some(v=>v!==0)) tblRows.push(dataRow(`End Reflection Loss W=${erl.width_mm||"–"}mm H=${erl.height_mm||"–"}mm`,erl.width_mm||"",erl.height_mm||"","1","",erlArr,null,true));
      tblRows.push(dataRow(distLabel,"","","","",distArr));
      if(showAWeight) tblRows.push(dataRow("A-Weighting Correction","","","","",A_WEIGHT));
      if(useRoom){   // room rows only when Space-Room effect is used
      tblRows.push(mkRow([
        mkCell([para([run("Room Length",{size:14,italic:true})],{align:AlignmentType.LEFT})],{shade:LGY}),
        mkCell(`${rm.length_m||"–"} M`,{shade:LGY,size:13}),
        mkCell([para([run("Room Height (up to ceiling)",{size:13,italic:true})],{align:AlignmentType.LEFT})],{shade:LGY,span:2}),
        mkCell(`${rm.height_m||"–"} M`,{shade:LGY,size:13}),
        ...Array(N_BANDS).fill(null).map(()=>mkCell("",{shade:LGY})),
      ]));
      tblRows.push(mkRow([
        mkCell([para([run("Room Width",{size:14,italic:true})],{align:AlignmentType.LEFT})],{shade:LGY}),
        mkCell(`${rm.width_m||"–"} M`,{shade:LGY,size:13}),
        mkCell([para([run("Distance to receiver",{size:13,italic:true})],{align:AlignmentType.LEFT})],{shade:LGY,span:2}),
        mkCell(`${rm.distance_m||"–"} M`,{shade:LGY,size:13}),
        ...Array(N_BANDS).fill(null).map(()=>mkCell("",{shade:LGY})),
      ]));
      }
      tblRows.push(dataRow("RESULTANT SOUND PRESSURE LEVEL @ 1m — Without Sound Attenuator","","","","",lpBefore,AYL,false,true));
      if(showAWeight){
        tblRows.push(mkRow([
          mkCell([para([run("Total dB(A) — Logarithmic Addition  [10·log₁₀(Σ 10^((Lp+A)/10))]",{bold:true,size:14})],{align:AlignmentType.LEFT})],{shade:AYL,span:5}),
          ...Array(N_BANDS-1).fill(null).map(()=>mkCell("",{shade:AYL})),
          mkCell(`${dbaB.toFixed(1)} dB(A)`,{shade:AYL,bold:true,size:14}),
        ]));
      }
    } else {
      tblRows.push(dataRow(swlRowLabel,"","","","",swlArr,GY,false,true));
      if(distArr.some(v=>v!==0)) tblRows.push(dataRow(distLabel,"","","","",distArr));
      if(hasTL) tblRows.push(dataRow(tlLabel,"","","",stcVal,tlArr,AYL));
      if(hasRVC){ const vol=((rw.length_m||0)*(rw.width_m||0)*(rw.height_m||0)).toFixed(1); tblRows.push(dataRow(`Room Volume Correction V=${vol} m³`,rw.width_m||"",rw.height_m||"",rw.length_m||"","",rvcArr)); }
      if(showAWeight) tblRows.push(dataRow("A-Weighting Correction","","","","",A_WEIGHT));
      tblRows.push(dataRow("RESULTANT SOUND PRESSURE LEVEL @ 1m — Without Sound Attenuator","","","","",lpBefore,AYL,false,true));
      if(showAWeight){
        tblRows.push(mkRow([
          mkCell([para([run("Total dB(A) — Logarithmic Addition  [10·log₁₀(Σ 10^((Lp+A)/10))]",{bold:true,size:14})],{align:AlignmentType.LEFT})],{shade:AYL,span:5}),
          ...Array(N_BANDS-1).fill(null).map(()=>mkCell("",{shade:AYL})),
          mkCell(`${dbaB.toFixed(1)} dB(A)`,{shade:AYL,bold:true,size:14}),
        ]));
      }
    }

    allChildren.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:tblRows}),sp());

    const combRows=[
      mkRow([hCell("Combination of Path Results — Logarithmic Addition",GY,5),hCell("Octave Band Frequency (Hz)",GY,N_BANDS)]),
      mkRow([hCell("PATH #"),hCell("Description",GY,4),...BANDS.map(b=>hCell(b))]),
      mkRow([mkCell(String(pathNum)),mkCell([para([run(PATH_LABEL[path]||path,{size:14})],{align:AlignmentType.LEFT})],{span:4}),...lpBefore.map(v=>mkCell(v.toFixed(1)))]),
      mkRow([mkCell([para([run(ncNrChoice==="dBA"?"Total Lp + A-Weighting at Receiver Location (dB(A))":"Total Lp at Receiver Location",{size:14})],{align:AlignmentType.LEFT})],{span:5}),...(ncNrChoice==="dBA"?dbaPerBandBW:lpBefore).map(v=>mkCell(v.toFixed(1)))]),
      mkRow([
        mkCell([para([run("Additional dB Reduction Required",{bold:true,size:14})],{align:AlignmentType.LEFT})],{shade:YEL,span:5}),
        ...(ncNrChoice==="NC"
          ?ncCrit.map((cv,i)=>mkCell(r1(lpBefore[i]-cv)>0?String(r1(lpBefore[i]-cv).toFixed(1)):"0",{shade:YEL,bold:true,size:14}))
          :ncNrChoice==="NR"
          ?nrCrit.map((cv,i)=>mkCell(r1(lpBefore[i]-cv)>0?String(r1(lpBefore[i]-cv).toFixed(1)):"0",{shade:YEL,bold:true,size:14}))
          :lpBefore.map((v,i)=>mkCell(r1(v+A_WEIGHT[i]-reqDBA)>0?String(r1(v+A_WEIGHT[i]-reqDBA).toFixed(1)):"0",{shade:YEL,bold:true,size:14}))
        ),
      ]),
      mkRow([mkCell([para([run("Required Noise Level @ 1m",{size:14})],{align:AlignmentType.LEFT})],{span:5}),...Array(N_BANDS-1).fill(null).map(()=>mkCell("")),mkCell(reqLabel,{bold:true,size:14})]),
      mkRow([
        mkCell([para([run("Calculated Noise Level at Receiver (1m) — WITHOUT Sound Attenuator",{bold:true,size:14})],{align:AlignmentType.LEFT})],{shade:RED,span:5}),
        ...Array(N_BANDS-1).fill(null).map(()=>mkCell("",{shade:RED})),
        mkCell(finalLabel,{shade:RED,bold:true,color:"9C0006",size:14}),
      ]),
    ];
    allChildren.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:combRows}),sp());

    if(hasAtt){
      const attRows=[
        mkRow([hCell("Additional Measure Required:",GY,2),hCell("",GY,3),hCell("Sound Attenuator — Insertion Loss",GY,N_BANDS)]),
        mkRow([hCell("Attenuator Details"),hCell("Selection"),hCell(""),hCell(""),hCell("Model"),...BANDS.map(b=>hCell(b))]),
        mkRow([
          mkCell([
            para([run(`Sound Attenuator`,{bold:true,size:14})]),
            para([run(`Model: ${att.model||"—"}`,{size:13})]),
            para([run(`W: ${att.width_mm||"–"} mm × H: ${att.height_mm||"–"} mm`,{size:13})]),
            para([run(`Length: ${att.length_mm||"–"} mm`,{size:13})]),
            para([run(`Pr.Drop: ${att.pressureDrop_pa||"–"} Pa`,{size:13})]),
          ],{rowSpan:3}),
          mkCell([para([run("Sound Attenuator\nSelection",{size:13})],{align:AlignmentType.LEFT})],{rowSpan:3}),
          mkCell(""),mkCell(""),
          mkCell(att.model||"—",{shade:GY,bold:true,size:14}),
          ...attILArr.map(v=>mkCell(v?`-${v.toFixed(1)}`:"0",{shade:GY,bold:true,size:14})),
        ]),
        mkRow([mkCell(""),mkCell(""),mkCell(""),...Array(N_BANDS).fill(null).map(()=>mkCell(""))]),
        mkRow([mkCell([para([run("Total Lp at Receiver Location (with attenuator)",{size:14})],{align:AlignmentType.LEFT})],{span:3}),...Array(N_BANDS).fill(null).map((_,i)=>mkCell(lpAfter[i].toFixed(1)))]),
        mkRow([
          mkCell([para([run("Calculated Noise Level at Receiver (1m) — WITH Sound Attenuator",{bold:true,size:14})],{align:AlignmentType.LEFT})],{shade:GRN,span:5}),
          ...Array(N_BANDS-1).fill(null).map(()=>mkCell("",{shade:GRN})),
          mkCell(finalLabelA,{shade:GRN,bold:true,color:"276221",size:14}),
        ]),
        ...(showAWeight?[
          dataRow("Lp + A-Weighting per Band (with attenuator)  [Lp(i) + A(i)]","","","","",dbaPerBandAW,LGY),
          mkRow([
            mkCell([para([run("Total dB(A) WITH Attenuator — Logarithmic Addition  [10·log₁₀(Σ 10^((Lp+A)/10))]",{bold:true,size:14})],{align:AlignmentType.LEFT})],{shade:GRN,span:5}),
            ...Array(N_BANDS-1).fill(null).map(()=>mkCell("",{shade:GRN})),
            mkCell(`${dbaA.toFixed(1)} dB(A)`,{shade:GRN,bold:true,color:"276221",size:14}),
          ]),
        ]:[]),
      ];
      allChildren.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:attRows}),sp());
    }

    allChildren.push(para([run(`Date: ${dateStr}  |  Rev: ${project?.revision||"00"}  |  ${calcToolLabel}`,{size:13,italic:true,color:"888888"})],{align:AlignmentType.RIGHT}));
  });

  const doc=new Document({
    sections:[{
      properties:{
        page:{
          size:{width:12240,height:15840},
          margin:{top:720,right:600,bottom:720,left:600},
        },
      },
      children:allChildren,
    }],
  });

  const prefix = isPump ? "Pump" : "DG";
  const blob=await Packer.toBlob(doc);
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");
  a.href=url;
  a.download=`${prefix}_Acoustic_Report_${(project?.name||project?.projectName||"Report").replace(/\s+/g,"_")}_Rev${project?.revision||"00"}.docx`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ═══════════════════════════════════════════════════════
   DOWNLOAD MODAL
═══════════════════════════════════════════════════════ */
export function DownloadModal({ onClose, allForms, allLiveLp, project, equipmentType }){
  const [loading, setLoading] = useState(null);
  const [prevPath, setPrevPath] = useState(null);

  const eqType=equipmentType||(allForms[Object.keys(allForms)[0]]?.equipmentType)||"DG";
  const isPump = eqType === "Pump";
  const ORDER=["exhaust","intake","through_wall","through_door","through_ceiling_above","through_ceiling_below"];
  const active=pickActivePaths(ORDER,allForms,isPump);

  const previewHtml=useMemo(()=>{
    if(prevPath&&allForms[prevPath]){
      const idx=active.indexOf(prevPath);
      return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><style>${CSS}</style></head><body>
        ${buildSinglePathHTML(allForms[prevPath],allLiveLp[prevPath]||{},project,idx+1)}
      </body></html>`;
    }
    return buildCombinedHTMLReport(allForms,allLiveLp,project,eqType);
  },[allForms,allLiveLp,project,prevPath,eqType]);

  const handle=async(type)=>{
    setLoading(type);
    try{
      if(type==="pdf") await downloadCombinedPDF(allForms,allLiveLp,project,eqType);
      else             await downloadCombinedWord(allForms,allLiveLp,project,eqType);
      toast.success(type==="pdf"?"Print dialog opened — save as PDF":"Word file downloaded");
    }catch(e){ console.error(e); toast.error("Download failed: "+e.message); }
    finally{ setLoading(null); }
  };

  const S={
    overlay:{position:"fixed",inset:0,zIndex:9999,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(10,20,40,.65)",backdropFilter:"blur(4px)"},
    modal:{width:"min(99vw,1100px)",height:"min(96vh,860px)",background:"#fff",borderRadius:14,boxShadow:"0 24px 60px rgba(0,0,0,.35)",display:"flex",flexDirection:"column",overflow:"hidden",fontFamily:"Inter,sans-serif"},
    head:{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"12px 20px",borderBottom:"1.5px solid #E2E8F0",flexShrink:0,background:"#F8FAFC"},
    tabs:{display:"flex",gap:6,padding:"7px 18px",borderBottom:"1px solid #E2E8F0",flexShrink:0,overflowX:"auto",background:"#F1F5F9"},
    preview:{flex:1,overflow:"hidden",background:"#CBD5E1"},
    foot:{padding:"12px 20px 14px",borderTop:"1.5px solid #E2E8F0",flexShrink:0,background:"#FAFAFA"},
  };

  const tab=(label,val)=>(
    <button key={val??""} type="button" onClick={()=>setPrevPath(val)}
      style={{padding:"5px 13px",borderRadius:7,border:`1.5px solid ${prevPath===val?"#2563EB":"#E2E8F0"}`,background:prevPath===val?"#EFF6FF":"#fff",color:prevPath===val?"#2563EB":"#64748B",fontSize:11.5,fontWeight:600,cursor:"pointer",whiteSpace:"nowrap"}}>
      {label}
    </button>
  );

  return (
    <div style={S.overlay}>
      <div style={S.modal}>
        <div style={S.head}>
          <div>
            <span style={{fontSize:15,fontWeight:700,color:"#0F172A"}}>{isPump?"Pump":"DG"} Acoustic Report Preview</span>
            <span style={{fontSize:11,color:"#64748B",marginLeft:10}}>{active.length} path{active.length!==1?"s":""} · A4 Portrait</span>
          </div>
          <button onClick={onClose} type="button" style={{background:"none",border:"none",cursor:"pointer",color:"#94A3B8",fontSize:22,lineHeight:1,padding:"2px 6px"}}>✕</button>
        </div>

        <div style={S.tabs}>
          {tab("All Paths",null)}
          {active.map(p=>tab(PATH_SHORT[p]||p,p))}
        </div>

        <div style={S.preview}>
          <iframe srcDoc={previewHtml} title="Report Preview" style={{width:"100%",height:"100%",border:"none"}} sandbox="allow-same-origin"/>
        </div>

        <div style={S.foot}>
          <p style={{fontSize:11,color:"#64748B",margin:"0 0 9px",textAlign:"center"}}>
            Downloads include <strong>all {active.length} path{active.length!==1?"s":""}</strong> · A4 Portrait format
          </p>
          <div style={{display:"flex",gap:10,justifyContent:"center",flexWrap:"wrap"}}>

            <button type="button" disabled={!!loading} onClick={()=>handle("pdf")}
              style={{display:"flex",alignItems:"center",gap:10,padding:"10px 22px",borderRadius:10,border:"1.5px solid #FECDD3",background:"#FFF1F2",cursor:loading?"not-allowed":"pointer",minWidth:175,opacity:loading&&loading!=="pdf"?.6:1}}>
              <div style={{width:34,height:34,borderRadius:8,background:"#FEE2E2",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                {loading==="pdf"?<Loader2 size={16} color="#E11D48" style={{animation:"spin .7s linear infinite"}}/>:<FileText size={16} color="#E11D48"/>}
              </div>
              <div style={{textAlign:"left"}}>
                <div style={{fontSize:13,fontWeight:700,color:"#0F172A"}}>Print / Save PDF</div>
                <div style={{fontSize:10,color:"#94A3B8",marginTop:1}}>Opens print dialog · A4 Portrait</div>
              </div>
            </button>

            <button type="button" disabled={!!loading} onClick={()=>handle("word")}
              style={{display:"flex",alignItems:"center",gap:10,padding:"10px 22px",borderRadius:10,border:"1.5px solid #BFDBFE",background:"#EFF6FF",cursor:loading?"not-allowed":"pointer",minWidth:175,opacity:loading&&loading!=="word"?.6:1}}>
              <div style={{width:34,height:34,borderRadius:8,background:"#DBEAFE",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                {loading==="word"?<Loader2 size={16} color="#1D4ED8" style={{animation:"spin .7s linear infinite"}}/>:<FileIcon size={16} color="#1D4ED8"/>}
              </div>
              <div style={{textAlign:"left"}}>
                <div style={{fontSize:13,fontWeight:700,color:"#0F172A"}}>Download Word</div>
                <div style={{fontSize:10,color:"#94A3B8",marginTop:1}}>Editable .docx · A4 Portrait</div>
              </div>
            </button>

          </div>
        </div>
      </div>
    </div>
  );
}