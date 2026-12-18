/**
 * AHUReportDownload.jsx  (AHU / MAHU / KMAHU / OAHU / Other AHUs)
 * Report download (PDF / Word) for the AHU Duct-Borne & Radiated Noise Assessment
 * (Intake / Supply / Return / Exhaust ducted paths + Through Ceiling Above / Below radiated paths).
 * Layout follows the DG-SARIA acoustic report (banner, info block, input table, per-path
 * octave-band tables, geometry diagram, SWL chart, NC curve, summary).
 * Every number comes from the AHU input form state (same equations as AHUInputForm);
 * project details come from the project sheet (`project` prop) — nothing is typed here.
 * Only paths that are switched ON in the form are included.
 */
import { useState, useMemo } from "react";
import { Loader2, FileText, File as FileIcon, Download } from "lucide-react";

// ─── CONSTANTS & CALCULATIONS (copied verbatim from AHUInputForm) ───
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
  const allVals = [...swlArr].filter(v => !isNaN(v) && v > 0);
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
    ${swlBars}${yLabels}${xLabels}
    <text x="${padL - 30}" y="${(padT + chartH / 2).toFixed(1)}" transform="rotate(-90,${padL - 30},${(padT + chartH / 2).toFixed(1)})" text-anchor="middle" font-size="8" fill="#444">Sound Level (dB)</text>
    <text x="${(padL + chartW / 2).toFixed(1)}" y="${(H - 4).toFixed(1)}" text-anchor="middle" font-size="8" fill="#444">Octave Band Centre Frequency (Hz)</text>
    ${BAR_COLORS.map((col, i) => `<rect x="${(W - padR - 130 + i * 8)}" y="${padT + 2}" width="7" height="11" fill="${col}" opacity="0.9" rx="1"/>`).join("")}
    <text x="${W - padR - 130 + BAR_COLORS.length * 8 + 4}" y="${padT + 11}" font-size="7.5" fill="#333">SWL (non A-wtd)</text>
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

function buildNCCurveGraph(pathLps, reqNC, mode = "NC") {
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
  const reqKey = mode === "NR" ? findRowByNR(reqNC).nr : mode === "NC" ? findRowByNC(reqNC).nc : null;
  const curveRows = mode === "NR"
    ? NR_ROWS.filter(r => (r.nr % 10 === 0 && r.nr >= 20 && r.nr <= 80) || r.nr === reqKey).map(r => ({ key: r.nr, left: r.left }))
    : mode === "NC"
      ? NC_ROWS.filter(r => (r.nc % 5 === 0 && r.nc <= 65) || r.nc === reqKey).map(r => ({ key: r.nc, left: r.left }))
      : [];
  curveRows.forEach((row, ri) => {
    const isReq = row.key === reqKey;
    const col = ncRamp[ri % ncRamp.length];
    const pts = row.left.map((v, i) => `${xPx(i).toFixed(1)},${yPx(v).toFixed(1)}`).join(" ");
    ncLines += `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="${isReq ? 2.5 : 1}" opacity="${isReq ? 1 : 0.75}"/>`;
    if (isReq) ncLines += `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="4" opacity="0.2"/>`;
    ncLabels += `<text x="${(padL + cW + 4).toFixed(1)}" y="${(yPx(row.left[7]) + 3.5).toFixed(1)}" font-size="7.5" fill="${col}" font-weight="${isReq ? "bold" : "normal"}">${mode}-${row.key}${isReq ? " ✓" : ""}</text>`;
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
    Fig. 2 — ${mode === "NR" ? "NR (Noise Rating) Curves" : mode === "dBA" ? "Octave-Band Spectra" : "NC (Noise Criteria) Curves"} with Calculated Sound Pressure Levels &nbsp;|&nbsp; Required: ${mode === "dBA" ? reqNC + " dB(A)" : mode + "-" + reqKey}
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
function buildAHUDuctDiagram(P, uid) {
  const f = n => (+n).toFixed(1);
  const sheet = P.form;
  const PC = P.color;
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
    svg += tag(IL + 12, TS1 + 8, "PLANT ROOM (Source Room)", 190);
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
    svg += tag(IL + 12, TS1 + 8, "PLANT ROOM (Source Room)", 190);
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
    <text x="${fx + fw / 2}" y="${fy + 105}" text-anchor="middle" font-size="15" font-weight="bold" fill="#fff" font-family="Arial">${esc(ahuTitle(P.equip))}</text>
    <text x="${fx + fw / 2}" y="${fy + 121}" text-anchor="middle" font-size="9" fill="#cbd5e1" font-family="Arial"></text>`;

  // ── duct chain: ducts, then attenuators, then grill (same order as the calculation) ──
  const segs = [];
  (sheet.ducts || []).forEach(d => segs.push({
    kind: d.type === "lined" ? "lined" : "duct", title: trunc(d.label, 16),
    l2: `${d.width_mm}×${d.height_mm} mm`,
    l3: `L=${d.length_m} m${Number(d.elbows) > 0 ? `, ${d.elbows} elbow` : ""}`,
    l4: d.type === "lined" ? `lined ${d.liningThick}"` : "unlined",
  }));
  if (sheet.flexOn) {
    segs.push({ kind: "flex", title: "Flexible duct", l2: `Ø${sheet.flexW} mm`, l3: `L=${sheet.flexLen} m`, l4: "" });
  }
  const xA = fx + fw, grillW = 18, xGrill = PX1 + 30;
  const xB = xGrill - 2;
  const n = Math.max(1, segs.length);
  const segW = (xB - xA) / n;
  const fs = segW < 100 ? 8 : 9;
  segs.forEach((e, i) => {
    const x = xA + i * segW;
    const dh = e.kind === "flex" ? 36 : 44;
    const y = cy - dh / 2;
    const fill = e.kind === "lined" ? GL : e.kind === "flex" ? GA : GD;
    const stroke = e.kind === "lined" ? "#78350f" : e.kind === "flex" ? "#365314" : "#475569";
    svg += `<rect x="${f(x)}" y="${f(y)}" width="${f(segW)}" height="${dh}" fill="url(#${fill})" stroke="${stroke}" stroke-width="2"/>`;
    if (e.kind === "flex") for (let k = 1; k <= 4; k++) svg += `<line x1="${f(x + segW * k / 5)}" y1="${f(y + 4)}" x2="${f(x + segW * k / 5)}" y2="${f(y + dh - 4)}" stroke="#365314" stroke-width="3" opacity="0.5"/>`;
    const lines = [e.l2, e.l3, e.l4].filter(Boolean);
    svg += `<text x="${f(x + segW / 2)}" y="${f(y - 8)}" text-anchor="middle" font-size="${fs + 1}" font-weight="bold" fill="#1e293b" font-family="Arial">${esc(e.title)}</text>`;
    lines.forEach((t, li) => { svg += `<text x="${f(x + segW / 2)}" y="${f(y + dh + 13 + li * 11)}" text-anchor="middle" font-size="${fs}" fill="#334155" font-family="Arial">${esc(t)}</text>`; });
  });
  // grill / open end
  if (sheet.erlOn) {
    svg += `<rect x="${xGrill - 2}" y="${cy - 40}" width="${grillW}" height="80" fill="#fecaca" stroke="#b91c1c" stroke-width="2.5" rx="2"/>
      ${[-30, -20, -10, 0, 10, 20, 30].map(o => `<line x1="${xGrill}" y1="${cy + o}" x2="${xGrill + grillW - 4}" y2="${cy + o}" stroke="#b91c1c" stroke-width="1.5"/>`).join("")}
      <text x="${xGrill - 2}" y="${cy - 48}" text-anchor="start" font-size="9" font-weight="bold" fill="#b91c1c" font-family="Arial">GRILL / DIFFUSER</text>
      <text x="${xGrill + 7}" y="${cy + 56}" text-anchor="middle" font-size="9" fill="#b91c1c" font-family="Arial">${sheet.erlCase === "case1" ? `${sheet.erlW}×${sheet.erlH} mm` : sheet.erlNC}</text>`;
  } else {
    svg += `<text x="${xGrill + 7}" y="${cy - 30}" text-anchor="middle" font-size="9" font-weight="bold" fill="#475569" font-family="Arial">OPEN END</text>`;
  }

  // ── sound path arrows ──
  const rx = mode === "spaceRoom" ? 925 : 940, ry = 262;
  svg += `<line x1="${xA + 6}" y1="${cy}" x2="${xGrill - 4}" y2="${cy}" stroke="${PC}" stroke-width="2" opacity="0.3"/>
    <path d="M ${xA + 6} ${cy} L ${xGrill - 6} ${cy}" fill="none" stroke="${PC}" stroke-width="5" stroke-dasharray="13,5" stroke-linecap="round" marker-end="url(#${MK})"/>
    <path d="M ${xGrill + grillW + 4} ${cy} L ${rx - 20} ${ry - 16}" fill="none" stroke="${PC}" stroke-width="5" stroke-dasharray="13,5" stroke-linecap="round" marker-end="url(#${MK})"/>`;
  svg += badge(230, 130, P.label.toUpperCase());
  svg += `<circle cx="${rx}" cy="${ry}" r="22" fill="${PC}" opacity="0.15" stroke="${PC}" stroke-width="2"/>
    <circle cx="${rx}" cy="${ry}" r="16" fill="white" stroke="${PC}" stroke-width="2.5"/>
    <text x="${rx}" y="${ry + 4}" text-anchor="middle" font-size="9" font-weight="bold" fill="${PC}" font-family="Arial">R</text>
    <text x="${rx}" y="${ry + 36}" text-anchor="middle" font-size="9" font-weight="bold" fill="${PC}" font-family="Arial">Receiver</text>
    <text x="${rx}" y="${ry + 48}" text-anchor="middle" font-size="9" fill="${PC}" font-family="Arial">${dist}${dist === "–" ? "" : " m"}</text>`;

  return `
<div style="margin:10px 0 14px;page-break-inside:avoid;overflow:hidden">
  <div style="font-family:'Times New Roman',serif;font-size:9.5pt;font-weight:bold;color:#1e3a5f;margin-bottom:6px;text-align:center;letter-spacing:0.06em;text-transform:uppercase">
    Fig. 2 &mdash; Space Geometry &amp; Sound Transmission Path &nbsp;&bull;&nbsp; ${esc(P.label)}
  </div>
  <svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}" viewBox="0 0 ${SW} ${SH}" overflow="hidden"
       style="max-width:100%;height:auto;display:block;margin:0 auto;border:2px solid #334155;border-radius:6px;background:#f1f5f9">
    ${svg}
  </svg>
</div>`;
}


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

