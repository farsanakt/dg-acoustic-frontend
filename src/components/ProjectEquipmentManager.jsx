import { useState, useEffect, useRef, useCallback } from "react";
import { ArrowLeft, Save, Loader2 } from "lucide-react";
import toast from "react-hot-toast";

import EquipmentListPanel from "./EquipmentListPanel";
import AcousticInputForm  from "./acoustic/AcousticInputForm";
import AcousticResults    from "./acoustic/AcousticResults";
import FCUInputForm       from "./acoustic/FCUInputForm";
import FanInputForm       from "./acoustic/FanInputForm";
import FAHUInputForm      from "./acoustic/FAHUCalculationSheet";
import AHUInputForm       from "./acoustic/AHUInputForm";
import EcologyInputForm   from "./acoustic/EcologyInputForm";
import { getCalculationsApi } from "@/api/calculationApi";
import {
  listEquipmentApi, createEquipmentApi, updateEquipmentApi, deleteEquipmentApi,
} from "@/api/equipmentApi";
import { useIsMobile } from "@/hooks/useIsMobile";

const SHEETS = {
  fcu: FCUInputForm, fan: FanInputForm, fahu: FAHUInputForm,
  ahu: AHUInputForm, ecology: EcologyInputForm,
};
const SUB_LABEL = { fcu: "FCU", fan: "Fan", fahu: "FAHU", ahu: "AHU", ecology: "Ecology Unit" };

