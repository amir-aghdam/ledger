import { useEffect, useState, useCallback } from "react";
import SecretGate from "./components/SecretGate.jsx";
import OverviewTab from "./tabs/OverviewTab.jsx";
import SpendingTab from "./tabs/SpendingTab.jsx";
import CardsTab from "./tabs/CardsTab.jsx";
import { getSummary, getTransactions, getUtilization, saveCardLimit, refreshBalances, getTarget } from "./api.js";

const TABS = ["Overview", "Spending", "Cards"];

export default function App() {
  return (
    <SecretGate>
      <Dashboard />
    </SecretGate>
  );
}

function Dashboard() {
  const [tab, setTab] = useState("Overview");
  const [month, setMonth] = useState(null);
  const [summary, setSummary] = useState(null);
  const [target, setTarget] = useState(undefined); // undefined=loading, null=no target, number=set
  const [txns, setTxns] = useState([]);
  const [util, setUtil] = useState(null);
  const [err, setErr] = useState("");

  const loadSummary = useCallback(async (m) => {
    try {
      const s = await getSummary(m);
      setSummary(s);
      setMonth(s.month);
      // Fetch target in parallel after we know the month
      getTarget(s.month)
        .then((r) => setTarget(r.target))
        .catch(() => setTarget(null));
    } catch (e) { setErr(e.message); }
  }, []);

  useEffect(() => { loadSummary(null); }, [loadSummary]);

  useEffect(() => {
    if (!month) return;
    getTransactions(month).then(setTxns).catch((e) => setErr(e.message));
  }, [month]);

  useEffect(() => {
    if (tab === "Cards" && !util) {
      getUtilization().then(setUtil).catch((e) => setErr(e.message));
    }
  }, [tab, util]);

  const onSaveLimit = async (accountId, limit) => {
    try { setUtil(await saveCardLimit(accountId, limit)); } catch (e) { setErr(e.message); }
  };
  const onRefresh = async () => {
    try { await refreshBalances(); setUtil(await getUtilization()); await loadSummary(month); }
    catch (e) { setErr(e.message); }
  };

  return (
    <div className="app-shell">
      <h1 className="page-title">Finance Dashboard</h1>
      <nav className="tab-nav">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`tab-btn${tab === t ? " active" : ""}`}>
            {t}
          </button>
        ))}
      </nav>
      {err && (
        <div className="error-banner">
          {err} <button onClick={() => setErr("")}>×</button>
        </div>
      )}
      {tab === "Overview" && (
        <OverviewTab
          summary={summary}
          target={target}
          month={month}
          onMonth={(m) => { setTarget(undefined); loadSummary(m); }}
          onTargetSaved={setTarget}
          onSwitchTab={setTab}
        />
      )}
      {tab === "Spending" && <SpendingTab summary={summary} txns={txns} />}
      {tab === "Cards" && <CardsTab util={util} onSaveLimit={onSaveLimit} onRefresh={onRefresh} />}
    </div>
  );
}
