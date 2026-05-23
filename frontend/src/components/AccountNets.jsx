import { money } from "../lib/format.js";

export default function AccountNets({ byAccount }) {
  if (!byAccount || byAccount.length === 0) return null;
  return (
    <div style={{ marginTop: "var(--s4)" }}>
      <h3 className="sub-title">By account</h3>
      {byAccount.map((a) => (
        <div key={a.accountName} className="row-divider">
          <span>{a.accountName}</span>
          <span className="tabular" style={{ color: a.net < 0 ? "var(--neg)" : "var(--pos)" }}>{money(a.net)}</span>
        </div>
      ))}
    </div>
  );
}