/* ══════════════ Editor: one equipment's calculation sheet ══════════════ */
function EquipmentEditor({ project, equipment, count, onBack, onChanged }) {
  const isMobile  = useIsMobile();
  const isM1      = project.module === "module_1";
  const subType   = project.module2SubType;
  const defName   = isM1 ? `DG-${String(count + 1).padStart(2, "0")}`
                         : `${(SUB_LABEL[subType] || "EQ").replace(/\s/g, "").toUpperCase()}-${String(count + 1).padStart(2, "0")}`;

  const [name,    setName]    = useState(equipment?.name || defName);
  const [saving,  setSaving]  = useState(false);
  const eqIdRef    = useRef(equipment?._id || null);
  const nameRef    = useRef(name);       nameRef.current = name;
  const snapRef    = useRef(equipment?.data ?? null);
  const baseRef    = useRef(null);       // JSON baseline for unsaved-change detection
  const [dirty, setDirty] = useState(false);
  const dgSaveRef = useRef(null);   // Module 1: points at AcousticInputForm's Save & Calculate

  /* Module 1 only: load the linked calculation */
  const [calc,        setCalc]        = useState(null);
  const [calcLoading, setCalcLoading] = useState(isM1 && !!equipment?.calculationId);
  const [calcResults, setCalcResults] = useState(null);
  const [calcReceiver,setCalcReceiver]= useState(null);

  useEffect(() => {
    if (!isM1 || !equipment?.calculationId) return;
    getCalculationsApi(project._id).then(({ data }) => {
      const c = (data.calculations || []).find(x => x._id === equipment.calculationId);
      if (c) { setCalc(c); setCalcResults(c.results); setCalcReceiver(c.receiver); }
    }).catch(() => {}).finally(() => setCalcLoading(false));
  }, []); // eslint-disable-line

  /* Upsert the Equipment record (create on first save, update afterwards) */
  const upsert = async (body) => {
    if (eqIdRef.current) {
      const { data } = await updateEquipmentApi(project._id, eqIdRef.current, body);
      return data.equipment;
    }
    const { data } = await createEquipmentApi(project._id, body);
    eqIdRef.current = data.equipment._id;
    return data.equipment;
  };

  /* Module 2: sheet state arrives from the form on every change */
  const onStateChange = useCallback((state) => {
    snapRef.current = state;
    const js = JSON.stringify(state);
    if (baseRef.current === null) { baseRef.current = js; return; }
    setDirty(js !== baseRef.current);
  }, []);

  const saveM2 = async () => {
    setSaving(true);
    try {
      await upsert({
        name: nameRef.current.trim() || defName,
        equipmentType: subType,
        data: snapRef.current,
      });
      baseRef.current = JSON.stringify(snapRef.current);
      setDirty(false);
      toast.success("Equipment saved");
      onChanged();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to save equipment");
    } finally { setSaving(false); }
  };

  /* Module 1: AcousticInputForm saves the calculation itself, then calls onSaved(calc) */
  const saveDG = async () => {
    if (!dgSaveRef.current) return;
    setSaving(true);
    try { await dgSaveRef.current(); } finally { setSaving(false); }
  };

  const onDGSaved = async (c) => {
    setCalc(c);
    try {
      await upsert({
        name: nameRef.current.trim() || defName,
        equipmentType: c.equipmentType === "Pump" ? "Pump" : "DG",
        calculationId: c._id,
      });
      onChanged();
    } catch (err) {
      toast.error(err.response?.data?.message || "Calculation saved, but equipment record failed");
    }
  };

  const renameBlur = async () => {
    if (!eqIdRef.current) return;
    try {
      await updateEquipmentApi(project._id, eqIdRef.current, { name: name.trim() || defName });
      onChanged();
    } catch { /* ignore */ }
  };

  const back = () => {
    if (!isM1 && dirty && !window.confirm("You have unsaved changes. Leave without saving?")) return;
    onBack();
  };

  const Sheet = SHEETS[subType];

  return (
    <div>
      {/* Top bar */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18, flexWrap: "wrap" }}>
        <button onClick={back}
          style={{ display: "flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: 9,
            border: "1.5px solid #E2E8F0", background: "#fff", color: "#64748B", fontSize: 13,
            fontWeight: 500, cursor: "pointer", fontFamily: "Inter,sans-serif" }}>
          <ArrowLeft size={14} /> Equipment List
        </button>
        <div style={{ flex: 1, minWidth: 200, display: "flex", alignItems: "center", gap: 8 }}>
          <label style={{ fontSize: 12, fontWeight: 700, color: "#475569", textTransform: "uppercase",
            letterSpacing: ".03em", fontFamily: "Inter,sans-serif", whiteSpace: "nowrap" }}>Equipment Name</label>
          <input value={name} onChange={e => setName(e.target.value)} onBlur={renameBlur}
            placeholder={defName}
            style={{ flex: 1, maxWidth: 260, padding: "8px 11px", border: "1.5px solid #E2E8F0",
              borderRadius: 8, fontSize: 13.5, outline: "none", fontFamily: "Inter,sans-serif", color: "#0F172A" }}
            onFocus={e => e.target.style.borderColor = "#0E9F8E"}
            onBlurCapture={e => e.target.style.borderColor = "#E2E8F0"} />
        </div>
        {(
          <button onClick={isM1 ? saveDG : saveM2} disabled={saving || (isM1 && calcLoading)}
            style={{ display: "flex", alignItems: "center", gap: 7, padding: "9px 20px", borderRadius: 10,
              border: "none", background: saving ? "#CBD5E1" : "linear-gradient(135deg,#0E9F8E,#0B8276)",
              color: "#fff", fontSize: 13, fontWeight: 700, cursor: saving ? "not-allowed" : "pointer",
              fontFamily: "Plus Jakarta Sans,sans-serif",
              boxShadow: saving ? "none" : "0 4px 14px rgba(14,159,142,.3)" }}>
            {saving ? <Loader2 size={14} style={{ animation: "spin .7s linear infinite" }} /> : <Save size={14} />}
            {saving ? "Saving…" : (!isM1 && dirty) ? "Save Equipment •" : "Save Equipment"}
          </button>
        )}
      </div>

      {/* Sheet */}
      {isM1 ? (
        calcLoading ? (
          <div style={{ display: "flex", justifyContent: "center", padding: "48px 0" }}>
            <Loader2 size={26} color="#0E9F8E" style={{ animation: "spin .7s linear infinite" }} />
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr",
            gap: isMobile ? 20 : 24, alignItems: "start" }}>
            <div>
              <h2 style={{ fontFamily: "Plus Jakarta Sans,sans-serif", fontWeight: 800, fontSize: 16,
                color: "#0F172A", margin: "0 0 4px" }}>Acoustic Inputs</h2>
              <p style={{ fontSize: 12.5, color: "#94A3B8", fontFamily: "Inter,sans-serif", margin: "0 0 20px" }}>
                DG / Pump — enter calculation data and click Save & Calculate
              </p>
              <AcousticInputForm
                projectId={project._id}
                existing={calc}
                onSaved={onDGSaved}
                saveRef={dgSaveRef}
                onResults={(r, rec) => { setCalcResults(r); if (rec) setCalcReceiver(rec); }}
              />
            </div>
            <div>
              <h2 style={{ fontFamily: "Plus Jakarta Sans,sans-serif", fontWeight: 800, fontSize: 16,
                color: "#0F172A", margin: "0 0 4px" }}>Results</h2>
              <p style={{ fontSize: 12.5, color: "#94A3B8", fontFamily: "Inter,sans-serif", margin: "0 0 20px" }}>
                {calcResults ? "Calculation results" : "Run a calculation to see results here"}
              </p>
              <AcousticResults results={calcResults} receiver={calcReceiver || calc?.receiver} />
              {!calcResults && (
                <div style={{ textAlign: "center", padding: "48px 24px", background: "#F8FAFC",
                  borderRadius: 14, border: "1.5px dashed #E2E8F0" }}>
                  <p style={{ color: "#94A3B8", fontSize: 14, fontFamily: "Inter,sans-serif" }}>
                    Fill in the inputs on the left and click<br />
                    <strong style={{ color: "#0E9F8E" }}>Save & Calculate</strong> to see results
                  </p>
                </div>
              )}
            </div>
          </div>
        )
      ) : Sheet ? (
        <Sheet project={project} savedState={equipment?.data || null} onStateChange={onStateChange} />
      ) : null}
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}

