import { useState, useRef, useCallback, useMemo, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Zap, Box, Wind, Gauge, MapPin, Waves, Navigation,
  ChevronDown, ChevronUp, Loader2, Calculator,
  Info, Plus, Trash2, Layers, Download, FileText, FileIcon,
} from "lucide-react";
import toast from "react-hot-toast";
import { createCalculationApi, updateCalculationApi, runCalculationApi } from "@/api/calculationApi";
import { DownloadModal } from '../../components/acoustic/Acousticreportdownload';

const BANDS     = [63, 125, 250, 500, 1000, 2000, 4000, 8000];
const BAND_KEYS = ["hz63","hz125","hz250","hz500","hz1000","hz2000","hz4000","hz8000"];
const A_WEIGHT  = [-26.2, -16.1, -8.6, -3.2, 0, 1.2, 1.0, -1.1];

const A_WEIGHTING = {
  hz63:-26.2, hz125:-16.1, hz250:-8.6, hz500:-3.2,
  hz1000:0,   hz2000:1.2,  hz4000:1.0, hz8000:-1.1,
};

const NOISE_INPUT_TYPES = [
  { value:"swl_db",  label:"SWL dB"   },
  { value:"swl_dba", label:"SWL dB(A)"},
  { value:"spl_db",  label:"SPL dB"   },
  { value:"spl_dba", label:"SPL dB(A)"},
];
const DISTANCE_MODES = ["spl_db","spl_dba"];

function round1(n) { return Math.round(n * 10) / 10; }
// Display helper: max 2 decimal places, trailing zeros dropped (display only — never used in calculations)
function d2(n) { const x = Number(n); return isFinite(x) ? Math.round(x * 100) / 100 : n; }
// Display helper: show 2 decimal places for visual output only
function fmt2(n) { return (Math.round(n * 100) / 100).toFixed(2); }

function computeSWLFromRaw(noiseInputType, rawBand, distance_m) {
  const r = distance_m > 0 ? distance_m : 1;
  const distanceTerm = 10 * Math.log10(4 * Math.PI * r * r);
  const out = {};
  BAND_KEYS.forEach(k => {
    const raw  = rawBand?.[k] ?? 0;
    const corr = A_WEIGHTING[k];
    let swl;
    if      (noiseInputType === "swl_dba") swl = raw - corr;
    else if (noiseInputType === "spl_db")  swl = raw + distanceTerm;
    else if (noiseInputType === "spl_dba") swl = (raw - corr) + distanceTerm;
    else                                   swl = raw;
    out[k] = swl;   // exact — no rounding on intermediate values
  });
  return out;
}

/* ── Conversion preview table (from existing form) ─────────── */
const thS = { border:"1px solid #E2E8F0", padding:"6px 8px", background:"#F1F5F9",
  fontWeight:700, color:"#475569", textAlign:"center", whiteSpace:"nowrap" };
const tdS = { border:"1px solid #E2E8F0", padding:"6px 8px", textAlign:"center", color:"#334155" };

