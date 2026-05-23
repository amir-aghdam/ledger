import { useEffect, useState, useCallback } from "react";
import SecretGate from "./components/SecretGate.jsx";
import OverviewTab from "./tabs/OverviewTab.jsx";
import SpendingTab from "./tabs/SpendingTab.jsx";
import CardsTab from "./tabs/CardsTab.jsx";
import { getSummary, getTransactions, getUtilization, saveCardLimit, refreshBalances } from "./api.js";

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
  const [txns, setTxns] = useState([]);
  const [util, setUtil] = useState(null);
  const [err, setErr] = useState("");

  const loadSummary = useCallback(async (m) => {
    try {
      const s = await getSummary(m);
      setSummary(s);
      setMonth(s.month);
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
    <div style={{ fontFamily: "system-ui", maxWidth: 960, margin: "0 auto", padding: "1rem" }}>
      <h1 style={{ fontSize: "1.4rem" }}>Finance Dashboard</h1>
      <nav style={{ display: "flex", gap: ".5rem", borderBottom: "1px solid #eee", marginBottom: "1rem" }}>
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)}
            style={{ padding: ".5rem .9rem", border: "none", borderBottom: tab === t ? "2px solid #4e79a7" : "2px solid transparent", background: "none", cursor: "pointer", fontWeight: tab === t ? 700 : 400 }}>
            {t}
          </button>
        ))}
      </nav>
      {err && <div style={{ background: "#fdecea", color: "#b71c1c", padding: ".6rem", borderRadius: 6, marginBottom: "1rem" }}>{err} <button onClick={() => setErr("")}>×</button></div>}
      {tab === "Overview" && <OverviewTab summary={summary} onMonth={(m) => loadSummary(m)} />}
      {tab === "Spending" && <SpendingTab summary={summary} txns={txns} />}
      {tab === "Cards" && <CardsTab util={util} onSaveLimit={onSaveLimit} onRefresh={onRefresh} />}
    </div>
  );
}
