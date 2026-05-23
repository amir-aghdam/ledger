import UtilizationCard from "../components/UtilizationCard.jsx";
import { money, pct } from "../lib/format.js";

export default function CardsTab({ util, onSaveLimit, onRefresh }) {
  if (!util) return <p>Loading…</p>;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 style={{ fontSize: "1.1rem" }}>Credit utilization</h2>
        <button onClick={onRefresh}>Refresh balances</button>
      </div>
      {util.cards.length === 0 ? (
        <p style={{ color: "#666" }}>No credit cards connected.</p>
      ) : (
        <>
          <div style={{ margin: "1rem 0", padding: "1rem", border: "1px solid #eee", borderRadius: 10 }}>
            <div style={{ color: "#666" }}>Overall</div>
            <div style={{ fontSize: "1.8rem", fontWeight: 700 }}>{pct(util.overall.pct)}</div>
            <div style={{ color: "#666", fontSize: ".85rem" }}>{money(util.overall.balance)} of {money(util.overall.limit)}</div>
          </div>
          {util.cards.map((c) => (
            <UtilizationCard key={c.accountId} card={c} onSaveLimit={onSaveLimit} />
          ))}
        </>
      )}
      <p style={{ color: "#999", fontSize: ".8rem", marginTop: "1rem" }}>
        Sandbox balances are randomized; utilization calibrates with real cards.
      </p>
    </div>
  );
}
