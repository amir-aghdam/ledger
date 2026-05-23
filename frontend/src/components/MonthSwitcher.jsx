export default function MonthSwitcher({ months, value, onChange, inline }) {
  if (!months || months.length === 0) return null;
  const idx = months.indexOf(value);
  return (
    <div className={`month-switcher${inline ? " inline" : ""}`}>
      <button className="month-btn" disabled={idx >= months.length - 1} onClick={() => onChange(months[idx + 1])}>‹</button>
      <span className="month-label">{value}</span>
      <button className="month-btn" disabled={idx <= 0} onClick={() => onChange(months[idx - 1])}>›</button>
    </div>
  );
}
