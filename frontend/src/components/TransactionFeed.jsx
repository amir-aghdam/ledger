import { money } from "../lib/format.js";

export default function TransactionFeed({ txns }) {
  if (!txns || txns.length === 0) return <p style={{ color: "var(--text-dim)" }}>No transactions.</p>;
  const byDay = {};
  for (const t of txns) (byDay[t.date] ??= []).push(t);
  const days = Object.keys(byDay).sort((a, b) => b.localeCompare(a));
  return (
    <div style={{ marginTop: "var(--s4)" }}>
      {days.map((d) => (
        <div key={d} style={{ marginBottom: "var(--s3)" }}>
          <div style={{ color: "var(--text-dim)", fontSize: ".8rem", margin: "var(--s2) 0", fontWeight: 600 }}>{d}</div>
          {byDay[d].map((t) => (
            <div key={t.id} className="row-divider">
              <div>
                <div>{t.counterparty_name || t.description || "—"}</div>
                <div style={{ color: "var(--text-dim)", fontSize: ".75rem" }}>
                  {t.account_name} · {t.teller_category || ""}
                </div>
              </div>
              <div className="tabular">{money(t.amount)}</div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