function ConversionPreviewTable({ noiseInputType, rawBand, distance_m, resultBand }) {
  if (noiseInputType === "swl_db") return null;
  const r = distance_m > 0 ? distance_m : 1;
  const distanceTerm = d2(10 * Math.log10(4 * Math.PI * r * r));   // display only (2 dp)
  const entryLabel = {
    swl_dba:"Entered SWL dB(A)",
    spl_db: "Entered SPL dB",
    spl_dba:"Entered SPL dB(A)",
  }[noiseInputType];
  const rows = [{ label: entryLabel, values: BAND_KEYS.map(k => rawBand?.[k] ?? 0) }];
  if (noiseInputType === "swl_dba") {
    rows.push({ label:"Resulting SWL (dB)", values: BAND_KEYS.map(k => resultBand?.[k] ?? 0), highlight:true });
  } else if (noiseInputType === "spl_db") {
    rows.push({ label:`+10·log₁₀(4πr²)  @ r=${r}m`, values: BAND_KEYS.map(() => distanceTerm) });
    rows.push({ label:"Resulting SWL (dB)", values: BAND_KEYS.map(k => resultBand?.[k] ?? 0), highlight:true });
  } else if (noiseInputType === "spl_dba") {
    rows.push({ label:"SPL (dB) after A-Weighting", values: BAND_KEYS.map(k => d2((rawBand?.[k]??0) - A_WEIGHTING[k])) });
    rows.push({ label:`+10·log₁₀(4πr²)  @ r=${r}m`, values: BAND_KEYS.map(() => distanceTerm) });
    rows.push({ label:"Resulting SWL (dB)", values: BAND_KEYS.map(k => resultBand?.[k] ?? 0), highlight:true });
  }
  return (
    <div style={{ overflowX:"auto", marginTop:14 }}>
      <table style={{ borderCollapse:"collapse", width:"100%", minWidth:640, fontFamily:"Inter,sans-serif", fontSize:12 }}>
        <thead>
          <tr>
            <th style={{...thS, textAlign:"left"}}>Band</th>
            {BANDS.map(b => <th key={b} style={thS}>{b}Hz</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} style={{ background: row.highlight ? "#E3F8F5" : (i%2?"#F8FAFC":"#fff") }}>
              <td style={{...tdS, fontWeight:600, textAlign:"left", whiteSpace:"nowrap"}}>{row.label}</td>
              {row.values.map((v, j) => (
                <td key={j} style={{...tdS, fontWeight:row.highlight?700:500, color:row.highlight?"#0E9F8E":"#334155"}}>{d2(v)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const EMPTY_BAND = { hz63:0, hz125:0, hz250:0, hz500:0, hz1000:0, hz2000:0, hz4000:0, hz8000:0 };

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

function combineDuctIL(ductIL, elbowIL) {
  if (!ductIL && !elbowIL) return null;
  return BAND_KEYS.map((_, i) => {
    const d = ductIL  ? ductIL[i]  : 0;
    const e = elbowIL ? elbowIL[i] : 0;
    return Math.round((d + e) * 100) / 100;
  });
}

// ── Radiated Noise Path — Transmission Loss ──────────────────
// NC table from PDF: key = NC level (= STC), values = per-band dB at [63,125,250,500,1k,2k,4k,8k Hz]
// Green column in PDF = NC/STC level; band values = yellow-highlighted rows
// ── NC TABLE — exact values extracted from NC_80_db__dbA_values.pdf ──────────────
// Each row: { nc, left[8], dba[8], dbaTotal }
// nc       = NC level (integer, 15–80)
// left[8]  = LEFT table: per-band dB values [63,125,250,500,1000,2000,4000,8000 Hz] — Receiver Location
// dba[8]   = RIGHT table: per-band dB(A) yellow values [63,125,250,500,1000,2000,4000,8000 Hz] — Transmission Loss
// dbaTotal = RIGHT table: rightmost "dba" column — this is the GREEN number the user sees/enters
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

// ── NR TABLE — exact values extracted from Table 5: Sound Pressure Level For Each NR Level ──
// Each row: { nr, left[8] }
// nr      = NR level (integer, 0–130)
// left[8] = per-band SPL values [63,125,250,500,1000,2000,4000,8000 Hz]
const NR_ROWS = [
  { nr:0,   left:[36,22,12,5,0,-4,-6,-8] },
  { nr:1,   left:[36.7,22.9,12.9,6,1,-2.9,-5,-7] },
  { nr:2,   left:[37.4,23.8,13.8,7,2,-1.8,-4,-6] },
  { nr:3,   left:[38.1,24.7,14.7,8,3,-0.7,-3,-5] },
  { nr:4,   left:[38.8,25.6,15.6,9,4,0.4,-2,-4] },
  { nr:5,   left:[39.5,26.5,16.5,10,5,1.5,-1,-3] },
  { nr:6,   left:[40.2,27.4,17.4,11,6,2.6,0,-2] },
  { nr:7,   left:[40.9,28.3,18.3,12,7,3.7,1,-1] },
  { nr:8,   left:[41.6,29.2,19.2,13,8,4.8,2,0] },
  { nr:9,   left:[42.3,30.1,20.1,14,9,5.9,3,1] },
  { nr:10,  left:[43,31,21,15,10,7,4,2] },
  { nr:11,  left:[43.8,31.8,22,15.9,11,8,5,3.1] },
  { nr:12,  left:[44.6,32.6,23,16.8,12,9,6,4.2] },
  { nr:13,  left:[45.4,33.4,24,17.7,13,10,7,5.3] },
  { nr:14,  left:[46.2,34.2,25,18.6,14,11,8,6.4] },
  { nr:15,  left:[47,35,26,19.5,15,12,9,7.5] },
  { nr:16,  left:[47.8,35.8,27,20.4,16,13,10,8.6] },
  { nr:17,  left:[48.6,36.6,28,21.3,17,14,11,9.7] },
  { nr:18,  left:[49.4,37.4,29,22.2,18,15,12,10.8] },
  { nr:19,  left:[50.2,38.2,30,23.1,19,16,13,11.9] },
  { nr:20,  left:[51,39,31,24,20,17,14,13] },
  { nr:21,  left:[51.8,39.9,31.9,25,21,18,15.1,14] },
  { nr:22,  left:[52.6,40.8,32.8,26,22,19,16.2,15] },
  { nr:23,  left:[53.4,41.7,33.7,27,23,20,17.3,16] },
  { nr:24,  left:[54.2,42.6,34.6,28,24,21,18.4,17] },
  { nr:25,  left:[55,43.5,35.5,29,25,22,19.5,18] },
  { nr:26,  left:[55.8,44.4,36.4,30,26,23,20.6,19] },
  { nr:27,  left:[56.6,45.3,37.3,31,27,24,21.7,20] },
  { nr:28,  left:[57.4,46.2,38.2,32,28,25,22.8,21] },
  { nr:29,  left:[58.2,47.1,39.1,33,29,26,23.9,22] },
  { nr:30,  left:[59,48,40,34,30,27,25,23] },
  { nr:31,  left:[59.8,48.9,40.9,35,31,28,26,24] },
  { nr:32,  left:[60.6,49.8,41.8,36,32,29,27,25] },
  { nr:33,  left:[61.4,50.7,42.7,37,33,30,28,26] },
  { nr:34,  left:[62.2,51.6,43.6,38,34,31,29,27] },
  { nr:35,  left:[63,52.5,44.5,39,35,32,30,28] },
  { nr:36,  left:[63.8,53.4,45.4,40,36,33,31,29] },
  { nr:37,  left:[64.6,54.3,46.3,41,37,34,32,30] },
  { nr:38,  left:[65.4,55.2,47.2,42,38,35,33,31] },
  { nr:39,  left:[66.2,56.1,48.1,43,39,36,34,32] },
  { nr:40,  left:[67,57,49,44,40,37,35,33] },
  { nr:41,  left:[67.8,57.9,50,45,41,38,36,34.1] },
  { nr:42,  left:[68.6,58.8,51,46,42,39,37,35.2] },
  { nr:43,  left:[69.4,59.7,52,47,43,40,38,36.3] },
  { nr:44,  left:[70.2,60.6,53,48,44,41,39,37.4] },
  { nr:45,  left:[71,61.5,54,49,45,42,40,38.5] },
  { nr:46,  left:[71.8,62.4,55,50,46,43,41,39.6] },
  { nr:47,  left:[72.6,63.3,56,51,47,44,42,40.7] },
  { nr:48,  left:[73.4,64.2,57,52,48,45,43,41.8] },
  { nr:49,  left:[74.2,65.1,58,53,49,46,44,42.9] },
  { nr:50,  left:[75,66,59,54,50,47,45,44] },
  { nr:51,  left:[75.8,66.8,59.9,54.9,51,48,46,45] },
  { nr:52,  left:[76.6,67.6,60.8,55.8,52,49,47,46] },
  { nr:53,  left:[77.4,68.4,61.7,56.7,53,50,48,47] },
  { nr:54,  left:[78.2,69.2,62.6,57.6,54,51,49,48] },
  { nr:55,  left:[79,70,63.5,58.5,55,52,50,49] },
  { nr:56,  left:[79.8,70.8,64.4,59.4,56,53,51,50] },
  { nr:57,  left:[80.6,71.6,65.3,60.3,57,54,52,51] },
  { nr:58,  left:[81.4,72.4,66.2,61.2,58,55,53,52] },
  { nr:59,  left:[82.2,73.2,67.1,62.1,59,56,54,53] },
  { nr:60,  left:[83,74,68,63,60,57,55,54] },
  { nr:61,  left:[83.8,74.9,68.9,64,61,58.1,56.1,55] },
  { nr:62,  left:[84.6,75.8,69.8,65,62,59.2,57.2,56] },
  { nr:63,  left:[85.4,76.7,70.7,66,63,60.3,58.3,57] },
  { nr:64,  left:[86.2,77.6,71.6,67,64,61.4,59.4,58] },
  { nr:65,  left:[87,78.5,72.5,68,65,62.5,60.5,59] },
  { nr:66,  left:[87.8,79.4,73.4,69,66,63.6,61.6,60] },
  { nr:67,  left:[88.6,80.3,74.3,70,67,64.7,62.7,61] },
  { nr:68,  left:[89.4,81.2,75.2,71,68,65.8,63.8,62] },
  { nr:69,  left:[90.2,82.1,76.1,72,69,66.9,64.9,63] },
  { nr:70,  left:[91,83,77,73,70,68,66,64] },
  { nr:71,  left:[91.8,83.9,77.9,74,71,69,67,65] },
  { nr:72,  left:[92.6,84.8,78.8,75,72,70,68,66] },
  { nr:73,  left:[93.4,85.7,79.7,76,73,71,69,67] },
  { nr:74,  left:[94.2,86.6,80.6,77,74,72,70,68] },
  { nr:75,  left:[95,87.5,81.5,78,75,73,71,69] },
  { nr:76,  left:[95.8,88.4,82.4,79,76,74,72,70] },
  { nr:77,  left:[96.6,89.3,83.3,80,77,75,73,71] },
  { nr:78,  left:[97.4,90.2,84.2,81,78,76,74,72] },
  { nr:79,  left:[98.2,91.1,85.1,82,79,77,75,73] },
  { nr:80,  left:[99,92,86,83,80,78,76,74] },
  { nr:81,  left:[99.8,92.8,87,84,81,79,77,75.1] },
  { nr:82,  left:[100.6,93.6,88,85,82,80,78,76.2] },
  { nr:83,  left:[101.4,94.4,89,86,83,81,79,77.3] },
  { nr:84,  left:[102.2,95.2,90,87,84,82,80,78.4] },
  { nr:85,  left:[103,96,91,88,85,83,81,79.5] },
  { nr:86,  left:[103.8,96.8,92,89,86,84,82,80.6] },
  { nr:87,  left:[104.6,97.6,93,90,87,85,83,81.7] },
  { nr:88,  left:[105.4,98.4,94,91,88,86,84,82.8] },
  { nr:89,  left:[106.2,99.2,95,92,89,87,85,83.9] },
  { nr:90,  left:[107,100,96,93,90,88,86,85] },
  { nr:91,  left:[107.8,100.9,96.9,93.9,91,89,87,86] },
  { nr:92,  left:[108.6,101.8,97.8,94.8,92,90,88,87] },
  { nr:93,  left:[109.4,102.7,98.7,95.7,93,91,89,88] },
  { nr:94,  left:[110.2,103.6,99.6,96.6,94,92,90,89] },
  { nr:95,  left:[111,104.5,100.5,97.5,95,93,91,90] },
  { nr:96,  left:[111.8,105.4,101.4,98.4,96,94,92,91] },
  { nr:97,  left:[112.6,106.3,102.3,99.3,97,95,93,92] },
  { nr:98,  left:[113.4,107.2,103.2,100.2,98,96,94,93] },
  { nr:99,  left:[114.2,108.1,104.1,101.1,99,97,95,94] },
  { nr:100, left:[115,109,105,102,100,98,96,95] },
  { nr:101, left:[115.7,109.9,105.9,103,101,99,97.1,96] },
  { nr:102, left:[116.4,110.8,106.8,104,102,100,98.2,97] },
  { nr:103, left:[117.1,111.7,107.7,105,103,101,99.3,98] },
  { nr:104, left:[117.8,112.6,108.6,106,104,102,100.4,99] },
  { nr:105, left:[118.5,113.5,109.5,107,105,103,101.5,100] },
  { nr:106, left:[119.2,114.4,110.4,108,106,104,102.6,101] },
  { nr:107, left:[119.9,115.3,111.3,109,107,105,103.7,102] },
  { nr:108, left:[120.6,116.2,112.2,110,108,106,104.8,103] },
  { nr:109, left:[121.3,117.1,113.1,111,109,107,105.9,104] },
  { nr:110, left:[122,118,114,112,110,108,107,105] },
  { nr:111, left:[122.8,118.8,115,113,111,109,108,106.1] },
  { nr:112, left:[123.6,119.6,116,114,112,110,109,107.2] },
  { nr:113, left:[124.4,120.4,117,115,113,111,110,108.3] },
  { nr:114, left:[125.2,121.2,118,116,114,112,111,109.4] },
  { nr:115, left:[126,122,119,117,115,113,112,110.5] },
  { nr:116, left:[126.8,122.8,120,118,116,114,113,111.6] },
  { nr:117, left:[127.6,123.6,121,119,117,115,114,112.7] },
  { nr:118, left:[128.4,124.4,122,120,118,116,115,113.8] },
  { nr:119, left:[129.2,125.2,123,121,119,117,116,114.9] },
  { nr:120, left:[130,126,124,122,120,118,117,116] },
  { nr:121, left:[130.8,126.9,124.9,122.9,121,119,118,117] },
  { nr:122, left:[131.6,127.8,125.8,123.8,122,120,119,118] },
  { nr:123, left:[132.4,128.7,126.7,124.7,123,121,120,119] },
  { nr:124, left:[133.2,129.6,127.6,125.6,124,122,121,120] },
  { nr:125, left:[134,130.5,128.5,126.5,125,123,122,121] },
  { nr:126, left:[134.8,131.4,129.4,127.4,126,124,123,122] },
  { nr:127, left:[135.6,132.3,130.3,128.3,127,125,124,123] },
  { nr:128, left:[136.4,133.2,131.2,129.2,128,126,125,124] },
  { nr:129, left:[137.2,134.1,132.1,130.1,129,127,126,125] },
  { nr:130, left:[138,135,133,131,130,128,127,126] },
];

// NR lookup helpers — parallel to NC helpers
const NR_TABLE = Object.fromEntries(NR_ROWS.map(r => [r.nr, r.left]));

function findRowByNR(nr) {
  const v = Number(nr) || 0;
  return NR_ROWS.reduce((best, row) =>
    Math.abs(row.nr - v) < Math.abs(best.nr - v) ? row : best
  );
}

function getNRCriteria(nr) {
  return findRowByNR(nr).left;
}

// Determine NR rating of actual SPL per band (array or object).
// Find lowest NR curve not exceeded in any band.
function calcNRRating(lpBand) {
  const sorted = [...NR_ROWS].sort((a,b) => a.nr - b.nr);
  for (const row of sorted) {
    const exceeded = Array.isArray(lpBand)
      ? lpBand.some((v,i) => v > row.left[i])
      : BAND_KEYS.some((k,i) => (lpBand[k]??0) > row.left[i]);
    if (!exceeded) return row.nr;
  }
  return ">130";
}

// ── Lookup helpers ────────────────────────────────────────────────────────────
// Find nearest NC_ROW by STC value.
// The STC column in the PDF = floor(dbaTotal).  e.g. NC18 dbaTotal=30.61 → STC 30.
// So we find the row whose floor(dbaTotal) is nearest to the integer STC the user types.
// When tied, prefer the lower NC (earliest in array).
function findRowByDbaTotal(stcInput) {
  const v = Math.round(Number(stcInput) || 0);
  return NC_ROWS.reduce((best, row) => {
    const bDiff = Math.abs(Math.floor(best.dbaTotal) - v);
    const rDiff = Math.abs(Math.floor(row.dbaTotal) - v);
    return rDiff < bDiff ? row : best;
  });
}
// Find nearest NC_ROW by NC level (integer key) — for the left (NC) table
function findRowByNC(nc) {
  const v = Number(nc) || 15;
  return NC_ROWS.reduce((best, row) =>
    Math.abs(row.nc - v) < Math.abs(best.nc - v) ? row : best
  );
}

// Keep legacy names used elsewhere in this file
// NC_TABLE / NC_TABLE_DBA — still needed for getNCCriteria fallback; build from NC_ROWS
const NC_TABLE     = Object.fromEntries(NC_ROWS.map(r => [r.nc, r.left]));
const NC_TABLE_DBA = Object.fromEntries(NC_ROWS.map(r => [r.nc, r.dba]));

function stcToDbaPerBand(val) { return findRowByDbaTotal(val).dba; }
function stcToBandTL(val)     { return findRowByDbaTotal(val).dba.map(v => -v); }
function ncCurveBands(val)    { return findRowByDbaTotal(val).left; }
function getNCForSTC(val)     { return findRowByDbaTotal(val).nc;
}

// NC Criteria — per-band dB limit for each NC level, taken directly from the LEFT table in the PDF.
// e.g. NC 30 → [57.00, 48.00, 41.00, 35.00, 31.00, 29.00, 28.00, 27.00]
// Built from NC_ROWS.left so there is a single source of truth.
// getNCCriteria — returns the left-table per-band dB values for the nearest NC level.
// Source: NC_ROWS.left (extracted directly from PDF left table).
// e.g. NC 30 → [57.00, 48.00, 41.00, 35.00, 31.00, 29.00, 28.00, 27.00]
function getNCCriteria(nc) {
  return findRowByNC(nc).left;
}

// Determine NC rating of an actual SPL per band:
// Find the lowest NC curve whose left-table values are NOT exceeded by the actual Lp.
function calcNCRating(lpBand) {
  const sorted = [...NC_ROWS].sort((a,b) => a.nc - b.nc);
  for (const row of sorted) {
    const exceeded = BAND_KEYS.some((k,i) => (lpBand[k]??0) > row.left[i]);
    if (!exceeded) return row.nc;
  }
  return ">80";
}

// ── Rockwool Room Volume Correction ───────────────────────────
// Per-band because αs varies by octave band.
// S = 2*(L*H) + 2*(W*H) + (L*W)  [ceiling counted, floor excluded]
// V = L*W*H
// A = αs * S
// RT = 0.161 * V / A
// RVC = (10*log10(V) - 10*log10(RT) - 14) * -1
// Returns array[8] of RVC values, or null when geometry is missing.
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

// ── Full client-side Lp chain ─────────────────────────────────
// Returns { hz63, hz125, … hz8000 } — Total Lp at receiver
function calcLiveReceiverLp(form) {
  const isDuctPath = DUCT_PATHS.includes(form.noisePath);
  // Use combined SWL from generators array; fall back to legacy single generator
  const swl = form.generators && form.generators.length > 0
    ? combineEquipmentSWL(form.generators)
    : { ...form.generator.swl };

  // 2. Duct IL — only for exhaust/intake paths
  const ductIL = BAND_KEYS.map(() => 0);
  if (isDuctPath) {
    form.ducts.forEach((duct, dIdx) => {
      const isDuctLined = duct.lining === "lined";
      let il;
      if (isDuctLined) {
        const res = calcLinedIL(duct.width_mm, duct.height_mm, duct.length_m, duct.liningThickness_in, duct.coeffA);
        il = res ? BAND_KEYS.map((_,i) => res[i] ?? 0) : BAND_KEYS.map(()=>0);
      } else {
        il = BAND_KEYS.map(() => 0);
      }
      const elbowArr = calcElbowIL(duct.width_mm, duct.elbows, isDuctLined);
      const elbowIL = elbowArr || BAND_KEYS.map(() => 0);
      // Branch power division — only from Duct 2 onwards; upstream = previous duct
      const prevD = dIdx > 0 ? form.ducts[dIdx-1] : null;
      const branchDB = (duct.branchIncluded && prevD) ? calcBranchIL(duct.width_mm, duct.height_mm, prevD.width_mm, prevD.height_mm) : 0;
      BAND_KEYS.forEach((_,i) => { ductIL[i] += (il[i]||0) + (elbowIL[i]||0) + branchDB; });
    });
  }

  // 3. ERL — only for duct paths
  const erlArr = isDuctPath
    ? (calcERL(form.erl.width_mm, form.erl.height_mm) || BAND_KEYS.map(()=>0))
    : BAND_KEYS.map(()=>0);

  // 4. Space Room (Schultz) OR Distance Effect — mutual exclusive
  const useSpaceRoom = form.roomOrDistance === "spaceRoom";
  const schultz = useSpaceRoom
    ? (liveSchultzOffsets(form.room.length_m, form.room.width_m, form.room.height_m, form.room.distance_m) || BAND_KEYS.map(()=>0))
    : BAND_KEYS.map(()=>0);
  const deObj = !useSpaceRoom
    ? calcDistanceEffect(form.distanceEffect.distance_m, form.distanceEffect.directivity)
    : null;
  const deArr = deObj ? BAND_KEYS.map(k => deObj[k]||0) : BAND_KEYS.map(()=>0);

  // 5. Attenuator IL
  const attArr = BAND_KEYS.map(k => Number(form.attenuator.il?.[k])||0);

  // 6. Through-path TL (wall/door/ceiling)
  //    STC/dbaTotal (green column, right table) → look up by dbaTotal → apply dB(A) values as negative attenuation
  function stcToTL(stcInput, fallback) {
    const val = Number(stcInput) || fallback;
    const row = findRowByDbaTotal(val);
    return row.dba.map(v => -v);
  }
  let throughTL = BAND_KEYS.map(()=>0);
  if (form.noisePath === "through_wall") {
    throughTL = stcToTL(form.throughPath?.wall_stc, 45);
  } else if (form.noisePath === "through_door") {
    throughTL = stcToTL(form.throughPath?.door_stc, 35);
  } else if (form.noisePath === "through_ceiling_above" || form.noisePath === "through_ceiling_below") {
    // Ceiling: user enters manual per-band TL values (negative = attenuation)
    const cb = form.throughPath?.ceiling_bands || {};
    throughTL = BAND_KEYS.map(k => -(Number(cb[k]) || 0));
  }

  // 7. Combine
  const lp = {};
  BAND_KEYS.forEach((k,i) => {
    const swlV = Number(swl[k])||0;
    lp[k] =
      swlV
      + (ductIL[i]||0)
      + (erlArr[i]||0)
      + (schultz[i]||0)
      + (deArr[i]||0)
      - (attArr[i]||0)
      + (throughTL[i]||0);  // exact — no rounding on intermediate values
  });
  return lp;
}

// Through Ceiling (Above/Below) — Ground Floor Slab values
const CEILING_TL = [-36, -37, -41, -45, -49, -53, -57, -61];
// Through False Ceiling — Gypsum ceiling values
const FALSE_CEILING_TL = [-18, -21, -25, -25, -27, -27, -28, -28];

// ── Construction type: free-text label + STC input (no preset dropdown) ──────
// User types the construction description; STC drives live per-band TL from NC_TABLE
// wall_label / door_label / ceiling_label are stored to backend as descriptive text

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

const defaultDuct = (idx = 0) => ({
  label:            `Duct ${idx + 1}`,
  width_mm:         0,
  height_mm:        0,
  length_m:         0,
  lining:           "unlined",
  liningThickness_in: 1,
  elbows:           0,
  terminationType:  "wall",
  coeffA:           { ...EMPTY_BAND },
  _showCoeff:       false,
  branchIncluded:   false,
});

const NOISE_PATHS = [
  { value:"exhaust",          label:"Exhaust Air" },
  { value:"intake",           label:"Intake Air" },
  { value:"through_wall",     label:"Through Wall" },
  { value:"through_door",     label:"Through Door" },
  { value:"through_ceiling_above", label:"Through Ceiling Above" },
  { value:"through_ceiling_below", label:"Through Ceiling Below" },
];

// Paths that use duct / ERL routing
const DUCT_PATHS = ["exhaust","intake"];

// ── Default single equipment entry ────────────────────────────
const defaultEquipment = () => ({
  noiseInputType: "swl_db", measurementDistance_m: 1,
  equipmentId:"", modelNumber:"", ratedKva:0, buildingRef:"", swl_dba:0,
  rawBand: { ...EMPTY_BAND },
  swl:     { ...EMPTY_BAND },
});

// ── Logarithmic combination of multiple equipment SWLs ────────
// SWL_combined[k] = 10·log10(Σ 10^(SWL_i[k]/10))
function combineEquipmentSWL(generators) {
  if (!generators || generators.length === 0) return { ...EMPTY_BAND };
  if (generators.length === 1) return { ...generators[0].swl };
  const combined = {};
  BAND_KEYS.forEach(k => {
    const sum = generators.reduce((acc, g) => {
      const v = Number(g.swl?.[k]) || 0;
      return acc + Math.pow(10, v / 10);
    }, 0);
    combined[k] = 10 * Math.log10(sum);  // exact — no rounding on intermediate values
  });
  return combined;
}

const DEFAULT = {
  noisePath:       "exhaust",
  equipmentType:   "DG",          // "DG" | "Pump"
  roomOrDistance:  "spaceRoom",  // "spaceRoom" | "distanceEffect"
  // Legacy single generator (kept for backward compat)
  generator: {
    noiseInputType: "swl_db", measurementDistance_m: 1,
    equipmentId:"", modelNumber:"", ratedKva:0, buildingRef:"", swl_dba:0,
    rawBand: { ...EMPTY_BAND },
    swl:     { ...EMPTY_BAND },
  },
  // Multi-equipment array (new — drives all calculations)
  generators: [ defaultEquipment() ],
  room:       { length_m:0, width_m:0, height_m:0, distance_m:3, slab_mm:300 },
  ducts:      [defaultDuct(0)],
  erl:        { width_mm:0, height_mm:0 },
  attenuator:     { model:"", width_mm:0, height_mm:0, length_mm:0, pressureDrop_pa:0, il:{ ...EMPTY_BAND } },
  receiver:       { description:"", distance_m:3, directivity:2, requiredNC:65, requiredNR:65, required_dba:65, ncNrChoice:"NC" },
  // ncNrChoice: "NC" | "NR" | "dBA"
  distanceEffect: { distance_m:3, directivity:1 },
  // Through-wall / door / ceiling path TL inputs (stored to backend)
  throughPath: {
    wall_label:    "",   // free-text: e.g. "230mm Brick Wall"
    wall_stc:      45,   // STC (green column, right table) → Transmission Loss bands
    door_label:    "",   // free-text: e.g. "Solid Core Timber Door"
    door_stc:      35,
    ceiling_label: "",   // free-text: e.g. "150mm Concrete Slab"
    ceiling_stc:   45,   // STC rating (stored to backend / report)
    ceiling_bands: { ...EMPTY_BAND },  // manual per-band TL dB — user types each value
  },
  // Rockwool Insulation Loss — standalone section, below Receiver Location
  rockwool: {
    type: "",   // free-text: e.g. "100mm Rockwool Flexi Slab 48kg/m³"
    length_m: 0, width_m: 0, height_m: 0,
    alpha: { hz63:0.34, hz125:0.35, hz250:0.75, hz500:1.00, hz1000:1.00, hz2000:1.00, hz4000:1.00, hz8000:1.00 },
  },
};

/* ─── Live Schultz preview ──────────────────────────────────── */
function liveSchultzOffsets(length_m, width_m, height_m, distance_m) {
  const V = Number(length_m) * Number(width_m) * Number(height_m);
  const r = Number(distance_m) || 3;
  if (V <= 0) return null;
  return BANDS.map(f =>
    -10 * Math.log10(r) - 5 * Math.log10(V) - 3 * Math.log10(f) + 12
  );
}

/* ─── BAND INPUT — fully uncontrolled, commits on blur ─────── */
function BandInput({ bandKey, value, onCommit, onLiveCommit }) {
  const [local, setLocal] = useState(String(value ?? 0));
  const [focus, setFocus] = useState(false);
  const prevVal = useRef(value);

  // Sync external value changes into local display (only when not focused)
  useEffect(() => {
    if (!focus && prevVal.current !== value) {
      prevVal.current = value;
      setLocal(String(value ?? 0));
    }
  }, [value, focus]);

  return (
    <input
      type="number"
      value={local}
      step="0.1"
      onChange={e => {
        setLocal(e.target.value);
        if (onLiveCommit) {
          const f = parseFloat(e.target.value);
          if (!isNaN(f)) onLiveCommit(f);
        }
      }}
      onFocus={e => { setFocus(true); setLocal(String(value??0)); setTimeout(()=>e.target.select(),0); }}
      onBlur={() => {
        setFocus(false);
        const f = isNaN(parseFloat(local)) ? 0 : parseFloat(local);
        setLocal(String(f)); prevVal.current = f; onCommit(f);
      }}
      onKeyDown={e => e.key==="Enter" && e.target.blur()}
      style={{
        width:"100%", padding:"8px 4px",
        border:`1.5px solid ${focus?"#0E9F8E":"#E2E8F0"}`,
        borderRadius:7, fontSize:13, fontWeight:600, color:"#0F172A",
        background:"#fff", outline:"none", fontFamily:"Inter,sans-serif",
        textAlign:"center",
        boxShadow:focus?"0 0 0 3px rgba(14,159,142,.12)":"none",
        transition:"border-color .15s, box-shadow .15s",
        MozAppearance:"textfield",
      }}
    />
  );
}

function BandGrid({ label, values, onChange, onLiveChange, note, readOnly, highlightColor }) {
  const handleCommit = useCallback((k,v) => onChange({ ...values, [k]:v }), [values, onChange]);
  const handleLive   = useCallback((k,v) => onLiveChange && onLiveChange({ ...values, [k]:v }), [values, onLiveChange]);
  return (
    <div>
      {label && (
        <p style={{ fontSize:12.5, fontWeight:700, color:"#334155",
          fontFamily:"Plus Jakarta Sans,sans-serif", margin:"0 0 10px" }}>
          {label}
        </p>
      )}
      {note && (
        <p style={{ fontSize:11.5, color:"#64748B", fontFamily:"Inter,sans-serif", margin:"0 0 10px" }}>
          {note}
        </p>
      )}
      <div style={{ overflowX:"auto", paddingBottom:4, WebkitOverflowScrolling:"touch" }}>
        <table style={{ borderCollapse:"collapse", minWidth:480 }}>
          <thead>
            <tr>
              {BANDS.map((b,i) => (
                <th key={b} style={{
                  padding:"4px 4px 6px", textAlign:"center", fontSize:11, fontWeight:700,
                  color: highlightColor || "#0E9F8E",
                  fontFamily:"Inter,sans-serif",
                  background: highlightColor ? `${highlightColor}18` : "#E3F8F5",
                  borderRadius:6, minWidth:60, width:70,
                }}>
                  {b} Hz
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              {BAND_KEYS.map(k => (
                <td key={k} style={{ padding:"4px 3px" }}>
                  {readOnly ? (
                    <div style={{
                      width:"100%", padding:"8px 4px",
                      border:"1.5px solid #E2E8F0", borderRadius:7,
                      fontSize:13, fontWeight:700,
                      color: highlightColor || "#0F172A",
                      background: highlightColor ? `${highlightColor}08` : "#F8FAFC",
                      textAlign:"center", fontFamily:"Inter,sans-serif",
                    }}>
                      {typeof values[k] === "number" ? values[k].toFixed(1) : (values[k] ?? "—")}
                    </div>
                  ) : (
                    <BandInput
                      bandKey={k} value={values[k]??0}
                      onCommit={v=>handleCommit(k,v)}
                      onLiveCommit={onLiveChange ? v=>handleLive(k,v) : undefined}
                    />
                  )}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ─── STANDARD INPUTS ───────────────────────────────────────── */
function NumInput({ label, value, onChange, onLiveChange, unit, step=0.1, min }) {
  const [local, setLocal] = useState(String(value ?? 0));
  const [focus, setFocus] = useState(false);
  const prevVal = useRef(value);
  // Sync external value changes into local display (only when not focused)
  useEffect(() => {
    if (!focus && prevVal.current !== value) { prevVal.current = value; setLocal(String(value??0)); }
  }, [value, focus]);
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:4 }}>
      {label && <label style={{ fontSize:11.5, fontWeight:600, color:"#475569", fontFamily:"Inter,sans-serif" }}>{label}</label>}
      <div style={{ position:"relative" }}>
        <input
          type="number" value={local} min={min} step={step}
          onFocus={e => { setFocus(true); setLocal(String(value??0)); setTimeout(()=>e.target.select(),0); }}
          onChange={e => {
            setLocal(e.target.value);
            if (onLiveChange) {
              const f = parseFloat(e.target.value);
              if (!isNaN(f)) onLiveChange(f);
            }
          }}
          onBlur={e => {
            setFocus(false);
            const f = isNaN(parseFloat(e.target.value)) ? 0 : parseFloat(e.target.value);
            setLocal(String(f)); prevVal.current = f; onChange(f);
          }}
          onKeyDown={e => e.key==="Enter" && e.target.blur()}
          style={{
            width:"100%", padding:unit?"9px 36px 9px 10px":"9px 10px",
            border:`1.5px solid ${focus?"#0E9F8E":"#E2E8F0"}`,
            borderRadius:7, fontSize:13.5, background:"#fff", color:"#0F172A",
            outline:"none", fontFamily:"Inter,sans-serif",
            boxShadow:focus?"0 0 0 3px rgba(14,159,142,.1)":"none",
            transition:"border-color .15s, box-shadow .15s",
            MozAppearance:"textfield",
          }}
        />
        {unit && <span style={{ position:"absolute", right:8, top:"50%", transform:"translateY(-50%)", fontSize:10.5, color:"#94A3B8", fontFamily:"Inter,sans-serif", pointerEvents:"none" }}>{unit}</span>}
      </div>
    </div>
  );
}

function TextInput({ label, value, onChange, placeholder }) {
  const [f,setF] = useState(false);
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:4 }}>
      {label && <label style={{ fontSize:11.5, fontWeight:600, color:"#475569", fontFamily:"Inter,sans-serif" }}>{label}</label>}
      <input type="text" value={value} placeholder={placeholder||""}
        onChange={e=>onChange(e.target.value)}
        onFocus={()=>setF(true)} onBlur={()=>setF(false)}
        style={{
          padding:"9px 10px", border:`1.5px solid ${f?"#0E9F8E":"#E2E8F0"}`,
          borderRadius:7, fontSize:13.5, background:"#fff", color:"#0F172A",
          outline:"none", fontFamily:"Inter,sans-serif",
          transition:"border-color .15s", boxShadow:f?"0 0 0 3px rgba(14,159,142,.1)":"none",
        }}
      />
    </div>
  );
}

function SelectInput({ label, value, onChange, options }) {
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:4 }}>
      {label && <label style={{ fontSize:11.5, fontWeight:600, color:"#475569", fontFamily:"Inter,sans-serif" }}>{label}</label>}
      <select value={value} onChange={e=>onChange(e.target.value)}
        style={{ padding:"9px 10px", border:"1.5px solid #E2E8F0", borderRadius:7, fontSize:13.5, background:"#fff", color:"#0F172A", outline:"none", fontFamily:"Inter,sans-serif", cursor:"pointer" }}>
        {options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

function Section({ icon:Icon, title, color="#0E9F8E", badge, children, defaultOpen=true }) {
  const [open,setOpen] = useState(defaultOpen);
  return (
    <div style={{ background:"#fff", borderRadius:14, border:"1px solid #E2E8F0", overflow:"hidden", boxShadow:"0 1px 4px rgba(0,0,0,.05)" }}>
      <button onClick={()=>setOpen(!open)} type="button" style={{
        width:"100%", display:"flex", alignItems:"center", justifyContent:"space-between",
        padding:"13px 16px", background:`${color}0D`, border:"none",
        borderBottom:open?"1px solid #E2E8F0":"none", cursor:"pointer",
      }}>
        <div style={{ display:"flex", alignItems:"center", gap:10 }}>
          <div style={{ width:30, height:30, borderRadius:8, background:`${color}22`, display:"flex", alignItems:"center", justifyContent:"center" }}>
            <Icon size={15} color={color} />
          </div>
          <span style={{ fontFamily:"Plus Jakarta Sans,sans-serif", fontWeight:700, fontSize:13.5, color:"#0F172A" }}>{title}</span>
          {badge && (
            <span style={{ fontSize:11, fontWeight:700, padding:"2px 8px", borderRadius:99, background:`${color}22`, color:color, fontFamily:"Inter,sans-serif" }}>
              {badge}
            </span>
          )}
        </div>
        {open ? <ChevronUp size={15} color="#94A3B8" /> : <ChevronDown size={15} color="#94A3B8" />}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height:0,opacity:0 }} animate={{ height:"auto",opacity:1 }}
            exit={{ height:0,opacity:0 }} transition={{ duration:.2 }} style={{ overflow:"hidden" }}>
            <div style={{ padding:"16px 16px 18px" }}>{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════ */
/* ── Download helpers ────────────────────────────────────── */
const NOISE_PATH_LABEL = {
  exhaust:"Exhaust Air", intake:"Intake Air",
  through_wall:"Through Wall", through_door:"Through Door",
  through_ceiling_above:"Through Ceiling Above", through_ceiling_below:"Through Ceiling Below",
};

/* ──────────────────────────────────────────────────────────────────────────
   NOTE: buildReportSections, buildHTMLReport, downloadPDF, downloadWord,
   and DownloadModal have been moved to AcousticReportDownload.jsx.
   The DownloadModal is imported at the top of this file from that module.
   ────────────────────────────────────────────────────────────────────────── */

/* eslint-disable no-unused-vars */
function buildReportSections(form, liveLp) {
  const A_WT = [-26.2,-16.1,-8.6,-3.2,0.0,1.2,1.0,-1.1];
  const isRockwoolPath = ["through_wall","through_ceiling_above"].includes(form.noisePath);
  const rw = form.rockwool || {};
  const rvcArr = isRockwoolPath
    ? (calcRockwoolRVC(rw.length_m,rw.width_m,rw.height_m,rw.alpha||{}) || BAND_KEYS.map(()=>0))
    : BAND_KEYS.map(()=>0);
  const attIL = BAND_KEYS.map(k => Number(form.attenuator.il?.[k])||0);
  const actualVals = BAND_KEYS.map((k,i) => (liveLp[k]??0) + attIL[i]);
  const hasTreatment = isRockwoolPath
    ? rvcArr.some(v=>v!==0)
    : attIL.some(v=>v>0);
  const treatedVals = isRockwoolPath
    ? BAND_KEYS.map((_,i) => actualVals[i] + rvcArr[i])
    : BAND_KEYS.map(k => liveLp[k]??0);

  const ncMode = form.receiver.ncNrChoice === "NC";
  const nrMode = form.receiver.ncNrChoice === "NR";
  const dbaMode = form.receiver.ncNrChoice === "dBA";

  const bandHeader = ["Description",...BANDS.map(b=>`${b} Hz`)];
  const bandHeaderTreated = ["Description",...BANDS.map(b=>`${b} Hz`)];

  // NC
  let ncSection = null;
  if (ncMode) {
    const reqNC = Number(form.receiver.requiredNC)||50;
    const reqVals = getNCCriteria(reqNC);
    const reductionVals = actualVals.map((v,i)=>v-reqVals[i]);
    const rawLpObj = Object.fromEntries(BAND_KEYS.map((k,i)=>[k,actualVals[i]]));
    const ncRating = calcNCRating(rawLpObj);
    const treatedLpObj = Object.fromEntries(BAND_KEYS.map((k,i)=>[k,treatedVals[i]]));
    const ncRatingTreated = hasTreatment ? calcNCRating(treatedLpObj) : null;
    const treatedReduction = treatedVals.map((v,i)=>v-reqVals[i]);
    ncSection = {
      title:"NC Noise Level Summary",
      bandHeader,
      rows:[
        ["Total Lp at Receiver (dB)",...actualVals.map(v=>fmt2(v))],
        [`Required Noise Level: NC ${reqNC}`,...reqVals.map(v=>fmt2(v))],
        ["Additional dB Reduction Required",...reductionVals.map(v=>v>0?`+${fmt2(v)}`:0)],
      ],
      badge:`Without Treatment — Calculated NC: ${ncRating} ${typeof ncRating==="number"&&ncRating<=reqNC?"✓ Within limit":"✗ Exceeds NC "+reqNC}`,
      treatment: hasTreatment ? {
        title:"With Acoustic Treatment — NC Summary",
        rows:[
          ["With Acoustic Treatment (dB)",...treatedVals.map(v=>fmt2(v))],
          [`Required Noise Level: NC ${reqNC}`,...reqVals.map(v=>fmt2(v))],
          ["Additional dB Reduction Required",...treatedReduction.map(v=>v>0?`+${fmt2(v)}`:0)],
        ],
        badge:`With Acoustic Treatment — Calculated NC: ${ncRatingTreated} ${typeof ncRatingTreated==="number"&&ncRatingTreated<=reqNC?"✓ Within limit":"✗ Exceeds NC "+reqNC}`,
      } : null,
    };
  }

  // NR — using exact table lookup (NR_ROWS, Table 5)
  let nrSection = null;
  if (nrMode) {
    const reqNR = Number(form.receiver.requiredNR)||50;
    const reqVals = getNRCriteria(reqNR);
    const reductionVals = actualVals.map((v,i)=>v-reqVals[i]);
    const rawLpObj = Object.fromEntries(BAND_KEYS.map((k,i)=>[k,actualVals[i]]));
    const nrRating = calcNRRating(rawLpObj);
    const treatedLpObj = Object.fromEntries(BAND_KEYS.map((k,i)=>[k,treatedVals[i]]));
    const nrRatingTreated = hasTreatment ? calcNRRating(treatedLpObj) : null;
    const treatedReduction = treatedVals.map((v,i)=>v-reqVals[i]);
    nrSection = {
      title:"NR Noise Level Summary",
      bandHeader,
      rows:[
        ["Total Lp at Receiver (dB)",...actualVals.map(v=>fmt2(v))],
        [`Required Noise Level: NR ${reqNR}`,...reqVals.map(v=>fmt2(v))],
        ["Additional dB Reduction Required",...reductionVals.map(v=>v>0?`+${fmt2(v)}`:0)],
      ],
      badge:`Without Treatment — Calculated NR: ${nrRating} ${typeof nrRating==="number"&&nrRating<=reqNR?"✓ Within limit":"✗ Exceeds NR "+reqNR}`,
      treatment: hasTreatment ? {
        title:"With Acoustic Treatment — NR Summary",
        rows:[
          ["With Acoustic Treatment (dB)",...treatedVals.map(v=>fmt2(v))],
          [`Required Noise Level: NR ${reqNR}`,...reqVals.map(v=>fmt2(v))],
          ["Additional dB Reduction Required",...treatedReduction.map(v=>v>0?`+${fmt2(v)}`:0)],
        ],
        badge:`With Acoustic Treatment — Calculated NR: ${nrRatingTreated} ${typeof nrRatingTreated==="number"&&nrRatingTreated<=reqNR?"✓ Within limit":"✗ Exceeds NR "+reqNR}`,
      } : null,
    };
  }

  // dB(A)
  let dbaSection = null;
  if (dbaMode) {
    const dbaLimit = Number(form.receiver.required_dba)||65;
    const calcTotalDBA = (vals) => 10*Math.log10(vals.reduce((s,lp,i)=>s+Math.pow(10,(lp+A_WT[i])/10),0));
    const totalDBA = calcTotalDBA(actualVals);
    const exceed = totalDBA - dbaLimit;
    const totalDBATreated = hasTreatment ? calcTotalDBA(treatedVals) : null;
    const exceedTreated = hasTreatment ? totalDBATreated - dbaLimit : null;
    dbaSection = {
      title:"dB(A) Limit Summary",
      bandHeader:[...bandHeader,"Total dB(A)"],
      rows:[
        ["Total Lp at Receiver (dB)",...actualVals.map(v=>fmt2(v)),fmt2(totalDBA)],
        ["A-weighting Correction (dB)",...A_WT.map(v=>v>0?`+${v}`:String(v)),"—"],
        ["Lp + A-weight (dB(A))",...actualVals.map((v,i)=>fmt2(v+A_WT[i])),fmt2(totalDBA)],
      ],
      badge:`Without Treatment — Total: ${fmt2(totalDBA)} dB(A) ${exceed>0?`✗ Exceeds limit by +${fmt2(exceed)} dB(A)`:`✓ Within dB(A) limit (${dbaLimit})`}`,
      treatment: hasTreatment&&totalDBATreated!==null ? {
        title:"With Acoustic Treatment — dB(A) Summary",
        rows:[
          ["With Acoustic Treatment (dB)",...treatedVals.map(v=>fmt2(v)),fmt2(totalDBATreated)],
          ["A-weighting Correction (dB)",...A_WT.map(v=>v>0?`+${v}`:String(v)),"—"],
          ["Lp + A-weight (dB(A))",...treatedVals.map((v,i)=>fmt2(v+A_WT[i])),fmt2(totalDBATreated)],
        ],
        badge:`With Acoustic Treatment — Total: ${fmt2(totalDBATreated)} dB(A) ${exceedTreated>0?`✗ Exceeds limit by +${fmt2(exceedTreated)} dB(A)`:`✓ Within dB(A) limit (${dbaLimit})`}`,
      } : null,
    };
  }

  return { actualVals, treatedVals, hasTreatment, rvcArr, attIL, ncSection, nrSection, dbaSection };
}

/* ── HTML Report Builder (for preview) ───────────────────── */
function buildHTMLReport(form, liveLp, project) {
  const sections = buildReportSections(form, liveLp);
  const { ncSection, nrSection, dbaSection, attIL, rvcArr, actualVals } = sections;
  // ── Classic Excel-style report ─────────────────────────────
  const g     = form.generator      || {};
  const rec   = form.receiver       || {};
  const room  = form.room           || {};
  const de    = form.distanceEffect || {};
  const erl   = form.erl            || {};
  const att   = form.attenuator     || {};
  const tp    = form.throughPath    || {};
  const rw    = form.rockwool       || {};
  const ducts = Array.isArray(form.ducts) ? form.ducts : [];
  const path      = form.noisePath;
  const pathLabel = NOISE_PATH_LABEL[path] || path;
  const isDuctPath     = ["exhaust","intake"].includes(path);
  const isThroughPath  = ["through_wall","through_door","through_ceiling_above","through_ceiling_below"].includes(path);
  const isRockwoolPath = ["through_wall","through_ceiling_above"].includes(path);
  const useRoom = form.roomOrDistance === "spaceRoom";

  const skipN  = v => v===undefined||v===null||v===0||Number(v)===0||v===""||v==="-";
  const fmtN   = v => { const n=Number(v); return (v===undefined||v===null||v===""||isNaN(n)||!isFinite(n)) ? "-" : n.toFixed(1); };
  const fmtV   = v => (v===undefined||v===null||v==="") ? "-" : (typeof v==="number" ? (v===Math.round(v)?String(v):v.toFixed(1)) : String(v));
  const now    = new Date();
  const dateStr = now.toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"});

  // ── Re-compute intermediate calculation values ─────────────
  // Use combined SWL from generators array; fall back to legacy single generator
  const combinedSWL = (form.generators && form.generators.length > 0)
    ? combineEquipmentSWL(form.generators)
    : (g.swl || {});
  const swlArr     = BAND_KEYS.map(k => Number(combinedSWL[k]) || 0);
  const erlW       = Number(erl.width_mm)  || 0;
  const erlH       = Number(erl.height_mm) || 0;
  const erlArr     = (isDuctPath && (erlW>0||erlH>0)) ? (calcERL(erlW, erlH) || BAND_KEYS.map(()=>0)) : BAND_KEYS.map(()=>0);
  const attILArr   = BAND_KEYS.map(k => Number(att.il?.[k]) || 0);
  const hasAtt     = attILArr.some(v=>v!==0);

  // Compute total duct IL (sum over all ducts)
  let totalDuctILArr = BAND_KEYS.map(()=>0);
  const ductRows = []; // per-duct breakdown rows for the path table
  const ZERO8 = BAND_KEYS.map(()=>0);
  if (isDuctPath) {
    ducts.forEach((d, di) => {
      const isLined = d.lining === "lined";
      const straightRaw = isLined
        ? calcLinedIL(d.width_mm, d.height_mm, d.length_m, d.liningThickness_in, d.coeffA)
        : calcUnlinedIL(d.width_mm, d.height_mm, d.length_m);
      const straightIL = straightRaw || ZERO8;
      const elbRaw  = calcElbowIL(d.width_mm, d.elbows, isLined);
      const elbIL   = elbRaw || ZERO8;
      const prevDct = di > 0 ? ducts[di-1] : null;
      const branchDBt = (d.branchIncluded && prevDct) ? calcBranchIL(d.width_mm, d.height_mm, prevDct.width_mm, prevDct.height_mm) : 0;
      const ductTotal = BAND_KEYS.map((_,i) => (straightIL[i]||0) + (elbIL[i]||0) + branchDBt);
      totalDuctILArr  = totalDuctILArr.map((v,i)=>v+(ductTotal[i]||0));
      const lbl = d.label || `Duct ${di+1}`;
      const dimStr = `W=${d.width_mm||"-"}mm H=${d.height_mm||"-"}mm L=${d.length_m||"-"}m`;
      if (straightIL.some(v=>v!==0)) ductRows.push({ label:`${lbl} IL (${isLined?"Lined":"Unlined"}) [${dimStr}]`, vals: straightIL });
      if (elbIL.some(v=>v!==0))      ductRows.push({ label:`${lbl} Elbow IL (${d.elbows||0} elbows)`, vals: elbIL });
      if (branchDBt !== 0)           ductRows.push({ label:`${lbl} Branch Power Division IL`, vals: BAND_KEYS.map(()=>branchDBt) });
    });
  }

  // Distance correction / propagation
  // NOTE: calcDistanceEffect returns an OBJECT {hz63,hz125,...} — convert to array
  let distCorrArr = BAND_KEYS.map(()=>0);
  if (isDuctPath) {
    // Fixed -5 dB at 1m, Q=4 for duct paths shown in sheet
    distCorrArr = BAND_KEYS.map(()=>-5);
  } else if (!useRoom) {
    const deObj = calcDistanceEffect(Number(de.distance_m)||1, Number(de.directivity)||2);
    distCorrArr = deObj ? BAND_KEYS.map(k => Number(deObj[k])||0) : BAND_KEYS.map(()=>0);
  } else {
    const S = liveSchultzOffsets(Number(room.length_m)||1,Number(room.width_m)||1,Number(room.height_m)||1,Number(room.distance_m)||1);
    // liveSchultzOffsets already returns an array
    distCorrArr = Array.isArray(S) ? S : (S ? BAND_KEYS.map(k=>Number(S[k])||0) : BAND_KEYS.map(()=>0));
  }

  // Through-path TL
  const wallTLArr  = path==="through_wall"   ? BAND_KEYS.map(k=>Number(tp.wall_tl?.[k])||0) : null;
  const doorTLArr  = path==="through_door"   ? BAND_KEYS.map(k=>Number(tp.door_tl?.[k])||0) : null;
  const ceilTLArr  = ["through_ceiling_above","through_ceiling_below"].includes(path)
                     ? BAND_KEYS.map(k=>Number(tp.ceiling_bands?.[k])||0) : null;
  const tlArr      = wallTLArr || doorTLArr || ceilTLArr || BAND_KEYS.map(()=>0);
  const hasTL      = tlArr.some(v=>v!==0);

  // RVC (Rockwool Volume Correction)
  const rvcBands  = rvcArr || BAND_KEYS.map(()=>0);
  const hasRVC    = isRockwoolPath && rvcBands.some(v=>v!==0);

  // A-Weighting
  const aWeightArr = A_WEIGHT; // [-26.2,-16.1,-8.6,-3.2,0,1.2,1.0,-1.1]

  // Lp WITHOUT attenuator (actualVals from buildReportSections = liveLp + attIL)
  const lpWithout = actualVals || BAND_KEYS.map(()=>0);
  // Lp WITH attenuator = liveLp values
  const lpWith    = BAND_KEYS.map(k => Number(liveLp[k]) || 0);

  // Total dB(A) helper
  const totalDBA = (lpBands) => {
    const sum = lpBands.reduce((s,lp,i)=> s + Math.pow(10,((Number(lp)||0)+aWeightArr[i])/10), 0);
    if (!sum || sum <= 0) return 0;
    return 10*Math.log10(sum);
  };
  const dbaWithout = totalDBA(lpWithout);
  const dbaWith    = totalDBA(lpWith);

  // Required noise level
  const ncNrChoice  = rec.ncNrChoice || "dBA";
  const showAWeight = ncNrChoice === "dBA";

  // Per-band Lp + A-Weight arrays (for dB(A) logarithmic addition rows)
  const dbaPerBandWithout = lpWithout.map((v,i) => Number(v) + aWeightArr[i]);
  const dbaPerBandWith    = lpWith.map((v,i) => Number(v) + aWeightArr[i]);
  let reqLevelLabel = "";
  let reqLevelVal   = "";
  if (ncNrChoice==="NC")  { reqLevelLabel="Required NC Level";   reqLevelVal = !skipN(rec.requiredNC)  ? `NC ${rec.requiredNC}` : "-"; }
  if (ncNrChoice==="NR")  { reqLevelLabel="Required NR Level";   reqLevelVal = !skipN(rec.requiredNR)  ? `NR ${rec.requiredNR}` : "-"; }
  if (ncNrChoice==="dBA") { reqLevelLabel="Required Noise Level (dB(A))"; reqLevelVal = !skipN(rec.required_dba) ? `${rec.required_dba} dB(A)` : "-"; }

  // Additional reduction required (dB(A))
  const reqDBA = Number(rec.required_dba) || Number(rec.requiredNC) || Number(rec.requiredNR) || 0;
  const additionalReductionWithout = dbaWithout - reqDBA;
  const additionalReductionWith    = dbaWith    - reqDBA;

  // ── CSS helpers ────────────────────────────────────────────
  const TD  = (content,extra="") => `<td style="border:1px solid #999;padding:3px 6px;font-size:10pt;${extra}">${content}</td>`;
  const TDC = (content,extra="") => TD(content,`text-align:center;${extra}`);
  const TH  = (content,extra="") => `<th style="border:1px solid #999;padding:3px 6px;font-size:10pt;background:#d9d9d9;font-weight:bold;${extra}">${content}</th>`;
  const THC = (content,extra="") => TH(content,`text-align:center;${extra}`);

  // Band header row (8 octave band columns)
  const bandHdrRow = (leadCols) => `<tr>${leadCols.map(c=>TH(c)).join("")}${BANDS.map(b=>THC(b)).join("")}</tr>`;

  // A data row with 8 band values
  const bandDataRow = (leadCells, vals, extra="") =>
    `<tr>${leadCells.map(c=>TD(c)).join("")}${vals.map(v=>TDC(fmtN(v),extra)).join("")}</tr>`;

  // ═══════════════ BUILD HTML ═══════════════════════════════
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Acoustic Calculation Report</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0;}
    body{font-family:"Times New Roman",Times,serif;background:#fff;color:#000;font-size:10pt;}
    .page{max-width:960px;margin:0 auto;padding:28px 36px 48px;}
    table{border-collapse:collapse;width:100%;}
    td,th{border:1px solid #999;padding:3px 6px;font-size:10pt;vertical-align:middle;}
    .sec-title{font-size:11pt;font-weight:bold;margin:18px 0 6px;text-decoration:underline;}
    .note{font-size:9.5pt;font-style:italic;color:#333;margin:4px 0;}
    @media print{body{background:#fff;}.page{padding:18px 22px;}}
  </style>
</head><body><div class="page">

  <!-- ══════ HEADER ══════ -->
  <div style="text-align:center;margin-bottom:16px;">
    <div style="font-size:14pt;font-weight:bold;letter-spacing:0.5px;">ACOUSTIC CALCULATION REPORT</div>
    <div style="font-size:10pt;color:#333;margin-top:4px;">AAPL Consultants / DG-SARIA &nbsp;·&nbsp; ${dateStr}</div>
  </div>

  <!-- ══════ 1. EQUIPMENT INFO (2-col label/value) ══════ -->
  ${(() => {
    const gens = (form.generators && form.generators.length > 0) ? form.generators : [g];
    if (gens.length === 1) {
      const gen0 = gens[0];
      return `<table style="width:100%;margin-bottom:12px;">
    <tbody>
      <tr>
        ${TD("<b>Equipment ID</b>",  "width:18%;background:#f2f2f2;")} ${TD(gen0.equipmentId||"-","width:32%;")}
        ${TD("<b>Noise Path</b>",    "width:18%;background:#f2f2f2;")} ${TD(pathLabel||"-","width:32%;")}
      </tr>
      <tr>
        ${TD("<b>Model Number</b>",  "background:#f2f2f2;")} ${TD(gen0.modelNumber||"-")}
        ${TD("<b>Building Ref</b>",  "background:#f2f2f2;")} ${TD(gen0.buildingRef||"-")}
      </tr>
      <tr>
        ${TD("<b>Receiver Location</b>","background:#f2f2f2;")} ${TD(rec.description||"-")}
        ${TD("<b>Rated kVA</b>",     "background:#f2f2f2;")} ${TD(gen0.ratedKva?`${gen0.ratedKva} kVA`:"-")}
      </tr>
      ${project?.name||project?.client ? `<tr>
        ${TD("<b>Project</b>","background:#f2f2f2;")} ${TD(project?.name||"-")}
        ${TD("<b>Client</b>","background:#f2f2f2;")} ${TD(project?.client||"-")}
      </tr>`:""}
    </tbody>
  </table>`;
    } else {
      return `<table style="width:100%;margin-bottom:4px;">
    <tbody>
      <tr>
        ${TD("<b>Noise Path</b>","width:18%;background:#f2f2f2;")} ${TD(pathLabel||"-","width:32%;")}
        ${TD("<b>Receiver Location</b>","width:18%;background:#f2f2f2;")} ${TD(rec.description||"-","width:32%;")}
      </tr>
      ${project?.name||project?.client ? `<tr>
        ${TD("<b>Project</b>","background:#f2f2f2;")} ${TD(project?.name||"-")}
        ${TD("<b>Client</b>","background:#f2f2f2;")} ${TD(project?.client||"-")}
      </tr>`:""}
    </tbody>
  </table>
  ${gens.map((gen0, idx) => `
  <div style="font-size:9pt;font-weight:bold;color:#0E9F8E;margin:8px 0 4px;">${form.equipmentType||"Equipment"} #${idx+1}</div>
  <table style="width:100%;margin-bottom:6px;">
    <tbody>
      <tr>
        ${TD("<b>Equipment ID</b>","width:18%;background:#f2f2f2;")} ${TD(gen0.equipmentId||"-","width:32%;")}
        ${TD("<b>Model Number</b>","width:18%;background:#f2f2f2;")} ${TD(gen0.modelNumber||"-","width:32%;")}
      </tr>
      <tr>
        ${TD("<b>Rated kVA</b>","background:#f2f2f2;")} ${TD(gen0.ratedKva?`${gen0.ratedKva} kVA`:"-")}
        ${TD("<b>Building Ref</b>","background:#f2f2f2;")} ${TD(gen0.buildingRef||"-")}
      </tr>
    </tbody>
  </table>`).join("")}`;
    }
  })()}

  <!-- ══════ 2. SOUND POWER LEVELS ══════ -->
  <div class="sec-title">${(form.generators&&form.generators.length>1)?"Combined Sound Power Level — Logarithmic Sum [10·log₁₀(Σ 10^(SWL/10))]:":"The sound power levels for the equipment unit:"}</div>
  <table style="margin-bottom:6px;">
    <thead><tr>${THC("Band (Hz)","width:20%;")}${BANDS.map(b=>THC(b)).join("")}</tr></thead>
    <tbody>
      ${swlArr.some(v=>v!==0)?`<tr>${TD("Sound Power Level, Lw (dB)","background:#f2f2f2;")}${swlArr.map(v=>TDC(fmtN(v))).join("")}</tr>`:""}
    </tbody>
  </table>
  ${(form.generators&&form.generators.length>1)?`<div class="note" style="color:#059669;">Combined SWL from ${form.generators.length} units using logarithmic addition.</div>`:`${!skipN(g.swl_dba)?`<div class="note">Overall Sound Power Level: <b>${g.swl_dba} dB(A)</b></div>`:""}`}
  ${g.noiseInputType?`<div class="note">Input type: ${g.noiseInputType}${!skipN(g.measurementDistance_m)?` at ${g.measurementDistance_m} m`:""}</div>`:""}

  <!-- ══════ 3. PATH 1 CALCULATION TABLE ══════ -->
  <div class="sec-title" style="margin-top:20px;">Path 1 — ${pathLabel}</div>
  <table style="margin-bottom:6px;">
    <thead>
      <tr>
        ${TH("Parameter","width:24%;")}
        ${isDuctPath||isThroughPath?TH("Dimensions","width:14%;text-align:center;"):""}
        ${BANDS.map(b=>THC(b)).join("")}
      </tr>
    </thead>
    <tbody>
      <!-- SWL -->
      <tr style="background:#f9f9f9;">
        ${TD("<b>Generator Sound Power Level, Lw (dB)</b>")}
        ${isDuctPath||isThroughPath?TDC(g.ratedKva?`${g.ratedKva} kVA`:""):""}
        ${swlArr.map(v=>TDC(`<b>${fmtN(v)}</b>`)).join("")}
      </tr>

      <!-- Per-duct IL rows -->
      ${isDuctPath && ductRows.length ? ductRows.map(dr=>`
      <tr>
        ${TD(`&minus; ${dr.label}`)}
        ${TDC("")}
        ${dr.vals.map(v=>TDC(v!==0?`(${fmtN(Math.abs(v))})`:"-")).join("")}
      </tr>`).join("") : ""}

      <!-- Total Duct IL (if multiple ducts) -->
      ${isDuctPath && ducts.length>1 ? `<tr style="background:#f0f0f0;">
        ${TD("<b>&minus; Total Duct Insertion Loss (dB)</b>")}
        ${TDC("")}
        ${totalDuctILArr.map(v=>TDC(`<b>(${fmtN(Math.abs(v))})</b>`)).join("")}
      </tr>` : ""}

      <!-- ERL -->
      ${isDuctPath && erlArr.some(v=>v!==0) ? `<tr>
        ${TD(`&minus; End Reflection Loss (ERL) [W=${erlW}mm, H=${erlH}mm]`)}
        ${TDC(`${erlW}×${erlH}mm`)}
        ${erlArr.map(v=>TDC(v!==0?`(${fmtN(Math.abs(v))})`:"-")).join("")}
      </tr>` : ""}

      <!-- Distance correction / Propagation -->
      ${distCorrArr.some(v=>v!==0) ? `<tr>
        ${TD(isDuctPath ? "&minus; Distance Correction (1m, Q=4)" : useRoom ? `&minus; Room Effect (Schultz) [L=${room.length_m||"-"}m W=${room.width_m||"-"}m H=${room.height_m||"-"}m d=${room.distance_m||"-"}m]` : `&minus; Distance Effect [r=${de.distance_m||"-"}m, Q=${de.directivity||"-"}]`)}
        ${isDuctPath||isThroughPath?TDC(isDuctPath&&!useRoom?"1m":""):""}
        ${distCorrArr.map(v=>TDC(v!==0?`(${fmtN(Math.abs(v))})`:"-")).join("")}
      </tr>` : ""}

      <!-- Through-path TL -->
      ${hasTL ? `<tr>
        ${TD(`&minus; ${path==="through_wall"?"Wall":path==="through_door"?"Door":"Ceiling"} Transmission Loss`)}
        ${TDC(path==="through_wall"?(tp.wall_stc?`STC ${tp.wall_stc}`:"-"):path==="through_door"?(tp.door_stc?`STC ${tp.door_stc}`:"-"):(tp.ceiling_stc?`STC ${tp.ceiling_stc}`:""))}
        ${tlArr.map(v=>TDC(v!==0?`(${fmtN(Math.abs(v))})`:"-")).join("")}
      </tr>` : ""}

      <!-- RVC Rockwool -->
      ${hasRVC ? `<tr>
        ${TD(`&minus; Room Volume Correction (Rockwool)`)}
        ${isThroughPath||isDuctPath?TDC(`${rw.length_m||"-"}×${rw.width_m||"-"}×${rw.height_m||"-"}m`):""}
        ${rvcBands.map(v=>TDC(v!==0?`(${fmtN(Math.abs(v))})`:"-")).join("")}
      </tr>` : ""}

      <!-- A-Weighting row — only in dB(A) mode -->
      ${showAWeight ? `<tr>
        ${TD("A-Weighting Correction (dB)")}
        ${isDuctPath||isThroughPath?TDC(""):""}
        ${aWeightArr.map(v=>TDC(v>=0?`+${fmtN(v)}`:fmtN(v))).join("")}
      </tr>` : ""}

      <!-- Room/space parameters (informational) -->
      ${useRoom ? `
      <tr style="background:#f5f5f5;">
        ${TD("Room Dimensions (m)")}
        ${isDuctPath||isThroughPath?TDC(""):""}
        ${TDC(`L=${room.length_m||"-"} W=${room.width_m||"-"} H=${room.height_m||"-"}`, "font-size:9pt;")}
        ${BANDS.slice(1).map(()=>TDC("")).join("")}
      </tr>
      <tr style="background:#f5f5f5;">
        ${TD("Distance to Receiver (m)")}
        ${isDuctPath||isThroughPath?TDC(""):""}
        ${TDC(`${room.distance_m||"-"} m`)}
        ${BANDS.slice(1).map(()=>TDC("")).join("")}
      </tr>` : ""}

      <!-- ── Resultant SPL WITHOUT attenuator (BOLD / highlighted) ── -->
      <tr style="background:#fff2cc;">
        ${TD("<b>Resultant SPL at Receiver &ndash; WITHOUT Sound Attenuator (dB)</b>","background:#fff2cc;font-weight:bold;")}
        ${isDuctPath||isThroughPath?TDC("","background:#fff2cc;"):""}
        ${lpWithout.map(v=>TDC(`<b>${fmtN(v)}</b>`,"background:#fff2cc;font-weight:bold;")).join("")}
      </tr>

      <!-- ── dB(A) Logarithmic Addition rows (only in dB(A) mode) ── -->
      ${showAWeight ? `
      <tr style="background:#f2f2f2;">
        ${TD("Lp + A-Weighting per Band &nbsp;<span style='font-size:9pt;font-weight:normal;'>[Lp(i) + A(i)]</span>","background:#f2f2f2;font-weight:bold;")}
        ${isDuctPath||isThroughPath?TDC("","background:#f2f2f2;"):""}
        ${dbaPerBandWithout.map(v=>TDC(fmtN(v),"background:#f2f2f2;")).join("")}
      </tr>
      <tr style="background:#fffacd;">
        ${TD(`<b>Total dB(A) &mdash; Logarithmic Addition</b> <span style='font-size:8.5pt;font-weight:normal;'>[10&middot;log&#8321;&#8320;(&Sigma; 10<sup>(Lp+A)/10</sup>)]</span>`,"background:#fffacd;font-weight:bold;")}
        ${isDuctPath||isThroughPath?TDC("","background:#fffacd;"):""}
        ${BANDS.slice(0,7).map(()=>TDC("","background:#fffacd;")).join("")}
        ${TDC(`<b>${fmtN(dbaWithout)} dB(A)</b>`,"background:#fffacd;font-weight:bold;")}
      </tr>` : ""}
    </tbody>
  </table>

  <!-- ══════ 4. COMBINATION OF PATH RESULTS ══════ -->
  <div class="sec-title" style="margin-top:20px;">Combination of Path Results</div>
  <table style="margin-bottom:6px;">
    <thead>
      <tr>
        ${THC("PATH #","width:6%;")}
        ${TH("Description","width:18%;")}
        ${BANDS.map(b=>THC(b)).join("")}
        ${THC("dB(A)")}
      </tr>
    </thead>
    <tbody>
      <!-- Path 1 row -->
      <tr>
        ${TDC("1")}
        ${TD(pathLabel)}
        ${lpWithout.map(v=>TDC(fmtN(v))).join("")}
        ${TDC(fmtN(dbaWithout))}
      </tr>
      <!-- Total Lp at receiver -->
      <tr style="background:#f2f2f2;">
        ${TDC("")}
        ${TD("<b>Total Lp at Receiver Location (dB)</b>","font-weight:bold;")}
        ${lpWithout.map(v=>TDC(`<b>${fmtN(v)}</b>`,"font-weight:bold;")).join("")}
        ${TDC(`<b>${fmtN(dbaWithout)}</b>`,"font-weight:bold;")}
      </tr>
      <!-- Required noise level -->
      <tr style="background:#f2f2f2;">
        ${TDC("")}
        ${TD(`<b>${reqLevelLabel}</b>`,"font-weight:bold;")}
        ${BANDS.map(()=>TDC("")).join("")}
        ${TDC(`<b>${reqLevelVal}</b>`,"font-weight:bold;")}
      </tr>
      <!-- Additional dB reduction required (yellow) -->
      <tr style="background:#ffff00;">
        ${TDC("")}
        ${TD("<b>Additional dB Reduction Required</b>","font-weight:bold;background:#ffff00;")}
        ${BANDS.map(()=>TDC("","background:#ffff00;")).join("")}
        ${TDC(`<b>${additionalReductionWithout>0?fmtN(additionalReductionWithout):"0.0"}</b>`,"font-weight:bold;background:#ffff00;")}
      </tr>
      <!-- Calculated noise level WITHOUT attenuator (RED) -->
      <tr style="background:#ffe0e0;">
        ${TDC("")}
        ${TD("<b>Calculated Noise Level Without Sound Attenuator (dB(A))</b>","font-weight:bold;color:#cc0000;background:#ffe0e0;")}
        ${BANDS.map(()=>TDC("","background:#ffe0e0;")).join("")}
        ${TDC(`<b style="color:#cc0000;">${fmtN(dbaWithout)}</b>`,"font-weight:bold;background:#ffe0e0;")}
      </tr>
    </tbody>
  </table>

  <!-- ══════ 5. ATTENUATOR (LAST) ══════ -->
  ${hasAtt ? `
  <div class="sec-title" style="margin-top:20px;">Additional Measure: Adding Sound Attenuator</div>
  <table style="margin-bottom:6px;">
    <thead>
      <tr>
        <th style="border:1px solid #999;padding:3px 6px;background:#d9d9d9;font-weight:bold;width:22%;">Attenuator Details</th>
        <th style="border:1px solid #999;padding:3px 6px;background:#d9d9d9;font-weight:bold;width:16%;">Value</th>
        ${BANDS.map(b=>`<th style="border:1px solid #999;padding:3px 6px;background:#d9d9d9;font-weight:bold;text-align:center;">${b}</th>`).join("")}
      </tr>
    </thead>
    <tbody>
      <tr>
        <td style="border:1px solid #999;padding:3px 6px;">Attenuator Model</td>
        <td style="border:1px solid #999;padding:3px 6px;">${att.model||"-"}</td>
        ${attILArr.map(v=>`<td style="border:1px solid #999;padding:3px 6px;text-align:center;">${fmtN(v)}</td>`).join("")}
      </tr>
      <tr>
        <td style="border:1px solid #999;padding:3px 6px;">Dimensions (W &times; H &times; L)</td>
        <td style="border:1px solid #999;padding:3px 6px;">${(!skipN(att.width_mm)||!skipN(att.height_mm))?`${att.width_mm||"-"}&times;${att.height_mm||"-"}mm L=${att.length_mm||"-"}mm`:"-"}</td>
        ${BANDS.map(()=>`<td style="border:1px solid #999;padding:3px 6px;"></td>`).join("")}
      </tr>
      <tr>
        <td style="border:1px solid #999;padding:3px 6px;">Pressure Drop</td>
        <td style="border:1px solid #999;padding:3px 6px;">${!skipN(att.pressureDrop_pa)?`${att.pressureDrop_pa} Pa`:"-"}</td>
        ${BANDS.map(()=>`<td style="border:1px solid #999;padding:3px 6px;"></td>`).join("")}
      </tr>
      <!-- Total Lp after attenuation -->
      <tr style="background:#f2f2f2;">
        <td colspan="2" style="border:1px solid #999;padding:3px 6px;font-weight:bold;background:#f2f2f2;"><b>Total Lp at Receiver After Attenuation (dB)</b></td>
        ${lpWith.map(v=>`<td style="border:1px solid #999;padding:3px 6px;text-align:center;font-weight:bold;background:#f2f2f2;"><b>${fmtN(v)}</b></td>`).join("")}
      </tr>
      <!-- dB(A) logarithmic rows WITH attenuator (only in dB(A) mode) -->
      ${showAWeight ? `
      <tr style="background:#f2f2f2;">
        <td colspan="2" style="border:1px solid #999;padding:3px 6px;font-weight:bold;background:#f2f2f2;">Lp + A-Weighting per Band (with attenuator) &nbsp;<span style="font-size:9pt;font-weight:normal;">[Lp(i) + A(i)]</span></td>
        ${dbaPerBandWith.map(v=>`<td style="border:1px solid #999;padding:3px 6px;text-align:center;background:#f2f2f2;">${fmtN(v)}</td>`).join("")}
      </tr>
      <tr style="background:#fffacd;">
        <td colspan="2" style="border:1px solid #999;padding:3px 6px;font-weight:bold;background:#fffacd;"><b>Total dB(A) WITH Attenuator &mdash; Logarithmic Addition</b> <span style="font-size:8.5pt;font-weight:normal;">[10&middot;log&#8321;&#8320;(&Sigma; 10<sup>(Lp+A)/10</sup>)]</span></td>
        ${BANDS.slice(0,7).map(()=>`<td style="border:1px solid #999;padding:3px 6px;background:#fffacd;"></td>`).join("")}
        <td style="border:1px solid #999;padding:3px 6px;text-align:center;font-weight:bold;background:#fffacd;"><b>${fmtN(dbaWith)} dB(A)</b></td>
      </tr>` : ""}
      <!-- Required noise level (repeated) -->
      <tr style="background:#f2f2f2;">
        <td colspan="2" style="border:1px solid #999;padding:3px 6px;font-weight:bold;background:#f2f2f2;"><b>${reqLevelLabel}</b></td>
        ${BANDS.slice(0,7).map(()=>`<td style="border:1px solid #999;padding:3px 6px;background:#f2f2f2;"></td>`).join("")}
        <td style="border:1px solid #999;padding:3px 6px;text-align:center;font-weight:bold;background:#f2f2f2;"><b>${reqLevelVal}</b></td>
      </tr>
      <!-- Additional dB reduction still required after attenuator (yellow) -->
      <tr style="background:#ffff00;">
        <td colspan="2" style="border:1px solid #999;padding:3px 6px;font-weight:bold;background:#ffff00;"><b>Additional dB Reduction Still Required</b></td>
        ${BANDS.slice(0,7).map(()=>`<td style="border:1px solid #999;padding:3px 6px;background:#ffff00;"></td>`).join("")}
        <td style="border:1px solid #999;padding:3px 6px;text-align:center;font-weight:bold;background:#ffff00;"><b>${additionalReductionWith>0?fmtN(additionalReductionWith):"0.0"}</b></td>
      </tr>
      <!-- Calculated noise level WITH attenuator (GREEN) -->
      <tr style="background:#d9f7d9;">
        <td colspan="2" style="border:1px solid #999;padding:3px 6px;font-weight:bold;color:#006600;background:#d9f7d9;"><b>Calculated Noise Level WITH Sound Attenuator (dB(A))</b></td>
        ${BANDS.slice(0,7).map(()=>`<td style="border:1px solid #999;padding:3px 6px;background:#d9f7d9;"></td>`).join("")}
        <td style="border:1px solid #999;padding:3px 6px;text-align:center;font-weight:bold;color:#006600;background:#d9f7d9;"><b>${fmtN(dbaWith)}</b></td>
      </tr>
    </tbody>
  </table>
  ` : ""}

  <!-- ══════ NC / NR RESULT ══════ -->
  ${ncSection ? `
  <div class="sec-title" style="margin-top:18px;">${ncSection.title}</div>
  <table style="margin-bottom:4px;">
    <thead><tr>${THC("Parameter")}${BANDS.map(b=>THC(b)).join("")}</tr></thead>
    <tbody>${(ncSection.rows||[]).filter(r=>r).map((r,ri)=>{
      const [lbl,...vals]=r;
      const isY = lbl&&(lbl.includes("Reduction")||lbl.includes("Additional"));
      const bg = ri===0?"#f9f9f9":isY?"#ffff00":"#fff";
      return `<tr style="background:${bg};">${TD(lbl,"font-weight:"+(ri===0||isY?"bold":"normal")+";")}${vals.map(v=>TDC(v??"-")).join("")}</tr>`;
    }).join("")}</tbody>
  </table>
  ${ncSection.badge?`<div style="padding:5px 10px;font-weight:bold;font-size:10pt;margin:4px 0;border:1px solid #ccc;">${ncSection.badge}</div>`:""}
  ` : ""}

  ${nrSection ? `
  <div class="sec-title" style="margin-top:18px;">${nrSection.title}</div>
  <table style="margin-bottom:4px;">
    <thead><tr>${THC("Parameter")}${BANDS.map(b=>THC(b)).join("")}</tr></thead>
    <tbody>${(nrSection.rows||[]).filter(r=>r).map((r,ri)=>{
      const [lbl,...vals]=r;
      const isY=lbl&&(lbl.includes("Reduction")||lbl.includes("Additional"));
      const bg=ri===0?"#f9f9f9":isY?"#ffff00":"#fff";
      return `<tr style="background:${bg};">${TD(lbl,"font-weight:"+(ri===0||isY?"bold":"normal")+";")}${vals.map(v=>TDC(v??"-")).join("")}</tr>`;
    }).join("")}</tbody>
  </table>
  ${nrSection.badge?`<div style="padding:5px 10px;font-weight:bold;font-size:10pt;margin:4px 0;border:1px solid #ccc;">${nrSection.badge}</div>`:""}
  ` : ""}

  <!-- ══════ FOOTER ══════ -->
  <div style="margin-top:28px;padding-top:8px;border-top:1px solid #ccc;font-size:9pt;color:#666;text-align:center;">
    Generated by DG-SARIA Acoustic Calculator &nbsp;·&nbsp; AAPL Consultants &nbsp;·&nbsp; ${dateStr}
  </div>

</div></body></html>`;
}

async function downloadPDF(form, liveLp, project) {
  // Print the exact same HTML as the preview via a hidden iframe → browser PDF dialog
  const html = buildHTMLReport(form, liveLp, project);
  // Inject @page print settings so it prints as A4
  const printHtml = html.replace(
    "</style>",
    `@page { size: A4; margin: 12mm 10mm; }
     @media print {
       body { background: #fff !important; }
       .page { max-width: 100% !important; padding: 0 !important; }
       table { page-break-inside: avoid; }
       tr { page-break-inside: avoid; }
       .sec-title { page-break-after: avoid; }
     }</style>`
  );

  // Use Blob URL instead of srcdoc — avoids iframe sandbox script restrictions
  // that React dev server applies to srcdoc iframes
  const blob = new Blob([printHtml], { type: "text/html;charset=utf-8" });
  const blobUrl = URL.createObjectURL(blob);

  const iframe = document.createElement("iframe");
  iframe.style.cssText = "position:fixed;left:-9999px;top:-9999px;width:210mm;height:297mm;border:none;visibility:hidden;";
  document.body.appendChild(iframe);

  await new Promise(resolve => {
    iframe.onload = resolve;
    iframe.src = blobUrl;          // src (blob:) not srcdoc — no sandbox restrictions
  });

  // Short delay for fonts/layout to settle
  await new Promise(r => setTimeout(r, 500));

  try {
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
  } catch(e) {
    // Fallback: open in new tab so user can Ctrl+P manually
    window.open(blobUrl, "_blank");
  }

  // Clean up blob URL and iframe after print dialog closes
  setTimeout(() => {
    try { document.body.removeChild(iframe); } catch(_) {}
    URL.revokeObjectURL(blobUrl);
  }, 5000);
}

async function _downloadPDF_jspdf_unused(form, liveLp, project) {
  const { default: jsPDF } = await import("jspdf");
  const { default: autoTable } = await import("jspdf-autotable");
  const doc = new jsPDF({ orientation:"portrait", unit:"mm", format:"a4" });
  const pw = doc.internal.pageSize.getWidth();
  const margin = 15;
  let y = margin;

  const addPage = () => { doc.addPage(); y = margin; };
  const checkY = (needed=20) => { if (y + needed > doc.internal.pageSize.getHeight()-15) addPage(); };

  // ── Header ──
  doc.setFillColor(14,159,142);
  doc.rect(0,0,pw,28,"F");
  doc.setTextColor(255,255,255);
  doc.setFont("helvetica","bold");
  doc.setFontSize(15);
  doc.text("DG Acoustic Calculation Report",margin,12);
  doc.setFontSize(9);
  doc.setFont("helvetica","normal");
  doc.text("AAPL Consultants  |  DG-SARIA",margin,20);
  doc.text(`Generated: ${new Date().toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"})}`,pw-margin,20,{align:"right"});
  y = 36;

  // ── Project Info ──
  doc.setTextColor(15,23,42);
  doc.setFont("helvetica","bold");
  doc.setFontSize(10);
  doc.text("Project Information",margin,y); y+=6;
  doc.setDrawColor(14,159,142); doc.setLineWidth(0.4);
  doc.line(margin,y,pw-margin,y); y+=5;

  const projRows = [
    ["Project Name", project?.projectName||"—"],
    ["Client / Owner", project?.clientName||"—"],
    ["Contractor", project?.contractorName||"—"],
    ["Location", project?.location||"—"],
    ["Prepared By", project?.preparedBy||"—"],
    ["Checked By", project?.checkedBy||"—"],
    ["Revision", project?.revision||"00"],
    ["Date", project?.date || new Date().toLocaleDateString("en-GB")],
  ];
  autoTable(doc,{
    startY:y, margin:{left:margin,right:margin},
    head:[["Field","Details"]],
    body: projRows,
    styles:{fontSize:8.5,cellPadding:2.5},
    headStyles:{fillColor:[14,159,142],textColor:255,fontStyle:"bold"},
    columnStyles:{0:{fontStyle:"bold",cellWidth:50},1:{cellWidth:"auto"}},
    theme:"grid",
  });
  y = doc.lastAutoTable.finalY + 8;

  // ── Equipment / Generator ──
  checkY(30);
  doc.setFont("helvetica","bold"); doc.setFontSize(10); doc.setTextColor(15,23,42);
  doc.text("Equipment Details",margin,y); y+=6;
  doc.setDrawColor(14,159,142); doc.line(margin,y,pw-margin,y); y+=5;
  const pdfGens = (form.generators && form.generators.length > 0) ? form.generators : [form.generator];
  pdfGens.forEach((gen, idx) => {
    if (pdfGens.length > 1) {
      checkY(8);
      doc.setFont("helvetica","italic"); doc.setFontSize(8.5); doc.setTextColor(14,159,142);
      doc.text(`${form.equipmentType||"Equipment"} #${idx+1}`,margin,y); y+=6; doc.setTextColor(15,23,42);
    }
    const eqRows = [
      ["Equipment ID", gen.equipmentId||"—"],
      ["Model Number", gen.modelNumber||"—"],
      ["Rated kVA", gen.ratedKva||"—"],
      ["Building Ref", gen.buildingRef||"—"],
      ["Overall SWL", `${gen.swl_dba||"—"} dB(A)`],
      ["Noise Input Type", gen.noiseInputType||"—"],
      ...(idx===0 ? [
        ["Noise Path", NOISE_PATH_LABEL[form.noisePath]||form.noisePath],
        ["Receiver Description", form.receiver.description||"—"],
        ["Noise Criterion", form.receiver.ncNrChoice],
        ["Required Level",
          form.receiver.ncNrChoice==="NC" ? `NC ${form.receiver.requiredNC}` :
          form.receiver.ncNrChoice==="NR" ? `NR ${form.receiver.requiredNR}` :
          `${form.receiver.required_dba} dB(A)`],
      ] : []),
    ];
    autoTable(doc,{
      startY:y, margin:{left:margin,right:margin},
      head:[["Parameter","Value"]],
      body:eqRows,
      styles:{fontSize:8.5,cellPadding:2.5},
      headStyles:{fillColor:[14,159,142],textColor:255,fontStyle:"bold"},
      columnStyles:{0:{fontStyle:"bold",cellWidth:70}},
      theme:"grid",
    });
    y = doc.lastAutoTable.finalY + 6;
  });
  y += 2;

  // ── SWL per band (combined if multiple equipment) ──
  checkY(30);
  doc.setFont("helvetica","bold"); doc.setFontSize(10);
  const pdfCombSWL = combineEquipmentSWL(pdfGens);
  doc.text(pdfGens.length>1?"Combined SWL per Octave Band — Logarithmic Sum":"Sound Power Level (SWL) per Octave Band",margin,y); y+=6;
  doc.setDrawColor(14,159,142); doc.line(margin,y,pw-margin,y); y+=5;
  autoTable(doc,{
    startY:y, margin:{left:margin,right:margin},
    head:[["Band (Hz)",...BANDS.map(String)]],
    body:[["SWL (dB)",...BAND_KEYS.map(k=>fmt2(Number(pdfCombSWL[k])||0))]],
    styles:{fontSize:8,cellPadding:2,halign:"center"},
    headStyles:{fillColor:[71,85,105],textColor:255,fontStyle:"bold"},
    theme:"grid",
  });
  y = doc.lastAutoTable.finalY + 8;

  // ── Duct details (if duct path) ──
  const isDuctPath = ["exhaust","intake"].includes(form.noisePath);
  if (isDuctPath && form.ducts?.length) {
    checkY(30);
    doc.setFont("helvetica","bold"); doc.setFontSize(10);
    doc.text("Duct Details",margin,y); y+=6;
    doc.setDrawColor(14,159,142); doc.line(margin,y,pw-margin,y); y+=5;
    form.ducts.forEach((d,idx) => {
      checkY(20);
      autoTable(doc,{
        startY:y, margin:{left:margin,right:margin},
        head:[[`Duct ${idx+1}: ${d.label||""}  |  ${d.lining==="lined"?"Lined":"Unlined"}  |  Elbows: ${d.elbows||0}`]],
        body:[
          ["Width (mm)", d.width_mm||0, "Height (mm)", d.height_mm||0],
          ["Length (m)", d.length_m||0, "Lining Thickness (in)", d.liningThickness_in||0],
        ],
        styles:{fontSize:8,cellPadding:2},
        headStyles:{fillColor:[100,116,139],textColor:255,fontStyle:"bold"},
        theme:"grid",
      });
      y = doc.lastAutoTable.finalY + 4;
    });
    y += 4;
  }

  // ── Through-path TL ──
  if (!isDuctPath) {
    checkY(25);
    doc.setFont("helvetica","bold"); doc.setFontSize(10);
    doc.text("Transmission Loss Details",margin,y); y+=6;
    doc.setDrawColor(14,159,142); doc.line(margin,y,pw-margin,y); y+=5;
    const tp = form.throughPath||{};
    const tlRows = [];
    if (form.noisePath==="through_wall") tlRows.push(["Wall Construction",tp.wall_label||"—"],["Wall STC",tp.wall_stc||"—"]);
    if (form.noisePath==="through_door") tlRows.push(["Door Construction",tp.door_label||"—"],["Door STC",tp.door_stc||"—"]);
    if (["through_ceiling_above","through_ceiling_below"].includes(form.noisePath)) {
      tlRows.push(["Ceiling Construction",tp.ceiling_label||"—"],["Ceiling STC",tp.ceiling_stc||"—"]);
    }
    autoTable(doc,{
      startY:y, margin:{left:margin,right:margin},
      head:[["Parameter","Value"]],
      body:tlRows,
      styles:{fontSize:8.5,cellPadding:2.5},
      headStyles:{fillColor:[14,159,142],textColor:255,fontStyle:"bold"},
      columnStyles:{0:{fontStyle:"bold",cellWidth:70}},
      theme:"grid",
    });
    y = doc.lastAutoTable.finalY + 8;

    // Per-band TL for ceiling
    if (["through_ceiling_above","through_ceiling_below"].includes(form.noisePath) && tp.ceiling_bands) {
      checkY(20);
      autoTable(doc,{
        startY:y, margin:{left:margin,right:margin},
        head:[["Band (Hz)",...BANDS.map(String)]],
        body:[["TL (dB)",...BAND_KEYS.map(k=>fmt2(Number(tp.ceiling_bands?.[k])||0))]],
        styles:{fontSize:8,cellPadding:2,halign:"center"},
        headStyles:{fillColor:[71,85,105],textColor:255,fontStyle:"bold"},
        theme:"grid",
      });
      y = doc.lastAutoTable.finalY + 8;
    }
  }

  // ── Attenuator ──
  if (!["through_wall","through_door","through_ceiling_above","through_ceiling_below"].includes(form.noisePath)) {
    const attILVals = BAND_KEYS.map(k=>Number(form.attenuator.il?.[k])||0);
    if (form.attenuator.model || attILVals.some(v=>v>0)) {
      checkY(30);
      doc.setFont("helvetica","bold"); doc.setFontSize(10);
      doc.text("Attenuator / Acoustic Louver",margin,y); y+=6;
      doc.setDrawColor(14,159,142); doc.line(margin,y,pw-margin,y); y+=5;
      autoTable(doc,{
        startY:y, margin:{left:margin,right:margin},
        head:[["Model","Width (mm)","Height (mm)","Length (mm)","Pressure Drop (Pa)"]],
        body:[[form.attenuator.model||"—",form.attenuator.width_mm||0,form.attenuator.height_mm||0,form.attenuator.length_mm||0,form.attenuator.pressureDrop_pa||0]],
        styles:{fontSize:8,cellPadding:2,halign:"center"},
        headStyles:{fillColor:[14,159,142],textColor:255,fontStyle:"bold"},
        theme:"grid",
      });
      y = doc.lastAutoTable.finalY + 4;
      autoTable(doc,{
        startY:y, margin:{left:margin,right:margin},
        head:[["Band (Hz)",...BANDS.map(String)]],
        body:[["Insertion Loss (dB)",...attILVals.map(v=>fmt2(v))]],
        styles:{fontSize:8,cellPadding:2,halign:"center"},
        headStyles:{fillColor:[71,85,105],textColor:255,fontStyle:"bold"},
        theme:"grid",
      });
      y = doc.lastAutoTable.finalY + 8;
    }
  }

  // ── Rockwool (through paths) ──
  if (["through_wall","through_ceiling_above"].includes(form.noisePath)) {
    const rw = form.rockwool||{};
    const rvcArr = calcRockwoolRVC(rw.length_m,rw.width_m,rw.height_m,rw.alpha||{});
    checkY(30);
    doc.setFont("helvetica","bold"); doc.setFontSize(10);
    doc.text("Rockwool Insulation Loss",margin,y); y+=6;
    doc.setDrawColor(14,159,142); doc.line(margin,y,pw-margin,y); y+=5;
    autoTable(doc,{
      startY:y, margin:{left:margin,right:margin},
      head:[["Parameter","Value"]],
      body:[
        ["Rockwool Type",rw.type||"—"],
        ["Room Length (m)",rw.length_m||0],
        ["Room Width (m)",rw.width_m||0],
        ["Room Height (m)",rw.height_m||0],
      ],
      styles:{fontSize:8.5,cellPadding:2.5},
      headStyles:{fillColor:[245,158,11],textColor:255,fontStyle:"bold"},
      columnStyles:{0:{fontStyle:"bold",cellWidth:70}},
      theme:"grid",
    });
    y = doc.lastAutoTable.finalY + 4;
    const alpha = rw.alpha||{};
    autoTable(doc,{
      startY:y, margin:{left:margin,right:margin},
      head:[["Band (Hz)",...BANDS.map(String)]],
      body:[
        ["Absorption Coeff (αs)",...BAND_KEYS.map(k=>alpha[k]||0)],
        ["Room Vol Correction (dB)",...(rvcArr||BAND_KEYS.map(()=>0)).map(v=>fmt2(v))],
      ],
      styles:{fontSize:8,cellPadding:2,halign:"center"},
      headStyles:{fillColor:[245,158,11],textColor:255,fontStyle:"bold"},
      theme:"grid",
    });
    y = doc.lastAutoTable.finalY + 8;
  }

  // ── Receiver Lp per band ──
  checkY(25);
  doc.setFont("helvetica","bold"); doc.setFontSize(10);
  doc.text("Total Lp at Receiver per Octave Band",margin,y); y+=6;
  doc.setDrawColor(14,159,142); doc.line(margin,y,pw-margin,y); y+=5;
  const { actualVals, treatedVals, hasTreatment, ncSection, nrSection, dbaSection } = buildReportSections(form, liveLp);
  autoTable(doc,{
    startY:y, margin:{left:margin,right:margin},
    head:[["Band (Hz)",...BANDS.map(String)]],
    body:[["Lp (dB)",...actualVals.map(v=>fmt2(v))]],
    styles:{fontSize:8,cellPadding:2,halign:"center"},
    headStyles:{fillColor:[14,159,142],textColor:255,fontStyle:"bold"},
    theme:"grid",
  });
  y = doc.lastAutoTable.finalY + 8;

  // ── Summary tables ──
  const renderSection = (sec) => {
    if (!sec) return;
    checkY(35);
    doc.setFont("helvetica","bold"); doc.setFontSize(10);
    doc.text(sec.title,margin,y); y+=6;
    doc.setDrawColor(14,159,142); doc.line(margin,y,pw-margin,y); y+=5;
    autoTable(doc,{
      startY:y, margin:{left:margin,right:margin},
      head:[sec.bandHeader],
      body:sec.rows,
      styles:{fontSize:7.5,cellPadding:2,halign:"center"},
      headStyles:{fillColor:[71,85,105],textColor:255,fontStyle:"bold"},
      columnStyles:{0:{halign:"left",cellWidth:52,fontStyle:"bold"}},
      theme:"grid",
    });
    y = doc.lastAutoTable.finalY + 4;
    if (sec.badge) {
      checkY(8);
      doc.setFont("helvetica","italic"); doc.setFontSize(8.5); doc.setTextColor(71,85,105);
      doc.text(sec.badge,margin,y); y+=8;
    }
    if (sec.treatment) {
      checkY(35);
      doc.setFont("helvetica","bold"); doc.setFontSize(10); doc.setTextColor(29,78,216);
      doc.text(sec.treatment.title,margin,y); y+=6;
      doc.setDrawColor(29,78,216); doc.line(margin,y,pw-margin,y); y+=5;
      autoTable(doc,{
        startY:y, margin:{left:margin,right:margin},
        head:[sec.bandHeader],
        body:sec.treatment.rows,
        styles:{fontSize:7.5,cellPadding:2,halign:"center"},
        headStyles:{fillColor:[29,78,216],textColor:255,fontStyle:"bold"},
        columnStyles:{0:{halign:"left",cellWidth:52,fontStyle:"bold"}},
        theme:"grid",
      });
      y = doc.lastAutoTable.finalY + 4;
      if (sec.treatment.badge) {
        checkY(8);
        doc.setFont("helvetica","italic"); doc.setFontSize(8.5); doc.setTextColor(29,78,216);
        doc.text(sec.treatment.badge,margin,y); y+=8;
      }
    }
    doc.setTextColor(15,23,42);
  };

  renderSection(ncSection);
  renderSection(nrSection);
  renderSection(dbaSection);

  // ── Footer on every page ──
  const pageCount = doc.internal.getNumberOfPages();
  for (let i=1;i<=pageCount;i++) {
    doc.setPage(i);
    doc.setFont("helvetica","normal"); doc.setFontSize(7.5); doc.setTextColor(148,163,184);
    doc.text(`AAPL Consultants  |  DG-SARIA Acoustic Report  |  Rev ${project?.revision||"00"}  |  Page ${i} of ${pageCount}`,pw/2,doc.internal.pageSize.getHeight()-8,{align:"center"});
  }

  doc.save(`DG_Acoustic_Report_${(project?.projectName||"Report").replace(/\s+/g,"_")}_Rev${project?.revision||"00"}.pdf`);
}

async function downloadWord(form, liveLp, project) {
  const { Document, Packer, Paragraph, Table, TableRow, TableCell, TextRun, HeadingLevel, AlignmentType, BorderStyle, WidthType, ShadingType } = await import("docx");

  const hdrRun = (text) => new TextRun({ text, bold:true, color:"FFFFFF", size:22, font:"Calibri" });
  const boldRun = (text) => new TextRun({ text, bold:true, size:20, font:"Calibri" });
  const normalRun = (text) => new TextRun({ text, size:20, font:"Calibri" });
  const heading = (text,level=2) => new Paragraph({ text, heading: level===1?HeadingLevel.HEADING_1:HeadingLevel.HEADING_2, spacing:{before:200,after:100} });
  const spacer = () => new Paragraph({ text:"", spacing:{before:60,after:60} });

  const tealShade = { type:ShadingType.SOLID, color:"0E9F8E", fill:"0E9F8E" };
  const grayShade = { type:ShadingType.SOLID, color:"475569", fill:"475569" };
  const blueShade = { type:ShadingType.SOLID, color:"1D4ED8", fill:"1D4ED8" };
  const lightShade = (color) => ({ type:ShadingType.SOLID, color, fill:color });

  const mkCell = (text, opts={}) => new TableCell({
    children:[new Paragraph({ children:[new TextRun({ text:String(text), bold:opts.bold||false, color:opts.color||"000000", size:18, font:"Calibri" })], alignment:opts.center?AlignmentType.CENTER:AlignmentType.LEFT })],
    shading: opts.shading||undefined,
    borders: { top:{style:BorderStyle.SINGLE,size:1,color:"E2E8F0"}, bottom:{style:BorderStyle.SINGLE,size:1,color:"E2E8F0"}, left:{style:BorderStyle.SINGLE,size:1,color:"E2E8F0"}, right:{style:BorderStyle.SINGLE,size:1,color:"E2E8F0"} },
    width: opts.width ? {size:opts.width,type:WidthType.DXA} : undefined,
  });

  const mkHdrCell = (text, shading) => mkCell(text, {bold:true, color:"FFFFFF", shading, center:true});

  const infoTable = (rows, headerShading) => new Table({
    width:{size:100,type:WidthType.PERCENTAGE},
    rows: rows.map((r,i) => new TableRow({
      children: r.map((c,ci) => mkCell(c, i===0?{bold:true,color:"FFFFFF",shading:headerShading,center:true}:(ci===0?{bold:true}:{center:true})))
    }))
  });

  const bandTable = (headerRow, dataRows, headerShading) => new Table({
    width:{size:100,type:WidthType.PERCENTAGE},
    rows:[
      new TableRow({ children: headerRow.map(h=>mkHdrCell(h,headerShading)) }),
      ...dataRows.map(row => new TableRow({ children: row.map((c,ci)=>mkCell(c,ci===0?{bold:true}:{center:true})) })),
    ]
  });

  const { actualVals, treatedVals, hasTreatment, ncSection, nrSection, dbaSection } = buildReportSections(form, liveLp);

  const isDuctPath = ["exhaust","intake"].includes(form.noisePath);
  const attILVals = BAND_KEYS.map(k=>Number(form.attenuator.il?.[k])||0);
  const rw = form.rockwool||{};
  const rvcArr = calcRockwoolRVC(rw.length_m,rw.width_m,rw.height_m,rw.alpha||{});

  const sectionBlocks = (sec) => {
    if (!sec) return [];
    const blocks = [
      spacer(),
      heading(sec.title,2),
      bandTable(sec.bandHeader, sec.rows, grayShade),
    ];
    if (sec.badge) blocks.push(new Paragraph({ children:[new TextRun({text:sec.badge,italics:true,size:18,font:"Calibri",color:"475569"})], spacing:{before:80,after:80} }));
    if (sec.treatment) {
      blocks.push(spacer(), heading(sec.treatment.title,2));
      blocks.push(bandTable(sec.bandHeader, sec.treatment.rows, blueShade));
      if (sec.treatment.badge) blocks.push(new Paragraph({ children:[new TextRun({text:sec.treatment.badge,italics:true,size:18,font:"Calibri",color:"1D4ED8"})], spacing:{before:80,after:80} }));
    }
    return blocks;
  };

  const children = [
    // Title
    new Paragraph({ children:[new TextRun({text:"DG Acoustic Calculation Report",bold:true,size:32,font:"Calibri",color:"0E9F8E"})], alignment:AlignmentType.CENTER, spacing:{before:0,after:200} }),
    new Paragraph({ children:[new TextRun({text:"AAPL Consultants  |  DG-SARIA",size:20,font:"Calibri",color:"475569"})], alignment:AlignmentType.CENTER, spacing:{before:0,after:400} }),

    // Project info
    heading("Project Information",2),
    infoTable([
      ["Field","Details"],
      ["Project Name", project?.projectName||"—"],
      ["Client / Owner", project?.clientName||"—"],
      ["Contractor", project?.contractorName||"—"],
      ["Location", project?.location||"—"],
      ["Prepared By", project?.preparedBy||"—"],
      ["Checked By", project?.checkedBy||"—"],
      ["Revision", project?.revision||"00"],
      ["Date", project?.date || new Date().toLocaleDateString("en-GB")],
    ], tealShade),
    spacer(),

    // Equipment — list all equipment entries
    heading("Equipment Details",2),
    ...((form.generators && form.generators.length > 0 ? form.generators : [form.generator]).flatMap((gen, idx) => [
      new Paragraph({ children:[boldRun(`${form.equipmentType||"Equipment"} #${idx+1}`)], spacing:{before:idx===0?0:120,after:60} }),
      infoTable([
        ["Parameter","Value"],
        ["Equipment ID", gen.equipmentId||"—"],
        ["Model Number", gen.modelNumber||"—"],
        ["Rated kVA", String(gen.ratedKva||"—")],
        ["Building Ref", gen.buildingRef||"—"],
        ["Overall SWL", `${gen.swl_dba||"—"} dB(A)`],
        ["Noise Input Type", gen.noiseInputType||"—"],
      ], tealShade),
      spacer(),
    ])),
    infoTable([
      ["Parameter","Value"],
      ["Noise Path", NOISE_PATH_LABEL[form.noisePath]||form.noisePath],
      ["Receiver Description", form.receiver.description||"—"],
      ["Noise Criterion", form.receiver.ncNrChoice],
      ["Required Level", form.receiver.ncNrChoice==="NC"?`NC ${form.receiver.requiredNC}`:form.receiver.ncNrChoice==="NR"?`NR ${form.receiver.requiredNR}`:`${form.receiver.required_dba} dB(A)`],
    ], tealShade),
    spacer(),

    // SWL per band — combined (logarithmic sum if multiple equipment)
    heading((form.generators&&form.generators.length>1)?"Combined SWL per Octave Band — Logarithmic Sum [10·log₁₀(Σ 10^(SWL/10))]":"Sound Power Level (SWL) per Octave Band",2),
    (() => {
      const combinedSWLw = (form.generators && form.generators.length > 0) ? combineEquipmentSWL(form.generators) : form.generator.swl;
      return bandTable(["Band (Hz)",...BANDS.map(String)],[["SWL (dB)",...BAND_KEYS.map(k=>fmt2(Number(combinedSWLw[k])||0))]],grayShade);
    })(),
    spacer(),

    // Ducts
    ...(isDuctPath && form.ducts?.length ? [
      heading("Duct Details",2),
      ...form.ducts.flatMap((d,idx)=>[
        new Paragraph({ children:[boldRun(`Duct ${idx+1}: ${d.label||""} — ${d.lining==="lined"?"Lined":"Unlined"} — Elbows: ${d.elbows||0}`)], spacing:{before:100,after:60} }),
        infoTable([
          ["Parameter","Value","Parameter","Value"],
          ["Width (mm)",String(d.width_mm||0),"Height (mm)",String(d.height_mm||0)],
          ["Length (m)",String(d.length_m||0),"Lining Thickness (in)",String(d.liningThickness_in||0)],
        ], grayShade),
        spacer(),
      ]),
    ] : []),

    // Through-path
    ...(!isDuctPath ? [
      heading("Transmission Loss Details",2),
      infoTable([
        ["Parameter","Value"],
        ...(form.noisePath==="through_wall"?[["Wall Construction",form.throughPath?.wall_label||"—"],["Wall STC",String(form.throughPath?.wall_stc||"—")]]:
           form.noisePath==="through_door"?[["Door Construction",form.throughPath?.door_label||"—"],["Door STC",String(form.throughPath?.door_stc||"—")]]:
           [["Ceiling Construction",form.throughPath?.ceiling_label||"—"],["Ceiling STC",String(form.throughPath?.ceiling_stc||"—")]]),
      ], tealShade),
      spacer(),
      ...(["through_ceiling_above","through_ceiling_below"].includes(form.noisePath)&&form.throughPath?.ceiling_bands?[
        bandTable(["Band (Hz)",...BANDS.map(String)],[["TL (dB)",...BAND_KEYS.map(k=>fmt2(Number(form.throughPath.ceiling_bands?.[k])||0))]],grayShade),
        spacer(),
      ]:[]),
    ] : []),

    // Attenuator
    ...(!["through_wall","through_door","through_ceiling_above","through_ceiling_below"].includes(form.noisePath)&&(form.attenuator.model||attILVals.some(v=>v>0)) ? [
      heading("Attenuator / Acoustic Louver",2),
      infoTable([
        ["Model","Width (mm)","Height (mm)","Length (mm)","Pressure Drop (Pa)"],
        [form.attenuator.model||"—",String(form.attenuator.width_mm||0),String(form.attenuator.height_mm||0),String(form.attenuator.length_mm||0),String(form.attenuator.pressureDrop_pa||0)],
      ], tealShade),
      spacer(),
      bandTable(["Band (Hz)",...BANDS.map(String)],[["Insertion Loss (dB)",...attILVals.map(v=>fmt2(v))]],grayShade),
      spacer(),
    ]:[]),

    // Rockwool
    ...(["through_wall","through_ceiling_above"].includes(form.noisePath) ? [
      heading("Rockwool Insulation Loss",2),
      infoTable([
        ["Parameter","Value"],
        ["Rockwool Type",rw.type||"—"],
        ["Room Length (m)",String(rw.length_m||0)],
        ["Room Width (m)",String(rw.width_m||0)],
        ["Room Height (m)",String(rw.height_m||0)],
      ], {type:ShadingType.SOLID,color:"F59E0B",fill:"F59E0B"}),
      spacer(),
      bandTable(["Band (Hz)",...BANDS.map(String)],[
        ["Absorption Coeff (αs)",...BAND_KEYS.map(k=>String(rw.alpha?.[k]||0))],
        ["Room Vol Correction (dB)",...(rvcArr||BAND_KEYS.map(()=>0)).map(v=>fmt2(v))],
      ],{type:ShadingType.SOLID,color:"F59E0B",fill:"F59E0B"}),
      spacer(),
    ]:[]),

    // Receiver Lp
    heading("Total Lp at Receiver per Octave Band",2),
    bandTable(["Band (Hz)",...BANDS.map(String)],[["Lp (dB)",...actualVals.map(v=>fmt2(v))]],tealShade),

    // Summary
    ...sectionBlocks(ncSection),
    ...sectionBlocks(nrSection),
    ...sectionBlocks(dbaSection),

    spacer(),
    new Paragraph({ children:[new TextRun({text:`Report generated by AAPL Consultants DG-SARIA System  |  Rev ${project?.revision||"00"}  |  ${new Date().toLocaleDateString("en-GB")}`,size:16,font:"Calibri",color:"94A3B8",italics:true})], alignment:AlignmentType.CENTER }),
  ];

  const docObj = new Document({ sections:[{ properties:{}, children }] });
  const blob = await Packer.toBlob(docObj);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `DG_Acoustic_Report_${(project?.projectName||"Report").replace(/\s+/g,"_")}_Rev${project?.revision||"00"}.docx`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ═══════════════════════════════════════════════════════════ */
// ── Path keys in display order ──────────────────────────────────────────
const PATH_KEYS = ["exhaust","intake","through_wall","through_door","through_ceiling_above","through_ceiling_below"];

export default function AcousticInputForm({ projectId, existing, onSaved, onResults, project, saveRef }) {

  // ── Equipment Type — global (not per-path) ────────────────────────────
  const [equipmentType, setEquipmentType] = useState(existing?.equipmentType ?? "DG");

  // ── Per-path independent state ────────────────────────────────────────
  // Each path key holds its own complete copy of DEFAULT (fully independent).
  // Changing values in exhaust never touches intake, wall, door, etc.
  const [forms, setForms] = useState(() => {
    const init = {};
    PATH_KEYS.forEach(pk => {
      init[pk] = { ...DEFAULT, noisePath: pk };
    });
    // If `existing` was passed, seed the matching path with its data
    if (existing) {
      const pk = existing.noisePath ?? "exhaust";
      const ducts = Array.isArray(existing.ducts) && existing.ducts.length
        ? existing.ducts.map((d,i) => ({ ...defaultDuct(i), ...d, _showCoeff:false, _showElbow:false }))
        : [defaultDuct(0)];
      const g = existing.generator || {};
      const rawBand = g.rawBand ?? g.swl ?? { ...EMPTY_BAND };
      const noiseInputType = g.noiseInputType ?? "swl_db";
      const measurementDistance_m = g.measurementDistance_m ?? 1;
      init[pk] = {
        ...DEFAULT,
        noisePath: pk,
        equipmentType: existing.equipmentType ?? "DG",
        generator: {
          ...DEFAULT.generator, ...g,
          rawBand,
          swl: computeSWLFromRaw(noiseInputType, rawBand, measurementDistance_m),
        },
        generators: Array.isArray(existing.generators) && existing.generators.length
          ? existing.generators.map(eg => {
              const eRaw = eg.rawBand ?? eg.swl ?? { ...EMPTY_BAND };
              const eType = eg.noiseInputType ?? "swl_db";
              const eDist = eg.measurementDistance_m ?? 1;
              return { ...defaultEquipment(), ...eg, rawBand: eRaw, swl: computeSWLFromRaw(eType, eRaw, eDist) };
            })
          : [{ ...DEFAULT.generator, ...g, rawBand, swl: computeSWLFromRaw(noiseInputType, rawBand, measurementDistance_m) }],
        room:           { ...DEFAULT.room, distance_m:3, ...existing.room },
        ducts,
        erl:            { ...DEFAULT.erl, ...existing.erl },
        attenuator:     { ...DEFAULT.attenuator,     ...existing.attenuator     },
        receiver:       { ...DEFAULT.receiver,       ...existing.receiver       },
        distanceEffect: { ...DEFAULT.distanceEffect, ...existing.distanceEffect },
        roomOrDistance: existing.roomOrDistance ?? "spaceRoom",
        throughPath:    { ...DEFAULT.throughPath, ...(existing.throughPath||{}) },
        rockwool:       { ...DEFAULT.rockwool,    ...(existing.rockwool||{}) },
      };
    }
    return init;
  });

  // Active tab
  const [activePathKey, setActivePathKey] = useState(
    existing?.noisePath ?? "exhaust"
  );

  // Convenience: current active form
  const form = forms[activePathKey];

  // Scoped setter — only touches the active path's slice
  const setForm = useCallback((updater) => {
    setForms(fs => ({
      ...fs,
      [activePathKey]: typeof updater === "function" ? updater(fs[activePathKey]) : updater,
    }));
  }, [activePathKey]);

  const [saving,  setSaving]  = useState(false);
  const [running, setRunning] = useState(false);
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [tab, setTab] = useState("input");

  // Live receiver Lp for the active path
  const liveLp = useMemo(() => calcLiveReceiverLp(form), [form]);

  // liveLp for ALL paths — used by the download modal
  const allLiveLp = useMemo(() => {
    const out = {};
    PATH_KEYS.forEach(pk => { out[pk] = calcLiveReceiverLp(forms[pk]); });
    return out;
  }, [forms]);

  // Live NC / NR values — updated on every keystroke (before blur) for instant preview
  const [liveNCValue, setLiveNCValue] = useState(Number(form.receiver.requiredNC) || 65);
  const [liveNRValue, setLiveNRValue] = useState(Number(form.receiver.requiredNR) || 65);

  // Keep live NC/NR in sync when switching tabs
  useEffect(() => {
    setLiveNCValue(Number(form.receiver.requiredNC) || 65);
    setLiveNRValue(Number(form.receiver.requiredNR) || 65);
  }, [activePathKey, form.receiver.requiredNC, form.receiver.requiredNR]);

  // Setters — all scoped to current active path via setForm
  const setG = (k,v) => setForm(f => {
    const g = {...f.generator, [k]:v};
    // recompute swl whenever input type, rawBand, or distance changes
    g.swl = computeSWLFromRaw(g.noiseInputType, g.rawBand, g.measurementDistance_m);
    return {...f, generator:g};
  });
  const setGW = useCallback(v => setForm(f => {
    const g = {...f.generator, rawBand:v};
    g.swl = computeSWLFromRaw(g.noiseInputType, v, g.measurementDistance_m);
    return {...f, generator:g};
  }), [setForm]);

  // Multi-equipment setters
  const setGenField = (idx, k, v) => setForm(f => {
    const gens = [...(f.generators || [defaultEquipment()])];
    const g = { ...gens[idx], [k]: v };
    g.swl = computeSWLFromRaw(g.noiseInputType, g.rawBand, g.measurementDistance_m);
    gens[idx] = g;
    return { ...f, generators: gens };
  });
  const setGenBand = useCallback((idx, v) => setForm(f => {
    const gens = [...(f.generators || [defaultEquipment()])];
    const g = { ...gens[idx], rawBand: v };
    g.swl = computeSWLFromRaw(g.noiseInputType, v, g.measurementDistance_m);
    gens[idx] = g;
    return { ...f, generators: gens };
  }), [setForm]);
  const addEquipment = () => setForm(f => ({ ...f, generators: [...(f.generators||[]), defaultEquipment()] }));
  const removeEquipment = (idx) => setForm(f => {
    const gens = (f.generators||[]).filter((_,i) => i !== idx);
    return { ...f, generators: gens.length ? gens : [defaultEquipment()] };
  });
  const setRm  = (k,v) => setForm(f=>({...f, room:{...f.room,[k]:v}}));
  const setErl = (k,v) => setForm(f=>({...f, erl:{...f.erl,[k]:v}}));
  const setA   = (k,v) => setForm(f=>({...f, attenuator:{...f.attenuator,[k]:v}}));
  const setDE  = (k,v) => setForm(f=>({...f, distanceEffect:{...f.distanceEffect,[k]:v}}));
  const setAW = useCallback(v=>setForm(f=>({...f, attenuator:{...f.attenuator, il:v}})),[setForm]);
  const setRc = (k,v) => setForm(f=>({...f, receiver:{...f.receiver,[k]:v}}));
  const setTP = (k,v) => setForm(f=>({...f, throughPath:{...f.throughPath,[k]:v}}));

  // Duct helpers
  const addDuct = () => setForm(f => ({ ...f, ducts:[...f.ducts, defaultDuct(f.ducts.length)] }));
  const removeDuct = (i) => setForm(f => ({ ...f, ducts:f.ducts.filter((_,idx)=>idx!==i) }));
  const patchDuct = (i,patch) => setForm(f => {
    const d=[...f.ducts]; d[i]={...d[i],...patch}; return {...f,ducts:d};
  });
  const patchDuctCoeffA = (i,band) => setForm(f => {
    const d=[...f.ducts]; d[i]={...d[i],coeffA:{...d[i].coeffA,...band}}; return {...f,ducts:d};
  });

  const needsDistance = DISTANCE_MODES.includes(form.generator.noiseInputType);

  // Live Schultz preview
  const schultzOffsets = useMemo(() =>
    liveSchultzOffsets(form.room.length_m, form.room.width_m, form.room.height_m, form.room.distance_m),
    [form.room.length_m, form.room.width_m, form.room.height_m, form.room.distance_m]
  );
  const volume = (form.room.length_m||0)*(form.room.width_m||0)*(form.room.height_m||0);

  // Convert offsets array → band object for display
  const schultzBandObj = useMemo(() => {
    if (!schultzOffsets) return null;
    return Object.fromEntries(BAND_KEYS.map((k,i)=>[k, schultzOffsets[i]]));
  }, [schultzOffsets]);

  // Strip internal UI keys before sending to backend
  const buildPayload = () => ({
    ...form,
    equipmentType,   // top-level state — always current
    ducts: form.ducts.map(({_showCoeff,_showElbow,...d})=>d),
  });

  const handleRun = async () => {
    setRunning(true);
    try {
      const { data } = await runCalculationApi(projectId, buildPayload());
      onResults(data.results, form.receiver);
      toast.success("Calculation complete");
    } catch(err) {
      toast.error(err.response?.data?.message || "Calculation failed");
    } finally { setRunning(false); }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = buildPayload();
      let calc;
      if (existing?._id) {
        const { data } = await updateCalculationApi(projectId, existing._id, payload);
        calc = data.calculation;
      } else {
        const { data } = await createCalculationApi(projectId, payload);
        calc = data.calculation;
      }
      onResults(calc.results, form.receiver);
      onSaved(calc);
      toast.success(existing?._id ? "Updated & calculated" : "Saved & calculated");
    } catch(err) {
      toast.error(err.response?.data?.message || "Save failed");
    } finally { setSaving(false); }
  };
  // lets the Equipment manager trigger "Save & Calculate" from its top-bar Save Equipment button
  if (saveRef) saveRef.current = handleSave;

  const g2 = { display:"grid", gridTemplateColumns:"1fr 1fr",         gap:12 };
  const g3 = { display:"grid", gridTemplateColumns:"1fr 1fr 1fr",     gap:12 };
  const g4 = { display:"grid", gridTemplateColumns:"1fr 1fr 1fr 1fr", gap:12 };

  // Summary / assessment tables (rendered in Receiver Location and in the Results tab)
  const SummaryTables = (
    <>
          {/* ── Summary Table — NC mode ── */}
          {form.receiver.ncNrChoice === "NC" && (() => {
            const reqNC      = liveNCValue || 50;
            const reqVals    = getNCCriteria(reqNC);
            // attIL = user-entered attenuator IL (already subtracted inside liveLp)
            const attIL      = BAND_KEYS.map(k => Number(form.attenuator.il?.[k]) || 0);
            const hasAtt     = attIL.some(v => v > 0);
            // Rockwool RVC — for through_wall / through_ceiling_above paths
            const isRockwoolPath = ["through_wall","through_ceiling_above"].includes(form.noisePath);
            const rw = form.rockwool || {};
            const rvcArr = isRockwoolPath ? (calcRockwoolRVC(rw.length_m, rw.width_m, rw.height_m, rw.alpha || {}) || BAND_KEYS.map(()=>0)) : BAND_KEYS.map(()=>0);
            const hasRockwool = isRockwoolPath && rvcArr.some(v => v !== 0);
            // actualVals = pre-attenuator Lp (full precision for calculation)
            const actualVals = BAND_KEYS.map((k,i) => (liveLp[k] ?? 0) + attIL[i]);
            const reductionVals = actualVals.map((v,i) => v - reqVals[i]);
            // ncRating without treatment (pre-attenuator)
            const rawLpObj   = Object.fromEntries(BAND_KEYS.map((k,i) => [k, actualVals[i]]));
            const ncRating   = calcNCRating(rawLpObj);
            // With acoustic treatment (full precision for calculation):
            //   duct paths  → liveLp (attenuator already subtracted inside calcLiveReceiverLp)
            //   through paths → actualVals + RVC per band (rockwool insulation loss added)
            const hasTreatment = isRockwoolPath ? hasRockwool : hasAtt;
            const treatedVals  = isRockwoolPath
              ? BAND_KEYS.map((k,i) => actualVals[i] + rvcArr[i])
              : BAND_KEYS.map(k => liveLp[k] ?? 0);
            const treatedLpObj = Object.fromEntries(BAND_KEYS.map((k,i) => [k, treatedVals[i]]));
            const ncRatingTreated = hasTreatment ? calcNCRating(treatedLpObj) : null;

            const BD = "1px solid #FDE68A";
            const thStyle = { padding:"5px 8px", textAlign:"left", background:"#FEF3C7", border:BD, fontWeight:700, color:"#92400E", whiteSpace:"nowrap", minWidth:160 };
            const thBand  = { padding:"5px 6px", textAlign:"center", background:"#FEF3C7", border:BD, fontWeight:700, color:"#92400E", minWidth:54 };

            return (
              <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
                {/* Main summary table */}
                <div style={{ background:"#FFF7ED", borderRadius:12, border:"1px solid #FED7AA", padding:"14px 16px" }}>
                  <p style={{ fontSize:12, fontWeight:700, color:"#C2410C", margin:"0 0 12px", fontFamily:"Inter,sans-serif", textTransform:"uppercase", letterSpacing:".04em" }}>
                    NC Noise Level Summary
                  </p>
                  <div style={{ overflowX:"auto" }}>
                    <table style={{ borderCollapse:"collapse", width:"100%", minWidth:560, fontFamily:"Inter,sans-serif", fontSize:11.5 }}>
                      <thead>
                        <tr>
                          <th style={thStyle}>Description</th>
                          {BANDS.map(b => <th key={b} style={thBand}>{b} Hz</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {/* Row 1 — Total Lp at receiver */}
                        <tr>
                          <td style={{ padding:"5px 8px", fontWeight:600, color:"#1E293B", border:BD, background:"#fff", whiteSpace:"nowrap" }}>Total Lp at Receiver (dB)</td>
                          {actualVals.map((v,i) => (
                            <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:BD, background:"#fff", color:"#0F172A", fontWeight:600 }}>{fmt2(v)}</td>
                          ))}
                        </tr>
                        {/* Row 2 — Required NC per band */}
                        <tr>
                          <td style={{ padding:"5px 8px", fontWeight:600, color:"#1E293B", border:BD, background:"#F0FDF4", whiteSpace:"nowrap" }}>Required Noise Level: NC {reqNC}</td>
                          {reqVals.map((v,i) => (
                            <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:BD, background:"#F0FDF4", color:"#166534", fontWeight:600 }}>{fmt2(v)}</td>
                          ))}
                        </tr>
                        {/* Row 3 — Additional dB Reduction Required */}
                        <tr>
                          <td style={{ padding:"5px 8px", fontWeight:700, color:"#92400E", border:BD, background:"#FEF08A", whiteSpace:"nowrap" }}>Additional dB Reduction Required</td>
                          {reductionVals.map((v,i) => (
                            <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:BD, background: v > 0 ? "#FEF08A" : "#DCFCE7", color: v > 0 ? "#92400E" : "#166534", fontWeight:700 }}>
                              {v > 0 ? `+${fmt2(v)}` : 0}
                            </td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  {/* Rating badge — without treatment */}
                  <div style={{ marginTop:10, display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
                    <span style={{ fontSize:12.5, fontWeight:700, padding:"4px 12px", borderRadius:99, fontFamily:"Inter,sans-serif",
                      background: ncRating === ">80" || (typeof ncRating === "number" && ncRating > reqNC) ? "#FEE2E2" : "#DCFCE7",
                      color:      ncRating === ">80" || (typeof ncRating === "number" && ncRating > reqNC) ? "#991B1B" : "#166534",
                      border: `1px solid ${ncRating === ">80" || (typeof ncRating === "number" && ncRating > reqNC) ? "#FECACA" : "#86EFAC"}`,
                    }}>
                      Without Treatment — Calculated NC: {ncRating}&nbsp;
                      {typeof ncRating === "number" && ncRating <= reqNC ? "✓ Within limit" : "✗ Exceeds NC " + reqNC}
                    </span>
                  </div>
                </div>

                {/* Separate Acoustic Treatment table */}
                {hasTreatment && (
                  <div style={{ background:"#EFF6FF", borderRadius:12, border:"1px solid #BFDBFE", padding:"14px 16px" }}>
                    <p style={{ fontSize:12, fontWeight:700, color:"#1D4ED8", margin:"0 0 12px", fontFamily:"Inter,sans-serif", textTransform:"uppercase", letterSpacing:".04em" }}>
                      With Acoustic Treatment — NC Summary
                    </p>
                    <div style={{ overflowX:"auto" }}>
                      <table style={{ borderCollapse:"collapse", width:"100%", minWidth:560, fontFamily:"Inter,sans-serif", fontSize:11.5 }}>
                        <thead>
                          <tr>
                            <th style={{ padding:"5px 8px", textAlign:"left", background:"#DBEAFE", border:"1px solid #BFDBFE", fontWeight:700, color:"#1E40AF", whiteSpace:"nowrap", minWidth:160 }}>Description</th>
                            {BANDS.map(b => <th key={b} style={{ padding:"5px 6px", textAlign:"center", background:"#DBEAFE", border:"1px solid #BFDBFE", fontWeight:700, color:"#1E40AF", minWidth:54 }}>{b} Hz</th>)}
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td style={{ padding:"5px 8px", fontWeight:700, color:"#1D4ED8", border:"1px solid #BFDBFE", background:"#EFF6FF", whiteSpace:"nowrap" }}>With Acoustic Treatment (dB)</td>
                            {treatedVals.map((v,i) => (
                              <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:"1px solid #BFDBFE", background:"#EFF6FF", color:"#1D4ED8", fontWeight:700 }}>{fmt2(v)}</td>
                            ))}
                          </tr>
                          <tr>
                            <td style={{ padding:"5px 8px", fontWeight:600, color:"#1E293B", border:"1px solid #BFDBFE", background:"#fff", whiteSpace:"nowrap" }}>Required Noise Level: NC {reqNC}</td>
                            {reqVals.map((v,i) => (
                              <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:"1px solid #BFDBFE", background:"#F0FDF4", color:"#166534", fontWeight:600 }}>{fmt2(v)}</td>
                            ))}
                          </tr>
                          <tr>
                            <td style={{ padding:"5px 8px", fontWeight:700, color:"#92400E", border:"1px solid #BFDBFE", background:"#FEF08A", whiteSpace:"nowrap" }}>Additional dB Reduction Required</td>
                            {treatedVals.map((v,i) => {
                              const diff = v - reqVals[i];
                              return (
                                <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:"1px solid #BFDBFE", background: diff > 0 ? "#FEF08A" : "#DCFCE7", color: diff > 0 ? "#92400E" : "#166534", fontWeight:700 }}>
                                  {diff > 0 ? `+${fmt2(diff)}` : 0}
                                </td>
                              );
                            })}
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    {/* Rating badge — with treatment */}
                    {ncRatingTreated !== null && (
                      <div style={{ marginTop:10, display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
                        <span style={{ fontSize:12.5, fontWeight:700, padding:"4px 12px", borderRadius:99, fontFamily:"Inter,sans-serif",
                          background: ncRatingTreated === ">80" || (typeof ncRatingTreated === "number" && ncRatingTreated > reqNC) ? "#FEE2E2" : "#DBEAFE",
                          color:      ncRatingTreated === ">80" || (typeof ncRatingTreated === "number" && ncRatingTreated > reqNC) ? "#991B1B" : "#1D4ED8",
                          border: `1px solid ${ncRatingTreated === ">80" || (typeof ncRatingTreated === "number" && ncRatingTreated > reqNC) ? "#FECACA" : "#93C5FD"}`,
                        }}>
                          With Acoustic Treatment — Calculated NC: {ncRatingTreated}&nbsp;
                          {typeof ncRatingTreated === "number" && ncRatingTreated <= reqNC ? "✓ Within limit" : "✗ Exceeds NC " + reqNC}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* ── Summary Table — NR mode ── */}
          {form.receiver.ncNrChoice === "NR" && (() => {
            const reqNR = liveNRValue || 50;
            // attIL = user-entered attenuator IL (already subtracted inside liveLp)
            const attIL      = BAND_KEYS.map(k => Number(form.attenuator.il?.[k]) || 0);
            const hasAtt     = attIL.some(v => v > 0);
            // Rockwool RVC — for through_wall / through_ceiling_above paths
            const isRockwoolPath = ["through_wall","through_ceiling_above"].includes(form.noisePath);
            const rw = form.rockwool || {};
            const rvcArr = isRockwoolPath ? (calcRockwoolRVC(rw.length_m, rw.width_m, rw.height_m, rw.alpha || {}) || BAND_KEYS.map(()=>0)) : BAND_KEYS.map(()=>0);
            const hasRockwool = isRockwoolPath && rvcArr.some(v => v !== 0);
            // actualVals = pre-attenuator Lp (full precision for calculation)
            const actualVals    = BAND_KEYS.map((k,i) => (liveLp[k] ?? 0) + attIL[i]);
            // Use exact NR table values (Table 5)
            const reqVals       = getNRCriteria(reqNR);
            const reductionVals = actualVals.map((v,i) => v - reqVals[i]);
            const rawLpObj   = Object.fromEntries(BAND_KEYS.map((k,i) => [k, actualVals[i]]));
            const nrRating   = calcNRRating(rawLpObj);
            // With acoustic treatment (full precision for calculation):
            //   duct paths  → liveLp (attenuator already subtracted inside calcLiveReceiverLp)
            //   through paths → actualVals + RVC per band (rockwool insulation loss added)
            const hasTreatment = isRockwoolPath ? hasRockwool : hasAtt;
            const treatedVals  = isRockwoolPath
              ? BAND_KEYS.map((k,i) => actualVals[i] + rvcArr[i])
              : BAND_KEYS.map(k => liveLp[k] ?? 0);
            const treatedLpObj = Object.fromEntries(BAND_KEYS.map((k,i) => [k, treatedVals[i]]));
            const nrRatingTreated = hasTreatment ? calcNRRating(treatedLpObj) : null;

            const BD = "1px solid #C4B5FD";

            return (
              <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
                {/* Main summary table */}
                <div style={{ background:"#FAF5FF", borderRadius:12, border:"1px solid #E9D5FF", padding:"14px 16px" }}>
                  <p style={{ fontSize:12, fontWeight:700, color:"#6D28D9", margin:"0 0 12px", fontFamily:"Inter,sans-serif", textTransform:"uppercase", letterSpacing:".04em" }}>
                    NR Noise Level Summary
                  </p>
                  <div style={{ overflowX:"auto" }}>
                    <table style={{ borderCollapse:"collapse", width:"100%", minWidth:560, fontFamily:"Inter,sans-serif", fontSize:11.5 }}>
                      <thead>
                        <tr>
                          <th style={{ padding:"5px 8px", textAlign:"left", background:"#EDE9FE", border:BD, fontWeight:700, color:"#5B21B6", whiteSpace:"nowrap", minWidth:160 }}>Description</th>
                          {BANDS.map(b => <th key={b} style={{ padding:"5px 6px", textAlign:"center", background:"#EDE9FE", border:BD, fontWeight:700, color:"#5B21B6", minWidth:54 }}>{b} Hz</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td style={{ padding:"5px 8px", fontWeight:600, color:"#1E293B", border:BD, background:"#fff", whiteSpace:"nowrap" }}>Total Lp at Receiver (dB)</td>
                          {actualVals.map((v,i) => <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:BD, background:"#fff", color:"#0F172A", fontWeight:600 }}>{fmt2(v)}</td>)}
                        </tr>
                        <tr>
                          <td style={{ padding:"5px 8px", fontWeight:600, color:"#1E293B", border:BD, background:"#F0FDF4", whiteSpace:"nowrap" }}>Required Noise Level: NR {reqNR}</td>
                          {reqVals.map((v,i) => <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:BD, background:"#F0FDF4", color:"#166534", fontWeight:600 }}>{fmt2(v)}</td>)}
                        </tr>
                        <tr>
                          <td style={{ padding:"5px 8px", fontWeight:700, color:"#5B21B6", border:BD, background:"#DDD6FE", whiteSpace:"nowrap" }}>Additional dB Reduction Required</td>
                          {reductionVals.map((v,i) => (
                            <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:BD, background: v > 0 ? "#DDD6FE" : "#DCFCE7", color: v > 0 ? "#5B21B6" : "#166534", fontWeight:700 }}>
                              {v > 0 ? `+${fmt2(v)}` : 0}
                            </td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  {/* Rating badge — without treatment */}
                  <div style={{ marginTop:10, display:"flex", gap:8, flexWrap:"wrap", alignItems:"center" }}>
                    <span style={{ fontSize:12.5, fontWeight:700, padding:"4px 12px", borderRadius:99, fontFamily:"Inter,sans-serif",
                      background: nrRating === ">100" || (typeof nrRating === "number" && nrRating > reqNR) ? "#FEE2E2" : "#DCFCE7",
                      color:      nrRating === ">100" || (typeof nrRating === "number" && nrRating > reqNR) ? "#991B1B" : "#166534",
                      border: `1px solid ${nrRating === ">100" || (typeof nrRating === "number" && nrRating > reqNR) ? "#FECACA" : "#86EFAC"}`,
                    }}>
                      Without Treatment — Calculated NR: {nrRating}&nbsp;
                      {typeof nrRating === "number" && nrRating <= reqNR ? "✓ Within limit" : "✗ Exceeds NR " + reqNR}
                    </span>
                  </div>
                </div>

                {/* Separate Acoustic Treatment table */}
                {hasTreatment && (
                  <div style={{ background:"#EFF6FF", borderRadius:12, border:"1px solid #BFDBFE", padding:"14px 16px" }}>
                    <p style={{ fontSize:12, fontWeight:700, color:"#1D4ED8", margin:"0 0 12px", fontFamily:"Inter,sans-serif", textTransform:"uppercase", letterSpacing:".04em" }}>
                      With Acoustic Treatment — NR Summary
                    </p>
                    <div style={{ overflowX:"auto" }}>
                      <table style={{ borderCollapse:"collapse", width:"100%", minWidth:560, fontFamily:"Inter,sans-serif", fontSize:11.5 }}>
                        <thead>
                          <tr>
                            <th style={{ padding:"5px 8px", textAlign:"left", background:"#DBEAFE", border:"1px solid #BFDBFE", fontWeight:700, color:"#1E40AF", whiteSpace:"nowrap", minWidth:160 }}>Description</th>
                            {BANDS.map(b => <th key={b} style={{ padding:"5px 6px", textAlign:"center", background:"#DBEAFE", border:"1px solid #BFDBFE", fontWeight:700, color:"#1E40AF", minWidth:54 }}>{b} Hz</th>)}
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td style={{ padding:"5px 8px", fontWeight:700, color:"#1D4ED8", border:"1px solid #BFDBFE", background:"#EFF6FF", whiteSpace:"nowrap" }}>With Acoustic Treatment (dB)</td>
                            {treatedVals.map((v,i) => (
                              <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:"1px solid #BFDBFE", background:"#EFF6FF", color:"#1D4ED8", fontWeight:700 }}>{fmt2(v)}</td>
                            ))}
                          </tr>
                          <tr>
                            <td style={{ padding:"5px 8px", fontWeight:600, color:"#1E293B", border:"1px solid #BFDBFE", background:"#fff", whiteSpace:"nowrap" }}>Required Noise Level: NR {reqNR}</td>
                            {reqVals.map((v,i) => (
                              <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:"1px solid #BFDBFE", background:"#F0FDF4", color:"#166534", fontWeight:600 }}>{fmt2(v)}</td>
                            ))}
                          </tr>
                          <tr>
                            <td style={{ padding:"5px 8px", fontWeight:700, color:"#92400E", border:"1px solid #BFDBFE", background:"#FEF08A", whiteSpace:"nowrap" }}>Additional dB Reduction Required</td>
                            {treatedVals.map((v,i) => {
                              const diff = v - reqVals[i];
                              return (
                                <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:"1px solid #BFDBFE", background: diff > 0 ? "#FEF08A" : "#DCFCE7", color: diff > 0 ? "#92400E" : "#166534", fontWeight:700 }}>
                                  {diff > 0 ? `+${fmt2(diff)}` : 0}
                                </td>
                              );
                            })}
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    {/* Rating badge — with treatment */}
                    {nrRatingTreated !== null && (
                      <div style={{ marginTop:10, display:"flex", gap:8, flexWrap:"wrap", alignItems:"center" }}>
                        <span style={{ fontSize:12.5, fontWeight:700, padding:"4px 12px", borderRadius:99, fontFamily:"Inter,sans-serif",
                          background: nrRatingTreated === ">100" || (typeof nrRatingTreated === "number" && nrRatingTreated > reqNR) ? "#FEE2E2" : "#DBEAFE",
                          color:      nrRatingTreated === ">100" || (typeof nrRatingTreated === "number" && nrRatingTreated > reqNR) ? "#991B1B" : "#1D4ED8",
                          border: `1px solid ${nrRatingTreated === ">100" || (typeof nrRatingTreated === "number" && nrRatingTreated > reqNR) ? "#FECACA" : "#93C5FD"}`,
                        }}>
                          With Acoustic Treatment — Calculated NR: {nrRatingTreated}&nbsp;
                          {typeof nrRatingTreated === "number" && nrRatingTreated <= reqNR ? "✓ Within limit" : "✗ Exceeds NR " + reqNR}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* ── Summary Table — dB(A) Limit mode ── */}
          {form.receiver.ncNrChoice === "dBA" && (() => {
            const dbaLimit = Number(form.receiver.required_dba) || 65;
            const A_WT = [-26.2, -16.1, -8.6, -3.2, 0.0, 1.2, 1.0, -1.1];
            // Full precision for internal calculation
            const calcTotalDBA = (vals) => 10 * Math.log10(
              vals.reduce((sum, lp, i) => sum + Math.pow(10, (lp + A_WT[i]) / 10), 0)
            );
            // attIL = user-entered attenuator IL (already subtracted inside liveLp)
            const attIL  = BAND_KEYS.map(k => Number(form.attenuator.il?.[k]) || 0);
            const hasAtt = attIL.some(v => v > 0);
            // Rockwool RVC — for through_wall / through_ceiling_above paths
            const isRockwoolPath = ["through_wall","through_ceiling_above"].includes(form.noisePath);
            const rw = form.rockwool || {};
            const rvcArr = isRockwoolPath ? (calcRockwoolRVC(rw.length_m, rw.width_m, rw.height_m, rw.alpha || {}) || BAND_KEYS.map(()=>0)) : BAND_KEYS.map(()=>0);
            const hasRockwool = isRockwoolPath && rvcArr.some(v => v !== 0);
            // actualVals = pre-attenuator Lp (full precision for calculation)
            const actualVals = BAND_KEYS.map((k,i) => (liveLp[k] ?? 0) + attIL[i]);
            const totalDBA   = calcTotalDBA(actualVals);
            const exceed     = totalDBA - dbaLimit;
            // With acoustic treatment (full precision for calculation):
            //   duct paths  → liveLp (attenuator already subtracted inside calcLiveReceiverLp)
            //   through paths → actualVals + RVC per band (rockwool insulation loss added)
            const hasTreatment = isRockwoolPath ? hasRockwool : hasAtt;
            const treatedVals     = isRockwoolPath
              ? BAND_KEYS.map((k,i) => actualVals[i] + rvcArr[i])
              : BAND_KEYS.map(k => liveLp[k] ?? 0);
            const totalDBATreated = hasTreatment ? calcTotalDBA(treatedVals) : null;
            const exceedTreated   = hasTreatment ? totalDBATreated - dbaLimit : null;

            const BD = "1px solid #FECDD3";

            return (
              <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
                {/* Main summary table */}
                <div style={{ background:"#FFF1F2", borderRadius:12, border:"1px solid #FECDD3", padding:"14px 16px" }}>
                  <p style={{ fontSize:12, fontWeight:700, color:"#BE123C", margin:"0 0 12px", fontFamily:"Inter,sans-serif", textTransform:"uppercase", letterSpacing:".04em" }}>
                    dB(A) Limit Summary
                  </p>
                  <div style={{ overflowX:"auto" }}>
                    <table style={{ borderCollapse:"collapse", width:"100%", minWidth:560, fontFamily:"Inter,sans-serif", fontSize:11.5 }}>
                      <thead>
                        <tr>
                          <th style={{ padding:"5px 8px", textAlign:"left", background:"#FFE4E6", border:BD, fontWeight:700, color:"#9F1239", whiteSpace:"nowrap", minWidth:160 }}>Description</th>
                          {BANDS.map(b => <th key={b} style={{ padding:"5px 6px", textAlign:"center", background:"#FFE4E6", border:BD, fontWeight:700, color:"#9F1239", minWidth:54 }}>{b} Hz</th>)}
                          <th style={{ padding:"5px 8px", textAlign:"center", background:"#FFE4E6", border:BD, fontWeight:700, color:"#9F1239", minWidth:70 }}>Total dB(A)</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td style={{ padding:"5px 8px", fontWeight:600, color:"#1E293B", border:BD, background:"#fff", whiteSpace:"nowrap" }}>Total Lp at Receiver (dB)</td>
                          {actualVals.map((v,i) => <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:BD, background:"#fff", color:"#0F172A", fontWeight:600 }}>{fmt2(v)}</td>)}
                          <td style={{ padding:"5px 8px", textAlign:"center", border:BD, background:"#FFF7ED", color:"#C2410C", fontWeight:800, fontSize:13 }}>{fmt2(totalDBA)}</td>
                        </tr>
                        <tr>
                          <td style={{ padding:"5px 8px", fontWeight:600, color:"#1E293B", border:BD, background:"#F0FDF4", whiteSpace:"nowrap" }}>A-weighting Correction (dB)</td>
                          {A_WT.map((v,i) => <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:BD, background:"#F0FDF4", color:"#166534", fontWeight:600 }}>{v > 0 ? `+${v}` : v}</td>)}
                          <td style={{ padding:"5px 8px", textAlign:"center", border:BD, background:"#F0FDF4", color:"#64748B", fontStyle:"italic", fontSize:11 }}>—</td>
                        </tr>
                        <tr>
                          <td style={{ padding:"5px 8px", fontWeight:600, color:"#1E293B", border:BD, background:"#fff", whiteSpace:"nowrap" }}>Lp + A-weight (dB(A))</td>
                          {actualVals.map((v,i) => <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:BD, background:"#fff", color:"#0F172A", fontWeight:600 }}>{fmt2(v + A_WT[i])}</td>)}
                          <td style={{ padding:"5px 8px", textAlign:"center", border:BD, background:"#fff", color:"#C2410C", fontWeight:700, fontSize:12 }}>{fmt2(totalDBA)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  {/* Rating badge — without treatment */}
                  <div style={{ marginTop:12, display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
                    <span style={{ fontSize:12.5, fontWeight:700, padding:"4px 12px", borderRadius:99, fontFamily:"Inter,sans-serif",
                      background: exceed > 0 ? "#FEE2E2" : "#DCFCE7",
                      color: exceed > 0 ? "#991B1B" : "#166534",
                      border: `1px solid ${exceed > 0 ? "#FECACA" : "#86EFAC"}`,
                    }}>
                      Without Treatment — Total: {fmt2(totalDBA)} dB(A)&nbsp;
                      {exceed > 0 ? `✗ Exceeds limit by +${fmt2(exceed)} dB(A)` : `✓ Within dB(A) limit (${dbaLimit})`}
                    </span>
                  </div>
                </div>

                {/* Separate Acoustic Treatment table */}
                {hasTreatment && totalDBATreated !== null && (
                  <div style={{ background:"#EFF6FF", borderRadius:12, border:"1px solid #BFDBFE", padding:"14px 16px" }}>
                    <p style={{ fontSize:12, fontWeight:700, color:"#1D4ED8", margin:"0 0 12px", fontFamily:"Inter,sans-serif", textTransform:"uppercase", letterSpacing:".04em" }}>
                      With Acoustic Treatment — dB(A) Summary
                    </p>
                    <div style={{ overflowX:"auto" }}>
                      <table style={{ borderCollapse:"collapse", width:"100%", minWidth:560, fontFamily:"Inter,sans-serif", fontSize:11.5 }}>
                        <thead>
                          <tr>
                            <th style={{ padding:"5px 8px", textAlign:"left", background:"#DBEAFE", border:"1px solid #BFDBFE", fontWeight:700, color:"#1E40AF", whiteSpace:"nowrap", minWidth:160 }}>Description</th>
                            {BANDS.map(b => <th key={b} style={{ padding:"5px 6px", textAlign:"center", background:"#DBEAFE", border:"1px solid #BFDBFE", fontWeight:700, color:"#1E40AF", minWidth:54 }}>{b} Hz</th>)}
                            <th style={{ padding:"5px 8px", textAlign:"center", background:"#DBEAFE", border:"1px solid #BFDBFE", fontWeight:700, color:"#1E40AF", minWidth:70 }}>Total dB(A)</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td style={{ padding:"5px 8px", fontWeight:700, color:"#1D4ED8", border:"1px solid #BFDBFE", background:"#EFF6FF", whiteSpace:"nowrap" }}>With Acoustic Treatment (dB)</td>
                            {treatedVals.map((v,i) => (
                              <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:"1px solid #BFDBFE", background:"#EFF6FF", color:"#1D4ED8", fontWeight:700 }}>{fmt2(v)}</td>
                            ))}
                            <td style={{ padding:"5px 8px", textAlign:"center", border:"1px solid #BFDBFE", background:"#EFF6FF", color:"#1D4ED8", fontWeight:800, fontSize:13 }}>{fmt2(totalDBATreated)}</td>
                          </tr>
                          <tr>
                            <td style={{ padding:"5px 8px", fontWeight:600, color:"#1E293B", border:"1px solid #BFDBFE", background:"#F0FDF4", whiteSpace:"nowrap" }}>A-weighting Correction (dB)</td>
                            {A_WT.map((v,i) => <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:"1px solid #BFDBFE", background:"#F0FDF4", color:"#166534", fontWeight:600 }}>{v > 0 ? `+${v}` : v}</td>)}
                            <td style={{ padding:"5px 8px", textAlign:"center", border:"1px solid #BFDBFE", background:"#F0FDF4", color:"#64748B", fontStyle:"italic", fontSize:11 }}>—</td>
                          </tr>
                          <tr>
                            <td style={{ padding:"5px 8px", fontWeight:600, color:"#1E293B", border:"1px solid #BFDBFE", background:"#fff", whiteSpace:"nowrap" }}>Lp + A-weight (dB(A))</td>
                            {treatedVals.map((v,i) => <td key={i} style={{ padding:"5px 6px", textAlign:"center", border:"1px solid #BFDBFE", background:"#fff", color:"#0F172A", fontWeight:600 }}>{fmt2(v + A_WT[i])}</td>)}
                            <td style={{ padding:"5px 8px", textAlign:"center", border:"1px solid #BFDBFE", background:"#fff", color:"#1D4ED8", fontWeight:700, fontSize:12 }}>{fmt2(totalDBATreated)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    {/* Rating badge — with treatment */}
                    <div style={{ marginTop:12, display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
                      <span style={{ fontSize:12.5, fontWeight:700, padding:"4px 12px", borderRadius:99, fontFamily:"Inter,sans-serif",
                        background: exceedTreated > 0 ? "#FEE2E2" : "#DBEAFE",
                        color: exceedTreated > 0 ? "#991B1B" : "#1D4ED8",
                        border: `1px solid ${exceedTreated > 0 ? "#FECACA" : "#93C5FD"}`,
                      }}>
                        With Acoustic Treatment — Total: {fmt2(totalDBATreated)} dB(A)&nbsp;
                        {exceedTreated > 0 ? `✗ Exceeds limit by +${fmt2(exceedTreated)} dB(A)` : `✓ Within dB(A) limit (${dbaLimit})`}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
    </>
  );

  // ── Calculation Results tab (FCU-style) ──
  const ResultsTab = (
    <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
      <Section icon={MapPin} title={`Calculation Results — ${NOISE_PATHS.find(p=>p.value===activePathKey)?.label || ""}`} color="#EF4444">
        <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
          {form.receiver.description ? (
            <p style={{ fontSize:12.5, color:"#475569", fontFamily:"Inter,sans-serif", margin:0 }}>
              Receiver: <strong>{form.receiver.description}</strong>
            </p>
          ) : null}
          <BandGrid label="Total Lp at Receiver Location (dB)" values={liveLp} onChange={()=>{}} readOnly highlightColor="#DC2626"/>
          {SummaryTables}
        </div>
      </Section>
    </div>
  );

  const TAB = ({ id, label }) => (
    <button onClick={()=>setTab(id)} type="button"
      style={{ padding:"9px 20px", fontSize:13.5, fontWeight:tab===id?700:500, border:"none", borderBottom:`2.5px solid ${tab===id?"#6366F1":"transparent"}`, color:tab===id?"#6366F1":"#64748B", background:"none", cursor:"pointer", fontFamily:"Inter,sans-serif" }}>
      {label}
    </button>
  );

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:14 }}>

      {/* Suppress spinners */}
      <style>{`
        @keyframes spin{to{transform:rotate(360deg)}}
        input[type=number]::-webkit-inner-spin-button,
        input[type=number]::-webkit-outer-spin-button { display:none; -webkit-appearance:none; }
        input[type=number] { -moz-appearance:textfield; }
      `}</style>

      {/* ── Title row with Download button (top) ── */}
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", flexWrap:"wrap", gap:12 }}>
        <h2 style={{ fontFamily:"Plus Jakarta Sans,sans-serif", fontWeight:800, fontSize:18, color:"#0F172A", margin:0 }}>
          {equipmentType === "Pump" ? "Pump" : "DG"} — Noise Assessment
        </h2>
        <motion.button onClick={()=>setShowDownloadModal(true)} type="button"
          whileHover={{scale:1.02,y:-1}} whileTap={{scale:0.98}}
          style={{ display:"flex", alignItems:"center", gap:8, padding:"9px 20px", borderRadius:10, border:"1.5px solid #6366F1", background:"linear-gradient(135deg,#6366F1,#4F46E5)", color:"#fff", fontSize:14, fontWeight:700, fontFamily:"Plus Jakarta Sans,sans-serif", cursor:"pointer" }}>
          <Download size={16}/>
          Download
        </motion.button>
      </div>

      {/* ── Tabs: Input Form / Calculation Results ── */}
      <div style={{ display:"flex", borderBottom:"1.5px solid #E2E8F0", gap:4 }}>
        <TAB id="input" label="Input Form"/>
        <TAB id="results" label="Calculation Results"/>
      </div>

      {/* ── Equipment Type Toggle — DG | Pump ── */}
      <div style={{ background:"#fff", borderRadius:12, border:"1px solid #E2E8F0", padding:"13px 16px" }}>
        <p style={{ fontSize:11, fontWeight:700, color:"#475569", textTransform:"uppercase", letterSpacing:".05em", fontFamily:"Inter,sans-serif", margin:"0 0 10px" }}>
          Equipment Type
        </p>
        <div style={{ display:"flex", gap:8 }}>
          {[{ value:"DG", label:"DG (Generator)" }, { value:"Pump", label:"Pump" }].map(et => (
            <button key={et.value} type="button"
              onClick={() => {
                setEquipmentType(et.value);
                // If switching to Pump and current tab is exhaust/intake, switch to through_wall
                if (et.value === "Pump" && ["exhaust","intake"].includes(activePathKey)) {
                  setActivePathKey("through_wall");
                }
              }}
              style={{
                padding:"8px 22px", borderRadius:8,
                border:`1.5px solid ${equipmentType===et.value?"#0E9F8E":"#E2E8F0"}`,
                background:equipmentType===et.value?"#E3F8F5":"#fff",
                color:equipmentType===et.value?"#0E9F8E":"#64748B",
                fontSize:13, fontWeight:700, cursor:"pointer", fontFamily:"Inter,sans-serif", transition:"all .15s",
              }}>{et.label}</button>
          ))}
        </div>
        {equipmentType === "Pump" && (
          <p style={{ fontSize:10.5, color:"#F59E0B", margin:"8px 0 0", fontFamily:"Inter,sans-serif" }}>
            <strong>Pump mode:</strong> Exhaust Air and Intake Air paths are hidden.
          </p>
        )}
      </div>

      {/* ── Noise Path Tabs — each tab is fully independent ── */}
      <div style={{ background:"#fff", borderRadius:12, border:"1px solid #E2E8F0", padding:"13px 16px" }}>
        <p style={{ fontSize:11, fontWeight:700, color:"#475569", textTransform:"uppercase", letterSpacing:".05em", fontFamily:"Inter,sans-serif", margin:"0 0 10px" }}>
          Noise Path &nbsp;
          <span style={{ fontSize:10, fontWeight:400, color:"#94A3B8", textTransform:"none", letterSpacing:0 }}>
            — each tab is completely independent
          </span>
        </p>
        <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
          {NOISE_PATHS
            .filter(p => equipmentType === "Pump" ? !["exhaust","intake"].includes(p.value) : true)
            .map(p=>(
              <button key={p.value} type="button"
                onClick={()=>setActivePathKey(p.value)}
                style={{
                  padding:"7px 16px", borderRadius:8,
                  border:`1.5px solid ${activePathKey===p.value?"#0E9F8E":"#E2E8F0"}`,
                  background:activePathKey===p.value?"#E3F8F5":"#fff",
                  color:activePathKey===p.value?"#0E9F8E":"#64748B",
                  fontSize:13, fontWeight:600, cursor:"pointer", fontFamily:"Inter,sans-serif", transition:"all .15s",
                }}>{p.label}</button>
            ))}
        </div>
        <p style={{ fontSize:10.5, color:"#94A3B8", margin:"8px 0 0", fontFamily:"Inter,sans-serif" }}>
          Active: <strong style={{ color:"#0E9F8E" }}>{NOISE_PATHS.find(p=>p.value===activePathKey)?.label}</strong>
          &nbsp;· Editing this sheet does not affect any other path.
        </p>
      </div>

      {tab==='results' && ResultsTab}

      {tab==='input' && (<>
      {/* ── 1. Equipment Data (Multi-Equipment) ── */}
      <Section icon={Zap} title={equipmentType === "Pump" ? "Pump Data" : "Generator Data"} color="#0E9F8E">
        <div style={{ display:"flex", flexDirection:"column", gap:16 }}>

          {/* Equipment cards — DG: single card only; Pump: multiple */}
          {(form.generators || [defaultEquipment()]).slice(0, equipmentType === "DG" ? 1 : undefined).map((gen, idx) => (
            <div key={idx} style={{ background:"#F8FAFC", borderRadius:12, border:"1.5px solid #E2E8F0", padding:"16px" }}>
              {/* Card header — only shown for Pump (multi-equipment) */}
              {equipmentType === "Pump" && (
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:14 }}>
                <span style={{ fontSize:13, fontWeight:700, color:"#0E9F8E", fontFamily:"Inter,sans-serif" }}>
                  Pump #{idx + 1}
                </span>
                {(form.generators || []).length > 1 && (
                  <button type="button" onClick={() => removeEquipment(idx)}
                    style={{
                      display:"flex", alignItems:"center", gap:4,
                      padding:"4px 10px", borderRadius:7, border:"1px solid #FCA5A5",
                      background:"#FEF2F2", color:"#EF4444", fontSize:12, fontWeight:600,
                      cursor:"pointer", fontFamily:"Inter,sans-serif",
                    }}>
                    <Trash2 size={13}/> Remove
                  </button>
                )}
              </div>
              )}

              {/* Fields */}
              <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
                <div style={g2}>
                  <TextInput label="Equipment ID" value={gen.equipmentId} onChange={v=>setGenField(idx,"equipmentId",v)} placeholder="e.g. 1100KVA STANDBY GEN"/>
                  <TextInput label="Model Number" value={gen.modelNumber}  onChange={v=>setGenField(idx,"modelNumber",v)}  placeholder="e.g. 12M26D968E200"/>
                </div>
                <div style={g3}>
                  <NumInput  label="Rated kVA"    value={gen.ratedKva}    onChange={v=>setGenField(idx,"ratedKva",v)}    unit="kVA" step={1}/>
                  <NumInput  label="Overall SWL"  value={gen.swl_dba}     onChange={v=>setGenField(idx,"swl_dba",v)}     unit="dB(A)" step={0.1}/>
                  <TextInput label="Building Ref" value={gen.buildingRef} onChange={v=>setGenField(idx,"buildingRef",v)} placeholder="e.g. Ground Floor"/>
                </div>

                {/* Noise Data Type */}
                <div>
                  <p style={{ fontSize:12, fontWeight:700, color:"#334155", fontFamily:"Plus Jakarta Sans,sans-serif", margin:"0 0 8px" }}>Noise Data Type</p>
                  <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
                    {NOISE_INPUT_TYPES.map(t => (
                      <button key={t.value} type="button" onClick={()=>setGenField(idx,"noiseInputType",t.value)}
                        style={{
                          padding:"7px 14px", borderRadius:8,
                          border:`1.5px solid ${gen.noiseInputType===t.value?"#0E9F8E":"#E2E8F0"}`,
                          background:gen.noiseInputType===t.value?"#E3F8F5":"#fff",
                          color:gen.noiseInputType===t.value?"#0E9F8E":"#64748B",
                          fontSize:13, fontWeight:600, cursor:"pointer",
                          fontFamily:"Inter,sans-serif", transition:"all .15s",
                        }}>{t.label}</button>
                    ))}
                  </div>
                </div>

                {/* Measurement distance — only for SPL modes */}
                {DISTANCE_MODES.includes(gen.noiseInputType) && (
                  <div style={{ maxWidth:220 }}>
                    <NumInput label="Measurement Distance (r)" value={gen.measurementDistance_m}
                      onChange={v=>setGenField(idx,"measurementDistance_m",v)} unit="m" step={0.1} min={0.1}/>
                  </div>
                )}

                {/* Octave Band Input */}
                <div style={{ background:"#fff", borderRadius:10, padding:"14px 16px", border:"1px solid #E2E8F0" }}>
                  <BandGrid
                    label={{
                      swl_dba:"SWL per Band — dB(A)",
                      spl_db: "SPL per Band — dB @ measurement distance r",
                      spl_dba:"SPL per Band — dB(A) @ measurement distance r",
                      swl_db: "SWL per Band — dB re 1pW",
                    }[gen.noiseInputType]}
                    values={gen.rawBand}
                    onChange={v => setGenBand(idx, v)}
                  />
                  <ConversionPreviewTable
                    noiseInputType={gen.noiseInputType}
                    rawBand={gen.rawBand}
                    distance_m={gen.measurementDistance_m}
                    resultBand={gen.swl}
                  />
                </div>
              </div>
            </div>
          ))}

          {/* Add Equipment button — Pump only */}
          {equipmentType === "Pump" && (
            <button type="button" onClick={addEquipment}
              style={{
                display:"flex", alignItems:"center", gap:6,
                padding:"9px 18px", borderRadius:9, border:"1.5px dashed #0E9F8E",
                background:"#E3F8F5", color:"#0E9F8E", fontSize:13, fontWeight:700,
                cursor:"pointer", fontFamily:"Inter,sans-serif", alignSelf:"flex-start",
                transition:"all .15s",
              }}>
              <Plus size={16}/> Add Pump
            </button>
          )}

          {/* Combined SWL preview — Pump only, when multiple equipment */}
          {equipmentType === "Pump" && (form.generators || []).length > 1 && (() => {
            const combined = combineEquipmentSWL(form.generators || []);
            return (
              <div style={{ background:"#ECFDF5", borderRadius:10, padding:"14px 16px", border:"1px solid #A7F3D0" }}>
                <p style={{ fontSize:11, fontWeight:700, color:"#065F46", margin:"0 0 12px", fontFamily:"Inter,sans-serif", textTransform:"uppercase", letterSpacing:".04em" }}>
                  Combined SWL — Logarithmic Sum &nbsp;
                  <span style={{ fontWeight:400, textTransform:"none", letterSpacing:0, color:"#059669" }}>
                    [10·log₁₀(Σ 10^(SWL/10))]
                  </span>
                </p>
                <div style={{ overflowX:"auto" }}>
                  <table style={{ borderCollapse:"collapse", width:"100%", minWidth:580, fontFamily:"Inter,sans-serif", fontSize:12 }}>
                    <thead>
                      <tr>
                        {BANDS.map(b => (
                          <th key={b} style={{ border:"1px solid #A7F3D0", padding:"6px 8px", background:"#D1FAE5", color:"#065F46", textAlign:"center", fontWeight:700 }}>{b} Hz</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        {BAND_KEYS.map(k => (
                          <td key={k} style={{ border:"1px solid #A7F3D0", padding:"7px 8px", textAlign:"center", fontWeight:700, color:"#065F46", background:"#ECFDF5" }}>
                            {fmt2(Number(combined[k]) || 0)}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p style={{ fontSize:10.5, color:"#059669", margin:"8px 0 0", fontFamily:"Inter,sans-serif" }}>
                  This combined SWL is used for all downstream calculations.
                </p>
              </div>
            );
          })()}
        </div>
      </Section>

      {/* ── Transmission Loss — Through Wall / Door / Ceiling ── */}
      {(form.noisePath === "through_wall" || form.noisePath === "through_door" ||
        form.noisePath === "through_ceiling_above" || form.noisePath === "through_ceiling_below") && (() => {

        const isWall    = form.noisePath === "through_wall";
        const isDoor    = form.noisePath === "through_door";
        const ceilLabel = form.noisePath === "through_ceiling_above" ? "Ceiling Above" : "Ceiling Below";
        const sectionLabel = isWall ? "Through Wall" : isDoor ? "Through Door" : `Through ${ceilLabel}`;

        // Color / accent per path
        const color     = isWall ? "#3B82F6" : isDoor ? "#8B5CF6" : "#0E9F8E";
        const bgLight   = isWall ? "#EFF6FF"  : isDoor ? "#F5F3FF"  : "#ECFDF5";
        const border    = isWall ? "#BFDBFE"  : isDoor ? "#DDD6FE"  : "#A7F3D0";
        const textColor = isWall ? "#1D4ED8"  : isDoor ? "#6D28D9"  : "#065F46";
        const chipBg    = isWall ? "#DBEAFE"  : isDoor ? "#EDE9FE"  : "#D1FAE5";

        // Keys for this path
        const labelKey  = isWall ? "wall_label"    : isDoor ? "door_label"    : "ceiling_label";
        const stcKey    = isWall ? "wall_stc"       : isDoor ? "door_stc"       : null;
        const typeLabel = isWall ? "Wall Type"      : isDoor ? "Door Type"      : "Ceiling Type";

        // Wall/Door: STC value (right table, green dbaTotal column) → Transmission Loss bands
        const stcVal   = stcKey ? (Number(form.throughPath?.[stcKey]) || (isWall ? 45 : 35)) : null;
        const stcRow   = stcVal != null ? findRowByDbaTotal(stcVal) : null;
        const stcNC    = stcRow ? stcRow.nc : null;
        const dbaArr   = stcRow ? stcRow.dba : null;

        // Ceiling: manual per-band TL values
        const ceilingBands = form.throughPath?.ceiling_bands || { ...EMPTY_BAND };

        return (
          <Section icon={Layers} title={`Transmission Loss — ${sectionLabel}`} color={color}>
            <div style={{ display:"flex", flexDirection:"column", gap:16 }}>

              {/* Construction type — free text input, stored to backend */}
              <div>
                <p style={{ fontSize:12, fontWeight:700, color:"#334155", fontFamily:"Plus Jakarta Sans,sans-serif", margin:"0 0 6px" }}>
                  {typeLabel}
                </p>
                <input
                  type="text"
                  placeholder={isWall ? "e.g. 230mm Brick Wall" : isDoor ? "e.g. Solid Core Timber Door" : "e.g. 150mm Concrete Slab"}
                  value={form.throughPath?.[labelKey] ?? ""}
                  onChange={e => setTP(labelKey, e.target.value)}
                  style={{
                    width:"100%", maxWidth:380, padding:"9px 13px", borderRadius:9, fontSize:13.5,
                    fontFamily:"Inter,sans-serif", border:"1.5px solid #E2E8F0", outline:"none",
                    background:"#F8FAFC", color:"#1E293B", boxSizing:"border-box",
                    transition:"border .15s",
                  }}
                  onFocus={e=>{ e.target.style.borderColor=color; e.target.style.background="#fff"; }}
                  onBlur={e=>{ e.target.style.borderColor="#E2E8F0"; e.target.style.background="#F8FAFC"; }}
                />
                <p style={{ fontSize:11, color:"#94A3B8", margin:"5px 0 0", fontFamily:"Inter,sans-serif" }}>
                  Describe the construction — saved to report.
                </p>
              </div>

              {/* Wall / Door: STC input + auto band lookup */}
              {!isDoor && !isWall ? null : (
                <>
                  <div style={{ maxWidth:220 }}>
                    <NumInput
                      label="STC / dB(A) Total"
                      value={stcVal}
                      onChange={v=>setTP(stcKey,v)}
                      onLiveChange={v=>setTP(stcKey,v)}
                      unit="" step={1}
                    />
                  </div>
                  <p style={{ fontSize:11, color:"#94A3B8", margin:"-8px 0 0", fontFamily:"Inter,sans-serif" }}>
                    Enter the dB(A) total (green column, right table) — band values are looked up automatically.
                  </p>

                  {/* Per-band dB(A) yellow values — Transmission Loss */}
                  <div style={{ background:bgLight, borderRadius:10, padding:"14px 16px", border:`1px solid ${border}` }}>
                    <p style={{ fontSize:11, fontWeight:700, color:textColor, margin:"0 0 12px",
                      fontFamily:"Inter,sans-serif", textTransform:"uppercase", letterSpacing:".04em" }}>
                      dB(A) Transmission Loss
                    </p>
                    <div style={{ display:"grid", gridTemplateColumns:"repeat(8,1fr)", gap:5 }}>
                      {BANDS.map((b,i) => (
                        <div key={b} style={{ textAlign:"center" }}>
                          <div style={{ fontSize:10, fontWeight:700, color:"#64748B",
                            fontFamily:"Inter,sans-serif", marginBottom:4 }}>{b} Hz</div>
                          <div style={{ background:"#FEF9C3", color:"#92400E", borderRadius:6, padding:"7px 2px",
                            fontSize:13, fontWeight:700, fontFamily:"Inter,sans-serif", border:"1px solid #FDE68A" }}>
                            {dbaArr ? dbaArr[i] : "—"}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {/* Ceiling: STC input + manual per-band TL input */}
              {(form.noisePath === "through_ceiling_above" || form.noisePath === "through_ceiling_below") && (
                <>
                  {/* Manual per-band TL */}
                  <div style={{ background:bgLight, borderRadius:10, padding:"14px 16px", border:`1px solid ${border}` }}>
                    <p style={{ fontSize:11, fontWeight:700, color:textColor, margin:"0 0 4px",
                      fontFamily:"Inter,sans-serif", textTransform:"uppercase", letterSpacing:".04em" }}>
                      Transmission Loss — Enter dB per band
                    </p>
                    <p style={{ fontSize:11, color:"#94A3B8", margin:"0 0 12px", fontFamily:"Inter,sans-serif" }}>
                      Type the TL value for each octave band manually.
                    </p>
                    <BandGrid
                      values={ceilingBands}
                      onChange={v => setForm(f => ({ ...f, throughPath:{ ...f.throughPath, ceiling_bands:v } }))}
                      onLiveChange={v => setForm(f => ({ ...f, throughPath:{ ...f.throughPath, ceiling_bands:v } }))}
                      highlightColor={color}
                    />
                  </div>
                </>
              )}

            </div>
          </Section>
        );
      })()}


      {/* ── 2. Duct(s) — only for exhaust/intake paths ── */}
      {DUCT_PATHS.includes(form.noisePath) && <Section icon={Wind} title={`Duct(s) / Opening`} color="#8B5CF6"
        badge={`${form.ducts.length} duct${form.ducts.length!==1?"s":""}`}>
        <div style={{ display:"flex", flexDirection:"column", gap:12 }}>

          {form.ducts.map((duct, idx) => {
            const lined   = duct.lining === "lined";
            const ductIL  = lined
              ? calcLinedIL(duct.width_mm, duct.height_mm, duct.length_m, duct.liningThickness_in, duct.coeffA)
              : calcUnlinedIL(duct.width_mm, duct.height_mm, duct.length_m);
            const elbowIL = calcElbowIL(duct.width_mm, duct.elbows, lined);
            const prevDuctB = idx > 0 ? form.ducts[idx-1] : null;
            const branchDBv = (duct.branchIncluded && prevDuctB) ? calcBranchIL(duct.width_mm, duct.height_mm, prevDuctB.width_mm, prevDuctB.height_mm) : 0;
            const totalIL0 = combineDuctIL(ductIL, elbowIL);
            const totalIL = (branchDBv !== 0) ? BAND_KEYS.map((_,i)=>Math.round(((totalIL0?totalIL0[i]:0)+branchDBv)*100)/100) : totalIL0;
            const ductBandObj  = ductIL  ? Object.fromEntries(BAND_KEYS.map((k,i)=>[k, ductIL[i]]))  : null;
            const elbowBandObj = elbowIL ? Object.fromEntries(BAND_KEYS.map((k,i)=>[k, elbowIL[i]])) : null;
            const totalBandObj = totalIL ? Object.fromEntries(BAND_KEYS.map((k,i)=>[k, totalIL[i]])) : null;
            const ri = getElbowRowIdx(duct.width_mm);
            const elbowTbl = lined ? ELBOW_LINED_TBL : ELBOW_UNLINED_TBL;
            const hasGeom = Number(duct.width_mm)>0 && Number(duct.height_mm)>0 && Number(duct.length_m)>0;

            return (
              <div key={idx} style={{ border:"1px solid #E9D5FF", borderRadius:10, background:"#FAFAFF", overflow:"hidden" }}>
                {/* Duct header */}
                <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"10px 14px", background:"#8B5CF60D", borderBottom:"1px solid #E9D5FF" }}>
                  <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                    <span style={{ fontSize:11, fontWeight:700, padding:"2px 8px", borderRadius:99, background:"#8B5CF622", color:"#7C3AED", fontFamily:"Inter,sans-serif" }}>#{idx+1}</span>
                    <input
                      value={duct.label}
                      onChange={e=>patchDuct(idx,{label:e.target.value})}
                      style={{ border:"none", background:"transparent", fontSize:13, fontWeight:700, color:"#0F172A", outline:"none", fontFamily:"Inter,sans-serif", width:130 }}
                    />
                  </div>
                  {form.ducts.length > 1 && (
                    <button type="button" onClick={()=>removeDuct(idx)}
                      style={{ display:"flex", alignItems:"center", gap:4, padding:"4px 10px", borderRadius:6, border:"1px solid #FCA5A5", background:"#FEF2F2", color:"#DC2626", fontSize:11, fontWeight:600, cursor:"pointer", fontFamily:"Inter,sans-serif" }}>
                      <Trash2 size={12} /> Remove
                    </button>
                  )}
                </div>

                <div style={{ padding:"14px", display:"flex", flexDirection:"column", gap:12 }}>

                  {/* ① Geometry — all with onLiveChange for instant preview */}
                  <div style={g4}>
                    <NumInput label="Width"  value={duct.width_mm}  onChange={v=>patchDuct(idx,{width_mm:v})}  onLiveChange={v=>patchDuct(idx,{width_mm:v})}  unit="mm" step={10} />
                    <NumInput label="Height" value={duct.height_mm} onChange={v=>patchDuct(idx,{height_mm:v})} onLiveChange={v=>patchDuct(idx,{height_mm:v})} unit="mm" step={10} />
                    <NumInput label="Length" value={duct.length_m}  onChange={v=>patchDuct(idx,{length_m:v})}  onLiveChange={v=>patchDuct(idx,{length_m:v})}  unit="m"  step={0.5} />
                    <NumInput label="No. of 90° Elbows" value={duct.elbows} onChange={v=>patchDuct(idx,{elbows:v})} onLiveChange={v=>patchDuct(idx,{elbows:v})} step={1} min={0} />
                  </div>

                  {/* Branch toggle — only from Duct 2 onwards */}
                  {idx>0&&(
                    <div style={{ display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
                      <span style={{ fontSize:12, fontWeight:600, color:"#475569", fontFamily:"Inter,sans-serif" }}>Branch Power Division:</span>
                      <div style={{ display:"flex", gap:6 }}>
                        {[{v:true,label:"Included"},{v:false,label:"Not Included"}].map(o=>(
                          <button key={String(o.v)} type="button" onClick={()=>patchDuct(idx,{branchIncluded:o.v})}
                            style={{ padding:"4px 12px", borderRadius:99, fontSize:12, fontWeight:700, cursor:"pointer", fontFamily:"Inter,sans-serif",
                              border:`1.5px solid ${(!!duct.branchIncluded)===o.v?"#8B5CF6":"#CBD5E1"}`,
                              background:(!!duct.branchIncluded)===o.v?"#8B5CF6":"#F8FAFC",
                              color:(!!duct.branchIncluded)===o.v?"#fff":"#64748B" }}>
                            {o.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {idx>0&&duct.branchIncluded&&(
                    <div style={{ padding:"8px 10px", borderRadius:8, border:"1px solid #E9D5FF", background:"#F8FAFC", fontSize:11.5, color:"#475569", fontFamily:"Inter,sans-serif" }}>
                      Branch: <strong>{duct.width_mm}×{duct.height_mm} mm</strong> (this duct) &nbsp;|&nbsp; Upstream: previous duct dims (auto)
                    </div>
                  )}
                  {idx>0&&duct.branchIncluded&&prevDuctB&&(
                    <div style={{ padding:"8px 10px", borderRadius:8, background:"#fff", border:"1px solid #E9D5FF", fontSize:11.5, color:"#334155", fontFamily:"Inter,sans-serif" }}>
                      A_branch = {Math.round(mmToFt(duct.width_mm)*mmToFt(duct.height_mm)*100)/100} ft²&nbsp;|&nbsp;
                      A_upstream = {Math.round(mmToFt(prevDuctB.width_mm)*mmToFt(prevDuctB.height_mm)*100)/100} ft²&nbsp;|&nbsp;
                      <strong>Branch IL = {branchDBv} dB</strong>
                    </div>
                  )}

                  {/* ② Lining + Termination */}
                  <div style={g2}>
                    <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
                      <label style={{ fontSize:11.5, fontWeight:600, color:"#475569", fontFamily:"Inter,sans-serif" }}>Duct Lining</label>
                      <div style={{ display:"flex", gap:8 }}>
                        {[{value:"unlined",label:"Unlined"},{value:"lined",label:"Lined"}].map(opt=>(
                          <button key={opt.value} type="button" onClick={()=>patchDuct(idx,{lining:opt.value})}
                            style={{
                              padding:"7px 18px", borderRadius:8, fontSize:13, fontWeight:600, cursor:"pointer",
                              fontFamily:"Inter,sans-serif", transition:"all .15s",
                              border:`1.5px solid ${duct.lining===opt.value?"#8B5CF6":"#E2E8F0"}`,
                              background:duct.lining===opt.value?"#EDE9FE":"#fff",
                              color:duct.lining===opt.value?"#7C3AED":"#64748B",
                            }}>{opt.label}</button>
                        ))}
                      </div>
                    </div>
                    <SelectInput label="Termination" value={duct.terminationType} onChange={v=>patchDuct(idx,{terminationType:v})}
                      options={[{value:"wall",label:"In wall / louver"},{value:"free_space",label:"Free space"}]} />
                  </div>

                  {/* ③ Lined duct extras: thickness + Coeff A override */}
                  {lined && (
                    <div style={{ background:"#F8F5FF", borderRadius:8, border:"1px solid #DDD6FE", padding:12, display:"flex", flexDirection:"column", gap:10 }}>
                      <div style={{ display:"flex", alignItems:"flex-start", justifyContent:"space-between", flexWrap:"wrap", gap:8 }}>
                        <div>
                          <p style={{ fontSize:12, fontWeight:700, color:"#4C1D95", fontFamily:"Inter,sans-serif", margin:"0 0 2px" }}>
                            Formula: IL = B × (P/S)<sup>C</sup> × t<sup>D</sup> × l
                          </p>
                          <p style={{ fontSize:11, color:"#6D28D9", fontFamily:"Inter,sans-serif", margin:0, lineHeight:1.5 }}>
                            B = Coeff A (manufacturer) · C = Coeff B (constant) · D = Coeff C (constant)<br/>
                            t = lining thickness (in) · l = duct length (ft)
                          </p>
                        </div>
                        <div style={{ minWidth:160 }}>
                          <NumInput label="Lining Thickness" value={duct.liningThickness_in}
                            onChange={v=>patchDuct(idx,{liningThickness_in:v})}
                            onLiveChange={v=>patchDuct(idx,{liningThickness_in:v})}
                            unit="in" step={0.5} min={0.5}/>
                        </div>
                      </div>

                      {/* Coeff A override — live */}
                      <div>
                        <p style={{ fontSize:10.5, fontWeight:700, color:"#2563EB", fontFamily:"Inter,sans-serif", margin:"0 0 5px" }}>
                          Override Coeff A (B) per band — leave 0 to use default
                        </p>
                        <BandGrid
                          values={duct.coeffA}
                          onChange={v=>patchDuctCoeffA(idx,v)}
                          onLiveChange={v=>patchDuctCoeffA(idx,v)}
                          highlightColor="#7C3AED"
                        />
                      </div>
                    </div>
                  )}

                  {/* ④ Elbow IL table — always visible when elbows > 0 */}
                  {Number(duct.elbows) > 0 && (
                    <div style={{ background:"#FFFBEB", borderRadius:8, border:"1px solid #FDE68A", padding:12 }}>
                      <p style={{ fontSize:11.5, fontWeight:700, color:"#92400E", fontFamily:"Inter,sans-serif", margin:"0 0 8px" }}>
                        Elbow IL Lookup — {lined?"Lined":"Unlined"} · per 90° elbow (dB) · {Number(duct.elbows)} elbow{Number(duct.elbows)!==1?"s":""}
                        <span style={{ fontWeight:500, color:"#B45309" }}> · highlighted row = current duct width</span>
                      </p>
                      <div style={{ overflowX:"auto" }}>
                        <table style={{ borderCollapse:"collapse", minWidth:520 }}>
                          <thead>
                            <tr>
                              <th style={{ padding:"5px 10px", textAlign:"left", fontSize:10.5, fontWeight:700, color:"#78350F", background:"#FDE68A", border:"1px solid #FCD34D", whiteSpace:"nowrap" }}>Width range</th>
                              {BANDS.map(b=><th key={b} style={{ padding:"5px 8px", textAlign:"center", fontSize:10.5, fontWeight:700, color:"#78350F", background:"#FDE68A", border:"1px solid #FCD34D", minWidth:44 }}>{b} Hz</th>)}
                            </tr>
                          </thead>
                          <tbody>
                            {elbowTbl.map((row,r)=>(
                              <tr key={r} style={{ background:r===ri?"#FEF3C7":"#fff" }}>
                                <td style={{ padding:"5px 10px", fontSize:11.5, fontWeight:r===ri?700:400, color:"#78350F", border:"1px solid #FDE68A", whiteSpace:"nowrap" }}>{ELBOW_WIDTH_RANGES[r]}</td>
                                {row.map((v,c)=><td key={c} style={{ padding:"5px 8px", textAlign:"center", fontSize:12, fontWeight:r===ri?700:400, color:r===ri?"#92400E":"#374151", border:"1px solid #FDE68A" }}>{v}</td>)}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* ⑤ Live IL result preview */}
                  {hasGeom && (
                    <div style={{ background:"#F0FDF4", borderRadius:10, border:"1px solid #86EFAC", padding:14 }}>
                      <p style={{ fontSize:12, fontWeight:700, color:"#15803D", fontFamily:"Plus Jakarta Sans,sans-serif", margin:"0 0 10px", display:"flex", alignItems:"center", gap:6 }}>
                        <span style={{ fontSize:14 }}>📉</span> Live Duct IL — {lined?"Lined":"Unlined"} · results update instantly
                      </p>

                      {ductBandObj && (
                        <div style={{ marginBottom:10 }}>
                          <p style={{ fontSize:10.5, fontWeight:700, color:"#166534", fontFamily:"Inter,sans-serif", margin:"0 0 5px" }}>
                            {lined?"Lined Duct IL (dB)":"Unlined Duct IL (dB)"}
                          </p>
                          <BandGrid values={ductBandObj} onChange={()=>{}} readOnly highlightColor="#16A34A"/>
                        </div>
                      )}

                      {elbowBandObj && (
                        <div style={{ marginBottom:10 }}>
                          <p style={{ fontSize:10.5, fontWeight:700, color:"#166534", fontFamily:"Inter,sans-serif", margin:"0 0 5px" }}>
                            Elbow IL — {Number(duct.elbows)} × 90° elbow{Number(duct.elbows)!==1?"s":""} (dB)
                          </p>
                          <BandGrid values={elbowBandObj} onChange={()=>{}} readOnly highlightColor="#16A34A"/>
                        </div>
                      )}

                      {idx>0 && duct.branchIncluded && branchDBv !== 0 && (
                        <div style={{ marginBottom:10 }}>
                          <p style={{ fontSize:10.5, fontWeight:700, color:"#166534", fontFamily:"Inter,sans-serif", margin:"0 0 5px" }}>
                            Branch Power Division IL (dB)
                          </p>
                          <BandGrid values={Object.fromEntries(BAND_KEYS.map(k=>[k, branchDBv]))} onChange={()=>{}} readOnly highlightColor="#16A34A"/>
                        </div>
                      )}

                      {totalBandObj && ((ductBandObj && elbowBandObj) || (idx>0 && duct.branchIncluded && branchDBv !== 0)) && (
                        <div style={{ borderTop:"1.5px solid #86EFAC", paddingTop:10, marginTop:2 }}>
                          <p style={{ fontSize:10.5, fontWeight:700, color:"#15803D", fontFamily:"Inter,sans-serif", margin:"0 0 5px" }}>
                            Total Duct IL — Duct + Elbows{idx>0&&duct.branchIncluded?" + Branch":""} (dB)
                          </p>
                          <BandGrid values={totalBandObj} onChange={()=>{}} readOnly highlightColor="#047857"/>
                        </div>
                      )}
                    </div>
                  )}

                </div>
              </div>
            );
          })}

          {/* Add duct button */}
          <button type="button" onClick={addDuct}
            style={{ display:"flex", alignItems:"center", gap:8, padding:"9px 16px", borderRadius:9, border:"1.5px dashed #8B5CF6", background:"#8B5CF608", color:"#7C3AED", fontSize:13, fontWeight:600, cursor:"pointer", fontFamily:"Inter,sans-serif", alignSelf:"flex-start" }}>
            <Plus size={15}/> Add Another Duct
          </button>
        </div>
      </Section>}

      {/* ── 3. End Reflection Factor — only for exhaust/intake paths ── */}
      {DUCT_PATHS.includes(form.noisePath) && <Section icon={Waves} title="End Reflection Factor" color="#06B6D4" defaultOpen={false}>
        <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
          <div style={{ background:"#ECFEFF", borderRadius:10, padding:"12px 14px", border:"1px solid #A5F3FC", fontSize:12.5, color:"#0E7490", fontFamily:"Inter,sans-serif" }}>
            <strong>ERL</strong> = 10·log₁₀[ 1 + (a₁·c₀ / π·f·D)² ] × −1 &nbsp;&nbsp;
            where D = √(4·Area/π) in ft, a₁ = 0.7, c₀ = 1125.33 ft/s
          </div>
          <div style={g2}>
            <NumInput label="Duct Width"  value={form.erl.width_mm}  onChange={v=>setErl("width_mm",v)}  onLiveChange={v=>setErl("width_mm",v)}  unit="mm" step={10} />
            <NumInput label="Duct Height" value={form.erl.height_mm} onChange={v=>setErl("height_mm",v)} onLiveChange={v=>setErl("height_mm",v)} unit="mm" step={10} />
          </div>
          {(() => {
            const erlVals = calcERL(form.erl.width_mm, form.erl.height_mm);
            if (!erlVals) return (
              <div style={{ fontSize:12.5, color:"#64748B", fontFamily:"Inter,sans-serif", padding:"8px 0" }}>
                Enter duct width and height to see End Reflection Loss per octave band.
              </div>
            );
            const erlObj = Object.fromEntries(BAND_KEYS.map((k,i)=>[k, erlVals[i]]));
            return (
              <div style={{ background:"#ECFEFF", borderRadius:10, padding:"14px", border:"1px solid #A5F3FC" }}>
                <BandGrid
                  label="End Reflection Loss (dB)"
                  values={erlObj}
                  onChange={()=>{}}
                  readOnly
                  highlightColor="#0891B2"
                />
              </div>
            );
          })()}
        </div>
      </Section>}

      {/* ── 4 & 5. Space Room OR Distance Effect — toggle ── */}
      <div style={{ background:"#fff", borderRadius:12, border:"1px solid #E2E8F0", padding:"13px 16px" }}>
        <p style={{ fontSize:11, fontWeight:700, color:"#475569", textTransform:"uppercase", letterSpacing:".05em", fontFamily:"Inter,sans-serif", margin:"0 0 10px" }}>
          Room / Distance Method — choose one
        </p>
        <div style={{ display:"flex", gap:8 }}>
          {[{value:"spaceRoom",label:"Space Room"},{value:"distanceEffect",label:"Distance Effect"}].map(opt=>(
            <button key={opt.value} type="button" onClick={()=>setForm(f=>({...f,roomOrDistance:opt.value}))}
              style={{
                padding:"7px 18px", borderRadius:8,
                border:`1.5px solid ${form.roomOrDistance===opt.value?"#3B82F6":"#E2E8F0"}`,
                background:form.roomOrDistance===opt.value?"#EFF6FF":"#fff",
                color:form.roomOrDistance===opt.value?"#2563EB":"#64748B",
                fontSize:13, fontWeight:600, cursor:"pointer", fontFamily:"Inter,sans-serif", transition:"all .15s",
              }}>{opt.label}</button>
          ))}
        </div>
      </div>

      {form.roomOrDistance === "spaceRoom" && <Section icon={Box} title="Space Room" color="#3B82F6" defaultOpen={false}>
        <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
          <div style={g4}>
            <NumInput label="Length"          value={form.room.length_m}   onChange={v=>setRm("length_m",v)}   onLiveChange={v=>setRm("length_m",v)}   unit="m" step={0.5} />
            <NumInput label="Width"           value={form.room.width_m}    onChange={v=>setRm("width_m",v)}    onLiveChange={v=>setRm("width_m",v)}    unit="m" step={0.5} />
            <NumInput label="Ceiling Height"  value={form.room.height_m}   onChange={v=>setRm("height_m",v)}   onLiveChange={v=>setRm("height_m",v)}   unit="m" step={0.5} />
            <NumInput label="Distance to Receiver" value={form.room.distance_m} onChange={v=>setRm("distance_m",v)} onLiveChange={v=>setRm("distance_m",v)} unit="m" step={0.5} min={0.5} />
            <NumInput label="Slab Thickness" value={form.room.slab_mm}   onChange={v=>setRm("slab_mm",v)}   onLiveChange={v=>setRm("slab_mm",v)}   unit="mm" step={10} min={0} />
          </div>
          <div style={{ background:"#EFF6FF", borderRadius:10, padding:"10px 14px", border:"1px solid #BFDBFE", display:"flex", alignItems:"flex-start", gap:8, fontSize:12.5, color:"#1D4ED8", fontFamily:"Inter,sans-serif" }}>
            <Info size={15} style={{ marginTop:1, flexShrink:0 }} />
            <span>Schultz Room Equation: L<sub>p</sub> = L<sub>w</sub> − 10·log(r) − 5·log(V) − 3·log(f) + 12 &nbsp;·&nbsp; Volume = {round1((form.room.length_m||0)*(form.room.width_m||0)*(form.room.height_m||0))} m³</span>
          </div>
          {schultzBandObj ? (
            <div style={{ background:"#EFF6FF", borderRadius:10, padding:"14px", border:"1px solid #BFDBFE" }}>
              <BandGrid label="Live Schultz Offset per Octave Band (dB)" values={schultzBandObj} onChange={()=>{}} readOnly highlightColor="#3B82F6"/>
            </div>
          ) : (
            <div style={{ fontSize:12.5, color:"#64748B", fontFamily:"Inter,sans-serif", padding:"8px 0" }}>
              Enter room dimensions and distance to see live Schultz correction per octave band.
            </div>
          )}
        </div>
      </Section>}

      {form.roomOrDistance === "distanceEffect" && <Section icon={Navigation} title="Distance Effect" color="#10B981" defaultOpen={false}>
        <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
          <div style={{ background:"#ECFDF5", borderRadius:10, padding:"12px 14px", border:"1px solid #A7F3D0", fontSize:12.5, color:"#065F46", fontFamily:"Inter,sans-serif" }}>
            <strong>IL</strong> = 10·log₁₀(Q / 4πr²) &nbsp;&nbsp;
            where Q = directivity factor, r = distance from source to receiver (m)
          </div>
          <div style={g2}>
            <NumInput label="Distance to Receiver" value={form.distanceEffect.distance_m}  onChange={v=>setDE("distance_m",v)}  onLiveChange={v=>setDE("distance_m",v)}  unit="m" step={0.5} min={0.1} />
            <NumInput label="Slab Thickness" value={form.room.slab_mm}   onChange={v=>setRm("slab_mm",v)}   onLiveChange={v=>setRm("slab_mm",v)}   unit="mm" step={10} min={0} />
            <SelectInput label="Directivity Q" value={form.distanceEffect.directivity} onChange={v=>setDE("directivity",parseFloat(v))}
              options={[
                {value:1, label:"Q=1 (free field / open space 4π)"},
                {value:2, label:"Q=2 (half space 2π — near wall/ground)"},
                {value:4, label:"Q=4 (quarter space — corner)"},
                {value:8, label:"Q=8 (eighth space — tri-corner)"},
              ]} />
          </div>
          {(() => {
            const deObj = calcDistanceEffect(form.distanceEffect.distance_m, form.distanceEffect.directivity);
            if (!deObj) return null;
            const singleVal = deObj[BAND_KEYS[0]];
            return (
              <div style={{ background:"#ECFDF5", borderRadius:10, padding:"14px", border:"1px solid #A7F3D0" }}>
                <p style={{ fontSize:11.5, fontWeight:700, color:"#065F46", fontFamily:"Inter,sans-serif", margin:"0 0 8px" }}>
                  Distance Correction = {singleVal} dB &nbsp;
                  <span style={{ fontWeight:400, color:"#047857" }}>(same value for all octave bands — frequency-independent)</span>
                </p>
                <BandGrid label="Distance Effect IL (dB)" values={deObj} onChange={()=>{}} readOnly highlightColor="#059669"/>
              </div>
            );
          })()}
        </div>
      </Section>}

      {/* ── 6. Receiver ── */}
      <Section icon={MapPin} title="Receiver Location" color="#EF4444">
        <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
          <div>
            <TextInput label="Receiver Description" value={form.receiver.description} onChange={v=>setRc("description",v)} placeholder="e.g. 3m from exhaust louver at nearest facade" />
          </div>

          {/* ── Rating Curve selector: NC / NR / dB(A) ── */}
          <div style={{ display:"flex", alignItems:"flex-start", gap:12, flexWrap:"wrap" }}>
            <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
              <label style={{ fontSize:11.5, fontWeight:600, color:"#475569", fontFamily:"Inter,sans-serif" }}>Rating Method</label>
              <div style={{ display:"flex", gap:6 }}>
                {[["NC","NC"],["NR","NR"],["dBA","dB(A) Limit"]].map(([val,label])=>(
                  <button key={val} type="button" onClick={()=>setRc("ncNrChoice",val)}
                    style={{
                      padding:"8px 16px", borderRadius:8, fontSize:12.5, fontWeight:700,
                      fontFamily:"Inter,sans-serif", cursor:"pointer",
                      border:`1.5px solid ${form.receiver.ncNrChoice===val?"#EF4444":"#E2E8F0"}`,
                      background:form.receiver.ncNrChoice===val?"#FEF2F2":"#fff",
                      color:form.receiver.ncNrChoice===val?"#EF4444":"#64748B",
                      transition:"all .15s", whiteSpace:"nowrap",
                    }}>{label}</button>
                ))}
              </div>
            </div>

            {/* Value input — changes based on method */}
            {form.receiver.ncNrChoice==="NC" && (
              <div style={{ flex:1, minWidth:140 }}>
                <NumInput label="Required NC" value={form.receiver.requiredNC}
                  onChange={v=>{ setRc("requiredNC",v); setLiveNCValue(v); }}
                  onLiveChange={v=>setLiveNCValue(v)}
                  step={1} unit="NC" min={15} />
              </div>
            )}
            {form.receiver.ncNrChoice==="NR" && (
              <div style={{ flex:1, minWidth:140 }}>
                <NumInput label="Required NR" value={form.receiver.requiredNR}
                  onChange={v=>{ setRc("requiredNR",v); setLiveNRValue(v); }}
                  onLiveChange={v=>setLiveNRValue(v)}
                  step={1} unit="NR" min={0} />
              </div>
            )}
            {form.receiver.ncNrChoice==="dBA" && (
              <div style={{ flex:1, minWidth:140 }}>
                <NumInput label="dB(A) Limit" value={form.receiver.required_dba} onChange={v=>setRc("required_dba",v)} onLiveChange={v=>setRc("required_dba",v)} step={1} unit="dB(A)" />
              </div>
            )}
          </div>

          {/* Band previews removed — values shown inline in summary table */}

          {SummaryTables}
        </div>
      </Section>

      {/* ── Rockwool Insulation Loss — shown for through_wall and through_ceiling_above only ── */}
      {["through_wall","through_ceiling_above"].includes(form.noisePath) && (() => {
        const rw       = form.rockwool || {};
        const rwAlpha  = rw.alpha || {};
        const rvcValues = calcRockwoolRVC(rw.length_m, rw.width_m, rw.height_m, rwAlpha);
        const setRW = (field, val) =>
          setForm(f => ({ ...f, rockwool: { ...f.rockwool, [field]: val } }));
        const setRWAlpha = (bandKey, val) =>
          setForm(f => ({ ...f, rockwool: { ...f.rockwool, alpha: { ...f.rockwool.alpha, [bandKey]: val } } }));

        return (
          <Section icon={Layers} title="Rockwool Insulation Loss" color="#F59E0B" defaultOpen={true}>
            <div style={{ display:"flex", flexDirection:"column", gap:16 }}>

              {/* Rockwool type — free text */}
              <div>
                <p style={{ fontSize:12, fontWeight:700, color:"#334155", fontFamily:"Plus Jakarta Sans,sans-serif", margin:"0 0 6px" }}>
                  Rockwool Type
                </p>
                <input
                  type="text"
                  placeholder="e.g. 100mm Rockwool Flexi Slab 48kg/m³"
                  value={rw.type || ""}
                  onChange={e => setRW("type", e.target.value)}
                  style={{
                    width:"100%", maxWidth:420, padding:"9px 13px", borderRadius:9, fontSize:13.5,
                    fontFamily:"Inter,sans-serif", border:"1.5px solid #FCD34D",
                    outline:"none", background:"#FFFDF0", color:"#1E293B", boxSizing:"border-box",
                    transition:"border .15s",
                  }}
                  onFocus={e=>{ e.target.style.borderColor="#F59E0B"; e.target.style.background="#fff"; }}
                  onBlur={e=>{ e.target.style.borderColor="#FCD34D"; e.target.style.background="#FFFDF0"; }}
                />
                <p style={{ fontSize:11, color:"#94A3B8", margin:"5px 0 0", fontFamily:"Inter,sans-serif" }}>
                  Describe the insulation material — saved to report.
                </p>
              </div>

              {/* Generator room dimensions */}
              <div>
                <p style={{ fontSize:12, fontWeight:700, color:"#334155", fontFamily:"Plus Jakarta Sans,sans-serif", margin:"0 0 10px" }}>
                  Generator Room Dimensions
                </p>
                <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:10 }}>
                  {[
                    { label:"Room Length (L)", field:"length_m", unit:"m", placeholder:"e.g. 7.9" },
                    { label:"Room Width (W)",  field:"width_m",  unit:"m", placeholder:"e.g. 4.8" },
                    { label:"Height to Ceiling (H)", field:"height_m", unit:"m", placeholder:"e.g. 3.5" },
                  ].map(({label, field, unit, placeholder}) => (
                    <div key={field}>
                      <p style={{ fontSize:11, fontWeight:700, color:"#78350F", margin:"0 0 5px", fontFamily:"Inter,sans-serif" }}>{label}</p>
                      <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          placeholder={placeholder}
                          value={rw[field] || ""}
                          onChange={e => setRW(field, e.target.value)}
                          style={{
                            flex:1, padding:"9px 11px", borderRadius:8, fontSize:13,
                            fontFamily:"Inter,sans-serif", border:"1.5px solid #FCD34D",
                            outline:"none", background:"#FFFDF0", color:"#1E293B",
                            boxSizing:"border-box",
                          }}
                          onFocus={e=>{ e.target.style.borderColor="#F59E0B"; e.target.style.background="#fff"; }}
                          onBlur={e=>{ e.target.style.borderColor="#FCD34D"; e.target.style.background="#FFFDF0"; }}
                        />
                        <span style={{ fontSize:12, color:"#92400E", fontFamily:"Inter,sans-serif", whiteSpace:"nowrap", fontWeight:600 }}>{unit}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Per-band alpha input + RVC result */}
              <div style={{ background:"#FFFBEB", borderRadius:10, padding:"14px 16px", border:"1px solid #FDE68A" }}>
                <p style={{ fontSize:11, fontWeight:700, color:"#92400E", margin:"0 0 4px",
                  fontFamily:"Inter,sans-serif", textTransform:"uppercase", letterSpacing:".04em" }}>
                  Absorption Coefficient (αs) &amp; Room Volume Correction
                </p>
                <p style={{ fontSize:11, color:"#B45309", margin:"0 0 12px", fontFamily:"Inter,sans-serif" }}>
                  Type αs per octave band (yellow) — Room Volume Correction result appears live (green).
                </p>

                <div style={{ display:"grid", gridTemplateColumns:"repeat(8,1fr)", gap:6 }}>
                  {BAND_KEYS.map((k, i) => (
                    <div key={k} style={{ textAlign:"center" }}>
                      {/* Band label */}
                      <div style={{ fontSize:10, fontWeight:700, color:"#78350F",
                        fontFamily:"Inter,sans-serif", marginBottom:5 }}>
                        {BANDS[i]} Hz
                      </div>
                      {/* αs input — yellow */}
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="1"
                        value={rwAlpha[k] ?? ""}
                        onChange={e => setRWAlpha(k, e.target.value)}
                        style={{
                          width:"100%", padding:"7px 2px", borderRadius:6, fontSize:12,
                          fontFamily:"Inter,sans-serif", border:"1.5px solid #FCD34D",
                          outline:"none", background:"#FEF9C3", color:"#92400E",
                          textAlign:"center", boxSizing:"border-box", fontWeight:700,
                        }}
                        onFocus={e=>{ e.target.style.borderColor="#F59E0B"; e.target.style.background="#fff"; }}
                        onBlur={e=>{ e.target.style.borderColor="#FCD34D"; e.target.style.background="#FEF9C3"; }}
                      />
                      {/* RVC result — green chip */}
                      <div style={{
                        marginTop:5, padding:"6px 2px", borderRadius:6, fontSize:12,
                        fontFamily:"Inter,sans-serif", fontWeight:700, textAlign:"center",
                        background: rvcValues && rvcValues[i] != null ? "#D1FAE5" : "#F1F5F9",
                        color:      rvcValues && rvcValues[i] != null ? "#065F46" : "#94A3B8",
                        border: `1px solid ${rvcValues && rvcValues[i] != null ? "#6EE7B7" : "#E2E8F0"}`,
                      }}>
                        {rvcValues && rvcValues[i] != null
                          ? `${rvcValues[i] > 0 ? "+" : ""}${rvcValues[i]}`
                          : "—"}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Row labels */}
                <div style={{ display:"flex", justifyContent:"space-between", marginTop:8 }}>
                  <span style={{ fontSize:10, color:"#92400E", fontFamily:"Inter,sans-serif" }}>
                    ↑ αs (absorption coefficient)
                  </span>
                  <span style={{ fontSize:10, color:"#065F46", fontFamily:"Inter,sans-serif" }}>
                    ↑ Room Volume Correction (dB)
                  </span>
                </div>

                {(!rw.length_m || !rw.width_m || !rw.height_m) && (
                  <p style={{ fontSize:11, color:"#B45309", margin:"10px 0 0", fontFamily:"Inter,sans-serif", fontStyle:"italic" }}>
                    Enter room dimensions above to calculate Room Volume Correction.
                  </p>
                )}
              </div>

            </div>
          </Section>
        );
      })()}

      {/* ── 7. Attenuator — hidden for through-wall/door/ceiling paths ── */}
      {!["through_wall","through_door","through_ceiling_above","through_ceiling_below"].includes(form.noisePath) && <Section icon={Gauge} title="Attenuator / Acoustic Louver" color="#F59E0B" defaultOpen={false}>
        <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
          <div style={g3}>
            <TextInput label="Model" value={form.attenuator.model} onChange={v=>setA("model",v)} placeholder="e.g. A37" />
            <NumInput  label="Width"  value={form.attenuator.width_mm}  onChange={v=>setA("width_mm",v)}  unit="mm" step={100} />
            <NumInput  label="Height" value={form.attenuator.height_mm} onChange={v=>setA("height_mm",v)} unit="mm" step={100} />
          </div>
          <div style={g2}>
            <NumInput label="Length"        value={form.attenuator.length_mm}      onChange={v=>setA("length_mm",v)}        unit="mm" step={100} />
            <NumInput label="Pressure Drop" value={form.attenuator.pressureDrop_pa} onChange={v=>setA("pressureDrop_pa",v)} unit="Pa" step={5} />
          </div>
          <div style={{ background:"#FFFBEB", borderRadius:10, padding:"14px", border:"1px solid #FDE68A" }}>
            <BandGrid
              label="Attenuator Insertion Loss per Octave Band"
              values={form.attenuator.il}
              onChange={setAW}
              note="Enter positive values — e.g. 12 means 12 dB attenuation at that frequency."
              highlightColor="#D97706"
            />
          </div>
        </div>
      </Section>}

      </>)}

      {/* ── Download Modal — receives ALL paths for combined multi-path report ── */}
      {showDownloadModal && (
        <DownloadModal
          onClose={()=>setShowDownloadModal(false)}
          allForms={Object.fromEntries(Object.entries(forms).map(([k,f])=>([k,{...f,equipmentType}])))}
          allLiveLp={allLiveLp}
          project={project}
          equipmentType={equipmentType}
        />
      )}
    </div>
  );
}