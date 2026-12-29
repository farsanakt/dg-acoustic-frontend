import { useState, useCallback, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Wind, Waves, ChevronDown, ChevronUp, Calculator, Layers, Zap, Gauge } from "lucide-react";
import AHUReportDownload from "./AHUReportDownload";

/* ═══════════════════════════════════════════════════════════════════
   AHU ACOUSTIC CALCULATION SHEET
   Choose the unit type first — the sheet then shows only its paths:
     AHU        : Supply | Return
     MAHU       : Intake | Supply
     KMAHU      : Intake | Supply
     OAHU       : Intake | Supply
     Other AHUs : Intake | Supply | Return | Exhaust |
                  Radiated (Through Ceiling Above | Through Ceiling Below)
   Every path keeps its own independent calculation + ON/OFF switch.
   ═══════════════════════════════════════════════════════════════════ */

const BANDS     = [63, 125, 250, 500, 1000, 2000, 4000, 8000];
const BAND_KEYS = ["hz63","hz125","hz250","hz500","hz1000","hz2000","hz4000","hz8000"];

const A_WEIGHT_STD     = [-26.2,-16.1,-8.6,-3.2,0,1.2,1.0,-1.1];
const A_WEIGHT_DISPLAY = [26.2,16.1,8.6,3.2,0,-1.2,-1.0,1.1];
const ENV_CF           = [-4,-2,-1,0,0,0,0,0];

const LINED_DEFAULT = {
  A: [0.04, 0.08, 0.14, 0.22, 0.32, 0.40, 0.53, 0.53],
  B: [1.959, 1.41, 0.824, 0.5, 0.695, 0.802, 0.451, 0.219],
  C: [0.917, 0.941, 1.079, 1.087, 0, 0, 0, 0],
};

const ELBOW_UNLINED_TBL = [
  [0,0,0,1,5,8,4,3],[0,1,5,5,8,4,3,3],[0,5,5,8,4,3,3,3],[1,5,8,4,3,3,3,3],
];
const ELBOW_LINED_TBL = [
  [0,0,0,1,6,11,10,10],[0,1,6,6,11,10,10,10],[0,6,6,11,10,10,10,10],[1,6,11,10,10,10,10,10],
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

// ═══ NOISE CRITERIA TABLES — identical to the DG acoustic input form (exact values, every NC / NR level) ═══
// NC: each row { nc, left[8] (per-band dB limit, Receiver Location), dba[8], dbaTotal }  — NC 15–80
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

// NR: each row { nr, left[8] }  — NR 0–130 (Table 5, Sound Pressure Level for each NR level)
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

// Nearest NC / NR level (same lookup as the DG form)
function findRowByNC(nc){
  const v=Number(nc)||15;
  return NC_ROWS.reduce((best,row)=>Math.abs(row.nc-v)<Math.abs(best.nc-v)?row:best);
}
function getNCCriteria(nc){ return findRowByNC(nc).left; }
function findRowByNR(nr){
  const v=Number(nr)||0;
  return NR_ROWS.reduce((best,row)=>Math.abs(row.nr-v)<Math.abs(best.nr-v)?row:best);
}
function getNRCriteria(nr){ return findRowByNR(nr).left; }
// Lowest NC curve not exceeded in any band
function calcNCRating(lp){
  const sorted=[...NC_ROWS].sort((a,b)=>a.nc-b.nc);
  for(const row of sorted){ if(!lp.some((v,i)=>v>row.left[i])) return row.nc; }
  return ">80";
}
// Lowest NR curve not exceeded in any band
function calcNRRating(lp){
  const sorted=[...NR_ROWS].sort((a,b)=>a.nr-b.nr);
  for(const row of sorted){ if(!lp.some((v,i)=>v>row.left[i])) return row.nr; }
  return ">130";
}
// Receiver criterion — NC / NR / dB(A) limit (same options as the DG form)
function evalCriterion(form,combined){
  const mode=form.ncNrChoice==="NR"?"NR":form.ncNrChoice==="dBA"?"dBA":"NC";
  const num=(v,d)=>(v===undefined||v===null||v===""||isNaN(Number(v)))?d:Number(v);
  if(mode==="NR"){
    const req=num(form.requiredNR,40), reqVals=getNRCriteria(req), rating=calcNRRating(combined);
    return {mode,req,reqText:"NR "+req,reqVals,rating,ratingText:"NR "+rating,
      pass:typeof rating==="number"&&rating<=req,addlRed:combined.map((v,i)=>r1(v-reqVals[i])),totalDBA:null};
  }
  if(mode==="dBA"){
    const req=num(form.required_dba,40);
    const total=10*Math.log10(combined.reduce((s,lp,i)=>s+Math.pow(10,((lp||0)+A_WEIGHT_STD[i])/10),0));
    return {mode,req,reqText:req+" dB(A)",reqVals:null,rating:total,ratingText:r2(total)+" dB(A)",
      pass:total<=req,addlRed:null,totalDBA:total};
  }
  const req=num(form.requiredNC,40), reqVals=getNCCriteria(req), rating=calcNCRating(combined);
  return {mode,req,reqText:"NC "+req,reqVals,rating,ratingText:"NC "+rating,
    pass:typeof rating==="number"&&rating<=req,addlRed:combined.map((v,i)=>r1(v-reqVals[i])),totalDBA:null};
}

const ERL_ANCHORS={
  15:[47.0,36.0,29.0,22.0,17.0,14.0,12.0,11.0],
  18:[50.2,39.2,32.2,25.2,21.0,18.0,16.0,15.0],
  20:[51.0,40.0,33.0,26.0,22.0,19.0,17.0,16.0],
  25:[54.0,44.0,37.0,31.0,27.0,24.0,22.0,21.0],
  30:[57.0,48.0,41.0,35.0,31.0,29.0,28.0,27.0],
};
// NC-10 … NC-30 (every integer): anchors are exact; NC-21…24, NC-26…29 are linearly interpolated
// between neighbouring anchors (e.g. NC-21 = 51.6/40.8/33.8/27/23/20/18/17 as in the calculation sheet);
// NC-10…14 are extrapolated with the NC-15→NC-20 slope.
const ERL_TABLE=(()=>{
  const t={}, ks=[15,18,20,25,30];
  const rd=v=>Math.round(v*100)/100;
  for(let n=10;n<=30;n++){
    if(ERL_ANCHORS[n]){ t[`NC-${n}`]=ERL_ANCHORS[n]; continue; }
    let lo,hi;
    if(n<15){ lo=15; hi=20; }
    else { lo=ks.filter(k=>k<n).pop(); hi=ks.find(k=>k>n); }
    t[`NC-${n}`]=ERL_ANCHORS[lo].map((v,i)=>rd(v+(ERL_ANCHORS[hi][i]-v)*(n-lo)/(hi-lo)));
  }
  t["NC-35"]=[60.0,52.0,45.0,40.0,36.0,34.0,33.0,32.0];
  t["NC-40"]=[64.0,56.0,50.0,45.0,41.0,39.0,38.0,37.0];
  return t;
})();
function getERL(ncRating){ return ERL_TABLE[ncRating]||ERL_TABLE["NC-18"]; }
// ERL Case 2 (NC Sheet Method):
// Returns the NC criterion Lp values directly.
// These are log-combined with the path Lp total:
//   Final_Lp = 10*log10(10^(PathLp/10) + 10^(NC_criterion/10))
// This matches the Excel "End Reflection Factor" row exactly.
function calcERLNC(ncRating){
  return ERL_TABLE[ncRating]||ERL_TABLE["NC-18"];
}


function calcERLAcoustic(w_mm,h_mm){
  const W_ft=(w_mm||0)/304.8,H_ft=(h_mm||0)/304.8;
  if(!W_ft||!H_ft) return ZERO8();
  const A_ft2=W_ft*H_ft,D_ft=Math.sqrt(4*A_ft2/Math.PI),c0=1125.33,a1=0.7;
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
  return preTotalLpArr.map((v,i)=>r2(10*Math.log10(Math.pow(10,v/10)+Math.pow(10,nc[i]/10))));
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
const emptyBand =()=>({hz63:0,hz125:0,hz250:0,hz500:0,hz1000:0,hz2000:0,hz4000:0,hz8000:0});

function computeNonAWeighted(arr){return arr.map((v,i)=>r1((v||0)-A_WEIGHT_STD[i]));}
function splToSwl(splArr,r_m){const r=Math.max(0.01,Number(r_m)||1);const corr=20*Math.log10(r)+11;return splArr.map(v=>r2((v||0)+corr));}
function swlToSwlA(swlArr){return swlArr.map((v,i)=>r2((v||0)+A_WEIGHT_STD[i]));}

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
function calcFlexIL(w_mm,len_m){return getFlexPerMetre(w_mm).map(v=>r2(-v*Number(len_m||0)));}
function calcSchultz(len,wid,hei,dist){
  const V=Number(len)*Number(wid)*Number(hei),r=Math.max(0.01,Number(dist)||1.5);
  if(V<=0) return ZERO8();
  return BANDS.map(f=>r2(-10*Math.log10(r)-5*Math.log10(V)-3*Math.log10(f)+12));
}
function calcDistEff(dist,Q=2){
  const r=Math.max(0.01,Number(dist)||1);
  return r2(10*Math.log10(Number(Q)/(4*Math.PI*r*r)));
}
function getRoomEff(mode,rL,rW,rH,rD,dD,dQ){
  if(mode==="spaceRoom") return calcSchultz(rL,rW,rH,rD);
  if(mode==="distEffect"){const s=calcDistEff(dD,dQ);return BANDS.map(()=>s);}
  return ZERO8();
}

/* ── UI table styles — identical to FCU ── */
const thS={border:"1px solid #E2E8F0",padding:"6px 8px",background:"#F1F5F9",fontWeight:700,color:"#475569",textAlign:"center",fontSize:12,whiteSpace:"nowrap"};
const tdS={border:"1px solid #E2E8F0",padding:"6px 8px",textAlign:"center",color:"#334155",fontSize:12};
const tdL={...tdS,textAlign:"left",fontWeight:600,whiteSpace:"nowrap",minWidth:220};

/* ── BandInput — same as FCU ── */
function BandInput({value,onCommit,color="#6366F1"}){
  const[local,setLocal]=useState(String(value??0));
  const[focus,setFocus]=useState(false);
  const prev=useRef(value);
  useEffect(()=>{if(!focus&&prev.current!==value){prev.current=value;setLocal(String(value??0));}},[value,focus]);
  const commit=()=>{setFocus(false);const f=isNaN(parseFloat(local))?0:parseFloat(local);setLocal(String(f));prev.current=f;onCommit(f);};
  return <input type="number" value={local} step="0.1"
    onFocus={e=>{setFocus(true);setLocal(String(value??0));setTimeout(()=>e.target.select(),0);}}
    onChange={e=>setLocal(e.target.value)}
    onBlur={commit}
    onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();commit();e.target.blur();}else if(e.key==="Tab"){commit();}}}
    style={{width:"100%",padding:"7px 4px",border:`1.5px solid ${focus?color:"#E2E8F0"}`,borderRadius:6,fontSize:12.5,fontWeight:600,color:"#0F172A",background:"#fff",outline:"none",textAlign:"center",MozAppearance:"textfield",boxShadow:focus?`0 0 0 3px ${color}1A`:"none"}}/>;
}

