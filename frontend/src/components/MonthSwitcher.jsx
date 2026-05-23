export default function MonthSwitcher({ months, value, onChange }) {
  if (!months || months.length === 0) return null;
  const idx = months.indexOf(value);
  const go = (delta) => {
    const next = months[idx + delta];
    if (next) onChange(next);
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: ".75rem", margin: "1rem 0" }}>
      <button onClick={() => go(1)} disabled={idx >= months.length - 1}>←</button>
      <strong>{value}</strong>
      <button onClick={() => go(-1)} disabled={idx <= 0}>→</button>
    </div>
  );
}