const hasDimVal = x => x !== undefined && x !== null && x !== "" && Number(x) !== 0;
const rowsHaveDims = rows => rows.some(r => hasDimVal(r.w) || hasDimVal(r.h) || hasDimVal(r.l));
const bandHeadRow = (sd = true) => `<tr>
  ${sd ? `<th>Description</th><th>Width\n(mm)</th><th>Height\n(mm)</th><th>Length (M)\n/ No.</th><th>STC</th>` : `<th colspan="5">Description</th>`}
  ${BANDS.map(b => `<th>${b} Hz</th>`).join("")}
</tr>`;

const COLGROUP = `<colgroup>
  <col style="width:27%">
  <col style="width:5%"><col style="width:5%"><col style="width:5%"><col style="width:5%">
  ${BANDS.map(() => `<col style="width:6.625%">`).join("")}
</colgroup>`;

function htmlDataRow(r, sd = true) {
  const cls = r.cls || "";
  const cells = r.vals.map(v => `<td class="c ${cls}">${r.bold ? `<b>${fmt(v, r.neg)}</b>` : fmt(v, r.neg)}</td>`).join("");
  const lab = r.bold ? `<b>${r.label}</b>` : r.label;
  const s = x => (x === undefined || x === null || x === "" ? "" : isNaN(Number(x)) ? esc(x) : r2(Number(x)));
  if (!sd) return `<tr><td class="l ${cls}" colspan="5">${lab}</td>${cells}</tr>`;
  return `<tr><td class="l ${cls}">${lab}</td><td class="c ${cls}">${s(r.w)}</td><td class="c ${cls}">${s(r.h)}</td><td class="c ${cls}">${s(r.l)}</td><td class="c ${cls}"></td>${cells}</tr>`;
}