/* ── NumInput — same as FCU ── */
function NumInput({label,value,onChange,unit,step=0.1,min,color="#6366F1"}){
  const[local,setLocal]=useState(String(value??0));
  const[focus,setFocus]=useState(false);
  const prev=useRef(value);
  useEffect(()=>{if(!focus&&prev.current!==value){prev.current=value;setLocal(String(value??0));}},[value,focus]);
  const commit=()=>{setFocus(false);const f=isNaN(parseFloat(local))?0:parseFloat(local);setLocal(String(f));prev.current=f;onChange(f);};
  return(
    <div style={{display:"flex",flexDirection:"column",gap:4}}>
      {label&&<label style={{fontSize:11.5,fontWeight:600,color:"#475569"}}>{label}</label>}
      <div style={{position:"relative"}}>
        <input type="number" value={focus?local:String(value??0)} min={min} step={step}
          onFocus={e=>{setFocus(true);setLocal(String(value??0));setTimeout(()=>e.target.select(),0);}}
          onChange={e=>setLocal(e.target.value)}
          onBlur={commit}
          onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();commit();e.target.blur();}else if(e.key==="Tab"){commit();}}}
          style={{width:"100%",padding:unit?"9px 36px 9px 10px":"9px 10px",border:`1.5px solid ${focus?color:"#E2E8F0"}`,borderRadius:7,fontSize:13.5,background:"#fff",color:"#0F172A",outline:"none",MozAppearance:"textfield",boxShadow:focus?`0 0 0 3px ${color}1A`:"none"}}/>
        {unit&&<span style={{position:"absolute",right:8,top:"50%",transform:"translateY(-50%)",fontSize:10.5,color:"#94A3B8",pointerEvents:"none"}}>{unit}</span>}
      </div>
    </div>
  );
}

