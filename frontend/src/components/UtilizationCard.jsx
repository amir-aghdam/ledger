import { useState } from "react";
import { money, pct } from "../lib/format.js";

function color(p) {
  if (p == null) return "#999";
  if (p > 50) return "#e15759";
  if (p >= 30) return "#f28e2b";
  return "#59a14f";
}

export default function UtilizationCard({ card, onSaveLimit }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(card.limit ?? "");
  return (
    <div style={{ border: "1px solid #eee", borderRadius: 10, padding: "1rem", marginBottom: ".75rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <strong>{card.accountName} {card.lastFour ? `••${card.lastFour}` : ""}</strong>
        <span style={{ color: color(card.pct), fontWeight: 700 }}>{pct(card.pct)}</span>
      </div>
      <div style={{ background: "#eee", borderRadius: 5, height: 10, margin: ".5rem 0" }}>
        <div style={{ width: `${Math.min(card.pct ?? 0, 100)}%`, background: color(card.pct), height: 10, borderRadius: 5 }} />
      </div>
      <div style={{ color: "#666", fontSize: ".85rem" }}>
        {money(card.balance)} of {card.limit != null ? money(card.limit) : "no limit"} ({card.limitSource})
      </div>
      {editing ? (
        <div style={{ marginTop: ".5rem" }}>
          <input value={val} onChange={(e) => setVal(e.target.value)} placeholder="limit" style={{ padding: ".4rem" }} />
          <button onClick={() => { onSaveLimit(card.accountId, val); setEditing(false); }}>Save</button>
        </div>
      ) : (
        <button style={{ marginTop: ".5rem" }} onClick={() => setEditing(true)}>
          {card.limit != null ? "Edit limit" : "Set a limit"}
        </button>
      )}
    </div>
  );
}
