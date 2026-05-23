import CategoryChart from "../components/CategoryChart.jsx";
import CategoryBars from "../components/CategoryBars.jsx";
import AccountNets from "../components/AccountNets.jsx";
import TransactionFeed from "../components/TransactionFeed.jsx";

export default function SpendingTab({ summary, txns }) {
  if (!summary) return <p>Loading…</p>;
  return (
    <div>
      <h2 style={{ fontSize: "1.1rem" }}>Spending — {summary.month}</h2>
      <CategoryChart byCategory={summary.byCategory} />
      <CategoryBars byCategory={summary.byCategory} />
      <AccountNets byAccount={summary.byAccount} />
      <h3 style={{ fontSize: "1rem", marginTop: "1.5rem" }}>Transactions</h3>
      <TransactionFeed txns={txns} />
    </div>
  );
}
