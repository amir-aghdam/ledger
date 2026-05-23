import { money } from "../lib/format.js";

export default function StatCard({ label, value, accent }) {
  return (
    <div style={{ border: "1px solid #eee", borderRadius: 10, padding: "1rem 1.25rem", minWidth: 160 }}>
      <div style={{ color: "#666", fontSize: ".85rem" }}>{label}</div>
      <div style={{ fontSize: "1.8rem", fontWeight: 700, color: accent || "#111" }}>{money(value)}</div>
    </div>
  );
}
