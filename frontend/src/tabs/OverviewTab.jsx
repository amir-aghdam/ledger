import StatCard from "../components/StatCard.jsx";
import MonthSwitcher from "../components/MonthSwitcher.jsx";

export default function OverviewTab({ summary, onMonth }) {
  if (!summary) return <p>Loading…</p>;
  return (
    <div>
      <MonthSwitcher months={summary.months} value={summary.month} onChange={onMonth} />
      <div style={{ margin: "1rem 0" }}>
        <div style={{ color: "#666" }}>Net this month</div>
        <div style={{ fontSize: "2.6rem", fontWeight: 800, color: summary.net < 0 ? "#e15759" : "#59a14f" }}>
          {summary.net < 0 ? "−" : ""}${Math.abs(summary.net).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
      </div>
      <div style={{ display: "flex", gap: "1rem" }}>
        <StatCard label="Income" value={summary.income} accent="#59a14f" />
        <StatCard label="Spending" value={summary.spending} accent="#e15759" />
      </div>
      <p style={{ color: "#999", fontSize: ".8rem", marginTop: "1.5rem" }}>
        Note: figures use sandbox data and are uncalibrated until real banks are connected.
      </p>
    </div>
  );
}
