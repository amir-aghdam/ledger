import MonthSwitcher from "../components/MonthSwitcher.jsx";
import BudgetRing from "../components/BudgetRing.jsx";
import { money } from "../lib/format.js";

export default function OverviewTab({ summary, target, month, onMonth, onTargetSaved, onSwitchTab }) {
  if (!summary) return <p style={{ color: "var(--text-dim)" }}>Loading…</p>;

  const isNeg = summary.net < 0;
  const netDisplay = `${isNeg ? "−" : ""}$${Math.abs(summary.net).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const topCats = (summary.byCategory || []).slice(0, 3);
  const maxCat = topCats.length > 0 ? topCats[0].total : 1;

  return (
    <div>
      <div className="hero-card">
        <div className="hero-header">
          <span className="hero-label">Net this month</span>
          <MonthSwitcher months={summary.months} value={summary.month} onChange={onMonth} inline />
        </div>
        <div className={`hero-value tabular ${isNeg ? "neg" : "pos"}`}>{netDisplay}</div>
        <div className="chip-row">
          <div className="chip">
            <span className="chip-dot" style={{ background: "var(--pos)" }} />
            <span className="chip-label">Income</span>
            <span className="chip-value" style={{ color: "var(--pos)" }}>{money(summary.income)}</span>
          </div>
          <div className="chip">
            <span className="chip-dot" style={{ background: "var(--neg)" }} />
            <span className="chip-label">Spending</span>
            <span className="chip-value" style={{ color: "var(--neg)" }}>{money(summary.spending)}</span>
          </div>
        </div>
      </div>

      {month && target !== undefined && (
        <div className="card" style={{ marginTop: "var(--s4)" }}>
          <BudgetRing
            spending={summary.spending}
            target={target}
            month={month}
            onTargetSaved={onTargetSaved}
          />
        </div>
      )}

      {topCats.length > 0 && (
        <div className="teaser-card">
          <div className="teaser-header">
            <span className="teaser-title">Top spending</span>
            <button className="teaser-link" onClick={() => onSwitchTab("Spending")}>See all →</button>
          </div>
          {topCats.map((c) => (
            <div key={c.category} style={{ marginBottom: "var(--s3)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85rem", marginBottom: "var(--s1)" }}>
                <span>{c.category}</span>
                <span className="tabular" style={{ color: "var(--text-dim)" }}>{money(c.total)}</span>
              </div>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${(c.total / maxCat) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="dim-note">Note: figures use sandbox data and are uncalibrated until real banks are connected.</p>
    </div>
  );
}