/* ═══════════════════════════════════════════════════════
   ENGINE — mirrors AHUInputForm (SWL derivation → path calc → NC), one result per path
═══════════════════════════════════════════════════════ */
function computePath(pathDef, form) {
  const isDucted = DUCTED_PATHS.some(p => p.key === pathDef.key);
  const rawInput = BAND_KEYS.map(k => Number(form.swlA[k]) || 0);
  const r_meas = form.splMeasDist || 1;
  const SWL_A_arr = (() => {
    if (form.noiseDataType === "swlA") return rawInput;
    if (form.noiseDataType === "swl") return swlToSwlA(rawInput);
    if (form.noiseDataType === "splA") return splToSwl(rawInput, r_meas);
    if (form.noiseDataType === "spl") return swlToSwlA(splToSwl(rawInput, r_meas));
    return rawInput;
  })();
  const SWL = computeNonAWeighted(SWL_A_arr);

  const ductResults = isDucted ? calcDuctChain(form.ductOn !== false ? (form.ducts || []) : []) : [];
  const allDuctIL = isDucted ? BANDS.map((_, i) => ductResults.reduce((s, r) => s + r.totalIL[i], 0)) : ZERO8();
  const flexIL = isDucted && form.flexOn ? calcFlexIL(form.flexW, form.flexLen) : ZERO8();
  const erlVal = isDucted && form.erlOn ? (form.erlCase === "case1" ? calcERLAcoustic(form.erlW, form.erlH) : calcERLNC(form.erlNC)) : ZERO8();
  const grillDistEff = isDucted && form.grillDistOn ? getRoomEff(form.grillDistMode, "", "", "", "", form.grillDistDist, form.grillDistQ) : ZERO8();
  const roomEff = getRoomEff(form.roomMode, form.roomLen, form.roomWid, form.roomHei, form.roomDist, form.distDist, form.distQ);
  const attOn = isDucted && form.attOn !== false;
  const attArr = attOn ? BAND_KEYS.map(k => Number(form.attenuator && form.attenuator.il && form.attenuator.il[k]) || 0) : ZERO8();
  const hasAtt = attArr.some(v => v > 0);
  const preTotalLpNoAtt = isDucted ? SWL.map((_, i) => r1(SWL[i] + ENV_CF[i] + allDuctIL[i] + flexIL[i] + grillDistEff[i] + roomEff[i])) : null;
  const preTotalLp = isDucted ? SWL.map((_, i) => r1(SWL[i] + ENV_CF[i] + allDuctIL[i] + flexIL[i] + grillDistEff[i] + roomEff[i] - attArr[i])) : null;
  const totalLp = isDucted && preTotalLp ? applyERL(preTotalLp, form.erlOn, form.erlCase, form.erlW, form.erlH, form.erlNC) : null;

  const ceilTL = !isDucted ? (FALSE_CEILING[form.material] || FALSE_CEILING["12.5mm Gypsum Board"]) : null;
  const radTotalLp = !isDucted ? SWL.map((_, i) => r1(SWL[i] + (ceilTL ? ceilTL[i] : 0) + roomEff[i])) : null;

  const finalLp = isDucted ? totalLp : radTotalLp;
  const totalLpNoAtt = isDucted && preTotalLpNoAtt ? applyERL(preTotalLpNoAtt, form.erlOn, form.erlCase, form.erlW, form.erlH, form.erlNC) : null;
  const critNoAtt = hasAtt && totalLpNoAtt ? evalCriterion(form, totalLpNoAtt) : null;
  const crit = finalLp ? evalCriterion(form, finalLp) : null;
  const ncRating = crit ? crit.rating : null;
  const ncRow = { left: (crit && crit.reqVals) ? crit.reqVals : getNCCriteria(Number(form.requiredNC) || 40) };
  const addlRed = crit ? crit.addlRed : null;
  const ncPass = crit ? crit.pass : false;

  return {
    key: pathDef.key, label: pathDef.label, short: pathDef.short, color: pathDef.color,
    isDucted, form, rawInput, SWL_A_arr, SWL, ductResults, flexIL, erlVal, grillDistEff, roomEff,
    ceilTL, preTotalLp, finalLp, crit, attArr, hasAtt, totalLpNoAtt, critNoAtt, ncRating, ncRow, addlRed, ncPass,
  };
}

function computeAHU(forms, equipment) {
  return ALL_PATHS.filter(p => forms[p.key] && forms[p.key].on).map(p => ({ ...computePath(p, forms[p.key]), equip: equipment || {} }));
}

const NOISE_LABEL = { swlA: "SWL dB(A)", swl: "SWL dB", splA: "SPL dB(A)", spl: "SPL dB" };
const AHU_TOOL = "DG-SARIA Acoustic Calculator — AHU Module";
/* Unit name shown in titles / diagrams: AHU | MAHU | KMAHU | OAHU (set by the form via equipment.ahuLabel) */
const ahuTitle = eq => (eq && eq.ahuLabel) || "AHU";
const AHU_TYPE_TEXT = { ahu: "AHU (Supply / Return)", mahu: "MAHU (Intake / Supply)", kmahu: "KMAHU (Intake / Supply)", oahu: "OAHU (Intake / Supply)", other: "Other AHUs (All paths)" };
const N_BANDS = 8;
const TOTAL_COLS = 13;

function inputRowsFor(P) {
  const f = P.form;
  const label = NOISE_LABEL[f.noiseDataType] || "SWL dB(A)";
  const isSPL = f.noiseDataType === "splA" || f.noiseDataType === "spl";
  const rows = [{ label: `${label} — per octave band (input)`, vals: P.rawInput }];
  if (isSPL) {
    const rm = f.splMeasDist || 1;
    rows.push({ label: `→ Converted SWL dB(A)  [SPL → SWL: +20·Log(r)+11 = ${r2(20 * Math.log10(Math.max(0.01, rm)) + 11)} dB, r = ${rm} m]`, vals: P.SWL_A_arr, cls: "lgy" });
  }
  if (f.noiseDataType === "swl") rows.push({ label: "→ SWL dB(A) (after A-weighting)", vals: P.SWL_A_arr, cls: "lgy" });
  rows.push({ label: "A-Weighting Correction", vals: A_WEIGHT_DISPLAY });
  rows.push({ label: "Non A-Weighted SWL (dB)", vals: P.SWL, cls: "gn", bold: true });
  if (P.isDucted) rows.push({ label: "ENV Correction Factor", vals: ENV_CF, cls: "ayl" });
  return rows;
}

function roomRowFor(P) {
  const f = P.form;
  if (f.roomMode === "spaceRoom") {
    return { label: `Space / Room Effect @ Receiver — Schultz (r = ${f.roomDist} m, V = ${r2(f.roomLen * f.roomWid * f.roomHei)} m³)`, w: f.roomWid, h: f.roomHei, l: f.roomLen, vals: P.roomEff };
  }
  if (f.roomMode === "distEffect") {
    return { label: `Distance Effect @ Receiver — 10·Log(Q/4πr²), r = ${f.distDist || 1} m, Q = ${f.distQ || 2}`, vals: P.roomEff };
  }
  return null;
}

