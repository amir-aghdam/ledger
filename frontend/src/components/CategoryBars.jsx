import { money } from "../lib/format.js";

export default function CategoryBars({ byCategory }) {
  if (!byCategory || byCategory.length === 0) return null;
  const max = Math.max(...byCategory.map((c) => c.total), 1);
  return (
    <div style={{ marginTop: "var(--s4)" }}>
      {byCategory.map((c) => (
        <div key={c.category} style={{ margin: "var(--s2) 0" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: ".85rem", color: "var(--text-dim)" }}>
            <span>{c.category}</span>
            <span className="tabular" style={{ color: "var(--text)" }}>{money(c.total)}</span>
          </div>
          <div className="bar-track">
            <div className="bar-fill" style={{ width: `${(c.total / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}
