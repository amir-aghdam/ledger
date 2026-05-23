import { useState } from "react";
import { money, pct } from "../lib/format.js";

function utilColor(p) {
  if (p == null) return "var(--text-dim)";
  if (p > 50) return "var(--neg)";
  if (p >= 30) return "var(--warn)";
  return "var(--pos)";
}

export default function UtilizationCard({ card, onSaveLimit }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(card.limit ?? "");
  return (
    <div className="card" style={{ marginBottom: "var(--s3)" }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <strong>{card.accountName} {card.lastFour ? `••${card.lastFour}` : ""}</strong>
        <span className="tabular" style={{ color: utilColor(card.pct), fontWeight: 700 }}>{pct(card.pct)}</span>
      </div>
      <div className="util-track">
        <div style={{
          width: `${Math.min(card.pct ?? 0, 100)}%`,
          background: utilColor(card.pct),
          height: 10,
          borderRadius: 5,
        }} />
      </div>
      <div style={{ color: "var(--text-dim)", fontSize: ".85rem" }}>
        {money(card.balance)} of {card.limit != null ? money(card.limit) : "no limit"} ({card.limitSource})
      </div>
      {editing ? (
        <div style={{ marginTop: "var(--s2)", display: "flex", gap: "var(--s2)" }}>
          <input
            className="target-input"
            value={val}
            onChange={(e) => setVal(e.target.value)}
            placeholder="limit"
          />
          <button className="btn" onClick={() => { onSaveLimit(card.accountId, val); setEditing(false); }}>Save</button>
        </div>
      ) : (
        <button className="btn" style={{ marginTop: "var(--s2)" }} onClick={() => setEditing(true)}>
          {card.limit != null ? "Edit limit" : "Set a limit"}
        </button>
      )}
    </div>
  );
}
