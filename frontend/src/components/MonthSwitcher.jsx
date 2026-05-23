export default function MonthSwitcher({ months, value, onChange }) {
  if (!months || months.length === 0) return null;
  const idx = months.indexOf(value);
  const go = (delta) => {
    const next = months[idx + delta];
    if (next) onChange(next);
  };
  return (
    <div className="month-switcher">
      <button className="month-btn" onClick={() => go(1)} disabled={idx >= months.length - 1}>←</button>
      <span className="month-label">{value}</span>
      <button className="month-btn" onClick={() => go(-1)} disabled={idx <= 0}>→</button>
    </div>
  );
}
