import { money } from "../lib/format.js";

export default function TransactionFeed({ txns }) {
  if (!txns || txns.length === 0) return <p style={{ color: "var(--text-dim)" }}>No transactions.</p>;
  const byDay = {};
  for (const t of txns) (byDay[t.date] ??= []).push(t);
  const days = Object.keys(byDay).sort((a, b) => b.localeCompare(a));
  return (
    <div>
      {days.map((d) => (
        <div key={d} style={{ marginBottom: "var(--s3)" }}>
          <div style={{ color: "var(--text-dim)", fontSize: ".75rem", margin: "var(--s2) 0", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase" }}>{d}</div>
          {byDay[d].map((t) => (
            <div key={t.id} className="row-divider">
              <div>
                <div style={{ fontSize: "0.9rem" }}>{t.counterparty_name || t.description || "—"}</div>
                <div style={{ color: "var(--text-dim)", fontSize: ".75rem", marginTop: "2px" }}>
                  {t.account_name}
                  {t.teller_category && <span className="tx-badge">{t.teller_category}</span>}
                </div>
              </div>
              <div className="tabular" style={{ fontSize: "0.95rem", color: Number(t.amount) >= 0 ? "var(--neg)" : "var(--pos)" }}>
                {money(Math.abs(t.amount))}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
