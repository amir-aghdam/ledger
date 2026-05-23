import { money } from "../lib/format.js";

export default function TransactionFeed({ txns }) {
  if (!txns || txns.length === 0) return <p style={{ color: "#666" }}>No transactions.</p>;
  const byDay = {};
  for (const t of txns) (byDay[t.date] ??= []).push(t);
  const days = Object.keys(byDay).sort((a, b) => b.localeCompare(a));
  return (
    <div style={{ marginTop: "1rem" }}>
      {days.map((d) => (
        <div key={d} style={{ marginBottom: ".75rem" }}>
          <div style={{ color: "#666", fontSize: ".8rem", margin: ".25rem 0" }}>{d}</div>
          {byDay[d].map((t) => (
            <div key={t.id} style={{ display: "flex", justifyContent: "space-between", padding: ".3rem 0", borderBottom: "1px solid #f5f5f5" }}>
              <div>
                <div>{t.counterparty_name || t.description || "—"}</div>
                <div style={{ color: "#999", fontSize: ".75rem" }}>{t.account_name} · {t.teller_category || ""}</div>
              </div>
              <div style={{ fontVariantNumeric: "tabular-nums" }}>{money(t.amount)}</div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
