import StatCard from "../components/StatCard.jsx";
import MonthSwitcher from "../components/MonthSwitcher.jsx";
import BudgetRing from "../components/BudgetRing.jsx";

export default function OverviewTab({ summary, target, month, onMonth, onTargetSaved }) {
  if (!summary) return <p style={{ color: "var(--text-dim)" }}>Loading…</p>;
  return (
    <div>
      <MonthSwitcher months={summary.months} value={summary.month} onChange={onMonth} />
      <div className="net-block">
        <div className="net-label">Net this month</div>
        <div className={`net-value tabular ${summary.net < 0 ? "neg" : "pos"}`}>
          {summary.net < 0 ? "−" : ""}${Math.abs(summary.net).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
      </div>
      <div className="stat-row">
        <StatCard label="Income" value={summary.income} accent="var(--pos)" />
        <StatCard label="Spending" value={summary.spending} accent="var(--neg)" />
      </div>
      {month && target !== undefined && (
        <BudgetRing
          spending={summary.spending}
          target={target}
          month={month}
          onTargetSaved={onTargetSaved}
        />
      )}
      <p className="dim-note">Note: figures use sandbox data and are uncalibrated until real banks are connected.</p>
    </div>
  );
}
