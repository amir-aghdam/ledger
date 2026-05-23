import CategoryChart from "../components/CategoryChart.jsx";
import CategoryBars from "../components/CategoryBars.jsx";
import AccountNets from "../components/AccountNets.jsx";
import TransactionFeed from "../components/TransactionFeed.jsx";

export default function SpendingTab({ summary, txns }) {
  if (!summary) return <p style={{ color: "var(--text-dim)" }}>Loading…</p>;
  return (
    <div>
      <h2 className="section-title">Spending — {summary.month}</h2>
      <CategoryChart byCategory={summary.byCategory} />
      <CategoryBars byCategory={summary.byCategory} />
      <AccountNets byAccount={summary.byAccount} />
      <h3 className="sub-title">Transactions</h3>
      <TransactionFeed txns={txns} />
    </div>
  );
}