/* ══════════════ Manager: list ⇄ editor ══════════════ */
export default function ProjectEquipmentManager({ project }) {
  const [items,   setItems]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [view,    setView]    = useState({ mode: "list", equipment: null, nonce: 0 });
  const migrated = useRef(false);

  const isM1 = project.module === "module_1";
  const title = isM1 ? "DG / Pump Equipment"
    : `${SUB_LABEL[project.module2SubType] || "Module 2"} Equipment`;

  const load = useCallback(async (silent) => {
    if (!silent) setLoading(true);
    try {
      const { data } = await listEquipmentApi(project._id);
      let list = data.equipment || [];

      /* One-time migration: calculations saved before this feature get an equipment entry */
      if (isM1 && !migrated.current) {
        migrated.current = true;
        try {
          const cr = await getCalculationsApi(project._id);
          const linked = new Set(list.map(e => e.calculationId).filter(Boolean));
          const orphans = (cr.data.calculations || []).filter(c => !linked.has(c._id));
          let n = list.length;
          for (const c of orphans) {
            n += 1;
            const t = c.equipmentType === "Pump" ? "Pump" : "DG";
            const r = await createEquipmentApi(project._id, {
              name: `${t === "Pump" ? "PUMP" : "DG"}-${String(n).padStart(2, "0")}`,
              equipmentType: t, calculationId: c._id,
            });
            list = [...list, r.data.equipment];
          }
        } catch { /* ignore */ }
      }
      setItems(list);
    } catch (err) {
      if (!silent) toast.error(err.response?.data?.message || "Failed to load equipment");
    } finally { if (!silent) setLoading(false); }
  }, [project._id, isM1]);

  useEffect(() => { load(false); }, [load]);

  const handleDelete = async (id) => {
    try {
      await deleteEquipmentApi(project._id, id);
      setItems(list => list.filter(e => e._id !== id));
      toast.success("Equipment deleted");
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to delete");
    }
  };

  const open = (equipment) => setView(v => ({ mode: "edit", equipment, nonce: v.nonce + 1 }));

  if (view.mode === "edit") {
    return (
      <EquipmentEditor
        key={(view.equipment?._id || "new") + view.nonce}
        project={project}
        equipment={view.equipment}
        count={items.length}
        onChanged={() => load(true)}
        onBack={() => { setView({ mode: "list", equipment: null, nonce: 0 }); load(true); }}
      />
    );
  }

  return (
    <EquipmentListPanel
      title={title}
      items={items}
      loading={loading}
      onAdd={() => open(null)}
      onEdit={open}
      onDelete={handleDelete}
    />
  );
}