function pathRows(P) {
  const f = P.form;
  const rows = [{ label: "SOUND POWER LEVEL (non A-weighted)", vals: P.SWL, bold: true }];
  if (P.isDucted) {
    rows.push({ label: "Environmental Correction Factor", vals: ENV_CF });
    P.ductResults.forEach((res, idx) => {
      const d = res.d;
      const lined = d.type === "lined";
      if (idx > 0 && d.branchIncluded) rows.push({ label: `${esc(d.label)} — Branch Power Division IL`, w: d.width_mm, h: d.height_mm, l: "", vals: BANDS.map(() => res.branchDB), neg: true });
      rows.push({ label: `${esc(d.label)} — ${lined ? `Lined Duct IL (${d.liningThick} in lining)` : "Unlined Duct IL"}`, w: d.width_mm, h: d.height_mm, l: d.length_m, vals: res.ductIL, neg: true });
      if (Number(d.elbows) > 0) rows.push({ label: `${esc(d.label)} — Elbow IL (${d.elbows} nos)`, w: d.width_mm, h: "", l: d.elbows, vals: res.elbowIL, neg: true });
    });
    if (f.flexOn) rows.push({ label: `Flexible Duct Insertion Loss — Ø${f.flexW} mm`, w: f.flexW, h: "", l: f.flexLen, vals: P.flexIL, neg: true });
    if (P.hasAtt) rows.push({ label: `Attenuator / Acoustic Louver${f.attenuator.model ? " " + esc(f.attenuator.model) : ""} — Insertion Loss`, w: f.attenuator.width_mm, h: f.attenuator.height_mm, l: f.attenuator.length_mm ? r2(f.attenuator.length_mm / 1000) : "", vals: P.attArr, neg: true });
    if (f.grillDistOn) rows.push({ label: `Distance Effect — Duct to Grill (r = ${f.grillDistDist || 1} m, Q = ${f.grillDistQ || 2})`, vals: P.grillDistEff });
    const rr = roomRowFor(P); if (rr) rows.push(rr);
    if (f.erlOn && f.erlCase === "case2") {
      rows.push({ label: "Total Transmission Loss Lp at Receiver Location (dB)", vals: P.preTotalLp, bold: true });
      rows.push({ label: `End Reflection Factor — ${f.erlNC} (NC criterion, log-combined with Lp)`, vals: P.erlVal });
      rows.push({ label: "Calculated Final Noise (dB)", vals: P.finalLp, cls: "ayl", bold: true });
    } else {
      if (f.erlOn) rows.push({ label: `End Reflection Loss (DG Method) — ${f.erlW} × ${f.erlH} mm`, w: f.erlW, h: f.erlH, l: "1", vals: P.erlVal, neg: true });
      rows.push({ label: "Total Lp @ Receiver (dB)", vals: P.finalLp, cls: "ayl", bold: true });
    }
  } else {
    rows.push({ label: `Transmission Loss — ${esc(f.material)}`, vals: P.ceilTL, neg: true });
    const rr = roomRowFor(P); if (rr) rows.push(rr);
    rows.push({ label: "Total Transmission Loss Lp @ Receiver (dB)", vals: P.finalLp, cls: "ayl", bold: true });
  }
  if (P.hasAtt && P.critNoAtt) {
    rows.push({ label: "Total Lp at Receiver — WITHOUT Sound Attenuator (dB)", vals: P.totalLpNoAtt, cls: "lgy" });
    rows.push({ label: `Calculated Noise Level WITHOUT Sound Attenuator: ${P.critNoAtt.ratingText} — ${P.critNoAtt.pass ? "PASS" : "FAIL"}`, vals: BANDS.map(() => "—"), cls: P.critNoAtt.pass ? "gn" : "rd", bold: true });
  }
  if (P.crit && P.crit.reqVals) {
    rows.push({ label: `Required Noise Level: ${P.crit.reqText} (dB)`, vals: P.crit.reqVals, cls: "lgy" });
    rows.push({ label: "Additional dB Reduction Required", vals: P.addlRed.map(v => v > 0 ? r1(v) : 0), cls: "yl", bold: true });
  } else if (P.crit) {
    rows.push({ label: "Total Lp + A-Weighting at Receiver Location (dB(A))", vals: P.finalLp.map((v, i) => r2(v + A_WEIGHT_STD[i])), cls: "ayl", bold: true });
  }
  return rows;
}

