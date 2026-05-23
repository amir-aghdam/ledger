import DebtHero from "../components/DebtHero.jsx";
import DebtCard from "../components/DebtCard.jsx";

export default function DebtTab({ util, onSaveLimit, onRefresh }) {
  if (!util) return <p style={{ color: "var(--text-dim)" }}>Loading…</p>;

  return (
    <div>
      <DebtHero overall={util.overall} onRefresh={onRefresh} />
      {util.cards.length === 0 ? (
        <p style={{ color: "var(--text-dim)", marginTop: "var(--s4)" }}>No credit cards connected.</p>
      ) : (
        <div className="debt-grid">
          {util.cards.map((c) => (
            <DebtCard key={c.accountId} card={c} onSaveLimit={onSaveLimit} />
          ))}
        </div>
      )}
      <p className="dim-note">Sandbox balances are randomized; utilization calibrates with real cards.</p>
    </div>
  );
}
