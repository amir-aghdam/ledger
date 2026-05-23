import { money } from "../lib/format.js";

export default function AccountNets({ byAccount }) {
  if (!byAccount || byAccount.length === 0) return null;
  return (
    <div style={{ marginTop: "1rem" }}>
      <h3 style={{ fontSize: "1rem" }}>By account</h3>
      {byAccount.map((a) => (
        <div key={a.accountName} style={{ display: "flex", justifyContent: "space-between", padding: ".3rem 0", borderBottom: "1px solid #f0f0f0" }}>
          <span>{a.accountName}</span>
          <span style={{ color: a.net < 0 ? "#e15759" : "#59a14f" }}>{money(a.net)}</span>
        </div>
      ))}
    </div>
  );
}
