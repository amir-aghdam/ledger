import { useState } from "react";
import { money, pct } from "../lib/format.js";

function debtColor(utilPct) {
  if (utilPct < 10) return "var(--pos)";
  if (utilPct < 30) return "var(--warn)";
  return "var(--neg)";
}

export default function DebtCard({ card, onSaveLimit }) {
  const [limitVal, setLimitVal] = useState(card.limit != null ? String(card.limit) : "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const color = debtColor(card.pct);

  const handleSave = async () => {
    setErr("");
    const num = parseFloat(limitVal);
    if (isNaN(num) || num <= 0) { setErr("Enter a number > 0"); return; }
    setSaving(true);
    try { await onSaveLimit(card.accountId, num); }
    catch (e) { setErr(e.message || "Save failed"); }
    finally { setSaving(false); }
  };

  return (
    <div className="debt-card">
      <div className="debt-card-header">
        <div>
          <div className="debt-card-name">{card.accountName}</div>
          <div className="debt-card-last4">{card.lastFour ? `···· ${card.lastFour}` : ""}</div>
        </div>
        <div className="debt-card-pct tabular" style={{ color }}>{pct(card.pct)}</div>
      </div>

      <div className="util-track">
        <div className="util-fill" style={{ width: `${Math.min(card.pct, 100)}%`, background: color }} />
      </div>

      <div className="debt-card-amounts">
        <span>{money(card.balance)} balance</span>
        <span>{card.limit != null ? `${money(card.limit)} limit` : "no limit set"}</span>
      </div>

      <div className="debt-limit-editor">
        <input
          className="target-input"
          type="number"
          min="1"
          step="any"
          placeholder="Set limit"
          value={limitVal}
          onChange={(e) => setLimitVal(e.target.value)}
        />
        <button className="btn" onClick={handleSave} disabled={saving}>
          {saving ? "Saving…" : "Set limit"}
        </button>
      </div>
      {err && <div className="inline-err">{err}</div>}
    </div>
  );
}
