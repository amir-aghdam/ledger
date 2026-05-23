import { money } from "../lib/format.js";

export default function CategoryBars({ byCategory }) {
  if (!byCategory || byCategory.length === 0) return null;
  const max = Math.max(...byCategory.map((c) => c.total), 1);
  return (
    <div style={{ marginTop: "1rem" }}>
      {byCategory.map((c) => (
        <div key={c.category} style={{ margin: ".4rem 0" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: ".85rem" }}>
            <span>{c.category}</span><span>{money(c.total)}</span>
          </div>
          <div style={{ background: "#eee", borderRadius: 4, height: 8 }}>
            <div style={{ width: `${(c.total / max) * 100}%`, background: "#4e79a7", height: 8, borderRadius: 4 }} />
          </div>
        </div>
      ))}
    </div>
  );
}
