import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Pencil, Trash2, Loader2, Layers, Check, X } from "lucide-react";

const TYPE_STYLE = {
  DG:      { label: "DG",          color: "#0E9F8E", bg: "#E3F8F5" },
  Pump:    { label: "Pump",        color: "#1B6CA8", bg: "#E8F2FA" },
  fcu:     { label: "FCU",         color: "#6366F1", bg: "#EEF2FF" },
  fan:     { label: "Fan",         color: "#3B82F6", bg: "#EFF6FF" },
  fahu:    { label: "FAHU",        color: "#8B5CF6", bg: "#F5F3FF" },
  ahu:     { label: "AHU",         color: "#F59E0B", bg: "#FFFBEB" },
  ecology: { label: "Ecology Unit",color: "#10B981", bg: "#ECFDF5" },
};

const fmt = (d) => d
  ? new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
  : "—";

export default function EquipmentListPanel({ items, loading, title = "Equipment", onAdd, onEdit, onDelete }) {
  const [confirmId, setConfirmId] = useState(null);
  const [busyId,    setBusyId]    = useState(null);

  const doDelete = async (id) => {
    setBusyId(id);
    try { await onDelete(id); } finally { setBusyId(null); setConfirmId(null); }
  };

  return (
    <div>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between",
        marginBottom: 18, flexWrap: "wrap", gap: 10 }}>
        <div>
          <h2 style={{ fontFamily: "Plus Jakarta Sans,sans-serif", fontWeight: 800,
            fontSize: 16, color: "#0F172A", margin: 0 }}>{title}</h2>
          <p style={{ fontSize: 12.5, color: "#94A3B8", fontFamily: "Inter,sans-serif", margin: "3px 0 0" }}>
            {items.length} item{items.length !== 1 ? "s" : ""} in this project
          </p>
        </div>
        <motion.button onClick={onAdd} whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}
          style={{
            display: "flex", alignItems: "center", gap: 7, padding: "9px 18px",
            background: "linear-gradient(135deg,#0E9F8E,#0B8276)", color: "#fff",
            borderRadius: 10, border: "none", fontSize: 13, fontWeight: 700,
            fontFamily: "Plus Jakarta Sans,sans-serif",
            boxShadow: "0 4px 14px rgba(14,159,142,.3)", cursor: "pointer",
          }}>
          <Plus size={15} strokeWidth={2.5} /> Add Equipment
        </motion.button>
      </div>

      {loading ? (
        <div style={{ display: "flex", justifyContent: "center", padding: "48px 0" }}>
          <Loader2 size={26} color="#0E9F8E" style={{ animation: "spin .7s linear infinite" }} />
        </div>
      ) : items.length === 0 ? (
        <div style={{ textAlign: "center", padding: "56px 24px", background: "#fff",
          borderRadius: 16, border: "1.5px dashed #E2E8F0" }}>
          <div style={{ width: 56, height: 56, borderRadius: "50%", background: "#E3F8F5",
            margin: "0 auto 14px", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Layers size={24} color="#0E9F8E" />
          </div>
          <p style={{ fontSize: 15, fontWeight: 700, color: "#0F172A", margin: "0 0 6px",
            fontFamily: "Plus Jakarta Sans,sans-serif" }}>No equipment added yet</p>
          <p style={{ fontSize: 13, color: "#64748B", margin: "0 0 18px", fontFamily: "Inter,sans-serif" }}>
            Click <strong style={{ color: "#0E9F8E" }}>Add Equipment</strong> to create the first calculation sheet.
          </p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <AnimatePresence>
            {items.map((eq, i) => {
              const t = TYPE_STYLE[eq.equipmentType] || TYPE_STYLE.DG;
              const confirming = confirmId === eq._id;
              const busy = busyId === eq._id;
              return (
                <motion.div key={eq._id}
                  initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: -20 }} transition={{ duration: .2 }}
                  style={{
                    display: "flex", alignItems: "center", gap: 14, padding: "14px 18px",
                    background: "#fff", border: "1px solid #E2E8F0", borderRadius: 14,
                    boxShadow: "0 1px 4px rgba(0,0,0,.05)", flexWrap: "wrap",
                  }}>
                  <div style={{ width: 30, height: 30, borderRadius: "50%", background: t.bg, color: t.color,
                    fontSize: 12, fontWeight: 800, display: "flex", alignItems: "center",
                    justifyContent: "center", flexShrink: 0, fontFamily: "Inter,sans-serif" }}>
                    {i + 1}
                  </div>

                  <div style={{ flex: 1, minWidth: 160, cursor: "pointer" }} onClick={() => onEdit(eq)}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 14.5, fontWeight: 700, color: "#0F172A",
                        fontFamily: "Plus Jakarta Sans,sans-serif" }}>{eq.name || "Untitled"}</span>
                      <span style={{ fontSize: 11, fontWeight: 700, color: t.color, background: t.bg,
                        borderRadius: 99, padding: "2px 9px", fontFamily: "Inter,sans-serif" }}>{t.label}</span>
                    </div>
                    <p style={{ fontSize: 12, color: "#94A3B8", margin: "3px 0 0", fontFamily: "Inter,sans-serif" }}>
                      Updated {fmt(eq.updatedAt)}
                    </p>
                  </div>

                  {confirming ? (
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontSize: 12.5, color: "#B91C1C", fontWeight: 600, fontFamily: "Inter,sans-serif" }}>
                        Delete this equipment?
                      </span>
                      <button onClick={() => doDelete(eq._id)} disabled={busy}
                        style={{ width: 30, height: 30, borderRadius: 8, border: "1px solid #FECACA",
                          background: "#EF4444", color: "#fff", display: "flex", alignItems: "center",
                          justifyContent: "center", cursor: "pointer" }}>
                        {busy ? <Loader2 size={13} style={{ animation: "spin .7s linear infinite" }} /> : <Check size={14} />}
                      </button>
                      <button onClick={() => setConfirmId(null)} disabled={busy}
                        style={{ width: 30, height: 30, borderRadius: 8, border: "1px solid #E2E8F0",
                          background: "#fff", color: "#64748B", display: "flex", alignItems: "center",
                          justifyContent: "center", cursor: "pointer" }}>
                        <X size={14} />
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: "flex", gap: 6 }}>
                      <button onClick={() => onEdit(eq)} title="Edit"
                        style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 12px",
                          borderRadius: 8, border: "1px solid #E2E8F0", background: "#fff",
                          color: "#475569", fontSize: 12.5, fontWeight: 600, cursor: "pointer",
                          fontFamily: "Inter,sans-serif" }}>
                        <Pencil size={13} /> Edit
                      </button>
                      <button onClick={() => setConfirmId(eq._id)} title="Delete"
                        style={{ width: 32, height: 32, borderRadius: 8, border: "1px solid #E2E8F0",
                          background: "#fff", color: "#64748B", display: "flex", alignItems: "center",
                          justifyContent: "center", cursor: "pointer" }}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}