/* ── SelectInput — same as FCU ── */
function SelectInput({label,value,onChange,options}){
  return(
    <div style={{display:"flex",flexDirection:"column",gap:4}}>
      {label&&<label style={{fontSize:11.5,fontWeight:600,color:"#475569"}}>{label}</label>}
      <select value={value} onChange={e=>onChange(e.target.value)} style={{padding:"9px 10px",border:"1.5px solid #E2E8F0",borderRadius:7,fontSize:13.5,background:"#fff",color:"#0F172A",outline:"none",cursor:"pointer"}}>
        {options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

/* ── Section — same as FCU ── */
function Section({icon:Icon,title,color="#6366F1",badge,children,defaultOpen=true,onToggle,isOn}){
  const[open,setOpen]=useState(defaultOpen);
  const hasToggle=onToggle!==undefined;
  return(
    <div style={{background:"#fff",borderRadius:14,border:"1px solid #E2E8F0",overflow:"hidden",boxShadow:"0 1px 4px rgba(0,0,0,.05)"}}>
      <button onClick={()=>setOpen(o=>!o)} type="button" style={{width:"100%",display:"flex",alignItems:"center",justifyContent:"space-between",padding:"13px 16px",background:`${color}0D`,border:"none",borderBottom:open?"1px solid #E2E8F0":"none",cursor:"pointer"}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          <div style={{width:30,height:30,borderRadius:8,background:`${color}22`,display:"flex",alignItems:"center",justifyContent:"center"}}><Icon size={15} color={color}/></div>
          <span style={{fontFamily:"Plus Jakarta Sans,sans-serif",fontWeight:700,fontSize:13.5,color:"#0F172A"}}>{title}</span>
          {badge&&<span style={{fontSize:11,fontWeight:700,padding:"2px 8px",borderRadius:99,background:`${color}22`,color}}>{badge}</span>}
        </div>
        <div style={{display:"flex",alignItems:"center",gap:8}}>
          {hasToggle&&<div onClick={e=>{e.stopPropagation();onToggle();}} style={{display:"flex",alignItems:"center",gap:0,borderRadius:99,border:`1.5px solid ${isOn?color:"#CBD5E1"}`,overflow:"hidden",fontSize:11,fontWeight:700,cursor:"pointer"}}>
            <span style={{padding:"3px 10px",background:isOn?color:"#F8FAFC",color:isOn?"#fff":"#94A3B8",transition:"all .15s"}}>ON</span>
            <span style={{padding:"3px 10px",background:!isOn?"#64748B":"#F8FAFC",color:!isOn?"#fff":"#94A3B8",transition:"all .15s"}}>OFF</span>
          </div>}
          {open?<ChevronUp size={15} color="#94A3B8"/>:<ChevronDown size={15} color="#94A3B8"/>}
        </div>
      </button>
      <AnimatePresence initial={false}>
        {open&&<motion.div initial={{height:0,opacity:0}} animate={{height:"auto",opacity:1}} exit={{height:0,opacity:0}} transition={{duration:.2}} style={{overflow:"hidden"}}><div style={{padding:"16px 16px 18px"}}>{children}</div></motion.div>}
      </AnimatePresence>
    </div>
  );
}

/* ── ILTable — same as FCU ── */
function ILTable({rows}){
  return(
    <div style={{overflowX:"auto",marginTop:10}}>
      <table style={{borderCollapse:"collapse",width:"100%",minWidth:640}}>
        <thead><tr><th style={{...thS,textAlign:"left"}}>Parameter</th>{BANDS.map(b=><th key={b} style={thS}>{b} Hz</th>)}</tr></thead>
        <tbody>
          {rows.map((row,ri)=>{
            const isTotal=row.highlight==="total",isFinal=row.highlight==="final"||(row.highlight===true&&row.color),isHL=row.highlight===true&&!row.color;
            const bg=isTotal?"#FFF3E0":isFinal?"#E8F5E9":isHL?"#FFF9E6":ri%2===0?"#fff":"#F8FAFC";
            const fw=(isTotal||isFinal||isHL)?800:600;
            const textCol=isTotal?"#B45309":isFinal?(row.color||"#15803D"):isHL?"#92400E":(row.color||"#334155");
            return(
              <tr key={ri} style={{background:bg}}>
                <td style={{...tdL,color:textCol,fontWeight:fw,borderLeft:isTotal?"3px solid #F59E0B":isFinal?"3px solid "+(row.color||"#16A34A"):"none"}}>{row.label}</td>
                {(row.values||ZERO8()).map((v,ci)=><td key={ci} style={{...tdS,fontWeight:fw,color:textCol}}>{r2(v)}</td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ── NOISE_DATA_TYPES — same as FCU ── */
const NOISE_DATA_TYPES=[
  {v:"swlA",label:"SWL dB(A)", desc:"A-weighted Sound Power Level"},
  {v:"swl", label:"SWL dB",   desc:"Unweighted Sound Power Level"},
  {v:"splA",label:"SPL dB(A)",desc:"A-weighted Sound Pressure Level at distance r"},
  {v:"spl", label:"SPL dB",   desc:"Unweighted Sound Pressure Level at distance r"},
];

/* ── SWLTable — same as FCU ── */
function SWLTable({swlA,onSet,noiseDataType,onTypeChange,splMeasDist,onDistChange,swlAConverted,color="#6366F1"}){
  const arr=BAND_KEYS.map(k=>Number(swlA[k])||0);
  const nonA=computeNonAWeighted(swlAConverted||arr);
  const isSPL=noiseDataType==="splA"||noiseDataType==="spl";
  const inputLabel=NOISE_DATA_TYPES.find(t=>t.v===noiseDataType)?.label||"SWL dB(A)";
  return(
    <div style={{display:"flex",flexDirection:"column",gap:14}}>
      <div>
        <p style={{fontSize:11.5,fontWeight:600,color:"#475569",margin:"0 0 8px"}}>Noise Data Type</p>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          {NOISE_DATA_TYPES.map(t=>(
            <button key={t.v} type="button" onClick={()=>onTypeChange(t.v)}
              style={{padding:"6px 16px",borderRadius:9,fontSize:12.5,fontWeight:700,cursor:"pointer",
                border:`1.5px solid ${noiseDataType===t.v?color:"#E2E8F0"}`,
                background:noiseDataType===t.v?`${color}18`:"#F8FAFC",
                color:noiseDataType===t.v?color:"#64748B",
                display:"flex",flexDirection:"column",gap:1}}>
              <span>{t.label}</span>
              <span style={{fontSize:9.5,fontWeight:400,color:noiseDataType===t.v?color:"#94A3B8"}}>{t.desc}</span>
            </button>
          ))}
        </div>
      </div>
      {isSPL&&(
        <div style={{display:"flex",alignItems:"center",gap:16,padding:"10px 14px",borderRadius:9,background:"#F1F5F9",border:"1px solid #E2E8F0"}}>
          <span style={{fontSize:12,fontWeight:600,color:"#475569"}}>Measurement Distance (r)</span>
          <div style={{width:160}}><NumInput value={splMeasDist||1} unit="m" step={0.5} min={0.1} onChange={onDistChange} color={color}/></div>
          <span style={{fontSize:11.5,color:"#64748B"}}>SPL → SWL correction: <strong style={{color}}>{r2(20*Math.log10(Math.max(0.01,splMeasDist||1))+11)} dB</strong></span>
        </div>
      )}
      <div style={{overflowX:"auto"}}>
        <table style={{borderCollapse:"collapse",width:"100%",minWidth:640}}>
          <thead><tr><th style={{...thS,textAlign:"left"}}>Parameter</th>{BANDS.map(b=><th key={b} style={thS}>{b} Hz</th>)}</tr></thead>
          <tbody>
            <tr>
              <td style={tdL}>{inputLabel} — per octave band</td>
              {BAND_KEYS.map(k=><td key={k} style={{...tdS,padding:"3px"}}><BandInput value={swlA[k]??0} onCommit={v=>onSet({...swlA,[k]:v})} color={color}/></td>)}
            </tr>
            {isSPL&&<tr style={{background:"#EFF6FF"}}>
              <td style={{...tdL,color:"#1E40AF",fontWeight:700}}>→ Converted SWL dB(A)</td>
              {(swlAConverted||arr).map((v,i)=><td key={i} style={{...tdS,color:"#1E40AF",fontWeight:700}}>{v}</td>)}
            </tr>}
            {noiseDataType==="swl"&&<tr style={{background:"#EFF6FF"}}>
              <td style={{...tdL,color:"#1E40AF",fontWeight:700}}>→ SWL dB(A) (after A-weight)</td>
              {(swlAConverted||arr).map((v,i)=><td key={i} style={{...tdS,color:"#1E40AF",fontWeight:700}}>{v}</td>)}
            </tr>}
            <tr style={{background:"#F8FAFC"}}>
              <td style={tdL}>A-Weighting Correction</td>
              {A_WEIGHT_DISPLAY.map((v,i)=><td key={i} style={tdS}>{v}</td>)}
            </tr>
            <tr style={{background:"#E8F5E9"}}>
              <td style={{...tdL,color:"#1B5E20",fontWeight:700}}>Non A-Weighted SWL (dB)</td>
              {nonA.map((v,i)=><td key={i} style={{...tdS,color:"#1B5E20",fontWeight:700}}>{v}</td>)}
            </tr>
            <tr style={{background:"#FFF9E6"}}>
              <td style={{...tdL,color:"#92400E",fontWeight:700}}>ENV Correction Factor</td>
              {ENV_CF.map((v,i)=><td key={i} style={{...tdS,color:"#92400E",fontWeight:700}}>{v}</td>)}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ── RoomDistSelector — same as FCU ── */
function RoomDistSelector({value,onChange,color="#6366F1"}){
  return(
    <div style={{marginBottom:14}}>
      <p style={{fontSize:11.5,fontWeight:600,color:"#475569",margin:"0 0 8px"}}>Room / Distance Correction Method</p>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
        {[
          {v:"spaceRoom",label:"Space / Room Effect",desc:"−10log(r)−5log(V)−3log(f)+12"},
          {v:"distEffect",label:"Distance Effect",desc:"10·log(Q/4πr²) scalar"},
          {v:"none",label:"None",desc:"No correction"},
        ].map(o=>(
          <button key={o.v} onClick={()=>onChange(o.v)} type="button"
            style={{padding:"7px 14px",borderRadius:9,fontSize:12.5,fontWeight:700,
              border:`1.5px solid ${value===o.v?color:"#E2E8F0"}`,
              background:value===o.v?`${color}18`:"#F8FAFC",
              color:value===o.v?color:"#64748B",cursor:"pointer",display:"flex",flexDirection:"column",gap:2}}>
            <span>{o.label}</span>
            <span style={{fontSize:10,fontWeight:400,color:value===o.v?color:"#94A3B8"}}>{o.desc}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ── Default duct factory — same as FCU ── */
function defaultDuct(idx=0,prefix="Duct"){
  return{
    label:`${prefix} ${idx+1}`,
    type:"lined",
    width_mm:0,height_mm:0,length_m:0,
    elbows:0,
    branchIncluded:false,
    branches:1,
    upstreamW:0,upstreamH:0,
    liningThick:1,
    coeffA:emptyCoeffA(),
    showCoeff:false,
  };
}

/* ── calcDuctChain — same as FCU ── */
function calcDuctChain(ducts){
  return ducts.map((d,idx)=>{
    const isLined=d.type==="lined";
    const ductIL=isLined?calcLinedIL(d.width_mm,d.height_mm,d.length_m,d.liningThick,d.coeffA)
                        :calcUnlinedIL(d.width_mm,d.height_mm,d.length_m);
    const elbowN=Number(d.elbows)||0;
    const elbowIL=elbowN>0?calcElbowIL(d.width_mm,elbowN,isLined):ZERO8();
    const prev=idx>0?ducts[idx-1]:null;
    const branchDB=(d.branchIncluded&&prev)?calcBranchIL(d.width_mm,d.height_mm,prev.width_mm,prev.height_mm):0;
    const totalIL=BANDS.map((_,i)=>r2(ductIL[i]+elbowIL[i]+branchDB));
    return{ductIL,elbowIL,branchDB,totalIL,d,prevDuct:prev};
  });
}

/* ══════════════════════════════════════════════════════════════
   PATH DEFINITIONS
   ══════════════════════════════════════════════════════════════ */
const DUCTED_PATHS=[
  {key:"intake",  label:"Intake Air",  short:"Intake",  color:"#0EA5E9",textColor:"#0369A1",borderColor:"#BAE6FD",bg:"#E0F2FE",hbg:"#B8E8FC"},
  {key:"supply",  label:"Supply Air",  short:"Supply",  color:"#0E9F8E",textColor:"#065F46",borderColor:"#A7F3D0",bg:"#E3F8F5",hbg:"#C8F5EC"},
  {key:"return",  label:"Return Air",  short:"Return",  color:"#3B82F6",textColor:"#1E40AF",borderColor:"#BFDBFE",bg:"#EFF6FF",hbg:"#DBEAFE"},
  {key:"exhaust", label:"Exhaust Air", short:"Exhaust", color:"#F59E0B",textColor:"#92400E",borderColor:"#FDE68A",bg:"#FFFBEB",hbg:"#FEF3C7"},
];
const RADIATED_PATHS=[
  {key:"ceiling_above",label:"Through Ceiling Above",short:"Ceil Above",color:"#8B5CF6",textColor:"#5B21B6",borderColor:"#DDD6FE",bg:"#F5F3FF",hbg:"#EDE9FE"},
  {key:"ceiling_below",label:"Through Ceiling Below",short:"Ceil Below",color:"#EC4899",textColor:"#9D174D",borderColor:"#FBCFE8",bg:"#FDF2F8",hbg:"#FCE7F3"},
];
const ALL_PATHS=[...DUCTED_PATHS,...RADIATED_PATHS];

/* ── AHU unit types → which path sheets are shown ── */
const AHU_TYPES=[
  {key:"ahu",  label:"AHU",        title:"AHU",   paths:["supply","return"]},
  {key:"mahu", label:"MAHU",       title:"MAHU",  paths:["intake","supply"]},
  {key:"kmahu",label:"KMAHU",      title:"KMAHU", paths:["intake","supply"]},
  {key:"oahu", label:"OAHU",       title:"OAHU",  paths:["intake","supply"]},
  {key:"other",label:"Other AHUs", title:"AHU",   paths:["intake","supply","return","exhaust","ceiling_above","ceiling_below"]},
];

/* ── Default form for each path ── */
function defaultPathForm(pathDef){
  const isDucted=DUCTED_PATHS.some(p=>p.key===pathDef.key);
  return{
    on:true,
    requiredNC:40,
    ncNrChoice:"NC",requiredNR:40,required_dba:40,
    noiseDataType:"swlA",
    splMeasDist:1,
    swlA:emptyBand(),
    // Duct fields (ducted paths only)
    ...(isDucted?{
      ducts:[defaultDuct(0,pathDef.short)],ductOn:true,
      attOn:true,attenuator:{model:"",width_mm:0,height_mm:0,length_mm:0,pressureDrop_pa:0,il:emptyBand()},
      flexOn:true,flexW:200,flexLen:0,
      erlOn:true,erlCase:"case1",erlW:0,erlH:0,erlNC:"NC-18",
      grillDistOn:false,grillDistMode:"distEffect",grillDistDist:1,grillDistQ:2,
    }:{}),
    // Radiated fields (radiated paths only)
    ...(!isDucted?{
      material:"12.5mm Gypsum Board",
    }:{}),
    // Room / distance (all paths)
    roomMode:"spaceRoom",
    roomLen:0,roomWid:0,roomHei:0,roomDist:0,
    distDist:0,distQ:2,
  };
}

function defaultAllForms(){
  const f={};
  ALL_PATHS.forEach(p=>{f[p.key]=defaultPathForm(p);});
  return f;
}

/* ══════════════════════════════════════════════════════════════
   MAIN COMPONENT
   ══════════════════════════════════════════════════════════════ */
export default function AHUInputForm({project,savedState,onStateChange}){
  const[forms,setForms]=useState(()=>{const d=defaultAllForms();if(savedState&&savedState.forms){Object.keys(d).forEach(k=>{if(savedState.forms[k])d[k]={...d[k],...savedState.forms[k]};});}return d;});
  const[ahuType,setAhuType]=useState(()=>(savedState&&savedState.ahuType)||"ahu");
  const[activeKey,setActiveKey]=useState(()=>(savedState&&savedState.activeKey)||"supply");
  const[tab,setTab]=useState("input"); // "input" | "results"
  const[equip,setEquip]=useState(()=>({equipmentId:"",modelNumber:"",buildingRef:"",...((savedState&&savedState.equip)||{})}));
  // persist hook — lets the Equipment manager save / reload this sheet
  useEffect(()=>{ if(onStateChange) onStateChange({forms,ahuType,activeKey,equip}); },[forms,ahuType,activeKey,equip]); // eslint-disable-line

  /* visible paths for the chosen AHU type */
  const typeDef=AHU_TYPES.find(t=>t.key===ahuType)||AHU_TYPES[0];
  const visDucted  =DUCTED_PATHS.filter(p=>typeDef.paths.includes(p.key));
  const visRadiated=RADIATED_PATHS.filter(p=>typeDef.paths.includes(p.key));
  const chooseType=k=>{
    const t=AHU_TYPES.find(x=>x.key===k)||AHU_TYPES[0];
    setAhuType(k);
    if(!t.paths.includes(activeKey)){setActiveKey(t.paths[0]);setTab("input");}
  };
  /* only the paths of the chosen type go to the report */
  const reportForms=Object.fromEntries(Object.entries(forms).filter(([k])=>typeDef.paths.includes(k)));
  const reportEquip={...equip,ahuType:typeDef.key,ahuLabel:typeDef.title};

  const pathDef=ALL_PATHS.find(p=>p.key===activeKey);
  const form=forms[activeKey];
  const isDucted=DUCTED_PATHS.some(p=>p.key===activeKey);
  const C=pathDef.color,TC=pathDef.textColor,BC=pathDef.borderColor,BG=pathDef.bg;

  /* patch helper */
  const set=useCallback((k,v)=>setForms(all=>({...all,[activeKey]:{...all[activeKey],[k]:v}})),[activeKey]);

  /* duct helpers */
  const addDuct   =useCallback(()=>setForms(all=>{const f=all[activeKey];return{...all,[activeKey]:{...f,ducts:[...f.ducts,defaultDuct(f.ducts.length,pathDef.short)]}}}),[activeKey,pathDef]);
  const removeDuct=useCallback(idx=>setForms(all=>{const f=all[activeKey];return{...all,[activeKey]:{...f,ducts:f.ducts.filter((_,i)=>i!==idx)}}}),[activeKey]);
  const patchDuct =useCallback((idx,patch)=>setForms(all=>{const f=all[activeKey];return{...all,[activeKey]:{...f,ducts:f.ducts.map((d,i)=>i===idx?{...d,...patch}:d)}}}),[activeKey]);
  const patchCoeffA=useCallback((idx,k,v)=>setForms(all=>{const f=all[activeKey];return{...all,[activeKey]:{...f,ducts:f.ducts.map((d,i)=>i===idx?{...d,coeffA:{...d.coeffA,[k]:v}}:d)}}}),[activeKey]);

  /* ── SWL derivation ── */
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

  /* ── Ducted calcs ── */
  const ductResults  =isDucted?calcDuctChain(form.ductOn!==false?(form.ducts||[]):[]):[];
  const allDuctIL    =isDucted?BANDS.map((_,i)=>ductResults.reduce((s,r)=>s+r.totalIL[i],0)):ZERO8();
  const flexIL       =isDucted&&form.flexOn?calcFlexIL(form.flexW,form.flexLen):ZERO8();
  const erlVal       =isDucted&&form.erlOn?(form.erlCase==="case1"?calcERLAcoustic(form.erlW,form.erlH):calcERLNC(form.erlNC)):ZERO8();
  const grillDistEff =isDucted&&form.grillDistOn?getRoomEff(form.grillDistMode,"","","","",form.grillDistDist,form.grillDistQ):ZERO8();
  const roomEff      =getRoomEff(form.roomMode,form.roomLen,form.roomWid,form.roomHei,form.roomDist,form.distDist,form.distQ);
  /* Attenuator / Acoustic Louver IL (positive values = dB attenuation, subtracted from Lp — same as DG) */
  const attOn        =isDucted&&form.attOn!==false;
  const attArr       =attOn?BAND_KEYS.map(k=>Number(form.attenuator&&form.attenuator.il&&form.attenuator.il[k])||0):ZERO8();
  const hasAtt       =attArr.some(v=>v>0);
  const preTotalLpNoAtt=isDucted?SWL.map((_,i)=>r1(SWL[i]+ENV_CF[i]+allDuctIL[i]+flexIL[i]+grillDistEff[i]+roomEff[i])):null;
  const preTotalLp   =isDucted?SWL.map((_,i)=>r1(SWL[i]+ENV_CF[i]+allDuctIL[i]+flexIL[i]+grillDistEff[i]+roomEff[i]-attArr[i])):null;
  const totalLp      =isDucted&&preTotalLp?applyERL(preTotalLp,form.erlOn,form.erlCase,form.erlW,form.erlH,form.erlNC):null;

  const totalLpNoAtt =isDucted&&preTotalLpNoAtt?applyERL(preTotalLpNoAtt,form.erlOn,form.erlCase,form.erlW,form.erlH,form.erlNC):null;

  /* ── Radiated calcs ── */
  const ceilTL  =!isDucted?(FALSE_CEILING[form.material]||FALSE_CEILING["12.5mm Gypsum Board"]):null;
  const radTotalLp=!isDucted?SWL.map((_,i)=>r1(SWL[i]+(ceilTL?ceilTL[i]:0)+roomEff[i])):null;

  const finalLp=isDucted?totalLp:radTotalLp;
  const crit=(finalLp&&form.on)?evalCriterion(form,finalLp):null;
  const ncRating=crit?crit.rating:null;
  const ncRow={left:(crit&&crit.reqVals)?crit.reqVals:getNCCriteria(Number(form.requiredNC)||40)};
  const addlRed=crit?crit.addlRed:null;
  const ncPass=crit?crit.pass:false;
  const ncColor=ncRating===null?"#64748B":ncPass?"#16A34A":"#DC2626";
  const critNoAtt=(hasAtt&&totalLpNoAtt&&form.on)?evalCriterion(form,totalLpNoAtt):null;

  /* ── PathHeader — identical structure to FCU PathHeader ── */
  function PathHeader(){
    return(
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 16px",background:BG,borderRadius:"12px 12px 0 0",border:`1px solid ${BC}`,borderBottom:"none"}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          <Wind size={16} color={C}/>
          <span style={{fontFamily:"Plus Jakarta Sans,sans-serif",fontWeight:800,fontSize:14,color:TC}}>{pathDef.label}</span>
          <span style={{fontSize:11,fontWeight:600,color:TC,opacity:.7}}>{isDucted?"Ducted":"Radiated"}</span>
        </div>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          {crit&&<span style={{fontSize:12,fontWeight:800,color:ncColor,background:ncPass?"#F0FDF4":"#FEF2F2",border:`1.5px solid ${ncColor}`,borderRadius:8,padding:"3px 10px"}}>{crit.ratingText} {ncPass?"✓":"✗"}</span>}
          <button onClick={()=>set("on",!form.on)} type="button"
            style={{padding:"4px 14px",borderRadius:99,fontSize:12,fontWeight:700,border:`1.5px solid ${form.on?C:"#CBD5E1"}`,background:form.on?BG:"#F8FAFC",color:form.on?TC:"#94A3B8",cursor:"pointer"}}>
            {form.on?"✓ ON":"OFF"}
          </button>
        </div>
      </div>
    );
  }

  /* ── RoomInputs — same as FCU ── */
  function RoomInputs(){
    if(form.roomMode==="spaceRoom") return(
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:10,margin:"10px 0"}}>
        <NumInput label="Room Length (m)"      value={form.roomLen}  unit="m" onChange={v=>set("roomLen",v)}  color={C}/>
        <NumInput label="Room Width (m)"       value={form.roomWid}  unit="m" onChange={v=>set("roomWid",v)}  color={C}/>
        <NumInput label="Room Height (m)"      value={form.roomHei}  unit="m" onChange={v=>set("roomHei",v)}  color={C}/>
        <NumInput label="Dist to Receiver (m)" value={form.roomDist} unit="m" onChange={v=>set("roomDist",v)} color={C}/>
      </div>
    );
    if(form.roomMode==="distEffect") return(
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 2fr",gap:10,margin:"10px 0"}}>
        <NumInput label="Distance (m)"   value={form.distDist||1} unit="m" onChange={v=>set("distDist",v)} color={C}/>
        <NumInput label="Directivity Q"  value={form.distQ||2}   step={1}  onChange={v=>set("distQ",v)}    color={C}/>
        <div style={{display:"flex",alignItems:"flex-end",paddingBottom:4}}><span style={{fontSize:12,color:"#475569"}}>= <strong style={{color:C}}>{r2(calcDistEff(form.distDist||1,form.distQ||2))} dB</strong></span></div>
      </div>
    );
    return <p style={{fontSize:12,color:"#94A3B8",margin:"8px 0"}}>No room/distance correction.</p>;
  }

  /* ── DuctCards — same as FCU ── */
  function DuctCards(){
    const ducts=form.ducts||[];
    return(
      <>
        {ducts.map((d,idx)=>{
          const res=ductResults[idx]||{ductIL:ZERO8(),elbowIL:ZERO8(),branchDB:0,totalIL:ZERO8()};
          const isLined=d.type==="lined";
          const elbowRowIdx=getElbowRowIdx(d.width_mm);
          return(
            <div key={idx} style={{borderRadius:10,border:`1.5px solid ${BC}`,background:BG,overflow:"hidden",marginBottom:10}}>
              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"9px 14px",background:pathDef.hbg,borderBottom:`1px solid ${BC}`}}>
                <div style={{display:"flex",alignItems:"center",gap:8}}>
                  <span style={{width:24,height:24,borderRadius:99,background:C,color:"#fff",fontSize:12,fontWeight:800,display:"flex",alignItems:"center",justifyContent:"center"}}>{idx+1}</span>
                  <input value={d.label} onChange={e=>patchDuct(idx,{label:e.target.value})}
                    style={{fontSize:13,fontWeight:700,color:TC,background:"transparent",border:"none",outline:"none",width:150}}/>
                </div>
                {ducts.length>1&&(
                  <button type="button" onClick={()=>removeDuct(idx)}
                    style={{fontSize:11,color:"#DC2626",background:"#FEE2E2",border:"1px solid #FECACA",borderRadius:6,padding:"3px 10px",cursor:"pointer",fontWeight:700}}>Remove</button>
                )}
              </div>
              <div style={{padding:"12px 14px",display:"flex",flexDirection:"column",gap:10}}>
                {/* Type Toggle */}
                <div style={{display:"flex",gap:6}}>
                  {[{v:"lined",label:"Lined"},{v:"unlined",label:"Unlined"}].map(o=>(
                    <button key={o.v} type="button" onClick={()=>patchDuct(idx,{type:o.v})}
                      style={{padding:"5px 14px",borderRadius:99,fontSize:12,fontWeight:700,cursor:"pointer",
                        border:`1.5px solid ${d.type===o.v?C:"#CBD5E1"}`,
                        background:d.type===o.v?C:"#F8FAFC",
                        color:d.type===o.v?"#fff":"#64748B"}}>
                      {o.label}
                    </button>
                  ))}
                </div>
                {/* Dims */}
                <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:8}}>
                  <NumInput label="Width (mm)"    value={d.width_mm}  step={1} unit="mm" onChange={v=>patchDuct(idx,{width_mm:v})}  color={C}/>
                  <NumInput label="Height (mm)"   value={d.height_mm} step={1} unit="mm" onChange={v=>patchDuct(idx,{height_mm:v})} color={C}/>
                  <NumInput label="Length (m)"    value={d.length_m}  unit="m"            onChange={v=>patchDuct(idx,{length_m:v})}  color={C}/>
                  <NumInput label="No. of Elbows" value={d.elbows}    step={1} min={0}   onChange={v=>patchDuct(idx,{elbows:Math.max(0,Math.round(v))})} color={C}/>
                </div>
                {/* Branch toggle (from duct 2+) */}
                {idx>0&&(
                  <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
                    <span style={{fontSize:12,fontWeight:600,color:"#475569"}}>Branch Power Division:</span>
                    <div style={{display:"flex",gap:6}}>
                      {[{v:true,label:"Included"},{v:false,label:"Not Included"}].map(o=>(
                        <button key={String(o.v)} type="button" onClick={()=>patchDuct(idx,{branchIncluded:o.v})}
                          style={{padding:"4px 12px",borderRadius:99,fontSize:12,fontWeight:700,cursor:"pointer",
                            border:`1.5px solid ${d.branchIncluded===o.v?C:"#CBD5E1"}`,
                            background:d.branchIncluded===o.v?C:"#F8FAFC",
                            color:d.branchIncluded===o.v?"#fff":"#64748B"}}>
                          {o.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {idx>0&&d.branchIncluded&&(
                  <div style={{padding:"8px 10px",borderRadius:8,border:`1px solid ${BC}`,background:"#F8FAFC",fontSize:11.5,color:"#475569"}}>
                    Branch: <strong>{d.width_mm}×{d.height_mm} mm</strong> (this duct) &nbsp;|&nbsp; Upstream: previous duct dims (auto)
                  </div>
                )}
                {isLined&&(
                  <div style={{display:"grid",gridTemplateColumns:"1fr 3fr",gap:8}}>
                    <NumInput label="Lining Thickness (in)" value={d.liningThick} step={0.5} min={0.5} unit="in" onChange={v=>patchDuct(idx,{liningThick:v})} color={C}/>
                    <div/>
                  </div>
                )}
                {isLined&&(
                  <div>
                    <button type="button" onClick={()=>patchDuct(idx,{showCoeff:!d.showCoeff})}
                      style={{fontSize:11.5,color:C,background:"none",border:"none",cursor:"pointer",fontWeight:600,padding:"4px 0",display:"flex",alignItems:"center",gap:4}}>
                      {d.showCoeff?"▼":"▶"} Custom Coeff A
                    </button>
                    {d.showCoeff&&(
                      <div style={{marginTop:6,padding:"10px",borderRadius:8,border:`1px solid ${BC}`,background:"#fff"}}>
                        <div style={{overflowX:"auto"}}>
                          <table style={{borderCollapse:"collapse",minWidth:480}}>
                            <thead><tr>{BANDS.map(b=><th key={b} style={thS}>{b} Hz</th>)}</tr></thead>
                            <tbody><tr>{BAND_KEYS.map(k=><td key={k} style={{padding:"3px"}}>
                              <BandInput value={d.coeffA[k]??0} onCommit={v=>patchCoeffA(idx,k,v)} color={C}/>
                            </td>)}</tr></tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                {Number(d.elbows)>0&&(
                  <div style={{padding:"8px 10px",borderRadius:8,background:"#fff",border:`1px solid ${BC}`,fontSize:11.5,color:TC}}>
                    Elbow IL/elbow: <strong>{(isLined?ELBOW_LINED_TBL:ELBOW_UNLINED_TBL)[elbowRowIdx].map((v,i)=>`${BANDS[i]}Hz:${v}`).join("  ")}</strong>
                    &nbsp;× {d.elbows} elbow{d.elbows>1?"s":""}
                  </div>
                )}
                {idx>0&&d.branchIncluded&&res.prevDuct&&(
                  <div style={{padding:"8px 10px",borderRadius:8,background:"#fff",border:`1px solid ${BC}`,fontSize:11.5,color:TC}}>
                    A_branch = {r2(mmToFt(d.width_mm)*mmToFt(d.height_mm))} ft² | A_upstream = {r2(mmToFt(res.prevDuct.width_mm)*mmToFt(res.prevDuct.height_mm))} ft²&nbsp;|&nbsp;
                    <strong>Branch IL = {r2(res.branchDB)} dB</strong>
                  </div>
                )}
                <ILTable rows={[
                  ...(idx>0&&d.branchIncluded?[{label:"Branch Power Division IL (dB)",values:BANDS.map(()=>res.branchDB),color:C}]:[]),
                  {label:`${isLined?"Lined":"Unlined"} Duct IL (dB)`,values:res.ductIL,color:C},
                  ...(Number(d.elbows)>0?[{label:`Elbow IL ×${d.elbows} (dB)`,values:res.elbowIL,color:C}]:[]),
                  {label:"Total IL this duct (dB)",values:res.totalIL,color:TC,highlight:"total"},
                ]}/>
              </div>
            </div>
          );
        })}
        <button type="button" onClick={addDuct}
          style={{width:"100%",padding:"10px",borderRadius:9,border:`1.5px dashed ${C}`,background:BG,color:C,fontSize:13,fontWeight:700,cursor:"pointer",letterSpacing:.3}}>
          + Add Another Duct
        </button>
      </>
    );
  }

  const AssessBox=(finalLp&&crit)?(
    <div style={{marginTop:16,borderRadius:12,overflow:"hidden",border:`2px solid ${ncColor}`}}>
      <div style={{overflowX:"auto"}}>
        <table style={{borderCollapse:"collapse",width:"100%",minWidth:640}}>
          <thead><tr style={{background:ncPass?"#F0FDF4":"#FEF2F2"}}>
            <th style={{...thS,textAlign:"left",background:"transparent",color:ncColor}}>{crit.mode==="dBA"?"dB(A) Assessment":crit.mode==="NR"?"NR Assessment":"NC Assessment"}</th>
            {BANDS.map(b=><th key={b} style={{...thS,background:"transparent",color:ncColor}}>{b} Hz</th>)}
            {crit.mode==="dBA"&&<th style={{...thS,background:"transparent",color:ncColor}}>Total dB(A)</th>}
          </tr></thead>
          <tbody>
            <tr><td style={tdL}>Total Lp at Receiver (dB)</td>{finalLp.map((v,i)=><td key={i} style={tdS}>{r2(v)}</td>)}{crit.mode==="dBA"&&<td style={{...tdS,fontWeight:800,color:"#C2410C"}}>{r2(crit.totalDBA)}</td>}</tr>
            {crit.mode==="dBA"?<>
              <tr style={{background:"#F0FDF4"}}><td style={tdL}>A-weighting Correction (dB)</td>{A_WEIGHT_STD.map((v,i)=><td key={i} style={{...tdS,color:"#166534"}}>{v>0?`+${v}`:v}</td>)}<td style={{...tdS,color:"#64748B"}}>—</td></tr>
              <tr><td style={tdL}>Lp + A-weight (dB(A))</td>{finalLp.map((v,i)=><td key={i} style={tdS}>{r2(v+A_WEIGHT_STD[i])}</td>)}<td style={{...tdS,fontWeight:700,color:"#C2410C"}}>{r2(crit.totalDBA)}</td></tr>
            </>:<>
              <tr style={{background:"#F8FAFC"}}><td style={{...tdL,color:"#1D4ED8"}}>{crit.reqText} Curve (dB)</td>{crit.reqVals.map((v,i)=><td key={i} style={{...tdS,color:"#1D4ED8",fontWeight:600}}>{v}</td>)}</tr>
              <tr style={{background:(addlRed||[]).some(v=>v>0)?"#FEF2F2":"#F0FDF4"}}>
                <td style={{...tdL,color:(addlRed||[]).some(v=>v>0)?"#DC2626":"#16A34A"}}>Additional Reduction Required (dB)</td>
                {(addlRed||[]).map((v,i)=><td key={i} style={{...tdS,fontWeight:700,color:(addlRed||[])[i]>0?"#DC2626":"#16A34A"}}>{v>0?r1(v):0}</td>)}
              </tr>
            </>}
          </tbody>
        </table>
      </div>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"16px 20px",background:ncPass?"#F0FDF4":"#FEF2F2"}}>
        <div>
          <p style={{fontFamily:"Plus Jakarta Sans,sans-serif",fontWeight:800,fontSize:18,color:ncColor,margin:0}}>
            Calculated {crit.mode==="dBA"?"Noise":crit.mode} Level: <span style={{fontSize:22}}>{crit.ratingText}</span>
          </p>
          <p style={{fontSize:13,color:"#64748B",margin:"4px 0 0"}}>Required: {crit.reqText}{crit.mode==="dBA"&&crit.totalDBA>crit.req?` · Exceeds limit by +${r2(crit.totalDBA-crit.req)} dB(A)`:""}</p>
        </div>
        <span style={{fontSize:28,fontWeight:900,color:ncColor,fontFamily:"Plus Jakarta Sans,sans-serif"}}>{ncPass?"✓ PASS":"✗ FAIL"}</span>
      </div>
    </div>
  ):null;

  /* ── Additional measure: Sound Attenuator — with / without comparison (same idea as DG) ── */
  const AttBox=(hasAtt&&crit&&critNoAtt)?(
    <div style={{marginTop:16,borderRadius:12,border:"1px solid #FDE68A",background:"#FFFBEB",padding:"14px 16px"}}>
      <p style={{fontSize:12,fontWeight:700,color:"#B45309",margin:"0 0 4px",textTransform:"uppercase",letterSpacing:".04em"}}>Additional Measure: Adding Sound Attenuator</p>
      <p style={{fontSize:12,color:"#78350F",margin:"0 0 4px"}}>
        Model: <strong>{(form.attenuator&&form.attenuator.model)||"—"}</strong> &nbsp;|&nbsp; W × H × L: <strong>{form.attenuator.width_mm||0} × {form.attenuator.height_mm||0} × {form.attenuator.length_mm||0} mm</strong> &nbsp;|&nbsp; Pressure drop: <strong>{form.attenuator.pressureDrop_pa||0} Pa</strong>
      </p>
      <ILTable rows={[
        {label:"Total Lp at Receiver — WITHOUT Sound Attenuator (dB)",values:totalLpNoAtt,color:"#B45309"},
        {label:"Attenuator Insertion Loss (dB)",values:attArr,color:"#D97706"},
        {label:"Total Lp at Receiver — WITH Sound Attenuator (dB)",values:finalLp,highlight:"total",color:TC},
      ]}/>
      <div style={{display:"flex",gap:12,flexWrap:"wrap",marginTop:10}}>
        <div style={{flex:1,minWidth:220,padding:"10px 14px",borderRadius:10,border:`2px solid ${critNoAtt.pass?"#16A34A":"#DC2626"}`,background:critNoAtt.pass?"#F0FDF4":"#FEF2F2",color:critNoAtt.pass?"#16A34A":"#DC2626",fontWeight:800,fontSize:13}}>
          WITHOUT attenuator: {critNoAtt.ratingText} {critNoAtt.pass?"✓ PASS":"✗ FAIL"} <span style={{fontWeight:500,color:"#64748B"}}>(required {critNoAtt.reqText})</span>
        </div>
        <div style={{flex:1,minWidth:220,padding:"10px 14px",borderRadius:10,border:`2px solid ${ncColor}`,background:ncPass?"#F0FDF4":"#FEF2F2",color:ncColor,fontWeight:800,fontSize:13}}>
          WITH attenuator: {crit.ratingText} {ncPass?"✓ PASS":"✗ FAIL"} <span style={{fontWeight:500,color:"#64748B"}}>(required {crit.reqText})</span>
        </div>
      </div>
    </div>
  ):null;

  /* ── TAB switcher ── */
  const TAB=({id,label})=>(
    <button onClick={()=>setTab(id)} type="button"
      style={{padding:"9px 20px",fontSize:13.5,fontWeight:tab===id?700:500,
        border:"none",borderBottom:`2.5px solid ${tab===id?C:"transparent"}`,
        color:tab===id?C:"#64748B",background:"none",cursor:"pointer"}}>
      {label}
    </button>
  );

  /* ── INPUT TAB ── */
  const InputTab=(
    <div style={{display:"flex",flexDirection:"column",gap:14}}>

      {/* Equipment Data */}
      <Section icon={Zap} title="Equipment Data" color={C}>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:12}}>
          {[{k:"equipmentId",label:"Equipment ID",ph:`e.g. ${typeDef.title}-01`},{k:"modelNumber",label:"Model Number",ph:"e.g. AHU-250"},{k:"buildingRef",label:"Building Ref",ph:"e.g. Ground Floor"}].map(o=>(
            <div key={o.k} style={{display:"flex",flexDirection:"column",gap:4}}>
              <label style={{fontSize:11.5,fontWeight:600,color:"#475569"}}>{o.label}</label>
              <input type="text" value={equip[o.k]||""} placeholder={o.ph} onChange={e=>setEquip(q=>({...q,[o.k]:e.target.value}))}
                style={{width:"100%",padding:"9px 10px",border:"1.5px solid #E2E8F0",borderRadius:7,fontSize:13.5,background:"#fff",color:"#0F172A",outline:"none",boxSizing:"border-box"}}/>
            </div>
          ))}
        </div>
      </Section>

      {/* SWL Input */}
      <Section icon={Waves} title="Sound Power Level" color={C}>
        <SWLTable
          swlA={form.swlA} onSet={v=>set("swlA",v)}
          noiseDataType={form.noiseDataType||"swlA"} onTypeChange={v=>set("noiseDataType",v)}
          splMeasDist={form.splMeasDist||1} onDistChange={v=>set("splMeasDist",v)}
          swlAConverted={SWL_A_arr} color={C}
        />
      </Section>

      {/* ── DUCTED PATH CONTENT ── */}
      {isDucted&&(
        <div style={{borderLeft:`3px solid ${C}`,borderRadius:"0 12px 12px 0"}}>
          {PathHeader()}
          {form.on&&<div style={{border:`1px solid ${BC}`,borderTop:"none",borderRadius:"0 0 12px 12px",padding:"14px",display:"flex",flexDirection:"column",gap:12}}>
            {/* Duct chain */}
            <Section icon={Wind} title="Duct(s)" color={C} onToggle={()=>set("ductOn",form.ductOn===false)} isOn={form.ductOn!==false}>
              {form.ductOn!==false&&DuctCards()}
            </Section>
            {/* Flex duct */}
            <Section icon={Wind} title="Flexible Duct — Insertion Loss" color={C} onToggle={()=>set("flexOn",!form.flexOn)} isOn={form.flexOn}>
              {form.flexOn&&<><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:10}}>
                <SelectInput label="Flex Duct Diameter (mm)" value={String(form.flexW)} onChange={v=>set("flexW",Number(v))} options={FLEX_TABLE.map(r=>({value:String(r.w),label:`Ø${r.w} mm`}))}/>
                <NumInput label="Length (m)" value={form.flexLen} unit="m" onChange={v=>set("flexLen",v)} color={C}/>
              </div>
              <ILTable rows={[{label:"Flexible Duct IL (dB)",values:flexIL,color:C}]}/></>}
            </Section>
            {/* ERL */}
            <Section icon={Calculator} title="End Reflection Factor (ERL) — Diffuser / Grill" color={C} onToggle={()=>set("erlOn",!form.erlOn)} isOn={form.erlOn}>
              {form.erlOn&&<>
                <div style={{display:"flex",gap:6,marginBottom:12}}>
                  {[{v:"case1",label:"Case 1 — DG Method (Duct Dimensions)"},{v:"case2",label:"Case 2 — NC Table Lookup"}].map(o=>(
                    <button key={o.v} type="button" onClick={()=>set("erlCase",o.v)}
                      style={{padding:"5px 14px",borderRadius:99,fontSize:12,fontWeight:700,cursor:"pointer",
                        border:`1.5px solid ${form.erlCase===o.v?C:"#CBD5E1"}`,
                        background:form.erlCase===o.v?C:"#F8FAFC",
                        color:form.erlCase===o.v?"#fff":"#64748B"}}>
                      {o.label}
                    </button>
                  ))}
                </div>
                {form.erlCase==="case1"&&<div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:10}}>
                  <NumInput label="Diffuser Width (mm)"  value={form.erlW} step={1} unit="mm" onChange={v=>set("erlW",v)} color={C}/>
                  <NumInput label="Diffuser Height (mm)" value={form.erlH} step={1} unit="mm" onChange={v=>set("erlH",v)} color={C}/>
                </div>}
                {form.erlCase==="case2"&&<div style={{display:"grid",gridTemplateColumns:"1fr",gap:10,marginBottom:10}}>
                  <SelectInput label="NC Rating" value={form.erlNC} onChange={v=>set("erlNC",v)} options={Object.keys(ERL_TABLE).map(k=>({value:k,label:k}))}/>
                </div>}
                <ILTable rows={[{label:form.erlCase==="case1"?`ERL Case 1 — ${form.erlW}×${form.erlH}mm (dB)`:`End Reflection Factor — ${form.erlNC} (dB)`,values:erlVal,color:C}]}/>
              </>}
            </Section>
            {/* Grill distance (return path) */}
            <Section icon={Wind} title="Space / Distance Effect — Duct to Grill" color={C} onToggle={()=>set("grillDistOn",!form.grillDistOn)} isOn={form.grillDistOn}>
              {form.grillDistOn&&<>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 2fr",gap:10,margin:"10px 0"}}>
                  <NumInput label="Distance — Duct to Grill (m)" value={form.grillDistDist||1} unit="m" onChange={v=>set("grillDistDist",v)} color={C}/>
                  <NumInput label="Directivity Q" value={form.grillDistQ||2} step={1} onChange={v=>set("grillDistQ",v)} color={C}/>
                  <div style={{display:"flex",alignItems:"flex-end",paddingBottom:4}}><span style={{fontSize:12,color:"#475569"}}>= <strong style={{color:C}}>{r2(calcDistEff(form.grillDistDist||1,form.grillDistQ||2))} dB</strong></span></div>
                </div>
                <ILTable rows={[{label:"Distance Effect — Duct to Grill (dB)",values:grillDistEff,color:C}]}/>
              </>}
            </Section>
            {/* Room / Distance */}
            <Section icon={Layers} title="Space / Room Effect @ Receiver (POINT SOURCE)" color={C}>
              <RoomDistSelector value={form.roomMode} onChange={v=>set("roomMode",v)} color={C}/>
              {RoomInputs()}
              {form.roomMode!=="none"&&<ILTable rows={[{label:form.roomMode==="spaceRoom"?"Space/Room Effect (dB)":"Distance Effect (dB)",values:roomEff,color:C}]}/>}
            </Section>
            {/* Attenuator / Acoustic Louver — same fields as DG */}
            <Section icon={Gauge} title="Attenuator / Acoustic Louver" color="#F59E0B" defaultOpen={false} onToggle={()=>set("attOn",form.attOn===false)} isOn={form.attOn!==false}>
              {form.attOn!==false&&<div style={{display:"flex",flexDirection:"column",gap:12}}>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:12}}>
                  <div style={{display:"flex",flexDirection:"column",gap:4}}>
                    <label style={{fontSize:11.5,fontWeight:600,color:"#475569"}}>Model</label>
                    <input type="text" value={(form.attenuator&&form.attenuator.model)||""} placeholder="e.g. A37" onChange={e=>set("attenuator",{...form.attenuator,model:e.target.value})}
                      style={{width:"100%",padding:"9px 10px",border:"1.5px solid #E2E8F0",borderRadius:7,fontSize:13.5,background:"#fff",color:"#0F172A",outline:"none",boxSizing:"border-box"}}/>
                  </div>
                  <NumInput label="Width"  value={form.attenuator.width_mm}  onChange={v=>set("attenuator",{...form.attenuator,width_mm:v})}  unit="mm" step={100} color="#F59E0B"/>
                  <NumInput label="Height" value={form.attenuator.height_mm} onChange={v=>set("attenuator",{...form.attenuator,height_mm:v})} unit="mm" step={100} color="#F59E0B"/>
                </div>
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
                  <NumInput label="Length"        value={form.attenuator.length_mm}      onChange={v=>set("attenuator",{...form.attenuator,length_mm:v})}      unit="mm" step={100} color="#F59E0B"/>
                  <NumInput label="Pressure Drop" value={form.attenuator.pressureDrop_pa} onChange={v=>set("attenuator",{...form.attenuator,pressureDrop_pa:v})} unit="Pa" step={5} color="#F59E0B"/>
                </div>
                <div style={{background:"#FFFBEB",borderRadius:10,padding:"14px",border:"1px solid #FDE68A"}}>
                  <p style={{fontSize:12.5,fontWeight:700,color:"#334155",margin:"0 0 6px"}}>Attenuator Insertion Loss per Octave Band</p>
                  <p style={{fontSize:11.5,color:"#64748B",margin:"0 0 10px"}}>Enter positive values — e.g. 12 means 12 dB attenuation at that frequency.</p>
                  <div style={{overflowX:"auto"}}>
                    <table style={{borderCollapse:"collapse",minWidth:480}}>
                      <thead><tr>{BANDS.map(b=><th key={b} style={thS}>{b} Hz</th>)}</tr></thead>
                      <tbody><tr>{BAND_KEYS.map(k=><td key={k} style={{padding:"3px"}}>
                        <BandInput value={(form.attenuator.il&&form.attenuator.il[k])??0} onCommit={v=>set("attenuator",{...form.attenuator,il:{...form.attenuator.il,[k]:v}})} color="#D97706"/>
                      </td>)}</tr></tbody>
                    </table>
                  </div>
                </div>
              </div>}
            </Section>
          </div>}
        </div>
      )}

      {/* ── RADIATED PATH CONTENT ── */}
      {!isDucted&&(
        <div style={{borderLeft:`3px solid ${C}`,borderRadius:"0 12px 12px 0"}}>
          {PathHeader()}
          {form.on&&<div style={{border:`1px solid ${BC}`,borderTop:"none",borderRadius:"0 0 12px 12px",padding:"14px",display:"flex",flexDirection:"column",gap:12}}>
            {/* Ceiling material */}
            <Section icon={Layers} title="False Ceiling — Transmission Loss" color={C}>
              <div style={{marginBottom:10}}>
                <SelectInput label="False Ceiling Material" value={form.material} onChange={v=>set("material",v)} options={Object.keys(FALSE_CEILING).map(k=>({value:k,label:k}))}/>
              </div>
              <ILTable rows={[{label:`TL — ${form.material}`,values:ceilTL||ZERO8(),color:C}]}/>
            </Section>
            {/* Room / Distance */}
            <Section icon={Layers} title="Space / Room Effect @ Receiver (POINT SOURCE)" color={C}>
              <RoomDistSelector value={form.roomMode} onChange={v=>set("roomMode",v)} color={C}/>
              {RoomInputs()}
              {form.roomMode!=="none"&&<ILTable rows={[{label:form.roomMode==="spaceRoom"?"Space/Room Effect (dB)":"Distance Effect (dB)",values:roomEff,color:C}]}/>}
            </Section>
          </div>}
        </div>
      )}

      {/* RECEIVER — Rating Method: NC / NR / dB(A) limit */}
      <Section icon={Layers} title="Receiver Location" color="#EF4444">
        <div style={{display:"flex",alignItems:"flex-start",gap:12,flexWrap:"wrap"}}>
          <div style={{display:"flex",flexDirection:"column",gap:6}}>
            <label style={{fontSize:11.5,fontWeight:600,color:"#475569"}}>Rating Method</label>
            <div style={{display:"flex",gap:6}}>
              {[["NC","NC"],["NR","NR"],["dBA","dB(A) Limit"]].map(([val,label])=>(
                <button key={val} type="button" onClick={()=>set("ncNrChoice",val)}
                  style={{padding:"8px 16px",borderRadius:8,fontSize:12.5,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap",
                    border:`1.5px solid ${(form.ncNrChoice||"NC")===val?"#EF4444":"#E2E8F0"}`,
                    background:(form.ncNrChoice||"NC")===val?"#FEF2F2":"#fff",
                    color:(form.ncNrChoice||"NC")===val?"#EF4444":"#64748B"}}>{label}</button>
              ))}
            </div>
          </div>
          {(form.ncNrChoice||"NC")==="NC"&&<div style={{flex:1,minWidth:140}}>
            <NumInput label="Required NC" value={form.requiredNC} onChange={v=>set("requiredNC",v)} step={1} unit="NC" min={15} color={C}/>
          </div>}
          {form.ncNrChoice==="NR"&&<div style={{flex:1,minWidth:140}}>
            <NumInput label="Required NR" value={form.requiredNR??40} onChange={v=>set("requiredNR",v)} step={1} unit="NR" min={0} color={C}/>
          </div>}
          {form.ncNrChoice==="dBA"&&<div style={{flex:1,minWidth:140}}>
            <NumInput label="dB(A) Limit" value={form.required_dba??40} onChange={v=>set("required_dba",v)} step={1} unit="dB(A)" color={C}/>
          </div>}
        </div>
        {AssessBox}
        {AttBox}
      </Section>
    </div>
  );

  /* ── RESULTS TAB ── */
  const ResultsTab=(
    <div style={{display:"flex",flexDirection:"column",gap:14}}>

      {/* Ducted results */}
      {isDucted&&form.on&&<Section icon={Wind} title={`${pathDef.label} — Calculation Results`} color={C}>
        <ILTable rows={[
          {label:"Sound Power Level (non A-wtd) dB",values:SWL},
          {label:"Environmental Correction Factor",  values:ENV_CF},
          ...(ductResults.filter((res,idx)=>idx>0&&res.d.branchIncluded).map(res=>({label:`${res.d.label} — Branch Power Division (dB)`,values:BANDS.map(()=>res.branchDB)}))),
          ...(ductResults.filter(res=>res.d.type==="unlined").flatMap(res=>[
            {label:`${res.d.label} — Unlined Duct IL (dB)`,values:res.ductIL},
            ...(Number(res.d.elbows)>0?[{label:`${res.d.label} — Elbow IL ×${res.d.elbows} (dB)`,values:res.elbowIL}]:[]),
          ])),
          ...(ductResults.filter(res=>res.d.type==="lined").flatMap(res=>[
            {label:`${res.d.label} — Lined Duct IL (dB)`,values:res.ductIL},
            ...(Number(res.d.elbows)>0?[{label:`${res.d.label} — Elbow IL ×${res.d.elbows} (dB)`,values:res.elbowIL}]:[]),
          ])),
          ...(form.flexOn?[{label:"Flexible Duct Insertion Loss (dB)",values:flexIL}]:[]),
          ...(hasAtt?[{label:`Attenuator / Acoustic Louver${form.attenuator.model?" "+form.attenuator.model:""} IL (dB)`,values:attArr.map(v=>-v)}]:[]),
          ...(form.grillDistOn?[{label:"Distance Effect — Duct to Grill (dB)",values:grillDistEff}]:[]),
          {label:form.roomMode==="spaceRoom"?"Space/Room Effect @ Receiver (dB)":"Distance Effect (dB)",values:roomEff},
          ...(form.erlOn&&form.erlCase==="case1"?[{label:`ERL Case 1 — ${form.erlW}×${form.erlH}mm (dB)`,values:erlVal}]:[]),
          ...(form.erlOn&&form.erlCase==="case2"?[
            {label:"Total Transmission Loss Lp at Receiver Location (dB)",values:preTotalLp||ZERO8(),highlight:"total",color:TC},
            {label:`End Reflection Factor (${form.erlNC}) — Grill/Diffuser (dB)`,values:erlVal,color:"#1D4ED8"},
            {label:"Calculated Final Noise (dB)",values:totalLp||ZERO8(),highlight:"total",color:TC},
          ]:[{label:"Total Lp @ Receiver (dB)",values:totalLp||ZERO8(),highlight:"total",color:TC}]),
        ]}/>
      </Section>}

      {/* Radiated results */}
      {!isDucted&&form.on&&<Section icon={Layers} title={`${pathDef.label} — Calculation Results`} color={C}>
        <ILTable rows={[
          {label:"Sound Power Level (non A-wtd) dB",values:SWL},
          {label:`Transmission Loss — ${form.material}`,values:ceilTL||ZERO8()},
          {label:form.roomMode==="spaceRoom"?"Space/Room Effect @ Receiver (dB)":"Distance Effect (dB)",values:roomEff},
          {label:"Total Transmission Loss Lp @ Receiver (dB)",values:radTotalLp||ZERO8(),highlight:"total",color:TC},
        ]}/>
      </Section>}

      {/* Noise rating assessment (NC / NR / dB(A)) */}
      {finalLp&&form.on&&crit&&<Section icon={Calculator} title={crit.mode==="dBA"?"dB(A) Assessment":crit.mode==="NR"?"NR Assessment":"NC Assessment"} color={C}>
        {AssessBox}
        {AttBox}
      </Section>}

      {!form.on&&<div style={{padding:32,textAlign:"center",color:"#94A3B8",fontSize:14}}>This path is turned OFF — enable it in the Input tab.</div>}
    </div>
  );

  /* ══ RENDER ══ */
  return(
    <div style={{fontFamily:"Inter,sans-serif",padding:"0 0 40px"}}>
      <style>{`
        input[type=number]::-webkit-inner-spin-button,
        input[type=number]::-webkit-outer-spin-button { display:none; -webkit-appearance:none; margin:0; }
        input[type=number] { -moz-appearance:textfield; appearance:textfield; }
      `}</style>
      {/* Title */}
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:16,flexWrap:"wrap",gap:12}}>
        <h2 style={{fontFamily:"Plus Jakarta Sans,sans-serif",fontWeight:800,fontSize:18,color:"#0F172A",margin:0}}>
          {typeDef.title} — {visRadiated.length?"Duct-Borne & Radiated":"Duct-Borne"} Noise Assessment
        </h2>
        <AHUReportDownload forms={reportForms} project={project} equipment={reportEquip}/>
      </div>

      {/* ── AHU type selector ── */}
      <div style={{background:"#fff",borderRadius:12,border:"1px solid #E2E8F0",padding:"13px 16px",marginBottom:16}}>
        <p style={{fontSize:11,fontWeight:700,color:"#475569",textTransform:"uppercase",letterSpacing:".05em",fontFamily:"Inter,sans-serif",margin:"0 0 10px"}}>
          Select Sheet &nbsp;
          <span style={{fontSize:10,fontWeight:400,color:"#94A3B8",textTransform:"none",letterSpacing:0}}>— shows only the paths of the chosen unit</span>
        </p>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          {AHU_TYPES.map(t=>(
            <button key={t.key} type="button" onClick={()=>chooseType(t.key)}
              style={{padding:"8px 20px",borderRadius:8,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"Inter,sans-serif",transition:"all .15s",
                border:`1.5px solid ${ahuType===t.key?"#0E9F8E":"#E2E8F0"}`,
                background:ahuType===t.key?"#E3F8F5":"#fff",
                color:ahuType===t.key?"#0E9F8E":"#64748B"}}>
              {t.label}
            </button>
          ))}
        </div>
        <p style={{fontSize:10.5,color:"#94A3B8",margin:"8px 0 0",fontFamily:"Inter,sans-serif"}}>
          Paths: <strong style={{color:"#0E9F8E"}}>{typeDef.paths.map(k=>ALL_PATHS.find(p=>p.key===k).label).join(" · ")}</strong>
        </p>
      </div>

      {/* ── Path selector tabs ── */}
      <div style={{background:"#fff",borderRadius:12,border:"1px solid #E2E8F0",marginBottom:16,overflow:"hidden"}}>
        {/* Ducted group */}
        {visDucted.length>0&&<div style={{padding:"8px 12px 0",borderBottom:visRadiated.length?"1px solid #F1F5F9":"none"}}>
          <div style={{fontSize:10.5,fontWeight:700,color:"#94A3B8",letterSpacing:".06em",textTransform:"uppercase",marginBottom:4,paddingLeft:4}}>Ducted Paths</div>
          <div style={{display:"flex",gap:0}}>
            {visDucted.map(p=>(
              <button key={p.key} onClick={()=>{setActiveKey(p.key);setTab("input");}} type="button"
                style={{padding:"8px 16px",fontSize:13,fontWeight:activeKey===p.key?700:500,
                  borderBottom:`2.5px solid ${activeKey===p.key?p.color:"transparent"}`,
                  color:activeKey===p.key?p.color:"#64748B",background:"none",cursor:"pointer",
                  display:"flex",alignItems:"center",gap:6,transition:"all .15s",whiteSpace:"nowrap"}}>
                {p.label}
                <span style={{fontSize:10,borderRadius:99,padding:"1px 6px",fontWeight:700,
                  background:activeKey===p.key?`${p.color}22`:"#F1F5F9",
                  color:activeKey===p.key?p.color:"#94A3B8"}}>
                  {forms[p.key].on?"ON":"OFF"}
                </span>
              </button>
            ))}
          </div>
        </div>}
        {/* Radiated group */}
        {visRadiated.length>0&&<div style={{padding:"8px 12px 4px"}}>
          <div style={{fontSize:10.5,fontWeight:700,color:"#94A3B8",letterSpacing:".06em",textTransform:"uppercase",marginBottom:4,paddingLeft:4}}>Radiated Paths</div>
          <div style={{display:"flex",gap:0}}>
            {visRadiated.map(p=>(
              <button key={p.key} onClick={()=>{setActiveKey(p.key);setTab("input");}} type="button"
                style={{padding:"8px 16px",fontSize:13,fontWeight:activeKey===p.key?700:500,
                  borderBottom:`2.5px solid ${activeKey===p.key?p.color:"transparent"}`,
                  color:activeKey===p.key?p.color:"#64748B",background:"none",cursor:"pointer",
                  display:"flex",alignItems:"center",gap:6,transition:"all .15s",whiteSpace:"nowrap"}}>
                {p.label}
                <span style={{fontSize:10,borderRadius:99,padding:"1px 6px",fontWeight:700,
                  background:activeKey===p.key?`${p.color}22`:"#F1F5F9",
                  color:activeKey===p.key?p.color:"#94A3B8"}}>
                  {forms[p.key].on?"ON":"OFF"}
                </span>
              </button>
            ))}
          </div>
        </div>}
      </div>

      {/* ── Input / Results tab bar ── */}
      <div style={{display:"flex",borderBottom:"1.5px solid #E2E8F0",marginBottom:20,gap:4}}>
        {TAB({id:"input",label:"Input Form"})}
        {TAB({id:"results",label:"Calculation Results"})}
      </div>

      {tab==="input"  &&InputTab}
      {tab==="results"&&ResultsTab}
    </div>
  );
}