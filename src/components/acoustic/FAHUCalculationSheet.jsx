import { useState, useCallback, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Wind, Waves, ChevronDown, ChevronUp, Calculator, Layers, Zap } from "lucide-react";
import FAHUReportDownload from "./FAHUReportDownload";

/* ═══════════════════════════════════════════════════════════════════
   FAHU ACOUSTIC CALCULATION SHEET
   6 independent path sheets — same code structure as FCU:
     Ducted  : Intake | Supply | Return | Exhaust
     Radiated: Through Ceiling Above | Through Ceiling Below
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

const NC_ROWS=[
  {nc:15,left:[47,36,29,22,17,14,12,11]},{nc:20,left:[51,40,33,26,22,19,17,16]},
  {nc:25,left:[54,44,37,31,27,24,22,21]},{nc:30,left:[57,48,41,35,31,29,28,27]},
  {nc:35,left:[60,52,45,40,36,34,33,32]},{nc:40,left:[64,56,50,45,41,39,38,37]},
  {nc:45,left:[67,60,54,49,46,44,43,42]},{nc:50,left:[71,64,58,54,51,49,48,47]},
  {nc:55,left:[74,67,62,58,56,54,53,52]},{nc:60,left:[77,71,67,63,61,59,58,57]},
  {nc:65,left:[80,75,71,68,66,64,63,62]},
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

function calcERLNC(swlArr,ncRating){
  const nc=ERL_TABLE[ncRating]||ERL_TABLE["NC-18"];
  return swlArr.map((swl,i)=>r2(nc[i]-swl));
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
function calcNCRating(lp){
  for(const row of NC_ROWS){if(!lp.some((v,i)=>v>row.left[i])) return row.nc;} return ">65";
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

/* ── Default form for each path ── */
function defaultPathForm(pathDef){
  const isDucted=DUCTED_PATHS.some(p=>p.key===pathDef.key);
  return{
    on:true,
    requiredNC:40,
    noiseDataType:"swlA",
    splMeasDist:1,
    swlA:emptyBand(),
    // Duct fields (ducted paths only)
    ...(isDucted?{
      ducts:[defaultDuct(0,pathDef.short)],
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
export default function FAHUInputForm({project}){
  const[forms,setForms]=useState(()=>defaultAllForms());
  const[activeKey,setActiveKey]=useState("intake");
  const[tab,setTab]=useState("input"); // "input" | "results"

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
  const ductResults  =isDucted?calcDuctChain(form.ducts||[]):[];
  const allDuctIL    =isDucted?BANDS.map((_,i)=>ductResults.reduce((s,r)=>s+r.totalIL[i],0)):ZERO8();
  const flexIL       =isDucted&&form.flexOn?calcFlexIL(form.flexW,form.flexLen):ZERO8();
  const erlVal       =isDucted&&form.erlOn?(form.erlCase==="case1"?calcERLAcoustic(form.erlW,form.erlH):calcERLNC(SWL_A_arr,form.erlNC)):ZERO8();
  const grillDistEff =isDucted&&form.grillDistOn?getRoomEff(form.grillDistMode,"","","","",form.grillDistDist,form.grillDistQ):ZERO8();
  const roomEff      =getRoomEff(form.roomMode,form.roomLen,form.roomWid,form.roomHei,form.roomDist,form.distDist,form.distQ);
  const preTotalLp   =isDucted?SWL.map((_,i)=>r1(SWL[i]+ENV_CF[i]+allDuctIL[i]+flexIL[i]+grillDistEff[i]+roomEff[i])):null;
  const totalLp      =isDucted&&preTotalLp?preTotalLp.map((v,i)=>r1(v+erlVal[i])):null;

  /* ── Radiated calcs ── */
  const ceilTL  =!isDucted?(FALSE_CEILING[form.material]||FALSE_CEILING["12.5mm Gypsum Board"]):null;
  const radTotalLp=!isDucted?SWL.map((_,i)=>r1(SWL[i]+(ceilTL?ceilTL[i]:0)+roomEff[i])):null;

  const finalLp=isDucted?totalLp:radTotalLp;
  const ncRating=finalLp?calcNCRating(finalLp):null;
  const ncRow=NC_ROWS.find(r=>r.nc===Number(form.requiredNC))||NC_ROWS[5];
  const addlRed=finalLp?finalLp.map((v,i)=>r1(v-ncRow.left[i])):null;
  const ncPass=typeof ncRating==="number"&&ncRating<=Number(form.requiredNC);
  const ncColor=ncRating===null?"#64748B":ncPass?"#16A34A":"#DC2626";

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
          {finalLp&&<span style={{fontSize:12,fontWeight:800,color:ncColor,background:ncPass?"#F0FDF4":"#FEF2F2",border:`1.5px solid ${ncColor}`,borderRadius:8,padding:"3px 10px"}}>NC {ncRating} {ncPass?"✓":"✗"}</span>}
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

  /* ── TAB switcher ── */
  const TAB=({id,label})=>(
    <button onClick={()=>setTab(id)} type="button"
      style={{padding:"9px 20px",fontSize:13.5,fontWeight:tab===id?700:500,
        borderBottom:`2.5px solid ${tab===id?C:"transparent"}`,
        color:tab===id?C:"#64748B",background:"none",cursor:"pointer"}}>
      {label}
    </button>
  );

  /* ── INPUT TAB ── */
  const InputTab=(
    <div style={{display:"flex",flexDirection:"column",gap:14}}>

      {/* Required NC */}
      <div style={{padding:"14px 16px",borderRadius:14,background:"#fff",border:"1px solid #E2E8F0",boxShadow:"0 1px 4px rgba(0,0,0,.05)",display:"flex",alignItems:"center",gap:16}}>
        <div style={{flex:1}}>
          <SelectInput label="Required NC Level" value={String(form.requiredNC)} onChange={v=>set("requiredNC",Number(v))} options={NC_ROWS.map(r=>({value:String(r.nc),label:`NC ${r.nc}`}))}/>
        </div>
        {ncRating!==null&&<div style={{padding:"10px 18px",borderRadius:10,background:ncPass?"#F0FDF4":"#FEF2F2",border:`2px solid ${ncColor}`,fontWeight:800,fontSize:14,color:ncColor,fontFamily:"Plus Jakarta Sans,sans-serif",whiteSpace:"nowrap"}}>NC {ncRating} {ncPass?"✓ PASS":"✗ FAIL"}</div>}
      </div>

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
          <PathHeader/>
          {form.on&&<div style={{border:`1px solid ${BC}`,borderTop:"none",borderRadius:"0 0 12px 12px",padding:"14px",display:"flex",flexDirection:"column",gap:12}}>
            {/* Duct chain */}
            <DuctCards/>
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
              <RoomInputs/>
              {form.roomMode!=="none"&&<ILTable rows={[{label:form.roomMode==="spaceRoom"?"Space/Room Effect (dB)":"Distance Effect (dB)",values:roomEff,color:C}]}/>}
            </Section>
          </div>}
        </div>
      )}

      {/* ── RADIATED PATH CONTENT ── */}
      {!isDucted&&(
        <div style={{borderLeft:`3px solid ${C}`,borderRadius:"0 12px 12px 0"}}>
          <PathHeader/>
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
              <RoomInputs/>
              {form.roomMode!=="none"&&<ILTable rows={[{label:form.roomMode==="spaceRoom"?"Space/Room Effect (dB)":"Distance Effect (dB)",values:roomEff,color:C}]}/>}
            </Section>
          </div>}
        </div>
      )}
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
          ...(form.grillDistOn?[{label:"Distance Effect — Duct to Grill (dB)",values:grillDistEff}]:[]),
          {label:form.roomMode==="spaceRoom"?"Space/Room Effect @ Receiver (dB)":"Distance Effect (dB)",values:roomEff},
          ...(form.erlOn?[{label:form.erlCase==="case1"?`ERL Case 1 — ${form.erlW}×${form.erlH}mm (dB)`:`End Reflection Factor (${form.erlNC})`,values:erlVal}]:[]),
          {label:"Total Lp @ Receiver (dB)",values:totalLp||ZERO8(),highlight:"total",color:TC},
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

      {/* NC Assessment */}
      {finalLp&&form.on&&<Section icon={Calculator} title="NC Assessment" color={C}>
        <div style={{marginTop:4,borderRadius:12,overflow:"hidden",border:`2px solid ${ncColor}`}}>
          <div style={{overflowX:"auto"}}>
            <table style={{borderCollapse:"collapse",width:"100%",minWidth:640}}>
              <thead><tr style={{background:ncPass?"#F0FDF4":"#FEF2F2"}}>
                <th style={{...thS,textAlign:"left",background:"transparent",color:ncColor}}>NC Assessment</th>
                {BANDS.map(b=><th key={b} style={{...thS,background:"transparent",color:ncColor}}>{b} Hz</th>)}
              </tr></thead>
              <tbody>
                <tr><td style={tdL}>Total Lp at Receiver (dB)</td>{finalLp.map((v,i)=><td key={i} style={tdS}>{r2(v)}</td>)}</tr>
                <tr style={{background:"#F8FAFC"}}><td style={{...tdL,color:"#1D4ED8"}}>NC {form.requiredNC} Curve (dB)</td>{ncRow.left.map((v,i)=><td key={i} style={{...tdS,color:"#1D4ED8",fontWeight:600}}>{v}</td>)}</tr>
                <tr style={{background:(addlRed||[]).some(v=>v>0)?"#FEF2F2":"#F0FDF4"}}>
                  <td style={{...tdL,color:(addlRed||[]).some(v=>v>0)?"#DC2626":"#16A34A"}}>Additional Reduction Required (dB)</td>
                  {(addlRed||[]).map((v,i)=><td key={i} style={{...tdS,fontWeight:700,color:(addlRed||[])[i]>0?"#DC2626":"#16A34A"}}>{r1(v)}</td>)}
                </tr>
              </tbody>
            </table>
          </div>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"16px 20px",background:ncPass?"#F0FDF4":"#FEF2F2"}}>
            <div>
              <p style={{fontFamily:"Plus Jakarta Sans,sans-serif",fontWeight:800,fontSize:18,color:ncColor,margin:0}}>
                Calculated NC Level: <span style={{fontSize:22}}>NC {ncRating}</span>
              </p>
              <p style={{fontSize:13,color:"#64748B",margin:"4px 0 0"}}>Required: NC {form.requiredNC}</p>
            </div>
            <span style={{fontSize:28,fontWeight:900,color:ncColor,fontFamily:"Plus Jakarta Sans,sans-serif"}}>{ncPass?"✓ PASS":"✗ FAIL"}</span>
          </div>
        </div>
      </Section>}

      {!form.on&&<div style={{padding:32,textAlign:"center",color:"#94A3B8",fontSize:14}}>This path is turned OFF — enable it in the Input tab.</div>}
    </div>
  );

  /* ══ RENDER ══ */
  return(
    <div style={{fontFamily:"Inter,sans-serif",padding:"0 0 40px"}}>
      {/* Title */}
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:16,flexWrap:"wrap",gap:12}}>
        <h2 style={{fontFamily:"Plus Jakarta Sans,sans-serif",fontWeight:800,fontSize:18,color:"#0F172A",margin:0}}>
          FAHU — Duct-Borne &amp; Radiated Noise Assessment
        </h2>
        <FAHUReportDownload forms={forms} project={project}/>
      </div>

      {/* ── Path selector tabs ── */}
      <div style={{background:"#fff",borderRadius:12,border:"1px solid #E2E8F0",marginBottom:16,overflow:"hidden"}}>
        {/* Ducted group */}
        <div style={{padding:"8px 12px 0",borderBottom:"1px solid #F1F5F9"}}>
          <div style={{fontSize:10.5,fontWeight:700,color:"#94A3B8",letterSpacing:".06em",textTransform:"uppercase",marginBottom:4,paddingLeft:4}}>Ducted Paths</div>
          <div style={{display:"flex",gap:0}}>
            {DUCTED_PATHS.map(p=>(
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
        </div>
        {/* Radiated group */}
        <div style={{padding:"8px 12px 4px"}}>
          <div style={{fontSize:10.5,fontWeight:700,color:"#94A3B8",letterSpacing:".06em",textTransform:"uppercase",marginBottom:4,paddingLeft:4}}>Radiated Paths</div>
          <div style={{display:"flex",gap:0}}>
            {RADIATED_PATHS.map(p=>(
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
        </div>
      </div>

      {/* ── Input / Results tab bar ── */}
      <div style={{display:"flex",borderBottom:"1.5px solid #E2E8F0",marginBottom:20,gap:4}}>
        <TAB id="input"   label="Input Form"/>
        <TAB id="results" label="Calculation Results"/>
      </div>

      {tab==="input"  &&InputTab}
      {tab==="results"&&ResultsTab}
    </div>
  );
}