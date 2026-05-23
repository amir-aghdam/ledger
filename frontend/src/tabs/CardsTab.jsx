import UtilizationCard from "../components/UtilizationCard.jsx";
import { money, pct } from "../lib/format.js";

export default function CardsTab({ util, onSaveLimit, onRefresh }) {
  if (!util) return <p style={{ color: "var(--text-dim)" }}>Loading…</p>;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 className="section-title" style={{ margin: 0 }}>Credit utilization</h2>
        <button className="btn" onClick={onRefresh}>Refresh balances</button>
      </div>
      {util.cards.length === 0 ? (
        <p style={{ color: "var(--text-dim)" }}>No credit cards connected.</p>
      ) : (
        <>
          <div className="card" style={{ margin: "var(--s4) 0" }}>
            <div style={{ color: "var(--text-dim)" }}>Overall</div>
            <div className="net-value tabular" style={{ fontSize: "1.8rem" }}>{pct(util.overall.pct)}</div>
            <div style={{ color: "var(--text-dim)", fontSize: ".85rem" }}>
              {money(util.overall.balance)} of {money(util.overall.limit)}
            </div>
          </div>
          {util.cards.map((c) => (
            <UtilizationCard key={c.accountId} card={c} onSaveLimit={onSaveLimit} />
          ))}
        </>
      )}
      <p className="dim-note">Sandbox balances are randomized; utilization calibrates with real cards.</p>
    </div>
  );
}