/* ═══════════════════════════════════════════════════════
   RADIATED PATH DIAGRAMS (through ceiling above / below)
═══════════════════════════════════════════════════════ */
function buildAHURadDiagram(P, uid) {
  const f = n => (+n).toFixed(1);
  const form = P.form, PC = P.color;
  const above = P.key === "ceiling_above";
  const mode = form.roomMode;
  const dist = mode === "spaceRoom" ? form.roomDist : mode === "distEffect" ? (form.distDist || 1) : "–";
  const SW = 1100, SH = 480;
  const LWX = 100, RWX = 1000, WT = 36, IL = LWX + WT, IR = RWX - WT;
  const MK = `fmk-${uid}`, GS = `fgs-${uid}`, GW = `fgw-${uid}`, GC = `fgc-${uid}`;
  const defs = `
    <marker id="${MK}" markerUnits="userSpaceOnUse" markerWidth="18" markerHeight="14" refX="15" refY="7" orient="auto"><polygon points="0 0,18 7,0 14" fill="${PC}"/></marker>
    <linearGradient id="${GS}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#c5d5db"/><stop offset="40%" stop-color="#8fa3ad"/><stop offset="100%" stop-color="#3d5a63"/></linearGradient>
    <linearGradient id="${GW}" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#c5d5db"/><stop offset="50%" stop-color="#a8bfc7"/><stop offset="100%" stop-color="#4a6670"/></linearGradient>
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
  const wall = (x, y, w, h) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="url(#${GW})" stroke="#4a6670" stroke-width="2.5"/>
    <text x="${f(x + w / 2)}" y="${f(y + h / 2 + 4)}" text-anchor="middle" font-size="9" font-weight="bold" fill="#2c4a55" font-family="Arial" transform="rotate(-90,${f(x + w / 2)},${f(y + h / 2)})">WALL</text>`;
  const tag = (x, y, txt, w) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="20" fill="#334155" rx="3"/><text x="${f(x + 8)}" y="${f(y + 14)}" font-size="10.5" font-weight="bold" fill="#e2e8f0" font-family="Arial">${txt}</text>`;
  const badge = (cx, cy, txt) => {
    const bw = txt.length * 7.6 + 26;
    return `<rect x="${f(cx - bw / 2 + 2)}" y="${f(cy - 11)}" width="${f(bw)}" height="24" fill="#00000030" rx="7"/><rect x="${f(cx - bw / 2)}" y="${f(cy - 13)}" width="${f(bw)}" height="24" fill="${PC}" rx="7"/><text x="${f(cx)}" y="${f(cy + 4)}" text-anchor="middle" font-size="11" font-weight="bold" fill="white" font-family="Arial">${txt}</text>`;
  };
  const unit = (x, y, w, h) => `<rect x="${x + 3}" y="${y + 3}" width="${w}" height="${h}" fill="#00000020" rx="4"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${GC})" stroke="#1e293b" stroke-width="2.5" rx="4"/>
    <circle cx="${x + 38}" cy="${y + h / 2}" r="20" fill="#3a6070" stroke="#2d4a5a" stroke-width="2"/>
    <circle cx="${x + 38}" cy="${y + h / 2}" r="6" fill="#1a3040"/>
    <text x="${x + 90}" y="${y + h / 2 + 5}" text-anchor="middle" font-size="14" font-weight="bold" fill="#fff" font-family="Arial">${esc(ahuTitle(P.equip))}</text>`;
  const recv = (rx, ry, side) => `<circle cx="${rx}" cy="${ry}" r="22" fill="${PC}" opacity="0.15" stroke="${PC}" stroke-width="2"/>
    <circle cx="${rx}" cy="${ry}" r="16" fill="white" stroke="${PC}" stroke-width="2.5"/>
    <text x="${rx}" y="${ry + 4}" text-anchor="middle" font-size="9" font-weight="bold" fill="${PC}" font-family="Arial">R</text>
    <text x="${side ? rx + 30 : rx}" y="${side ? ry - 2 : ry + 36}" text-anchor="${side ? "start" : "middle"}" font-size="9" font-weight="bold" fill="${PC}" font-family="Arial">Receiver</text>
    <text x="${side ? rx + 30 : rx}" y="${side ? ry + 10 : ry + 48}" text-anchor="${side ? "start" : "middle"}" font-size="9" fill="${PC}" font-family="Arial">${dist}${dist === "–" ? "" : " m"}</text>`;
  const arrow = d => `<path d="${d}" fill="none" stroke="${PC}" stroke-width="2" opacity="0.25" stroke-linecap="round"/>
    <path d="${d}" fill="none" stroke="${PC}" stroke-width="5" stroke-linecap="round" stroke-dasharray="13,5" marker-end="url(#${MK})"/>`;
  const roomNote = mode === "spaceRoom" ? `Room ${form.roomLen} × ${form.roomWid} × ${form.roomHei} m` : mode === "distEffect" ? `r = ${form.distDist || 1} m, Q = ${form.distQ || 2}` : "";

  let svg = `<defs>${defs}</defs><rect width="${SW}" height="${SH}" fill="#f1f5f9"/>`;
  if (!above) {
    // AHU in the ceiling void, receiver in the room below the false ceiling
    const TS0 = 30, TS1 = 74, FC0 = 190, FC1 = 200, FL0 = 400, FL1 = 444;
    svg += `<rect x="${IL}" y="${TS1}" width="${IR - IL}" height="${FC0 - TS1}" fill="#fdfcf7" stroke="#7b96a0" stroke-width="1.5"/>
      <rect x="${IL}" y="${FC1}" width="${IR - IL}" height="${FL0 - FC1}" fill="#eef6ff"/>
      ${slab(IL, TS0, IR - IL, TS1 - TS0, "RC SLAB")}
      ${slab(IL, FL0, IR - IL, FL1 - FL0, "RC SLAB / FLOOR")}
      ${wall(LWX, TS0, WT, FL1 - TS0)}${wall(IR, TS0, WT, FL1 - TS0)}
      <rect x="${IL}" y="${FC0}" width="${IR - IL}" height="${FC1 - FC0}" fill="#e2e8f0" stroke="#64748b" stroke-width="1.2" stroke-dasharray="10,4"/>
      <text x="${IL + 8}" y="${FC0 - 6}" font-size="9" fill="#64748b" font-family="Arial" font-weight="bold">CEILING VOID / PLENUM</text>
      <text x="${IL + 8}" y="${FC1 + 14}" font-size="9" fill="#64748b" font-family="Arial" font-weight="bold">FALSE CEILING — ${esc(form.material)}</text>`;
    svg += tag(IL + 560, TS1 + 8, `${ahuTitle(P.equip)} IN CEILING VOID`, 170);
    svg += `<text x="${(IL + IR) / 2}" y="${FL0 - 12}" text-anchor="middle" font-size="11" font-weight="bold" fill="#475569" font-family="Arial">ROOM BELOW — RECEIVER ROOM${roomNote ? " (" + roomNote + ")" : ""}</text>`;
    const fx = 170, fy = 96, fw = 130, fh = 74, rx = fx + fw / 2, ry = 330;
    svg += unit(fx, fy, fw, fh) + arrow(`M ${rx} ${fy + fh} L ${rx} ${ry - 24}`) + recv(rx, ry) + badge(rx + 170, 282, "THROUGH CEILING BELOW");
  } else {
    // AHU in the plant room below, receiver in the room above the ceiling slab
    const TS0 = 30, TS1 = 74, MS0 = 220, MS1 = 262, FL0 = 400, FL1 = 444;
    svg += `<rect x="${IL}" y="${TS1}" width="${IR - IL}" height="${MS0 - TS1}" fill="#eef6ff"/>
      <rect x="${IL}" y="${MS1}" width="${IR - IL}" height="${FL0 - MS1}" fill="#fdfcf7" stroke="#7b96a0" stroke-width="1.5"/>
      ${slab(IL, TS0, IR - IL, TS1 - TS0, "RC SLAB")}
      ${slab(IL, MS0, IR - IL, MS1 - MS0, "CEILING SLAB — " + esc(form.material))}
      ${slab(IL, FL0, IR - IL, FL1 - FL0, "RC SLAB / FLOOR")}
      ${wall(LWX, TS0, WT, FL1 - TS0)}${wall(IR, TS0, WT, FL1 - TS0)}`;
    svg += tag(IL + 330, MS1 + 8, "PLANT ROOM (Source Room)", 200);
    svg += `<text x="${(IL + IR) / 2}" y="${MS0 - 12}" text-anchor="middle" font-size="11" font-weight="bold" fill="#475569" font-family="Arial">ROOM ABOVE — RECEIVER ROOM${roomNote ? " (" + roomNote + ")" : ""}</text>`;
    const fx = 170, fh = 90, fw = 130, fy = FL0 - fh, rx = fx + fw / 2, ry = 140;
    svg += `<rect x="${fx - 8}" y="${FL0 - 8}" width="${fw + 16}" height="8" fill="#334155" rx="2"/>` + unit(fx, fy, fw, fh)
      + arrow(`M ${rx} ${fy} L ${rx} ${ry + 26}`) + recv(rx, ry, true) + badge(rx + 190, 330, "THROUGH CEILING ABOVE");
  }
  return `
