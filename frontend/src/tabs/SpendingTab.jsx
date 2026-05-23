import CategoryChart from "../components/CategoryChart.jsx";
import CategoryBars from "../components/CategoryBars.jsx";
import AccountNets from "../components/AccountNets.jsx";
import TransactionFeed from "../components/TransactionFeed.jsx";

export default function SpendingTab({ summary, txns }) {
  if (!summary) return <p style={{ color: "var(--text-dim)" }}>Loading…</p>;
  return (
    <div>
      <div className="card">
        <div className="section-header">Spending — {summary.month}</div>
        <div className="spending-columns">
          <CategoryChart byCategory={summary.byCategory} />
          <CategoryBars byCategory={summary.byCategory} />
        </div>
      </div>

      <div className="card" style={{ marginTop: "var(--s4)" }}>
        <AccountNets byAccount={summary.byAccount} />
      </div>

      <div className="card" style={{ marginTop: "var(--s4)" }}>
        <div className="section-header">Transactions</div>
        <TransactionFeed txns={txns} />
      </div>
    </div>
  );
}
