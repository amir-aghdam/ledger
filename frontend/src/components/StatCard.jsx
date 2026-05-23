import { money } from "../lib/format.js";

export default function StatCard({ label, value, accent }) {
  return (
    <div className="stat-card" style={{ borderLeftColor: accent || "var(--accent)" }}>
      <div className="label">{label}</div>
      <div className="value tabular" style={{ color: accent || "var(--text)" }}>{money(value)}</div>
    </div>
  );
}