<div style="margin:10px 0 14px;page-break-inside:avoid;overflow:hidden">
  <div style="font-family:'Times New Roman',serif;font-size:9.5pt;font-weight:bold;color:#1e3a5f;margin-bottom:6px;text-align:center;letter-spacing:0.06em;text-transform:uppercase">
    Fig. 2 &mdash; Space Geometry &amp; Sound Transmission Path &nbsp;&bull;&nbsp; ${esc(P.label)}
  </div>
  <svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}" viewBox="0 0 ${SW} ${SH}" overflow="hidden" style="max-width:100%;height:auto;display:block;margin:0 auto;border:2px solid #334155;border-radius:6px;background:#f1f5f9">
    ${svg}
  </svg>
</div>`;
}

const buildAHUDiagram = (P, uid) => (P.isDucted ? buildAHUDuctDiagram(P, uid) : buildAHURadDiagram(P, uid));

/* ═══════════════════════════════════════════════════════
   HTML REPORT
═══════════════════════════════════════════════════════ */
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
      <div class="report-banner-right" style="margin-top:2px">${AHU_TOOL}</div>
    </td>
  </tr>
  </table>
</div>`;
}
const footer = proj => `<div class="footer-line">Date: ${proj.date} &nbsp;|&nbsp; Rev: ${proj.revision} &nbsp;|&nbsp; Generated by ${AHU_TOOL}</div>`;

function infoBlock(P, proj, all) {
  const td = (t, b) => `<td style="border:none;${b ? "width:14%;font-weight:bold;" : "width:36%;"}font-size:8.5pt;padding:1px 3px">${t}</td>`;
  const f = P.form;
  const isSPL = f.noiseDataType === "splA" || f.noiseDataType === "spl";
  const onList = all.map(p => p.short).join(", ") || "—";
  const roomTxt = f.roomMode === "spaceRoom" ? "Space / Room Effect" : f.roomMode === "distEffect" ? "Distance Effect" : "None";
  return `
<div class="info-block">
  <div class="section-label">Project & Calculation Information</div>
  <table style="border:none;border-collapse:collapse;width:100%">
  <tr>${td("PROJECT:", 1)}${td(proj.name)}${td("CLIENT:", 1)}${td(proj.client)}</tr>
  <tr>${td("CONTRACTOR:", 1)}${td(proj.contractor)}${td("LOCATION:", 1)}${td(proj.location)}</tr>
  <tr>${td("PREPARED BY:", 1)}${td(proj.preparedBy)}${td("CHECKED BY:", 1)}${td(proj.checkedBy)}</tr>
  <tr>${td("PATH:", 1)}${td(esc(P.label) + (P.isDucted ? " (Ducted)" : " (Radiated)"))}${td("PATHS INCLUDED:", 1)}${td(esc(onList))}</tr>
  <tr>${td("NOISE INPUT:", 1)}${td((NOISE_LABEL[f.noiseDataType] || "SWL dB(A)") + (isSPL ? ` @ r = ${f.splMeasDist || 1} m` : ""))}${td("RECEIVER CORR.:", 1)}${td(roomTxt)}</tr>
  <tr>${td("EQUIPMENT ID:", 1)}${td(esc((P.equip && P.equip.equipmentId) || "-"))}${td("MODEL NUMBER:", 1)}${td(esc((P.equip && P.equip.modelNumber) || "-"))}</tr>
  <tr>${td("BUILDING REF:", 1)}${td(esc((P.equip && P.equip.buildingRef) || "-"))}${td("AHU TYPE:", 1)}${td(esc(AHU_TYPE_TEXT[P.equip && P.equip.ahuType] || ahuTitle(P.equip)))}</tr>
  <tr>${td(P.crit && P.crit.mode === "dBA" ? "REQUIRED LIMIT:" : "REQUIRED " + (P.crit ? P.crit.mode : "NC") + ":", 1)}${td(P.crit ? P.crit.reqText : "-")}${td("REVISION:", 1)}${td(proj.revision)}</tr>
  </table>
</div>`;
}

