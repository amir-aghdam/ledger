import { useState } from "react";
import { saveTarget } from "../api.js";

export default function TargetEditor({ month, currentTarget, onSaved }) {
  const [val, setVal] = useState(currentTarget != null ? String(currentTarget) : "");
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setErr("");
    const num = parseFloat(val);
    if (isNaN(num) || num <= 0) {
      setErr("Enter a number greater than 0");
      return;
    }
    setSaving(true);
    try {
      const res = await saveTarget(month, num);
      onSaved(res.target);
    } catch (e) {
      setErr(e.message || "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      {currentTarget == null && (
        <div className="target-cta">Set a monthly spending target</div>
      )}
      <div className="target-editor">
        <input
          className="target-input"
          type="number"
          min="1"
          step="any"
          placeholder="e.g. 2000"
          value={val}
          onChange={(e) => setVal(e.target.value)}
        />
        <button className="btn" onClick={handleSave} disabled={saving}>
          {saving ? "Saving…" : currentTarget != null ? "Update" : "Set target"}
        </button>
      </div>
      {err && <div className="inline-err">{err}</div>}
    </div>
  );
}