export function buildAHUHTMLReport(forms, project, equipment) {
  const paths = computeAHU(forms, equipment);
  const proj = projectView(project);

  if (!paths.length) {
    return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>${CSS}</style></head><body><div class="page">
${pageBanner((ahuTitle(equipment) + " ACOUSTIC CALCULATION REPORT"), "No active paths", proj)}
<p style="padding:20px;font-size:11pt">All paths are turned OFF. Enable at least one path in the input form to generate the report.</p>${footer(proj)}</div></body></html>`;
  }

  const pages = paths.map((P, i) => {
    const cls = P.ncPass ? "gn" : "rd";
    const ncGraph = buildNCCurveGraph({ [P.short]: P.finalLp }, P.crit.req, P.crit.mode);
    const pRows = pathRows(P), sdP = rowsHaveDims(pRows), inRows = inputRowsFor(P), sdI = rowsHaveDims(inRows);
    return `
${i > 0 ? `<div class="pg"></div>` : ""}
<div class="page">
${pageBanner((ahuTitle(equipment) + " ACOUSTIC CALCULATION REPORT"), `${esc(P.label)} — ${P.isDucted ? "Duct-Borne" : "Radiated"} Noise Assessment`, proj)}
${infoBlock(P, proj, paths)}
<div class="chart-section">
  <div class="section-label">Sound Power Level — Input Data</div>
  <table>${COLGROUP}<thead>${bandHeadRow(sdI)}</thead><tbody>${inRows.map(r => htmlDataRow(r, sdI)).join("")}</tbody></table>
</div>
<div class="chart-section">
  <div class="section-label">Acoustic Calculation — Octave Band Analysis</div>
  <table>${COLGROUP}
  <thead>
    <tr><th colspan="${TOTAL_COLS}" style="background:#1e3a5f;color:#fff;font-size:9pt;text-align:left;padding:4px 6px">Path ${i + 1} &nbsp;|&nbsp; ${esc(P.label)}</th></tr>
    ${bandHeadRow(sdP)}
  </thead>
  <tbody>
    ${pRows.map(r => htmlDataRow(r, sdP)).join("")}
    <tr>
      <td class="l bold" colspan="5">Required Noise Level @ Receiver</td>
      ${Array(N_BANDS - 1).fill(`<td></td>`).join("")}<td class="c bold">${P.crit.reqText}</td>
    </tr>
    <tr>
      <td class="l bold ${cls}" colspan="5"><b>Calculated Noise Level at Receiver — ${P.crit.mode === "dBA" ? "dB(A)" : P.crit.mode + " Rating"}</b></td>
      ${Array(N_BANDS - 1).fill(`<td class="${cls}"></td>`).join("")}
      <td class="c bold ${cls}"><b>${P.crit.ratingText} — ${P.ncPass ? "PASS" : "FAIL"}</b></td>
    </tr>
  </tbody></table>
</div>
${footer(proj)}
</div>
<div class="pg"></div>
<div class="page">
${pageBanner((ahuTitle(equipment) + " ACOUSTIC CALCULATION REPORT"), `${esc(P.label)} — Geometry & Charts`, proj)}
${buildAHUDiagram(P, "h" + (i + 1))}
${buildSWLBarChart(P.SWL, P.finalLp, esc(P.label))}
${ncGraph}
${footer(proj)}
</div>`;
  }).join("");

  const sumRows = [];
  paths.forEach(P => {
    sumRows.push({ label: `${esc(P.label)} — Total Lp @ Receiver (dB)`, vals: P.finalLp, cls: "ayl", bold: true });
    if (P.crit.reqVals) {
      sumRows.push({ label: `${esc(P.label)} — ${P.crit.reqText} Criterion (dB)`, vals: P.crit.reqVals, cls: "lgy" });
      sumRows.push({ label: `${esc(P.label)} — Additional Reduction Required (dB)`, vals: P.addlRed.map(v => v > 0 ? r1(v) : 0), cls: "yl", bold: true });
    }
  });
  const resultRows = paths.map(P => {
    const cls = P.ncPass ? "gn" : "rd";
    return `<tr>
      <td class="l bold ${cls}" colspan="5"><b>${esc(P.label)} — Required ${P.crit.reqText} | Calculated Noise Level at Receiver</b></td>
      ${Array(N_BANDS - 1).fill(`<td class="${cls}"></td>`).join("")}
      <td class="c bold ${cls}"><b>${P.crit.ratingText} — ${P.ncPass ? "PASS" : "FAIL"}</b></td>
    </tr>`;
  }).join("");
  const summary = `
<div class="pg"></div>
<div class="page">
${pageBanner((ahuTitle(equipment) + " ACOUSTIC CRITERIA — SUMMARY"), "All Paths Summary", proj)}
<div class="chart-section">
  <div class="section-label">Summary — Path Results at Receiver</div>
  <table>${COLGROUP}
  <thead>
    <tr><th colspan="5">Path Results at Receiver</th><th colspan="${N_BANDS}">Octave Band Frequency (Hz)</th></tr>
    ${bandHeadRow(rowsHaveDims(sumRows))}
  </thead>
  <tbody>${sumRows.map(r => htmlDataRow(r, rowsHaveDims(sumRows))).join("")}${resultRows}</tbody></table>
</div>
${footer(proj)}
</div>`;

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<title>${ahuTitle(equipment)} Acoustic Calculation Report — ${proj.name}</title>
<style>${CSS}</style>
</head><body>${pages}${summary}</body></html>`;
}

/* ═══════════════════════════════════════════════════════
   PDF / WORD DOWNLOAD
═══════════════════════════════════════════════════════ */
export function downloadAHUPDF(forms, project, equipment) {
  const html = buildAHUHTMLReport(forms, project, equipment);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, "_blank");
  if (win) {
    win.onload = () => { setTimeout(() => { win.focus(); win.print(); }, 800); };
  } else {
    const a = document.createElement("a");
    a.href = url; a.download = ahuTitle(equipment) + "_Acoustic_Report.html"; a.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

const plain = s => String(s ?? "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

export async function downloadAHUWord(forms, project, equipment) {
  const { Document, Packer, Paragraph, Table, TableRow, TableCell, TextRun, AlignmentType, BorderStyle, WidthType, ShadingType } = await import("docx");
  const paths = computeAHU(forms, equipment);
  const proj = projectView(project);
  const P_ = s => plain(s);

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
  const hasDimVal = x => x !== undefined && x !== null && x !== "" && Number(x) !== 0;
  const rowsHaveDims = rows => rows.some(r => hasDimVal(r.w) || hasDimVal(r.h) || hasDimVal(r.l));
  const headRow = (sd = true) => new TableRow({ children: [...(sd ? [hCell("Description"), hCell("Width (mm)"), hCell("Height (mm)"), hCell("Length (M) / No."), hCell("STC")] : [hCell("Description", 5)]), ...BANDS.map(b => hCell(b + " Hz"))] });
  const dataRow = (r, sd = true) => {
    const shade = SHADE[r.cls] || WHT;
    const s = x => (x === undefined || x === null ? "" : String(x));
    return new TableRow({ children: [
      cell(P_(r.label), { shade, bold: r.bold, align: AlignmentType.LEFT, span: sd ? 1 : 5 }),
      ...(sd ? [cell(s(r.w), { shade }), cell(s(r.h), { shade }), cell(s(r.l), { shade }), cell("", { shade })] : []),
      ...r.vals.map(v => cell(fmt(v, r.neg), { shade, bold: r.bold })),
    ] });
  };
  const tbl = rows => new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows });
  const banner = (title, sub) => [
    new Paragraph({ children: [run(title, { bold: true, size: 26, color: "FFFFFF" })], shading: SHADE.navy, spacing: { before: 0, after: 0 } }),
    new Paragraph({ children: [run(`${P_(proj.name)}  |  ${sub}  |  Rev: ${P_(proj.revision)}  |  Date: ${proj.date}`, { size: 15, color: "FFFFFF" })], shading: SHADE.navy, spacing: { before: 0, after: 80 } }),
  ];

  const children = [];
  if (!paths.length) {
    children.push(...banner((ahuTitle(equipment) + " ACOUSTIC CALCULATION REPORT"), "No active paths"));
    children.push(para("All paths are turned OFF. Enable at least one path in the input form."));
  }
  paths.forEach((P, i) => {
    const f = P.form;
    const isSPL = f.noiseDataType === "splA" || f.noiseDataType === "spl";
    children.push(...banner((ahuTitle(equipment) + " ACOUSTIC CALCULATION REPORT"), `${P.label} — ${P.isDucted ? "Duct-Borne" : "Radiated"} Noise Assessment`));
    const info = [
      ["PROJECT", P_(proj.name), "CLIENT", P_(proj.client)],
      ["CONTRACTOR", P_(proj.contractor), "LOCATION", P_(proj.location)],
      ["PREPARED BY", P_(proj.preparedBy), "CHECKED BY", P_(proj.checkedBy)],
      ["PATH", P.label + (P.isDucted ? " (Ducted)" : " (Radiated)"), "PATHS INCLUDED", paths.map(p => p.short).join(", ")],
      ["NOISE INPUT", (NOISE_LABEL[f.noiseDataType] || "SWL dB(A)") + (isSPL ? ` @ r = ${f.splMeasDist || 1} m` : ""), "REQUIRED " + P.crit.mode, P.crit.reqText],
      ["EQUIPMENT ID", (P.equip && P.equip.equipmentId) || "-", "MODEL NUMBER", (P.equip && P.equip.modelNumber) || "-"],
      ["BUILDING REF", (P.equip && P.equip.buildingRef) || "-", "AHU TYPE", AHU_TYPE_TEXT[P.equip && P.equip.ahuType] || ahuTitle(P.equip)],
    ];
    children.push(tbl(info.map(r => new TableRow({ children: [
      cell(r[0] + ":", { bold: true, shade: SHADE.lgy, align: AlignmentType.LEFT }), cell(r[1], { align: AlignmentType.LEFT }),
      cell(r[2] + ":", { bold: true, shade: SHADE.lgy, align: AlignmentType.LEFT }), cell(r[3], { align: AlignmentType.LEFT }),
    ] }))), sp());
    children.push(para([run("Sound Power Level — Input Data", { bold: true, size: 16, color: "1E3A5F" })]));
    { const inR = inputRowsFor(P), sdI = rowsHaveDims(inR); children.push(tbl([headRow(sdI), ...inR.map(r => dataRow(r, sdI))]), sp()); }
    children.push(para([run(`Path ${i + 1} | ${P.label}`, { bold: true, size: 18, color: "1E3A5F" })]));
    const rs = P.ncPass ? SHADE.gn : SHADE.rd;
    const pR = pathRows(P), sdP = rowsHaveDims(pR);
    children.push(tbl([
      headRow(sdP),
      ...pR.map(r => dataRow(r, sdP)),
      new TableRow({ children: [cell("Required Noise Level @ Receiver", { bold: true, align: AlignmentType.LEFT, span: 5 }), ...Array(N_BANDS - 1).fill(null).map(() => cell("")), cell(P.crit.reqText, { bold: true })] }),
      new TableRow({ children: [cell("Calculated Noise Level at Receiver — " + (P.crit.mode === "dBA" ? "dB(A)" : P.crit.mode + " Rating"), { bold: true, align: AlignmentType.LEFT, span: 5, shade: rs }), ...Array(N_BANDS - 1).fill(null).map(() => cell("", { shade: rs })), cell(`${P.crit.ratingText} — ${P.ncPass ? "PASS" : "FAIL"}`, { bold: true, shade: rs })] }),
    ]), sp());
  });

  if (paths.length) {
    children.push(para([run("Summary — Path Results at Receiver", { bold: true, size: 16, color: "1E3A5F" })]));
    const sumRows = [];
    paths.forEach(P => {
      sumRows.push({ label: `${P.label} — Total Lp @ Receiver (dB)`, vals: P.finalLp, cls: "ayl", bold: true });
      if (P.crit.reqVals) {
        sumRows.push({ label: `${P.label} — ${P.crit.reqText} Criterion (dB)`, vals: P.crit.reqVals, cls: "lgy" });
        sumRows.push({ label: `${P.label} — Additional Reduction Required (dB)`, vals: P.addlRed.map(v => v > 0 ? r1(v) : 0), cls: "yl", bold: true });
      }
    });
    children.push(tbl([
      headRow(rowsHaveDims(sumRows)),
      ...sumRows.map(r => dataRow(r, rowsHaveDims(sumRows))),
      ...paths.map(P => {
        const rs = P.ncPass ? SHADE.gn : SHADE.rd;
        return new TableRow({ children: [cell(`${P.label} — Required ${P.crit.reqText} | Calculated Noise Level at Receiver`, { bold: true, align: AlignmentType.LEFT, span: 5, shade: rs }), ...Array(N_BANDS - 1).fill(null).map(() => cell("", { shade: rs })), cell(`${P.crit.ratingText} — ${P.ncPass ? "PASS" : "FAIL"}`, { bold: true, shade: rs })] });
      }),
    ]), sp());
  }
  children.push(para([run(`Date: ${proj.date}  |  Rev: ${P_(proj.revision)}  |  ${AHU_TOOL}`, { size: 13, italic: true, color: "888888" })], { align: AlignmentType.RIGHT }));

  const doc = new Document({ sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 720, right: 600, bottom: 720, left: 600 } } }, children }] });
  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${ahuTitle(equipment)}_Acoustic_Report_${P_(proj.name).replace(/\s+/g, "_")}_Rev${P_(proj.revision)}.docx`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ═══════════════════════════════════════════════════════
   DOWNLOAD BUTTON + PREVIEW MODAL (same pattern as the DG / FCU / Fan report)
═══════════════════════════════════════════════════════ */
export default function AHUReportDownload({ forms, project, equipment }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(null);
  const [error, setError] = useState("");

  const previewHtml = useMemo(() => (open && forms ? buildAHUHTMLReport(forms, project, equipment) : ""), [open, forms, project, equipment]);
  const nPaths = useMemo(() => (open && forms ? computeAHU(forms, equipment).length : 0), [open, forms, equipment]);

  if (!forms) return null;

  const handle = async type => {
    setLoading(type); setError("");
    try {
      if (type === "pdf") downloadAHUPDF(forms, project, equipment);
      else await downloadAHUWord(forms, project, equipment);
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
                <span style={{ fontSize: 15, fontWeight: 700, color: "#0F172A" }}>{ahuTitle(equipment)} Acoustic Report Preview</span>
                <span style={{ fontSize: 11, color: "#64748B", marginLeft: 10 }}>{nPaths} path{nPaths === 1 ? "" : "s"} · A4 Portrait</span>
              </div>
              <button onClick={() => setOpen(false)} type="button" style={{ background: "none", border: "none", cursor: "pointer", color: "#94A3B8", fontSize: 22, lineHeight: 1, padding: "2px 6px" }}>✕</button>
            </div>

            <div style={S.preview}>
              <iframe srcDoc={previewHtml} title={ahuTitle(equipment) + " Report Preview"} style={{ width: "100%", height: "100%", border: "none" }} sandbox="allow-same-origin" />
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